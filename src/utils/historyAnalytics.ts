import type { AudioTrack, ListeningStats, VerifiedPlayEntry } from '../types';
import { getLocalDateKey } from './statsHelpers';
import { isSessionEditTrack } from './sessionEdits';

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

export interface HeatmapCell {
  dateKey: string;
  label: string;
  seconds: number;
  plays: number;
  weekday: number;
  weekIndex: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ActivityHeatmapData {
  cells: HeatmapCell[];
  weeks: number;
  activeDays: number;
  totalSeconds: number;
  totalPlays: number;
  maxDaySeconds: number;
}

/**
 * Generates an N-week GitHub-style daily listening intensity matrix ending today (local time).
 */
export function computeActivityHeatmap(
  dailyActivity: Record<string, { seconds: number; plays: number }>,
  weeks = 16,
  now = new Date()
): ActivityHeatmapData {
  const safeWeeks = Math.max(4, Math.min(52, Math.round(weeks)));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayDow = today.getDay(); // 0 = Sun ... 6 = Sat
  const totalDays = (safeWeeks - 1) * 7 + (todayDow + 1);
  const startDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (totalDays - 1));

  const raw: Array<Omit<HeatmapCell, 'level'>> = [];
  let maxDaySeconds = 0;
  let activeDays = 0;
  let totalSeconds = 0;
  let totalPlays = 0;

  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    const key = getLocalDateKey(d);
    const rec = dailyActivity[key] ?? { seconds: 0, plays: 0 };
    if (rec.seconds > 0 || rec.plays > 0) activeDays += 1;
    if (rec.seconds > maxDaySeconds) maxDaySeconds = rec.seconds;
    totalSeconds += rec.seconds;
    totalPlays += rec.plays;

    raw.push({
      dateKey: key,
      label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
      seconds: rec.seconds,
      plays: rec.plays,
      weekday: d.getDay(),
      weekIndex: Math.floor(i / 7),
    });
  }

  const cells: HeatmapCell[] = raw.map((c) => {
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (c.seconds > 0 && maxDaySeconds > 0) {
      const ratio = c.seconds / maxDaySeconds;
      if (ratio >= 0.75) level = 4;
      else if (ratio >= 0.45) level = 3;
      else if (ratio >= 0.18) level = 2;
      else level = 1;
    } else if (c.plays > 0) {
      level = 1;
    }
    return { ...c, level };
  });

  return {
    cells,
    weeks: safeWeeks,
    activeDays,
    totalSeconds,
    totalPlays,
    maxDaySeconds,
  };
}

export interface EraMasteryEntry {
  eraCode: string;
  eraName: string;
  ownedCount: number;
  playedCount: number;
  completionPct: number;
  totalSeconds: number;
  plays: number;
}

export interface VaultDeepStats {
  sessions: {
    totalSessions: number;
    avgSessionSec: number;
    avgTracksPerSession: number;
    longestSession: ListeningSession | null;
    obsessedTrack: { track: AudioTrack; plays: number; sharePct: number } | null;
    loyaltyTop10Pct: number;
    repeatRatePct: number;
  };
  eraMastery: EraMasteryEntry[];
  ratings: {
    distribution: Array<{ stars: 5 | 4 | 3 | 2 | 1; count: number; pct: number }>;
    ratedCount: number;
    unratedCount: number;
    avgRating: number | null;
  };
  topTags: Array<{ tag: string; tracksCount: number; plays: number }>;
  formats: Array<{ id: string; label: string; count: number; pct: number; bytes: number }>;
  lengthBuckets: Array<{ id: string; label: string; range: string; count: number; pct: number; plays: number }>;
  enrichment: {
    dspProfilesCount: number;
    sessionEditsCount: number;
    notesCount: number;
    chaptersCount: number;
    syncedOffsetCount: number;
  };
  milestones: Array<{
    id: string;
    label: string;
    current: number;
    target: number;
    pct: number;
    unit: string;
    tier: string;
  }>;
}

function nextMilestoneTarget(value: number, tiers: number[]): number {
  for (const t of tiers) {
    if (value < t) return t;
  }
  return tiers[tiers.length - 1] ?? 100;
}

/**
 * Computes deep Vault analytics: session & binge metrics, 12-era mastery matrix,
 * 5-star ratings & custom user tags, audio codec/length distributions, and milestone tiers.
 */
export function computeVaultDeepStats(
  tracks: AudioTrack[],
  verifiedPlayLog: VerifiedPlayEntry[],
  trackPlays: Record<string, number>,
  trackSeconds: Record<string, number>,
  eraCatalog: Array<{ eraCode: string; name: string }>,
  totals: { totalSeconds: number; totalPlays: number; longestStreak: number }
): VaultDeepStats {
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const sessions = groupPlaysIntoSessions(verifiedPlayLog);
  const totalSessions = sessions.length;
  const totalSessionSec = sessions.reduce((acc, s) => acc + s.totalSeconds, 0);
  const totalSessionEntries = sessions.reduce((acc, s) => acc + s.entries.length, 0);
  let longestSession: ListeningSession | null = null;
  for (const s of sessions) {
    if (!longestSession || s.totalSeconds > longestSession.totalSeconds) {
      longestSession = s;
    }
  }

  const playEntries = Object.entries(trackPlays)
    .filter(([, p]) => p > 0)
    .sort((a, b) => b[1] - a[1]);
  const sumPlays = playEntries.reduce((acc, [, p]) => acc + p, 0);
  const top10Sum = playEntries.slice(0, 10).reduce((acc, [, p]) => acc + p, 0);
  const loyaltyTop10Pct = sumPlays > 0 ? Math.round((top10Sum / sumPlays) * 100) : 0;
  const repeatedTracks = playEntries.filter(([, p]) => p >= 2).length;
  const repeatRatePct = playEntries.length > 0 ? Math.round((repeatedTracks / playEntries.length) * 100) : 0;

  let obsessedTrack: { track: AudioTrack; plays: number; sharePct: number } | null = null;
  for (const [id, plays] of playEntries) {
    const t = trackById.get(id);
    if (t) {
      obsessedTrack = {
        track: t,
        plays,
        sharePct: sumPlays > 0 ? Math.round((plays / sumPlays) * 100) : 0,
      };
      break;
    }
  }

  // 12-Era Mastery Matrix
  const eraBuckets = new Map<
    string,
    { ownedCount: number; playedCount: number; totalSeconds: number; plays: number }
  >();
  for (const t of tracks) {
    const code = t.eraCode || 'UNTAGGED';
    const b = eraBuckets.get(code) ?? { ownedCount: 0, playedCount: 0, totalSeconds: 0, plays: 0 };
    b.ownedCount += 1;
    const plays = trackPlays[t.id] ?? 0;
    const secs = trackSeconds[t.id] ?? 0;
    if (plays > 0 || secs >= 30) b.playedCount += 1;
    b.plays += plays;
    b.totalSeconds += secs;
    eraBuckets.set(code, b);
  }

  const eraMastery: EraMasteryEntry[] = eraCatalog
    .map((e) => {
      const b = eraBuckets.get(e.eraCode) ?? { ownedCount: 0, playedCount: 0, totalSeconds: 0, plays: 0 };
      return {
        eraCode: e.eraCode,
        eraName: e.name,
        ownedCount: b.ownedCount,
        playedCount: b.playedCount,
        completionPct: b.ownedCount > 0 ? Math.round((b.playedCount / b.ownedCount) * 100) : 0,
        totalSeconds: b.totalSeconds,
        plays: b.plays,
      };
    })
    .filter((e) => e.ownedCount > 0);

  // Ratings & Custom User Tags
  const starCounts: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let ratedCount = 0;
  let ratingSum = 0;
  const tagMap = new Map<string, { tracksCount: number; plays: number }>();

  // Audio Formats, Length Buckets & Enrichment
  const formatMap: Record<string, { label: string; count: number; bytes: number }> = {
    flac: { label: 'FLAC Lossless', count: 0, bytes: 0 },
    wav: { label: 'WAV Studio', count: 0, bytes: 0 },
    mp3_320: { label: 'MP3 320 kbps', count: 0, bytes: 0 },
    mp3_std: { label: 'MP3 Standard', count: 0, bytes: 0 },
    other: { label: 'M4A / OGG / Other', count: 0, bytes: 0 },
  };

  const lenMap = [
    { id: 'short', label: 'Snippet / Interlude', range: '< 1:45', count: 0, plays: 0 },
    { id: 'standard', label: 'Standard Cut', range: '1:45 – 3:30', count: 0, plays: 0 },
    { id: 'full', label: 'Full Track', range: '3:30 – 5:00', count: 0, plays: 0 },
    { id: 'extended', label: 'Extended / Session', range: '5:00+', count: 0, plays: 0 },
  ];

  let dspProfilesCount = 0;
  let sessionEditsCount = 0;
  let notesCount = 0;
  let chaptersCount = 0;
  let syncedOffsetCount = 0;

  for (const t of tracks) {
    const plays = trackPlays[t.id] ?? 0;

    if (typeof t.rating === 'number' && t.rating >= 1 && t.rating <= 5) {
      const r = Math.round(t.rating) as 1 | 2 | 3 | 4 | 5;
      starCounts[r] += 1;
      ratedCount += 1;
      ratingSum += r;
    }

    if (Array.isArray(t.userTags)) {
      for (const rawTag of t.userTags) {
        const clean = rawTag.trim();
        if (!clean) continue;
        const prev = tagMap.get(clean) ?? { tracksCount: 0, plays: 0 };
        prev.tracksCount += 1;
        prev.plays += plays;
        tagMap.set(clean, prev);
      }
    }

    const fmt = `${t.codec ?? ''} ${t.filePath}`.toLowerCase();
    const size = Math.max(0, t.fileSize || 0);
    if (fmt.includes('flac') || fmt.endsWith('.flac')) {
      formatMap.flac!.count += 1;
      formatMap.flac!.bytes += size;
    } else if (fmt.includes('wav') || fmt.endsWith('.wav')) {
      formatMap.wav!.count += 1;
      formatMap.wav!.bytes += size;
    } else if (fmt.includes('mp3') || fmt.includes('mpeg') || fmt.endsWith('.mp3')) {
      const kbps = t.bitrate ? Math.round(t.bitrate / 1000) : 0;
      if (kbps >= 300) {
        formatMap.mp3_320!.count += 1;
        formatMap.mp3_320!.bytes += size;
      } else {
        formatMap.mp3_std!.count += 1;
        formatMap.mp3_std!.bytes += size;
      }
    } else {
      formatMap.other!.count += 1;
      formatMap.other!.bytes += size;
    }

    const dur = Math.max(0, t.duration || 0);
    const bucketIdx = dur < 105 ? 0 : dur < 210 ? 1 : dur < 300 ? 2 : 3;
    lenMap[bucketIdx]!.count += 1;
    lenMap[bucketIdx]!.plays += plays;

    if (t.dspProfile) dspProfilesCount += 1;
    if (isSessionEditTrack(t)) sessionEditsCount += 1;
    if (t.timestampNotes?.length) notesCount += t.timestampNotes.length;
    if (t.chapters?.length) chaptersCount += t.chapters.length;
    if (typeof t.syncOffsetMs === 'number' && t.syncOffsetMs !== 0) syncedOffsetCount += 1;
  }

  const totalTracks = Math.max(1, tracks.length);
  const ratingsDistribution = ([5, 4, 3, 2, 1] as const).map((stars) => ({
    stars,
    count: starCounts[stars],
    pct: ratedCount > 0 ? Math.round((starCounts[stars] / ratedCount) * 100) : 0,
  }));

  const topTags = Array.from(tagMap.entries())
    .map(([tag, v]) => ({ tag, tracksCount: v.tracksCount, plays: v.plays }))
    .sort((a, b) => (b.tracksCount !== a.tracksCount ? b.tracksCount - a.tracksCount : b.plays - a.plays))
    .slice(0, 12);

  const formats = Object.entries(formatMap)
    .filter(([, v]) => v.count > 0)
    .map(([id, v]) => ({
      id,
      label: v.label,
      count: v.count,
      pct: Math.round((v.count / totalTracks) * 100),
      bytes: v.bytes,
    }))
    .sort((a, b) => b.count - a.count);

  const lengthBuckets = lenMap.map((b) => ({
    ...b,
    pct: Math.round((b.count / totalTracks) * 100),
  }));

  const listeningHours = Math.round((totals.totalSeconds / 3600) * 10) / 10;
  const hoursTarget = nextMilestoneTarget(listeningHours, [1, 5, 10, 25, 50, 100, 250, 500, 999]);
  const playsTarget = nextMilestoneTarget(totals.totalPlays, [10, 50, 100, 250, 500, 999, 2500, 5000]);
  const exploredCount = playEntries.length;
  const exploredPct = tracks.length > 0 ? Math.round((exploredCount / tracks.length) * 100) : 0;
  const exploredTarget = nextMilestoneTarget(exploredPct, [10, 25, 50, 75, 90, 100]);
  const streakTarget = nextMilestoneTarget(totals.longestStreak, [3, 7, 14, 30, 60, 100, 365]);
  const ratedTarget = nextMilestoneTarget(ratedCount, [10, 25, 50, 100, 250, 500]);

  const milestones = [
    {
      id: 'hours',
      label: 'Listening Hours',
      current: listeningHours,
      target: hoursTarget,
      pct: Math.min(100, Math.round((listeningHours / hoursTarget) * 100)),
      unit: 'hrs',
      tier: listeningHours >= 100 ? 'Legend' : listeningHours >= 25 ? 'Devoted' : 'Listener',
    },
    {
      id: 'plays',
      label: 'Verified Plays',
      current: totals.totalPlays,
      target: playsTarget,
      pct: Math.min(100, Math.round((totals.totalPlays / playsTarget) * 100)),
      unit: 'plays',
      tier: totals.totalPlays >= 999 ? '999 Club' : totals.totalPlays >= 100 ? 'Regular' : 'Rising',
    },
    {
      id: 'discovery',
      label: 'Vault Discovery',
      current: exploredPct,
      target: exploredTarget,
      pct: Math.min(100, Math.round((exploredPct / exploredTarget) * 100)),
      unit: '%',
      tier: exploredPct >= 75 ? 'Archivist' : exploredPct >= 25 ? 'Explorer' : 'Initiate',
    },
    {
      id: 'streak',
      label: 'Best Daily Streak',
      current: totals.longestStreak,
      target: streakTarget,
      pct: Math.min(100, Math.round((totals.longestStreak / streakTarget) * 100)),
      unit: 'days',
      tier: totals.longestStreak >= 30 ? 'Unstoppable' : totals.longestStreak >= 7 ? 'Consistent' : 'Spark',
    },
    {
      id: 'ratings',
      label: 'Curated Star Ratings',
      current: ratedCount,
      target: ratedTarget,
      pct: Math.min(100, Math.round((ratedCount / ratedTarget) * 100)),
      unit: 'rated',
      tier: ratedCount >= 100 ? 'Curator' : ratedCount >= 25 ? 'Critic' : 'Starter',
    },
  ];

  return {
    sessions: {
      totalSessions,
      avgSessionSec: totalSessions > 0 ? Math.round(totalSessionSec / totalSessions) : 0,
      avgTracksPerSession: totalSessions > 0 ? Math.round((totalSessionEntries / totalSessions) * 10) / 10 : 0,
      longestSession,
      obsessedTrack,
      loyaltyTop10Pct,
      repeatRatePct,
    },
    eraMastery,
    ratings: {
      distribution: ratingsDistribution,
      ratedCount,
      unratedCount: Math.max(0, tracks.length - ratedCount),
      avgRating: ratedCount > 0 ? Math.round((ratingSum / ratedCount) * 100) / 100 : null,
    },
    topTags,
    formats,
    lengthBuckets,
    enrichment: {
      dspProfilesCount,
      sessionEditsCount,
      notesCount,
      chaptersCount,
      syncedOffsetCount,
    },
    milestones,
  };
}
