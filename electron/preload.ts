import { contextBridge, ipcRenderer } from 'electron';
import type {
  AudioExportFormat,
  AudioTrack,
  ApiProxyRequest,
  CachedStemsResult,
  ClipCoverResolvePayload,
  ClipCoverResolveResult,
  ClipVideoCapabilities,
  ClipVideoExportPayload,
  ClipVideoExportProgress,
  ClipVideoExportResult,
  DiscordStatePayload,
  FolderWatcherDelta,
  M3u8ExportInput,
  MprisStatePayload,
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
} from './types.js';
import type {
  BatchAlignmentState,
  DeleteWordSyncCacheResult,
  DeleteWordSyncCacheScope,
  LyricSyncCacheEntry,
  LyricSyncMode,
  EngineAvailabilityReport,
  TrackEngineEntriesResult,
  WordSyncEnvironmentStatus,
  WordSyncProgressEvent,
  WordSyncProvenanceSummary,
} from '../src/audio/lyricSyncTypes.js';

// =========================================================================
//  PRELOAD DMZ — STRICT BORDER PATROL (RENDERER <-> NODE PRIVILEGES)
// =========================================================================
//  Expose narrow, boring, explicit functions — NEVER hand raw `ipcRenderer`
//  or `fs` to the renderer unless you want one sketchy track tag turning
//  your music player into a remote code execution festival.
//
//  WARNING: Every single IPC channel string below must match `electron/main.ts`
//  BYTE-FOR-BYTE. Rename `'dialog:pickLrcFile'` on one side and forget the
//  other, and Electron rewards you with an unhelpful silent Promise rejection
//  at 3:45 AM when you're already out of patience and tea.
// =========================================================================
const vaultApi = {
  isElectron: true,
  platform: process.platform,
  toAudioUrl: (filePath: string): string => `vault-audio://stream?path=${encodeURIComponent(filePath)}`,
  toArtUrl: (cacheKey: string): string => `vault-media://art/${encodeURIComponent(cacheKey)}`,
  toRemoteAudioProxyUrl: (remoteUrl: string): string =>
    `vault-media://proxy?url=${encodeURIComponent(remoteUrl)}`,

  // Native OS file/folder pickers and save dialogs (main process owns the paths).
  dialogs: {
    pickFolders: (): Promise<string[]> => ipcRenderer.invoke('dialog:pickFolders'),
    pickImageFile: (): Promise<{ cacheKey: string; mediaUrl: string; filePath: string } | null> =>
      ipcRenderer.invoke('dialog:pickImageFile'),
    saveDroppedCoverImage: (payload: {
      bytes: Uint8Array;
      mimeType?: string;
      fileName?: string;
    }): Promise<{ cacheKey: string; mediaUrl: string; filePath: string } | null> =>
      ipcRenderer.invoke('dialog:saveDroppedCoverImage', payload),
    pickAudioFile: (): Promise<{ filePath: string; fileName: string; mediaUrl: string } | null> =>
      ipcRenderer.invoke('dialog:pickAudioFile'),
    pickLrcFile: (): Promise<{ filePath: string; content: string } | null> =>
      ipcRenderer.invoke('dialog:pickLrcFile'),
    saveLrcFile: (defaultName: string, content: string): Promise<string | null> =>
      ipcRenderer.invoke('dialog:saveLrcFile', defaultName, content),
    saveWavFile: (defaultName: string, wavBytes: Uint8Array): Promise<string | null> =>
      ipcRenderer.invoke('dialog:saveWavFile', defaultName, wavBytes),
    saveAudioFile: (
      defaultName: string,
      wavBytes: Uint8Array,
      format: AudioExportFormat
    ): Promise<string | null> => ipcRenderer.invoke('dialog:saveAudioFile', defaultName, wavBytes, format),
    pickM3u8File: (): Promise<{ name: string; paths: string[]; cancelled?: boolean }> =>
      ipcRenderer.invoke('dialog:pickM3u8File'),
    saveM3u8File: (payload: M3u8ExportInput): Promise<string | null> =>
      ipcRenderer.invoke('dialog:saveM3u8File', payload),
  },

  // Loudness / LUFS probe offloaded so we don't block the UI thread decoding audio.
  audio: {
    measureLoudness: (filePath: string): Promise<{ lufs: number | null; gainDb: number }> =>
      ipcRenderer.invoke('audio:measureLoudness', filePath),
  },

  // JSON store bridge backed by atomic temp->rename writes in `electron/storage.ts`.
  storage: {
    read: <T>(name: string, fallback: T): Promise<T> =>
      ipcRenderer.invoke('storage:read', name, fallback),
    write: <T>(name: string, data: T): Promise<boolean> =>
      ipcRenderer.invoke('storage:write', name, data),
    getDbPath: (): Promise<string> => ipcRenderer.invoke('storage:getDbPath'),
  },

  // Export/import snapshots of user library state and playlists.
  backup: {
    export: (): Promise<{ ok: boolean; filePath?: string; cancelled?: boolean; error?: string }> =>
      ipcRenderer.invoke('backup:export'),
    restore: (): Promise<{
      ok: boolean;
      cancelled?: boolean;
      storesRestored?: number;
      lyricsRestored?: number;
      error?: string;
    }> => ipcRenderer.invoke('backup:restore'),
    pickFile: (): Promise<{ ok: boolean; cancelled?: boolean; filePath?: string; data?: unknown; error?: string }> =>
      ipcRenderer.invoke('backup:pickFile'),
    applyBundle: (
      bundle: unknown
    ): Promise<{ ok: boolean; storesRestored?: number; lyricsRestored?: number; error?: string }> =>
      ipcRenderer.invoke('backup:applyBundle', bundle),
  },

  notifications: {
    showTrackChange: (payload: {
      title: string;
      artist: string;
      era?: string | null;
      artCacheKey?: string | null;
    }): Promise<boolean> => ipcRenderer.invoke('notifications:trackChange', payload),
  },

  library: {
    setFolders: (folders: string[]): Promise<boolean> =>
      ipcRenderer.invoke('library:setFolders', folders),
    allowExtraAudio: (filePath: string): Promise<string> =>
      ipcRenderer.invoke('library:allowExtraAudio', filePath),
    scan: (roots: string[], existingTracks: AudioTrack[]): Promise<AudioTrack[]> =>
      ipcRenderer.invoke('scanner:scan', roots, existingTracks),
    cancelScan: (): Promise<void> => ipcRenderer.invoke('scanner:cancel'),
    onScanProgress: (cb: (progress: ScanProgress) => void): (() => void) => {
      const listener = (_e: unknown, progress: ScanProgress) => cb(progress);
      ipcRenderer.on('scanner:progress', listener);
      return () => ipcRenderer.removeListener('scanner:progress', listener);
    },
    setWatcherEnabled: (
      enabled: boolean
    ): Promise<{ enabled: boolean; watchingCount: number; folders: string[]; lastEventAt: number | null; error: string | null }> =>
      ipcRenderer.invoke('library:setWatcherEnabled', enabled),
    getWatcherStatus: (): Promise<{
      enabled: boolean;
      watchingCount: number;
      folders: string[];
      lastEventAt: number | null;
      error: string | null;
    }> => ipcRenderer.invoke('library:watcherStatus'),
    onWatcherDelta: (cb: (delta: FolderWatcherDelta) => void): (() => void) => {
      const listener = (_e: unknown, delta: FolderWatcherDelta) => cb(delta);
      ipcRenderer.on('library:watcherDelta', listener);
      return () => ipcRenderer.removeListener('library:watcherDelta', listener);
    },
  },

  lyrics: {
    read: (trackId: string, sidecarPath?: string | null): Promise<{ content: string; source: 'sidecar' | 'vault' } | null> =>
      ipcRenderer.invoke('lyrics:read', trackId, sidecarPath),
    write: (trackId: string, content: string, sidecarTargetPath?: string | null): Promise<string> =>
      ipcRenderer.invoke('lyrics:write', trackId, content, sidecarTargetPath),
    delete: (trackId: string): Promise<boolean> => ipcRenderer.invoke('lyrics:delete', trackId),
    list: (): Promise<Array<{ key: string; fileName: string; sizeBytes: number; empty: boolean }>> =>
      ipcRenderer.invoke('lyrics:list'),
    searchLocal: (
      query: string,
      sidecarEntries?: Array<{ trackId: string; lrcPath: string }>,
      limit?: number
    ): Promise<
      Array<{
        trackId: string;
        matchedLine: string;
        prevLine: string | null;
        nextLine: string | null;
        startMs: number | null;
        source: 'sidecar' | 'vault';
        matchCount: number;
        score: number;
      }>
    > => ipcRenderer.invoke('lyrics:searchLocal', query, sidecarEntries ?? [], limit ?? 40),
  },

  shell: {
    showInFolder: (filePath: string): Promise<void> => ipcRenderer.invoke('shell:showInFolder', filePath),
    trashItem: (filePath: string): Promise<boolean> => ipcRenderer.invoke('shell:trashItem', filePath),
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke('shell:openExternal', url),
    batchRenameFiles: (
      items: Array<{
        trackId: string;
        sourcePath: string;
        targetFileName: string;
        sidecarLrcPath?: string | null;
      }>
    ): Promise<
      Array<{
        trackId: string;
        ok: boolean;
        oldPath: string;
        newPath?: string;
        newFileName?: string;
        newLrcPath?: string | null;
        error?: string;
      }>
    > => ipcRenderer.invoke('files:batchRename', items),
  },

  api: {
    proxy: (req: ApiProxyRequest) => ipcRenderer.invoke('api:proxy', req),
    downloadCover: (url: string) => ipcRenderer.invoke('cover:download', url),
  },

  waveform: {
    sample: (trackId: string, filePath: string, mtimeMs: number) =>
      ipcRenderer.invoke('waveform:sample', trackId, filePath, mtimeMs),
    savePeaks: (trackId: string, mtimeMs: number, peaks: number[]) =>
      ipcRenderer.invoke('waveform:savePeaks', trackId, mtimeMs, peaks),
  },

  mpris: {
    update: (state: MprisStatePayload) => ipcRenderer.invoke('mpris:update', state),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke('mpris:setEnabled', enabled),
    status: () => ipcRenderer.invoke('mpris:status'),
    onCommand: (cb: (cmd: unknown) => void): (() => void) => {
      const listener = (_e: unknown, cmd: unknown) => cb(cmd);
      ipcRenderer.on('mpris:command', listener);
      return () => ipcRenderer.removeListener('mpris:command', listener);
    },
  },

  discord: {
    update: (state: DiscordStatePayload) => ipcRenderer.invoke('discord:update', state),
    reconnect: () => ipcRenderer.invoke('discord:reconnect'),
    status: () => ipcRenderer.invoke('discord:status'),
  },

  memory: {
    stats: () => ipcRenderer.invoke('memory:stats'),
    sweep: () => ipcRenderer.invoke('memory:sweep'),
  },

  mini: {
    open: (): Promise<boolean> => ipcRenderer.invoke('mini:open'),
    close: (): Promise<boolean> => ipcRenderer.invoke('mini:close'),
    toggle: (): Promise<boolean> => ipcRenderer.invoke('mini:toggle'),
    restoreMain: (): Promise<void> => ipcRenderer.invoke('mini:restoreMain'),
    syncState: (state: unknown): void => ipcRenderer.send('mini:syncState', state),
    sendCommand: (cmd: unknown): void => ipcRenderer.send('mini:command', cmd),
    onState: (cb: (state: unknown) => void): (() => void) => {
      const listener = (_e: unknown, state: unknown) => cb(state);
      ipcRenderer.on('mini:state', listener);
      return () => ipcRenderer.removeListener('mini:state', listener);
    },
    onCommand: (cb: (cmd: unknown) => void): (() => void) => {
      const listener = (_e: unknown, cmd: unknown) => cb(cmd);
      ipcRenderer.on('mini:command', listener);
      return () => ipcRenderer.removeListener('mini:command', listener);
    },
    onClosed: (cb: () => void): (() => void) => {
      const listener = () => cb();
      ipcRenderer.on('mini:closed', listener);
      return () => ipcRenderer.removeListener('mini:closed', listener);
    },
  },

  stems: {
    getStatus: (): Promise<StemsEngineStatus> => ipcRenderer.invoke('stems:getStatus'),
    installEngine: (): Promise<{ ok: boolean; error?: string; status: StemsEngineStatus }> =>
      ipcRenderer.invoke('stems:installEngine'),
    downloadModel: (modelFilename?: string): Promise<{ ok: boolean; error?: string; status: StemsEngineStatus }> =>
      ipcRenderer.invoke('stems:downloadModel', modelFilename),
    setConfig: (patch: {
      selectedModel?: string;
      cacheLimitGb?: number;
      performanceMode?: 'fast' | 'balanced' | 'studio';
    }): Promise<StemsEngineStatus> => ipcRenderer.invoke('stems:setConfig', patch),
    clearCache: (): Promise<{ freedBytes: number; status: StemsEngineStatus }> =>
      ipcRenderer.invoke('stems:clearCache'),
    checkCached: (
      filePath: string,
      fileSize: number,
      mtimeMs: number,
      modelFilename?: string,
      performanceMode?: 'fast' | 'balanced' | 'studio'
    ): Promise<CachedStemsResult> =>
      ipcRenderer.invoke('stems:checkCached', filePath, fileSize, mtimeMs, modelFilename, performanceMode),
    separate: (payload: {
      trackId: string;
      filePath: string;
      fileSize: number;
      mtimeMs: number;
      modelFilename?: string;
      performanceMode?: 'fast' | 'balanced' | 'studio';
      trackTitle?: string;
      trackArtist?: string;
    }): Promise<StemsJobProgress> => ipcRenderer.invoke('stems:separate', payload),
    dereverb: (payload: {
      trackId: string;
      trackHash: string;
      vocalsPath: string;
      performanceMode?: 'fast' | 'balanced' | 'studio';
    }): Promise<StemsJobProgress> => ipcRenderer.invoke('stems:dereverb', payload),
    listCacheEntries: (): Promise<StemsCacheListItem[]> => ipcRenderer.invoke('stems:listCacheEntries'),
    deleteCacheEntry: (
      trackHash: string
    ): Promise<{ ok: boolean; freedBytes: number; status: StemsEngineStatus }> =>
      ipcRenderer.invoke('stems:deleteCacheEntry', trackHash),
    cancel: (trackId?: string): Promise<boolean> => ipcRenderer.invoke('stems:cancel', trackId),
    exportStem: (sourceStemPath: string, defaultName: string): Promise<string | null> =>
      ipcRenderer.invoke('stems:exportStem', sourceStemPath, defaultName),
    exportZip: (payload: StemZipExportPayload): Promise<StemZipExportResult> =>
      ipcRenderer.invoke('stems:exportZip', payload),
    onSetupProgress: (cb: (progress: StemsSetupProgress) => void): (() => void) => {
      const listener = (_e: unknown, progress: StemsSetupProgress) => cb(progress);
      ipcRenderer.on('stems:setupProgress', listener);
      return () => ipcRenderer.removeListener('stems:setupProgress', listener);
    },
    onJobProgress: (cb: (progress: StemsJobProgress) => void): (() => void) => {
      const listener = (_e: unknown, progress: StemsJobProgress) => cb(progress);
      ipcRenderer.on('stems:jobProgress', listener);
      return () => ipcRenderer.removeListener('stems:jobProgress', listener);
    },
  },

  radio: {
    scanMoodIndex: (tracks: RadioMoodScanTrackInput[]): Promise<RadioMoodScanResult> =>
      ipcRenderer.invoke('radio:scanMoodIndex', tracks),
    onMoodScanProgress: (cb: (progress: RadioMoodScanProgress) => void): (() => void) => {
      const listener = (_e: unknown, progress: RadioMoodScanProgress) => cb(progress);
      ipcRenderer.on('radio:moodScanProgress', listener);
      return () => ipcRenderer.removeListener('radio:moodScanProgress', listener);
    },
  },

  lyricsSync: {
    getEnvironment: (): Promise<WordSyncEnvironmentStatus> =>
      ipcRenderer.invoke('lyricsSync:getEnvironment'),
    installEngine: (opts?: {
      backend?: 'auto' | 'rocm' | 'cpu';
      modelId?: string;
    }): Promise<{ ok: boolean; error?: string; canFallbackToCpu?: boolean }> =>
      ipcRenderer.invoke('lyricsSync:installEngine', opts),
    downloadModel: (modelId: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('lyricsSync:downloadModel', modelId),
    setActiveModel: (modelId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('lyricsSync:setActiveModel', modelId),
    deleteModel: (modelId: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('lyricsSync:deleteModel', modelId),
    uninstallEngine: (): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('lyricsSync:uninstallEngine'),
    cancelJob: (): Promise<boolean> => ipcRenderer.invoke('lyricsSync:cancelJob'),
    clearCache: (): Promise<{ cleared: number }> => ipcRenderer.invoke('lyricsSync:clearCache'),
    deleteWordSyncCache: (
      trackKey: string,
      scope: DeleteWordSyncCacheScope = 'all'
    ): Promise<DeleteWordSyncCacheResult> =>
      ipcRenderer.invoke('lyricsSync:deleteWordSyncCache', trackKey, scope),
    getCached: (
      trackId: string,
      lrcHash?: string,
      filter?: { modelId?: string; mode?: LyricSyncMode; engineId?: 'mms_300m' | 'whisper_v3_hybrid' }
    ): Promise<LyricSyncCacheEntry | null> =>
      ipcRenderer.invoke('lyricsSync:getCached', trackId, lrcHash, filter),
    getProvenance: (trackIds?: string[]): Promise<WordSyncProvenanceSummary> =>
      ipcRenderer.invoke('lyricsSync:getProvenance', trackIds),
    getEngineAvailability: (forceRefresh?: boolean): Promise<EngineAvailabilityReport> =>
      ipcRenderer.invoke('lyricsSync:getEngineAvailability', forceRefresh),
    installHybridModels: (): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('lyricsSync:installHybridModels'),
    getTrackEngines: (
      trackId: string,
      opts?: { lrcHash?: string; preferredEngine?: 'mms_300m' | 'whisper_v3_hybrid' }
    ): Promise<TrackEngineEntriesResult> =>
      ipcRenderer.invoke('lyricsSync:getTrackEngines', trackId, opts),
    alignTrack: (payload: {
      trackId: string;
      engineId?: 'mms_300m' | 'whisper_v3_hybrid';
      language?: 'en' | 'auto';
      mode?: LyricSyncMode;
      priorityMs?: number;
      force?: boolean;
      forceRegenerate?: boolean;
      isPreCache?: boolean;
      idleVramUnloadSec?: 0 | 90 | 300;
      preferRawVocals?: boolean;
      audioSourcePreference?: 'auto' | 'full_mix';
      allowDowngradeToFullMix?: boolean;
    }): Promise<{
      ok: boolean;
      cancelled?: boolean;
      yielded?: boolean;
      fromCache?: boolean;
      downgradeBlocked?: boolean;
      canUpgradeToDryVocals?: boolean;
      canUpgradeToRawVocals?: boolean;
      entry?: LyricSyncCacheEntry;
      error?: string;
    }> => ipcRenderer.invoke('lyricsSync:alignTrack', payload),
    cancelAlign: (): Promise<boolean> => ipcRenderer.invoke('lyricsSync:cancelAlign'),
    unloadWorker: (): Promise<boolean> => ipcRenderer.invoke('lyricsSync:unloadWorker'),
    enqueueBatch: (payload: {
      trackIds: string[];
      engineId?: 'mms_300m' | 'whisper_v3_hybrid';
      language?: 'en' | 'auto';
      mode?: LyricSyncMode;
      force?: boolean;
      idleVramUnloadSec?: 0 | 90 | 300;
      preferRawVocals?: boolean;
      allowDowngradeToFullMix?: boolean;
      label?: string;
    }): Promise<{
      ok: boolean;
      enqueued: number;
      batchState: BatchAlignmentState;
      error?: string;
    }> => ipcRenderer.invoke('lyricsSync:enqueueBatch', payload),
    cancelBatch: (): Promise<boolean> => ipcRenderer.invoke('lyricsSync:cancelBatch'),
    clearCompletedBatch: (): Promise<BatchAlignmentState> =>
      ipcRenderer.invoke('lyricsSync:clearCompletedBatch'),
    getBatchStatus: (): Promise<BatchAlignmentState> =>
      ipcRenderer.invoke('lyricsSync:getBatchStatus'),
    onProgress: (cb: (event: WordSyncProgressEvent) => void): (() => void) => {
      const listener = (_e: unknown, event: WordSyncProgressEvent) => cb(event);
      ipcRenderer.on('lyricsSync:progress', listener);
      return () => ipcRenderer.removeListener('lyricsSync:progress', listener);
    },
  },

  clip: {
    getVideoCapabilities: (): Promise<ClipVideoCapabilities> =>
      ipcRenderer.invoke('clip:getVideoCapabilities'),
    resolveCover: (payload: ClipCoverResolvePayload): Promise<ClipCoverResolveResult> =>
      ipcRenderer.invoke('clip:resolveCover', payload),
    exportVideo: (payload: ClipVideoExportPayload): Promise<ClipVideoExportResult> =>
      ipcRenderer.invoke('clip:exportVideo', payload),
    cancelVideo: (jobId: string): Promise<boolean> =>
      ipcRenderer.invoke('clip:cancelVideo', jobId),
    onVideoProgress: (cb: (progress: ClipVideoExportProgress) => void): (() => void) => {
      const listener = (_e: unknown, progress: ClipVideoExportProgress) => cb(progress);
      ipcRenderer.on('clip:videoProgress', listener);
      return () => ipcRenderer.removeListener('clip:videoProgress', listener);
    },
  },
};

contextBridge.exposeInMainWorld('vaultApi', vaultApi);
