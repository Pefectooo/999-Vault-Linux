import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Disc3,
  FolderPlus,
  Gamepad2,
  Infinity as InfinityIcon,
  Info,
  ListMusic,
  Maximize2,
  Pause,
  Play,
  Radio,
  Shuffle,
  TextQuote,
  TrendingUp,
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStatsStore } from '../stores/useStatsStore';
import { useRadioStore } from '../stores/useRadioStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { useXpStore } from '../stores/useXpStore';
import { fetchDailySong, fetchOnThisDaySongs } from '../api/juicewrldApi';
import { ERA_STATIONS, MOOD_STATIONS, getEraAccent } from '../constants/eras';
import { formatDuration, formatMinutes } from '../utils/format';
import { normalizeText } from '../utils/fuzzyMatch';
import { getLocalDateKey } from '../utils/statsHelpers';
import { buildAuthoritativeUpNext } from '../utils/queueHelpers';
import { TrackCover } from './TrackCover';
import { HomeCollectorStrip } from './HomeCollectorStrip';
import { HomeDailyAndAmbientBento } from './HomeDailyAndAmbientBento';
import type { AudioTrack, DailySongEntry, OnThisDayItem, RadioStation } from '../types';

const QUICK_RADIO_IDS = [
  'era-drfl',
  'era-gbgr',
  'era-out',
  'mood-dark',
  'mood-hype',
  'mood-surprise',
] as const;

export const HomeHub: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const addFoldersAndScan = useLibraryStore((s) => s.addFoldersAndScan);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const queueIds = usePlayerStore((s) => s.queueIds);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const forwardIds = usePlayerStore((s) => s.forwardIds);
  const repeat = usePlayerStore((s) => s.repeat);
  const autoQueueRefill = usePlayerStore((s) => s.autoQueueRefill);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const playQueueAtIndex = usePlayerStore((s) => s.playQueueAtIndex);
  const playForwardAtIndex = usePlayerStore((s) => s.playForwardAtIndex);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const setShuffle = usePlayerStore((s) => s.setShuffle);
  const toggleAutoQueueRefill = usePlayerStore((s) => s.toggleAutoQueueRefill);

  const totalSeconds = useStatsStore((s) => s.totalSeconds);
  const recentTrackIds = useStatsStore((s) => s.recentTrackIds);
  const trackPlays = useStatsStore((s) => s.trackPlays);

  const selectStation = useRadioStore((s) => s.selectStation);
  const resolveStationTracks = useRadioStore((s) => s.resolveStationTracks);
  const rightPanelPosition = useThemeStore((s) => s.layout.lyricsPanelPosition);

  const setActiveView = useUIStore((s) => s.setActiveView);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const setQueueOpen = useUIStore((s) => s.setQueueOpen);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const pushToast = useUIStore((s) => s.pushToast);

  const recentRailRef = useRef<HTMLDivElement | null>(null);
  const showHomeUpNext = rightPanelPosition === 'hidden';

  const dailyGrailRolls = useXpStore((s) => s.dailyGrailRolls);
  const rollDailyGrail = useXpStore((s) => s.rollDailyGrail);
  const customMixtapesCount = useXpStore((s) => s.customMixtapes.length);
  const todayGrailKey = getLocalDateKey();
  const todayGrail = dailyGrailRolls[todayGrailKey] ?? null;

  const [daily, setDaily] = useState<DailySongEntry | null>(null);
  const [onThisDay, setOnThisDay] = useState<OnThisDayItem[]>([]);
  const [loadingApi, setLoadingApi] = useState(true);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoadingApi(true);
      const [d, otd] = await Promise.all([
        fetchDailySong().catch(() => null),
        fetchOnThisDaySongs(new Date()).catch(() => []),
      ]);
      if (!active) return;
      setDaily(d);
      setOnThisDay(otd);
      setLoadingApi(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? tracks[0] ?? null,
    [tracks, currentTrackId]
  );

  const trackById = useMemo(() => {
    const map = new Map<string, AudioTrack>();
    for (const t of tracks) map.set(t.id, t);
    return map;
  }, [tracks]);

  const upNextPreview = useMemo(
    () =>
      buildAuthoritativeUpNext({
        queueIds,
        queueIndex,
        forwardIds,
        repeat,
        tracksById: trackById,
        maxItems: 4,
      }),
    [queueIds, queueIndex, forwardIds, repeat, trackById]
  );

  const totalUpNextCount = useMemo(
    () =>
      buildAuthoritativeUpNext({
        queueIds,
        queueIndex,
        forwardIds,
        repeat,
        tracksById: trackById,
        maxItems: 200,
      }).length,
    [queueIds, queueIndex, forwardIds, repeat, trackById]
  );

  const recentTracks = useMemo(() => {
    const fromHistory: AudioTrack[] = [];
    for (const id of recentTrackIds) {
      const found = trackById.get(id);
      if (found) fromHistory.push(found);
      if (fromHistory.length >= 12) break;
    }
    if (fromHistory.length > 0) return { items: fromHistory, isFallback: false };
    const fallback = [...tracks].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)).slice(0, 12);
    return { items: fallback, isFallback: true };
  }, [recentTrackIds, trackById, tracks]);

  const quickRadios = useMemo(() => {
    const all = [...ERA_STATIONS, ...MOOD_STATIONS];
    return QUICK_RADIO_IDS.map((id) => all.find((s) => s.id === id)).filter(
      (s): s is RadioStation => Boolean(s)
    );
  }, []);

  const topVerifiedTracks = useMemo(() => {
    return Object.entries(trackPlays)
      .filter(([, count]) => count > 0)
      .map(([id, count]) => ({ track: trackById.get(id), count }))
      .filter((row): row is { track: AudioTrack; count: number } => Boolean(row.track))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [trackPlays, trackById]);

  const findLocalMatch = (juicewrldId?: string, title?: string): AudioTrack | undefined => {
    if (juicewrldId) {
      const exact = tracks.find((t) => t.juicewrldId === juicewrldId);
      if (exact) return exact;
    }
    if (title) {
      const norm = normalizeText(title);
      if (norm) {
        return tracks.find(
          (t) => normalizeText(t.title) === norm || normalizeText(t.fileName) === norm
        );
      }
    }
    return undefined;
  };

  const losslessPct =
    tracks.length > 0
      ? Math.round(
          (tracks.filter(
            (t) =>
              t.lossless ||
              /\.(flac|wav|alac|aiff|aif)$/i.test(t.fileName || t.filePath || '')
          ).length /
            tracks.length) *
            100
        )
      : 0;
  const taggedEraPct =
    tracks.length > 0
      ? Math.round((tracks.filter((t) => Boolean(t.eraCode)).length / tracks.length) * 100)
      : 0;
  const lyricsPct =
    tracks.length > 0
      ? Math.round((tracks.filter((t) => t.hasSyncedLyrics).length / tracks.length) * 100)
      : 0;

  const dailyLocal = daily
    ? findLocalMatch(daily.song?.id, daily.song?.title ?? daily.title)
    : undefined;
  const todayLabel = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const heroEraAccent = currentTrack?.eraCode ? getEraAccent(currentTrack.eraCode) : null;

  const handleShuffleVault = () => {
    if (tracks.length === 0) {
      void addFoldersAndScan();
      return;
    }
    setShuffle(true);
    const pick = tracks[Math.floor(Math.random() * tracks.length)]!;
    void playTrack(pick, tracks);
  };

  const handleLaunchRadio = (station: RadioStation) => {
    selectStation(station.id);
    const matched = resolveStationTracks(station, tracks);
    if (matched.length === 0) {
      setActiveView('radio');
      pushToast(
        `${station.shortName} Radio`,
        'No local matches yet — scan folders or inspect rules.',
        'info'
      );
      return;
    }
    const shuffled = [...matched].sort(() => Math.random() - 0.5);
    setShuffle(true);
    void playTrack(shuffled[0]!, shuffled, station.id);
    pushToast(`Playing ${station.shortName}`, `${matched.length} local tracks queued.`, 'success');
  };

  const handleRollDailyGrail = () => {
    const rolled = rollDailyGrail(tracks, trackPlays);
    if (rolled) {
      pushToast('Daily Grail Rolled', rolled.trackTitle, 'success');
    }
  };

  return (
    <div className="@container h-full overflow-y-auto px-5 md:px-7 py-5 space-y-6 pb-12">
      {/* Band 1: Live Collector Profile, Level, Prestige, Streak & Daily Quests */}
      <HomeCollectorStrip />

      {/* Band 2: Editorial Bento Hero Stage (expands full width when right sidebar already hosts Up Next) */}
      <section
        aria-label="Now Spinning and Up Next"
        className="grid grid-cols-1 @4xl:grid-cols-12 gap-5 items-stretch"
      >
        {/* Now Spinning Editorial Hero */}
        <div
          onContextMenu={(e) => {
            if (!currentTrack) return;
            e.preventDefault();
            openContextMenu({ track: currentTrack, x: e.clientX, y: e.clientY });
          }}
          className={`${showHomeUpNext ? '@4xl:col-span-7' : '@4xl:col-span-12'} vault-glass rounded-[calc(var(--radius-ui)+8px)] border border-white/[0.08] p-5 flex flex-col justify-between gap-4 relative overflow-hidden`}
          style={{
            background:
              'linear-gradient(128deg, color-mix(in srgb, var(--bg-aura-1) 20%, rgba(16,17,24,0.68)) 0%, rgba(11,12,17,0.78) 58%, color-mix(in srgb, var(--bg-aura-2) 14%, rgba(9,10,14,0.82)) 100%)',
          }}
        >
          <div className="flex flex-col @lg:flex-row items-start @lg:items-center gap-5 min-w-0">
            <div
              className="w-24 h-24 @xl:w-32 @xl:h-32 rounded-2xl overflow-hidden bg-white/[0.05] border border-white/[0.1] shrink-0"
              style={{ boxShadow: 'var(--artwork-shadow)' }}
            >
              <TrackCover
                track={currentTrack}
                src={!currentTrack ? daily?.song?.cover : null}
                title={currentTrack?.title ?? daily?.title ?? '999'}
                iconSize={40}
                loading="eager"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/60 mb-1">
                {currentTrack && currentTrackId === currentTrack.id && isPlaying
                  ? 'Now Spinning'
                  : currentTrack
                    ? 'Ready on Deck'
                    : '999 Vault Desktop'}
              </div>

              <h1
                className="text-2xl @2xl:text-[28px] font-bold tracking-tight text-white leading-tight break-words"
                style={{ textWrap: 'balance' }}
              >
                {currentTrack ? currentTrack.title : 'Your Local 999 Archive'}
              </h1>

              {/* Clean unboxed metadata row */}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs @lg:text-[13px] text-white/75">
                {currentTrack ? (
                  <>
                    <span className="truncate max-w-[240px]">{currentTrack.artist}</span>
                    {currentTrack.eraCode && (
                      <>
                        <span aria-hidden="true" className="text-white/25">·</span>
                        <span
                          className="font-semibold"
                          style={{ color: heroEraAccent ?? 'var(--accent)' }}
                        >
                          {currentTrack.eraCode}
                        </span>
                      </>
                    )}
                    {currentTrack.codec && (
                      <>
                        <span aria-hidden="true" className="text-white/25">·</span>
                        <span className="font-mono text-xs text-white/60">
                          {currentTrack.codec}
                        </span>
                      </>
                    )}
                    {currentTrack.duration > 0 && (
                      <>
                        <span aria-hidden="true" className="text-white/25">·</span>
                        <span className="font-mono tabular-nums text-xs text-white/60">
                          {formatDuration(currentTrack.duration)}
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  <span>
                    Scan your local audio folders to organize eras, lossless masters, and synced .LRC karaoke.
                  </span>
                )}
              </div>

              {/* Primary + Secondary Action Controls */}
              <div className="flex flex-wrap items-center gap-2 mt-4">
                {currentTrack ? (
                  <button
                    type="button"
                    onClick={() =>
                      currentTrackId === currentTrack.id
                        ? void togglePlayPause()
                        : void playOrToggleTrack(currentTrack, tracks)
                    }
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold bg-white text-[#0a0b0e] hover:bg-white/90 transition active:scale-[0.98] whitespace-nowrap"
                  >
                    {currentTrackId === currentTrack.id && isPlaying ? (
                      <>
                        <Pause size={14} fill="currentColor" /> Pause
                      </>
                    ) : (
                      <>
                        <Play size={14} fill="currentColor" /> Play Track
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void addFoldersAndScan()}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold transition hover:brightness-110 active:scale-[0.98] whitespace-nowrap"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast, #0b0c10)' }}
                  >
                    <FolderPlus size={14} /> Scan Music Folder
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleShuffleVault}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-white transition whitespace-nowrap"
                >
                  <Shuffle size={13} /> Shuffle
                </button>

                <button
                  type="button"
                  onClick={() => setKaraokeOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-medium text-white transition whitespace-nowrap"
                >
                  <Maximize2 size={13} /> Fullscreen
                </button>

                <button
                  type="button"
                  onClick={() => (currentTrack ? openSongInfo(currentTrack.id) : setActiveView('library'))}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] text-xs font-medium text-white/80 hover:text-white transition whitespace-nowrap"
                >
                  <Info size={13} /> {currentTrack ? 'Track Info' : 'Browse Vault'}
                </button>
              </div>
            </div>
          </div>

          {/* Crisp Hairline Vault Snapshot KPI Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3.5 border-t border-white/[0.08]">
            <div>
              <div className="text-[11px] font-medium text-white/60">Vault Files</div>
              <div className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
                {tracks.length.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-white/60">
                {losslessPct > 0 ? 'Lossless' : 'Tagged Eras'}
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-emerald-400 mt-0.5">
                {losslessPct > 0 ? losslessPct : taggedEraPct}%
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-white/60">Synced Lyrics</div>
              <div className="text-lg font-bold font-mono tabular-nums text-sky-400 mt-0.5">
                {lyricsPct}%
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-white/60">Listening Time</div>
              <div
                className="text-lg font-bold font-mono tabular-nums mt-0.5"
                style={{ color: 'var(--accent)' }}
              >
                {formatMinutes(totalSeconds)}
              </div>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Authoritative Up Next Queue Preview (only when right sidebar is hidden) */}
        {showHomeUpNext && (
        <div className="@4xl:col-span-5 vault-glass rounded-[calc(var(--radius-ui)+8px)] border border-white/[0.08] p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ListMusic size={15} style={{ color: 'var(--accent)' }} />
                <h2 className="text-[15px] font-bold text-white tracking-tight">Up Next</h2>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 font-mono tabular-nums">
                {totalUpNextCount > 0
                  ? `${totalUpNextCount} upcoming ${totalUpNextCount === 1 ? 'track' : 'tracks'}`
                  : 'Queue standby'}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleAutoQueueRefill}
                title={
                  autoQueueRefill
                    ? 'Auto-Refill Queue is On (adds smart tracks when queue ends)'
                    : 'Enable Auto-Refill Queue'
                }
                aria-pressed={autoQueueRefill}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition inline-flex items-center gap-1 whitespace-nowrap ${
                  autoQueueRefill
                    ? 'bg-white/[0.11] border-[var(--accent)]/50 text-white'
                    : 'bg-white/[0.04] border-white/[0.07] text-[var(--text-muted)] hover:text-white'
                }`}
              >
                <InfinityIcon
                  size={13}
                  style={autoQueueRefill ? { color: 'var(--accent)' } : undefined}
                />
                <span>Refill</span>
              </button>

              <button
                type="button"
                onClick={() => setQueueOpen(true)}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-white transition whitespace-nowrap"
              >
                Full Queue
              </button>
            </div>
          </div>

          {upNextPreview.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6 px-4 gap-3">
              <div className="text-xs text-[var(--text-secondary)] max-w-[260px] leading-relaxed">
                No tracks queued after the current song. Spin a shuffled vault session or launch a smart radio below.
              </div>
              <button
                type="button"
                onClick={handleShuffleVault}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-white transition inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Shuffle size={13} /> Shuffle Vault Queue
              </button>
            </div>
          ) : (
            <div className="flex-1 divide-y divide-white/[0.05]">
              {upNextPreview.map((item) => {
                const accent = getEraAccent(item.track.eraCode);
                return (
                  <button
                    key={`${item.origin}-${item.position}-${item.track.id}`}
                    type="button"
                    onClick={() => {
                      if (item.origin === 'resume' && item.forwardIdx !== undefined) {
                        void playForwardAtIndex(item.forwardIdx);
                      } else if (item.queueIdx >= 0) {
                        void playQueueAtIndex(item.queueIdx);
                      } else {
                        void playTrack(item.track, tracks);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openContextMenu({ track: item.track, x: e.clientX, y: e.clientY });
                    }}
                    className="group w-full flex items-center gap-3 py-2.5 px-2 rounded-xl hover:bg-white/[0.05] text-left transition"
                  >
                    <span className="w-5 text-right font-mono tabular-nums text-[11px] text-[var(--text-muted)] shrink-0">
                      {item.position}
                    </span>

                    <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-white/[0.05] shrink-0">
                      <TrackCover track={item.track} iconSize={15} />
                      <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                        <Play size={13} fill="currentColor" className="ml-0.5" />
                      </div>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate group-hover:text-[var(--accent)] transition">
                        {item.track.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate flex items-center gap-1.5 mt-0.5">
                        <span className="truncate">{item.track.artist}</span>
                        {item.track.eraCode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0" style={{ color: accent }}>
                              {item.track.eraCode}
                            </span>
                          </>
                        )}
                        {item.origin === 'resume' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-sky-300 shrink-0">Resume</span>
                          </>
                        )}
                        {item.origin === 'repeat' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-300 shrink-0">Loop</span>
                          </>
                        )}
                      </div>
                    </div>

                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                      {formatDuration(item.track.duration)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        )}
      </section>

      {/* Band 3A: Recently Played / Recently Added Shelf (promoted near top fold with arrows + edge fade) */}
      <section aria-label="Recently Played">
        <div className="flex items-center justify-between mb-3 gap-3">
          <div className="flex items-center gap-2">
            <Clock size={16} style={{ color: 'var(--accent)' }} />
            <h2 className="text-[15px] font-bold text-white tracking-tight">
              {recentTracks.isFallback ? 'Recently Added' : 'Recently Played'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {recentTracks.items.length > 3 && (
              <div className="hidden sm:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => recentRailRef.current?.scrollBy({ left: -340, behavior: 'smooth' })}
                  className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] text-white/75 hover:text-white transition"
                  aria-label="Scroll Recently Played left"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => recentRailRef.current?.scrollBy({ left: 340, behavior: 'smooth' })}
                  className="h-7 w-7 inline-flex items-center justify-center rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] text-white/75 hover:text-white transition"
                  aria-label="Scroll Recently Played right"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
            {tracks.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveView('library')}
                className="inline-flex items-center gap-1 text-xs font-medium text-white/75 hover:text-white transition whitespace-nowrap"
              >
                All Tracks <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>

        {recentTracks.items.length === 0 ? (
          <div className="p-5 vault-glass rounded-2xl border border-white/[0.08] text-xs text-white/65 flex items-center justify-between gap-3">
            <span>Scan a local folder to populate your listening shelf.</span>
            <button
              type="button"
              onClick={() => void addFoldersAndScan()}
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0"
              style={{ background: 'var(--accent)', color: 'var(--accent-contrast, #0b0c10)' }}
            >
              Add Folder
            </button>
          </div>
        ) : (
          <div
            ref={recentRailRef}
            className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2 pr-8"
            style={{
              maskImage: 'linear-gradient(to right, black 0%, black 93%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to right, black 0%, black 93%, transparent 100%)',
            }}
          >
            {recentTracks.items.map((track) => {
              const active = currentTrackId === track.id;
              const accent = getEraAccent(track.eraCode);
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => void playOrToggleTrack(track, tracks)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openContextMenu({ track, x: e.clientX, y: e.clientY });
                  }}
                  className={`group w-[158px] shrink-0 p-2.5 rounded-2xl vault-glass border text-left transition duration-150 hover:-translate-y-0.5 ${
                    active
                      ? 'border-[var(--accent)]/60 bg-white/[0.07]'
                      : 'border-white/[0.07] hover:border-white/[0.18]'
                  }`}
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden bg-white/[0.05] mb-2.5">
                    <TrackCover track={track} iconSize={28} />
                    <div
                      className={`absolute bottom-2 right-2 w-8 h-8 rounded-full flex items-center justify-center shadow-lg transition bg-white text-[#0a0b0e] ${
                        active
                          ? 'opacity-100 scale-100'
                          : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
                      }`}
                    >
                      {active && isPlaying ? (
                        <Pause size={13} fill="currentColor" />
                      ) : (
                        <Play size={13} fill="currentColor" className="ml-0.5" />
                      )}
                    </div>
                  </div>
                  <div className="text-xs font-semibold text-white truncate">{track.title}</div>
                  <div className="text-[11px] text-white/60 truncate mt-0.5 flex items-center gap-1">
                    <span className="truncate">{track.artist}</span>
                    {track.eraCode && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0 font-medium" style={{ color: accent }}>
                          {track.eraCode}
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Band 3B: Unified Daily Vault (Song of the Day + Grail Roll + On This Day) & Compact Ambient Bar */}
      <HomeDailyAndAmbientBento
        todayLabel={todayLabel}
        loadingApi={loadingApi}
        daily={daily}
        dailyLocal={dailyLocal}
        onThisDay={onThisDay}
        todayGrail={todayGrail}
        tracks={tracks}
        trackById={trackById}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        findLocalMatch={findLocalMatch}
        onPlayOrToggleTrack={(tr, list) => void playOrToggleTrack(tr, list)}
        onPlayTrack={(tr, list) => void playTrack(tr, list)}
        onRollDailyGrail={handleRollDailyGrail}
      />

      {/* Band 4B: Quick Era & Mood Radios + Top Verified Plays */}
      <section
        aria-label="Quick Radios and Top Plays"
        className="grid grid-cols-1 @4xl:grid-cols-12 gap-5 items-stretch"
      >
        {/* Left 7 Cols: Quick Era & Mood Radios */}
        <div className="@4xl:col-span-7 vault-glass rounded-[calc(var(--radius-ui)+6px)] border border-white/[0.08] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio size={15} style={{ color: 'var(--accent)' }} />
              <h2 className="text-[15px] font-bold text-white tracking-tight">
                Quick Era &amp; Mood Radios
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('radio')}
              className="inline-flex items-center gap-1 text-xs font-medium text-white/75 hover:text-white transition whitespace-nowrap"
            >
              All Stations <ArrowRight size={12} />
            </button>
          </div>

          <div className="grid grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-3 gap-3 flex-1">
            {quickRadios.map((station) => {
              const count = resolveStationTracks(station, tracks).length;
              return (
                <button
                  key={station.id}
                  type="button"
                  onClick={() => handleLaunchRadio(station)}
                  className="group p-3.5 rounded-xl border border-white/[0.08] hover:border-white/[0.2] text-left transition duration-150 hover:-translate-y-0.5 flex items-center justify-between gap-2.5"
                  style={{
                    background: `linear-gradient(130deg, ${station.gradientFrom}bf 0%, ${station.gradientTo}dd 100%)`,
                  }}
                >
                  <div className="min-w-0">
                    <div
                      className="text-[10.5px] font-medium truncate"
                      style={{ color: station.accent }}
                    >
                      {station.kind === 'era' ? station.dateSpan : 'Smart Mood'}
                    </div>
                    <div className="text-sm font-bold text-white truncate mt-0.5">
                      {station.shortName}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-white/70 mt-0.5">
                      {count.toLocaleString()} {count === 1 ? 'track' : 'tracks'}
                    </div>
                  </div>
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition group-hover:scale-105"
                    style={{
                      background: `${station.accent}28`,
                      color: station.accent,
                      border: `1px solid ${station.accent}45`,
                    }}
                  >
                    <Play size={13} fill="currentColor" className="ml-0.5" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right 5 Cols: Top Verified Plays */}
        <div className="@4xl:col-span-5 vault-glass rounded-[calc(var(--radius-ui)+6px)] border border-white/[0.08] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp size={15} style={{ color: 'var(--accent)' }} />
                <h2 className="text-[15px] font-bold text-white tracking-tight">
                  Top Verified Plays
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveView('stats')}
                className="inline-flex items-center gap-1 text-xs font-medium text-white/75 hover:text-white transition whitespace-nowrap"
              >
                Full Stats <ArrowRight size={12} />
              </button>
            </div>

            {topVerifiedTracks.length === 0 ? (
              <div className="py-5 text-xs text-white/65 leading-relaxed">
                No verified plays yet. Listen past{' '}
                <span className="text-white font-semibold">70%</span> of a track without skipping forward to log verified plays.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {topVerifiedTracks.map(({ track, count }, idx) => {
                  const isCurrent = currentTrackId === track.id;
                  const accent = getEraAccent(track.eraCode);
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => void playOrToggleTrack(track, tracks)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openContextMenu({ track, x: e.clientX, y: e.clientY });
                      }}
                      className={`group w-full flex items-center gap-2.5 py-2 px-2 rounded-lg hover:bg-white/[0.05] transition text-left ${
                        isCurrent ? 'bg-white/[0.06]' : ''
                      }`}
                    >
                      <span className="w-4 text-right font-mono tabular-nums text-[11px] font-semibold text-white/60">
                        {idx + 1}
                      </span>
                      <div className="relative w-8 h-8 rounded-md overflow-hidden bg-white/[0.05] shrink-0">
                        <TrackCover track={track} iconSize={13} />
                        <div
                          className={`absolute inset-0 bg-black/50 flex items-center justify-center text-white transition ${
                            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          {isCurrent && isPlaying ? (
                            <Pause size={12} fill="currentColor" />
                          ) : (
                            <Play size={12} fill="currentColor" className="ml-0.5" />
                          )}
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div
                          className="text-xs font-semibold truncate"
                          style={{ color: isCurrent ? 'var(--accent)' : '#ffffff' }}
                        >
                          {track.title}
                        </div>
                        <div className="text-[10.5px] text-white/60 truncate flex items-center gap-1">
                          <span className="truncate">{track.artist}</span>
                          {track.eraCode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="shrink-0" style={{ color: accent }}>
                                {track.eraCode}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-white/80 shrink-0">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Band 5: Dedicated Slim Creative Studios Quick-Launch Row */}
      <section
        aria-label="Creative Studios"
        className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        <button
          type="button"
          onClick={() => setActiveView('mixtapes')}
          className="vault-glass flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-white/[0.08] hover:border-white/[0.18] hover:bg-white/[0.06] text-left transition"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Disc3 size={16} style={{ color: 'var(--accent)' }} className="shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">999 Tape Deck</div>
              <div className="text-[11px] font-mono tabular-nums text-white/60 truncate">
                {customMixtapesCount} saved mixtapes
              </div>
            </div>
          </div>
          <ArrowRight size={13} className="text-white/45 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => setActiveView('bar-finder')}
          className="vault-glass flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-white/[0.08] hover:border-white/[0.18] hover:bg-white/[0.06] text-left transition"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <TextQuote size={16} style={{ color: 'var(--accent)' }} className="shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">Bar Finder</div>
              <div className="text-[11px] text-white/60 truncate">Search local .LRC lyrics</div>
            </div>
          </div>
          <ArrowRight size={13} className="text-white/45 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => setActiveView('games')}
          className="vault-glass flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-white/[0.08] hover:border-white/[0.18] hover:bg-white/[0.06] text-left transition"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Gamepad2 size={16} style={{ color: 'var(--accent)' }} className="shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">Vault Bingo &amp; Arena</div>
              <div className="text-[11px] text-white/60 truncate">Weekly 5×5 &amp; Grail Battles</div>
            </div>
          </div>
          <ArrowRight size={13} className="text-white/45 shrink-0" />
        </button>
      </section>
    </div>
  );
};
