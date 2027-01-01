import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  RefreshCw,
  SlidersHorizontal,
  ImagePlus,
  Heart,
  ListPlus,
  ArrowUpRight,
  Play,
  Plus,
  BookOpen,
  MoreHorizontal,
  Maximize2,
  Flame,
  ArrowDown,
  Info,
  BarChart2,
  Upload,
  Wand2,
  EyeOff,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { karaokeClock } from '../audio/KaraokeClock';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useKaraokeStore } from '../stores/useKaraokeStore';
import { useLyricSyncStore } from '../stores/useLyricSyncStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { useTrackEnrichment } from '../hooks/useTrackEnrichment';
import { getEraAccent, resolveCanonicalEra } from '../constants/eras';
import {
  computeBaseLrcHash,
  formatAlignmentEngineLabel,
  formatAlignmentEngineShortTag,
  formatAlignmentSourceLabel,
  formatAlignmentSourceShortTag,
  resolveAlignmentAudioSource,
  resolveAlignmentEngine,
} from '../audio/lyricSyncTypes';
import {
  buildKaraokeTrackIdentity,
  formatPacingTooltip,
  paceAlignedLyrics,
  shouldResetKaraokeScrollTrack,
} from '../audio/wordTimingPacer';
import {
  CriticallyDampedSpring,
  applyAiWordSyncToTimeline,
  computeCenteredScrollTop,
  evaluateKaraokeFrame,
  prepareKaraokeTimeline,
} from '../utils/karaokeTiming';
import { formatDuration } from '../utils/format';
import { vaultApi } from '../utils/vaultBridge';
import { parseLrc } from '../utils/lrcParser';
import { buildAuthoritativeUpNext } from '../utils/queueHelpers';
import { isSessionEditTrack, shouldShowKaraokeLyrics } from '../utils/sessionEdits';
import { TrackCover } from './TrackCover';
import { SnippetPlayer } from './SnippetPlayer';
import {
  KaraokeLineContent,
  applyKaraokeLineDomFrame,
  getActiveCardStyles,
  resetKaraokeLineDom,
  resolveKaraokePalette,
} from './KaraokeLineRenderer';

// Compact sidebar lyrics panel — shares the exact same pacing/timing brain
// as Fullscreen Karaoke, minus the giant blurred 4K album wall trying to
// murder the compositor. If a lyric looks wrong here AND in fullscreen,
// blame the aligner or the pacer, not the panel width.
import { InstrumentalDots, applyInstrumentalDotsFrame } from './InstrumentalDots';
import type { RightSidebarTab } from '../types';

const SIDEBAR_TABS: Array<{ id: RightSidebarTab; label: string }> = [
  { id: 'lyrics', label: 'Now Playing' },
  { id: 'info', label: 'Info' },
  { id: 'up-next', label: 'Up Next' },
];

export const LyricsPanel: React.FC = () => {
  const position = useThemeStore((s) => s.layout.lyricsPanelPosition);
  const coverSizeMode = useThemeStore((s) => s.layout.rightPanelCoverSize ?? 'balanced');
  const rightSidebarTab = useUIStore((s) => s.rightSidebarTab);
  const setRightSidebarTab = useUIStore((s) => s.setRightSidebarTab);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const setLyricCardModalOpen = useUIStore((s) => s.setLyricCardModalOpen);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const openLyricsSync = useUIStore((s) => s.openLyricsSync);
  const openLrcCreator = useUIStore((s) => s.openLrcCreator);
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);
  const openGeniusDrawer = useUIStore((s) => s.openGeniusDrawer);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const pushToast = useUIStore((s) => s.pushToast);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const queueIds = usePlayerStore((s) => s.queueIds);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const forwardIds = usePlayerStore((s) => s.forwardIds);
  const repeat = usePlayerStore((s) => s.repeat);
  const currentLyrics = usePlayerStore((s) => s.currentLyrics);
  const lyricsLoading = usePlayerStore((s) => s.lyricsLoading);
  const playQueueAtIndex = usePlayerStore((s) => s.playQueueAtIndex);
  const playForwardAtIndex = usePlayerStore((s) => s.playForwardAtIndex);
  const setCurrentLyrics = usePlayerStore((s) => s.setCurrentLyrics);
  const seek = usePlayerStore((s) => s.seek);

  const tracks = useLibraryStore((s) => s.tracks);
  const track = tracks.find((t) => t.id === currentTrackId);
  const updateTrack = useLibraryStore((s) => s.updateTrack);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const playlists = usePlaylistStore((s) => s.playlists);
  const addTrackToPlaylist = usePlaylistStore((s) => s.addTrackToPlaylist);
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist);

  const karaoke = useKaraokeStore();
  const lyricSyncSettings = useLyricSyncStore((s) => s.settings);
  const lyricSyncEnv = useLyricSyncStore((s) => s.env);
  const aiCacheEntry = useLyricSyncStore((s) => (track ? s.cacheByTrack[track.id] : undefined));
  const aiStreamingLines = useLyricSyncStore((s) => (track ? s.streamingLinesByTrack[track.id] : undefined));
  const syncModeOverride = useLyricSyncStore((s) => (track ? s.trackSyncModeOverride[track.id] : undefined));
  const retimeDeltas = useLyricSyncStore((s) => (track ? s.retimeDeltasByTrack[track.id] : undefined));
  const loadCachedForTrack = useLyricSyncStore((s) => s.loadCachedForTrack);
  const ensureTrackAligned = useLyricSyncStore((s) => s.ensureTrackAligned);
  const effectiveSyncMode = syncModeOverride ?? lyricSyncSettings.defaultSyncMode;
  const activeModelId = lyricSyncEnv?.activeModelId || lyricSyncSettings.activeModelId;
  const isNowPlayingView = rightSidebarTab === 'lyrics' || rightSidebarTab === 'now-playing';
  const shouldEnrich = position !== 'hidden' && (rightSidebarTab === 'info' || rightSidebarTab === 'now-playing');
  const { detail, snippets, genius, loadingJw } = useTrackEnrichment(shouldEnrich ? track : null);

  // React state updates ONLY when active line index or instrumental break changes
  const [focus, setFocus] = useState<{ lineIndex: number; breakId: string | null }>({
    lineIndex: -1,
    breakId: null,
  });
  const [userScrolled, setUserScrolled] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [quickPlName, setQuickPlName] = useState('');

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const dotRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const userScrolledRef = useRef(false);
  const focusRef = useRef<{ lineIndex: number; breakId: string | null }>({ lineIndex: -1, breakId: null });
  const prewarmIdxRef = useRef(-1);
  const springRef = useRef(new CriticallyDampedSpring());

  const isSessionEdit = Boolean(track && isSessionEditTrack(track));
  const sessionLyricsDisabled = Boolean(track && !shouldShowKaraokeLyrics(track));

  const baseLrcHash = useMemo(() => {
    if (!currentLyrics?.synced || !currentLyrics.lines.length) return null;
    return computeBaseLrcHash(currentLyrics.lines);
  }, [currentLyrics]);

  useEffect(() => {
    if (!track || !baseLrcHash || sessionLyricsDisabled) return;
    const cacheMatches =
      aiCacheEntry?.lrcHash === baseLrcHash &&
      aiCacheEntry.modelId === activeModelId &&
      aiCacheEntry.mode === lyricSyncSettings.alignmentMode;
    if (cacheMatches) return;
    if (effectiveSyncMode === 'ai') {
      void ensureTrackAligned(track.id, {
        lrcHash: baseLrcHash,
        hasSyncedLyrics: Boolean(currentLyrics?.synced),
        priorityMs: Math.max(0, Math.round(karaokeClock.getLastSmoothTimeSec() * 1000)),
      });
    } else {
      void loadCachedForTrack(track.id, baseLrcHash, {
        modelId: activeModelId,
        mode: lyricSyncSettings.alignmentMode,
      });
    }
  }, [
    track?.id,
    baseLrcHash,
    sessionLyricsDisabled,
    effectiveSyncMode,
    activeModelId,
    lyricSyncSettings.alignmentMode,
    aiCacheEntry?.lrcHash,
    aiCacheEntry?.modelId,
    aiCacheEntry?.mode,
    currentLyrics?.synced,
    loadCachedForTrack,
    ensureTrackAligned,
  ]);

  const handleImportSidebarLrc = async () => {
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

  const activeAiSource = useMemo(() => {
    if (effectiveSyncMode !== 'ai') return { lines: null, isStreaming: false };
    if (
      aiCacheEntry &&
      (!baseLrcHash || aiCacheEntry.lrcHash === baseLrcHash) &&
      aiCacheEntry.modelId === activeModelId &&
      aiCacheEntry.mode === lyricSyncSettings.alignmentMode
    ) {
      return { lines: aiCacheEntry.lines, isStreaming: false };
    }
    if (aiStreamingLines && aiStreamingLines.length > 0) {
      return { lines: aiStreamingLines, isStreaming: true };
    }
    return { lines: null, isStreaming: false };
  }, [
    effectiveSyncMode,
    aiCacheEntry,
    baseLrcHash,
    activeModelId,
    lyricSyncSettings.alignmentMode,
    aiStreamingLines,
  ]);

  // ORDER MATTERS: run `paceAlignedLyrics` FIRST, apply manual `retimeDeltas`
  // AFTER. Flip those two and the "helpful" auto-pacer will quietly shit
  // all over the exact millisecond tweak the user spent ten minutes dialing in.
  const pacedAiResult = useMemo(() => {
    if (!activeAiSource.lines || activeAiSource.lines.length === 0) return null;
    return paceAlignedLyrics(activeAiSource.lines, {
      mode: lyricSyncSettings.timingPacingMode,
      isStreaming: activeAiSource.isStreaming,
    });
  }, [activeAiSource.lines, activeAiSource.isStreaming, lyricSyncSettings.timingPacingMode]);

  const activeAiLines = pacedAiResult?.lines ?? null;

  const timeline = useMemo(() => {
    if (sessionLyricsDisabled || !currentLyrics || currentLyrics.lines.length === 0) {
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
    sessionLyricsDisabled,
    currentLyrics,
    detail?.bpm,
    track?.bpm,
    karaoke.vocalPacingMultiplier,
    karaoke.hideAdlibs,
    activeAiLines,
    lyricSyncSettings.wordLeadMs,
    retimeDeltas,
  ]);

  const trackIdentityKey = useMemo(
    () => buildKaraokeTrackIdentity(track?.id, baseLrcHash, timeline.lines.length > 0),
    [track?.id, baseLrcHash, timeline.lines.length]
  );

  useEffect(() => {
    karaokeClock.setTrackSyncOffsetMs(track?.syncOffsetMs ?? 0);
  }, [track?.id, track?.syncOffsetMs]);

  const lastTimelineRef = useRef(timeline);
  const lastTrackIdentityRef = useRef(trackIdentityKey);

  useLayoutEffect(() => {
    if (position === 'hidden' || !isNowPlayingView || timeline.lines.length === 0) return;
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
    position,
    isNowPlayingView,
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

  useEffect(() => {
    if (position === 'hidden' || !isNowPlayingView) return;
    if (lastTimelineRef.current !== timeline) {
      lastTimelineRef.current = timeline;
      if (shouldResetKaraokeScrollTrack(lastTrackIdentityRef.current, trackIdentityKey)) {
        lastTrackIdentityRef.current = trackIdentityKey;
        focusRef.current = { lineIndex: -1, breakId: null };
        prewarmIdxRef.current = -1;
        springRef.current.reset();
      }
    }
    const vRatio = (karaoke.verticalFocusPct ?? 46) / 100;

    const unsub = karaokeClock.subscribe((clockFrame) => {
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
        // If user scrubbed or clicked a line while paused, re-sync scroll to the newly selected line
        if (!clockFrame.isPlaying && evalFrame.activeLineIndex !== prevLine && userScrolledRef.current) {
          userScrolledRef.current = false;
          setUserScrolled(false);
          if (scrollRef.current) springRef.current.snap(scrollRef.current.scrollTop);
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

      if (evalFrame.activeLineIndex >= 0 && !effectiveBreakId) {
        applyKaraokeLineDomFrame(
          lineRefs.current[evalFrame.activeLineIndex],
          evalFrame,
          true,
          karaoke.visualMode,
          clockFrame.rateScale
        );
      }

      const nextWarmIdx = karaoke.lookaheadPrewarm !== false ? evalFrame.prewarmLineIndex : -1;
      if (prewarmIdxRef.current >= 0 && prewarmIdxRef.current !== nextWarmIdx) {
        lineRefs.current[prewarmIdxRef.current]?.style.setProperty('--prewarm', '0');
      }
      if (nextWarmIdx >= 0 && lineRefs.current[nextWarmIdx]) {
        lineRefs.current[nextWarmIdx]!.style.setProperty('--prewarm', (evalFrame.nextLinePrewarm * 0.1).toFixed(3));
      }
      prewarmIdxRef.current = nextWarmIdx;

      if (karaoke.showInstrumentalDots !== false && timeline.breaks.length > 0) {
        const bass = evalFrame.activeBreakId ? audioEngine.getAudioBands().bass : 0;
        for (let bi = 0; bi < timeline.breaks.length; bi++) {
          const br = timeline.breaks[bi]!;
          applyInstrumentalDotsFrame(
            dotRefs.current[br.id],
            evalFrame,
            bass,
            br.id === evalFrame.activeBreakId
          );
        }
      }

      // Playback-locked critically-damped spring scroll (manual scroll only when paused/stopped)
      const box = scrollRef.current;
      if (box) {
        if (clockFrame.isPlaying && userScrolledRef.current) {
          userScrolledRef.current = false;
          setUserScrolled(false);
          springRef.current.snap(box.scrollTop);
        }
        if (clockFrame.isPlaying || !userScrolledRef.current) {
          const targetEl =
            karaoke.showInstrumentalDots !== false && evalFrame.activeBreakId && dotRefs.current[evalFrame.activeBreakId]
              ? dotRefs.current[evalFrame.activeBreakId]
              : evalFrame.activeLineIndex >= 0
                ? lineRefs.current[evalFrame.activeLineIndex]
                : null;
          if (targetEl) {
            const desired = computeCenteredScrollTop(box, targetEl, vRatio);
            box.scrollTop = springRef.current.step(
              desired,
              clockFrame.dtSec,
              karaoke.scrollSpringStiffness ?? 0.14,
              clockFrame.playbackRate
            );
          }
        }
      }
    });

    return () => unsub();
  }, [
    position,
    isNowPlayingView,
    timeline,
    currentLyrics?.offsetMs,
    karaoke.timingOffsetMs,
    karaoke.scrollSpringStiffness,
    karaoke.visualMode,
    karaoke.verticalFocusPct,
    karaoke.lookaheadPrewarm,
    karaoke.showInstrumentalDots,
    trackIdentityKey,
  ]);

  // =========================================================================
  //  REACT #310 LANDMINE #2 — DO NOT MOVE `upNextEntries` BELOW EARLY RETURN
  // =========================================================================
  //  Same disaster as KaraokeViewer.tsx: toggling the right sidebar hidden
  //  and visible again used to detonate the entire app mid-song.
  //  I swear React hooks were invented specifically to test human sanity
  //  after midnight. Keep every hook above `if (position === 'hidden')`.
  // =========================================================================
  const upNextEntries = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return buildAuthoritativeUpNext({
      queueIds,
      queueIndex,
      forwardIds,
      repeat,
      tracksById: byId,
      maxItems: 30,
    });
  }, [tracks, queueIds, queueIndex, forwardIds, repeat]);

  if (position === 'hidden') return null;

  const palette = resolveKaraokePalette(karaoke, true);
  const { activeColor, wordColor, endStop, pillFill, inactiveColor } = palette;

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
  const altTitles = detail?.altTitles?.length ? detail.altTitles : (track?.altTitles ?? []);
  const officialNotes = detail?.notes?.length ? detail.notes : (track?.notes ?? []);
  const allSnippets = [...(track?.customSnippets ?? []), ...snippets];

  const sidebarFontScale = karaoke.sidebarFontScale ?? 1.0;
  const sidebarFontSize = Math.max(14, Math.min(24, Math.round(karaoke.fontSizePx * 0.54 * sidebarFontScale)));
  const sidebarGap = Math.max(10, Math.min(22, Math.round(karaoke.lineGapPx * 0.48)));
  const sidebarAlign = karaoke.alignment ?? 'center';
  const sidebarAlignClass =
    sidebarAlign === 'left'
      ? 'text-left items-start'
      : sidebarAlign === 'right'
        ? 'text-right items-end'
        : 'text-center items-center';
  const sidebarJustify =
    sidebarAlign === 'left' ? 'flex-start' : sidebarAlign === 'right' ? 'flex-end' : 'center';
  const sidebarOrigin =
    sidebarAlign === 'left' ? 'left center' : sidebarAlign === 'right' ? 'right center' : 'center';
  const sidebarEasing =
    karaoke.motionCurve === 'linear'
      ? 'linear'
      : karaoke.motionCurve === 'elastic'
        ? 'cubic-bezier(0.34, 1.56, 0.64, 1)'
        : karaoke.motionCurve === 'spring'
          ? 'cubic-bezier(0.22, 1.25, 0.36, 1)'
          : 'cubic-bezier(0.22, 1, 0.36, 1)';
  const sidebarTransitionMs = karaoke.transitionEffect === 'snappy-cut' ? 110 : 260;

  const coverDimensionPx = coverSizeMode === 'compact' ? 112 : coverSizeMode === 'large' ? 180 : 144;
  const activePadX = Math.max(10, Math.min(18, Math.round((karaoke.activePaddingX ?? 18) * 0.72)));

  return (
    <aside
      className={`theme-surface shrink-0 hidden lg:flex flex-col z-10 ${
        position === 'right' ? 'border-l' : 'border-r'
      } border-[var(--border-subtle)] overflow-hidden`}
      style={{
        width: 'var(--right-panel-w, 328px)',
        background: 'color-mix(in srgb, var(--bg-elevated) calc(var(--right-panel-opacity, 0.52) * 100%), transparent)',
        backdropFilter: 'blur(var(--glass-blur, 26px)) saturate(1.28)',
        WebkitBackdropFilter: 'blur(var(--glass-blur, 26px)) saturate(1.28)',
      }}
    >
      {/* Clean Header: Segmented Tabs + Quick Menu + Expand Fullscreen */}
      <div className="px-3.5 pt-3 pb-2.5 border-b border-white/[0.06] flex items-center gap-1.5 shrink-0">
        <div className="flex-1 grid grid-cols-3 gap-0.5 p-1 rounded-full bg-white/[0.05] border border-white/[0.07]">
          {SIDEBAR_TABS.map((t) => {
            const isSelected =
              t.id === 'lyrics' ? isNowPlayingView : rightSidebarTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setPlaylistMenuOpen(false);
                  setRightSidebarTab(t.id);
                }}
                className={`py-1 px-1.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap transition ${
                  isSelected
                    ? 'bg-white/[0.15] text-white shadow-sm'
                    : 'text-white/50 hover:text-white/90'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!track}
          onClick={(e) => {
            if (!track) return;
            const rect = e.currentTarget.getBoundingClientRect();
            openContextMenu({ track, x: rect.left - 180, y: rect.bottom + 6 });
          }}
          className="p-1.5 rounded-full hover:bg-white/[0.09] text-white/55 hover:text-white disabled:opacity-30 transition shrink-0"
          title="Track options"
        >
          <MoreHorizontal size={15} />
        </button>

        <button
          type="button"
          onClick={() => setKaraokeOpen(true)}
          className="p-1.5 rounded-full hover:bg-white/[0.09] text-white/55 hover:text-white transition shrink-0"
          title="Open Fullscreen Karaoke (F / L)"
        >
          <Maximize2 size={14} />
        </button>
      </div>

      {/* TAB 1: SPOTIFY-INSPIRED COMPACT COVER + DOMINANT LIVE LYRICS */}
      {isNowPlayingView && (
        <div className="flex-1 min-h-0 flex flex-col p-3.5 gap-3">
          {track && coverSizeMode !== 'hidden' && (
            <div className="shrink-0 flex flex-col items-center gap-2.5">
              <button
                type="button"
                onClick={() => openCoverPicker(track.id)}
                className="relative rounded-2xl overflow-hidden bg-white/[0.05] border border-white/[0.1] shrink-0 group transition hover:scale-[1.02]"
                style={{
                  width: `${coverDimensionPx}px`,
                  height: `${coverDimensionPx}px`,
                  borderRadius: 'var(--cover-radius, 14px)',
                  boxShadow: `0 16px 34px -14px rgba(0,0,0,0.82), 0 0 26px -12px ${eraAccent}66`,
                }}
                title="Change Cover Art"
              >
                <TrackCover track={track} iconSize={34} />
              </button>

              <div className="w-full flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-bold text-white truncate leading-tight">
                    {track.title}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                    <span className="text-[11px] text-white/58 truncate">{track.artist}</span>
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
                        className="shrink-0 px-1.5 py-[1px] rounded text-[8.5px] font-bold cursor-pointer hover:brightness-125 transition"
                        style={{ background: `${eraAccent}26`, color: eraAccent }}
                      >
                        {eraCode}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0 relative">
                  <button
                    type="button"
                    onClick={() => toggleFavorite(track.id)}
                    className={`p-1.5 rounded-full hover:bg-white/[0.08] transition ${
                      track.isFavorite ? 'text-rose-400' : 'text-white/50 hover:text-rose-300'
                    }`}
                    title={track.isFavorite ? 'Remove Favorite' : 'Favorite'}
                  >
                    <Heart size={14.5} fill={track.isFavorite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlaylistMenuOpen((v) => !v)}
                    className="p-1.5 rounded-full hover:bg-white/[0.08] text-white/50 hover:text-white transition"
                    title="Add to Playlist"
                  >
                    <ListPlus size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => openSongInfo(track.id)}
                    className="p-1.5 rounded-full hover:bg-white/[0.08] text-white/50 hover:text-white transition"
                    title="Open Full Song Info"
                  >
                    <Info size={14} />
                  </button>

                  {playlistMenuOpen && (
                    <div className="absolute right-0 top-9 w-56 p-2 rounded-xl bg-[#10131c]/96 backdrop-blur-2xl border border-white/12 shadow-2xl z-30 space-y-1.5 animate-pop-in">
                      <div className="text-[10px] uppercase tracking-wider text-white/45 px-2 pt-1">
                        Add to Playlist
                      </div>
                      <div className="max-h-36 overflow-y-auto space-y-0.5">
                        {playlists.map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              addTrackToPlaylist(pl.id, track.id);
                              setPlaylistMenuOpen(false);
                              pushToast('Added to playlist', pl.name, 'success');
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] text-xs text-white truncate transition"
                          >
                            {pl.name}
                          </button>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!quickPlName.trim()) return;
                          const pl = createPlaylist(quickPlName.trim());
                          addTrackToPlaylist(pl.id, track.id);
                          setQuickPlName('');
                          setPlaylistMenuOpen(false);
                          pushToast('Playlist created', pl.name, 'success');
                        }}
                        className="flex items-center gap-1 pt-1 border-t border-white/[0.08]"
                      >
                        <input
                          type="text"
                          value={quickPlName}
                          onChange={(e) => setQuickPlName(e.target.value)}
                          placeholder="New playlist..."
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white/[0.06] text-[11px] text-white outline-none"
                        />
                        <button type="submit" className="p-1.5 rounded-lg bg-[var(--accent)] text-black">
                          <Plus size={12} />
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {track && coverSizeMode === 'hidden' && (
            <div className="shrink-0 flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-white/[0.04] border border-white/[0.07]">
              <button
                type="button"
                onClick={() => openCoverPicker(track.id)}
                className="w-10 h-10 rounded-lg overflow-hidden shrink-0"
              >
                <TrackCover track={track} iconSize={16} />
              </button>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-white truncate">{track.title}</div>
                <div className="text-[10.5px] text-white/55 truncate">{track.artist}</div>
              </div>
              <button
                type="button"
                onClick={() => toggleFavorite(track.id)}
                className={track.isFavorite ? 'text-rose-400 p-1' : 'text-white/50 hover:text-rose-300 p-1'}
              >
                <Heart size={13.5} fill={track.isFavorite ? 'currentColor' : 'none'} />
              </button>
            </div>
          )}

          {/* DOMINANT ADAPTIVE-TINTED LIVE LYRICS CARD (~65-72% of sidebar height) */}
          <div
            className="flex-1 min-h-0 flex flex-col rounded-2xl border border-white/[0.09] overflow-hidden relative"
            style={{
              background:
                'linear-gradient(165deg, color-mix(in srgb, var(--bg-aura-1, var(--accent)) 22%, rgba(16,18,24,0.88)) 0%, color-mix(in srgb, var(--bg-aura-2, var(--accent-secondary)) 14%, rgba(10,11,16,0.92)) 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.09), 0 12px 32px -18px rgba(0,0,0,0.8)',
            }}
          >
            {/* Card Mini-Header */}
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-white/[0.06] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {/* Look, I KNOW the "Live Lyrics" label wraps onto two lines and squeezes
                 * the AI pill like a cheap rented suit. Does it still work? Yes.
                 * Is it getting redesigned during a comments-only pass? Fuck no.
                 * File a ticket and let Future Me deal with Flexbox roulette. */}
                <span className="text-[11px] font-bold tracking-wide text-white/92">Live Lyrics</span>
                {/* Tooltip holds the nerdy pacer counts and anomaly flags so the sidebar
                 * doesn't turn into an air-traffic-control cockpit full of blinking pills. */}
                {activeAiLines && activeAiLines.length > 0 && (() => {
                  const engId = resolveAlignmentEngine(aiCacheEntry);
                  const engTag = formatAlignmentEngineShortTag(engId);
                  const engLabel = formatAlignmentEngineLabel(engId);
                  const provSource = resolveAlignmentAudioSource(aiCacheEntry);
                  const shortTag = formatAlignmentSourceShortTag(provSource);
                  const sourceLabel = formatAlignmentSourceLabel(provSource);
                  const badgeToneClass =
                    provSource === 'raw_vocals'
                      ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
                      : provSource === 'full_mix'
                        ? 'bg-sky-500/20 border-sky-400/35 text-sky-200'
                        : 'bg-amber-500/15 border-amber-400/35 text-amber-200';
                  const diagParts: string[] = [`Engine: ${engLabel}`, `Source: ${sourceLabel}`];
                  if (aiCacheEntry && Number.isFinite(aiCacheEntry.avgConfidence) && aiCacheEntry.avgConfidence > 0) {
                    diagParts.push(`Avg CTC prob: ${Math.round(aiCacheEntry.avgConfidence * 100)}%`);
                  }
                  if (aiCacheEntry && typeof aiCacheEntry.reliableWordRatio === 'number') {
                    diagParts.push(`Reliable (≥35%): ${Math.round(aiCacheEntry.reliableWordRatio * 100)}%`);
                  }
                  if (aiCacheEntry?.stageCounts) {
                    const sc = aiCacheEntry.stageCounts;
                    const stageParts: string[] = [];
                    if ((sc.ctcMms ?? 0) > 0) stageParts.push(`MMS ${sc.ctcMms}`);
                    if ((sc.whisperCtcRefined ?? 0) > 0) stageParts.push(`CTC ${sc.whisperCtcRefined}`);
                    if ((sc.whisperDtw ?? 0) > 0) stageParts.push(`Whisper ${sc.whisperDtw}`);
                    if ((sc.fallbackLinear ?? 0) > 0) stageParts.push(`Fallback ${sc.fallbackLinear}`);
                    if (stageParts.length > 0) diagParts.push(`Stages: ${stageParts.join(' · ')}`);
                  } else if (aiCacheEntry && typeof aiCacheEntry.fallbackLineCount === 'number') {
                    diagParts.push(`Fallback lines: ${aiCacheEntry.fallbackLineCount}`);
                  }
                  const pacerTip = formatPacingTooltip(
                    pacedAiResult?.stats,
                    focus.lineIndex >= 0
                      ? activeAiLines.find((l) => l.lineIndex === timeline.lines[focus.lineIndex]?.index)?.timingFlags
                      : undefined
                  );
                  const fullTip = [
                    `AI Word-Sync — ${diagParts.join(' · ')}`,
                    '(CTC confidence is raw acoustic probability, not human sync %.)',
                    pacerTip,
                  ]
                    .filter(Boolean)
                    .join('\n');
                  return (
                    <span
                      className={`shrink-0 whitespace-nowrap px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${badgeToneClass}`}
                      title={fullTip}
                    >
                      AI · {engTag} · {shortTag}
                    </span>
                  );
                })()}
                <span className="text-[9.5px] font-mono text-white/45 truncate">
                  {activeAiLines && activeAiLines.length > 0
                    ? 'AI Word-Sync'
                    : currentLyrics?.wordSynced
                      ? 'Word Sync'
                      : currentLyrics?.synced
                        ? 'Synced'
                        : timeline.lines.length > 0
                          ? 'Text'
                          : 'Idle'}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setLyricCardModalOpen(true)}
                  className="p-1.5 rounded-lg hover:bg-white/[0.1] text-white/55 hover:text-white transition"
                  title="Lyric Quote Card Studio"
                >
                  <ImagePlus size={12.5} />
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsTab('karaoke')}
                  className="p-1.5 rounded-lg hover:bg-white/[0.1] text-white/55 hover:text-white transition"
                  title="Karaoke Studio Settings"
                >
                  <SlidersHorizontal size={12.5} />
                </button>
                <button
                  type="button"
                  disabled={!track}
                  onClick={() => track && openLrcCreator(track.id)}
                  className="p-1.5 rounded-lg hover:bg-white/[0.1] text-white/55 hover:text-white disabled:opacity-30 transition"
                  title="Create or Edit .LRC"
                >
                  <Wand2 size={12.5} />
                </button>
                {!sessionLyricsDisabled && (
                  <button
                    type="button"
                    disabled={!track}
                    onClick={() => track && openLyricsSync(track.id)}
                    className="p-1.5 rounded-lg hover:bg-white/[0.1] text-white/55 hover:text-white disabled:opacity-30 transition"
                    title="Sync Lyrics (Auto or Search)"
                  >
                    <RefreshCw size={12.5} className={lyricsLoading ? 'animate-spin' : ''} />
                  </button>
                )}
                {isSessionEdit && track?.customSessionLyrics && (
                  <button
                    type="button"
                    onClick={() => {
                      updateTrack(track.id, { customSessionLyrics: false });
                      setCurrentLyrics(null);
                    }}
                    className="p-1.5 rounded-lg hover:bg-rose-500/20 text-white/50 hover:text-rose-200 transition"
                    title="Disable custom session lyrics"
                  >
                    <EyeOff size={12.5} />
                  </button>
                )}
              </div>
            </div>

            {/* Clean Scrolling Karaoke Area (strictly readable, zero stretched bars) */}
            <div
              ref={scrollRef}
              onWheel={() => {
                if (isPlaying) return;
                userScrolledRef.current = true;
                setUserScrolled(true);
              }}
              onTouchMove={() => {
                if (isPlaying) return;
                userScrolledRef.current = true;
                setUserScrolled(true);
              }}
              className={`relative flex-1 min-h-0 overflow-x-hidden ${
                isPlaying ? 'overflow-y-hidden' : 'overflow-y-auto'
              } px-3.5 py-[38%] flex flex-col ${sidebarAlignClass}`}
              style={{
                gap: `${sidebarGap}px`,
                fontFamily: karaoke.fontFamily,
                maskImage:
                  karaoke.scrollVignette !== false
                    ? 'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.18) 10%, black 22%, black 78%, rgba(0,0,0,0.18) 90%, transparent 100%)'
                    : undefined,
                WebkitMaskImage:
                  karaoke.scrollVignette !== false
                    ? 'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.18) 10%, black 22%, black 78%, rgba(0,0,0,0.18) 90%, transparent 100%)'
                    : undefined,
              }}
            >
              {lyricsLoading ? (
                <div className="py-12 mx-auto flex flex-col items-center gap-2 text-xs text-white/55">
                  <RefreshCw size={18} className="animate-spin" style={{ color: 'var(--accent)' }} />
                  <span>Syncing .LRC...</span>
                </div>
              ) : sessionLyricsDisabled && track ? (
                <div className="py-8 px-2 mx-auto text-center space-y-3">
                  <EyeOff size={20} className="mx-auto text-white/45" />
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-white/85">
                      Session Edit · Karaoke Off
                    </p>
                    <p className="text-[11px] text-white/50 leading-relaxed">
                      Add your own .LRC file or create one from plain text to enable karaoke on this session edit.
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleImportSidebarLrc()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[11px] font-semibold bg-white text-[#0a0b0e] hover:bg-white/90 transition"
                    >
                      <Upload size={12} />
                      <span>Import Local .LRC</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openLrcCreator(track.id)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[11px] font-medium bg-white/[0.08] hover:bg-white/[0.14] text-white border border-white/10 transition"
                    >
                      <Wand2 size={12} />
                      <span>Create .LRC from Text</span>
                    </button>
                  </div>
                </div>
              ) : !currentLyrics || timeline.lines.length === 0 ? (
                <div className="py-10 px-2 mx-auto text-center space-y-3">
                  <Sparkles size={22} className="mx-auto text-white/40" />
                  <p className="text-xs text-white/55 leading-relaxed">
                    No synced lyrics loaded yet.
                  </p>
                  {track && (
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => openLyricsSync(track.id)}
                        className="px-4 py-1.5 rounded-full text-[11px] font-semibold bg-white text-[#0a0b0e] hover:bg-white/90 transition"
                      >
                        Sync from juicewrld.io
                      </button>
                      <button
                        type="button"
                        onClick={() => openLrcCreator(track.id)}
                        className="px-4 py-1.5 rounded-full text-[11px] font-medium bg-white/[0.08] hover:bg-white/[0.14] text-white transition"
                      >
                        Create .LRC from Text
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {karaoke.showInstrumentalDots !== false && timeline.breaks.some((b) => b.afterLineIndex === -1) && (
                    <div className={focus.breakId === 'intro' ? 'w-full' : 'w-full h-0 overflow-hidden'}>
                      <InstrumentalDots
                        ref={(el) => {
                          dotRefs.current.intro = el;
                        }}
                        compact
                        align="center"
                      />
                    </div>
                  )}

                  {timeline.lines.map((line, idx) => {
                    const isActive = idx === focus.lineIndex && !focus.breakId;
                    const focusIdx = focus.lineIndex >= 0 ? focus.lineIndex : 0;
                    const isPast = focus.lineIndex >= 0 && (idx < focusIdx || (idx === focusIdx && Boolean(focus.breakId)));
                    const distance = Math.abs(idx - focusIdx);
                    const pastOp = karaoke.pastLineOpacity ?? 0.42;
                    const upcomingOp = karaoke.upcomingLineOpacity ?? 0.56;
                    let baseOpacity: number;
                    if (isActive) {
                      baseOpacity = 1;
                    } else if (karaoke.visibleLinesMode === '3-line' && !userScrolled) {
                      baseOpacity = distance === 1 ? (isPast ? pastOp : upcomingOp) : 0;
                    } else if (karaoke.visibleLinesMode === '5-line' && !userScrolled) {
                      baseOpacity =
                        distance === 1
                          ? (isPast ? pastOp : upcomingOp)
                          : distance === 2
                            ? (isPast ? pastOp * 0.65 : upcomingOp * 0.72)
                            : 0;
                    } else if (karaoke.visibleLinesMode === '7-line' && !userScrolled) {
                      baseOpacity =
                        distance === 1
                          ? (isPast ? pastOp : upcomingOp)
                          : distance === 2
                            ? (isPast ? pastOp * 0.72 : upcomingOp * 0.78)
                            : distance === 3
                              ? 0.24
                              : 0;
                    } else {
                      baseOpacity =
                        distance === 1
                          ? (isPast ? pastOp : upcomingOp)
                          : distance === 2
                            ? (isPast ? pastOp * 0.72 : upcomingOp * 0.78)
                            : distance === 3
                              ? 0.24
                              : 0.14;
                    }
                    const blurPx =
                      !isActive && (karaoke.transitionEffect === 'depth-blur' || karaoke.inactiveBlurPx > 0)
                        ? Math.min(1.6, Math.max(0.2, karaoke.inactiveBlurPx * 0.35 + (distance - 1) * 0.25))
                        : 0;
                    const afterBreak =
                      karaoke.showInstrumentalDots !== false
                        ? timeline.breaks.find((b) => b.afterLineIndex === idx)
                        : undefined;
                    const badgePad =
                      karaoke.activeBadge !== 'none'
                        ? karaoke.activeBadge === 'glow-bar'
                          ? 10
                          : 20
                        : 0;
                    const linePadX = Math.max(karaoke.activeCardStyle !== 'none' ? activePadX : 4, badgePad);

                    return (
                      <React.Fragment key={line.index}>
                        <div className="w-full flex" style={{ justifyContent: sidebarJustify }}>
                          <button
                            ref={(el) => {
                              lineRefs.current[idx] = el;
                            }}
                            type="button"
                            onClick={() => seek(line.startMs / 1000)}
                            className={`group relative w-fit max-w-full py-1.5 lyric-line-gpu lyric-balance cursor-pointer ${
                              sidebarAlign === 'left'
                                ? 'text-left'
                                : sidebarAlign === 'right'
                                  ? 'text-right'
                                  : 'text-center'
                            }`}
                            style={
                              {
                                textAlign: sidebarAlign,
                                paddingLeft: `${linePadX}px`,
                                paddingRight: `${linePadX}px`,
                                fontSize: `${sidebarFontSize}px`,
                                lineHeight: Math.min(1.42, karaoke.lineSpacing),
                                letterSpacing: `${karaoke.letterSpacingEm}em`,
                                textTransform: karaoke.textTransform,
                                fontWeight: karaoke.fontWeight,
                                '--base-op': baseOpacity.toFixed(3),
                                pointerEvents: baseOpacity <= 0.01 ? 'none' : 'auto',
                                filter: blurPx > 0.18 ? `blur(${blurPx.toFixed(1)}px)` : 'none',
                                transform: isActive
                                  ? `scale(${Math.min(1.045, karaoke.activeScale).toFixed(3)})`
                                  : karaoke.transitionEffect === 'kinetic-zoom'
                                    ? `scale(${Math.max(0.9, 1 - distance * 0.03).toFixed(3)})`
                                    : 'scale(1)',
                                transformOrigin: sidebarOrigin,
                                transitionProperty: 'transform, opacity, filter',
                                transitionDuration: `${sidebarTransitionMs}ms`,
                                transitionTimingFunction: sidebarEasing,
                                borderRadius: `${Math.min(18, karaoke.pillRadiusPx)}px`,
                                ...getActiveCardStyles(karaoke, isActive, activeColor, pillFill),
                                color: isActive ? activeColor : inactiveColor,
                                WebkitTextStroke:
                                  karaoke.outlineStrokePx > 0 && isActive
                                    ? `${Math.min(1.2, karaoke.outlineStrokePx)}px ${karaoke.strokeColor}`
                                    : undefined,
                                textShadow: isActive
                                  ? [
                                      karaoke.activeGlowPx > 0
                                        ? `0 0 ${Math.min(18, Math.round(karaoke.activeGlowPx * 0.55))}px var(--karaoke-glow)`
                                        : '',
                                      karaoke.dropShadowPx > 0
                                        ? `0 ${Math.round((karaoke.shadowOffsetY ?? 4) * 0.6)}px ${Math.min(16, karaoke.dropShadowPx)}px ${karaoke.shadowColor || 'rgba(0,0,0,0.75)'}`
                                        : '',
                                    ]
                                      .filter(Boolean)
                                      .join(', ') || 'none'
                                  : 'none',
                              } as React.CSSProperties
                            }
                          >
                            {!isActive && karaoke.showHoverTimestamps !== false && (
                              <span className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-mono text-white/85">
                                {formatDuration(line.startMs / 1000)}
                              </span>
                            )}
                            {isActive && karaoke.activeBadge === 'glow-bar' && (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute left-1.5 top-1.5 bottom-1.5 w-0.5 rounded-full"
                                style={{ background: wordColor, boxShadow: '0 0 10px var(--karaoke-glow)' }}
                              />
                            )}
                            {isActive && karaoke.activeBadge === 'flame' && (
                              <Flame
                                aria-hidden="true"
                                size={12}
                                className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-orange-400"
                                fill="currentColor"
                              />
                            )}
                            {isActive && karaoke.activeBadge === 'dot' && (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full"
                                style={{ background: wordColor, boxShadow: '0 0 8px var(--karaoke-glow)' }}
                              />
                            )}
                            {isActive && karaoke.activeBadge === 'eq-bars' && (
                              <BarChart2
                                aria-hidden="true"
                                size={12}
                                className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2"
                                style={{ color: wordColor }}
                              />
                            )}
                            {isActive && karaoke.activeBadge === 'sparkle' && (
                              <Sparkles
                                aria-hidden="true"
                                size={11.5}
                                className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2"
                                style={{ color: wordColor }}
                              />
                            )}
                            <span className="inline-flex items-center justify-center text-center max-w-full">
                              <span className="lyric-balance min-w-0 text-center">
                                <KaraokeLineContent
                                  rawText={line.text}
                                  lineIdx={idx}
                                  words={line.words}
                                  isActive={isActive}
                                  karaoke={karaoke}
                                  activeColor={activeColor}
                                  wordColor={wordColor}
                                  endStop={endStop}
                                  compact
                                />
                              </span>
                            </span>
                          </button>
                        </div>

                        {afterBreak && (
                          <div className={focus.breakId === afterBreak.id ? 'w-full' : 'w-full h-0 overflow-hidden'}>
                            <InstrumentalDots
                              ref={(el) => {
                                dotRefs.current[afterBreak.id] = el;
                              }}
                              compact
                              align="center"
                            />
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </>
              )}
            </div>

            {!isPlaying && userScrolled && timeline.lines.length > 0 && (
              <div className="absolute bottom-3 inset-x-0 flex justify-center pointer-events-none">
                <button
                  type="button"
                  onClick={() => {
                    userScrolledRef.current = false;
                    setUserScrolled(false);
                    const box = scrollRef.current;
                    const activeEl =
                      focus.breakId && dotRefs.current[focus.breakId]
                        ? dotRefs.current[focus.breakId]
                        : lineRefs.current[focus.lineIndex];
                    if (box && activeEl) {
                      const vRatio = (karaoke.verticalFocusPct ?? 46) / 100;
                      const desired = computeCenteredScrollTop(box, activeEl, vRatio);
                      springRef.current.snap(box.scrollTop);
                      box.scrollTo({ top: desired, behavior: 'smooth' });
                    }
                  }}
                  className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-xl border border-white/16 text-[10.5px] font-semibold text-white transition shadow-lg"
                >
                  <ArrowDown size={11} />
                  <span>Sync to Current</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: INLINE SONG INFO + EXPAND BUTTON */}
      {rightSidebarTab === 'info' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {!track ? (
            <div className="py-16 text-center text-xs text-white/45">
              Play a track to browse inline Song Info &amp; Snippets.
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => openSongInfo(track.id)}
                className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-full text-xs font-semibold bg-white text-[#0a0b0e] hover:bg-white/90 transition"
              >
                <span>Open Full Song Info</span>
                <ArrowUpRight size={14} />
              </button>

              {altTitles.length > 0 && (
                <div className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.07]">
                  <div className="text-[10px] uppercase tracking-wider text-white/45 mb-1">
                    Also Known As
                  </div>
                  <div className="text-xs text-white/80">{altTitles.join(' · ')}</div>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.07] space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/45">Era</span>
                  {eraCode ? (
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
                      className="font-semibold hover:underline cursor-pointer"
                      style={{ color: eraAccent }}
                    >
                      {eraCode}
                    </button>
                  ) : (
                    <span className="text-white/45">Untagged</span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white/45">Status</span>
                  {statusValue ? (
                    <button
                      type="button"
                      onClick={() =>
                        openTrackerWithFilter({
                          kind: 'status',
                          label: `Status: ${statusLabel || statusValue}`,
                          value: statusValue,
                          sortMode: 'oldest-recorded',
                        })
                      }
                      className="text-white capitalize hover:text-[var(--accent)] cursor-pointer"
                    >
                      {statusLabel || statusValue}
                    </button>
                  ) : (
                    <span className="text-white/45">Untagged</span>
                  )}
                </div>
                {recordedDate && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/45">Recorded</span>
                    <button
                      type="button"
                      onClick={() =>
                        openTrackerWithFilter({
                          kind: 'recordedDate',
                          label: `Recorded: ${recordedDate}`,
                          value: recordedIso || recordedDate,
                          dateText: recordedDate,
                          sortMode: 'oldest-recorded',
                        })
                      }
                      className="text-white hover:text-[var(--accent)] truncate cursor-pointer"
                    >
                      {recordedDate}
                    </button>
                  </div>
                )}
                {loadingJw && (
                  <div className="flex items-center gap-1.5 text-[10.5px] text-white/45 pt-1">
                    <RefreshCw size={11} className="animate-spin" /> Syncing metadata...
                  </div>
                )}
              </div>

              {officialNotes.length > 0 && (
                <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.07] space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                    Official Session Lore
                  </div>
                  {officialNotes.slice(0, 3).map((n, i) => (
                    <p key={i} className="text-xs text-white/75 leading-relaxed">
                      {n}
                    </p>
                  ))}
                </div>
              )}

              {genius && (
                <button
                  type="button"
                  onClick={() => openGeniusDrawer(genius)}
                  className="w-full p-3.5 rounded-xl bg-[#ffff64]/[0.06] hover:bg-[#ffff64]/[0.12] border border-[#ffff64]/20 text-left space-y-1 transition"
                >
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-[#ffff64]">
                    <BookOpen size={12} /> Genius Breakdown ({genius.annotations.length})
                  </div>
                  {genius.description && (
                    <p className="text-[11px] text-white/70 line-clamp-3">{genius.description}</p>
                  )}
                </button>
              )}

              {allSnippets.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                    Snippets ({allSnippets.length})
                  </div>
                  {allSnippets.slice(0, 2).map((s) => (
                    <SnippetPlayer key={s.id} snippet={s} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: UP NEXT QUEUE PREVIEW */}
      {rightSidebarTab === 'up-next' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-1.5">
          <div className="px-1 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/45">
            <span>Up Next ({upNextEntries.length})</span>
            {upNextEntries.length > 0 && (
              <span className="font-mono font-normal tabular-nums">
                {formatDuration(upNextEntries.reduce((acc, e) => acc + (e.track.duration || 0), 0))}
              </span>
            )}
          </div>
          {upNextEntries.length === 0 ? (
            <div className="py-16 px-4 text-center text-xs text-white/45">
              Queue ends after the current track. Right-click any song to add it.
            </div>
          ) : (
            upNextEntries.map(({ track: nextT, origin, queueIdx, forwardIdx, position }) => {
              const isFirst = position === 1;
              const tag =
                isFirst && origin === 'resume'
                  ? 'Next · Resume'
                  : isFirst && origin === 'repeat'
                    ? 'Next · Repeat'
                    : isFirst
                      ? 'Playing Next'
                      : origin === 'resume'
                        ? 'Resume'
                        : origin === 'repeat'
                          ? 'Repeat'
                          : null;
              return (
                <button
                  key={`${origin}-${nextT.id}-${queueIdx}-${forwardIdx ?? position}`}
                  type="button"
                  onClick={() => {
                    if (origin === 'resume' && forwardIdx !== undefined) {
                      void playForwardAtIndex(forwardIdx);
                    } else if (queueIdx >= 0) {
                      void playQueueAtIndex(queueIdx);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openContextMenu({ track: nextT, x: e.clientX, y: e.clientY });
                  }}
                  className={`group w-full flex items-center gap-2.5 p-2 rounded-xl text-left transition ${
                    isFirst ? 'bg-white/[0.06] hover:bg-white/[0.09]' : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-white/[0.06]">
                    <TrackCover track={nextT} iconSize={16} />
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                      <Play size={13} fill="white" className="text-white ml-0.5" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[10px] font-mono tabular-nums text-white/35 shrink-0">
                        {position}
                      </span>
                      <span className="text-xs font-semibold text-white truncate">{nextT.title}</span>
                    </div>
                    <div className="text-[10.5px] text-white/50 truncate">
                      {tag && (
                        <span
                          className="font-semibold mr-1"
                          style={{ color: isFirst ? 'var(--accent)' : 'rgba(255,255,255,0.65)' }}
                        >
                          {tag} ·
                        </span>
                      )}
                      {nextT.artist}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono tabular-nums text-white/45 shrink-0">
                    {formatDuration(nextT.duration)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
};
