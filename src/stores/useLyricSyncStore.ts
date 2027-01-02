import { create } from 'zustand';
import {
  buildAlignmentCacheKey,
  DEFAULT_AI_WORD_SYNC_SETTINGS,
  EMPTY_BATCH_ALIGNMENT_STATE,
  resolveAlignmentEngine,
  sanitizeAiWordSyncSettings,
  type AiWordSyncSettings,
  type AlignedLine,
  type AlignmentEngineId,
  type BatchAlignmentState,
  type DeleteWordSyncCacheResult,
  type DeleteWordSyncCacheScope,
  type EngineAvailabilityReport,
  type HybridLanguagePref,
  type LyricSyncCacheEntry,
  type LyricSyncDefaultMode,
  type LyricSyncMode,
  type TrackAlignmentState,
  type WordSyncEnvironmentStatus,
  type WordSyncProgressEvent,
  type WordSyncProvenanceSummary,
} from '../audio/lyricSyncTypes';
import { vaultApi } from '../utils/vaultBridge';

const MAX_SETUP_LOGS = 200;

export interface EnsureTrackAlignedOptions {
  lrcHash?: string | null;
  priorityMs?: number;
  force?: boolean;
  mode?: LyricSyncMode;
  engineId?: AlignmentEngineId;
  hasSyncedLyrics?: boolean;
  audioSourcePreference?: 'auto' | 'full_mix';
  allowDowngradeToFullMix?: boolean;
}

export interface EnsureTrackAlignedResult {
  ok: boolean;
  fromCache?: boolean;
  cancelled?: boolean;
  yielded?: boolean;
  notInstalled?: boolean;
  downgradeBlocked?: boolean;
  error?: string;
}

// Module-level deduplication map keyed by (trackId, modelId, mode, lrcHash)
// so rapid double-clicks or StrictMode effects attach to the exact same flight.
const inFlightEnsureByKey = new Map<string, Promise<EnsureTrackAlignedResult>>();

interface LyricSyncState {
  settings: AiWordSyncSettings;
  env: WordSyncEnvironmentStatus | null;
  loadingEnv: boolean;
  provenanceSummary: WordSyncProvenanceSummary | null;
  engineAvailability: EngineAvailabilityReport | null;
  compareModalTrackId: string | null;
  setupProgress: WordSyncProgressEvent | null;
  setupLogs: string[];
  alignProgressByTrack: Record<string, WordSyncProgressEvent>;
  trackStateByTrack: Record<string, TrackAlignmentState>;
  batchState: BatchAlignmentState;
  cacheByTrack: Record<string, LyricSyncCacheEntry>;
  entriesByTrackEngine: Record<
    string,
    { mms_300m?: LyricSyncCacheEntry; whisper_v3_hybrid?: LyricSyncCacheEntry }
  >;
  preferredEngineByTrack: Record<string, AlignmentEngineId>;
  streamingLinesByTrack: Record<string, AlignedLine[]>;
  canUpgradeDryByTrack: Record<string, boolean>;
  trackSyncModeOverride: Record<string, LyricSyncDefaultMode>;
  retimeDeltasByTrack: Record<string, Record<number, number>>;
  subscribed: boolean;
  unsubscribeProgress: (() => void) | null;

  hydrate: () => Promise<void>;
  initSubscription: () => void;
  updateSettings: (patch: Partial<AiWordSyncSettings>) => Promise<void>;
  refreshEnvironment: () => Promise<WordSyncEnvironmentStatus | null>;
  refreshProvenance: (trackIds?: string[]) => Promise<WordSyncProvenanceSummary | null>;
  refreshEngineAvailability: (forceRefresh?: boolean) => Promise<EngineAvailabilityReport | null>;
  downloadHybridModels: () => Promise<{ ok: boolean; error?: string }>;
  loadTrackEngines: (trackId: string, lrcHash?: string) => Promise<void>;
  setActiveEngineForTrack: (trackId: string, engineId: AlignmentEngineId) => void;
  openCompareModal: (trackId: string) => void;
  closeCompareModal: () => void;
  installEngine: (opts?: { backend?: 'auto' | 'rocm' | 'cpu'; modelId?: string }) => Promise<{
    ok: boolean;
    error?: string;
    canFallbackToCpu?: boolean;
  }>;
  downloadModel: (modelId: string) => Promise<{ ok: boolean; error?: string }>;
  setActiveModel: (modelId: string) => Promise<void>;
  deleteModel: (modelId: string) => Promise<{ ok: boolean; error?: string }>;
  uninstallEngine: () => Promise<void>;
  cancelJob: () => Promise<boolean>;
  clearCache: () => Promise<{ cleared: number }>;
  deleteWordSyncCache: (
    trackId: string,
    scope?: DeleteWordSyncCacheScope
  ) => Promise<DeleteWordSyncCacheResult>;
  unloadWorker: () => Promise<boolean>;
  loadCachedForTrack: (
    trackId: string,
    lrcHash?: string,
    filter?: { modelId?: string; mode?: LyricSyncMode; engineId?: AlignmentEngineId }
  ) => Promise<LyricSyncCacheEntry | null>;
  alignTrack: (
    trackId: string,
    opts?: {
      engineId?: AlignmentEngineId;
      language?: HybridLanguagePref;
      mode?: LyricSyncMode;
      priorityMs?: number;
      force?: boolean;
      forceRegenerate?: boolean;
      isPreCache?: boolean;
      preferRawVocals?: boolean;
      audioSourcePreference?: 'auto' | 'full_mix';
      allowDowngradeToFullMix?: boolean;
    }
  ) => Promise<{
    ok: boolean;
    cancelled?: boolean;
    yielded?: boolean;
    fromCache?: boolean;
    downgradeBlocked?: boolean;
    error?: string;
  }>;
  alignTrackBothEngines: (
    trackId: string,
    opts?: { force?: boolean; priorityMs?: number }
  ) => Promise<{ ok: boolean; errors: string[] }>;
  ensureTrackAligned: (
    trackId: string,
    opts?: EnsureTrackAlignedOptions
  ) => Promise<EnsureTrackAlignedResult>;
  switchTrackSyncMode: (
    trackId: string,
    mode: LyricSyncDefaultMode,
    opts?: EnsureTrackAlignedOptions
  ) => Promise<EnsureTrackAlignedResult | void>;
  cancelAlign: () => Promise<boolean>;
  preCacheNextTrackIfEnabled: (nextTrackId: string | null | undefined) => Promise<void>;
  enqueueBatchAlignment: (
    trackIds: string[],
    opts?: {
      engineId?: AlignmentEngineId;
      language?: HybridLanguagePref;
      mode?: LyricSyncMode;
      force?: boolean;
      preferRawVocals?: boolean;
      allowDowngradeToFullMix?: boolean;
      label?: string;
    }
  ) => Promise<{ ok: boolean; enqueued: number; error?: string }>;
  cancelBatchAlignment: () => Promise<boolean>;
  clearCompletedBatch: () => Promise<void>;
  refreshBatchStatus: () => Promise<BatchAlignmentState | null>;
  setTrackSyncMode: (trackId: string, mode: LyricSyncDefaultMode) => void;
  getEffectiveSyncMode: (trackId: string) => LyricSyncDefaultMode;
  setLineRetimeDelta: (trackId: string, lineIndex: number, deltaMs: number) => void;
  clearRetimeDeltas: (trackId: string) => void;
  activeDualRun: {
    trackId: string;
    step: 1 | 2;
    totalSteps: 2;
    engineId: AlignmentEngineId;
    stageLabel: string;
    percent: number;
    startedAt: number;
    error?: string | null;
  } | null;
}

function mergeStreamingLines(prev: AlignedLine[] | undefined, incoming: AlignedLine[]): AlignedLine[] {
  const map = new Map<number, AlignedLine>();
  if (prev) {
    for (const ln of prev) {
      map.set(ln.lineIndex, ln);
    }
  }
  for (const ln of incoming) {
    map.set(ln.lineIndex, ln);
  }
  return Array.from(map.values()).sort((a, b) => a.lineIndex - b.lineIndex);
}

function makeTrackState(
  trackId: string,
  patch: Partial<TrackAlignmentState> & { status: TrackAlignmentState['status'] },
  prev?: TrackAlignmentState
): TrackAlignmentState {
  return {
    trackId,
    cacheKey: patch.cacheKey !== undefined ? patch.cacheKey : (prev?.cacheKey ?? null),
    percent: patch.percent !== undefined ? patch.percent : (prev?.percent ?? 0),
    stageLabel: patch.stageLabel !== undefined ? patch.stageLabel : (prev?.stageLabel ?? null),
    error: patch.error !== undefined ? patch.error : null,
    reason: patch.reason !== undefined ? patch.reason : null,
    audioSource: patch.audioSource ?? prev?.audioSource,
    modelId: patch.modelId ?? prev?.modelId,
    mode: patch.mode ?? prev?.mode,
    waitingForGpuOwner:
      patch.waitingForGpuOwner !== undefined ? patch.waitingForGpuOwner : null,
    fromCache: patch.fromCache !== undefined ? patch.fromCache : prev?.fromCache,
    updatedAt: Date.now(),
    status: patch.status,
  };
}

export const useLyricSyncStore = create<LyricSyncState>((set, get) => ({
  settings: { ...DEFAULT_AI_WORD_SYNC_SETTINGS },
  env: null,
  loadingEnv: false,
  provenanceSummary: null,
  engineAvailability: null,
  compareModalTrackId: null,
  activeDualRun: null,
  setupProgress: null,
  setupLogs: [],
  alignProgressByTrack: {},
  trackStateByTrack: {},
  batchState: { ...EMPTY_BATCH_ALIGNMENT_STATE },
  // Strict per-track keying. Cross-track lyric leakage (singing Song A's
  // timestamps over Song B's audio) is the kind of bug that makes users
  // question their own sanity before blaming our code.
  cacheByTrack: {},
  entriesByTrackEngine: {},
  preferredEngineByTrack: {},
  // DO NOT aggressively cap the trailing in-flight line while lines are
  // still streaming out of the Python worker. Let the poor bastard finish
  // arriving before the pacer starts swinging a baseball bat at it, or
  // the UI twitches like it shotgunned four energy drinks on an empty stomach.
  streamingLinesByTrack: {},
  canUpgradeDryByTrack: {},
  trackSyncModeOverride: {},
  // Manual user overrides are sacred ground. Any consumer combining this
  // with `wordTimingPacer` MUST pace first and apply `retimeDeltas` AFTER —
  // otherwise the robot quietly pisses over human handiwork.
  retimeDeltasByTrack: {},
  subscribed: false,
  unsubscribeProgress: null,

  // Legacy persisted settings JSON won't know `timingPacingMode` exists.
  // Merge defaults defensively when hydrating saved settings so old configs
  // survive upgrades instead of crashing with `undefined is not a valid mode`.
  hydrate: async () => {
    try {
      const saved = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
      const settings = sanitizeAiWordSyncSettings(saved?.aiWordSync);
      set({ settings });
      if (vaultApi.isElectron && settings.activeModelId) {
        void vaultApi.lyricsSync.setActiveModel(settings.activeModelId).catch(() => {});
      }
    } catch {
      set({ settings: { ...DEFAULT_AI_WORD_SYNC_SETTINGS } });
    }
    await get().refreshEnvironment();
    await get().refreshBatchStatus();
  },

  initSubscription: () => {
    if (get().subscribed) return;
    const unsub = vaultApi.lyricsSync.onProgress((ev) => {
      if (ev.kind === 'setup' || ev.kind === 'download') {
        set((state) => {
          const nextLogs = ev.logLine
            ? [...state.setupLogs, ev.logLine].slice(-MAX_SETUP_LOGS)
            : state.setupLogs;
          return {
            setupProgress: ev,
            setupLogs: nextLogs,
          };
        });
        if (ev.status === 'ready' || ev.status === 'error' || ev.status === 'cancelled') {
          void get().refreshEnvironment();
        }
        return;
      }

      if (ev.kind === 'batch' && ev.batchState) {
        const nextBatch = ev.batchState;
        set((state) => {
          const nextTrackStates = { ...state.trackStateByTrack };
          for (const item of nextBatch.items) {
            const prev = nextTrackStates[item.trackId];
            if (item.status === 'queued') {
              nextTrackStates[item.trackId] = makeTrackState(
                item.trackId,
                {
                  status: 'queued',
                  percent: item.percent,
                  stageLabel: nextBatch.pausedForGpu
                    ? 'Queued (Waiting for GPU)…'
                    : 'Queued in batch…',
                  waitingForGpuOwner: nextBatch.pausedForGpu ? nextBatch.gpuOwner : null,
                },
                prev
              );
            } else if (item.status === 'aligning') {
              nextTrackStates[item.trackId] = makeTrackState(
                item.trackId,
                {
                  status: 'aligning',
                  percent: item.percent,
                  stageLabel: `Aligning words (${item.percent}%)…`,
                  waitingForGpuOwner: null,
                  audioSource: item.audioSource,
                },
                prev
              );
            } else if (item.status === 'error') {
              nextTrackStates[item.trackId] = makeTrackState(
                item.trackId,
                {
                  status: 'error',
                  percent: 0,
                  error: item.error || 'Batch alignment failed.',
                  stageLabel: null,
                },
                prev
              );
            }
          }
          return {
            batchState: nextBatch,
            trackStateByTrack: nextTrackStates,
          };
        });
        if (!nextBatch.active && nextBatch.finishedAt) {
          void get().refreshProvenance();
        }
        return;
      }

      if (ev.kind === 'align' && ev.trackId) {
        const tid = ev.trackId;
        set((state) => {
          const nextDualRun =
            state.activeDualRun && state.activeDualRun.trackId === tid
              ? {
                  ...state.activeDualRun,
                  stageLabel: ev.stageLabel || state.activeDualRun.stageLabel,
                  percent: Math.max(0, Math.min(100, Math.round(ev.percent ?? state.activeDualRun.percent))),
                  ...(ev.status === 'error' && ev.error ? { error: ev.error } : {}),
                }
              : state.activeDualRun;
          const nextAlign = { ...state.alignProgressByTrack, [tid]: ev };
          const nextStreaming = ev.windowLines?.length
            ? {
                ...state.streamingLinesByTrack,
                [tid]: mergeStreamingLines(state.streamingLinesByTrack[tid], ev.windowLines),
              }
            : state.streamingLinesByTrack;
          const nextCache = ev.cacheEntry
            ? { ...state.cacheByTrack, [tid]: ev.cacheEntry }
            : state.cacheByTrack;
          const nextByEng = ev.cacheEntry
            ? {
                ...state.entriesByTrackEngine,
                [tid]: {
                  ...(state.entriesByTrackEngine[tid] ?? {}),
                  [resolveAlignmentEngine(ev.cacheEntry)]: ev.cacheEntry,
                },
              }
            : state.entriesByTrackEngine;
          const nextUpgrade =
            ev.status === 'done' && ev.audioSource && ev.audioSource !== 'bandpass_mix'
              ? { ...state.canUpgradeDryByTrack, [tid]: false }
              : state.canUpgradeDryByTrack;

          const prevTrackState = state.trackStateByTrack[tid];
          let nextTrackState: TrackAlignmentState;
          if (ev.status === 'queued') {
            nextTrackState = makeTrackState(
              tid,
              {
                status: 'queued',
                percent: 0,
                stageLabel: ev.stageLabel || 'Queued (Waiting for GPU)…',
                waitingForGpuOwner: ev.gpuLockOwner ?? 'ai-stems',
                audioSource: ev.audioSource,
                modelId: ev.modelId,
                mode: ev.mode,
              },
              prevTrackState
            );
          } else if (ev.status === 'done' && ev.cacheEntry) {
            const isCachedHit = ev.stageLabel === 'Cached';
            nextTrackState = makeTrackState(
              tid,
              {
                status: isCachedHit ? 'cached' : 'ready',
                percent: 100,
                stageLabel: ev.stageLabel || 'Synced',
                audioSource: ev.cacheEntry.audioSource,
                modelId: ev.cacheEntry.modelId,
                mode: ev.cacheEntry.mode,
                fromCache: isCachedHit,
                cacheKey: buildAlignmentCacheKey({
                  trackId: tid,
                  audioSource: ev.cacheEntry.audioSource,
                  modelId: ev.cacheEntry.modelId,
                  alignmentMode: ev.cacheEntry.mode,
                  lrcHash: ev.cacheEntry.lrcHash,
                }),
              },
              prevTrackState
            );
          } else if (ev.status === 'error') {
            nextTrackState = makeTrackState(
              tid,
              {
                status: 'error',
                percent: 0,
                error: ev.error || 'AI alignment failed.',
                stageLabel: null,
              },
              prevTrackState
            );
          } else {
            nextTrackState = makeTrackState(
              tid,
              {
                status: 'aligning',
                percent: Math.max(0, Math.min(99, Math.round(ev.percent))),
                stageLabel: ev.stageLabel || 'Aligning words…',
                waitingForGpuOwner: null,
                audioSource: ev.audioSource,
                modelId: ev.modelId,
                mode: ev.mode,
              },
              prevTrackState
            );
          }

          const nextTrackStates = { ...state.trackStateByTrack, [tid]: nextTrackState };

          // Clear raw streaming buffer once full cache entry lands
          if (ev.status === 'done' && ev.cacheEntry) {
            const copyStream = { ...nextStreaming };
            delete copyStream[tid];
            return {
              activeDualRun: nextDualRun,
              alignProgressByTrack: nextAlign,
              trackStateByTrack: nextTrackStates,
              streamingLinesByTrack: copyStream,
              cacheByTrack: nextCache,
              entriesByTrackEngine: nextByEng,
              canUpgradeDryByTrack: nextUpgrade,
            };
          }
          return {
            activeDualRun: nextDualRun,
            alignProgressByTrack: nextAlign,
            trackStateByTrack: nextTrackStates,
            streamingLinesByTrack: nextStreaming,
            cacheByTrack: nextCache,
            entriesByTrackEngine: nextByEng,
            canUpgradeDryByTrack: nextUpgrade,
          };
        });
      }
    });
    set({ subscribed: true, unsubscribeProgress: unsub });
  },

  updateSettings: async (patch) => {
    const merged = sanitizeAiWordSyncSettings({ ...get().settings, ...patch });
    set({ settings: merged });
    if (patch.activeModelId && vaultApi.isElectron) {
      await vaultApi.lyricsSync.setActiveModel(merged.activeModelId).catch(() => {});
    }
    try {
      const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
      await vaultApi.storage.write('settings', {
        ...(prev && typeof prev === 'object' ? prev : {}),
        aiWordSync: merged,
      });
    } catch {
      // ignore storage write failures in ephemeral previews
    }
  },

  refreshEnvironment: async () => {
    set({ loadingEnv: true });
    try {
      const env = await vaultApi.lyricsSync.getEnvironment();
      set({ env, loadingEnv: false });
      return env;
    } catch {
      set({ loadingEnv: false });
      return null;
    }
  },

  refreshProvenance: async (trackIds) => {
    try {
      const summary = await vaultApi.lyricsSync.getProvenance(trackIds);
      set({ provenanceSummary: summary });
      return summary;
    } catch {
      return null;
    }
  },

  refreshEngineAvailability: async (forceRefresh) => {
    try {
      const report = await vaultApi.lyricsSync.getEngineAvailability(forceRefresh);
      set({ engineAvailability: report });
      return report;
    } catch {
      return null;
    }
  },

  downloadHybridModels: async () => {
    set({
      setupProgress: {
        kind: 'download',
        status: 'downloading',
        percent: 2,
        stageLabel: 'Starting Whisper v3 Hybrid model download…',
      },
    });
    try {
      const res = await vaultApi.lyricsSync.installHybridModels();
      if (!res.ok) {
        const errMsg = res.error || 'Hybrid model download failed.';
        set({
          setupProgress: {
            kind: 'download',
            status: 'error',
            percent: 0,
            stageLabel: 'Hybrid model download failed',
            error: errMsg,
          },
        });
      }
      await get().refreshEngineAvailability(true);
      return res;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      set({
        setupProgress: {
          kind: 'download',
          status: 'error',
          percent: 0,
          stageLabel: 'Hybrid model download failed',
          error: errMsg,
        },
      });
      await get().refreshEngineAvailability(true);
      return { ok: false, error: errMsg };
    }
  },

  loadTrackEngines: async (trackId, lrcHash) => {
    if (!trackId) return;
    try {
      const pref = get().preferredEngineByTrack[trackId] ?? get().settings.defaultAlignmentEngine;
      const res = await vaultApi.lyricsSync.getTrackEngines(trackId, {
        lrcHash,
        preferredEngine: pref,
      });
      set((state) => {
        const nextByEng = {
          ...state.entriesByTrackEngine,
          [trackId]: { ...res.entries },
        };
        const chosen = res.entries[res.activeEngine] ?? state.cacheByTrack[trackId];
        return {
          entriesByTrackEngine: nextByEng,
          ...(chosen ? { cacheByTrack: { ...state.cacheByTrack, [trackId]: chosen } } : {}),
        };
      });
    } catch {
      // ignore read errors
    }
  },

  setActiveEngineForTrack: (trackId, engineId) => {
    if (!trackId) return;
    set((state) => {
      const slot = state.entriesByTrackEngine[trackId]?.[engineId];
      return {
        preferredEngineByTrack: {
          ...state.preferredEngineByTrack,
          [trackId]: engineId,
        },
        ...(slot ? { cacheByTrack: { ...state.cacheByTrack, [trackId]: slot } } : {}),
      };
    });
  },

  openCompareModal: (trackId) => set({ compareModalTrackId: trackId }),
  closeCompareModal: () => set({ compareModalTrackId: null }),

  alignTrackBothEngines: async (trackId, opts) => {
    const errors: string[] = [];
    const startedAt = Date.now();
    set({
      activeDualRun: {
        trackId,
        step: 1,
        totalSteps: 2,
        engineId: 'mms_300m',
        stageLabel: 'Step 1/2: Aligning with MMS-300M…',
        percent: 2,
        startedAt,
      },
    });
    try {
      const r1 = await get().alignTrack(trackId, {
        engineId: 'mms_300m',
        force: opts?.force,
        priorityMs: opts?.priorityMs,
        preferRawVocals: true,
      });
      if (!r1.ok && !r1.cancelled) {
        errors.push(`MMS-300M: ${r1.error || 'failed'}`);
      }
      if (r1.cancelled) {
        return { ok: false, errors: ['Cancelled during MMS-300M step.'] };
      }

      set({
        activeDualRun: {
          trackId,
          step: 2,
          totalSteps: 2,
          engineId: 'whisper_v3_hybrid',
          stageLabel: 'Step 2/2: Aligning with Whisper v3 Hybrid…',
          percent: 2,
          startedAt,
        },
      });
      const r2 = await get().alignTrack(trackId, {
        engineId: 'whisper_v3_hybrid',
        force: opts?.force,
        priorityMs: opts?.priorityMs,
        preferRawVocals: true,
        language: get().settings.hybridLanguage,
      });
      if (!r2.ok && !r2.cancelled) {
        errors.push(`Whisper v3 Hybrid: ${r2.error || 'failed'}`);
      }
      await get().loadTrackEngines(trackId);
      void get().refreshProvenance();
      return { ok: errors.length === 0, errors };
    } finally {
      set({ activeDualRun: null });
    }
  },

  installEngine: async (opts) => {
    set({
      setupLogs: [],
      setupProgress: {
        kind: 'setup',
        status: 'installing',
        stageIndex: 1,
        stageTotal: 4,
        stageLabel: 'Preparing isolated Python environment…',
        percent: 2,
      },
    });
    const res = await vaultApi.lyricsSync.installEngine({
      backend: opts?.backend ?? 'auto',
      modelId: opts?.modelId ?? get().settings.activeModelId,
    });
    await get().refreshEnvironment();
    return res;
  },

  downloadModel: async (modelId) => {
    set({
      setupProgress: {
        kind: 'download',
        status: 'downloading',
        modelId,
        stageIndex: 3,
        stageTotal: 4,
        stageLabel: 'Starting model download…',
        percent: 0,
      },
    });
    const res = await vaultApi.lyricsSync.downloadModel(modelId);
    await get().refreshEnvironment();
    return res;
  },

  setActiveModel: async (modelId) => {
    await get().updateSettings({ activeModelId: modelId });
    await get().refreshEnvironment();
  },

  deleteModel: async (modelId) => {
    const res = await vaultApi.lyricsSync.deleteModel(modelId);
    await get().refreshEnvironment();
    return res;
  },

  uninstallEngine: async () => {
    await vaultApi.lyricsSync.uninstallEngine();
    set({
      setupProgress: null,
      setupLogs: [],
      cacheByTrack: {},
      streamingLinesByTrack: {},
      canUpgradeDryByTrack: {},
      trackStateByTrack: {},
      batchState: { ...EMPTY_BATCH_ALIGNMENT_STATE },
    });
    await get().refreshEnvironment();
  },

  cancelJob: async () => {
    return vaultApi.lyricsSync.cancelJob();
  },

  clearCache: async () => {
    const res = await vaultApi.lyricsSync.clearCache();
    set({
      cacheByTrack: {},
      streamingLinesByTrack: {},
      canUpgradeDryByTrack: {},
      trackStateByTrack: {},
    });
    await get().refreshEnvironment();
    return res;
  },

  deleteWordSyncCache: async (trackId, scope = 'all') => {
    if (!trackId) return { ok: false, deleted: [], error: 'Missing track ID.' };
    const res = await vaultApi.lyricsSync.deleteWordSyncCache(trackId, scope);
    if (res.ok) {
      set((state) => {
        const nextCache = { ...state.cacheByTrack };
        const nextStreaming = { ...state.streamingLinesByTrack };
        const nextEntriesByEngine = { ...state.entriesByTrackEngine };
        const nextTrackState = { ...state.trackStateByTrack };
        const nextCanUpgrade = { ...state.canUpgradeDryByTrack };
        const existingEngines = { ...(nextEntriesByEngine[trackId] ?? {}) };

        if (scope === 'all') {
          delete nextCache[trackId];
          delete nextStreaming[trackId];
          delete nextEntriesByEngine[trackId];
          delete nextTrackState[trackId];
          delete nextCanUpgrade[trackId];
        } else {
          const targetEng: AlignmentEngineId = scope === 'hybrid' ? 'whisper_v3_hybrid' : 'mms_300m';
          delete existingEngines[targetEng];
          nextEntriesByEngine[trackId] = existingEngines;

          const activeEntry = nextCache[trackId];
          if (activeEntry && resolveAlignmentEngine(activeEntry) === targetEng) {
            const fallbackEng: AlignmentEngineId =
              targetEng === 'whisper_v3_hybrid' ? 'mms_300m' : 'whisper_v3_hybrid';
            if (existingEngines[fallbackEng]) {
              nextCache[trackId] = existingEngines[fallbackEng]!;
            } else {
              delete nextCache[trackId];
              delete nextStreaming[trackId];
              delete nextTrackState[trackId];
            }
          }
        }

        return {
          cacheByTrack: nextCache,
          streamingLinesByTrack: nextStreaming,
          entriesByTrackEngine: nextEntriesByEngine,
          trackStateByTrack: nextTrackState,
          canUpgradeDryByTrack: nextCanUpgrade,
        };
      });
      await get().refreshProvenance().catch(() => {});
    }
    return res;
  },

  unloadWorker: async () => {
    const ok = await vaultApi.lyricsSync.unloadWorker();
    await get().refreshEnvironment();
    return ok;
  },

  loadCachedForTrack: async (trackId, lrcHash, filter) => {
    if (!trackId) return null;
    try {
      const { settings, env } = get();
      const effectiveFilter = filter ?? {
        modelId: env?.activeModelId || settings.activeModelId,
        mode: settings.alignmentMode,
      };
      const entry = await vaultApi.lyricsSync.getCached(trackId, lrcHash, effectiveFilter);
      if (entry) {
        set((state) => ({
          cacheByTrack: { ...state.cacheByTrack, [trackId]: entry },
          trackStateByTrack: {
            ...state.trackStateByTrack,
            [trackId]: makeTrackState(
              trackId,
              {
                status: 'cached',
                percent: 100,
                stageLabel: 'Cached',
                audioSource: entry.audioSource,
                modelId: entry.modelId,
                mode: entry.mode,
                fromCache: true,
                cacheKey: buildAlignmentCacheKey({
                  trackId,
                  audioSource: entry.audioSource,
                  modelId: entry.modelId,
                  alignmentMode: entry.mode,
                  lrcHash: entry.lrcHash,
                }),
              },
              state.trackStateByTrack[trackId]
            ),
          },
        }));
      }
      return entry;
    } catch {
      return null;
    }
  },

  alignTrack: async (trackId, opts) => {
    if (!trackId) return { ok: false, error: 'Missing track ID.' };
    const { settings } = get();
    const mode = opts?.mode ?? settings.alignmentMode;
    try {
      const res = await vaultApi.lyricsSync.alignTrack({
        trackId,
        engineId: opts?.engineId ?? settings.defaultAlignmentEngine,
        language: opts?.language ?? settings.hybridLanguage,
        mode,
        priorityMs: opts?.priorityMs,
        force: opts?.force,
        forceRegenerate: opts?.forceRegenerate,
        isPreCache: opts?.isPreCache,
        idleVramUnloadSec: settings.idleVramUnloadSec,
        preferRawVocals: opts?.preferRawVocals ?? settings.preferRawVocals,
        audioSourcePreference: opts?.audioSourcePreference,
        allowDowngradeToFullMix: opts?.allowDowngradeToFullMix,
      });

      if (res.ok && res.entry) {
        const entryEngine = resolveAlignmentEngine(res.entry);
        set((state) => ({
          cacheByTrack: { ...state.cacheByTrack, [trackId]: res.entry! },
          entriesByTrackEngine: {
            ...state.entriesByTrackEngine,
            [trackId]: {
              ...(state.entriesByTrackEngine[trackId] ?? {}),
              [entryEngine]: res.entry!,
            },
          },
          canUpgradeDryByTrack: {
            ...state.canUpgradeDryByTrack,
            [trackId]: Boolean(res.canUpgradeToRawVocals || res.canUpgradeToDryVocals),
          },
          trackStateByTrack: {
            ...state.trackStateByTrack,
            [trackId]: makeTrackState(
              trackId,
              {
                status: res.fromCache ? 'cached' : 'ready',
                percent: 100,
                stageLabel: res.fromCache
                  ? 'Cached'
                  : `Synced ${res.entry!.alignedLineCount} lines`,
                audioSource: res.entry!.audioSource,
                modelId: res.entry!.modelId,
                mode: res.entry!.mode,
                fromCache: Boolean(res.fromCache),
                cacheKey: buildAlignmentCacheKey({
                  trackId,
                  audioSource: res.entry!.audioSource,
                  modelId: res.entry!.modelId,
                  alignmentMode: res.entry!.mode,
                  lrcHash: res.entry!.lrcHash,
                }),
              },
              state.trackStateByTrack[trackId]
            ),
          },
          streamingLinesByTrack: (() => {
            const copy = { ...state.streamingLinesByTrack };
            delete copy[trackId];
            return copy;
          })(),
        }));
      } else if (!opts?.isPreCache) {
        if (res.yielded) {
          set((state) => ({
            trackStateByTrack: {
              ...state.trackStateByTrack,
              [trackId]: makeTrackState(
                trackId,
                {
                  status: 'queued',
                  percent: 0,
                  stageLabel: 'Queued (Waiting for GPU)…',
                  waitingForGpuOwner: state.env?.gpuLockOwner ?? 'ai-stems',
                  mode,
                },
                state.trackStateByTrack[trackId]
              ),
            },
          }));
        } else if (!res.cancelled) {
          const isFallback =
            typeof res.error === 'string' &&
            (res.error.includes('No lyrics') ||
              res.error.includes('must be line-synced') ||
              res.error.includes('not installed'));
          set((state) => ({
            trackStateByTrack: {
              ...state.trackStateByTrack,
              [trackId]: makeTrackState(
                trackId,
                {
                  status: isFallback ? 'fallback' : 'error',
                  percent: 0,
                  error: isFallback ? null : res.error || 'AI alignment failed.',
                  reason: isFallback ? res.error || 'Using Standard LRC fallback.' : null,
                  stageLabel: null,
                  mode,
                },
                state.trackStateByTrack[trackId]
              ),
            },
          }));
        }
      }

      return {
        ok: res.ok,
        cancelled: res.cancelled,
        yielded: res.yielded,
        fromCache: res.fromCache,
        downgradeBlocked: res.downgradeBlocked,
        error: res.error,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!opts?.isPreCache) {
        set((state) => ({
          trackStateByTrack: {
            ...state.trackStateByTrack,
            [trackId]: makeTrackState(
              trackId,
              {
                status: 'error',
                percent: 0,
                error: message || 'Alignment worker communication failed.',
                stageLabel: null,
                mode,
              },
              state.trackStateByTrack[trackId]
            ),
          },
        }));
      }
      return { ok: false, error: message };
    }
  },

  ensureTrackAligned: async (trackId, opts) => {
    if (!trackId) return { ok: false, error: 'Missing track ID.' };

    // Ensure progress listener is attached before dispatching first job
    if (!get().subscribed) {
      get().initSubscription();
    }

    if (opts?.hasSyncedLyrics === false) {
      set((state) => ({
        trackStateByTrack: {
          ...state.trackStateByTrack,
          [trackId]: makeTrackState(
            trackId,
            {
              status: 'fallback',
              percent: 0,
              reason: 'Track needs line-synced .LRC lyrics for AI alignment.',
              stageLabel: null,
            },
            state.trackStateByTrack[trackId]
          ),
        },
      }));
      return { ok: false, error: 'Track needs line-synced .LRC lyrics for AI alignment.' };
    }

    let env = get().env;
    if (!env) {
      env = await get().refreshEnvironment();
    }
    if (!env?.ready) {
      set((state) => ({
        trackStateByTrack: {
          ...state.trackStateByTrack,
          [trackId]: makeTrackState(
            trackId,
            {
              status: 'fallback',
              percent: 0,
              reason: 'AI Word-Sync engine or model is not installed.',
              stageLabel: null,
            },
            state.trackStateByTrack[trackId]
          ),
        },
      }));
      return { ok: false, notInstalled: true, error: 'AI Word-Sync engine not installed.' };
    }

    const { settings, cacheByTrack } = get();
    const mode = opts?.mode ?? settings.alignmentMode;
    const modelId = env.activeModelId || settings.activeModelId;
    const lrcHash = opts?.lrcHash ?? '';
    const cacheKey = buildAlignmentCacheKey({
      trackId,
      audioSource: 'auto',
      modelId,
      alignmentMode: mode,
      lrcHash: lrcHash || 'auto',
    });

    // 1. Instant in-memory cache hit
    const memCached = cacheByTrack[trackId];
    if (
      !opts?.force &&
      memCached &&
      memCached.modelId === modelId &&
      memCached.mode === mode &&
      (!lrcHash || memCached.lrcHash === lrcHash)
    ) {
      set((state) => ({
        trackStateByTrack: {
          ...state.trackStateByTrack,
          [trackId]: makeTrackState(
            trackId,
            {
              status: 'cached',
              percent: 100,
              stageLabel: 'Cached',
              audioSource: memCached.audioSource,
              modelId: memCached.modelId,
              mode: memCached.mode,
              fromCache: true,
              cacheKey,
            },
            state.trackStateByTrack[trackId]
          ),
        },
      }));
      return { ok: true, fromCache: true };
    }

    // 2. Deduplicate identical in-flight requests (never drop or cancel-restart!)
    if (!opts?.force && inFlightEnsureByKey.has(cacheKey)) {
      return inFlightEnsureByKey.get(cacheKey)!;
    }

    const flight = (async (): Promise<EnsureTrackAlignedResult> => {
      // 3. Check sidecar disk cache before starting worker
      if (!opts?.force) {
        const diskCached = await get().loadCachedForTrack(
          trackId,
          lrcHash || undefined,
          { modelId, mode }
        );
        if (diskCached) {
          return { ok: true, fromCache: true };
        }
      }

      // 4. Mark aligning immediately so UI shows live feedback on click 1
      set((state) => ({
        trackStateByTrack: {
          ...state.trackStateByTrack,
          [trackId]: makeTrackState(
            trackId,
            {
              status: 'aligning',
              percent: 2,
              stageLabel: 'Starting AI Word-Sync…',
              cacheKey,
              modelId,
              mode,
              error: null,
              reason: null,
            },
            state.trackStateByTrack[trackId]
          ),
        },
      }));

      const res = await get().alignTrack(trackId, {
        mode,
        priorityMs: opts?.priorityMs,
        force: opts?.force,
      });

      return {
        ok: res.ok,
        fromCache: res.fromCache,
        cancelled: res.cancelled,
        yielded: res.yielded,
        error: res.error,
      };
    })();

    inFlightEnsureByKey.set(cacheKey, flight);
    try {
      return await flight;
    } finally {
      if (inFlightEnsureByKey.get(cacheKey) === flight) {
        inFlightEnsureByKey.delete(cacheKey);
      }
    }
  },

  switchTrackSyncMode: async (trackId, mode, opts) => {
    if (!trackId) return;
    set((state) => ({
      trackSyncModeOverride: { ...state.trackSyncModeOverride, [trackId]: mode },
    }));

    if (mode === 'standard') {
      const currentStatus = get().trackStateByTrack[trackId]?.status;
      if (currentStatus === 'aligning' || currentStatus === 'queued') {
        await get().cancelAlign().catch(() => false);
        set((state) => ({
          trackStateByTrack: {
            ...state.trackStateByTrack,
            [trackId]: makeTrackState(
              trackId,
              { status: 'idle', percent: 0, stageLabel: null },
              state.trackStateByTrack[trackId]
            ),
          },
        }));
      }
      return;
    }

    // Idempotent first-click trigger: always ensures alignment starts or attaches immediately
    return get().ensureTrackAligned(trackId, opts);
  },

  cancelAlign: async () => vaultApi.lyricsSync.cancelAlign(),

  preCacheNextTrackIfEnabled: async (nextTrackId) => {
    if (!nextTrackId) return;
    const { settings, env, cacheByTrack } = get();
    if (!settings.preCacheNextTrack || !env?.ready) return;
    const existing = cacheByTrack[nextTrackId];
    const modelId = env.activeModelId || settings.activeModelId;
    if (existing && existing.modelId === modelId && existing.mode === settings.alignmentMode) {
      return;
    }
    const cached = await get().loadCachedForTrack(nextTrackId, undefined, {
      modelId,
      mode: settings.alignmentMode,
    });
    if (cached) return;
    await get().alignTrack(nextTrackId, { isPreCache: true });
  },

  enqueueBatchAlignment: async (trackIds, opts) => {
    if (!get().subscribed) {
      get().initSubscription();
    }
    const { settings } = get();
    const res = await vaultApi.lyricsSync.enqueueBatch({
      trackIds,
      ...(opts?.engineId ? { engineId: opts.engineId } : {}),
      language: opts?.language ?? settings.hybridLanguage,
      mode: opts?.mode ?? settings.alignmentMode,
      force: opts?.force ?? false,
      idleVramUnloadSec: settings.idleVramUnloadSec,
      preferRawVocals: opts?.preferRawVocals ?? settings.preferRawVocals,
      allowDowngradeToFullMix: opts?.allowDowngradeToFullMix ?? false,
      label: opts?.label,
    });
    if (res.batchState) {
      set({ batchState: res.batchState });
    }
    return { ok: res.ok, enqueued: res.enqueued, error: res.error };
  },

  cancelBatchAlignment: async () => {
    const ok = await vaultApi.lyricsSync.cancelBatch();
    await get().refreshBatchStatus();
    return ok;
  },

  clearCompletedBatch: async () => {
    const batchState = await vaultApi.lyricsSync.clearCompletedBatch();
    set({ batchState });
  },

  refreshBatchStatus: async () => {
    try {
      const batchState = await vaultApi.lyricsSync.getBatchStatus();
      set({ batchState });
      return batchState;
    } catch {
      return null;
    }
  },

  setTrackSyncMode: (trackId, mode) => {
    set((state) => ({
      trackSyncModeOverride: { ...state.trackSyncModeOverride, [trackId]: mode },
    }));
  },

  getEffectiveSyncMode: (trackId) => {
    const state = get();
    return state.trackSyncModeOverride[trackId] ?? state.settings.defaultSyncMode;
  },

  setLineRetimeDelta: (trackId, lineIndex, deltaMs) => {
    set((state) => {
      const prev = state.retimeDeltasByTrack[trackId] ?? {};
      const nextTrack = { ...prev, [lineIndex]: Math.round(deltaMs) };
      if (Math.round(deltaMs) === 0) {
        delete nextTrack[lineIndex];
      }
      return {
        retimeDeltasByTrack: { ...state.retimeDeltasByTrack, [trackId]: nextTrack },
      };
    });
  },

  clearRetimeDeltas: (trackId) => {
    set((state) => {
      const copy = { ...state.retimeDeltasByTrack };
      delete copy[trackId];
      return { retimeDeltasByTrack: copy };
    });
  },
}));
