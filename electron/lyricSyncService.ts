import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  buildVocabSetFromJson,
  prepareLineForAlignment,
  type PreparedAlignmentLine,
} from '../src/audio/lyricAlignNormalize.js';
import {
  mergeAlignedWindowsSingleOwner,
  postprocessAlignedWindow,
  type BaseLyricLineInput,
  type RawWindowPayload,
} from '../src/audio/lyricSyncPostprocess.js';
import {
  buildAlignmentCacheKey,
  buildLyricSyncCacheFilename,
  computeAlignmentDiagnostics,
  computeBaseLrcHash,
  EMPTY_BATCH_ALIGNMENT_STATE,
  LYRIC_SYNC_CACHE_VERSION,
  LYRIC_SYNC_SCORING_VERSION,
  mapLyricAudioSourceToProvenance,
  resolveAlignmentAudioSource,
  resolveAlignmentEngine,
  sanitizeSafeTrackId,
  PIPELINE_VERSION_WAVE9,
  type AlignedLine,
  type AlignmentAudioSource,
  type AlignmentEngineId,
  type BatchAlignmentItem,
  type BatchAlignmentState,
  type DeleteWordSyncCacheResult,
  type DeleteWordSyncCacheScope,
  type DspProfileName,
  type EngineAvailabilityReport,
  type HybridLanguagePref,
  type LyricAudioSource,
  type LyricSyncCacheEntry,
  type LyricSyncMode,
  type TrackEngineEntriesResult,
  type TrackProvenanceInfo,
  type WordSyncProgressEvent,
  type WordSyncProvenanceSummary,
} from '../src/audio/lyricSyncTypes.js';
import { computeLrcFingerprint } from '../src/audio/lyricSyncCompare.js';
import { parseLrc } from '../src/utils/lrcParser.js';
import { aiStemsManager } from './aiStems.js';
import {
  getGpuLockOwner,
  isGpuBusy,
  releaseGpuLock,
  subscribeGpuLockChange,
  tryAcquireGpuLock,
} from './gpuLock.js';
import {
  assertContainedInRoot,
  getModelSpecById,
  getWordSyncPaths,
  lyricSyncInstaller,
  resolveWordAlignerScriptPath,
  type WordSyncPaths,
} from './lyricSyncInstaller.js';
import { readJsonStore, readLyricsFile } from './storage.js';
import type { AudioTrack } from './types.js';

export interface AlignTrackRequest {
  trackId: string;
  engineId?: AlignmentEngineId;
  language?: HybridLanguagePref;
  mode?: LyricSyncMode;
  priorityMs?: number;
  force?: boolean;
  forceRegenerate?: boolean;
  isPreCache?: boolean;
  idleVramUnloadSec?: 0 | 90 | 300;
  preferRawVocals?: boolean;
  audioSourcePreference?: 'auto' | 'full_mix';
  allowDowngradeToFullMix?: boolean;
  onProgress?: (ev: WordSyncProgressEvent) => void;
  /** Internal flag used by batch runner to keep warm worker alive between tracks. */
  _suppressIdleUnload?: boolean;
}

export interface AlignTrackResult {
  ok: boolean;
  cancelled?: boolean;
  yielded?: boolean;
  fromCache?: boolean;
  downgradeBlocked?: boolean;
  canUpgradeToDryVocals?: boolean;
  canUpgradeToRawVocals?: boolean;
  entry?: LyricSyncCacheEntry;
  error?: string;
}

export interface ResolvedTrackInput {
  track: AudioTrack;
  rawLrc: string;
  audioPath: string;
  audioSource: LyricAudioSource;
  vocabJson?: Record<string, number> | null;
}

export interface BatchAlignRequest {
  trackIds: string[];
  engineId?: AlignmentEngineId;
  language?: HybridLanguagePref;
  mode?: LyricSyncMode;
  force?: boolean;
  idleVramUnloadSec?: 0 | 90 | 300;
  preferRawVocals?: boolean;
  allowDowngradeToFullMix?: boolean;
  label?: string;
  onProgress?: (ev: WordSyncProgressEvent) => void;
}

export interface BatchAlignEnqueueResult {
  ok: boolean;
  enqueued: number;
  batchState: BatchAlignmentState;
  error?: string;
}

interface WorkerMessage {
  type: 'ready' | 'window_done' | 'done' | 'cancelled' | 'error' | 'shutdown_ok';
  requestId?: string;
  windowIndex?: number;
  totalWindows?: number;
  progress?: number;
  durationMs?: number;
  rmsStartMs?: number;
  rmsHopMs?: number;
  rmsDb?: number[];
  lines?: RawWindowPayload['lines'];
  error?: string;
  device?: string;
  backend?: string;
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

// Kill orphan Python workers cleanly on cancel/quit. Nothing screams
// "quality desktop app" like a zombie alignment process roasting the GPU
// in the background twenty minutes after the user closed the window.
function killProcessGroup(child: ChildProcess | null, graceMs = 1500): void {
  if (!child || !child.pid) return;
  const pid = child.pid;
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  const timer = setTimeout(() => {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        if (!child.killed) child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  }, graceMs);
  timer.unref?.();
  child.once('close', () => clearTimeout(timer));
}

function hasNiceBinary(): boolean {
  return fs.existsSync('/usr/bin/nice') || fs.existsSync('/bin/nice');
}

export async function writeCacheEntryAtomic(
  cacheDir: string,
  entry: LyricSyncCacheEntry
): Promise<string> {
  if (!Array.isArray(entry.lines) || entry.lines.length === 0) {
    throw new Error('Refused to write empty AI Word-Sync cache entry.');
  }
  await fsp.mkdir(cacheDir, { recursive: true });
  const engineId = resolveAlignmentEngine(entry);
  const filename = buildLyricSyncCacheFilename(entry.trackId, entry.lrcHash, engineId);
  const destPath = path.join(cacheDir, filename);
  const prevPath = path.join(cacheDir, `${filename.replace(/\.json$/i, '')}.prev.json`);
  await assertContainedInRoot(destPath, cacheDir);
  await assertContainedInRoot(prevPath, cacheDir);

  const prov = mapLyricAudioSourceToProvenance(entry.audioSource);
  // Defensive strip: NEVER persist rmsDb anywhere in cached JSON!
  const compact: LyricSyncCacheEntry = {
    version: LYRIC_SYNC_CACHE_VERSION,
    trackId: entry.trackId,
    lrcHash: entry.lrcHash,
    modelId: entry.modelId,
    mode: entry.mode,
    audioSource: entry.audioSource,
    createdAt: entry.createdAt,
    durationMs: entry.durationMs,
    lines: entry.lines,
    avgConfidence: entry.avgConfidence,
    alignedLineCount: entry.alignedLineCount,
    fallbackLineCount: entry.fallbackLineCount,
    skippedLineCount: entry.skippedLineCount,
    alignmentAudioSource: entry.alignmentAudioSource ?? prov.alignmentAudioSource,
    alignmentAudioDetail: entry.alignmentAudioDetail ?? prov.alignmentAudioDetail,
    scoringVersion: entry.scoringVersion ?? LYRIC_SYNC_SCORING_VERSION,
    alignmentEngine: engineId,
    ...(entry.stageCounts ? { stageCounts: entry.stageCounts } : {}),
    ...(entry.lrcFingerprint ? { lrcFingerprint: entry.lrcFingerprint } : {}),
    ...(typeof entry.avgWordConfidence === 'number'
      ? { avgWordConfidence: entry.avgWordConfidence }
      : {}),
    ...(typeof entry.reliableWordRatio === 'number'
      ? { reliableWordRatio: entry.reliableWordRatio }
      : {}),
    ...(entry.pipelineVersion ? { pipelineVersion: entry.pipelineVersion } : {}),
    ...(entry.dspProfile ? { dspProfile: entry.dspProfile } : {}),
    ...(typeof entry.compressedLinesCount === 'number' ? { compressedLinesCount: entry.compressedLinesCount } : {}),
    ...(typeof entry.crushedWordsCount === 'number' ? { crushedWordsCount: entry.crushedWordsCount } : {}),
    ...(typeof entry.edgeClampedCount === 'number' ? { edgeClampedCount: entry.edgeClampedCount } : {}),
    ...(typeof entry.pass2RescuedCount === 'number' ? { pass2RescuedCount: entry.pass2RescuedCount } : {}),
    ...(typeof entry.tailExtendedCount === 'number' ? { tailExtendedCount: entry.tailExtendedCount } : {}),
    ...(typeof entry.medianTailExtMs === 'number' ? { medianTailExtMs: entry.medianTailExtMs } : {}),
    ...(typeof entry.onsetSnappedCount === 'number' ? { onsetSnappedCount: entry.onsetSnappedCount } : {}),
    ...(typeof entry.medianOnsetSnapMs === 'number' ? { medianOnsetSnapMs: entry.medianOnsetSnapMs } : {}),
    ...(typeof entry.energyFallbackCount === 'number' ? { energyFallbackCount: entry.energyFallbackCount } : {}),
    ...(typeof entry.maxLineCps === 'number' ? { maxLineCps: entry.maxLineCps } : {}),
  };

  const serialized = JSON.stringify(compact);
  const nonce = crypto.randomBytes(4).toString('hex');
  const tmpPath = path.join(cacheDir, `.${filename}.tmp.${process.pid}.${Date.now()}.${nonce}`);
  await assertContainedInRoot(tmpPath, cacheDir);
  const fh = await fsp.open(tmpPath, 'w');
  try {
    await fh.writeFile(serialized, 'utf8');
    await fh.sync();
  } catch (err) {
    await fh.close().catch(() => {});
    await fsp.unlink(tmpPath).catch(() => {});
    throw err;
  }
  await fh.close();

  // Validate written temp JSON & non-empty lines BEFORE touching existing cache file
  try {
    const checkRaw = await fsp.readFile(tmpPath, 'utf8');
    const checkParsed = JSON.parse(checkRaw) as Partial<LyricSyncCacheEntry>;
    if (!checkParsed || !Array.isArray(checkParsed.lines) || checkParsed.lines.length === 0) {
      throw new Error('Atomic cache validation failed: empty lines.');
    }
  } catch (err) {
    await fsp.unlink(tmpPath).catch(() => {});
    throw err;
  }

  // Keep at most ONE bounded rollback copy (`.prev.json`) when replacing an existing cache file.
  try {
    await fsp.access(destPath, fs.constants.F_OK);
    const prevTmp = path.join(cacheDir, `.${filename}.prev.tmp.${process.pid}.${Date.now()}`);
    await fsp.copyFile(destPath, prevTmp);
    await fsp.rename(prevTmp, prevPath);
  } catch {
    // No previous file existed — nothing to back up.
  }

  await fsp.rename(tmpPath, destPath);
  return destPath;
}

// Backwards-compatibility pact: older cache files lack `rawStartMs`,
// `rawEndMs`, `confidence`, and `alignmentEngine`. Do NOT wipe the cache folder just to
// satisfy a shiny new schema unless you personally fancy sitting in a
// chair for four hours re-aligning 2,000 tracks.
export async function readCacheEntry(
  cacheDir: string,
  trackId: string,
  lrcHash: string,
  engineId: AlignmentEngineId = 'mms_300m'
): Promise<LyricSyncCacheEntry | null> {
  try {
    const filename = buildLyricSyncCacheFilename(trackId, lrcHash, engineId);
    const destPath = path.join(cacheDir, filename);
    await assertContainedInRoot(destPath, cacheDir);
    const raw = await fsp.readFile(destPath, 'utf8');
    const parsed = JSON.parse(raw) as LyricSyncCacheEntry;
    if (
      !parsed ||
      parsed.version !== LYRIC_SYNC_CACHE_VERSION ||
      parsed.lrcHash !== lrcHash ||
      !Array.isArray(parsed.lines)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface ActiveFlight {
  key: string;
  requestId: string;
  trackId: string;
  promise: Promise<AlignTrackResult>;
  progressListeners: Set<(ev: WordSyncProgressEvent) => void>;
  cancel: () => void;
}

function cloneBatchState(state: BatchAlignmentState): BatchAlignmentState {
  return {
    ...state,
    items: state.items.map((item) => ({ ...item })),
  };
}

export class LyricSyncService {
  private worker: ChildProcess | null = null;
  private workerKey: string | null = null;
  private workerReady = false;
  private stdoutBuf = '';
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private activeRequestId: string | null = null;
  private activeListener: ((msg: WorkerMessage) => void) | null = null;
  private activeFlight: ActiveFlight | null = null;
  private pendingGpuWaitCancel: (() => void) | null = null;
  private lastEmitAt = 0;

  // Sequential batch queue controller state
  private batchState: BatchAlignmentState = cloneBatchState(EMPTY_BATCH_ALIGNMENT_STATE);
  private batchRunning = false;
  private batchCancelRequested = false;
  private batchGpuWaitCancel: (() => void) | null = null;
  private batchMode: LyricSyncMode = 'balanced';
  private batchForce = false;
  private batchIdleSec: 0 | 90 | 300 = 90;
  private batchEngineId: AlignmentEngineId | undefined = undefined;
  private batchLanguage: HybridLanguagePref | undefined = undefined;
  private batchPreferRawVocals: boolean | undefined = undefined;
  private batchAllowDowngradeToFullMix: boolean | undefined = undefined;
  private batchProgressListeners = new Set<(ev: WordSyncProgressEvent) => void>();
  private batchPathsOverride?: WordSyncPaths;
  private batchResolveOverride?: (trackId: string) => Promise<ResolvedTrackInput | null>;
  private batchRunnerPromise: Promise<void> | null = null;

  private customSpawner:
    | ((args: string[], env: NodeJS.ProcessEnv) => ChildProcess)
    | null = null;

  /** Test-only spawner hook for stub JSONL worker tests. */
  public setCustomSpawnerForTests(
    fn: ((args: string[], env: NodeJS.ProcessEnv) => ChildProcess) | null
  ): void {
    this.customSpawner = fn;
  }

  public isWarmWorkerLoaded(): boolean {
    return Boolean(this.worker && this.worker.exitCode === null && !this.worker.killed);
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleUnload(idleSec: 0 | 90 | 300): void {
    this.clearIdleTimer();
    if (idleSec === 0) {
      this.unloadWorker();
      return;
    }
    this.idleTimer = setTimeout(() => {
      this.unloadWorker();
    }, idleSec * 1000);
    this.idleTimer.unref?.();
  }

  public unloadWorker(): boolean {
    this.clearIdleTimer();
    const proc = this.worker;
    if (!proc) return false;
    this.worker = null;
    this.workerKey = null;
    this.workerReady = false;
    this.stdoutBuf = '';
    try {
      proc.stdin?.write('{"cmd":"unload"}\n');
      proc.stdin?.end();
    } catch {
      // ignore
    }
    killProcessGroup(proc, 1200);
    return true;
  }

  public cancelAlign(): boolean {
    let didCancel = false;
    if (this.pendingGpuWaitCancel) {
      const cancelWait = this.pendingGpuWaitCancel;
      this.pendingGpuWaitCancel = null;
      cancelWait();
      didCancel = true;
    }
    const reqId = this.activeRequestId;
    if (reqId) {
      didCancel = true;
      this.activeRequestId = null;
      if (this.worker && this.worker.stdin && !this.worker.stdin.destroyed) {
        try {
          this.worker.stdin.write(JSON.stringify({ cmd: 'cancel', requestId: reqId }) + '\n');
        } catch {
          // ignore
        }
      }
      const listener = this.activeListener;
      this.activeListener = null;
      listener?.({ type: 'cancelled', requestId: reqId });
    }
    return didCancel;
  }

  public shutdownAll(): void {
    this.cancelBatchAlignment();
    this.cancelAlign();
    this.unloadWorker();
    lyricSyncInstaller.cancelActiveJob();
  }

  public async clearCache(pathsOverride?: WordSyncPaths): Promise<{ cleared: number }> {
    const paths = pathsOverride ?? getWordSyncPaths();
    let cleared = 0;
    try {
      const entries = await fsp.readdir(paths.cacheDir);
      for (const name of entries) {
        if (!name.endsWith('.json') && !name.includes('.tmp')) continue;
        await fsp.unlink(path.join(paths.cacheDir, name)).catch(() => {});
        cleared += 1;
      }
    } catch {
      // missing cache dir is fine
    }
    return { cleared };
  }

  /**
   * Non-destructive, scope-targeted deletion of cached AI Word-Sync JSON entries.
   * Strictly contained inside `paths.cacheDir`; never touches audio, stems, or `.lrc`.
   * Cancels/removes any queued or active job for the matching track+scope first.
   */
  public async deleteWordSyncCache(
    trackKey: string,
    scope: DeleteWordSyncCacheScope = 'all',
    pathsOverride?: WordSyncPaths
  ): Promise<DeleteWordSyncCacheResult> {
    const rawKey = String(trackKey || '').trim();
    if (!rawKey) {
      return { ok: false, deleted: [], error: 'Missing trackKey.' };
    }
    // Reject explicit path traversal attempts before sanitization
    if (
      rawKey.includes('..') ||
      rawKey.includes('/') ||
      rawKey.includes('\\') ||
      rawKey.includes('\0')
    ) {
      return { ok: false, deleted: [], error: 'Invalid trackKey path characters.' };
    }

    const safeScope: DeleteWordSyncCacheScope =
      scope === 'hybrid' || scope === 'mms' ? scope : 'all';
    const safePrefix = `${sanitizeSafeTrackId(rawKey)}-`;
    const paths = pathsOverride ?? getWordSyncPaths();
    let cancelledActiveJob = false;

    // Active-job race guard: cancel matching active flight or remove from batch queue
    const flight = this.activeFlight;
    if (flight) {
      const matchesTrack = flight.trackId === rawKey || flight.key.includes(safePrefix);
      const matchesScope =
        safeScope === 'all' ||
        (safeScope === 'hybrid' && flight.key.startsWith('whisper_v3_hybrid|')) ||
        (safeScope === 'mms' && flight.key.startsWith('mms_300m|'));
      if (matchesTrack && matchesScope) {
        this.cancelAlign();
        cancelledActiveJob = true;
      }
    }
    if (this.batchState.items.length > 0) {
      const before = this.batchState.items.length;
      const batchScopeMatches = safeScope === 'all' || Boolean(safeScope);
      if (batchScopeMatches) {
        this.batchState.items = this.batchState.items.filter(
          (item) => !(item.trackId === rawKey && (item.status === 'pending' || item.status === 'queued'))
        );
        if (this.batchState.items.length !== before) {
          cancelledActiveJob = true;
          this.batchState.total = this.batchState.items.length;
        }
      }
    }

    const deleted: string[] = [];
    let entries: string[] = [];
    try {
      entries = await fsp.readdir(paths.cacheDir);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        return { ok: true, deleted: [], cancelledActiveJob };
      }
      return {
        ok: false,
        deleted: [],
        cancelledActiveJob,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    for (const name of entries) {
      const cleanName = name.startsWith('.') ? name.slice(1) : name;
      if (!cleanName.startsWith(safePrefix)) continue;

      const isHybrid =
        cleanName.includes('.whisper_v3_hybrid.json') ||
        cleanName.includes('.whisper_v3_hybrid.prev.json');
      const isMms =
        !isHybrid &&
        (cleanName.endsWith('.json') || cleanName.endsWith('.prev.json') || cleanName.includes('.json.tmp'));
      const isHybridTmp = isHybrid && cleanName.includes('.tmp');

      const shouldDelete =
        safeScope === 'all'
          ? isHybrid || isMms || isHybridTmp
          : safeScope === 'hybrid'
            ? isHybrid || isHybridTmp
            : isMms;

      if (!shouldDelete) continue;

      const fullPath = path.join(paths.cacheDir, name);
      try {
        await assertContainedInRoot(fullPath, paths.cacheDir);
      } catch {
        return { ok: false, deleted, cancelledActiveJob, error: 'Blocked path traversal outside cache root.' };
      }
      try {
        await fsp.unlink(fullPath);
        deleted.push(name);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== 'ENOENT') {
          return {
            ok: false,
            deleted,
            cancelledActiveJob,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }
    }

    return { ok: true, deleted, cancelledActiveJob };
  }

  public async getCached(
    trackId: string,
    lrcHash?: string,
    pathsOverride?: WordSyncPaths,
    filter?: { modelId?: string; mode?: LyricSyncMode; engineId?: AlignmentEngineId }
  ): Promise<LyricSyncCacheEntry | null> {
    const paths = pathsOverride ?? getWordSyncPaths();
    const engineId: AlignmentEngineId = filter?.engineId ?? 'mms_300m';
    let entry: LyricSyncCacheEntry | null = null;
    if (lrcHash) {
      entry = await readCacheEntry(paths.cacheDir, trackId, lrcHash, engineId);
    } else {
      const lib = await readJsonStore<{ tracks?: AudioTrack[] }>('library', {});
      const track = (lib.tracks ?? []).find((t) => t.id === trackId);
      if (!track) return null;
      const lrc = await readLyricsFile(track.id, track.lrcPath);
      if (!lrc?.content) return null;
      const parsed = parseLrc(lrc.content, lrc.source);
      if (!parsed.lines.length) return null;
      const hash = computeBaseLrcHash(parsed.lines);
      entry = await readCacheEntry(paths.cacheDir, track.id, hash, engineId);
    }
    if (!entry) return null;
    if (filter?.modelId && entry.modelId !== filter.modelId && engineId === 'mms_300m') return null;
    if (filter?.mode && entry.mode !== filter.mode) return null;
    return entry;
  }

  private availabilityCache: { report: EngineAvailabilityReport; expiresAt: number } | null = null;

  public async getEngineAvailability(opts?: {
    forceRefresh?: boolean;
    pathsOverride?: WordSyncPaths;
  }): Promise<EngineAvailabilityReport> {
    if (!opts?.forceRefresh && this.availabilityCache && Date.now() < this.availabilityCache.expiresAt) {
      return this.availabilityCache.report;
    }
    const paths = opts?.pathsOverride ?? getWordSyncPaths();
    const scriptPath = resolveWordAlignerScriptPath();
    const pyBin = fs.existsSync(paths.venvPython) ? paths.venvPython : 'python3';

    const fallbackReport: EngineAvailabilityReport = {
      checkedAt: Date.now(),
      mms_300m: { engineId: 'mms_300m', available: true, ready: fs.existsSync(paths.venvPython) },
      whisper_v3_hybrid: {
        engineId: 'whisper_v3_hybrid',
        available: false,
        packagesReady: false,
        missingPackages: ['torch', 'whisper', 'stable_whisper', 'transformers', 'tiktoken'],
        modules: {},
        whisperModel: 'large-v3',
        whisperModelCached: false,
        whisperApproxBytes: 3_100_000_000,
        wav2vec2Model: 'facebook/wav2vec2-large-960h-lv60-self',
        wav2vec2ModelCached: false,
        wav2vec2ApproxBytes: 1_260_000_000,
        modelsReady: false,
        ready: false,
        rocmSafeInstallCommand:
          'python -m pip install --no-deps openai-whisper stable-ts tiktoken transformers huggingface-hub tokenizers safetensors regex tqdm && python -m pip install --upgrade-strategy only-if-needed more-itertools',
      },
    };

    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        const proc = spawn(pyBin, ['-u', scriptPath, '--check-engines'], {
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '';
        let errBuf = '';
        proc.stdout?.on('data', (c: Buffer) => {
          out += c.toString('utf8');
        });
        proc.stderr?.on('data', (c: Buffer) => {
          errBuf += c.toString('utf8');
        });
        proc.once('error', reject);
        proc.once('close', (code) => {
          if (code === 0) resolve(out);
          else reject(new Error(errBuf.trim() || `check-engines exited with ${code}`));
        });
      });
      const parsed = JSON.parse(stdout.trim()) as Partial<EngineAvailabilityReport>;
      const report: EngineAvailabilityReport = {
        checkedAt: Date.now(),
        mms_300m: parsed.mms_300m ?? fallbackReport.mms_300m,
        whisper_v3_hybrid: parsed.whisper_v3_hybrid ?? fallbackReport.whisper_v3_hybrid,
      };
      this.availabilityCache = { report, expiresAt: Date.now() + 15000 };
      return report;
    } catch (err) {
      const report: EngineAvailabilityReport = {
        ...fallbackReport,
        error: err instanceof Error ? err.message : String(err),
      };
      this.availabilityCache = { report, expiresAt: Date.now() + 5000 };
      return report;
    }
  }

  public async downloadHybridModels(
    onProgress?: (ev: WordSyncProgressEvent) => void,
    pathsOverride?: WordSyncPaths
  ): Promise<{ ok: boolean; error?: string }> {
    const paths = pathsOverride ?? getWordSyncPaths();
    const scriptPath = resolveWordAlignerScriptPath();
    const pyBin = fs.existsSync(paths.venvPython) ? paths.venvPython : 'python3';
    this.availabilityCache = null;

    const dlArgs = ['-u', scriptPath, '--download-hybrid-models'];
    const dlEnv: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PYTHONUTF8: '1',
      HF_HUB_OFFLINE: '0',
      TRANSFORMERS_OFFLINE: '0',
      HF_HUB_DISABLE_TELEMETRY: '1',
      DO_NOT_TRACK: '1',
    };

    return new Promise((resolve) => {
      const proc = this.customSpawner
        ? this.customSpawner(dlArgs, dlEnv)
        : spawn(pyBin, dlArgs, {
            shell: false,
            env: dlEnv,
            stdio: ['ignore', 'pipe', 'pipe'],
          });
      let buf = '';
      let lastErr = '';
      let sawDownloadOk = false;
      let settled = false;
      const finishError = (message: string) => {
        if (settled) return;
        settled = true;
        this.availabilityCache = null;
        onProgress?.({
          kind: 'download',
          status: 'error',
          percent: 0,
          stageLabel: 'Hybrid model download failed',
          error: message,
        });
        resolve({ ok: false, error: message });
      };

      proc.stdout?.on('data', (chunk: Buffer) => {
        buf += chunk.toString('utf8');
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? '';
        for (const ln of lines) {
          if (!ln.trim()) continue;
          try {
            const msg = JSON.parse(ln) as { type?: string; percent?: number; stageLabel?: string; error?: string };
            if (msg.type === 'progress') {
              onProgress?.({
                kind: 'download',
                status: 'downloading',
                percent: msg.percent ?? 0,
                stageLabel: msg.stageLabel ?? 'Downloading hybrid models…',
              });
            } else if (msg.type === 'download_ok') {
              sawDownloadOk = true;
            } else if (msg.type === 'error' && msg.error) {
              lastErr = msg.error;
            }
          } catch {
            // ignore non-JSON lines
          }
        }
      });
      proc.stderr?.on('data', (c: Buffer) => {
        const s = c.toString('utf8').trim();
        if (s) lastErr = s;
      });
      proc.once('close', (code) => {
        if (settled) return;
        this.availabilityCache = null;
        if (code === 0 && sawDownloadOk) {
          settled = true;
          onProgress?.({
            kind: 'download',
            status: 'ready',
            percent: 100,
            stageLabel: 'Hybrid models ready offline.',
          });
          resolve({ ok: true });
        } else {
          const msg =
            lastErr ||
            (code === 0
              ? 'Download worker exited before reporting completion.'
              : `Download exited with code ${code}`);
          finishError(msg);
        }
      });
      proc.once('error', (err) => {
        finishError(err.message);
      });
    });
  }

  public async getTrackEngineEntries(
    trackId: string,
    opts?: { lrcHash?: string; preferredEngine?: AlignmentEngineId; pathsOverride?: WordSyncPaths }
  ): Promise<TrackEngineEntriesResult> {
    const paths = opts?.pathsOverride ?? getWordSyncPaths();
    let lrcHash = opts?.lrcHash;
    let hasRawVocalStem = false;
    const lib = await readJsonStore<{ tracks?: AudioTrack[] }>('library', {}).catch(() => ({
      tracks: [] as AudioTrack[],
    }));
    const track = (lib.tracks ?? []).find((t) => t.id === trackId);
    if (track) {
      if (!lrcHash) {
        const lrc = await readLyricsFile(track.id, track.lrcPath).catch(() => null);
        if (lrc?.content) {
          const parsed = parseLrc(lrc.content, lrc.source);
          if (parsed.lines.length) lrcHash = computeBaseLrcHash(parsed.lines);
        }
      }
      const stems = await aiStemsManager
        .checkCachedStems(track.filePath, track.fileSize, track.mtimeMs)
        .catch(() => null);
      hasRawVocalStem = Boolean(stems?.cached && (stems.dryVocalsPath || stems.vocalsPath));
    }

    const mms = lrcHash ? await readCacheEntry(paths.cacheDir, trackId, lrcHash, 'mms_300m') : null;
    const hyb = lrcHash
      ? await readCacheEntry(paths.cacheDir, trackId, lrcHash, 'whisper_v3_hybrid')
      : null;

    const mmsSrc = mms ? resolveAlignmentAudioSource(mms) : 'none';
    const hybSrc = hyb ? resolveAlignmentAudioSource(hyb) : 'none';
    const activeEngine: AlignmentEngineId =
      opts?.preferredEngine === 'whisper_v3_hybrid' && hyb
        ? 'whisper_v3_hybrid'
        : mms
          ? 'mms_300m'
          : hyb
            ? 'whisper_v3_hybrid'
            : opts?.preferredEngine ?? 'mms_300m';

    return {
      trackId,
      activeEngine,
      hasBoth: Boolean(mms && hyb),
      entries: {
        ...(mms ? { mms_300m: mms } : {}),
        ...(hyb ? { whisper_v3_hybrid: hyb } : {}),
      },
      provenanceByEngine: {
        mms_300m: mmsSrc,
        whisper_v3_hybrid: hybSrc,
      },
      canUpgradeByEngine: {
        mms_300m: hasRawVocalStem && (mmsSrc === 'full_mix' || mmsSrc === 'unknown'),
        whisper_v3_hybrid: hasRawVocalStem && (hybSrc === 'full_mix' || hybSrc === 'unknown'),
      },
      hasRawVocalStem,
    };
  }

  /**
   * Read-only provenance audit over existing AI Word-Sync cache JSON files.
   * Reuses `aiStemsManager.checkCachedStems` strictly read-only to report which
   * `full_mix` / `unknown` cached tracks already have a ready raw vocal stem on disk.
   */
  public async getProvenanceSummary(opts?: {
    pathsOverride?: WordSyncPaths;
    trackIds?: string[];
  }): Promise<WordSyncProvenanceSummary> {
    const paths = opts?.pathsOverride ?? getWordSyncPaths();
    const filterSet =
      Array.isArray(opts?.trackIds) && opts.trackIds.length > 0
        ? new Set(opts.trackIds.map(String))
        : null;

    const cachedByTrack = new Map<string, AlignmentAudioSource>();
    const wave9ByTrack = new Map<string, boolean>();
    const mmsSourceByTrack = new Map<string, AlignmentAudioSource>();
    const mmsWave9ByTrack = new Map<string, boolean>();
    const hybSourceByTrack = new Map<string, AlignmentAudioSource>();
    const hybWave9ByTrack = new Map<string, boolean>();

    const preferBetterSource = (
      map: Map<string, AlignmentAudioSource>,
      trackId: string,
      src: AlignmentAudioSource
    ) => {
      const prev = map.get(trackId);
      if (!prev || src === 'raw_vocals' || (prev === 'unknown' && src === 'full_mix')) {
        map.set(trackId, src);
      }
    };

    try {
      const files = await fsp.readdir(paths.cacheDir);
      for (const name of files) {
        if (
          !name.endsWith('.json') ||
          name.endsWith('.prev.json') ||
          name.startsWith('.')
        ) {
          continue;
        }
        try {
          const raw = await fsp.readFile(path.join(paths.cacheDir, name), 'utf8');
          const parsed = JSON.parse(raw) as Partial<LyricSyncCacheEntry>;
          if (
            !parsed ||
            parsed.version !== LYRIC_SYNC_CACHE_VERSION ||
            typeof parsed.trackId !== 'string' ||
            !Array.isArray(parsed.lines)
          ) {
            continue;
          }
          if (filterSet && !filterSet.has(parsed.trackId)) continue;
          const isHybridFile = name.endsWith('.whisper_v3_hybrid.json');
          const src = resolveAlignmentAudioSource(parsed as LyricSyncCacheEntry);
          const isW9 = parsed.pipelineVersion === PIPELINE_VERSION_WAVE9;

          // Update unified overall maps so totalCached === raw + full_mix + unknown
          preferBetterSource(cachedByTrack, parsed.trackId, src);
          if (isW9 || !wave9ByTrack.has(parsed.trackId)) {
            wave9ByTrack.set(parsed.trackId, isW9);
          }

          if (isHybridFile) {
            preferBetterSource(hybSourceByTrack, parsed.trackId, src);
            if (isW9 || !hybWave9ByTrack.has(parsed.trackId)) {
              hybWave9ByTrack.set(parsed.trackId, isW9);
            }
          } else {
            preferBetterSource(mmsSourceByTrack, parsed.trackId, src);
            if (isW9 || !mmsWave9ByTrack.has(parsed.trackId)) {
              mmsWave9ByTrack.set(parsed.trackId, isW9);
            }
          }
        } catch {
          // ignore unreadable/corrupt single entry
        }
      }
    } catch {
      // missing cache dir is fine
    }

    const lib = await readJsonStore<{ tracks?: AudioTrack[] }>('library', {}).catch(() => ({
      tracks: [] as AudioTrack[],
    }));
    const trackMap = new Map<string, AudioTrack>();
    for (const t of lib.tracks ?? []) {
      trackMap.set(t.id, t);
    }

    let rawVocalsCount = 0;
    let fullMixCount = 0;
    let unknownCount = 0;
    let wave9UpToDateCount = 0;
    let wave9OutdatedCount = 0;
    const upgradeableFullMixIds: string[] = [];
    const upgradeableUnknownIds: string[] = [];
    const outdatedWave9Ids: string[] = [];
    const byTrack: Record<string, TrackProvenanceInfo> = {};

    const mmsBreakdown = {
      totalCached: 0,
      rawVocalsCount: 0,
      fullMixCount: 0,
      unknownCount: 0,
      wave9UpToDateCount: 0,
      wave9OutdatedCount: 0,
      outdatedWave9Ids: [] as string[],
      upgradeableFullMixIds: [] as string[],
      upgradeableUnknownIds: [] as string[],
    };
    const hybBreakdown = {
      totalCached: 0,
      rawVocalsCount: 0,
      fullMixCount: 0,
      unknownCount: 0,
      wave9UpToDateCount: 0,
      wave9OutdatedCount: 0,
      outdatedWave9Ids: [] as string[],
      upgradeableFullMixIds: [] as string[],
      upgradeableUnknownIds: [] as string[],
    };

    const idsToInspect = new Set<string>([
      ...cachedByTrack.keys(),
      ...wave9ByTrack.keys(),
      ...(filterSet ? Array.from(filterSet) : []),
    ]);

    for (const trackId of idsToInspect) {
      const cachedSource = cachedByTrack.get(trackId) ?? 'none';
      if (cachedSource === 'raw_vocals') rawVocalsCount += 1;
      else if (cachedSource === 'full_mix') fullMixCount += 1;
      else if (cachedSource === 'unknown') unknownCount += 1;

      if (wave9ByTrack.has(trackId)) {
        if (wave9ByTrack.get(trackId)) {
          wave9UpToDateCount += 1;
        } else {
          wave9OutdatedCount += 1;
          outdatedWave9Ids.push(trackId);
        }
      }

      let hasRawVocalStem = false;
      let hasDryVocalStem = false;
      const track = trackMap.get(trackId);
      if (track) {
        const stems = await aiStemsManager
          .checkCachedStems(track.filePath, track.fileSize, track.mtimeMs)
          .catch(() => null);
        if (stems?.cached) {
          hasDryVocalStem = Boolean(stems.dryVocalsPath);
          hasRawVocalStem = Boolean(stems.dryVocalsPath || stems.vocalsPath);
        }
      }

      const canUpgradeToRawVocals =
        hasRawVocalStem && (cachedSource === 'full_mix' || cachedSource === 'unknown');
      if (canUpgradeToRawVocals && cachedSource === 'full_mix') {
        upgradeableFullMixIds.push(trackId);
      } else if (canUpgradeToRawVocals && cachedSource === 'unknown') {
        upgradeableUnknownIds.push(trackId);
      }

      // Per-engine breakdown accounting
      const mmsSrc = mmsSourceByTrack.get(trackId);
      if (mmsSrc) {
        mmsBreakdown.totalCached += 1;
        if (mmsSrc === 'raw_vocals') mmsBreakdown.rawVocalsCount += 1;
        else if (mmsSrc === 'full_mix') {
          mmsBreakdown.fullMixCount += 1;
          if (hasRawVocalStem) mmsBreakdown.upgradeableFullMixIds.push(trackId);
        } else {
          mmsBreakdown.unknownCount += 1;
          if (hasRawVocalStem) mmsBreakdown.upgradeableUnknownIds.push(trackId);
        }
        if (mmsWave9ByTrack.get(trackId)) mmsBreakdown.wave9UpToDateCount += 1;
        else {
          mmsBreakdown.wave9OutdatedCount += 1;
          mmsBreakdown.outdatedWave9Ids.push(trackId);
        }
      }

      const hybSrc = hybSourceByTrack.get(trackId);
      if (hybSrc) {
        hybBreakdown.totalCached += 1;
        if (hybSrc === 'raw_vocals') hybBreakdown.rawVocalsCount += 1;
        else if (hybSrc === 'full_mix') {
          hybBreakdown.fullMixCount += 1;
          if (hasRawVocalStem) hybBreakdown.upgradeableFullMixIds.push(trackId);
        } else {
          hybBreakdown.unknownCount += 1;
          if (hasRawVocalStem) hybBreakdown.upgradeableUnknownIds.push(trackId);
        }
        if (hybWave9ByTrack.get(trackId)) hybBreakdown.wave9UpToDateCount += 1;
        else {
          hybBreakdown.wave9OutdatedCount += 1;
          hybBreakdown.outdatedWave9Ids.push(trackId);
        }
      }

      byTrack[trackId] = {
        trackId,
        cachedSource,
        hasRawVocalStem,
        hasDryVocalStem,
        canUpgradeToRawVocals,
      };
    }

    return {
      totalCached: cachedByTrack.size,
      rawVocalsCount,
      fullMixCount,
      unknownCount,
      upgradeableFullMixIds,
      upgradeableUnknownIds,
      wave9UpToDateCount,
      wave9OutdatedCount,
      outdatedWave9Ids,
      perEngine: {
        mms_300m: mmsBreakdown,
        whisper_v3_hybrid: hybBreakdown,
      },
      byTrack,
    };
  }

  private waitForGpuAvailable(registerCancel: (fn: (() => void) | null) => void): Promise<boolean> {
    if (!isGpuBusy()) {
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (acquired: boolean) => {
        if (settled) return;
        settled = true;
        unsub();
        registerCancel(null);
        resolve(acquired);
      };
      const unsub = subscribeGpuLockChange((owner) => {
        if (owner === null) {
          finish(true);
        }
      });
      registerCancel(() => finish(false));
      // Handle race where lock was released between check and subscribe
      if (!isGpuBusy()) {
        finish(true);
      }
    });
  }

  private emitBatchProgress(): void {
    const snapshot = cloneBatchState(this.batchState);
    const pct =
      snapshot.total > 0
        ? Math.min(100, Math.round((snapshot.completed / snapshot.total) * 100))
        : 100;
    const ev: WordSyncProgressEvent = {
      kind: 'batch',
      status: snapshot.active
        ? snapshot.pausedForGpu
          ? 'queued'
          : 'aligning'
        : 'done',
      trackId: snapshot.currentTrackId ?? undefined,
      percent: pct,
      stageLabel: snapshot.pausedForGpu
        ? 'Batch paused — waiting for GPU…'
        : snapshot.active && snapshot.currentTrackTitle
          ? `Aligning ${snapshot.completed + 1}/${snapshot.total}: ${snapshot.currentTrackTitle}`
          : `Batch complete (${snapshot.completed}/${snapshot.total})`,
      gpuLockOwner: snapshot.gpuOwner,
      batchState: snapshot,
    };
    for (const cb of Array.from(this.batchProgressListeners)) {
      try {
        cb(ev);
      } catch {
        // ignore listener failure
      }
    }
  }

  public getBatchStatus(): BatchAlignmentState {
    return cloneBatchState(this.batchState);
  }

  public cancelBatchAlignment(): boolean {
    if (!this.batchRunning && !this.batchState.active) {
      return false;
    }
    this.batchCancelRequested = true;
    if (this.batchGpuWaitCancel) {
      const wake = this.batchGpuWaitCancel;
      this.batchGpuWaitCancel = null;
      wake();
    }
    // Cancel active worker alignment if it belongs to the current batch item
    if (
      this.batchState.currentTrackId &&
      this.activeFlight?.trackId === this.batchState.currentTrackId
    ) {
      this.cancelAlign();
    }
    for (const item of this.batchState.items) {
      if (item.status === 'pending' || item.status === 'queued' || item.status === 'aligning') {
        item.status = 'cancelled';
      }
    }
    this.batchState.active = false;
    this.batchState.pausedForGpu = false;
    this.batchState.gpuOwner = null;
    this.batchState.currentTrackId = null;
    this.batchState.currentTrackTitle = null;
    this.batchState.finishedAt = Date.now();
    this.emitBatchProgress();
    return true;
  }

  public clearCompletedBatch(): BatchAlignmentState {
    if (this.batchRunning || this.batchState.active) {
      this.batchState.items = this.batchState.items.filter(
        (i) => i.status === 'pending' || i.status === 'queued' || i.status === 'aligning'
      );
    } else {
      this.batchState = cloneBatchState(EMPTY_BATCH_ALIGNMENT_STATE);
    }
    this.emitBatchProgress();
    return cloneBatchState(this.batchState);
  }

  public async enqueueBatchAlignment(
    req: BatchAlignRequest,
    opts?: {
      pathsOverride?: WordSyncPaths;
      resolveTrackOverride?: (trackId: string) => Promise<ResolvedTrackInput | null>;
    }
  ): Promise<BatchAlignEnqueueResult> {
    if (req.onProgress) {
      this.batchProgressListeners.add(req.onProgress);
    }
    const rawIds = Array.isArray(req.trackIds) ? req.trackIds : [];
    const uniqueIds: string[] = [];
    const seen = new Set<string>();
    for (const rawId of rawIds) {
      const id = String(rawId || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      uniqueIds.push(id);
    }
    if (uniqueIds.length === 0) {
      return {
        ok: false,
        enqueued: 0,
        batchState: cloneBatchState(this.batchState),
        error: 'No tracks selected for batch alignment.',
      };
    }

    // Resolve friendly titles up front (from override or local library)
    const titleById = new Map<string, string>();
    if (!opts?.resolveTrackOverride) {
      const lib = await readJsonStore<{ tracks?: AudioTrack[] }>('library', {}).catch(() => ({
        tracks: [],
      }));
      for (const t of lib.tracks ?? []) {
        titleById.set(t.id, t.title || t.fileName || t.id);
      }
    } else {
      for (const id of uniqueIds) {
        const resolved = await opts.resolveTrackOverride(id).catch(() => null);
        if (resolved?.track?.title) {
          titleById.set(id, resolved.track.title);
        }
      }
    }

    this.batchMode = req.mode ?? 'balanced';
    this.batchForce = Boolean(req.force);
    this.batchIdleSec = req.idleVramUnloadSec ?? 90;
    this.batchEngineId = req.engineId;
    this.batchLanguage = req.language;
    this.batchPreferRawVocals = req.preferRawVocals;
    this.batchAllowDowngradeToFullMix = req.allowDowngradeToFullMix;
    this.batchPathsOverride = opts?.pathsOverride;
    this.batchResolveOverride = opts?.resolveTrackOverride;

    let added = 0;
    if (this.batchRunning && this.batchState.active) {
      const existingIds = new Set(this.batchState.items.map((i) => i.trackId));
      for (const id of uniqueIds) {
        if (existingIds.has(id)) continue;
        this.batchState.items.push({
          trackId: id,
          title: titleById.get(id) ?? id,
          status: 'pending',
          percent: 0,
          ...(req.engineId ? { engineId: req.engineId } : {}),
        });
        added += 1;
      }
      this.batchState.total = this.batchState.items.length;
      if (req.label) this.batchState.label = req.label;
      if (req.engineId) this.batchState.engineId = req.engineId;
      this.emitBatchProgress();
    } else {
      const items: BatchAlignmentItem[] = uniqueIds.map((id) => ({
        trackId: id,
        title: titleById.get(id) ?? id,
        status: 'pending',
        percent: 0,
        ...(req.engineId ? { engineId: req.engineId } : {}),
      }));
      added = items.length;
      this.batchCancelRequested = false;
      this.batchState = {
        active: true,
        pausedForGpu: false,
        gpuOwner: null,
        label: req.label || `Queue (${items.length} tracks)`,
        ...(req.engineId ? { engineId: req.engineId } : {}),
        total: items.length,
        completed: 0,
        updated: 0,
        skipped: 0,
        skippedCached: 0,
        failed: 0,
        currentTrackId: null,
        currentTrackTitle: null,
        items,
        startedAt: Date.now(),
        finishedAt: null,
      };
      this.emitBatchProgress();
      this.batchRunnerPromise = this.runBatchLoop();
    }

    return {
      ok: true,
      enqueued: added,
      batchState: cloneBatchState(this.batchState),
    };
  }

  /** Wait for an active batch runner to finish (helpful in unit tests). */
  public async waitForBatchIdle(): Promise<void> {
    if (this.batchRunnerPromise) {
      await this.batchRunnerPromise;
    }
  }

  // Sequential queue, not parallel free-for-all. See `gpuLock` if you're
  // still curious why parallel ROCm jobs are a terrible fucking life choice.
  private async runBatchLoop(): Promise<void> {
    if (this.batchRunning) return;
    this.batchRunning = true;
    const paths = this.batchPathsOverride ?? getWordSyncPaths();
    const modelId = lyricSyncInstaller.getActiveModelId();
    const forwardItemProgress = (ev: WordSyncProgressEvent) => {
      for (const cb of Array.from(this.batchProgressListeners)) {
        try {
          cb(ev);
        } catch {
          // ignore
        }
      }
    };

    try {
      let idx = 0;
      while (idx < this.batchState.items.length) {
        if (this.batchCancelRequested) break;
        const item = this.batchState.items[idx]!;
        if (item.status !== 'pending' && item.status !== 'queued') {
          idx += 1;
          continue;
        }

        // 1. Check cache before touching GPU so cached tracks skip instantaneously
        let resolvedOverride: ResolvedTrackInput | undefined;
        if (this.batchResolveOverride) {
          const r = await this.batchResolveOverride(item.trackId).catch(() => null);
          if (!r) {
            item.status = 'skipped';
            item.error = 'Track not found or has no synced lyrics.';
            this.batchState.completed += 1;
            this.emitBatchProgress();
            idx += 1;
            continue;
          }
          resolvedOverride = r;
          item.title = r.track.title || item.title;
        }

        if (!this.batchForce) {
          let quickLrcHash: string | undefined;
          if (resolvedOverride) {
            const parsed = parseLrc(resolvedOverride.rawLrc, 'sidecar');
            if (!parsed.synced || !parsed.lines.length) {
              item.status = 'skipped';
              item.error = 'No line-synced .LRC lyrics.';
              this.batchState.completed += 1;
              this.emitBatchProgress();
              idx += 1;
              continue;
            }
            quickLrcHash = computeBaseLrcHash(parsed.lines);
          }
          const cached = await this.getCached(item.trackId, quickLrcHash, paths, {
            engineId: item.engineId ?? this.batchEngineId,
            modelId,
            mode: this.batchMode,
          });
          if (cached) {
            item.status = 'cached';
            item.percent = 100;
            item.audioSource = cached.audioSource;
            this.batchState.skippedCached += 1;
            this.batchState.completed += 1;
            forwardItemProgress({
              kind: 'align',
              status: 'done',
              trackId: item.trackId,
              modelId: cached.modelId,
              mode: cached.mode,
              percent: 100,
              stageLabel: 'Cached',
              cacheEntry: cached,
              audioSource: cached.audioSource,
            });
            this.emitBatchProgress();
            idx += 1;
            continue;
          }
        }

        // 2. Yield/pause gracefully if GPU lock is held by ai-stems, video-export, or interactive alignment
        while (isGpuBusy() && !this.batchCancelRequested) {
          this.batchState.pausedForGpu = true;
          this.batchState.gpuOwner = getGpuLockOwner();
          item.status = 'queued';
          this.batchState.currentTrackId = item.trackId;
          this.batchState.currentTrackTitle = item.title;
          this.emitBatchProgress();
          const freed = await this.waitForGpuAvailable((cancelFn) => {
            this.batchGpuWaitCancel = cancelFn;
          });
          if (!freed || this.batchCancelRequested) break;
        }
        if (this.batchCancelRequested) break;

        this.batchState.pausedForGpu = false;
        this.batchState.gpuOwner = null;
        item.status = 'aligning';
        item.percent = 0;
        this.batchState.currentTrackId = item.trackId;
        this.batchState.currentTrackTitle = item.title;
        this.emitBatchProgress();

        const effectiveBatchEngine = item.engineId ?? this.batchEngineId;
        const res = await this.alignTrack(
          {
            trackId: item.trackId,
            ...(effectiveBatchEngine ? { engineId: effectiveBatchEngine } : {}),
            ...(this.batchLanguage ? { language: this.batchLanguage } : {}),
            mode: this.batchMode,
            force: this.batchForce,
            ...(typeof this.batchPreferRawVocals === 'boolean'
              ? { preferRawVocals: this.batchPreferRawVocals }
              : {}),
            ...(typeof this.batchAllowDowngradeToFullMix === 'boolean'
              ? { allowDowngradeToFullMix: this.batchAllowDowngradeToFullMix }
              : {}),
            idleVramUnloadSec: this.batchIdleSec,
            _suppressIdleUnload: true,
            onProgress: (ev) => {
              if (ev.trackId === item.trackId && ev.kind === 'align') {
                item.percent = Math.max(0, Math.min(100, Math.round(ev.percent)));
                if (ev.stageLabel) item.stageLabel = ev.stageLabel;
                if (ev.audioSource) item.audioSource = ev.audioSource;
                if (ev.status === 'queued') {
                  this.batchState.pausedForGpu = true;
                  this.batchState.gpuOwner = ev.gpuLockOwner ?? getGpuLockOwner();
                  item.status = 'queued';
                } else if (ev.status === 'aligning') {
                  this.batchState.pausedForGpu = false;
                  this.batchState.gpuOwner = null;
                  item.status = 'aligning';
                }
                this.emitBatchProgress();
              }
              forwardItemProgress(ev);
            },
          },
          {
            pathsOverride: paths,
            resolvedTrackOverride: resolvedOverride,
          }
        );

        if (this.batchCancelRequested) break;

        if (res.yielded) {
          // GPU was grabbed concurrently right before we acquired it; re-loop on same item
          item.status = 'queued';
          this.batchState.pausedForGpu = true;
          this.batchState.gpuOwner = getGpuLockOwner();
          this.emitBatchProgress();
          await this.waitForGpuAvailable((cancelFn) => {
            this.batchGpuWaitCancel = cancelFn;
          });
          continue;
        }

        if (res.ok && res.entry) {
          item.status = res.fromCache ? 'cached' : 'done';
          item.percent = 100;
          item.stageLabel = res.fromCache ? 'Cached' : 'Saved';
          item.audioSource = res.entry.audioSource;
          if (res.fromCache) this.batchState.skippedCached += 1;
          else this.batchState.updated = (this.batchState.updated ?? 0) + 1;
          this.batchState.completed += 1;
        } else if (res.cancelled) {
          // If an interactive user click preempted this batch item while batch isn't cancelled,
          // re-queue it cleanly instead of dropping it!
          if (!this.batchCancelRequested) {
            item.status = 'queued';
            this.batchState.pausedForGpu = isGpuBusy();
            this.batchState.gpuOwner = getGpuLockOwner();
            this.emitBatchProgress();
            await this.waitForGpuAvailable((cancelFn) => {
              this.batchGpuWaitCancel = cancelFn;
            });
            continue;
          }
          item.status = 'cancelled';
        } else if (
          res.downgradeBlocked ||
          (res.error &&
            (res.error.includes('No lyrics') || res.error.includes('must be line-synced')))
        ) {
          item.status = 'skipped';
          item.error = res.downgradeBlocked
            ? 'Blocked silent raw_vocals → full_mix downgrade (no ready vocal stem).'
            : res.error;
          this.batchState.skipped = (this.batchState.skipped ?? 0) + 1;
          this.batchState.completed += 1;
        } else {
          item.status = 'error';
          item.error = res.error || 'Alignment failed';
          this.batchState.failed += 1;
          this.batchState.completed += 1;
        }

        this.emitBatchProgress();
        idx += 1;
      }
    } finally {
      this.batchRunning = false;
      this.batchGpuWaitCancel = null;
      this.batchState.active = false;
      this.batchState.pausedForGpu = false;
      this.batchState.gpuOwner = null;
      this.batchState.currentTrackId = null;
      this.batchState.currentTrackTitle = null;
      this.batchState.finishedAt = Date.now();
      this.emitBatchProgress();
      // Immediately reclaim VRAM/RAM if batch ran whisper_v3_hybrid; keep mms_300m warm per idleVramUnloadSec
      if (!this.activeRequestId) {
        if (this.batchEngineId === 'whisper_v3_hybrid') {
          this.unloadWorker();
        } else {
          this.scheduleIdleUnload(this.batchIdleSec);
        }
      }
      this.batchRunnerPromise = null;
    }
  }

  private async ensureWorker(
    paths: WordSyncPaths,
    modelId: string,
    devicePref: 'auto' | 'rocm' | 'cpu',
    engineId: AlignmentEngineId = 'mms_300m',
    language: HybridLanguagePref = 'en'
  ): Promise<ChildProcess> {
    const key = `${paths.venvPython}|${engineId}|${modelId}|${devicePref}|${language}`;
    if (this.worker && this.worker.exitCode === null && !this.worker.killed && this.workerKey === key) {
      return this.worker;
    }

    this.unloadWorker();
    const modelDir = path.join(paths.modelsDir, modelId);
    const scriptPath = resolveWordAlignerScriptPath();

    const workerEnv: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PYTHONUTF8: '1',
      HF_HUB_OFFLINE: '1',
      TRANSFORMERS_OFFLINE: '1',
      HF_HUB_DISABLE_TELEMETRY: '1',
      DO_NOT_TRACK: '1',
    };
    if (devicePref === 'rocm') {
      workerEnv.MIOPEN_FIND_MODE = 'FAST';
      workerEnv.PYTORCH_TUNABLEOP_ENABLED = '0';
      workerEnv.PYTORCH_HIP_ALLOC_CONF = 'expandable_segments:True';
    }

    const pyArgs =
      engineId === 'whisper_v3_hybrid'
        ? ['-u', scriptPath, '--engine', 'whisper_v3_hybrid', '--language', language, '--device', devicePref, '--serve']
        : ['-u', scriptPath, '--model-dir', modelDir, '--device', devicePref, '--serve'];
    let proc: ChildProcess;

    if (this.customSpawner) {
      proc = this.customSpawner(pyArgs, workerEnv);
    } else if (hasNiceBinary()) {
      proc = spawn('nice', ['-n', '10', paths.venvPython, ...pyArgs], {
        shell: false,
        detached: true,
        env: workerEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } else {
      proc = spawn(paths.venvPython, pyArgs, {
        shell: false,
        detached: true,
        env: workerEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }

    this.worker = proc;
    this.workerKey = key;
    this.workerReady = false;
    this.stdoutBuf = '';

    // One malformed stderr notice must never murder the JSONL parser.
    // Also, a timeless reminder from the trenches: ALWAYS check `git -C`
    // before pushing commits so you don't accidentally drop your code into
    // the wrong bloody repository, you absolute walnut.
    proc.stdout?.on('data', (chunk: Buffer) => {
      this.stdoutBuf += chunk.toString('utf8');
      const lines = this.stdoutBuf.split(/\r?\n/);
      this.stdoutBuf = lines.pop() ?? '';
      for (const ln of lines) {
        const trimmed = ln.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed) as WorkerMessage;
          if (msg && typeof msg.type === 'string') {
            if (msg.type === 'ready') {
              this.workerReady = true;
            }
            this.activeListener?.(msg);
          }
        } catch {
          // Ignore malformed stdout lines safely
        }
      }
    });

    proc.on('close', () => {
      if (this.worker === proc) {
        this.worker = null;
        this.workerKey = null;
        this.workerReady = false;
      }
      const listener = this.activeListener;
      if (listener) {
        this.activeListener = null;
        listener({ type: 'error', error: 'Alignment worker exited unexpectedly.' });
      }
    });

    return proc;
  }

  public async alignTrack(
    req: AlignTrackRequest,
    opts?: {
      pathsOverride?: WordSyncPaths;
      resolvedTrackOverride?: {
        track: AudioTrack;
        rawLrc: string;
        audioPath: string;
        audioSource: LyricAudioSource;
        vocabJson?: Record<string, number> | null;
      };
    }
  ): Promise<AlignTrackResult> {
    const paths = opts?.pathsOverride ?? getWordSyncPaths();
    const engineId: AlignmentEngineId = req.engineId ?? 'mms_300m';
    const language: HybridLanguagePref = req.language ?? 'en';
    const modelId =
      engineId === 'whisper_v3_hybrid' ? 'whisper-v3-hybrid' : lyricSyncInstaller.getActiveModelId();
    const spec = engineId === 'mms_300m' ? getModelSpecById(modelId) : null;
    const mode: LyricSyncMode = req.mode ?? 'balanced';
    const idleSec: 0 | 90 | 300 = req.idleVramUnloadSec ?? 90;

    // 1. Resolve track, .lrc & audio source strictly from trusted local library/cache
    let track: AudioTrack;
    let rawLrc: string;
    let audioPath: string;
    let audioSource: LyricAudioSource;
    let hasRawVocals = false;
    let hasDryVocals = false;
    let vocabJson: Record<string, number> | null = null;
    const preferRaw = req.audioSourcePreference === 'full_mix' ? false : req.preferRawVocals !== false;

    if (opts?.resolvedTrackOverride) {
      track = opts.resolvedTrackOverride.track;
      rawLrc = opts.resolvedTrackOverride.rawLrc;
      audioPath = opts.resolvedTrackOverride.audioPath;
      audioSource = opts.resolvedTrackOverride.audioSource;
      hasRawVocals = audioSource === 'vocals_dry' || audioSource === 'vocals';
      hasDryVocals = audioSource === 'vocals_dry';
      vocabJson = opts.resolvedTrackOverride.vocabJson ?? null;
    } else {
      const lib = await readJsonStore<{ tracks?: AudioTrack[] }>('library', {});
      const found = (lib.tracks ?? []).find((t) => t.id === req.trackId);
      if (!found) {
        return { ok: false, error: 'Track not found in local library.' };
      }
      track = found;
      const lrcRes = await readLyricsFile(track.id, track.lrcPath);
      if (!lrcRes?.content || !lrcRes.content.trim()) {
        return { ok: false, error: 'No lyrics / .LRC found for this track.' };
      }
      rawLrc = lrcRes.content;

      const stems = await aiStemsManager
        .checkCachedStems(track.filePath, track.fileSize, track.mtimeMs)
        .catch(() => null);
      hasDryVocals = Boolean(stems?.cached && stems.dryVocalsPath);
      hasRawVocals = Boolean(stems?.cached && (stems.dryVocalsPath || stems.vocalsPath));

      if (preferRaw && stems?.cached && stems.dryVocalsPath) {
        audioPath = stems.dryVocalsPath;
        audioSource = 'vocals_dry';
      } else if (preferRaw && stems?.cached && stems.vocalsPath) {
        audioPath = stems.vocalsPath;
        audioSource = 'vocals';
      } else {
        audioPath = track.filePath;
        audioSource = 'bandpass_mix';
      }

      if (engineId === 'mms_300m') {
        try {
          const vocabPath = path.join(paths.modelsDir, modelId, 'vocab.json');
          const rawVocab = await fsp.readFile(vocabPath, 'utf8');
          vocabJson = JSON.parse(rawVocab) as Record<string, number>;
        } catch {
          vocabJson = null;
        }
      }
    }

    const parsed = parseLrc(rawLrc, 'sidecar');
    if (!parsed.synced || parsed.lines.length === 0) {
      return { ok: false, error: 'Track lyrics must be line-synced (.LRC) for forced alignment.' };
    }

    const lrcHash = computeBaseLrcHash(parsed.lines);
    const lrcFingerprint = computeLrcFingerprint(parsed.lines);
    const resolvedModelId = spec?.id ?? modelId;
    const incomingProv = mapLyricAudioSourceToProvenance(audioSource);
    const flightKey = `${engineId}|${buildAlignmentCacheKey({
      trackId: track.id,
      audioSource,
      modelId: resolvedModelId,
      alignmentMode: mode,
      lrcHash,
    })}`;

    const existingCached = await readCacheEntry(paths.cacheDir, track.id, lrcHash, engineId);
    const existingSource = resolveAlignmentAudioSource(existingCached);
    const forceRun = Boolean(req.force || req.forceRegenerate);

    if (!forceRun) {
      if (
        existingCached &&
        existingCached.mode === mode &&
        (engineId === 'whisper_v3_hybrid' || existingCached.modelId === resolvedModelId)
      ) {
        const canUpgrade =
          hasRawVocals && (existingSource === 'full_mix' || existingSource === 'unknown');
        return {
          ok: true,
          fromCache: true,
          canUpgradeToDryVocals: canUpgrade || (existingCached.audioSource === 'bandpass_mix' && hasDryVocals),
          canUpgradeToRawVocals: canUpgrade,
          entry: existingCached,
        };
      }
    }

    // Per-engine downgrade guard: never silently overwrite an existing Raw Vocals alignment with Full Mix.
    if (
      existingCached &&
      existingSource === 'raw_vocals' &&
      incomingProv.alignmentAudioSource === 'full_mix' &&
      !req.allowDowngradeToFullMix
    ) {
      return {
        ok: false,
        downgradeBlocked: true,
        entry: existingCached,
        error:
          'Refused to overwrite existing Raw Vocals alignment with Full Mix. Pass explicit downgrade confirmation to replace it.',
      };
    }

    // Deduplicate identical in-flight alignment requests instead of cancelling & restarting!
    if (!req.force && this.activeFlight && this.activeFlight.key === flightKey) {
      if (req.onProgress) {
        this.activeFlight.progressListeners.add(req.onProgress);
      }
      return this.activeFlight.promise;
    }

    // Background pre-cache yields cleanly to active GPU jobs
    if (req.isPreCache && isGpuBusy()) {
      return { ok: false, yielded: true, error: 'GPU busy; deferred pre-cache.' };
    }

    // Preempt any DIFFERENT running or waiting alignment job (e.g. user switched tracks)
    if (this.activeFlight && this.activeFlight.key !== flightKey) {
      this.activeFlight.cancel();
    } else if (this.activeRequestId || this.pendingGpuWaitCancel) {
      this.cancelAlign();
    }

    const requestId = `align_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const progressListeners = new Set<(ev: WordSyncProgressEvent) => void>();
    if (req.onProgress) progressListeners.add(req.onProgress);
    const emitProgress = (ev: WordSyncProgressEvent) => {
      for (const cb of Array.from(progressListeners)) {
        try {
          cb(ev);
        } catch {
          // ignore listener failure
        }
      }
    };

    let flightCancelled = false;
    let cancelWaitFn: (() => void) | null = null;
    const cancelThisFlight = () => {
      flightCancelled = true;
      if (cancelWaitFn) {
        const fn = cancelWaitFn;
        cancelWaitFn = null;
        fn();
      }
      if (this.activeRequestId === requestId) {
        this.cancelAlign();
      }
    };

    const runPromise = (async (): Promise<AlignTrackResult> => {
      const lockToken = `word-sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      // Acquire GPU lock — if held by ai-stems or video-export, queue and auto-resume on release!
      while (!tryAcquireGpuLock('word-sync', lockToken)) {
        if (flightCancelled) {
          return { ok: false, cancelled: true };
        }
        if (req.isPreCache) {
          return { ok: false, yielded: true, error: 'Another GPU task is currently running.' };
        }
        const currentOwner = getGpuLockOwner();
        emitProgress({
          kind: 'align',
          status: 'queued',
          jobId: requestId,
          trackId: track.id,
          modelId: resolvedModelId,
          mode,
          percent: 0,
          stageLabel: 'Queued (Waiting for GPU)…',
          audioSource,
          gpuLockOwner: currentOwner,
        });
        const freed = await this.waitForGpuAvailable((fn) => {
          cancelWaitFn = fn;
          this.pendingGpuWaitCancel = fn;
        });
        if (!freed || flightCancelled) {
          return { ok: false, cancelled: true };
        }
      }

      if (flightCancelled) {
        releaseGpuLock('word-sync', lockToken);
        return { ok: false, cancelled: true };
      }

      this.clearIdleTimer();
      this.activeRequestId = requestId;

      emitProgress({
        kind: 'align',
        status: 'aligning',
        jobId: requestId,
        trackId: track.id,
        modelId: resolvedModelId,
        mode,
        percent: 2,
        stageLabel: 'Starting alignment…',
        audioSource,
        gpuLockOwner: 'word-sync',
      });

      const vocabSet = buildVocabSetFromJson(vocabJson);
      const preparedLines: PreparedAlignmentLine[] = parsed.lines.map((ln, idx) =>
        prepareLineForAlignment(idx, ln.text, ln.startMs, ln.endMs, vocabSet)
      );
      const baseByIdx = new Map<number, BaseLyricLineInput>();
      const nextStartByIdx = new Map<number, number | null>();
      for (let i = 0; i < parsed.lines.length; i++) {
        const ln = parsed.lines[i]!;
        baseByIdx.set(i, { index: i, text: ln.text, startMs: ln.startMs, endMs: ln.endMs });
        nextStartByIdx.set(i, i + 1 < parsed.lines.length ? parsed.lines[i + 1]!.startMs : null);
      }

      const mergedByIdx = new Map<number, AlignedLine>();
      const finalResultRef = { ok: false };
      const trackDurationMs = Math.max(
        Math.round((track.duration || 0) * 1000),
        parsed.lines[parsed.lines.length - 1]!.endMs
      );

      try {
        const envStatus = this.customSpawner
          ? null
          : await lyricSyncInstaller.getEnvironment({
              pathsOverride: paths,
              warmWorkerLoaded: this.isWarmWorkerLoaded(),
            });
        if (envStatus && !envStatus.ready) {
          return {
            ok: false,
            error:
              'AI Word-Sync engine or model is not installed. Open Settings → AI Word-Sync to install.',
          };
        }

        const devicePref =
          envStatus?.backend === 'rocm' ? 'rocm' : envStatus?.backend === 'cpu' ? 'cpu' : 'auto';
        const proc = await this.ensureWorker(paths, resolvedModelId, devicePref, engineId, language);

        const finalResult = await new Promise<AlignTrackResult>((resolve) => {
          const sendCmd = () => {
            if (!proc.stdin || proc.stdin.destroyed) {
              resolve({ ok: false, error: 'Alignment worker stdin is unavailable.' });
              return;
            }
            const payload = {
              cmd: 'align',
              requestId,
              audioPath,
              audioSource,
              mode,
              language,
              priorityMs:
                typeof req.priorityMs === 'number' ? Math.max(0, Math.round(req.priorityMs)) : 0,
              lines: preparedLines,
            };
            proc.stdin.write(JSON.stringify(payload) + '\n');
          };

          let commandSent = false;

          this.activeListener = (msg: WorkerMessage) => {
            if (msg.type === 'ready') {
              if (!commandSent) {
                commandSent = true;
                sendCmd();
              }
              return;
            }

            // Discard stale events from preempted requests
            if (msg.requestId && msg.requestId !== requestId) return;

            if (msg.type === 'cancelled') {
              this.activeListener = null;
              resolve({ ok: false, cancelled: true });
              return;
            }

            if (msg.type === 'error') {
              this.activeListener = null;
              resolve({ ok: false, error: msg.error || 'Alignment failed' });
              return;
            }

            if (msg.type === 'window_done') {
              const processed = postprocessAlignedWindow(
                {
                  lines: msg.lines ?? [],
                  rmsDb: msg.rmsDb,
                  rmsStartMs: msg.rmsStartMs,
                  rmsHopMs: msg.rmsHopMs ?? 10,
                  audioSource,
                  pipelineVersion: msg.pipelineVersion,
                  dspProfile: msg.dspProfile,
                },
                baseByIdx,
                nextStartByIdx,
                trackDurationMs
              );
              mergeAlignedWindowsSingleOwner(mergedByIdx, processed);

              const now = Date.now();
              if (now - this.lastEmitAt >= 100 || (msg.progress ?? 0) >= 100) {
                this.lastEmitAt = now;
                emitProgress({
                  kind: 'align',
                  status: 'aligning',
                  jobId: requestId,
                  trackId: track.id,
                  modelId: resolvedModelId,
                  mode,
                  percent: Math.min(99, Math.round(msg.progress ?? 0)),
                  windowIndex: msg.windowIndex ?? 0,
                  totalWindows: msg.totalWindows ?? 1,
                  stageLabel: `Aligning words (${(msg.windowIndex ?? 0) + 1}/${msg.totalWindows ?? 1})…`,
                  windowLines: processed,
                  audioSource,
                });
              }
              return;
            }

            if (msg.type === 'done') {
              this.activeListener = null;
              // Fill any skipped non-vocal lines not emitted by worker
              for (const pl of preparedLines) {
                if (pl.skipped && !mergedByIdx.has(pl.lineIndex)) {
                  mergedByIdx.set(pl.lineIndex, {
                    lineIndex: pl.lineIndex,
                    lrcStartMs: pl.lrcStartMs,
                    startMs: pl.lrcStartMs,
                    endMs: pl.lrcEndMs,
                    speechEndMs: pl.lrcStartMs,
                    confidence: 1,
                    source: 'skipped_nonvocal',
                    words: [],
                  });
                }
              }

              const lines = Array.from(mergedByIdx.values()).sort(
                (a, b) => a.lineIndex - b.lineIndex
              );
              const diag = computeAlignmentDiagnostics(lines);
              const prov = mapLyricAudioSourceToProvenance(audioSource);

              const entry: LyricSyncCacheEntry = {
                version: LYRIC_SYNC_CACHE_VERSION,
                trackId: track.id,
                lrcHash,
                modelId: resolvedModelId,
                mode,
                audioSource,
                createdAt: Date.now(),
                durationMs: msg.durationMs ?? trackDurationMs,
                lines,
                avgConfidence: diag.avgConfidence,
                alignedLineCount: diag.alignedLineCount,
                fallbackLineCount: diag.fallbackLineCount,
                skippedLineCount: diag.skippedLineCount,
                alignmentAudioSource: prov.alignmentAudioSource,
                alignmentAudioDetail: prov.alignmentAudioDetail,
                scoringVersion: LYRIC_SYNC_SCORING_VERSION,
                alignmentEngine: engineId,
                stageCounts: diag.stageCounts,
                lrcFingerprint,
                avgWordConfidence: diag.avgWordConfidence,
                reliableWordRatio: diag.reliableWordRatio,
                ...(msg.pipelineVersion ? { pipelineVersion: msg.pipelineVersion } : {}),
                ...(msg.dspProfile ? { dspProfile: msg.dspProfile } : {}),
                ...(typeof msg.compressedLinesCount === 'number' ? { compressedLinesCount: msg.compressedLinesCount } : {}),
                ...(typeof msg.crushedWordsCount === 'number' ? { crushedWordsCount: msg.crushedWordsCount } : {}),
                ...(typeof msg.edgeClampedCount === 'number' ? { edgeClampedCount: msg.edgeClampedCount } : {}),
                ...(typeof msg.pass2RescuedCount === 'number' ? { pass2RescuedCount: msg.pass2RescuedCount } : {}),
                ...(typeof msg.tailExtendedCount === 'number' ? { tailExtendedCount: msg.tailExtendedCount } : {}),
                ...(typeof msg.medianTailExtMs === 'number' ? { medianTailExtMs: msg.medianTailExtMs } : {}),
                ...(typeof msg.onsetSnappedCount === 'number' ? { onsetSnappedCount: msg.onsetSnappedCount } : {}),
                ...(typeof msg.medianOnsetSnapMs === 'number' ? { medianOnsetSnapMs: msg.medianOnsetSnapMs } : {}),
                ...(typeof msg.energyFallbackCount === 'number' ? { energyFallbackCount: msg.energyFallbackCount } : {}),
                ...(typeof msg.maxLineCps === 'number' ? { maxLineCps: msg.maxLineCps } : {}),
              };
              resolve({ ok: true, entry });
            }
          };

          // Unified warm-reuse vs cold-spawn handshake:
          // send immediately when the worker already emitted 'ready'; otherwise wait for 'ready'.
          if (this.workerReady) {
            commandSent = true;
            sendCmd();
          }
        });
        finalResultRef.ok = Boolean(finalResult.ok);

        if (finalResult.ok && finalResult.entry) {
          await writeCacheEntryAtomic(paths.cacheDir, finalResult.entry);
          emitProgress({
            kind: 'align',
            status: 'done',
            jobId: requestId,
            trackId: track.id,
            modelId: finalResult.entry.modelId,
            mode: finalResult.entry.mode,
            percent: 100,
            stageLabel: `Synced ${finalResult.entry.alignedLineCount} lines`,
            cacheEntry: finalResult.entry,
            audioSource,
          });
        }
        return finalResult;
      } finally {
        if (this.activeRequestId === requestId) {
          this.activeRequestId = null;
        }
        this.activeListener = null;
        releaseGpuLock('word-sync', lockToken);
        if (engineId === 'whisper_v3_hybrid') {
          const runFailed = !finalResultRef.ok;
          if (runFailed || (!req._suppressIdleUnload && !this.batchRunning)) {
            this.unloadWorker();
          }
        } else if (!req._suppressIdleUnload && !this.batchRunning) {
          this.scheduleIdleUnload(idleSec);
        }
      }
    })();

    const flight: ActiveFlight = {
      key: flightKey,
      requestId,
      trackId: track.id,
      promise: runPromise,
      progressListeners,
      cancel: cancelThisFlight,
    };
    this.activeFlight = flight;

    try {
      return await runPromise;
    } finally {
      if (this.activeFlight === flight) {
        this.activeFlight = null;
      }
    }
  }
}

export const lyricSyncService = new LyricSyncService();
