import { create } from 'zustand';
import {
  DEFAULT_AI_WORD_SYNC_SETTINGS,
  sanitizeAiWordSyncSettings,
  type AiWordSyncSettings,
  type AlignedLine,
  type LyricSyncCacheEntry,
  type LyricSyncDefaultMode,
  type LyricSyncMode,
  type WordSyncEnvironmentStatus,
  type WordSyncProgressEvent,
} from '../audio/lyricSyncTypes';
import { vaultApi } from '../utils/vaultBridge';

const MAX_SETUP_LOGS = 200;

interface LyricSyncState {
  settings: AiWordSyncSettings;
  env: WordSyncEnvironmentStatus | null;
  loadingEnv: boolean;
  setupProgress: WordSyncProgressEvent | null;
  setupLogs: string[];
  alignProgressByTrack: Record<string, WordSyncProgressEvent>;
  cacheByTrack: Record<string, LyricSyncCacheEntry>;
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
  unloadWorker: () => Promise<boolean>;
  loadCachedForTrack: (trackId: string, lrcHash?: string) => Promise<LyricSyncCacheEntry | null>;
  alignTrack: (
    trackId: string,
    opts?: {
      mode?: LyricSyncMode;
      priorityMs?: number;
      force?: boolean;
      isPreCache?: boolean;
    }
  ) => Promise<{
    ok: boolean;
    cancelled?: boolean;
    yielded?: boolean;
    fromCache?: boolean;
    error?: string;
  }>;
  cancelAlign: () => Promise<boolean>;
  preCacheNextTrackIfEnabled: (nextTrackId: string | null | undefined) => Promise<void>;
  setTrackSyncMode: (trackId: string, mode: LyricSyncDefaultMode) => void;
  getEffectiveSyncMode: (trackId: string) => LyricSyncDefaultMode;
  setLineRetimeDelta: (trackId: string, lineIndex: number, deltaMs: number) => void;
  clearRetimeDeltas: (trackId: string) => void;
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

export const useLyricSyncStore = create<LyricSyncState>((set, get) => ({
  settings: { ...DEFAULT_AI_WORD_SYNC_SETTINGS },
  env: null,
  loadingEnv: false,
  setupProgress: null,
  setupLogs: [],
  alignProgressByTrack: {},
  cacheByTrack: {},
  streamingLinesByTrack: {},
  canUpgradeDryByTrack: {},
  trackSyncModeOverride: {},
  retimeDeltasByTrack: {},
  subscribed: false,
  unsubscribeProgress: null,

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

      if (ev.kind === 'align' && ev.trackId) {
        const tid = ev.trackId;
        set((state) => {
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
          const nextUpgrade =
            ev.status === 'done' && ev.audioSource && ev.audioSource !== 'bandpass_mix'
              ? { ...state.canUpgradeDryByTrack, [tid]: false }
              : state.canUpgradeDryByTrack;

          // Clear raw streaming buffer once full cache entry lands
          if (ev.status === 'done' && ev.cacheEntry) {
            const copyStream = { ...nextStreaming };
            delete copyStream[tid];
            return {
              alignProgressByTrack: nextAlign,
              streamingLinesByTrack: copyStream,
              cacheByTrack: nextCache,
              canUpgradeDryByTrack: nextUpgrade,
            };
          }
          return {
            alignProgressByTrack: nextAlign,
            streamingLinesByTrack: nextStreaming,
            cacheByTrack: nextCache,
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
    });
    await get().refreshEnvironment();
    return res;
  },

  unloadWorker: async () => {
    const ok = await vaultApi.lyricsSync.unloadWorker();
    await get().refreshEnvironment();
    return ok;
  },

  loadCachedForTrack: async (trackId, lrcHash) => {
    if (!trackId) return null;
    try {
      const entry = await vaultApi.lyricsSync.getCached(trackId, lrcHash);
      if (entry) {
        set((state) => ({
          cacheByTrack: { ...state.cacheByTrack, [trackId]: entry },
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
    const res = await vaultApi.lyricsSync.alignTrack({
      trackId,
      mode: opts?.mode ?? settings.alignmentMode,
      priorityMs: opts?.priorityMs,
      force: opts?.force,
      isPreCache: opts?.isPreCache,
      idleVramUnloadSec: settings.idleVramUnloadSec,
    });

    if (res.entry) {
      set((state) => ({
        cacheByTrack: { ...state.cacheByTrack, [trackId]: res.entry! },
        canUpgradeDryByTrack: {
          ...state.canUpgradeDryByTrack,
          [trackId]: Boolean(res.canUpgradeToDryVocals),
        },
        streamingLinesByTrack: (() => {
          const copy = { ...state.streamingLinesByTrack };
          delete copy[trackId];
          return copy;
        })(),
      }));
    }
    return {
      ok: res.ok,
      cancelled: res.cancelled,
      yielded: res.yielded,
      fromCache: res.fromCache,
      error: res.error,
    };
  },

  cancelAlign: async () => vaultApi.lyricsSync.cancelAlign(),

  preCacheNextTrackIfEnabled: async (nextTrackId) => {
    if (!nextTrackId) return;
    const { settings, env, cacheByTrack } = get();
    if (!settings.preCacheNextTrack || !env?.ready) return;
    if (cacheByTrack[nextTrackId]) return;
    const cached = await get().loadCachedForTrack(nextTrackId);
    if (cached) return;
    await get().alignTrack(nextTrackId, { isPreCache: true });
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
