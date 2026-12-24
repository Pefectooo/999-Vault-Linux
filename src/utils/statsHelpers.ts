import type { AudioTrack, VerifiedPlayEntry } from '../types';

export function getLocalDateKey(ts: number | Date = Date.now()): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeListeningStreaks(
  dailyActivity: Record<string, { seconds: number; plays: number }>,
  now = new Date()
): { currentStreak: number; longestStreak: number } {
  const activeKeys = new Set<string>();
  for (const [key, val] of Object.entries(dailyActivity)) {
    if ((val.seconds ?? 0) >= 30 || (val.plays ?? 0) >= 1) {
      activeKeys.add(key);
    }
  }
  if (activeKeys.size === 0) return { currentStreak: 0, longestStreak: 0 };

  // Compute current streak ending today or yesterday
  let currentStreak = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!activeKeys.has(getLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeKeys.has(getLocalDateKey(cursor))) {
    currentStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Compute all-time longest consecutive day run
  const sortedDates = Array.from(activeKeys)
    .map((k) => {
      const [y, m, d] = k.split('-').map((n) => parseInt(n, 10));
      return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime();
    })
    .sort((a, b) => a - b);

  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < sortedDates.length; i++) {
    const diffDays = Math.round((sortedDates[i]! - sortedDates[i - 1]!) / (24 * 60 * 60 * 1000));
    if (diffDays === 1) {
      run++;
      if (run > longestStreak) longestStreak = run;
    } else if (diffDays > 1) {
      run = 1;
    }
  }

  return { currentStreak, longestStreak: Math.max(longestStreak, currentStreak) };
}

export interface PeakListeningDay {
  dateKey: string;
  label: string;
  seconds: number;
  plays: number;
}

export function computeActivitySummary(
  dailyActivity: Record<string, { seconds: number; plays: number }>
): {
  activeDays: number;
  avgSecondsPerActiveDay: number;
  avgPlaysPerActiveDay: number;
  peakDay: PeakListeningDay | null;
} {
  let activeDays = 0;
  let sumSeconds = 0;
  let sumPlays = 0;
  let peakDay: PeakListeningDay | null = null;

  for (const [dateKey, val] of Object.entries(dailyActivity)) {
    const secs = val.seconds ?? 0;
    const plays = val.plays ?? 0;
    if (secs < 30 && plays < 1) continue;
    activeDays++;
    sumSeconds += secs;
    sumPlays += plays;

    if (!peakDay || secs > peakDay.seconds || (secs === peakDay.seconds && plays > peakDay.plays)) {
      const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
      const dt = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
      peakDay = {
        dateKey,
        label: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
        seconds: secs,
        plays,
      };
    }
  }

  return {
    activeDays,
    avgSecondsPerActiveDay: activeDays > 0 ? sumSeconds / activeDays : 0,
    avgPlaysPerActiveDay: activeDays > 0 ? sumPlays / activeDays : 0,
    peakDay,
  };
}

export interface ListeningClockStats {
  hours: number[];
  weekdays: Array<{ day: string; short: string; plays: number }>;
  peakHour: number | null;
  peakWeekday: string | null;
  timeBands: {
    lateNight: number; // 22:00 - 04:59
    morning: number;   // 05:00 - 11:59
    afternoon: number; // 12:00 - 16:59
    evening: number;   // 17:00 - 21:59
  };
}

const WEEKDAY_ORDER = [
  { jsDay: 1, day: 'Monday', short: 'Mon' },
  { jsDay: 2, day: 'Tuesday', short: 'Tue' },
  { jsDay: 3, day: 'Wednesday', short: 'Wed' },
  { jsDay: 4, day: 'Thursday', short: 'Thu' },
  { jsDay: 5, day: 'Friday', short: 'Fri' },
  { jsDay: 6, day: 'Saturday', short: 'Sat' },
  { jsDay: 0, day: 'Sunday', short: 'Sun' },
];

export function computeListeningClock(verifiedPlayLog: VerifiedPlayEntry[]): ListeningClockStats {
  const hours = Array.from({ length: 24 }, () => 0);
  const weekdayCounts = new Map<number, number>();
  let lateNight = 0;
  let morning = 0;
  let afternoon = 0;
  let evening = 0;

  for (const entry of verifiedPlayLog) {
    if (!entry.playedAt || !Number.isFinite(entry.playedAt)) continue;
    const d = new Date(entry.playedAt);
    const h = d.getHours();
    const w = d.getDay();
    hours[h] = (hours[h] ?? 0) + 1;
    weekdayCounts.set(w, (weekdayCounts.get(w) ?? 0) + 1);

    if (h >= 22 || h < 5) lateNight++;
    else if (h < 12) morning++;
    else if (h < 17) afternoon++;
    else evening++;
  }

  let peakHour: number | null = null;
  let peakHourCount = 0;
  hours.forEach((c, h) => {
    if (c > peakHourCount) {
      peakHourCount = c;
      peakHour = h;
    }
  });

  const weekdays = WEEKDAY_ORDER.map((w) => ({
    day: w.day,
    short: w.short,
    plays: weekdayCounts.get(w.jsDay) ?? 0,
  }));

  let peakWeekday: string | null = null;
  let peakWeekdayCount = 0;
  for (const w of weekdays) {
    if (w.plays > peakWeekdayCount) {
      peakWeekdayCount = w.plays;
      peakWeekday = w.day;
    }
  }

  const total = Math.max(1, lateNight + morning + afternoon + evening);
  const hasAny = verifiedPlayLog.length > 0;

  return {
    hours,
    weekdays,
    peakHour,
    peakWeekday,
    timeBands: hasAny
      ? {
          lateNight: Math.round((lateNight / total) * 100),
          morning: Math.round((morning / total) * 100),
          afternoon: Math.round((afternoon / total) * 100),
          evening: Math.round((evening / total) * 100),
        }
      : { lateNight: 0, morning: 0, afternoon: 0, evening: 0 },
  };
}

export interface ListenerPersona {
  title: string;
  subtitle: string;
  tag: string;
}

export function computeListenerPersona(input: {
  clock: ListeningClockStats;
  statusPlays: Record<string, number>;
  totalPlays: number;
  losslessPct: number;
  avgBpm: number | null;
  exploredPct: number;
}): ListenerPersona {
  const { clock, statusPlays, totalPlays, losslessPct, avgBpm, exploredPct } = input;
  const leakedPlays = (statusPlays.leaked ?? 0) + (statusPlays.session ?? 0) + (statusPlays.unsurfaced ?? 0);
  const leakedPct = totalPlays > 0 ? (leakedPlays / totalPlays) * 100 : 0;

  if (totalPlays >= 5 && clock.timeBands.lateNight >= 40) {
    return {
      title: 'Late-Night 999 Owl',
      subtitle: `${clock.timeBands.lateNight}% of your verified sessions happen between 10 PM and 5 AM.`,
      tag: 'Nocturnal',
    };
  }
  if (totalPlays >= 5 && leakedPct >= 65) {
    return {
      title: 'Vault Grail Archivist',
      subtitle: `${Math.round(leakedPct)}% of your plays are unreleased leaks, sessions, and grails.`,
      tag: 'Deep Cuts',
    };
  }
  if (exploredPct >= 35 && totalPlays >= 10) {
    return {
      title: 'Vault Completionist',
      subtitle: `You have explored ${Math.round(exploredPct)}% of your entire local library.`,
      tag: 'Explorer',
    };
  }
  if (losslessPct >= 45) {
    return {
      title: 'Studio Audiophile',
      subtitle: `${Math.round(losslessPct)}% of your local vault is archived in lossless audio.`,
      tag: 'Hi-Fi',
    };
  }
  if (avgBpm !== null && avgBpm >= 148) {
    return {
      title: 'High-Tempo Energy',
      subtitle: `Your rotation averages ${Math.round(avgBpm)} BPM — fast flows and hard drums.`,
      tag: `${Math.round(avgBpm)} BPM`,
    };
  }
  if (avgBpm !== null && avgBpm <= 118) {
    return {
      title: 'Melodic Heartbreak Soul',
      subtitle: `Your rotation averages ${Math.round(avgBpm)} BPM — slow-burn emo & introspective cuts.`,
      tag: `${Math.round(avgBpm)} BPM`,
    };
  }
  if (totalPlays >= 5 && clock.timeBands.morning >= 35) {
    return {
      title: 'Morning Session Starter',
      subtitle: `${clock.timeBands.morning}% of your listening kicks off in the morning hours.`,
      tag: 'Early Bird',
    };
  }
  return {
    title: '999 Vault Curator',
    subtitle: 'Building your personal Juice WRLD listening timeline with 70% anti-cheat verification.',
    tag: '999 Club',
  };
}

export interface SonicAndVaultAnalytics {
  avgBpm: number | null;
  bpmSource: 'plays' | 'vault' | 'none';
  bpmBuckets: Array<{ label: string; range: string; count: number; pct: number }>;
  topKeys: Array<{ key: string; weight: number; tracksCount: number }>;
  topLocations: Array<{ location: string; plays: number; tracksCount: number }>;
  topEngineers: Array<{ name: string; plays: number; tracksCount: number }>;
  topFeaturedArtists: Array<{ name: string; plays: number; tracksCount: number }>;
  yearTimeline: Array<{ year: number; seconds: number; plays: number; tracksCount: number }>;
  vaultHealth: {
    totalTracks: number;
    totalDurationSec: number;
    totalSizeBytes: number;
    taggedCount: number;
    taggedPct: number;
    lyricsCount: number;
    lyricsPct: number;
    losslessCount: number;
    losslessPct: number;
    exploredCount: number;
    exploredPct: number;
    favoritesCount: number;
    unplayedCount: number;
    avgBitrateKbps: number | null;
  };
}

function extractTrackYear(track: AudioTrack): number | null {
  if (track.recordedDate) {
    const m = /\b(201[4-9]|202[0-6])\b/.exec(track.recordedDate);
    if (m) return parseInt(m[1]!, 10);
  }
  if (track.year && track.year >= 2014 && track.year <= 2026) return track.year;
  if (track.releasedDate) {
    const m = /\b(201[4-9]|202[0-6])\b/.exec(track.releasedDate);
    if (m) return parseInt(m[1]!, 10);
  }
  return null;
}

export function computeSonicAndVaultAnalytics(
  tracks: AudioTrack[],
  trackPlays: Record<string, number>,
  trackSeconds: Record<string, number>
): SonicAndVaultAnalytics {
  let playWeightedBpmSum = 0;
  let playWeightedBpmTotal = 0;
  let vaultBpmSum = 0;
  let vaultBpmCount = 0;

  let slowCount = 0;
  let midCount = 0;
  let upbeatCount = 0;
  let fastCount = 0;

  const keyMap = new Map<string, { weight: number; tracksCount: number }>();
  const locMap = new Map<string, { plays: number; tracksCount: number }>();
  const engMap = new Map<string, { plays: number; tracksCount: number }>();
  const featMap = new Map<string, { plays: number; tracksCount: number }>();
  const yearMap = new Map<number, { seconds: number; plays: number; tracksCount: number }>();

  let totalDurationSec = 0;
  let totalSizeBytes = 0;
  let taggedCount = 0;
  let lyricsCount = 0;
  let losslessCount = 0;
  let exploredCount = 0;
  let favoritesCount = 0;
  let bitrateSum = 0;
  let bitrateCount = 0;

  for (const t of tracks) {
    const plays = trackPlays[t.id] ?? 0;
    const secs = trackSeconds[t.id] ?? 0;
    const weight = plays > 0 ? plays : 0;

    totalDurationSec += t.duration || 0;
    totalSizeBytes += t.fileSize || 0;
    if (t.juicewrldId || t.eraCode) taggedCount++;
    if (t.hasSyncedLyrics) lyricsCount++;
    if (t.lossless) losslessCount++;
    if (plays > 0 || secs >= 30) exploredCount++;
    if (t.isFavorite) favoritesCount++;
    if (t.bitrate && t.bitrate > 0) {
      bitrateSum += t.bitrate;
      bitrateCount++;
    }

    if (t.bpm && t.bpm >= 45 && t.bpm <= 240) {
      vaultBpmSum += t.bpm;
      vaultBpmCount++;
      if (plays > 0) {
        playWeightedBpmSum += t.bpm * plays;
        playWeightedBpmTotal += plays;
      }
      const bucketWeight = plays > 0 ? plays : 1;
      if (t.bpm < 115) slowCount += bucketWeight;
      else if (t.bpm < 135) midCount += bucketWeight;
      else if (t.bpm < 155) upbeatCount += bucketWeight;
      else fastCount += bucketWeight;
    }

    if (t.musicalKey?.trim()) {
      const k = t.musicalKey.trim();
      const prev = keyMap.get(k) ?? { weight: 0, tracksCount: 0 };
      keyMap.set(k, { weight: prev.weight + weight, tracksCount: prev.tracksCount + 1 });
    }

    if (t.location?.trim()) {
      const loc = t.location.trim();
      const prev = locMap.get(loc) ?? { plays: 0, tracksCount: 0 };
      locMap.set(loc, { plays: prev.plays + plays, tracksCount: prev.tracksCount + 1 });
    }

    for (const e of t.engineers ?? []) {
      const name = e.name?.trim();
      if (!name) continue;
      const prev = engMap.get(name) ?? { plays: 0, tracksCount: 0 };
      engMap.set(name, { plays: prev.plays + plays, tracksCount: prev.tracksCount + 1 });
    }

    for (const f of t.featuredArtists ?? []) {
      const name = f?.trim();
      if (!name || /^juice\s*wrld$/i.test(name) || /^juicethekidd$/i.test(name)) continue;
      const prev = featMap.get(name) ?? { plays: 0, tracksCount: 0 };
      featMap.set(name, { plays: prev.plays + plays, tracksCount: prev.tracksCount + 1 });
    }

    const yr = extractTrackYear(t);
    if (yr) {
      const prev = yearMap.get(yr) ?? { seconds: 0, plays: 0, tracksCount: 0 };
      yearMap.set(yr, {
        seconds: prev.seconds + secs,
        plays: prev.plays + plays,
        tracksCount: prev.tracksCount + 1,
      });
    }
  }

  const bpmBucketTotal = Math.max(1, slowCount + midCount + upbeatCount + fastCount);
  const hasBpm = slowCount + midCount + upbeatCount + fastCount > 0;
  const bpmBuckets = [
    { label: 'Slow / Melodic', range: '< 115 BPM', count: slowCount, pct: hasBpm ? Math.round((slowCount / bpmBucketTotal) * 100) : 0 },
    { label: 'Mid-Tempo', range: '115–134 BPM', count: midCount, pct: hasBpm ? Math.round((midCount / bpmBucketTotal) * 100) : 0 },
    { label: 'Upbeat Bounce', range: '135–154 BPM', count: upbeatCount, pct: hasBpm ? Math.round((upbeatCount / bpmBucketTotal) * 100) : 0 },
    { label: 'High-Energy', range: '155+ BPM', count: fastCount, pct: hasBpm ? Math.round((fastCount / bpmBucketTotal) * 100) : 0 },
  ];

  const topKeys = Array.from(keyMap.entries())
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => (b.weight !== a.weight ? b.weight - a.weight : b.tracksCount - a.tracksCount))
    .slice(0, 8);

  const topLocations = Array.from(locMap.entries())
    .map(([location, v]) => ({ location, ...v }))
    .sort((a, b) => (b.plays !== a.plays ? b.plays - a.plays : b.tracksCount - a.tracksCount))
    .slice(0, 6);

  const topEngineers = Array.from(engMap.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => (b.plays !== a.plays ? b.plays - a.plays : b.tracksCount - a.tracksCount))
    .slice(0, 6);

  const topFeaturedArtists = Array.from(featMap.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => (b.plays !== a.plays ? b.plays - a.plays : b.tracksCount - a.tracksCount))
    .slice(0, 6);

  const yearTimeline = Array.from(yearMap.entries())
    .map(([year, v]) => ({ year, ...v }))
    .sort((a, b) => a.year - b.year);

  const totalTracks = tracks.length;
  const pct = (n: number) => (totalTracks > 0 ? Math.round((n / totalTracks) * 100) : 0);

  return {
    avgBpm:
      playWeightedBpmTotal > 0
        ? Math.round(playWeightedBpmSum / playWeightedBpmTotal)
        : vaultBpmCount > 0
          ? Math.round(vaultBpmSum / vaultBpmCount)
          : null,
    bpmSource: playWeightedBpmTotal > 0 ? 'plays' : vaultBpmCount > 0 ? 'vault' : 'none',
    bpmBuckets,
    topKeys,
    topLocations,
    topEngineers,
    topFeaturedArtists,
    yearTimeline,
    vaultHealth: {
      totalTracks,
      totalDurationSec,
      totalSizeBytes,
      taggedCount,
      taggedPct: pct(taggedCount),
      lyricsCount,
      lyricsPct: pct(lyricsCount),
      losslessCount,
      losslessPct: pct(losslessCount),
      exploredCount,
      exploredPct: pct(exploredCount),
      favoritesCount,
      unplayedCount: Math.max(0, totalTracks - exploredCount),
      avgBitrateKbps: bitrateCount > 0 ? Math.round(bitrateSum / bitrateCount) : null,
    },
  };
}
