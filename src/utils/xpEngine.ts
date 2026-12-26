import type {
  AudioTrack,
  DailyGameRecord,
  GameModeId,
  ListeningStats,
  ModeGameStats,
  Playlist,
  SavedLyricQuote,
  VaultQuest,
  VerifiedPlayEntry,
} from '../types';
import { computeListeningStreaks, getLocalDateKey } from './statsHelpers';

export interface CollectorRankDef {
  minLevel: number;
  title: string;
  accent: string;
}

export const VAULT_COLLECTOR_RANKS: CollectorRankDef[] = [
  { minLevel: 1, title: 'Vault Initiate', accent: '#94a3b8' },
  { minLevel: 5, title: 'Crate Digger', accent: '#60a5fa' },
  { minLevel: 12, title: 'Studio Regular', accent: '#38bdf8' },
  { minLevel: 22, title: 'Era Archivist', accent: '#34d399' },
  { minLevel: 35, title: 'Session Engineer', accent: '#a78bfa' },
  { minLevel: 50, title: 'Grail Hunter', accent: '#f472b6' },
  { minLevel: 75, title: '999 Virtuoso', accent: '#fb923c' },
  { minLevel: 120, title: 'Vault Master', accent: '#facc15' },
  { minLevel: 250, title: 'Abyss Legend', accent: '#f43f5e' },
  { minLevel: 500, title: '999 Immortal', accent: '#e879f9' },
];

export interface LevelProgressInfo {
  level: number;
  totalXp: number;
  rankTitle: string;
  rankAccent: string;
  nextRankTitle: string | null;
  nextRankLevel: number | null;
  currentLevelFloorXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpSpanForLevel: number;
  levelProgressPct: number;
}

/**
 * Total cumulative XP required to reach a given level (1..999).
 * Level 1 = 0 XP, Level 2 = 250 XP, scaling smoothly up to Level 999.
 */
export function xpRequiredForLevel(level: number): number {
  const clamped = Math.max(1, Math.min(999, Math.floor(level)));
  if (clamped <= 1) return 0;
  const n = clamped - 1;
  // Smooth quadratic progression: 220*n + 30*n^2
  return 220 * n + 30 * n * n;
}

export function computeLevelFromXp(totalXp: number): LevelProgressInfo {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));

  // Binary search level 1..999
  let lo = 1;
  let hi = 999;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (xpRequiredForLevel(mid) <= safeXp) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const level = lo;
  const currentLevelFloorXp = xpRequiredForLevel(level);
  const nextLevelXp = level >= 999 ? currentLevelFloorXp : xpRequiredForLevel(level + 1);
  const xpSpanForLevel = Math.max(1, nextLevelXp - currentLevelFloorXp);
  const xpIntoLevel = level >= 999 ? xpSpanForLevel : Math.max(0, safeXp - currentLevelFloorXp);
  const levelProgressPct =
    level >= 999 ? 100 : Math.min(100, Math.round((xpIntoLevel / xpSpanForLevel) * 100));

  let rankIdx = 0;
  for (let i = 0; i < VAULT_COLLECTOR_RANKS.length; i++) {
    if (level >= VAULT_COLLECTOR_RANKS[i]!.minLevel) {
      rankIdx = i;
    }
  }
  const rank = VAULT_COLLECTOR_RANKS[rankIdx]!;
  const nextRank = VAULT_COLLECTOR_RANKS[rankIdx + 1] ?? null;

  return {
    level,
    totalXp: safeXp,
    rankTitle: rank.title,
    rankAccent: rank.accent,
    nextRankTitle: nextRank?.title ?? null,
    nextRankLevel: nextRank?.minLevel ?? null,
    currentLevelFloorXp,
    nextLevelXp,
    xpIntoLevel,
    xpSpanForLevel,
    levelProgressPct,
  };
}

/**
 * Consecutive listening streak multiplier: +5% per active streak day, capped at +50% (1.50x).
 */
export function computeStreakMultiplier(currentStreak: number): number {
  const safe = Math.max(0, Math.floor(currentStreak || 0));
  const bonus = Math.min(0.5, safe * 0.05);
  return Math.round((1 + bonus) * 100) / 100;
}

export type XpBreakdownBucketId =
  | 'listening'
  | 'vaultle'
  | 'quests-goals'
  | 'curation'
  | 'trophies'
  | 'streak-bonus';

export interface XpBreakdownItem {
  id: XpBreakdownBucketId;
  label: string;
  xp: number;
  pct: number;
  detail: string;
}

export interface UnifiedXpSummary {
  totalXp: number;
  levelInfo: LevelProgressInfo;
  currentStreak: number;
  longestStreak: number;
  streakMultiplier: number;
  sources: XpBreakdownItem[];
}

export function computeUnifiedXpSummary(params: {
  stats: Pick<
    ListeningStats,
    'totalSeconds' | 'totalPlays' | 'dailyActivity'
  >;
  tracks: AudioTrack[];
  playlists: Playlist[];
  gameStats?: Partial<Record<GameModeId, ModeGameStats>>;
  dailyRecords?: Record<string, DailyGameRecord>;
  achievementsEarnedPoints: number;
  dailyGoalMinutes: number;
  claimedQuestIds?: Record<string, { xp: number; claimedAt: number }>;
  savedQuotesCount?: number;
  now?: Date;
}): UnifiedXpSummary {
  const {
    stats,
    tracks,
    playlists,
    gameStats,
    dailyRecords,
    achievementsEarnedPoints,
    dailyGoalMinutes,
    claimedQuestIds = {},
    savedQuotesCount = 0,
    now = new Date(),
  } = params;

  const { currentStreak, longestStreak } = computeListeningStreaks(stats.dailyActivity, now);
  const streakMultiplier = computeStreakMultiplier(currentStreak);

  // 1. Listening XP: 3 XP per verified minute + 12 XP per verified play
  const verifiedMinutes = Math.floor((stats.totalSeconds || 0) / 60);
  const totalPlays = stats.totalPlays || 0;
  const listeningXp = verifiedMinutes * 3 + totalPlays * 12;

  // 2. 999 Vaultle XP
  const modes: GameModeId[] = ['audio', 'lyrics', 'era-year', 'unsurfaced'];
  let vaultlePlayed = 0;
  let vaultleWins = 0;
  let firstGuessWins = 0;
  let vaultlePoints = 0;
  if (gameStats) {
    for (const m of modes) {
      const st = gameStats[m];
      if (!st) continue;
      vaultlePlayed += st.gamesPlayed || 0;
      vaultleWins += st.gamesWon || 0;
      firstGuessWins += st.distribution?.[0] ?? 0;
      vaultlePoints += st.totalPoints || 0;
    }
  }
  const dailyWins = dailyRecords
    ? Object.values(dailyRecords).filter((r) => r.won).length
    : 0;
  const vaultleXp =
    vaultlePlayed * 10 +
    vaultleWins * 45 +
    dailyWins * 25 +
    firstGuessWins * 20 +
    Math.floor(vaultlePoints / 25);

  // 3. Quests & Daily Listening Goals XP
  const goalSec = Math.max(5, Math.min(480, Math.round(dailyGoalMinutes || 30))) * 60;
  let totalGoalDaysMet = 0;
  for (const rec of Object.values(stats.dailyActivity)) {
    if (rec && rec.seconds >= goalSec) {
      totalGoalDaysMet += 1;
    }
  }
  const claimedQuestsXp = Object.values(claimedQuestIds).reduce(
    (sum, item) => sum + (item?.xp ?? 0),
    0
  );
  const questsAndGoalsXp = totalGoalDaysMet * 80 + claimedQuestsXp;

  // 4. Library, Studio & Quote Curation XP
  let syncedLyrics = 0;
  let ratedTracks = 0;
  let organizedMeta = 0;
  let losslessCount = 0;
  let favoritesCount = 0;
  for (const t of tracks) {
    if (t.hasSyncedLyrics) syncedLyrics += 1;
    if (typeof t.rating === 'number' && t.rating >= 1) ratedTracks += 1;
    if (
      (t.userTags && t.userTags.length > 0) ||
      (t.chapters && t.chapters.length > 0) ||
      (t.cuePoints && t.cuePoints.length > 0) ||
      (t.timestampNotes && t.timestampNotes.length > 0)
    ) {
      organizedMeta += 1;
    }
    const fmt = `${t.codec ?? ''} ${t.filePath}`.toLowerCase();
    if (t.lossless || fmt.includes('flac') || fmt.includes('wav') || fmt.includes('alac')) {
      losslessCount += 1;
    }
    if (t.isFavorite) favoritesCount += 1;
  }
  const curationXp =
    syncedLyrics * 4 +
    ratedTracks * 5 +
    organizedMeta * 8 +
    losslessCount * 3 +
    playlists.length * 25 +
    favoritesCount * 2 +
    savedQuotesCount * 10;

  // 5. Trophy Room Achievements XP
  const trophiesXp = Math.max(0, Math.round(achievementsEarnedPoints || 0));

  // 6. Active Streak Multiplier Bonus applied to Listening + Vaultle
  const streakBonusXp = Math.round((listeningXp + vaultleXp) * (streakMultiplier - 1));

  const totalXp =
    listeningXp +
    vaultleXp +
    questsAndGoalsXp +
    curationXp +
    trophiesXp +
    streakBonusXp;

  const pct = (v: number) => (totalXp > 0 ? Math.round((v / totalXp) * 100) : 0);

  const sources: XpBreakdownItem[] = [
    {
      id: 'listening',
      label: 'Verified Listening',
      xp: listeningXp,
      pct: pct(listeningXp),
      detail: `${verifiedMinutes.toLocaleString()} min · ${totalPlays.toLocaleString()} plays`,
    },
    {
      id: 'trophies',
      label: 'Trophy Achievements',
      xp: trophiesXp,
      pct: pct(trophiesXp),
      detail: 'Unlocked Vault milestones',
    },
    {
      id: 'curation',
      label: 'Vault Curation & Quotes',
      xp: curationXp,
      pct: pct(curationXp),
      detail: `${syncedLyrics} LRC · ${ratedTracks} rated · ${savedQuotesCount} quotes`,
    },
    {
      id: 'quests-goals',
      label: 'Quests & Daily Goals',
      xp: questsAndGoalsXp,
      pct: pct(questsAndGoalsXp),
      detail: `${totalGoalDaysMet} goal days · ${Object.keys(claimedQuestIds).length} quests`,
    },
    {
      id: 'vaultle',
      label: '999 Vaultle',
      xp: vaultleXp,
      pct: pct(vaultleXp),
      detail: `${vaultleWins} wins · ${vaultlePlayed} played`,
    },
    {
      id: 'streak-bonus',
      label: 'Streak Multiplier Bonus',
      xp: streakBonusXp,
      pct: pct(streakBonusXp),
      detail: `${currentStreak}d active (${streakMultiplier.toFixed(2)}x)`,
    },
  ];

  return {
    totalXp,
    levelInfo: computeLevelFromXp(totalXp),
    currentStreak,
    longestStreak,
    streakMultiplier,
    sources,
  };
}

// ── DAILY QUESTS & WEEKLY CHALLENGES ─────────────────────────────────────────

export function getIsoWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickDeterministicSubset<T>(items: T[], count: number, seedKey: string): T[] {
  const copy = [...items];
  let seed = hashSeed(seedKey);
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy.slice(0, Math.min(count, copy.length));
}

function getStartOfIsoWeekLocal(now: Date): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = d.getDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function computeActiveQuests(params: {
  verifiedPlayLog: VerifiedPlayEntry[];
  dailyActivity: Record<string, { seconds: number; plays: number }>;
  dailyGoalMinutes: number;
  dailyRecords?: Record<string, DailyGameRecord>;
  savedQuotes?: SavedLyricQuote[];
  claimedQuestIds?: Record<string, { xp: number; claimedAt: number }>;
  now?: Date;
}): VaultQuest[] {
  const {
    verifiedPlayLog,
    dailyActivity,
    dailyGoalMinutes,
    dailyRecords = {},
    savedQuotes = [],
    claimedQuestIds = {},
    now = new Date(),
  } = params;

  const todayKey = getLocalDateKey(now);
  const weekKey = getIsoWeekKey(now);
  const weekStartMs = getStartOfIsoWeekLocal(now);

  // Today's metrics
  const todayAct = dailyActivity[todayKey] ?? { seconds: 0, plays: 0 };
  const todayMinutes = Math.floor((todayAct.seconds || 0) / 60);
  const todayPlaysLog = verifiedPlayLog.filter((e) => getLocalDateKey(e.playedAt) === todayKey);
  const todayPlaysCount = Math.max(todayAct.plays || 0, todayPlaysLog.length);
  const todayEras = new Set(
    todayPlaysLog.map((e) => e.eraCode).filter((c): c is string => Boolean(c && c !== 'UNTAGGED'))
  ).size;
  const todayUnreleasedPlays = todayPlaysLog.filter(
    (e) => e.status === 'leaked' || e.status === 'unsurfaced' || e.status === 'session'
  ).length;
  const todayUniqueTracks = new Set(todayPlaysLog.map((e) => e.trackId)).size;
  const todayVaultlePlayed = Object.values(dailyRecords).filter((r) => r.dateKey === todayKey).length;
  const todayVaultleWon = Object.values(dailyRecords).filter(
    (r) => r.dateKey === todayKey && r.won
  ).length;
  const todayQuotes = savedQuotes.filter((q) => getLocalDateKey(q.createdAt) === todayKey).length;

  // This week's metrics (ISO week Mon..Sun)
  const weekPlaysLog = verifiedPlayLog.filter((e) => e.playedAt >= weekStartMs);
  let weekSeconds = 0;
  let weekActiveDays = 0;
  let weekPlaysFromDaily = 0;
  const cursor = new Date(weekStartMs);
  for (let i = 0; i < 7; i++) {
    const k = getLocalDateKey(cursor);
    const rec = dailyActivity[k];
    if (rec) {
      weekSeconds += rec.seconds || 0;
      weekPlaysFromDaily += rec.plays || 0;
      if ((rec.seconds || 0) >= 60 || (rec.plays || 0) >= 1) {
        weekActiveDays += 1;
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  const weekMinutes = Math.floor(weekSeconds / 60);
  const weekPlays = Math.max(weekPlaysFromDaily, weekPlaysLog.length);
  const weekEras = new Set(
    weekPlaysLog.map((e) => e.eraCode).filter((c): c is string => Boolean(c && c !== 'UNTAGGED'))
  ).size;
  const weekUniqueTracks = new Set(weekPlaysLog.map((e) => e.trackId)).size;
  const weekVaultleWins = Object.values(dailyRecords).filter(
    (r) => r.completedAt >= weekStartMs && r.won
  ).length;
  const weekGoalSec = Math.max(5, Math.min(480, Math.round(dailyGoalMinutes || 30))) * 60;
  let weekGoalDaysMet = 0;
  const goalCursor = new Date(weekStartMs);
  for (let i = 0; i < 7; i++) {
    const rec = dailyActivity[getLocalDateKey(goalCursor)];
    if (rec && rec.seconds >= weekGoalSec) weekGoalDaysMet += 1;
    goalCursor.setDate(goalCursor.getDate() + 1);
  }

  const goalTargetMin = Math.max(10, Math.min(90, Math.round(dailyGoalMinutes || 30)));

  const dailyPool: Array<Omit<VaultQuest, 'id' | 'cadence' | 'periodKey' | 'completed' | 'claimed'>> = [
    {
      title: 'Daily Rotation',
      description: 'Complete 5 anti-cheat verified track plays today.',
      progress: todayPlaysCount,
      target: 5,
      progressLabel: `${Math.min(todayPlaysCount, 5)} / 5 plays`,
      xpReward: 75,
    },
    {
      title: 'Era Hopper',
      description: 'Listen to tracks from 3 different Juice WRLD eras today.',
      progress: todayEras,
      target: 3,
      progressLabel: `${Math.min(todayEras, 3)} / 3 eras`,
      xpReward: 90,
    },
    {
      title: 'Daily Listening Goal',
      description: `Log at least ${goalTargetMin} minutes of genuine Vault playback today.`,
      progress: todayMinutes,
      target: goalTargetMin,
      progressLabel: `${Math.min(todayMinutes, goalTargetMin)} / ${goalTargetMin} min`,
      xpReward: 100,
    },
    {
      title: 'Vaultle Daily Challenge',
      description: 'Complete a daily round in any 999 Vaultle game mode.',
      progress: todayVaultlePlayed,
      target: 1,
      progressLabel: `${Math.min(todayVaultlePlayed, 1)} / 1 round`,
      xpReward: 85,
    },
    {
      title: 'Vaultle Sharp Ear',
      description: 'Win at least 1 daily 999 Vaultle challenge today.',
      progress: todayVaultleWon,
      target: 1,
      progressLabel: `${Math.min(todayVaultleWon, 1)} / 1 win`,
      xpReward: 110,
    },
    {
      title: 'Deep Cuts Run',
      description: 'Log 3 verified plays on leaked, unsurfaced, or studio session tracks today.',
      progress: todayUnreleasedPlays,
      target: 3,
      progressLabel: `${Math.min(todayUnreleasedPlays, 3)} / 3 cuts`,
      xpReward: 95,
    },
    {
      title: 'Fresh Ears',
      description: 'Spin 6 distinct tracks from your local Vault today.',
      progress: todayUniqueTracks,
      target: 6,
      progressLabel: `${Math.min(todayUniqueTracks, 6)} / 6 tracks`,
      xpReward: 80,
    },
    {
      title: 'Quote Collector',
      description: 'Save a favorite verse as a Lyric Quote Card today.',
      progress: todayQuotes,
      target: 1,
      progressLabel: `${Math.min(todayQuotes, 1)} / 1 quote`,
      xpReward: 70,
    },
  ];

  const weeklyPool: Array<Omit<VaultQuest, 'id' | 'cadence' | 'periodKey' | 'completed' | 'claimed'>> = [
    {
      title: 'Weekly Tape Grind',
      description: 'Complete 35 verified plays across the current week.',
      progress: weekPlays,
      target: 35,
      progressLabel: `${Math.min(weekPlays, 35)} / 35 plays`,
      xpReward: 260,
    },
    {
      title: 'Five-Day Consistency',
      description: 'Stay active in your Vault on at least 5 days this week.',
      progress: weekActiveDays,
      target: 5,
      progressLabel: `${Math.min(weekActiveDays, 5)} / 5 days`,
      xpReward: 300,
    },
    {
      title: 'Weekly Time Capsule',
      description: 'Log 180 minutes (3 hours) of verified listening this week.',
      progress: weekMinutes,
      target: 180,
      progressLabel: `${Math.min(weekMinutes, 180)} / 180 min`,
      xpReward: 280,
    },
    {
      title: 'Timeline Explorer',
      description: 'Listen across 5 distinct Juice WRLD eras this week.',
      progress: weekEras,
      target: 5,
      progressLabel: `${Math.min(weekEras, 5)} / 5 eras`,
      xpReward: 250,
    },
    {
      title: 'Vaultle Weekly Trio',
      description: 'Win 3 daily 999 Vaultle challenges this week.',
      progress: weekVaultleWins,
      target: 3,
      progressLabel: `${Math.min(weekVaultleWins, 3)} / 3 wins`,
      xpReward: 320,
    },
    {
      title: 'Catalog Diversity',
      description: 'Play 25 unique tracks from your library this week.',
      progress: weekUniqueTracks,
      target: 25,
      progressLabel: `${Math.min(weekUniqueTracks, 25)} / 25 tracks`,
      xpReward: 270,
    },
    {
      title: 'Goal Discipline',
      description: 'Hit your daily listening target on 4 days this week.',
      progress: weekGoalDaysMet,
      target: 4,
      progressLabel: `${Math.min(weekGoalDaysMet, 4)} / 4 days`,
      xpReward: 310,
    },
  ];

  const pickedDaily = pickDeterministicSubset(dailyPool, 3, `daily:${todayKey}`).map((q, idx) => {
    const slug = q.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const id = `daily:${todayKey}:${slug}:${idx}`;
    const clamped = Math.min(q.progress, q.target);
    return {
      ...q,
      id,
      cadence: 'daily' as const,
      periodKey: todayKey,
      progress: clamped,
      completed: q.progress >= q.target,
      claimed: Boolean(claimedQuestIds[id]),
    };
  });

  const pickedWeekly = pickDeterministicSubset(weeklyPool, 3, `weekly:${weekKey}`).map((q, idx) => {
    const slug = q.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const id = `weekly:${weekKey}:${slug}:${idx}`;
    const clamped = Math.min(q.progress, q.target);
    return {
      ...q,
      id,
      cadence: 'weekly' as const,
      periodKey: weekKey,
      progress: clamped,
      completed: q.progress >= q.target,
      claimed: Boolean(claimedQuestIds[id]),
    };
  });

  return [...pickedDaily, ...pickedWeekly];
}

// ── PERIOD-OVER-PERIOD COMPARISONS ───────────────────────────────────────────

export interface PeriodMetricDelta {
  current: number;
  previous: number;
  delta: number;
  deltaPct: number | null;
  direction: 'up' | 'down' | 'flat';
}

export interface PeriodComparisonWindow {
  days: number;
  label: string;
  currentLabel: string;
  previousLabel: string;
  seconds: PeriodMetricDelta;
  plays: PeriodMetricDelta;
  uniqueTracks: PeriodMetricDelta;
  avgDailyMinutes: PeriodMetricDelta;
}

export interface PeriodComparisonsResult {
  week: PeriodComparisonWindow;
  month: PeriodComparisonWindow;
}

function buildDelta(current: number, previous: number): PeriodMetricDelta {
  const delta = current - previous;
  let deltaPct: number | null = null;
  if (previous > 0) {
    deltaPct = Math.round((delta / previous) * 100);
  } else if (current > 0) {
    deltaPct = 100;
  } else {
    deltaPct = 0;
  }
  const direction: 'up' | 'down' | 'flat' = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  return { current, previous, delta, deltaPct, direction };
}

function computeWindowComparison(
  verifiedPlayLog: VerifiedPlayEntry[],
  dailyActivity: Record<string, { seconds: number; plays: number }>,
  days: number,
  label: string,
  currentLabel: string,
  previousLabel: string,
  now: Date
): PeriodComparisonWindow {
  const currentKeys = new Set<string>();
  const previousKeys = new Set<string>();

  for (let i = 0; i < days; i++) {
    const dCurr = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    currentKeys.add(getLocalDateKey(dCurr));
    const dPrev = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days + i));
    previousKeys.add(getLocalDateKey(dPrev));
  }

  let currSec = 0;
  let currPlays = 0;
  let prevSec = 0;
  let prevPlays = 0;

  for (const k of currentKeys) {
    const rec = dailyActivity[k];
    if (rec) {
      currSec += rec.seconds || 0;
      currPlays += rec.plays || 0;
    }
  }
  for (const k of previousKeys) {
    const rec = dailyActivity[k];
    if (rec) {
      prevSec += rec.seconds || 0;
      prevPlays += rec.plays || 0;
    }
  }

  const currTrackIds = new Set<string>();
  const prevTrackIds = new Set<string>();
  for (const entry of verifiedPlayLog) {
    const k = getLocalDateKey(entry.playedAt);
    if (currentKeys.has(k)) currTrackIds.add(entry.trackId);
    else if (previousKeys.has(k)) prevTrackIds.add(entry.trackId);
  }

  const currAvgDailyMin = Math.round(currSec / 60 / days);
  const prevAvgDailyMin = Math.round(prevSec / 60 / days);

  return {
    days,
    label,
    currentLabel,
    previousLabel,
    seconds: buildDelta(currSec, prevSec),
    plays: buildDelta(currPlays, prevPlays),
    uniqueTracks: buildDelta(currTrackIds.size, prevTrackIds.size),
    avgDailyMinutes: buildDelta(currAvgDailyMin, prevAvgDailyMin),
  };
}

export function computePeriodComparisons(
  verifiedPlayLog: VerifiedPlayEntry[],
  dailyActivity: Record<string, { seconds: number; plays: number }>,
  now = new Date()
): PeriodComparisonsResult {
  return {
    week: computeWindowComparison(
      verifiedPlayLog,
      dailyActivity,
      7,
      '7-Day Comparison',
      'Last 7 Days',
      'Prior 7 Days',
      now
    ),
    month: computeWindowComparison(
      verifiedPlayLog,
      dailyActivity,
      30,
      '30-Day Comparison',
      'Last 30 Days',
      'Prior 30 Days',
      now
    ),
  };
}

// ── HALL OF PERSONAL RECORDS ─────────────────────────────────────────────────

export interface LongestSessionRecord {
  startAt: number;
  endAt: number;
  durationSec: number;
  plays: number;
  trackIds: string[];
  topEra: string | null;
}

export interface TopTrackSingleDayRecord {
  trackId: string;
  title: string;
  artist: string;
  dateKey: string;
  label: string;
  plays: number;
}

export interface EraLoyaltyRecord {
  eraCode: string;
  seconds: number;
  hours: number;
  sharePct: number;
}

export interface PersonalRecordsSummary {
  longestSession: LongestSessionRecord | null;
  biggestDay: { dateKey: string; label: string; seconds: number; plays: number } | null;
  topTrackInSingleDay: TopTrackSingleDayRecord | null;
  eraLoyalty: EraLoyaltyRecord | null;
  peakHour: { hour: number; label: string; plays: number } | null;
  topProducer: { name: string; plays: number } | null;
}

function formatDateKeyShort(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatHourShort(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour === 12) return '12 PM';
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

export function computePersonalRecords(params: {
  verifiedPlayLog: VerifiedPlayEntry[];
  dailyActivity: Record<string, { seconds: number; plays: number }>;
  eraSeconds: Record<string, number>;
  producerPlays: Record<string, number>;
  totalSeconds: number;
}): PersonalRecordsSummary {
  const { verifiedPlayLog, dailyActivity, eraSeconds, producerPlays } = params;

  // 1. Longest uninterrupted session (consecutive plays <= 35 min apart)
  let longestSession: LongestSessionRecord | null = null;
  if (verifiedPlayLog.length > 0) {
    const sorted = [...verifiedPlayLog]
      .filter((e) => Number.isFinite(e.playedAt))
      .sort((a, b) => a.playedAt - b.playedAt);

    const GAP_MS = 35 * 60 * 1000;
    let sessionStart = 0;

    const finalizeCluster = (startIdx: number, endIdx: number) => {
      const slice = sorted.slice(startIdx, endIdx + 1);
      if (slice.length === 0) return;
      const startAt = slice[0]!.playedAt;
      const endAt = slice[slice.length - 1]!.playedAt;
      const sumTrackSec = slice.reduce((acc, e) => acc + Math.max(30, e.durationSec || 180), 0);
      const spanSec = Math.max(sumTrackSec, Math.round((endAt - startAt) / 1000) + Math.max(30, slice[slice.length - 1]!.durationSec || 180));
      // Use sum of track durations as faithful active playback length (bounded by wall-clock span)
      const durationSec = Math.min(spanSec, sumTrackSec);

      const eraCounts = new Map<string, number>();
      const seenIds: string[] = [];
      const seenSet = new Set<string>();
      for (const e of slice) {
        if (!seenSet.has(e.trackId)) {
          seenSet.add(e.trackId);
          seenIds.push(e.trackId);
        }
        if (e.eraCode && e.eraCode !== 'UNTAGGED') {
          eraCounts.set(e.eraCode, (eraCounts.get(e.eraCode) ?? 0) + 1);
        }
      }
      let topEra: string | null = null;
      let topEraCount = 0;
      for (const [code, cnt] of eraCounts.entries()) {
        if (cnt > topEraCount) {
          topEraCount = cnt;
          topEra = code;
        }
      }

      if (
        !longestSession ||
        durationSec > longestSession.durationSec ||
        (durationSec === longestSession.durationSec && slice.length > longestSession.plays)
      ) {
        longestSession = {
          startAt,
          endAt,
          durationSec,
          plays: slice.length,
          trackIds: seenIds.slice(0, 50),
          topEra,
        };
      }
    };

    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.playedAt - sorted[i - 1]!.playedAt > GAP_MS) {
        finalizeCluster(sessionStart, i - 1);
        sessionStart = i;
      }
    }
    finalizeCluster(sessionStart, sorted.length - 1);
  }

  // 2. Biggest single listening day
  let biggestDay: PersonalRecordsSummary['biggestDay'] = null;
  for (const [dateKey, rec] of Object.entries(dailyActivity)) {
    const secs = rec?.seconds ?? 0;
    const plays = rec?.plays ?? 0;
    if (secs <= 0 && plays <= 0) continue;
    if (!biggestDay || secs > biggestDay.seconds || (secs === biggestDay.seconds && plays > biggestDay.plays)) {
      biggestDay = {
        dateKey,
        label: formatDateKeyShort(dateKey),
        seconds: secs,
        plays,
      };
    }
  }

  // 3. Most replayed track in a single day + Peak listening hour
  const dayTrackMap = new Map<string, { entry: VerifiedPlayEntry; dateKey: string; count: number }>();
  const hourCounts = Array.from({ length: 24 }, () => 0);

  for (const entry of verifiedPlayLog) {
    if (!Number.isFinite(entry.playedAt)) continue;
    const dateKey = getLocalDateKey(entry.playedAt);
    const key = `${dateKey}::${entry.trackId}`;
    const prev = dayTrackMap.get(key);
    if (prev) {
      prev.count += 1;
    } else {
      dayTrackMap.set(key, { entry, dateKey, count: 1 });
    }
    const h = new Date(entry.playedAt).getHours();
    hourCounts[h] = (hourCounts[h] ?? 0) + 1;
  }

  let topTrackInSingleDay: TopTrackSingleDayRecord | null = null;
  for (const rec of dayTrackMap.values()) {
    if (!topTrackInSingleDay || rec.count > topTrackInSingleDay.plays) {
      topTrackInSingleDay = {
        trackId: rec.entry.trackId,
        title: rec.entry.title,
        artist: rec.entry.artist,
        dateKey: rec.dateKey,
        label: formatDateKeyShort(rec.dateKey),
        plays: rec.count,
      };
    }
  }

  let peakHour: PersonalRecordsSummary['peakHour'] = null;
  hourCounts.forEach((plays, hour) => {
    if (plays > 0 && (!peakHour || plays > peakHour.plays)) {
      peakHour = { hour, label: formatHourShort(hour), plays };
    }
  });

  // 4. Era Loyalty leader
  const taggedEraEntries = Object.entries(eraSeconds).filter(
    ([code, sec]) => code !== 'UNTAGGED' && sec > 0
  );
  const totalTaggedEraSec = taggedEraEntries.reduce((sum, [, sec]) => sum + sec, 0);
  let eraLoyalty: EraLoyaltyRecord | null = null;
  if (taggedEraEntries.length > 0 && totalTaggedEraSec > 0) {
    taggedEraEntries.sort((a, b) => b[1] - a[1]);
    const [eraCode, seconds] = taggedEraEntries[0]!;
    eraLoyalty = {
      eraCode,
      seconds,
      hours: Math.round((seconds / 3600) * 10) / 10,
      sharePct: Math.round((seconds / totalTaggedEraSec) * 100),
    };
  }

  // 5. Top producer
  let topProducer: PersonalRecordsSummary['topProducer'] = null;
  for (const [name, plays] of Object.entries(producerPlays)) {
    if (plays > 0 && (!topProducer || plays > topProducer.plays)) {
      topProducer = { name, plays };
    }
  }

  return {
    longestSession,
    biggestDay,
    topTrackInSingleDay,
    eraLoyalty,
    peakHour,
    topProducer,
  };
}
