import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Download,
  Upload,
  RefreshCw,
  BookOpen,
  ImagePlus,
  Send,
  Trash2,
  Clock,
  Minus,
  Plus,
  Volume2,
  VolumeX,
  ArrowUpRight,
  Sparkles,
  Heart,
  Image as ImageIcon,
  PencilLine,
  ArrowDown,
  Bookmark,
  Shuffle,
  Repeat,
  Repeat1,
  MapPin,
  Disc3,
  Music,
  Users,
  Tag,
  ListMusic,
  GripVertical,
  ListStart,
  Wand2,
  EyeOff,
  Infinity as InfinityIcon,
  Loader2,
  Square,
  AlertTriangle,
  PauseCircle,
  Check,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { karaokeClock } from '../audio/KaraokeClock';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useKaraokeStore } from '../stores/useKaraokeStore';
import { useLyricSyncStore } from '../stores/useLyricSyncStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import {
  computeBaseLrcHash,
  formatGpuOwnerLabel,
  resolveKaraokeSyncDisplayStatus,
  type AlignedLine,
} from '../audio/lyricSyncTypes';
import { mergeAlignedWindowsZeroJitter } from '../audio/lyricSyncPostprocess';
import {
  buildKaraokeTrackIdentity,
  computeKaraokeCullWindow,
  formatPacingTooltip,
  isKaraokeBreakCulled,
  isKaraokeLineCulled,
  paceAlignedLyrics,
  shouldResetKaraokeScrollTrack,
} from '../audio/wordTimingPacer';
import { getPlayerDockAppearance } from '../utils/dockStyles';
import { useTrackEnrichment } from '../hooks/useTrackEnrichment';
import { getEraAccent, resolveCanonicalEra } from '../constants/eras';
import { parseLrc, serializeLrc } from '../utils/lrcParser';
import { buildAuthoritativeUpNext } from '../utils/queueHelpers';
import { KaraokeCanvasBackground } from './KaraokeCanvasBackground';
import { isSessionEditTrack, shouldShowKaraokeLyrics } from '../utils/sessionEdits';
import {
  CriticallyDampedSpring,
  applyAiWordSyncToTimeline,
  evaluateKaraokeFrame,
  prepareKaraokeTimeline,
  type PreparedKaraokeLine,
} from '../utils/karaokeTiming';
import { formatDuration, getEffectiveCoverUrl } from '../utils/format';
import { vaultApi } from '../utils/vaultBridge';
import { TrackCover } from './TrackCover';
import { VaultTooltip } from './VaultTooltip';
import { SlowedReverbControl } from './SlowedReverbControl';
import { VocalIsolatorControl } from './VocalIsolatorControl';
import { WaveformSeekbar } from './WaveformSeekbar';
import { KaraokeStudioControls } from './KaraokeStudioControls';
import { AudioReactiveBackground } from './AudioReactiveBackground';
import { MiniSpectrumVisualizer } from './MiniSpectrumVisualizer';
import {
  KARAOKE_VISUAL_MODES,
  getMotionCurveCss,
  getTransitionDurationMs,
  getTransitionExtraBlurPx,
  getTransitionTransform,
} from '../constants/karaokeEffectsRegistry';
import {
  KaraokeActiveBadgeMark,
  KaraokeLineContent,
  applyKaraokeLineDomFrame,
  getActiveCardStyles,
  resetKaraokeLineDom,
  resolveKaraokePalette,
} from './KaraokeLineRenderer';
import { InstrumentalDots, applyInstrumentalDotsFrame } from './InstrumentalDots';
import { LyricRetimeDrawer } from './LyricRetimeDrawer';
import type { GeniusAnnotation, GeniusSongData, KaraokeConfig, KaraokeVisualMode } from '../types';

// =========================================================================
//  WELCOME TO KaraokeViewer.tsx (3,600+ LINES OF PURE HUBRIS)
// =========================================================================
//  Dev A (Wave 5, 02:14 AM):
//      Moved scrolling onto GPU translate3d. 240Hz locked forever, boys!
//  Dev B (Wave 5, 02:19 AM):
//      Great job, Picasso. Clicking Fullscreen renders a pure black void,
//      React is screaming error #310, and the 18-minute session edit runs
//      at glorious cinematic 15 frames per fucking second.
//  Dev A:
//      ...have you tried restarting Electron?
//  Dev B:
//      Have you tried fucking off to bed?
//
//  Days since someone moved a hook below an early return:   0
//  Days since Chromium respected `will-change` responsibly: NEVER
//  Hours saved by switching `visibility: hidden` over CSS hacks: plenty
//
//  Side note — startup stderr:
//  Dev A: Why does Electron spew `wayland_wp_color_manager` errors on
//         launch and then work completely fine?
//  Dev B: Because Linux desktops and Electron enjoy screaming at each
//         other like two raccoons over a bin before drawing a window.
//  Dev A: Should we suppress them?
//  Dev B: If it isn't crashing, leave the demons in their fucking cage.
// =========================================================================

type RightTab = 'up-next' | 'lyrics' | 'notes' | 'credits';

const VISUAL_MODES: Array<{ id: KaraokeVisualMode; label: string }> = [
  { id: 'verse', label: 'Verse' },
  { id: 'word', label: 'Word' },
  { id: 'pop', label: 'Pop' },
  { id: 'letter', label: 'Letter' },
  { id: 'fill', label: 'Fill' },
  { id: 'spotlight', label: 'Spotlight' },
  { id: 'bounce', label: 'Bounce' },
];

/**
 * Isolated 1-line edge progress subscriber so KaraokeViewer never subscribes
 * to high-frequency `currentTime` updates from usePlayerStore.
 */
const KaraokeEdgeProgressBar: React.FC = React.memo(() => {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const edgePct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;
  return (
    <div className="pointer-events-none absolute -top-[1px] inset-x-0 h-[2.5px] bg-white/[0.06] overflow-hidden">
      <div
        className="h-full"
        style={{
          width: `${edgePct}%`,
          background: 'linear-gradient(90deg, var(--accent), var(--accent-secondary))',
          boxShadow: '0 0 10px var(--accent-glow)',
        }}
      />
    </div>
  );
});
KaraokeEdgeProgressBar.displayName = 'KaraokeEdgeProgressBar';

/** Isolated 1Hz time label for the note composer so lyrics never re-render every second. */
const KaraokeNoteTimeLabel: React.FC = React.memo(() => {
  const sec = usePlayerStore((s) => Math.floor(s.currentTime));
  return <>Pin a personal note at {formatDuration(sec)}</>;
});
KaraokeNoteTimeLabel.displayName = 'KaraokeNoteTimeLabel';

// PRO-TIP: Keep this props surface lean and brutally honest.
// Passing raw integer `distance` straight into every memoized row meant
// advancing 1 lyric line politely asked 300+ offscreen rows to re-render
// because `42 !== 41`. That's why we pass `isNear`, `isBlurRange`, and
// `isCulled` booleans instead. If you undo this, bring your own fire
// extinguisher for the CPU fan.
interface KaraokeLineRowProps {
  line: PreparedKaraokeLine;
  idx: number;
  isActive: boolean;
  isNear: boolean;
  isBlurRange: boolean;
  isCulled: boolean;
  baseOpacity: number;
  blurPx: number;
  scaleVal: number;
  translateYOffset: number;
  showSection: boolean;
  annotation: GeniusAnnotation | null;
  geniusData: GeniusSongData | null;
  align: 'left' | 'center' | 'right';
  justifyContent: string;
  transformOrigin: string;
  linePadX: number;
  clampedFontSize: string;
  transitionDurationMs: number;
  motionEasing: string;
  karaoke: KaraokeConfig;
  activeColor: string;
  wordColor: string;
  endStop: string;
  pillFill: string;
  inactiveColor: string;
  onSeek: (sec: number) => void;
  onOpenGenius: (data: GeniusSongData, annotationId: number) => void;
  registerLineEl: (idx: number, el: HTMLButtonElement | null) => void;
}

// HACK: If both previous and next renders agree a line is offscreen-culled,
// tell React to piss right off and skip reconciliation immediately.
// Nobody in the known universe can see a `visibility: hidden` button
// sitting 140 verses below the fold, so stop spending precious frame
// budget double-checking its damn font color.
function areKaraokeLineRowPropsEqual(
  prev: Readonly<KaraokeLineRowProps>,
  next: Readonly<KaraokeLineRowProps>
): boolean {
  // Fast-path for offscreen culled rows: ignore focus-driven churn while staying culled
  if (prev.isCulled && next.isCulled) {
    return (
      prev.line === next.line &&
      prev.idx === next.idx &&
      prev.showSection === next.showSection &&
      prev.align === next.align &&
      prev.justifyContent === next.justifyContent &&
      prev.linePadX === next.linePadX &&
      prev.clampedFontSize === next.clampedFontSize &&
      prev.karaoke === next.karaoke
    );
  }
  return (
    prev.line === next.line &&
    prev.idx === next.idx &&
    prev.isActive === next.isActive &&
    prev.isNear === next.isNear &&
    prev.isBlurRange === next.isBlurRange &&
    prev.isCulled === next.isCulled &&
    prev.baseOpacity === next.baseOpacity &&
    prev.blurPx === next.blurPx &&
    prev.scaleVal === next.scaleVal &&
    prev.translateYOffset === next.translateYOffset &&
    prev.showSection === next.showSection &&
    prev.annotation === next.annotation &&
    prev.geniusData === next.geniusData &&
    prev.align === next.align &&
    prev.justifyContent === next.justifyContent &&
    prev.transformOrigin === next.transformOrigin &&
    prev.linePadX === next.linePadX &&
    prev.clampedFontSize === next.clampedFontSize &&
    prev.transitionDurationMs === next.transitionDurationMs &&
    prev.motionEasing === next.motionEasing &&
    prev.karaoke === next.karaoke &&
    prev.activeColor === next.activeColor &&
    prev.wordColor === next.wordColor &&
    prev.endStop === next.endStop &&
    prev.pillFill === next.pillFill &&
    prev.inactiveColor === next.inactiveColor &&
    prev.onSeek === next.onSeek &&
    prev.onOpenGenius === next.onOpenGenius &&
    prev.registerLineEl === next.registerLineEl
  );
}

const KaraokeLineRow = React.memo<KaraokeLineRowProps>(
  ({
    line,
    idx,
    isActive,
    // Historical scar: back in the manual FPS patch we wired `distance`
    // in the parent JSX and forgot to destructure it right here.
    // TypeScript caught our arse in 0.4 seconds flat. Double-check every
    // single prop in this destructure list before touching anything.
    isNear,
    isBlurRange,
    isCulled,
    baseOpacity,
    blurPx,
    scaleVal,
    translateYOffset,
    showSection,
    annotation,
    geniusData,
    align,
    justifyContent,
    transformOrigin,
    linePadX,
    clampedFontSize,
    transitionDurationMs,
    motionEasing,
    karaoke,
    activeColor,
    wordColor,
    endStop,
    pillFill,
    inactiveColor,
    onSeek,
    onOpenGenius,
    registerLineEl,
  }) => {
    const buttonRef = useCallback(
      (el: HTMLButtonElement | null) => {
        registerLineEl(idx, el);
      },
      [idx, registerLineEl]
    );

    // WARNING: Do NOT remove the `!isCulled && isBlurRange` gate.
    // Running `filter: blur(Npx)` on 250 lyrics that aren't even on the
    // goddamn monitor is basically mining cryptocurrency on your GPU
    // except nobody pays you and the lyrics lag anyway.
    const effectiveBlur = !isCulled && isBlurRange && blurPx > 0.2;

    return (
      <>
        {showSection && (
          <div
            aria-hidden={isCulled ? 'true' : undefined}
            className={`w-full text-[10px] font-bold uppercase tracking-[0.22em] text-white/40 pt-3 ${
              align === 'left' ? 'text-left' : align === 'right' ? 'text-right' : 'text-center'
            }`}
            style={{ visibility: isCulled ? 'hidden' : 'visible' }}
          >
            {line.section}
          </div>
        )}
        <div className="group relative flex items-center gap-3 w-full" style={{ justifyContent }}>
          {/* Offscreen culling rule #1: `visibility: hidden`, NEVER `display: none`
           * and NEVER `content-visibility: auto`.
           * `display: none` deletes the box geometry and murders layout metrics.
           * `content-visibility: auto` lies to getBoundingClientRect() until you
           * scroll past it and suddenly teleport 800 pixels into the ceiling.
           * Oh, and `tabIndex={-1}` + `aria-hidden` so keyboard users don't Tab
           * straight into 300 invisible ghost lyrics like a fucking séance. */}
          <button
            ref={buttonRef}
            type="button"
            data-active={isActive ? '1' : '0'}
            data-near={isNear && !isCulled ? '1' : '0'}
            aria-hidden={isCulled ? 'true' : undefined}
            tabIndex={isCulled ? -1 : 0}
            onClick={() => onSeek(line.startMs / 1000)}
            className={`relative w-fit max-w-full lyric-line-gpu lyric-balance cursor-pointer py-2 ${
              align === 'left' ? 'text-left' : align === 'right' ? 'text-right' : 'text-center'
            }`}
            style={
              {
                textAlign: align,
                paddingLeft: `${linePadX}px`,
                paddingRight: `${linePadX}px`,
                fontSize: clampedFontSize,
                lineHeight: karaoke.lineSpacing,
                letterSpacing: `${karaoke.letterSpacingEm}em`,
                textTransform: karaoke.textTransform,
                fontWeight: karaoke.fontWeight,
                '--base-op': isCulled ? '0.000' : baseOpacity.toFixed(3),
                visibility: isCulled ? 'hidden' : 'visible',
                pointerEvents: isCulled || baseOpacity <= 0.01 ? 'none' : 'auto',
                filter: effectiveBlur ? `blur(${blurPx.toFixed(1)}px)` : 'none',
                transform: isCulled
                  ? 'translate3d(0, 0, 0) scale(1)'
                  : isActive
                    ? `translate3d(0, ${translateYOffset}px, 0) scale(${scaleVal.toFixed(3)})`
                    : getTransitionTransform(karaoke.transitionEffect, {
                        isActive: false,
                        isPast: translateYOffset < 0,
                        activeScale: scaleVal,
                      }),
                transformOrigin,
                // Compositor-only transitions (never animate CSS filter per frame; omit transform on active heartbeat)
                // DO NOT put `'transform'` back into `transitionProperty` while the
                // active line is in `heartbeat` mode.
                // The 144Hz–240Hz RAF loop slams `style.transform` every single frame;
                // asking CSS to ALSO ease `transform` over 260ms makes Chromium fight
                // itself like two drunk NPCs brawling outside a Strip Club.
                transitionProperty:
                  isActive && karaoke.motionCurve === 'heartbeat' ? 'opacity' : 'transform, opacity',
                transitionDuration: `${transitionDurationMs}ms`,
                transitionTimingFunction: motionEasing,
                borderRadius: `${karaoke.pillRadiusPx}px`,
                ...getActiveCardStyles(karaoke, isActive, activeColor, pillFill),
                color: isActive ? activeColor : inactiveColor,
                WebkitTextStroke:
                  karaoke.outlineStrokePx > 0 && isActive
                    ? `${karaoke.outlineStrokePx}px ${karaoke.strokeColor}`
                    : undefined,
                textShadow: isActive
                  ? [
                      karaoke.activeGlowPx > 0
                        ? `0 0 ${karaoke.activeGlowPx}px var(--karaoke-glow)`
                        : '',
                      karaoke.dropShadowPx > 0
                        ? `0 ${karaoke.shadowOffsetY ?? Math.round(karaoke.dropShadowPx * 0.4)}px ${karaoke.dropShadowPx}px ${karaoke.shadowColor || 'rgba(0,0,0,0.75)'}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(', ') || 'none'
                  : 'none',
              } as React.CSSProperties
            }
          >
            {/* Keep `!isCulled` on these decorative child subtrees. Zero point
             * mounting hover timestamps and Genius annotation badges for lines
             * sitting in the goddamn shadow realm half a mile offscreen. */}
            {!isCulled && !isActive && baseOpacity > 0.05 && karaoke.showHoverTimestamps !== false && (
              <span className="pointer-events-none absolute -left-2 -translate-x-full top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition px-2 py-0.5 rounded-md bg-black/75 border border-white/12 text-[10px] font-mono text-white/85 whitespace-nowrap">
                {formatDuration(line.startMs / 1000)}
              </span>
            )}
            {isActive && (
              <KaraokeActiveBadgeMark
                badge={karaoke.activeBadge}
                wordColor={wordColor}
                fontSizePx={karaoke.fontSizePx}
              />
            )}
            <span
              className={`inline-flex items-center gap-2.5 max-w-full ${
                align === 'left'
                  ? 'justify-start text-left'
                  : align === 'right'
                    ? 'justify-end text-right'
                    : 'justify-center text-center'
              }`}
            >
              <span
                className={`lyric-balance min-w-0 ${
                  align === 'left' ? 'text-left' : align === 'right' ? 'text-right' : 'text-center'
                }`}
              >
                <KaraokeLineContent
                  rawText={line.text}
                  lineIdx={idx}
                  words={line.words}
                  isActive={isActive}
                  karaoke={karaoke}
                  activeColor={activeColor}
                  wordColor={wordColor}
                  endStop={endStop}
                />
              </span>
              {karaoke.showTimestamps && (
                <span className="text-[11px] font-mono text-white/35 font-normal ml-2 shrink-0">
                  {formatDuration(line.startMs / 1000)}
                </span>
              )}
            </span>
          </button>

          {!isCulled && annotation && geniusData && baseOpacity > 0.1 && (
            <button
              type="button"
              onClick={() => onOpenGenius(geniusData, annotation.id)}
              className="absolute right-1 top-1/2 -translate-y-1/2 opacity-40 group-hover:opacity-100 p-1.5 rounded-lg bg-[#ffff64]/15 text-[#ffff64] hover:bg-[#ffff64]/25 transition shrink-0"
              title="View Genius lyric annotation"
            >
              <BookOpen size={14} />
            </button>
          )}
        </div>
      </>
    );
  },
  areKaraokeLineRowPropsEqual
);
KaraokeLineRow.displayName = 'KaraokeLineRow';

export const KaraokeViewer: React.FC = () => {
  const karaokeOpen = useUIStore((s) => s.karaokeOpen);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);
  const setLyricCardModalOpen = useUIStore((s) => s.setLyricCardModalOpen);
  const openGeniusDrawer = useUIStore((s) => s.openGeniusDrawer);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);
  const openLrcCreator = useUIStore((s) => s.openLrcCreator);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const pushToast = useUIStore((s) => s.pushToast);
  const pushHudToast = useUIStore((s) => s.pushHudToast);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const queueIds = usePlayerStore((s) => s.queueIds);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const forwardIds = usePlayerStore((s) => s.forwardIds);
  const autoQueueRefill = usePlayerStore((s) => s.autoQueueRefill);
  const toggleAutoQueueRefill = usePlayerStore((s) => s.toggleAutoQueueRefill);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const currentLyrics = usePlayerStore((s) => s.currentLyrics);
  const lyricsLoading = usePlayerStore((s) => s.lyricsLoading);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const playQueueAtIndex = usePlayerStore((s) => s.playQueueAtIndex);
  const playForwardAtIndex = usePlayerStore((s) => s.playForwardAtIndex);
  const moveQueueItem = usePlayerStore((s) => s.moveQueueItem);
  const moveToPlayNext = usePlayerStore((s) => s.moveToPlayNext);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const seek = usePlayerStore((s) => s.seek);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const setCurrentLyrics = usePlayerStore((s) => s.setCurrentLyrics);
  const playerDockStyle = useThemeStore((s) => s.layout.playerDockStyle);
  const adaptivePalette = useThemeStore((s) => s.adaptivePalette);

  const tracks = useLibraryStore((s) => s.tracks);
  const track = tracks.find((t) => t.id === currentTrackId);
  const updateTrack = useLibraryStore((s) => s.updateTrack);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const addTimestampNote = useLibraryStore((s) => s.addTimestampNote);
  const deleteTimestampNote = useLibraryStore((s) => s.deleteTimestampNote);
  const setTrackSyncOffset = useLibraryStore((s) => s.setTrackSyncOffset);
  const addChapter = useLibraryStore((s) => s.addChapter);
  const deleteChapter = useLibraryStore((s) => s.deleteChapter);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const openLyricsSync = useUIStore((s) => s.openLyricsSync);
  const geniusToken = useSettingsStore((s) => s.geniusToken);

  const enrichment = useTrackEnrichment(karaokeOpen ? track : null);
  const { detail, genius: geniusData, geniusError, geniusNeedsToken, loadingJw, loadingGenius } = enrichment;

  const karaoke = useKaraokeStore();
  const lyricSyncSettings = useLyricSyncStore((s) => s.settings);
  const lyricSyncEnv = useLyricSyncStore((s) => s.env);
  const aiCacheEntry = useLyricSyncStore((s) => (track ? s.cacheByTrack[track.id] : undefined));
  const aiStreamingLines = useLyricSyncStore((s) => (track ? s.streamingLinesByTrack[track.id] : undefined));
  const aiTrackState = useLyricSyncStore((s) => (track ? s.trackStateByTrack[track.id] : undefined));
  const batchState = useLyricSyncStore((s) => s.batchState);
  const canUpgradeDryVocals = useLyricSyncStore((s) => (track ? Boolean(s.canUpgradeDryByTrack[track.id]) : false));
  const syncModeOverride = useLyricSyncStore((s) => (track ? s.trackSyncModeOverride[track.id] : undefined));
  const retimeDeltas = useLyricSyncStore((s) => (track ? s.retimeDeltasByTrack[track.id] : undefined));
  const loadCachedForTrack = useLyricSyncStore((s) => s.loadCachedForTrack);
  const loadTrackEngines = useLyricSyncStore((s) => s.loadTrackEngines);
  const setActiveEngineForTrack = useLyricSyncStore((s) => s.setActiveEngineForTrack);
  const openCompareModal = useLyricSyncStore((s) => s.openCompareModal);
  const trackEngineEntries = useLyricSyncStore((s) => (track ? s.entriesByTrackEngine[track.id] : undefined));
  const preferredTrackEngine = useLyricSyncStore((s) => (track ? s.preferredEngineByTrack[track.id] : undefined));
  const alignTrack = useLyricSyncStore((s) => s.alignTrack);
  const ensureTrackAligned = useLyricSyncStore((s) => s.ensureTrackAligned);
  const switchTrackSyncMode = useLyricSyncStore((s) => s.switchTrackSyncMode);
  const enqueueBatchAlignment = useLyricSyncStore((s) => s.enqueueBatchAlignment);
  const cancelBatchAlignment = useLyricSyncStore((s) => s.cancelBatchAlignment);
  const clearCompletedBatch = useLyricSyncStore((s) => s.clearCompletedBatch);
  const updateLyricSyncSettings = useLyricSyncStore((s) => s.updateSettings);
  const installWordSyncEngine = useLyricSyncStore((s) => s.installEngine);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const effectiveSyncMode = syncModeOverride ?? lyricSyncSettings.defaultSyncMode;
  const activeModelId = lyricSyncEnv?.activeModelId || lyricSyncSettings.activeModelId;
  const hasBothEngines = Boolean(trackEngineEntries?.mms_300m && trackEngineEntries?.whisper_v3_hybrid);
  const activeDisplayedEngine =
    preferredTrackEngine ??
    aiCacheEntry?.alignmentEngine ??
    lyricSyncSettings.defaultAlignmentEngine;

  const [rightTab, setRightTab] = useState<RightTab>('lyrics');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [timingOpen, setTimingOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!toolsMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [toolsMenuOpen]);
  const [aiInstallPopoverOpen, setAiInstallPopoverOpen] = useState(false);
  const [retimeOpen, setRetimeOpen] = useState(false);
  const [mergedStreamLines, setMergedStreamLines] = useState<AlignedLine[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const [chapterInput, setChapterInput] = useState('');
  const [userScrolled, setUserScrolled] = useState(false);
  const [idleControls, setIdleControls] = useState(false);
  const [upNextDragIdx, setUpNextDragIdx] = useState<number | null>(null);
  const [upNextDropTarget, setUpNextDropTarget] = useState<{ idx: number; pos: 'before' | 'after' } | null>(null);
  // Zero-rerender: only updates when activeLineIndex or activeBreakId transitions
  const [focus, setFocus] = useState<{ lineIndex: number; breakId: string | null }>({
    lineIndex: -1,
    breakId: null,
  });

  const effectiveCoverUrl = track ? getEffectiveCoverUrl(track) : null;
  const [crossfadeCover, setCrossfadeCover] = useState<{
    current: string | null;
    previous: string | null;
    fading: boolean;
  }>({ current: effectiveCoverUrl, previous: null, fading: false });
  const prevCoverRef = useRef<string | null>(effectiveCoverUrl);

  useEffect(() => {
    if (effectiveCoverUrl === prevCoverRef.current) return;
    const oldUrl = prevCoverRef.current;
    prevCoverRef.current = effectiveCoverUrl;
    setCrossfadeCover({ current: effectiveCoverUrl, previous: oldUrl, fading: true });
    const raf = window.requestAnimationFrame(() => {
      setCrossfadeCover({ current: effectiveCoverUrl, previous: oldUrl, fading: false });
    });
    // 680ms = 650ms CSS fade + 30ms sanity margin. Keep this cleanup timer
    // alive so `previous` resets to `null` instead of squatting at opacity 0
    // and silently burning GPU fill-rate on a ghost album cover nobody can see.
    const timer = window.setTimeout(() => {
      setCrossfadeCover({ current: effectiveCoverUrl, previous: null, fading: false });
    }, 680);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [effectiveCoverUrl]);

  const viewerRootRef = useRef<HTMLDivElement | null>(null);
  const artworkRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lyricsTrackRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const dotRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const userScrolledRef = useRef(false);
  const focusRef = useRef<{ lineIndex: number; breakId: string | null }>({ lineIndex: -1, breakId: null });
  const prewarmIdxRef = useRef(-1);
  const springRef = useRef(new CriticallyDampedSpring());
  const lastTrackYRef = useRef(0);
  const lastAppliedRateRef = useRef('');
  const lastArtworkTransformRef = useRef('');
  const layoutMetricsRef = useRef<{
    containerH: number;
    maxOffset: number;
    lineCenters: number[];
    breakCenters: Record<string, number>;
  }>({
    containerH: 0,
    maxOffset: 0,
    lineCenters: [],
    breakCenters: {},
  });
  const [viewportH, setViewportH] = useState(0);
  const idleTimerRef = useRef<number | null>(null);

  const registerLineEl = useCallback((idx: number, el: HTMLButtonElement | null) => {
    lineRefs.current[idx] = el;
  }, []);

  const upNextItems = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return buildAuthoritativeUpNext({
      queueIds,
      queueIndex,
      forwardIds,
      repeat,
      tracksById: byId,
      maxItems: 50,
    });
  }, [tracks, queueIds, queueIndex, forwardIds, repeat]);

  const baseLrcHash = useMemo(() => {
    if (!currentLyrics?.synced || !currentLyrics.lines.length) return null;
    return computeBaseLrcHash(currentLyrics.lines);
  }, [currentLyrics]);

  useEffect(() => {
    setMergedStreamLines([]);
  }, [track?.id, baseLrcHash]);

  useEffect(() => {
    if (!karaokeOpen || !track || !baseLrcHash) return;
    void loadTrackEngines(track.id, baseLrcHash);
  }, [karaokeOpen, track?.id, baseLrcHash, loadTrackEngines]);

  // Idempotent first-load AI Word-Sync trigger (no stale closures, no missed first click)
  useEffect(() => {
    if (!karaokeOpen || !track || !baseLrcHash) return;
    const isHybridEntry = aiCacheEntry?.alignmentEngine === 'whisper_v3_hybrid';
    const cacheMatches =
      aiCacheEntry?.lrcHash === baseLrcHash &&
      (isHybridEntry || aiCacheEntry.modelId === activeModelId) &&
      aiCacheEntry.mode === lyricSyncSettings.alignmentMode;

    if (effectiveSyncMode === 'ai') {
      if (cacheMatches) return;
      const snapMs = Math.max(0, Math.round(karaokeClock.getLastSmoothTimeSec() * 1000));
      void ensureTrackAligned(track.id, {
        lrcHash: baseLrcHash,
        hasSyncedLyrics: Boolean(currentLyrics?.synced),
        priorityMs: snapMs,
      });
    } else if (!cacheMatches) {
      void loadCachedForTrack(track.id, baseLrcHash, {
        modelId: activeModelId,
        mode: lyricSyncSettings.alignmentMode,
      });
    }
  }, [
    karaokeOpen,
    track?.id,
    baseLrcHash,
    effectiveSyncMode,
    activeModelId,
    lyricSyncSettings.alignmentMode,
    lyricSyncEnv?.ready,
    aiCacheEntry?.lrcHash,
    aiCacheEntry?.alignmentEngine,
    aiCacheEntry?.modelId,
    aiCacheEntry?.mode,
    currentLyrics?.synced,
    loadCachedForTrack,
    ensureTrackAligned,
  ]);

  // Zero-jitter streaming merge while playing: only apply incoming future lines > currentTimeMs + 500
  useEffect(() => {
    if (!aiStreamingLines || aiStreamingLines.length === 0) return;
    if (isPlaying) {
      const curMs = karaokeClock.getLastSmoothTimeSec() * 1000;
      setMergedStreamLines((prev) => mergeAlignedWindowsZeroJitter(prev, aiStreamingLines, curMs, 500));
    } else {
      setMergedStreamLines(aiStreamingLines);
    }
  }, [aiStreamingLines, isPlaying]);

  const matchingAiCache = useMemo(() => {
    if (!aiCacheEntry) return null;
    if (baseLrcHash && aiCacheEntry.lrcHash !== baseLrcHash) return null;
    const isHybridEntry = aiCacheEntry.alignmentEngine === 'whisper_v3_hybrid';
    if (
      (!isHybridEntry && aiCacheEntry.modelId !== activeModelId) ||
      aiCacheEntry.mode !== lyricSyncSettings.alignmentMode
    ) {
      return null;
    }
    return aiCacheEntry;
  }, [aiCacheEntry, baseLrcHash, activeModelId, lyricSyncSettings.alignmentMode]);

  const activeAiSource = useMemo(() => {
    if (effectiveSyncMode !== 'ai') return { lines: null, isStreaming: false };
    if (matchingAiCache) return { lines: matchingAiCache.lines, isStreaming: false };
    if (mergedStreamLines.length > 0) return { lines: mergedStreamLines, isStreaming: true };
    return { lines: null, isStreaming: false };
  }, [effectiveSyncMode, matchingAiCache, mergedStreamLines]);

  const pacedAiResult = useMemo(() => {
    if (!activeAiSource.lines || activeAiSource.lines.length === 0) return null;
    return paceAlignedLyrics(activeAiSource.lines, {
      mode: lyricSyncSettings.timingPacingMode,
      isStreaming: activeAiSource.isStreaming,
    });
  }, [activeAiSource.lines, activeAiSource.isStreaming, lyricSyncSettings.timingPacingMode]);

  const activeAiLines = pacedAiResult?.lines ?? null;

  const timeline = useMemo(() => {
    if (!currentLyrics || currentLyrics.lines.length === 0) {
      return { lines: [], breaks: [] };
    }
    const base = prepareKaraokeTimeline(currentLyrics.lines, {
      bpm: detail?.bpm ?? track?.bpm,
      vocalPacingMultiplier: karaoke.vocalPacingMultiplier,
      hideAdlibs: karaoke.hideAdlibs,
    });
    if (activeAiLines && activeAiLines.length > 0) {
      return applyAiWordSyncToTimeline(base, activeAiLines, {
        wordLeadMs: lyricSyncSettings.wordLeadMs,
        retimeDeltasMs: retimeDeltas,
        hideAdlibs: karaoke.hideAdlibs,
      });
    }
    return base;
  }, [
    currentLyrics,
    detail?.bpm,
    track?.bpm,
    karaoke.vocalPacingMultiplier,
    karaoke.hideAdlibs,
    activeAiLines,
    lyricSyncSettings.wordLeadMs,
    retimeDeltas,
  ]);

  const syncDisplay = useMemo(() => {
    const batchItem = track
      ? batchState.items.find((i) => i.trackId === track.id) ?? null
      : null;
    const baseStatus = resolveKaraokeSyncDisplayStatus({
      trackId: track?.id ?? null,
      effectiveSyncMode,
      hasLyrics: Boolean(currentLyrics && currentLyrics.lines.length > 0),
      hasSyncedLyrics: Boolean(currentLyrics?.synced && currentLyrics.lines.length > 0),
      hasNativeWordSync: Boolean(currentLyrics?.wordSynced),
      engineReady: Boolean(lyricSyncEnv?.ready),
      aiActive: Boolean(activeAiLines && activeAiLines.length > 0),
      aiFromCache: Boolean(matchingAiCache && (aiTrackState?.fromCache ?? true)),
      cacheEntry: matchingAiCache,
      trackState: aiTrackState ?? null,
      batchItem,
      batchPausedForGpu: batchState.pausedForGpu,
      batchGpuOwner: batchState.gpuOwner,
    });
    if (activeAiLines && activeAiLines.length > 0 && pacedAiResult) {
      const focusedLineOrigIdx =
        focus.lineIndex >= 0 ? timeline.lines[focus.lineIndex]?.index : undefined;
      const activePacedLine =
        focusedLineOrigIdx !== undefined
          ? activeAiLines.find((l) => l.lineIndex === focusedLineOrigIdx)
          : undefined;
      const pacingInfo = formatPacingTooltip(pacedAiResult.stats, activePacedLine?.timingFlags);
      if (pacingInfo) {
        return {
          ...baseStatus,
          tooltip: `${baseStatus.tooltip}\n${pacingInfo}`,
        };
      }
    }
    return baseStatus;
  }, [
    track?.id,
    effectiveSyncMode,
    currentLyrics,
    lyricSyncEnv?.ready,
    activeAiLines,
    pacedAiResult,
    matchingAiCache,
    aiTrackState,
    batchState,
    focus.lineIndex,
    timeline.lines,
  ]);

  const trackIdentityKey = useMemo(
    () => buildKaraokeTrackIdentity(track?.id, baseLrcHash, timeline.lines.length > 0),
    [track?.id, baseLrcHash, timeline.lines.length]
  );

  const layoutStructureKey = useMemo(
    () => `${trackIdentityKey}|${timeline.lines.length}|${timeline.breaks.map((b) => b.id).join(',')}`,
    [trackIdentityKey, timeline.lines.length, timeline.breaks]
  );

  useEffect(() => {
    karaokeClock.setTrackSyncOffsetMs(track?.syncOffsetMs ?? 0);
  }, [track?.id, track?.syncOffsetMs]);

  // Auto-dim floating bottom control bar when mouse is idle during active playback
  useEffect(() => {
    if (!karaokeOpen) return;
    if (karaoke.autoHideControls === false) {
      setIdleControls(false);
      return;
    }
    const resetIdle = () => {
      setIdleControls(false);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      if (isPlaying) {
        idleTimerRef.current = window.setTimeout(() => setIdleControls(true), 3500);
      }
    };
    resetIdle();
    window.addEventListener('mousemove', resetIdle);
    window.addEventListener('keydown', resetIdle);
    return () => {
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      window.removeEventListener('mousemove', resetIdle);
      window.removeEventListener('keydown', resetIdle);
    };
  }, [karaokeOpen, isPlaying, karaoke.autoHideControls]);

  const lastTimelineRef = useRef(timeline);
  const lastTrackIdentityRef = useRef(trackIdentityKey);

  // Measure line & break vertical centers ONCE on layout/font/resize changes
  // so the 144Hz-240Hz RAF loop NEVER calls getBoundingClientRect() or writes scrollTop.
  // =========================================================================
  //  THE SACRED LAYOUT MEASUREMENT PASS — DO NOT CALL INSIDE `rAF`!
  // =========================================================================
  //  We measure `getBoundingClientRect()` and `scrollHeight` ONCE on layout,
  //  font, or resize changes so the 144Hz–240Hz clock subscriber never
  //  forces synchronous reflow mid-frame.
  //  If I ever catch a layout read creeping inside `karaokeClock.subscribe`,
  //  you're explaining to the user why their 240Hz monitor feels like a
  //  PowerPoint presentation from 2003.
  // =========================================================================
  const measureLyricsLayout = useCallback(() => {
    const container = scrollContainerRef.current;
    const trackEl = lyricsTrackRef.current;
    if (!container || !trackEl) return;
    const containerRect = container.getBoundingClientRect();
    const containerH = container.clientHeight;
    const scrollTop = container.scrollTop;
    const transformY = lastTrackYRef.current;

    const lineCenters: number[] = new Array(timeline.lines.length);
    for (let i = 0; i < timeline.lines.length; i++) {
      const el = lineRefs.current[i];
      if (!el) {
        lineCenters[i] = 0;
        continue;
      }
      const rect = el.getBoundingClientRect();
      lineCenters[i] = rect.top - containerRect.top + scrollTop + transformY + rect.height * 0.5;
    }

    const breakCenters: Record<string, number> = {};
    for (let i = 0; i < timeline.breaks.length; i++) {
      const br = timeline.breaks[i]!;
      const el = dotRefs.current[br.id];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      breakCenters[br.id] = rect.top - containerRect.top + scrollTop + transformY + rect.height * 0.5;
    }

    const maxOffset = Math.max(0, container.scrollHeight - containerH);
    layoutMetricsRef.current = {
      containerH,
      maxOffset,
      lineCenters,
      breakCenters,
    };
    setViewportH((prev) => (Math.abs(prev - containerH) > 40 ? containerH : prev));
  }, [timeline]);

  useLayoutEffect(() => {
    if (!karaokeOpen || rightTab !== 'lyrics' || timeline.lines.length === 0) return;
    measureLyricsLayout();
    const container = scrollContainerRef.current;
    const trackEl = lyricsTrackRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      measureLyricsLayout();
    });
    ro.observe(container);
    if (trackEl) ro.observe(trackEl);
    return () => ro.disconnect();
  }, [
    karaokeOpen,
    rightTab,
    layoutStructureKey,
    karaoke.fontSizePx,
    karaoke.lineGapPx,
    karaoke.lineSpacing,
    karaoke.visibleLinesMode,
    karaoke.maxLineWidthPct,
    karaoke.alignment,
    karaoke.showSectionTags,
    customizeOpen,
    measureLyricsLayout,
  ]);

  // Synchronous pre-paint priming: applies active line DOM states BEFORE browser paint
  // whenever focus, timeline, or visual mode/effect changes so zero 1-3 frame white flash can occur.
  useLayoutEffect(() => {
    if (!karaokeOpen || timeline.lines.length === 0) return;
    const snap = karaokeClock.getSnapshotFrame();
    const offsetMs = karaoke.timingOffsetMs + (currentLyrics?.offsetMs ?? 0);
    const evalMs = snap.smoothTimeSec * 1000 + offsetMs;
    const evalFrame = evaluateKaraokeFrame(timeline, evalMs);
    const showDots = karaoke.showInstrumentalDots !== false;
    const effectiveBreakId = showDots ? evalFrame.activeBreakId : null;
    if (evalFrame.activeLineIndex >= 0 && !effectiveBreakId) {
      applyKaraokeLineDomFrame(
        lineRefs.current[evalFrame.activeLineIndex],
        evalFrame,
        true,
        karaoke.visualMode,
        snap.rateScale
      );
    }
  }, [
    karaokeOpen,
    timeline,
    focus.lineIndex,
    focus.breakId,
    karaoke.visualMode,
    karaoke.highlightEffect,
    karaoke.wordAnimationStyle,
    karaoke.timingOffsetMs,
    karaoke.showInstrumentalDots,
    currentLyrics?.offsetMs,
  ]);

  // Zero-rerender ultra-precision 144Hz-240Hz KaraokeClock RAF subscriber (zero layout reads/writes!)
  useEffect(() => {
    if (!karaokeOpen) return;
    if (lastTimelineRef.current !== timeline) {
      lastTimelineRef.current = timeline;
      // Only hard-reset scroll position on an actual track / LRC switch — NEVER on same-track
      // updates like Balanced ↔ Raw pacing toggles, retimeDeltas nudges, or streaming windows.
      // STOP! Read this before touching `lastTimelineRef`.
      // Comparing `lastTimelineRef.current !== timeline` by object identity
      // was absolute bollocks: toggling `Balanced <-> Raw Aligner`, tweaking
      // a single `retimeDelta`, or receiving streaming lines produced a fresh
      // `timeline` object, panicked, and teleported the user straight back to
      // line 0 like a respawn screen ("WASTED").
      // Only snap scroll back to 0 when the actual track/LRC identity changes.
      if (shouldResetKaraokeScrollTrack(lastTrackIdentityRef.current, trackIdentityKey)) {
        lastTrackIdentityRef.current = trackIdentityKey;
        focusRef.current = { lineIndex: -1, breakId: null };
        prewarmIdxRef.current = -1;
        springRef.current.reset();
        lastTrackYRef.current = 0;
        if (lyricsTrackRef.current) {
          lyricsTrackRef.current.style.transform = 'translate3d(0, 0px, 0)';
        }
      }
    }
    const centerRatio = (karaoke.verticalFocusPct ?? 46) / 100;
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Hot path. Runs 144 to 240 times EVERY. SINGLE. SECOND.
    // No `setState` spam. No array allocations you didn't need. No DOM reads.
    // Lookahead pre-warm gives the next line a polite +10% opacity nudge
    // 250ms early so the singer doesn't jump-scare the viewer's eyeballs.
    // Treat every line in this callback like you're paying rent per microsecond.
    const unsub = karaokeClock.subscribe((clockFrame) => {
      // Only write CSS var when playbackRate actually changed
      const rateStr = clockFrame.rateScale.toFixed(3);
      if (lastAppliedRateRef.current !== rateStr) {
        lastAppliedRateRef.current = rateStr;
        viewerRootRef.current?.style.setProperty('--karaoke-rate-scale', rateStr);
      }

      const bands =
        karaoke.motionCurve === 'heartbeat' || timeline.breaks.length > 0
          ? audioEngine.getAudioBands()
          : { bass: 0, mid: 0, high: 0, energy: 0 };

      if (artworkRef.current) {
        const nextArtTransform =
          !reducedMotion && karaoke.motionCurve === 'heartbeat' && bands.bass > 0
            ? `translate3d(0, 0, 0) scale(${(1 + bands.bass * 0.032).toFixed(3)})`
            : 'translate3d(0, 0, 0) scale(1)';
        if (lastArtworkTransformRef.current !== nextArtTransform) {
          lastArtworkTransformRef.current = nextArtTransform;
          artworkRef.current.style.transform = nextArtTransform;
        }
      }

      if (timeline.lines.length === 0) return;

      const offsetMs = karaoke.timingOffsetMs + (currentLyrics?.offsetMs ?? 0);
      const evalMs = clockFrame.smoothTimeSec * 1000 + offsetMs;
      const evalFrame = evaluateKaraokeFrame(timeline, evalMs);

      const prevLine = focusRef.current.lineIndex;
      const prevBreak = focusRef.current.breakId;
      const showDots = karaoke.showInstrumentalDots !== false;
      const effectiveBreakId = showDots ? evalFrame.activeBreakId : null;
      if (evalFrame.activeLineIndex !== prevLine || effectiveBreakId !== prevBreak) {
        if (prevLine >= 0 && (prevLine !== evalFrame.activeLineIndex || effectiveBreakId !== null)) {
          resetKaraokeLineDom(lineRefs.current[prevLine]);
        }
        // If user scrubbed or clicked a line while paused, re-sync GPU transform to the newly selected line
        if (!clockFrame.isPlaying && evalFrame.activeLineIndex !== prevLine && userScrolledRef.current) {
          userScrolledRef.current = false;
          setUserScrolled(false);
          const container = scrollContainerRef.current;
          if (container && container.scrollTop > 0) {
            const startY = container.scrollTop;
            container.scrollTop = 0;
            springRef.current.snap(startY);
            lastTrackYRef.current = startY;
            if (lyricsTrackRef.current) {
              lyricsTrackRef.current.style.transform = `translate3d(0, ${(-startY).toFixed(2)}px, 0)`;
            }
          }
        }
        focusRef.current = {
          lineIndex: evalFrame.activeLineIndex,
          breakId: effectiveBreakId,
        };
        setFocus({
          lineIndex: evalFrame.activeLineIndex,
          breakId: effectiveBreakId,
        });
      }

      // Update active line DOM highlight variables directly (ZERO React rerenders!)
      if (evalFrame.activeLineIndex >= 0 && !effectiveBreakId) {
        const activeEl = lineRefs.current[evalFrame.activeLineIndex];
        applyKaraokeLineDomFrame(
          activeEl,
          evalFrame,
          true,
          karaoke.visualMode,
          clockFrame.rateScale
        );
        if (activeEl && !reducedMotion && karaoke.motionCurve === 'heartbeat') {
          const boost = karaoke.activeScale + bands.bass * 0.05;
          activeEl.style.transform = `translate3d(0, ${karaoke.highlightEffect === 'bold-lift' ? -4 : 0}px, 0) scale(${boost.toFixed(3)})`;
        }
      }

      // Lookahead pre-warm (+10% opacity during final 250ms before next bar enters)
      const nextWarmIdx = karaoke.lookaheadPrewarm !== false ? evalFrame.prewarmLineIndex : -1;
      if (prewarmIdxRef.current >= 0 && prewarmIdxRef.current !== nextWarmIdx) {
        lineRefs.current[prewarmIdxRef.current]?.style.setProperty('--prewarm', '0');
      }
      if (nextWarmIdx >= 0 && lineRefs.current[nextWarmIdx]) {
        lineRefs.current[nextWarmIdx]!.style.setProperty('--prewarm', (evalFrame.nextLinePrewarm * 0.1).toFixed(3));
      }
      prewarmIdxRef.current = nextWarmIdx;

      // Update 3-dot instrumental countdown elements imperatively
      if (karaoke.showInstrumentalDots !== false && timeline.breaks.length > 0) {
        for (let bi = 0; bi < timeline.breaks.length; bi++) {
          const br = timeline.breaks[bi]!;
          applyInstrumentalDotsFrame(
            dotRefs.current[br.id],
            evalFrame,
            bands.bass,
            br.id === evalFrame.activeBreakId
          );
        }
      }

      // GPU-composited translate3d critically-damped spring drift (ZERO layout reads/writes in RAF!)
      const container = scrollContainerRef.current;
      const trackEl = lyricsTrackRef.current;
      if (rightTab === 'lyrics' && container && trackEl) {
        if (clockFrame.isPlaying && userScrolledRef.current) {
          userScrolledRef.current = false;
          setUserScrolled(false);
          if (container.scrollTop > 0) {
            const startY = container.scrollTop;
            container.scrollTop = 0;
            springRef.current.snap(startY);
            lastTrackYRef.current = startY;
          }
        }
        if (clockFrame.isPlaying || !userScrolledRef.current) {
          const metrics = layoutMetricsRef.current;
          if (metrics.containerH > 0) {
            const targetCenter =
              karaoke.showInstrumentalDots !== false &&
              evalFrame.activeBreakId &&
              typeof metrics.breakCenters[evalFrame.activeBreakId] === 'number'
                ? metrics.breakCenters[evalFrame.activeBreakId]!
                : evalFrame.activeLineIndex >= 0
                  ? metrics.lineCenters[evalFrame.activeLineIndex]
                  : undefined;

            if (typeof targetCenter === 'number' && targetCenter > 0) {
              const desiredY = Math.max(
                0,
                Math.min(metrics.maxOffset, targetCenter - metrics.containerH * centerRatio)
              );
              const nextY = reducedMotion
                ? desiredY
                : springRef.current.step(
                    desiredY,
                    clockFrame.dtSec,
                    karaoke.scrollSpringStiffness ?? 0.14,
                    clockFrame.playbackRate
                  );
              if (reducedMotion) {
                springRef.current.snap(desiredY);
              }
              if (Math.abs(nextY - lastTrackYRef.current) > 0.05) {
                lastTrackYRef.current = nextY;
                trackEl.style.transform = `translate3d(0, ${(-nextY).toFixed(2)}px, 0)`;
              }
            }
          }
        }
      }
    });

    return () => unsub();
  }, [
    karaokeOpen,
    timeline,
    currentLyrics?.offsetMs,
    karaoke.timingOffsetMs,
    karaoke.motionCurve,
    karaoke.scrollSpringStiffness,
    karaoke.visibleLinesMode,
    karaoke.visualMode,
    karaoke.activeScale,
    karaoke.highlightEffect,
    karaoke.verticalFocusPct,
    karaoke.lookaheadPrewarm,
    karaoke.showInstrumentalDots,
    rightTab,
    trackIdentityKey,
  ]);

  // =========================================================================
  //  OH GOD OH FUCK — DO NOT MOVE `annotationsByLineIdx` BELOW EARLY RETURN
  // =========================================================================
  //  I do not care how "tidy" your linter thinks it looks.
  //  I do not care if your brain says "why compute this when closed?".
  //  Putting ANY hook below `if (!karaokeOpen) return null;` triggers
  //  React error #310 ("Rendered more hooks than during the previous render")
  //  and sends the entire fullscreen view straight into the fucking void.
  //  There is literally a unit test policing this now. Don't test it.
  // =========================================================================
  const annotationsByLineIdx = useMemo(() => {
    const result: Array<GeniusAnnotation | null> = new Array(timeline.lines.length).fill(null);
    if (!geniusData || geniusData.annotations.length === 0) return result;
    const lowered = geniusData.annotations.map((a) => ({
      ann: a,
      frag: a.fragment.toLowerCase(),
    }));
    for (let i = 0; i < timeline.lines.length; i++) {
      const lineText = timeline.lines[i]!.text.trim();
      if (lineText.length < 8) continue;
      const needle = lineText.toLowerCase().slice(0, 26);
      const hit = lowered.find((entry) => entry.frag.includes(needle));
      if (hit) result[i] = hit.ann;
    }
    return result;
  }, [timeline.lines, geniusData]);

  if (!karaokeOpen) return null;

  const coverUrl = track ? getEffectiveCoverUrl(track) : null;
  const resolvedEra = resolveCanonicalEra({
    eraCode: detail?.era ?? track?.eraCode ?? null,
    eraName: detail?.eraName ?? track?.eraName ?? null,
    projectName: detail?.projectName ?? detail?.project ?? track?.projectName ?? null,
    album: track?.album ?? null,
    artist: detail?.artists ?? track?.artist ?? null,
    title: detail?.title ?? track?.title ?? null,
    releasedDate: detail?.dates?.released?.date ?? detail?.dates?.released?.text ?? track?.releasedDate ?? null,
    recordedDate: detail?.dates?.recorded?.date ?? detail?.dates?.recorded?.text ?? track?.recordedDate ?? null,
    year: track?.year ?? null,
  });
  const eraCode = resolvedEra.eraCode;
  const eraName = resolvedEra.eraName;
  const eraAccent = getEraAccent(eraCode);
  const statusValue = detail?.status ?? track?.status ?? null;
  const statusLabel = detail?.statusLabel ?? track?.statusLabel ?? statusValue;
  const recordedDate = detail?.dates?.recorded?.text ?? track?.recordedDate ?? null;
  const recordedIso = detail?.dates?.recorded?.date ?? null;
  const releasedDate = detail?.dates?.released?.text ?? track?.releasedDate ?? null;
  const releasedIso = detail?.dates?.released?.date ?? null;
  const surfacedDate = detail?.dates?.surfaced?.text ?? track?.surfacedDate ?? null;
  const surfacedIso = detail?.dates?.surfaced?.date ?? null;
  const previewedDate = detail?.dates?.previewed?.text ?? track?.previewedDate ?? null;
  const previewedIso = detail?.dates?.previewed?.date ?? null;
  const projectName = detail?.projectName ?? detail?.project ?? track?.projectName ?? null;
  const location = detail?.location ?? track?.location ?? null;
  const trackType = detail?.type ?? track?.trackType ?? null;
  const roleLabel = detail?.roleLabel ?? track?.roleLabel ?? null;
  const versionLabel = detail?.versionLabel ?? track?.versionLabel ?? null;
  const bpm = detail?.bpm ?? track?.bpm ?? null;
  const musicalKey = detail?.key ?? track?.musicalKey ?? null;
  const quality = detail?.quality ?? track?.quality ?? null;
  const sampleInfo =
    detail?.sample ||
    (Array.isArray(detail?.samples) && detail.samples.length > 0 ? detail.samples.join(' · ') : null) ||
    detail?.instrumental ||
    track?.sampleInfo ||
    null;
  const altTitles = detail?.altTitles?.length ? detail.altTitles : (track?.altTitles ?? []);
  const featuredArtists = (() => {
    const raw: string[] = [];
    if (detail?.artists) {
      for (const part of detail.artists.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bwith\b/i)) {
        const clean = part.trim();
        if (clean && !/^juice\s*wrld$/i.test(clean) && !/^juicethekidd$/i.test(clean)) {
          raw.push(clean);
        }
      }
    }
    for (const a of track?.featuredArtists ?? []) {
      const clean = a.trim();
      if (clean && !/^juice\s*wrld$/i.test(clean) && !/^juicethekidd$/i.test(clean)) {
        raw.push(clean);
      }
    }
    return Array.from(new Set(raw));
  })();
  const producers = detail?.credits?.producers?.length ? detail.credits.producers : (track?.producers ?? []);
  const engineers = detail?.credits?.engineers?.length ? detail.credits.engineers : (track?.engineers ?? []);
  const officialNotes = detail?.notes?.length ? detail.notes : (track?.notes ?? []);
  const personalNotes = track?.timestampNotes ?? [];
  const totalNotesCount = officialNotes.length + (geniusData?.annotations?.length ?? 0) + personalNotes.length;

  const palette = resolveKaraokePalette(karaoke, false);
  const { activeColor, wordColor, endStop, pillFill, inactiveColor } = palette;

  const handleManualScroll = () => {
    if (isPlaying) return;
    if (!userScrolledRef.current) {
      const container = scrollContainerRef.current;
      const trackEl = lyricsTrackRef.current;
      if (container && trackEl && lastTrackYRef.current > 0) {
        const handoffY = lastTrackYRef.current;
        lastTrackYRef.current = 0;
        trackEl.style.transform = 'translate3d(0, 0px, 0)';
        container.scrollTop = handoffY;
      }
    }
    userScrolledRef.current = true;
    setUserScrolled(true);
  };

  const handleRecenter = () => {
    userScrolledRef.current = false;
    setUserScrolled(false);
    const container = scrollContainerRef.current;
    const trackEl = lyricsTrackRef.current;
    if (container && trackEl) {
      const startY = container.scrollTop;
      if (startY > 0) {
        container.scrollTop = 0;
        springRef.current.snap(startY);
        lastTrackYRef.current = startY;
        trackEl.style.transform = `translate3d(0, ${(-startY).toFixed(2)}px, 0)`;
      }
      measureLyricsLayout();
    }
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!track || !noteInput.trim()) return;
    const sec = Math.max(0, Math.floor(karaokeClock.getLastSmoothTimeSec()));
    addTimestampNote(track.id, sec, noteInput);
    setNoteInput('');
    pushToast('Note pinned', `Saved at ${formatDuration(sec)}`, 'success');
  };

  const handleAddChapter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!track || !chapterInput.trim()) return;
    const sec = Math.max(0, Math.floor(karaokeClock.getLastSmoothTimeSec()));
    addChapter(track.id, sec, chapterInput);
    pushHudToast('Chapter Added', `${chapterInput.trim()} · ${formatDuration(sec)}`, 'success');
    setChapterInput('');
  };

  const formatSyncOffsetLabel = (ms: number): string => {
    const sign = ms > 0 ? '+' : '';
    if (Math.abs(ms) >= 1000) {
      return `${sign}${(ms / 1000).toFixed(2).replace(/\.00$/, '')}s`;
    }
    return `${sign}${ms}ms`;
  };

  const nudgeTrackSync = (nextMs: number) => {
    if (!Number.isFinite(nextMs)) return;
    if (!track) {
      const clampedGlobal = Math.max(-5000, Math.min(5000, Math.round(nextMs)));
      karaoke.updateConfig({ timingOffsetMs: clampedGlobal });
      pushHudToast('Sync Offset', formatSyncOffsetLabel(clampedGlobal), 'info');
      return;
    }
    const clamped = Math.max(-60000, Math.min(60000, Math.round(nextMs)));
    setTrackSyncOffset(track.id, clamped);
    karaokeClock.setTrackSyncOffsetMs(clamped);
    pushHudToast('Track Sync Offset', formatSyncOffsetLabel(clamped), 'info');
  };

  const trackSyncOffsetMs = track?.syncOffsetMs ?? 0;

  const isSessionEdit = Boolean(track && isSessionEditTrack(track));
  const sessionLyricsDisabled = Boolean(track && !shouldShowKaraokeLyrics(track));

  const handleImportLrc = async () => {
    if (!track) return;
    const picked = await vaultApi.dialogs.pickLrcFile();
    if (!picked) return;
    const parsed = parseLrc(picked.content, 'imported');
    await vaultApi.lyrics.write(track.id, picked.content, null);
    updateTrack(track.id, {
      hasSyncedLyrics: parsed.synced,
      ...(isSessionEditTrack(track) ? { customSessionLyrics: true } : {}),
    });
    setCurrentLyrics(parsed);
    pushToast('Imported .LRC', `${parsed.lines.length} lines loaded`, 'success');
  };

  const handleDisableSessionLyrics = () => {
    if (!track) return;
    updateTrack(track.id, { customSessionLyrics: false });
    setCurrentLyrics(null);
    pushToast('Session Karaoke Disabled', 'You can import or create a custom .LRC anytime.', 'info');
  };

  const handleExportLrc = async () => {
    if (!track || !currentLyrics) return;
    const text =
      currentLyrics.rawLrc ||
      serializeLrc(currentLyrics, { title: track.title, artist: track.artist, album: track.album });
    const out = await vaultApi.dialogs.saveLrcFile(track.title, text);
    if (out) pushToast('Exported .LRC', out, 'success');
  };

  const align = karaoke.alignment ?? 'center';
  const alignClass =
    align === 'left'
      ? 'text-left items-start'
      : align === 'right'
        ? 'text-right items-end'
        : 'text-center items-center';
  const justifyContent =
    align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
  const transformOrigin =
    align === 'left' ? 'left center' : align === 'right' ? 'right center' : 'center';

  const motionEasing = getMotionCurveCss(karaoke.motionCurve);
  const transitionDurationMs = getTransitionDurationMs(karaoke.transitionEffect, false);

  const bgStyle = karaoke.backgroundStyle ?? 'cover-orbs';
  const isLiveCanvasBg =
    bgStyle === 'audio-waveform' ||
    bgStyle === 'floating-particles' ||
    bgStyle === 'bass-pulse-rings';
  const coverBackdropAlpha = karaoke.coverBackdropOpacity ?? 0.56;
  const coverGlowAlpha = karaoke.coverGlowIntensity ?? 0.52;
  const fsCoverMaxClass =
    karaoke.fullscreenCoverSize === 'compact'
      ? 'max-w-[240px]'
      : karaoke.fullscreenCoverSize === 'large'
        ? 'max-w-[380px]'
        : 'max-w-[310px]';

  return (
    <div
      ref={viewerRootRef}
      className="karaoke-fullscreen-root fixed inset-0 z-40 flex flex-col overflow-hidden animate-slide-up"
      style={{ background: 'var(--bg-base)' }}
    >
      {/* Rich Layered Full-Bleed Background with 650ms Dual-Layer Cover Crossfade */}
      {(bgStyle === 'blurred-cover' ||
        bgStyle === 'cover-orbs' ||
        bgStyle === 'vinyl-spotlight' ||
        bgStyle === 'rain-glass' ||
        bgStyle === 'deep-vignette') && (
        <>
          {/* Double-blur hazard zone: two full-viewport cover layers at blur(>=44px)
           * are strictly allowed ONLY during the 650ms track-switch crossfade. */}
          {crossfadeCover.previous && (
            <div
              aria-hidden="true"
              className="karaoke-backdrop-layer pointer-events-none absolute inset-0 transition-opacity duration-[650ms] ease-out"
              style={{
                opacity: crossfadeCover.fading
                  ? bgStyle === 'vinyl-spotlight' || bgStyle === 'deep-vignette'
                    ? coverBackdropAlpha * 0.55
                    : coverBackdropAlpha
                  : 0,
                backgroundImage: `url(${crossfadeCover.previous})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                filter: `blur(${Math.max(44, karaoke.backdropBlurPx)}px) saturate(1.42) brightness(0.72)`,
              }}
            />
          )}
          {coverUrl && (
            <div
              aria-hidden="true"
              className="karaoke-backdrop-layer pointer-events-none absolute inset-0 transition-opacity duration-[650ms] ease-out"
              style={{
                opacity: crossfadeCover.fading
                  ? 0
                  : bgStyle === 'vinyl-spotlight' || bgStyle === 'deep-vignette'
                    ? coverBackdropAlpha * 0.55
                    : coverBackdropAlpha,
                backgroundImage: `url(${coverUrl})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                filter: `blur(${Math.max(44, karaoke.backdropBlurPx)}px) saturate(1.42) brightness(0.72)`,
              }}
            />
          )}
        </>
      )}
      {(bgStyle === 'audio-orbs' || bgStyle === 'cover-orbs' || bgStyle === 'dynamic-aura' || !coverUrl) &&
        bgStyle !== 'solid-obsidian' &&
        bgStyle !== 'deep-vignette' && (
          <div className="pointer-events-none absolute inset-0 opacity-80">
            <AudioReactiveBackground />
          </div>
        )}
      {(bgStyle === 'gradient-mesh' || bgStyle === 'dynamic-aura' || (bgStyle === 'cover-orbs' && !coverUrl)) && (
        <div
          className="pointer-events-none absolute inset-0 karaoke-mesh-bg opacity-65"
          style={{
            backgroundImage: `radial-gradient(ellipse 68% 68% at 22% 38%, color-mix(in srgb, ${eraAccent} 30%, transparent) 0%, color-mix(in srgb, ${eraAccent} 12%, transparent) 38%, transparent 72%), radial-gradient(ellipse 64% 64% at 78% 64%, color-mix(in srgb, var(--karaoke-accent) 24%, transparent) 0%, color-mix(in srgb, var(--karaoke-accent) 8%, transparent) 40%, transparent 74%), linear-gradient(125deg, color-mix(in srgb, var(--karaoke-accent) 18%, var(--bg-base)) 0%, var(--bg-base) 52%, color-mix(in srgb, ${endStop} 12%, var(--bg-base)) 100%)`,
          }}
        />
      )}
      {bgStyle === 'aurora-ribbons' && (
        <div
          aria-hidden="true"
          className="karaoke-bg-aurora pointer-events-none absolute -inset-12 opacity-70"
          style={{
            backgroundImage: `radial-gradient(ellipse 75% 42% at 25% 24%, color-mix(in srgb, ${eraAccent} 38%, transparent), transparent 70%), radial-gradient(ellipse 80% 44% at 76% 68%, color-mix(in srgb, ${endStop} 34%, transparent), transparent 72%), linear-gradient(115deg, rgba(16,185,129,0.16) 0%, transparent 45%, rgba(139,92,246,0.22) 100%)`,
          }}
        />
      )}
      {bgStyle === 'crt-scanlines' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-65"
          style={{
            backgroundImage: `repeating-linear-gradient(0deg, rgba(255,255,255,0.045) 0px, rgba(255,255,255,0.045) 1px, transparent 1px, transparent 4px), radial-gradient(circle at 50% 50%, color-mix(in srgb, ${eraAccent} 18%, transparent), rgba(0,0,0,0.88) 82%)`,
          }}
        />
      )}
      {bgStyle === 'starfield-drift' && (
        <div
          aria-hidden="true"
          className="karaoke-bg-starfield pointer-events-none absolute -inset-8 opacity-75"
          style={{
            backgroundImage:
              'radial-gradient(1.5px 1.5px at 20px 30px, rgba(255,255,255,0.75), transparent), radial-gradient(1px 1px at 90px 70px, rgba(255,255,255,0.55), transparent), radial-gradient(1.5px 1.5px at 140px 120px, rgba(255,255,255,0.65), transparent), radial-gradient(1px 1px at 55px 150px, rgba(255,255,255,0.45), transparent)',
            backgroundSize: '180px 180px',
          }}
        />
      )}
      {bgStyle === 'liquid-blobs' && (
        <div
          aria-hidden="true"
          className="karaoke-bg-liquid pointer-events-none absolute -inset-10 opacity-70"
          style={{
            backgroundImage: `radial-gradient(circle 340px at 24% 36%, color-mix(in srgb, var(--karaoke-accent) 34%, transparent), transparent 72%), radial-gradient(circle 380px at 78% 66%, color-mix(in srgb, ${eraAccent} 30%, transparent), transparent 74%), radial-gradient(circle 280px at 58% 22%, color-mix(in srgb, ${endStop} 24%, transparent), transparent 70%)`,
          }}
        />
      )}
      {bgStyle === 'horizon-grid' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-65"
          style={{
            backgroundImage: `linear-gradient(180deg, rgba(8,10,16,0.92) 0%, color-mix(in srgb, ${eraAccent} 18%, #0a0c14) 55%, #07080d 100%), linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)`,
            backgroundSize: '100% 100%, 44px 44px, 44px 44px',
          }}
        />
      )}
      {bgStyle === 'prism-sweep' && (
        <div
          aria-hidden="true"
          className="karaoke-bg-prism pointer-events-none absolute -inset-16 opacity-60"
          style={{
            backgroundImage: `linear-gradient(108deg, transparent 22%, color-mix(in srgb, ${eraAccent} 26%, transparent) 44%, rgba(255,255,255,0.14) 50%, color-mix(in srgb, ${endStop} 24%, transparent) 56%, transparent 78%)`,
          }}
        />
      )}
      {bgStyle === 'rain-glass' && (
        <div
          aria-hidden="true"
          className="karaoke-bg-rain pointer-events-none absolute -inset-8 opacity-45"
          style={{
            backgroundImage:
              'repeating-linear-gradient(102deg, transparent 0px, transparent 22px, rgba(255,255,255,0.06) 22px, rgba(255,255,255,0.06) 23px)',
          }}
        />
      )}
      {bgStyle === 'deep-vignette' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 64% 64% at 50% 48%, transparent 18%, rgba(4,5,8,0.92) 100%)',
          }}
        />
      )}
      {bgStyle === 'vinyl-spotlight' && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 58% 62% at 24% 40%, color-mix(in srgb, ${eraAccent} 28%, transparent) 0%, color-mix(in srgb, ${eraAccent} 9%, transparent) 38%, transparent 70%), radial-gradient(circle at 72% 52%, rgba(255,255,255,0.04) 0%, color-mix(in srgb, var(--bg-base) 92%, transparent) 72%)`,
          }}
        />
      )}
      {isLiveCanvasBg && (
        <KaraokeCanvasBackground
          style={bgStyle}
          accentHex={karaoke.adaptiveColor ? (adaptivePalette.vibrant || eraAccent) : karaoke.activeTextColor}
          secondaryHex={karaoke.adaptiveColor ? (adaptivePalette.dominant || karaoke.gradientEndColor) : karaoke.gradientEndColor}
          intensity={Math.max(0.35, coverGlowAlpha + 0.35)}
        />
      )}
      {/* Unclipped full-bleed ambient artwork aura anchored behind the left cover panel */}
      {bgStyle !== 'solid-obsidian' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-700"
          style={{
            opacity: track ? Math.min(0.85, coverGlowAlpha * 0.85) : 0.24,
            background: `radial-gradient(ellipse 46% 52% at 20% 38%, color-mix(in srgb, ${eraAccent} 34%, transparent) 0%, color-mix(in srgb, var(--karaoke-accent) 20%, transparent) 24%, color-mix(in srgb, ${eraAccent} 9%, transparent) 46%, color-mix(in srgb, var(--karaoke-accent) 3%, transparent) 66%, transparent 86%)`,
          }}
        />
      )}
      {/* Multi-stop eased scrim tied to active theme base color */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            bgStyle === 'solid-obsidian'
              ? `color-mix(in srgb, var(--bg-base) ${Math.round(Math.max(0.92, karaoke.bgDimOpacity) * 100)}%, transparent)`
              : `radial-gradient(ellipse 92% 90% at 22% 38%, color-mix(in srgb, var(--karaoke-glow) 22%, transparent) 0%, color-mix(in srgb, var(--bg-base) ${Math.round(Math.min(0.54, karaoke.bgDimOpacity * 0.72) * 100)}%, transparent) 34%, color-mix(in srgb, var(--bg-base) ${Math.round(Math.min(0.76, karaoke.bgDimOpacity) * 100)}%, transparent) 66%, color-mix(in srgb, var(--bg-base) ${Math.round(Math.min(0.9, karaoke.bgDimOpacity + 0.14) * 100)}%, transparent) 100%)`,
        }}
      />
      {/* Anti-banding micro-grain dither layer */}
      <div className="vault-dither-overlay pointer-events-none absolute inset-0" />

      {/* Unified Top Control Strip */}
      <div className="relative z-20 flex items-center justify-between px-6 md:px-8 py-3.5 border-b border-white/[0.06] bg-black/15 backdrop-blur-xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/85 whitespace-nowrap">
            Fullscreen Karaoke
          </span>
          <span className="hidden sm:inline text-white/25">·</span>
          <span
            className={`hidden sm:inline text-[11px] font-semibold truncate ${
              syncDisplay.headerLabel === 'AI Word-Sync'
                ? 'text-emerald-300'
                : 'text-white/65'
            }`}
            title={syncDisplay.tooltip}
          >
            {syncDisplay.headerLabel}
          </span>
          {syncDisplay.headerDetail && (
            <span
              className="hidden xl:inline text-[10.5px] font-mono text-white/45 truncate"
              title={syncDisplay.tooltip}
            >
              ({syncDisplay.headerDetail})
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {track && currentLyrics?.synced && (
            <div className="relative flex items-center gap-1.5">
              <div className="flex items-center rounded-xl bg-white/[0.06] border border-white/10 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setAiInstallPopoverOpen(false);
                    void switchTrackSyncMode(track.id, 'standard');
                  }}
                  className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold transition cursor-pointer ${
                    effectiveSyncMode === 'standard'
                      ? 'bg-white text-black'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  LRC
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setTimingOpen(false);
                    setCustomizeOpen(false);
                    const snapMs = Math.max(0, Math.round(karaokeClock.getLastSmoothTimeSec() * 1000));
                    const res = await switchTrackSyncMode(track.id, 'ai', {
                      lrcHash: baseLrcHash,
                      hasSyncedLyrics: Boolean(currentLyrics?.synced),
                      priorityMs: snapMs,
                      force: aiTrackState?.status === 'error',
                    });
                    if (res && res.notInstalled) {
                      setAiInstallPopoverOpen(true);
                    } else {
                      setAiInstallPopoverOpen(false);
                    }
                  }}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-semibold transition cursor-pointer ${
                    effectiveSyncMode === 'ai'
                      ? 'bg-violet-400 text-black'
                      : 'text-white/65 hover:text-white'
                  }`}
                  title={`Switch to local offline ${activeDisplayedEngine === 'whisper_v3_hybrid' ? 'Whisper v3 Hybrid' : 'MMS-300M'} AI Word-Sync`}
                >
                  <Wand2 size={10} />
                  <span>AI Word</span>
                </button>
              </div>

              {/* Explicit Live AI Status Indicator Pill */}
              <div
                className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[10.5px] font-semibold whitespace-nowrap ${
                  syncDisplay.pillTone === 'active'
                    ? syncDisplay.sourceTone === 'mix'
                      ? 'bg-sky-500/15 border-sky-400/35 text-sky-200'
                      : syncDisplay.sourceTone === 'unknown'
                        ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                        : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : syncDisplay.pillTone === 'working'
                      ? 'bg-violet-500/15 border-violet-400/35 text-violet-200'
                      : syncDisplay.pillTone === 'queued'
                        ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                        : syncDisplay.pillTone === 'fallback'
                          ? 'bg-rose-500/15 border-rose-400/30 text-rose-200'
                          : 'bg-white/[0.05] border-white/10 text-white/55'
                }`}
                title={syncDisplay.tooltip}
              >
                {syncDisplay.isSpinning ? (
                  <Loader2 size={11} className="animate-spin shrink-0" />
                ) : syncDisplay.pillTone === 'active' ? (
                  <Check size={11} className="shrink-0" />
                ) : syncDisplay.pillTone === 'queued' ? (
                  <PauseCircle size={11} className="shrink-0" />
                ) : syncDisplay.pillTone === 'fallback' ? (
                  <AlertTriangle size={11} className="shrink-0" />
                ) : null}
                <span>{syncDisplay.pillLabel}</span>
                {syncDisplay.showRetry && (
                  <button
                    type="button"
                    onClick={() => {
                      const snapMs = Math.max(0, Math.round(karaokeClock.getLastSmoothTimeSec() * 1000));
                      void ensureTrackAligned(track.id, {
                        lrcHash: baseLrcHash,
                        hasSyncedLyrics: Boolean(currentLyrics?.synced),
                        priorityMs: snapMs,
                        force: true,
                      });
                    }}
                    className="ml-1 px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 text-[9.5px] font-bold text-white transition cursor-pointer"
                    title="Retry AI Word-Sync alignment for this track"
                  >
                    Retry
                  </button>
                )}
              </div>

              {hasBothEngines && (() => {
                const effectivePillEngine =
                  syncDisplay.engineBadge === 'HYB'
                    ? 'whisper_v3_hybrid'
                    : syncDisplay.engineBadge === 'MMS'
                      ? 'mms_300m'
                      : activeDisplayedEngine;
                return (
                <div className="hidden lg:inline-flex items-center shrink-0 gap-1">
                  <div
                    className="inline-flex items-center p-0.5 rounded-lg bg-white/[0.06] border border-white/10"
                    role="group"
                    aria-label="Switch AI alignment engine"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveEngineForTrack(track.id, 'mms_300m')}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold transition cursor-pointer whitespace-nowrap ${
                        effectivePillEngine === 'mms_300m'
                          ? 'bg-white text-black'
                          : 'text-white/60 hover:text-white'
                      }`}
                      title="Display MMS-300M alignment in-memory (no re-run)"
                    >
                      MMS
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveEngineForTrack(track.id, 'whisper_v3_hybrid')}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold transition cursor-pointer whitespace-nowrap ${
                        effectivePillEngine === 'whisper_v3_hybrid'
                          ? 'bg-violet-400 text-black'
                          : 'text-white/60 hover:text-white'
                      }`}
                      title="Display Whisper v3 Hybrid alignment in-memory (no re-run)"
                    >
                      HYB
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCompareModal(track.id)}
                    className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[9.5px] font-semibold text-white/85 transition cursor-pointer whitespace-nowrap"
                    title="Open side-by-side MMS-300M vs Whisper v3 Hybrid comparison"
                  >
                    Compare
                  </button>
                </div>
                );
              })()}

              {aiInstallPopoverOpen && !lyricSyncEnv?.ready && (
                <div className="vault-popover absolute right-0 top-10 w-72 p-3.5 z-30 space-y-2.5 animate-pop-in">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">AI Word-Sync Not Installed</span>
                    <button
                      type="button"
                      onClick={() => setAiInstallPopoverOpen(false)}
                      className="text-white/50 hover:text-white"
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <p className="text-[11px] text-white/60 leading-relaxed">
                    Install the optional offline MMS-300M CTC forced aligner (~1.26 GB) in its own sibling Python venv.
                  </p>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAiInstallPopoverOpen(false);
                        setKaraokeOpen(false);
                        setActiveView('settings');
                        setSettingsTab('ai-word-sync');
                        void installWordSyncEngine({ backend: 'auto' });
                      }}
                      className="w-full py-1.5 rounded-lg text-xs font-bold transition"
                      style={{ background: 'var(--accent)', color: '#0a0b0f' }}
                    >
                      Install &amp; Download Model
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAiInstallPopoverOpen(false);
                        setKaraokeOpen(false);
                        setActiveView('settings');
                        setSettingsTab('ai-word-sync');
                      }}
                      className="w-full py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white/85 transition"
                    >
                      Open Settings → AI Word-Sync
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {track && canUpgradeDryVocals && lyricSyncEnv?.ready && (
            <button
              type="button"
              onClick={() =>
                void alignTrack(track.id, {
                  force: true,
                  preferRawVocals: true,
                  priorityMs: Math.max(0, Math.round(karaokeClock.getLastSmoothTimeSec() * 1000)),
                })
              }
              className="hidden md:flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-[10.5px] font-semibold text-emerald-200 transition whitespace-nowrap"
              title="Atomically upgrade cached alignment to use ready Raw Vocals stem (keeps existing cache intact on failure/cancel)"
            >
              <Sparkles size={11} />
              <span>Upgrade to Raw Vocals</span>
            </button>
          )}

          <VocalIsolatorControl compact popoverAlign="right" popoverPlacement="down" />
          <SlowedReverbControl compact popoverAlign="right" popoverPlacement="down" />

          {/* Per-Song Persistent Timing Offset Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                setTimingOpen((v) => {
                  if (!v) setCustomizeOpen(false);
                  return !v;
                })
              }
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-xs text-white transition"
              title="Per-Song Sync Offset (Hotkeys: [ and ])"
            >
              <Clock size={13} />
              <span className="font-mono text-[11px] tabular-nums">
                {formatSyncOffsetLabel(trackSyncOffsetMs)}
              </span>
            </button>
            {timingOpen && (
              <div className="vault-popover absolute right-0 top-10 w-80 p-4 z-30 space-y-3 animate-pop-in">
                <div className="flex items-center justify-between text-xs text-white/85">
                  <span className="font-semibold">Per-Song Sync Offset</span>
                  <button
                    type="button"
                    onClick={() => nudgeTrackSync(0)}
                    className="text-[10.5px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    Reset (0ms)
                  </button>
                </div>
                <p className="text-[10.5px] text-white/50">
                  Range ±60s saved per song. Hotkeys: <code className="text-white/80">[</code> / <code className="text-white/80">]</code> (±50ms) or <code className="text-white/80">Shift</code> (±500ms).
                </p>

                {/* Coarse nudges (±5s / ±1s) */}
                <div className="space-y-1.5">
                  <div className="grid grid-cols-5 gap-1">
                    {[
                      { val: -5000, label: '-5s' },
                      { val: -1000, label: '-1s' },
                      { val: 0, label: '0ms' },
                      { val: 1000, label: '+1s' },
                      { val: 5000, label: '+5s' },
                    ].map(({ val, label }) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => nudgeTrackSync(val === 0 ? 0 : trackSyncOffsetMs + val)}
                        className={`py-1.5 rounded-lg text-[10px] font-mono font-semibold border transition ${
                          val === 0
                            ? 'bg-white/[0.12] border-white/20 text-white'
                            : 'bg-white/[0.05] hover:bg-white/[0.14] border-white/[0.08] text-white/85'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* Fine nudges (±250ms / ±50ms) */}
                  <div className="grid grid-cols-4 gap-1">
                    {[-250, -50, 50, 250].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => nudgeTrackSync(trackSyncOffsetMs + val)}
                        className="py-1.5 rounded-lg text-[10px] font-mono font-semibold border bg-white/[0.04] hover:bg-white/[0.12] border-white/[0.07] text-white/80 transition"
                      >
                        {val > 0 ? `+${val}ms` : `${val}ms`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Wide slider (-60s to +60s) */}
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => nudgeTrackSync(trackSyncOffsetMs - 100)}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white shrink-0"
                    title="-100ms"
                  >
                    <Minus size={12} />
                  </button>
                  <input
                    type="range"
                    min={-60000}
                    max={60000}
                    step={50}
                    value={trackSyncOffsetMs}
                    onChange={(e) => nudgeTrackSync(parseInt(e.target.value, 10))}
                    className="vault-slider flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => nudgeTrackSync(trackSyncOffsetMs + 100)}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white shrink-0"
                    title="+100ms"
                  >
                    <Plus size={12} />
                  </button>
                </div>

                {/* Exact millisecond input */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.08]">
                  <span className="text-[10.5px] text-white/60">Exact offset (ms)</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={-60000}
                      max={60000}
                      step={50}
                      value={trackSyncOffsetMs}
                      onChange={(e) => {
                        const parsed = parseInt(e.target.value, 10);
                        if (Number.isFinite(parsed)) nudgeTrackSync(parsed);
                      }}
                      className="w-24 px-2 py-1 rounded-lg bg-white/[0.07] border border-white/15 text-right text-xs font-mono text-white tabular-nums focus:outline-none focus:border-[var(--accent)]"
                    />
                    <span className="text-[10.5px] font-mono text-white/45">ms</span>
                  </div>
                </div>

                {/* Wave 4 AI Word-Sync Lead & Force Re-Sync */}
                <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-white/70 font-medium">AI Word Lead</span>
                    <span className="font-mono text-white tabular-nums">
                      {lyricSyncSettings.wordLeadMs > 0
                        ? `+${lyricSyncSettings.wordLeadMs}`
                        : lyricSyncSettings.wordLeadMs}ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-500}
                    max={500}
                    step={10}
                    value={lyricSyncSettings.wordLeadMs}
                    onChange={(e) =>
                      void updateLyricSyncSettings({ wordLeadMs: parseInt(e.target.value, 10) })
                    }
                    className="vault-slider w-full"
                  />
                  {track && lyricSyncEnv?.ready && currentLyrics?.synced && (
                    <button
                      type="button"
                      onClick={() => {
                        void switchTrackSyncMode(track.id, 'ai', {
                          force: true,
                          priorityMs: Math.max(0, Math.round(karaokeClock.getLastSmoothTimeSec() * 1000)),
                          lrcHash: baseLrcHash || undefined,
                        });
                      }}
                      className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/30 text-[11px] font-semibold text-violet-200 transition"
                    >
                      <RefreshCw size={11} />
                      Force Re-Sync AI Words
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <span className="hidden sm:inline-block h-4 w-px bg-white/10" aria-hidden="true" />

          <button
            type="button"
            onClick={() =>
              setCustomizeOpen((v) => {
                if (!v) {
                  setTimingOpen(false);
                  setToolsMenuOpen(false);
                }
                return !v;
              })
            }
            className={`h-8 flex items-center gap-1.5 px-3 rounded-xl text-xs font-semibold border transition whitespace-nowrap ${
              customizeOpen
                ? 'bg-white text-black border-white'
                : 'bg-white/[0.08] border-white/10 text-white hover:bg-white/[0.14]'
            }`}
          >
            <SlidersHorizontal size={13} />
            <span>Style</span>
          </button>

          <div className="relative" ref={toolsMenuRef}>
            <button
              type="button"
              onClick={() => {
                setTimingOpen(false);
                setToolsMenuOpen((v) => !v);
              }}
              aria-expanded={toolsMenuOpen}
              className={`h-8 flex items-center gap-1 px-2.5 rounded-xl border text-xs font-semibold transition whitespace-nowrap ${
                toolsMenuOpen || retimeOpen
                  ? 'bg-white text-black border-white'
                  : 'bg-white/[0.07] hover:bg-white/[0.13] border-white/10 text-white'
              }`}
              title={toolsMenuOpen ? undefined : 'More Karaoke Tools (Edit / Retime, Quote Card, Compare)'}
            >
              <span>Tools</span>
              <span aria-hidden="true" className="text-[10px] opacity-75">▾</span>
            </button>

            {toolsMenuOpen && (
              <div className="vault-popover absolute right-0 top-10 w-52 p-1.5 z-40 space-y-1 animate-pop-in">
                {track && (
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      setRetimeOpen((v) => !v);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-white/90 hover:bg-white/[0.08] transition"
                  >
                    <span className="flex items-center gap-2">
                      <PencilLine size={13} />
                      <span>Edit / Retime</span>
                    </span>
                    {retimeOpen && <span className="text-[10px] text-emerald-300 font-semibold">ON</span>}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setLyricCardModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-white/90 hover:bg-white/[0.08] transition"
                >
                  <ImagePlus size={13} />
                  <span>Lyric Quote Card</span>
                </button>
                {track && hasBothEngines && (
                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      openCompareModal(track.id);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-white/90 hover:bg-white/[0.08] transition"
                  >
                    <RefreshCw size={13} />
                    <span>Compare MMS vs HYB</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setTimingOpen((v) => !v);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-white/90 hover:bg-white/[0.08] transition"
                >
                  <span className="flex items-center gap-2">
                    <Clock size={13} />
                    <span>Timing Offset</span>
                  </span>
                  <span className="text-[10px] font-mono tabular-nums text-white/60">
                    {trackSyncOffsetMs >= 0 ? `+${trackSyncOffsetMs}ms` : `${trackSyncOffsetMs}ms`}
                  </span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setKaraokeOpen(false)}
            className="h-8 w-8 inline-flex items-center justify-center rounded-xl bg-white/[0.09] hover:bg-white/[0.18] text-white transition"
            title="Exit Fullscreen Karaoke (ESC / F / L)"
            aria-label="Exit Fullscreen Karaoke"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main Full-Bleed Flex Layout: Centered Workspace + Flush Right-Docked Style Drawer */}
      <div className="relative z-10 flex-1 min-h-0 flex w-full overflow-hidden">
        <div className="flex-1 min-w-0 flex justify-center overflow-hidden">
        <div className="w-full max-w-[1440px] flex min-h-0 overflow-hidden">
        {/* LEFT COLUMN: Centered Framed Cover w/ Back-Glow Halo + Metadata */}
        <aside
          className={`hidden lg:flex shrink-0 flex-col justify-between p-7 xl:p-8 pb-6 overflow-y-auto no-scrollbar transition-[width] duration-200 ${
            customizeOpen ? 'w-[316px] xl:w-[376px]' : 'w-[360px] xl:w-[410px]'
          }`}
        >
          <div className="space-y-5 flex flex-col">
            <div className={`relative mx-auto w-full ${fsCoverMaxClass}`}>
              <div
                ref={artworkRef}
                className="relative aspect-square w-full overflow-hidden bg-white/[0.05] border border-white/[0.12] flex items-center justify-center"
                style={{
                  borderRadius: 'calc(var(--cover-radius, 14px) + 6px)',
                  boxShadow: track
                    ? `0 24px 56px -18px rgba(0,0,0,0.82), 0 0 36px -18px color-mix(in srgb, ${eraAccent} ${Math.round(coverGlowAlpha * 80)}%, transparent)`
                    : '0 22px 48px -18px rgba(0,0,0,0.75)',
                  // Same NPC-brawl fix as the active lyric line:
                  // While `heartbeat` drives `artworkRef.style.transform` straight from
                  // bass energy every frame, strip `transform` out of the CSS transition
                  // or CSS and JS will arm-wrestle each other into stuttery oblivion.
                  // Other motion curves can keep their comfy 90ms linear slide.
                  transition:
                    karaoke.motionCurve === 'heartbeat'
                      ? 'box-shadow 500ms ease'
                      : 'transform 90ms linear, box-shadow 500ms ease',
                  willChange: 'transform',
                }}
              >
                {crossfadeCover.previous && (
                  <img
                    src={crossfadeCover.previous}
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-[650ms] ease-out"
                    style={{ opacity: crossfadeCover.fading ? 1 : 0 }}
                  />
                )}
                <div
                  className="relative h-full w-full transition-opacity duration-[650ms] ease-out"
                  style={{ opacity: crossfadeCover.previous && crossfadeCover.fading ? 0 : 1 }}
                >
                  <TrackCover track={track} iconSize={64} loading="eager" />
                </div>
              </div>
            </div>

            <div>
              <h1 className="text-2xl font-extrabold text-white tracking-tight leading-tight">
                {track?.title ?? 'No track playing'}
              </h1>
              <p className="text-sm text-white/65 mt-1">
                {track?.artist ?? 'Select a local track to begin'}
                {track?.projectName || track?.album ? ` • ${track?.projectName || track?.album}` : ''}
              </p>

              <div className="flex flex-wrap items-center gap-1.5 mt-3.5">
                {statusLabel && statusValue && (
                  <button
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'status',
                        label: `Status: ${statusLabel}`,
                        value: statusValue,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="px-2 py-0.5 rounded-md bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/30 text-[10px] font-semibold text-purple-200 transition cursor-pointer"
                    title="Filter Tracker by status"
                  >
                    {statusLabel}
                  </button>
                )}
                {eraCode && (
                  <button
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'era',
                        label: `Era: ${eraName || eraCode}`,
                        value: eraCode,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="px-2 py-0.5 rounded-md text-[10px] font-bold transition hover:brightness-125 cursor-pointer"
                    style={{
                      background: `${eraAccent}28`,
                      color: eraAccent,
                      border: `1px solid ${eraAccent}44`,
                    }}
                    title="Filter Tracker by era"
                  >
                    {eraCode}
                  </button>
                )}
                {track?.bpm && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/18 border border-amber-400/30 text-[10px] font-mono text-amber-200">
                    {track.bpm} BPM
                  </span>
                )}
              </div>
            </div>

            {/* 1. Minimalist Live Audio Spectrum Visualizer */}
            <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] space-y-2">
              <div className="flex items-center justify-between text-[9.5px] font-mono uppercase tracking-[0.14em] text-white/55">
                <span>Live Spectrum</span>
                <span className={track && isPlaying ? 'text-emerald-300/90' : 'text-white/40'}>
                  {track && isPlaying ? 'Active' : 'Idle'}
                </span>
              </div>
              <MiniSpectrumVisualizer bars={28} height={36} active={Boolean(track && isPlaying)} />
            </div>

            {/* 2. Quick Metadata & Specs Card */}
            {track && (
              <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/45">Era</span>
                  <button
                    type="button"
                    disabled={!eraCode}
                    onClick={() =>
                      eraCode &&
                      openTrackerWithFilter({
                        kind: 'era',
                        label: `Era: ${eraName || eraCode}`,
                        value: eraCode,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="font-semibold text-white hover:text-[var(--karaoke-accent)] truncate transition disabled:cursor-default"
                  >
                    {eraName || eraCode || 'Untagged'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/45">Recorded</span>
                  <button
                    type="button"
                    disabled={!recordedDate}
                    onClick={() =>
                      recordedDate &&
                      openTrackerWithFilter({
                        kind: 'recordedDate',
                        label: `Recorded: ${recordedDate}`,
                        value: recordedIso || recordedDate,
                        dateText: recordedDate,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="font-medium text-white/90 hover:text-[var(--karaoke-accent)] truncate transition disabled:cursor-default"
                  >
                    {recordedDate || 'Unknown'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/45">Producers</span>
                  <span className="text-white/90 truncate text-right">
                    {producers.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          openTrackerWithFilter({
                            kind: 'producer',
                            label: `Producer: ${producers[0]!.name}`,
                            value: producers[0]!.name,
                            slug: producers[0]!.slug,
                            sortMode: 'oldest-recorded',
                          })
                        }
                        className="hover:text-[var(--karaoke-accent)] transition"
                      >
                        {producers.slice(0, 2).map((p) => p.name).join(', ')}
                      </button>
                    ) : (
                      '—'
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06] text-[10.5px]">
                  <span className="text-white/45 uppercase tracking-wider text-[10px]">Plays</span>
                  <span className="font-mono tabular-nums font-semibold" style={{ color: 'var(--karaoke-accent)' }}>
                    {track.playCount} {track.playCount === 1 ? 'play' : 'plays'}
                  </span>
                </div>
              </div>
            )}

            {/* 3. Quick Action Pills (S+R lives exclusively in the top-right fullscreen toolbar) */}
            {track && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => toggleFavorite(track.id)}
                  aria-label={track.isFavorite ? 'Unlike track' : 'Like track'}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border text-[11px] font-semibold transition ${
                    track.isFavorite
                      ? 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                      : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-white/80'
                  }`}
                >
                  <Heart size={12.5} fill={track.isFavorite ? 'currentColor' : 'none'} />
                  <span>{track.isFavorite ? 'Liked' : 'Like'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCoverPicker(track.id)}
                  aria-label="Choose track cover art"
                  className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-semibold text-white/80 transition"
                >
                  <ImageIcon size={12.5} />
                  <span>Covers</span>
                </button>
              </div>
            )}
          </div>

          {/* Timestamped Note Composer */}
          {track && (
            <form onSubmit={handleAddNote} className="mt-4 space-y-2">
              <label className="text-[11px] font-medium text-white/55 block">
                <KaraokeNoteTimeLabel />
              </label>
              <div className="flex items-center gap-2 p-1.5 rounded-xl bg-white/[0.06] border border-white/10 focus-within:border-[var(--karaoke-accent)]">
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Drop a timestamped note..."
                  className="flex-1 bg-transparent px-2 text-xs text-white placeholder:text-white/40 outline-none"
                />
                <button
                  type="submit"
                  disabled={!noteInput.trim()}
                  className="p-2 rounded-lg disabled:opacity-35 transition"
                  style={{ background: 'var(--karaoke-accent)', color: '#090a0d' }}
                  title="Save Note"
                >
                  <Send size={13} />
                </button>
              </div>
            </form>
          )}
        </aside>

        {/* RIGHT COLUMN: Tabs + Highlight Mode Pills + Lyrics/UpNext/Notes/Credits */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div className="shrink-0 px-6 md:px-10 pt-3.5 pb-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.06] border border-white/10">
              {(
                [
                  ['up-next', 'Up Next'],
                  ['lyrics', 'Lyrics'],
                  ['notes', `Notes${totalNotesCount > 0 ? ` (${totalNotesCount})` : ''}`],
                  ['credits', 'Credits'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRightTab(id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                    rightTab === id ? 'bg-white text-black shadow' : 'text-white/70 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {rightTab === 'lyrics' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.05] border border-white/10">
                  {VISUAL_MODES.slice(0, 5).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => karaoke.updateConfig({ visualMode: m.id })}
                      className={`h-6 px-2.5 rounded-full text-[11px] font-semibold transition ${
                        karaoke.visualMode === m.id
                          ? 'text-black'
                          : 'text-white/65 hover:text-white'
                      }`}
                      style={
                        karaoke.visualMode === m.id ? { background: 'var(--karaoke-accent)' } : undefined
                      }
                    >
                      {m.label}
                    </button>
                  ))}
                  <select
                    aria-label="All 14 Visual Modes"
                    value={karaoke.visualMode}
                    onChange={(e) => karaoke.updateConfig({ visualMode: e.target.value as KaraokeVisualMode })}
                    className="h-6 pl-2 pr-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[10.5px] font-semibold text-white/85 outline-none focus-visible:ring-1 focus-visible:ring-[var(--karaoke-accent)] cursor-pointer"
                    title="Select from all 14 Visual Modes"
                  >
                    {KARAOKE_VISUAL_MODES.map((opt) => (
                      <option key={opt.value} value={opt.value} className="bg-[#0d1018] text-white">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <span className="hidden md:inline-block h-4 w-px bg-white/10" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() =>
                    karaoke.updateConfig({
                      textTransform: karaoke.textTransform === 'uppercase' ? 'none' : 'uppercase',
                    })
                  }
                  aria-pressed={karaoke.textTransform === 'uppercase'}
                  className={`h-7 px-2 rounded-lg border text-[10px] font-mono font-bold tracking-wider transition ${
                    karaoke.textTransform === 'uppercase'
                      ? 'bg-white/[0.16] border-white/25 text-white'
                      : 'bg-white/[0.05] hover:bg-white/[0.11] border-white/10 text-white/60 hover:text-white'
                  }`}
                  title="Toggle ALL CAPS lyrics"
                >
                  AA
                </button>

                {track && (
                  <div className="hidden md:flex items-center gap-1">
                    {!sessionLyricsDisabled && (
                      <button
                        type="button"
                        onClick={() => openLyricsSync(track.id)}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/[0.06] hover:bg-white/[0.13] text-white/80 hover:text-white transition"
                        title="Sync Lyrics (Auto or Search)"
                      >
                        <RefreshCw size={13.5} className={lyricsLoading ? 'animate-spin' : ''} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openLrcCreator(track.id)}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/[0.06] hover:bg-white/[0.13] text-white/80 hover:text-white transition"
                      title="Create or Edit .LRC from Text"
                    >
                      <Wand2 size={13.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleImportLrc()}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/[0.06] hover:bg-white/[0.13] text-white/80 hover:text-white transition"
                      title="Import local .LRC"
                    >
                      <Upload size={13.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportLrc()}
                      disabled={!currentLyrics || sessionLyricsDisabled}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/[0.06] hover:bg-white/[0.13] text-white/80 hover:text-white disabled:opacity-35 transition"
                      title="Export .LRC"
                    >
                      <Download size={13.5} />
                    </button>
                    {isSessionEdit && track.customSessionLyrics && (
                      <button
                        type="button"
                        onClick={handleDisableSessionLyrics}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/[0.06] hover:bg-rose-500/25 text-white/75 hover:text-rose-200 transition"
                        title="Disable custom karaoke lyrics for this session edit"
                      >
                        <EyeOff size={13.5} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* LYRICS TAB */}
          {rightTab === 'lyrics' && (
            <div
              ref={scrollContainerRef}
              onWheel={handleManualScroll}
              onTouchMove={handleManualScroll}
              className={`relative flex-1 overflow-x-hidden no-scrollbar ${
                isPlaying ? 'overflow-y-hidden' : 'overflow-y-auto'
              } px-8 md:px-14 lg:px-16 ${
                karaoke.visibleLinesMode === '3-line'
                  ? 'pt-[36vh] pb-[42vh]'
                  : karaoke.visibleLinesMode === '5-line'
                    ? 'pt-[26vh] pb-[36vh]'
                    : 'pt-[22vh] pb-[32vh]'
              }`}
              style={
                karaoke.scrollVignette
                  ? {
                      // TODO: Figure out why Chromium treats a two-stop alpha fade mask like
                      //       it's path-tracing Crysis at 8K on a potato battery.
                      // UPDATE: We tried killing it. Fullscreen looked cheap as hell without
                      //         that top/bottom vignette. It stays. Pray to the compositor.
                      maskImage:
                        karaoke.visibleLinesMode === '3-line'
                          ? 'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.08) 10%, black 26%, black 74%, rgba(0,0,0,0.08) 90%, transparent 100%)'
                          : 'linear-gradient(to bottom, transparent 0%, black 14%, black 80%, transparent 100%)',
                      WebkitMaskImage:
                        karaoke.visibleLinesMode === '3-line'
                          ? 'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.08) 10%, black 26%, black 74%, rgba(0,0,0,0.08) 90%, transparent 100%)'
                          : 'linear-gradient(to bottom, transparent 0%, black 14%, black 80%, transparent 100%)',
                    }
                  : undefined
              }
            >
              {lyricsLoading ? (
                <div className="flex flex-col items-center justify-center h-full text-white/60 gap-3">
                  <RefreshCw size={24} className="animate-spin" style={{ color: 'var(--karaoke-accent)' }} />
                  <span className="text-sm">Syncing lyrics...</span>
                </div>
              ) : sessionLyricsDisabled && track ? (
                <div className="flex flex-col items-center justify-center h-full text-center gap-4 max-w-md mx-auto">
                  <div className="w-12 h-12 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center justify-center text-white/70">
                    <EyeOff size={20} />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-xl font-semibold text-white">
                      Karaoke disabled for Studio Session edits
                    </p>
                    <p className="text-xs text-white/60 leading-relaxed">
                      Session edits contain extra takes and alternate arrangements that do not match standard lyrics. Import your own <span className="font-mono text-white/85">.lrc</span> file or paste plain lyrics to build one in-app.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleImportLrc()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold transition whitespace-nowrap"
                      style={{ background: 'var(--karaoke-accent)', color: '#090a0d' }}
                    >
                      <Upload size={14} />
                      <span>Import Local .LRC</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openLrcCreator(track.id)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/12 text-xs font-semibold text-white transition whitespace-nowrap"
                    >
                      <Wand2 size={14} />
                      <span>Create .LRC from Text</span>
                    </button>
                  </div>
                </div>
              ) : !currentLyrics || timeline.lines.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center gap-4">
                  <p className="text-xl font-semibold text-white/75">No lyrics loaded for this track</p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    {track && (
                      <button
                        type="button"
                        onClick={() => openLyricsSync(track.id)}
                        className="px-5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap"
                        style={{ background: 'var(--karaoke-accent)', color: '#090a0d' }}
                      >
                        Fetch from juicewrld.io
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleImportLrc()}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-white whitespace-nowrap"
                    >
                      <Upload size={13.5} />
                      <span>Import Local .LRC</span>
                    </button>
                    {track && (
                      <button
                        type="button"
                        onClick={() => openLrcCreator(track.id)}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-white whitespace-nowrap"
                      >
                        <Wand2 size={13.5} />
                        <span>Create .LRC from Text</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  ref={lyricsTrackRef}
                  className={`karaoke-lyrics-track mx-auto flex flex-col w-full ${alignClass}`}
                  style={{
                    maxWidth: `${karaoke.maxLineWidthPct}%`,
                    gap: `${
                      karaoke.visibleLinesMode === '3-line'
                        ? Math.max(karaoke.lineGapPx, 36)
                        : karaoke.lineGapPx
                    }px`,
                    fontFamily: karaoke.fontFamily,
                  }}
                >
                  {(() => {
                    const approxLineH = Math.max(
                      28,
                      karaoke.fontSizePx * karaoke.lineSpacing +
                        (karaoke.visibleLinesMode === '3-line'
                          ? Math.max(karaoke.lineGapPx, 36)
                          : karaoke.lineGapPx) +
                        16
                    );
                    // When the user grabs the wheel or scrollbar, suspend culling INSTANTLY.
                    // Turns out human beings dislike staring at blank void where lyrics
                    // should be. Nobel Prize in UX incoming any day now.
                    const cullWindow = computeKaraokeCullWindow({
                      lineCount: timeline.lines.length,
                      focusLineIndex: focus.lineIndex,
                      userScrolled,
                      containerH: viewportH || layoutMetricsRef.current.containerH,
                      approxLineH,
                    });
                    const hasIntroBreak =
                      karaoke.showInstrumentalDots !== false &&
                      timeline.breaks.some((b) => b.afterLineIndex === -1);
                    // Also cull instrumental break dots far outside the viewport so we
                    // don't leave three lonely glowing balls floating in deep space while
                    // every lyric around them is hidden.
                    const introBreakCulled = hasIntroBreak
                      ? isKaraokeBreakCulled(-1, 'intro', focus.breakId, userScrolled, cullWindow)
                      : false;

                    const clampedFontSize = `clamp(${Math.max(18, Math.round(karaoke.fontSizePx * 0.7))}px, ${
                      karaoke.visibleLinesMode === '3-line' ? '3.1vw' : '2.7vw'
                    }, ${karaoke.fontSizePx}px)`;
                    const padX = karaoke.activePaddingX ?? 18;
                    const badgePad =
                      karaoke.activeBadge !== 'none'
                        ? karaoke.activeBadge === 'glow-bar'
                          ? 16
                          : 28
                        : 0;
                    const linePadX = Math.max(karaoke.activeCardStyle !== 'none' ? padX : 6, badgePad);
                    const pastOp = karaoke.pastLineOpacity ?? 0.42;
                    const upcomingOp = karaoke.upcomingLineOpacity ?? 0.56;

                    return (
                      <>
                        {hasIntroBreak && (
                          <div
                            aria-hidden={introBreakCulled ? 'true' : undefined}
                            className={`w-full transition-all duration-200 ${
                              focus.breakId === 'intro' ? 'py-2' : 'h-0 overflow-hidden'
                            }`}
                            style={{
                              visibility: introBreakCulled ? 'hidden' : 'visible',
                              pointerEvents: introBreakCulled ? 'none' : undefined,
                            }}
                          >
                            <InstrumentalDots
                              ref={(el) => {
                                dotRefs.current.intro = el;
                              }}
                              align="center"
                            />
                          </div>
                        )}

                        {timeline.lines.map((line, idx) => {
                          const isActive = idx === focus.lineIndex && !focus.breakId;
                          const focusIdx = focus.lineIndex >= 0 ? focus.lineIndex : 0;
                          const isPast =
                            focus.lineIndex >= 0 &&
                            (idx < focusIdx || (idx === focusIdx && Boolean(focus.breakId)));
                          const distance = Math.abs(idx - focusIdx);
                          const isCulled = isKaraokeLineCulled(idx, cullWindow);
                          const isNear = !isCulled && distance <= 6;
                          const isBlurRange = !isCulled && distance <= 8;
                          const annotation = annotationsByLineIdx[idx] ?? null;
                          const prevSection = idx > 0 ? timeline.lines[idx - 1]?.section : null;
                          const showSection = Boolean(
                            karaoke.showSectionTags &&
                              line.section &&
                              line.section !== prevSection &&
                              (karaoke.visibleLinesMode !== '3-line' || userScrolled || distance <= 1)
                          );
                          const afterBreak =
                            karaoke.showInstrumentalDots !== false
                              ? timeline.breaks.find((b) => b.afterLineIndex === idx)
                              : undefined;
                          const afterBreakCulled = afterBreak
                            ? isKaraokeBreakCulled(
                                idx,
                                afterBreak.id,
                                focus.breakId,
                                userScrolled,
                                cullWindow
                              )
                            : false;

                          const extraTransitionBlur = getTransitionExtraBlurPx(karaoke.transitionEffect);
                          const blurPx =
                            !isActive &&
                            isBlurRange &&
                            (extraTransitionBlur > 0 || karaoke.inactiveBlurPx > 0)
                              ? Math.min(
                                  4.2,
                                  Math.max(
                                    karaoke.inactiveBlurPx * 0.55,
                                    distance *
                                      (karaoke.inactiveBlurPx * 0.3 + extraTransitionBlur)
                                  )
                                )
                              : 0;

                          const scaleVal = isCulled
                            ? 1
                            : isActive
                              ? karaoke.activeScale
                              : karaoke.transitionEffect === 'kinetic-zoom'
                                ? Math.max(0.84, 1 - distance * 0.045)
                                : karaoke.transitionEffect === 'spring-slide'
                                  ? Math.max(0.94, 1 - distance * 0.015)
                                  : 1;

                          const translateYOffset = isCulled
                            ? 0
                            : isActive
                              ? karaoke.highlightEffect === 'bold-lift'
                                ? -4
                                : 0
                              : karaoke.transitionEffect === 'spring-slide'
                                ? isPast
                                  ? -4
                                  : 5
                                : karaoke.transitionEffect === 'smooth-drift'
                                  ? isPast
                                    ? -7
                                    : 7
                                  : 0;

                          let baseOpacity: number;
                          if (isCulled) {
                            baseOpacity = 0;
                          } else if (isActive) {
                            baseOpacity = 1;
                          } else if (karaoke.visibleLinesMode === '3-line' && !userScrolled) {
                            baseOpacity = distance === 1 ? (isPast ? pastOp : upcomingOp) : 0;
                          } else if (karaoke.visibleLinesMode === '5-line' && !userScrolled) {
                            baseOpacity =
                              distance === 1
                                ? isPast
                                  ? pastOp
                                  : upcomingOp
                                : distance === 2
                                  ? isPast
                                    ? pastOp * 0.62
                                    : upcomingOp * 0.68
                                  : 0;
                          } else if (karaoke.visibleLinesMode === '7-line' && !userScrolled) {
                            baseOpacity =
                              distance === 1
                                ? isPast
                                  ? pastOp
                                  : upcomingOp
                                : distance === 2
                                  ? isPast
                                    ? pastOp * 0.72
                                    : upcomingOp * 0.76
                                  : distance === 3
                                    ? isPast
                                      ? pastOp * 0.48
                                      : upcomingOp * 0.52
                                    : 0;
                          } else {
                            const tierOp = isPast ? pastOp : upcomingOp;
                            baseOpacity = Math.max(0.16, tierOp - Math.max(0, distance - 1) * 0.05);
                          }

                          return (
                            <React.Fragment key={line.index}>
                              <KaraokeLineRow
                                line={line}
                                idx={idx}
                                isActive={isActive}
                                isNear={isNear}
                                isBlurRange={isBlurRange}
                                isCulled={isCulled}
                                baseOpacity={baseOpacity}
                                blurPx={blurPx}
                                scaleVal={scaleVal}
                                translateYOffset={translateYOffset}
                                showSection={showSection}
                                annotation={annotation}
                                geniusData={geniusData}
                                align={align}
                                justifyContent={justifyContent}
                                transformOrigin={transformOrigin}
                                linePadX={linePadX}
                                clampedFontSize={clampedFontSize}
                                transitionDurationMs={transitionDurationMs}
                                motionEasing={motionEasing}
                                karaoke={karaoke}
                                activeColor={activeColor}
                                wordColor={wordColor}
                                endStop={endStop}
                                pillFill={pillFill}
                                inactiveColor={inactiveColor}
                                onSeek={seek}
                                onOpenGenius={openGeniusDrawer}
                                registerLineEl={registerLineEl}
                              />

                              {afterBreak && (
                                <div
                                  aria-hidden={afterBreakCulled ? 'true' : undefined}
                                  className={`w-full transition-[padding,height] duration-200 ${
                                    focus.breakId === afterBreak.id ? 'py-2' : 'h-0 overflow-hidden'
                                  }`}
                                  style={{
                                    visibility: afterBreakCulled ? 'hidden' : 'visible',
                                    pointerEvents: afterBreakCulled ? 'none' : undefined,
                                  }}
                                >
                                  <InstrumentalDots
                                    ref={(el) => {
                                      dotRefs.current[afterBreak.id] = el;
                                    }}
                                    align={align}
                                  />
                                </div>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </>
                    );
                  })()}
                </div>
              )}

              {!isPlaying && userScrolled && timeline.lines.length > 0 && (
                <button
                  type="button"
                  onClick={handleRecenter}
                  className="fixed bottom-28 right-8 flex items-center gap-2 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-xl border border-white/20 text-xs font-semibold text-white shadow-xl transition z-30"
                >
                  <ArrowDown size={14} />
                  <span>Back to Current Line</span>
                </button>
              )}
            </div>
          )}

          {/* UP NEXT TAB (Interactive Drag-and-Drop Queue + Batch AI Word-Sync) */}
          {rightTab === 'up-next' && (
            <div className="flex-1 overflow-y-auto no-scrollbar w-full px-6 md:px-10 py-6 pb-28 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-white/55">
                  Up Next ({upNextItems.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  {lyricSyncEnv?.ready && (track || upNextItems.length > 0) && (
                    batchState.active ? (
                      <button
                        type="button"
                        onClick={() => {
                          void cancelBatchAlignment();
                          pushToast('Batch Queue Cancelled', 'Stopped remaining AI alignments.', 'info');
                        }}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 transition cursor-pointer"
                      >
                        <Square size={10} />
                        <span>Cancel Queue ({batchState.completed}/{batchState.total})</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          const targetIds = [
                            ...(track ? [track.id] : []),
                            ...upNextItems.map((i) => i.track.id),
                          ];
                          const res = await enqueueBatchAlignment(targetIds, {
                            label: `Up Next Queue (${targetIds.length})`,
                          });
                          if (res.ok) {
                            pushToast(
                              'Batch AI Word-Sync Started',
                              `Queued ${res.enqueued} track${res.enqueued === 1 ? '' : 's'} (cached tracks skipped).`,
                              'success'
                            );
                          } else {
                            pushToast('Batch Alignment', res.error || 'Could not start queue.', 'error');
                          }
                        }}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-violet-200 transition cursor-pointer"
                        title="Pre-align current track & Up Next queue on warm local AI worker"
                      >
                        <Wand2 size={11} />
                        <span>Align Queue</span>
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const on = toggleAutoQueueRefill();
                      pushToast(
                        on ? 'Smart Auto-Refill Enabled' : 'Smart Auto-Refill Disabled',
                        on ? 'Matching tracks will auto-append near end of queue.' : undefined,
                        'info'
                      );
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition border ${
                      autoQueueRefill
                        ? 'bg-white/[0.10] border-white/20 text-white'
                        : 'bg-white/[0.03] border-white/[0.08] text-white/50 hover:text-white'
                    }`}
                  >
                    <InfinityIcon size={12} style={{ color: autoQueueRefill ? 'var(--karaoke-accent)' : undefined }} />
                    <span>Auto-Refill</span>
                  </button>
                  {upNextItems.length > 0 && (
                    <span className="text-[11px] font-mono text-white/40 tabular-nums">
                      {formatDuration(upNextItems.reduce((acc, item) => acc + (item.track.duration || 0), 0))} remaining
                    </span>
                  )}
                </div>
              </div>

              {(batchState.active || batchState.total > 0) && (
                <div className="mb-3 rounded-xl bg-white/[0.05] border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 min-w-0">
                      {batchState.pausedForGpu ? (
                        <PauseCircle size={13} className="text-amber-300 shrink-0" />
                      ) : batchState.active ? (
                        <Loader2 size={13} className="animate-spin text-violet-300 shrink-0" />
                      ) : (
                        <Check size={13} className="text-emerald-300 shrink-0" />
                      )}
                      <span className="font-semibold text-white/90 truncate">
                        {batchState.pausedForGpu
                          ? `Paused (Waiting for ${formatGpuOwnerLabel(batchState.gpuOwner)})`
                          : batchState.active && batchState.currentTrackTitle
                            ? `Aligning: ${batchState.currentTrackTitle}`
                            : `Batch finished (${batchState.completed}/${batchState.total})`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-[10.5px]">
                      <span className="text-white/80">
                        {batchState.completed}/{batchState.total}
                      </span>
                      {batchState.skippedCached > 0 && (
                        <span className="text-emerald-300">{batchState.skippedCached} cached</span>
                      )}
                      {!batchState.active && (
                        <button
                          type="button"
                          onClick={() => void clearCompletedBatch()}
                          className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white/75 text-[10px]"
                        >
                          Dismiss
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${
                          batchState.total > 0
                            ? Math.max(
                                batchState.active ? 4 : 0,
                                Math.min(100, Math.round((batchState.completed / batchState.total) * 100))
                              )
                            : 0
                        }%`,
                        background: batchState.pausedForGpu ? '#f59e0b' : '#a78bfa',
                      }}
                    />
                  </div>
                </div>
              )}
              {upNextItems.length === 0 ? (
                <p className="text-sm text-white/50 py-10">No upcoming tracks queued.</p>
              ) : (
                upNextItems.map((entry) => {
                  const { track: t, origin, queueIdx, forwardIdx, position } = entry;
                  const isQueued = origin === 'queued' && queueIdx >= 0;
                  const isFirstNext = position === 1;
                  const isBefore = isQueued && upNextDropTarget?.idx === queueIdx && upNextDropTarget.pos === 'before';
                  const isAfter = isQueued && upNextDropTarget?.idx === queueIdx && upNextDropTarget.pos === 'after';
                  const isDragging = isQueued && upNextDragIdx === queueIdx;
                  const originLabel =
                    isFirstNext && origin === 'resume'
                      ? 'Next · Resume'
                      : isFirstNext && origin === 'repeat'
                        ? 'Next · Repeat Loop'
                        : isFirstNext
                          ? 'Playing Next'
                          : origin === 'resume'
                            ? 'Resume'
                            : origin === 'repeat'
                              ? 'Repeat Loop'
                              : null;
                  const handlePlay = () => {
                    if (origin === 'resume' && forwardIdx !== undefined) {
                      void playForwardAtIndex(forwardIdx);
                    } else if (queueIdx >= 0) {
                      void playQueueAtIndex(queueIdx);
                    }
                  };
                  return (
                    <div
                      key={`${origin}-${t.id}-${queueIdx}-${forwardIdx ?? position}`}
                      draggable={isQueued}
                      onDragStart={() => {
                        if (isQueued) setUpNextDragIdx(queueIdx);
                      }}
                      onDragOver={(e) => {
                        if (!isQueued) return;
                        e.preventDefault();
                        if (upNextDragIdx === null || upNextDragIdx === queueIdx) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const pos: 'before' | 'after' =
                          e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        setUpNextDropTarget({ idx: queueIdx, pos });
                      }}
                      onDragLeave={() => {
                        if (upNextDropTarget?.idx === queueIdx) setUpNextDropTarget(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (isQueued && upNextDragIdx !== null && upNextDragIdx !== queueIdx) {
                          const targetPos = upNextDropTarget?.pos ?? 'before';
                          let dest = targetPos === 'after' ? queueIdx + 1 : queueIdx;
                          if (upNextDragIdx < dest) dest -= 1;
                          moveQueueItem(upNextDragIdx, Math.max(queueIndex + 1, dest));
                        }
                        setUpNextDragIdx(null);
                        setUpNextDropTarget(null);
                      }}
                      onDragEnd={() => {
                        setUpNextDragIdx(null);
                        setUpNextDropTarget(null);
                      }}
                      className={`group relative flex items-center gap-3 p-2.5 rounded-xl border transition ${
                        isFirstNext
                          ? 'bg-white/[0.08] hover:bg-white/[0.12] border-white/[0.14]'
                          : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.06]'
                      } ${isDragging ? 'opacity-40' : ''}`}
                    >
                      {isBefore && (
                        <div
                          className="pointer-events-none absolute -top-1 left-2 right-2 h-0.5 rounded-full"
                          style={{ background: 'var(--karaoke-accent)' }}
                        />
                      )}
                      {isAfter && (
                        <div
                          className="pointer-events-none absolute -bottom-1 left-2 right-2 h-0.5 rounded-full"
                          style={{ background: 'var(--karaoke-accent)' }}
                        />
                      )}
                      <GripVertical
                        size={14}
                        className={`shrink-0 ${
                          isQueued ? 'text-white/25 group-hover:text-white/60 cursor-grab' : 'text-white/10 cursor-not-allowed'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={handlePlay}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <div className="w-11 h-11 rounded-lg overflow-hidden bg-white/10 shrink-0">
                          <TrackCover track={t} iconSize={18} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[11px] font-mono tabular-nums text-white/35 shrink-0">
                              #{position}
                            </span>
                            <span className="text-sm font-semibold text-white truncate">{t.title}</span>
                          </div>
                          <div className="text-xs text-white/55 truncate">
                            {originLabel && (
                              <span
                                className="font-semibold mr-1.5"
                                style={{ color: isFirstNext ? 'var(--karaoke-accent)' : 'rgba(255,255,255,0.7)' }}
                              >
                                {originLabel} ·
                              </span>
                            )}
                            {t.artist}
                            {t.eraCode ? ` · ${t.eraCode}` : ''}
                          </div>
                        </div>
                      </button>
                      {isQueued && !isFirstNext && (
                        <VaultTooltip label="Move to Play Next">
                          <button
                            type="button"
                            onClick={() => moveToPlayNext(queueIdx)}
                            className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-white/55 hover:text-white hover:bg-white/10 transition"
                            aria-label="Move to Play Next"
                          >
                            <ListStart size={14} />
                          </button>
                        </VaultTooltip>
                      )}
                      <span className="text-xs font-mono text-white/45 tabular-nums shrink-0">
                        {formatDuration(t.duration)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* UNIFIED NOTES TAB (juicewrld.io Lore + Genius + Personal Timestamped Notes) */}
          {rightTab === 'notes' && (
            <div className="flex-1 overflow-y-auto no-scrollbar w-full px-6 md:px-10 py-6 pb-28 space-y-6">
              {/* 1. Official Session Notes & Lore (juicewrld.io) */}
              <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles size={15} style={{ color: 'var(--karaoke-accent)' }} />
                    <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-white/80">
                      Official Session Notes &amp; Lore (juicewrld.io)
                    </h2>
                  </div>
                  {loadingJw && <RefreshCw size={13} className="animate-spin text-white/45" />}
                </div>
                {officialNotes.length === 0 ? (
                  <p className="text-xs text-white/45">
                    {loadingJw ? 'Loading session lore from juicewrld.io...' : 'No official session notes recorded for this song yet.'}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {officialNotes.map((n, i) => (
                      <p key={i} className="text-sm text-white/85 leading-relaxed">
                        {n}
                      </p>
                    ))}
                  </div>
                )}
              </section>

              {/* 2. Genius Annotations & Background */}
              <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen size={15} className="text-[#ffff64]" />
                    <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-white/80">
                      Genius Annotations &amp; Background
                    </h2>
                  </div>
                  {geniusData && (
                    <button
                      type="button"
                      onClick={() => openGeniusDrawer(geniusData)}
                      className="text-[11px] font-semibold text-[#ffff64] hover:underline"
                    >
                      Open Drawer ({geniusData.annotations.length})
                    </button>
                  )}
                </div>

                {loadingGenius ? (
                  <p className="text-xs text-white/45 flex items-center gap-2">
                    <RefreshCw size={12} className="animate-spin" /> Fetching Genius insights...
                  </p>
                ) : geniusNeedsToken || !geniusToken ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-black/25 border border-dashed border-white/12">
                    <span className="text-xs text-white/60">
                      {geniusError || 'Add your Genius Client Access Token in Settings → Integrations.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setKaraokeOpen(false);
                        setSettingsTab('integrations');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#ffff64] text-black text-[11px] font-bold"
                    >
                      Configure Token
                    </button>
                  </div>
                ) : geniusData ? (
                  <div className="space-y-3">
                    {geniusData.description && (
                      <p className="text-xs text-white/75 leading-relaxed whitespace-pre-line line-clamp-6">
                        {geniusData.description}
                      </p>
                    )}
                    {geniusData.annotations.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {geniusData.annotations.slice(0, 6).map((ann) => (
                          <button
                            key={ann.id}
                            type="button"
                            onClick={() => openGeniusDrawer(geniusData, ann.id)}
                            className="p-3 rounded-xl bg-black/25 hover:bg-[#ffff64]/[0.1] border border-white/[0.07] hover:border-[#ffff64]/40 text-left transition"
                          >
                            <div className="text-[11px] font-semibold text-white line-clamp-2 italic">
                              “{ann.fragment}”
                            </div>
                            <div className="text-[10.5px] text-white/50 line-clamp-2 mt-1">{ann.body}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-white/45">{geniusError || 'No Genius breakdown found.'}</p>
                )}
              </section>

              {/* 3. Personal Timestamped Notes */}
              <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/[0.08] space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-white/80">
                  Personal Timestamped Notes ({personalNotes.length})
                </h2>
                {personalNotes.length === 0 ? (
                  <p className="text-xs text-white/45">
                    No personal notes pinned yet. Drop one using the input below the cover art.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {personalNotes.map((n) => (
                      <div
                        key={n.id}
                        className="flex items-start gap-3 p-3 rounded-xl bg-black/25 border border-white/[0.07]"
                      >
                        <button
                          type="button"
                          onClick={() => seek(n.timeSec)}
                          className="px-2 py-1 rounded-md font-mono text-[11px] font-bold shrink-0 hover:brightness-125 transition"
                          style={{ background: 'var(--karaoke-glow)', color: '#fff' }}
                          title="Jump to timestamp"
                        >
                          {formatDuration(n.timeSec)}
                        </button>
                        <p className="text-sm text-white/90 flex-1">{n.text}</p>
                        <button
                          type="button"
                          onClick={() => track && deleteTimestampNote(track.id, n.id)}
                          className="p-1.5 rounded-lg text-white/40 hover:text-rose-400 hover:bg-rose-500/15"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 4. Studio Session Chapters & Waveform Bookmarks */}
              <section className="p-5 rounded-2xl bg-white/[0.04] border border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-white/80 flex items-center gap-1.5">
                    <Bookmark size={12} style={{ color: 'var(--karaoke-accent)' }} />
                    <span>Studio Chapters &amp; Bookmarks ({track?.chapters?.length ?? 0})</span>
                  </h2>
                </div>

                {track && (
                  <form onSubmit={handleAddChapter} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={chapterInput}
                      onChange={(e) => setChapterInput(e.target.value)}
                      placeholder="Mark chapter at current time (e.g. Beat Switch)..."
                      className="flex-1 px-3 py-1.5 rounded-lg bg-black/30 border border-white/10 text-xs text-white placeholder:text-white/35 outline-none focus:border-[var(--karaoke-accent)]"
                    />
                    <button
                      type="submit"
                      disabled={!chapterInput.trim()}
                      className="px-3 py-1.5 rounded-lg text-[11px] font-semibold disabled:opacity-35"
                      style={{ background: 'var(--karaoke-accent)', color: '#090a0d' }}
                    >
                      Mark
                    </button>
                  </form>
                )}

                {!track || (track.chapters?.length ?? 0) === 0 ? (
                  <p className="text-xs text-white/45">
                    No chapters marked yet. Drop a chapter above or via the waveform bookmark button.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(track.chapters ?? []).map((ch) => (
                      <div
                        key={ch.id}
                        className="flex items-center gap-3 p-2.5 rounded-xl bg-black/25 border border-white/[0.07]"
                      >
                        <button
                          type="button"
                          onClick={() => seek(ch.timeSec)}
                          className="px-2 py-0.5 rounded-md font-mono text-[11px] font-bold shrink-0 hover:brightness-125 transition"
                          style={{ background: 'color-mix(in srgb, var(--karaoke-accent) 24%, transparent)', color: 'var(--karaoke-accent)' }}
                          title="Jump to chapter"
                        >
                          {formatDuration(ch.timeSec)}
                        </button>
                        <span className="text-xs font-medium text-white/90 flex-1 truncate">{ch.label}</span>
                        <button
                          type="button"
                          onClick={() => deleteChapter(track.id, ch.id)}
                          className="p-1.5 rounded-lg text-white/40 hover:text-rose-400 hover:bg-rose-500/15"
                          title="Delete chapter"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* CLICKABLE CREDITS TAB -> Auto-Filters & Sorts Tracker */}
          {rightTab === 'credits' && (
            <div className="flex-1 overflow-y-auto no-scrollbar w-full px-6 md:px-10 py-6 pb-28 space-y-6 text-sm">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-white/55">
                  Click any Era, Status, Location, Date, Project, Tempo, Key, Artist, Producer, or Engineer to jump straight into the filtered Chronological Tracker.
                </p>
                {loadingJw && <RefreshCw size={13} className="animate-spin text-white/45 shrink-0" />}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {/* Era */}
                <button
                  type="button"
                  disabled={!eraCode}
                  onClick={() =>
                    eraCode &&
                    openTrackerWithFilter({
                      kind: 'era',
                      label: `Era: ${eraName || eraCode}`,
                      value: eraCode,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition disabled:opacity-50 disabled:cursor-default cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                    <span>Era</span>
                    {eraCode && <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />}
                  </div>
                  <div className="font-semibold text-white mt-1 truncate group-hover:text-[var(--karaoke-accent)] transition">
                    {eraName || eraCode || 'Untagged'}
                  </div>
                </button>

                {/* Status */}
                <button
                  type="button"
                  disabled={!statusValue}
                  onClick={() =>
                    statusValue &&
                    openTrackerWithFilter({
                      kind: 'status',
                      label: `Status: ${statusLabel || statusValue}`,
                      value: statusValue,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition disabled:opacity-50 disabled:cursor-default cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                    <span>Status</span>
                    {statusValue && <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />}
                  </div>
                  <div className="font-semibold text-white mt-1 capitalize truncate group-hover:text-[var(--karaoke-accent)] transition">
                    {statusLabel || 'Untagged'}
                  </div>
                </button>

                {/* Studio / Recording Location */}
                {location && (
                  <button
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'location',
                        label: `Location: ${location}`,
                        value: location,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={11} />
                        <span>Recording Place</span>
                      </span>
                      <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />
                    </div>
                    <div className="font-semibold text-white mt-1 truncate group-hover:text-[var(--karaoke-accent)] transition" title={location}>
                      {location}
                    </div>
                  </button>
                )}

                {/* Project / Album */}
                {projectName && (
                  <button
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'project',
                        label: `Project: ${projectName}`,
                        value: projectName,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                      <span>Project / Album</span>
                      <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />
                    </div>
                    <div className="font-semibold text-white mt-1 truncate group-hover:text-[var(--karaoke-accent)] transition" title={projectName}>
                      {projectName}
                    </div>
                  </button>
                )}

                {/* Recorded Date */}
                <button
                  type="button"
                  disabled={!recordedDate}
                  onClick={() =>
                    recordedDate &&
                    openTrackerWithFilter({
                      kind: 'recordedDate',
                      label: `Recorded: ${recordedDate}`,
                      value: recordedIso || recordedDate,
                      dateText: recordedDate,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition disabled:opacity-50 disabled:cursor-default cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                    <span>Recorded</span>
                    {recordedDate && <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />}
                  </div>
                  <div className="font-semibold text-white mt-1 truncate group-hover:text-[var(--karaoke-accent)] transition">
                    {recordedDate || 'Unknown'}
                  </div>
                </button>

                {/* Released Date */}
                {releasedDate && (
                  <button
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'releaseDate',
                        label: `Released: ${releasedDate}`,
                        value: releasedIso || releasedDate,
                        dateText: releasedDate,
                        sortMode: 'oldest-released',
                      })
                    }
                    className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                      <span>Released Date</span>
                      <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />
                    </div>
                    <div className="font-semibold text-white mt-1 truncate group-hover:text-[var(--karaoke-accent)] transition">
                      {releasedDate}
                    </div>
                  </button>
                )}

                {/* Leaked / Surfaced Date */}
                {(surfacedDate || !releasedDate) && (
                  <button
                    type="button"
                    disabled={!surfacedDate}
                    onClick={() =>
                      surfacedDate &&
                      openTrackerWithFilter({
                        kind: 'releaseDate',
                        label: `Leaked: ${surfacedDate}`,
                        value: surfacedIso || surfacedDate,
                        dateText: surfacedDate,
                        sortMode: 'oldest-leaked',
                      })
                    }
                    className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition disabled:opacity-50 disabled:cursor-default cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                      <span>Leaked / Surfaced</span>
                      {surfacedDate && (
                        <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />
                      )}
                    </div>
                    <div className="font-semibold text-white mt-1 truncate group-hover:text-[var(--karaoke-accent)] transition">
                      {surfacedDate || 'Unknown'}
                    </div>
                  </button>
                )}

                {/* Previewed Date */}
                {previewedDate && (
                  <button
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'previewedDate',
                        label: `Previewed: ${previewedDate}`,
                        value: previewedIso || previewedDate,
                        dateText: previewedDate,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                      <span>Previewed</span>
                      <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />
                    </div>
                    <div className="font-semibold text-white mt-1 truncate group-hover:text-[var(--karaoke-accent)] transition">
                      {previewedDate}
                    </div>
                  </button>
                )}

                {/* Track Type / Role */}
                {(trackType || roleLabel) && (
                  <button
                    type="button"
                    onClick={() => {
                      const val = trackType || roleLabel || '';
                      if (!val) return;
                      openTrackerWithFilter({
                        kind: 'trackType',
                        label: `Type: ${val}`,
                        value: val,
                        sortMode: 'oldest-recorded',
                      });
                    }}
                    className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                      <span className="inline-flex items-center gap-1">
                        <Tag size={11} />
                        <span>Track Type</span>
                      </span>
                      <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />
                    </div>
                    <div className="font-semibold text-white mt-1 truncate group-hover:text-[var(--karaoke-accent)] transition">
                      {[trackType, roleLabel && roleLabel.toLowerCase() !== (trackType ?? '').toLowerCase() ? roleLabel : null, versionLabel]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </button>
                )}

                {/* Tempo (BPM) */}
                {bpm !== null && bpm > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'bpm',
                        label: `Tempo: ${Math.round(bpm)} BPM`,
                        value: String(Math.round(bpm)),
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                      <span className="inline-flex items-center gap-1">
                        <Music size={11} />
                        <span>Tempo</span>
                      </span>
                      <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />
                    </div>
                    <div className="font-semibold font-mono tabular-nums text-white mt-1 group-hover:text-[var(--karaoke-accent)] transition">
                      {Math.round(bpm)} BPM
                    </div>
                  </button>
                )}

                {/* Musical Key */}
                {musicalKey && (
                  <button
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'key',
                        label: `Musical Key: ${musicalKey}`,
                        value: musicalKey,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                      <span>Musical Key</span>
                      <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />
                    </div>
                    <div className="font-semibold font-mono text-white mt-1 group-hover:text-[var(--karaoke-accent)] transition">
                      {musicalKey}
                    </div>
                  </button>
                )}

                {/* Audio Quality (CDQ / LQ / Studio) */}
                {quality && (
                  <button
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'quality',
                        label: `Quality: ${quality.toUpperCase()}`,
                        value: quality,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="group p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[var(--karaoke-accent)]/60 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-white/45">
                      <span>Source Quality</span>
                      <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--karaoke-accent)] transition" />
                    </div>
                    <div className="font-semibold font-mono uppercase text-white mt-1 group-hover:text-[var(--karaoke-accent)] transition">
                      {quality}
                    </div>
                  </button>
                )}
              </div>

              {/* Sample / Instrumental */}
              {sampleInfo && (
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.08] space-y-1">
                  <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-white/45">
                    <Disc3 size={12} className="text-amber-300" />
                    <span>Sample / Instrumental</span>
                  </div>
                  <div className="text-sm text-white/90 leading-relaxed">{sampleInfo}</div>
                </div>
              )}

              {/* Alternate Titles (AKA) */}
              {altTitles.length > 0 && (
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-white/50 mb-2">Also Known As</div>
                  <div className="flex flex-wrap gap-2">
                    {altTitles.map((alt) => (
                      <span
                        key={alt}
                        className="px-3 py-1 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-white/80"
                      >
                        {alt}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Featured Artists */}
              {featuredArtists.length > 0 && (
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-white/50 mb-2 flex items-center gap-1.5">
                    <Users size={12} />
                    <span>Featured Artists</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {featuredArtists.map((artist) => (
                      <button
                        key={artist}
                        type="button"
                        onClick={() =>
                          openTrackerWithFilter({
                            kind: 'artist',
                            label: `Artist: ${artist}`,
                            value: artist,
                            sortMode: 'oldest-recorded',
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-[var(--karaoke-accent)] hover:text-black text-xs text-white font-medium transition cursor-pointer"
                        title={`Filter Tracker by Artist: ${artist}`}
                      >
                        <span>{artist}</span>
                        <ArrowUpRight size={11} className="opacity-65" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {producers.length > 0 && (
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-white/50 mb-2">Producers</div>
                  <div className="flex flex-wrap gap-2">
                    {producers.map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() =>
                          openTrackerWithFilter({
                            kind: 'producer',
                            label: `Producer: ${p.name}`,
                            value: p.name,
                            slug: p.slug,
                            sortMode: 'oldest-recorded',
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-[var(--karaoke-accent)] hover:text-black text-xs text-white font-medium transition cursor-pointer"
                        title={`Filter Tracker by Producer: ${p.name}`}
                      >
                        <span>{p.name}</span>
                        <ArrowUpRight size={11} className="opacity-65" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {engineers.length > 0 && (
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-white/50 mb-2">Engineers</div>
                  <div className="flex flex-wrap gap-2">
                    {engineers.map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() =>
                          openTrackerWithFilter({
                            kind: 'engineer',
                            label: `Engineer: ${p.name}`,
                            value: p.name,
                            slug: p.slug,
                            sortMode: 'oldest-recorded',
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-[var(--karaoke-accent)] hover:text-black text-xs text-white/85 font-medium transition cursor-pointer"
                        title={`Filter Tracker by Engineer: ${p.name}`}
                      >
                        <span>{p.name}</span>
                        <ArrowUpRight size={11} className="opacity-65" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {track && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => openSongInfo(track.id)}
                    className="px-4 py-2.5 rounded-xl text-xs font-semibold transition hover:brightness-110"
                    style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                  >
                    Open Full Song Info &amp; Snippets
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        </div>
        </div>

        {/* Live Full Karaoke Studio Style Drawer — docked flush to right edge */}
        {customizeOpen && (
          <aside
            aria-label="Karaoke Style Panel"
            className="vault-glass w-[320px] xl:w-[348px] shrink-0 h-full border-l border-white/10 overflow-y-auto p-4 pb-8 animate-pop-in"
          >
            <KaraokeStudioControls compact />
          </aside>
        )}
      </div>

      {/* Non-overlapping Fullscreen Player Dock (syncs with all 7 dock styles & perfectly centered transport/playbar) */}
      {(() => {
        const dock = getPlayerDockAppearance(playerDockStyle, true);
        return (
          <div
            onMouseEnter={() => setIdleControls(false)}
            className={`shrink-0 relative z-30 transition-opacity duration-500 ${dock.outerClassName} ${
              idleControls && isPlaying && karaoke.autoHideControls !== false ? 'opacity-50 hover:opacity-100' : 'opacity-100'
            }`}
          >
            <footer
              className={`theme-surface relative grid grid-cols-[minmax(0,1fr)_minmax(300px,1.7fr)_minmax(0,1fr)] items-center gap-4 select-none ${dock.dockClassName}`}
              style={dock.dockStyle}
            >
              {dock.isEdgeProgress && <KaraokeEdgeProgressBar />}

              {/* Left Zone: Mini Cover + Title + Artist + Like */}
              <div className="hidden sm:flex items-center gap-3 min-w-0 justify-self-start w-full">
                <button
                  type="button"
                  onClick={() => track && openCoverPicker(track.id)}
                  className={`rounded-xl overflow-hidden bg-white/[0.08] shrink-0 border border-white/[0.1] group transition ${
                    dock.isUltraSlim ? 'w-9 h-9' : 'w-11 h-11'
                  }`}
                  style={{ boxShadow: '0 8px 20px -10px rgba(0,0,0,0.75)' }}
                  title={track ? 'Change Cover Art' : undefined}
                >
                  <TrackCover track={track} iconSize={16} className="w-full h-full object-cover group-hover:scale-105 transition" />
                </button>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-white truncate leading-tight">
                    {track?.title ?? '—'}
                  </div>
                  <div className="text-[11px] text-white/55 truncate mt-0.5 leading-tight">
                    {track?.artist ?? ''}
                  </div>
                </div>
                {track && (
                  <VaultTooltip label={track.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}>
                    <button
                      type="button"
                      onClick={() => toggleFavorite(track.id)}
                      className={`p-1.5 rounded-lg hover:bg-white/[0.08] transition shrink-0 ml-0.5 ${
                        track.isFavorite ? 'text-rose-400' : 'text-white/45 hover:text-rose-300'
                      }`}
                      aria-label={track.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                    >
                      <Heart size={14} fill={track.isFavorite ? 'currentColor' : 'none'} />
                    </button>
                  </VaultTooltip>
                )}
              </div>

              {/* Center Zone: Dead-Center Transport + Symmetrical Playbar */}
              <div className="flex flex-col items-center justify-center gap-1 min-w-0 w-full max-w-[580px] mx-auto">
                <div className="flex items-center justify-center gap-3.5">
                  <VaultTooltip label="Smart Shuffle" shortcut="S">
                    <button
                      type="button"
                      onClick={() => {
                        toggleShuffle();
                        const nextShuffle = usePlayerStore.getState().shuffle;
                        pushHudToast(nextShuffle ? 'Smart Shuffle ON' : 'Smart Shuffle OFF', undefined, nextShuffle ? 'success' : 'info');
                      }}
                      className="p-1 rounded-lg hover:bg-white/[0.08] transition"
                      style={{ color: shuffle ? 'var(--accent)' : 'rgba(255,255,255,0.48)' }}
                      aria-label="Smart Shuffle"
                    >
                      <Shuffle size={13.5} />
                    </button>
                  </VaultTooltip>
                  <VaultTooltip label="Previous Track" shortcut="Shift+←">
                    <button
                      type="button"
                      onClick={() => void previous()}
                      className="p-1 rounded-full text-white/75 hover:text-white hover:bg-white/[0.08] transition"
                      aria-label="Previous Track"
                    >
                      <SkipBack size={15.5} fill="currentColor" />
                    </button>
                  </VaultTooltip>
                  <VaultTooltip label={isPlaying ? 'Pause' : 'Play'} shortcut="Space">
                    <button
                      type="button"
                      onClick={() => void togglePlayPause()}
                      className={`rounded-full flex items-center justify-center hover:scale-105 active:scale-95 transition bg-white text-[#0a0b0e] ${
                        dock.isUltraSlim ? 'w-8 h-8' : 'w-9 h-9'
                      }`}
                      style={{
                        boxShadow: '0 4px 18px -2px rgba(255,255,255,0.24), 0 0 16px -4px var(--accent-glow)',
                      }}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                    >
                      {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" className="ml-0.5" />}
                    </button>
                  </VaultTooltip>
                  <VaultTooltip label="Next Track" shortcut="Shift+→">
                    <button
                      type="button"
                      onClick={() => void next()}
                      className="p-1 rounded-full text-white/75 hover:text-white hover:bg-white/[0.08] transition"
                      aria-label="Next Track"
                    >
                      <SkipForward size={15.5} fill="currentColor" />
                    </button>
                  </VaultTooltip>
                  <VaultTooltip label={`Repeat: ${repeat}`} shortcut="R">
                    <button
                      type="button"
                      onClick={() => {
                        cycleRepeat();
                        const nextRepeat = usePlayerStore.getState().repeat;
                        const label = nextRepeat === 'one' ? 'Repeat One' : nextRepeat === 'all' ? 'Repeat All' : 'Repeat Off';
                        pushHudToast(label, undefined, nextRepeat === 'off' ? 'info' : 'success');
                      }}
                      className="p-1 rounded-lg hover:bg-white/[0.08] transition"
                      style={{ color: repeat !== 'off' ? 'var(--accent)' : 'rgba(255,255,255,0.48)' }}
                      aria-label="Repeat"
                    >
                      {repeat === 'one' ? <Repeat1 size={13.5} /> : <Repeat size={13.5} />}
                    </button>
                  </VaultTooltip>
                </div>
                <WaveformSeekbar variant={dock.isUltraSlim ? 'slim' : 'default'} />
              </div>

              {/* Right Zone: Volume + Cinema Visualizer + Up Next Queue (deduplicated from top strip) */}
              <div className="flex items-center justify-end gap-2 shrink-0 justify-self-end w-full">
                <div className="hidden md:flex items-center gap-1.5 mr-1">
                  <VaultTooltip label={muted ? 'Unmute' : 'Mute'} shortcut="M">
                    <button
                      type="button"
                      onClick={toggleMute}
                      className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition"
                      aria-label={muted ? 'Unmute' : 'Mute'}
                    >
                      {muted || volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    </button>
                  </VaultTooltip>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={muted ? 0 : volume}
                    onChange={(e) => setVolume(parseFloat(e.target.value))}
                    className="vault-slider w-16 xl:w-20"
                    aria-label="Volume"
                  />
                </div>

                <VaultTooltip label="Switch to Cinema Visualizer" shortcut="V">
                  <button
                    type="button"
                    onClick={() => {
                      setKaraokeOpen(false);
                      setCinemaOpen(true);
                    }}
                    className="p-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.15] text-white/85 transition"
                    aria-label="Cinema Visualizer"
                  >
                    <Disc3 size={14.5} />
                  </button>
                </VaultTooltip>

                <VaultTooltip label={rightTab === 'up-next' ? 'Back to Lyrics' : 'Show Up Next Queue'}>
                  <button
                    type="button"
                    onClick={() => setRightTab((t) => (t === 'up-next' ? 'lyrics' : 'up-next'))}
                    className={`p-1.5 rounded-lg transition ${
                      rightTab === 'up-next'
                        ? 'bg-white text-black'
                        : 'bg-white/[0.07] hover:bg-white/[0.15] text-white/85'
                    }`}
                    aria-label="Up Next Queue"
                  >
                    <ListMusic size={14.5} />
                  </button>
                </VaultTooltip>
              </div>
            </footer>
          </div>
        );
      })()}

      <LyricRetimeDrawer
        open={retimeOpen}
        track={track}
        lyrics={currentLyrics}
        onClose={() => setRetimeOpen(false)}
      />
    </div>
  );
};
