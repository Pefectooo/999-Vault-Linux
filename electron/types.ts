export type TrackStatus = 'released' | 'leaked' | 'unsurfaced' | 'session' | 'misc';

export interface CreditPerson {
  name: string;
  slug?: string;
  url?: string;
}

export interface AlternateCover {
  id: string;
  url: string;
  cacheKey?: string;
  artist?: string;
  credit?: string;
  official?: boolean;
  tags?: string[];
  width?: number;
  height?: number;
  source: 'embedded' | 'juicewrld' | 'local';
}

export interface TrackSnippet {
  id: string;
  title: string;
  url: string;
  tags: string[];
  tagLabels: string[];
  category: string;
  kind: 'audio' | 'video';
  uploaded: boolean;
  dateText?: string | null;
  poster?: string | null;
  localPath?: string;
}

export interface AudioTrack {
  id: string;
  filePath: string;
  fileName: string;
  folderPath: string;
  title: string;
  artist: string;
  album: string;
  year: number | null;
  duration: number;
  codec: string;
  bitrate: number | null;
  sampleRate: number | null;
  channels: number | null;
  lossless: boolean;
  fileSize: number;
  mtimeMs: number;
  embeddedCoverKey: string | null;
  customCoverKey: string | null;
  customCoverUrl: string | null;
  coverCandidates: AlternateCover[];
  lrcPath: string | null;
  hasSyncedLyrics: boolean;
  customSessionLyrics?: boolean;
  // Enriched juicewrld.io metadata
  juicewrldId: string | null;
  juicewrldUrl: string | null;
  eraCode: string | null;
  eraName: string | null;
  projectName: string | null;
  status: TrackStatus | null;
  statusLabel: string | null;
  altTitles: string[];
  producers: CreditPerson[];
  engineers: CreditPerson[];
  recordedDate: string | null;
  releasedDate: string | null;
  surfacedDate: string | null;
  bpm: number | null;
  musicalKey: string | null;
  quality: string | null;
  location: string | null;
  trackType?: string | null;
  roleLabel?: string | null;
  versionLabel?: string | null;
  previewedDate?: string | null;
  sampleInfo?: string | null;
  featuredArtists?: string[];
  syncOffsetMs?: number;
  chapters?: TrackChapter[];
  cuePoints?: TrackCuePoint[];
  notes: string[];
  snippetCount: number;
  customSnippets: TrackSnippet[];
  autoTaggedAt: number | null;
  addedAt: number;
  playCount: number;
  lastPlayedAt: number | null;
  loudnessLufs?: number | null;
  loudnessGainDb?: number | null;
  rating?: number | null;
  userTags?: string[];
  analyzedAt?: number | null;
  dspProfile?: unknown;
}

export interface BatchRenameRequestItem {
  trackId: string;
  sourcePath: string;
  targetFileName: string;
  sidecarLrcPath?: string | null;
}

export interface BatchRenameResultItem {
  trackId: string;
  ok: boolean;
  oldPath: string;
  newPath?: string;
  newFileName?: string;
  newLrcPath?: string | null;
  error?: string;
}

export interface FolderWatcherDelta {
  addedOrUpdated: AudioTrack[];
  removedPaths: string[];
  timestamp: number;
}

export interface TrackChapter {
  id: string;
  timeSec: number;
  label: string;
  color?: string;
  createdAt: number;
}

export interface TrackCuePoint {
  slot: number; // 1..8
  timeSec: number;
  label: string;
  color: string;
  createdAt: number;
}

export interface ScanProgress {
  phase: 'discovering' | 'parsing' | 'done' | 'cancelled' | 'error';
  total: number;
  scanned: number;
  added: number;
  updated: number;
  currentFile: string;
  error?: string;
}

export interface DiskCacheStats {
  coversBytes: number;
  coversCount: number;
  coversMaxBytes: number;
  apiBytes: number;
  apiCount: number;
  apiMaxBytes: number;
  waveformsBytes: number;
  waveformsCount: number;
  waveformsMaxBytes: number;
  totalBytes: number;
}

export interface MemoryStats {
  timestamp: number;
  mainRssMB: number;
  mainHeapUsedMB: number;
  mainHeapTotalMB: number;
  mainExternalMB: number;
  totalWorkingSetMB: number;
  processBreakdown: Array<{ type: string; pid: number; workingSetMB: number }>;
  gcExposed: boolean;
  diskCache: DiskCacheStats;
  lastSweepAt: number | null;
}

export interface SweepResult {
  timestamp: number;
  freedMainMB: number;
  freedDiskBytes: number;
  before: MemoryStats;
  after: MemoryStats;
}

export interface ApiProxyRequest {
  url: string;
  headers?: Record<string, string>;
  bypassCache?: boolean;
  ttlMs?: number;
  provider?: 'juicewrld' | 'genius' | 'generic';
}

export interface ApiProxyResponse {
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

export interface MprisStatePayload {
  trackId: string | null;
  title: string;
  artist: string;
  album: string;
  era?: string | null;
  lengthSeconds: number;
  positionSeconds: number;
  isPlaying: boolean;
  volume: number;
  rate: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  artCacheKey: string | null;
  canGoNext: boolean;
  canGoPrevious: boolean;
}

export interface DiscordStatePayload {
  enabled: boolean;
  clientId: string;
  trackTitle: string | null;
  artist: string | null;
  album: string | null;
  eraCode: string | null;
  eraName: string | null;
  isPlaying: boolean;
  positionSeconds: number;
  durationSeconds: number;
  slowedReverb: boolean;
  speed: number;
  coverUrl?: string | null;
  songUrl?: string | null;
  statusLabel?: string | null;
  codec?: string | null;
  lossless?: boolean;
  bitrate?: number | null;
  recordedYear?: number | null;
  mixMode?: 'full' | 'acapella' | 'instrumental' | 'custom' | null;
  vocalLevel?: number | null;
}

export interface DiscordStatus {
  connected: boolean;
  socketPath: string | null;
  clientId: string;
  error: string | null;
}

export interface MprisStatus {
  active: boolean;
  busName: string;
  error: string | null;
}

export interface WaveformSamplePayload {
  kind: 'pcm-peaks' | 'audio-bytes' | 'error';
  peaks?: number[];
  bytes?: Uint8Array;
  fileSize?: number;
  mimeType?: string;
  error?: string;
}

export interface M3u8ExportInput {
  name: string;
  tracks: Array<{ title: string; artist: string; duration: number; filePath: string }>;
}

export interface M3u8ImportResult {
  name: string;
  paths: string[];
  cancelled?: boolean;
}

export interface CoverSaveResult {
  cacheKey: string;
  mediaUrl: string;
  filePath: string;
}

export type StemPerformanceMode = 'fast' | 'balanced' | 'studio';

export interface StemModelOption {
  id: string;
  filename: string;
  name: string;
  architecture: 'BS-RoFormer' | 'Mel-Band RoFormer';
  description: string;
  approxSizeMB: number;
  recommended?: boolean;
}

export interface StemsExecutionDiagnostics {
  device: 'rocm' | 'cuda' | 'cpu';
  provider: string;
  model: string;
  performanceMode: StemPerformanceMode;
  batchSize: number;
  overlap: number;
  segmentSize: number;
  autocast: boolean;
  warmWorkerReused: boolean;
  elapsedMs: number;
  modelLoadMs: number | null;
  inferenceMs: number | null;
  fallbackReason: string | null;
}

export interface StemsEngineStatus {
  installed: boolean;
  installing: boolean;
  downloadingModel: boolean;
  gpuBackend: 'cuda' | 'rocm' | 'cpu';
  gpuName: string | null;
  gpuActive?: boolean;
  gpuRuntimeLabel?: string | null;
  amdGfxTarget?: string | null;
  amdHsaOverride?: string | null;
  performanceMode?: StemPerformanceMode;
  warmWorkerActive?: boolean;
  fallbackReason?: string | null;
  lastDiagnostics?: StemsExecutionDiagnostics | null;
  pythonVersion: string | null;
  audioSeparatorVersion: string | null;
  ffmpegFound: boolean;
  venvDir: string;
  modelsDir: string;
  cacheDir: string;
  selectedModel: string;
  downloadedModels: string[];
  availableModels: StemModelOption[];
  cacheBytes: number;
  cacheCount: number;
  cacheLimitGb: number;
  error?: string | null;
}

export interface StemsSetupProgress {
  active: boolean;
  kind: 'install' | 'model' | 'idle';
  pct: number;
  step: string;
  detail?: string;
  error?: string | null;
}

export type VocalCleanerLevel = 'light' | 'studio' | 'ultra';
export type AudioExportFormat = 'wav' | 'flac' | 'mp3';

export interface VocalCleanerConfig {
  enabled: boolean;
  level: VocalCleanerLevel;
  useAiDereverb: boolean;
}

export interface StemsJobProgress {
  trackId: string;
  jobKind?: 'separate' | 'dereverb';
  status: 'idle' | 'queued' | 'loading-model' | 'separating' | 'saving' | 'ready' | 'error' | 'cancelled';
  pct: number;
  stage: string;
  cached?: boolean;
  trackHash?: string;
  vocalsPath?: string | null;
  instrumentalPath?: string | null;
  vocalsUrl?: string | null;
  instrumentalUrl?: string | null;
  dryVocalsPath?: string | null;
  dryVocalsUrl?: string | null;
  hasDryVocals?: boolean;
  modelFilename?: string;
  performanceMode?: StemPerformanceMode;
  diagnostics?: StemsExecutionDiagnostics | null;
  error?: string | null;
}

export interface CachedStemVariant {
  performanceMode: StemPerformanceMode;
  trackHash: string;
  vocalsPath: string;
  instrumentalPath: string;
  vocalsUrl: string;
  instrumentalUrl: string;
  dryVocalsPath?: string | null;
  dryVocalsUrl?: string | null;
  hasDryVocals?: boolean;
  modelFilename: string;
}

export interface CachedStemsResult {
  cached: boolean;
  trackHash: string;
  vocalsPath?: string;
  instrumentalPath?: string;
  vocalsUrl?: string;
  instrumentalUrl?: string;
  dryVocalsPath?: string | null;
  dryVocalsUrl?: string | null;
  hasDryVocals?: boolean;
  modelFilename?: string;
  performanceMode?: StemPerformanceMode;
  availableModes?: CachedStemVariant[];
}

export interface StemsCacheListItem {
  trackHash: string;
  modelFilename: string;
  performanceMode: StemPerformanceMode;
  sourceFilePath?: string | null;
  trackTitle?: string | null;
  trackArtist?: string | null;
  vocalsPath: string;
  instrumentalPath: string;
  vocalsUrl: string;
  instrumentalUrl: string;
  dryVocalsPath?: string | null;
  dryVocalsUrl?: string | null;
  hasDryVocals: boolean;
  totalBytes: number;
  createdAt: number;
  lastAccessedAt: number;
}

export interface StemZipExportPayload {
  trackId: string;
  trackTitle: string;
  trackArtist?: string | null;
  eraName?: string | null;
  bpm?: number | null;
  musicalKey?: string | null;
  performanceMode?: StemPerformanceMode | null;
  vocalsPath: string;
  instrumentalPath: string;
  dryVocalsPath?: string | null;
  sidecarLrcPath?: string | null;
}

export interface StemZipExportResult {
  cancelled: boolean;
  filePath: string | null;
  fileCount: number;
  totalBytes: number;
  includedFiles: string[];
  includedDryVocals: boolean;
  includedLyrics: boolean;
}

export interface LyricMoodFeatureVector {
  tokenCount: number;
  hookLineCount: number;
  despairDensity: number;
  hypeFlexDensity: number;
  independenceDensity: number;
  heartbreakDensity: number;
  romanceDripDensity: number;
  dreamyNocturnalDensity: number;
  substanceDensity: number;
  topDespair: string[];
  topHypeFlex: string[];
  topIndependence: string[];
  topHeartbreak: string[];
  topRomanceDrip: string[];
  topDreamy: string[];
  hasHookBoost: boolean;
}

export interface RadioMoodScanTrackInput {
  id: string;
  lrcPath?: string | null;
}

export interface RadioMoodIndexEntry {
  trackId: string;
  mtimeMs: number;
  sizeBytes: number;
  classifierVersion: number;
  features: LyricMoodFeatureVector;
}

export interface RadioMoodScanProgress {
  phase: 'scanning' | 'done' | 'error';
  scanned: number;
  total: number;
  lyricsFound: number;
}

export interface RadioMoodScanResult {
  classifierVersion: number;
  featuresByTrackId: Record<string, LyricMoodFeatureVector>;
  lyricsFound: number;
  reusedFromCache: number;
  newlyAnalyzed: number;
}

export type ClipVideoAspect = '9:16' | '1:1' | '16:9';
export type ClipVideoFps = 30 | 60;
export type ClipVideoLineCount = 3 | 5;
export type ClipVideoAnimationMode = 'verse' | 'word' | 'pop' | 'letter' | 'fill' | 'spotlight' | 'bounce';

export interface ClipVideoCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  libx264Available: boolean;
  vaapiAvailable: boolean;
  assFilterAvailable: boolean;
  installedFonts: string[];
  installedFontFiles?: Record<string, string>;
  ffmpegMajorVersion: number;
}

export interface ClipVideoExportPayload {
  jobId: string;
  defaultName: string;
  wavBytes: Uint8Array;
  durationSec: number;
  aspect: ClipVideoAspect;
  fps: ClipVideoFps;
  lineCount?: ClipVideoLineCount;
  animationMode?: ClipVideoAnimationMode;
  assContent: string | null;
  artCacheKey?: string | null;
  coverFilePath?: string | null;
  coverUrl?: string | null;
  coverDataUrl?: string | null;
  trackFilePath?: string | null;
  showHeader: boolean;
  showWaveform: boolean;
  hasLyrics?: boolean;
  hasMetadata?: boolean;
  layoutHasCover?: boolean;
  animatedBackdrop?: boolean;
  waveformAccentHex?: string;
  fontFilePath?: string | null;
  preferVaapi?: boolean;
}

export interface ClipCoverResolvePayload {
  artCacheKey?: string | null;
  coverUrl?: string | null;
  coverUrls?: string[];
  coverFilePath?: string | null;
  trackFilePath?: string | null;
}

export interface ClipCoverResolveResult {
  loaded: boolean;
  dataUrl?: string | null;
  filePath?: string | null;
  source?: 'cacheKey' | 'local' | 'remote' | 'embedded' | 'none';
  palette?: {
    dominant: string;
    vibrant: string;
    muted: string;
    darkSurface: string;
    glow: string;
    accentText: string;
  } | null;
  warning?: string;
}

export interface ClipVideoExportProgress {
  jobId: string;
  pct: number;
  stage: string;
  fps?: number | null;
  etaSec?: number | null;
  encoder?: 'h264_vaapi' | 'libx264';
}

export interface ClipVideoExportResult {
  ok: boolean;
  cancelled?: boolean;
  filePath?: string | null;
  encoderUsed?: 'h264_vaapi' | 'libx264';
  durationSec?: number;
  width?: number;
  height?: number;
  coverLoaded?: boolean;
  warnings?: string[];
  error?: string;
}



