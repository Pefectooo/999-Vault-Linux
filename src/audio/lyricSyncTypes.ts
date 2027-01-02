/**
 * Shared pure TypeScript types, defaults, validation, and synchronous SHA-256 helper
 * for Wave 4 local offline AI Word-Sync (MMS-300M CTC forced alignment).
 *
 * Coordinate & Sign Contract:
 * - Sidecar cache stores timestamps in **1.0x source-track time** with **0ms global offset**.
 * - Negative `wordLeadMs` (default `-30`) highlights words **earlier** (`startMs + wordLeadMs`).
 * - Source-clock live views (`KaraokeViewer`, `LyricsPanel`) apply `globalOffsetMs + wordLeadMs + retimeDeltaMs`
 *   with NO `playbackRate` division.
 * - Wall-clock exports (`Clip Maker MP4`) subtract `clipStartSourceMs`, apply offsets, and divide by
 *   `playbackRate` **once**.
 */

export const LYRIC_SYNC_CACHE_VERSION = 1;
export const WORD_SYNC_ENGINE_VERSION = 1;
export const DEFAULT_WORD_SYNC_MODEL_ID = 'mms-300m-1130-forced-aligner';

export type LyricSyncMode = 'fast' | 'balanced' | 'precision';
export type LyricSyncDefaultMode = 'standard' | 'ai';
export type AlignmentEngineId = 'mms_300m' | 'whisper_v3_hybrid';
export type AlignmentStage =
  | 'ctc_mms'
  | 'whisper_ctc_refined'
  | 'ctc_refined'
  | 'ctc_expanded_retry'
  | 'ctc_core_only'
  | 'pass2_rescued'
  | 'whisper_dtw'
  | 'energy_syllable_fallback'
  | 'fallback_linear';
export const PIPELINE_VERSION_WAVE9 = 'wave9';
export type DspProfileName = 'raw_vocals' | 'full_mix' | 'unknown';
export type DeleteWordSyncCacheScope = 'hybrid' | 'mms' | 'all';
export interface DeleteWordSyncCacheResult {
  ok: boolean;
  deleted: string[];
  cancelledActiveJob?: boolean;
  error?: string;
}
export type HybridLanguagePref = 'en' | 'auto';
export type LyricAudioSource = 'vocals_dry' | 'vocals' | 'bandpass_mix';
export type AlignmentAudioSource = 'raw_vocals' | 'full_mix' | 'unknown';
export type AlignmentAudioDetail =
  | 'ai_stem_vocals'
  | 'external_vocals'
  | 'full_mix'
  | 'unknown';
export const LYRIC_SYNC_SCORING_VERSION = 'ctc-mean-v1';
export const RELIABLE_WORD_CONF_THRESHOLD = 0.35;
export type AlignedLineSource =
  | 'aligned'
  | 'aligned_whisper'
  | 'fallback_linear'
  | 'skipped_nonvocal';
export type AlignedLineWarning =
  | 'low_confidence'
  | 'compressed_words'
  | 'adlib_tail'
  | 'anchor_drift'
  | 'token_overflow';

export interface AlignmentStageCounts {
  ctcMms?: number;
  whisperCtcRefined?: number;
  whisperDtw?: number;
  fallbackLinear?: number;
}

// 'balanced' = Aligner Babysitter ON.
// 'raw'      = Unfiltered CTC chaos, straight from the tap (for A/B debugging).
export type TimingPacingMode = 'balanced' | 'raw';
// Official taxonomy of ways forced alignment can lose its fucking mind.
export type TimingAnomalyFlag =
  | 'compressed_word'
  | 'capped_word'
  | 'trimmed_line_end'
  | 'line_too_fast'
  | 'line_too_slow'
  | 'line_skewed_words'
  | 'line_uniform_fallback'
  | 'line_low_confidence';

export interface AlignedWord {
  text: string;
  startMs: number;
  endMs: number;
  confidence: number;
  isAdlib?: boolean;
  isPunctuation?: boolean;
  // EVERYTHING optional added here stays STRICTLY optional.
  // Legacy cache JSON files sitting on disk don't have these fields, and
  // we are NOT nuking anybody's multi-hour alignment cache just so TypeScript
  // feels emotionally validated.
  rawStartMs?: number;
  rawEndMs?: number;
  timingFlags?: TimingAnomalyFlag[];
  whisperProb?: number;
  alignmentStage?: AlignmentStage;
  tailExtendedMs?: number;
  onsetSnappedMs?: number;
  source?: string;
}

export type LineWarningFlag = 'stretched_line' | 'large_word_gap';

export interface AlignedLine {
  lineIndex: number;
  lrcStartMs: number;
  startMs: number;
  endMs: number;
  speechEndMs: number;
  confidence: number;
  source: AlignedLineSource;
  words: AlignedWord[];
  warning?: AlignedLineWarning;
  warningFlags?: LineWarningFlag[];
  rawStartMs?: number;
  rawEndMs?: number;
  timingFlags?: TimingAnomalyFlag[];
  repaired?: boolean;
  alignmentSource?: LyricAudioSource;
  alignmentStage?: AlignmentStage;
  repairReason?: string;
  dspRefined?: boolean;
  dspProfile?: DspProfileName;
  whisperProb?: number | null;
}

/**
 * Compact sidecar cache entry stored at:
 * `${XDG_CACHE_HOME:-$HOME/.cache}/999-vault/lyric-sync/<safeTrackId>-<lrcHash12>.json`
 * (or `.whisper_v3_hybrid.json` for the 2-stage hybrid engine).
 *
 * NOTE: `rmsDb[]` is NEVER persisted in this JSON structure.
 */
export interface LyricSyncCacheEntry {
  version: number;
  trackId: string;
  lrcHash: string;
  modelId: string;
  mode: LyricSyncMode;
  audioSource: LyricAudioSource;
  createdAt: number;
  durationMs: number;
  lines: AlignedLine[];
  avgConfidence: number;
  alignedLineCount: number;
  fallbackLineCount: number;
  skippedLineCount: number;
  /** Optional top-level provenance recorded on new alignments; legacy entries resolve to 'unknown'. */
  alignmentAudioSource?: AlignmentAudioSource;
  alignmentAudioDetail?: AlignmentAudioDetail;
  scoringVersion?: string;
  avgWordConfidence?: number;
  reliableWordRatio?: number;
  /** Optional dual-engine metadata; legacy entries without this resolve to 'mms_300m'. */
  alignmentEngine?: AlignmentEngineId;
  stageCounts?: AlignmentStageCounts;
  lrcFingerprint?: string;
  /** Optional Wave 9 quality & DSP audit metadata (strictly additive; legacy caches remain valid). */
  pipelineVersion?: string;
  dspProfile?: DspProfileName;
  compressedLinesCount?: number;
  crushedWordsCount?: number;
  edgeClampedCount?: number;
  pass2RescuedCount?: number;
  tailExtendedCount?: number;
  medianTailExtMs?: number;
  onsetSnappedCount?: number;
  medianOnsetSnapMs?: number;
  energyFallbackCount?: number;
  maxLineCps?: number;
}

export function isEntryWave9(entry: Pick<LyricSyncCacheEntry, 'pipelineVersion'> | null | undefined): boolean {
  return entry?.pipelineVersion === PIPELINE_VERSION_WAVE9;
}

export function isFallbackStage(stage: AlignmentStage | string | null | undefined): boolean {
  return stage === 'fallback_linear' || stage === 'energy_syllable_fallback';
}

export interface AiWordSyncSettings {
  defaultSyncMode: LyricSyncDefaultMode;
  alignmentMode: LyricSyncMode;
  timingPacingMode: TimingPacingMode;
  wordLeadMs: number;
  idleVramUnloadSec: 0 | 90 | 300;
  preCacheNextTrack: boolean;
  activeModelId: string;
  preferRawVocals: boolean;
  defaultAlignmentEngine: AlignmentEngineId;
  hybridLanguage: HybridLanguagePref;
}

export const DEFAULT_AI_WORD_SYNC_SETTINGS: AiWordSyncSettings = {
  defaultSyncMode: 'standard',
  alignmentMode: 'balanced',
  timingPacingMode: 'balanced',
  wordLeadMs: -30,
  idleVramUnloadSec: 90,
  preCacheNextTrack: false,
  activeModelId: DEFAULT_WORD_SYNC_MODEL_ID,
  preferRawVocals: true,
  defaultAlignmentEngine: 'mms_300m',
  hybridLanguage: 'en',
};

export interface WordSyncModelFileSpec {
  filename: string;
  sizeBytes: number;
  url: string;
  sha256?: string;
}

export interface WordSyncModelSpec {
  id: string;
  name: string;
  repoId: string;
  revision: string;
  license: string;
  description: string;
  recommended: boolean;
  totalBytes: number;
  files: WordSyncModelFileSpec[];
}

export interface WordSyncModelStatus {
  id: string;
  name: string;
  repoId: string;
  revision: string;
  license: string;
  description: string;
  recommended: boolean;
  totalBytes: number;
  downloaded: boolean;
  partialBytes: number;
  isActive: boolean;
}

export type WordSyncSetupStatus =
  | 'idle'
  | 'installing'
  | 'downloading'
  | 'self_testing'
  | 'ready'
  | 'error'
  | 'cancelled';

export interface WordSyncEnvironmentStatus {
  installed: boolean;
  ready: boolean;
  engineVersion: number;
  manifestVersion: number | null;
  selfTestOk: boolean;
  backend: 'rocm' | 'cuda' | 'cpu' | null;
  gpuActive: boolean;
  gpuName: string | null;
  runtimeLabel: string | null;
  pythonVersion: string | null;
  ffmpegFound: boolean;
  venvDir: string;
  modelsDir: string;
  cacheDir: string;
  activeModelId: string;
  activeModelReady: boolean;
  models: WordSyncModelStatus[];
  cacheTrackCount: number;
  cacheBytes: number;
  warmWorkerLoaded: boolean;
  gpuLockOwner: 'ai-stems' | 'word-sync' | 'video-export' | null;
  canFallbackToCpu: boolean;
  aiStemsVenvDetected: boolean;
  aiStemsPythonVersion: string | null;
  aiStemsTorchVersion: string | null;
  error: string | null;
}

export type WordSyncGpuLockOwner = 'ai-stems' | 'word-sync' | 'video-export';

export type TrackAlignmentStatus =
  | 'idle'
  | 'queued'
  | 'aligning'
  | 'cached'
  | 'ready'
  | 'error'
  | 'fallback';

export interface TrackAlignmentKeyParts {
  trackId: string;
  audioSource?: LyricAudioSource | 'auto';
  modelId: string;
  alignmentMode: LyricSyncMode;
  lrcHash: string;
}

export interface TrackAlignmentState {
  trackId: string;
  status: TrackAlignmentStatus;
  cacheKey: string | null;
  percent: number;
  stageLabel: string | null;
  error: string | null;
  reason: string | null;
  audioSource?: LyricAudioSource;
  modelId?: string;
  mode?: LyricSyncMode;
  waitingForGpuOwner?: WordSyncGpuLockOwner | null;
  fromCache?: boolean;
  updatedAt: number;
}

export type BatchAlignmentItemStatus =
  | 'pending'
  | 'queued'
  | 'aligning'
  | 'done'
  | 'cached'
  | 'skipped'
  | 'error'
  | 'cancelled';

export interface BatchAlignmentItem {
  trackId: string;
  title: string;
  status: BatchAlignmentItemStatus;
  percent: number;
  engineId?: AlignmentEngineId;
  stageLabel?: string;
  error?: string | null;
  audioSource?: LyricAudioSource;
}

export interface BatchAlignmentState {
  active: boolean;
  pausedForGpu: boolean;
  gpuOwner: WordSyncGpuLockOwner | null;
  label: string;
  engineId?: AlignmentEngineId;
  total: number;
  completed: number;
  updated?: number;
  skipped?: number;
  skippedCached: number;
  failed: number;
  currentTrackId: string | null;
  currentTrackTitle: string | null;
  items: BatchAlignmentItem[];
  startedAt: number | null;
  finishedAt: number | null;
}

export const EMPTY_BATCH_ALIGNMENT_STATE: BatchAlignmentState = {
  active: false,
  pausedForGpu: false,
  gpuOwner: null,
  label: '',
  total: 0,
  completed: 0,
  updated: 0,
  skipped: 0,
  skippedCached: 0,
  failed: 0,
  currentTrackId: null,
  currentTrackTitle: null,
  items: [],
  startedAt: null,
  finishedAt: null,
};

export interface WordSyncProgressEvent {
  kind: 'setup' | 'download' | 'align' | 'batch';
  status: WordSyncSetupStatus | 'queued' | 'aligning' | 'done';
  jobId?: string;
  trackId?: string;
  modelId?: string;
  mode?: LyricSyncMode;
  stageIndex?: number;
  stageTotal?: number;
  stageLabel?: string;
  percent: number;
  downloadedBytes?: number;
  totalBytes?: number;
  speedBps?: number;
  etaSec?: number | null;
  logLine?: string;
  error?: string | null;
  canFallbackToCpu?: boolean;
  windowIndex?: number;
  totalWindows?: number;
  windowLines?: AlignedLine[];
  cacheEntry?: LyricSyncCacheEntry;
  audioSource?: LyricAudioSource;
  gpuLockOwner?: WordSyncGpuLockOwner | null;
  batchState?: BatchAlignmentState;
}

export function sanitizeAiWordSyncSettings(raw: unknown): AiWordSyncSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AI_WORD_SYNC_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const defaultSyncMode: LyricSyncDefaultMode = obj.defaultSyncMode === 'ai' ? 'ai' : 'standard';
  const alignmentMode: LyricSyncMode =
    obj.alignmentMode === 'fast' || obj.alignmentMode === 'precision'
      ? obj.alignmentMode
      : 'balanced';
  const timingPacingMode: TimingPacingMode =
    obj.timingPacingMode === 'raw' ? 'raw' : 'balanced';
  const rawLead = typeof obj.wordLeadMs === 'number' && Number.isFinite(obj.wordLeadMs)
    ? Math.round(obj.wordLeadMs)
    : DEFAULT_AI_WORD_SYNC_SETTINGS.wordLeadMs;
  const wordLeadMs = Math.max(-500, Math.min(500, rawLead));
  const idleVramUnloadSec: 0 | 90 | 300 =
    obj.idleVramUnloadSec === 0 || obj.idleVramUnloadSec === 300
      ? obj.idleVramUnloadSec
      : 90;
  const preCacheNextTrack = Boolean(obj.preCacheNextTrack);
  const activeModelId =
    typeof obj.activeModelId === 'string' && /^[a-z0-9][a-z0-9._-]{1,64}$/i.test(obj.activeModelId.trim())
      ? obj.activeModelId.trim()
      : DEFAULT_WORD_SYNC_MODEL_ID;

  const preferRawVocals = obj.preferRawVocals !== false;
  const defaultAlignmentEngine: AlignmentEngineId =
    obj.defaultAlignmentEngine === 'whisper_v3_hybrid' ? 'whisper_v3_hybrid' : 'mms_300m';
  const hybridLanguage: HybridLanguagePref =
    obj.hybridLanguage === 'auto' ? 'auto' : 'en';

  return {
    defaultSyncMode,
    alignmentMode,
    timingPacingMode,
    wordLeadMs,
    idleVramUnloadSec,
    preCacheNextTrack,
    activeModelId,
    preferRawVocals,
    defaultAlignmentEngine,
    hybridLanguage,
  };
}

export function sanitizeSafeTrackId(trackId: string): string {
  const cleaned = String(trackId || 'track')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (cleaned || 'track').slice(0, 64);
}

// ---------------------------------------------------------------------------
// Compact synchronous pure-JS SHA-256 (works identically in Browser & Node)
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function utf8EncodeBytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  const out: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let c = input.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < input.length) {
      const c2 = input.charCodeAt(++i);
      const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return Uint8Array.from(out);
}

export function sha256HexSync(input: string): string {
  const bytes = utf8EncodeBytes(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  const hiBits = Math.floor(bitLen / 0x100000000);
  const loBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hiBits, false);
  view.setUint32(paddedLen - 4, loBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Stable 12-hex SHA-256 hash over expanded sorted parsed lyric lines' **base text** ONLY
 * (deliberately excluding timestamps/deltaMs so `Edit / Retime` nudges preserve AI cache,
 * while editing line text invalidates it).
 */
export function computeBaseLrcHash(lines: ReadonlyArray<{ text: string }>): string {
  const payload = lines.map((line, idx) => `${idx}\t${String(line.text ?? '').trim()}`).join('\n');
  return sha256HexSync(payload).slice(0, 12);
}

export function buildLyricSyncCacheFilename(
  trackId: string,
  lrcHash: string,
  engineId?: AlignmentEngineId | null
): string {
  const safeId = sanitizeSafeTrackId(trackId);
  const safeHash = String(lrcHash || '').replace(/[^a-f0-9]/gi, '').toLowerCase().slice(0, 12) || '000000000000';
  if (engineId === 'whisper_v3_hybrid') {
    return `${safeId}-${safeHash}.whisper_v3_hybrid.json`;
  }
  return `${safeId}-${safeHash}.json`;
}

export function buildAlignmentCacheKey(parts: TrackAlignmentKeyParts): string {
  const safeId = sanitizeSafeTrackId(parts.trackId);
  const src = parts.audioSource ?? 'auto';
  const model = String(parts.modelId || DEFAULT_WORD_SYNC_MODEL_ID).trim();
  const mode = parts.alignmentMode || 'balanced';
  const hash = String(parts.lrcHash || '').replace(/[^a-f0-9]/gi, '').toLowerCase().slice(0, 12) || 'none';
  return `${safeId}|${src}|${model}|${mode}|${hash}`;
}

export function formatWordSyncModelShortName(modelId?: string | null): string {
  if (!modelId) return 'MMS-300M';
  if (modelId.toLowerCase().includes('mms-300m')) return 'MMS-300M';
  if (modelId.toLowerCase().includes('whisper')) return 'Whisper v3 Hybrid';
  return modelId.length > 18 ? `${modelId.slice(0, 16)}…` : modelId;
}

export function isAlignedLineSource(source?: AlignedLineSource | null): boolean {
  return source === 'aligned' || source === 'aligned_whisper';
}

export function resolveAlignmentEngine(
  entry?: Pick<LyricSyncCacheEntry, 'alignmentEngine' | 'modelId'> | null
): AlignmentEngineId {
  if (entry?.alignmentEngine === 'whisper_v3_hybrid') return 'whisper_v3_hybrid';
  if (entry?.alignmentEngine === 'mms_300m') return 'mms_300m';
  if (entry?.modelId && entry.modelId.toLowerCase().includes('whisper')) {
    return 'whisper_v3_hybrid';
  }
  return 'mms_300m';
}

export function formatAlignmentEngineLabel(engineId?: AlignmentEngineId | null): string {
  return engineId === 'whisper_v3_hybrid' ? 'Whisper v3 Hybrid' : 'MMS-300M';
}

export function formatAlignmentEngineShortTag(engineId?: AlignmentEngineId | null): 'MMS' | 'HYB' {
  return engineId === 'whisper_v3_hybrid' ? 'HYB' : 'MMS';
}

export interface HybridEngineCapability {
  engineId: 'whisper_v3_hybrid';
  available: boolean;
  packagesReady: boolean;
  missingPackages: string[];
  modules: Record<string, boolean>;
  whisperModel: string;
  whisperModelCached: boolean;
  whisperApproxBytes: number;
  wav2vec2Model: string;
  wav2vec2ModelCached: boolean;
  wav2vec2ApproxBytes: number;
  modelsReady: boolean;
  ready: boolean;
  rocmSafeInstallCommand: string;
}

export interface EngineAvailabilityReport {
  checkedAt: number;
  mms_300m: {
    engineId: 'mms_300m';
    available: boolean;
    ready: boolean;
  };
  whisper_v3_hybrid: HybridEngineCapability;
  error?: string;
}

export interface TrackEngineEntriesResult {
  trackId: string;
  activeEngine: AlignmentEngineId;
  hasBoth: boolean;
  entries: {
    mms_300m?: LyricSyncCacheEntry;
    whisper_v3_hybrid?: LyricSyncCacheEntry;
  };
  provenanceByEngine: {
    mms_300m: AlignmentAudioSource | 'none';
    whisper_v3_hybrid: AlignmentAudioSource | 'none';
  };
  canUpgradeByEngine: {
    mms_300m: boolean;
    whisper_v3_hybrid: boolean;
  };
  hasRawVocalStem: boolean;
}

export function mapLyricAudioSourceToProvenance(
  src?: LyricAudioSource | null
): {
  alignmentAudioSource: AlignmentAudioSource;
  alignmentAudioDetail: AlignmentAudioDetail;
} {
  if (src === 'vocals_dry' || src === 'vocals') {
    return { alignmentAudioSource: 'raw_vocals', alignmentAudioDetail: 'ai_stem_vocals' };
  }
  if (src === 'bandpass_mix') {
    return { alignmentAudioSource: 'full_mix', alignmentAudioDetail: 'full_mix' };
  }
  return { alignmentAudioSource: 'unknown', alignmentAudioDetail: 'unknown' };
}

/**
 * Honest legacy-safe provenance resolver.
 * Never assumes or relabels an unrecorded legacy cache entry as raw_vocals or full_mix.
 */
export function resolveAlignmentAudioSource(
  entry?: Pick<LyricSyncCacheEntry, 'alignmentAudioSource' | 'audioSource'> | null
): AlignmentAudioSource {
  if (!entry) return 'unknown';
  if (
    entry.alignmentAudioSource === 'raw_vocals' ||
    entry.alignmentAudioSource === 'full_mix' ||
    entry.alignmentAudioSource === 'unknown'
  ) {
    return entry.alignmentAudioSource;
  }
  return mapLyricAudioSourceToProvenance(entry.audioSource).alignmentAudioSource;
}

export function formatAlignmentSourceLabel(src?: AlignmentAudioSource | null): string {
  if (src === 'raw_vocals') return 'Raw Vocals';
  if (src === 'full_mix') return 'Full Mix';
  return 'Unknown (legacy cache)';
}

export function formatAlignmentSourceShortTag(src?: AlignmentAudioSource | null): 'RAW' | 'Mix' | '?' {
  if (src === 'raw_vocals') return 'RAW';
  if (src === 'full_mix') return 'Mix';
  return '?';
}

export interface AlignmentDiagnosticsStats {
  alignedLineCount: number;
  fallbackLineCount: number;
  skippedLineCount: number;
  avgConfidence: number;
  avgWordConfidence: number;
  reliableWordRatio: number;
  stageCounts: AlignmentStageCounts;
}

/**
 * Computes honest diagnostic confidence statistics without altering raw CTC probabilities.
 * Excludes `isPunctuation` and `isAdlib` tokens so trailing `(Oh)` breaths never skew reliability.
 */
export function computeAlignmentDiagnostics(
  lines: ReadonlyArray<Pick<AlignedLine, 'source' | 'confidence' | 'words' | 'alignmentStage'>>
): AlignmentDiagnosticsStats {
  const alignedLines = lines.filter((l) => isAlignedLineSource(l.source));
  const fallbackLineCount = lines.filter((l) => l.source === 'fallback_linear').length;
  const skippedLineCount = lines.filter((l) => l.source === 'skipped_nonvocal').length;

  const avgConfidence =
    alignedLines.length > 0
      ? Math.round(
          (alignedLines.reduce((acc, l) => acc + (Number.isFinite(l.confidence) ? l.confidence : 0), 0) /
            alignedLines.length) *
            1000
        ) / 1000
      : 0;

  let wordCount = 0;
  let wordConfSum = 0;
  let reliableCount = 0;
  let ctcMms = 0;
  let whisperCtcRefined = 0;
  let whisperDtw = 0;
  let fallbackLinear = 0;

  for (const ln of lines) {
    if (ln.source === 'fallback_linear' || ln.alignmentStage === 'energy_syllable_fallback' || ln.alignmentStage === 'fallback_linear') {
      fallbackLinear += 1;
    } else if (
      ln.alignmentStage === 'whisper_ctc_refined' ||
      ln.alignmentStage === 'ctc_refined' ||
      ln.alignmentStage === 'ctc_expanded_retry' ||
      ln.alignmentStage === 'ctc_core_only' ||
      ln.alignmentStage === 'pass2_rescued'
    ) {
      whisperCtcRefined += 1;
    } else if (ln.alignmentStage === 'whisper_dtw' || ln.source === 'aligned_whisper') {
      whisperDtw += 1;
    } else if (ln.source === 'aligned') {
      ctcMms += 1;
    }
  }

  for (const ln of alignedLines) {
    for (const w of ln.words ?? []) {
      if (w.isPunctuation || w.isAdlib) continue;
      const c = Number.isFinite(w.confidence) ? Math.max(0, Math.min(1, w.confidence)) : 0;
      wordCount += 1;
      wordConfSum += c;
      if (c >= RELIABLE_WORD_CONF_THRESHOLD) {
        reliableCount += 1;
      }
    }
  }

  return {
    alignedLineCount: alignedLines.length,
    fallbackLineCount,
    skippedLineCount,
    avgConfidence,
    avgWordConfidence: wordCount > 0 ? Math.round((wordConfSum / wordCount) * 1000) / 1000 : 0,
    reliableWordRatio: wordCount > 0 ? Math.round((reliableCount / wordCount) * 1000) / 1000 : 0,
    stageCounts: {
      ctcMms,
      whisperCtcRefined,
      whisperDtw,
      fallbackLinear,
    },
  };
}

export interface TrackProvenanceInfo {
  trackId: string;
  cachedSource: AlignmentAudioSource | 'none';
  hasRawVocalStem: boolean;
  hasDryVocalStem: boolean;
  canUpgradeToRawVocals: boolean;
}

export interface EngineProvenanceBreakdown {
  totalCached: number;
  rawVocalsCount: number;
  fullMixCount: number;
  unknownCount: number;
  wave9UpToDateCount: number;
  wave9OutdatedCount: number;
  outdatedWave9Ids: string[];
  upgradeableFullMixIds: string[];
  upgradeableUnknownIds: string[];
}

export interface WordSyncProvenanceSummary {
  totalCached: number;
  rawVocalsCount: number;
  fullMixCount: number;
  unknownCount: number;
  upgradeableFullMixIds: string[];
  upgradeableUnknownIds: string[];
  wave9UpToDateCount?: number;
  wave9OutdatedCount?: number;
  outdatedWave9Ids?: string[];
  perEngine?: {
    mms_300m: EngineProvenanceBreakdown;
    whisper_v3_hybrid: EngineProvenanceBreakdown;
  };
  byTrack: Record<string, TrackProvenanceInfo>;
}

export function formatAudioSourceShortName(src?: LyricAudioSource | null): string {
  if (src === 'vocals_dry') return 'vocals_dry';
  if (src === 'vocals') return 'vocals';
  if (src === 'bandpass_mix') return 'mix';
  return 'unknown';
}

export function formatAlignmentModeLabel(mode?: LyricSyncMode | null): string {
  if (mode === 'fast') return 'Fast';
  if (mode === 'precision') return 'Precision';
  return 'Balanced';
}

export function formatGpuOwnerLabel(owner?: WordSyncGpuLockOwner | null): string {
  if (owner === 'ai-stems') return 'AI Stems';
  if (owner === 'video-export') return 'MP4 Export';
  if (owner === 'word-sync') return 'AI Word-Sync';
  return 'GPU task';
}

export interface KaraokeSyncDisplayInput {
  trackId: string | null;
  effectiveSyncMode: LyricSyncDefaultMode;
  hasLyrics: boolean;
  hasSyncedLyrics: boolean;
  hasNativeWordSync: boolean;
  engineReady: boolean;
  aiActive: boolean;
  aiFromCache: boolean;
  cacheEntry?: (Pick<
    LyricSyncCacheEntry,
    | 'modelId'
    | 'mode'
    | 'audioSource'
    | 'avgConfidence'
  > &
    Partial<
      Pick<
        LyricSyncCacheEntry,
        | 'alignmentAudioSource'
        | 'avgWordConfidence'
        | 'reliableWordRatio'
        | 'fallbackLineCount'
        | 'alignmentEngine'
        | 'stageCounts'
        | 'pipelineVersion'
      >
    >) | null;
  trackState?: TrackAlignmentState | null;
  batchItem?: BatchAlignmentItem | null;
  batchPausedForGpu?: boolean;
  batchGpuOwner?: WordSyncGpuLockOwner | null;
}

export interface KaraokeSyncDisplayStatus {
  headerLabel: string;
  headerDetail: string | null;
  pillLabel: string;
  pillTone: 'active' | 'working' | 'queued' | 'fallback' | 'off';
  sourceBadge: 'RAW' | 'Mix' | '?' | null;
  sourceTone: 'raw' | 'mix' | 'unknown' | null;
  engineBadge: 'MMS' | 'HYB' | null;
  tooltip: string;
  showRetry: boolean;
  isSpinning: boolean;
}

/**
 * Pure, leak-proof status resolver for Fullscreen Karaoke top-left header badge
 * and live AI Word-Sync status pill. Strictly validates `trackState.trackId === trackId`
 * so switching tracks mid-alignment never leaks the previous track's badge.
 */
export function resolveKaraokeSyncDisplayStatus(
  input: KaraokeSyncDisplayInput
): KaraokeSyncDisplayStatus {
  const {
    trackId,
    effectiveSyncMode,
    hasLyrics,
    hasSyncedLyrics,
    hasNativeWordSync,
    engineReady,
    aiActive,
    aiFromCache,
    cacheEntry,
    batchPausedForGpu,
    batchGpuOwner,
  } = input;

  // Guard against cross-track status leakage
  const trackState =
    input.trackState && trackId && input.trackState.trackId === trackId ? input.trackState : null;
  const batchItem =
    input.batchItem && trackId && input.batchItem.trackId === trackId ? input.batchItem : null;

  const fallbackHeaderLabel = hasNativeWordSync
    ? 'Native Word-Sync'
    : hasSyncedLyrics
      ? 'Standard LRC'
      : hasLyrics
        ? 'Lyrics Ready'
        : 'No Lyrics';

  if (effectiveSyncMode !== 'ai') {
    return {
      headerLabel: fallbackHeaderLabel,
      headerDetail: hasNativeWordSync
        ? 'Native <mm:ss.xx> timestamps'
        : hasSyncedLyrics
          ? 'Syllable-Paced Clock'
          : null,
      pillLabel: 'Off (Standard LRC)',
      pillTone: 'off',
      sourceBadge: null,
      sourceTone: null,
      engineBadge: null,
      tooltip: 'Standard LRC timing active. Switch to AI Word for local CTC word alignment.',
      showRetry: false,
      isSpinning: false,
    };
  }

  if (aiActive) {
    const engineId = resolveAlignmentEngine(cacheEntry);
    const engineBadge = formatAlignmentEngineShortTag(engineId);
    const engineLabel = formatAlignmentEngineLabel(engineId);
    const modelShort = formatWordSyncModelShortName(cacheEntry?.modelId ?? trackState?.modelId);
    const modeLabel = formatAlignmentModeLabel(cacheEntry?.mode ?? trackState?.mode);
    const provSource: AlignmentAudioSource = cacheEntry
      ? resolveAlignmentAudioSource(cacheEntry)
      : trackState?.audioSource
        ? mapLyricAudioSourceToProvenance(trackState.audioSource).alignmentAudioSource
        : 'unknown';
    const sourceBadge = formatAlignmentSourceShortTag(provSource);
    const sourceLabel = formatAlignmentSourceLabel(provSource);
    const sourceTone: 'raw' | 'mix' | 'unknown' =
      provSource === 'raw_vocals' ? 'raw' : provSource === 'full_mix' ? 'mix' : 'unknown';
    const detail =
      engineId === 'whisper_v3_hybrid'
        ? `${engineLabel} · ${cacheEntry?.pipelineVersion === PIPELINE_VERSION_WAVE9 ? 'Wave 9' : 'Pre-W9'} · ${sourceLabel}`
        : `${engineLabel} • ${modeLabel} • ${sourceLabel}`;
    const isCached = aiFromCache || trackState?.status === 'cached';
    const isStillStreaming = trackState?.status === 'aligning';
    const confParts: string[] = [];
    if (cacheEntry && Number.isFinite(cacheEntry.avgConfidence) && cacheEntry.avgConfidence > 0) {
      confParts.push(`Avg prob: ${Math.round(cacheEntry.avgConfidence * 100)}%`);
    }
    if (
      cacheEntry &&
      typeof cacheEntry.reliableWordRatio === 'number' &&
      Number.isFinite(cacheEntry.reliableWordRatio)
    ) {
      confParts.push(`Reliable words (≥35%): ${Math.round(cacheEntry.reliableWordRatio * 100)}%`);
    }
    if (
      cacheEntry &&
      typeof cacheEntry.fallbackLineCount === 'number' &&
      Number.isFinite(cacheEntry.fallbackLineCount)
    ) {
      confParts.push(`Fallback lines: ${cacheEntry.fallbackLineCount}`);
    }
    if (engineId === 'whisper_v3_hybrid' && cacheEntry?.stageCounts) {
      const sc = cacheEntry.stageCounts;
      confParts.push(
        `Stages: ${sc.whisperCtcRefined ?? 0} CTC / ${sc.whisperDtw ?? 0} Whisper / ${sc.fallbackLinear ?? 0} fallback`
      );
    }
    const diagLine =
      confParts.length > 0
        ? `\n${confParts.join(' · ')}\n(Native probability is raw acoustic probability, not human sync %.)`
        : '';

    return {
      headerLabel: 'AI Word-Sync',
      headerDetail: detail,
      pillLabel: isStillStreaming
        ? `Aligning… ${Math.max(1, Math.min(99, Math.round(trackState?.percent ?? 0)))}%`
        : `AI · ${engineBadge} · ${sourceBadge}`,
      pillTone: isStillStreaming ? 'working' : 'active',
      sourceBadge,
      sourceTone,
      engineBadge,
      tooltip: isStillStreaming
        ? `AI Word-Sync active (streaming remaining windows) — ${detail}`
        : `AI Word-Sync (${isCached ? 'Cached' : 'Live'}) — ${engineLabel} (${modelShort}) · Source: ${sourceLabel} • ${modeLabel}${diagLine}`,
      showRetry: false,
      isSpinning: isStillStreaming,
    };
  }

  if (trackState?.status === 'aligning' || batchItem?.status === 'aligning') {
    const pct = Math.round(trackState?.percent ?? batchItem?.percent ?? 0);
    return {
      headerLabel: fallbackHeaderLabel,
      headerDetail: trackState?.stageLabel || 'Aligning words…',
      pillLabel: pct > 0 ? `Aligning… ${Math.min(99, pct)}%` : 'Aligning…',
      pillTone: 'working',
      sourceBadge: null,
      sourceTone: null,
      engineBadge: null,
      tooltip: trackState?.stageLabel || 'Running local AI forced word alignment…',
      showRetry: false,
      isSpinning: true,
    };
  }

  if (
    trackState?.status === 'queued' ||
    batchItem?.status === 'queued' ||
    batchItem?.status === 'pending'
  ) {
    const gpuOwner = trackState?.waitingForGpuOwner ?? (batchPausedForGpu ? batchGpuOwner : null);
    const waitingGpu = Boolean(gpuOwner || batchPausedForGpu);
    return {
      headerLabel: fallbackHeaderLabel,
      headerDetail: waitingGpu
        ? `Waiting for ${formatGpuOwnerLabel(gpuOwner)} to release GPU`
        : 'Queued in AI Word-Sync batch',
      pillLabel: waitingGpu ? 'Queued (Waiting for GPU)' : 'Queued',
      pillTone: 'queued',
      sourceBadge: null,
      sourceTone: null,
      engineBadge: null,
      tooltip: waitingGpu
        ? `Queued — will start automatically once ${formatGpuOwnerLabel(gpuOwner)} finishes.`
        : 'Queued for local AI Word-Sync alignment.',
      showRetry: false,
      isSpinning: false,
    };
  }

  if (trackState?.status === 'error') {
    const errReason = trackState.error || 'AI alignment failed.';
    return {
      headerLabel: fallbackHeaderLabel,
      headerDetail: 'Fallback: Standard LRC',
      pillLabel: 'Fallback: Standard LRC',
      pillTone: 'fallback',
      sourceBadge: null,
      sourceTone: null,
      engineBadge: null,
      tooltip: `AI Word-Sync failed: ${errReason} Click Retry to try again.`,
      showRetry: hasSyncedLyrics && engineReady,
      isSpinning: false,
    };
  }

  if (trackState?.status === 'fallback' || !hasSyncedLyrics || !engineReady) {
    const reason =
      trackState?.reason ||
      (!engineReady
        ? 'AI Word-Sync engine/model is not installed yet.'
        : !hasSyncedLyrics
          ? 'Track needs line-synced .LRC lyrics for AI alignment.'
          : 'Using Standard LRC fallback.');
    return {
      headerLabel: fallbackHeaderLabel,
      headerDetail: 'Fallback: Standard LRC',
      pillLabel: 'Fallback: Standard LRC',
      pillTone: 'fallback',
      sourceBadge: null,
      sourceTone: null,
      engineBadge: null,
      tooltip: reason,
      showRetry: hasSyncedLyrics && engineReady,
      isSpinning: false,
    };
  }

  return {
    headerLabel: fallbackHeaderLabel,
    headerDetail: 'Starting AI Word-Sync…',
    pillLabel: 'Aligning…',
    pillTone: 'working',
    sourceBadge: null,
    sourceTone: null,
    engineBadge: null,
    tooltip: 'Preparing local AI Word-Sync alignment…',
    showRetry: false,
    isSpinning: true,
  };
}
