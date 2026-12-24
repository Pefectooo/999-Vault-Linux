import { create } from 'zustand';
import { audioEngine } from '../audio/AudioEngine';
import { vaultApi } from '../utils/vaultBridge';
import { usePlayerStore } from './usePlayerStore';
import { useUIStore } from './useUIStore';
import type {
  AudioTrack,
  StemPerformanceMode,
  StemPlaybackMode,
  StemsEngineStatus,
  StemsJobProgress,
  StemsSetupProgress,
} from '../types';

export interface StemCacheEntry {
  trackId: string;
  trackHash: string;
  vocalsPath: string;
  instrumentalPath: string;
  vocalsUrl: string;
  instrumentalUrl: string;
  modelFilename?: string;
}

interface StemsState {
  status: StemsEngineStatus | null;
  loadingStatus: boolean;
  setupProgress: StemsSetupProgress;
  jobsByTrackId: Record<string, StemsJobProgress>;
  readyByTrackId: Record<string, StemCacheEntry>;

  // Currently active dual-stem playback state
  activeTrackId: string | null;
  stemsActive: boolean;
  mode: StemPlaybackMode;
  vocalLevel: number; // 0.0 to 1.0 (Apple Music Sing style)
  instLevel: number; // 0.0 to 1.0

  hydrate: () => Promise<void>;
  refreshStatus: () => Promise<StemsEngineStatus>;
  installEngine: () => Promise<boolean>;
  downloadModel: (modelFilename?: string) => Promise<boolean>;
  setSelectedModel: (modelFilename: string) => Promise<void>;
  setCacheLimitGb: (gb: number) => Promise<void>;
  setPerformanceMode: (mode: StemPerformanceMode) => Promise<void>;
  clearCache: () => Promise<number>;

  checkTrackCached: (track: AudioTrack) => Promise<StemCacheEntry | null>;
  separateAndActivateTrack: (
    track: AudioTrack,
    initialMode?: StemPlaybackMode
  ) => Promise<StemCacheEntry | null>;
  cancelSeparation: (trackId?: string) => Promise<void>;
  activateCachedForTrack: (
    trackId: string,
    entry: StemCacheEntry,
    mode?: StemPlaybackMode,
    vocalLevelOverride?: number
  ) => Promise<boolean>;
  setMode: (mode: StemPlaybackMode) => void;
  setVocalLevel: (level: number) => void;
  deactivateStemsForTrackChange: (nextTrackId: string | null) => void;
  exportTrackStem: (track: AudioTrack, stemKind: 'vocals' | 'instrumental') => Promise<string | null>;
}

let ipcSubscribed = false;

export const useStemsStore = create<StemsState>((set, get) => ({
  status: null,
  loadingStatus: false,
  setupProgress: {
    active: false,
    kind: 'idle',
    pct: 0,
    step: '',
    detail: '',
    error: null,
  },
  jobsByTrackId: {},
  readyByTrackId: {},

  activeTrackId: null,
  stemsActive: false,
  mode: 'full',
  vocalLevel: 1.0,
  instLevel: 1.0,

  hydrate: async () => {
    if (!ipcSubscribed) {
      ipcSubscribed = true;
      vaultApi.stems.onSetupProgress((progress) => {
        set({ setupProgress: progress });
      });
      vaultApi.stems.onJobProgress((job) => {
        set((state) => {
          const nextJobs = { ...state.jobsByTrackId, [job.trackId]: job };
          const nextReady = { ...state.readyByTrackId };
          if (job.status === 'ready' && job.vocalsPath && job.instrumentalPath && job.vocalsUrl && job.instrumentalUrl) {
            nextReady[job.trackId] = {
              trackId: job.trackId,
              trackHash: job.trackHash ?? '',
              vocalsPath: job.vocalsPath,
              instrumentalPath: job.instrumentalPath,
              vocalsUrl: job.vocalsUrl,
              instrumentalUrl: job.instrumentalUrl,
              modelFilename: job.modelFilename,
            };
          }
          return { jobsByTrackId: nextJobs, readyByTrackId: nextReady };
        });
      });
    }
    await get().refreshStatus();
  },

  refreshStatus: async () => {
    set({ loadingStatus: true });
    try {
      const status = await vaultApi.stems.getStatus();
      set({ status, loadingStatus: false });
      return status;
    } catch {
      set({ loadingStatus: false });
      return get().status ?? (await vaultApi.stems.getStatus());
    }
  },

  installEngine: async () => {
    const pushToast = useUIStore.getState().pushToast;
    set({
      setupProgress: {
        active: true,
        kind: 'install',
        pct: 3,
        step: 'Inicjalizowanie instalacji silnika AI...',
        detail: '~/.config/999-vault-linux/venv',
        error: null,
      },
    });
    const res = await vaultApi.stems.installEngine();
    set({ status: res.status });
    if (res.ok) {
      pushToast('Silnik AI zainstalowany', 'audio-separator gotowy do separacji wokalu.', 'success');
      return true;
    }
    pushToast('Błąd instalacji silnika AI', res.error ?? 'Sprawdź Python 3 i połączenie sieciowe.', 'error');
    return false;
  },

  downloadModel: async (modelFilename) => {
    const pushToast = useUIStore.getState().pushToast;
    set({
      setupProgress: {
        active: true,
        kind: 'model',
        pct: 3,
        step: 'Rozpoczynanie pobierania wag RoFormer...',
        detail: modelFilename ?? get().status?.selectedModel ?? '',
        error: null,
      },
    });
    const res = await vaultApi.stems.downloadModel(modelFilename);
    set({ status: res.status });
    if (res.ok) {
      pushToast('Model RoFormer gotowy', 'Wagi zostały pobrane do ~/.config/999-vault-linux/models/', 'success');
      return true;
    }
    pushToast('Błąd pobierania modelu', res.error ?? 'Nie udało się pobrać modelu.', 'error');
    return false;
  },

  setSelectedModel: async (modelFilename) => {
    const status = await vaultApi.stems.setConfig({ selectedModel: modelFilename });
    set({ status, readyByTrackId: {} });
  },

  setCacheLimitGb: async (gb) => {
    const status = await vaultApi.stems.setConfig({ cacheLimitGb: gb });
    set({ status });
  },

  setPerformanceMode: async (mode) => {
    const status = await vaultApi.stems.setConfig({ performanceMode: mode });
    set({ status });
  },

  clearCache: async () => {
    const pushToast = useUIStore.getState().pushToast;
    const res = await vaultApi.stems.clearCache();
    audioEngine.disableStems();
    set({
      status: res.status,
      readyByTrackId: {},
      stemsActive: false,
      activeTrackId: null,
      mode: 'full',
      vocalLevel: 1.0,
      instLevel: 1.0,
    });
    pushToast('Cache stemów wyczyszczony', 'Zwolniono miejsce na dysku.', 'success');
    return res.freedBytes;
  },

  checkTrackCached: async (track) => {
    const existing = get().readyByTrackId[track.id];
    if (existing) return existing;
    const modelFilename = get().status?.selectedModel;
    const res = await vaultApi.stems.checkCached(track.filePath, track.fileSize, track.mtimeMs, modelFilename);
    if (res.cached && res.vocalsPath && res.instrumentalPath && res.vocalsUrl && res.instrumentalUrl) {
      const entry: StemCacheEntry = {
        trackId: track.id,
        trackHash: res.trackHash,
        vocalsPath: res.vocalsPath,
        instrumentalPath: res.instrumentalPath,
        vocalsUrl: res.vocalsUrl,
        instrumentalUrl: res.instrumentalUrl,
        modelFilename: res.modelFilename,
      };
      set((s) => ({
        readyByTrackId: { ...s.readyByTrackId, [track.id]: entry },
      }));
      return entry;
    }
    return null;
  },

  activateCachedForTrack: async (trackId, entry, mode = 'full', vocalLevelOverride) => {
    let vocalLevel = vocalLevelOverride ?? 1.0;
    let instLevel = 1.0;
    if (mode === 'acapella') {
      vocalLevel = 1.0;
      instLevel = 0.0;
    } else if (mode === 'instrumental') {
      vocalLevel = 0.0;
      instLevel = 1.0;
    } else if (mode === 'full') {
      vocalLevel = 1.0;
      instLevel = 1.0;
    }

    const ok = await audioEngine.enableStemsForCurrentTrack(
      trackId,
      entry.vocalsUrl,
      entry.instrumentalUrl,
      vocalLevel,
      instLevel
    );
    if (ok) {
      set({
        activeTrackId: trackId,
        stemsActive: true,
        mode,
        vocalLevel,
        instLevel,
      });
    }
    return ok;
  },

  separateAndActivateTrack: async (track, initialMode = 'instrumental') => {
    const pushToast = useUIStore.getState().pushToast;
    const pushHudToast = useUIStore.getState().pushHudToast;

    // 1. Instant cache hit?
    const cached = await get().checkTrackCached(track);
    if (cached) {
      const currentTrackId = usePlayerStore.getState().currentTrackId;
      if (currentTrackId === track.id) {
        await get().activateCachedForTrack(track.id, cached, initialMode);
        pushHudToast('AI Stems Ready', 'Loaded instantly from cache', 'success');
      }
      return cached;
    }

    // 2. Ensure engine installed
    const status = get().status ?? (await get().refreshStatus());
    if (!status.installed) {
      pushToast(
        'Silnik AI wymaga instalacji',
        'Otwórz Settings → AI Stems i kliknij "Zainstaluj silnik AI".',
        'warning'
      );
      useUIStore.getState().setSettingsTab('ai-stems');
      return null;
    }

    // 3. Kick off non-blocking background separation (music keeps playing normally!)
    set((s) => ({
      jobsByTrackId: {
        ...s.jobsByTrackId,
        [track.id]: {
          trackId: track.id,
          status: 'loading-model',
          pct: 2,
          stage: 'Separating Vocals...',
        },
      },
    }));

    const result = await vaultApi.stems.separate({
      trackId: track.id,
      filePath: track.filePath,
      fileSize: track.fileSize,
      mtimeMs: track.mtimeMs,
      modelFilename: status.selectedModel,
    });

    if (
      result.status === 'ready' &&
      result.vocalsPath &&
      result.instrumentalPath &&
      result.vocalsUrl &&
      result.instrumentalUrl
    ) {
      const entry: StemCacheEntry = {
        trackId: track.id,
        trackHash: result.trackHash ?? '',
        vocalsPath: result.vocalsPath,
        instrumentalPath: result.instrumentalPath,
        vocalsUrl: result.vocalsUrl,
        instrumentalUrl: result.instrumentalUrl,
        modelFilename: result.modelFilename,
      };
      set((s) => ({
        readyByTrackId: { ...s.readyByTrackId, [track.id]: entry },
        jobsByTrackId: { ...s.jobsByTrackId, [track.id]: result },
      }));
      void get().refreshStatus();

      // Seamless millisecond hot-swap if this track is STILL the active track
      if (usePlayerStore.getState().currentTrackId === track.id) {
        try {
          await get().activateCachedForTrack(track.id, entry, initialMode);
          pushHudToast('AI Vocal Isolator Ready', 'Switched seamlessly to 2-stem sync', 'success');
        } catch (err) {
          pushToast(
            'Stem sync error',
            err instanceof Error ? err.message : 'Unable to switch to separated stems.',
            'error'
          );
        }
      } else {
        pushToast('AI Stems Ready (Cached)', track.title, 'success');
      }
      return entry;
    }

    if (result.status === 'error') {
      pushToast('Separacja nie powiodła się', result.error ?? 'Sprawdź Settings → AI Stems.', 'error');
    }
    return null;
  },

  cancelSeparation: async (trackId) => {
    await vaultApi.stems.cancel(trackId);
    if (trackId) {
      set((s) => ({
        jobsByTrackId: {
          ...s.jobsByTrackId,
          [trackId]: { trackId, status: 'cancelled', pct: 0, stage: 'Cancelled' },
        },
      }));
    }
  },

  setMode: (mode) => {
    let vocalLevel = get().vocalLevel;
    let instLevel = get().instLevel;
    if (mode === 'full') {
      vocalLevel = 1.0;
      instLevel = 1.0;
    } else if (mode === 'acapella') {
      vocalLevel = 1.0;
      instLevel = 0.0;
    } else if (mode === 'instrumental') {
      vocalLevel = 0.0;
      instLevel = 1.0;
    }
    audioEngine.setStemMix(vocalLevel, instLevel);
    set({ mode, vocalLevel, instLevel });
  },

  setVocalLevel: (level) => {
    const clamped = Math.max(0, Math.min(1, level));
    const instLevel = 1.0;
    const mode: StemPlaybackMode =
      clamped <= 0.01 ? 'instrumental' : clamped >= 0.99 ? 'full' : 'custom';
    audioEngine.setStemMix(clamped, instLevel);
    set({ vocalLevel: clamped, instLevel, mode });
  },

  deactivateStemsForTrackChange: (nextTrackId) => {
    if (get().activeTrackId !== nextTrackId) {
      set({
        activeTrackId: null,
        stemsActive: false,
        mode: 'full',
        vocalLevel: 1.0,
        instLevel: 1.0,
      });
    }
  },

  exportTrackStem: async (track, stemKind) => {
    const pushToast = useUIStore.getState().pushToast;
    let entry = await get().checkTrackCached(track);
    if (!entry) {
      const status = get().status ?? (await get().refreshStatus());
      if (!status.installed) {
        pushToast(
          'Silnik AI nie jest zainstalowany',
          'Zainstaluj silnik w Settings → AI Stems, aby eksportować wokal/instrumental.',
          'warning'
        );
        useUIStore.getState().setSettingsTab('ai-stems');
        return null;
      }
      pushToast(
        'Separowanie utworu do eksportu...',
        `${track.title} (${stemKind === 'vocals' ? 'Wokal' : 'Instrumental'})`,
        'info'
      );
      const res = await vaultApi.stems.separate({
        trackId: track.id,
        filePath: track.filePath,
        fileSize: track.fileSize,
        mtimeMs: track.mtimeMs,
        modelFilename: status.selectedModel,
      });
      if (
        res.status !== 'ready' ||
        !res.vocalsPath ||
        !res.instrumentalPath ||
        !res.vocalsUrl ||
        !res.instrumentalUrl
      ) {
        if (res.status === 'error') {
          pushToast('Błąd separacji', res.error ?? 'Nie udało się wyizolować ścieżek.', 'error');
        }
        return null;
      }
      entry = {
        trackId: track.id,
        trackHash: res.trackHash ?? '',
        vocalsPath: res.vocalsPath,
        instrumentalPath: res.instrumentalPath,
        vocalsUrl: res.vocalsUrl,
        instrumentalUrl: res.instrumentalUrl,
        modelFilename: res.modelFilename,
      };
      set((s) => ({
        readyByTrackId: { ...s.readyByTrackId, [track.id]: entry! },
      }));
      void get().refreshStatus();
    }

    const srcPath = stemKind === 'vocals' ? entry.vocalsPath : entry.instrumentalPath;
    const suffix = stemKind === 'vocals' ? ' (Acapella - Vocals)' : ' (Instrumental)';
    const saved = await vaultApi.stems.exportStem(srcPath, `${track.title}${suffix}`);
    if (saved) {
      pushToast(
        stemKind === 'vocals' ? 'Wyeksportowano Wokal' : 'Wyeksportowano Instrumental',
        saved,
        'success'
      );
    }
    return saved;
  },
}));
