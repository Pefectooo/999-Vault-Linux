import type { AudioTrack, ListeningStats, VaultAchievement } from '../types';
import { computeListeningStreaks, getLocalDateKey } from './statsHelpers';

export interface DailyGoalProgress {
  todaySec: number;
  todayMin: number;
  goalMin: number;
  pct: number;
  met: boolean;
  remainingMin: number;
  daysMetLast14: number;
}

/**
 * Computes today's progress toward the user's daily listening goal, plus how many of the
 * last 14 days met the target.
 */
export function computeDailyGoalProgress(
  dailyActivity: Record<string, { seconds: number; plays: number }>,
  dailyGoalMinutes: number,
  now = new Date()
): DailyGoalProgress {
  const goalMin = Math.max(5, Math.min(480, Math.round(dailyGoalMinutes || 30)));
  const goalSec = goalMin * 60;
  const todayKey = getLocalDateKey(now);
  const todayRec = dailyActivity[todayKey];
  const todaySec = Math.max(0, todayRec?.seconds ?? 0);
  const todayMin = Math.floor(todaySec / 60);
  const pct = Math.min(100, Math.round((todaySec / goalSec) * 100));
  const met = todaySec >= goalSec;
  const remainingMin = met ? 0 : Math.max(1, Math.ceil((goalSec - todaySec) / 60));

  let daysMetLast14 = 0;
  for (let i = 0; i < 14; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const rec = dailyActivity[getLocalDateKey(d)];
    if (rec && rec.seconds >= goalSec) {
      daysMetLast14 += 1;
    }
  }

  return {
    todaySec,
    todayMin,
    goalMin,
    pct,
    met,
    remainingMin,
    daysMetLast14,
  };
}

/**
 * Evaluates 12 real verified achievements derived purely from local Vault library and
 * anti-cheat verified listening stats.
 */
export function computeVaultAchievements(
  stats: Pick<
    ListeningStats,
    | 'totalSeconds'
    | 'totalPlays'
    | 'trackPlays'
    | 'eraSeconds'
    | 'dailyActivity'
    | 'verifiedPlayLog'
  >,
  tracks: AudioTrack[]
): VaultAchievement[] {
  const { longestStreak } = computeListeningStreaks(stats.dailyActivity);
  const totalHours = Math.round((stats.totalSeconds / 3600) * 10) / 10;
  const totalPlays = stats.totalPlays || 0;

  const uniquePlayed = Object.values(stats.trackPlays).filter((p) => p > 0).length;
  const totalTracks = tracks.length;
  const exploredPct = totalTracks > 0 ? Math.round((uniquePlayed / totalTracks) * 100) : 0;

  const playedEras = Object.entries(stats.eraSeconds).filter(
    ([era, sec]) => era !== 'UNTAGGED' && sec >= 60
  ).length;

  let lateNightPlays = 0;
  for (const entry of stats.verifiedPlayLog) {
    const h = new Date(entry.playedAt).getHours();
    if (h >= 0 && h < 5) lateNightPlays += 1;
  }

  let losslessCount = 0;
  let syncedLyricsCount = 0;
  let dspConfiguredCount = 0;
  let ratedTracksCount = 0;

  for (const t of tracks) {
    const fmt = `${t.codec ?? ''} ${t.filePath}`.toLowerCase();
    if (fmt.includes('flac') || fmt.includes('wav') || fmt.includes('alac')) {
      losslessCount += 1;
    }
    if (t.hasSyncedLyrics) {
      syncedLyricsCount += 1;
    }
    if (t.dspProfile || (typeof t.syncOffsetMs === 'number' && t.syncOffsetMs !== 0)) {
      dspConfiguredCount += 1;
    }
    if (typeof t.rating === 'number' && t.rating >= 1) {
      ratedTracksCount += 1;
    }
  }

  const achievements: VaultAchievement[] = [
    {
      id: 'first-verified-play',
      title: 'First Spin',
      description: 'Complete your first anti-cheat verified track play (70%+ listened).',
      category: 'listening',
      unlocked: totalPlays >= 1,
      progress: Math.min(totalPlays, 1),
      target: 1,
      progressLabel: `${Math.min(totalPlays, 1)} / 1 play`,
      tier: 'bronze',
    },
    {
      id: 'century-club',
      title: '100 Verified Plays',
      description: 'Log 100 genuine verified plays across your local Vault.',
      category: 'listening',
      unlocked: totalPlays >= 100,
      progress: Math.min(totalPlays, 100),
      target: 100,
      progressLabel: `${Math.min(totalPlays, 100)} / 100 plays`,
      tier: 'silver',
    },
    {
      id: 'club-999',
      title: '999 Club',
      description: 'Reach 999 verified plays in your Juice WRLD archive.',
      category: 'listening',
      unlocked: totalPlays >= 999,
      progress: Math.min(totalPlays, 999),
      target: 999,
      progressLabel: `${Math.min(totalPlays, 999)} / 999 plays`,
      tier: 'diamond',
    },
    {
      id: 'ten-hours',
      title: 'Deep Listener',
      description: 'Accumulate 10 hours of genuine listening time.',
      category: 'listening',
      unlocked: totalHours >= 10,
      progress: Math.min(totalHours, 10),
      target: 10,
      progressLabel: `${Math.min(totalHours, 10).toFixed(1)} / 10 hrs`,
      tier: 'silver',
    },
    {
      id: 'fifty-hours',
      title: 'Vault Marathoner',
      description: 'Accumulate 50 hours of total listening time.',
      category: 'listening',
      unlocked: totalHours >= 50,
      progress: Math.min(totalHours, 50),
      target: 50,
      progressLabel: `${Math.min(totalHours, 50).toFixed(1)} / 50 hrs`,
      tier: 'gold',
    },
    {
      id: 'streak-7',
      title: 'Weekly Ritual',
      description: 'Maintain a 7-day consecutive listening streak.',
      category: 'streak',
      unlocked: longestStreak >= 7,
      progress: Math.min(longestStreak, 7),
      target: 7,
      progressLabel: `${Math.min(longestStreak, 7)} / 7 days`,
      tier: 'silver',
    },
    {
      id: 'streak-30',
      title: 'Unstoppable 30',
      description: 'Keep an active listening streak for 30 consecutive days.',
      category: 'streak',
      unlocked: longestStreak >= 30,
      progress: Math.min(longestStreak, 30),
      target: 30,
      progressLabel: `${Math.min(longestStreak, 30)} / 30 days`,
      tier: 'diamond',
    },
    {
      id: 'night-owl',
      title: 'After-Hours Session',
      description: 'Complete 15 verified plays between midnight and 5 AM.',
      category: 'streak',
      unlocked: lateNightPlays >= 15,
      progress: Math.min(lateNightPlays, 15),
      target: 15,
      progressLabel: `${Math.min(lateNightPlays, 15)} / 15 plays`,
      tier: 'gold',
    },
    {
      id: 'era-archivist',
      title: 'Era Archivist',
      description: 'Listen across at least 5 distinct Juice WRLD eras.',
      category: 'collection',
      unlocked: playedEras >= 5,
      progress: Math.min(playedEras, 5),
      target: 5,
      progressLabel: `${Math.min(playedEras, 5)} / 5 eras`,
      tier: 'gold',
    },
    {
      id: 'vault-explorer',
      title: 'Vault Explorer',
      description: 'Play at least 25% of all tracks in your local library.',
      category: 'collection',
      unlocked: totalTracks > 0 && exploredPct >= 25,
      progress: Math.min(exploredPct, 25),
      target: 25,
      progressLabel: `${Math.min(exploredPct, 25)}% / 25%`,
      tier: 'bronze',
    },
    {
      id: 'lossless-purist',
      title: 'Lossless Purist',
      description: 'Archive at least 25 FLAC/WAV lossless tracks in your Vault.',
      category: 'studio',
      unlocked: losslessCount >= 25,
      progress: Math.min(losslessCount, 25),
      target: 25,
      progressLabel: `${Math.min(losslessCount, 25)} / 25 files`,
      tier: 'silver',
    },
    {
      id: 'studio-curator',
      title: 'Studio Curator',
      description: 'Rate 20 tracks or customize per-track DSP / lyric sync settings.',
      category: 'studio',
      unlocked: ratedTracksCount + dspConfiguredCount >= 20 || syncedLyricsCount >= 50,
      progress: Math.min(ratedTracksCount + dspConfiguredCount, 20),
      target: 20,
      progressLabel: `${Math.min(ratedTracksCount + dspConfiguredCount, 20)} / 20 curated`,
      tier: 'gold',
    },
  ];

  return achievements;
}
