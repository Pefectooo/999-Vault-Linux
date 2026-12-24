import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Pause,
  Shuffle,
  Maximize2,
  Search,
  Calendar,
  Sparkles,
  Info,
  FolderPlus,
  RefreshCw,
  Clock,
  Radio,
  Flame,
  TrendingUp,
  Tag,
  ArrowRight,
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStatsStore } from '../stores/useStatsStore';
import { useRadioStore } from '../stores/useRadioStore';
import { useUIStore } from '../stores/useUIStore';
import { fetchDailySong, fetchOnThisDaySongs } from '../api/juicewrldApi';
import { ERA_STATIONS, MOOD_STATIONS, getEraAccent } from '../constants/eras';
import { formatMinutes } from '../utils/format';
import { normalizeText } from '../utils/fuzzyMatch';
import { computeListeningStreaks } from '../utils/statsHelpers';
import { TrackCover } from './TrackCover';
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
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const setShuffle = usePlayerStore((s) => s.setShuffle);

  const totalSeconds = useStatsStore((s) => s.totalSeconds);
  const totalPlays = useStatsStore((s) => s.totalPlays);
  const recentTrackIds = useStatsStore((s) => s.recentTrackIds);
  const trackPlays = useStatsStore((s) => s.trackPlays);
  const eraSeconds = useStatsStore((s) => s.eraSeconds);
  const dailyActivity = useStatsStore((s) => s.dailyActivity);

  const selectStation = useRadioStore((s) => s.selectStation);
  const resolveStationTracks = useRadioStore((s) => s.resolveStationTracks);

  const setActiveView = useUIStore((s) => s.setActiveView);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const setCommandSearchOpen = useUIStore((s) => s.setCommandSearchOpen);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const pushToast = useUIStore((s) => s.pushToast);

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

  const mostPlayedEra = useMemo(() => {
    const entries = Object.entries(eraSeconds).filter(([k, sec]) => k !== 'UNTAGGED' && sec > 0);
    if (entries.length === 0) return null;
    entries.sort((a, b) => b[1] - a[1]);
    return { code: entries[0]![0], seconds: entries[0]![1] };
  }, [eraSeconds]);

  const recentlyTaggedTracks = useMemo(() => {
    const tagged = tracks
      .filter((t) => Boolean(t.autoTaggedAt))
      .sort((a, b) => (b.autoTaggedAt ?? 0) - (a.autoTaggedAt ?? 0));
    const source = tagged.length > 0 ? tagged : [...tracks].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
    return { items: source.slice(0, 4), isTagged: tagged.length > 0 };
  }, [tracks]);

  const streaks = useMemo(() => computeListeningStreaks(dailyActivity), [dailyActivity]);

  const findLocalMatch = (juicewrldId?: string, title?: string): AudioTrack | undefined => {
    if (juicewrldId) {
      const exact = tracks.find((t) => t.juicewrldId === juicewrldId);
      if (exact) return exact;
    }
    if (title) {
      const norm = normalizeText(title);
      if (norm) {
        return tracks.find((t) => normalizeText(t.title) === norm || normalizeText(t.fileName) === norm);
      }
    }
    return undefined;
  };

  const losslessPct = tracks.length > 0 ? Math.round((tracks.filter((t) => t.lossless).length / tracks.length) * 100) : 0;
  const lyricsPct = tracks.length > 0 ? Math.round((tracks.filter((t) => t.hasSyncedLyrics).length / tracks.length) * 100) : 0;

  const dailyLocal = daily ? findLocalMatch(daily.song?.id, daily.song?.title ?? daily.title) : undefined;
  const todayLabel = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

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
      pushToast(`${station.shortName} Radio`, 'No local matches yet — scan folders or inspect rules.', 'info');
      return;
    }
    const shuffled = [...matched].sort(() => Math.random() - 0.5);
    setShuffle(true);
    void playTrack(shuffled[0]!, shuffled, station.id);
    pushToast(`Playing ${station.shortName}`, `${matched.length} local tracks queued.`, 'success');
  };

  return (
    <div className="@container h-full overflow-y-auto px-5 md:px-7 py-6 space-y-8 pb-12">
      {/* Hero Liquid Glass Card */}
      <section
        className="animate-stagger-in vault-glass rounded-[calc(var(--radius-ui)+10px)] border border-white/[0.08] p-6 md:p-7 relative overflow-hidden"
        style={{
          animationDelay: '0ms',
          background:
            'linear-gradient(125deg, color-mix(in srgb, var(--bg-aura-1) 20%, rgba(18,16,22,0.58)) 0%, rgba(11,12,17,0.68) 56%, color-mix(in srgb, var(--bg-aura-2) 14%, rgba(8,9,13,0.74)) 100%)',
          boxShadow: '0 24px 60px -28px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,255,255,0.1)',
        }}
      >
        <div className="grid grid-cols-1 @4xl:grid-cols-[minmax(0,1.5fr)_292px] gap-7 items-center">
          {/* Now Spinning Left */}
          <div
            onContextMenu={(e) => {
              if (!currentTrack) return;
              e.preventDefault();
              openContextMenu({ track: currentTrack, x: e.clientX, y: e.clientY });
            }}
            className="flex flex-col @lg:flex-row items-start @lg:items-center gap-6 min-w-0"
          >
            <div
              className="w-28 h-28 @xl:w-36 @xl:h-36 rounded-2xl overflow-hidden bg-white/[0.06] border border-white/[0.1] shrink-0"
              style={{ boxShadow: 'var(--artwork-shadow)' }}
            >
              <TrackCover
                track={currentTrack}
                src={!currentTrack ? daily?.song?.cover : null}
                title={currentTrack?.title ?? daily?.title ?? '999'}
                iconSize={44}
                loading="eager"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-mono uppercase tracking-[0.2em] mb-1.5 text-white/60">
                Now Spinning in 999 Vault
              </div>
              <h1 className="text-2xl @2xl:text-3xl font-bold tracking-tight text-white leading-tight break-words">
                {currentTrack ? currentTrack.title : '999 Vault Ready'}
              </h1>
              <p className="mt-1.5 text-xs @lg:text-sm text-[var(--text-secondary)] leading-relaxed max-w-xl">
                {currentTrack
                  ? `${currentTrack.artist}${currentTrack.eraCode ? ` · ${currentTrack.eraCode}` : ''}`
                  : 'Scan your local Linux audio folders to spin massive Juice WRLD libraries smoothly at 60–240 FPS.'}
              </p>

              <div className="flex flex-wrap items-center gap-2.5 mt-5">
                {currentTrack ? (
                  <button
                    type="button"
                    onClick={() => (currentTrackId === currentTrack.id ? void togglePlayPause() : void playOrToggleTrack(currentTrack, tracks))}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-bold bg-white text-[#0a0b0e] hover:bg-white/90 shadow-[0_6px_22px_rgba(0,0,0,0.35)] transition active:scale-[0.98]"
                  >
                    {currentTrackId === currentTrack.id && isPlaying ? (
                      <>
                        <Pause size={14} fill="currentColor" /> Pause Playback
                      </>
                    ) : (
                      <>
                        <Play size={14} fill="currentColor" /> Play
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void addFoldersAndScan()}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-bold transition hover:brightness-110 active:scale-[0.98]"
                    style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                  >
                    <FolderPlus size={14} /> Scan Music Folder
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleShuffleVault}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-white transition"
                >
                  <Shuffle size={13} /> Shuffle Vault
                </button>

                <button
                  type="button"
                  onClick={() => setKaraokeOpen(true)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.07] text-xs font-medium text-white transition"
                >
                  <Maximize2 size={13} /> Fullscreen
                </button>

                <button
                  type="button"
                  onClick={() => setCommandSearchOpen(true)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.06] text-xs font-medium text-[var(--text-secondary)] hover:text-white transition"
                >
                  <Search size={13} /> Command
                </button>
              </div>
            </div>
          </div>

          {/* Embedded Song of the Day Sub-Card */}
          <div
            onContextMenu={(e) => {
              if (!daily) return;
              e.preventDefault();
              if (dailyLocal) {
                openContextMenu({ track: dailyLocal, x: e.clientX, y: e.clientY });
              } else {
                openContextMenu({
                  catalogSong: {
                    id: daily.song.id,
                    title: daily.title,
                    era: daily.era,
                    url: daily.song.url,
                    subtitle: daily.song?.dates?.recorded?.text ?? daily.day,
                  },
                  x: e.clientX,
                  y: e.clientY,
                });
              }
            }}
            className="p-4 rounded-2xl bg-black/26 backdrop-blur-xl border border-white/[0.08] space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.18em]" style={{ color: 'var(--accent)' }}>
                <Sparkles size={12} /> Song of the Day
              </span>
              {daily?.era && (
                <span
                  className="px-2 py-0.5 rounded-full text-[9.5px] font-bold"
                  style={{ background: `${getEraAccent(daily.era)}28`, color: getEraAccent(daily.era) }}
                >
                  {daily.era}
                </span>
              )}
            </div>

            {daily ? (
              <>
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-white/[0.08]">
                    <TrackCover src={daily.song?.cover} eraCode={daily.era} title={daily.title} iconSize={20} loading="eager" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{daily.title}</div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {daily.song?.dates?.recorded?.text ?? daily.day}
                    </div>
                    <div className="text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                      {dailyLocal ? 'Matched in your vault' : 'Live from juicewrld.io'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (dailyLocal) {
                        void playOrToggleTrack(dailyLocal, tracks);
                      } else {
                        pushToast('Not in local vault', 'Inspect details or scan folder containing this track.', 'info');
                        openCatalogSongInfo(daily.song.id);
                      }
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full text-[11px] font-semibold bg-white text-[#0a0b0e] hover:bg-white/90 transition"
                  >
                    {dailyLocal && currentTrackId === dailyLocal.id && isPlaying ? (
                      <>
                        <Pause size={12} fill="currentColor" /> Pause
                      </>
                    ) : (
                      <>
                        <Play size={12} fill="currentColor" /> {dailyLocal ? 'Play Local' : 'Inspect'}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => (dailyLocal ? openSongInfo(dailyLocal.id) : openCatalogSongInfo(daily.song.id))}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-medium text-white transition"
                  >
                    <Info size={12} /> Inspect Details
                  </button>
                </div>
              </>
            ) : (
              <div className="py-5 text-xs text-[var(--text-muted)] flex items-center gap-2">
                {loadingApi ? <RefreshCw size={13} className="animate-spin" /> : null}
                <span>{loadingApi ? 'Fetching Song of the Day...' : 'Connect online for daily highlights.'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-6 pt-5 border-t border-white/[0.06]">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Vault Files</div>
            <div className="text-xl font-bold font-mono text-white mt-0.5">{tracks.length.toLocaleString()}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Lossless %</div>
            <div className="text-xl font-bold font-mono text-emerald-400 mt-0.5">{losslessPct}%</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Synced Lyrics %</div>
            <div className="text-xl font-bold font-mono text-sky-400 mt-0.5">{lyricsPct}%</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Listening Time</div>
            <div className="text-xl font-bold font-mono mt-0.5" style={{ color: 'var(--accent)' }}>
              {formatMinutes(totalSeconds)}
            </div>
          </div>
        </div>
      </section>

      {/* Strict On This Day Section */}
      <section className="animate-stagger-in" style={{ animationDelay: '70ms' }}>
        <div className="flex items-center justify-between mb-4 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Calendar size={17} style={{ color: 'var(--accent)' }} className="shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">On This Day — {todayLabel}</h2>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Exact recording &amp; release anniversaries on {todayLabel} across Juice WRLD&apos;s archive.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveView('tracker')}
            className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-white transition shrink-0"
          >
            Full Tracker <ArrowRight size={12} />
          </button>
        </div>

        {loadingApi && onThisDay.length === 0 ? (
          <div className="py-8 text-xs text-[var(--text-muted)] flex items-center gap-2">
            <RefreshCw size={14} className="animate-spin" /> Scanning exact {todayLabel} anniversaries from juicewrld.io...
          </div>
        ) : onThisDay.length === 0 ? (
          <div className="p-6 vault-glass rounded-2xl border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[var(--text-muted)]">
              No tracks were recorded or released on exact date <span className="text-white/80 font-medium">{todayLabel}</span> in previous years.
            </div>
            <button
              type="button"
              onClick={() => setActiveView('tracker')}
              className="px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-medium text-white shrink-0 transition"
            >
              Browse Timeline
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4 gap-3.5">
            {onThisDay.map((item) => {
              const local = findLocalMatch(item.song.id, item.song.title);
              const isCurrent = Boolean(local && currentTrackId === local.id);
              const accent = getEraAccent(item.song.era);
              return (
                <button
                  key={`${item.song.id}-${item.eventKind}`}
                  type="button"
                  onClick={() => {
                    if (local) void playOrToggleTrack(local, tracks);
                    else openCatalogSongInfo(item.song.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (local) {
                      openContextMenu({ track: local, x: e.clientX, y: e.clientY });
                    } else {
                      openContextMenu({
                        catalogSong: {
                          id: item.song.id,
                          title: item.song.title,
                          era: item.song.era,
                          url: item.song.url,
                          subtitle: `${item.eventKind} ${item.year} · ${item.dateText}`,
                        },
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }
                  }}
                  className={`group p-3.5 rounded-2xl vault-glass border text-left transition duration-200 hover:-translate-y-0.5 flex flex-col gap-3 ${
                    isCurrent ? 'border-[var(--accent)]/60 bg-white/[0.06]' : 'border-[var(--border-subtle)] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-white/[0.05] shrink-0">
                      <TrackCover src={item.song.cover} eraCode={item.song.era} title={item.song.title} iconSize={18} />
                      {local && (
                        <div
                          className={`absolute inset-0 bg-black/48 flex items-center justify-center text-white transition ${
                            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          {isCurrent && isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" className="ml-0.5" />}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white truncate group-hover:text-[var(--accent)] transition">
                        {item.song.title}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)] truncate mt-0.5">
                        {item.dateText}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                        item.eventKind === 'Released'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-white/[0.07] text-white/85'
                      }`}
                    >
                      {item.eventKind} {item.year}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {local && (
                        <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                          In Vault
                        </span>
                      )}
                      {item.song.era && (
                        <span
                          className="text-[9.5px] font-bold px-1.5 py-0.5 rounded"
                          style={{ background: `${accent}24`, color: accent }}
                        >
                          {item.song.era}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Recently Played (or Recently Added fallback) — Zero broken <img> icons */}
      <section className="animate-stagger-in" style={{ animationDelay: '140ms' }}>
        <div className="flex items-center justify-between mb-3.5 gap-3">
          <div className="flex items-center gap-2.5">
            <Clock size={17} style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-base font-bold text-white">
                {recentTracks.isFallback ? 'Recently Added' : 'Recently Played'}
              </h2>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                {recentTracks.isFallback
                  ? 'Newest local tracks indexed in your vault.'
                  : 'Pick right back up with one click.'}
              </p>
            </div>
          </div>
          {tracks.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveView('library')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-white transition"
            >
              All Tracks <ArrowRight size={12} />
            </button>
          )}
        </div>

        {recentTracks.items.length === 0 ? (
          <div className="p-5 vault-glass rounded-2xl border border-[var(--border-subtle)] text-xs text-[var(--text-muted)] flex items-center justify-between gap-3">
            <span>Scan a local folder to populate your recent listening shelf.</span>
            <button
              type="button"
              onClick={() => void addFoldersAndScan()}
              className="px-3.5 py-1.5 rounded-full text-[11px] font-semibold shrink-0"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              Add Folder
            </button>
          </div>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto pb-2.5">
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
                  className={`group w-[166px] shrink-0 p-3 rounded-2xl vault-glass border text-left transition duration-200 hover:-translate-y-0.5 ${
                    active ? 'border-[var(--accent)]/60 bg-white/[0.06]' : 'border-[var(--border-subtle)] hover:border-white/20'
                  }`}
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden bg-white/[0.05] mb-2.5">
                    <TrackCover track={track} iconSize={30} />
                    <div
                      className={`absolute bottom-2 right-2 w-8 h-8 rounded-full flex items-center justify-center shadow-lg transition bg-white text-[#0a0b0e] ${
                        active ? 'opacity-100 scale-100' : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
                      }`}
                    >
                      {active && isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" className="ml-0.5" />}
                    </div>
                  </div>
                  <div className="text-xs font-semibold text-white truncate">{track.title}</div>
                  <div className="flex items-center justify-between gap-1.5 mt-1">
                    <span className="text-[10.5px] text-[var(--text-muted)] truncate">{track.artist}</span>
                    {track.eraCode && (
                      <span
                        className="text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0"
                        style={{ background: `${accent}22`, color: accent }}
                      >
                        {track.eraCode}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Era & Mood Radios */}
      <section className="animate-stagger-in" style={{ animationDelay: '210ms' }}>
        <div className="flex items-center justify-between mb-3.5 gap-3">
          <div className="flex items-center gap-2.5">
            <Radio size={17} style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-base font-bold text-white">Quick Era &amp; Mood Radios</h2>
              <p className="text-[11.5px] text-[var(--text-muted)]">One-click local smart stations tuned to your vault.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveView('radio')}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-white transition"
          >
            All Stations <ArrowRight size={12} />
          </button>
        </div>

        <div className="grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 gap-3.5">
          {quickRadios.map((station) => {
            const count = resolveStationTracks(station, tracks).length;
            return (
              <button
                key={station.id}
                type="button"
                onClick={() => handleLaunchRadio(station)}
                className="group p-4 rounded-2xl border border-[var(--border-subtle)] hover:border-white/20 text-left transition duration-200 hover:-translate-y-0.5 flex items-center justify-between gap-3 relative overflow-hidden"
                style={{
                  background: `linear-gradient(125deg, ${station.gradientFrom}cc 0%, ${station.gradientTo}e6 100%)`,
                }}
              >
                <div className="min-w-0">
                  <div className="text-[9.5px] font-mono uppercase tracking-[0.14em] opacity-80" style={{ color: station.accent }}>
                    {station.kind === 'era' ? station.dateSpan : 'Smart Mood'}
                  </div>
                  <div className="text-sm font-bold text-white truncate mt-0.5">{station.shortName}</div>
                  <div className="text-[10.5px] text-white/55 mt-0.5 truncate">
                    {count.toLocaleString()} {count === 1 ? 'track' : 'tracks'} ready
                  </div>
                </div>
                <div
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition group-hover:scale-105"
                  style={{ background: `${station.accent}28`, color: station.accent, border: `1px solid ${station.accent}45` }}
                >
                  <Play size={14} fill="currentColor" className="ml-0.5" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Vault Highlights & Top Played */}
      <section className="animate-stagger-in grid grid-cols-1 @2xl:grid-cols-2 gap-4" style={{ animationDelay: '280ms' }}>
        <div className="vault-glass rounded-2xl border border-[var(--border-subtle)] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp size={16} style={{ color: 'var(--accent)' }} />
              <h3 className="text-sm font-bold text-white">Top Verified Plays</h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('stats')}
              className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-white transition"
            >
              Open Wrapped →
            </button>
          </div>

          {topVerifiedTracks.length === 0 ? (
            <div className="py-6 text-xs text-[var(--text-muted)] leading-relaxed">
              No verified plays yet. Plays count automatically once you listen through at least{' '}
              <span className="text-white/80 font-semibold">70%</span> of a track without skipping forward.
            </div>
          ) : (
            <div className="space-y-2">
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
                    className={`group w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.06] transition text-left ${
                      isCurrent ? 'bg-white/[0.06]' : ''
                    }`}
                  >
                    <span className="w-5 text-center font-mono text-xs font-bold text-[var(--text-muted)]">{idx + 1}</span>
                    <div className="relative w-9 h-9 rounded-lg overflow-hidden bg-white/[0.06] shrink-0">
                      <TrackCover track={track} iconSize={14} />
                      <div
                        className={`absolute inset-0 bg-black/50 flex items-center justify-center text-white transition ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isCurrent && isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" className="ml-0.5" />}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate" style={{ color: isCurrent ? 'var(--accent)' : '#ffffff' }}>
                        {track.title}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)] truncate flex items-center gap-1.5">
                        <span>{track.artist}</span>
                        {track.eraCode && (
                          <span className="text-[9px] font-bold px-1 rounded" style={{ background: `${accent}20`, color: accent }}>
                            {track.eraCode}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-white/75 shrink-0">{count} {count === 1 ? 'play' : 'plays'}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="vault-glass rounded-2xl border border-[var(--border-subtle)] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tag size={16} style={{ color: 'var(--accent)' }} />
              <h3 className="text-sm font-bold text-white">Vault Pulse</h3>
            </div>
            <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-orange-500/12 border border-orange-400/25 text-[10px] font-mono text-orange-300">
              <Flame size={11} /> {streaks.currentStreak}d streak
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.05]">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Top Era</div>
              <div
                className="text-sm font-bold mt-1 truncate"
                style={{ color: mostPlayedEra ? getEraAccent(mostPlayedEra.code) : '#ffffff' }}
              >
                {mostPlayedEra ? mostPlayedEra.code : '—'}
              </div>
              <div className="text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                {mostPlayedEra ? formatMinutes(mostPlayedEra.seconds) : 'Listen to unlock'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.05]">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Verified Plays</div>
              <div className="text-sm font-bold font-mono text-white mt-1">{totalPlays.toLocaleString()}</div>
              <div className="text-[10px] text-[var(--text-muted)] mt-0.5">70%+ anti-seek</div>
            </div>
          </div>

          <div>
            <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)] mb-2">
              {recentlyTaggedTracks.isTagged ? 'Recently Auto-Tagged' : 'Recently Indexed'}
            </div>
            {recentlyTaggedTracks.items.length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-2">No tracks indexed yet.</div>
            ) : (
              <div className="space-y-1.5">
                {recentlyTaggedTracks.items.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openSongInfo(t.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openContextMenu({ track: t, x: e.clientX, y: e.clientY });
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.05] text-left transition"
                  >
                    <span className="text-xs text-white/90 truncate">{t.title}</span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                      {t.eraCode || t.codec}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
