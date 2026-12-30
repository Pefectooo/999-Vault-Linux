import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { WebContents } from 'electron';
import { encodeVaultAudioUrl } from './protocol.js';
import { releaseGpuLock, tryAcquireGpuLock } from './gpuLock.js';
import type {
  CachedStemsResult,
  CachedStemVariant,
  StemModelOption,
  StemPerformanceMode,
  StemsCacheListItem,
  StemsEngineStatus,
  StemsExecutionDiagnostics,
  StemsJobProgress,
  StemsSetupProgress,
} from './types.js';

export const AVAILABLE_STEM_MODELS: StemModelOption[] = [
  {
    id: 'bs-roformer-viperx-1297',
    filename: 'model_bs_roformer_ep_317_sdr_12.9755.ckpt',
    name: 'BS-RoFormer ViperX 1297',
    architecture: 'BS-RoFormer',
    description: 'Studio-grade 2-stem vocal/instrumental separation (SDR 12.98 dB). Best clarity for Juice WRLD vocals & 808s.',
    approxSizeMB: 640,
    recommended: true,
  },
  {
    id: 'mel-band-roformer-karaoke',
    filename: 'mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt',
    name: 'Mel-Band RoFormer Karaoke',
    architecture: 'Mel-Band RoFormer',
    description: 'Mel-Band RoFormer tuned for crisp lead vocal isolation with minimal backing bleed.',
    approxSizeMB: 450,
  },
  {
    id: 'mel-band-roformer-kimberley',
    filename: 'model_mel_band_roformer_ep_3005_sdr_11.4360.ckpt',
    name: 'Mel-Band RoFormer Kimberley',
    architecture: 'Mel-Band RoFormer',
    description: 'Fast, lightweight Mel-Band RoFormer model ideal for CPU systems and quick previews.',
    approxSizeMB: 435,
  },
];

export const DEFAULT_STEM_MODEL = AVAILABLE_STEM_MODELS[0]!.filename;

export const AI_DEREVERB_MODEL = 'dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt';

export const DEFAULT_STEM_PERFORMANCE_MODE: StemPerformanceMode = 'fast';

interface PersistedStemsConfig {
  selectedModel: string;
  cacheLimitGb: number;
  performanceMode: StemPerformanceMode;
}

interface StemCacheMeta {
  trackHash: string;
  modelFilename: string;
  performanceMode?: StemPerformanceMode;
  sourceFilePath?: string;
  trackTitle?: string;
  trackArtist?: string;
  vocalsFile: string;
  instrumentalFile: string;
  dryVocalsFile?: string | null;
  createdAt: number;
  lastAccessedAt: number;
  totalBytes: number;
}

export function getAiStemsPaths(): {
  configDir: string;
  venvDir: string;
  toolsVenvDir: string;
  modelsDir: string;
  cacheDir: string;
  configPath: string;
  venvPython: string;
  venvPip: string;
  venvSeparator: string;
  toolsUvBin: string;
} {
  const home = os.homedir();
  const configDir = path.join(home, '.config', '999-vault-linux');
  const venvDir = path.join(configDir, 'venv');
  const toolsVenvDir = path.join(configDir, 'tools-venv');
  const modelsDir = path.join(configDir, 'models');
  const cacheDir = path.join(home, '.cache', '999-vault', 'stems');
  const binDir = process.platform === 'win32' ? 'Scripts' : 'bin';
  const ext = process.platform === 'win32' ? '.exe' : '';
  return {
    configDir,
    venvDir,
    toolsVenvDir,
    modelsDir,
    cacheDir,
    configPath: path.join(configDir, 'ai-stems-config.json'),
    venvPython: path.join(venvDir, binDir, `python${ext}`),
    venvPip: path.join(venvDir, binDir, `pip${ext}`),
    venvSeparator: path.join(venvDir, binDir, `audio-separator${ext}`),
    toolsUvBin: path.join(toolsVenvDir, binDir, `uv${ext}`),
  };
}

export function computeStemTrackHash(
  filePath: string,
  fileSize: number,
  mtimeMs: number,
  modelFilename: string,
  performanceMode?: StemPerformanceMode
): string {
  const normalized = path.resolve(filePath);
  const modeSuffix = performanceMode ? `|${resolveValidPerformanceMode(performanceMode)}` : '';
  const raw = `${normalized}|${Math.round(fileSize)}|${Math.round(mtimeMs)}|${modelFilename}${modeSuffix}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 20);
}

export function resolveValidModelFilename(requested?: string | null): string {
  if (!requested) return DEFAULT_STEM_MODEL;
  const match = AVAILABLE_STEM_MODELS.find((m) => m.filename === requested || m.id === requested);
  return match ? match.filename : DEFAULT_STEM_MODEL;
}

export function resolveValidPerformanceMode(requested?: string | null): StemPerformanceMode {
  if (requested === 'fast' || requested === 'balanced' || requested === 'studio') {
    return requested;
  }
  return DEFAULT_STEM_PERFORMANCE_MODE;
}

/**
 * Selects the optimal PyTorch ROCm wheel channel order for the detected AMD GFX target.
 * RDNA 4 GPUs (RX 9060 XT `gfx1200`, RX 9070 / 9070 XT `gfx1201`) require ROCm 7.0+
 * (ROCm 7.2 / nightly 7.2 / nightly 7.1) for native prebuilt kernels; ROCm 6.4 lacks
 * `gfx1200` kernels and silently falls back to CPU unless upgraded.
 */
export function buildRocmWheelChannels(
  amdGfxTarget: string | null | undefined
): Array<{ label: string; args: string[] }> {
  const isRdna4 = /^gfx12/i.test((amdGfxTarget ?? '').trim());
  const rocm72 = {
    label: 'ROCm 7.2',
    args: ['-m', 'pip', 'install', 'torch', 'torchaudio', '--index-url', 'https://download.pytorch.org/whl/rocm7.2'],
  };
  const rocm72Nightly = {
    label: 'ROCm 7.2 Nightly',
    args: [
      '-m',
      'pip',
      'install',
      '--pre',
      'torch',
      'torchaudio',
      '--index-url',
      'https://download.pytorch.org/whl/nightly/rocm7.2',
    ],
  };
  const rocm71Nightly = {
    label: 'ROCm 7.1 Nightly',
    args: [
      '-m',
      'pip',
      'install',
      '--pre',
      'torch',
      'torchaudio',
      '--index-url',
      'https://download.pytorch.org/whl/nightly/rocm7.1',
    ],
  };
  const rocm64 = {
    label: 'ROCm 6.4',
    args: ['-m', 'pip', 'install', 'torch', 'torchaudio', '--index-url', 'https://download.pytorch.org/whl/rocm6.4'],
  };
  const rocm63 = {
    label: 'ROCm 6.3',
    args: ['-m', 'pip', 'install', 'torch', 'torchaudio', '--index-url', 'https://download.pytorch.org/whl/rocm6.3'],
  };
  const rocm62 = {
    label: 'ROCm 6.2',
    args: ['-m', 'pip', 'install', 'torch', 'torchaudio', '--index-url', 'https://download.pytorch.org/whl/rocm6.2'],
  };

  if (isRdna4) {
    return [rocm72, rocm72Nightly, rocm71Nightly, rocm64];
  }
  return [rocm64, rocm72, rocm63, rocm62, rocm72Nightly];
}

export const WARM_WORKER_IDLE_MS = 120_000;
export const SEPARATION_JOB_TIMEOUT_MS = 900_000;
export const WARM_WORKER_JSON_PREFIX = '__VAULT_WORKER_JSON__:';

export interface SeparatorInferenceConfig {
  batchSize: number;
  overlap: number;
  segmentSize: number;
  autocast: boolean;
}

/**
 * Resolves typed MDXC inference parameters for BS-RoFormer / Mel-Band RoFormer
 * so both the persistent warm worker and CLI fallback share identical settings.
 */
export function resolveSeparatorInferenceConfig(
  mode: StemPerformanceMode,
  useGpu: boolean,
  conservativeGpu = false
): SeparatorInferenceConfig {
  const validMode = resolveValidPerformanceMode(mode);
  if (!useGpu) {
    return {
      batchSize: 1,
      overlap: validMode === 'studio' ? 4 : 2,
      segmentSize: 256,
      autocast: false,
    };
  }
  if (conservativeGpu) {
    return {
      batchSize: 1,
      overlap: validMode === 'studio' ? 8 : validMode === 'balanced' ? 4 : 2,
      segmentSize: 256,
      autocast: false,
    };
  }
  if (validMode === 'studio') {
    return {
      batchSize: 2,
      overlap: 8,
      segmentSize: 256,
      autocast: false,
    };
  }
  if (validMode === 'balanced') {
    return {
      batchSize: 4,
      overlap: 4,
      segmentSize: 256,
      autocast: true,
    };
  }
  return {
    batchSize: 4,
    overlap: 2,
    segmentSize: 256,
    autocast: true,
  };
}

/**
 * Builds `audio-separator` MDXC inference flags for BS-RoFormer / Mel-Band RoFormer.
 * Default CLI values (`batch=1`, `overlap=8`, FP32) severely underutilize GPUs and perform
 * 8x redundant sliding-window passes. Enabling FP16 `--use_autocast`, `batch=4`, and
 * `overlap=2` yields ~10–12x speedup on modern 16GB GPUs with virtually identical SDR.
 */
export function buildSeparatorPerformanceArgs(
  mode: StemPerformanceMode,
  useGpu: boolean,
  conservativeGpu = false
): string[] {
  const cfg = resolveSeparatorInferenceConfig(mode, useGpu, conservativeGpu);
  const args = ['--mdxc_batch_size', String(cfg.batchSize), '--mdxc_overlap', String(cfg.overlap)];
  if (cfg.autocast) {
    args.push('--use_autocast');
  }
  return args;
}

export function buildWarmWorkerKey(params: {
  modelFilename: string;
  performanceMode: StemPerformanceMode;
  useGpu: boolean;
  conservativeGpu: boolean;
  outputFormat?: string;
  normalization?: number;
}): string {
  const tier = params.useGpu ? (params.conservativeGpu ? 'gpu-safe' : 'gpu') : 'cpu';
  const fmt = (params.outputFormat ?? 'FLAC').toUpperCase();
  const norm = typeof params.normalization === 'number' ? params.normalization : 0.9;
  return `${params.modelFilename}|${resolveValidPerformanceMode(params.performanceMode)}|${tier}|${fmt}|${norm}`;
}

export function shouldReuseWarmWorker(
  currentKey: string | null | undefined,
  nextKey: string,
  workerAlive: boolean
): boolean {
  return Boolean(workerAlive && currentKey && currentKey === nextKey);
}

export function buildExecutionDiagnostics(input: {
  device: 'rocm' | 'cuda' | 'cpu';
  provider: string;
  model: string;
  performanceMode: StemPerformanceMode;
  config: SeparatorInferenceConfig;
  warmWorkerReused: boolean;
  elapsedMs: number;
  modelLoadMs?: number | null;
  inferenceMs?: number | null;
  fallbackReason?: string | null;
}): StemsExecutionDiagnostics {
  const cleanReason = input.fallbackReason?.trim() ? input.fallbackReason.trim() : null;
  return {
    device: input.device,
    provider: input.provider.trim() || (input.device === 'cpu' ? 'PyTorch CPU' : input.device.toUpperCase()),
    model: input.model,
    performanceMode: resolveValidPerformanceMode(input.performanceMode),
    batchSize: input.config.batchSize,
    overlap: input.config.overlap,
    segmentSize: input.config.segmentSize,
    autocast: input.config.autocast,
    warmWorkerReused: Boolean(input.warmWorkerReused),
    elapsedMs: Math.max(0, Math.round(input.elapsedMs)),
    modelLoadMs:
      typeof input.modelLoadMs === 'number' && Number.isFinite(input.modelLoadMs)
        ? Math.max(0, Math.round(input.modelLoadMs))
        : null,
    inferenceMs:
      typeof input.inferenceMs === 'number' && Number.isFinite(input.inferenceMs)
        ? Math.max(0, Math.round(input.inferenceMs))
        : null,
    fallbackReason: cleanReason,
  };
}

export function formatDiagnosticsLogLine(
  jobKind: 'separate' | 'dereverb',
  d: StemsExecutionDiagnostics
): string {
  const safeProvider = d.provider.replace(/"/g, "'");
  const safeFallback = d.fallbackReason ? d.fallbackReason.replace(/[\r\n"]+/g, ' ').slice(0, 160) : 'none';
  return `[ai-stems] kind=${jobKind} device=${d.device} provider="${safeProvider}" model=${d.model} mode=${d.performanceMode} batch=${d.batchSize} overlap=${d.overlap} seg=${d.segmentSize} autocast=${d.autocast ? 1 : 0} warm=${d.warmWorkerReused ? 1 : 0} elapsed_ms=${d.elapsedMs} load_ms=${d.modelLoadMs ?? -1} infer_ms=${d.inferenceMs ?? -1} fallback="${safeFallback}"`;
}

export interface WarmWorkerResponseMessage {
  type: 'ready' | 'job_result' | 'shutdown_ok';
  job_id?: string;
  ok?: boolean;
  warm_reused?: boolean;
  model_load_ms?: number | null;
  inference_ms?: number | null;
  output_files?: string[];
  error?: string;
  traceback_tail?: string[];
}

export function parseWarmWorkerJsonLine(line: string): WarmWorkerResponseMessage | null {
  const idx = line.indexOf(WARM_WORKER_JSON_PREFIX);
  if (idx < 0) return null;
  const rawJson = line.slice(idx + WARM_WORKER_JSON_PREFIX.length).trim();
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as WarmWorkerResponseMessage;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Coalesces rapid stdout/stderr progress bursts (e.g. tqdm bars) so Electron IPC
 * and renderer React renders stay responsive, while always emitting status/stage
 * transitions and terminal events immediately.
 */
export function createJobProgressThrottler(
  emit: (payload: StemsJobProgress) => void,
  minIntervalMs = 120,
  nowFn: () => number = () => Date.now()
): {
  emit: (payload: StemsJobProgress) => void;
  flush: () => void;
  reset: () => void;
} {
  let lastEmitAt = -Infinity;
  let lastStatus: StemsJobProgress['status'] | null = null;
  let lastStage: string | null = null;
  let pending: StemsJobProgress | null = null;

  const sendNow = (payload: StemsJobProgress, now: number) => {
    pending = null;
    lastEmitAt = now;
    lastStatus = payload.status;
    lastStage = payload.stage;
    emit(payload);
  };

  return {
    emit(payload: StemsJobProgress) {
      const now = nowFn();
      const isTerminal =
        payload.status === 'ready' ||
        payload.status === 'error' ||
        payload.status === 'cancelled' ||
        payload.pct >= 100;
      const isTransition = payload.status !== lastStatus || payload.stage !== lastStage;
      if (isTerminal || isTransition || now - lastEmitAt >= minIntervalMs) {
        sendNow(payload, now);
      } else {
        pending = payload;
      }
    },
    flush() {
      if (pending) {
        sendNow(pending, nowFn());
      }
    },
    reset() {
      lastEmitAt = -Infinity;
      lastStatus = null;
      lastStage = null;
      pending = null;
    },
  };
}

/**
 * Persistent JSON-lines Python worker that keeps PyTorch, ROCm/CUDA context,
 * and the loaded RoFormer Separator model warm across consecutive separation jobs.
 * All file paths are passed via UTF-8 JSON over stdin (never interpolated into code).
 */
export function buildWarmWorkerScript(): string {
  return [
    buildBeartypeCompatPrelude(),
    'import gc',
    'import inspect',
    'import json',
    'import os',
    'import time',
    'import traceback',
    'import torch',
    'from audio_separator.separator import Separator',
    `PREFIX = ${JSON.stringify(WARM_WORKER_JSON_PREFIX)}`,
    'def emit_json(obj):',
    '    sys.stdout.write(PREFIX + json.dumps(obj, ensure_ascii=True) + "\\n")',
    '    sys.stdout.flush()',
    'def release_gpu_cache():',
    '    gc.collect()',
    '    try:',
    '        if torch.cuda.is_available():',
    '            torch.cuda.empty_cache()',
    '    except Exception:',
    '        pass',
    'sep = None',
    'loaded_key = None',
    'sep_init_params = set(inspect.signature(Separator.__init__).parameters.keys())',
    'emit_json({"type": "ready"})',
    'for raw_line in sys.stdin:',
    '    line = raw_line.strip()',
    '    if not line:',
    '        continue',
    '    try:',
    '        req = json.loads(line)',
    '    except Exception as parse_err:',
    '        emit_json({"type": "job_result", "ok": False, "error": f"Invalid worker payload: {parse_err}"})',
    '        continue',
    '    cmd = req.get("cmd")',
    '    if cmd == "shutdown":',
    '        sep = None',
    '        loaded_key = None',
    '        release_gpu_cache()',
    '        emit_json({"type": "shutdown_ok"})',
    '        break',
    '    if cmd != "run":',
    '        emit_json({"type": "job_result", "job_id": req.get("job_id"), "ok": False, "error": f"Unknown worker cmd: {cmd}"})',
    '        continue',
    '    job_id = req.get("job_id")',
    '    input_path = req["input_path"]',
    '    output_dir = req["output_dir"]',
    '    models_dir = req["models_dir"]',
    '    model_filename = req["model_filename"]',
    '    output_format = req.get("output_format", "FLAC")',
    '    normalization = float(req.get("normalization", 0.9))',
    '    batch_size = int(req.get("batch_size", 4))',
    '    overlap = int(req.get("overlap", 2))',
    '    segment_size = int(req.get("segment_size", 256))',
    '    use_autocast = bool(req.get("use_autocast", False))',
    '    cfg_key = (models_dir, model_filename, output_format, normalization, batch_size, overlap, segment_size, use_autocast)',
    '    warm_reused = False',
    '    model_load_ms = 0',
    '    inference_ms = 0',
    '    try:',
    '        os.makedirs(output_dir, exist_ok=True)',
    '        if sep is not None and loaded_key == cfg_key:',
    '            warm_reused = True',
    '        else:',
    '            if sep is not None:',
    '                sep = None',
    '                loaded_key = None',
    '                release_gpu_cache()',
    '            t_load = time.perf_counter()',
    '            candidate_kwargs = {',
    '                "model_file_dir": models_dir,',
    '                "output_dir": output_dir,',
    '                "output_format": output_format,',
    '                "normalization_threshold": normalization,',
    '                "use_autocast": use_autocast,',
    '                "mdxc_params": {"segment_size": segment_size, "override_model_segment_size": False, "batch_size": batch_size, "overlap": overlap, "pitch_shift": 0},',
    '            }',
    '            init_kwargs = {k: v for k, v in candidate_kwargs.items() if k in sep_init_params}',
    '            sep = Separator(**init_kwargs)',
    '            sep.load_model(model_filename=model_filename)',
    '            loaded_key = cfg_key',
    '            model_load_ms = int((time.perf_counter() - t_load) * 1000)',
    '        sep.output_dir = output_dir',
    '        if hasattr(sep, "output_format"):',
    '            sep.output_format = output_format',
    '        mi = getattr(sep, "model_instance", None)',
    '        if mi is not None:',
    '            if hasattr(mi, "output_dir"):',
    '                mi.output_dir = output_dir',
    '            if hasattr(mi, "output_format"):',
    '                mi.output_format = output_format',
    '        t_inf = time.perf_counter()',
    '        out_files = sep.separate(input_path)',
    '        inference_ms = int((time.perf_counter() - t_inf) * 1000)',
    '        emit_json({"type": "job_result", "job_id": job_id, "ok": True, "warm_reused": warm_reused, "model_load_ms": model_load_ms, "inference_ms": inference_ms, "output_files": [str(f) for f in (out_files or [])]})',
    '    except Exception as exc:',
    '        tb_lines = [l.strip() for l in traceback.format_exc().splitlines() if l.strip()][-10:]',
    '        emit_json({"type": "job_result", "job_id": job_id, "ok": False, "warm_reused": warm_reused, "model_load_ms": model_load_ms, "inference_ms": inference_ms, "error": str(exc), "traceback_tail": tb_lines})',
  ].join('\n');
}

export function parseWorkerProgressLine(line: string): { pct?: number; stage?: string } {
  const trimmed = line.trim();
  if (!trimmed) return {};

  // Match tqdm progress bars e.g. " 64%|██████▍   | 32/50" or "Downloading: 42%"
  const pctMatch = trimmed.match(/(?:^|\s|[:|])(\d{1,3})%(?:\||\s|$)/);
  const pct = pctMatch ? Math.max(0, Math.min(100, parseInt(pctMatch[1]!, 10))) : undefined;

  const lower = trimmed.toLowerCase();
  if (lower.includes('downloading') || lower.includes('fetching')) {
    return { pct, stage: 'Downloading RoFormer model weights...' };
  }
  if (lower.includes('loading model') || lower.includes('load_model')) {
    return { pct: pct ?? 12, stage: 'Loading RoFormer neural network...' };
  }
  if (lower.includes('separating') || lower.includes('processing') || lower.includes('inference')) {
    return { pct, stage: 'Separating Vocals & Instrumental...' };
  }
  if (lower.includes('saving') || lower.includes('writing') || lower.includes('ffmpeg')) {
    return { pct: pct ?? 94, stage: 'Encoding isolated stems...' };
  }
  if (pct !== undefined) {
    return { pct };
  }
  return {};
}

export function normalizeAudioSeparatorVersion(raw: string): string {
  const firstLine = raw.split('\n')[0]?.trim() || '';
  const cleaned = firstLine.replace(/^audio[-_\s]?separator\s+/i, '').trim();
  return cleaned || 'installed';
}

/**
 * Python 3.14 (PEP 649) breaks @beartype on BSRoformer/MelBandRoformer.__init__
 * (`collections.abc.Callable | None` union annotation). Patching beartype before
 * importing audio_separator lets RoFormer models load & separate cleanly on
 * rolling Linux distros (Arch, CachyOS, Fedora) without downgrading Python.
 */
export function buildBeartypeCompatPrelude(): string {
  return [
    'import sys',
    'try:',
    '    import beartype as _bt',
    '    _orig_bt = _bt.beartype',
    '    _py314_plus = sys.version_info >= (3, 14)',
    '    def _safe_beartype(obj=None, *args, **kwargs):',
    '        if _py314_plus:',
    '            return obj if obj is not None else (lambda target: target)',
    '        if obj is not None:',
    '            try:',
    '                return _orig_bt(obj, *args, **kwargs)',
    '            except Exception:',
    '                return obj',
    '        def _dec(target):',
    '            try:',
    '                return _orig_bt(*args, **kwargs)(target)',
    '            except Exception:',
    '                return target',
    '        return _dec',
    '    _bt.beartype = _safe_beartype',
    '    try:',
    '        import beartype._decor.decorcache as _bt_dc',
    '        _bt_dc.beartype = _safe_beartype',
    '    except Exception:',
    '        pass',
    'except Exception:',
    '    pass',
  ].join('\n');
}

export function parsePythonMajorMinor(versionStr: string | null | undefined): { major: number; minor: number } | null {
  if (!versionStr) return null;
  const m = versionStr.match(/(\d+)\.(\d+)/);
  if (!m) return null;
  return { major: parseInt(m[1]!, 10), minor: parseInt(m[2]!, 10) };
}

/**
 * Decodes Linux KFD sysfs `gfx_target_version` integer (e.g. 100302 -> "gfx1032",
 * 110001 -> "gfx1101", 120001 -> "gfx1201", 90010 -> "gfx90a").
 */
export function decodeKfdGfxTargetVersion(numeric: number): string | null {
  if (!Number.isFinite(numeric) || numeric < 80000) return null;
  const major = Math.floor(numeric / 10000);
  const minor = Math.floor((numeric % 10000) / 100);
  const stepping = numeric % 100;
  return `gfx${major}${minor}${stepping.toString(16)}`;
}

/**
 * Maps consumer AMD RDNA1/RDNA2/RDNA3 GFX architectures that lack dedicated
 * prebuilt ROCm kernels to their nearest binary-compatible HSA override target.
 */
export function computeHsaOverrideForGfx(gfxTarget: string | null | undefined): string | null {
  if (!gfxTarget) return null;
  const g = gfxTarget.trim().toLowerCase();
  // RDNA2 consumer GPUs (RX 6700 XT gfx1031, RX 6600/6650 XT gfx1032, RX 6500 XT gfx1034, RDNA2 iGPUs) & RDNA1
  if (/^gfx103[1-6]$/.test(g) || /^gfx101[0-2]$/.test(g)) {
    return '10.3.0';
  }
  // RDNA3 consumer GPUs (RX 7700/7800 XT gfx1101, RX 7600 gfx1102, RDNA3 iGPUs gfx1103)
  if (/^gfx110[1-3]$/.test(g)) {
    return '11.0.0';
  }
  // Natively compiled in ROCm 6.2-6.4+: gfx1030, gfx1100, gfx1200, gfx1201, gfx908, gfx90a, gfx942
  return null;
}

export function isRocmRuntimeFailure(
  lines: string[],
  code: number | null,
  signal: NodeJS.Signals | null
): boolean {
  if (signal === 'SIGSEGV' || signal === 'SIGABRT' || signal === 'SIGILL') return true;
  if (code === 134 || code === 139) return true;
  const joined = lines.join('\n');
  return /hipError|HSA_STATUS_ERROR|miopen|rocblas|invalid device function|no kernel image is available|memory access fault|segmentation fault|rocm.*error|out of memory|cuda error|aotriton/i.test(
    joined
  );
}

/**
 * Parses integrated loudness (LUFS) from `ffmpeg -af ebur128` stderr output.
 * Extracts the final Summary `I: -XX.X LUFS` value.
 */
export function parseEbur128IntegratedLufs(ffmpegOutput: string): number | null {
  if (!ffmpegOutput) return null;
  const summaryIdx = ffmpegOutput.lastIndexOf('Summary:');
  const searchRegion = summaryIdx >= 0 ? ffmpegOutput.slice(summaryIdx) : ffmpegOutput;
  const matches = [...searchRegion.matchAll(/\bI:\s*(-?\d+(?:\.\d+)?)\s*LUFS\b/gi)];
  const last = matches[matches.length - 1];
  if (!last || !last[1]) return null;
  const value = parseFloat(last[1]);
  if (!Number.isFinite(value) || value < -65 || value > 3) return null;
  return Math.round(value * 100) / 100;
}

/**
 * Computes ReplayGain / Loudness Normalization gain in dB relative to target (-14 LUFS),
 * safely clamped to [-12 dB, +9 dB] to prevent excessive noise floor lift or clipping.
 */
export function computeLoudnessGainDb(lufs: number, targetLufs = -14): number {
  if (!Number.isFinite(lufs)) return 0;
  const raw = targetLufs - lufs;
  const clamped = Math.max(-12, Math.min(9, raw));
  return Math.round(clamped * 100) / 100;
}

export async function measureTrackLoudness(
  filePath: string
): Promise<{ lufs: number | null; gainDb: number }> {
  const resolved = path.resolve(filePath);
  if (!(await fileExists(resolved))) {
    return { lufs: null, gainDb: 0 };
  }
  const res = await runCommandCapture(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', resolved, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'],
    25000
  );
  const lufs = parseEbur128IntegratedLufs(`${res.stdout}\n${res.stderr}`);
  if (lufs === null) return { lufs: null, gainDb: 0 };
  return { lufs, gainDb: computeLoudnessGainDb(lufs) };
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

const activeTransientProcesses = new Set<ChildProcess>();

export function stopAllTransientProcesses(): void {
  for (const child of Array.from(activeTransientProcesses)) {
    try {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    } catch {
      // ignore teardown errors
    }
    activeTransientProcesses.delete(child);
  }
}

function runCommandCapture(
  cmd: string,
  args: string[],
  timeoutMs = 8000,
  env?: NodeJS.ProcessEnv
): Promise<{ ok: boolean; code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const child = spawn(cmd, args, {
      shell: false,
      env: env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    activeTransientProcesses.add(child);

    const finish = (result: { ok: boolean; code: number | null; stdout: string; stderr: string }) => {
      activeTransientProcesses.delete(child);
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    const timer = setTimeout(() => {
      if (!settled) {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish({ ok: false, code: null, stdout, stderr: `${stderr}\nTimed out` });
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      finish({ ok: false, code: null, stdout, stderr: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      finish({ ok: code === 0, code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

interface WarmWorkerHandle {
  key: string;
  child: ChildProcess;
  idleTimer: ReturnType<typeof setTimeout> | null;
  busy: boolean;
  ready: boolean;
  stdoutBuf: string;
  stderrBuf: string;
  onMessage: ((msg: WarmWorkerResponseMessage) => void) | null;
  onProgressLine: ((line: string) => void) | null;
  onExit: ((code: number | null, signal: NodeJS.Signals | null) => void) | null;
}

interface ActiveJobHandle {
  trackId: string;
  trackHash: string;
  child: ChildProcess;
  usingWarmWorker: boolean;
  cancelled: boolean;
  exitPromise: Promise<void>;
  resolveExit: () => void;
}

function terminateChildEscalating(child: ChildProcess, graceMs = 1500): void {
  if (child.killed || child.exitCode !== null || child.signalCode !== null) return;
  try {
    child.kill('SIGTERM');
  } catch {
    return;
  }
  const killTimer = setTimeout(() => {
    try {
      if (!child.killed && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
    } catch {
      // ignore
    }
  }, graceMs);
  killTimer.unref?.();
  child.once('close', () => clearTimeout(killTimer));
}

async function moveFileAtomic(src: string, dest: string): Promise<void> {
  try {
    await fs.rename(src, dest);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EXDEV') {
      await fs.copyFile(src, dest);
      await fs.unlink(src).catch(() => {});
      return;
    }
    throw err;
  }
}

class AiStemsManager {
  private config: PersistedStemsConfig = {
    selectedModel: DEFAULT_STEM_MODEL,
    cacheLimitGb: 5,
    performanceMode: DEFAULT_STEM_PERFORMANCE_MODE,
  };
  private configLoaded = false;
  private setupChild: ChildProcess | null = null;
  private installing = false;
  private downloadingModel = false;
  private activeJob: ActiveJobHandle | null = null;
  private warmWorker: WarmWorkerHandle | null = null;
  private activeTempDirs = new Set<string>();
  private lastDiagnostics: StemsExecutionDiagnostics | null = null;
  private cachedGpu: {
    backend: 'cuda' | 'rocm' | 'cpu';
    name: string | null;
    amdGfxTarget: string | null;
    amdHsaOverride: string | null;
  } | null = null;
  private cachedTorchProbe: {
    active: boolean;
    runtimeLabel: string | null;
    deviceName: string | null;
    effectiveHsaOverride: string | null;
    kernelError: string | null;
  } | null = null;
  private setupProgress: StemsSetupProgress = {
    active: false,
    kind: 'idle',
    pct: 0,
    step: '',
    detail: '',
    error: null,
  };

  private async ensureConfig(): Promise<PersistedStemsConfig> {
    if (this.configLoaded) return this.config;
    const { configDir, modelsDir, cacheDir, configPath } = getAiStemsPaths();
    await fs.mkdir(configDir, { recursive: true }).catch(() => {});
    await fs.mkdir(modelsDir, { recursive: true }).catch(() => {});
    await fs.mkdir(cacheDir, { recursive: true }).catch(() => {});
    try {
      const raw = await fs.readFile(configPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStemsConfig>;
      this.config = {
        selectedModel: resolveValidModelFilename(parsed.selectedModel),
        cacheLimitGb:
          typeof parsed.cacheLimitGb === 'number' && parsed.cacheLimitGb >= 0 && parsed.cacheLimitGb <= 100
            ? parsed.cacheLimitGb
            : 5,
        performanceMode: resolveValidPerformanceMode(parsed.performanceMode),
      };
    } catch {
      // use defaults
    }
    this.configLoaded = true;
    return this.config;
  }

  private async saveConfig(): Promise<void> {
    const { configDir, configPath } = getAiStemsPaths();
    await fs.mkdir(configDir, { recursive: true }).catch(() => {});
    await fs.writeFile(configPath, JSON.stringify(this.config, null, 2), 'utf8').catch(() => {});
  }

  private emitSetup(sender: WebContents | null, patch: Partial<StemsSetupProgress>): void {
    this.setupProgress = { ...this.setupProgress, ...patch };
    if (sender && !sender.isDestroyed()) {
      sender.send('stems:setupProgress', this.setupProgress);
    }
  }

  private emitJob(sender: WebContents | null, payload: StemsJobProgress): void {
    if (sender && !sender.isDestroyed()) {
      sender.send('stems:jobProgress', payload);
    }
  }

  private buildWorkerEnv(
    gpu: { backend: 'cuda' | 'rocm' | 'cpu'; amdHsaOverride: string | null },
    forceCpu = false,
    conservativeGpu = false
  ): NodeJS.ProcessEnv {
    const cpuCount = Math.max(2, Math.min(16, os.cpus().length - 1));
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      OMP_NUM_THREADS: String(cpuCount),
      MKL_NUM_THREADS: String(cpuCount),
      TORCH_NUM_THREADS: String(cpuCount),
    };
    if (forceCpu) {
      env.HIP_VISIBLE_DEVICES = '-1';
      env.ROCR_VISIBLE_DEVICES = '-1';
      env.CUDA_VISIBLE_DEVICES = '';
      return env;
    }
    if (gpu.backend === 'rocm') {
      env.MIOPEN_FIND_MODE = 'FAST';
      env.PYTORCH_TUNABLEOP_ENABLED = '0';
      env.PYTORCH_HIP_ALLOC_CONF = 'expandable_segments:True';
      env.TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL = conservativeGpu ? '0' : '1';
      if (gpu.amdHsaOverride && !process.env.HSA_OVERRIDE_GFX_VERSION) {
        env.HSA_OVERRIDE_GFX_VERSION = gpu.amdHsaOverride;
      }
    }
    return env;
  }

  private async readKfdAmdGfxTarget(): Promise<string | null> {
    const kfdBase = '/sys/class/kfd/kfd/topology/nodes';
    try {
      const nodes = await fs.readdir(kfdBase);
      let bestSimd = 0;
      let bestGfx: string | null = null;
      for (const node of nodes) {
        const propsPath = path.join(kfdBase, node, 'properties');
        const text = await fs.readFile(propsPath, 'utf8').catch(() => '');
        if (!text) continue;
        const simdMatch = text.match(/^simd_count\s+(\d+)/m);
        const gfxMatch = text.match(/^gfx_target_version\s+(\d+)/m);
        const simd = simdMatch ? parseInt(simdMatch[1]!, 10) : 0;
        const gfxNum = gfxMatch ? parseInt(gfxMatch[1]!, 10) : 0;
        if (simd > 0 && gfxNum >= 80000) {
          const decoded = decodeKfdGfxTargetVersion(gfxNum);
          if (decoded && simd >= bestSimd) {
            bestSimd = simd;
            bestGfx = decoded;
          }
        }
      }
      return bestGfx;
    } catch {
      return null;
    }
  }

  private async detectGpu(): Promise<{
    backend: 'cuda' | 'rocm' | 'cpu';
    name: string | null;
    amdGfxTarget: string | null;
    amdHsaOverride: string | null;
  }> {
    if (this.cachedGpu) return this.cachedGpu;

    // 1. NVIDIA CUDA
    const nv = await runCommandCapture('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], 3500);
    if (nv.ok && nv.stdout) {
      const gpuName = nv.stdout.split('\n')[0]?.trim() || 'NVIDIA CUDA GPU';
      this.cachedGpu = { backend: 'cuda', name: gpuName, amdGfxTarget: null, amdHsaOverride: null };
      return this.cachedGpu;
    }

    // 2. AMD ROCm presence check (Linux /dev/kfd)
    if (await fileExists('/dev/kfd')) {
      let amdGfxTarget = await this.readKfdAmdGfxTarget();
      let gpuName: string | null = null;

      // Try rocminfo if installed
      const rocm = await runCommandCapture('rocminfo', [], 3500);
      if (rocm.ok && rocm.stdout) {
        const agents = rocm.stdout.split(/Agent \d+/i);
        for (const block of agents) {
          if (!/Device Type:\s*GPU/i.test(block)) continue;
          const mkt = block.match(/Marketing Name:\s*(.+)/i)?.[1]?.trim();
          const gfx = block.match(/Name:\s*(gfx[0-9a-f]+)/i)?.[1]?.trim();
          if (mkt && !/^AMD\s+Ryzen/i.test(mkt)) gpuName = mkt;
          else if (!gpuName && mkt) gpuName = mkt;
          if (!amdGfxTarget && gfx) amdGfxTarget = gfx.toLowerCase();
        }
      }

      // Fallback GPU model name via lspci (available on nearly all Linux distros)
      if (!gpuName) {
        const pci = await runCommandCapture('lspci', [], 3000);
        if (pci.ok && pci.stdout) {
          const vgaLine = pci.stdout
            .split('\n')
            .find((l) => /(VGA|Display|3D)/i.test(l) && /(AMD|ATI|Radeon)/i.test(l));
          if (vgaLine) {
            const cleaned = vgaLine
              .replace(/^[0-9a-f:.]+\s+[^:]+:\s*/i, '')
              .replace(/^Advanced Micro Devices,\s*Inc\.\s*\[AMD\/ATI\]\s*/i, 'AMD ')
              .replace(/\s*\(rev [^)]+\)\s*$/i, '')
              .trim();
            if (cleaned) gpuName = cleaned;
          }
        }
      }

      const amdHsaOverride =
        process.env.HSA_OVERRIDE_GFX_VERSION?.trim() || computeHsaOverrideForGfx(amdGfxTarget);

      this.cachedGpu = {
        backend: 'rocm',
        name: gpuName || (amdGfxTarget ? `AMD Radeon GPU (${amdGfxTarget})` : 'AMD ROCm GPU'),
        amdGfxTarget,
        amdHsaOverride,
      };
      return this.cachedGpu;
    }

    const cpus = os.cpus();
    const cpuModel = cpus[0]?.model?.trim() || 'Multi-core CPU';
    this.cachedGpu = {
      backend: 'cpu',
      name: `${cpuModel} (${cpus.length} threads)`,
      amdGfxTarget: null,
      amdHsaOverride: null,
    };
    return this.cachedGpu;
  }

  private async probeTorchGpu(
    gpu: { backend: 'cuda' | 'rocm' | 'cpu'; amdGfxTarget?: string | null; amdHsaOverride: string | null },
    forceRefresh = false
  ): Promise<{
    active: boolean;
    runtimeLabel: string | null;
    deviceName: string | null;
    effectiveHsaOverride: string | null;
    kernelError: string | null;
  }> {
    if (this.cachedTorchProbe && !forceRefresh) return this.cachedTorchProbe;
    const paths = getAiStemsPaths();
    if (!(await fileExists(paths.venvPython))) {
      return { active: false, runtimeLabel: null, deviceName: null, effectiveHsaOverride: null, kernelError: null };
    }

    // Real 1ms GPU compute kernel verification (matmul + STFT/rfft) so cards like
    // RX 9060 XT (gfx1200) on older ROCm 6.4 wheels don't falsely report GPU active
    // when hipErrorNoBinaryForGpu would crash actual RoFormer inference.
    const probeCode = [
      'import torch',
      'hip = getattr(torch.version, "hip", None) or ""',
      'cuda = getattr(torch.version, "cuda", None) or ""',
      'avail = bool(torch.cuda.is_available())',
      'dev = ""',
      'kernel_ok = False',
      'kernel_err = ""',
      'if avail:',
      '    try:',
      '        dev = torch.cuda.get_device_name(0) or ""',
      '        x = torch.ones((64, 64), device="cuda", dtype=torch.float32)',
      '        _ = float((x @ x).sum().item())',
      '        _ = float(torch.fft.rfft(x).abs().sum().item())',
      '        torch.cuda.synchronize()',
      '        kernel_ok = True',
      '    except Exception as e:',
      '        kernel_err = str(e).replace("|", " ").replace("\\n", " ")[:120]',
      'print(f"PROBE|{hip}|{cuda}|{int(avail)}|{int(kernel_ok)}|{dev}|{kernel_err}")',
    ].join('\n');

    const runProbe = async (hsaOverride: string | null) => {
      const env = this.buildWorkerEnv({ backend: gpu.backend, amdHsaOverride: hsaOverride }, false, true);
      const res = await runCommandCapture(paths.venvPython, ['-c', probeCode], 15000, env);
      const line = res.stdout.split('\n').find((l) => l.startsWith('PROBE|'));
      if (!line) {
        return {
          hip: '',
          cuda: '',
          avail: false,
          kernelOk: false,
          devName: '',
          kernelErr: res.stderr.split('\n').slice(-2).join(' ').slice(0, 120),
        };
      }
      const [, hip = '', cuda = '', availStr = '0', kernelStr = '0', devName = '', kernelErr = ''] = line.split('|');
      return {
        hip,
        cuda,
        avail: availStr === '1',
        kernelOk: kernelStr === '1',
        devName: devName.trim(),
        kernelErr: kernelErr.trim(),
      };
    };

    let effectiveHsa = gpu.amdHsaOverride;
    let parsed = await runProbe(effectiveHsa);

    // Fallback compatibility probe for RX 9060 XT (gfx1200) if an older ROCm 6.4 wheel is installed:
    // check whether HSA_OVERRIDE_GFX_VERSION=12.0.1 unlocks gfx1201 kernels (never applied if native passes).
    if (
      gpu.backend === 'rocm' &&
      gpu.amdGfxTarget === 'gfx1200' &&
      !effectiveHsa &&
      !process.env.HSA_OVERRIDE_GFX_VERSION &&
      parsed.avail &&
      !parsed.kernelOk
    ) {
      const retry = await runProbe('12.0.1');
      if (retry.avail && retry.kernelOk) {
        parsed = retry;
        effectiveHsa = '12.0.1';
      }
    }

    if (parsed.avail && parsed.kernelOk && parsed.hip) {
      const shortHip = parsed.hip.split('-')[0] || parsed.hip;
      const hsaTag = effectiveHsa ? ` · HSA ${effectiveHsa}` : '';
      this.cachedTorchProbe = {
        active: true,
        runtimeLabel: `ROCm ${shortHip}${hsaTag}`,
        deviceName: parsed.devName || null,
        effectiveHsaOverride: effectiveHsa,
        kernelError: null,
      };
    } else if (parsed.avail && parsed.kernelOk && parsed.cuda) {
      this.cachedTorchProbe = {
        active: true,
        runtimeLabel: `CUDA ${parsed.cuda}`,
        deviceName: parsed.devName || null,
        effectiveHsaOverride: null,
        kernelError: null,
      };
    } else if (parsed.avail && !parsed.kernelOk && parsed.hip) {
      const shortHip = parsed.hip.split('-')[0] || parsed.hip;
      const gfxHint = gpu.amdGfxTarget ? ` ${gpu.amdGfxTarget}` : '';
      this.cachedTorchProbe = {
        active: false,
        runtimeLabel: `ROCm ${shortHip} (missing${gfxHint} kernels — ROCm 7.2 required)`,
        deviceName: parsed.devName || null,
        effectiveHsaOverride: null,
        kernelError: parsed.kernelErr || 'GPU kernel test failed',
      };
    } else {
      this.cachedTorchProbe = {
        active: false,
        runtimeLabel: parsed.hip ? `ROCm ${parsed.hip.split('-')[0]} (no device)` : 'PyTorch CPU',
        deviceName: null,
        effectiveHsaOverride: null,
        kernelError: parsed.kernelErr || null,
      };
    }
    return this.cachedTorchProbe;
  }

  private async scanModelsDir(): Promise<string[]> {
    const { modelsDir } = getAiStemsPaths();
    try {
      const entries = await fs.readdir(modelsDir);
      return AVAILABLE_STEM_MODELS.filter((m) =>
        entries.some((f) => f === m.filename || f.includes(m.filename.replace(/\.[^.]+$/, '')))
      ).map((m) => m.filename);
    } catch {
      return [];
    }
  }

  private async measureCache(): Promise<{
    totalBytes: number;
    count: number;
    entries: Array<{ hash: string; dir: string; bytes: number; lastAccessedAt: number }>;
  }> {
    const { cacheDir } = getAiStemsPaths();
    await fs.mkdir(cacheDir, { recursive: true }).catch(() => {});
    const entries: Array<{ hash: string; dir: string; bytes: number; lastAccessedAt: number }> = [];
    let totalBytes = 0;

    let subdirs: string[] = [];
    try {
      subdirs = await fs.readdir(cacheDir);
    } catch {
      return { totalBytes: 0, count: 0, entries: [] };
    }

    const now = Date.now();
    for (const name of subdirs) {
      if (name.startsWith('.tmp-')) {
        const tmpDir = path.join(cacheDir, name);
        if (!this.activeTempDirs.has(tmpDir)) {
          const tmpStat = await fs.stat(tmpDir).catch(() => null);
          if (tmpStat && now - tmpStat.mtimeMs > 60 * 60 * 1000) {
            void fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
          }
        }
        continue;
      }
      if (!/^[a-f0-9]{12,40}$/i.test(name)) continue;
      const dir = path.join(cacheDir, name);
      try {
        const st = await fs.stat(dir);
        if (!st.isDirectory()) continue;
        const files = await fs.readdir(dir);
        let dirBytes = 0;
        let lastAccessedAt = st.mtimeMs;
        for (const f of files) {
          const fst = await fs.stat(path.join(dir, f)).catch(() => null);
          if (fst?.isFile()) dirBytes += fst.size;
        }
        try {
          const metaRaw = await fs.readFile(path.join(dir, 'meta.json'), 'utf8');
          const meta = JSON.parse(metaRaw) as Partial<StemCacheMeta>;
          if (typeof meta.lastAccessedAt === 'number') {
            lastAccessedAt = Math.max(lastAccessedAt, meta.lastAccessedAt);
          }
        } catch {
          // ignore missing meta
        }
        totalBytes += dirBytes;
        entries.push({ hash: name, dir, bytes: dirBytes, lastAccessedAt });
      } catch {
        // skip
      }
    }

    return { totalBytes, count: entries.length, entries };
  }

  private async enforceCacheLimit(protectHash?: string): Promise<number> {
    const cfg = await this.ensureConfig();
    if (cfg.cacheLimitGb <= 0) return 0; // 0 = unlimited
    const limitBytes = Math.round(cfg.cacheLimitGb * 1024 * 1024 * 1024);
    const { totalBytes, entries } = await this.measureCache();
    if (totalBytes <= limitBytes) return 0;

    const sorted = [...entries].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
    let current = totalBytes;
    let freed = 0;

    for (const item of sorted) {
      if (current <= limitBytes) break;
      if (protectHash && item.hash === protectHash) continue;
      if (this.activeJob && this.activeJob.trackHash === item.hash) continue;
      try {
        await fs.rm(item.dir, { recursive: true, force: true });
        current -= item.bytes;
        freed += item.bytes;
      } catch {
        // ignore
      }
    }
    return freed;
  }

  public async getStatus(): Promise<StemsEngineStatus> {
    const cfg = await this.ensureConfig();
    const paths = getAiStemsPaths();
    const gpu = await this.detectGpu();
    const hasSepBin = await fileExists(paths.venvSeparator);
    const hasPython = await fileExists(paths.venvPython);

    let pythonVersion: string | null = null;
    let audioSeparatorVersion: string | null = null;
    let installed = false;

    if (hasPython) {
      const pyRes = await runCommandCapture(paths.venvPython, ['--version'], 3000);
      if (pyRes.ok) pythonVersion = (pyRes.stdout || pyRes.stderr).replace(/^Python\s+/i, '').trim();
    } else {
      const sysPy = await runCommandCapture('python3', ['--version'], 3000);
      if (sysPy.ok) pythonVersion = (sysPy.stdout || sysPy.stderr).replace(/^Python\s+/i, '').trim();
    }

    if (hasSepBin) {
      const sepRes = await runCommandCapture(paths.venvSeparator, ['--version'], 5000);
      if (sepRes.ok) {
        installed = true;
        audioSeparatorVersion = normalizeAudioSeparatorVersion(sepRes.stdout || sepRes.stderr);
      } else if (hasPython) {
        // Fallback check via python module import
        const modRes = await runCommandCapture(
          paths.venvPython,
          ['-c', 'import audio_separator; print(getattr(audio_separator, "__version__", "installed"))'],
          5000
        );
        if (modRes.ok) {
          installed = true;
          audioSeparatorVersion = normalizeAudioSeparatorVersion(modRes.stdout);
        }
      }
    }

    const ffmpegCheck = await runCommandCapture('ffmpeg', ['-version'], 3000);
    const downloadedModels = await this.scanModelsDir();
    const cache = await this.measureCache();
    const torchProbe = installed
      ? await this.probeTorchGpu(gpu)
      : { active: false, runtimeLabel: null, deviceName: null, effectiveHsaOverride: null, kernelError: null };

    const statusFallbackReason =
      installed && (gpu.backend === 'rocm' || gpu.backend === 'cuda') && !torchProbe.active
        ? torchProbe.kernelError || torchProbe.runtimeLabel || 'GPU acceleration inactive — running on CPU'
        : this.lastDiagnostics?.fallbackReason ?? null;

    return {
      installed,
      installing: this.installing,
      downloadingModel: this.downloadingModel,
      gpuBackend: gpu.backend,
      gpuName: torchProbe.deviceName || gpu.name,
      gpuActive: torchProbe.active,
      gpuRuntimeLabel: torchProbe.runtimeLabel,
      amdGfxTarget: gpu.amdGfxTarget,
      amdHsaOverride: torchProbe.effectiveHsaOverride ?? gpu.amdHsaOverride,
      performanceMode: cfg.performanceMode,
      warmWorkerActive: Boolean(this.warmWorker && this.warmWorker.child.exitCode === null && !this.warmWorker.child.killed),
      fallbackReason: statusFallbackReason,
      lastDiagnostics: this.lastDiagnostics,
      pythonVersion,
      audioSeparatorVersion,
      ffmpegFound: ffmpegCheck.ok,
      venvDir: paths.venvDir,
      modelsDir: paths.modelsDir,
      cacheDir: paths.cacheDir,
      selectedModel: cfg.selectedModel,
      downloadedModels,
      availableModels: AVAILABLE_STEM_MODELS,
      cacheBytes: cache.totalBytes,
      cacheCount: cache.count,
      cacheLimitGb: cfg.cacheLimitGb,
      error: this.setupProgress.error ?? null,
    };
  }

  public async setConfig(patch: {
    selectedModel?: string;
    cacheLimitGb?: number;
    performanceMode?: StemPerformanceMode;
  }): Promise<StemsEngineStatus> {
    await this.ensureConfig();
    let recycleWarmWorker = false;
    if (patch.selectedModel) {
      const nextModel = resolveValidModelFilename(patch.selectedModel);
      if (nextModel !== this.config.selectedModel) recycleWarmWorker = true;
      this.config.selectedModel = nextModel;
    }
    if (typeof patch.cacheLimitGb === 'number' && Number.isFinite(patch.cacheLimitGb)) {
      this.config.cacheLimitGb = Math.max(0, Math.min(100, patch.cacheLimitGb));
      await this.enforceCacheLimit();
    }
    if (patch.performanceMode) {
      const nextMode = resolveValidPerformanceMode(patch.performanceMode);
      if (nextMode !== this.config.performanceMode) recycleWarmWorker = true;
      this.config.performanceMode = nextMode;
    }
    if (recycleWarmWorker && this.warmWorker && !this.warmWorker.busy) {
      this.disposeWarmWorker(true);
    }
    await this.saveConfig();
    return this.getStatus();
  }

  public async clearCache(): Promise<{ freedBytes: number; status: StemsEngineStatus }> {
    const before = await this.measureCache();
    const { cacheDir } = getAiStemsPaths();
    for (const entry of before.entries) {
      if (this.activeJob && this.activeJob.trackHash === entry.hash) continue;
      await fs.rm(entry.dir, { recursive: true, force: true }).catch(() => {});
    }
    await fs.mkdir(cacheDir, { recursive: true }).catch(() => {});
    const after = await this.measureCache();
    return {
      freedBytes: Math.max(0, before.totalBytes - after.totalBytes),
      status: await this.getStatus(),
    };
  }

  public async listCacheEntries(): Promise<StemsCacheListItem[]> {
    const { cacheDir } = getAiStemsPaths();
    await fs.mkdir(cacheDir, { recursive: true }).catch(() => {});
    let subdirs: string[] = [];
    try {
      subdirs = await fs.readdir(cacheDir);
    } catch {
      return [];
    }

    const items: StemsCacheListItem[] = [];
    for (const name of subdirs) {
      if (!/^[a-f0-9]{12,40}$/i.test(name)) continue;
      const entryDir = path.join(cacheDir, name);
      try {
        const st = await fs.stat(entryDir);
        if (!st.isDirectory()) continue;

        const pairCandidates = [
          { v: path.join(entryDir, 'vocals.flac'), i: path.join(entryDir, 'instrumental.flac') },
          { v: path.join(entryDir, 'vocals.wav'), i: path.join(entryDir, 'instrumental.wav') },
        ];
        let matchedPair: { v: string; i: string } | null = null;
        for (const p of pairCandidates) {
          if ((await fileExists(p.v)) && (await fileExists(p.i))) {
            matchedPair = p;
            break;
          }
        }
        if (!matchedPair) continue;

        const dryFlac = path.join(entryDir, 'vocals_dry.flac');
        const dryWav = path.join(entryDir, 'vocals_dry.wav');
        const dryVocalsPath = (await fileExists(dryFlac))
          ? dryFlac
          : (await fileExists(dryWav))
            ? dryWav
            : null;

        let meta: Partial<StemCacheMeta> = {};
        try {
          const raw = await fs.readFile(path.join(entryDir, 'meta.json'), 'utf8');
          meta = JSON.parse(raw) as Partial<StemCacheMeta>;
        } catch {
          // ignore missing meta
        }

        const files = await fs.readdir(entryDir);
        let dirBytes = 0;
        for (const f of files) {
          const fst = await fs.stat(path.join(entryDir, f)).catch(() => null);
          if (fst?.isFile()) dirBytes += fst.size;
        }

        items.push({
          trackHash: name,
          modelFilename: resolveValidModelFilename(meta.modelFilename),
          performanceMode: resolveValidPerformanceMode(meta.performanceMode),
          sourceFilePath: meta.sourceFilePath ?? null,
          trackTitle: meta.trackTitle ?? null,
          trackArtist: meta.trackArtist ?? null,
          vocalsPath: matchedPair.v,
          instrumentalPath: matchedPair.i,
          vocalsUrl: encodeVaultAudioUrl(matchedPair.v),
          instrumentalUrl: encodeVaultAudioUrl(matchedPair.i),
          dryVocalsPath,
          dryVocalsUrl: dryVocalsPath ? encodeVaultAudioUrl(dryVocalsPath) : null,
          hasDryVocals: Boolean(dryVocalsPath),
          totalBytes: dirBytes,
          createdAt: typeof meta.createdAt === 'number' ? meta.createdAt : st.birthtimeMs || st.mtimeMs,
          lastAccessedAt: typeof meta.lastAccessedAt === 'number' ? meta.lastAccessedAt : st.mtimeMs,
        });
      } catch {
        // skip unreadable folder
      }
    }

    items.sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
    return items;
  }

  public async deleteCacheEntry(
    trackHash: string
  ): Promise<{ ok: boolean; freedBytes: number; status: StemsEngineStatus }> {
    if (!/^[a-f0-9]{12,40}$/i.test(trackHash)) {
      return { ok: false, freedBytes: 0, status: await this.getStatus() };
    }
    if (this.activeJob && this.activeJob.trackHash === trackHash) {
      return { ok: false, freedBytes: 0, status: await this.getStatus() };
    }
    const cacheRoot = path.resolve(getAiStemsPaths().cacheDir);
    const targetDir = path.resolve(path.join(cacheRoot, trackHash));
    if (!targetDir.startsWith(cacheRoot + path.sep)) {
      return { ok: false, freedBytes: 0, status: await this.getStatus() };
    }

    let freedBytes = 0;
    try {
      const files = await fs.readdir(targetDir);
      for (const f of files) {
        const fst = await fs.stat(path.join(targetDir, f)).catch(() => null);
        if (fst?.isFile()) freedBytes += fst.size;
      }
      await fs.rm(targetDir, { recursive: true, force: true });
      return { ok: true, freedBytes, status: await this.getStatus() };
    } catch {
      return { ok: false, freedBytes: 0, status: await this.getStatus() };
    }
  }

  private spawnStreaming(
    cmd: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    onLine: (line: string) => void
  ): Promise<{ ok: boolean; code: number | null; lastLines: string[] }> {
    return new Promise((resolve) => {
      const child = spawn(cmd, args, {
        shell: false,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.setupChild = child;

      const tail: string[] = [];
      let buffer = '';

      const handleChunk = (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        const parts = buffer.split(/[\r\n]+/);
        buffer = parts.pop() ?? '';
        for (const p of parts) {
          const clean = p.trim();
          if (!clean) continue;
          tail.push(clean);
          if (tail.length > 24) tail.shift();
          onLine(clean);
        }
      };

      child.stdout?.on('data', handleChunk);
      child.stderr?.on('data', handleChunk);

      child.on('error', (err) => {
        if (this.setupChild === child) this.setupChild = null;
        resolve({ ok: false, code: null, lastLines: [...tail, err.message] });
      });

      child.on('close', (code) => {
        if (buffer.trim()) {
          tail.push(buffer.trim());
          onLine(buffer.trim());
        }
        if (this.setupChild === child) this.setupChild = null;
        resolve({ ok: code === 0, code, lastLines: tail });
      });
    });
  }

  private async findOrBootstrapUv(
    sender: WebContents | null,
    systemPython: string,
    env: NodeJS.ProcessEnv
  ): Promise<string | null> {
    const paths = getAiStemsPaths();
    const home = os.homedir();
    const uvCandidates = [
      'uv',
      path.join(home, '.local', 'bin', 'uv'),
      path.join(home, '.cargo', 'bin', 'uv'),
      paths.toolsUvBin,
    ];
    for (const cand of uvCandidates) {
      const check = await runCommandCapture(cand, ['--version'], 3000);
      if (check.ok) return cand;
    }

    // Bootstrap universal `uv` wheel inside isolated tools-venv so we can provision
    // standalone Python 3.12 on Python 3.14-only distros (Arch/CachyOS) without sudo
    this.emitSetup(sender, {
      pct: 12,
      step: 'Downloading uv tool (for Python 3.12 + AMD ROCm GPU)...',
      detail: 'PyTorch ROCm requires Python 3.10–3.13; configuring isolated uv tool',
    });

    if (!(await fileExists(paths.toolsUvBin))) {
      const toolsPy = path.join(paths.toolsVenvDir, process.platform === 'win32' ? 'Scripts' : 'bin', 'python');
      if (!(await fileExists(toolsPy))) {
        const mkTools = await this.spawnStreaming(systemPython, ['-m', 'venv', paths.toolsVenvDir], env, () => {});
        if (!mkTools.ok) return null;
      }
      const instUv = await this.spawnStreaming(
        toolsPy,
        ['-m', 'pip', 'install', '--upgrade', 'uv'],
        env,
        (line) => {
          if (line.includes('Collecting') || line.includes('Downloading') || line.includes('Installing')) {
            this.emitSetup(sender, { detail: line.slice(0, 120) });
          }
        }
      );
      if (!instUv.ok || !(await fileExists(paths.toolsUvBin))) return null;
    }
    return paths.toolsUvBin;
  }

  public async installEngine(sender: WebContents | null): Promise<{ ok: boolean; error?: string; status: StemsEngineStatus }> {
    if (this.installing) {
      return { ok: false, error: 'Installation is already in progress.', status: await this.getStatus() };
    }
    this.disposeWarmWorker(false);
    this.installing = true;
    this.cachedTorchProbe = null;
    this.lastDiagnostics = null;
    const paths = getAiStemsPaths();
    await this.ensureConfig();

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PIP_DISABLE_PIP_VERSION_CHECK: '1',
    };

    try {
      this.emitSetup(sender, {
        active: true,
        kind: 'install',
        pct: 5,
        step: 'Checking Python 3 and GPU hardware (NVIDIA / AMD)...',
        detail: 'Detecting python3 and CUDA / ROCm / CPU acceleration',
        error: null,
      });

      const gpu = await this.detectGpu();
      const wantsGpuWheels = gpu.backend === 'rocm' || gpu.backend === 'cuda';

      // Prefer Python 3.12 / 3.13 / 3.11 / 3.10 for official PyTorch ROCm & CUDA binary wheels
      const pyCandidates = ['python3.12', 'python3.13', 'python3.11', 'python3.10', 'python3'];
      let chosenPython: string | null = null;
      let chosenVersion = '';
      for (const candidate of pyCandidates) {
        const pyCheck = await runCommandCapture(candidate, ['--version'], 3500);
        if (pyCheck.ok) {
          const venvCheck = await runCommandCapture(candidate, ['-m', 'venv', '--help'], 3500);
          if (venvCheck.ok) {
            chosenPython = candidate;
            chosenVersion = (pyCheck.stdout || pyCheck.stderr).trim();
            break;
          }
          if (!chosenPython) {
            chosenPython = candidate;
            chosenVersion = (pyCheck.stdout || pyCheck.stderr).trim();
          }
        }
      }
      if (!chosenPython) {
        throw new Error('Python 3 (python3) not found. Install python3 and python3-venv on your Linux system.');
      }

      await fs.mkdir(paths.configDir, { recursive: true });
      await fs.mkdir(paths.modelsDir, { recursive: true });
      await fs.mkdir(paths.cacheDir, { recursive: true });

      // Check existing venv Python version: if on Python 3.14+ and user has an AMD/NVIDIA GPU,
      // rebuild venv with Python 3.12 so official PyTorch ROCm/CUDA GPU wheels install cleanly!
      let existingVenvExists = await fileExists(paths.venvPython);
      let existingVenvVersion: string | null = null;
      if (existingVenvExists) {
        const vCheck = await runCommandCapture(paths.venvPython, ['--version'], 3000);
        if (vCheck.ok) existingVenvVersion = (vCheck.stdout || vCheck.stderr).trim();
      }
      const existingParsed = parsePythonMajorMinor(existingVenvVersion);
      const chosenParsed = parsePythonMajorMinor(chosenVersion);
      const needsPython312UpgradeForGpu =
        wantsGpuWheels &&
        (!existingVenvExists || (existingParsed !== null && (existingParsed.major > 3 || existingParsed.minor >= 14)));

      const gpuHeader =
        gpu.backend === 'cuda'
          ? `Detected NVIDIA CUDA: ${gpu.name}`
          : gpu.backend === 'rocm'
            ? `Detected AMD ROCm GPU: ${gpu.name}${gpu.amdHsaOverride ? ` (HSA ${gpu.amdHsaOverride})` : ''}`
            : `Multi-threaded CPU mode: ${gpu.name}`;

      this.emitSetup(sender, {
        pct: 10,
        step: gpuHeader,
        detail: `Preparing isolated venv in ${paths.venvDir}`,
      });

      let venvProvisioned = existingVenvExists && !needsPython312UpgradeForGpu;

      if (!venvProvisioned) {
        // Case A: System already has Python 3.10–3.13
        if (chosenParsed && chosenParsed.major === 3 && chosenParsed.minor >= 10 && chosenParsed.minor <= 13) {
          if (existingVenvExists) {
            await fs.rm(paths.venvDir, { recursive: true, force: true }).catch(() => {});
          }
          this.emitSetup(sender, {
            pct: 16,
            step: `Creating venv (${chosenVersion}) for GPU acceleration...`,
            detail: paths.venvDir,
          });
          const venvRes = await this.spawnStreaming(chosenPython, ['-m', 'venv', paths.venvDir], env, (line) => {
            this.emitSetup(sender, { detail: line.slice(0, 120) });
          });
          if (venvRes.ok && (await fileExists(paths.venvPython))) {
            venvProvisioned = true;
          }
        }

        // Case B: System only has Python 3.14+ on GPU machine -> use uv to fetch standalone Python 3.12!
        if (!venvProvisioned && wantsGpuWheels) {
          const uvBin = await this.findOrBootstrapUv(sender, chosenPython, env);
          if (uvBin) {
            this.emitSetup(sender, {
              pct: 18,
              step: 'Downloading portable Python 3.12 (for AMD ROCm / CUDA)...',
              detail: 'Isolated Python 3.12 inside ~/.config/999-vault-linux/venv',
            });
            const uvRes = await this.spawnStreaming(
              uvBin,
              ['venv', '--python', '3.12', '--seed', '--clear', paths.venvDir],
              env,
              (line) => {
                this.emitSetup(sender, { detail: line.slice(0, 120) });
              }
            );
            if (uvRes.ok && (await fileExists(paths.venvPython))) {
              venvProvisioned = true;
            }
          }
        }

        // Case C: Standard fallback using system python3
        if (!venvProvisioned && !(await fileExists(paths.venvPython))) {
          const venvRes = await this.spawnStreaming(chosenPython, ['-m', 'venv', paths.venvDir], env, (line) => {
            this.emitSetup(sender, { detail: line.slice(0, 120) });
          });
          if (!venvRes.ok) {
            throw new Error(
              `Failed to create venv (install python3-venv). ${venvRes.lastLines.slice(-2).join(' ')}`
            );
          }
        }
      }

      this.emitSetup(sender, {
        pct: 26,
        step: 'Updating pip and build tools in venv...',
        detail: 'Isolated environment ~/.config/999-vault-linux/venv',
      });

      await this.spawnStreaming(
        paths.venvPython,
        ['-m', 'pip', 'install', '--upgrade', 'pip', 'wheel', 'setuptools'],
        env,
        (line) => {
          if (line.includes('Collecting') || line.includes('Downloading') || line.includes('Installing')) {
            this.emitSetup(sender, { detail: line.slice(0, 120) });
          }
        }
      );

      let installPct = 34;
      const makePipHandler = (maxPct: number) => (line: string) => {
        const lower = line.toLowerCase();
        if (lower.includes('collecting ')) {
          installPct = Math.min(maxPct - 12, installPct + 1.2);
        } else if (lower.includes('downloading ')) {
          installPct = Math.min(maxPct - 4, installPct + 1.1);
        } else if (lower.includes('installing collected')) {
          installPct = Math.max(installPct, maxPct - 3);
        } else if (lower.includes('successfully installed')) {
          installPct = maxPct;
        }
        this.emitSetup(sender, {
          pct: Math.round(installPct),
          detail: line.slice(0, 120),
        });
      };

      let rocmWarningNote: string | null = null;

      if (gpu.backend === 'rocm') {
        // 1) Install audio-separator[cpu] first (avoids pulling 3GB of NVIDIA CUDA packages)
        this.emitSetup(sender, {
          pct: 34,
          step: 'Installing audio-separator (base for AMD ROCm)...',
          detail: 'Downloading audio-separator and audio processing dependencies',
        });
        const baseRes = await this.spawnStreaming(
          paths.venvPython,
          ['-m', 'pip', 'install', '--upgrade', 'audio-separator[cpu]'],
          env,
          makePipHandler(58)
        );
        if (!baseRes.ok) {
          throw new Error(`audio-separator installation failed: ${baseRes.lastLines.slice(-3).join(' | ')}`);
        }

        // 2) Replace standard torch with official AMD ROCm PyTorch wheels.
        // For RDNA 4 (gfx1200 / gfx1201, e.g. RX 9060 XT / RX 9070 XT), ROCm 7.2 is tried first!
        // Each installed channel is immediately verified with a real GPU compute kernel test;
        // if pip installs a wheel lacking kernels for the user's GPU, we automatically try the next channel.
        this.emitSetup(sender, {
          pct: 60,
          step: `Installing PyTorch AMD ROCm for ${gpu.name}...`,
          detail: 'Downloading torch + torchaudio packages with AMD ROCm GPU support (may take 1–3 min)',
        });

        await this.spawnStreaming(
          paths.venvPython,
          ['-m', 'pip', 'uninstall', '-y', 'torch', 'torchaudio', 'torchvision'],
          env,
          () => {}
        );

        const rocmChannels = buildRocmWheelChannels(gpu.amdGfxTarget);
        let rocmInstalled = false;
        let lastKernelError: string | null = null;

        for (let idx = 0; idx < rocmChannels.length; idx++) {
          const ch = rocmChannels[idx]!;
          installPct = 62;
          this.emitSetup(sender, {
            pct: 62,
            step: `Downloading PyTorch ${ch.label} (AMD GPU)...`,
            detail: `Channel ${ch.label} · ${gpu.name}${gpu.amdGfxTarget ? ` (${gpu.amdGfxTarget})` : ''}`,
          });
          const res = await this.spawnStreaming(paths.venvPython, ch.args, env, makePipHandler(88));
          if (!res.ok) continue;

          this.emitSetup(sender, {
            pct: 90,
            step: `Testing GPU compute (${ch.label})...`,
            detail: `Verifying HIP/FFT kernels on ${gpu.name}`,
          });
          const probe = await this.probeTorchGpu(gpu, true);
          if (probe.active) {
            rocmInstalled = true;
            break;
          }

          lastKernelError = probe.kernelError || probe.runtimeLabel;
          // Wheel installed cleanly via pip, but GPU kernels failed on this architecture (e.g. ROCm 6.4 on gfx1200).
          // Uninstall and automatically try the next channel if any remain.
          if (idx < rocmChannels.length - 1) {
            this.emitSetup(sender, {
              pct: 64,
              step: `${ch.label} does not support ${gpu.amdGfxTarget ?? 'this GPU'} — checking next channel...`,
              detail: lastKernelError ?? 'No compatible GPU kernels found',
            });
            await this.spawnStreaming(
              paths.venvPython,
              ['-m', 'pip', 'uninstall', '-y', 'torch', 'torchaudio'],
              env,
              () => {}
            );
          }
        }

        if (!rocmInstalled) {
          // Restore CPU torch so audio-separator stays 100% functional
          this.emitSetup(sender, {
            pct: 84,
            step: 'Fallback: restoring stable PyTorch CPU...',
            detail: 'No PyTorch ROCm channel passed the GPU test — falling back to CPU mode',
          });
          await this.spawnStreaming(
            paths.venvPython,
            ['-m', 'pip', 'uninstall', '-y', 'torch', 'torchaudio'],
            env,
            () => {}
          );
          await this.spawnStreaming(
            paths.venvPython,
            ['-m', 'pip', 'install', 'torch', 'torchaudio'],
            env,
            makePipHandler(93)
          );
          rocmWarningNote = lastKernelError
            ? `AMD GPU driver/kernel failed ROCm test (${lastKernelError}) — using optimized CPU mode. Update your Linux kernel / ROCm or click "Update / Repair AI Engine".`
            : 'Unable to download PyTorch ROCm wheels for the current Python version — using CPU mode. Install python3.12 or uv and click "Update / Repair AI Engine".';
        }
      } else {
        const targetPkg = gpu.backend === 'cuda' ? 'audio-separator[gpu]' : 'audio-separator[cpu]';
        this.emitSetup(sender, {
          pct: 40,
          step: `Installing ${targetPkg}...`,
          detail: 'Downloading PyTorch, ONNX Runtime, and audio-separator (may take 1–3 min)',
        });

        let sepRes = await this.spawnStreaming(
          paths.venvPython,
          ['-m', 'pip', 'install', '--upgrade', targetPkg],
          env,
          makePipHandler(92)
        );

        // Graceful automatic CPU fallback if CUDA wheel failed
        if (!sepRes.ok && targetPkg === 'audio-separator[gpu]') {
          this.emitSetup(sender, {
            pct: 55,
            step: 'Falling back to multi-threaded CPU build (audio-separator[cpu])...',
            detail: 'CUDA drivers unavailable for GPU package — installing stable CPU variant',
          });
          installPct = 58;
          sepRes = await this.spawnStreaming(
            paths.venvPython,
            ['-m', 'pip', 'install', '--upgrade', 'audio-separator[cpu]'],
            env,
            makePipHandler(92)
          );
        }

        if (!sepRes.ok) {
          throw new Error(`audio-separator installation failed: ${sepRes.lastLines.slice(-3).join(' | ')}`);
        }
      }

      this.emitSetup(sender, {
        pct: 95,
        step: 'Verifying AI engine and GPU acceleration...',
        detail: 'Testing audio-separator and PyTorch GPU device',
      });

      const verify = await runCommandCapture(paths.venvSeparator, ['--version'], 6000);
      if (!verify.ok) {
        throw new Error('Engine installed, but failed to run audio-separator --version.');
      }

      const torchProbe = await this.probeTorchGpu(gpu, true);
      const readyTitle = torchProbe.active
        ? `AI Engine + ${torchProbe.runtimeLabel ?? 'GPU'} Ready!`
        : 'AI Engine Ready (CPU mode)';
      const readyDetail =
        rocmWarningNote ??
        (torchProbe.active
          ? `${torchProbe.deviceName || gpu.name} · audio-separator ${normalizeAudioSeparatorVersion(verify.stdout)}`
          : `audio-separator ${normalizeAudioSeparatorVersion(verify.stdout)}`);

      this.emitSetup(sender, {
        active: false,
        kind: 'idle',
        pct: 100,
        step: readyTitle,
        detail: readyDetail,
        error: rocmWarningNote,
      });

      return { ok: true, status: await this.getStatus() };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.emitSetup(sender, {
        active: false,
        kind: 'idle',
        pct: 0,
        step: 'AI Engine Install Failed',
        detail: message,
        error: message,
      });
      return { ok: false, error: message, status: await this.getStatus() };
    } finally {
      this.installing = false;
    }
  }

  public async downloadModel(
    sender: WebContents | null,
    requestedModel?: string
  ): Promise<{ ok: boolean; error?: string; status: StemsEngineStatus }> {
    if (this.downloadingModel || this.installing) {
      return { ok: false, error: 'Another installation task is already in progress.', status: await this.getStatus() };
    }
    const cfg = await this.ensureConfig();
    const modelFilename = resolveValidModelFilename(requestedModel ?? cfg.selectedModel);
    const modelInfo = AVAILABLE_STEM_MODELS.find((m) => m.filename === modelFilename) ?? AVAILABLE_STEM_MODELS[0]!;
    const paths = getAiStemsPaths();

    if (!(await fileExists(paths.venvPython))) {
      return {
        ok: false,
        error: 'Click "Install AI Engine" in Settings → AI Stems first.',
        status: await this.getStatus(),
      };
    }

    this.downloadingModel = true;
    await fs.mkdir(paths.modelsDir, { recursive: true }).catch(() => {});
    const gpu = await this.detectGpu();
    const env = this.buildWorkerEnv(gpu, false);

    try {
      this.emitSetup(sender, {
        active: true,
        kind: 'model',
        pct: 6,
        step: `Downloading ${modelInfo.name}...`,
        detail: `Target: ${paths.modelsDir}/${modelFilename}`,
        error: null,
      });

      // Safe argv-passed Python loader using official audio_separator Separator API
      // with Python 3.14 @beartype compatibility shim applied before import
      const pyScript = [
        buildBeartypeCompatPrelude(),
        'from audio_separator.separator import Separator',
        'models_dir = sys.argv[1]',
        'model_name = sys.argv[2]',
        'print("Loading/downloading model:", model_name, flush=True)',
        'sep = Separator(model_file_dir=models_dir)',
        'sep.load_model(model_filename=model_name)',
        'print("MODEL_READY_OK", flush=True)',
      ].join('\n');

      let lastPct = 8;
      const res = await this.spawnStreaming(
        paths.venvPython,
        ['-c', pyScript, paths.modelsDir, modelFilename],
        env,
        (line) => {
          const parsed = parseWorkerProgressLine(line);
          if (typeof parsed.pct === 'number' && parsed.pct > 0) {
            lastPct = Math.max(lastPct, Math.min(98, parsed.pct));
          } else if (line.toLowerCase().includes('download')) {
            lastPct = Math.min(90, lastPct + 3);
          } else if (line.includes('MODEL_READY_OK')) {
            lastPct = 100;
          }
          this.emitSetup(sender, {
            pct: lastPct,
            step: `Downloading ${modelInfo.name} (${lastPct}%)`,
            detail: line.slice(0, 120),
          });
        }
      );

      if (!res.ok) {
        throw new Error(`Failed to download model: ${res.lastLines.slice(-3).join(' | ')}`);
      }

      this.config.selectedModel = modelFilename;
      await this.saveConfig();

      this.emitSetup(sender, {
        active: false,
        kind: 'idle',
        pct: 100,
        step: `${modelInfo.name} downloaded!`,
        detail: paths.modelsDir,
        error: null,
      });

      return { ok: true, status: await this.getStatus() };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.emitSetup(sender, {
        active: false,
        kind: 'idle',
        pct: 0,
        step: 'Model Download Failed',
        detail: message,
        error: message,
      });
      return { ok: false, error: message, status: await this.getStatus() };
    } finally {
      this.downloadingModel = false;
    }
  }

  private async readCachedPairAtHash(
    trackHash: string,
    modelFilename: string,
    fallbackMode: StemPerformanceMode
  ): Promise<CachedStemVariant | null> {
    const { cacheDir } = getAiStemsPaths();
    const entryDir = path.join(cacheDir, trackHash);
    const candidates: Array<{ v: string; i: string }> = [
      { v: path.join(entryDir, 'vocals.flac'), i: path.join(entryDir, 'instrumental.flac') },
      { v: path.join(entryDir, 'vocals.wav'), i: path.join(entryDir, 'instrumental.wav') },
    ];

    for (const pair of candidates) {
      if ((await fileExists(pair.v)) && (await fileExists(pair.i))) {
        const metaPath = path.join(entryDir, 'meta.json');
        let resolvedMode = fallbackMode;
        try {
          const raw = await fs.readFile(metaPath, 'utf8');
          const parsed = JSON.parse(raw) as StemCacheMeta;
          if (parsed.performanceMode) {
            resolvedMode = resolveValidPerformanceMode(parsed.performanceMode);
          }
          parsed.lastAccessedAt = Date.now();
          void fs.writeFile(metaPath, JSON.stringify(parsed, null, 2), 'utf8').catch(() => {});
        } catch {
          // ignore missing meta
        }
        const dryFlac = path.join(entryDir, 'vocals_dry.flac');
        const dryWav = path.join(entryDir, 'vocals_dry.wav');
        const dryVocalsPath = (await fileExists(dryFlac))
          ? dryFlac
          : (await fileExists(dryWav))
            ? dryWav
            : null;
        return {
          performanceMode: resolvedMode,
          trackHash,
          vocalsPath: pair.v,
          instrumentalPath: pair.i,
          vocalsUrl: encodeVaultAudioUrl(pair.v),
          instrumentalUrl: encodeVaultAudioUrl(pair.i),
          dryVocalsPath,
          dryVocalsUrl: dryVocalsPath ? encodeVaultAudioUrl(dryVocalsPath) : null,
          hasDryVocals: Boolean(dryVocalsPath),
          modelFilename,
        };
      }
    }
    return null;
  }

  public async checkCachedStems(
    filePath: string,
    fileSize: number,
    mtimeMs: number,
    requestedModel?: string,
    requestedPerformanceMode?: StemPerformanceMode
  ): Promise<CachedStemsResult> {
    const cfg = await this.ensureConfig();
    const modelFilename = resolveValidModelFilename(requestedModel ?? cfg.selectedModel);
    const explicitMode = requestedPerformanceMode ? resolveValidPerformanceMode(requestedPerformanceMode) : null;

    // Scan all 3 quality mode cache folders for this song + model (studio -> balanced -> fast)
    const orderedModes: StemPerformanceMode[] = ['studio', 'balanced', 'fast'];
    const foundByMode = new Map<StemPerformanceMode, CachedStemVariant>();

    for (const mode of orderedModes) {
      const modeHash = computeStemTrackHash(filePath, fileSize, mtimeMs, modelFilename, mode);
      const variant = await this.readCachedPairAtHash(modeHash, modelFilename, mode);
      if (variant) {
        foundByMode.set(mode, { ...variant, performanceMode: mode });
      }
    }

    // Backward compatibility: recognize pre-existing single-mode cache folders (4-arg hash)
    // so tracks already separated before multi-mode support stay immediately playable,
    // while still allowing a brand-new Studio Max (or other mode) version to be generated alongside them.
    const legacyHash = computeStemTrackHash(filePath, fileSize, mtimeMs, modelFilename);
    const legacyDefaultMode: StemPerformanceMode =
      cfg.performanceMode === 'studio' ? 'balanced' : cfg.performanceMode;
    const legacyVariant = await this.readCachedPairAtHash(legacyHash, modelFilename, legacyDefaultMode);
    if (legacyVariant && !foundByMode.has(legacyVariant.performanceMode)) {
      foundByMode.set(legacyVariant.performanceMode, legacyVariant);
    }

    const availableModes = orderedModes
      .map((m) => foundByMode.get(m))
      .filter((v): v is CachedStemVariant => Boolean(v));

    const targetMode = explicitMode ?? cfg.performanceMode;
    const targetHash = computeStemTrackHash(filePath, fileSize, mtimeMs, modelFilename, targetMode);

    // If a specific quality mode was requested, ONLY hit cache for that exact mode.
    // Otherwise pick the highest-quality cached variant available (Studio Max > Balanced > Fast).
    const selected = explicitMode ? foundByMode.get(explicitMode) ?? null : availableModes[0] ?? null;

    if (selected) {
      return {
        cached: true,
        trackHash: selected.trackHash,
        vocalsPath: selected.vocalsPath,
        instrumentalPath: selected.instrumentalPath,
        vocalsUrl: selected.vocalsUrl,
        instrumentalUrl: selected.instrumentalUrl,
        dryVocalsPath: selected.dryVocalsPath ?? null,
        dryVocalsUrl: selected.dryVocalsUrl ?? null,
        hasDryVocals: Boolean(selected.hasDryVocals),
        modelFilename,
        performanceMode: selected.performanceMode,
        availableModes,
      };
    }

    return {
      cached: false,
      trackHash: targetHash,
      modelFilename,
      performanceMode: targetMode,
      availableModes,
    };
  }

  private disposeWarmWorker(graceful = false): void {
    const worker = this.warmWorker;
    if (!worker) return;
    this.warmWorker = null;
    if (worker.idleTimer) {
      clearTimeout(worker.idleTimer);
      worker.idleTimer = null;
    }
    worker.onMessage = null;
    worker.onProgressLine = null;
    worker.onExit = null;

    if (graceful && !worker.busy && worker.child.stdin && !worker.child.stdin.destroyed) {
      try {
        worker.child.stdin.write(`${JSON.stringify({ cmd: 'shutdown' })}\n`);
        worker.child.stdin.end();
      } catch {
        // fall through to signal termination
      }
      const fallbackTimer = setTimeout(() => {
        terminateChildEscalating(worker.child, 1200);
      }, 1500);
      fallbackTimer.unref?.();
      worker.child.once('close', () => clearTimeout(fallbackTimer));
      return;
    }
    terminateChildEscalating(worker.child, 1500);
  }

  private scheduleWarmWorkerIdleShutdown(): void {
    const worker = this.warmWorker;
    if (!worker) return;
    if (worker.idleTimer) {
      clearTimeout(worker.idleTimer);
      worker.idleTimer = null;
    }
    worker.idleTimer = setTimeout(() => {
      if (this.warmWorker === worker && !worker.busy) {
        this.disposeWarmWorker(true);
      }
    }, WARM_WORKER_IDLE_MS);
    worker.idleTimer.unref?.();
  }

  private isWarmWorkerAlive(worker: WarmWorkerHandle | null): worker is WarmWorkerHandle {
    return Boolean(
      worker &&
        worker.child.exitCode === null &&
        worker.child.signalCode === null &&
        !worker.child.killed &&
        worker.child.stdin &&
        !worker.child.stdin.destroyed
    );
  }

  private async ensureWarmWorker(
    key: string,
    env: NodeJS.ProcessEnv,
    venvPython: string
  ): Promise<{ worker: WarmWorkerHandle; reused: boolean } | null> {
    if (this.isWarmWorkerAlive(this.warmWorker)) {
      if (shouldReuseWarmWorker(this.warmWorker.key, key, true) && !this.warmWorker.busy) {
        if (this.warmWorker.idleTimer) {
          clearTimeout(this.warmWorker.idleTimer);
          this.warmWorker.idleTimer = null;
        }
        return { worker: this.warmWorker, reused: true };
      }
      if (!this.warmWorker.busy) {
        this.disposeWarmWorker(true);
      } else {
        this.disposeWarmWorker(false);
      }
    }

    const script = buildWarmWorkerScript();
    const child = spawn(venvPython, ['-u', '-c', script], {
      shell: false,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const handle: WarmWorkerHandle = {
      key,
      child,
      idleTimer: null,
      busy: false,
      ready: false,
      stdoutBuf: '',
      stderrBuf: '',
      onMessage: null,
      onProgressLine: null,
      onExit: null,
    };

    const dispatchLines = (bufKey: 'stdoutBuf' | 'stderrBuf', chunk: Buffer, isStdout: boolean) => {
      handle[bufKey] += chunk.toString('utf8');
      const parts = handle[bufKey].split(/[\r\n]+/);
      handle[bufKey] = parts.pop() ?? '';
      for (const rawLine of parts) {
        const line = rawLine.trim();
        if (!line) continue;
        if (isStdout) {
          const msg = parseWarmWorkerJsonLine(line);
          if (msg) {
            handle.onMessage?.(msg);
            continue;
          }
        }
        handle.onProgressLine?.(line);
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => dispatchLines('stdoutBuf', chunk, true));
    child.stderr?.on('data', (chunk: Buffer) => dispatchLines('stderrBuf', chunk, false));

    child.on('close', (code, signal) => {
      if (handle.idleTimer) {
        clearTimeout(handle.idleTimer);
        handle.idleTimer = null;
      }
      if (this.warmWorker === handle) {
        this.warmWorker = null;
      }
      handle.onExit?.(code, signal);
    });

    const readyOk = await new Promise<boolean>((resolveReady) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(startupTimer);
        handle.onMessage = null;
        handle.onExit = null;
        resolveReady(ok);
      };

      const startupTimer = setTimeout(() => {
        done(false);
      }, 30_000);
      startupTimer.unref?.();

      handle.onMessage = (msg) => {
        if (msg.type === 'ready') {
          handle.ready = true;
          done(true);
        }
      };
      handle.onExit = () => done(false);
      child.once('error', () => done(false));
    });

    if (!readyOk || !this.isWarmWorkerAlive(handle)) {
      terminateChildEscalating(child, 1000);
      return null;
    }

    this.warmWorker = handle;
    return { worker: handle, reused: false };
  }

  public cancelSeparation(trackId?: string): boolean {
    if (!this.activeJob) return false;
    if (trackId && this.activeJob.trackId !== trackId) return false;
    const job = this.activeJob;
    job.cancelled = true;
    try {
      if (job.usingWarmWorker && this.warmWorker?.child === job.child) {
        this.disposeWarmWorker(false);
      } else {
        terminateChildEscalating(job.child, 1500);
      }
      return true;
    } catch {
      return false;
    }
  }

  public stopAllWorkers(): void {
    if (this.setupChild && !this.setupChild.killed) {
      terminateChildEscalating(this.setupChild, 1200);
      this.setupChild = null;
    }
    if (this.activeJob) {
      this.activeJob.cancelled = true;
      terminateChildEscalating(this.activeJob.child, 1200);
      this.activeJob.resolveExit();
      this.activeJob = null;
    }
    this.disposeWarmWorker(false);
    stopAllTransientProcesses();
  }

  private async preemptActiveJob(): Promise<void> {
    const prev = this.activeJob;
    if (!prev) return;
    this.cancelSeparation();
    await Promise.race([
      prev.exitPromise,
      new Promise<void>((resolve) => setTimeout(resolve, 2200)),
    ]);
  }

  private async executeSeparationWithFallback(params: {
    sender: WebContents | null;
    jobKind: 'separate' | 'dereverb';
    trackId: string;
    trackHash: string;
    inputPath: string;
    tempDir: string;
    modelFilename: string;
    performanceMode: StemPerformanceMode;
    inferenceMode: StemPerformanceMode;
    gpu: { backend: 'cuda' | 'rocm' | 'cpu'; name: string | null; amdGfxTarget: string | null; amdHsaOverride: string | null };
    torchProbe: { active: boolean; runtimeLabel: string | null; deviceName: string | null; effectiveHsaOverride: string | null; kernelError: string | null };
  }): Promise<{
    outcome: 'ok' | 'cancelled' | 'error';
    errorMsg?: string;
    diagnostics: StemsExecutionDiagnostics;
  }> {
    const paths = getAiStemsPaths();
    const jobStartedAt = Date.now();
    const hasVerifiedGpu = params.torchProbe.active && (params.gpu.backend === 'rocm' || params.gpu.backend === 'cuda');
    const workerGpu = {
      backend: params.gpu.backend,
      amdHsaOverride: params.torchProbe.effectiveHsaOverride ?? params.gpu.amdHsaOverride,
    };
    const perfLabel =
      params.performanceMode === 'studio'
        ? 'Studio Max'
        : params.performanceMode === 'balanced'
          ? 'Balanced'
          : 'Fast';

    const initialCpuFallbackReason =
      !hasVerifiedGpu && (params.gpu.backend === 'rocm' || params.gpu.backend === 'cuda')
        ? params.torchProbe.kernelError ||
          params.torchProbe.runtimeLabel ||
          'GPU acceleration unavailable — running on CPU'
        : null;

    const throttler = createJobProgressThrottler((payload) => this.emitJob(params.sender, payload), 120);

    const resolveProviderLabel = (useGpu: boolean, conservativeGpu: boolean): string => {
      if (!useGpu) return 'PyTorch CPU';
      const base = params.torchProbe.runtimeLabel || (params.gpu.backend === 'rocm' ? 'ROCm' : 'CUDA');
      return conservativeGpu ? `${base} (FP32 Safe)` : base;
    };

    const sepRunnerScript = [
      buildBeartypeCompatPrelude(),
      'import importlib.metadata',
      'sys.argv = ["audio-separator", *sys.argv[1:]]',
      '_eps = importlib.metadata.entry_points(group="console_scripts")',
      '_ep = next((e for e in _eps if e.name == "audio-separator"), None)',
      'if _ep is not None:',
      '    _ret = _ep.load()()',
      '    sys.exit(_ret if isinstance(_ret, int) else 0)',
      'from audio_separator.utils.cli import main as _cli_main',
      '_ret = _cli_main()',
      'sys.exit(_ret if isinstance(_ret, int) else 0)',
    ].join('\n');

    type AttemptResult = {
      outcome: 'ok' | 'cancelled' | 'error';
      code: number | null;
      signal: NodeJS.Signals | null;
      tail: string[];
      errorMsg?: string;
      usedWarmWorker: boolean;
      warmWorkerReused: boolean;
      modelLoadMs: number | null;
      inferenceMs: number | null;
      attemptElapsedMs: number;
      warmInitOrApiFailure?: boolean;
    };

    const buildStageText = (useGpu: boolean, conservativeGpu: boolean, forceCpu: boolean, warmReused: boolean): string => {
      const deviceTag = useGpu
        ? params.gpu.backend === 'rocm'
          ? 'AMD GPU'
          : 'CUDA GPU'
        : 'CPU';
      if (params.jobKind === 'dereverb') {
        return !useGpu && forceCpu
          ? `GPU fallback → AI De-Reverb (${deviceTag})...`
          : `AI De-Reverb (${deviceTag}${warmReused ? ' · Warm' : ''})...`;
      }
      const stageTag = `${perfLabel} · ${deviceTag}`;
      if (!useGpu) {
        return forceCpu
          ? `GPU fallback → Separating (${stageTag})...`
          : `Loading RoFormer (${stageTag})...`;
      }
      if (conservativeGpu) {
        return `Retrying RoFormer (${perfLabel} · ${deviceTag} FP32)...`;
      }
      return warmReused ? `Separating (${stageTag} · Warm)...` : `Loading RoFormer (${stageTag})...`;
    };

    const makeLiveDiagnostics = (
      useGpu: boolean,
      conservativeGpu: boolean,
      warmReused: boolean,
      fallbackReason: string | null,
      elapsedMs: number,
      modelLoadMs: number | null = null,
      inferenceMs: number | null = null
    ): StemsExecutionDiagnostics => {
      const cfg = resolveSeparatorInferenceConfig(params.inferenceMode, useGpu, conservativeGpu);
      const device: 'rocm' | 'cuda' | 'cpu' = useGpu ? (params.gpu.backend === 'rocm' ? 'rocm' : 'cuda') : 'cpu';
      return buildExecutionDiagnostics({
        device,
        provider: resolveProviderLabel(useGpu, conservativeGpu),
        model: params.modelFilename,
        performanceMode: params.performanceMode,
        config: cfg,
        warmWorkerReused: warmReused,
        elapsedMs,
        modelLoadMs,
        inferenceMs,
        fallbackReason,
      });
    };

    const runWarmAttempt = async (
      forceCpu: boolean,
      conservativeGpu: boolean,
      fallbackReason: string | null
    ): Promise<AttemptResult> => {
      const attemptStartedAt = Date.now();
      const useGpu = !forceCpu && hasVerifiedGpu;
      const cfg = resolveSeparatorInferenceConfig(params.inferenceMode, useGpu, conservativeGpu);
      const env = this.buildWorkerEnv(workerGpu, !useGpu, conservativeGpu);
      const workerKey = buildWarmWorkerKey({
        modelFilename: params.modelFilename,
        performanceMode: params.inferenceMode,
        useGpu,
        conservativeGpu,
        outputFormat: 'FLAC',
        normalization: 0.9,
      });

      const acquired = await this.ensureWarmWorker(workerKey, env, paths.venvPython);
      if (!acquired) {
        return {
          outcome: 'error',
          code: null,
          signal: null,
          tail: ['Warm worker failed to start'],
          errorMsg: 'Warm worker failed to start',
          usedWarmWorker: false,
          warmWorkerReused: false,
          modelLoadMs: null,
          inferenceMs: null,
          attemptElapsedMs: Date.now() - attemptStartedAt,
          warmInitOrApiFailure: true,
        };
      }

      const { worker, reused } = acquired;
      worker.busy = true;

      const deviceTag = useGpu
        ? params.gpu.backend === 'rocm'
          ? 'AMD GPU'
          : 'CUDA GPU'
        : 'CPU';
      const stageTag = `${perfLabel} · ${deviceTag}`;
      const initialStage = buildStageText(useGpu, conservativeGpu, forceCpu, reused);
      const initialPct = reused ? 14 : params.jobKind === 'dereverb' ? 5 : 4;
      let currentPct = initialPct;
      let currentStage = initialStage;
      let currentStatus: StemsJobProgress['status'] = reused ? 'separating' : 'loading-model';
      const tail: string[] = [];

      const liveDiag = makeLiveDiagnostics(useGpu, conservativeGpu, reused, fallbackReason, 0);
      throttler.reset();
      throttler.emit({
        trackId: params.trackId,
        jobKind: params.jobKind,
        status: currentStatus,
        pct: currentPct,
        stage: currentStage,
        trackHash: params.trackHash,
        modelFilename: params.modelFilename,
        performanceMode: params.performanceMode,
        diagnostics: liveDiag,
      });

      let resolveExit!: () => void;
      const exitPromise = new Promise<void>((r) => {
        resolveExit = r;
      });
      const jobHandle: ActiveJobHandle = {
        trackId: params.trackId,
        trackHash: params.trackHash,
        child: worker.child,
        usingWarmWorker: true,
        cancelled: false,
        exitPromise,
        resolveExit,
      };
      this.activeJob = jobHandle;

      const jobId = `${params.trackHash}-${Date.now()}`;

      return new Promise<AttemptResult>((resolveAttempt) => {
        let settled = false;

        const finish = (res: AttemptResult) => {
          if (settled) return;
          settled = true;
          clearInterval(heartbeat);
          clearTimeout(timeoutTimer);
          worker.onMessage = null;
          worker.onProgressLine = null;
          worker.onExit = null;
          worker.busy = false;
          if (this.activeJob === jobHandle) {
            this.activeJob = null;
          }
          jobHandle.resolveExit();
          throttler.flush();
          if (res.outcome === 'ok' && this.warmWorker === worker && this.isWarmWorkerAlive(worker)) {
            this.scheduleWarmWorkerIdleShutdown();
          }
          resolveAttempt(res);
        };

        const heartbeat = setInterval(() => {
          if (currentStatus === 'loading-model' && currentPct < 14) {
            currentPct += 1;
            throttler.emit({
              trackId: params.trackId,
              jobKind: params.jobKind,
              status: currentStatus,
              pct: currentPct,
              stage: currentStage,
              trackHash: params.trackHash,
              modelFilename: params.modelFilename,
              performanceMode: params.performanceMode,
              diagnostics: liveDiag,
            });
          }
        }, 1400);

        const timeoutTimer = setTimeout(() => {
          tail.push(`Separation timed out after ${Math.round(SEPARATION_JOB_TIMEOUT_MS / 1000)}s`);
          this.disposeWarmWorker(false);
          finish({
            outcome: 'error',
            code: null,
            signal: 'SIGTERM',
            tail,
            errorMsg: `Separation timed out after ${Math.round(SEPARATION_JOB_TIMEOUT_MS / 60000)} minutes`,
            usedWarmWorker: true,
            warmWorkerReused: reused,
            modelLoadMs: null,
            inferenceMs: null,
            attemptElapsedMs: Date.now() - attemptStartedAt,
          });
        }, SEPARATION_JOB_TIMEOUT_MS);
        timeoutTimer.unref?.();

        worker.onProgressLine = (line) => {
          tail.push(line);
          if (tail.length > 30) tail.shift();
          const parsed = parseWorkerProgressLine(line);
          let changed = false;

          if (parsed.stage) {
            if (params.jobKind === 'dereverb') {
              if (parsed.stage.toLowerCase().includes('download')) {
                currentStage = 'Downloading AI De-Reverb model...';
              } else if (parsed.stage.toLowerCase().includes('encod')) {
                currentStatus = 'saving';
                currentStage = 'Saving dry vocals...';
              } else {
                currentStatus = 'separating';
                currentStage = `AI De-Reverb (${deviceTag})...`;
              }
            } else if (parsed.stage.toLowerCase().includes('separat')) {
              currentStatus = 'separating';
              currentStage = `Separating (${stageTag})...`;
            } else if (parsed.stage.toLowerCase().includes('encod')) {
              currentStatus = 'saving';
              currentStage = parsed.stage;
            } else {
              currentStage = parsed.stage;
            }
            changed = true;
          }

          if (typeof parsed.pct === 'number') {
            const mapped = currentStage.toLowerCase().includes('download')
              ? Math.min(28, Math.round(5 + parsed.pct * 0.22))
              : Math.min(94, Math.round(12 + parsed.pct * 0.82));
            if (mapped > currentPct) {
              currentPct = mapped;
              if (currentStatus === 'loading-model' && mapped >= 14) {
                currentStatus = 'separating';
                currentStage =
                  params.jobKind === 'dereverb'
                    ? `AI De-Reverb (${deviceTag})...`
                    : `Separating (${stageTag})...`;
              }
              changed = true;
            }
          }

          if (changed) {
            throttler.emit({
              trackId: params.trackId,
              jobKind: params.jobKind,
              status: currentStatus,
              pct: currentPct,
              stage: currentStage,
              trackHash: params.trackHash,
              modelFilename: params.modelFilename,
              performanceMode: params.performanceMode,
              diagnostics: liveDiag,
            });
          }
        };

        worker.onMessage = (msg) => {
          if (msg.type !== 'job_result' || (msg.job_id && msg.job_id !== jobId)) return;
          if (jobHandle.cancelled) {
            finish({
              outcome: 'cancelled',
              code: null,
              signal: 'SIGTERM',
              tail,
              usedWarmWorker: true,
              warmWorkerReused: Boolean(msg.warm_reused),
              modelLoadMs: typeof msg.model_load_ms === 'number' ? msg.model_load_ms : null,
              inferenceMs: typeof msg.inference_ms === 'number' ? msg.inference_ms : null,
              attemptElapsedMs: Date.now() - attemptStartedAt,
            });
            return;
          }
          if (msg.ok) {
            finish({
              outcome: 'ok',
              code: 0,
              signal: null,
              tail,
              usedWarmWorker: true,
              warmWorkerReused: Boolean(msg.warm_reused),
              modelLoadMs: typeof msg.model_load_ms === 'number' ? msg.model_load_ms : null,
              inferenceMs: typeof msg.inference_ms === 'number' ? msg.inference_ms : null,
              attemptElapsedMs: Date.now() - attemptStartedAt,
            });
          } else {
            const tb = Array.isArray(msg.traceback_tail) ? msg.traceback_tail : [];
            const combinedTail = [...tail, ...tb, ...(msg.error ? [msg.error] : [])].slice(-30);
            const rocmErr = isRocmRuntimeFailure(combinedTail, 1, null);
            const apiMismatch = !rocmErr && /TypeError|AttributeError|unexpected keyword|Separator/i.test(combinedTail.join('\n'));
            if (rocmErr || apiMismatch) {
              this.disposeWarmWorker(false);
            }
            finish({
              outcome: 'error',
              code: 1,
              signal: null,
              tail: combinedTail,
              errorMsg: msg.error || combinedTail.slice(-3).join(' | ') || 'Worker separation failed',
              usedWarmWorker: true,
              warmWorkerReused: Boolean(msg.warm_reused),
              modelLoadMs: typeof msg.model_load_ms === 'number' ? msg.model_load_ms : null,
              inferenceMs: typeof msg.inference_ms === 'number' ? msg.inference_ms : null,
              attemptElapsedMs: Date.now() - attemptStartedAt,
              warmInitOrApiFailure: apiMismatch,
            });
          }
        };

        worker.onExit = (code, signal) => {
          if (jobHandle.cancelled || signal === 'SIGTERM' || signal === 'SIGKILL') {
            finish({
              outcome: 'cancelled',
              code,
              signal,
              tail,
              usedWarmWorker: true,
              warmWorkerReused: reused,
              modelLoadMs: null,
              inferenceMs: null,
              attemptElapsedMs: Date.now() - attemptStartedAt,
            });
            return;
          }
          finish({
            outcome: 'error',
            code,
            signal,
            tail,
            errorMsg: tail.slice(-3).join(' | ') || `Warm worker exited unexpectedly (code ${code ?? 'null'})`,
            usedWarmWorker: true,
            warmWorkerReused: reused,
            modelLoadMs: null,
            inferenceMs: null,
            attemptElapsedMs: Date.now() - attemptStartedAt,
          });
        };

        try {
          const reqPayload = {
            cmd: 'run',
            job_id: jobId,
            input_path: params.inputPath,
            output_dir: params.tempDir,
            models_dir: paths.modelsDir,
            model_filename: params.modelFilename,
            output_format: 'FLAC',
            normalization: 0.9,
            batch_size: cfg.batchSize,
            overlap: cfg.overlap,
            segment_size: cfg.segmentSize,
            use_autocast: cfg.autocast,
          };
          worker.child.stdin?.write(`${JSON.stringify(reqPayload)}\n`);
        } catch (err) {
          this.disposeWarmWorker(false);
          finish({
            outcome: 'error',
            code: null,
            signal: null,
            tail,
            errorMsg: err instanceof Error ? err.message : String(err),
            usedWarmWorker: true,
            warmWorkerReused: false,
            modelLoadMs: null,
            inferenceMs: null,
            attemptElapsedMs: Date.now() - attemptStartedAt,
            warmInitOrApiFailure: true,
          });
        }
      });
    };

    const runCliAttempt = (
      forceCpu: boolean,
      conservativeGpu: boolean,
      fallbackReason: string | null
    ): Promise<AttemptResult> => {
      const attemptStartedAt = Date.now();
      const useGpu = !forceCpu && hasVerifiedGpu;
      const env = this.buildWorkerEnv(workerGpu, !useGpu, conservativeGpu);
      const perfArgs = buildSeparatorPerformanceArgs(params.inferenceMode, useGpu, conservativeGpu);
      const attemptArgs = [
        params.inputPath,
        '--model_filename',
        params.modelFilename,
        '--model_file_dir',
        paths.modelsDir,
        '--output_dir',
        params.tempDir,
        '--output_format',
        'FLAC',
        '--normalization',
        '0.9',
        ...perfArgs,
      ];
      const deviceTag = useGpu
        ? params.gpu.backend === 'rocm'
          ? 'AMD GPU'
          : 'CUDA GPU'
        : 'CPU';
      const stageTag = `${perfLabel} · ${deviceTag}`;
      const initialStage = buildStageText(useGpu, conservativeGpu, forceCpu, false);
      const liveDiag = makeLiveDiagnostics(useGpu, conservativeGpu, false, fallbackReason, 0);

      throttler.reset();
      throttler.emit({
        trackId: params.trackId,
        jobKind: params.jobKind,
        status: 'loading-model',
        pct: params.jobKind === 'dereverb' ? 5 : 4,
        stage: initialStage,
        trackHash: params.trackHash,
        modelFilename: params.modelFilename,
        performanceMode: params.performanceMode,
        diagnostics: liveDiag,
      });

      return new Promise<AttemptResult>((resolveAttempt) => {
        const child = spawn(paths.venvPython, ['-c', sepRunnerScript, ...attemptArgs], {
          shell: false,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let resolveExit!: () => void;
        const exitPromise = new Promise<void>((r) => {
          resolveExit = r;
        });
        const jobHandle: ActiveJobHandle = {
          trackId: params.trackId,
          trackHash: params.trackHash,
          child,
          usingWarmWorker: false,
          cancelled: false,
          exitPromise,
          resolveExit,
        };
        this.activeJob = jobHandle;

        let currentPct = params.jobKind === 'dereverb' ? 5 : 4;
        let currentStage = initialStage;
        let currentStatus: StemsJobProgress['status'] = 'loading-model';
        let buffer = '';
        let timedOut = false;
        const tail: string[] = [];

        const heartbeat = setInterval(() => {
          if (currentStatus === 'loading-model' && currentPct < 14) {
            currentPct += 1;
            throttler.emit({
              trackId: params.trackId,
              jobKind: params.jobKind,
              status: currentStatus,
              pct: currentPct,
              stage: currentStage,
              trackHash: params.trackHash,
              modelFilename: params.modelFilename,
              performanceMode: params.performanceMode,
              diagnostics: liveDiag,
            });
          }
        }, 1400);

        const timeoutTimer = setTimeout(() => {
          timedOut = true;
          tail.push(`Separation timed out after ${Math.round(SEPARATION_JOB_TIMEOUT_MS / 1000)}s`);
          terminateChildEscalating(child, 1500);
        }, SEPARATION_JOB_TIMEOUT_MS);
        timeoutTimer.unref?.();

        const handleChunk = (chunk: Buffer) => {
          buffer += chunk.toString('utf8');
          const parts = buffer.split(/[\r\n]+/);
          buffer = parts.pop() ?? '';
          for (const rawLine of parts) {
            const line = rawLine.trim();
            if (!line) continue;
            tail.push(line);
            if (tail.length > 30) tail.shift();

            const parsed = parseWorkerProgressLine(line);
            let changed = false;

            if (parsed.stage) {
              if (params.jobKind === 'dereverb') {
                if (parsed.stage.toLowerCase().includes('download')) {
                  currentStage = 'Downloading AI De-Reverb model...';
                } else if (parsed.stage.toLowerCase().includes('encod')) {
                  currentStatus = 'saving';
                  currentStage = 'Saving dry vocals...';
                } else {
                  currentStatus = 'separating';
                  currentStage = `AI De-Reverb (${deviceTag})...`;
                }
              } else if (parsed.stage.toLowerCase().includes('separat')) {
                currentStatus = 'separating';
                currentStage = `Separating (${stageTag})...`;
              } else if (parsed.stage.toLowerCase().includes('encod')) {
                currentStatus = 'saving';
                currentStage = parsed.stage;
              } else {
                currentStage = parsed.stage;
              }
              changed = true;
            }
            if (typeof parsed.pct === 'number') {
              const mapped = currentStage.toLowerCase().includes('download')
                ? Math.min(28, Math.round(5 + parsed.pct * 0.22))
                : Math.min(94, Math.round(12 + parsed.pct * 0.82));
              if (mapped > currentPct) {
                currentPct = mapped;
                if (currentStatus === 'loading-model' && mapped >= 14) {
                  currentStatus = 'separating';
                  currentStage =
                    params.jobKind === 'dereverb'
                      ? `AI De-Reverb (${deviceTag})...`
                      : `Separating (${stageTag})...`;
                }
                changed = true;
              }
            }

            if (changed) {
              throttler.emit({
                trackId: params.trackId,
                jobKind: params.jobKind,
                status: currentStatus,
                pct: currentPct,
                stage: currentStage,
                trackHash: params.trackHash,
                modelFilename: params.modelFilename,
                performanceMode: params.performanceMode,
                diagnostics: liveDiag,
              });
            }
          }
        };

        child.stdout?.on('data', handleChunk);
        child.stderr?.on('data', handleChunk);

        child.on('error', (err) => {
          clearInterval(heartbeat);
          clearTimeout(timeoutTimer);
          if (this.activeJob === jobHandle) this.activeJob = null;
          jobHandle.resolveExit();
          throttler.flush();
          resolveAttempt({
            outcome: 'error',
            code: null,
            signal: null,
            tail,
            errorMsg: err.message,
            usedWarmWorker: false,
            warmWorkerReused: false,
            modelLoadMs: null,
            inferenceMs: null,
            attemptElapsedMs: Date.now() - attemptStartedAt,
          });
        });

        child.on('close', (code, signal) => {
          clearInterval(heartbeat);
          clearTimeout(timeoutTimer);
          if (this.activeJob === jobHandle) this.activeJob = null;
          jobHandle.resolveExit();
          throttler.flush();
          if (timedOut) {
            resolveAttempt({
              outcome: 'error',
              code,
              signal,
              tail,
              errorMsg: `Separation timed out after ${Math.round(SEPARATION_JOB_TIMEOUT_MS / 60000)} minutes`,
              usedWarmWorker: false,
              warmWorkerReused: false,
              modelLoadMs: null,
              inferenceMs: null,
              attemptElapsedMs: Date.now() - attemptStartedAt,
            });
            return;
          }
          if (jobHandle.cancelled || signal === 'SIGTERM' || signal === 'SIGKILL') {
            resolveAttempt({
              outcome: 'cancelled',
              code,
              signal,
              tail,
              usedWarmWorker: false,
              warmWorkerReused: false,
              modelLoadMs: null,
              inferenceMs: null,
              attemptElapsedMs: Date.now() - attemptStartedAt,
            });
            return;
          }
          if (code === 0) {
            resolveAttempt({
              outcome: 'ok',
              code,
              signal,
              tail,
              usedWarmWorker: false,
              warmWorkerReused: false,
              modelLoadMs: null,
              inferenceMs: null,
              attemptElapsedMs: Date.now() - attemptStartedAt,
            });
          } else {
            resolveAttempt({
              outcome: 'error',
              code,
              signal,
              tail,
              errorMsg: tail.slice(-3).join(' | ') || `audio-separator exited with code ${code}`,
              usedWarmWorker: false,
              warmWorkerReused: false,
              modelLoadMs: null,
              inferenceMs: null,
              attemptElapsedMs: Date.now() - attemptStartedAt,
            });
          }
        });
      });
    };

    const runTier = async (
      forceCpu: boolean,
      conservativeGpu: boolean,
      fallbackReason: string | null
    ): Promise<AttemptResult> => {
      const warmRes = await runWarmAttempt(forceCpu, conservativeGpu, fallbackReason);
      if (warmRes.outcome === 'ok' || warmRes.outcome === 'cancelled' || !warmRes.warmInitOrApiFailure) {
        return warmRes;
      }
      // Graceful fallback to one-shot CLI if installed audio-separator differs from warm worker API
      await fs.rm(params.tempDir, { recursive: true, force: true }).catch(() => {});
      await fs.mkdir(params.tempDir, { recursive: true });
      return runCliAttempt(forceCpu, conservativeGpu, fallbackReason);
    };

    let finalUseGpu = hasVerifiedGpu;
    let finalConservativeGpu = false;
    let finalFallbackReason: string | null = initialCpuFallbackReason;

    // Tier 1: Full GPU speed (warm worker FP16 + batching) or CPU if GPU isn't active
    let attempt = await runTier(!hasVerifiedGpu, false, finalFallbackReason);

    // Tier 2: Conservative GPU retry (FP32, batch=1, no experimental AOTriton) before giving up on GPU
    if (attempt.outcome === 'error' && hasVerifiedGpu) {
      await fs.rm(params.tempDir, { recursive: true, force: true }).catch(() => {});
      await fs.mkdir(params.tempDir, { recursive: true });
      finalUseGpu = true;
      finalConservativeGpu = true;
      finalFallbackReason = 'FP16 GPU pass failed — retried in conservative FP32 mode';
      attempt = await runTier(false, true, finalFallbackReason);
    }

    // Tier 3: Safe CPU fallback if conservative GPU still hits a HIP/ROCm/CUDA runtime error
    if (
      attempt.outcome === 'error' &&
      hasVerifiedGpu &&
      isRocmRuntimeFailure(attempt.tail, attempt.code, attempt.signal)
    ) {
      await fs.rm(params.tempDir, { recursive: true, force: true }).catch(() => {});
      await fs.mkdir(params.tempDir, { recursive: true });
      finalUseGpu = false;
      finalConservativeGpu = false;
      finalFallbackReason = `GPU runtime error (${attempt.errorMsg?.slice(0, 80) || 'ROCm/CUDA failure'}) — fell back to CPU`;
      attempt = await runTier(true, false, finalFallbackReason);
    }

    const totalElapsedMs = Date.now() - jobStartedAt;
    const diagnostics = makeLiveDiagnostics(
      finalUseGpu,
      finalConservativeGpu,
      attempt.warmWorkerReused,
      finalFallbackReason,
      totalElapsedMs,
      attempt.modelLoadMs,
      attempt.inferenceMs
    );
    this.lastDiagnostics = diagnostics;
    console.info(formatDiagnosticsLogLine(params.jobKind, diagnostics));

    return {
      outcome: attempt.outcome,
      errorMsg: attempt.errorMsg,
      diagnostics,
    };
  }

  public async separateTrack(
    sender: WebContents | null,
    payload: {
      trackId: string;
      filePath: string;
      fileSize: number;
      mtimeMs: number;
      modelFilename?: string;
      performanceMode?: StemPerformanceMode;
      trackTitle?: string;
      trackArtist?: string;
    }
  ): Promise<StemsJobProgress> {
    const cfg = await this.ensureConfig();
    const modelFilename = resolveValidModelFilename(payload.modelFilename ?? cfg.selectedModel);
    const activePerfMode = resolveValidPerformanceMode(payload.performanceMode ?? cfg.performanceMode);
    const perfLabel =
      activePerfMode === 'studio' ? 'Studio Max' : activePerfMode === 'balanced' ? 'Balanced' : 'Fast';
    const resolvedInput = path.resolve(payload.filePath);

    // 1. Instant cache hit check for the EXACT requested quality mode
    const cached = await this.checkCachedStems(
      resolvedInput,
      payload.fileSize,
      payload.mtimeMs,
      modelFilename,
      activePerfMode
    );
    if (cached.cached && cached.vocalsPath && cached.instrumentalPath) {
      const done: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'separate',
        status: 'ready',
        pct: 100,
        stage: `Loaded ${perfLabel} from local stems cache`,
        cached: true,
        trackHash: cached.trackHash,
        vocalsPath: cached.vocalsPath,
        instrumentalPath: cached.instrumentalPath,
        vocalsUrl: cached.vocalsUrl,
        instrumentalUrl: cached.instrumentalUrl,
        dryVocalsPath: cached.dryVocalsPath ?? null,
        dryVocalsUrl: cached.dryVocalsUrl ?? null,
        hasDryVocals: Boolean(cached.hasDryVocals),
        modelFilename,
        performanceMode: activePerfMode,
      };
      this.emitJob(sender, done);
      return done;
    }

    const paths = getAiStemsPaths();
    if (!(await fileExists(paths.venvPython)) || !(await fileExists(paths.venvSeparator))) {
      const errState: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'separate',
        status: 'error',
        pct: 0,
        stage: 'AI engine not installed',
        performanceMode: activePerfMode,
        error: 'AI engine is not installed yet. Open Settings → AI Stems and click "Install AI Engine".',
      };
      this.emitJob(sender, errState);
      return errState;
    }

    if (!(await fileExists(resolvedInput))) {
      const errState: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'separate',
        status: 'error',
        pct: 0,
        stage: 'Audio file not found',
        performanceMode: activePerfMode,
        error: 'Source audio file not found on disk.',
      };
      this.emitJob(sender, errState);
      return errState;
    }

    // Preempt any running background separation cleanly and wait for actual teardown
    await this.preemptActiveJob();

    const gpu = await this.detectGpu();
    const torchProbe = await this.probeTorchGpu(gpu);
    const trackHash = computeStemTrackHash(
      resolvedInput,
      payload.fileSize,
      payload.mtimeMs,
      modelFilename,
      activePerfMode
    );
    const finalDir = path.join(paths.cacheDir, trackHash);
    const tempDir = path.join(paths.cacheDir, `.tmp-${trackHash}-${Date.now()}`);
    await fs.mkdir(paths.modelsDir, { recursive: true });
    await fs.mkdir(tempDir, { recursive: true });
    this.activeTempDirs.add(tempDir);

    const gpuLockToken = `stems-sep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (!tryAcquireGpuLock('ai-stems', gpuLockToken)) {
      this.activeTempDirs.delete(tempDir);
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      const busyState: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'separate',
        status: 'error',
        pct: 0,
        stage: 'GPU busy',
        performanceMode: activePerfMode,
        error: 'Another GPU task (AI Word-Sync or MP4 export) is currently running. Retry once it finishes.',
      };
      this.emitJob(sender, busyState);
      return busyState;
    }

    try {
      const run = await this.executeSeparationWithFallback({
        sender,
        jobKind: 'separate',
        trackId: payload.trackId,
        trackHash,
        inputPath: resolvedInput,
        tempDir,
        modelFilename,
        performanceMode: activePerfMode,
        inferenceMode: activePerfMode,
        gpu,
        torchProbe,
      });

      if (run.outcome === 'cancelled') {
        const cancelled: StemsJobProgress = {
          trackId: payload.trackId,
          jobKind: 'separate',
          status: 'cancelled',
          pct: 0,
          stage: 'Cancelled',
          performanceMode: activePerfMode,
          diagnostics: run.diagnostics,
        };
        this.emitJob(sender, cancelled);
        return cancelled;
      }

      if (run.outcome !== 'ok') {
        const fail: StemsJobProgress = {
          trackId: payload.trackId,
          jobKind: 'separate',
          status: 'error',
          pct: 0,
          stage: 'Separation failed',
          performanceMode: activePerfMode,
          diagnostics: run.diagnostics,
          error: run.errorMsg || 'Separation failed',
        };
        this.emitJob(sender, fail);
        return fail;
      }

      this.emitJob(sender, {
        trackId: payload.trackId,
        jobKind: 'separate',
        status: 'saving',
        pct: 96,
        stage: 'Caching isolated stems...',
        trackHash,
        modelFilename,
        performanceMode: activePerfMode,
        diagnostics: run.diagnostics,
      });

      const outFiles = await fs.readdir(tempDir);
      const audioFiles = outFiles.filter((f) => /\.(flac|wav|mp3|ogg)$/i.test(f));
      const vocalFile = audioFiles.find((f) => /\(vocals?\)/i.test(f) || /vocals/i.test(f));
      const instFile = audioFiles.find(
        (f) => /\(instrumental\)/i.test(f) || /instrumental|no[_\s-]?vocals|other/i.test(f)
      );

      if (!vocalFile || !instFile) {
        throw new Error(`Expected 2 output stem files (Vocals & Instrumental), found: ${audioFiles.join(', ') || 'none'}`);
      }

      await fs.rm(finalDir, { recursive: true, force: true }).catch(() => {});
      await fs.mkdir(finalDir, { recursive: true });

      const vocalExt = path.extname(vocalFile).toLowerCase() || '.flac';
      const instExt = path.extname(instFile).toLowerCase() || '.flac';
      const vocalsDest = path.join(finalDir, `vocals${vocalExt}`);
      const instDest = path.join(finalDir, `instrumental${instExt}`);

      await moveFileAtomic(path.join(tempDir, vocalFile), vocalsDest);
      await moveFileAtomic(path.join(tempDir, instFile), instDest);

      const [vStat, iStat] = await Promise.all([fs.stat(vocalsDest), fs.stat(instDest)]);
      const meta: StemCacheMeta = {
        trackHash,
        modelFilename,
        performanceMode: activePerfMode,
        sourceFilePath: resolvedInput,
        trackTitle: payload.trackTitle,
        trackArtist: payload.trackArtist,
        vocalsFile: path.basename(vocalsDest),
        instrumentalFile: path.basename(instDest),
        dryVocalsFile: null,
        createdAt: Date.now(),
        lastAccessedAt: Date.now(),
        totalBytes: vStat.size + iStat.size,
      };
      await fs.writeFile(path.join(finalDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

      await this.enforceCacheLimit(trackHash);

      const ready: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'separate',
        status: 'ready',
        pct: 100,
        stage:
          run.diagnostics.device === 'cpu' && run.diagnostics.fallbackReason
            ? `Stems Ready (${perfLabel} · CPU fallback)`
            : `Stems Ready (${perfLabel})`,
        cached: false,
        trackHash,
        vocalsPath: vocalsDest,
        instrumentalPath: instDest,
        vocalsUrl: encodeVaultAudioUrl(vocalsDest),
        instrumentalUrl: encodeVaultAudioUrl(instDest),
        dryVocalsPath: null,
        dryVocalsUrl: null,
        hasDryVocals: false,
        modelFilename,
        performanceMode: activePerfMode,
        diagnostics: run.diagnostics,
      };
      this.emitJob(sender, ready);
      return ready;
    } catch (err) {
      const fail: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'separate',
        status: 'error',
        pct: 0,
        stage: 'Failed to finalize stems',
        performanceMode: activePerfMode,
        diagnostics: this.lastDiagnostics,
        error: err instanceof Error ? err.message : String(err),
      };
      this.emitJob(sender, fail);
      return fail;
    } finally {
      releaseGpuLock('ai-stems', gpuLockToken);
      this.activeTempDirs.delete(tempDir);
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /**
   * Runs local Mel-Band RoFormer AI De-Reverb on an already-isolated vocal stem,
   * caching `vocals_dry.flac` inside the same stem cache folder for instant toggling.
   */
  public async dereverbVocals(
    sender: WebContents | null,
    payload: {
      trackId: string;
      trackHash: string;
      vocalsPath: string;
      performanceMode?: StemPerformanceMode;
    }
  ): Promise<StemsJobProgress> {
    const paths = getAiStemsPaths();
    const cacheRoot = path.resolve(paths.cacheDir);
    const activePerfMode = resolveValidPerformanceMode(payload.performanceMode ?? 'balanced');

    if (!/^[a-f0-9]{12,40}$/i.test(payload.trackHash)) {
      return {
        trackId: payload.trackId,
        jobKind: 'dereverb',
        status: 'error',
        pct: 0,
        stage: 'Invalid cache hash',
        performanceMode: activePerfMode,
        error: 'Invalid cache directory identifier.',
      };
    }

    const entryDir = path.resolve(path.join(cacheRoot, payload.trackHash));
    const resolvedVocals = path.resolve(payload.vocalsPath);
    if (
      !entryDir.startsWith(cacheRoot + path.sep) ||
      !resolvedVocals.startsWith(cacheRoot + path.sep) ||
      !(await fileExists(resolvedVocals))
    ) {
      return {
        trackId: payload.trackId,
        jobKind: 'dereverb',
        status: 'error',
        pct: 0,
        stage: 'Vocals stem not found',
        performanceMode: activePerfMode,
        error: 'Isolated vocal stem not found in local cache.',
      };
    }

    const instFlac = path.join(entryDir, 'instrumental.flac');
    const instWav = path.join(entryDir, 'instrumental.wav');
    const instrumentalPath = (await fileExists(instFlac))
      ? instFlac
      : (await fileExists(instWav))
        ? instWav
        : null;

    // 1. Instant cache hit if vocals_dry already exists
    const existingDryFlac = path.join(entryDir, 'vocals_dry.flac');
    const existingDryWav = path.join(entryDir, 'vocals_dry.wav');
    const existingDry = (await fileExists(existingDryFlac))
      ? existingDryFlac
      : (await fileExists(existingDryWav))
        ? existingDryWav
        : null;
    if (existingDry) {
      const ready: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'dereverb',
        status: 'ready',
        pct: 100,
        stage: 'AI De-Reverb ready (cached)',
        cached: true,
        trackHash: payload.trackHash,
        vocalsPath: resolvedVocals,
        instrumentalPath,
        vocalsUrl: encodeVaultAudioUrl(resolvedVocals),
        instrumentalUrl: instrumentalPath ? encodeVaultAudioUrl(instrumentalPath) : null,
        dryVocalsPath: existingDry,
        dryVocalsUrl: encodeVaultAudioUrl(existingDry),
        hasDryVocals: true,
        modelFilename: AI_DEREVERB_MODEL,
        performanceMode: activePerfMode,
      };
      this.emitJob(sender, ready);
      return ready;
    }

    if (!(await fileExists(paths.venvPython)) || !(await fileExists(paths.venvSeparator))) {
      const errState: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'dereverb',
        status: 'error',
        pct: 0,
        stage: 'AI engine not installed',
        performanceMode: activePerfMode,
        error: 'AI engine is not installed. Open Settings → AI Stems.',
      };
      this.emitJob(sender, errState);
      return errState;
    }

    await this.preemptActiveJob();

    const gpu = await this.detectGpu();
    const torchProbe = await this.probeTorchGpu(gpu);
    const tempDir = path.join(paths.cacheDir, `.tmp-dry-${payload.trackHash}-${Date.now()}`);
    await fs.mkdir(paths.modelsDir, { recursive: true });
    await fs.mkdir(tempDir, { recursive: true });
    this.activeTempDirs.add(tempDir);

    const gpuLockToken = `stems-dry-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (!tryAcquireGpuLock('ai-stems', gpuLockToken)) {
      this.activeTempDirs.delete(tempDir);
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      const busyState: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'dereverb',
        status: 'error',
        pct: 0,
        stage: 'GPU busy',
        performanceMode: activePerfMode,
        error: 'Another GPU task (AI Word-Sync or MP4 export) is currently running. Retry once it finishes.',
      };
      this.emitJob(sender, busyState);
      return busyState;
    }

    try {
      const run = await this.executeSeparationWithFallback({
        sender,
        jobKind: 'dereverb',
        trackId: payload.trackId,
        trackHash: payload.trackHash,
        inputPath: resolvedVocals,
        tempDir,
        modelFilename: AI_DEREVERB_MODEL,
        performanceMode: activePerfMode,
        inferenceMode: 'fast',
        gpu,
        torchProbe,
      });

      if (run.outcome === 'cancelled') {
        const cancelled: StemsJobProgress = {
          trackId: payload.trackId,
          jobKind: 'dereverb',
          status: 'cancelled',
          pct: 0,
          stage: 'AI De-Reverb cancelled',
          performanceMode: activePerfMode,
          diagnostics: run.diagnostics,
        };
        this.emitJob(sender, cancelled);
        return cancelled;
      }

      if (run.outcome !== 'ok') {
        const fail: StemsJobProgress = {
          trackId: payload.trackId,
          jobKind: 'dereverb',
          status: 'error',
          pct: 0,
          stage: 'AI De-Reverb failed',
          performanceMode: activePerfMode,
          diagnostics: run.diagnostics,
          error: run.errorMsg || 'AI De-Reverb failed',
        };
        this.emitJob(sender, fail);
        return fail;
      }

      const outFiles = await fs.readdir(tempDir);
      const audioFiles = outFiles.filter((f) => /\.(flac|wav|mp3|ogg)$/i.test(f));
      const dryFile =
        audioFiles.find((f) => /\(no[_\s-]?reverb\)|noreverb|no[_\s-]?reverb|\(dry\)|_dry\./i.test(f)) ??
        audioFiles.find((f) => !/\(reverb\)|_reverb/i.test(f)) ??
        audioFiles[0];

      if (!dryFile) {
        throw new Error(`AI De-Reverb output file not found (${outFiles.join(', ') || 'none'})`);
      }

      const dryExt = path.extname(dryFile).toLowerCase() || '.flac';
      const dryDest = path.join(entryDir, `vocals_dry${dryExt}`);
      await fs.rm(dryDest, { force: true }).catch(() => {});
      await moveFileAtomic(path.join(tempDir, dryFile), dryDest);

      // Update meta.json with dryVocalsFile and refreshed totalBytes
      const metaPath = path.join(entryDir, 'meta.json');
      try {
        const files = await fs.readdir(entryDir);
        let dirBytes = 0;
        for (const f of files) {
          const fst = await fs.stat(path.join(entryDir, f)).catch(() => null);
          if (fst?.isFile()) dirBytes += fst.size;
        }
        let parsed: Partial<StemCacheMeta> = {};
        try {
          parsed = JSON.parse(await fs.readFile(metaPath, 'utf8')) as Partial<StemCacheMeta>;
        } catch {
          // ignore
        }
        const nextMeta: StemCacheMeta = {
          trackHash: payload.trackHash,
          modelFilename: parsed.modelFilename ?? DEFAULT_STEM_MODEL,
          performanceMode: parsed.performanceMode ?? activePerfMode,
          sourceFilePath: parsed.sourceFilePath,
          trackTitle: parsed.trackTitle,
          trackArtist: parsed.trackArtist,
          vocalsFile: parsed.vocalsFile ?? path.basename(resolvedVocals),
          instrumentalFile:
            parsed.instrumentalFile ?? (instrumentalPath ? path.basename(instrumentalPath) : 'instrumental.flac'),
          dryVocalsFile: path.basename(dryDest),
          createdAt: parsed.createdAt ?? Date.now(),
          lastAccessedAt: Date.now(),
          totalBytes: dirBytes,
        };
        await fs.writeFile(metaPath, JSON.stringify(nextMeta, null, 2), 'utf8');
      } catch {
        // ignore meta update errors
      }

      await this.enforceCacheLimit(payload.trackHash);

      const ready: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'dereverb',
        status: 'ready',
        pct: 100,
        stage:
          run.diagnostics.device === 'cpu' && run.diagnostics.fallbackReason
            ? 'AI De-Reverb ready (CPU fallback)'
            : 'AI De-Reverb ready',
        cached: false,
        trackHash: payload.trackHash,
        vocalsPath: resolvedVocals,
        instrumentalPath,
        vocalsUrl: encodeVaultAudioUrl(resolvedVocals),
        instrumentalUrl: instrumentalPath ? encodeVaultAudioUrl(instrumentalPath) : null,
        dryVocalsPath: dryDest,
        dryVocalsUrl: encodeVaultAudioUrl(dryDest),
        hasDryVocals: true,
        modelFilename: AI_DEREVERB_MODEL,
        performanceMode: activePerfMode,
        diagnostics: run.diagnostics,
      };
      this.emitJob(sender, ready);
      return ready;
    } catch (err) {
      const fail: StemsJobProgress = {
        trackId: payload.trackId,
        jobKind: 'dereverb',
        status: 'error',
        pct: 0,
        stage: 'Failed to save AI De-Reverb output',
        performanceMode: activePerfMode,
        diagnostics: this.lastDiagnostics,
        error: err instanceof Error ? err.message : String(err),
      };
      this.emitJob(sender, fail);
      return fail;
    } finally {
      releaseGpuLock('ai-stems', gpuLockToken);
      this.activeTempDirs.delete(tempDir);
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export const aiStemsManager = new AiStemsManager();
