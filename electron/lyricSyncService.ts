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
  buildLyricSyncCacheFilename,
  computeBaseLrcHash,
  LYRIC_SYNC_CACHE_VERSION,
  type AlignedLine,
  type LyricAudioSource,
  type LyricSyncCacheEntry,
  type LyricSyncMode,
  type WordSyncProgressEvent,
} from '../src/audio/lyricSyncTypes.js';
import { parseLrc } from '../src/utils/lrcParser.js';
import { aiStemsManager } from './aiStems.js';
import { isGpuBusy, releaseGpuLock, tryAcquireGpuLock } from './gpuLock.js';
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
  mode?: LyricSyncMode;
  priorityMs?: number;
  force?: boolean;
  isPreCache?: boolean;
  idleVramUnloadSec?: 0 | 90 | 300;
  onProgress?: (ev: WordSyncProgressEvent) => void;
}

export interface AlignTrackResult {
  ok: boolean;
  cancelled?: boolean;
  yielded?: boolean;
  fromCache?: boolean;
  canUpgradeToDryVocals?: boolean;
  entry?: LyricSyncCacheEntry;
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
}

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
  await fsp.mkdir(cacheDir, { recursive: true });
  const filename = buildLyricSyncCacheFilename(entry.trackId, entry.lrcHash);
  const destPath = path.join(cacheDir, filename);
  await assertContainedInRoot(destPath, cacheDir);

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
  };

  const nonce = crypto.randomBytes(6).toString('hex');
  const tmpPath = path.join(cacheDir, `.${filename}.${nonce}.tmp`);
  const fh = await fsp.open(tmpPath, 'w');
  try {
    await fh.writeFile(JSON.stringify(compact), 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fsp.rename(tmpPath, destPath);
  return destPath;
}

export async function readCacheEntry(
  cacheDir: string,
  trackId: string,
  lrcHash: string
): Promise<LyricSyncCacheEntry | null> {
  try {
    const filename = buildLyricSyncCacheFilename(trackId, lrcHash);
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

export class LyricSyncService {
  private worker: ChildProcess | null = null;
  private workerKey: string | null = null;
  private workerReady = false;
  private stdoutBuf = '';
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private activeRequestId: string | null = null;
  private activeListener: ((msg: WorkerMessage) => void) | null = null;
  private lastEmitAt = 0;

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
    const reqId = this.activeRequestId;
    if (!reqId) return false;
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
    return true;
  }

  public shutdownAll(): void {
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
        if (!name.endsWith('.json') && !name.endsWith('.tmp')) continue;
        await fsp.unlink(path.join(paths.cacheDir, name)).catch(() => {});
        cleared += 1;
      }
    } catch {
      // missing cache dir is fine
    }
    return { cleared };
  }

  public async getCached(
    trackId: string,
    lrcHash?: string,
    pathsOverride?: WordSyncPaths
  ): Promise<LyricSyncCacheEntry | null> {
    const paths = pathsOverride ?? getWordSyncPaths();
    if (lrcHash) {
      return readCacheEntry(paths.cacheDir, trackId, lrcHash);
    }
    const lib = await readJsonStore<{ tracks?: AudioTrack[] }>('library', {});
    const track = (lib.tracks ?? []).find((t) => t.id === trackId);
    if (!track) return null;
    const lrc = await readLyricsFile(track.id, track.lrcPath);
    if (!lrc?.content) return null;
    const parsed = parseLrc(lrc.content, lrc.source);
    if (!parsed.lines.length) return null;
    const hash = computeBaseLrcHash(parsed.lines);
    return readCacheEntry(paths.cacheDir, track.id, hash);
  }

  private async ensureWorker(
    paths: WordSyncPaths,
    modelId: string,
    devicePref: 'auto' | 'rocm' | 'cpu'
  ): Promise<ChildProcess> {
    const key = `${paths.venvPython}|${modelId}|${devicePref}`;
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

    const pyArgs = ['-u', scriptPath, '--model-dir', modelDir, '--device', devicePref, '--serve'];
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
    const modelId = lyricSyncInstaller.getActiveModelId();
    const spec = getModelSpecById(modelId);
    const mode: LyricSyncMode = req.mode ?? 'balanced';
    const idleSec: 0 | 90 | 300 = req.idleVramUnloadSec ?? 90;

    // 1. Resolve track, .lrc & audio source strictly from trusted local library/cache
    let track: AudioTrack;
    let rawLrc: string;
    let audioPath: string;
    let audioSource: LyricAudioSource;
    let hasDryVocals = false;
    let vocabJson: Record<string, number> | null = null;

    if (opts?.resolvedTrackOverride) {
      track = opts.resolvedTrackOverride.track;
      rawLrc = opts.resolvedTrackOverride.rawLrc;
      audioPath = opts.resolvedTrackOverride.audioPath;
      audioSource = opts.resolvedTrackOverride.audioSource;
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
      if (stems?.cached && stems.dryVocalsPath) {
        audioPath = stems.dryVocalsPath;
        audioSource = 'vocals_dry';
        hasDryVocals = true;
      } else if (stems?.cached && stems.vocalsPath) {
        audioPath = stems.vocalsPath;
        audioSource = 'vocals';
      } else {
        audioPath = track.filePath;
        audioSource = 'bandpass_mix';
      }

      try {
        const vocabPath = path.join(paths.modelsDir, modelId, 'vocab.json');
        const rawVocab = await fsp.readFile(vocabPath, 'utf8');
        vocabJson = JSON.parse(rawVocab) as Record<string, number>;
      } catch {
        vocabJson = null;
      }
    }

    const parsed = parseLrc(rawLrc, 'sidecar');
    if (!parsed.synced || parsed.lines.length === 0) {
      return { ok: false, error: 'Track lyrics must be line-synced (.LRC) for forced alignment.' };
    }

    const lrcHash = computeBaseLrcHash(parsed.lines);
    if (!req.force) {
      const cached = await readCacheEntry(paths.cacheDir, track.id, lrcHash);
      if (cached) {
        const canUpgrade = cached.audioSource === 'bandpass_mix' && hasDryVocals;
        return {
          ok: true,
          fromCache: true,
          canUpgradeToDryVocals: canUpgrade,
          entry: cached,
        };
      }
    }

    // Background pre-cache yields cleanly to active GPU jobs
    if (req.isPreCache && isGpuBusy()) {
      return { ok: false, yielded: true, error: 'GPU busy; deferred pre-cache.' };
    }

    // Immediate preemption of any running alignment job
    if (this.activeRequestId) {
      this.cancelAlign();
    }

    const lockToken = `word-sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (!tryAcquireGpuLock('word-sync', lockToken)) {
      return { ok: false, yielded: true, error: 'Another GPU task is currently running.' };
    }

    this.clearIdleTimer();
    const requestId = `align_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    this.activeRequestId = requestId;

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
          error: 'AI Word-Sync engine or model is not installed. Open Settings → AI Word-Sync to install.',
        };
      }

      const devicePref =
        envStatus?.backend === 'rocm' ? 'rocm' : envStatus?.backend === 'cpu' ? 'cpu' : 'auto';
      const proc = await this.ensureWorker(paths, spec?.id ?? modelId, devicePref);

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
            priorityMs: typeof req.priorityMs === 'number' ? Math.max(0, Math.round(req.priorityMs)) : 0,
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
              },
              baseByIdx,
              nextStartByIdx,
              trackDurationMs
            );
            mergeAlignedWindowsSingleOwner(mergedByIdx, processed);

            const now = Date.now();
            if (req.onProgress && (now - this.lastEmitAt >= 100 || (msg.progress ?? 0) >= 100)) {
              this.lastEmitAt = now;
              req.onProgress({
                kind: 'align',
                status: 'aligning',
                jobId: requestId,
                trackId: track.id,
                modelId: spec?.id ?? modelId,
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

            const lines = Array.from(mergedByIdx.values()).sort((a, b) => a.lineIndex - b.lineIndex);
            const alignedLines = lines.filter((l) => l.source === 'aligned');
            const fallbackCount = lines.filter((l) => l.source === 'fallback_linear').length;
            const skippedCount = lines.filter((l) => l.source === 'skipped_nonvocal').length;
            const avgConf =
              alignedLines.length > 0
                ? Math.round(
                    (alignedLines.reduce((a, b) => a + b.confidence, 0) / alignedLines.length) * 1000
                  ) / 1000
                : 0;

            const entry: LyricSyncCacheEntry = {
              version: LYRIC_SYNC_CACHE_VERSION,
              trackId: track.id,
              lrcHash,
              modelId: spec?.id ?? modelId,
              mode,
              audioSource,
              createdAt: Date.now(),
              durationMs: msg.durationMs ?? trackDurationMs,
              lines,
              avgConfidence: avgConf,
              alignedLineCount: alignedLines.length,
              fallbackLineCount: fallbackCount,
              skippedLineCount: skippedCount,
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

      if (finalResult.ok && finalResult.entry) {
        await writeCacheEntryAtomic(paths.cacheDir, finalResult.entry);
        req.onProgress?.({
          kind: 'align',
          status: 'done',
          jobId: requestId,
          trackId: track.id,
          modelId: finalResult.entry.modelId,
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
      this.scheduleIdleUnload(idleSec);
    }
  }
}

export const lyricSyncService = new LyricSyncService();
