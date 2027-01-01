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

import gc
import importlib.util
import json
import math
import os
import shutil
import sys
import tempfile
from typing import Any, Dict, List, Optional, Sequence, Tuple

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
) -> Dict[str, Any]:
    """
    Combines Stage-1 Whisper DTW output and optional Stage-2 `wav2vec2-large` CTC
    refinement with honest stage tags (`whisper_ctc_refined`, `whisper_dtw`, or
    `fallback_linear`) and zero artificial confidence boosting.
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
        if chosen and is_raw_vocals:
            clamped = clamp_line_pre_roll_drift(
                chosen[0]["startMs"],
                chosen[0]["endMs"],
                float(lrc_start_ms),
                is_raw_vocals=True,
            )
            chosen[0]["startMs"] = round(clamped, 1)
        return {
            "lineIndex": line_index,
            "startMs": round(chosen[0]["startMs"], 1),
            "endMs": round(chosen[-1]["endMs"], 1),
            "words": chosen,
            "overflow": False,
            "alignmentStage": "whisper_ctc_refined",
            "lineSource": "aligned",
        }

    if norm_s1:
        for sw in norm_s1:
            sw["whisperProb"] = sw["confidence"]
        if is_raw_vocals:
            clamped = clamp_line_pre_roll_drift(
                norm_s1[0]["startMs"],
                norm_s1[0]["endMs"],
                float(lrc_start_ms),
                is_raw_vocals=True,
            )
            norm_s1[0]["startMs"] = round(clamped, 1)
        return {
            "lineIndex": line_index,
            "startMs": round(norm_s1[0]["startMs"], 1),
            "endMs": round(norm_s1[-1]["endMs"], 1),
            "words": norm_s1,
            "overflow": False,
            "alignmentStage": "whisper_dtw",
            "lineSource": "aligned_whisper",
        }

    return {
        "lineIndex": line_index,
        "startMs": int(lrc_start_ms),
        "endMs": int(max(lrc_start_ms + 250, lrc_end_ms)),
        "words": [],
        "overflow": False,
        "alignmentStage": "fallback_linear",
        "lineSource": "fallback_linear",
    }


def download_hybrid_models(emit_fn) -> int:
    """
    Explicit opt-in model weight downloader for Whisper `large-v3` and
    `facebook/wav2vec2-large-960h-lv60-self`. Only runs when packages are present.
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
        emit_fn({"type": "progress", "percent": 5, "stageLabel": f"Downloading Whisper {WHISPER_MODEL_NAME} (~3.1 GB)..."})
        import whisper  # type: ignore

        whisper._download(whisper._MODELS[WHISPER_MODEL_NAME], os.path.join(os.path.expanduser("~"), ".cache", "whisper"), False)
        emit_fn({"type": "progress", "percent": 65, "stageLabel": f"Downloading {WAV2VEC2_MODEL_ID} (~1.26 GB)..."})
        from huggingface_hub import snapshot_download  # type: ignore

        snapshot_download(repo_id=WAV2VEC2_MODEL_ID)
        emit_fn({"type": "download_ok", "percent": 100, "stageLabel": "Hybrid models ready offline."})
        return 0
    except Exception as err:
        emit_fn({"type": "error", "error": f"Hybrid model download failed: {err}"})
        return 1


def _release_gpu_memory(torch_mod: Any) -> None:
    gc.collect()
    try:
        if torch_mod is not None and torch_mod.cuda.is_available():
            torch_mod.cuda.empty_cache()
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

            for c_idx, chunk in enumerate(chunks):
                samples = read_s16_window_float(pcm_path, chunk["startMs"], chunk["endMs"], total_samples)
                if not samples:
                    continue
                audio_np = np.asarray(samples, dtype=np.float32)
                chunk_text = "\n".join(str(ln.get("text", "")).strip() for ln in chunk["lines"] if str(ln.get("text", "")).strip())
                if not chunk_text:
                    continue
                lang_arg = None if language == "auto" else language
                try:
                    res = w_model.align(audio_np, chunk_text, language=lang_arg, fp16=use_gpu)
                except RuntimeError as rt_err:
                    log_err_fn(f"Whisper FP16 failed on chunk {c_idx}, retrying FP32: {rt_err}")
                    res = w_model.align(audio_np, chunk_text, language=lang_arg, fp16=False)

                flat_words: List[Dict[str, Any]] = []
                for seg in getattr(res, "segments", []) or []:
                    for wd in getattr(seg, "words", []) or []:
                        flat_words.append(
                            {
                                "text": str(getattr(wd, "word", "")).strip(),
                                "startMs": float(chunk["startMs"]) + float(getattr(wd, "start", 0.0)) * 1000.0,
                                "endMs": float(chunk["startMs"]) + float(getattr(wd, "end", 0.0)) * 1000.0,
                                "confidence": float(getattr(wd, "probability", 0.5) or 0.5),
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
            del w_model
            _release_gpu_memory(torch)

        # ── STAGE 2: wav2vec2-large CTC refinement (English only) ──────────────
        skip_s2 = language.lower() not in ("en", "english", "auto") or not avail["wav2vec2ModelCached"]
        s2_words_by_line: Dict[int, List[Dict[str, Any]]] = {}
        if not skip_s2:
            from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor  # type: ignore

            processor = Wav2Vec2Processor.from_pretrained(WAV2VEC2_MODEL_ID, local_files_only=True)
            ctc_model = Wav2Vec2ForCTC.from_pretrained(WAV2VEC2_MODEL_ID, local_files_only=True).to(device)
            ctc_model.eval()
            try:
                vocab_dict = processor.tokenizer.get_vocab()
                vocab_spec = load_vocab_spec(vocab_dict)
                for chunk in chunks:
                    samples = read_s16_window_float(pcm_path, chunk["startMs"], chunk["endMs"], total_samples)
                    normed = normalize_waveform_16k(samples, True)
                    token_ids, word_ranges = tokenize_transcript_to_ctc(chunk["lines"], vocab_spec)
                    if not token_ids or not normed:
                        continue
                    inp = torch.tensor([normed], dtype=torch.float32, device=device)
                    with torch.inference_mode():
                        logits = ctc_model(inp).logits.float().squeeze(0)
                        log_probs = torch.log_softmax(logits, dim=-1).cpu().tolist()
                    frame_ms = compute_frame_duration_ms(len(normed), len(log_probs), SAMPLE_RATE)
                    ctc_res = ctc_viterbi_align_float32(
                        log_probs,
                        token_ids,
                        vocab_spec["blank_id"],
                        word_ranges,
                        frame_duration_ms=frame_ms,
                        window_start_ms=int(chunk["startMs"]),
                    )
                    if not ctc_res.get("overflow"):
                        for w in ctc_res.get("words", []):
                            lidx = int(w["lineIndex"])
                            s2_words_by_line.setdefault(lidx, []).append(w)
            finally:
                del ctc_model
                del processor
                _release_gpu_memory(torch)

        # ── Emit merged per-chunk window_done JSONL events ─────────────────────
        stage_summary = {"whisper_ctc_refined": 0, "whisper_dtw": 0, "fallback_linear": 0}
        for c_idx, chunk in enumerate(chunks):
            samples = read_s16_window_float(pcm_path, chunk["startMs"], chunk["endMs"], total_samples)
            rms_db = compute_rms_db(samples, hop_samples=160, win_samples=320)
            merged_lines = []
            for ln in chunk["lines"]:
                lidx = int(ln["lineIndex"])
                merged = merge_stage1_and_stage2_line(
                    lidx,
                    int(ln.get("lrcStartMs", chunk["startMs"])),
                    int(ln.get("lrcEndMs", chunk["endMs"])),
                    s1_words_by_line.get(lidx, []),
                    s2_words_by_line.get(lidx, []),
                    language=language,
                    is_raw_vocals=is_raw_vocals,
                )
                stage_summary[merged["alignmentStage"]] = stage_summary.get(merged["alignmentStage"], 0) + 1
                merged_lines.append(merged)

            progress = round(((c_idx + 1) / float(len(chunks))) * 100.0, 1)
            emit_fn(
                {
                    "type": "window_done",
                    "requestId": req_id,
                    "engineId": HYBRID_ENGINE_ID,
                    "windowIndex": c_idx,
                    "totalWindows": len(chunks),
                    "progress": progress,
                    "rmsStartMs": int(chunk["startMs"]),
                    "rmsHopMs": 10,
                    "rmsDb": rms_db,
                    "lines": merged_lines,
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
            }
        )
    except Exception as err:
        log_err_fn(f"hybrid align failed: {err}")
        emit_fn({"type": "error", "requestId": req_id, "engineId": HYBRID_ENGINE_ID, "error": str(err)})
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
