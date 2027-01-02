#!/usr/bin/env python3
"""
999 Vault — Modular 2-Stage Hybrid AI Word-Sync Engine
Stage 1: Full Whisper `large-v3` (NOT `large-v3-turbo`) via `stable-ts` (`model.align()`)
         anchored against the user's known LRC lines.
Stage 2: English-specialized `facebook/wav2vec2-large-960h-lv60-self` CTC Viterbi
         forced alignment refinement inside Stage-1 line windows.

Strict invariants:
- Lazy-imports `torch`, `whisper`, `stable_whisper`, and `transformers` ONLY when
  invoked for alignment or weight downloads so pure-Python tests & `mms_300m`
  never require hybrid packages.
- Sequential VRAM hygiene: NEVER keeps Whisper `large-v3` and `wav2vec2-large`
  loaded on GPU simultaneously. Stage 1 runs -> extracts plain Python spans ->
  unloads (`del model`, `gc.collect()`, `torch.cuda.empty_cache()`) -> Stage 2 loads.
- Honest stage tagging: emits `whisper_ctc_refined`, `whisper_dtw`, or `fallback_linear`
  with raw native probabilities (never fake-boosts confidence).
"""

from __future__ import annotations

import contextlib
import gc
import importlib.util
import json
import math
import os
import shutil
import sys
import tempfile
import traceback
from typing import Any, Dict, List, Optional, Sequence, Tuple

_HYBRID_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if _HYBRID_SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _HYBRID_SCRIPT_DIR)

from acoustic_dsp import (  # noqa: E402
    HAS_NUMPY,
    PIPELINE_VERSION,
    audit_line_sanity,
    compute_vocal_envelope_numpy,
    detect_drift_outliers,
    distribute_words_energy_syllable,
    enforce_monotonic_non_overlap,
    refine_lines_with_dsp,
    resolve_dsp_profile_name,
    summarize_wave9_metrics,
)
from word_normalizer import (  # noqa: E402
    build_vocab_char_set,
    is_adlib_line,
    merge_expanded_spans,
    normalize_display_line,
)

HYBRID_ENGINE_ID = "whisper_v3_hybrid"
WHISPER_MODEL_NAME = "large-v3"
WAV2VEC2_MODEL_ID = "facebook/wav2vec2-large-960h-lv60-self"
HYBRID_REQUIRED_MODULES = ("torch", "whisper", "stable_whisper", "transformers", "tiktoken")

ROCM_SAFE_INSTALL_CMD = (
    "python -m pip install --no-deps openai-whisper stable-ts tiktoken transformers "
    "huggingface-hub tokenizers safetensors regex tqdm && "
    "python -m pip install --upgrade-strategy only-if-needed more-itertools"
)


def _check_module_installed(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except Exception:
        return False


def _detect_local_whisper_cache(model_name: str = WHISPER_MODEL_NAME) -> bool:
    xdg = os.environ.get("XDG_CACHE_HOME") or os.path.join(os.path.expanduser("~"), ".cache")
    whisper_dir = os.path.join(xdg, "whisper")
    if not os.path.isdir(whisper_dir):
        return False
    target = os.path.join(whisper_dir, f"{model_name}.pt")
    return os.path.isfile(target) and os.path.getsize(target) > 100 * 1024 * 1024


def _detect_local_hf_model(repo_id: str = WAV2VEC2_MODEL_ID) -> bool:
    hf_home = os.environ.get("HF_HOME") or os.path.join(
        os.environ.get("XDG_CACHE_HOME") or os.path.join(os.path.expanduser("~"), ".cache"),
        "huggingface",
    )
    hub_dir = os.path.join(hf_home, "hub", f"models--{repo_id.replace('/', '--')}")
    snapshots_dir = os.path.join(hub_dir, "snapshots")
    if not os.path.isdir(snapshots_dir):
        return False
    for entry in os.listdir(snapshots_dir):
        snap = os.path.join(snapshots_dir, entry)
        if os.path.isdir(snap):
            for fn in os.listdir(snap):
                if fn.endswith((".safetensors", ".bin")):
                    return True
    return False


def detect_hybrid_availability() -> Dict[str, Any]:
    """
    Pure capability probe reporting Python package presence and local model
    weight cache status without loading PyTorch or downloading anything.
    """
    modules: Dict[str, bool] = {m: _check_module_installed(m) for m in HYBRID_REQUIRED_MODULES}
    missing = [m for m, ok in modules.items() if not ok]
    whisper_cached = _detect_local_whisper_cache(WHISPER_MODEL_NAME)
    wav2vec2_cached = _detect_local_hf_model(WAV2VEC2_MODEL_ID)
    return {
        "engineId": HYBRID_ENGINE_ID,
        "available": len(missing) == 0,
        "packagesReady": len(missing) == 0,
        "missingPackages": missing,
        "modules": modules,
        "whisperModel": WHISPER_MODEL_NAME,
        "whisperModelCached": whisper_cached,
        "whisperApproxBytes": 3_100_000_000,
        "wav2vec2Model": WAV2VEC2_MODEL_ID,
        "wav2vec2ModelCached": wav2vec2_cached,
        "wav2vec2ApproxBytes": 1_260_000_000,
        "modelsReady": whisper_cached and wav2vec2_cached,
        "ready": len(missing) == 0 and whisper_cached and wav2vec2_cached,
        "rocmSafeInstallCommand": ROCM_SAFE_INSTALL_CMD,
    }


def build_hybrid_section_chunks(
    lines: Sequence[Dict[str, Any]],
    total_duration_ms: Optional[int] = None,
    max_chunk_ms: int = 38000,
    gap_split_ms: int = 5500,
    pad_ms: int = 1200,
) -> List[Dict[str, Any]]:
    """
    Groups contiguous non-skipped LRC lines into bounded section chunks so
    15-20+ minute session edits never suffer global drift or dropped hooks.
    """
    vocal = [ln for ln in lines if not ln.get("skipped", False)]
    vocal.sort(key=lambda ln: (int(ln.get("lrcStartMs", 0)), int(ln.get("lineIndex", 0))))
    if not vocal:
        return []

    groups: List[List[Dict[str, Any]]] = []
    cur: List[Dict[str, Any]] = [vocal[0]]

    for ln in vocal[1:]:
        prev = cur[-1]
        first = cur[0]
        prev_end = int(prev.get("lrcEndMs", int(prev.get("lrcStartMs", 0)) + 1000))
        cur_start = int(ln.get("lrcStartMs", 0))
        cur_end = int(ln.get("lrcEndMs", cur_start + 1000))
        first_start = int(first.get("lrcStartMs", 0))
        gap = cur_start - prev_end
        span = cur_end - first_start
        if gap > gap_split_ms or span > max_chunk_ms:
            groups.append(cur)
            cur = [ln]
        else:
            cur.append(ln)
    if cur:
        groups.append(cur)

    chunks: List[Dict[str, Any]] = []
    for idx, grp in enumerate(groups):
        min_start = min(int(x.get("lrcStartMs", 0)) for x in grp)
        max_end = max(int(x.get("lrcEndMs", int(x.get("lrcStartMs", 0)) + 1000)) for x in grp)
        c_start = max(0, min_start - pad_ms)
        c_end = max_end + pad_ms
        if total_duration_ms is not None and total_duration_ms > 0:
            c_end = min(int(total_duration_ms), max(c_start + 500, c_end))
        chunks.append(
            {
                "chunkIndex": idx,
                "startMs": c_start,
                "endMs": c_end,
                "lineIndices": [int(x["lineIndex"]) for x in grp],
                "lines": grp,
            }
        )
    return chunks


def normalize_hybrid_word_span(
    words: Sequence[Dict[str, Any]],
    line_start_ms: float,
    line_end_ms: float,
    min_word_ms: float = 25.0,
) -> List[Dict[str, Any]]:
    """
    Sanitizes Stage-1 or Stage-2 word spans: removes NaN/Inf/negative times,
    fixes zero-length collapsed spans, enforces monotonicity, and clamps bleed
    strictly inside `[safe_line_start, safe_line_end]`.
    """
    safe_start = max(0.0, float(line_start_ms) if math.isfinite(float(line_start_ms)) else 0.0)
    raw_end = float(line_end_ms) if math.isfinite(float(line_end_ms)) else safe_start + 500.0
    safe_end = max(safe_start + min_word_ms, raw_end)

    cleaned: List[Dict[str, Any]] = []
    cursor = safe_start
    for w in words:
        ws_raw = w.get("startMs", cursor)
        we_raw = w.get("endMs", cursor + min_word_ms)
        ws = float(ws_raw) if isinstance(ws_raw, (int, float)) and math.isfinite(float(ws_raw)) else cursor
        we = float(we_raw) if isinstance(we_raw, (int, float)) and math.isfinite(float(we_raw)) else ws + min_word_ms

        ws = max(cursor, min(ws, safe_end - min_word_ms))
        we = max(ws + min_word_ms, min(we, safe_end))

        conf_raw = w.get("confidence", 0.0)
        conf = float(conf_raw) if isinstance(conf_raw, (int, float)) and math.isfinite(float(conf_raw)) else 0.0
        conf = max(0.0, min(1.0, conf))

        item: Dict[str, Any] = {
            "wordIndex": int(w.get("wordIndex", len(cleaned))),
            "text": str(w.get("text", "")),
            "startMs": round(ws, 1),
            "endMs": round(we, 1),
            "confidence": round(conf, 4),
        }
        if "whisperProb" in w and isinstance(w["whisperProb"], (int, float)) and math.isfinite(float(w["whisperProb"])):
            item["whisperProb"] = round(max(0.0, min(1.0, float(w["whisperProb"]))), 4)
        cleaned.append(item)
        cursor = we

    return cleaned


def should_accept_ctc_refinement(
    stage1_words: Sequence[Dict[str, Any]],
    stage2_words: Sequence[Dict[str, Any]],
    line_start_ms: float,
    line_end_ms: float,
    min_mean_conf: float = 0.14,
) -> bool:
    """
    Conservative acceptance gate for Stage-2 `wav2vec2-large` CTC refinement.
    Returns True only when Stage-2 produced non-empty, monotonic, bounded words
    with healthy raw confidence; otherwise callers keep valid Stage-1 Whisper DTW
    timestamps instead of degrading to `fallback_linear`.
    """
    if not stage2_words:
        return False
    if stage1_words and len(stage2_words) != len(stage1_words):
        return False

    prev_end = -1.0
    conf_sum = 0.0
    zero_len_count = 0
    for w in stage2_words:
        ws = float(w.get("startMs", -1.0))
        we = float(w.get("endMs", -1.0))
        if not (math.isfinite(ws) and math.isfinite(we)):
            return False
        if ws < line_start_ms - 500.0 or we > line_end_ms + 500.0:
            return False
        if ws < prev_end - 2.0:
            return False
        if we - ws < 15.0:
            zero_len_count += 1
        conf_sum += float(w.get("confidence", 0.0))
        prev_end = we

    mean_conf = conf_sum / float(len(stage2_words))
    if mean_conf < min_mean_conf:
        return False
    if len(stage2_words) >= 3 and (zero_len_count / float(len(stage2_words))) > 0.5:
        return False
    return True


def merge_stage1_and_stage2_line(
    line_index: int,
    lrc_start_ms: int,
    lrc_end_ms: int,
    stage1_words: Sequence[Dict[str, Any]],
    stage2_words: Sequence[Dict[str, Any]],
    language: str = "en",
    is_raw_vocals: bool = False,
    *,
    display_words: Optional[Sequence[str]] = None,
    window_start_ms: Optional[int] = None,
    window_end_ms: Optional[int] = None,
    rms_db: Optional[Sequence[float]] = None,
    rms_start_ms: int = 0,
    rms_hop_ms: int = 10,
    ctc_stage_label: str = "whisper_ctc_refined",
    repair_reason: Optional[str] = None,
    text: str = "",
) -> Dict[str, Any]:
    """
    Combines Stage-1 Whisper DTW output and optional Stage-2 `wav2vec2-large` CTC
    refinement with honest stage tags, physical sanity gates, and zero
    confidence leaks onto fallback lines.
    """
    from word_aligner import clamp_line_pre_roll_drift  # lazy to avoid circular import

    norm_s1 = normalize_hybrid_word_span(stage1_words, float(lrc_start_ms) - 1200.0, float(lrc_end_ms) + 1200.0)
    use_ctc = (
        language.lower() in ("en", "english", "auto")
        and should_accept_ctc_refinement(
            norm_s1,
            stage2_words,
            float(lrc_start_ms) - 1200.0,
            float(lrc_end_ms) + 1200.0,
        )
    )

    if use_ctc:
        chosen = normalize_hybrid_word_span(
            stage2_words,
            float(lrc_start_ms) - 1200.0,
            float(lrc_end_ms) + 1200.0,
        )
        # Preserve Stage-1 Whisper probability separately for honest A/B inspection
        for i, cw in enumerate(chosen):
            if i < len(norm_s1):
                cw["whisperProb"] = norm_s1[i]["confidence"]
            cw["rawStartMs"] = int(round(cw["startMs"]))
            cw["rawEndMs"] = int(round(cw["endMs"]))
            cw["source"] = ctc_stage_label
        if chosen and is_raw_vocals:
            clamped = clamp_line_pre_roll_drift(
                chosen[0]["startMs"],
                chosen[0]["endMs"],
                float(lrc_start_ms),
                is_raw_vocals=True,
            )
            chosen[0]["startMs"] = round(clamped, 1)
        cand = {
            "lineIndex": line_index,
            "text": text,
            "lrcStartMs": int(lrc_start_ms),
            "lrcEndMs": int(lrc_end_ms),
            "startMs": round(chosen[0]["startMs"], 1),
            "endMs": round(chosen[-1]["endMs"], 1),
            "words": chosen,
            "overflow": False,
            "alignmentStage": ctc_stage_label,
            "lineSource": "aligned",
            "confidence": round(sum(float(w.get("confidence", 0.0)) for w in chosen) / max(1, len(chosen)), 4),
        }
        if repair_reason:
            cand["repairReason"] = repair_reason
        # Check physical sanity gate before trusting CTC output
        sanity = audit_line_sanity(cand, window_start_ms=window_start_ms, window_end_ms=window_end_ms)
        if not sanity["collapsed"] and not sanity["overlap_error"]:
            return cand
        # Otherwise fall through to Whisper DTW or energy/syllable fallback
        repair_reason = repair_reason or f"ctc_sanity_{'_'.join(sanity['flags']) or 'failed'}"

    if norm_s1:
        for sw in norm_s1:
            sw["whisperProb"] = sw["confidence"]
            sw["rawStartMs"] = int(round(sw["startMs"]))
            sw["rawEndMs"] = int(round(sw["endMs"]))
            sw["source"] = "whisper_dtw"
        if is_raw_vocals:
            clamped = clamp_line_pre_roll_drift(
                norm_s1[0]["startMs"],
                norm_s1[0]["endMs"],
                float(lrc_start_ms),
                is_raw_vocals=True,
            )
            norm_s1[0]["startMs"] = round(clamped, 1)
        cand_s1 = {
            "lineIndex": line_index,
            "text": text,
            "lrcStartMs": int(lrc_start_ms),
            "lrcEndMs": int(lrc_end_ms),
            "startMs": round(norm_s1[0]["startMs"], 1),
            "endMs": round(norm_s1[-1]["endMs"], 1),
            "words": norm_s1,
            "overflow": False,
            "alignmentStage": "whisper_dtw",
            "lineSource": "aligned_whisper",
            "confidence": round(sum(float(w.get("confidence", 0.0)) for w in norm_s1) / max(1, len(norm_s1)), 4),
        }
        if repair_reason:
            cand_s1["repairReason"] = repair_reason
        s1_sanity = audit_line_sanity(cand_s1, window_start_ms=window_start_ms, window_end_ms=window_end_ms)
        if not s1_sanity["collapsed"] and not s1_sanity["overlap_error"]:
            return cand_s1
        repair_reason = repair_reason or f"whisper_sanity_{'_'.join(s1_sanity['flags']) or 'failed'}"

    # Step 4: Honest syllable + pause + energy fallback (NEVER leak Stage-1 Whisper prob!)
    fb_words_text = list(display_words) if display_words else [t for t in str(text).split() if t.strip()]
    safe_end = int(max(lrc_start_ms + 350, lrc_end_ms))
    if fb_words_text:
        fb_words = distribute_words_energy_syllable(
            fb_words_text,
            int(lrc_start_ms),
            safe_end,
            rms_db=rms_db,
            rms_start_ms=rms_start_ms,
            rms_hop_ms=rms_hop_ms,
        )
        for idx, fw in enumerate(fb_words):
            fw["wordIndex"] = idx
            fw["whisperProb"] = None
            fw["confidence"] = None
        out_fb: Dict[str, Any] = {
            "lineIndex": line_index,
            "text": text,
            "lrcStartMs": int(lrc_start_ms),
            "lrcEndMs": int(lrc_end_ms),
            "startMs": fb_words[0]["startMs"],
            "endMs": fb_words[-1]["endMs"],
            "words": fb_words,
            "overflow": False,
            "alignmentStage": "energy_syllable_fallback",
            "lineSource": "fallback_linear",
            "confidence": None,
            "whisperProb": None,
        }
        if repair_reason:
            out_fb["repairReason"] = repair_reason
        return out_fb

    return {
        "lineIndex": line_index,
        "text": text,
        "lrcStartMs": int(lrc_start_ms),
        "lrcEndMs": int(lrc_end_ms),
        "startMs": int(lrc_start_ms),
        "endMs": int(max(lrc_start_ms + 250, lrc_end_ms)),
        "words": [],
        "overflow": False,
        "alignmentStage": "fallback_linear",
        "lineSource": "fallback_linear",
        "confidence": None,
        "whisperProb": None,
        **({"repairReason": repair_reason} if repair_reason else {}),
    }


def _clear_err_traceback(err: Optional[BaseException]) -> None:
    if err is None:
        return
    try:
        tb = getattr(err, "__traceback__", None)
        if tb is not None:
            traceback.clear_frames(tb)
    except Exception:
        pass


def _has_invalid_whisper_result(res: Any) -> bool:
    if res is None:
        return True
    segments = getattr(res, "segments", None)
    if not segments:
        return True
    saw_word = False
    for seg in segments:
        for wd in getattr(seg, "words", None) or []:
            saw_word = True
            ws = getattr(wd, "start", None)
            we = getattr(wd, "end", None)
            if ws is None or we is None:
                return True
            try:
                f_ws = float(ws)
                f_we = float(we)
            except (TypeError, ValueError):
                return True
            if not (math.isfinite(f_ws) and math.isfinite(f_we)):
                return True
    return not saw_word


def align_whisper_chunk(
    model: Any,
    audio_np: Any,
    chunk_text: str,
    language: Optional[str],
    use_gpu: bool,
    torch_mod: Any = None,
    log_err_fn=None,
) -> Tuple[Any, bool]:
    """
    `stable-ts` 2.19.1-compatible Stage-1 `model.align()` wrapper.

    NEVER passes `fp16=...` to `model.align()` (removed/unsupported in `stable_whisper` 2.19.1).
    Uses `torch.autocast(device_type="cuda", dtype=torch.float16)` when `use_gpu` is True,
    catches `(RuntimeError, ValueError, TypeError)` or NaN/Inf/empty results, clears
    exception traceback frames, casts `model.float()`, and retries once in FP32.

    Returns `(whisper_result, fp16_active_for_next_chunks)`.
    """
    lang_arg = None if not language or str(language).lower() == "auto" else str(language)
    call_kwargs: Dict[str, Any] = {"language": lang_arg}

    def _run_once(fp16_mode: bool) -> Any:
        if fp16_mode and torch_mod is not None and hasattr(torch_mod, "autocast"):
            ctx = torch_mod.autocast(device_type="cuda", dtype=torch_mod.float16)
        else:
            ctx = contextlib.nullcontext()
        with ctx:
            return model.align(audio_np, chunk_text, **call_kwargs)

    if use_gpu:
        try:
            res = _run_once(True)
            if not _has_invalid_whisper_result(res):
                return res, True
            if log_err_fn:
                log_err_fn("Whisper FP16 returned empty/invalid timestamps; retrying chunk in FP32.")
        except (RuntimeError, ValueError, TypeError) as fp16_err:
            err_msg = str(fp16_err)
            _clear_err_traceback(fp16_err)
            if log_err_fn:
                log_err_fn(f"Whisper FP16 failed, retrying in FP32: {err_msg}")
        try:
            if hasattr(model, "float"):
                model.float()
        except Exception as cast_err:
            _clear_err_traceback(cast_err)
        res_fp32 = _run_once(False)
        return res_fp32, False

    return _run_once(False), False


def download_hybrid_models(emit_fn) -> int:
    """
    Explicit opt-in model weight downloader for Whisper `large-v3` and
    `facebook/wav2vec2-large-960h-lv60-self`. Only runs when packages are present.
    Forces `HF_HUB_OFFLINE=0` / `TRANSFORMERS_OFFLINE=0` and skips unused Flax/TF weights.
    """
    avail = detect_hybrid_availability()
    if not avail["packagesReady"]:
        emit_fn(
            {
                "type": "error",
                "error": (
                    f"Missing required Python packages: {', '.join(avail['missingPackages'])}. "
                    f"Install safely without touching torch/torchaudio:\n{ROCM_SAFE_INSTALL_CMD}"
                ),
            }
        )
        return 2

    try:
        # Ensure HuggingFace & Transformers allow network download during this explicit opt-in CLI call.
        os.environ["HF_HUB_OFFLINE"] = "0"
        os.environ["TRANSFORMERS_OFFLINE"] = "0"

        emit_fn({"type": "progress", "percent": 5, "stageLabel": f"Checking/downloading Whisper {WHISPER_MODEL_NAME} (~3.1 GB)..."})
        import whisper  # type: ignore

        whisper._download(whisper._MODELS[WHISPER_MODEL_NAME], os.path.join(os.path.expanduser("~"), ".cache", "whisper"), False)
        emit_fn({"type": "progress", "percent": 55, "stageLabel": f"Downloading {WAV2VEC2_MODEL_ID} PyTorch weights (~1.26 GB)..."})
        from huggingface_hub import snapshot_download  # type: ignore

        snapshot_download(
            repo_id=WAV2VEC2_MODEL_ID,
            local_files_only=False,
            ignore_patterns=["*.h5", "*.msgpack", "tf_model*", "flax_model*"],
        )
        emit_fn({"type": "download_ok", "percent": 100, "stageLabel": "Hybrid models ready offline."})
        return 0
    except Exception as err:
        err_msg = str(err)
        _clear_err_traceback(err)
        emit_fn({"type": "error", "error": f"Hybrid model download failed: {err_msg}"})
        return 1


def _release_gpu_memory(torch_mod: Any) -> None:
    gc.collect()
    gc.collect()
    try:
        if torch_mod is not None and torch_mod.cuda.is_available():
            try:
                torch_mod.cuda.synchronize()
            except Exception:
                pass
            torch_mod.cuda.empty_cache()
            ipc_collect = getattr(torch_mod.cuda, "ipc_collect", None)
            if callable(ipc_collect):
                try:
                    ipc_collect()
                except Exception:
                    pass
    except Exception:
        pass


def run_hybrid_align_request(
    req: Dict[str, Any],
    device_pref: str,
    emit_fn,
    log_err_fn,
) -> None:
    """
    Executes 2-stage sequential VRAM alignment for a single `align` JSONL command.
    Stage 1 (`stable-ts` + Whisper `large-v3`) completes & unloads BEFORE
    Stage 2 (`facebook/wav2vec2-large-960h-lv60-self`) loads onto GPU.
    """
    from word_aligner import (
        SAMPLE_RATE,
        compute_frame_duration_ms,
        compute_rms_db,
        ctc_viterbi_align_float32,
        decode_audio_to_s16,
        load_vocab_spec,
        normalize_waveform_16k,
        read_s16_window_float,
        tokenize_transcript_to_ctc,
    )

    avail = detect_hybrid_availability()
    if not avail["packagesReady"]:
        emit_fn(
            {
                "type": "error",
                "requestId": str(req.get("requestId", "")),
                "error": f"Hybrid engine missing packages: {', '.join(avail['missingPackages'])}",
            }
        )
        return

    import torch  # type: ignore
    import stable_whisper  # type: ignore

    req_id = str(req.get("requestId", ""))
    audio_path = str(req.get("audioPath", ""))
    audio_source = str(req.get("audioSource", "bandpass_mix"))
    language = str(req.get("language", "en") or "en")
    raw_lines = req.get("lines") or []
    is_raw_vocals = audio_source in ("vocals_dry", "vocals", "raw_vocals")

    use_gpu = device_pref != "cpu" and torch.cuda.is_available()
    device = "cuda" if use_gpu else "cpu"

    w_model: Any = None
    ctc_model: Any = None
    processor: Any = None
    tmp_dir = tempfile.mkdtemp(prefix="999-vault-hybrid-")
    try:
        pcm_path, total_samples = decode_audio_to_s16(audio_path, audio_source, tmp_dir)
        total_duration_ms = int(round(total_samples * 1000.0 / SAMPLE_RATE))
        chunks = build_hybrid_section_chunks(raw_lines, total_duration_ms=total_duration_ms)
        if not chunks:
            emit_fn(
                {
                    "type": "done",
                    "requestId": req_id,
                    "engineId": HYBRID_ENGINE_ID,
                    "totalWindows": 0,
                    "durationMs": total_duration_ms,
                }
            )
            return

        # ── STAGE 1: Whisper large-v3 via stable-ts (semantic anchor) ──────────
        s1_words_by_line: Dict[int, List[Dict[str, Any]]] = {}
        w_model = stable_whisper.load_model(WHISPER_MODEL_NAME, device=device)
        try:
            import numpy as np  # type: ignore

            fp16_active = use_gpu
            if fp16_active and hasattr(w_model, "half"):
                try:
                    w_model = w_model.half()
                except Exception as half_err:
                    _clear_err_traceback(half_err)
                    log_err_fn(f"Whisper .half() failed, continuing in FP32: {half_err}")
                    try:
                        if hasattr(w_model, "float"):
                            w_model = w_model.float()
                    except Exception:
                        pass
                    fp16_active = False

            for c_idx, chunk in enumerate(chunks):
                samples = read_s16_window_float(pcm_path, chunk["startMs"], chunk["endMs"], total_samples)
                if not samples:
                    continue
                audio_np = np.asarray(samples, dtype=np.float32)
                chunk_text = "\n".join(str(ln.get("text", "")).strip() for ln in chunk["lines"] if str(ln.get("text", "")).strip())
                if not chunk_text:
                    continue
                res, fp16_active = align_whisper_chunk(
                    w_model,
                    audio_np,
                    chunk_text,
                    language,
                    fp16_active,
                    torch_mod=torch,
                    log_err_fn=lambda msg: log_err_fn(f"[chunk {c_idx}] {msg}"),
                )

                flat_words: List[Dict[str, Any]] = []
                for seg in getattr(res, "segments", []) or []:
                    for wd in getattr(seg, "words", []) or []:
                        raw_ws = getattr(wd, "start", None)
                        raw_we = getattr(wd, "end", None)
                        if raw_ws is None or raw_we is None:
                            continue
                        try:
                            ws_sec = max(0.0, float(raw_ws))
                            we_sec = max(ws_sec, float(raw_we))
                        except (TypeError, ValueError):
                            continue
                        if not (math.isfinite(ws_sec) and math.isfinite(we_sec)):
                            continue
                        raw_prob = getattr(wd, "probability", None)
                        prob = 0.5
                        if isinstance(raw_prob, (int, float)) and math.isfinite(float(raw_prob)):
                            prob = max(0.0, min(1.0, float(raw_prob)))
                        flat_words.append(
                            {
                                "text": str(getattr(wd, "word", "")).strip(),
                                "startMs": float(chunk["startMs"]) + ws_sec * 1000.0,
                                "endMs": float(chunk["startMs"]) + we_sec * 1000.0,
                                "confidence": prob,
                            }
                        )

                cursor = 0
                for ln in chunk["lines"]:
                    toks = [t for t in ln.get("tokens", []) if not t.get("isPunctuation", False)]
                    take = flat_words[cursor : cursor + len(toks)]
                    cursor += len(toks)
                    mapped = []
                    for i, wd in enumerate(take):
                        mapped.append(
                            {
                                "wordIndex": int(toks[i]["index"]),
                                "text": str(toks[i].get("originalText", wd["text"])),
                                "startMs": wd["startMs"],
                                "endMs": wd["endMs"],
                                "confidence": wd["confidence"],
                            }
                        )
                    s1_words_by_line[int(ln["lineIndex"])] = mapped
        finally:
            w_model = None
            _release_gpu_memory(torch)

        # ── STAGE 2: wav2vec2-large CTC refinement (English only) ──────────────
        skip_s2 = language.lower() not in ("en", "english", "auto") or not avail["wav2vec2ModelCached"]
        s2_words_by_line: Dict[int, List[Dict[str, Any]]] = {}
        s2_stage_by_line: Dict[int, str] = {}
        s2_reason_by_line: Dict[int, str] = {}
        pass2_rescued_count = 0

        # Build lookup maps for line metadata & display words
        line_by_idx: Dict[int, Dict[str, Any]] = {int(ln["lineIndex"]): ln for ln in raw_lines}

        def _extract_display_words(ln: Dict[str, Any]) -> List[str]:
            toks = [t for t in ln.get("tokens", []) if not t.get("isPunctuation", False)]
            if toks:
                return [str(t.get("originalText", t.get("text", ""))) for t in toks]
            return [w for w in str(ln.get("text", "")).split() if w.strip()]

        def _run_ctc_window(
            ctc_m: Any,
            v_spec: Dict[str, Any],
            vocab_chars: Any,
            lines_subset: List[Dict[str, Any]],
            win_start_ms: int,
            win_end_ms: int,
            *,
            core_only: bool = False,
            ctc_fp16_flag: bool = False,
        ) -> Tuple[Dict[int, List[Dict[str, Any]]], bool]:
            """Run Wave 9 normalized CTC Viterbi alignment on a window subset."""
            if not lines_subset or win_end_ms <= win_start_ms + 40:
                return {}, ctc_fp16_flag
            samples_w = read_s16_window_float(pcm_path, win_start_ms, win_end_ms, total_samples)
            normed_w = normalize_waveform_16k(samples_w, True)
            if not normed_w:
                return {}, ctc_fp16_flag

            # Build normalized expanded tokens preserving 1:1 link to display words
            synth_lines: List[Dict[str, Any]] = []
            norm_meta: Dict[int, Tuple[Any, List[Any]]] = {}
            for ln_item in lines_subset:
                li = int(ln_item["lineIndex"])
                disp = _extract_display_words(ln_item)
                nline = normalize_display_line(disp, vocab_chars=vocab_chars)
                exp_toks = nline.core_expanded_tokens if core_only and nline.core_expanded_tokens else nline.expanded_tokens
                if not exp_toks:
                    continue
                norm_meta[li] = (nline, exp_toks)
                synth_lines.append({
                    **ln_item,
                    "tokens": [
                        {
                            "index": ti,
                            "text": et.spoken,
                            "originalText": et.spoken,
                            "ctcText": et.spoken,
                            "isPunctuation": False,
                        }
                        for ti, et in enumerate(exp_toks)
                    ],
                })

            if not synth_lines:
                return {}, ctc_fp16_flag

            token_ids_w, word_ranges_w = tokenize_transcript_to_ctc(synth_lines, v_spec)
            if not token_ids_w:
                return {}, ctc_fp16_flag

            inp_w = torch.tensor([normed_w], dtype=torch.float32, device=device)
            with torch.inference_mode():
                if ctc_fp16_flag:
                    try:
                        with torch.autocast(device_type="cuda", dtype=torch.float16):
                            logits_w = ctc_m(inp_w).logits.float().squeeze(0)
                        if not torch.isfinite(logits_w).all():
                            raise ValueError("Non-finite CTC logits in FP16")
                    except (RuntimeError, ValueError) as s2_err:
                        _clear_err_traceback(s2_err)
                        log_err_fn(f"wav2vec2 FP16 failed, retrying FP32: {s2_err}")
                        ctc_m = ctc_m.float()
                        ctc_fp16_flag = False
                        logits_w = ctc_m(inp_w).logits.float().squeeze(0)
                else:
                    logits_w = ctc_m(inp_w).logits.float().squeeze(0)
                log_probs_w = torch.log_softmax(logits_w, dim=-1).cpu().tolist()

            frame_ms_w = compute_frame_duration_ms(len(normed_w), len(log_probs_w), SAMPLE_RATE)
            ctc_res_w = ctc_viterbi_align_float32(
                log_probs_w,
                token_ids_w,
                v_spec["blank_id"],
                word_ranges_w,
                frame_duration_ms=frame_ms_w,
                window_start_ms=int(win_start_ms),
            )
            if ctc_res_w.get("overflow"):
                return {}, ctc_fp16_flag

            raw_by_line: Dict[int, List[Dict[str, Any]]] = {}
            for w in ctc_res_w.get("words", []):
                raw_by_line.setdefault(int(w["lineIndex"]), []).append(w)

            merged_out: Dict[int, List[Dict[str, Any]]] = {}
            for li, (nline, exp_toks) in norm_meta.items():
                got = raw_by_line.get(li, [])
                if not got:
                    continue
                if core_only and nline.has_adlibs():
                    # Place core tokens onto their display indices; keep ad-libs flagged
                    spans = [(int(w["startMs"]), int(w["endMs"]), w.get("confidence")) for w in got]
                    merged_disp = merge_expanded_spans(spans, exp_toks, len(nline.display_words))
                    words_out: List[Dict[str, Any]] = []
                    last_end = int(got[0]["startMs"])
                    for di, dtext in enumerate(nline.display_words):
                        sp = merged_disp[di]
                        if sp is not None:
                            ws, we, wc = sp
                            last_end = we
                            words_out.append({
                                "wordIndex": di,
                                "text": dtext,
                                "startMs": ws,
                                "endMs": we,
                                "confidence": wc if wc is not None else 0.0,
                                "isAdlib": bool(nline.adlib_flags[di]),
                            })
                        else:
                            words_out.append({
                                "wordIndex": di,
                                "text": dtext,
                                "startMs": last_end,
                                "endMs": last_end + 1,
                                "confidence": 0.0,
                                "isAdlib": bool(nline.adlib_flags[di]),
                            })
                    merged_out[li] = words_out
                else:
                    spans = [(int(w["startMs"]), int(w["endMs"]), w.get("confidence")) for w in got]
                    merged_disp = merge_expanded_spans(spans, exp_toks, len(nline.display_words))
                    if any(sp is None for sp in merged_disp):
                        continue
                    merged_out[li] = [
                        {
                            "wordIndex": di,
                            "text": nline.display_words[di],
                            "startMs": merged_disp[di][0],  # type: ignore[index]
                            "endMs": merged_disp[di][1],  # type: ignore[index]
                            "confidence": merged_disp[di][2] if merged_disp[di][2] is not None else 0.0,  # type: ignore[index]
                            "isAdlib": bool(nline.adlib_flags[di]),
                        }
                        for di in range(len(nline.display_words))
                    ]
            return merged_out, ctc_fp16_flag

        if not skip_s2:
            from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor  # type: ignore

            processor = Wav2Vec2Processor.from_pretrained(WAV2VEC2_MODEL_ID, local_files_only=True)
            ctc_model = Wav2Vec2ForCTC.from_pretrained(WAV2VEC2_MODEL_ID, local_files_only=True).to(device)
            ctc_model.eval()
            ctc_fp16 = use_gpu
            if ctc_fp16 and hasattr(ctc_model, "half"):
                try:
                    ctc_model = ctc_model.half()
                except Exception as half_err:
                    _clear_err_traceback(half_err)
                    ctc_model = ctc_model.float()
                    ctc_fp16 = False
            try:
                vocab_dict = processor.tokenizer.get_vocab()
                vocab_spec = load_vocab_spec(vocab_dict)
                vocab_chars = build_vocab_char_set(vocab_dict)

                # Pass 1 CTC per chunk
                for chunk in chunks:
                    c_out, ctc_fp16 = _run_ctc_window(
                        ctc_model,
                        vocab_spec,
                        vocab_chars,
                        chunk["lines"],
                        int(chunk["startMs"]),
                        int(chunk["endMs"]),
                        ctc_fp16_flag=ctc_fp16,
                    )
                    for lidx, wlist in c_out.items():
                        s2_words_by_line[lidx] = wlist
                        s2_stage_by_line[lidx] = "ctc_refined"

                # Recovery Ladder Steps 1 & 2 (expanded window retry & core-only ad-lib retry)
                for chunk in chunks:
                    for ln in chunk["lines"]:
                        lidx = int(ln["lineIndex"])
                        disp = _extract_display_words(ln)
                        lrc_s = int(ln.get("lrcStartMs", chunk["startMs"]))
                        lrc_e = int(ln.get("lrcEndMs", chunk["endMs"]))
                        probe = merge_stage1_and_stage2_line(
                            lidx,
                            lrc_s,
                            lrc_e,
                            s1_words_by_line.get(lidx, []),
                            s2_words_by_line.get(lidx, []),
                            language=language,
                            is_raw_vocals=is_raw_vocals,
                            display_words=disp,
                            window_start_ms=int(chunk["startMs"]),
                            window_end_ms=int(chunk["endMs"]),
                            text=str(ln.get("text", "")),
                        )
                        p_sanity = audit_line_sanity(
                            probe,
                            window_start_ms=int(chunk["startMs"]),
                            window_end_ms=int(chunk["endMs"]),
                        )
                        has_mixed_adlib = any("(" in w or "[" in w for w in disp) and not is_adlib_line(disp)
                        if (
                            p_sanity["ok"]
                            and probe["alignmentStage"] not in ("fallback_linear", "energy_syllable_fallback")
                            and not (has_mixed_adlib and probe["alignmentStage"] == "whisper_dtw")
                        ):
                            continue

                        # Step 1: Expanded-window CTC retry (±1.6s)
                        exp_s = max(0, lrc_s - 1600)
                        exp_e = min(total_duration_ms, max(lrc_e, lrc_s + 1500) + 1600)
                        if not (p_sanity["ok"] and probe["alignmentStage"] == "whisper_dtw"):
                            r_out, ctc_fp16 = _run_ctc_window(
                                ctc_model, vocab_spec, vocab_chars, [ln], exp_s, exp_e, ctc_fp16_flag=ctc_fp16
                            )
                            if lidx in r_out:
                                r_cand = merge_stage1_and_stage2_line(
                                    lidx, lrc_s, lrc_e, s1_words_by_line.get(lidx, []), r_out[lidx],
                                    language=language, is_raw_vocals=is_raw_vocals, display_words=disp,
                                    window_start_ms=exp_s, window_end_ms=exp_e, text=str(ln.get("text", "")),
                                )
                                r_san = audit_line_sanity(r_cand, window_start_ms=exp_s, window_end_ms=exp_e)
                                if r_san["ok"] and r_san["score"] > p_sanity["score"]:
                                    s2_words_by_line[lidx] = r_out[lidx]
                                    s2_stage_by_line[lidx] = "ctc_expanded_retry"
                                    s2_reason_by_line[lidx] = f"expanded_retry:{'_'.join(p_sanity['flags'])}"
                                    continue

                        # Step 2: Core-only CTC retry stripping parenthetical ad-libs
                        if has_mixed_adlib:
                            c_out, ctc_fp16 = _run_ctc_window(
                                ctc_model, vocab_spec, vocab_chars, [ln], exp_s, exp_e,
                                core_only=True, ctc_fp16_flag=ctc_fp16
                            )
                            if lidx in c_out:
                                c_cand = merge_stage1_and_stage2_line(
                                    lidx, lrc_s, lrc_e, s1_words_by_line.get(lidx, []), c_out[lidx],
                                    language=language, is_raw_vocals=is_raw_vocals, display_words=disp,
                                    window_start_ms=exp_s, window_end_ms=exp_e, text=str(ln.get("text", "")),
                                )
                                c_san = audit_line_sanity(c_cand, window_start_ms=exp_s, window_end_ms=exp_e)
                                accepts_core = (
                                    c_san["ok"] and c_san["score"] > p_sanity["score"]
                                    if probe["alignmentStage"] == "whisper_dtw" and p_sanity["ok"]
                                    else c_san["ok"] and c_san["score"] >= p_sanity["score"]
                                )
                                if accepts_core:
                                    s2_words_by_line[lidx] = c_out[lidx]
                                    s2_stage_by_line[lidx] = "ctc_core_only"
                                    s2_reason_by_line[lidx] = f"core_only_adlib_retry:{'_'.join(p_sanity['flags'])}"

                # Build Pass 1 merged list for global drift check & Pass 2 targeted rescue
                pass1_lines: List[Dict[str, Any]] = []
                for chunk in chunks:
                    for ln in chunk["lines"]:
                        lidx = int(ln["lineIndex"])
                        disp = _extract_display_words(ln)
                        pass1_lines.append(
                            merge_stage1_and_stage2_line(
                                lidx,
                                int(ln.get("lrcStartMs", chunk["startMs"])),
                                int(ln.get("lrcEndMs", chunk["endMs"])),
                                s1_words_by_line.get(lidx, []),
                                s2_words_by_line.get(lidx, []),
                                language=language,
                                is_raw_vocals=is_raw_vocals,
                                display_words=disp,
                                window_start_ms=int(chunk["startMs"]),
                                window_end_ms=int(chunk["endMs"]),
                                ctc_stage_label=s2_stage_by_line.get(lidx, "whisper_ctc_refined"),
                                repair_reason=s2_reason_by_line.get(lidx),
                                text=str(ln.get("text", "")),
                            )
                        )

                drift_report = detect_drift_outliers(pass1_lines)
                for outlier in drift_report["outliers"]:
                    oi = int(outlier["index"])
                    old_ln = pass1_lines[oi]
                    lidx = int(old_ln["lineIndex"])
                    ln_raw = line_by_idx.get(lidx)
                    if ln_raw is None:
                        continue
                    gap_s = max(0, int(outlier["gap_start_ms"]))
                    gap_e = min(total_duration_ms, int(outlier["gap_end_ms"]))
                    if gap_e - gap_s < 350:
                        continue
                    p2_out, ctc_fp16 = _run_ctc_window(
                        ctc_model, vocab_spec, vocab_chars, [ln_raw], gap_s, gap_e, ctc_fp16_flag=ctc_fp16
                    )
                    if lidx not in p2_out:
                        continue
                    disp = _extract_display_words(ln_raw)
                    p2_cand = merge_stage1_and_stage2_line(
                        lidx,
                        int(old_ln.get("lrcStartMs", gap_s)),
                        int(old_ln.get("lrcEndMs", gap_e)),
                        s1_words_by_line.get(lidx, []),
                        p2_out[lidx],
                        language=language,
                        is_raw_vocals=is_raw_vocals,
                        display_words=disp,
                        window_start_ms=gap_s,
                        window_end_ms=gap_e,
                        ctc_stage_label="pass2_rescued",
                        repair_reason=f"pass2_rescue:{','.join(outlier['reasons'][:2])}",
                        text=str(old_ln.get("text", "")),
                    )
                    old_san = audit_line_sanity(old_ln)
                    new_san = audit_line_sanity(p2_cand, window_start_ms=gap_s, window_end_ms=gap_e)
                    if new_san["ok"] and new_san["score"] > old_san["score"]:
                        s2_words_by_line[lidx] = p2_out[lidx]
                        s2_stage_by_line[lidx] = "pass2_rescued"
                        s2_reason_by_line[lidx] = f"pass2_rescue:{','.join(outlier['reasons'][:2])}"
                        pass2_rescued_count += 1
            finally:
                ctc_model = None
                processor = None
                _release_gpu_memory(torch)

        # ── Build full merged track lines & run Part 3 Wave 9 Acoustic DSP ────
        dsp_profile_name = resolve_dsp_profile_name(audio_source)
        chunk_rms_cache: Dict[int, List[float]] = {}
        all_merged_lines: List[Dict[str, Any]] = []
        chunk_line_counts: List[int] = []

        for c_idx, chunk in enumerate(chunks):
            samples = read_s16_window_float(pcm_path, chunk["startMs"], chunk["endMs"], total_samples)
            rms_db = compute_rms_db(samples, hop_samples=160, win_samples=320)
            chunk_rms_cache[c_idx] = rms_db
            count_in_chunk = 0
            for ln in chunk["lines"]:
                lidx = int(ln["lineIndex"])
                disp = _extract_display_words(ln)
                merged = merge_stage1_and_stage2_line(
                    lidx,
                    int(ln.get("lrcStartMs", chunk["startMs"])),
                    int(ln.get("lrcEndMs", chunk["endMs"])),
                    s1_words_by_line.get(lidx, []),
                    s2_words_by_line.get(lidx, []),
                    language=language,
                    is_raw_vocals=is_raw_vocals,
                    display_words=disp,
                    window_start_ms=int(chunk["startMs"]),
                    window_end_ms=int(chunk["endMs"]),
                    rms_db=rms_db,
                    rms_start_ms=int(chunk["startMs"]),
                    rms_hop_ms=10,
                    ctc_stage_label=s2_stage_by_line.get(lidx, "whisper_ctc_refined"),
                    repair_reason=s2_reason_by_line.get(lidx),
                    text=str(ln.get("text", "")),
                )
                all_merged_lines.append(merged)
                count_in_chunk += 1
            chunk_line_counts.append(count_in_chunk)

        # Run vectorized pure-NumPy acoustic DSP refinement AFTER Pass 2
        dsp_metrics: Dict[str, Any] = {
            "dspProfile": dsp_profile_name,
            "tailExtendedCount": 0,
            "medianTailExtMs": 0,
            "onsetSnappedCount": 0,
            "medianOnsetSnapMs": 0,
        }
        if HAS_NUMPY and all_merged_lines and total_samples > 0:
            try:
                full_samples = read_s16_window_float(pcm_path, 0, total_duration_ms, total_samples)
                env = compute_vocal_envelope_numpy(
                    full_samples, sr=SAMPLE_RATE, profile_name=dsp_profile_name, start_ms=0
                )
                if env is not None:
                    dsp_metrics = refine_lines_with_dsp(all_merged_lines, env)
            except Exception as dsp_err:
                _clear_err_traceback(dsp_err)
                log_err_fn(f"Wave 9 DSP refinement skipped: {dsp_err}")
                enforce_monotonic_non_overlap(all_merged_lines)
        else:
            enforce_monotonic_non_overlap(all_merged_lines)

        stage_summary: Dict[str, int] = {
            "whisper_ctc_refined": 0,
            "ctc_refined": 0,
            "ctc_expanded_retry": 0,
            "ctc_core_only": 0,
            "pass2_rescued": 0,
            "whisper_dtw": 0,
            "energy_syllable_fallback": 0,
            "fallback_linear": 0,
        }
        for mln in all_merged_lines:
            st = str(mln.get("alignmentStage", "fallback_linear"))
            stage_summary[st] = stage_summary.get(st, 0) + 1

        wave9_metrics = summarize_wave9_metrics(
            all_merged_lines, dsp_metrics, pass2_rescued_count=pass2_rescued_count
        )

        # ── Emit finalized per-chunk window_done JSONL events ───────────────────
        line_cursor = 0
        for c_idx, chunk in enumerate(chunks):
            take_n = chunk_line_counts[c_idx]
            chunk_lines = all_merged_lines[line_cursor : line_cursor + take_n]
            line_cursor += take_n
            progress = round(((c_idx + 1) / float(len(chunks))) * 100.0, 1)
            emit_fn(
                {
                    "type": "window_done",
                    "requestId": req_id,
                    "engineId": HYBRID_ENGINE_ID,
                    "pipelineVersion": PIPELINE_VERSION,
                    "dspProfile": dsp_metrics.get("dspProfile", dsp_profile_name),
                    "windowIndex": c_idx,
                    "totalWindows": len(chunks),
                    "progress": progress,
                    "rmsStartMs": int(chunk["startMs"]),
                    "rmsHopMs": 10,
                    "rmsDb": chunk_rms_cache.get(c_idx, []),
                    "lines": chunk_lines,
                    "stageSummary": stage_summary,
                }
            )

        emit_fn(
            {
                "type": "done",
                "requestId": req_id,
                "engineId": HYBRID_ENGINE_ID,
                "totalWindows": len(chunks),
                "durationMs": total_duration_ms,
                "stageSummary": stage_summary,
                **wave9_metrics,
            }
        )
    except Exception as err:
        err_msg = str(err)
        _clear_err_traceback(err)
        log_err_fn(f"hybrid align failed: {err_msg}")
        emit_fn({"type": "error", "requestId": req_id, "engineId": HYBRID_ENGINE_ID, "error": err_msg})
    finally:
        w_model = None
        ctc_model = None
        processor = None
        _release_gpu_memory(torch)
        shutil.rmtree(tmp_dir, ignore_errors=True)
