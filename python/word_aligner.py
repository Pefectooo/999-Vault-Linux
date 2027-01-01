#!/usr/bin/env python3
"""
999 Vault — Offline MMS-300M CTC Forced Alignment Worker

Strictly offline, zero cloud/telemetry, zero sox/uroman dependency:
- Decodes audio once via `ffmpeg` argv subprocess to `<tmp>/mono16k.s16` (16 kHz mono s16le).
- Reads dynamic `vocab.json` & `preprocessor_config.json` directly from the local model dir.
- Runs gap-aware overlapping windows (`20s/30s/35s`, split on gaps > 6s, ±1.0–1.6s padding)
  with adjacent `left/right` context lines while emitting raw word spans EXCLUSIVELY for `coreLines`.
- Runs float32 Viterbi CTC forced alignment DP (even when GPU forward pass uses FP16/BF16).
- Communicates via flushed JSONL over `stdout`; logs strictly to `stderr`.
- Background daemon thread watches `stdin` EOF and exits cleanly if the parent crashes.
"""

from __future__ import annotations

import argparse
import array
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any, Dict, List, Optional, Sequence, Tuple

# =========================================================================
#  PYTHON ALIGNMENT WORKER — ENTER AT YOUR OWN RISK
# =========================================================================
#  DO NOT touch ROCm/PyTorch versions, venv wiring, CLI flags, or the
#  stdout JSONL contract unless you genuinely miss spending your entire
#  weekend recompiling wheels and arguing with GPU drivers.
#  Stdout is strictly for machine-readable JSONL. Put human yelling on stderr.
# =========================================================================

# Force strictly offline, telemetry-free HuggingFace / Transformers operation
# except during the explicit opt-in `--download-hybrid-models` CLI run.
if "--download-hybrid-models" not in sys.argv:
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
os.environ.setdefault("DO_NOT_TRACK", "1")
os.environ.setdefault("PYTHONUNBUFFERED", "1")

SAMPLE_RATE = 16000
MODE_CONFIG: Dict[str, Dict[str, int]] = {
    "fast": {"target_ms": 35000, "pad_ms": 1000},
    "balanced": {"target_ms": 30000, "pad_ms": 1200},
    "precision": {"target_ms": 20000, "pad_ms": 1600},
}
GAP_SPLIT_MS = 6000
CONTEXT_MAX_GAP_MS = 3000
NEG_INF = -1e30


def emit_json(payload: Dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=True, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def log_err(msg: str) -> None:
    sys.stderr.write(f"[word-aligner] {msg}\n")
    sys.stderr.flush()


def start_stdin_eof_watchdog(on_eof=None) -> threading.Event:
    """
    Background daemon thread monitoring stdin pipe closure so the worker exits immediately
    and releases GPU VRAM if Electron crashes or is SIGKILLed.
    """
    stop_event = threading.Event()

    def _watch() -> None:
        try:
            fd = sys.stdin.fileno()
            # Zero-wait wait isn't possible on blocking read without select; poll pipe EOF cleanly
            import select

            while not stop_event.is_set():
                r, _, _ = select.select([fd], [], [], 0.25)
                if r:
                    # Peek without consuming bytes by using recv/read only when we own stdin
                    break
        except Exception:
            pass
        if not stop_event.is_set() and on_eof is not None:
            on_eof()

    thread = threading.Thread(target=_watch, daemon=True, name="stdin-eof-watchdog")
    thread.start()
    return stop_event


def start_eof_monitor_thread() -> None:
    """
    For non-command modes or dedicated parent-death polling: exits if ppid becomes 1.
    """
    initial_ppid = os.getppid()

    def _poll_parent() -> None:
        while True:
            time.sleep(0.5)
            cur_ppid = os.getppid()
            if initial_ppid > 1 and cur_ppid != initial_ppid:
                log_err("Parent process exited; terminating worker to release VRAM.")
                os._exit(0)

    t = threading.Thread(target=_poll_parent, daemon=True, name="parent-watchdog")
    t.start()


def load_vocab_spec(vocab_dict: Dict[str, int]) -> Dict[str, Any]:
    """
    Dynamically reads blank, pad, unk, word separator, and character tokens from `vocab.json`.
    Works identically for MMS-300M (`<blank>: 0`, `<pad>: 1`, no `|`) and wav2vec2 (`<pad>: 0`, `|`).
    """
    blank_id: Optional[int] = None
    for cand in ("<blank>", "[PAD]", "<pad>"):
        if cand in vocab_dict and isinstance(vocab_dict[cand], int):
            blank_id = int(vocab_dict[cand])
            break
    if blank_id is None:
        blank_id = 0

    pad_id = int(vocab_dict.get("<pad>", blank_id))
    unk_id: Optional[int] = None
    for cand in ("<unk>", "[UNK]", "*"):
        if cand in vocab_dict and isinstance(vocab_dict[cand], int):
            unk_id = int(vocab_dict[cand])
            break

    word_sep_id: Optional[int] = None
    for cand in ("|", " "):
        if cand in vocab_dict and isinstance(vocab_dict[cand], int):
            word_sep_id = int(vocab_dict[cand])
            break

    char_to_id: Dict[str, int] = {}
    for k, v in vocab_dict.items():
        if isinstance(k, str) and len(k) == 1 and isinstance(v, int) and k not in ("|", "*", " "):
            char_to_id[k.lower()] = int(v)

    return {
        "blank_id": blank_id,
        "pad_id": pad_id,
        "unk_id": unk_id,
        "word_sep_id": word_sep_id,
        "char_to_id": char_to_id,
        "vocab_size": max(vocab_dict.values()) + 1 if vocab_dict else 0,
    }


def compute_frame_duration_ms(num_samples: int, num_frames: int, sample_rate: int = SAMPLE_RATE) -> float:
    if num_samples <= 0 or num_frames <= 0 or sample_rate <= 0:
        return 20.0
    duration_ms = (float(num_samples) / float(sample_rate)) * 1000.0
    return duration_ms / float(num_frames)


# Someone, somewhere, will inevitably feed this pure digital silence,
# a 0-sample slice, or a cursed rip with NaN samples. Returning safe
# fallback bounds beats crashing a 20-minute batch queue at 98%.
def normalize_waveform_16k(samples: Sequence[float], do_normalize: bool = True) -> List[float]:
    """
    Zero-mean / unit-variance waveform normalization matching `preprocessor_config.json`.
    Guards near-silence (`std < 1e-6`) against NaN / Inf by returning all zeros.
    """
    n = len(samples)
    if n == 0:
        return []
    if not do_normalize:
        out: List[float] = []
        for s in samples:
            v = float(s)
            out.append(v if math.isfinite(v) else 0.0)
        return out

    total = 0.0
    for s in samples:
        v = float(s)
        total += v if math.isfinite(v) else 0.0
    mean = total / float(n)

    var_sum = 0.0
    for s in samples:
        v = float(s)
        d = (v if math.isfinite(v) else 0.0) - mean
        var_sum += d * d
    std = math.sqrt(var_sum / float(n))
    if not math.isfinite(std) or std < 1e-6:
        return [0.0] * n

    inv_std = 1.0 / std
    return [((float(s) if math.isfinite(float(s)) else 0.0) - mean) * inv_std for s in samples]


# Loud 808s and crispy hi-hats love impersonating human vocal cords.
# We run a 10ms-hop / 20ms-window RMS dB envelope and hand it upstairs so
# TypeScript can guard p20 noise floors and trim reverb tails without
# chewing every soft 's', 'f', and 'h' right off the bloody word.
def compute_rms_db(
    samples: Sequence[float],
    hop_samples: int = 160,
    win_samples: int = 320,
    floor_db: float = -96.0,
) -> List[float]:
    n = len(samples)
    if n == 0 or hop_samples <= 0:
        return []
    out: List[float] = []
    pos = 0
    while pos < n:
        end = min(n, pos + max(1, win_samples))
        count = end - pos
        sq = 0.0
        for i in range(pos, end):
            v = float(samples[i])
            sq += v * v
        rms = math.sqrt(sq / float(count)) if count > 0 else 0.0
        if rms <= 1e-5:
            out.append(floor_db)
        else:
            db = 20.0 * math.log10(rms)
            out.append(round(max(floor_db, min(0.0, db)), 2))
        pos += hop_samples
    return out


def normalize_ctc_token_text(raw_text: str) -> str:
    """
    Pure Python text normalization helper mirroring TypeScript's CTC rules for
    standalone verification and raw-vocal regression checks:
    - Converts curly quotes/apostrophes to ASCII `'`.
    - Strips leading/trailing punctuation (`(),.;:!?—–-"[]`).
    - Normalizes lowercase slang `in'` endings (`Fightin'` -> `fightin`, `fuckin'` -> `fuckin`).
    - Preserves internal apostrophes (`I'd`, `can't`, `gotta`).
    """
    s = str(raw_text or "").strip()
    if not s:
        return ""
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("`", "'")
    s = s.replace("\u201c", '"').replace("\u201d", '"')
    s = s.strip(" \t\r\n\"()[]{}.,;:!?—–-/\\")
    if not s:
        return ""
    low = s.lower()
    if low.endswith("in'") and len(low) > 3:
        low = low[:-1]
    low = low.strip("'")
    return low


def clamp_line_pre_roll_drift(
    word_start_ms: float,
    word_end_ms: float,
    lrc_start_ms: float,
    is_raw_vocals: bool = False,
    max_early_ms: float = 380.0,
    target_lead_ms: float = 120.0,
    min_word_ms: float = 60.0,
) -> float:
    """
    Conservative pre-roll clamp for raw-vocal stems.
    Only trims when a line's opening word starts > `max_early_ms` before `lrc_start_ms`
    AND stretches across `lrc_start_ms - 100ms` (e.g. latching onto a dead gap or breath).
    Never alters acoustic CTC probabilities.
    """
    if not is_raw_vocals:
        return word_start_ms
    if word_start_ms < lrc_start_ms - max_early_ms and word_end_ms > lrc_start_ms - 100.0:
        return min(word_end_ms - min_word_ms, max(word_start_ms, lrc_start_ms - target_lead_ms))
    return word_start_ms


# Chunked sliding windows because stuffing an entire 18-minute session
# edit into one giant tensor is how you politely request an OOM funeral.
def build_gap_aware_windows(
    lines: List[Dict[str, Any]],
    mode: str = "balanced",
    priority_ms: Optional[int] = None,
    total_duration_ms: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """
    Groups non-skipped vocal lines into gap-aware overlapping alignment windows:
    - Splits whenever gap between consecutive vocal lines > 6s.
    - Target durations: fast=35s, balanced=30s, precision=20s; padding ±1.0–1.6s.
    - Attaches `leftContextLine` / `rightContextLine` if within <= 3.0s gap, while keeping
      `coreLineIndices` strictly disjoint (single-owner rule).
    - Reorders the window containing `priority_ms` first for instant playback UX.
    """
    cfg = MODE_CONFIG.get(mode, MODE_CONFIG["balanced"])
    target_ms = cfg["target_ms"]
    pad_ms = cfg["pad_ms"]

    vocal_lines = [ln for ln in lines if not ln.get("skipped", False)]
    vocal_lines.sort(key=lambda ln: (int(ln.get("lrcStartMs", 0)), int(ln.get("lineIndex", 0))))
    if not vocal_lines:
        return []

    groups: List[List[int]] = []
    cur: List[int] = [0]
    for pos in range(1, len(vocal_lines)):
        prev_ln = vocal_lines[pos - 1]
        cur_ln = vocal_lines[pos]
        first_ln = vocal_lines[cur[0]]
        gap = int(cur_ln.get("lrcStartMs", 0)) - int(prev_ln.get("lrcEndMs", prev_ln.get("lrcStartMs", 0)))
        span = int(cur_ln.get("lrcEndMs", cur_ln.get("lrcStartMs", 0))) - int(first_ln.get("lrcStartMs", 0))
        if gap > GAP_SPLIT_MS or span > target_ms:
            groups.append(cur)
            cur = [pos]
        else:
            cur.append(pos)
    if cur:
        groups.append(cur)

    windows: List[Dict[str, Any]] = []
    for g_idx, g_positions in enumerate(groups):
        first_pos = g_positions[0]
        last_pos = g_positions[-1]
        core_lines = [vocal_lines[p] for p in g_positions]
        core_indices = [int(ln["lineIndex"]) for ln in core_lines]

        left_ctx = None
        if first_pos > 0:
            cand = vocal_lines[first_pos - 1]
            gap_left = int(core_lines[0].get("lrcStartMs", 0)) - int(cand.get("lrcEndMs", cand.get("lrcStartMs", 0)))
            if gap_left <= CONTEXT_MAX_GAP_MS:
                left_ctx = cand

        right_ctx = None
        if last_pos + 1 < len(vocal_lines):
            cand = vocal_lines[last_pos + 1]
            gap_right = int(cand.get("lrcStartMs", 0)) - int(core_lines[-1].get("lrcEndMs", core_lines[-1].get("lrcStartMs", 0)))
            if gap_right <= CONTEXT_MAX_GAP_MS:
                right_ctx = cand

        all_lines = []
        if left_ctx is not None:
            all_lines.append(left_ctx)
        all_lines.extend(core_lines)
        if right_ctx is not None:
            all_lines.append(right_ctx)

        min_start = min(int(ln.get("lrcStartMs", 0)) for ln in all_lines)
        max_end = max(int(ln.get("lrcEndMs", ln.get("lrcStartMs", 0) + 1000)) for ln in all_lines)
        win_start = max(0, min_start - pad_ms)
        win_end = max_end + pad_ms
        if total_duration_ms is not None and total_duration_ms > 0:
            win_end = min(int(total_duration_ms), max(win_start + 500, win_end))

        windows.append(
            {
                "windowIndex": g_idx,
                "startMs": win_start,
                "endMs": win_end,
                "coreLineIndices": core_indices,
                "coreLines": core_lines,
                "leftContextLine": left_ctx,
                "rightContextLine": right_ctx,
                "allLines": all_lines,
            }
        )

    if priority_ms is not None:
        prio = int(priority_ms)
        hit_idx = None
        for idx, win in enumerate(windows):
            if win["startMs"] <= prio <= win["endMs"]:
                hit_idx = idx
                break
        if hit_idx is not None and hit_idx > 0:
            chosen = windows.pop(hit_idx)
            windows.insert(0, chosen)
            for new_i, w in enumerate(windows):
                w["windowIndex"] = new_i

    return windows


def tokenize_transcript_to_ctc(
    lines: List[Dict[str, Any]],
    vocab_spec: Dict[str, Any],
) -> Tuple[List[int], List[Dict[str, Any]]]:
    """
    Converts normalized lines & tokens into flat CTC token IDs and records the exact
    token-index span `(ctc_start, ctc_end)` for every spoken word across every line.
    """
    char_to_id: Dict[str, int] = vocab_spec["char_to_id"]
    word_sep_id: Optional[int] = vocab_spec["word_sep_id"]
    unk_id: Optional[int] = vocab_spec["unk_id"]

    token_ids: List[int] = []
    word_ranges: List[Dict[str, Any]] = []
    prev_was_word = False

    for line in lines:
        line_index = int(line["lineIndex"])
        for tok in line.get("tokens", []):
            if tok.get("isPunctuation", False):
                continue
            ctc_text = str(tok.get("ctcText", "")).strip().lower()
            if not ctc_text:
                continue

            subwords = [sw for sw in ctc_text.split() if sw]
            tok_ids: List[int] = []
            for sw_i, sw in enumerate(subwords):
                sw_ids: List[int] = []
                for ch in sw:
                    if ch in char_to_id:
                        sw_ids.append(char_to_id[ch])
                    elif unk_id is not None:
                        sw_ids.append(unk_id)
                if not sw_ids:
                    continue
                if sw_i > 0 and word_sep_id is not None and tok_ids:
                    tok_ids.append(word_sep_id)
                tok_ids.extend(sw_ids)

            if not tok_ids:
                continue

            if prev_was_word and word_sep_id is not None:
                token_ids.append(word_sep_id)

            ctc_start = len(token_ids)
            token_ids.extend(tok_ids)
            ctc_end = len(token_ids)
            prev_was_word = True

            word_ranges.append(
                {
                    "lineIndex": line_index,
                    "wordIndex": int(tok["index"]),
                    "text": str(tok.get("originalText", ctc_text)),
                    "ctcStart": ctc_start,
                    "ctcEnd": ctc_end,
                }
            )

    return token_ids, word_ranges


def ctc_viterbi_align_float32(
    log_probs: Sequence[Sequence[float]],
    token_ids: Sequence[int],
    blank_id: int,
    word_ranges: Sequence[Dict[str, Any]],
    frame_duration_ms: float,
    window_start_ms: int = 0,
) -> Dict[str, Any]:
    """
    Exact float32 log-space CTC Viterbi forced alignment DP.
    - Expands `token_ids` to interleaved states `[blank, t0, blank, t1, ..., blank]` of length `S = 2*L + 1`.
    - Supports mandatory `<blank>` between repeated identical characters.
    - Guards `min_required_frames > T` emitting `{"overflow": True, "words": []}`.
    - Leading and trailing silence absorbed cleanly in boundary `<blank>` states.
    """
    T = len(log_probs)
    L = len(token_ids)
    if L == 0:
        return {"overflow": False, "words": []}

    # Minimum frames needed: L tokens + 1 blank for every adjacent identical token pair
    repeats = 0
    for i in range(1, L):
        if token_ids[i] == token_ids[i - 1]:
            repeats += 1
    min_frames = L + repeats
    if T == 0 or min_frames > T:
        return {"overflow": True, "words": []}

    S = 2 * L + 1
    states = [blank_id] * S
    for i, tid in enumerate(token_ids):
        states[2 * i + 1] = int(tid)

    # Viterbi DP in float64/float32-safe log space
    prev_dp = [NEG_INF] * S
    prev_dp[0] = float(log_probs[0][blank_id])
    if S > 1:
        prev_dp[1] = float(log_probs[0][states[1]])

    # Backpointers: store previous state index for each (t, s)
    backpointers: List[List[int]] = [[0] * S]

    for t in range(1, T):
        row = log_probs[t]
        cur_dp = [NEG_INF] * S
        bp_row = [0] * S

        for s in range(S):
            st = states[s]
            emit = float(row[st])
            best_score = prev_dp[s]
            best_prev = s

            if s > 0 and prev_dp[s - 1] > best_score:
                best_score = prev_dp[s - 1]
                best_prev = s - 1

            # Skip blank transition allowed only when transitioning between DIFFERENT non-blank tokens
            if s > 1 and st != blank_id and st != states[s - 2]:
                if prev_dp[s - 2] > best_score:
                    best_score = prev_dp[s - 2]
                    best_prev = s - 2

            if best_score > NEG_INF * 0.5:
                cur_dp[s] = best_score + emit
                bp_row[s] = best_prev
            else:
                cur_dp[s] = NEG_INF
                bp_row[s] = s

        prev_dp = cur_dp
        backpointers.append(bp_row)

    # Best terminal state: final token OR trailing blank
    if prev_dp[S - 1] >= prev_dp[S - 2]:
        end_state = S - 1
    else:
        end_state = S - 2

    if prev_dp[end_state] <= NEG_INF * 0.5:
        return {"overflow": True, "words": []}

    # Backtrack optimal path
    path = [0] * T
    s = end_state
    for t in range(T - 1, -1, -1):
        path[t] = s
        if t > 0:
            s = backpointers[t][s]

    # Map every token index i in [0..L-1] to its occupied frame range & mean probability
    tok_first_frame: List[Optional[int]] = [None] * L
    tok_last_frame: List[Optional[int]] = [None] * L
    tok_prob_sum: List[float] = [0.0] * L
    tok_frame_cnt: List[int] = [0] * L

    for t, st_idx in enumerate(path):
        if st_idx % 2 == 1:
            tok_i = st_idx // 2
            if tok_first_frame[tok_i] is None:
                tok_first_frame[tok_i] = t
            tok_last_frame[tok_i] = t
            lp = float(log_probs[t][states[st_idx]])
            prob = math.exp(max(-40.0, min(0.0, lp)))
            tok_prob_sum[tok_i] += prob
            tok_frame_cnt[tok_i] += 1

    words_out: List[Dict[str, Any]] = []
    for wr in word_ranges:
        cs = int(wr["ctcStart"])
        ce = int(wr["ctcEnd"])
        f_start: Optional[int] = None
        f_end: Optional[int] = None
        prob_sum = 0.0
        prob_cnt = 0

        for tok_i in range(cs, min(L, ce)):
            tf = tok_first_frame[tok_i]
            tl = tok_last_frame[tok_i]
            if tf is not None and (f_start is None or tf < f_start):
                f_start = tf
            if tl is not None and (f_end is None or tl > f_end):
                f_end = tl
            prob_sum += tok_prob_sum[tok_i]
            prob_cnt += tok_frame_cnt[tok_i]

        if f_start is None or f_end is None:
            continue

        start_ms = float(window_start_ms) + float(f_start) * frame_duration_ms
        end_ms = float(window_start_ms) + float(f_end + 1) * frame_duration_ms
        conf = prob_sum / float(prob_cnt) if prob_cnt > 0 else 0.0

        words_out.append(
            {
                "lineIndex": int(wr["lineIndex"]),
                "wordIndex": int(wr["wordIndex"]),
                "text": wr["text"],
                "startMs": round(start_ms, 1),
                "endMs": round(max(start_ms + 1.0, end_ms), 1),
                "confidence": round(max(0.0, min(1.0, conf)), 4),
            }
        )

    return {"overflow": False, "words": words_out}


def extract_core_line_results(
    window: Dict[str, Any],
    aligned_lines: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Enforces strict single-owner window output: drops `leftContextLine` and
    `rightContextLine` so ONLY `coreLineIndices` are ever emitted!
    """
    allowed = set(int(i) for i in window.get("coreLineIndices", []))
    out: List[Dict[str, Any]] = []
    seen = set()
    for ln in aligned_lines:
        idx = int(ln["lineIndex"])
        if idx in allowed and idx not in seen:
            seen.add(idx)
            out.append(ln)
    out.sort(key=lambda ln: int(ln["lineIndex"]))
    return out


# If a decoder whines about MP3 `main_data_begin` underflow bytes:
# No, the file isn't necessarily fucked — it's probably just a vintage
# leak that survived 14 Discord servers and a potato encoder. If it
# decodes and plays, stop staring nervously at stderr and move on.
def decode_audio_to_s16(audio_path: str, audio_source: str, tmp_dir: str) -> Tuple[str, int]:
    """
    One-pass sample-exact decode via ffmpeg argv subprocess (zero sox, zero VBR seek drift).
    Returns `(pcm_path, total_samples)`.
    """
    out_path = os.path.join(tmp_dir, "mono16k.s16")
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", audio_path]
    if audio_source == "bandpass_mix":
        cmd.extend(["-af", "highpass=f=120,lowpass=f=5000"])
    cmd.extend(["-ar", str(SAMPLE_RATE), "-ac", "1", "-f", "s16le", "-acodec", "pcm_s16le", out_path])
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    size_bytes = os.path.getsize(out_path)
    return out_path, size_bytes // 2


def read_s16_window_float(pcm_path: str, start_ms: int, end_ms: int, total_samples: int) -> List[float]:
    start_sample = max(0, min(total_samples, int(round(start_ms * SAMPLE_RATE / 1000.0))))
    end_sample = max(start_sample, min(total_samples, int(round(end_ms * SAMPLE_RATE / 1000.0))))
    n_samples = end_sample - start_sample
    if n_samples <= 0:
        return []
    with open(pcm_path, "rb") as f:
        f.seek(start_sample * 2)
        raw = f.read(n_samples * 2)
    arr = array.array("h")
    arr.frombytes(raw)
    if sys.byteorder != "little":
        arr.byteswap()
    inv = 1.0 / 32768.0
    return [float(x) * inv for x in arr]


class OfflineMmsAlignerRuntime:
    def __init__(self, model_dir: str, device_pref: str = "auto") -> None:
        self.model_dir = model_dir
        self.device_pref = device_pref
        self.torch: Any = None
        self.model: Any = None
        self.device: str = "cpu"
        self.backend: str = "cpu"
        self.do_normalize: bool = True
        self.vocab_spec: Dict[str, Any] = {}
        self._load()

    def _load(self) -> None:
        import torch  # type: ignore
        from transformers import Wav2Vec2ForCTC  # type: ignore

        self.torch = torch

        preproc_path = os.path.join(self.model_dir, "preprocessor_config.json")
        if os.path.isfile(preproc_path):
            with open(preproc_path, "r", encoding="utf-8") as f:
                preproc = json.load(f)
                self.do_normalize = bool(preproc.get("do_normalize", True))

        vocab_path = os.path.join(self.model_dir, "vocab.json")
        with open(vocab_path, "r", encoding="utf-8") as f:
            vocab_dict = json.load(f)
        self.vocab_spec = load_vocab_spec(vocab_dict)

        use_gpu = False
        if self.device_pref != "cpu" and torch.cuda.is_available():
            try:
                x = torch.ones((64, 64), device="cuda", dtype=torch.float32)
                _ = float((x @ x).sum().item())
                torch.cuda.synchronize()
                use_gpu = True
            except Exception as gpu_err:
                log_err(f"GPU kernel self-check failed, falling back to CPU: {gpu_err}")
                use_gpu = False

        if use_gpu:
            self.device = "cuda"
            self.backend = "rocm" if getattr(torch.version, "hip", None) else "cuda"
        else:
            self.device = "cpu"
            self.backend = "cpu"
            cpu_threads = max(1, min(4, (os.cpu_count() or 2) // 2))
            torch.set_num_threads(cpu_threads)

        self.model = Wav2Vec2ForCTC.from_pretrained(self.model_dir, local_files_only=True)
        self.model.to(self.device)
        self.model.eval()

    def forward_log_probs(self, samples_norm: List[float], fast_mode: bool = False) -> List[List[float]]:
        torch = self.torch
        inp = torch.tensor([samples_norm], dtype=torch.float32, device=self.device)
        with torch.inference_mode():
            if fast_mode and self.device == "cuda":
                amp_dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
                with torch.autocast("cuda", dtype=amp_dtype):
                    logits = self.model(inp).logits
            else:
                logits = self.model(inp).logits
            # ALWAYS cast logits to float32 BEFORE log_softmax and Viterbi DP
            logits_f32 = logits.float().squeeze(0)
            log_probs = torch.log_softmax(logits_f32, dim=-1).cpu().tolist()
        return log_probs

    def run_self_test(self) -> Dict[str, Any]:
        # Synthetic 0.5s sine-like input to verify forward pass + normalization + GPU kernel
        samples = [0.15 * math.sin(2.0 * math.pi * 220.0 * i / SAMPLE_RATE) for i in range(SAMPLE_RATE // 2)]
        normed = normalize_waveform_16k(samples, self.do_normalize)
        lp = self.forward_log_probs(normed, fast_mode=False)
        frame_ms = compute_frame_duration_ms(len(normed), len(lp), SAMPLE_RATE)
        return {
            "type": "self_test_ok",
            "device": self.device,
            "backend": self.backend,
            "vocabSize": self.vocab_spec["vocab_size"],
            "frameDurationMs": round(frame_ms, 3),
            "frames": len(lp),
        }

    def release(self) -> None:
        self.model = None
        try:
            import gc

            gc.collect()
            if self.torch is not None and self.torch.cuda.is_available():
                self.torch.cuda.empty_cache()
        except Exception:
            pass


def run_serve_loop(model_dir: str, device_pref: str) -> None:
    start_eof_monitor_thread()
    runtime = OfflineMmsAlignerRuntime(model_dir, device_pref=device_pref)
    emit_json(
        {
            "type": "ready",
            "device": runtime.device,
            "backend": runtime.backend,
            "vocabSize": runtime.vocab_spec["vocab_size"],
        }
    )

    cancelled_ids = set()

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception as err:
            emit_json({"type": "error", "error": f"Invalid JSON command: {err}"})
            continue

        cmd = req.get("cmd")
        if cmd == "shutdown" or cmd == "unload":
            runtime.release()
            emit_json({"type": "shutdown_ok"})
            break

        if cmd == "cancel":
            rid = req.get("requestId")
            if isinstance(rid, str):
                cancelled_ids.add(rid)
            continue

        if cmd != "align":
            emit_json({"type": "error", "requestId": req.get("requestId"), "error": f"Unknown cmd: {cmd}"})
            continue

        req_id = str(req.get("requestId", ""))
        audio_path = str(req.get("audioPath", ""))
        audio_source = str(req.get("audioSource", "bandpass_mix"))
        mode = str(req.get("mode", "balanced"))
        priority_ms = req.get("priorityMs")
        raw_lines = req.get("lines") or []

        tmp_dir = tempfile.mkdtemp(prefix="999-vault-align-")
        try:
            pcm_path, total_samples = decode_audio_to_s16(audio_path, audio_source, tmp_dir)
            total_duration_ms = int(round(total_samples * 1000.0 / SAMPLE_RATE))

            windows = build_gap_aware_windows(
                raw_lines,
                mode=mode,
                priority_ms=int(priority_ms) if isinstance(priority_ms, (int, float)) else None,
                total_duration_ms=total_duration_ms,
            )
            total_windows = len(windows)
            if total_windows == 0:
                emit_json({"type": "done", "requestId": req_id, "totalWindows": 0, "durationMs": total_duration_ms})
                continue

            fast_mode = mode == "fast"
            for w_idx, win in enumerate(windows):
                if req_id in cancelled_ids:
                    cancelled_ids.discard(req_id)
                    emit_json({"type": "cancelled", "requestId": req_id})
                    break

                win_start_ms = int(win["startMs"])
                win_end_ms = int(win["endMs"])
                samples = read_s16_window_float(pcm_path, win_start_ms, win_end_ms, total_samples)
                normed = normalize_waveform_16k(samples, runtime.do_normalize)
                rms_db = compute_rms_db(samples, hop_samples=160, win_samples=320)

                token_ids, word_ranges = tokenize_transcript_to_ctc(win["allLines"], runtime.vocab_spec)
                aligned_map: Dict[int, Dict[str, Any]] = {}
                for ln in win["allLines"]:
                    lidx = int(ln["lineIndex"])
                    aligned_map[lidx] = {
                        "lineIndex": lidx,
                        "startMs": int(ln.get("lrcStartMs", win_start_ms)),
                        "endMs": int(ln.get("lrcEndMs", win_end_ms)),
                        "words": [],
                        "overflow": False,
                    }

                if token_ids and normed:
                    log_probs = runtime.forward_log_probs(normed, fast_mode=fast_mode)
                    frame_ms = compute_frame_duration_ms(len(normed), len(log_probs), SAMPLE_RATE)
                    res = ctc_viterbi_align_float32(
                        log_probs,
                        token_ids,
                        runtime.vocab_spec["blank_id"],
                        word_ranges,
                        frame_duration_ms=frame_ms,
                        window_start_ms=win_start_ms,
                    )
                    if res.get("overflow"):
                        for cidx in win["coreLineIndices"]:
                            if cidx in aligned_map:
                                aligned_map[cidx]["overflow"] = True
                    else:
                        for w in res.get("words", []):
                            lidx = int(w["lineIndex"])
                            if lidx in aligned_map:
                                aligned_map[lidx]["words"].append(
                                    {
                                        "wordIndex": int(w["wordIndex"]),
                                        "text": w["text"],
                                        "startMs": w["startMs"],
                                        "endMs": w["endMs"],
                                        "confidence": w["confidence"],
                                    }
                                )
                        for ln_obj in aligned_map.values():
                            if ln_obj["words"]:
                                ln_obj["startMs"] = ln_obj["words"][0]["startMs"]
                                ln_obj["endMs"] = ln_obj["words"][-1]["endMs"]

                core_only = extract_core_line_results(win, list(aligned_map.values()))
                progress = round(((w_idx + 1) / float(total_windows)) * 100.0, 1)
                # Emit the acoustic breadcrumbs alongside CTC confidence so downstream
                # post-processing can tell the difference between a confident rap bar
                # and the model blindly guessing through three bars of distorted bass.
                emit_json(
                    {
                        "type": "window_done",
                        "requestId": req_id,
                        "windowIndex": w_idx,
                        "totalWindows": total_windows,
                        "progress": progress,
                        "rmsStartMs": win_start_ms,
                        "rmsHopMs": 10,
                        "rmsDb": rms_db,
                        "lines": core_only,
                    }
                )
            else:
                emit_json(
                    {
                        "type": "done",
                        "requestId": req_id,
                        "totalWindows": total_windows,
                        "durationMs": total_duration_ms,
                    }
                )
        except Exception as err:
            log_err(f"align failed: {err}")
            emit_json({"type": "error", "requestId": req_id, "error": str(err)})
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)

    runtime.release()


def run_eof_watchdog_test() -> None:
    """
    Minimal zero-torch helper invoked by unit tests to prove stdin EOF immediately exits.
    """
    emit_json({"type": "ready", "device": "cpu", "backend": "test"})
    for raw_line in sys.stdin:
        if raw_line.strip() == "ping":
            emit_json({"type": "pong"})
    sys.exit(0)


def main() -> int:
    parser = argparse.ArgumentParser(description="999 Vault offline MMS-300M CTC forced aligner")
    parser.add_argument("--model-dir", default="", help="Local model directory containing config/vocab/model.safetensors")
    parser.add_argument("--device", default="auto", choices=["auto", "rocm", "cuda", "cpu"])
    parser.add_argument(
        "--engine",
        default="mms_300m",
        choices=["mms_300m", "whisper_v3_hybrid"],
        help="Alignment engine id (default: mms_300m)",
    )
    parser.add_argument(
        "--language",
        default="en",
        help="Optional language code for hybrid engine (default: en; use auto for detection)",
    )
    parser.add_argument(
        "--check-engines",
        action="store_true",
        help="Emit JSON capability report for both mms_300m and whisper_v3_hybrid and exit 0",
    )
    parser.add_argument(
        "--download-hybrid-models",
        action="store_true",
        help="Explicit opt-in downloader for Whisper large-v3 + wav2vec2-large weights",
    )
    parser.add_argument(
        "--audio-source",
        default="auto",
        choices=["auto", "raw_vocals", "full_mix", "vocals_dry", "vocals", "bandpass_mix"],
        help="Optional audio source hint (defaults to auto; per-request JSONL audioSource takes precedence)",
    )
    parser.add_argument("--self-test", action="store_true", help="Run offline model load + synthetic forward test")
    parser.add_argument("--serve", action="store_true", help="Serve JSONL alignment commands on stdin/stdout")
    parser.add_argument("--watchdog-test", action="store_true", help="Minimal stdin EOF exit probe for tests")
    args = parser.parse_args()

    if args.check_engines:
        from hybrid_aligner import detect_hybrid_availability

        emit_json(
            {
                "type": "engine_capabilities",
                "mms_300m": {
                    "engineId": "mms_300m",
                    "available": True,
                    "ready": True,
                },
                "whisper_v3_hybrid": detect_hybrid_availability(),
            }
        )
        return 0

    if args.download_hybrid_models:
        from hybrid_aligner import download_hybrid_models

        return download_hybrid_models(emit_json)

    if args.watchdog_test:
        run_eof_watchdog_test()
        return 0

    if args.engine == "whisper_v3_hybrid" and args.serve:
        from hybrid_aligner import run_hybrid_align_request

        start_eof_monitor_thread()
        emit_json({"type": "ready", "engineId": "whisper_v3_hybrid", "device": args.device, "backend": "hybrid"})
        for raw_line in sys.stdin:
            line = raw_line.strip()
            if not line:
                continue
            try:
                req = json.loads(line)
            except Exception as err:
                emit_json({"type": "error", "error": f"Invalid JSON command: {err}"})
                continue
            cmd = req.get("cmd")
            if cmd in ("shutdown", "unload"):
                emit_json({"type": "shutdown_ok"})
                break
            if cmd == "align":
                if "language" not in req:
                    req["language"] = args.language
                run_hybrid_align_request(req, args.device, emit_json, log_err)
        return 0

    if not args.model_dir or not os.path.isdir(args.model_dir):
        emit_json({"type": "error", "error": f"Model directory not found: {args.model_dir}"})
        return 2

    if args.self_test:
        try:
            rt = OfflineMmsAlignerRuntime(args.model_dir, device_pref=args.device)
            res = rt.run_self_test()
            rt.release()
            emit_json(res)
            return 0
        except Exception as err:
            log_err(f"self-test failed: {err}")
            emit_json({"type": "error", "error": str(err)})
            return 1

    if args.serve:
        run_serve_loop(args.model_dir, device_pref=args.device)
        return 0

    parser.print_help(sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
