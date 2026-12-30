import { create } from 'zustand';
import { audioEngine } from '../audio/AudioEngine';
import {
  DEFAULT_VOCAL_CLEANER_FINE_TUNE,
  isDefaultFineTune,
  sanitizeVocalCleanerFineTune,
} from '../audio/vocalCleanerDsp';
import { renderTrackMixToWav } from '../audio/wavExporter';
import { vaultApi } from '../utils/vaultBridge';
import { useEqStore } from './useEqStore';
import { usePlayerStore } from './usePlayerStore';
import { useUIStore } from './useUIStore';
import { useXpStore } from './useXpStore';
import type {
  AudioExportFormat,
  AudioTrack,
  StemPerformanceMode,
  StemPlaybackMode,
  StemsCacheListItem,
  StemsEngineStatus,
  StemsExecutionDiagnostics,
  StemsJobProgress,
  StemsSetupProgress,
  StemZipExportResult,
  VocalCleanerConfig,
  VocalCleanerFineTune,
  VocalCleanerLevel,
} from '../types';

export interface StemCacheEntry {
  trackId: string;
  trackHash: string;
  vocalsPath: string;
  instrumentalPath: string;
  vocalsUrl: string;
  instrumentalUrl: string;
  dryVocalsPath?: string | null;
  dryVocalsUrl?: string | null;
  hasDryVocals?: boolean;
  modelFilename?: string;
  performanceMode: StemPerformanceMode;
}

export interface BatchStemJob {
  id: string;
  track: AudioTrack;
  performanceMode: StemPerformanceMode;
  status: 'queued' | 'running' | 'done' | 'skipped' | 'error' | 'cancelled';
  pct: number;
  stage: string;
  diagnostics?: StemsExecutionDiagnostics | null;
  error?: string | null;
}

const QUALITY_PREFERENCE: StemPerformanceMode[] = ['studio', 'balanced', 'fast'];
const CLEANER_LEVELS: VocalCleanerLevel[] = ['light', 'studio', 'ultra'];

export function formatPerformanceModeLabel(mode: StemPerformanceMode | null | undefined): string {
  if (mode === 'studio') return 'Studio Max';
  if (mode === 'balanced') return 'Balanced';
  return 'Fast';
}

export function formatVocalCleanerLevelLabel(level: VocalCleanerLevel): string {
  if (level === 'light') return 'Light';
  if (level === 'ultra') return 'Ultra Dry';
  return 'Studio';
}

function pickBestVariant(
  variants: Partial<Record<StemPerformanceMode, StemCacheEntry>> | undefined
): StemCacheEntry | null {
  if (!variants) return null;
  for (const m of QUALITY_PREFERENCE) {
    if (variants[m]) return variants[m]!;
  }
  return null;
}

function pickEffectiveVocalsUrl(entry: StemCacheEntry, cleaner: VocalCleanerConfig): string {
  if (cleaner.useAiDereverb && entry.dryVocalsUrl) {
    return entry.dryVocalsUrl;
  }
  return entry.vocalsUrl;
}

interface StemsState {
  status: StemsEngineStatus | null;
  loadingStatus: boolean;
  setupProgress: StemsSetupProgress;
  jobsByTrackId: Record<string, StemsJobProgress>;
  readyByTrackId: Record<string, StemCacheEntry>;
  variantsByTrackId: Record<string, Partial<Record<StemPerformanceMode, StemCacheEntry>>>;

  // Currently active dual-stem playback state
  activeTrackId: string | null;
  activePerformanceMode: StemPerformanceMode | null;
  stemsActive: boolean;
  mode: StemPlaybackMode;
  vocalLevel: number; // 0.0 to 1.0 (Apple Music Sing style)
  instLevel: number; // 0.0 to 1.0

  // Hybrid Acapella Vocal Cleaner (Live DSP + optional AI De-Reverb)
  vocalCleaner: VocalCleanerConfig;

  // Stems Vault Disk Cache Manager
  cacheEntries: StemsCacheListItem[];
  loadingCacheEntries: boolean;

  // Background Batch AI Stems Queue
  batchQueue: BatchStemJob[];
  batchRunning: boolean;
  exportingZipTrackId: string | null;

  hydrate: () => Promise<void>;
  refreshStatus: () => Promise<StemsEngineStatus>;
  installEngine: () => Promise<boolean>;
  downloadModel: (modelFilename?: string) => Promise<boolean>;
  setSelectedModel: (modelFilename: string) => Promise<void>;
  setCacheLimitGb: (gb: number) => Promise<void>;
  setPerformanceMode: (mode: StemPerformanceMode) => Promise<void>;
  clearCache: () => Promise<number>;

  refreshCacheEntries: () => Promise<StemsCacheListItem[]>;
  deleteCacheEntry: (trackHash: string) => Promise<boolean>;

  setVocalCleaner: (patch: Partial<VocalCleanerConfig>) => Promise<void>;
  setVocalCleanerFineTune: (patch: Partial<VocalCleanerFineTune>) => Promise<void>;
  resetVocalCleanerFineTune: () => Promise<void>;
  setVocalCleanerAbBypass: (bypass: boolean) => void;
  toggleVocalCleaner: () => Promise<void>;
  cycleVocalCleanerLevel: () => Promise<void>;
  dereverbTrack: (
    track: AudioTrack,
    performanceModeOverride?: StemPerformanceMode
  ) => Promise<StemCacheEntry | null>;

  checkTrackCached: (
    track: AudioTrack,
    preferredMode?: StemPerformanceMode
  ) => Promise<StemCacheEntry | null>;
  separateAndActivateTrack: (
    track: AudioTrack,
    initialMode?: StemPlaybackMode,
    performanceModeOverride?: StemPerformanceMode
  ) => Promise<StemCacheEntry | null>;
  switchOrGenerateQuality: (
    track: AudioTrack,
    targetPerfMode: StemPerformanceMode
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
  exportTrackStem: (
    track: AudioTrack,
    stemKind: 'vocals' | 'instrumental',
    options?: { applyVocalCleaner?: boolean; format?: AudioExportFormat }
  ) => Promise<string | null>;
  exportTrackStemZip: (
    track: AudioTrack,
    performanceModeOverride?: StemPerformanceMode
  ) => Promise<StemZipExportResult | null>;

  // Batch Queue controls
  enqueueBatchSeparation: (
    tracks: AudioTrack[],
    performanceModeOverride?: StemPerformanceMode
  ) => number;
  removeBatchItem: (jobId: string) => void;
  clearCompletedBatch: () => void;
  cancelBatchQueue: () => Promise<void>;
}

let ipcSubscribed = false;
let batchWorkerActive = false;
let batchAbortRequested = false;

async function persistVocalCleanerPrefs(cfg: VocalCleanerConfig): Promise<void> {
  try {
    const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
    await vaultApi.storage.write('settings', {
      ...prev,
      vocalCleaner: cfg,
    });
  } catch {
    // ignore storage errors
  }
}

export const useStemsStore = create<StemsState>((set, get) => {
  const processBatchQueue = async () => {
    if (batchWorkerActive) return;
    batchWorkerActive = true;
    batchAbortRequested = false;
    set({ batchRunning: true });

    const pushToast = useUIStore.getState().pushToast;

    try {
      const status = get().status ?? (await get().refreshStatus());
      if (!status.installed) {
        pushToast(
          'AI Engine Not Installed',
          'Install the engine in Settings → AI Stems before running the batch queue.',
          'warning'
        );
        set((s) => ({
          batchQueue: s.batchQueue.map((item) =>
            item.status === 'queued' ? { ...item, status: 'error', error: 'AI engine not installed' } : item
          ),
        }));
        useUIStore.getState().setSettingsTab('ai-stems');
        return;
      }

      while (!batchAbortRequested) {
        const nextJob = get().batchQueue.find((j) => j.status === 'queued');
        if (!nextJob) break;

        set((s) => ({
          batchQueue: s.batchQueue.map((j) =>
            j.id === nextJob.id
              ? { ...j, status: 'running', pct: 3, stage: 'Checking cache...' }
              : j
          ),
        }));

        // Check if already cached in this mode
        const cached = await get().checkTrackCached(nextJob.track, nextJob.performanceMode);
        if (cached) {
          set((s) => ({
            batchQueue: s.batchQueue.map((j) =>
              j.id === nextJob.id
                ? { ...j, status: 'skipped', pct: 100, stage: 'Already cached' }
                : j
            ),
          }));
          continue;
        }

        if (batchAbortRequested) break;

        const currentStatus = get().status ?? status;
        const result = await vaultApi.stems.separate({
          trackId: nextJob.track.id,
          filePath: nextJob.track.filePath,
          fileSize: nextJob.track.fileSize,
          mtimeMs: nextJob.track.mtimeMs,
          modelFilename: currentStatus.selectedModel,
          performanceMode: nextJob.performanceMode,
          trackTitle: nextJob.track.title,
          trackArtist: nextJob.track.artist,
        });

        if (result.status === 'ready') {
          set((s) => ({
            batchQueue: s.batchQueue.map((j) =>
              j.id === nextJob.id
                ? {
                    ...j,
                    status: 'done',
                    pct: 100,
                    stage:
                      result.diagnostics?.device === 'cpu' && result.diagnostics.fallbackReason
                        ? 'Done (CPU fallback)'
                        : 'Done',
                    diagnostics: result.diagnostics ?? j.diagnostics ?? null,
                  }
                : j
            ),
          }));
          void get().refreshStatus();
          void get().refreshCacheEntries();
        } else if (result.status === 'cancelled' || batchAbortRequested) {
          set((s) => ({
            batchQueue: s.batchQueue.map((j) =>
              j.id === nextJob.id
                ? {
                    ...j,
                    status: 'cancelled',
                    pct: 0,
                    stage: 'Cancelled',
                    diagnostics: result.diagnostics ?? j.diagnostics ?? null,
                  }
                : j
            ),
          }));
          if (batchAbortRequested) break;
        } else {
          set((s) => ({
            batchQueue: s.batchQueue.map((j) =>
              j.id === nextJob.id
                ? {
                    ...j,
                    status: 'error',
                    pct: 0,
                    stage: 'Error',
                    diagnostics: result.diagnostics ?? j.diagnostics ?? null,
                    error: result.error ?? 'Separation failed',
                  }
                : j
            ),
          }));
        }
      }

      const finalQueue = get().batchQueue;
      const doneCount = finalQueue.filter((j) => j.status === 'done').length;
      if (doneCount > 0 && !batchAbortRequested) {
        pushToast(
          'AI Stems Queue Finished',
          `Isolated ${doneCount} ${doneCount === 1 ? 'track' : 'tracks'} in the background.`,
          'success'
        );
      }
    } finally {
      batchWorkerActive = false;
      batchAbortRequested = false;
      set({ batchRunning: false });
    }
  };

  let stemActivationInFlight = false;
  let pendingStemActivation: {
    trackId: string;
    entry: StemCacheEntry;
    mode: StemPlaybackMode;
    vocalLevel: number;
    instLevel: number;
    effectiveVocalsUrl: string;
  } | null = null;

  return {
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
    variantsByTrackId: {},

    activeTrackId: null,
    activePerformanceMode: null,
    stemsActive: false,
    mode: 'full',
    vocalLevel: 1.0,
    instLevel: 1.0,

    vocalCleaner: {
      enabled: false,
      level: 'studio',
      useAiDereverb: false,
    },

    cacheEntries: [],
    loadingCacheEntries: false,

    batchQueue: [],
    batchRunning: false,
    exportingZipTrackId: null,

    hydrate: async () => {
      try {
        const saved = await vaultApi.storage.read<{ vocalCleaner?: Partial<VocalCleanerConfig> }>('settings', {});
        if (saved.vocalCleaner) {
          const cleanFineTune = saved.vocalCleaner.fineTune
            ? sanitizeVocalCleanerFineTune(saved.vocalCleaner.fineTune)
            : undefined;
          const merged: VocalCleanerConfig = {
            enabled: Boolean(saved.vocalCleaner.enabled),
            level:
              saved.vocalCleaner.level === 'light' ||
              saved.vocalCleaner.level === 'studio' ||
              saved.vocalCleaner.level === 'ultra'
                ? saved.vocalCleaner.level
                : 'studio',
            useAiDereverb: Boolean(saved.vocalCleaner.useAiDereverb),
            ...(cleanFineTune && !isDefaultFineTune(cleanFineTune) ? { fineTune: cleanFineTune } : {}),
          };
          audioEngine.setVocalCleanerConfig(merged);
          set({ vocalCleaner: merged });
        }
      } catch {
        // ignore
      }

      if (!ipcSubscribed) {
        ipcSubscribed = true;
        vaultApi.stems.onSetupProgress((progress) => {
          set({ setupProgress: progress });
        });
        vaultApi.stems.onJobProgress((job) => {
          set((state) => {
            const nextJobs = { ...state.jobsByTrackId, [job.trackId]: job };
            const nextReady = { ...state.readyByTrackId };
            const nextVariants = { ...state.variantsByTrackId };

            // Mirror progress into running batch queue item if matching
            const nextBatch = state.batchQueue.map((item) => {
              if (item.status === 'running' && item.track.id === job.trackId) {
                return {
                  ...item,
                  pct: job.pct,
                  stage: job.stage || item.stage,
                  diagnostics: job.diagnostics ?? item.diagnostics ?? null,
                };
              }
              return item;
            });

            if (job.status === 'ready' && job.vocalsPath && job.instrumentalPath && job.vocalsUrl && job.instrumentalUrl) {
              const perfMode: StemPerformanceMode = job.performanceMode ?? state.status?.performanceMode ?? 'fast';
              const prevVariant = nextVariants[job.trackId]?.[perfMode];
              const entry: StemCacheEntry = {
                trackId: job.trackId,
                trackHash: job.trackHash ?? prevVariant?.trackHash ?? '',
                vocalsPath: job.vocalsPath,
                instrumentalPath: job.instrumentalPath,
                vocalsUrl: job.vocalsUrl,
                instrumentalUrl: job.instrumentalUrl,
                dryVocalsPath: job.dryVocalsPath ?? prevVariant?.dryVocalsPath ?? null,
                dryVocalsUrl: job.dryVocalsUrl ?? prevVariant?.dryVocalsUrl ?? null,
                hasDryVocals: Boolean(job.hasDryVocals ?? job.dryVocalsUrl ?? prevVariant?.hasDryVocals),
                modelFilename: job.jobKind === 'dereverb' ? prevVariant?.modelFilename : job.modelFilename,
                performanceMode: perfMode,
              };
              nextReady[job.trackId] = entry;
              nextVariants[job.trackId] = {
                ...(nextVariants[job.trackId] ?? {}),
                [perfMode]: entry,
              };
            }
            return {
              jobsByTrackId: nextJobs,
              readyByTrackId: nextReady,
              variantsByTrackId: nextVariants,
              batchQueue: nextBatch,
            };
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

    refreshCacheEntries: async () => {
      set({ loadingCacheEntries: true });
      try {
        const entries = await vaultApi.stems.listCacheEntries();
        set({ cacheEntries: entries, loadingCacheEntries: false });
        return entries;
      } catch {
        set({ loadingCacheEntries: false });
        return get().cacheEntries;
      }
    },

    deleteCacheEntry: async (trackHash) => {
      const pushToast = useUIStore.getState().pushToast;
      const res = await vaultApi.stems.deleteCacheEntry(trackHash);
      if (!res.ok) {
        pushToast('Unable to delete entry', 'Check that this track is not currently processing.', 'warning');
        return false;
      }

      // If deleted entry was active in playback, disable stems cleanly
      const activeId = get().activeTrackId;
      const activeMode = get().activePerformanceMode;
      const activeEntry =
        activeId && activeMode ? get().variantsByTrackId[activeId]?.[activeMode] : null;
      if (activeEntry && activeEntry.trackHash === trackHash) {
        audioEngine.disableStems();
        set({
          stemsActive: false,
          activeTrackId: null,
          activePerformanceMode: null,
          mode: 'full',
          vocalLevel: 1.0,
          instLevel: 1.0,
        });
      }

      // Prune from readyByTrackId and variantsByTrackId
      set((s) => {
        const nextVariants: typeof s.variantsByTrackId = {};
        const nextReady: typeof s.readyByTrackId = {};
        for (const [tid, map] of Object.entries(s.variantsByTrackId)) {
          const filtered: Partial<Record<StemPerformanceMode, StemCacheEntry>> = {};
          for (const [m, entry] of Object.entries(map ?? {})) {
            if (entry && entry.trackHash !== trackHash) {
              filtered[m as StemPerformanceMode] = entry;
            }
          }
          if (Object.keys(filtered).length > 0) {
            nextVariants[tid] = filtered;
            const best = pickBestVariant(filtered);
            if (best) nextReady[tid] = best;
          }
        }
        return {
          status: res.status,
          variantsByTrackId: nextVariants,
          readyByTrackId: nextReady,
          cacheEntries: s.cacheEntries.filter((c) => c.trackHash !== trackHash),
        };
      });

      const freedMb = Math.max(0.1, res.freedBytes / (1024 * 1024)).toFixed(1);
      pushToast('Removed from Stems Vault', `Freed ${freedMb} MB on disk.`, 'success');
      return true;
    },

    setVocalCleaner: async (patch) => {
      const prev = get().vocalCleaner;
      const mergedFineTune =
        patch.fineTune !== undefined
          ? sanitizeVocalCleanerFineTune(patch.fineTune)
          : prev.fineTune
            ? sanitizeVocalCleanerFineTune(prev.fineTune)
            : undefined;
      const next: VocalCleanerConfig = {
        enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : prev.enabled,
        level: patch.level ?? prev.level,
        useAiDereverb: patch.useAiDereverb !== undefined ? Boolean(patch.useAiDereverb) : prev.useAiDereverb,
        ...(mergedFineTune && !isDefaultFineTune(mergedFineTune) ? { fineTune: mergedFineTune } : {}),
      };
      audioEngine.setVocalCleanerConfig(next);
      set({ vocalCleaner: next });
      void persistVocalCleanerPrefs(next);

      // If user toggled AI De-Reverb on/off while stems are active for the CURRENT track, hot-swap vocals immediately!
      if (patch.useAiDereverb !== undefined && patch.useAiDereverb !== prev.useAiDereverb) {
        const state = get();
        const currentTrackId = usePlayerStore.getState().currentTrackId;
        if (state.stemsActive && state.activeTrackId && state.activeTrackId === currentTrackId) {
          const activeEntry =
            (state.activePerformanceMode
              ? state.variantsByTrackId[state.activeTrackId]?.[state.activePerformanceMode]
              : undefined) ?? state.readyByTrackId[state.activeTrackId];
          if (activeEntry && activeEntry.dryVocalsUrl) {
            await get().activateCachedForTrack(
              state.activeTrackId,
              activeEntry,
              state.mode,
              state.vocalLevel
            );
          }
        }
      }
    },

    setVocalCleanerFineTune: async (patch) => {
      const prevFt = sanitizeVocalCleanerFineTune(get().vocalCleaner.fineTune);
      const nextFt = sanitizeVocalCleanerFineTune({ ...prevFt, ...patch });
      await get().setVocalCleaner({ fineTune: nextFt });
    },

    resetVocalCleanerFineTune: async () => {
      await get().setVocalCleaner({ fineTune: { ...DEFAULT_VOCAL_CLEANER_FINE_TUNE } });
    },

    setVocalCleanerAbBypass: (bypass) => {
      audioEngine.setVocalCleanerAbBypass(bypass);
    },

    toggleVocalCleaner: async () => {
      const nextEnabled = !get().vocalCleaner.enabled;
      await get().setVocalCleaner({ enabled: nextEnabled });
      useUIStore
        .getState()
        .pushHudToast(
          nextEnabled
            ? `Vocal Cleaner: ${formatVocalCleanerLevelLabel(get().vocalCleaner.level)}`
            : 'Vocal Cleaner: Off',
          nextEnabled ? 'HPF · De-Mud · Expander · Dynamic De-Ess · Leveler' : 'Raw RoFormer vocals',
          'info'
        );
    },

    cycleVocalCleanerLevel: async () => {
      const cur = get().vocalCleaner;
      const nextIdx = (CLEANER_LEVELS.indexOf(cur.level) + 1) % CLEANER_LEVELS.length;
      const nextLevel = CLEANER_LEVELS[nextIdx]!;
      await get().setVocalCleaner({ enabled: true, level: nextLevel });
      useUIStore
        .getState()
        .pushHudToast(
          `Cleanliness Level: ${formatVocalCleanerLevelLabel(nextLevel)}`,
          'Instant DSP on vocal stem',
          'info'
        );
    },

    dereverbTrack: async (track, performanceModeOverride) => {
      const pushToast = useUIStore.getState().pushToast;
      const pushHudToast = useUIStore.getState().pushHudToast;
      const state = get();

      const activeForTrack =
        state.stemsActive && state.activeTrackId === track.id && state.activePerformanceMode
          ? state.variantsByTrackId[track.id]?.[state.activePerformanceMode]
          : undefined;
      const targetEntry =
        (performanceModeOverride ? state.variantsByTrackId[track.id]?.[performanceModeOverride] : undefined) ??
        activeForTrack ??
        state.readyByTrackId[track.id] ??
        (await get().checkTrackCached(track, performanceModeOverride));

      if (!targetEntry) {
        pushToast(
          'Isolate vocals first',
          'AI De-Reverb operates on an isolated vocal stem. Run AI Stems isolation first.',
          'warning'
        );
        return null;
      }

      if (targetEntry.hasDryVocals && targetEntry.dryVocalsUrl) {
        await get().setVocalCleaner({ enabled: true, useAiDereverb: true });
        pushHudToast('AI De-Reverb', 'Loaded dry vocals from cache', 'success');
        return targetEntry;
      }

      const status = get().status ?? (await get().refreshStatus());
      if (!status.installed) {
        pushToast(
          'AI Engine Not Installed',
          'Open Settings → AI Stems and install the AI engine.',
          'warning'
        );
        useUIStore.getState().setSettingsTab('ai-stems');
        return null;
      }

      set((s) => ({
        jobsByTrackId: {
          ...s.jobsByTrackId,
          [track.id]: {
            trackId: track.id,
            jobKind: 'dereverb',
            status: 'loading-model',
            pct: 4,
            stage: 'AI De-Reverb (Mel-Band RoFormer)...',
            trackHash: targetEntry.trackHash,
            performanceMode: targetEntry.performanceMode,
          },
        },
      }));

      const res = await vaultApi.stems.dereverb({
        trackId: track.id,
        trackHash: targetEntry.trackHash,
        vocalsPath: targetEntry.vocalsPath,
        performanceMode: targetEntry.performanceMode,
      });

      if (res.status === 'ready' && res.dryVocalsPath && res.dryVocalsUrl) {
        const updated: StemCacheEntry = {
          ...targetEntry,
          dryVocalsPath: res.dryVocalsPath,
          dryVocalsUrl: res.dryVocalsUrl,
          hasDryVocals: true,
        };
        set((s) => ({
          readyByTrackId: { ...s.readyByTrackId, [track.id]: updated },
          variantsByTrackId: {
            ...s.variantsByTrackId,
            [track.id]: {
              ...(s.variantsByTrackId[track.id] ?? {}),
              [updated.performanceMode]: updated,
            },
          },
          jobsByTrackId: { ...s.jobsByTrackId, [track.id]: res },
        }));

        await get().setVocalCleaner({ enabled: true, useAiDereverb: true });
        void get().refreshStatus();
        void get().refreshCacheEntries();

        // Hot-swap dry vocals live if track is currently active
        if (usePlayerStore.getState().currentTrackId === track.id) {
          const sNow = get();
          const mixMode = sNow.stemsActive && sNow.activeTrackId === track.id ? sNow.mode : 'acapella';
          const voxLevel = sNow.stemsActive && sNow.activeTrackId === track.id ? sNow.vocalLevel : 1.0;
          await get().activateCachedForTrack(track.id, updated, mixMode, voxLevel);
          pushHudToast('AI De-Reverb Ready', 'Switched to dry, clean vocals', 'success');
        } else {
          pushToast('AI De-Reverb Ready', `${track.title} (vocals_dry)`, 'success');
        }
        return updated;
      }

      if (res.status === 'error') {
        pushToast('AI De-Reverb Error', res.error ?? 'Failed to clean vocals with AI.', 'error');
      }
      return null;
    },

    installEngine: async () => {
      const pushToast = useUIStore.getState().pushToast;
      set({
        setupProgress: {
          active: true,
          kind: 'install',
          pct: 3,
          step: 'Initializing AI engine setup...',
          detail: '~/.config/999-vault-linux/venv',
          error: null,
        },
      });
      const res = await vaultApi.stems.installEngine();
      set({ status: res.status });
      if (res.ok) {
        pushToast('AI Engine Installed', 'audio-separator is ready for vocal separation.', 'success');
        return true;
      }
      pushToast('AI Engine Install Failed', res.error ?? 'Check Python 3 and your network connection.', 'error');
      return false;
    },

    downloadModel: async (modelFilename) => {
      const pushToast = useUIStore.getState().pushToast;
      set({
        setupProgress: {
          active: true,
          kind: 'model',
          pct: 3,
          step: 'Starting RoFormer weight download...',
          detail: modelFilename ?? get().status?.selectedModel ?? '',
          error: null,
        },
      });
      const res = await vaultApi.stems.downloadModel(modelFilename);
      set({ status: res.status });
      if (res.ok) {
        pushToast('RoFormer Model Ready', 'Weights downloaded to ~/.config/999-vault-linux/models/', 'success');
        return true;
      }
      pushToast('Model Download Failed', res.error ?? 'Unable to download model.', 'error');
      return false;
    },

    setSelectedModel: async (modelFilename) => {
      const status = await vaultApi.stems.setConfig({ selectedModel: modelFilename });
      set({ status, readyByTrackId: {}, variantsByTrackId: {} });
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
        variantsByTrackId: {},
        cacheEntries: [],
        stemsActive: false,
        activeTrackId: null,
        activePerformanceMode: null,
        mode: 'full',
        vocalLevel: 1.0,
        instLevel: 1.0,
      });
      pushToast('Stems Cache Cleared', 'Freed disk space.', 'success');
      return res.freedBytes;
    },

    checkTrackCached: async (track, preferredMode) => {
      const modelFilename = get().status?.selectedModel;
      const res = await vaultApi.stems.checkCached(
        track.filePath,
        track.fileSize,
        track.mtimeMs,
        modelFilename,
        preferredMode
      );

      const variantsMap: Partial<Record<StemPerformanceMode, StemCacheEntry>> = {};
      if (Array.isArray(res.availableModes)) {
        for (const v of res.availableModes) {
          variantsMap[v.performanceMode] = {
            trackId: track.id,
            trackHash: v.trackHash,
            vocalsPath: v.vocalsPath,
            instrumentalPath: v.instrumentalPath,
            vocalsUrl: v.vocalsUrl,
            instrumentalUrl: v.instrumentalUrl,
            dryVocalsPath: v.dryVocalsPath ?? null,
            dryVocalsUrl: v.dryVocalsUrl ?? null,
            hasDryVocals: Boolean(v.hasDryVocals ?? v.dryVocalsUrl),
            modelFilename: v.modelFilename,
            performanceMode: v.performanceMode,
          };
        }
      }

      let primary: StemCacheEntry | null = null;
      if (res.cached && res.vocalsPath && res.instrumentalPath && res.vocalsUrl && res.instrumentalUrl) {
        const perfMode = res.performanceMode ?? preferredMode ?? get().status?.performanceMode ?? 'fast';
        primary = {
          trackId: track.id,
          trackHash: res.trackHash,
          vocalsPath: res.vocalsPath,
          instrumentalPath: res.instrumentalPath,
          vocalsUrl: res.vocalsUrl,
          instrumentalUrl: res.instrumentalUrl,
          dryVocalsPath: res.dryVocalsPath ?? null,
          dryVocalsUrl: res.dryVocalsUrl ?? null,
          hasDryVocals: Boolean(res.hasDryVocals ?? res.dryVocalsUrl),
          modelFilename: res.modelFilename,
          performanceMode: perfMode,
        };
        variantsMap[perfMode] = primary;
      }

      const fallbackBest = primary ?? pickBestVariant(variantsMap);
      set((s) => {
        const nextVariants = { ...s.variantsByTrackId, [track.id]: variantsMap };
        const nextReady = { ...s.readyByTrackId };
        if (fallbackBest) {
          const activeVariant =
            s.stemsActive && s.activeTrackId === track.id && s.activePerformanceMode
              ? variantsMap[s.activePerformanceMode]
              : undefined;
          nextReady[track.id] = activeVariant ?? fallbackBest;
        } else {
          delete nextReady[track.id];
        }
        return { variantsByTrackId: nextVariants, readyByTrackId: nextReady };
      });

      return primary;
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

      const cleaner = get().vocalCleaner;
      audioEngine.setVocalCleanerConfig(cleaner);
      const effectiveVocalsUrl = pickEffectiveVocalsUrl(entry, cleaner);

      // Update desired mix immediately so UI sliders/buttons feel instantaneous
      set({ mode, vocalLevel, instLevel });

      // Coalesce rapid successive vocal toggles: only one swap runs at a time, always applying latest request
      pendingStemActivation = { trackId, entry, mode, vocalLevel, instLevel, effectiveVocalsUrl };
      if (stemActivationInFlight) {
        audioEngine.setStemMix(vocalLevel, instLevel);
        return true;
      }

      stemActivationInFlight = true;
      let lastOk = false;
      try {
        while (pendingStemActivation) {
          const req = pendingStemActivation;
          pendingStemActivation = null;

          // Skip if user already switched to a different track while queued
          if (usePlayerStore.getState().currentTrackId !== req.trackId) {
            lastOk = false;
            continue;
          }

          const ok = await audioEngine.enableStemsForCurrentTrack(
            req.trackId,
            req.effectiveVocalsUrl,
            req.entry.instrumentalUrl,
            req.vocalLevel,
            req.instLevel
          );
          lastOk = ok;

          if (ok) {
            set((s) => ({
              activeTrackId: req.trackId,
              activePerformanceMode: req.entry.performanceMode,
              stemsActive: true,
              mode: req.mode,
              vocalLevel: req.vocalLevel,
              instLevel: req.instLevel,
              readyByTrackId: { ...s.readyByTrackId, [req.trackId]: req.entry },
              variantsByTrackId: {
                ...s.variantsByTrackId,
                [req.trackId]: {
                  ...(s.variantsByTrackId[req.trackId] ?? {}),
                  [req.entry.performanceMode]: req.entry,
                },
              },
            }));
          } else if (!audioEngine.isStemsActive()) {
            set({
              activeTrackId: null,
              activePerformanceMode: null,
              stemsActive: false,
            });
          }
        }
      } finally {
        stemActivationInFlight = false;
      }
      return lastOk;
    },

    separateAndActivateTrack: async (track, initialMode = 'instrumental', performanceModeOverride) => {
      const pushToast = useUIStore.getState().pushToast;
      const pushHudToast = useUIStore.getState().pushHudToast;

      const status = get().status ?? (await get().refreshStatus());
      const targetPerfMode: StemPerformanceMode = performanceModeOverride ?? status.performanceMode ?? 'fast';
      const perfLabel = formatPerformanceModeLabel(targetPerfMode);

      // 1. Check if this EXACT quality mode is already cached
      const cachedExact =
        get().variantsByTrackId[track.id]?.[targetPerfMode] ??
        (await get().checkTrackCached(track, targetPerfMode));
      if (cachedExact) {
        const currentTrackId = usePlayerStore.getState().currentTrackId;
        if (currentTrackId === track.id) {
          const wasActive = get().stemsActive && get().activeTrackId === track.id;
          const nextMixMode = wasActive ? get().mode : initialMode;
          const nextVocal = wasActive ? get().vocalLevel : undefined;
          await get().activateCachedForTrack(track.id, cachedExact, nextMixMode, nextVocal);
          pushHudToast(`AI Stems · ${perfLabel}`, 'Loaded instantly from cache', 'success');
        }
        return cachedExact;
      }

      // 2. Ensure engine installed
      if (!status.installed) {
        pushToast(
          'AI Engine Required',
          'Open Settings → AI Stems and click "Install AI Engine".',
          'warning'
        );
        useUIStore.getState().setSettingsTab('ai-stems');
        return null;
      }

      // 3. Kick off non-blocking background separation (music & any existing stems keep playing!)
      set((s) => ({
        jobsByTrackId: {
          ...s.jobsByTrackId,
          [track.id]: {
            trackId: track.id,
            jobKind: 'separate',
            status: 'loading-model',
            pct: 2,
            stage: `Separating (${perfLabel})...`,
            performanceMode: targetPerfMode,
          },
        },
      }));

      const result = await vaultApi.stems.separate({
        trackId: track.id,
        filePath: track.filePath,
        fileSize: track.fileSize,
        mtimeMs: track.mtimeMs,
        modelFilename: status.selectedModel,
        performanceMode: targetPerfMode,
        trackTitle: track.title,
        trackArtist: track.artist,
      });

      if (
        result.status === 'ready' &&
        result.vocalsPath &&
        result.instrumentalPath &&
        result.vocalsUrl &&
        result.instrumentalUrl
      ) {
        const resolvedPerf = result.performanceMode ?? targetPerfMode;
        const entry: StemCacheEntry = {
          trackId: track.id,
          trackHash: result.trackHash ?? '',
          vocalsPath: result.vocalsPath,
          instrumentalPath: result.instrumentalPath,
          vocalsUrl: result.vocalsUrl,
          instrumentalUrl: result.instrumentalUrl,
          dryVocalsPath: result.dryVocalsPath ?? null,
          dryVocalsUrl: result.dryVocalsUrl ?? null,
          hasDryVocals: Boolean(result.hasDryVocals ?? result.dryVocalsUrl),
          modelFilename: result.modelFilename,
          performanceMode: resolvedPerf,
        };
        set((s) => ({
          readyByTrackId: { ...s.readyByTrackId, [track.id]: entry },
          variantsByTrackId: {
            ...s.variantsByTrackId,
            [track.id]: {
              ...(s.variantsByTrackId[track.id] ?? {}),
              [resolvedPerf]: entry,
            },
          },
          jobsByTrackId: { ...s.jobsByTrackId, [track.id]: result },
        }));
        void get().refreshStatus();
        void get().refreshCacheEntries();

        // Seamless millisecond hot-swap if this track is STILL the active track
        if (usePlayerStore.getState().currentTrackId === track.id) {
          try {
            const wasActive = get().stemsActive && get().activeTrackId === track.id;
            const nextMixMode = wasActive ? get().mode : initialMode;
            const nextVocal = wasActive ? get().vocalLevel : undefined;
            await get().activateCachedForTrack(track.id, entry, nextMixMode, nextVocal);
            pushHudToast(
              `AI Stems · ${formatPerformanceModeLabel(resolvedPerf)}`,
              'Switched seamlessly to synchronized stems',
              'success'
            );
          } catch (err) {
            pushToast(
              'Stem sync error',
              err instanceof Error ? err.message : 'Unable to switch to separated stems.',
              'error'
            );
          }
        } else {
          pushToast(`AI Stems Ready (${formatPerformanceModeLabel(resolvedPerf)})`, track.title, 'success');
        }
        return entry;
      }

      if (result.status === 'error') {
        pushToast('Separation Failed', result.error ?? 'Check Settings → AI Stems.', 'error');
      }
      return null;
    },

    switchOrGenerateQuality: async (track, targetPerfMode) => {
      const state = get();
      const isCurrentActive = state.stemsActive && state.activeTrackId === track.id;
      if (isCurrentActive && state.activePerformanceMode === targetPerfMode) {
        return state.variantsByTrackId[track.id]?.[targetPerfMode] ?? state.readyByTrackId[track.id] ?? null;
      }

      const existing = state.variantsByTrackId[track.id]?.[targetPerfMode];
      if (existing) {
        const nextMixMode = isCurrentActive ? state.mode : 'instrumental';
        const nextVocal = isCurrentActive ? state.vocalLevel : undefined;
        await get().activateCachedForTrack(track.id, existing, nextMixMode, nextVocal);
        useUIStore
          .getState()
          .pushHudToast(`AI Stems · ${formatPerformanceModeLabel(targetPerfMode)}`, 'Switched instantly from cache', 'success');
        return existing;
      }

      return get().separateAndActivateTrack(track, isCurrentActive ? state.mode : 'instrumental', targetPerfMode);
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
      set({ mode, vocalLevel, instLevel });
      audioEngine.setStemMix(vocalLevel, instLevel);

      // Self-heal if Zustand thought stems were active but AudioEngine recovered back to single deck
      const state = get();
      const currentTrackId = usePlayerStore.getState().currentTrackId;
      if (state.stemsActive && !audioEngine.isStemsActive() && !audioEngine.isStemSwapInFlight() && currentTrackId) {
        const entry =
          (state.activePerformanceMode
            ? state.variantsByTrackId[currentTrackId]?.[state.activePerformanceMode]
            : undefined) ?? state.readyByTrackId[currentTrackId];
        if (entry) {
          void get().activateCachedForTrack(currentTrackId, entry, mode, vocalLevel);
        }
      }
    },

    setVocalLevel: (level) => {
      const clamped = Math.max(0, Math.min(1, level));
      const instLevel = 1.0;
      const mode: StemPlaybackMode =
        clamped <= 0.01 ? 'instrumental' : clamped >= 0.99 ? 'full' : 'custom';
      set({ vocalLevel: clamped, instLevel, mode });
      audioEngine.setStemMix(clamped, instLevel);

      const state = get();
      const currentTrackId = usePlayerStore.getState().currentTrackId;
      if (state.stemsActive && !audioEngine.isStemsActive() && !audioEngine.isStemSwapInFlight() && currentTrackId) {
        const entry =
          (state.activePerformanceMode
            ? state.variantsByTrackId[currentTrackId]?.[state.activePerformanceMode]
            : undefined) ?? state.readyByTrackId[currentTrackId];
        if (entry) {
          void get().activateCachedForTrack(currentTrackId, entry, mode, clamped);
        }
      }
    },

    deactivateStemsForTrackChange: (nextTrackId) => {
      if (pendingStemActivation && pendingStemActivation.trackId !== nextTrackId) {
        pendingStemActivation = null;
      }
      if (get().activeTrackId !== nextTrackId) {
        if (audioEngine.isStemSwapInFlight()) {
          audioEngine.disableStems(false);
        }
        set({
          activeTrackId: null,
          activePerformanceMode: null,
          stemsActive: false,
          mode: 'full',
          vocalLevel: 1.0,
          instLevel: 1.0,
        });
      }
    },

    exportTrackStem: async (track, stemKind, options) => {
      const pushToast = useUIStore.getState().pushToast;
      const state = get();
      const activeForTrack =
        state.stemsActive && state.activeTrackId === track.id && state.activePerformanceMode
          ? state.variantsByTrackId[track.id]?.[state.activePerformanceMode]
          : undefined;
      let entry: StemCacheEntry | null =
        activeForTrack ?? state.readyByTrackId[track.id] ?? (await get().checkTrackCached(track));

      if (!entry) {
        const status = get().status ?? (await get().refreshStatus());
        if (!status.installed) {
          pushToast(
            'AI Engine Not Installed',
            'Install the engine in Settings → AI Stems to export vocals/instrumental.',
            'warning'
          );
          useUIStore.getState().setSettingsTab('ai-stems');
          return null;
        }
        const targetPerfMode = status.performanceMode ?? 'fast';
        pushToast(
          'Separating track for export...',
          `${track.title} (${stemKind === 'vocals' ? 'Vocals' : 'Instrumental'} · ${formatPerformanceModeLabel(targetPerfMode)})`,
          'info'
        );
        const res = await vaultApi.stems.separate({
          trackId: track.id,
          filePath: track.filePath,
          fileSize: track.fileSize,
          mtimeMs: track.mtimeMs,
          modelFilename: status.selectedModel,
          performanceMode: targetPerfMode,
          trackTitle: track.title,
          trackArtist: track.artist,
        });
        if (
          res.status !== 'ready' ||
          !res.vocalsPath ||
          !res.instrumentalPath ||
          !res.vocalsUrl ||
          !res.instrumentalUrl
        ) {
          if (res.status === 'error') {
            pushToast('Separation Error', res.error ?? 'Unable to isolate stems.', 'error');
          }
          return null;
        }
        const resolvedPerf = res.performanceMode ?? targetPerfMode;
        entry = {
          trackId: track.id,
          trackHash: res.trackHash ?? '',
          vocalsPath: res.vocalsPath,
          instrumentalPath: res.instrumentalPath,
          vocalsUrl: res.vocalsUrl,
          instrumentalUrl: res.instrumentalUrl,
          dryVocalsPath: res.dryVocalsPath ?? null,
          dryVocalsUrl: res.dryVocalsUrl ?? null,
          hasDryVocals: Boolean(res.hasDryVocals ?? res.dryVocalsUrl),
          modelFilename: res.modelFilename,
          performanceMode: resolvedPerf,
        };
        set((s) => ({
          readyByTrackId: { ...s.readyByTrackId, [track.id]: entry! },
          variantsByTrackId: {
            ...s.variantsByTrackId,
            [track.id]: {
              ...(s.variantsByTrackId[track.id] ?? {}),
              [resolvedPerf]: entry!,
            },
          },
        }));
        void get().refreshStatus();
        void get().refreshCacheEntries();
      }

      const cleaner = get().vocalCleaner;
      const shouldBakeCleanDsp =
        stemKind === 'vocals' && (options?.applyVocalCleaner ?? cleaner.enabled);
      const exportFormat: AudioExportFormat = options?.format ?? 'flac';
      const qualitySuffix = entry.performanceMode === 'studio' ? ' [Studio Max]' : '';

      if (shouldBakeCleanDsp) {
        const vocalsSourceUrl = pickEffectiveVocalsUrl(entry, cleaner);
        const effectiveCleaner: VocalCleanerConfig = {
          ...cleaner,
          enabled: true,
        };
        pushToast(
          'Rendering cleaned vocals...',
          `${track.title} · ${formatVocalCleanerLevelLabel(effectiveCleaner.level)}${
            effectiveCleaner.useAiDereverb && entry.hasDryVocals ? ' + AI De-Reverb' : ''
          }`,
          'info'
        );
        try {
          const wavBytes = await renderTrackMixToWav({
            audioUrl: vocalsSourceUrl,
            stemVocalsUrl: vocalsSourceUrl,
            stemInstUrl: null,
            vocalLevel: 1.0,
            instLevel: 0.0,
            vocalCleaner: effectiveCleaner,
            bypassMasterFx: true,
            eqConfig: useEqStore.getState(),
            slowedReverb: usePlayerStore.getState().slowedReverb,
            studioFx: usePlayerStore.getState().studioFx,
          });
          const dryTag = effectiveCleaner.useAiDereverb && entry.hasDryVocals ? ' Dry' : '';
          const levelTag = formatVocalCleanerLevelLabel(effectiveCleaner.level);
          const defaultName = `${track.title} (Acapella Clean ${levelTag}${dryTag}${qualitySuffix})`;
          const saved = await vaultApi.dialogs.saveAudioFile(defaultName, wavBytes, exportFormat);
          if (saved) {
            pushToast('Exported Clean Vocals', saved, 'success');
          }
          return saved;
        } catch (err) {
          pushToast(
            'Vocal Export Error',
            err instanceof Error ? err.message : 'Unable to render cleaned vocals.',
            'error'
          );
          return null;
        }
      }

      const useDryDirect = stemKind === 'vocals' && cleaner.useAiDereverb && entry.dryVocalsPath;
      const srcPath =
        stemKind === 'vocals'
          ? useDryDirect
            ? entry.dryVocalsPath!
            : entry.vocalsPath
          : entry.instrumentalPath;
      const suffix =
        stemKind === 'vocals'
          ? ` (Acapella${useDryDirect ? ' - AI Dry Vocals' : ' - Vocals'}${qualitySuffix})`
          : ` (Instrumental${qualitySuffix})`;
      const saved = await vaultApi.stems.exportStem(srcPath, `${track.title}${suffix}`);
      if (saved) {
        pushToast(
          stemKind === 'vocals' ? 'Exported Vocals' : 'Exported Instrumental',
          saved,
          'success'
        );
      }
      return saved;
    },

    exportTrackStemZip: async (track, performanceModeOverride) => {
      const pushToast = useUIStore.getState().pushToast;
      const state = get();
      const variantMap = state.variantsByTrackId[track.id];
      const activeForTrack =
        state.stemsActive && state.activeTrackId === track.id && state.activePerformanceMode
          ? variantMap?.[state.activePerformanceMode]
          : undefined;
      const requestedVariant = performanceModeOverride ? variantMap?.[performanceModeOverride] : undefined;
      const entry: StemCacheEntry | null =
        requestedVariant ??
        activeForTrack ??
        state.readyByTrackId[track.id] ??
        (await get().checkTrackCached(track, performanceModeOverride));

      if (!entry) {
        pushToast(
          'Stems Not Ready',
          'Separate track stems first before exporting a .zip pack.',
          'warning'
        );
        return null;
      }

      set({ exportingZipTrackId: track.id });
      try {
        const res = await vaultApi.stems.exportZip({
          trackId: track.id,
          trackTitle: track.title,
          trackArtist: track.artist,
          eraName: track.eraName,
          bpm: track.bpm,
          musicalKey: track.musicalKey,
          performanceMode: entry.performanceMode,
          vocalsPath: entry.vocalsPath,
          instrumentalPath: entry.instrumentalPath,
          dryVocalsPath: entry.dryVocalsPath ?? null,
          sidecarLrcPath: track.lrcPath ?? null,
        });

        if (res.cancelled || !res.filePath) {
          return res;
        }

        useXpStore.getState().recordStemZipExport();
        const fileName = res.filePath.split(/[/\\]/).pop() || `${track.title} - Stems.zip`;
        const sizeLabel =
          res.totalBytes >= 1048576
            ? `${(res.totalBytes / 1048576).toFixed(1)} MB`
            : `${Math.max(1, Math.round(res.totalBytes / 1024))} KB`;
        pushToast(
          'Exported Stem Pack (.zip)',
          `Exported ${res.fileCount} files to ${fileName} (${sizeLabel})`,
          'success'
        );
        return res;
      } catch (err) {
        pushToast(
          'ZIP Export Failed',
          err instanceof Error ? err.message : 'Unable to create stem ZIP archive.',
          'error'
        );
        return null;
      } finally {
        set((s) => (s.exportingZipTrackId === track.id ? { exportingZipTrackId: null } : s));
      }
    },

    enqueueBatchSeparation: (tracks, performanceModeOverride) => {
      if (tracks.length === 0) return 0;
      const mode: StemPerformanceMode =
        performanceModeOverride ?? get().status?.performanceMode ?? 'fast';
      const existing = get().batchQueue;
      const existingKeys = new Set(
        existing
          .filter((j) => j.status === 'queued' || j.status === 'running')
          .map((j) => `${j.track.id}:${j.performanceMode}`)
      );

      const additions: BatchStemJob[] = [];
      for (const track of tracks) {
        const key = `${track.id}:${mode}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        additions.push({
          id: `${track.id}-${mode}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          track,
          performanceMode: mode,
          status: 'queued',
          pct: 0,
          stage: 'Queued',
        });
      }

      if (additions.length === 0) {
        useUIStore
          .getState()
          .pushToast('Already in AI Stems Queue', 'Selected tracks are already queued for separation.', 'info');
        return 0;
      }
      set((s) => ({ batchQueue: [...s.batchQueue, ...additions] }));
      useUIStore.getState().pushToast(
        'Added to AI Stems Queue',
        `${additions.length} ${additions.length === 1 ? 'track' : 'tracks'} · ${formatPerformanceModeLabel(mode)} mode (Stems Vault)`,
        'success'
      );
      void processBatchQueue();
      return additions.length;
    },

    removeBatchItem: (jobId) => {
      const target = get().batchQueue.find((j) => j.id === jobId);
      if (target && target.status === 'running') {
        void vaultApi.stems.cancel(target.track.id);
      }
      set((s) => ({ batchQueue: s.batchQueue.filter((j) => j.id !== jobId) }));
    },

    clearCompletedBatch: () => {
      set((s) => ({
        batchQueue: s.batchQueue.filter((j) => j.status === 'queued' || j.status === 'running'),
      }));
    },

    cancelBatchQueue: async () => {
      batchAbortRequested = true;
      const running = get().batchQueue.find((j) => j.status === 'running');
      if (running) {
        await vaultApi.stems.cancel(running.track.id);
      }
      set((s) => ({
        batchQueue: s.batchQueue.map((j) =>
          j.status === 'queued' || j.status === 'running'
            ? { ...j, status: 'cancelled', pct: 0, stage: 'Cancelled' }
            : j
        ),
        batchRunning: false,
      }));
    },
  };
});
