import type {
  AudioExportFormat,
  AudioTrack,
  BatchRenameRequestItem,
  BatchRenameResultItem,
  CachedStemsResult,
  ClipCoverResolvePayload,
  ClipCoverResolveResult,
  ClipVideoCapabilities,
  ClipVideoExportPayload,
  ClipVideoExportProgress,
  ClipVideoExportResult,
  LyricSyncCacheEntry,
  LyricSyncMode,
  MemoryStats,
  RadioMoodScanProgress,
  RadioMoodScanResult,
  RadioMoodScanTrackInput,
  ScanProgress,
  StemsCacheListItem,
  StemsEngineStatus,
  StemsJobProgress,
  StemsSetupProgress,
  StemZipExportPayload,
  StemZipExportResult,
  SweepResult,
  WordSyncEnvironmentStatus,
  WordSyncProgressEvent,
} from '../types';
import {
  DEFAULT_WORD_SYNC_MODEL_ID,
  EMPTY_BATCH_ALIGNMENT_STATE,
  type AlignmentEngineId,
  type BatchAlignmentState,
  type DeleteWordSyncCacheResult,
  type DeleteWordSyncCacheScope,
  type EngineAvailabilityReport,
  type HybridLanguagePref,
  type TrackEngineEntriesResult,
  type WordSyncProvenanceSummary,
} from '../audio/lyricSyncTypes';
import { extractLyricMoodFeatures, MOOD_CLASSIFIER_VERSION } from '../audio/radioMoodClassifier';
import { searchLyricsContent, type LocalLyricSearchHit } from './lyricSearch';

interface ApiProxyRequest {
  url: string;
  headers?: Record<string, string>;
  bypassCache?: boolean;
  ttlMs?: number;
  provider?: 'juicewrld' | 'genius' | 'generic';
}

interface ApiProxyResponse {
  ok: boolean;
  status: number;
  statusText: string;
  contentType: string;
  body: string;
  fromCache: boolean;
  etag: string | null;
  rateLimitRemaining: number | null;
  rateLimitReset: number | null;
  error?: string;
}

export interface VaultBridgeApi {
  isElectron: boolean;
  platform: string;
  toAudioUrl: (filePath: string) => string;
  toArtUrl: (cacheKey: string) => string;
  toRemoteAudioProxyUrl?: (remoteUrl: string) => string;
  dialogs: {
    pickFolders: () => Promise<string[]>;
    pickImageFile: () => Promise<{ cacheKey: string; mediaUrl: string; filePath: string } | null>;
    saveDroppedCoverImage: (payload: {
      bytes: Uint8Array;
      mimeType?: string;
      fileName?: string;
    }) => Promise<{ cacheKey: string; mediaUrl: string; filePath: string } | null>;
    pickAudioFile: () => Promise<{ filePath: string; fileName: string; mediaUrl: string } | null>;
    pickLrcFile: () => Promise<{ filePath: string; content: string } | null>;
    saveLrcFile: (defaultName: string, content: string) => Promise<string | null>;
    saveWavFile: (defaultName: string, wavBytes: Uint8Array) => Promise<string | null>;
    saveAudioFile: (
      defaultName: string,
      wavBytes: Uint8Array,
      format: AudioExportFormat
    ) => Promise<string | null>;
    pickM3u8File: () => Promise<{ name: string; paths: string[]; cancelled?: boolean }>;
    saveM3u8File: (payload: {
      name: string;
      tracks: Array<{ title: string; artist: string; duration: number; filePath: string }>;
    }) => Promise<string | null>;
  };
  audio: {
    measureLoudness: (filePath: string) => Promise<{ lufs: number | null; gainDb: number }>;
  };
  storage: {
    read: <T>(name: string, fallback: T) => Promise<T>;
    write: <T>(name: string, data: T) => Promise<boolean>;
    getDbPath: () => Promise<string>;
  };
  backup: {
    export: () => Promise<{ ok: boolean; filePath?: string; cancelled?: boolean; error?: string }>;
    restore: () => Promise<{
      ok: boolean;
      cancelled?: boolean;
      storesRestored?: number;
      lyricsRestored?: number;
      error?: string;
    }>;
    pickFile: () => Promise<{
      ok: boolean;
      cancelled?: boolean;
      filePath?: string;
      data?: unknown;
      error?: string;
    }>;
    applyBundle: (
      bundle: unknown
    ) => Promise<{ ok: boolean; storesRestored?: number; lyricsRestored?: number; error?: string }>;
  };
  notifications: {
    showTrackChange: (payload: {
      title: string;
      artist: string;
      era?: string | null;
      artCacheKey?: string | null;
    }) => Promise<boolean>;
  };
  library: {
    setFolders: (folders: string[]) => Promise<boolean>;
    allowExtraAudio: (filePath: string) => Promise<string>;
    scan: (roots: string[], existingTracks: AudioTrack[]) => Promise<AudioTrack[]>;
    cancelScan: () => Promise<void>;
    onScanProgress: (cb: (progress: ScanProgress) => void) => () => void;
    setWatcherEnabled: (enabled: boolean) => Promise<{
      enabled: boolean;
      watchingCount: number;
      folders: string[];
      lastEventAt: number | null;
      error: string | null;
    }>;
    getWatcherStatus: () => Promise<{
      enabled: boolean;
      watchingCount: number;
      folders: string[];
      lastEventAt: number | null;
      error: string | null;
    }>;
    onWatcherDelta: (
      cb: (delta: { addedOrUpdated: AudioTrack[]; removedPaths: string[]; timestamp: number }) => void
    ) => () => void;
  };
  lyrics: {
    read: (trackId: string, sidecarPath?: string | null) => Promise<{ content: string; source: 'sidecar' | 'vault' } | null>;
    write: (trackId: string, content: string, sidecarTargetPath?: string | null) => Promise<string>;
    delete: (trackId: string) => Promise<boolean>;
    list: () => Promise<Array<{ key: string; fileName: string; sizeBytes: number; empty: boolean }>>;
    searchLocal: (
      query: string,
      sidecarEntries?: Array<{ trackId: string; lrcPath: string }>,
      limit?: number
    ) => Promise<LocalLyricSearchHit[]>;
  };
  shell: {
    showInFolder: (filePath: string) => Promise<void>;
    trashItem: (filePath: string) => Promise<boolean>;
    openExternal: (url: string) => Promise<void>;
    batchRenameFiles: (items: BatchRenameRequestItem[]) => Promise<BatchRenameResultItem[]>;
  };
  api: {
    proxy: (req: ApiProxyRequest) => Promise<ApiProxyResponse>;
    downloadCover: (url: string) => Promise<{ cacheKey: string; mediaUrl: string; filePath: string }>;
  };
  waveform: {
    sample: (
      trackId: string,
      filePath: string,
      mtimeMs: number
    ) => Promise<{
      kind: 'pcm-peaks' | 'audio-bytes' | 'error';
      peaks?: number[];
      bytes?: Uint8Array;
      fileSize?: number;
      mimeType?: string;
      error?: string;
    }>;
    savePeaks: (trackId: string, mtimeMs: number, peaks: number[]) => Promise<boolean>;
  };
  mpris: {
    update: (state: unknown) => Promise<{ active: boolean; busName: string; error: string | null }>;
    setEnabled: (enabled: boolean) => Promise<{ active: boolean; busName: string; error: string | null }>;
    status: () => Promise<{ active: boolean; busName: string; error: string | null }>;
    onCommand: (cb: (cmd: unknown) => void) => () => void;
  };
  discord: {
    update: (state: unknown) => Promise<{ connected: boolean; socketPath: string | null; clientId: string; error: string | null }>;
    reconnect: () => Promise<{ connected: boolean; socketPath: string | null; clientId: string; error: string | null }>;
    status: () => Promise<{ connected: boolean; socketPath: string | null; clientId: string; error: string | null }>;
  };
  memory: {
    stats: () => Promise<MemoryStats>;
    sweep: () => Promise<SweepResult>;
  };
  mini: {
    open: () => Promise<boolean>;
    close: () => Promise<boolean>;
    toggle: () => Promise<boolean>;
    restoreMain: () => Promise<void>;
    syncState: (state: unknown) => void;
    sendCommand: (cmd: unknown) => void;
    onState: (cb: (state: unknown) => void) => () => void;
    onCommand: (cb: (cmd: unknown) => void) => () => void;
    onClosed: (cb: () => void) => () => void;
  };
  stems: {
    getStatus: () => Promise<StemsEngineStatus>;
    installEngine: () => Promise<{ ok: boolean; error?: string; status: StemsEngineStatus }>;
    downloadModel: (modelFilename?: string) => Promise<{ ok: boolean; error?: string; status: StemsEngineStatus }>;
    setConfig: (patch: {
      selectedModel?: string;
      cacheLimitGb?: number;
      performanceMode?: 'fast' | 'balanced' | 'studio';
    }) => Promise<StemsEngineStatus>;
    clearCache: () => Promise<{ freedBytes: number; status: StemsEngineStatus }>;
    checkCached: (
      filePath: string,
      fileSize: number,
      mtimeMs: number,
      modelFilename?: string,
      performanceMode?: 'fast' | 'balanced' | 'studio'
    ) => Promise<CachedStemsResult>;
    separate: (payload: {
      trackId: string;
      filePath: string;
      fileSize: number;
      mtimeMs: number;
      modelFilename?: string;
      performanceMode?: 'fast' | 'balanced' | 'studio';
      trackTitle?: string;
      trackArtist?: string;
    }) => Promise<StemsJobProgress>;
    dereverb: (payload: {
      trackId: string;
      trackHash: string;
      vocalsPath: string;
      performanceMode?: 'fast' | 'balanced' | 'studio';
    }) => Promise<StemsJobProgress>;
    listCacheEntries: () => Promise<StemsCacheListItem[]>;
    deleteCacheEntry: (
      trackHash: string
    ) => Promise<{ ok: boolean; freedBytes: number; status: StemsEngineStatus }>;
    cancel: (trackId?: string) => Promise<boolean>;
    exportStem: (sourceStemPath: string, defaultName: string) => Promise<string | null>;
    exportZip: (payload: StemZipExportPayload) => Promise<StemZipExportResult>;
    onSetupProgress: (cb: (progress: StemsSetupProgress) => void) => () => void;
    onJobProgress: (cb: (progress: StemsJobProgress) => void) => () => void;
  };
  radio: {
    scanMoodIndex: (tracks: RadioMoodScanTrackInput[]) => Promise<RadioMoodScanResult>;
    onMoodScanProgress: (cb: (progress: RadioMoodScanProgress) => void) => () => void;
  };
  lyricsSync: {
    getEnvironment: () => Promise<WordSyncEnvironmentStatus>;
    installEngine: (opts?: {
      backend?: 'auto' | 'rocm' | 'cpu';
      modelId?: string;
    }) => Promise<{ ok: boolean; error?: string; canFallbackToCpu?: boolean }>;
    downloadModel: (modelId: string) => Promise<{ ok: boolean; error?: string }>;
    setActiveModel: (modelId: string) => Promise<{ ok: boolean }>;
    deleteModel: (modelId: string) => Promise<{ ok: boolean; error?: string }>;
    uninstallEngine: () => Promise<{ ok: boolean }>;
    cancelJob: () => Promise<boolean>;
    clearCache: () => Promise<{ cleared: number }>;
    deleteWordSyncCache: (
      trackKey: string,
      scope?: DeleteWordSyncCacheScope
    ) => Promise<DeleteWordSyncCacheResult>;
    getCached: (
      trackId: string,
      lrcHash?: string,
      filter?: { modelId?: string; mode?: LyricSyncMode; engineId?: AlignmentEngineId }
    ) => Promise<LyricSyncCacheEntry | null>;
    getProvenance: (trackIds?: string[]) => Promise<WordSyncProvenanceSummary>;
    getEngineAvailability: (forceRefresh?: boolean) => Promise<EngineAvailabilityReport>;
    installHybridModels: () => Promise<{ ok: boolean; error?: string }>;
    getTrackEngines: (
      trackId: string,
      opts?: { lrcHash?: string; preferredEngine?: AlignmentEngineId }
    ) => Promise<TrackEngineEntriesResult>;
    alignTrack: (payload: {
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
    }) => Promise<{
      ok: boolean;
      cancelled?: boolean;
      yielded?: boolean;
      fromCache?: boolean;
      downgradeBlocked?: boolean;
      canUpgradeToDryVocals?: boolean;
      canUpgradeToRawVocals?: boolean;
      entry?: LyricSyncCacheEntry;
      error?: string;
    }>;
    cancelAlign: () => Promise<boolean>;
    unloadWorker: () => Promise<boolean>;
    enqueueBatch: (payload: {
      trackIds: string[];
      engineId?: AlignmentEngineId;
      language?: HybridLanguagePref;
      mode?: LyricSyncMode;
      force?: boolean;
      idleVramUnloadSec?: 0 | 90 | 300;
      preferRawVocals?: boolean;
      allowDowngradeToFullMix?: boolean;
      label?: string;
    }) => Promise<{
      ok: boolean;
      enqueued: number;
      batchState: BatchAlignmentState;
      error?: string;
    }>;
    cancelBatch: () => Promise<boolean>;
    clearCompletedBatch: () => Promise<BatchAlignmentState>;
    getBatchStatus: () => Promise<BatchAlignmentState>;
    onProgress: (cb: (event: WordSyncProgressEvent) => void) => () => void;
  };
  clip: {
    getVideoCapabilities: () => Promise<ClipVideoCapabilities>;
    resolveCover: (payload: ClipCoverResolvePayload) => Promise<ClipCoverResolveResult>;
    exportVideo: (payload: ClipVideoExportPayload) => Promise<ClipVideoExportResult>;
    cancelVideo: (jobId: string) => Promise<boolean>;
    onVideoProgress: (cb: (progress: ClipVideoExportProgress) => void) => () => void;
  };
}

declare global {
  interface Window {
    vaultApi?: VaultBridgeApi;
  }
}

const memStore = new Map<string, string>();

function makeMockMemoryStats(): MemoryStats {
  const perf = performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } };
  const heapMB = perf.memory ? Math.round((perf.memory.usedJSHeapSize / 1048576) * 10) / 10 : 42.5;
  return {
    timestamp: Date.now(),
    mainRssMB: heapMB,
    mainHeapUsedMB: heapMB,
    mainHeapTotalMB: heapMB + 24,
    mainExternalMB: 4.2,
    totalWorkingSetMB: heapMB + 38,
    processBreakdown: [{ type: 'Browser Preview', pid: 0, workingSetMB: heapMB }],
    gcExposed: false,
    diskCache: {
      coversBytes: 0,
      coversCount: 0,
      coversMaxBytes: 200 * 1024 * 1024,
      apiBytes: 0,
      apiCount: 0,
      apiMaxBytes: 50 * 1024 * 1024,
      waveformsBytes: 0,
      waveformsCount: 0,
      waveformsMaxBytes: 20 * 1024 * 1024,
      totalBytes: 0,
    },
    lastSweepAt: null,
  };
}

const browserFallbackApi: VaultBridgeApi = {
  isElectron: false,
  platform: 'linux',
  toAudioUrl: (filePath) => filePath,
  toArtUrl: (cacheKey) => cacheKey,
  toRemoteAudioProxyUrl: (remoteUrl) => {
    try {
      const u = new URL(remoteUrl);
      if (u.hostname === 'juicewrld.io') {
        return `/jw-proxy${u.pathname}${u.search}`;
      }
    } catch {
      // ignore
    }
    return remoteUrl;
  },
  dialogs: {
    pickFolders: async () => [],
    pickImageFile: async () => null,
    saveDroppedCoverImage: async (payload) => {
      if (!payload?.bytes || payload.bytes.byteLength === 0) return null;
      const copy = new Uint8Array(payload.bytes.byteLength);
      copy.set(payload.bytes);
      const blob = new Blob([copy.buffer], { type: payload.mimeType || 'image/jpeg' });
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Could not read dropped image'));
        reader.readAsDataURL(blob);
      });
      return { cacheKey: dataUrl, mediaUrl: dataUrl, filePath: payload.fileName ?? 'dropped-cover' };
    },
    pickAudioFile: async () => null,
    pickLrcFile: async () => null,
    saveLrcFile: async () => null,
    saveWavFile: async (defaultName, wavBytes) => {
      const safe = defaultName.replace(/[/\\?%*:|"<>]/g, '_') || '999-vault-mix';
      const fileName = safe.toLowerCase().endsWith('.wav') ? safe : `${safe}.wav`;
      const copy = new Uint8Array(wavBytes.byteLength);
      copy.set(wavBytes);
      const blob = new Blob([copy.buffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      return fileName;
    },
    saveAudioFile: async (defaultName, wavBytes) => {
      // Browser preview always saves WAV directly
      return browserFallbackApi.dialogs.saveWavFile(defaultName, wavBytes);
    },
    pickM3u8File: async () => ({ name: '', paths: [], cancelled: true }),
    saveM3u8File: async (payload) => {
      const lines = ['#EXTM3U', `#PLAYLIST:${payload.name}`];
      for (const t of payload.tracks) {
        lines.push(`#EXTINF:${Math.round(t.duration || -1)},${t.artist} - ${t.title}`);
        lines.push(t.filePath);
      }
      const safe = payload.name.replace(/[/\\?%*:|"<>]/g, '_') || 'playlist';
      const blob = new Blob([`${lines.join('\n')}\n`], { type: 'audio/x-mpegurl;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safe}.m3u8`;
      a.click();
      URL.revokeObjectURL(url);
      return `${safe}.m3u8`;
    },
  },
  audio: {
    measureLoudness: async () => ({ lufs: null, gainDb: 0 }),
  },
  storage: {
    read: async <T>(name: string, fallback: T): Promise<T> => {
      try {
        const raw = memStore.get(name) ?? localStorage.getItem(`v999:${name}`);
        if (!raw) return fallback;
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    },
    write: async <T>(name: string, data: T): Promise<boolean> => {
      const json = JSON.stringify(data);
      memStore.set(name, json);
      try {
        localStorage.setItem(`v999:${name}`, json);
      } catch {
        // ignore quota errors
      }
      return true;
    },
    getDbPath: async () => '~/.config/999-vault-linux/vault-db.json',
  },
  backup: {
    export: async () => {
      try {
        const stores: Record<string, unknown> = {};
        for (const name of ['library', 'playlists', 'radios', 'settings', 'stats', 'games']) {
          const raw = memStore.get(name) ?? localStorage.getItem(`v999:${name}`);
          if (raw) stores[name] = JSON.parse(raw);
        }
        const stamp = new Date().toISOString().slice(0, 10);
        const fileName = `999-vault-backup-${stamp}.json`;
        const bundle = { app: '999-vault-linux', version: 1, exportedAt: Date.now(), stores, lyrics: {} };
        const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
        return { ok: true, filePath: fileName };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    restore: async () => ({
      ok: false,
      error: 'Use Import with Preview to select a JSON backup file.',
    }),
    pickFile: async () => {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        let settled = false;
        const done = (res: { ok: boolean; cancelled?: boolean; filePath?: string; data?: unknown; error?: string }) => {
          if (settled) return;
          settled = true;
          resolve(res);
        };
        input.onchange = async () => {
          const file = input.files?.[0];
          if (!file) {
            done({ ok: false, cancelled: true });
            return;
          }
          try {
            const text = await file.text();
            done({ ok: true, filePath: file.name, data: JSON.parse(text) });
          } catch (err) {
            done({ ok: false, error: err instanceof Error ? err.message : String(err) });
          }
        };
        input.oncancel = () => done({ ok: false, cancelled: true });
        input.click();
      });
    },
    applyBundle: async (bundle: unknown) => {
      try {
        const obj = bundle as { stores?: Record<string, unknown>; lyrics?: Record<string, string> };
        let storesRestored = 0;
        let lyricsRestored = 0;
        if (obj && typeof obj === 'object' && obj.stores && typeof obj.stores === 'object') {
          for (const [k, v] of Object.entries(obj.stores)) {
            const json = JSON.stringify(v);
            memStore.set(k, json);
            try {
              localStorage.setItem(`v999:${k}`, json);
            } catch {
              // ignore quota
            }
            storesRestored++;
          }
        }
        if (obj && typeof obj === 'object' && obj.lyrics && typeof obj.lyrics === 'object') {
          for (const [k, v] of Object.entries(obj.lyrics)) {
            if (typeof v !== 'string') continue;
            const key = k.replace(/\.lrc$/i, '');
            memStore.set(`lrc:${key}`, v);
            try {
              localStorage.setItem(`v999:lrc:${key}`, v);
            } catch {
              // ignore
            }
            lyricsRestored++;
          }
        }
        return { ok: true, storesRestored, lyricsRestored };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
  },
  notifications: {
    showTrackChange: async () => false,
  },
  library: {
    setFolders: async () => true,
    allowExtraAudio: async (p) => p,
    scan: async (_r, existing) => existing,
    cancelScan: async () => {},
    onScanProgress: () => () => {},
    setWatcherEnabled: async (enabled) => ({
      enabled,
      watchingCount: 0,
      folders: [],
      lastEventAt: null,
      error: null,
    }),
    getWatcherStatus: async () => ({
      enabled: false,
      watchingCount: 0,
      folders: [],
      lastEventAt: null,
      error: null,
    }),
    onWatcherDelta: () => () => {},
  },
  lyrics: {
    read: async (id) => {
      const raw = memStore.get(`lrc:${id}`) ?? localStorage.getItem(`v999:lrc:${id}`);
      return raw ? { content: raw, source: 'vault' } : null;
    },
    write: async (id, content) => {
      memStore.set(`lrc:${id}`, content);
      try {
        localStorage.setItem(`v999:lrc:${id}`, content);
      } catch {
        // ignore
      }
      return `vault://${id}.lrc`;
    },
    delete: async (id) => {
      memStore.delete(`lrc:${id}`);
      try {
        localStorage.removeItem(`v999:lrc:${id}`);
      } catch {
        // ignore
      }
      return true;
    },
    list: async () => {
      const seen = new Map<string, { key: string; fileName: string; sizeBytes: number; empty: boolean }>();
      for (const [k, v] of memStore.entries()) {
        if (!k.startsWith('lrc:')) continue;
        const key = k.slice(4);
        seen.set(key, { key, fileName: `${key}.lrc`, sizeBytes: v.length, empty: v.trim().length === 0 });
      }
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const storageKey = localStorage.key(i);
          if (!storageKey || !storageKey.startsWith('v999:lrc:')) continue;
          const key = storageKey.slice('v999:lrc:'.length);
          const raw = localStorage.getItem(storageKey) ?? '';
          seen.set(key, { key, fileName: `${key}.lrc`, sizeBytes: raw.length, empty: raw.trim().length === 0 });
        }
      } catch {
        // ignore
      }
      return Array.from(seen.values());
    },
    searchLocal: async (query, _sidecarEntries = [], limit = 40) => {
      const seen = new Map<string, string>();
      for (const [k, v] of memStore.entries()) {
        if (!k.startsWith('lrc:')) continue;
        seen.set(k.slice(4), v);
      }
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const storageKey = localStorage.key(i);
          if (!storageKey || !storageKey.startsWith('v999:lrc:')) continue;
          const key = storageKey.slice('v999:lrc:'.length);
          if (!seen.has(key)) {
            const raw = localStorage.getItem(storageKey);
            if (raw) seen.set(key, raw);
          }
        }
      } catch {
        // ignore
      }
      const hits: LocalLyricSearchHit[] = [];
      for (const [trackId, raw] of seen.entries()) {
        const hit = searchLyricsContent(raw, query);
        if (hit) {
          hits.push({ trackId, source: 'vault', ...hit });
        }
      }
      return hits.sort((a, b) => b.score - a.score).slice(0, limit);
    },
  },
  shell: {
    showInFolder: async () => {},
    trashItem: async () => false,
    openExternal: async (url) => {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    batchRenameFiles: async (items) =>
      items.map((item) => ({
        trackId: item.trackId,
        ok: false,
        oldPath: item.sourcePath,
        error: 'Disk file renaming is available in the desktop Linux app',
      })),
  },
  api: {
    proxy: async (req) => {
      try {
        let targetUrl = req.url;
        try {
          const parsed = new URL(req.url);
          if (parsed.hostname === 'juicewrld.io') {
            targetUrl = `/jw-proxy${parsed.pathname}${parsed.search}`;
          }
        } catch {
          // keep original url
        }
        const res = await fetch(targetUrl, { headers: req.headers });
        const body = await res.text();
        return {
          ok: res.ok,
          status: res.status,
          statusText: res.statusText,
          contentType: res.headers.get('content-type') ?? 'application/json',
          body,
          fromCache: false,
          etag: res.headers.get('etag'),
          rateLimitRemaining: null,
          rateLimitReset: null,
          error: res.ok ? undefined : `HTTP ${res.status}`,
        };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          statusText: 'Network Error',
          contentType: 'text/plain',
          body: '',
          fromCache: false,
          etag: null,
          rateLimitRemaining: null,
          rateLimitReset: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    downloadCover: async (url) => ({ cacheKey: url, mediaUrl: url, filePath: '' }),
  },
  waveform: {
    sample: async () => ({ kind: 'error', error: 'Local filesystem waveform sampling requires Electron desktop' }),
    savePeaks: async () => false,
  },
  mpris: {
    update: async () => ({ active: false, busName: 'org.mpris.MediaPlayer2.vault999', error: 'Desktop D-Bus unavailable in browser mode' }),
    setEnabled: async () => ({ active: false, busName: 'org.mpris.MediaPlayer2.vault999', error: 'Desktop D-Bus unavailable in browser mode' }),
    status: async () => ({ active: false, busName: 'org.mpris.MediaPlayer2.vault999', error: 'Desktop D-Bus unavailable in browser mode' }),
    onCommand: () => () => {},
  },
  discord: {
    update: async () => ({ connected: false, socketPath: null, clientId: '', error: 'Linux IPC unavailable in browser mode' }),
    reconnect: async () => ({ connected: false, socketPath: null, clientId: '', error: 'Linux IPC unavailable in browser mode' }),
    status: async () => ({ connected: false, socketPath: null, clientId: '', error: 'Linux IPC unavailable in browser mode' }),
  },
  memory: {
    stats: async () => makeMockMemoryStats(),
    sweep: async () => {
      const before = makeMockMemoryStats();
      return { timestamp: Date.now(), freedMainMB: 0, freedDiskBytes: 0, before, after: before };
    },
  },
  mini: {
    open: async () => false,
    close: async () => false,
    toggle: async () => false,
    restoreMain: async () => {},
    syncState: () => {},
    sendCommand: () => {},
    onState: () => () => {},
    onCommand: () => () => {},
    onClosed: () => () => {},
  },
  stems: {
    getStatus: async (): Promise<StemsEngineStatus> => ({
      installed: false,
      installing: false,
      downloadingModel: false,
      gpuBackend: 'cpu',
      gpuName: 'Browser Preview (Requires Linux Electron Desktop)',
      pythonVersion: null,
      audioSeparatorVersion: null,
      ffmpegFound: false,
      venvDir: '~/.config/999-vault-linux/venv',
      modelsDir: '~/.config/999-vault-linux/models',
      cacheDir: '~/.cache/999-vault/stems',
      selectedModel: 'model_bs_roformer_ep_317_sdr_12.9755.ckpt',
      downloadedModels: [],
      availableModels: [
        {
          id: 'bs-roformer-viperx-1297',
          filename: 'model_bs_roformer_ep_317_sdr_12.9755.ckpt',
          name: 'BS-RoFormer ViperX 1297',
          architecture: 'BS-RoFormer',
          description: 'Studio-grade 2-stem vocal/instrumental separation (SDR 12.98 dB).',
          approxSizeMB: 640,
          recommended: true,
        },
        {
          id: 'mel-band-roformer-karaoke',
          filename: 'mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt',
          name: 'Mel-Band RoFormer Karaoke',
          architecture: 'Mel-Band RoFormer',
          description: 'Mel-Band RoFormer tuned for crisp lead vocal isolation.',
          approxSizeMB: 450,
        },
        {
          id: 'mel-band-roformer-kimberley',
          filename: 'model_mel_band_roformer_ep_3005_sdr_11.4360.ckpt',
          name: 'Mel-Band RoFormer Kimberley',
          architecture: 'Mel-Band RoFormer',
          description: 'Fast, lightweight Mel-Band RoFormer model ideal for CPU systems.',
          approxSizeMB: 435,
        },
      ],
      cacheBytes: 0,
      cacheCount: 0,
      cacheLimitGb: 5,
      performanceMode: 'fast',
      error: null,
    }),
    installEngine: async () => ({
      ok: false,
      error: 'Local AI Stems engine (Python venv + audio-separator) requires the native Linux Electron app.',
      status: await browserFallbackApi.stems.getStatus(),
    }),
    downloadModel: async () => ({
      ok: false,
      error: 'Downloading RoFormer model weights requires the native Linux Electron app.',
      status: await browserFallbackApi.stems.getStatus(),
    }),
    setConfig: async () => browserFallbackApi.stems.getStatus(),
    clearCache: async () => ({ freedBytes: 0, status: await browserFallbackApi.stems.getStatus() }),
    checkCached: async () => ({ cached: false, trackHash: '', availableModes: [] }),
    separate: async (payload) => ({
      trackId: payload.trackId,
      jobKind: 'separate',
      status: 'error',
      pct: 0,
      stage: 'Requires Linux desktop app',
      performanceMode: payload.performanceMode ?? 'fast',
      error: 'AI Stems separation (Mel-Band / BS-RoFormer) requires the native Linux Electron app.',
    }),
    dereverb: async (payload) => ({
      trackId: payload.trackId,
      jobKind: 'dereverb',
      status: 'error',
      pct: 0,
      stage: 'Requires Linux desktop app',
      performanceMode: payload.performanceMode ?? 'balanced',
      error: 'AI De-Reverb requires the native Linux Electron app.',
    }),
    listCacheEntries: async () => [],
    deleteCacheEntry: async () => ({
      ok: false,
      freedBytes: 0,
      status: await browserFallbackApi.stems.getStatus(),
    }),
    cancel: async () => false,
    exportStem: async () => null,
    exportZip: async () => ({
      cancelled: true,
      filePath: null,
      fileCount: 0,
      totalBytes: 0,
      includedFiles: [],
      includedDryVocals: false,
      includedLyrics: false,
    }),
    onSetupProgress: () => () => {},
    onJobProgress: () => () => {},
  },
  radio: {
    scanMoodIndex: async (tracks) => {
      const featuresByTrackId: RadioMoodScanResult['featuresByTrackId'] = {};
      let lyricsFound = 0;
      for (const t of tracks) {
        const raw = memStore.get(`lrc:${t.id}`) ?? localStorage.getItem(`v999:lrc:${t.id}`);
        if (raw && raw.trim().length > 0) {
          featuresByTrackId[t.id] = extractLyricMoodFeatures(raw);
          lyricsFound += 1;
        }
      }
      return {
        classifierVersion: MOOD_CLASSIFIER_VERSION,
        featuresByTrackId,
        lyricsFound,
        reusedFromCache: 0,
        newlyAnalyzed: lyricsFound,
      };
    },
    onMoodScanProgress: () => () => {},
  },
  lyricsSync: {
    getEnvironment: async (): Promise<WordSyncEnvironmentStatus> => ({
      installed: false,
      ready: false,
      engineVersion: 1,
      manifestVersion: null,
      selfTestOk: false,
      backend: 'cpu',
      gpuActive: false,
      gpuName: 'Browser Preview (Requires Linux Electron Desktop)',
      runtimeLabel: 'Browser Preview',
      pythonVersion: null,
      ffmpegFound: false,
      venvDir: '~/.config/999-vault-linux/word-sync-venv',
      modelsDir: '~/.config/999-vault-linux/word-sync-models',
      cacheDir: '~/.cache/999-vault/lyric-sync',
      activeModelId: DEFAULT_WORD_SYNC_MODEL_ID,
      activeModelReady: false,
      models: [],
      cacheTrackCount: 0,
      cacheBytes: 0,
      warmWorkerLoaded: false,
      gpuLockOwner: null,
      canFallbackToCpu: false,
      aiStemsVenvDetected: false,
      aiStemsPythonVersion: null,
      aiStemsTorchVersion: null,
      error: null,
    }),
    installEngine: async () => ({
      ok: false,
      error: 'Local AI Word-Sync engine requires the native Linux Electron desktop app.',
    }),
    downloadModel: async () => ({
      ok: false,
      error: 'Downloading MMS-300M model weights requires the native Linux Electron desktop app.',
    }),
    setActiveModel: async () => ({ ok: true }),
    deleteModel: async () => ({ ok: false, error: 'Requires Linux desktop app.' }),
    uninstallEngine: async () => ({ ok: true }),
    cancelJob: async () => false,
    clearCache: async () => ({ cleared: 0 }),
    deleteWordSyncCache: async () => ({ ok: true, deleted: [] }),
    getCached: async () => null,
    getProvenance: async (): Promise<WordSyncProvenanceSummary> => ({
      totalCached: 0,
      rawVocalsCount: 0,
      fullMixCount: 0,
      unknownCount: 0,
      upgradeableFullMixIds: [],
      upgradeableUnknownIds: [],
      wave9UpToDateCount: 0,
      wave9OutdatedCount: 0,
      outdatedWave9Ids: [],
      byTrack: {},
    }),
    getEngineAvailability: async (): Promise<EngineAvailabilityReport> => ({
      checkedAt: Date.now(),
      mms_300m: { engineId: 'mms_300m', available: false, ready: false },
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
    }),
    installHybridModels: async () => ({
      ok: false,
      error: 'Hybrid model download requires the native Linux Electron desktop app.',
    }),
    getTrackEngines: async (trackId: string): Promise<TrackEngineEntriesResult> => ({
      trackId,
      activeEngine: 'mms_300m',
      hasBoth: false,
      entries: {},
      provenanceByEngine: { mms_300m: 'none', whisper_v3_hybrid: 'none' },
      canUpgradeByEngine: { mms_300m: false, whisper_v3_hybrid: false },
      hasRawVocalStem: false,
    }),
    alignTrack: async () => ({
      ok: false,
      error: 'AI Word-Sync alignment requires the native Linux Electron desktop app.',
    }),
    cancelAlign: async () => false,
    unloadWorker: async () => false,
    enqueueBatch: async () => ({
      ok: false,
      enqueued: 0,
      batchState: { ...EMPTY_BATCH_ALIGNMENT_STATE },
      error: 'Batch AI Word-Sync alignment requires the native Linux Electron desktop app.',
    }),
    cancelBatch: async () => false,
    clearCompletedBatch: async () => ({ ...EMPTY_BATCH_ALIGNMENT_STATE }),
    getBatchStatus: async () => ({ ...EMPTY_BATCH_ALIGNMENT_STATE }),
    onProgress: () => () => {},
  },
  clip: {
    getVideoCapabilities: async () => ({
      ffmpegAvailable: false,
      ffprobeAvailable: false,
      libx264Available: false,
      vaapiAvailable: false,
      assFilterAvailable: false,
      installedFonts: ['Inter', 'DejaVu Sans'],
      ffmpegMajorVersion: 0,
    }),
    resolveCover: async () => ({
      loaded: false,
      source: 'none',
      palette: null,
      warning: 'Cover resolution runs natively in the Linux Electron desktop app.',
    }),
    exportVideo: async () => ({
      ok: false,
      error: 'MP4 karaoke video export requires the native Linux Electron desktop app with ffmpeg.',
    }),
    cancelVideo: async () => false,
    onVideoProgress: () => () => {},
  },
};

export const vaultApi: VaultBridgeApi =
  typeof window !== 'undefined' && window.vaultApi ? window.vaultApi : browserFallbackApi;
