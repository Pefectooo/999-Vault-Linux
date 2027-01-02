#!/usr/bin/env python3
"""Read-only CLI audit for cached AI Word-Sync JSON files (Wave 9).

Zero GPU usage, zero writes, pure stdlib. Safe to run while 999 Vault is open.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from acoustic_dsp import (  # noqa: E402
    COLLAPSED_MAX_CPS,
    COLLAPSED_MIN_DUR_MS,
    PIPELINE_VERSION,
    audit_line_sanity,
)


def default_cache_dir() -> Path:
    xdg = os.environ.get("XDG_CACHE_HOME", "").strip()
    base = Path(xdg) if xdg else Path.home() / ".cache"
    return base / "999-vault" / "lyric-sync"


def _fmt_ms(ms: int) -> str:
    sec = max(0, int(ms)) / 1000.0
    m = int(sec // 60)
    s = sec - m * 60
    return f"{m:02d}:{s:05.2f}"


def audit_cache_entry(path: Path, data: Dict[str, Any]) -> Dict[str, Any]:
    lines = data.get("lines") if isinstance(data.get("lines"), list) else []
    pipeline_ver = str(data.get("pipelineVersion") or "").strip()
    is_wave9 = pipeline_ver == PIPELINE_VERSION
    audio_src = str(data.get("alignmentAudioSource") or data.get("audioSource") or "unknown")
    engine = str(data.get("alignmentEngine") or ("whisper_v3_hybrid" if ".whisper_v3_hybrid." in path.name else "mms_300m"))

    collapsed_examples: List[Tuple[int, str, float]] = []
    crushed_words = 0
    fallback_lines = 0
    leaked_fallback_conf = 0
    max_cps = 0.0

    for ln in lines:
        if not isinstance(ln, dict):
            continue
        sanity = audit_line_sanity(ln)
        cps = float(sanity["cps"])
        if cps > max_cps:
            max_cps = cps
        if sanity["collapsed"]:
            collapsed_examples.append((int(ln.get("startMs", 0) or 0), str(ln.get("text", ""))[:48], cps))
        crushed_words += int(sanity["crushed_words"])

        stage = str(ln.get("alignmentStage") or ln.get("source") or "")
        if stage in ("fallback_linear", "energy_syllable_fallback"):
            fallback_lines += 1
            conf = ln.get("confidence")
            if isinstance(conf, (int, float)) and conf > 0:
                leaked_fallback_conf += 1

    anomaly_score = (
        len(collapsed_examples) * 18.0
        + crushed_words * 3.0
        + fallback_lines * 5.0
        + leaked_fallback_conf * 10.0
        + max(0.0, max_cps - COLLAPSED_MAX_CPS) * 1.5
        + (8.0 if audio_src == "full_mix" else 0.0)
    )

    return {
        "file": path.name,
        "trackKey": str(data.get("trackId") or data.get("trackKey") or path.stem),
        "engine": engine,
        "audioSource": audio_src,
        "pipelineVersion": pipeline_ver or "pre-wave9",
        "isWave9": is_wave9,
        "lineCount": len(lines),
        "collapsedCount": len(collapsed_examples),
        "crushedWordsCount": crushed_words,
        "fallbackLinesCount": fallback_lines,
        "leakedFallbackConfCount": leaked_fallback_conf,
        "maxLineCps": round(max_cps, 2),
        "anomalyScore": round(anomaly_score, 1),
        "examples": [
            {"at": _fmt_ms(ts), "text": txt, "cps": round(c, 1)}
            for ts, txt, c in collapsed_examples[:3]
        ],
    }


def scan_cache_directory(cache_dir: Path) -> List[Dict[str, Any]]:
    if not cache_dir.exists() or not cache_dir.is_dir():
        return []
    results: List[Dict[str, Any]] = []
    for entry in sorted(cache_dir.iterdir()):
        if not entry.is_file():
            continue
        name = entry.name
        if not name.endswith(".json"):
            continue
        if name.endswith(".prev.json") or ".tmp" in name:
            continue
        try:
            data = json.loads(entry.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(data, dict) or not isinstance(data.get("lines"), list):
            continue
        results.append(audit_cache_entry(entry, data))
    return results


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Read-only Wave 9 audit for cached AI Word-Sync JSON files."
    )
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=default_cache_dir(),
        help="Path to lyric-sync cache directory (default: ~/.cache/999-vault/lyric-sync)",
    )
    parser.add_argument(
        "--top",
        type=int,
        default=15,
        help="Number of worst tracks to print (default: 15)",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit JSON summary instead of plain text report",
    )
    args = parser.parse_args(argv)

    records = scan_cache_directory(args.cache_dir)
    up_to_date = sum(1 for r in records if r["isWave9"])
    outdated = len(records) - up_to_date
    ranked = sorted(records, key=lambda r: (-r["anomalyScore"], r["file"]))
    top_n = ranked[: max(0, int(args.top))]

    if args.json:
        print(
            json.dumps(
                {
                    "cacheDir": str(args.cache_dir),
                    "total": len(records),
                    "upToDateWave9": up_to_date,
                    "outdatedPreWave9": outdated,
                    "top": top_n,
                },
                indent=2,
            )
        )
        return 0

    print(f"999 Vault Word-Sync Audit (read-only) — {args.cache_dir}")
    print(f"Collapsed threshold: <{COLLAPSED_MIN_DUR_MS}ms or >{COLLAPSED_MAX_CPS:.0f} chars/sec")
    if not records:
        print("No cached word-sync JSON files found.")
    else:
        print(f"Showing top {len(top_n)} of {len(records)} cached files:\n")
        for idx, r in enumerate(top_n, start=1):
            warn = " [FULL_MIX]" if r["audioSource"] == "full_mix" else ""
            leak = f" leaked={r['leakedFallbackConfCount']}" if r["leakedFallbackConfCount"] else ""
            print(
                f"{idx:2d}. {r['file']} ({r['engine']} | {r['audioSource']} | {r['pipelineVersion']}){warn}"
            )
            print(
                f"    score={r['anomalyScore']} collapsed={r['collapsedCount']} "
                f"crushed={r['crushedWordsCount']} fallback={r['fallbackLinesCount']}{leak} "
                f"max_cps={r['maxLineCps']}"
            )
            for ex in r["examples"]:
                print(f"      -> {ex['at']} ({ex['cps']} cps): {ex['text']}")
    print(f"\nUp-to-date (Wave 9): {up_to_date} | Outdated (pre-Wave 9): {outdated}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
