import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Clock,
  CheckCircle2,
  Disc3,
  Trash2,
  Flame,
  Sparkles,
  Users,
  ShieldCheck,
  Music2,
  Download,
  Play,
  Pause,
} from 'lucide-react';
import { useStatsStore } from '../stores/useStatsStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { ERA_STATIONS, getEraAccent } from '../constants/eras';
import { formatBytes, formatDuration, formatMinutes, getEffectiveCoverUrl } from '../utils/format';
import { computeListeningStreaks, getLocalDateKey } from '../utils/statsHelpers';
import { WrappedCardModal } from './WrappedCardModal';

export const StatsView: React.FC = () => {
  const totalSeconds = useStatsStore((s) => s.totalSeconds);
  const totalPlays = useStatsStore((s) => s.totalPlays);
  const trackPlays = useStatsStore((s) => s.trackPlays);
  const trackSeconds = useStatsStore((s) => s.trackSeconds);
  const eraSeconds = useStatsStore((s) => s.eraSeconds);
  const producerPlays = useStatsStore((s) => s.producerPlays);
  const statusPlays = useStatsStore((s) => s.statusPlays);
  const dailyActivity = useStatsStore((s) => s.dailyActivity);
  const verifiedPlayLog = useStatsStore((s) => s.verifiedPlayLog);
  const resetStats = useStatsStore((s) => s.resetStats);

  const tracks = useLibraryStore((s) => s.tracks);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const [wrappedOpen, setWrappedOpen] = useState(false);

  const streaks = useMemo(() => computeListeningStreaks(dailyActivity), [dailyActivity]);

  const topTracks = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return Object.entries(trackPlays)
      .map(([id, plays]) => ({
        track: byId.get(id),
        plays,
        seconds: trackSeconds[id] ?? 0,
      }))
      .filter((x): x is { track: (typeof tracks)[number]; plays: number; seconds: number } => Boolean(x.track) && x.plays > 0)
      .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
      .slice(0, 10);
  }, [trackPlays, trackSeconds, tracks]);

  const uniqueTracksPlayed = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, plays] of Object.entries(trackPlays)) {
      if (plays > 0) ids.add(id);
    }
    for (const [id, secs] of Object.entries(trackSeconds)) {
      if (secs >= 30) ids.add(id);
    }
    return ids.size;
  }, [trackPlays, trackSeconds]);

  const eraRows = useMemo(() => {
    const list = ERA_STATIONS.map((era) => ({
      code: era.eraCode!,
      name: era.shortName,
      seconds: eraSeconds[era.eraCode!] ?? 0,
      count: tracks.filter((t) => t.eraCode === era.eraCode).length,
      accent: era.accent,
    })).sort((a, b) => b.seconds - a.seconds || b.count - a.count);
    const maxSec = Math.max(...list.map((l) => l.seconds), 60);
    return { list, maxSec, top: list.find((x) => x.seconds > 0) ?? null };
  }, [eraSeconds, tracks]);

  const topProducers = useMemo(() => {
    const entries = Object.entries(producerPlays)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    const max = Math.max(...entries.map((e) => e[1]), 1);
    return { entries, max };
  }, [producerPlays]);

  const statusBreakdown = useMemo(() => {
    const released = statusPlays.released ?? 0;
    const unreleased = (statusPlays.leaked ?? 0) + (statusPlays.unsurfaced ?? 0);
    const sessions = statusPlays.session ?? 0;
    const other = (statusPlays.misc ?? 0) + (statusPlays.untagged ?? 0);
    const sum = released + unreleased + sessions + other;
    return {
      released,
      unreleased,
      sessions,
      other,
      sum,
      pct: (n: number) => (sum > 0 ? Math.round((n / sum) * 100) : 0),
    };
  }, [statusPlays]);

  const last14Days = useMemo(() => {
    const out: Array<{ key: string; label: string; seconds: number; plays: number }> = [];
    const base = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
      const key = getLocalDateKey(d);
      const act = dailyActivity[key] ?? { seconds: 0, plays: 0 };
      out.push({
        key,
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        seconds: act.seconds,
        plays: act.plays,
      });
    }
    const maxSec = Math.max(...out.map((x) => x.seconds), 60);
    return { out, maxSec };
  }, [dailyActivity]);

  const formatBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    let totalBytes = 0;
    for (const t of tracks) {
      map.set(t.codec, (map.get(t.codec) ?? 0) + 1);
      totalBytes += t.fileSize;
    }
    return { codecs: Array.from(map.entries()).sort((a, b) => b[1] - a[1]), totalBytes };
  }, [tracks]);

  return (
    <div className="@container h-full overflow-y-auto px-5 md:px-7 pt-6 pb-10 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-[10px] font-semibold text-emerald-300">
              <ShieldCheck size={11} /> Anti-Cheat 70% Verified
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <BarChart3 size={25} style={{ color: 'var(--accent)' }} />
            <span>Wrapped &amp; Listening Stats</span>
          </h1>
          <p className="mt-1 text-xs md:text-sm text-[var(--text-secondary)]">
            Plays only count after 70% real accumulated playback — seeking forward never inflates stats.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWrappedOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition hover:brightness-110"
            style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
          >
            <Download size={14} /> Generate Wrapped Card (PNG)
          </button>
          <button
            type="button"
            onClick={() => void resetStats()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-rose-300 transition"
          >
            <Trash2 size={13} /> Reset
          </button>
        </div>
      </div>

      {/* Hero 4-KPI Summary */}
      <div className="grid grid-cols-2 @3xl:grid-cols-4 gap-3.5">
        <div className="vault-glass rounded-2xl border p-4 md:p-5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mb-1.5">
            <Clock size={13} /> Total Listening Time
          </div>
          <div className="text-2xl font-bold text-white font-mono">{formatMinutes(totalSeconds)}</div>
          <div className="text-[10.5px] text-[var(--text-muted)] mt-1">
            {(totalSeconds / 3600).toFixed(1)} hrs logged
          </div>
        </div>

        <div className="vault-glass rounded-2xl border p-4 md:p-5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mb-1.5">
            <CheckCircle2 size={13} className="text-emerald-400" /> Verified Plays (70%+)
          </div>
          <div className="text-2xl font-bold text-white font-mono">{totalPlays.toLocaleString()}</div>
          <div className="text-[10.5px] text-[var(--text-muted)] mt-1">Anti-seek verified</div>
        </div>

        <div className="vault-glass rounded-2xl border p-4 md:p-5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mb-1.5">
            <Disc3 size={13} className="text-sky-400" /> Unique Tracks Played
          </div>
          <div className="text-2xl font-bold text-white font-mono">{uniqueTracksPlayed.toLocaleString()}</div>
          <div className="text-[10.5px] text-[var(--text-muted)] mt-1">
            of {tracks.length.toLocaleString()} local files
          </div>
        </div>

        <div className="vault-glass rounded-2xl border p-4 md:p-5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mb-1.5">
            <Flame size={13} className="text-orange-400" /> Daily Streak
          </div>
          <div className="text-2xl font-bold font-mono" style={{ color: 'var(--accent)' }}>
            {streaks.currentStreak}d
          </div>
          <div className="text-[10.5px] text-[var(--text-muted)] mt-1">
            Longest: {streaks.longestStreak} day{streaks.longestStreak === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {/* 14-Day Activity Chart */}
      <section className="vault-glass rounded-2xl border p-5 md:p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Sparkles size={15} style={{ color: 'var(--accent)' }} /> 14-Day Listening Activity
          </h2>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">Daily minutes &amp; verified plays</span>
        </div>
        <div className="h-36 flex items-end gap-1.5 md:gap-2 pt-4">
          {last14Days.out.map((day) => {
            const hPct = day.seconds > 0 ? Math.max(8, Math.round((day.seconds / last14Days.maxSec) * 100)) : 3;
            return (
              <div
                key={day.key}
                className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group"
                title={`${day.label}: ${formatMinutes(day.seconds)} · ${day.plays} verified play${day.plays === 1 ? '' : 's'}`}
              >
                <div className="w-full flex-1 flex items-end">
                  <div
                    className="w-full rounded-t-md transition-all duration-300 group-hover:brightness-125"
                    style={{
                      height: `${hPct}%`,
                      background: day.seconds > 0 ? 'var(--accent)' : 'rgba(255,255,255,0.06)',
                      opacity: day.seconds > 0 ? 0.9 : 1,
                    }}
                  />
                </div>
                <span className="text-[9px] font-mono text-[var(--text-muted)] hidden @md:block truncate max-w-full">
                  {day.label.split(' ')[1]}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Top Tracks & Top Eras */}
      <div className="grid grid-cols-1 @3xl:grid-cols-2 gap-5">
        {/* Top Played Tracks */}
        <section className="vault-glass rounded-2xl border p-5 md:p-6">
          <h2 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
            <Music2 size={15} style={{ color: 'var(--accent)' }} /> Top Verified Tracks
          </h2>
          {topTracks.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              Listen to at least 70% of a track to earn your first verified play.
            </div>
          ) : (
            <div className="space-y-1.5">
              {topTracks.map(({ track, plays, seconds }, i) => {
                const cover = getEffectiveCoverUrl(track);
                const isCurrent = currentTrackId === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => void playOrToggleTrack(track, tracks)}
                    className={`group w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.06] text-left transition ${
                      isCurrent ? 'bg-white/[0.06]' : ''
                    }`}
                  >
                    <span className="w-5 text-center font-mono text-xs text-[var(--text-muted)]">{i + 1}</span>
                    <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center">
                      {cover ? <img src={cover} alt="" className="w-full h-full object-cover" /> : <Disc3 size={16} className="text-[var(--text-muted)]" />}
                      <div
                        className={`absolute inset-0 bg-black/50 flex items-center justify-center text-white transition ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isCurrent && isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" className="ml-0.5" />}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate" style={{ color: isCurrent ? 'var(--accent)' : '#ffffff' }}>
                        {track.title}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)] truncate flex items-center gap-2">
                        <span>{track.artist}</span>
                        {track.eraCode && (
                          <span style={{ color: getEraAccent(track.eraCode) }}>{track.eraCode}</span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs font-bold" style={{ color: 'var(--accent)' }}>{plays}x</div>
                      <div className="font-mono text-[9.5px] text-[var(--text-muted)]">{formatMinutes(seconds)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Top Juice WRLD Eras */}
        <section className="vault-glass rounded-2xl border p-5 md:p-6">
          <h2 className="text-sm font-bold text-white mb-4">Top Juice WRLD Eras</h2>
          <div className="space-y-3">
            {eraRows.list.map((row) => (
              <div key={row.code}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium text-white flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: row.accent }} />
                    <span className="truncate">{row.name}</span>
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)] shrink-0 ml-2">
                    {formatMinutes(row.seconds)} · {row.count}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(row.seconds > 0 ? 4 : 0, Math.round((row.seconds / eraRows.maxSec) * 100))}%`,
                      background: row.accent,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Top Producers + Status & Format Mix */}
      <div className="grid grid-cols-1 @3xl:grid-cols-2 gap-5">
        <section className="vault-glass rounded-2xl border p-5 md:p-6">
          <h2 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
            <Users size={15} style={{ color: 'var(--accent)' }} /> Top Producers
          </h2>
          {topProducers.entries.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              Auto-tag tracks and complete verified listens to rank producers.
            </div>
          ) : (
            <div className="space-y-2.5">
              {topProducers.entries.map(([name, count]) => (
                <div key={name}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-white font-medium truncate">{name}</span>
                    <span className="font-mono text-[var(--text-muted)]">{count}x</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.round((count / topProducers.max) * 100)}%`,
                        background: 'var(--accent)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="vault-glass rounded-2xl border p-5 md:p-6 space-y-5">
          <div>
            <h2 className="text-sm font-bold text-white mb-3">Release Status &amp; Format Mix</h2>
            <div className="h-3 rounded-full bg-white/[0.06] overflow-hidden flex">
              {statusBreakdown.released > 0 && (
                <div style={{ width: `${statusBreakdown.pct(statusBreakdown.released)}%` }} className="bg-emerald-400" title="Released" />
              )}
              {statusBreakdown.unreleased > 0 && (
                <div style={{ width: `${statusBreakdown.pct(statusBreakdown.unreleased)}%` }} className="bg-purple-400" title="Unreleased / Leaked" />
              )}
              {statusBreakdown.sessions > 0 && (
                <div style={{ width: `${statusBreakdown.pct(statusBreakdown.sessions)}%` }} className="bg-sky-400" title="Sessions" />
              )}
              {statusBreakdown.other > 0 && (
                <div style={{ width: `${statusBreakdown.pct(statusBreakdown.other)}%` }} className="bg-zinc-500" title="Other / Untagged" />
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 mt-3 text-[11px]">
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.03]">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" /> Released
                </span>
                <span className="font-mono text-white">{statusBreakdown.released}</span>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.03]">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="w-2 h-2 rounded-full bg-purple-400" /> Unreleased
                </span>
                <span className="font-mono text-white">{statusBreakdown.unreleased}</span>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.03]">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="w-2 h-2 rounded-full bg-sky-400" /> Sessions
                </span>
                <span className="font-mono text-white">{statusBreakdown.sessions}</span>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.03]">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="w-2 h-2 rounded-full bg-zinc-500" /> Untagged
                </span>
                <span className="font-mono text-white">{statusBreakdown.other}</span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {formatBreakdown.codecs.map(([codec, count]) => (
                <span key={codec} className="px-2 py-1 rounded-lg bg-white/[0.05] text-[10.5px] font-mono text-white">
                  {codec}: {count}
                </span>
              ))}
            </div>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              Footprint: {formatBytes(formatBreakdown.totalBytes)}
            </span>
          </div>
        </section>
      </div>

      {/* Recent Verified Plays Log */}
      <section className="vault-glass rounded-2xl border p-5 md:p-6">
        <h2 className="text-sm font-bold text-white mb-3">Recent Verified Plays Log</h2>
        {verifiedPlayLog.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            No verified 70%+ plays recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-white/[0.05] max-h-72 overflow-y-auto">
            {verifiedPlayLog.slice(0, 25).map((entry) => (
              <div key={entry.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-white truncate">{entry.title}</div>
                  <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                    {entry.artist}
                    {entry.eraCode ? ` · ${entry.eraCode}` : ''}
                    {entry.durationSec > 0 ? ` · ${formatDuration(entry.durationSec)}` : ''}
                  </div>
                </div>
                <span className="text-[10.5px] font-mono text-[var(--text-muted)] shrink-0">
                  {new Date(entry.playedAt).toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <WrappedCardModal
        open={wrappedOpen}
        onClose={() => setWrappedOpen(false)}
        totalSeconds={totalSeconds}
        verifiedPlays={totalPlays}
        uniqueTracks={uniqueTracksPlayed}
        currentStreak={streaks.currentStreak}
        longestStreak={streaks.longestStreak}
        topTrack={topTracks[0]?.track ?? null}
        topTrackPlays={topTracks[0]?.plays ?? 0}
        topEraName={eraRows.top?.name ?? ''}
        topProducerName={topProducers.entries[0]?.[0] ?? ''}
      />
    </div>
  );
};
