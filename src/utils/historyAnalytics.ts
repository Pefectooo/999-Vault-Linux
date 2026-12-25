import type { AudioTrack, ListeningStats, VerifiedPlayEntry } from '../types';
import { getLocalDateKey } from './statsHelpers';

export type StatsTimeRange = '7d' | '30d' | '1y' | 'all';

export interface ListeningSession {
  id: string;
  startedAt: number;
  endedAt: number;
  entries: VerifiedPlayEntry[];
  totalSeconds: number;
  uniqueTrackIds: string[];
  dominantEra: string | null;
}

const SESSION_GAP_MS = 30 * 60 * 1000; // 30 minutes separates sessions

/**
 * Groups timestamped play entries (newest-first or any order) into chronological listening sessions.
 */
export function groupPlaysIntoSessions(entries: VerifiedPlayEntry[]): ListeningSession[] {
  if (!entries || entries.length === 0) return [];
  const sorted = [...entries].sort((a, b) => b.playedAt - a.playedAt);

  const rawGroups: VerifiedPlayEntry[][] = [];
  let current: VerifiedPlayEntry[] = [];

  for (const entry of sorted) {
    if (current.length === 0) {
      current.push(entry);
      continue;
    }
    const prev = current[current.length - 1]!;
    // sorted descending, so prev.playedAt >= entry.playedAt
    if (prev.playedAt - entry.playedAt <= SESSION_GAP_MS) {
      current.push(entry);
    } else {
      rawGroups.push(current);
      current = [entry];
    }
  }
  if (current.length > 0) rawGroups.push(current);

  return rawGroups.map((group, idx) => {
    const endedAt = group[0]!.playedAt;
    const startedAt = group[group.length - 1]!.playedAt;
    const totalSeconds = group.reduce((acc, e) => acc + Math.max(0, e.durationSec || 0), 0);

    const uniqueTrackIds: string[] = [];
    const seen = new Set<string>();
    const eraCounts = new Map<string, number>();

    // Chronological order for session replay (oldest play first in session)
    for (let i = group.length - 1; i >= 0; i--) {
      const item = group[i]!;
      if (!seen.has(item.trackId)) {
        seen.add(item.trackId);
        uniqueTrackIds.push(item.trackId);
      }
      if (item.eraCode) {
        eraCounts.set(item.eraCode, (eraCounts.get(item.eraCode) ?? 0) + 1);
      }
    }

    let dominantEra: string | null = null;
    let bestEraCount = 0;
    for (const [era, count] of eraCounts.entries()) {
      if (count > bestEraCount) {
        bestEraCount = count;
        dominantEra = era;
      }
    }

    return {
      id: `sess_${startedAt}_${idx}`,
      startedAt,
      endedAt,
      entries: group,
      totalSeconds,
      uniqueTrackIds,
      dominantEra,
    };
  });
}

export function getRangeCutoffMs(range: StatsTimeRange, nowMs = Date.now()): number {
  if (range === 'all') return 0;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 365;
  return nowMs - days * 24 * 60 * 60 * 1000;
}

export interface RangeFilteredStats {
  range: StatsTimeRange;
  totalPlays: number;
  totalSeconds: number;
  uniqueTracks: number;
  topTracks: Array<{ track: AudioTrack; plays: number; seconds: number }>;
  topEras: Array<{ era: string; seconds: number; plays: number; pct: number }>;
  topProducers: Array<{ name: string; plays: number }>;
  weekdayPlays: Array<{ dayIndex: number; label: string; plays: number; seconds: number }>;
  filteredLog: VerifiedPlayEntry[];
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * Computes consistent time-range scoped stats from verifiedPlayLog + dailyActivity + all-time totals.
 */
export function computeRangeStats(
  stats: Pick<
    ListeningStats,
    'totalSeconds' | 'totalPlays' | 'trackPlays' | 'trackSeconds' | 'eraSeconds' | 'producerPlays' | 'dailyActivity' | 'verifiedPlayLog'
  >,
  tracks: AudioTrack[],
  range: StatsTimeRange,
  topTrackSort: 'plays' | 'time' = 'plays',
  now = new Date()
): RangeFilteredStats {
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const cutoff = getRangeCutoffMs(range, now.getTime());

  const filteredLog =
    range === 'all'
      ? stats.verifiedPlayLog
      : stats.verifiedPlayLog.filter((e) => e.playedAt >= cutoff);

  const weekdayBuckets = WEEKDAY_LABELS.map((label, dayIndex) => ({
    dayIndex,
    label,
    plays: 0,
    seconds: 0,
  }));

  for (const entry of filteredLog) {
    const d = new Date(entry.playedAt);
    const bucket = weekdayBuckets[d.getDay()];
    if (bucket) {
      bucket.plays += 1;
      bucket.seconds += Math.max(0, entry.durationSec || 0);
    }
  }

  if (range === 'all') {
    const ids = new Set<string>([...Object.keys(stats.trackPlays), ...Object.keys(stats.trackSeconds)]);
    const topTracks = Array.from(ids)
      .map((id) => ({
        track: trackById.get(id),
        plays: stats.trackPlays[id] ?? 0,
        seconds: stats.trackSeconds[id] ?? 0,
      }))
      .filter((x): x is { track: AudioTrack; plays: number; seconds: number } =>
        Boolean(x.track && (x.plays > 0 || x.seconds >= 15))
      )
      .sort((a, b) =>
        topTrackSort === 'plays'
          ? b.plays !== a.plays
            ? b.plays - a.plays
            : b.seconds - a.seconds
          : b.seconds !== a.seconds
            ? b.seconds - a.seconds
            : b.plays - a.plays
      )
      .slice(0, 10);

    const eraEntries = Object.entries(stats.eraSeconds).filter(([, s]) => s > 0);
    const eraTotal = eraEntries.reduce((acc, [, s]) => acc + s, 0) || 1;
    const eraPlayCounts = new Map<string, number>();
    for (const e of stats.verifiedPlayLog) {
      const k = e.eraCode || 'UNTAGGED';
      eraPlayCounts.set(k, (eraPlayCounts.get(k) ?? 0) + 1);
    }

    const topEras = eraEntries
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([era, seconds]) => ({
        era,
        seconds,
        plays: eraPlayCounts.get(era) ?? 0,
        pct: Math.round((seconds / eraTotal) * 100),
      }));

    const topProducers = Object.entries(stats.producerPlays)
      .filter(([, p]) => p > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, plays]) => ({ name, plays }));

    return {
      range,
      totalPlays: stats.totalPlays,
      totalSeconds: stats.totalSeconds,
      uniqueTracks: Object.values(stats.trackPlays).filter((p) => p > 0).length,
      topTracks,
      topEras,
      topProducers,
      weekdayPlays: weekdayBuckets,
      filteredLog,
    };
  }

  // Scoped range (7d / 30d / 1y)
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 365;
  let dailySecondsSum = 0;
  let dailyPlaysSum = 0;
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const rec = stats.dailyActivity[getLocalDateKey(d)];
    if (rec) {
      dailySecondsSum += rec.seconds;
      dailyPlaysSum += rec.plays;
    }
  }

  const perTrack = new Map<string, { plays: number; seconds: number }>();
  const perEra = new Map<string, { plays: number; seconds: number }>();
  const perProducer = new Map<string, number>();

  for (const entry of filteredLog) {
    const prevT = perTrack.get(entry.trackId) ?? { plays: 0, seconds: 0 };
    prevT.plays += 1;
    prevT.seconds += Math.max(0, entry.durationSec || 0);
    perTrack.set(entry.trackId, prevT);

    const track = trackById.get(entry.trackId);
    const eraKey = entry.eraCode || track?.eraCode || 'UNTAGGED';
    const prevE = perEra.get(eraKey) ?? { plays: 0, seconds: 0 };
    prevE.plays += 1;
    prevE.seconds += Math.max(0, entry.durationSec || 0);
    perEra.set(eraKey, prevE);

    const producers =
      entry.producers && entry.producers.length > 0
        ? entry.producers
        : (track?.producers ?? []).map((p) => p.name);
    for (const prod of producers) {
      const clean = prod.trim();
      if (clean) perProducer.set(clean, (perProducer.get(clean) ?? 0) + 1);
    }
  }

  const topTracks = Array.from(perTrack.entries())
    .map(([id, data]) => ({
      track: trackById.get(id),
      plays: data.plays,
      seconds: data.seconds,
    }))
    .filter((x): x is { track: AudioTrack; plays: number; seconds: number } => Boolean(x.track))
    .sort((a, b) =>
      topTrackSort === 'plays'
        ? b.plays !== a.plays
          ? b.plays - a.plays
          : b.seconds - a.seconds
        : b.seconds !== a.seconds
          ? b.seconds - a.seconds
          : b.plays - a.plays
    )
    .slice(0, 10);

  const eraTotalSec = Array.from(perEra.values()).reduce((acc, v) => acc + v.seconds, 0) || 1;
  const topEras = Array.from(perEra.entries())
    .sort((a, b) => b[1].seconds - a[1].seconds)
    .slice(0, 8)
    .map(([era, v]) => ({
      era,
      seconds: v.seconds,
      plays: v.plays,
      pct: Math.round((v.seconds / eraTotalSec) * 100),
    }));

  const topProducers = Array.from(perProducer.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, plays]) => ({ name, plays }));

  const logSeconds = filteredLog.reduce((acc, e) => acc + Math.max(0, e.durationSec || 0), 0);

  return {
    range,
    totalPlays: Math.max(filteredLog.length, dailyPlaysSum),
    totalSeconds: Math.max(dailySecondsSum, logSeconds),
    uniqueTracks: perTrack.size,
    topTracks,
    topEras,
    topProducers,
    weekdayPlays: weekdayBuckets,
    filteredLog,
  };
}
