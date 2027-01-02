export type TrackStatus = 'released' | 'leaked' | 'unsurfaced' | 'session' | 'misc';

export interface CreditPerson {
  name: string;
  slug?: string;
  url?: string;
}

export interface TrackTimestampNote {
  id: string;
  timeSec: number;
  text: string;
  createdAt: number;
}

export interface AlternateCover {
  id: string;
  url: string;
  cacheKey?: string;
  songId?: string;
  artist?: string;
  credit?: string;
  official?: boolean;
  tags?: string[];
  width?: number;
  height?: number;
  source: 'embedded' | 'juicewrld' | 'era-fallback' | 'local';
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
  songs?: string[];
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
  isFavorite?: boolean;
  timestampNotes?: TrackTimestampNote[];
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
  dspProfile?: TrackDspProfile | null;
}

export interface TrackDspProfile {
  slowedReverb?: SlowedReverbConfig;
  studioFx?: StudioFxConfig;
  eqPresetId?: string | null;
  vocalCleaner?: VocalCleanerConfig;
  savedAt: number;
}

export type PinnedItemKind = 'playlist' | 'era' | 'tag';

export interface PinnedItem {
  id: string;
  kind: PinnedItemKind;
  targetId: string;
  label: string;
  accent?: string | null;
  pinnedAt: number;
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

export type LibraryAuditFilter =
  | 'missing-cover'
  | 'missing-lyrics'
  | 'missing-bpm-key'
  | 'untagged'
  | 'has-stems'
  | 'has-cues';

export interface PlaybackSessionSnapshot {
  trackId: string | null;
  positionSeconds: number;
  queueIds: string[];
  queueIndex: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  activeStationId: string | null;
  savedAt: number;
}

export interface AudioDeviceProfile {
  deviceId: string;
  deviceLabel: string;
  presetId: string;
  bandsDb: number[];
  preampDb: number;
  bassBoostDb: number;
  replayGainEnabled: boolean;
  limiterEnabled: boolean;
  outputVolume?: number;
  updatedAt: number;
}

export interface LyricWord {
  text: string;
  startMs: number;
  endMs: number;
}

export interface LyricSection {
  name: string;
  kind?: string;
  startLine?: number;
  endLine?: number;
  startMs?: number;
  endMs?: number;
}

export interface LyricLine {
  index: number;
  text: string;
  startMs: number;
  endMs: number;
  section?: string | null;
  words?: LyricWord[] | null;
}

export interface ParsedLyrics {
  synced: boolean;
  wordSynced: boolean;
  offsetMs: number;
  lines: LyricLine[];
  sections: LyricSection[];
  plain: string;
  rawLrc?: string;
  source?: 'sidecar' | 'vault' | 'juicewrld' | 'imported';
  updatedAt?: string;
}

export interface SmartPlaylistRules {
  eras?: string[];
  statuses?: TrackStatus[];
  producers?: string[];
  bpmMin?: number | null;
  bpmMax?: number | null;
  musicalKey?: string | null;
  yearMin?: number | null;
  yearMax?: number | null;
  losslessOnly?: boolean;
  favoritesOnly?: boolean;
  hasLyricsOnly?: boolean;
  minPlays?: number | null;
  minRating?: number | null;
  userTags?: string[];
  sortBy?: 'title' | 'bpm' | 'playCount' | 'recordedDate' | 'addedAt' | 'harmonic' | 'rating';
  sortDir?: 'asc' | 'desc';
  limit?: number | null;
}

export type PlaylistSortBy =
  | 'custom'
  | 'title'
  | 'artist'
  | 'era'
  | 'bpm'
  | 'duration'
  | 'addedAt'
  | 'rating';

export type PlaylistViewMode = 'table' | 'compact' | 'grid';

export interface Playlist {
  id: string;
  name: string;
  description: string;
  coverKey: string | null;
  coverUrl: string | null;
  trackIds: string[];
  isSmart?: boolean;
  smartRules?: SmartPlaylistRules | null;
  sortBy?: PlaylistSortBy;
  sortDir?: 'asc' | 'desc';
  viewMode?: PlaylistViewMode;
  createdAt: number;
  updatedAt: number;
}

export interface RadioRuleSet {
  eras?: string[];
  statuses?: TrackStatus[];
  producers?: string[];
  keywords?: string[];
  titleHints?: string[];
  seedTrackIds?: string[];
  minYear?: number;
  maxYear?: number;
  includeAll?: boolean;
  sessionOnly?: boolean;
}

export interface RadioStation {
  id: string;
  name: string;
  shortName: string;
  kind: 'era' | 'mood' | 'custom';
  eraCode?: string;
  dateSpan?: string;
  description: string;
  accent: string;
  gradientFrom: string;
  gradientTo: string;
  icon: string;
  coverUrl?: string | null;
  rules: RadioRuleSet;
  custom?: boolean;
}

export interface AdaptivePalette {
  dominant: string;
  vibrant: string;
  muted: string;
  darkSurface: string;
  glow: string;
  accentText: string;
}

export interface ThemeTokens {
  bgBase: string;
  bgElevated: string;
  bgSurface: string;
  bgGlass: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSecondary: string;
  borderSubtle: string;
  radiusPx: number;
  glassBlurPx: number;
  fontFamily: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  adaptive: boolean;
  swatch: [string, string, string];
  tokens: ThemeTokens;
  scrollbarMode?: ScrollbarMode;
  layoutDefaults?: Partial<AppLayoutConfig>;
}

export type ScrollbarMode = 'gray' | 'adaptive' | 'custom';
export type SidebarLayout = 'expanded' | 'compact' | 'floating';
export type BackgroundColorSource = 'adaptive' | 'custom';
export type RightSidebarTab = 'lyrics' | 'now-playing' | 'info' | 'up-next';
export type QualityFilter = 'ALL' | 'lossless' | '320k' | 'low';
export type SleepTimerMode = 'off' | 'minutes' | 'end-of-track' | 'end-of-queue';

export interface TrackerCreditFilter {
  kind:
    | 'era'
    | 'status'
    | 'recordedDate'
    | 'releaseDate'
    | 'previewedDate'
    | 'producer'
    | 'engineer'
    | 'artist'
    | 'project'
    | 'location'
    | 'bpm'
    | 'key'
    | 'trackType'
    | 'quality';
  label: string;
  value: string;
  slug?: string;
  dateText?: string;
  sortMode?:
    | 'oldest-recorded'
    | 'newest-recorded'
    | 'oldest-leaked'
    | 'newest-leaked'
    | 'oldest-released'
    | 'newest-released'
    | 'title';
}

export interface AppLayoutConfig {
  layoutPresetId: string;
  sidebarWidth: 'compact' | 'standard' | 'wide' | 'hidden';
  sidebarPx: number;
  rightPanelPx: number;
  rightPanelCoverSize: 'hidden' | 'compact' | 'balanced' | 'large';
  contentDensity: 'compact' | 'balanced' | 'spacious';
  topBarStyle: 'standard' | 'compact' | 'minimal' | 'hidden';
  lyricsPanelPosition: 'right' | 'left' | 'hidden';
  libraryViewMode: 'table' | 'compact-table' | 'grid';
  playerDockStyle: 'docked' | 'floating' | 'pill-island' | 'ultra-slim' | 'adaptive-glow' | 'edge-progress' | 'minimal-matte';
  scrubberStyle: 'line' | 'pill' | 'waveform' | 'neon' | 'segmented' | 'ribbon' | 'dots';
  artworkShadow: 'flat' | 'soft' | 'dramatic';
  cardElevation: 'none' | 'soft' | 'medium' | 'dramatic';
  rowDensity: 'compact' | 'comfortable' | 'spacious';
  cornerStyle: 'sharp' | 'subtle' | 'balanced' | 'soft' | 'pill';
  coverRadiusPx: number;
  coverGlowIntensity: number;
  ambientCoverEnabled: boolean;
  ambientCoverOpacity: number;
  hoverLiftEnabled: boolean;
  surfaceMaterial: 'liquid-glass' | 'frosted-glass' | 'flat-matte' | 'crisp-border' | 'elevated';
  accentButtonStyle: 'solid' | 'gradient' | 'outline';
  animationSpeed: 'off' | 'fast' | 'smooth' | 'cinematic';
  uiScalePct: number;
  monospaceNumbers: boolean;
  surfaceOpacity: number;
  borderOpacity: number;
  adaptiveIntensity: number;
  scrollbarWidthPx: number;
  scrollbarCustomColor: string;
  scrollbarShape?: 'pill' | 'rounded' | 'sharp';
  scrollbarOpacity?: number;
  scrollbarAutoHide?: boolean;
  sidebarOpacity?: number;
  topBarOpacity?: number;
  rightPanelOpacity?: number;
  accentGradientAngle?: number;
  highContrastMode?: boolean;
}

export interface AnimatedBgConfig {
  enabled: boolean;
  blurPx: number;
  speed: number;
  reactivity: number;
  opacity: number;
  colorSource: BackgroundColorSource;
  customColors: [string, string, string];
}

export interface CustomThemePreset {
  id: string;
  name: string;
  presetId: string;
  adaptiveEnabled: boolean;
  customOverrides: Partial<ThemeTokens>;
  scrollbarMode: ScrollbarMode;
  layout: AppLayoutConfig;
  animatedBg: AnimatedBgConfig;
}

export type KaraokeHighlightEffect =
  | 'gradient-wipe'
  | 'neon-glow'
  | 'scale-pop'
  | 'bold-lift'
  | 'underline-sweep'
  | 'soft-halo'
  | 'chromatic-shine'
  | 'liquid-ink'
  | 'inverted-pill'
  | 'ember-trail'
  | 'double-stroke'
  | 'highlighter-mark'
  | 'split-curtain'
  | 'frost-shimmer';

export type KaraokeTransitionEffect =
  | 'spring-slide'
  | 'cross-fade'
  | 'depth-blur'
  | 'kinetic-zoom'
  | 'smooth-drift'
  | 'snappy-cut'
  | 'flip-3d'
  | 'curtain-mask'
  | 'side-glide'
  | 'tilt-swing'
  | 'focus-rack'
  | 'elastic-drop';

export type KaraokeVisualMode =
  | 'verse'
  | 'word'
  | 'pop'
  | 'letter'
  | 'fill'
  | 'spotlight'
  | 'bounce'
  | 'syllable-sweep'
  | 'typewriter'
  | 'dual-line'
  | 'cinema-sub'
  | 'echo-stack'
  | 'kinetic-center'
  | 'cascade';

export type KaraokeMotionCurve =
  | 'smooth'
  | 'spring'
  | 'elastic'
  | 'heartbeat'
  | 'linear'
  | 'cinematic'
  | 'whip-snap'
  | 'silk-ease'
  | 'bouncy-land'
  | 'stepped-beat';

export type KaraokeActiveBadge =
  | 'none'
  | 'flame'
  | 'dot'
  | 'glow-bar'
  | 'eq-bars'
  | 'sparkle'
  | 'triple-nine'
  | 'vinyl-spin'
  | 'chevron-play'
  | 'wave-line'
  | 'progress-ring'
  | 'diamond-pulse';

export type KaraokeBackgroundStyle =
  | 'cover-orbs'
  | 'blurred-cover'
  | 'dynamic-aura'
  | 'audio-orbs'
  | 'vinyl-spotlight'
  | 'gradient-mesh'
  | 'solid-obsidian'
  | 'audio-waveform'
  | 'floating-particles'
  | 'bass-pulse-rings'
  | 'aurora-ribbons'
  | 'crt-scanlines'
  | 'starfield-drift'
  | 'liquid-blobs'
  | 'horizon-grid'
  | 'prism-sweep'
  | 'rain-glass'
  | 'deep-vignette';

export type KaraokeWordAnimation =
  | 'color-fill'
  | 'glow-lift'
  | 'scale-pop'
  | 'underline-sweep'
  | 'gradient-shift'
  | 'soft-float'
  | 'bright-pulse'
  | 'blur-reveal'
  | 'letter-expand'
  | 'tilt-bounce'
  | 'wave-ripple'
  | 'fade-behind'
  | 'flash-strike'
  | 'bass-jolt';

export type KaraokeActiveCardStyle =
  | 'none'
  | 'subtle-glass'
  | 'frosted-pill'
  | 'left-accent-bar'
  | 'hairline-frame'
  | 'neon-outline'
  | 'gradient-glass'
  | 'spotlight-band'
  | 'dual-rails'
  | 'corner-brackets'
  | 'top-bottom-rule'
  | 'deep-elevated'
  | 'underline-deck';

export type KaraokeVisibleLinesMode = '3-line' | '5-line' | '7-line' | 'full';

export interface KaraokeConfig {
  presetId: string;
  highlightEffect: KaraokeHighlightEffect;
  transitionEffect: KaraokeTransitionEffect;
  visualMode: KaraokeVisualMode;
  motionCurve: KaraokeMotionCurve;
  activeBadge: KaraokeActiveBadge;
  backgroundStyle: KaraokeBackgroundStyle;
  wordAnimationStyle: KaraokeWordAnimation;
  activeCardStyle: KaraokeActiveCardStyle;
  scrollSpringStiffness: number;
  visibleLinesMode: KaraokeVisibleLinesMode;
  fontFamily: string;
  fontWeight: number;
  textTransform: 'none' | 'uppercase' | 'lowercase';
  alignment: 'left' | 'center' | 'right';
  fontSizePx: number;
  lineSpacing: number;
  lineGapPx: number;
  letterSpacingEm: number;
  maxLineWidthPx: number;
  maxLineWidthPct: number;
  activeScale: number;
  activeWordScale: number;
  activePaddingX: number;
  activeGlowPx: number;
  dropShadowPx: number;
  outlineStrokePx: number;
  pillOpacity: number;
  pillRadiusPx: number;
  inactiveOpacity: number;
  pastLineOpacity: number;
  upcomingLineOpacity: number;
  inactiveBlurPx: number;
  scrollVignette: boolean;
  backdropBlurPx: number;
  bgDimOpacity: number;
  coverBackdropOpacity: number;
  coverGlowIntensity: number;
  verticalFocusPct: number;
  sidebarFontScale: number;
  fullscreenCoverSize: 'compact' | 'standard' | 'large';
  showInstrumentalDots: boolean;
  autoHideControls: boolean;
  showHoverTimestamps: boolean;
  lookaheadPrewarm: boolean;
  adaptiveColor: boolean;
  glowIntensity: number;
  blurAmountPx: number;
  activeTextColor: string;
  gradientEndColor: string;
  gradientAngleDeg: number;
  shadowColor: string;
  shadowOffsetY: number;
  wordHighlightColor: string;
  inactiveTextColor: string;
  pillBgColor: string;
  strokeColor: string;
  showSectionTags: boolean;
  showTimestamps: boolean;
  hideAdlibs: boolean;
  timingOffsetMs: number;
  vocalPacingMultiplier: number;
}

type KaraokeExtraKeys =
  | 'pastLineOpacity'
  | 'upcomingLineOpacity'
  | 'coverBackdropOpacity'
  | 'coverGlowIntensity'
  | 'activeWordScale'
  | 'activePaddingX'
  | 'verticalFocusPct'
  | 'sidebarFontScale'
  | 'fullscreenCoverSize'
  | 'showInstrumentalDots'
  | 'autoHideControls'
  | 'showHoverTimestamps'
  | 'lookaheadPrewarm'
  | 'gradientAngleDeg'
  | 'shadowColor'
  | 'shadowOffsetY';

export interface KaraokePreset
  extends Omit<KaraokeConfig, 'presetId' | 'timingOffsetMs' | 'vocalPacingMultiplier' | KaraokeExtraKeys>,
    Partial<Pick<KaraokeConfig, KaraokeExtraKeys>> {
  id: string;
  name: string;
  description: string;
  custom?: boolean;
}

export type TransitionStyle =
  | 'crossfade'
  | 'vinyl-brake'
  | 'echo-out'
  | 'dj-filter'
  | 'dip-fade'
  | 'gapless';

export interface EqCustomPreset {
  id: string;
  name: string;
  bands: number[];
  preamp: number;
  concertHallReverb: number;
}

export interface EqualizerConfig {
  enabled: boolean;
  presetId: string;
  preampDb: number;
  bandsDb: number[]; // 10 bands: 32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16k
  bassBoostDb: number;
  stereoPan: number; // -1 (L) to +1 (R)
  concertHallReverb: number; // 0 to 1
  replayGainEnabled: boolean;
  limiterEnabled: boolean;
  transitionStyle: TransitionStyle;
  transitionLengthSec: number; // 0 to 12
}

export interface SlowedReverbConfig {
  enabled: boolean;
  speed: number; // 0.50 to 1.25 (default 0.80)
  tapePitchShift: boolean; // true -> preservesPitch=false (authentic slowed+reverb)
  wetMix: number; // 0 to 1
  decay: number; // 0.5 to 8.0 seconds
}

export interface StudioFxConfig {
  spatial8DEnabled: boolean;
  spatial8DSpeed: number; // 0.05 to 0.50 Hz (default 0.14)
  spatial8DDepth: number; // 0 to 1 (default 0.82)
  nightcoreEnabled: boolean;
  nightcoreSpeed: number; // 1.05 to 1.35 (default 1.20)
  nightcorePitchShift: boolean; // true -> tape pitch rise
  lofiEnabled: boolean;
  lofiWarmth: number; // 0 to 1 (default 0.55)
  lofiCrackle: number; // 0 to 0.45 (default 0.18)
}

export type CinemaSceneId = 'vinyl' | 'cassette' | 'spectrum' | 'lyrics';

export interface JuiceWrldSongDetail {
  id: string;
  title: string;
  url: string;
  status: TrackStatus;
  statusLabel: string;
  artists: string;
  era: string | null;
  eraName: string | null;
  project: string | null;
  projectName: string | null;
  family: string | null;
  versionLabel: string | null;
  altTitles: string[];
  dates: {
    recorded: { date: string | null; text: string } | null;
    previewed: { date: string | null; text: string } | null;
    released: { date: string | null; text: string } | null;
    surfaced: { date: string | null; text: string } | null;
  };
  duration: { seconds: number; text: string } | null;
  cover: string | null;
  hasAudio: boolean;
  hasLyrics: boolean;
  type: string | null;
  quality: string | null;
  bpm: number | null;
  key: string | null;
  credits: {
    producers: CreditPerson[];
    engineers: CreditPerson[];
  };
  location: string | null;
  role?: string | null;
  roleLabel?: string | null;
  sample?: string | null;
  samples?: string[];
  instrumental?: string | null;
  remaster?: boolean;
  obtained?: boolean;
  notes: string[];
  snippets: number;
  versions?: {
    url: string | null;
    title: string;
    count: number;
    entries: Array<{ id: string; title: string; label: string; status: string; url: string; main: boolean }>;
    sessions: Array<{ id: string; title: string; label: string; roleLabel: string; url: string }>;
  };
}

export interface TrackerCatalogSong {
  id: string;
  title: string;
  url: string;
  status: TrackStatus;
  era: string | null;
  project: string | null;
  family: string | null;
  versionLabel: string | null;
  dates: {
    recorded: { date: string | null; text: string } | null;
    previewed: { date: string | null; text: string } | null;
    released: { date: string | null; text: string } | null;
    surfaced: { date: string | null; text: string } | null;
  };
  duration: { seconds: number; text: string } | null;
  cover: string | null;
  hasAudio: boolean;
  hasLyrics: boolean;
  altTitles?: string[];
}

export interface DailySongEntry {
  day: string;
  number: number;
  title: string;
  era: string | null;
  song: TrackerCatalogSong;
}

export interface OnThisDayItem {
  song: TrackerCatalogSong;
  eventKind: 'Recorded' | 'Released';
  year: number;
  dateText: string;
  exactMatch: boolean;
}

export interface GeniusAnnotation {
  id: number;
  fragment: string;
  body: string;
  url: string;
  votesTotal: number;
  verified: boolean;
  authors: string[];
}

export interface GeniusSongData {
  id: number;
  title: string;
  fullTitle: string;
  artistNames: string;
  url: string;
  description: string;
  releaseDateForDisplay: string | null;
  recordingLocation: string | null;
  songArtUrl: string | null;
  albumName: string | null;
  producers: string[];
  writers: string[];
  featuredArtists: string[];
  annotations: GeniusAnnotation[];
}

export interface AutoTagDiffItem {
  trackId: string;
  fileName: string;
  currentTitle: string;
  matchedId: string;
  matchedTitle: string;
  confidence: number;
  eraCode: string | null;
  eraName: string | null;
  status: TrackStatus | null;
  producers: string[];
  coverUrl: string | null;
  detail: JuiceWrldSongDetail;
  apply: boolean;
}

export interface BatchJobState {
  kind: 'idle' | 'lrc-sync' | 'auto-tag-preview' | 'auto-tag-apply';
  running: boolean;
  paused: boolean;
  total: number;
  done: number;
  matched: number;
  failed: number;
  currentLabel: string;
  message: string;
  previewItems: AutoTagDiffItem[];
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

export interface VerifiedPlayEntry {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  eraCode: string | null;
  playedAt: number;
  durationSec: number;
  producers?: string[];
  status?: TrackStatus | null;
}

export interface ListeningStats {
  totalSeconds: number;
  totalPlays: number;
  trackPlays: Record<string, number>;
  trackSeconds: Record<string, number>;
  eraSeconds: Record<string, number>;
  producerPlays: Record<string, number>;
  statusPlays: Record<string, number>;
  dailyActivity: Record<string, { seconds: number; plays: number }>;
  verifiedPlayLog: VerifiedPlayEntry[];
  recentTrackIds: string[];
}

export interface MiniPlayerState {
  trackId: string | null;
  title: string;
  artist: string;
  eraCode: string | null;
  coverUrl: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  activeLyric: string;
  nextLyric?: string;
  slowedReverb: boolean;
  speed: number;
  accent: string;
  rating?: number | null;
  stemsMode?: StemPlaybackMode;
  stemsActive?: boolean;
  stemsAvailable?: boolean;
  stopAfterTrack?: boolean;
}

export type ActiveView =
  | 'home'
  | 'library'
  | 'favorites'
  | 'history'
  | 'tracker'
  | 'snippets'
  | 'radio'
  | 'games'
  | 'grail-arena'
  | 'mixtapes'
  | 'bar-finder'
  | 'vault-map'
  | 'stems-vault'
  | 'mashup'
  | 'playlist'
  | 'song-info'
  | 'stats'
  | 'settings';

export type GameModeId = 'audio' | 'lyrics' | 'era-year' | 'unsurfaced';
export type GamePlayStyle = 'daily' | 'endless';
export type AudioPoolFilter = 'all' | 'released' | 'unreleased';
export type GameAudioSourceKind = 'juicewrld-stream' | 'local-vault' | 'local-snippet' | 'none';

export interface GameSongRecord {
  id: string;
  catalogId: string | null;
  localTrackId: string | null;
  localFilePath: string | null;
  title: string;
  altTitles: string[];
  status: TrackStatus;
  eraCode: string | null;
  eraName: string | null;
  recordedYear: number | null;
  recordedDateText: string | null;
  previewedDateText: string | null;
  releasedDateText: string | null;
  producers: string[];
  coverUrl: string | null;
  durationSec: number;
  hasAudio: boolean;
  hasLyrics: boolean;
  notes: string[];
  snippetCount: number;
  url: string | null;
}

export interface GameGuessFeedback {
  guessId: string;
  guessTitle: string;
  matchedAlias?: string | null;
  skipped?: boolean;
  correct: boolean;
  eraMatch?: 'same' | 'different' | 'unknown';
  guessedEra?: string | null;
  yearDirection?: 'exact' | 'earlier' | 'later' | 'unknown';
  guessedYear?: number | null;
}

export interface EraYearResult {
  pickedEra: string;
  pickedYear: number;
  targetEra: string;
  targetYear: number;
  tier: 'perfect' | 'era-only' | 'year-only' | 'miss';
  points: number;
}

export interface ModeGameStats {
  currentStreak: number;
  bestStreak: number;
  gamesPlayed: number;
  gamesWon: number;
  /** For 5-attempt modes: indices 0..4 = wins on attempt 1..5, index 5 = losses.
   *  For era-year: [perfect, eraOnly, yearOnly, miss] */
  distribution: number[];
  totalPoints: number;
  lastDailyDate: string | null;
  lastDailyWon: boolean;
}

export interface DailyGameRecord {
  dateKey: string;
  mode: GameModeId;
  completedAt: number;
  won: boolean;
  attemptsUsed: number;
  maxAttempts: number;
  guesses: GameGuessFeedback[];
  eraYearResult?: EraYearResult | null;
  targetSong: {
    id: string;
    catalogId: string | null;
    localTrackId: string | null;
    title: string;
    altTitles: string[];
    eraCode: string | null;
    eraName: string | null;
    status: TrackStatus;
    recordedDateText: string | null;
    previewedDateText: string | null;
    producers: string[];
    coverUrl: string | null;
    snippetTitle?: string | null;
  };
  shareText: string;
}

export interface GamesStorePayload {
  version: number;
  stats: Record<GameModeId, ModeGameStats>;
  dailyRecords: Record<string, DailyGameRecord>;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export interface HudToastMessage {
  id: string;
  title: string;
  detail?: string;
  variant: 'info' | 'success' | 'warning' | 'error';
}

export interface LyricsCacheEntry {
  key: string;
  fileName: string;
  sizeBytes: number;
  empty: boolean;
}

export type StemPlaybackMode = 'full' | 'acapella' | 'instrumental' | 'custom';
export type StemPerformanceMode = 'fast' | 'balanced' | 'studio';
export type VocalCleanerLevel = 'light' | 'studio' | 'ultra';
export type AudioExportFormat = 'wav' | 'flac' | 'mp3';

export interface VocalCleanerFineTune {
  /** -1 (gentler) .. +1 (tighter noise/bleed cleanup) */
  tightness: number;
  /** -1 (lighter) .. +1 (stronger dynamic sibilance control) */
  deEss: number;
  /** -1 (warmer/darker) .. +1 (airier/silkier top end) */
  warmthAir: number;
  /** -1 (fuller body) .. +1 (crisper vocal presence) */
  bodyPresence: number;
}

export interface VocalCleanerConfig {
  enabled: boolean;
  level: VocalCleanerLevel;
  useAiDereverb: boolean;
  fineTune?: VocalCleanerFineTune;
}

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

export type ShortcutActionId =
  | 'playPause'
  | 'nextTrack'
  | 'prevTrack'
  | 'seekForward'
  | 'seekBackward'
  | 'volumeUp'
  | 'volumeDown'
  | 'toggleMute'
  | 'toggleLike'
  | 'toggleKaraoke'
  | 'toggleQueue'
  | 'toggleEq'
  | 'toggleSlowed'
  | 'toggleLoopAB'
  | 'toggleStopAfter'
  | 'toggleAutoMix'
  | 'openSearch'
  | 'openShortcuts';

export interface KeyBinding {
  code: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export interface AutoMixTransitionInfo {
  fromTrackId: string;
  toTrackId: string;
  toTitle: string;
  fromKey: string | null;
  toKey: string | null;
  fromCamelot: string | null;
  toCamelot: string | null;
  fromBpm: number | null;
  toBpm: number | null;
  compatibilityScore: number;
  compatibilityLabel: string;
  tempoRatio: number;
  triggeredAt: number;
}

export type AchievementCategory =
  | 'listening'
  | 'streak'
  | 'collection'
  | 'eras'
  | 'studio'
  | 'vaultle'
  | 'arena'
  | 'mastery'
  | 'social'
  | 'mixtapes'
  | 'discovery'
  | 'producers'
  | 'secret';

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'diamond' | 'legendary';

export type AchievementRarity =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'mythic';

export interface VaultAchievement {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  unlocked: boolean;
  progress: number;
  target: number;
  progressLabel: string;
  tier: AchievementTier;
  rarity: AchievementRarity;
  points: number;
  secret?: boolean;
  secretHint?: string;
  /** Optional multi-tier chain metadata (Tier I -> V) */
  chainId?: string;
  chainLabel?: string;
  chainStep?: number;
  chainTotal?: number;
}

export type XpEventSource =
  | 'listening'
  | 'verified-play'
  | 'vaultle'
  | 'arena'
  | 'tournament'
  | 'tier-list'
  | 'quest'
  | 'daily-goal'
  | 'quote-card'
  | 'curation'
  | 'booster'
  | 'prestige'
  | 'era-mastery'
  | 'mixtape'
  | 'bar-finder'
  | 'ambient'
  | 'bingo'
  | 'daily-grail'
  | 'perk'
  | 'trophy';

export interface XpLedgerEntry {
  id: string;
  source: XpEventSource;
  xp: number;
  label: string;
  detail?: string;
  timestamp: number;
}

export interface SavedLyricQuote {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  eraCode: string | null;
  lines: string[];
  timestampMs: number | null;
  accentColor: string;
  aspect: 'square' | 'story' | 'wide';
  createdAt: number;
}

export type QuestCadence = 'daily' | 'weekly';

export interface VaultQuest {
  id: string;
  cadence: QuestCadence;
  periodKey: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  progressLabel: string;
  xpReward: number;
  completed: boolean;
  claimed: boolean;
}

export type VaultArenaModeId = 'lyric-fill' | 'era-clash' | 'speed-blitz';

export interface ArenaModeStats {
  gamesPlayed: number;
  gamesWon: number;
  highScore: number;
  bestCombo: number;
  totalCorrect: number;
  totalXpEarned: number;
  lastPlayedAt: number | null;
}

export interface SavedTournamentRecord {
  id: string;
  completedAt: number;
  bracketSize: 8 | 16 | 32;
  poolLabel: string;
  championTrackId: string;
  championTitle: string;
  championArtist: string;
  championEraCode: string | null;
  runnerUpTitle: string;
}

export type TierRankId = 'S+' | 'S' | 'A' | 'B' | 'C' | 'D';

export interface SavedTierList {
  id: string;
  name: string;
  updatedAt: number;
  tierLabels: Record<TierRankId, string>;
  tiers: Record<TierRankId, string[]>;
}

export type UnlockableKind = 'title' | 'frame' | 'aura';

export interface UnlockableItem {
  id: string;
  kind: UnlockableKind;
  name: string;
  description: string;
  unlockLevel: number;
  minPrestige?: number;
  previewColor: string;
  secondaryColor?: string;
  frameClass?: string;
}

export interface PrestigeHistoryEntry {
  ascension: number;
  ascendedAt: number;
  levelAtAscension: number;
  totalXpAtAscension: number;
}

export interface LiveXpToast {
  id: string;
  xp: number;
  label: string;
  detail?: string;
  source: XpEventSource;
  multiplierText?: string;
}

export interface TrophyUnlockToast {
  id: string;
  achievementId: string;
  title: string;
  rarity: AchievementRarity;
  points: number;
  secret?: boolean;
}

export interface LevelUpCelebration {
  id: string;
  fromLevel: number;
  toLevel: number;
  rankTitle: string;
  rankAccent: string;
  newlyUnlockedNames: string[];
  prestigeLevel: number;
}

export type VaultPerkId =
  | 'extended-overdrive'
  | 'reinforced-shield'
  | 'combo-mastery'
  | 'quest-broker'
  | 'arena-prodigy'
  | 'trophy-gallery'
  | 'grail-scout'
  | 'mastery-scholar';

export interface VaultPerkDefinition {
  id: VaultPerkId;
  name: string;
  branch: 'xp-boost' | 'streak-defense' | 'collector-craft';
  description: string;
  maxRank: number;
  costPerRank: number;
  rankSummaries: string[];
  accent: string;
}

export type MixtapeCoverTemplate =
  | 'obsidian-vinyl'
  | 'editorial-999'
  | 'collage-grid'
  | 'gradient-grain'
  | 'cassette-jcard';

export interface CustomMixtape {
  id: string;
  title: string;
  subtitle: string;
  eraTag: string;
  yearLabel: string;
  trackIds: string[];
  /** Index where Side B starts (null = single continuous tape) */
  sideBSplitIndex: number | null;
  template: MixtapeCoverTemplate;
  accentColor: string;
  secondaryColor: string;
  parentalAdvisory: boolean;
  customCoverDataUrl?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface DailyGrailRollRecord {
  dateKey: string;
  trackId: string;
  trackTitle: string;
  eraCode: string | null;
  rolledAt: number;
  completedAt: number | null;
  xpAwarded: number;
}

export type AmbientChannelId =
  | 'midnight-rain'
  | 'vinyl-crackle'
  | 'highway-cabin'
  | 'tape-hiss'
  | 'fireplace'
  | 'city-hum'
  | 'distant-thunder'
  | 'night-waves'
  | 'wind-trees'
  | 'cassette-flutter';

export interface AmbientLayerState {
  id: AmbientChannelId;
  label: string;
  subtitle: string;
  volume: number; // 0..1
  muted: boolean;
  solo?: boolean;
}

export interface AmbientCustomPreset {
  id: string;
  name: string;
  description: string;
  tags: string;
  accent: string;
  masterVolume: number;
  activity: number;
  space: number;
  mixPocket?: boolean;
  loudnessBoost?: boolean;
  volumes: Record<AmbientChannelId, number>;
  isCustom: true;
  createdAt: number;
}

export interface AmbientPersistedState {
  masterVolume: number;
  loudnessBoost: boolean;
  activity: number;
  space: number;
  mixPocket: boolean;
  autoPauseWithMusic: boolean;
  activePresetId: string | null;
  volumes: Partial<Record<AmbientChannelId, number>>;
  muted: Partial<Record<AmbientChannelId, boolean>>;
  customPresets: AmbientCustomPreset[];
}

export interface XpProfileData {
  version: number;
  claimedQuestIds: Record<string, { xp: number; claimedAt: number; title?: string }>;
  xpLedger: XpLedgerEntry[];
  topGrailIds: string[];
  savedQuotes: SavedLyricQuote[];
  dailyGoalRewardedDates: string[];
  // v2 major progression fields
  collectorHandle: string;
  prestigeLevel: number;
  prestigeHistory: PrestigeHistoryEntry[];
  equippedTitleId: string;
  equippedFrameId: string;
  equippedAuraId: string;
  dailyBoosterLastDateKey: string | null;
  dailyBoosterExpiresAt: number | null;
  bonusBoosterXp: number;
  streakShieldDates: string[];
  streakShieldAutoProtect: boolean;
  pinnedAchievementIds: string[];
  seenUnlockedAchievementIds: string[];
  lastCelebratedLevel: number | null;
  arenaStats: Record<VaultArenaModeId, ArenaModeStats>;
  savedTournaments: SavedTournamentRecord[];
  savedTierLists: SavedTierList[];
  passportExportCount: number;
  dataExportCount: number;
  // v3 endgame & studio expansion fields
  perkRanks: Partial<Record<VaultPerkId, number>>;
  claimedBingoLines: Record<string, { xp: number; claimedAt: number; label: string }>;
  bingoBlackoutWeeks: string[];
  claimedBossWeeks?: Record<string, { xp: number; claimedAt: number; title: string }>;
  dailyGrailRolls: Record<string, DailyGrailRollRecord>;
  customMixtapes: CustomMixtape[];
  mixtapeCoverExports: number;
  barFinderSearches: number;
  barFinderJumps: number;
  ambientMinutes: number;
  ambientSessionsStarted: number;
  /** Count of AI Stem .zip packs exported from Vocal Isolator / Stems Vault */
  stemZipExports?: number;
  /** Passive XP snapshot subtracted after a full Stats & Level reset so level starts cleanly at LVL 1 */
  xpResetBaseline?: number;
  /** Timestamp of last Stats & Progression reset to zero out prior-today quest/quote progress */
  progressionResetAt?: number | null;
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

// ---------------------------------------------------------------------------
// Wave 3 — Mood Radio Lyric Classifier & User Overrides
// ---------------------------------------------------------------------------

export type MoodStationId = 'mood-dark' | 'mood-hype' | 'mood-chill' | 'mood-heartbreak';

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

export interface TrackMoodAssessment {
  stationId: MoodStationId;
  score: number;
  confidencePct: number;
  source: 'lyrics' | 'metadata';
  qualified: boolean;
  reasons: string[];
  matchedPhrases: string[];
  vetoedBy?: string | null;
  runnerUpGap: number;
}

export interface RadioUserOverrides {
  hiddenByStation: Record<string, string[]>;
  pinnedByStation: Record<string, string[]>;
  dedupeVersions?: boolean;
  sortByStation?: Record<string, 'match' | 'az'>;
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

// ---------------------------------------------------------------------------
// Wave 3 — Clip Maker MP4 Karaoke Video Export
// ---------------------------------------------------------------------------

export type ClipExportFormat = AudioExportFormat | 'mp4';
export type ClipVideoAspect = '9:16' | '1:1' | '16:9';
export type ClipVideoFps = 30 | 60;
export type ClipVideoLineCount = 3 | 5;
export type ClipVideoStylePreset = 'active' | 'clean-minimal' | 'warm-ember' | '999-chrome';
export type ClipVideoAnimationMode = KaraokeVisualMode;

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
  palette?: AdaptivePalette | null;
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

export type {
  AiWordSyncSettings,
  AlignedLine,
  AlignedLineSource,
  AlignedLineWarning,
  AlignedWord,
  LyricAudioSource,
  LyricSyncCacheEntry,
  LyricSyncDefaultMode,
  LyricSyncMode,
  WordSyncEnvironmentStatus,
  WordSyncModelStatus,
  WordSyncProgressEvent,
  WordSyncSetupStatus,
} from '../audio/lyricSyncTypes';




