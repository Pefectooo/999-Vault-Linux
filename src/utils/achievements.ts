import type {
  AchievementCategory,
  AchievementTier,
  AudioTrack,
  DailyGameRecord,
  GameModeId,
  ListeningStats,
  ModeGameStats,
  Playlist,
  VaultAchievement,
} from '../types';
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

export interface AchievementExtras {
  playlists?: Playlist[];
  gameStats?: Partial<Record<GameModeId, ModeGameStats>>;
  dailyRecords?: Record<string, DailyGameRecord>;
  dailyGoalMinutes?: number;
  producerPlays?: Record<string, number>;
  statusPlays?: Record<string, number>;
  savedQuotesCount?: number;
  claimedQuestsCount?: number;
  topGrailIds?: string[];
}

export const ACHIEVEMENT_TIER_POINTS: Record<AchievementTier, number> = {
  bronze: 15,
  silver: 35,
  gold: 75,
  diamond: 150,
  legendary: 300,
};

export interface AchievementSummary {
  total: number;
  unlocked: number;
  completionPct: number;
  earnedPoints: number;
  maxPoints: number;
  rankTitle: string;
  nextRankTitle: string | null;
  nextRankPoints: number | null;
  byTier: Record<AchievementTier, { unlocked: number; total: number }>;
  byCategory: Record<AchievementCategory, { unlocked: number; total: number }>;
  closestLocked: VaultAchievement[];
}

const VAULT_RANKS: Array<{ minPoints: number; title: string }> = [
  { minPoints: 0, title: 'Vault Initiate' },
  { minPoints: 150, title: 'Crate Digger' },
  { minPoints: 400, title: 'Studio Regular' },
  { minPoints: 800, title: 'Era Archivist' },
  { minPoints: 1400, title: 'Session Engineer' },
  { minPoints: 2200, title: 'Grail Hunter' },
  { minPoints: 3200, title: '999 Virtuoso' },
  { minPoints: 4500, title: 'Vault Master' },
  { minPoints: 6000, title: '999 Immortal' },
];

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

function makeAch(
  id: string,
  title: string,
  description: string,
  category: AchievementCategory,
  tier: AchievementTier,
  rawProgress: number,
  target: number,
  formatLabel: (clamped: number, target: number) => string,
  unlockedOverride?: boolean,
  secretMeta?: { secret: true; secretHint: string }
): VaultAchievement {
  const safeTarget = Math.max(1, target);
  const clamped = Math.max(0, Math.min(rawProgress, safeTarget));
  const unlocked = unlockedOverride ?? rawProgress >= safeTarget;
  return {
    id,
    title,
    description,
    category,
    tier,
    points: ACHIEVEMENT_TIER_POINTS[tier],
    unlocked,
    progress: clamped,
    target: safeTarget,
    progressLabel: formatLabel(clamped, safeTarget),
    ...(secretMeta ? { secret: true, secretHint: secretMeta.secretHint } : {}),
  };
}

/**
 * Evaluates 84 real verified achievements (including 12 Secret Trophies) derived purely
 * from local Vault library, playlists, Vaultle game records, quests, quote cards, and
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
  > &
    Partial<Pick<ListeningStats, 'producerPlays' | 'statusPlays'>>,
  tracks: AudioTrack[],
  extras?: AchievementExtras
): VaultAchievement[] {
  const { longestStreak } = computeListeningStreaks(stats.dailyActivity);
  const totalMinutes = Math.floor((stats.totalSeconds || 0) / 60);
  const totalHours = Math.round((stats.totalSeconds / 3600) * 10) / 10;
  const totalPlays = stats.totalPlays || 0;

  const trackPlayValues = Object.values(stats.trackPlays);
  const uniquePlayed = trackPlayValues.filter((p) => p > 0).length;
  const maxSingleTrackPlays = trackPlayValues.reduce((max, p) => (p > max ? p : max), 0);

  const totalTracks = tracks.length;
  const exploredPct = totalTracks > 0 ? Math.round((uniquePlayed / totalTracks) * 100) : 0;

  const playedEras = Object.entries(stats.eraSeconds).filter(
    ([era, sec]) => era !== 'UNTAGGED' && sec >= 60
  ).length;

  const gbgrHours = Math.round(((stats.eraSeconds.GBGR ?? 0) / 3600) * 10) / 10;
  const wodHours = Math.round(((stats.eraSeconds.WOD ?? 0) / 3600) * 10) / 10;
  const drflHours = Math.round(((stats.eraSeconds.DRFL ?? 0) / 3600) * 10) / 10;
  const outsidersHours =
    Math.round((((stats.eraSeconds.OUT ?? 0) + (stats.eraSeconds.POST ?? 0)) / 3600) * 10) / 10;
  const earlyRootsHours =
    Math.round(
      (((stats.eraSeconds['999'] ?? 0) +
        (stats.eraSeconds.JUTE ?? 0) +
        (stats.eraSeconds.JWD ?? 0) +
        (stats.eraSeconds.JW999 ?? 0)) /
        3600) *
        10
    ) / 10;

  let lateNightPlays = 0;
  let earlyMorningPlays = 0;
  let weekendPlays = 0;
  let threeAmPlays = 0;

  // Per-day aggregations from verifiedPlayLog for secret milestones
  const dayTrackCounts = new Map<string, number>();
  const dayErasMap = new Map<string, Set<string>>();

  for (const entry of stats.verifiedPlayLog) {
    if (!Number.isFinite(entry.playedAt)) continue;
    const dt = new Date(entry.playedAt);
    const h = dt.getHours();
    const day = dt.getDay();
    if (h >= 0 && h < 5) lateNightPlays += 1;
    if (h === 3) threeAmPlays += 1;
    if (h >= 5 && h < 9) earlyMorningPlays += 1;
    if (day === 0 || day === 6) weekendPlays += 1;

    const dKey = getLocalDateKey(dt);
    const dtKey = `${dKey}::${entry.trackId}`;
    dayTrackCounts.set(dtKey, (dayTrackCounts.get(dtKey) ?? 0) + 1);
    if (entry.eraCode && entry.eraCode !== 'UNTAGGED') {
      let set = dayErasMap.get(dKey);
      if (!set) {
        set = new Set<string>();
        dayErasMap.set(dKey, set);
      }
      set.add(entry.eraCode);
    }
  }

  let maxSameTrackSingleDay = 0;
  for (const cnt of dayTrackCounts.values()) {
    if (cnt > maxSameTrackSingleDay) maxSameTrackSingleDay = cnt;
  }

  let maxDistinctErasSingleDay = 0;
  for (const set of dayErasMap.values()) {
    if (set.size > maxDistinctErasSingleDay) maxDistinctErasSingleDay = set.size;
  }

  let peakDaySeconds = 0;
  let peakDayPlays = 0;
  const goalSec = Math.max(5, Math.min(480, Math.round(extras?.dailyGoalMinutes ?? 30))) * 60;
  let totalGoalDaysMet = 0;
  for (const rec of Object.values(stats.dailyActivity)) {
    if (!rec) continue;
    if (rec.seconds > peakDaySeconds) peakDaySeconds = rec.seconds;
    if (rec.plays > peakDayPlays) peakDayPlays = rec.plays;
    if (rec.seconds >= goalSec) totalGoalDaysMet += 1;
  }
  const peakDayHours = Math.round((peakDaySeconds / 3600) * 10) / 10;

  const dailyGoal = computeDailyGoalProgress(
    stats.dailyActivity,
    extras?.dailyGoalMinutes ?? 30
  );

  let losslessCount = 0;
  let syncedLyricsCount = 0;
  let dspConfiguredCount = 0;
  let ratedTracksCount = 0;
  let fiveStarCount = 0;
  let favoritesCount = 0;
  let organizedMetaCount = 0;
  let analyzedHarmonicCount = 0;
  let sessionOrLongPlays = 0;

  for (const t of tracks) {
    const fmt = `${t.codec ?? ''} ${t.filePath}`.toLowerCase();
    if (t.lossless || fmt.includes('flac') || fmt.includes('wav') || fmt.includes('alac')) {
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
      if (t.rating >= 5) fiveStarCount += 1;
    }
    if (t.isFavorite) {
      favoritesCount += 1;
    }
    const hasMetaOrganization =
      (t.userTags && t.userTags.length > 0) ||
      (t.chapters && t.chapters.length > 0) ||
      (t.cuePoints && t.cuePoints.length > 0) ||
      (t.timestampNotes && t.timestampNotes.length > 0);
    if (hasMetaOrganization) {
      organizedMetaCount += 1;
    }
    if (typeof t.bpm === 'number' && t.bpm > 0 && Boolean(t.musicalKey)) {
      analyzedHarmonicCount += 1;
    }
    const playsForTrack = stats.trackPlays[t.id] ?? 0;
    if (playsForTrack > 0 && (t.status === 'session' || t.duration >= 420)) {
      sessionOrLongPlays += playsForTrack;
    }
  }

  const producerPlays = extras?.producerPlays ?? stats.producerPlays ?? {};
  const distinctProducersPlayed = Object.values(producerPlays).filter((p) => p > 0).length;

  const statusPlays = extras?.statusPlays ?? stats.statusPlays ?? {};
  const unreleasedPlays = (statusPlays.leaked ?? 0) + (statusPlays.unsurfaced ?? 0);

  const playlists = extras?.playlists ?? [];
  const playlistCount = playlists.length;

  const gameStats = extras?.gameStats;
  const modes: GameModeId[] = ['audio', 'lyrics', 'era-year', 'unsurfaced'];
  let vaultlePlayed = 0;
  let vaultleWins = 0;
  let vaultleBestStreak = 0;
  let vaultleModesWon = 0;
  let vaultleTotalPoints = 0;
  let vaultleFirstGuessWins = 0;
  if (gameStats) {
    for (const m of modes) {
      const st = gameStats[m];
      if (!st) continue;
      vaultlePlayed += st.gamesPlayed || 0;
      vaultleWins += st.gamesWon || 0;
      vaultleFirstGuessWins += st.distribution?.[0] ?? 0;
      if (st.bestStreak > vaultleBestStreak) vaultleBestStreak = st.bestStreak;
      if (st.gamesWon > 0) vaultleModesWon += 1;
      vaultleTotalPoints += st.totalPoints || 0;
    }
  }

  const savedQuotesCount = extras?.savedQuotesCount ?? 0;
  const claimedQuestsCount = extras?.claimedQuestsCount ?? 0;
  const topGrailsCount = extras?.topGrailIds?.length ?? 0;

  return [
    // ── LISTENING (15) ───────────────────────────────────────────────────────
    makeAch(
      'first-verified-play',
      'First Spin',
      'Complete your first anti-cheat verified track play (70%+ listened).',
      'listening',
      'bronze',
      totalPlays,
      1,
      (c, t) => `${c} / ${t} play`
    ),
    makeAch(
      'twenty-five-plays',
      'Warming Up',
      'Log 25 genuine verified plays across your local Vault.',
      'listening',
      'bronze',
      totalPlays,
      25,
      (c, t) => `${c} / ${t} plays`
    ),
    makeAch(
      'century-club',
      '100 Verified Plays',
      'Log 100 genuine verified plays across your local Vault.',
      'listening',
      'silver',
      totalPlays,
      100,
      (c, t) => `${c} / ${t} plays`
    ),
    makeAch(
      'two-fifty-plays',
      'Quarter-Thousand Spins',
      'Reach 250 verified track plays in your archive.',
      'listening',
      'silver',
      totalPlays,
      250,
      (c, t) => `${c} / ${t} plays`
    ),
    makeAch(
      'five-hundred-plays',
      'Halfway to 999',
      'Reach 500 verified plays across your archive.',
      'listening',
      'gold',
      totalPlays,
      500,
      (c, t) => `${c} / ${t} plays`
    ),
    makeAch(
      'club-999',
      '999 Club',
      'Reach 999 verified plays in your Juice WRLD archive.',
      'listening',
      'diamond',
      totalPlays,
      999,
      (c, t) => `${c} / ${t} plays`
    ),
    makeAch(
      'vault-immortal',
      '2,500 Spins Legend',
      'Log 2,500 verified plays — true archival devotion.',
      'listening',
      'legendary',
      totalPlays,
      2500,
      (c, t) => `${c.toLocaleString()} / ${t.toLocaleString()} plays`
    ),
    makeAch(
      'five-thousand-plays',
      '5,000 Vault Eternal',
      'Cross 5,000 verified plays across your personal Juice WRLD archive.',
      'listening',
      'legendary',
      totalPlays,
      5000,
      (c, t) => `${c.toLocaleString()} / ${t.toLocaleString()} plays`
    ),
    makeAch(
      'first-hour',
      'First Hour In',
      'Accumulate your first full hour of verified Vault playback.',
      'listening',
      'bronze',
      totalHours,
      1,
      (c, t) => `${c.toFixed(1)} / ${t} hr`
    ),
    makeAch(
      'ten-hours',
      'Deep Listener',
      'Accumulate 10 hours of genuine listening time.',
      'listening',
      'silver',
      totalHours,
      10,
      (c, t) => `${c.toFixed(1)} / ${t} hrs`
    ),
    makeAch(
      'fifty-hours',
      'Vault Marathoner',
      'Accumulate 50 hours of total listening time.',
      'listening',
      'gold',
      totalHours,
      50,
      (c, t) => `${c.toFixed(1)} / ${t} hrs`
    ),
    makeAch(
      'hundred-hours',
      'Century of Sound',
      'Accumulate 100 hours of verified listening time.',
      'listening',
      'diamond',
      totalHours,
      100,
      (c, t) => `${c.toFixed(1)} / ${t} hrs`
    ),
    makeAch(
      'two-hundred-hours',
      'Endless Studio Tape',
      'Accumulate 200 hours of genuine Vault playback.',
      'listening',
      'legendary',
      totalHours,
      200,
      (c, t) => `${c.toFixed(1)} / ${t} hrs`
    ),
    makeAch(
      'on-repeat-obsessed',
      'Heavy Rotation',
      'Play any single track 25 verified times.',
      'listening',
      'silver',
      maxSingleTrackPlays,
      25,
      (c, t) => `${c} / ${t} plays on top track`
    ),
    makeAch(
      'grail-devotee',
      'Signature Grail',
      'Play a single favorite track 100 verified times.',
      'listening',
      'diamond',
      maxSingleTrackPlays,
      100,
      (c, t) => `${c} / ${t} plays on top track`
    ),

    // ── STREAKS & HABITS (13) ────────────────────────────────────────────────
    makeAch(
      'streak-3',
      'Three-Day Spark',
      'Listen for 3 consecutive calendar days.',
      'streak',
      'bronze',
      longestStreak,
      3,
      (c, t) => `${c} / ${t} days`
    ),
    makeAch(
      'streak-7',
      'Weekly Ritual',
      'Maintain a 7-day consecutive listening streak.',
      'streak',
      'silver',
      longestStreak,
      7,
      (c, t) => `${c} / ${t} days`
    ),
    makeAch(
      'streak-14',
      'Fortnight Flow',
      'Keep your listening streak alive for 14 consecutive days.',
      'streak',
      'gold',
      longestStreak,
      14,
      (c, t) => `${c} / ${t} days`
    ),
    makeAch(
      'streak-30',
      'Unstoppable 30',
      'Keep an active listening streak for 30 consecutive days.',
      'streak',
      'diamond',
      longestStreak,
      30,
      (c, t) => `${c} / ${t} days`
    ),
    makeAch(
      'streak-60',
      'Sixty-Day Pulse',
      'Hold a 60-day consecutive Vault listening streak.',
      'streak',
      'diamond',
      longestStreak,
      60,
      (c, t) => `${c} / ${t} days`
    ),
    makeAch(
      'streak-99',
      '99-Day Devotion',
      'Hold a 99-day uninterrupted listening streak.',
      'streak',
      'legendary',
      longestStreak,
      99,
      (c, t) => `${c} / ${t} days`
    ),
    makeAch(
      'daily-goal-first',
      'Target Locked',
      'Complete your daily listening goal for the first time.',
      'streak',
      'bronze',
      totalGoalDaysMet,
      1,
      (c, t) => `${c} / ${t} day`
    ),
    makeAch(
      'daily-goal-7',
      'Goal Crusher',
      'Hit your daily listening target on at least 7 of the last 14 days.',
      'streak',
      'silver',
      dailyGoal.daysMetLast14,
      7,
      (c, t) => `${c} / ${t} days met`
    ),
    makeAch(
      'daily-goal-12',
      'Relentless Discipline',
      'Hit your daily listening target on 12 of the last 14 days.',
      'streak',
      'gold',
      dailyGoal.daysMetLast14,
      12,
      (c, t) => `${c} / ${t} days met`
    ),
    makeAch(
      'night-owl',
      'After-Hours Session',
      'Complete 15 verified plays between midnight and 5 AM.',
      'streak',
      'gold',
      lateNightPlays,
      15,
      (c, t) => `${c} / ${t} late plays`
    ),
    makeAch(
      'early-bird',
      'Morning Freestyle',
      'Complete 15 verified plays between 5 AM and 9 AM.',
      'streak',
      'silver',
      earlyMorningPlays,
      15,
      (c, t) => `${c} / ${t} morning plays`
    ),
    makeAch(
      'marathon-day',
      'All-Day Rotation',
      'Log 3+ hours of verified listening in a single calendar day.',
      'streak',
      'gold',
      peakDayHours,
      3,
      (c, t) => `${c.toFixed(1)} / ${t} hrs peak day`
    ),
    makeAch(
      'weekend-warrior',
      'Weekend Binge',
      'Complete 50 verified plays on Saturdays and Sundays.',
      'streak',
      'silver',
      weekendPlays,
      50,
      (c, t) => `${c} / ${t} weekend plays`
    ),

    // ── COLLECTION & DISCOVERY (13) ──────────────────────────────────────────
    makeAch(
      'first-crate',
      'First Crate',
      'Index at least 10 tracks into your local Vault library.',
      'collection',
      'bronze',
      totalTracks,
      10,
      (c, t) => `${c} / ${t} tracks`
    ),
    makeAch(
      'vault-starter',
      'Vault Architect',
      'Index at least 50 tracks into your local Vault library.',
      'collection',
      'bronze',
      totalTracks,
      50,
      (c, t) => `${c} / ${t} tracks`
    ),
    makeAch(
      'curated-vault-200',
      'Curated Shelf',
      'Grow your local Vault library to 200+ tracks.',
      'collection',
      'silver',
      totalTracks,
      200,
      (c, t) => `${c} / ${t} tracks`
    ),
    makeAch(
      'vault-hoarder',
      'Deep Archive',
      'Build a local Vault library of 500 or more tracks.',
      'collection',
      'gold',
      totalTracks,
      500,
      (c, t) => `${c} / ${t} tracks`
    ),
    makeAch(
      'vault-titan',
      'Complete 999 Archive',
      'Index 1,500+ tracks across your local Vault collection.',
      'collection',
      'legendary',
      totalTracks,
      1500,
      (c, t) => `${c.toLocaleString()} / ${t.toLocaleString()} tracks`
    ),
    makeAch(
      'vault-explorer',
      'Vault Explorer',
      'Play at least 25% of all tracks in your local library.',
      'collection',
      'bronze',
      exploredPct,
      25,
      (c, t) => `${c}% / ${t}%`,
      totalTracks > 0 && exploredPct >= 25
    ),
    makeAch(
      'vault-half-sweep',
      'Half-Catalog Sweep',
      'Play at least 50% of all tracks in your local library.',
      'collection',
      'gold',
      exploredPct,
      50,
      (c, t) => `${c}% / ${t}%`,
      totalTracks > 0 && exploredPct >= 50
    ),
    makeAch(
      'vault-completionist',
      'Full Catalog Sweep',
      'Play at least 75% of every track in your local Vault.',
      'collection',
      'diamond',
      exploredPct,
      75,
      (c, t) => `${c}% / ${t}%`,
      totalTracks > 0 && exploredPct >= 75
    ),
    makeAch(
      'favorite-curated',
      'Heart of the Vault',
      'Mark 25 tracks as favorites for quick access.',
      'collection',
      'bronze',
      favoritesCount,
      25,
      (c, t) => `${c} / ${t} favorites`
    ),
    makeAch(
      'favorite-centurion',
      '100 Liked Grails',
      'Curate 100 tracks into your Favorites vault.',
      'collection',
      'gold',
      favoritesCount,
      100,
      (c, t) => `${c} / ${t} favorites`
    ),
    makeAch(
      'playlist-builder',
      'Mixtape Director',
      'Curate 5 or more custom or smart playlists.',
      'collection',
      'silver',
      playlistCount,
      5,
      (c, t) => `${c} / ${t} playlists`
    ),
    makeAch(
      'unreleased-hunter',
      'Unreleased Hunter',
      'Log 100 verified plays on leaked or unsurfaced tracks.',
      'collection',
      'gold',
      unreleasedPlays,
      100,
      (c, t) => `${c} / ${t} plays`
    ),
    makeAch(
      'session-freak',
      'Studio Session Addict',
      'Log 25 verified plays on studio sessions or 7+ minute cuts.',
      'collection',
      'gold',
      sessionOrLongPlays,
      25,
      (c, t) => `${c} / ${t} session plays`
    ),

    // ── ERAS & PRODUCERS (10) ────────────────────────────────────────────────
    makeAch(
      'era-hopper-3',
      'Era Hopper',
      'Explore tracks from 3 distinct Juice WRLD eras.',
      'eras',
      'bronze',
      playedEras,
      3,
      (c, t) => `${c} / ${t} eras`
    ),
    makeAch(
      'era-archivist',
      'Era Archivist',
      'Listen across at least 5 distinct Juice WRLD eras.',
      'eras',
      'gold',
      playedEras,
      5,
      (c, t) => `${c} / ${t} eras`
    ),
    makeAch(
      'era-omni',
      'Timeline Completionist',
      'Explore 10 distinct Juice WRLD eras in your listening history.',
      'eras',
      'diamond',
      playedEras,
      10,
      (c, t) => `${c} / ${t} eras`
    ),
    makeAch(
      'gbgr-loyalist',
      'Heartbreak Era',
      'Spend 5+ hours immersed in Goodbye & Good Riddance era tracks.',
      'eras',
      'silver',
      gbgrHours,
      5,
      (c, t) => `${c.toFixed(1)} / ${t} hrs`
    ),
    makeAch(
      'wod-veteran',
      'WRLD On Drugs Tape',
      'Spend 3+ hours locked into WRLD On Drugs era tracks.',
      'eras',
      'silver',
      wodHours,
      3,
      (c, t) => `${c.toFixed(1)} / ${t} hrs`
    ),
    makeAch(
      'drfl-racer',
      'Death Race Rider',
      'Spend 5+ hours immersed in Death Race for Love era tracks.',
      'eras',
      'silver',
      drflHours,
      5,
      (c, t) => `${c.toFixed(1)} / ${t} hrs`
    ),
    makeAch(
      'outsiders-explorer',
      'Outsiders Seeker',
      'Spend 5+ hours across Outsiders & Posthumous era tracks.',
      'eras',
      'gold',
      outsidersHours,
      5,
      (c, t) => `${c.toFixed(1)} / ${t} hrs`
    ),
    makeAch(
      'early-roots-999',
      'SoundCloud Roots',
      'Spend 3+ hours exploring early 999 / JuicetheKidd era recordings.',
      'eras',
      'silver',
      earlyRootsHours,
      3,
      (c, t) => `${c.toFixed(1)} / ${t} hrs`
    ),
    makeAch(
      'producer-connoisseur',
      'Beat Connoisseur',
      'Log verified plays across 10 different producers.',
      'eras',
      'silver',
      distinctProducersPlayed,
      10,
      (c, t) => `${c} / ${t} producers`
    ),
    makeAch(
      'producer-encyclopedia',
      'Producer Encyclopedia',
      'Log verified plays across 25 different credited producers.',
      'eras',
      'gold',
      distinctProducersPlayed,
      25,
      (c, t) => `${c} / ${t} producers`
    ),

    // ── STUDIO & CURATION (12) ───────────────────────────────────────────────
    makeAch(
      'lossless-starter',
      'Hi-Fi Curious',
      'Archive your first 5 lossless FLAC, WAV, or ALAC tracks.',
      'studio',
      'bronze',
      losslessCount,
      5,
      (c, t) => `${c} / ${t} files`
    ),
    makeAch(
      'lossless-purist',
      'Lossless Purist',
      'Archive at least 25 FLAC, WAV, or ALAC lossless tracks.',
      'studio',
      'silver',
      losslessCount,
      25,
      (c, t) => `${c} / ${t} files`
    ),
    makeAch(
      'audiophile-vault',
      'Master Tape Vault',
      'Archive 150+ lossless tracks for reference-grade playback.',
      'studio',
      'diamond',
      losslessCount,
      150,
      (c, t) => `${c} / ${t} files`
    ),
    makeAch(
      'first-synced-lrc',
      'First Synced Verse',
      'Sync `.lrc` karaoke lyrics on 10 local Vault tracks.',
      'studio',
      'bronze',
      syncedLyricsCount,
      10,
      (c, t) => `${c} / ${t} tracks`
    ),
    makeAch(
      'karaoke-ready',
      'Karaoke Ready',
      'Sync clean `.lrc` lyrics on at least 50 Vault tracks.',
      'studio',
      'silver',
      syncedLyricsCount,
      50,
      (c, t) => `${c} / ${t} tracks`
    ),
    makeAch(
      'lyric-librarian',
      'Lyric Encyclopedia',
      'Build a synced karaoke library of 250+ `.lrc` tracks.',
      'studio',
      'gold',
      syncedLyricsCount,
      250,
      (c, t) => `${c} / ${t} tracks`
    ),
    makeAch(
      'studio-curator',
      'Studio Curator',
      'Rate 20 tracks or customize per-track DSP / lyric sync offsets.',
      'studio',
      'gold',
      ratedTracksCount + dspConfiguredCount,
      20,
      (c, t) => `${c} / ${t} curated`,
      ratedTracksCount + dspConfiguredCount >= 20 || syncedLyricsCount >= 50
    ),
    makeAch(
      'five-star-critic',
      'Five-Star Critic',
      'Award a 5-star rating to 15 all-time favorite grails.',
      'studio',
      'bronze',
      fiveStarCount,
      15,
      (c, t) => `${c} / ${t} five-star`
    ),
    makeAch(
      'tough-critic-50',
      'Archive Reviewer',
      'Rate 50+ tracks in your library to dial in your top grails.',
      'studio',
      'silver',
      ratedTracksCount,
      50,
      (c, t) => `${c} / ${t} rated`
    ),
    makeAch(
      'tag-organizer',
      'Metadata Tactician',
      'Add custom tags, cue points, chapters, or timestamp notes to 25 tracks.',
      'studio',
      'silver',
      organizedMetaCount,
      25,
      (c, t) => `${c} / ${t} tracks`
    ),
    makeAch(
      'sonic-mapper',
      'Harmonic Analyst',
      'Analyze BPM and musical key on 100+ tracks for Auto-Mix DJ.',
      'studio',
      'silver',
      analyzedHarmonicCount,
      100,
      (c, t) => `${c} / ${t} analyzed`
    ),
    makeAch(
      'quote-card-archivist',
      'Lyric Card Archivist',
      'Save 3 favorite karaoke verses into your Vault Quote Gallery.',
      'studio',
      'bronze',
      savedQuotesCount,
      3,
      (c, t) => `${c} / ${t} quotes`
    ),

    // ── 999 VAULTLE (9) ──────────────────────────────────────────────────────
    makeAch(
      'vaultle-first-win',
      'First Guess Right',
      'Win your first round in any 999 Vaultle game mode.',
      'vaultle',
      'bronze',
      vaultleWins,
      1,
      (c, t) => `${c} / ${t} win`
    ),
    makeAch(
      'vaultle-ten-wins',
      'Trivia Regular',
      'Win 10 total rounds across 999 Vaultle modes.',
      'vaultle',
      'silver',
      vaultleWins,
      10,
      (c, t) => `${c} / ${t} wins`
    ),
    makeAch(
      'vaultle-twenty-five-wins',
      'Vaultle Veteran',
      'Win 25 total rounds across 999 Vaultle modes.',
      'vaultle',
      'gold',
      vaultleWins,
      25,
      (c, t) => `${c} / ${t} wins`
    ),
    makeAch(
      'vaultle-fifty-wins',
      '999 Lore Master',
      'Win 50 total rounds across 999 Vaultle modes.',
      'vaultle',
      'diamond',
      vaultleWins,
      50,
      (c, t) => `${c} / ${t} wins`
    ),
    makeAch(
      'vaultle-grinder-25',
      'Daily Challenger',
      'Play 25 total rounds across all 999 Vaultle modes.',
      'vaultle',
      'silver',
      vaultlePlayed,
      25,
      (c, t) => `${c} / ${t} rounds`
    ),
    makeAch(
      'vaultle-streak-5',
      'Hot Hand',
      'Reach a 5-round winning streak in any 999 Vaultle mode.',
      'vaultle',
      'gold',
      vaultleBestStreak,
      5,
      (c, t) => `${c} / ${t} streak`
    ),
    makeAch(
      'vaultle-streak-10',
      'Unstoppable Mind',
      'Reach a 10-round winning streak in any 999 Vaultle mode.',
      'vaultle',
      'diamond',
      vaultleBestStreak,
      10,
      (c, t) => `${c} / ${t} streak`
    ),
    makeAch(
      'vaultle-all-modes',
      'Quadruple Threat',
      'Win at least 1 round in all 4 Vaultle modes (Audio, Lyrics, Era, Unsurfaced).',
      'vaultle',
      'gold',
      vaultleModesWon,
      4,
      (c, t) => `${c} / ${t} modes`
    ),
    makeAch(
      'vaultle-points-5k',
      'Vaultle Champion',
      'Earn 5,000+ cumulative points across 999 Vaultle challenges.',
      'vaultle',
      'diamond',
      vaultleTotalPoints,
      5000,
      (c, t) => `${c.toLocaleString()} / ${t.toLocaleString()} pts`
    ),

    // ── SECRET TROPHIES (12) ─────────────────────────────────────────────────
    makeAch(
      'secret-999-minutes',
      '999 Minutes of 999',
      'Accumulate 999 verified minutes of local Vault playback.',
      'secret',
      'gold',
      totalMinutes,
      999,
      (c, t) => `${c.toLocaleString()} / ${t} min`,
      undefined,
      { secret: true, secretHint: 'A sacred triple-digit minute milestone awaits.' }
    ),
    makeAch(
      'secret-witching-hour',
      '3 AM Studio Ghost',
      'Complete 5 verified plays during the 3:00 AM hour.',
      'secret',
      'gold',
      threeAmPlays,
      5,
      (c, t) => `${c} / ${t} plays at 3 AM`,
      undefined,
      { secret: true, secretHint: 'Spin tracks when the clock strikes three in the dead of night.' }
    ),
    makeAch(
      'secret-single-day-obsession',
      'Loop Syndrome',
      'Play the exact same track 10+ verified times in a single day.',
      'secret',
      'gold',
      maxSameTrackSingleDay,
      10,
      (c, t) => `${c} / ${t} same-day plays`,
      undefined,
      { secret: true, secretHint: 'Let one song take over an entire day on repeat.' }
    ),
    makeAch(
      'secret-triple-era-day',
      'Era Time Traveler',
      'Listen to tracks from 4+ distinct Juice WRLD eras in a single day.',
      'secret',
      'silver',
      maxDistinctErasSingleDay,
      4,
      (c, t) => `${c} / ${t} eras in 1 day`,
      undefined,
      { secret: true, secretHint: 'Jump across four chapters of the timeline before midnight.' }
    ),
    makeAch(
      'secret-vaultle-sniper',
      'One-Shot Sniper',
      'Win 3 rounds of 999 Vaultle on your very first guess.',
      'secret',
      'diamond',
      vaultleFirstGuessWins,
      3,
      (c, t) => `${c} / ${t} first-guess wins`,
      undefined,
      { secret: true, secretHint: 'Trust your ear and nail three Vaultle answers on attempt #1.' }
    ),
    makeAch(
      'secret-marathon-binge',
      '15-Track Binge',
      'Complete 15+ verified plays inside a single calendar day.',
      'secret',
      'silver',
      peakDayPlays,
      15,
      (c, t) => `${c} / ${t} plays in 1 day`,
      undefined,
      { secret: true, secretHint: 'Turn a single day into a full album-length listening marathon.' }
    ),
    makeAch(
      'secret-grail-showcase',
      'Crown the Five',
      'Pin a complete lineup of 5 tracks in your Top 5 Grails Showcase.',
      'secret',
      'bronze',
      topGrailsCount,
      5,
      (c, t) => `${c} / ${t} grails pinned`,
      undefined,
      { secret: true, secretHint: 'Crown five ultimate tracks in your profile showcase.' }
    ),
    makeAch(
      'secret-lyric-poet',
      'Midnight Lyricist',
      'Save 5 favorite verses as Lyric Quote Cards.',
      'secret',
      'silver',
      savedQuotesCount,
      5,
      (c, t) => `${c} / ${t} saved quotes`,
      undefined,
      { secret: true, secretHint: 'Preserve five iconic verses from the Karaoke Studio.' }
    ),
    makeAch(
      'secret-quest-grinder',
      'Quest Completionist',
      'Claim XP from 10 Daily or Weekly Vault Quests.',
      'secret',
      'gold',
      claimedQuestsCount,
      10,
      (c, t) => `${c} / ${t} quests claimed`,
      undefined,
      { secret: true, secretHint: 'Complete and claim ten Daily or Weekly Vault challenges.' }
    ),
    makeAch(
      'secret-lossless-karaoke',
      'Reference Karaoke Master',
      'Archive 50+ lossless files and sync `.lrc` lyrics on 50+ tracks.',
      'secret',
      'diamond',
      Math.min(losslessCount, syncedLyricsCount),
      50,
      (c, t) => `${c} / ${t} lossless & LRC`,
      losslessCount >= 50 && syncedLyricsCount >= 50,
      { secret: true, secretHint: 'Pair lossless audio fidelity with synced karaoke craftsmanship.' }
    ),
    makeAch(
      'secret-deep-diver',
      'Deep Vault Diver',
      'Log verified plays on 250 distinct tracks in your library.',
      'secret',
      'diamond',
      uniquePlayed,
      250,
      (c, t) => `${c} / ${t} unique tracks`,
      undefined,
      { secret: true, secretHint: 'Venture far beyond your usual rotation across hundreds of cuts.' }
    ),
    makeAch(
      'secret-six-hour-odyssey',
      'Six-Hour Odyssey',
      'Log 6+ hours of verified playback in a single calendar day.',
      'secret',
      'legendary',
      peakDayHours,
      6,
      (c, t) => `${c.toFixed(1)} / ${t} hrs peak day`,
      undefined,
      { secret: true, secretHint: 'Dedicate a quarter of a full day to non-stop 999 playback.' }
    ),
  ];
}

/**
 * Summarizes achievement completion, trophy XP score, rank progression, tier breakdown,
 * and closest locked non-secret milestones.
 */
export function summarizeVaultAchievements(achievements: VaultAchievement[]): AchievementSummary {
  const byTier: Record<AchievementTier, { unlocked: number; total: number }> = {
    bronze: { unlocked: 0, total: 0 },
    silver: { unlocked: 0, total: 0 },
    gold: { unlocked: 0, total: 0 },
    diamond: { unlocked: 0, total: 0 },
    legendary: { unlocked: 0, total: 0 },
  };
  const byCategory: Record<AchievementCategory, { unlocked: number; total: number }> = {
    listening: { unlocked: 0, total: 0 },
    streak: { unlocked: 0, total: 0 },
    collection: { unlocked: 0, total: 0 },
    eras: { unlocked: 0, total: 0 },
    studio: { unlocked: 0, total: 0 },
    vaultle: { unlocked: 0, total: 0 },
    secret: { unlocked: 0, total: 0 },
  };

  let unlocked = 0;
  let earnedPoints = 0;
  let maxPoints = 0;

  for (const ach of achievements) {
    maxPoints += ach.points;
    byTier[ach.tier].total += 1;
    byCategory[ach.category].total += 1;
    if (ach.unlocked) {
      unlocked += 1;
      earnedPoints += ach.points;
      byTier[ach.tier].unlocked += 1;
      byCategory[ach.category].unlocked += 1;
    }
  }

  let rankIdx = 0;
  for (let i = 0; i < VAULT_RANKS.length; i++) {
    if (earnedPoints >= VAULT_RANKS[i]!.minPoints) {
      rankIdx = i;
    }
  }
  const currentRank = VAULT_RANKS[rankIdx]!;
  const nextRank = VAULT_RANKS[rankIdx + 1] ?? null;

  // Exclude locked secret trophies so their titles remain a surprise
  const closestLocked = achievements
    .filter((a) => !a.unlocked && !a.secret)
    .sort((a, b) => {
      const pctA = a.target > 0 ? a.progress / a.target : 0;
      const pctB = b.target > 0 ? b.progress / b.target : 0;
      if (pctB !== pctA) return pctB - pctA;
      return a.points - b.points;
    })
    .slice(0, 3);

  return {
    total: achievements.length,
    unlocked,
    completionPct: achievements.length > 0 ? Math.round((unlocked / achievements.length) * 100) : 0,
    earnedPoints,
    maxPoints,
    rankTitle: currentRank.title,
    nextRankTitle: nextRank?.title ?? null,
    nextRankPoints: nextRank?.minPoints ?? null,
    byTier,
    byCategory,
    closestLocked,
  };
}
