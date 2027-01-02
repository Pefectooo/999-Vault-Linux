"""Wave 9 acoustic DSP refinement, physical sanity gates & two-pass drift audit.

- Pure-stdlib sanity gates, syllable estimator, syllable/pause/energy fallback,
  two-pass global/local residual drift & outlier island detection, and strict
  monotonicity/non-overlap enforcement (runnable without NumPy).
- Vectorized pure-NumPy acoustic envelope & boundary refinement (25ms Hann
  window, 10ms hop / 100 fps) with dedicated `raw_vocals` (primary) and
  `full_mix` (defensive fallback) profiles.

Zero new dependencies: uses `numpy` only when already present in the runtime
venv (ROCm word-sync-venv ships numpy 2.5.5).
"""

from __future__ import annotations

import math
import re
import statistics
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Tuple

try:
    import numpy as np  # type: ignore
    HAS_NUMPY = True
except Exception:  # pragma: no cover - container fallback when numpy absent
    np = None  # type: ignore
    HAS_NUMPY = False

PIPELINE_VERSION = "wave9"
SAMPLE_RATE = 16000
FRAME_WIN_MS = 25
FRAME_HOP_MS = 10  # 100 fps

# Named physical sanity gate constants
COLLAPSED_MIN_DUR_MS = 350
COLLAPSED_MIN_WORDS = 3
COLLAPSED_MIN_CHARS = 12
COLLAPSED_MAX_CPS = 32.0
CRUSHED_2SYL_MIN_MS = 40
CRUSHED_6CHAR_MIN_MS = 60
STACKED_MIN_MS = 20
EDGE_CLAMP_MS = 15
EDGE_CLAMP_LOW_MARGIN = 0.25
OUTLIER_DRIFT_MS = 1200
GLOBAL_CONF_MIN = 0.30
NEIGHBOR_RADIUS = 6
SUSTAIN_MICRO_GAP_MS = 180
SUSTAIN_SEAM_MS = 8
DEGENERATE_MIN_WORD_MS = 25
NEXT_BOUNDARY_GUARD_MS = 20

_VOWEL_GROUP_RE = re.compile(r"[aeiouy]+", re.IGNORECASE)
_ALPHA_RE = re.compile(r"[a-zA-Z]+")


@dataclass(frozen=True)
class DspProfile:
    """Acoustic DSP thresholds tuned for separated vocals vs full mix."""

    name: str
    bandpass_lo_hz: float
    bandpass_hi_hz: float
    floor_drop_db: float
    floor_abs_min_db: float
    tail_drop_below_peak_db: float
    hangover_ms: int
    reverb_plateau_ms: int
    reverb_plateau_band_db: float
    max_final_tail_ext_ms: int
    max_internal_tail_ext_ms: int
    onset_snap_back_ms: int
    onset_rise_db: float
    adlib_reattack_rise_db: float
    subbass_stop_ratio: Optional[float] = None
    transient_rise_db: Optional[float] = None


DSP_PROFILES: Dict[str, DspProfile] = {
    "raw_vocals": DspProfile(
        name="raw_vocals",
        bandpass_lo_hz=200.0,
        bandpass_hi_hz=3800.0,
        floor_drop_db=36.0,
        floor_abs_min_db=-48.0,
        tail_drop_below_peak_db=20.0,
        hangover_ms=50,
        reverb_plateau_ms=180,
        reverb_plateau_band_db=3.0,
        max_final_tail_ext_ms=750,
        max_internal_tail_ext_ms=280,
        onset_snap_back_ms=140,
        onset_rise_db=6.0,
        adlib_reattack_rise_db=7.5,
        subbass_stop_ratio=None,
        transient_rise_db=None,
    ),
    "full_mix": DspProfile(
        name="full_mix",
        bandpass_lo_hz=300.0,
        bandpass_hi_hz=3400.0,
        floor_drop_db=28.0,
        floor_abs_min_db=-42.0,
        tail_drop_below_peak_db=16.0,
        hangover_ms=35,
        reverb_plateau_ms=130,
        reverb_plateau_band_db=2.5,
        max_final_tail_ext_ms=360,
        max_internal_tail_ext_ms=160,
        onset_snap_back_ms=95,
        onset_rise_db=7.5,
        adlib_reattack_rise_db=8.5,
        subbass_stop_ratio=2.2,
        transient_rise_db=10.0,
    ),
}


def resolve_dsp_profile_name(audio_source: Optional[str]) -> str:
    """Map an alignment audio source string to its Wave 9 DSP profile name."""
    src = str(audio_source or "").strip().lower()
    if src in ("vocals_dry", "vocals", "raw_vocals", "vocals_stem", "stem_vocals"):
        return "raw_vocals"
    return "full_mix"


def get_dsp_profile(audio_source_or_profile: Optional[str]) -> DspProfile:
    if audio_source_or_profile in DSP_PROFILES:
        return DSP_PROFILES[str(audio_source_or_profile)]
    return DSP_PROFILES[resolve_dsp_profile_name(audio_source_or_profile)]


def estimate_word_syllables(word: str) -> int:
    """Lightweight English/rap syllable estimator (pure stdlib, always >= 1 for words)."""
    letters = "".join(_ALPHA_RE.findall(str(word or ""))).lower()
    if not letters:
        return 1
    if len(letters) <= 3:
        return 1
    groups = _VOWEL_GROUP_RE.findall(letters)
    count = len(groups)
    # Silent trailing 'e' heuristic (unless -le like "little" or "bottle")
    if letters.endswith("e") and not letters.endswith(("le", "ee", "ye")) and count > 1:
        count -= 1
    if letters.endswith("es") and not letters.endswith(("ses", "zes", "ches", "shes", "xes")) and count > 1:
        count -= 1
    if letters.endswith("ed") and not letters.endswith(("ted", "ded")) and count > 1:
        count -= 1
    return max(1, count)


def _punctuation_pause_weight(word: str) -> float:
    w = str(word or "").strip()
    if w.endswith(("...", "…")):
        return 0.65
    if w.endswith((".", "?", "!")):
        return 0.55
    if w.endswith((",", ";", ":")):
        return 0.35
    if w.endswith(("—", "–", "-")):
        return 0.2
    return 0.0


def _line_char_count(line: Dict[str, Any]) -> int:
    words = line.get("words") or []
    if words:
        return sum(len(str(w.get("text", "")).strip()) for w in words)
    return len(str(line.get("text", "")).replace(" ", ""))


def audit_line_sanity(
    line: Dict[str, Any],
    *,
    window_start_ms: Optional[int] = None,
    window_end_ms: Optional[int] = None,
) -> Dict[str, Any]:
    """Check one aligned line against named Wave 9 physical sanity gates."""
    words = line.get("words") or []
    start_ms = int(line.get("startMs", 0) or 0)
    end_ms = int(line.get("endMs", start_ms) or start_ms)
    dur_ms = max(0, end_ms - start_ms)
    word_count = len(words)
    char_count = _line_char_count(line)
    cps = (char_count / (dur_ms / 1000.0)) if dur_ms > 0 else (999.0 if char_count > 0 else 0.0)

    flags: List[str] = []
    collapsed = False
    if (
        word_count >= COLLAPSED_MIN_WORDS or char_count >= COLLAPSED_MIN_CHARS
    ) and dur_ms < COLLAPSED_MIN_DUR_MS:
        collapsed = True
        flags.append("collapsed_duration")
    if char_count >= 6 and cps > COLLAPSED_MAX_CPS:
        collapsed = True
        flags.append("collapsed_cps")

    crushed_words = 0
    stacked_words = 0
    edge_clamped = False
    overlap_error = False

    prev_start: Optional[int] = None
    for idx, w in enumerate(words):
        ws = int(w.get("startMs", start_ms) or 0)
        we = int(w.get("endMs", ws) or ws)
        wdur = max(0, we - ws)
        wtext = str(w.get("text", "")).strip()
        syl = estimate_word_syllables(wtext)
        clean_len = len("".join(_ALPHA_RE.findall(wtext)))

        if prev_start is not None and ws < prev_start:
            overlap_error = True
        prev_start = ws

        if (syl >= 2 and wdur < CRUSHED_2SYL_MIN_MS) or (clean_len >= 6 and wdur < CRUSHED_6CHAR_MIN_MS):
            crushed_words += 1
        if wdur < STACKED_MIN_MS and len(words) >= 2:
            stacked_words += 1

        # Edge-clamped anchor check against search window boundaries
        conf = w.get("confidence")
        conf_val = float(conf) if isinstance(conf, (int, float)) else 0.0
        if idx == 0 and window_start_ms is not None:
            if abs(ws - int(window_start_ms)) <= EDGE_CLAMP_MS and conf_val < EDGE_CLAMP_LOW_MARGIN:
                edge_clamped = True
        if idx == len(words) - 1 and window_end_ms is not None:
            if abs(we - int(window_end_ms)) <= EDGE_CLAMP_MS and conf_val < EDGE_CLAMP_LOW_MARGIN:
                edge_clamped = True

    if crushed_words > 0:
        flags.append("crushed_words")
    if stacked_words >= 2:
        flags.append("stacked_words")
    if edge_clamped:
        flags.append("edge_clamped")
    if overlap_error:
        flags.append("overlap_error")

    # Sanity score: higher is better (0..100)
    score = 100.0
    if collapsed:
        score -= 50.0
    score -= min(30.0, crushed_words * 8.0)
    score -= min(20.0, max(0, stacked_words - 1) * 6.0)
    if edge_clamped:
        score -= 18.0
    if overlap_error:
        score -= 25.0
    if cps > 24.0:
        score -= min(15.0, (cps - 24.0) * 1.5)
    conf_line = line.get("confidence")
    if isinstance(conf_line, (int, float)) and conf_line > 0:
        score += min(10.0, float(conf_line) * 10.0)

    return {
        "ok": not (collapsed or edge_clamped or overlap_error or stacked_words >= 2),
        "collapsed": collapsed,
        "crushed_words": crushed_words,
        "stacked_words": stacked_words,
        "edge_clamped": edge_clamped,
        "overlap_error": overlap_error,
        "cps": round(cps, 2),
        "dur_ms": dur_ms,
        "flags": flags,
        "score": round(score, 2),
    }


def distribute_words_energy_syllable(
    display_words: Sequence[str],
    start_ms: int,
    end_ms: int,
    *,
    rms_db: Optional[Sequence[float]] = None,
    rms_start_ms: int = 0,
    rms_hop_ms: int = FRAME_HOP_MS,
) -> List[Dict[str, Any]]:
    """Distribute fallback word timings by syllable + pause weight + optional energy.

    ALWAYS emits `confidence: None` and `stage: 'energy_syllable_fallback'` so
    Stage-1 Whisper probability can never leak onto fallback words.
    """
    n = len(display_words)
    if n == 0:
        return []
    safe_start = int(start_ms)
    safe_end = max(safe_start + max(n * 20, 120), int(end_ms))
    total_dur = max(1, safe_end - safe_start)

    # Optionally focus active speech window from energy envelope (pure stdlib)
    eff_start, eff_end = safe_start, safe_end
    if rms_db and rms_hop_ms > 0:
        i0 = max(0, int((safe_start - rms_start_ms) / rms_hop_ms))
        i1 = min(len(rms_db), int(math.ceil((safe_end - rms_start_ms) / rms_hop_ms)))
        if i1 - i0 >= 6:
            seg = [float(v) for v in rms_db[i0:i1]]
            s_sorted = sorted(seg)
            p20 = s_sorted[int(0.20 * (len(s_sorted) - 1))]
            p90 = s_sorted[int(0.90 * (len(s_sorted) - 1))]
            thresh = max(p20 + 6.0, p90 - 26.0, -48.0)
            active = [k for k, v in enumerate(seg) if v >= thresh]
            if active and (active[-1] - active[0]) * rms_hop_ms >= max(160, int(0.35 * total_dur)):
                eff_start = max(safe_start, rms_start_ms + (i0 + active[0]) * rms_hop_ms)
                eff_end = min(safe_end, rms_start_ms + (i0 + active[-1] + 1) * rms_hop_ms)
                total_dur = max(n * 20, eff_end - eff_start)

    weights = []
    pauses = []
    for idx, w in enumerate(display_words):
        syl = estimate_word_syllables(w)
        chars = max(1, len("".join(_ALPHA_RE.findall(str(w)))))
        w_dur = float(syl) * 0.72 + min(4.0, chars / 4.0) * 0.28
        pause = _punctuation_pause_weight(w) if idx < n - 1 else 0.0
        weights.append(max(0.35, w_dur))
        pauses.append(pause)

    total_weight = sum(weights) + sum(pauses)
    if total_weight <= 0:
        total_weight = float(n)

    cursor = float(eff_start)
    out: List[Dict[str, Any]] = []
    for idx, w in enumerate(display_words):
        word_span = (weights[idx] / total_weight) * total_dur
        pause_span = (pauses[idx] / total_weight) * total_dur
        ws = int(round(cursor))
        we = int(round(cursor + word_span))
        if idx == n - 1:
            we = max(ws + 1, int(eff_end))
        elif we <= ws:
            we = ws + 1
        out.append({
            "text": str(w),
            "startMs": ws,
            "endMs": we,
            "confidence": None,
            "rawStartMs": ws,
            "rawEndMs": we,
            "source": "energy_syllable_fallback",
        })
        cursor += word_span + pause_span
    return out


def compute_global_drift_offset_ms(lines: Sequence[Dict[str, Any]]) -> float:
    """Estimate constant track-level offset median(alignedStart - lrcStart).

    Only uses reasonably confident non-fallback lines so outliers don't skew it.
    """
    deltas: List[float] = []
    for ln in lines:
        stage = str(ln.get("alignmentStage") or ln.get("source") or "")
        if stage in ("fallback_linear", "energy_syllable_fallback"):
            continue
        lrc_s = ln.get("lrcStartMs")
        if lrc_s is None:
            continue
        conf = ln.get("confidence")
        if isinstance(conf, (int, float)) and conf < GLOBAL_CONF_MIN:
            continue
        deltas.append(float(ln.get("startMs", 0)) - float(lrc_s))
    if len(deltas) < 3:
        # Relax confidence gate if track has sparse confident lines
        deltas = [
            float(ln.get("startMs", 0)) - float(ln.get("lrcStartMs", 0))
            for ln in lines
            if ln.get("lrcStartMs") is not None
            and str(ln.get("alignmentStage") or ln.get("source") or "")
            not in ("fallback_linear", "energy_syllable_fallback")
        ]
    if not deltas:
        return 0.0
    return float(statistics.median(deltas))


def detect_drift_outliers(
    lines: Sequence[Dict[str, Any]],
    *,
    neighbor_radius: int = NEIGHBOR_RADIUS,
    drift_threshold_ms: int = OUTLIER_DRIFT_MS,
) -> Dict[str, Any]:
    """Two-pass global/local residual drift & outlier island detector.

    Subtracted global median ensures constant whole-track offsets never trigger
    false outliers. Returns safe neighbor-gap bounds for Pass 2 targeted rescue.
    """
    n = len(lines)
    global_offset_ms = compute_global_drift_offset_ms(lines)
    outliers: List[Dict[str, Any]] = []

    def is_confident(idx: int) -> bool:
        ln = lines[idx]
        stage = str(ln.get("alignmentStage") or ln.get("source") or "")
        if stage in ("fallback_linear", "energy_syllable_fallback"):
            return False
        conf = ln.get("confidence")
        if isinstance(conf, (int, float)) and conf < GLOBAL_CONF_MIN:
            return False
        sanity = audit_line_sanity(ln)
        if not sanity["ok"]:
            return False
        if ln.get("lrcStartMs") is not None:
            raw_delta = float(ln.get("startMs", 0)) - float(ln.get("lrcStartMs", 0))
            if abs(raw_delta - global_offset_ms) > drift_threshold_ms * 1.25:
                return False
        return True

    conf_mask = [is_confident(i) for i in range(n)]

    for i, ln in enumerate(lines):
        reasons: List[str] = []
        sanity = audit_line_sanity(ln)
        if sanity["collapsed"]:
            reasons.append("collapsed")
        if sanity["edge_clamped"]:
            reasons.append("edge_clamped")
        if sanity["overlap_error"]:
            reasons.append("overlap_error")

        # Impossible cross-line overlap
        if i > 0 and int(ln.get("startMs", 0)) < int(lines[i - 1].get("startMs", 0)):
            reasons.append("cross_line_overlap")

        # Residual drift vs ±neighbor_radius confident lines
        lrc_s = ln.get("lrcStartMs")
        if lrc_s is not None:
            raw_delta = float(ln.get("startMs", 0)) - float(lrc_s)
            neighbor_deltas = [
                float(lines[j].get("startMs", 0)) - float(lines[j].get("lrcStartMs", 0))
                for j in range(max(0, i - neighbor_radius), min(n, i + neighbor_radius + 1))
                if j != i and conf_mask[j] and lines[j].get("lrcStartMs") is not None
            ]
            local_baseline = (
                float(statistics.median(neighbor_deltas))
                if len(neighbor_deltas) >= 2
                else global_offset_ms
            )
            residual_ms = raw_delta - local_baseline
            if abs(residual_ms) > drift_threshold_ms:
                reasons.append(f"drift_{int(round(residual_ms))}ms")

        # Weak margin / fallback lines also qualify if flanked by confident neighbors
        stage = str(ln.get("alignmentStage") or ln.get("source") or "")
        conf = ln.get("confidence")
        if stage in ("fallback_linear", "energy_syllable_fallback"):
            reasons.append("fallback_line")
        elif isinstance(conf, (int, float)) and conf < 0.18:
            reasons.append("weak_margin")

        if reasons:
            # Find safe neighbor gap bounds
            left_idx = next((j for j in range(i - 1, -1, -1) if conf_mask[j]), None)
            right_idx = next((j for j in range(i + 1, n) if conf_mask[j]), None)
            gap_start_ms = (
                int(lines[left_idx].get("endMs", 0)) + 20
                if left_idx is not None
                else max(0, int(ln.get("lrcStartMs") or ln.get("startMs", 0)) - 2000)
            )
            if right_idx is not None:
                gap_end_ms = int(lines[right_idx].get("startMs", 0)) - 20
            else:
                base_end = int(ln.get("lrcEndMs") or ln.get("endMs", gap_start_ms + 3000))
                gap_end_ms = max(gap_start_ms + 400, base_end + 2000)
            outliers.append({
                "index": i,
                "reasons": reasons,
                "gap_start_ms": max(0, gap_start_ms),
                "gap_end_ms": max(gap_start_ms + 250, gap_end_ms),
            })

    return {
        "global_offset_ms": round(global_offset_ms, 1),
        "confident_count": sum(1 for v in conf_mask if v),
        "outliers": outliers,
    }


def enforce_monotonic_non_overlap(lines: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Guarantee strict monotonic, non-overlapping words and lines in-place."""
    prev_line_end = 0
    for idx, ln in enumerate(lines):
        words = ln.get("words") or []
        if not words:
            s = max(prev_line_end, int(ln.get("startMs", prev_line_end) or 0))
            e = max(s, int(ln.get("endMs", s) or s))
            ln["startMs"] = s
            ln["endMs"] = e
            prev_line_end = e
            continue

        # Sort? Never reorder display words — clamp monotonically forward.
        cur = max(prev_line_end, int(words[0].get("startMs", ln.get("startMs", prev_line_end)) or 0))
        for wi, w in enumerate(words):
            ws = max(cur, int(w.get("startMs", cur) or cur))
            we = int(w.get("endMs", ws) or ws)
            if we <= ws:
                we = ws + 1
            w["startMs"] = ws
            w["endMs"] = we
            cur = we

        ln_start = words[0]["startMs"]
        ln_end = words[-1]["endMs"]

        # Clamp strictly before next line's raw start if available and sane
        if idx + 1 < len(lines):
            next_start = int(lines[idx + 1].get("startMs", 0) or 0)
            if next_start > ln_start + len(words) and ln_end > next_start:
                cap = next_start
                scale_end = ln_end
                if scale_end > ln_start:
                    ratio = max(0.05, (cap - ln_start) / float(scale_end - ln_start))
                    cur2 = ln_start
                    for wi, w in enumerate(words):
                        rel_s = int(round((w["startMs"] - ln_start) * ratio))
                        rel_e = int(round((w["endMs"] - ln_start) * ratio))
                        ws = max(cur2, ln_start + rel_s)
                        we = max(ws + 1, ln_start + rel_e)
                        if wi == len(words) - 1:
                            we = max(ws + 1, cap)
                        w["startMs"] = ws
                        w["endMs"] = we
                        cur2 = we
                    ln_end = words[-1]["endMs"]

        ln["startMs"] = ln_start
        ln["endMs"] = max(ln_start + 1, ln_end)
        prev_line_end = ln["endMs"]
    return lines


@dataclass
class VocalEnvelope:
    """Vectorized 100 fps acoustic energy envelope derived from 16 kHz mono PCM."""

    profile: DspProfile
    hop_ms: int
    start_ms: int
    vocal_db: Any  # np.ndarray (float32)
    full_db: Any   # np.ndarray (float32)
    sub_db: Any    # np.ndarray (float32)
    track_p10_db: float
    vocal_peak_p90_db: float
    effective_floor_db: float
    num_frames: int

    def ms_to_frame(self, ms: float) -> int:
        if self.num_frames <= 0:
            return 0
        idx = int(round((ms - self.start_ms) / float(self.hop_ms)))
        return max(0, min(self.num_frames - 1, idx))

    def frame_to_ms(self, idx: int) -> int:
        return int(round(self.start_ms + idx * self.hop_ms))


def compute_vocal_envelope_numpy(
    samples: Any,
    *,
    sr: int = SAMPLE_RATE,
    profile_name: str = "raw_vocals",
    start_ms: int = 0,
    win_ms: int = FRAME_WIN_MS,
    hop_ms: int = FRAME_HOP_MS,
) -> Optional[VocalEnvelope]:
    """Compute vectorized bandpass vocal + sub-bass + full-band dB envelopes.

    Uses zero Python loops over samples via `np.lib.stride_tricks.sliding_window_view`
    and `np.fft.rfft`. Returns None cleanly if NumPy is unavailable or audio is empty.
    """
    if not HAS_NUMPY or samples is None:
        return None
    x = np.asarray(samples, dtype=np.float32).reshape(-1)
    if x.size == 0:
        return None

    profile = get_dsp_profile(profile_name)
    win_len = max(64, int(round(sr * win_ms / 1000.0)))
    hop_len = max(32, int(round(sr * hop_ms / 1000.0)))

    if x.size < win_len:
        x = np.pad(x, (0, win_len - x.size), mode="constant")

    # Vectorized framing (zero Python sample loop)
    frames = np.lib.stride_tricks.sliding_window_view(x, win_len)[::hop_len]
    if frames.shape[0] == 0:
        return None

    hann = np.hanning(win_len).astype(np.float32)
    windowed = frames * hann[None, :]
    spec = np.fft.rfft(windowed, axis=1)
    power = (spec.real * spec.real + spec.imag * spec.imag).astype(np.float32)
    freqs = np.fft.rfftfreq(win_len, d=1.0 / float(sr))

    vocal_mask = (freqs >= profile.bandpass_lo_hz) & (freqs <= profile.bandpass_hi_hz)
    sub_mask = (freqs >= 40.0) & (freqs <= 160.0)
    full_mask = freqs >= 40.0

    # Normalize power per bin count so dB scale approximates RMS dBFS
    norm_factor = float(np.sum(hann * hann) + 1e-12)
    vocal_e = np.mean(power[:, vocal_mask], axis=1) / norm_factor if np.any(vocal_mask) else np.zeros(frames.shape[0], dtype=np.float32)
    sub_e = np.mean(power[:, sub_mask], axis=1) / norm_factor if np.any(sub_mask) else np.zeros(frames.shape[0], dtype=np.float32)
    full_e = np.mean(power[:, full_mask], axis=1) / norm_factor if np.any(full_mask) else np.zeros(frames.shape[0], dtype=np.float32)

    eps = np.float32(1e-10)
    vocal_db = (10.0 * np.log10(np.maximum(vocal_e, eps))).astype(np.float32)
    sub_db = (10.0 * np.log10(np.maximum(sub_e, eps))).astype(np.float32)
    full_db = (10.0 * np.log10(np.maximum(full_e, eps))).astype(np.float32)

    # Dynamic silence-floor trap guard
    track_p10_db = float(np.percentile(vocal_db, 10))
    vocal_peak_p90_db = float(np.percentile(vocal_db, 90))
    effective_floor_db = max(
        track_p10_db,
        vocal_peak_p90_db - profile.floor_drop_db,
        profile.floor_abs_min_db,
    )

    return VocalEnvelope(
        profile=profile,
        hop_ms=hop_ms,
        start_ms=int(start_ms),
        vocal_db=vocal_db,
        full_db=full_db,
        sub_db=sub_db,
        track_p10_db=track_p10_db,
        vocal_peak_p90_db=vocal_peak_p90_db,
        effective_floor_db=effective_floor_db,
        num_frames=int(vocal_db.shape[0]),
    )


def _find_onset_snap_back_ms(
    env: VocalEnvelope,
    cur_start_ms: int,
    min_allowed_ms: int,
    max_snap_ms: int,
) -> int:
    """Walk backward up to max_snap_ms to catch soft vowel/fricative attacks."""
    profile = env.profile
    floor_db = env.effective_floor_db
    target_start = max(min_allowed_ms, cur_start_ms - max_snap_ms)
    if target_start >= cur_start_ms:
        return cur_start_ms

    f_cur = env.ms_to_frame(cur_start_ms)
    f_min = env.ms_to_frame(target_start)
    if f_min >= f_cur:
        return cur_start_ms

    # Require energy around current start to be meaningfully above floor OR rising just before
    f_look = min(env.num_frames - 1, f_cur + 4)
    local_peak = float(np.max(env.vocal_db[f_cur : f_look + 1]))
    onset_thresh = max(floor_db + profile.onset_rise_db, local_peak - profile.tail_drop_below_peak_db)

    best_frame = f_cur
    # Stop walking backward as soon as we hit 2 consecutive frames below onset_thresh
    below_run = 0
    for f in range(f_cur - 1, f_min - 1, -1):
        val = float(env.vocal_db[f])
        # On full_mix, abort backward snap if sub-bass heavily dominates
        if profile.subbass_stop_ratio is not None:
            sub_ratio_db = float(env.sub_db[f] - env.vocal_db[f])
            if sub_ratio_db > 10.0 * math.log10(profile.subbass_stop_ratio):
                break
        if val >= onset_thresh:
            best_frame = f
            below_run = 0
        else:
            below_run += 1
            if below_run >= 2:
                break

    snapped = max(min_allowed_ms, env.frame_to_ms(best_frame))
    return snapped if snapped < cur_start_ms else cur_start_ms


def _find_tail_end_ms(
    env: VocalEnvelope,
    word_start_ms: int,
    word_end_ms: int,
    max_allowed_end_ms: int,
    max_ext_ms: int,
) -> int:
    """Extend a word end across ringing vocal tails while guarding reverb/bleed/beats."""
    profile = env.profile
    hard_cap_ms = min(max_allowed_end_ms, word_end_ms + max_ext_ms)
    if hard_cap_ms <= word_end_ms:
        return word_end_ms

    f_ws = env.ms_to_frame(word_start_ms)
    f_we = env.ms_to_frame(word_end_ms)
    f_cap = env.ms_to_frame(hard_cap_ms)
    if f_cap <= f_we:
        return word_end_ms

    word_slice = env.vocal_db[f_ws : max(f_ws + 1, f_we + 1)]
    word_peak_db = float(np.max(word_slice))
    if word_peak_db <= env.effective_floor_db + 2.0:
        # Word itself is near silence — do not artificially extend silence
        return word_end_ms

    stop_db = max(env.effective_floor_db, word_peak_db - profile.tail_drop_below_peak_db)
    plateau_frames = max(3, int(round(profile.reverb_plateau_ms / float(env.hop_ms))))
    sub_limit_db = (
        10.0 * math.log10(profile.subbass_stop_ratio)
        if profile.subbass_stop_ratio is not None
        else None
    )

    last_active_frame = f_we
    min_after_dip = float(env.vocal_db[f_we])
    plateau_count = 0
    plateau_anchor = float(env.vocal_db[f_we])
    prev_full_db = float(env.full_db[f_we])
    dipped_below_peak = False

    for f in range(f_we + 1, f_cap + 1):
        v_db = float(env.vocal_db[f])
        full_db = float(env.full_db[f])

        # Stop if below dynamic vocal floor or tail drop threshold
        if v_db < stop_db:
            break

        # Full-mix guard: sub-bass dominance or sharp percussive transient
        if sub_limit_db is not None and (float(env.sub_db[f]) - v_db) > sub_limit_db:
            break
        if profile.transient_rise_db is not None and (full_db - prev_full_db) > profile.transient_rise_db:
            break
        prev_full_db = full_db

        # Ad-lib / next-syllable re-attack stop guard:
        # if energy dipped by >= 6 dB and then jumped back up sharply, stop before the new attack.
        if v_db < word_peak_db - 6.0:
            dipped_below_peak = True
            if v_db < min_after_dip:
                min_after_dip = v_db
        if dipped_below_peak and (v_db - min_after_dip) >= profile.adlib_reattack_rise_db:
            break

        # Reverb/delay plateau guard: energy stuck in a flat band instead of actively decaying
        if abs(v_db - plateau_anchor) <= profile.reverb_plateau_band_db and v_db < word_peak_db - 5.0:
            plateau_count += 1
            if plateau_count >= plateau_frames:
                break
        else:
            plateau_count = 0
            plateau_anchor = v_db

        last_active_frame = f

    if last_active_frame <= f_we:
        return word_end_ms
    extended = env.frame_to_ms(last_active_frame) + profile.hangover_ms
    return min(hard_cap_ms, max(word_end_ms, extended))


def _rebalance_degenerate_words(words: List[Dict[str, Any]], min_ms: int = DEGENERATE_MIN_WORD_MS) -> None:
    """Give ultra-short (<25ms) words minimal visible span by borrowing from neighbors."""
    n = len(words)
    if n < 2:
        return
    for i in range(n):
        w = words[i]
        ws = int(w["startMs"])
        we = int(w["endMs"])
        if we - ws >= min_ms:
            continue
        need = min_ms - (we - ws)
        # Prefer borrowing from the next word if it has plenty of slack
        if i + 1 < n:
            nw = words[i + 1]
            slack = int(nw["endMs"]) - int(nw["startMs"]) - (min_ms + 10)
            if slack > 0:
                give = min(need, slack)
                w["endMs"] = we + give
                nw["startMs"] = max(w["endMs"], int(nw["startMs"]) + give)
                need -= give
        if need > 0 and i > 0:
            pw = words[i - 1]
            slack = int(pw["endMs"]) - int(pw["startMs"]) - (min_ms + 10)
            if slack > 0:
                give = min(need, slack)
                pw["endMs"] = int(pw["endMs"]) - give
                w["startMs"] = max(pw["endMs"], ws - give)


def refine_lines_with_dsp(
    lines: List[Dict[str, Any]],
    env: Optional[VocalEnvelope],
) -> Dict[str, Any]:
    """Apply Wave 9 acoustic DSP onset snap-back, tail extension & micro-gap bridging.

    Returns summary metrics dictionary for cache metadata.
    """
    if env is None or not lines:
        return {
            "dspProfile": env.profile.name if env else "unknown",
            "tailExtendedCount": 0,
            "medianTailExtMs": 0,
            "onsetSnappedCount": 0,
            "medianOnsetSnapMs": 0,
        }

    profile = env.profile
    tail_exts: List[int] = []
    onset_snaps: List[int] = []

    for li, ln in enumerate(lines):
        words = ln.get("words") or []
        if not words:
            continue

        # Record raw aligner boundaries before DSP edits
        for w in words:
            w.setdefault("rawStartMs", int(w.get("startMs", 0)))
            w.setdefault("rawEndMs", int(w.get("endMs", w["startMs"])))

        prev_line_end = int(lines[li - 1].get("endMs", 0)) + 10 if li > 0 else 0
        next_line_start = (
            int(lines[li + 1].get("startMs", 0)) - NEXT_BOUNDARY_GUARD_MS
            if li + 1 < len(lines)
            else env.frame_to_ms(env.num_frames - 1)
        )

        # 1. Backward onset snap-back on line start word
        first_w = words[0]
        raw_s = int(first_w["startMs"])
        snapped_s = _find_onset_snap_back_ms(
            env, raw_s, max(0, prev_line_end), profile.onset_snap_back_ms
        )
        if snapped_s < raw_s:
            delta_s = raw_s - snapped_s
            first_w["startMs"] = snapped_s
            first_w["onsetSnappedMs"] = delta_s
            onset_snaps.append(delta_s)

        # 2. Internal word tail extension & sustain micro-gap bridging
        for wi in range(len(words) - 1):
            w = words[wi]
            nw = words[wi + 1]
            ws = int(w["startMs"])
            we = int(w["endMs"])
            ns = int(nw["startMs"])
            gap = ns - we
            if gap <= 0:
                continue

            # Bridge short sustained gaps when energy stays active above floor + 3 dB
            if gap <= SUSTAIN_MICRO_GAP_MS:
                f0 = env.ms_to_frame(we)
                f1 = env.ms_to_frame(ns)
                if f1 > f0:
                    mid_min = float(np.min(env.vocal_db[f0 : f1 + 1]))
                    if mid_min >= env.effective_floor_db + 3.0:
                        new_end = max(we, ns - SUSTAIN_SEAM_MS)
                        if new_end > we:
                            w["endMs"] = new_end
                            w["tailExtendedMs"] = int(w.get("tailExtendedMs", 0)) + (new_end - we)
                            continue

            # Conservative internal tail extension
            ext_end = _find_tail_end_ms(
                env,
                ws,
                we,
                max(we, ns - NEXT_BOUNDARY_GUARD_MS),
                profile.max_internal_tail_ext_ms,
            )
            if ext_end > we:
                w["endMs"] = ext_end
                w["tailExtendedMs"] = int(w.get("tailExtendedMs", 0)) + (ext_end - we)

        # 3. Line-final word tail extension (biggest real-world karaoke win)
        last_w = words[-1]
        l_ws = int(last_w["startMs"])
        l_we = int(last_w["endMs"])
        ext_last = _find_tail_end_ms(
            env,
            l_ws,
            l_we,
            max(l_we, next_line_start),
            profile.max_final_tail_ext_ms,
        )
        if ext_last > l_we:
            delta_e = ext_last - l_we
            last_w["endMs"] = ext_last
            last_w["tailExtendedMs"] = int(last_w.get("tailExtendedMs", 0)) + delta_e
            tail_exts.append(delta_e)

        # 4. Rebalance degenerate ultra-short words (< 25 ms)
        _rebalance_degenerate_words(words, DEGENERATE_MIN_WORD_MS)

        ln["startMs"] = int(words[0]["startMs"])
        ln["endMs"] = max(int(ln["startMs"]) + 1, int(words[-1]["endMs"]))
        ln["dspRefined"] = True
        ln["dspProfile"] = profile.name

    enforce_monotonic_non_overlap(lines)

    return {
        "dspProfile": profile.name,
        "tailExtendedCount": len(tail_exts),
        "medianTailExtMs": int(round(statistics.median(tail_exts))) if tail_exts else 0,
        "onsetSnappedCount": len(onset_snaps),
        "medianOnsetSnapMs": int(round(statistics.median(onset_snaps))) if onset_snaps else 0,
    }


def summarize_wave9_metrics(
    lines: Sequence[Dict[str, Any]],
    dsp_metrics: Optional[Dict[str, Any]] = None,
    *,
    pass2_rescued_count: int = 0,
) -> Dict[str, Any]:
    """Compute additive Wave 9 cache audit metrics from finalized lines."""
    compressed_lines = 0
    crushed_words = 0
    edge_clamped = 0
    energy_fallback = 0
    max_cps = 0.0

    for ln in lines:
        sanity = audit_line_sanity(ln)
        if sanity["collapsed"]:
            compressed_lines += 1
        crushed_words += int(sanity["crushed_words"])
        if sanity["edge_clamped"]:
            edge_clamped += 1
        if float(sanity["cps"]) > max_cps:
            max_cps = float(sanity["cps"])
        stage = str(ln.get("alignmentStage") or ln.get("source") or "")
        if stage in ("energy_syllable_fallback", "fallback_linear"):
            energy_fallback += 1

    dm = dsp_metrics or {}
    return {
        "pipelineVersion": PIPELINE_VERSION,
        "dspProfile": str(dm.get("dspProfile") or "unknown"),
        "compressedLinesCount": compressed_lines,
        "crushedWordsCount": crushed_words,
        "edgeClampedCount": edge_clamped,
        "pass2RescuedCount": int(pass2_rescued_count),
        "tailExtendedCount": int(dm.get("tailExtendedCount", 0)),
        "medianTailExtMs": int(dm.get("medianTailExtMs", 0)),
        "onsetSnappedCount": int(dm.get("onsetSnappedCount", 0)),
        "medianOnsetSnapMs": int(dm.get("medianOnsetSnapMs", 0)),
        "energyFallbackCount": energy_fallback,
        "maxLineCps": round(max_cps, 2),
    }
