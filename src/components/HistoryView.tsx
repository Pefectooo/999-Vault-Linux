import React, { useMemo, useState } from 'react';
import {
  History,
  Play,
  RotateCcw,
  Search,
  Clock,
  Disc3,
  BarChart3,
  Info,
  Sparkles,
  Calendar,
} from 'lucide-react';
import { useStatsStore } from '../stores/useStatsStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';
import { ERA_STATIONS, getEraAccent } from '../constants/eras';
import { groupPlaysIntoSessions, type ListeningSession } from '../utils/historyAnalytics';
import { formatDuration, formatMinutes } from '../utils/format';
import { TrackCover } from './TrackCover';
import type { AudioTrack } from '../types';

type HistoryTimeframe = 'today' | '7d' | '30d' | 'all';

const ERA_NAME_MAP = new Map(
  ERA_STATIONS.flatMap((e) => (e.eraCode ? [[e.eraCode, e.name] as const] : []))
);

function getTimeframeCutoff(tf: HistoryTimeframe): number {
  const now = new Date();
  if (tf === 'all') return 0;
  if (tf === 'today') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  }
  const days = tf === '7d' ? 7 : 30;
  return Date.now() - days * 24 * 60 * 60 * 1000;
}

function formatSessionHeading(startedAt: number, endedAt: number): { dateLabel: string; timeRange: string } {
  const start = new Date(startedAt);
  const end = new Date(endedAt);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);

  const isSameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  let dateLabel: string;
  if (isSameDay(end, today)) {
    dateLabel = 'Today';
  } else if (isSameDay(end, yesterday)) {
    dateLabel = 'Yesterday';
  } else {
    dateLabel = end.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: end.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
    });
  }

  const startStr = start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const endStr = end.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const timeRange = startStr === endStr ? startStr : `${startStr} – ${endStr}`;
  return { dateLabel, timeRange };
}

export const HistoryView: React.FC = () => {
  const verifiedPlayLog = useStatsStore((s) => s.verifiedPlayLog);
  const tracks = useLibraryStore((s) => s.tracks);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const pushToast = useUIStore((s) => s.pushToast);

  const [search, setSearch] = useState('');
  const [eraFilter, setEraFilter] = useState<string>('ALL');
  const [timeframe, setTimeframe] = useState<HistoryTimeframe>('all');

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const availableEras = useMemo(() => {
    const set = new Set<string>();
    for (const entry of verifiedPlayLog) {
      const code = entry.eraCode || trackById.get(entry.trackId)?.eraCode;
      if (code) set.add(code);
    }
    return Array.from(set).sort();
  }, [verifiedPlayLog, trackById]);

  const filteredEntries = useMemo(() => {
    const cutoff = getTimeframeCutoff(timeframe);
    const q = search.trim().toLowerCase();
    return verifiedPlayLog.filter((entry) => {
      if (cutoff > 0 && entry.playedAt < cutoff) return false;
      const track = trackById.get(entry.trackId);
      const effectiveEra = entry.eraCode || track?.eraCode || null;
      if (eraFilter !== 'ALL' && effectiveEra !== eraFilter) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.artist.toLowerCase().includes(q) ||
        (effectiveEra && effectiveEra.toLowerCase().includes(q)) ||
        (track?.producers?.some((p) => p.name.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [verifiedPlayLog, timeframe, eraFilter, search, trackById]);

  const sessions = useMemo(() => groupPlaysIntoSessions(filteredEntries), [filteredEntries]);

  const totalFilteredSeconds = useMemo(
    () => filteredEntries.reduce((acc, e) => acc + Math.max(0, e.durationSec || 0), 0),
    [filteredEntries]
  );

  const handleReplaySession = (session: ListeningSession) => {
    const resolved: AudioTrack[] = [];
    for (const id of session.uniqueTrackIds) {
      const t = trackById.get(id);
      if (t) resolved.push(t);
    }
    if (resolved.length === 0) {
      pushToast('Session Unavailable', 'None of the tracks in this session are currently in your local library.', 'warning');
      return;
    }
    void playTrack(resolved[0]!, resolved);
    pushToast(
      'Replaying Session',
      `Queued ${resolved.length} track${resolved.length === 1 ? '' : 's'} in original order`,
      'success'
    );
  };

  return (
    <div className="h-full overflow-y-auto px-6 md:px-8 py-6 pb-24">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white flex items-center gap-2.5">
              <History size={24} style={{ color: 'var(--accent)' }} />
              <span>Listening History</span>
            </h1>
            <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1">
              Chronological playback timeline grouped into continuous sessions — replay any session in one click.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveView('stats')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs font-semibold text-white transition"
            >
              <BarChart3 size={13} style={{ color: 'var(--accent)' }} />
              <span>View Stats</span>
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-3 gap-3">
          <div className="vault-glass rounded-xl border px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Sessions</div>
            <div className="text-xl font-bold text-white mt-0.5 tabular-nums">{sessions.length}</div>
          </div>
          <div className="vault-glass rounded-xl border px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Verified Plays</div>
            <div className="text-xl font-bold text-white mt-0.5 tabular-nums">{filteredEntries.length}</div>
          </div>
          <div className="vault-glass rounded-xl border px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Session Runtime</div>
            <div className="text-xl font-bold text-white mt-0.5 tabular-nums">{formatMinutes(totalFilteredSeconds)}</div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="vault-glass rounded-2xl border p-3.5 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, artist, era, producer..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <select
            value={eraFilter}
            onChange={(e) => setEraFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white focus:outline-none focus:border-[var(--accent)]"
          >
            <option value="ALL" className="bg-[#111218]">All Eras</option>
            {availableEras.map((code) => (
              <option key={code} value={code} className="bg-[#111218]">
                {ERA_NAME_MAP.get(code) ?? code}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-0.5 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)]">
            {(
              [
                ['today', 'Today'],
                ['7d', '7D'],
                ['30d', '30D'],
                ['all', 'All'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTimeframe(key)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
                  timeframe === key ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {(search || eraFilter !== 'ALL' || timeframe !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setEraFilter('ALL');
                setTimeframe('all');
              }}
              className="text-[11px] text-[var(--text-muted)] hover:text-white px-2 py-1"
            >
              Clear
            </button>
          )}
        </div>

        {/* Sessions Timeline */}
        {sessions.length === 0 ? (
          <div className="vault-glass rounded-2xl border p-12 text-center space-y-2">
            <Sparkles size={26} className="mx-auto text-[var(--text-muted)] opacity-60" />
            <div className="text-sm font-semibold text-white">
              {verifiedPlayLog.length === 0 ? 'No listening history yet' : 'No matching plays found'}
            </div>
            <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
              {verifiedPlayLog.length === 0
                ? 'Tracks are logged automatically once you listen to at least 70% of a song.'
                : 'Try adjusting your search query, era filter, or timeframe.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {sessions.map((session) => {
              const { dateLabel, timeRange } = formatSessionHeading(session.startedAt, session.endedAt);
              const accent = session.dominantEra ? getEraAccent(session.dominantEra) : 'var(--accent)';
              const resolvedCount = session.uniqueTrackIds.filter((id) => trackById.has(id)).length;

              return (
                <section
                  key={session.id}
                  className="vault-glass rounded-2xl border overflow-hidden"
                >
                  {/* Session Header */}
                  <div
                    className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3"
                    style={{
                      background: `linear-gradient(90deg, color-mix(in srgb, ${accent} 10%, transparent), transparent 60%)`,
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: accent }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-white flex items-center gap-1.5">
                            <Calendar size={12} className="text-[var(--text-muted)]" />
                            <span>{dateLabel}</span>
                          </span>
                          <span className="text-xs font-mono text-[var(--text-secondary)] tabular-nums">
                            {timeRange}
                          </span>
                          {session.dominantEra && (
                            <span
                              className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded"
                              style={{
                                background: `color-mix(in srgb, ${accent} 20%, transparent)`,
                                color: accent,
                              }}
                            >
                              {session.dominantEra}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] tabular-nums flex items-center gap-2 mt-0.5">
                          <span>
                            {session.entries.length} play{session.entries.length === 1 ? '' : 's'} ·{' '}
                            {session.uniqueTrackIds.length} unique
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock size={10} />
                            {formatMinutes(session.totalSeconds)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={resolvedCount === 0}
                      onClick={() => handleReplaySession(session)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition disabled:opacity-40"
                      style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                      title={`Queue all ${resolvedCount} available tracks from this session`}
                    >
                      <RotateCcw size={12} />
                      <span>Replay Session ({resolvedCount})</span>
                    </button>
                  </div>

                  {/* Tracks inside session */}
                  <div className="divide-y divide-white/[0.04]">
                    {session.entries.map((entry) => {
                      const track = trackById.get(entry.trackId);
                      const timeStr = new Date(entry.playedAt).toLocaleTimeString(undefined, {
                        hour: '2-digit',
                        minute: '2-digit',
                      });

                      return (
                        <div
                          key={entry.id}
                          onClick={() => track && void playTrack(track, tracks)}
                          className={`group flex items-center gap-3 px-5 py-2.5 transition ${
                            track ? 'hover:bg-white/[0.05] cursor-pointer' : 'opacity-55 cursor-default'
                          }`}
                        >
                          <span className="w-14 text-[11px] font-mono text-[var(--text-muted)] tabular-nums shrink-0">
                            {timeStr}
                          </span>

                          <div className="w-9 h-9 rounded-lg overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center">
                            {track ? (
                              <TrackCover track={track} iconSize={14} />
                            ) : (
                              <Disc3 size={14} className="text-[var(--text-muted)]" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-white truncate flex items-center gap-2">
                              <span className="truncate">{entry.title}</span>
                              {!track && (
                                <span className="text-[9.5px] font-mono text-[var(--text-muted)] uppercase shrink-0">
                                  Removed
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
                              {entry.artist}
                              {entry.eraCode ? ` · ${entry.eraCode}` : ''}
                            </div>
                          </div>

                          <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums shrink-0">
                            {formatDuration(entry.durationSec)}
                          </span>

                          {track && (
                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void playTrack(track, tracks);
                                }}
                                className="p-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-white"
                                title="Play track"
                              >
                                <Play size={11} fill="currentColor" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openSongInfo(track.id);
                                }}
                                className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-[var(--text-secondary)] hover:text-white"
                                title="Song details"
                              >
                                <Info size={11} />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
