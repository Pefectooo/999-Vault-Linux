import type {
  AchievementCategory,
  AchievementRarity,
  AchievementTier,
  ArenaModeStats,
  AudioTrack,
  DailyGameRecord,
  GameModeId,
  ListeningStats,
  ModeGameStats,
  Playlist,
  VaultAchievement,
  VaultArenaModeId,
} from '../types';
import { computeListeningStreaks, getLocalDateKey } from './statsHelpers';
import {
  computeEraMasteryList,
  computeProducerMasteryList,
  type EraMasteryInfo,
  type ProducerMasteryInfo,
} from './xpEngine';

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
  arenaStats?: Partial<Record<VaultArenaModeId, ArenaModeStats>>;
  savedTournamentsCount?: number;
  savedTierListsCount?: number;
  prestigeLevel?: number;
  shieldedDates?: string[];
  dailyBoosterUsed?: boolean;
  pinnedAchievementsCount?: number;
  passportExportCount?: number;
  dataExportCount?: number;
  eraMasteryList?: EraMasteryInfo[];
  // v3 endgame & studio extras
  producerMasteryList?: ProducerMasteryInfo[];
  customMixtapesCount?: number;
  mixtapeCoverExports?: number;
  mixtapeTracksTotal?: number;
  barFinderSearches?: number;
  barFinderJumps?: number;
  ambientMinutes?: number;
  ambientSessionsStarted?: number;
  bingoLinesClaimedCount?: number;
  bingoBlackoutWeeksCount?: number;
  dailyGrailsCompletedCount?: number;
  perkRanksInvested?: number;
  vaultLevel?: number;
}

export const ACHIEVEMENT_TIER_POINTS: Record<AchievementTier, number> = {
  bronze: 15,
  silver: 35,
  gold: 75,
  diamond: 150,
  legendary: 300,
};

export const ACHIEVEMENT_RARITY_POINTS: Record<AchievementRarity, number> = {
  common: 15,
  uncommon: 35,
  rare: 75,
  epic: 140,
  legendary: 260,
  mythic: 500,
};

export const ACHIEVEMENT_RARITY_META: Record<
  AchievementRarity,
  { label: string; color: string; order: number }
> = {
  common: { label: 'Common', color: '#94a3b8', order: 1 },
  uncommon: { label: 'Uncommon', color: '#38bdf8', order: 2 },
  rare: { label: 'Rare', color: '#34d399', order: 3 },
  epic: { label: 'Epic', color: '#a78bfa', order: 4 },
  legendary: { label: 'Legendary', color: '#f5b942', order: 5 },
  mythic: { label: 'Mythic 999', color: '#f43f5e', order: 6 },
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
  trophyDivision: string;
  trophyDivisionAccent: string;
  nextDivisionTitle: string | null;
  nextDivisionPoints: number | null;
  byTier: Record<AchievementTier, { unlocked: number; total: number }>;
  byRarity: Record<AchievementRarity, { unlocked: number; total: number }>;
  byCategory: Record<AchievementCategory, { unlocked: number; total: number }>;
  closestLocked: VaultAchievement[];
}

const VAULT_RANKS: Array<{ minPoints: number; title: string; accent: string }> = [
  { minPoints: 0, title: 'Vault Initiate', accent: '#94a3b8' },
  { minPoints: 200, title: 'Crate Digger', accent: '#60a5fa' },
  { minPoints: 600, title: 'Studio Regular', accent: '#38bdf8' },
  { minPoints: 1200, title: 'Era Archivist', accent: '#34d399' },
  { minPoints: 2200, title: 'Session Engineer', accent: '#a78bfa' },
  { minPoints: 3600, title: 'Grail Hunter', accent: '#f472b6' },
  { minPoints: 5500, title: '999 Virtuoso', accent: '#fb923c' },
  { minPoints: 8000, title: 'Vault Master', accent: '#facc15' },
  { minPoints: 11000, title: 'Abyss Legend', accent: '#f43f5e' },
  { minPoints: 15000, title: '999 Mythic Hall', accent: '#e879f9' },
  { minPoints: 20500, title: 'Celestial Curator', accent: '#38bdf8' },
  { minPoints: 28000, title: '999 Eternal Pantheon', accent: '#fde047' },
];

function tierToDefaultRarity(tier: AchievementTier): AchievementRarity {
  switch (tier) {
    case 'bronze':
      return 'common';
    case 'silver':
      return 'uncommon';
    case 'gold':
      return 'rare';
    case 'diamond':
      return 'epic';
    case 'legendary':
      return 'legendary';
  }
}

/**
 * Maps core progressive achievement families to 5-step Tier I -> V chains.
 */
const CHAIN_REGISTRY: Record<
  string,
  { chainId: string; chainLabel: string; chainStep: number; chainTotal: number }
> = {
  // Verified Plays Chain (I..V)
  'first-verified-play': { chainId: 'chain-plays', chainLabel: 'Verified Spins', chainStep: 1, chainTotal: 5 },
  'twenty-five-plays': { chainId: 'chain-plays', chainLabel: 'Verified Spins', chainStep: 2, chainTotal: 5 },
  'hundred-plays': { chainId: 'chain-plays', chainLabel: 'Verified Spins', chainStep: 3, chainTotal: 5 },
  'five-hundred-plays': { chainId: 'chain-plays', chainLabel: 'Verified Spins', chainStep: 4, chainTotal: 5 },
  'thousand-plays': { chainId: 'chain-plays', chainLabel: 'Verified Spins', chainStep: 5, chainTotal: 5 },

  // Listening Hours Chain (I..V)
  'ten-hours': { chainId: 'chain-hours', chainLabel: 'Listening Hours', chainStep: 1, chainTotal: 5 },
  'fifty-hours': { chainId: 'chain-hours', chainLabel: 'Listening Hours', chainStep: 2, chainTotal: 5 },
  'hundred-hours': { chainId: 'chain-hours', chainLabel: 'Listening Hours', chainStep: 3, chainTotal: 5 },
  'two-fifty-hours': { chainId: 'chain-hours', chainLabel: 'Listening Hours', chainStep: 4, chainTotal: 5 },
  'five-hundred-hours': { chainId: 'chain-hours', chainLabel: 'Listening Hours', chainStep: 5, chainTotal: 5 },

  // Streak Chain (I..V)
  'streak-3': { chainId: 'chain-streak', chainLabel: 'Listening Streak', chainStep: 1, chainTotal: 5 },
  'streak-7': { chainId: 'chain-streak', chainLabel: 'Listening Streak', chainStep: 2, chainTotal: 5 },
  'streak-14': { chainId: 'chain-streak', chainLabel: 'Listening Streak', chainStep: 3, chainTotal: 5 },
  'streak-30': { chainId: 'chain-streak', chainLabel: 'Listening Streak', chainStep: 4, chainTotal: 5 },
  'streak-99': { chainId: 'chain-streak', chainLabel: 'Listening Streak', chainStep: 5, chainTotal: 5 },

  // Vaultle Wins Chain (I..V)
  'vaultle-first-win': { chainId: 'chain-vaultle', chainLabel: '999 Vaultle Wins', chainStep: 1, chainTotal: 5 },
  'vaultle-10-wins': { chainId: 'chain-vaultle', chainLabel: '999 Vaultle Wins', chainStep: 2, chainTotal: 5 },
  'vaultle-25-wins': { chainId: 'chain-vaultle', chainLabel: '999 Vaultle Wins', chainStep: 3, chainTotal: 5 },
  'vaultle-50-wins': { chainId: 'chain-vaultle', chainLabel: '999 Vaultle Wins', chainStep: 4, chainTotal: 5 },
  'vaultle-100-wins': { chainId: 'chain-vaultle', chainLabel: '999 Vaultle Wins', chainStep: 5, chainTotal: 5 },

  // Vault Arena Runs Chain (I..V)
  'arena-first-run': { chainId: 'chain-arena', chainLabel: 'Vault Arena Runs', chainStep: 1, chainTotal: 5 },
  'arena-10-runs': { chainId: 'chain-arena', chainLabel: 'Vault Arena Runs', chainStep: 2, chainTotal: 5 },
  'arena-25-runs': { chainId: 'chain-arena', chainLabel: 'Vault Arena Runs', chainStep: 3, chainTotal: 5 },
  'arena-60-runs': { chainId: 'chain-arena', chainLabel: 'Vault Arena Runs', chainStep: 4, chainTotal: 5 },
  'arena-150-runs': { chainId: 'chain-arena', chainLabel: 'Vault Arena Runs', chainStep: 5, chainTotal: 5 },

  // Era Mastery Peak Chain (I..V)
  'mastery-era-lvl-5': { chainId: 'chain-era-mastery', chainLabel: 'Era Mastery Peak', chainStep: 1, chainTotal: 5 },
  'mastery-era-lvl-15': { chainId: 'chain-era-mastery', chainLabel: 'Era Mastery Peak', chainStep: 2, chainTotal: 5 },
  'mastery-era-lvl-25': { chainId: 'chain-era-mastery', chainLabel: 'Era Mastery Peak', chainStep: 3, chainTotal: 5 },
  'mastery-era-lvl-40': { chainId: 'chain-era-mastery', chainLabel: 'Era Mastery Peak', chainStep: 4, chainTotal: 5 },
  'mastery-era-lvl-50': { chainId: 'chain-era-mastery', chainLabel: 'Era Mastery Peak', chainStep: 5, chainTotal: 5 },

  // Grail Tournaments Chain (I..V)
  'arena-bracket-1': { chainId: 'chain-brackets', chainLabel: 'Grail Tournaments', chainStep: 1, chainTotal: 5 },
  'arena-bracket-3': { chainId: 'chain-brackets', chainLabel: 'Grail Tournaments', chainStep: 2, chainTotal: 5 },
  'arena-bracket-10': { chainId: 'chain-brackets', chainLabel: 'Grail Tournaments', chainStep: 3, chainTotal: 5 },
  'arena-bracket-25': { chainId: 'chain-brackets', chainLabel: 'Grail Tournaments', chainStep: 4, chainTotal: 5 },
  'arena-bracket-50': { chainId: 'chain-brackets', chainLabel: 'Grail Tournaments', chainStep: 5, chainTotal: 5 },

  // Lyric Quote Collector Chain (I..V)
  'social-quotes-1': { chainId: 'chain-quotes', chainLabel: 'Quote Archivist', chainStep: 1, chainTotal: 5 },
  'social-quotes-5': { chainId: 'chain-quotes', chainLabel: 'Quote Archivist', chainStep: 2, chainTotal: 5 },
  'social-quotes-15': { chainId: 'chain-quotes', chainLabel: 'Quote Archivist', chainStep: 3, chainTotal: 5 },
  'social-quotes-30': { chainId: 'chain-quotes', chainLabel: 'Quote Archivist', chainStep: 4, chainTotal: 5 },
  'social-quotes-50': { chainId: 'chain-quotes', chainLabel: 'Quote Archivist', chainStep: 5, chainTotal: 5 },
};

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
  secretMeta?: { secret: true; secretHint: string },
  rarityOverride?: AchievementRarity
): VaultAchievement {
  const safeTarget = Math.max(1, target);
  const clamped = Math.max(0, Math.min(rawProgress, safeTarget));
  const unlocked = unlockedOverride ?? rawProgress >= safeTarget;
  const rarity = rarityOverride ?? tierToDefaultRarity(tier);
  const chain = CHAIN_REGISTRY[id];
  return {
    id,
    title,
    description,
    category,
    tier,
    rarity,
    points: ACHIEVEMENT_RARITY_POINTS[rarity],
    unlocked,
    progress: clamped,
    target: safeTarget,
    progressLabel: formatLabel(clamped, safeTarget),
    ...(secretMeta ? { secret: true, secretHint: secretMeta.secretHint } : {}),
    ...(chain ? chain : {}),
  };
}

/**
 * Evaluates 136 real verified achievements (across 10 categories including 25 Secret Trophies,
 * 6-grade Rarity up to Mythic 999, and multi-tier I->V chains) derived purely from local Vault
 * library, playlists, Vaultle, Vault Arena, Grail Brackets, Era Mastery, Prestige, and stats.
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
  const { longestStreak } = computeListeningStreaks(
    stats.dailyActivity,
    new Date(),
    extras?.shieldedDates ?? []
  );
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

  // Vault Arena, Brackets, Tiers, Mastery, Prestige, Social & Exports metrics
  const arenaStats = extras?.arenaStats;
  const lyricFillStats = arenaStats?.['lyric-fill'];
  const eraClashStats = arenaStats?.['era-clash'];
  const speedBlitzStats = arenaStats?.['speed-blitz'];
  const arenaTotalPlayed =
    (lyricFillStats?.gamesPlayed ?? 0) +
    (eraClashStats?.gamesPlayed ?? 0) +
    (speedBlitzStats?.gamesPlayed ?? 0);
  const arenaBestCombo = Math.max(
    lyricFillStats?.bestCombo ?? 0,
    eraClashStats?.bestCombo ?? 0,
    speedBlitzStats?.bestCombo ?? 0
  );
  const arenaModesPlayed = [lyricFillStats, eraClashStats, speedBlitzStats].filter(
    (s) => (s?.gamesPlayed ?? 0) > 0
  ).length;
  const blitzHighScore = speedBlitzStats?.highScore ?? 0;
  const lyricFillWins = lyricFillStats?.gamesWon ?? 0;
  const eraClashWins = eraClashStats?.gamesWon ?? 0;

  const savedTournamentsCount = extras?.savedTournamentsCount ?? 0;
  const savedTierListsCount = extras?.savedTierListsCount ?? 0;
  const prestigeLevel = extras?.prestigeLevel ?? 0;
  const shieldedCount = extras?.shieldedDates?.length ?? 0;
  const dailyBoosterUsed = extras?.dailyBoosterUsed ? 1 : 0;
  const pinnedAchievementsCount = extras?.pinnedAchievementsCount ?? 0;
  const passportExportCount = extras?.passportExportCount ?? 0;
  const dataExportCount = extras?.dataExportCount ?? 0;

  const eraMasteryList =
    extras?.eraMasteryList ??
    computeEraMasteryList({
      tracks,
      eraSeconds: stats.eraSeconds,
      trackPlays: stats.trackPlays,
      topGrailIds: extras?.topGrailIds,
    });
  const maxEraMasteryLevel = eraMasteryList.reduce((max, e) => (e.level > max ? e.level : max), 1);
  const erasMastery10Plus = eraMasteryList.filter((e) => e.level >= 10).length;
  const erasMastery25Plus = eraMasteryList.filter((e) => e.level >= 25).length;
  const erasMastery50Count = eraMasteryList.filter((e) => e.level >= 50).length;
  const erasMastery75Count = eraMasteryList.filter((e) => e.level >= 75).length;
  const erasMastery100Count = eraMasteryList.filter((e) => e.level >= 100).length;
  const sumEraMasteryLevels = eraMasteryList.reduce((sum, e) => sum + e.level, 0);
  const allVaultleAndArenaModesPlayed =
    (vaultleModesWon >= 4 ? 4 : vaultleModesWon) + arenaModesPlayed;

  const producerMasteryList =
    extras?.producerMasteryList ??
    computeProducerMasteryList({
      tracks,
      trackPlays: stats.trackPlays,
      producerPlays,
    });
  const maxProducerMasteryLevel = producerMasteryList.reduce(
    (max, p) => (p.level > max ? p.level : max),
    1
  );
  const producersMastery10Plus = producerMasteryList.filter((p) => p.level >= 10).length;
  const producersMastery25Plus = producerMasteryList.filter((p) => p.level >= 25).length;
  const producersMastery50Plus = producerMasteryList.filter((p) => p.level >= 50).length;
  const producersMastery100Count = producerMasteryList.filter((p) => p.level >= 100).length;
  const topProducerPlays = producerMasteryList[0]?.totalPlays ?? 0;

  const customMixtapesCount = extras?.customMixtapesCount ?? 0;
  const mixtapeCoverExports = extras?.mixtapeCoverExports ?? 0;
  const mixtapeTracksTotal = extras?.mixtapeTracksTotal ?? 0;
  const barFinderSearches = extras?.barFinderSearches ?? 0;
  const barFinderJumps = extras?.barFinderJumps ?? 0;
  const ambientMinutes = Math.floor(extras?.ambientMinutes ?? 0);
  const ambientSessionsStarted = extras?.ambientSessionsStarted ?? 0;
  const bingoLinesClaimedCount = extras?.bingoLinesClaimedCount ?? 0;
  const bingoBlackoutWeeksCount = extras?.bingoBlackoutWeeksCount ?? 0;
  const dailyGrailsCompletedCount = extras?.dailyGrailsCompletedCount ?? 0;
  const perkRanksInvested = extras?.perkRanksInvested ?? 0;
  const vaultLevel = extras?.vaultLevel ?? 1;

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

    // ── VAULT ARENA & BRACKETS (15) ──────────────────────────────────────────
    makeAch(
      'arena-first-run',
      'Arena Debut I',
      'Complete your first mini-game run in the 999 Vault Arena.',
      'arena',
      'bronze',
      arenaTotalPlayed,
      1,
      (c, t) => `${c} / ${t} run`
    ),
    makeAch(
      'arena-10-runs',
      'Arena Challenger II',
      'Complete 10 total runs across Vault Arena mini-games.',
      'arena',
      'silver',
      arenaTotalPlayed,
      10,
      (c, t) => `${c} / ${t} runs`
    ),
    makeAch(
      'arena-25-runs',
      'Arena Veteran III',
      'Complete 25 total runs across Vault Arena mini-games.',
      'arena',
      'gold',
      arenaTotalPlayed,
      25,
      (c, t) => `${c} / ${t} runs`
    ),
    makeAch(
      'arena-60-runs',
      'Arena Gladiators IV',
      'Complete 60 total runs across Vault Arena mini-games.',
      'arena',
      'diamond',
      arenaTotalPlayed,
      60,
      (c, t) => `${c} / ${t} runs`
    ),
    makeAch(
      'arena-150-runs',
      'Arena Immortal V',
      'Complete 150 total runs across Vault Arena mini-games.',
      'arena',
      'legendary',
      arenaTotalPlayed,
      150,
      (c, t) => `${c} / ${t} runs`,
      undefined,
      undefined,
      'mythic'
    ),
    makeAch(
      'arena-lyric-fill-5',
      'Bar Finisher',
      'Win 5 rounds of Lyric Fill in the Vault Arena.',
      'arena',
      'silver',
      lyricFillWins,
      5,
      (c, t) => `${c} / ${t} Lyric Fill wins`
    ),
    makeAch(
      'arena-era-clash-5',
      'Timeline Tactician',
      'Win 5 runs of Era Clash in the Vault Arena.',
      'arena',
      'silver',
      eraClashWins,
      5,
      (c, t) => `${c} / ${t} Era Clash wins`
    ),
    makeAch(
      'arena-blitz-500',
      'Speed Demon',
      'Score 500+ points in a single 60-second Speed Blitz run.',
      'arena',
      'gold',
      blitzHighScore,
      500,
      (c, t) => `${c} / ${t} Blitz pts`
    ),
    makeAch(
      'arena-blitz-1500',
      '999 Hyperdrive',
      'Score 1,500+ points in a single 60-second Speed Blitz run.',
      'arena',
      'diamond',
      blitzHighScore,
      1500,
      (c, t) => `${c} / ${t} Blitz pts`
    ),
    makeAch(
      'arena-combo-10',
      'Untouchable Combo',
      'Chain a 10+ correct answer combo in any Vault Arena mode.',
      'arena',
      'gold',
      arenaBestCombo,
      10,
      (c, t) => `${c} / ${t} combo`
    ),
    makeAch(
      'arena-bracket-1',
      'Grail Judge I',
      'Crown your first champion in a 1v1 Grail Tournament.',
      'arena',
      'bronze',
      savedTournamentsCount,
      1,
      (c, t) => `${c} / ${t} bracket`
    ),
    makeAch(
      'arena-bracket-3',
      'Bracket Host II',
      'Complete 3 full 1v1 Grail Tournaments.',
      'arena',
      'silver',
      savedTournamentsCount,
      3,
      (c, t) => `${c} / ${t} brackets`
    ),
    makeAch(
      'arena-bracket-10',
      'Championship Curator III',
      'Complete 10 full 1v1 Grail Tournaments.',
      'arena',
      'gold',
      savedTournamentsCount,
      10,
      (c, t) => `${c} / ${t} brackets`
    ),
    makeAch(
      'arena-bracket-25',
      'Grand Arbiter IV',
      'Complete 25 full 1v1 Grail Tournaments.',
      'arena',
      'diamond',
      savedTournamentsCount,
      25,
      (c, t) => `${c} / ${t} brackets`
    ),
    makeAch(
      'arena-bracket-50',
      'Sovereign of Brackets V',
      'Complete 50 full 1v1 Grail Tournaments.',
      'arena',
      'legendary',
      savedTournamentsCount,
      50,
      (c, t) => `${c} / ${t} brackets`
    ),

    // ── ERA MASTERY & PRESTIGE (12) ──────────────────────────────────────────
    makeAch(
      'mastery-era-lvl-5',
      'Era Apprentice I',
      'Reach Era Mastery Level 5 in any Juice WRLD era.',
      'mastery',
      'bronze',
      maxEraMasteryLevel,
      5,
      (c, t) => `Lv ${c} / ${t}`
    ),
    makeAch(
      'mastery-era-lvl-15',
      'Era Devotee II',
      'Reach Era Mastery Level 15 in any Juice WRLD era.',
      'mastery',
      'silver',
      maxEraMasteryLevel,
      15,
      (c, t) => `Lv ${c} / ${t}`
    ),
    makeAch(
      'mastery-era-lvl-25',
      'Era Virtuoso III',
      'Reach Era Mastery Level 25 in any Juice WRLD era.',
      'mastery',
      'gold',
      maxEraMasteryLevel,
      25,
      (c, t) => `Lv ${c} / ${t}`
    ),
    makeAch(
      'mastery-era-lvl-40',
      'Era Specialist IV',
      'Reach Era Mastery Level 40 in any Juice WRLD era.',
      'mastery',
      'diamond',
      maxEraMasteryLevel,
      40,
      (c, t) => `Lv ${c} / ${t}`
    ),
    makeAch(
      'mastery-era-lvl-50',
      '999 Era Sovereign V',
      'Max out Era Mastery to Level 50 in any Juice WRLD era.',
      'mastery',
      'legendary',
      maxEraMasteryLevel,
      50,
      (c, t) => `Lv ${c} / ${t}`,
      undefined,
      undefined,
      'mythic'
    ),
    makeAch(
      'mastery-3-eras-10',
      'Tri-Era Archivist',
      'Reach Era Mastery Level 10+ across 3 different eras.',
      'mastery',
      'gold',
      erasMastery10Plus,
      3,
      (c, t) => `${c} / ${t} eras Lv 10+`
    ),
    makeAch(
      'mastery-6-eras-10',
      'Hex-Era Scholar',
      'Reach Era Mastery Level 10+ across 6 different eras.',
      'mastery',
      'diamond',
      erasMastery10Plus,
      6,
      (c, t) => `${c} / ${t} eras Lv 10+`
    ),
    makeAch(
      'mastery-3-eras-25',
      'Mastery Pantheon',
      'Reach Era Mastery Level 25+ across 3 different eras.',
      'mastery',
      'legendary',
      erasMastery25Plus,
      3,
      (c, t) => `${c} / ${t} eras Lv 25+`
    ),
    makeAch(
      'mastery-total-100',
      'Centurion of Eras',
      'Accumulate 100 combined Era Mastery levels across all 12 eras.',
      'mastery',
      'gold',
      sumEraMasteryLevels,
      100,
      (c, t) => `${c} / ${t} total era lvls`
    ),
    makeAch(
      'mastery-prestige-1',
      '999 Ascension I',
      'Ascend to Prestige Tier I in the 999 Vault.',
      'mastery',
      'diamond',
      prestigeLevel,
      1,
      (c, t) => `Ascension ${c} / ${t}`
    ),
    makeAch(
      'mastery-prestige-3',
      '999 Ascension III',
      'Ascend to Prestige Tier III for a permanent 1.30x multiplier.',
      'mastery',
      'legendary',
      prestigeLevel,
      3,
      (c, t) => `Ascension ${c} / ${t}`
    ),
    makeAch(
      'mastery-prestige-10',
      'Ascended Immortal X',
      'Reach maximum Prestige Ascension X in 999 Vault.',
      'mastery',
      'legendary',
      prestigeLevel,
      10,
      (c, t) => `Ascension ${c} / ${t}`,
      undefined,
      undefined,
      'mythic'
    ),

    // ── SOCIAL, PROFILE & EXPORTS (12) ───────────────────────────────────────
    makeAch(
      'social-quotes-1',
      'First Verse Framed I',
      'Save your first Karaoke Lyric Quote Card to your profile.',
      'social',
      'bronze',
      savedQuotesCount,
      1,
      (c, t) => `${c} / ${t} quote`
    ),
    makeAch(
      'social-quotes-5',
      'Verse Collector II',
      'Save 5 Karaoke Lyric Quote Cards to your gallery.',
      'social',
      'silver',
      savedQuotesCount,
      5,
      (c, t) => `${c} / ${t} quotes`
    ),
    makeAch(
      'social-quotes-15',
      'Lyric Anthology III',
      'Save 15 Karaoke Lyric Quote Cards to your gallery.',
      'social',
      'gold',
      savedQuotesCount,
      15,
      (c, t) => `${c} / ${t} quotes`
    ),
    makeAch(
      'social-quotes-30',
      'Poetic Archive IV',
      'Save 30 Karaoke Lyric Quote Cards to your gallery.',
      'social',
      'diamond',
      savedQuotesCount,
      30,
      (c, t) => `${c} / ${t} quotes`
    ),
    makeAch(
      'social-quotes-50',
      'Living Lyric Book V',
      'Save 50 Karaoke Lyric Quote Cards to your gallery.',
      'social',
      'legendary',
      savedQuotesCount,
      50,
      (c, t) => `${c} / ${t} quotes`
    ),
    makeAch(
      'social-tierlist-1',
      'Tier Architect',
      'Create and save your first custom track Tier List.',
      'social',
      'bronze',
      savedTierListsCount,
      1,
      (c, t) => `${c} / ${t} tier list`
    ),
    makeAch(
      'social-tierlist-5',
      'Rankings Syndicate',
      'Create and save 5 custom track Tier Lists.',
      'social',
      'gold',
      savedTierListsCount,
      5,
      (c, t) => `${c} / ${t} tier lists`
    ),
    makeAch(
      'social-pinned-6',
      'Badge Showcase',
      'Pin a full display of 6 unlocked trophies on your profile.',
      'social',
      'silver',
      pinnedAchievementsCount,
      6,
      (c, t) => `${c} / ${t} pinned badges`
    ),
    makeAch(
      'social-passport-1',
      'Vault Passport Issued',
      'Export your 999 Collector Passport PNG card.',
      'social',
      'bronze',
      passportExportCount,
      1,
      (c, t) => `${c} / ${t} export`
    ),
    makeAch(
      'social-data-export-1',
      'Data Archivist',
      'Export your Vault statistics or collection to JSON or CSV.',
      'social',
      'bronze',
      dataExportCount,
      1,
      (c, t) => `${c} / ${t} export`
    ),
    makeAch(
      'social-overdrive-1',
      'Overdrive Activated',
      'Activate your Daily 2x XP Overdrive Booster.',
      'social',
      'bronze',
      dailyBoosterUsed,
      1,
      (c, t) => `${c} / ${t} activation`
    ),
    makeAch(
      'social-shield-1',
      'Streak Guardian',
      'Protect a listening streak using your Weekly Streak Shield.',
      'social',
      'silver',
      shieldedCount,
      1,
      (c, t) => `${c} / ${t} shield used`
    ),

    // ── 13 ADDITIONAL SECRET TROPHIES (TOTAL 25 SECRETS) ─────────────────────
    makeAch(
      'secret-arena-trifecta',
      'Arena Trifecta',
      'Play all 3 Vault Arena mini-games (Lyric Fill, Era Clash, and Speed Blitz).',
      'secret',
      'silver',
      arenaModesPlayed,
      3,
      (c, t) => `${c} / ${t} arena modes`,
      undefined,
      { secret: true, secretHint: 'Step into all three wings of the Vault Arena at least once.' }
    ),
    makeAch(
      'secret-blitz-unbroken',
      'Lightning Reflexes',
      'Reach a 15+ uninterrupted combo streak inside Vault Arena.',
      'secret',
      'diamond',
      arenaBestCombo,
      15,
      (c, t) => `${c} / ${t} combo`,
      undefined,
      { secret: true, secretHint: 'Answer fifteen times in a row without a single miss.' }
    ),
    makeAch(
      'secret-all-games-grandmaster',
      '7-Mode Grandmaster',
      'Play and conquer all 4 Vaultle modes plus all 3 Vault Arena modes.',
      'secret',
      'legendary',
      allVaultleAndArenaModesPlayed,
      7,
      (c, t) => `${c} / ${t} modes`,
      undefined,
      { secret: true, secretHint: 'Leave your mark across every game mode in the entire Vault.' }
    ),
    makeAch(
      'secret-double-sovereign',
      'Twin Era Sovereigns',
      'Reach Level 50 Era Mastery in at least 2 distinct Juice WRLD eras.',
      'secret',
      'legendary',
      erasMastery50Count,
      2,
      (c, t) => `${c} / ${t} maxed eras`,
      undefined,
      { secret: true, secretHint: 'Push two entire chapters of the discography to absolute mastery.' },
      'mythic'
    ),
    makeAch(
      'secret-quest-titan',
      'Fifty Quests Claimed',
      'Claim XP from 50 Daily or Weekly Vault Quests.',
      'secret',
      'diamond',
      claimedQuestsCount,
      50,
      (c, t) => `${c} / ${t} quests`,
      undefined,
      { secret: true, secretHint: 'Make claiming Vault challenges an unbreakable ritual.' }
    ),
    makeAch(
      'secret-five-star-vault',
      'Golden Ears',
      'Award 5-star ratings to 25 tracks in your Vault.',
      'secret',
      'gold',
      fiveStarCount,
      25,
      (c, t) => `${c} / ${t} 5-star tracks`,
      undefined,
      { secret: true, secretHint: 'Hand out twenty-five perfect five-star crowns.' }
    ),
    makeAch(
      'secret-producer-encyclopedia',
      'Studio Credits Savant',
      'Log verified plays across 25 different producers.',
      'secret',
      'gold',
      distinctProducersPlayed,
      25,
      (c, t) => `${c} / ${t} producers`,
      undefined,
      { secret: true, secretHint: 'Explore beats crafted by twenty-five different producers.' }
    ),
    makeAch(
      'secret-weekend-warrior',
      'Weekend 999 Ritual',
      'Complete 100 verified plays on Saturdays and Sundays.',
      'secret',
      'gold',
      weekendPlays,
      100,
      (c, t) => `${c} / ${t} weekend plays`,
      undefined,
      { secret: true, secretHint: 'Turn weekends into marathon Vault listening sessions.' }
    ),
    makeAch(
      'secret-sunrise-devotion',
      'Dawn Patrol',
      'Complete 25 verified plays between 5:00 AM and 9:00 AM.',
      'secret',
      'silver',
      earlyMorningPlays,
      25,
      (c, t) => `${c} / ${t} morning plays`,
      undefined,
      { secret: true, secretHint: 'Start twenty-five mornings with Juice before 9 AM.' }
    ),
    makeAch(
      'secret-vault-marathon-1000-min',
      '999 Minutes Logged',
      'Cross 999 verified minutes of local playback.',
      'secret',
      'gold',
      totalMinutes,
      999,
      (c, t) => `${c} / ${t} min`,
      undefined,
      { secret: true, secretHint: 'Hit the iconic three-digit number in verified listening minutes.' }
    ),
    makeAch(
      'secret-bracket-and-tier-master',
      'Curator Supreme',
      'Complete a Grail Tournament, save a Tier List, and export a Collector Passport.',
      'secret',
      'gold',
      (savedTournamentsCount > 0 ? 1 : 0) +
        (savedTierListsCount > 0 ? 1 : 0) +
        (passportExportCount > 0 ? 1 : 0),
      3,
      (c, t) => `${c} / ${t} curator milestones`,
      savedTournamentsCount > 0 && savedTierListsCount > 0 && passportExportCount > 0,
      { secret: true, secretHint: 'Crown a bracket champion, rank a tier board, and stamp your passport.' }
    ),
    makeAch(
      'secret-shield-veteran',
      'Ironclad Streak',
      'Use Weekly Streak Shields 4 times to preserve long-term momentum.',
      'secret',
      'gold',
      shieldedCount,
      4,
      (c, t) => `${c} / ${t} shields`,
      undefined,
      { secret: true, secretHint: 'Rely on your weekly shield four times to keep the flame alive.' }
    ),
    makeAch(
      'secret-999-mythic-soul',
      '999 Mythic Soul',
      'Log 999 verified plays AND ascend to at least Prestige Tier I.',
      'secret',
      'legendary',
      totalPlays >= 999 && prestigeLevel >= 1 ? 2 : (totalPlays >= 999 ? 1 : 0) + (prestigeLevel >= 1 ? 1 : 0),
      2,
      (c, t) => `${c} / ${t} mythic conditions`,
      totalPlays >= 999 && prestigeLevel >= 1,
      { secret: true, secretHint: 'Reach 999 verified plays and transcend into Ascension.' },
      'mythic'
    ),

    // ── MIXTAPES, BAR FINDER & AMBIENT STUDIO (18) ───────────────────────────
    makeAch(
      'mixtape-first',
      'Tape Deck Architect',
      'Create your first custom Juice WRLD album or mixtape in 999 Tape Deck.',
      'mixtapes',
      'bronze',
      customMixtapesCount,
      1,
      (c, t) => `${c} / ${t} mixtape`
    ),
    makeAch(
      'mixtape-3',
      'Trilogy Sequencer',
      'Build 3 custom mixtapes with curated tracklists.',
      'mixtapes',
      'silver',
      customMixtapesCount,
      3,
      (c, t) => `${c} / ${t} mixtapes`
    ),
    makeAch(
      'mixtape-8',
      'Executive Producer',
      'Assemble 8 distinct custom Juice WRLD mixtapes in your Vault.',
      'mixtapes',
      'gold',
      customMixtapesCount,
      8,
      (c, t) => `${c} / ${t} mixtapes`
    ),
    makeAch(
      'mixtape-15',
      'Label Head 999',
      'Curate 15 custom albums and fan-made compilations.',
      'mixtapes',
      'diamond',
      customMixtapesCount,
      15,
      (c, t) => `${c} / ${t} mixtapes`
    ),
    makeAch(
      'mixtape-tracks-30',
      'Double LP Sequenced',
      'Place 30+ tracks across your custom mixtapes.',
      'mixtapes',
      'silver',
      mixtapeTracksTotal,
      30,
      (c, t) => `${c} / ${t} sequenced tracks`
    ),
    makeAch(
      'mixtape-tracks-100',
      'Box Set Curator',
      'Sequence 100+ total tracks across your custom mixtapes.',
      'mixtapes',
      'gold',
      mixtapeTracksTotal,
      100,
      (c, t) => `${c} / ${t} sequenced tracks`
    ),
    makeAch(
      'mixtape-cover-1',
      'Sleeve Designer',
      'Export your first high-resolution Mixtape Cover or Tracklist Poster PNG.',
      'mixtapes',
      'bronze',
      mixtapeCoverExports,
      1,
      (c, t) => `${c} / ${t} cover exported`
    ),
    makeAch(
      'mixtape-cover-5',
      'Art Director',
      'Export 5 custom Mixtape Covers or Side A/B Posters.',
      'mixtapes',
      'silver',
      mixtapeCoverExports,
      5,
      (c, t) => `${c} / ${t} covers exported`
    ),
    makeAch(
      'mixtape-cover-15',
      'Visual Monograph',
      'Export 15 custom Mixtape Covers or Tracklist Posters.',
      'mixtapes',
      'gold',
      mixtapeCoverExports,
      15,
      (c, t) => `${c} / ${t} covers exported`
    ),
    makeAch(
      'barfinder-search-1',
      'Bar Detective',
      'Run your first full-vault lyric search in Bar Finder.',
      'mixtapes',
      'bronze',
      barFinderSearches,
      1,
      (c, t) => `${c} / ${t} search`
    ),
    makeAch(
      'barfinder-search-15',
      'Lyric Scholar',
      'Execute 15 lyric concordance searches across your .LRC vault.',
      'mixtapes',
      'silver',
      barFinderSearches,
      15,
      (c, t) => `${c} / ${t} searches`
    ),
    makeAch(
      'barfinder-search-50',
      'Concordance Authority',
      'Run 50 full-vault lyric searches in Bar Finder.',
      'mixtapes',
      'gold',
      barFinderSearches,
      50,
      (c, t) => `${c} / ${t} searches`
    ),
    makeAch(
      'barfinder-jump-1',
      'Pinpoint Cue',
      'Jump straight to a matched lyric timestamp from Bar Finder.',
      'mixtapes',
      'bronze',
      barFinderJumps,
      1,
      (c, t) => `${c} / ${t} jump`
    ),
    makeAch(
      'barfinder-jump-15',
      'Verse Sniper',
      'Jump directly to 15 matched bars across your Vault.',
      'mixtapes',
      'silver',
      barFinderJumps,
      15,
      (c, t) => `${c} / ${t} jumps`
    ),
    makeAch(
      'barfinder-jump-50',
      'Timecode Virtuoso',
      'Execute 50 exact-second lyric jumps from Bar Finder.',
      'mixtapes',
      'gold',
      barFinderJumps,
      50,
      (c, t) => `${c} / ${t} jumps`
    ),
    makeAch(
      'ambient-first',
      'Atmosphere Shift',
      'Launch the Ambient Soundscape Lab to layer atmosphere under playback.',
      'mixtapes',
      'bronze',
      ambientSessionsStarted,
      1,
      (c, t) => `${c} / ${t} session`
    ),
    makeAch(
      'ambient-30m',
      '3 AM Rain Driver',
      'Log 30 minutes of Ambient Soundscape playback.',
      'mixtapes',
      'silver',
      ambientMinutes,
      30,
      (c, t) => `${c} / ${t} min`
    ),
    makeAch(
      'ambient-180m',
      'Soundscape Architect',
      'Log 180 minutes (3 hours) listening with Ambient Soundscape layers active.',
      'mixtapes',
      'gold',
      ambientMinutes,
      180,
      (c, t) => `${c} / ${t} min`
    ),

    // ── DISCOVERY, BINGO & PERK TREE (17) ────────────────────────────────────
    makeAch(
      'bingo-line-1',
      'First Bingo Line',
      'Complete and claim your first 5-tile line on the Weekly Vault Bingo board.',
      'discovery',
      'bronze',
      bingoLinesClaimedCount,
      1,
      (c, t) => `${c} / ${t} line`
    ),
    makeAch(
      'bingo-line-5',
      'Bingo Tactician',
      'Claim 5 Weekly Vault Bingo lines across any weeks.',
      'discovery',
      'silver',
      bingoLinesClaimedCount,
      5,
      (c, t) => `${c} / ${t} lines`
    ),
    makeAch(
      'bingo-line-15',
      'Board Sweeper',
      'Claim 15 Weekly Vault Bingo lines.',
      'discovery',
      'gold',
      bingoLinesClaimedCount,
      15,
      (c, t) => `${c} / ${t} lines`
    ),
    makeAch(
      'bingo-line-40',
      'Vault Bingo Legend',
      'Claim 40 Weekly Vault Bingo lines.',
      'discovery',
      'diamond',
      bingoLinesClaimedCount,
      40,
      (c, t) => `${c} / ${t} lines`
    ),
    makeAch(
      'bingo-blackout-1',
      'Full 25-Tile Blackout',
      'Complete an entire 5x5 Weekly Vault Bingo board for the Blackout Jackpot.',
      'discovery',
      'diamond',
      bingoBlackoutWeeksCount,
      1,
      (c, t) => `${c} / ${t} blackout`
    ),
    makeAch(
      'bingo-blackout-3',
      'Triple Blackout',
      'Achieve 3 full Weekly Vault Bingo Blackouts.',
      'discovery',
      'legendary',
      bingoBlackoutWeeksCount,
      3,
      (c, t) => `${c} / ${t} blackouts`,
      undefined,
      undefined,
      'mythic'
    ),
    makeAch(
      'grail-roll-1',
      'Forgotten Cut Found',
      'Roll and complete your first Daily Grail Roll discovery.',
      'discovery',
      'bronze',
      dailyGrailsCompletedCount,
      1,
      (c, t) => `${c} / ${t} discovery`
    ),
    makeAch(
      'grail-roll-5',
      'Crate Archaeologist',
      'Complete 5 Daily Grail Roll discoveries.',
      'discovery',
      'silver',
      dailyGrailsCompletedCount,
      5,
      (c, t) => `${c} / ${t} discoveries`
    ),
    makeAch(
      'grail-roll-15',
      'Deep Cut Hunter',
      'Complete 15 Daily Grail Roll discoveries.',
      'discovery',
      'gold',
      dailyGrailsCompletedCount,
      15,
      (c, t) => `${c} / ${t} discoveries`
    ),
    makeAch(
      'grail-roll-30',
      'Monthly Grail Ritual',
      'Complete 30 Daily Grail Roll discoveries.',
      'discovery',
      'diamond',
      dailyGrailsCompletedCount,
      30,
      (c, t) => `${c} / ${t} discoveries`
    ),
    makeAch(
      'grail-roll-60',
      'Relic Uncoverer',
      'Complete 60 Daily Grail Roll discoveries across your archive.',
      'discovery',
      'legendary',
      dailyGrailsCompletedCount,
      60,
      (c, t) => `${c} / ${t} discoveries`
    ),
    makeAch(
      'perk-first',
      'First Collector Perk',
      'Invest your first Perk Point inside the Collector Perk Tree.',
      'discovery',
      'bronze',
      perkRanksInvested,
      1,
      (c, t) => `${c} / ${t} rank`
    ),
    makeAch(
      'perk-5',
      'Perk Specialist',
      'Invest 5 total ranks across the Collector Perk Tree.',
      'discovery',
      'silver',
      perkRanksInvested,
      5,
      (c, t) => `${c} / ${t} ranks`
    ),
    makeAch(
      'perk-12',
      'Optimized Vault',
      'Invest 12 total ranks across the Collector Perk Tree.',
      'discovery',
      'gold',
      perkRanksInvested,
      12,
      (c, t) => `${c} / ${t} ranks`
    ),
    makeAch(
      'perk-20',
      'Apex Collector Build',
      'Invest 20 total ranks across the Collector Perk Tree.',
      'discovery',
      'diamond',
      perkRanksInvested,
      20,
      (c, t) => `${c} / ${t} ranks`
    ),
    makeAch(
      'perk-maxed',
      'Mastered Skill Tree',
      'Max out every single perk in the Collector Perk Tree (23/23 ranks).',
      'discovery',
      'legendary',
      perkRanksInvested,
      23,
      (c, t) => `${c} / ${t} ranks`,
      undefined,
      undefined,
      'mythic'
    ),
    makeAch(
      'discovery-plays-2500',
      '2,500 Verified Spins',
      'Cross 2,500 genuine verified plays across your local archive.',
      'discovery',
      'legendary',
      totalPlays,
      2500,
      (c, t) => `${c.toLocaleString()} / ${t.toLocaleString()} plays`
    ),

    // ── PRODUCERS, OVERLEVEL 2500 & PRESTIGE XX (18) ─────────────────────────
    makeAch(
      'prod-mastery-lv10',
      'Beat Regular',
      'Reach Level 10 Producer Mastery with any Juice WRLD producer.',
      'producers',
      'bronze',
      maxProducerMasteryLevel,
      10,
      (c, t) => `Lv.${c} / Lv.${t}`
    ),
    makeAch(
      'prod-mastery-lv25',
      'Signature Producer Tag',
      'Reach Level 25 Producer Mastery with any producer.',
      'producers',
      'silver',
      maxProducerMasteryLevel,
      25,
      (c, t) => `Lv.${c} / Lv.${t}`
    ),
    makeAch(
      'prod-mastery-lv50',
      'Executive Ear',
      'Reach Level 50 Producer Mastery with any producer.',
      'producers',
      'gold',
      maxProducerMasteryLevel,
      50,
      (c, t) => `Lv.${c} / Lv.${t}`
    ),
    makeAch(
      'prod-mastery-lv75',
      'Master Collaborator',
      'Reach Level 75 Producer Mastery with any producer.',
      'producers',
      'diamond',
      maxProducerMasteryLevel,
      75,
      (c, t) => `Lv.${c} / Lv.${t}`
    ),
    makeAch(
      'prod-mastery-lv100',
      '999 Producer Eternal',
      'Max out a producer at Level 100 Producer Mastery.',
      'producers',
      'legendary',
      producersMastery100Count,
      1,
      (c, t) => `${c} / ${t} Lv.100 producer`,
      undefined,
      undefined,
      'mythic'
    ),
    makeAch(
      'prod-roster-3',
      'Three-Studio Rotation',
      'Reach Level 10+ Producer Mastery with 3 different producers.',
      'producers',
      'silver',
      producersMastery10Plus,
      3,
      (c, t) => `${c} / ${t} producers`
    ),
    makeAch(
      'prod-roster-8',
      'Hitmaker Roster',
      'Reach Level 10+ Producer Mastery with 8 different producers.',
      'producers',
      'gold',
      producersMastery10Plus,
      8,
      (c, t) => `${c} / ${t} producers`
    ),
    makeAch(
      'prod-roster-5-lv25',
      'Five Tag Connoisseurs',
      'Reach Level 25+ Producer Mastery with 5 different producers.',
      'producers',
      'diamond',
      producersMastery25Plus,
      5,
      (c, t) => `${c} / ${t} producers`
    ),
    makeAch(
      'prod-single-100-plays',
      'Dedicated Beat Devotee',
      'Log 100 verified plays on tracks by a single producer.',
      'producers',
      'gold',
      topProducerPlays,
      100,
      (c, t) => `${c} / ${t} plays`
    ),
    makeAch(
      'era-mastery-lv65',
      'Era Grandmaster',
      'Push any Juice WRLD era beyond Level 65 Era Mastery.',
      'producers',
      'diamond',
      maxEraMasteryLevel,
      65,
      (c, t) => `Lv.${c} / Lv.${t}`
    ),
    makeAch(
      'era-mastery-lv85',
      'Era Mythic',
      'Push any Juice WRLD era to Level 85 Era Mastery.',
      'producers',
      'legendary',
      maxEraMasteryLevel,
      85,
      (c, t) => `Lv.${c} / Lv.${t}`
    ),
    makeAch(
      'era-mastery-lv100',
      '999 Era Eternal',
      'Max out any Juice WRLD era at Level 100 Era Mastery.',
      'producers',
      'legendary',
      erasMastery100Count,
      1,
      (c, t) => `${c} / ${t} Lv.100 era`,
      undefined,
      undefined,
      'mythic'
    ),
    makeAch(
      'level-250',
      'Abyss Legend (Lv. 250)',
      'Reach Collector Level 250 in the Unified XP System.',
      'producers',
      'gold',
      vaultLevel,
      250,
      (c, t) => `Lv.${c} / Lv.${t}`
    ),
    makeAch(
      'level-500',
      '999 Immortal (Lv. 500)',
      'Reach Collector Level 500 in the Unified XP System.',
      'producers',
      'diamond',
      vaultLevel,
      500,
      (c, t) => `Lv.${c} / Lv.${t}`
    ),
    makeAch(
      'level-1000',
      'Vault Celestial (Lv. 1,000)',
      'Break past the original 999 ceiling and reach Collector Level 1,000.',
      'producers',
      'legendary',
      vaultLevel,
      1000,
      (c, t) => `Lv.${c.toLocaleString()} / Lv.${t.toLocaleString()}`,
      undefined,
      undefined,
      'mythic'
    ),
    makeAch(
      'level-2500',
      'Eternal 999 Legend (Lv. 2,500)',
      'Reach the absolute apex Collector Level 2,500.',
      'producers',
      'legendary',
      vaultLevel,
      2500,
      (c, t) => `Lv.${c.toLocaleString()} / Lv.${t.toLocaleString()}`,
      undefined,
      undefined,
      'mythic'
    ),
    makeAch(
      'prestige-xv',
      'Prestige Ascension XV',
      'Ascend to Prestige Tier XV (2.50x permanent XP multiplier).',
      'producers',
      'legendary',
      prestigeLevel,
      15,
      (c, t) => `Ascension ${c} / ${t}`,
      undefined,
      undefined,
      'mythic'
    ),
    makeAch(
      'prestige-xx',
      'Prestige Ascension XX',
      'Ascend to maximum Prestige Tier XX (3.00x permanent XP multiplier).',
      'producers',
      'legendary',
      prestigeLevel,
      20,
      (c, t) => `Ascension ${c} / ${t}`,
      undefined,
      undefined,
      'mythic'
    ),

    // ── 17 ADDITIONAL SECRET TROPHIES (TOTAL 42 SECRETS) ─────────────────────
    makeAch(
      'secret-tape-and-cover',
      'Physical Pressing',
      'Build a Custom Mixtape AND export its Cover Art PNG.',
      'secret',
      'silver',
      (customMixtapesCount > 0 ? 1 : 0) + (mixtapeCoverExports > 0 ? 1 : 0),
      2,
      (c, t) => `${c} / ${t} steps`,
      customMixtapesCount > 0 && mixtapeCoverExports > 0,
      { secret: true, secretHint: 'Sequence a tape and print its sleeve art to PNG.' }
    ),
    makeAch(
      'secret-midnight-ambient-rain',
      'Rain on the Windshield',
      'Log 60+ minutes of Ambient Soundscape playback and 10+ late-night plays.',
      'secret',
      'gold',
      (ambientMinutes >= 60 ? 1 : 0) + (lateNightPlays >= 10 ? 1 : 0),
      2,
      (c, t) => `${c} / ${t} conditions`,
      ambientMinutes >= 60 && lateNightPlays >= 10,
      { secret: true, secretHint: 'Pair an hour of ambient soundscapes with late-night sessions.' }
    ),
    makeAch(
      'secret-bar-concordance-master',
      'Every Bar Memorized',
      'Run 25 Bar Finder searches AND jump directly to 25 exact lyric timestamps.',
      'secret',
      'gold',
      (barFinderSearches >= 25 ? 1 : 0) + (barFinderJumps >= 25 ? 1 : 0),
      2,
      (c, t) => `${c} / ${t} milestones`,
      barFinderSearches >= 25 && barFinderJumps >= 25,
      { secret: true, secretHint: 'Search twenty-five bars and cue twenty-five exact moments.' }
    ),
    makeAch(
      'secret-bingo-and-grail',
      'Weekly Fortune',
      'Claim at least 3 Bingo lines AND complete 3 Daily Grail Rolls.',
      'secret',
      'gold',
      (bingoLinesClaimedCount >= 3 ? 1 : 0) + (dailyGrailsCompletedCount >= 3 ? 1 : 0),
      2,
      (c, t) => `${c} / ${t} conditions`,
      bingoLinesClaimedCount >= 3 && dailyGrailsCompletedCount >= 3,
      { secret: true, secretHint: 'Connect three lines on the board and uncover three daily grails.' }
    ),
    makeAch(
      'secret-producer-triple-fifty',
      'Three Executive Ears',
      'Reach Level 50+ Producer Mastery with 3 different producers.',
      'secret',
      'diamond',
      producersMastery50Plus,
      3,
      (c, t) => `${c} / ${t} Lv.50+ producers`,
      undefined,
      { secret: true, secretHint: 'Master the catalogs of three distinct producers to Level 50.' }
    ),
    makeAch(
      'secret-era-triple-75',
      'Tri-Era Grandmaster',
      'Reach Level 75+ Era Mastery across 3 distinct Juice WRLD eras.',
      'secret',
      'legendary',
      erasMastery75Count,
      3,
      (c, t) => `${c} / ${t} Lv.75+ eras`,
      undefined,
      { secret: true, secretHint: 'Push three separate eras past Level 75 mastery.' },
      'mythic'
    ),
    makeAch(
      'secret-perk-architect',
      'Full Synergy',
      'Invest 10+ Perk Ranks AND reach Prestige Ascension I.',
      'secret',
      'diamond',
      (perkRanksInvested >= 10 ? 1 : 0) + (prestigeLevel >= 1 ? 1 : 0),
      2,
      (c, t) => `${c} / ${t} conditions`,
      perkRanksInvested >= 10 && prestigeLevel >= 1,
      { secret: true, secretHint: 'Combine ten perk ranks with your first Ascension.' }
    ),
    makeAch(
      'secret-studio-polymath',
      '999 Studio Polymath',
      'Create a Mixtape, use Ambient Lab, search Bar Finder, and win a Vault Arena round.',
      'secret',
      'gold',
      (customMixtapesCount > 0 ? 1 : 0) +
        (ambientSessionsStarted > 0 ? 1 : 0) +
        (barFinderSearches > 0 ? 1 : 0) +
        (arenaTotalPlayed > 0 ? 1 : 0),
      4,
      (c, t) => `${c} / ${t} studio pillars`,
      undefined,
      { secret: true, secretHint: 'Touch all four modern wings of the 999 Vault studio.' }
    ),
    makeAch(
      'secret-ambient-marathon',
      'Infinite Atmosphere',
      'Log 600 minutes (10 hours) listening with Ambient Soundscapes active.',
      'secret',
      'diamond',
      ambientMinutes,
      600,
      (c, t) => `${c} / ${t} min`,
      undefined,
      { secret: true, secretHint: 'Spend ten full hours inside the Ambient Soundscape Lab.' }
    ),
    makeAch(
      'secret-level-999-club',
      'The 999 Summit',
      'Reach Collector Level 999.',
      'secret',
      'legendary',
      vaultLevel,
      999,
      (c, t) => `Lv.${c} / Lv.${t}`,
      undefined,
      { secret: true, secretHint: 'Ascend your collector level to the sacred three-digit peak.' },
      'mythic'
    ),
    makeAch(
      'secret-level-1500',
      'Beyond the Abyss',
      'Reach Collector Level 1,500.',
      'secret',
      'legendary',
      vaultLevel,
      1500,
      (c, t) => `Lv.${c.toLocaleString()} / Lv.${t.toLocaleString()}`,
      undefined,
      { secret: true, secretHint: 'Climb five hundred levels beyond the celestial threshold.' },
      'mythic'
    ),
    makeAch(
      'secret-prestige-xii',
      'Twelve-Fold Ascension',
      'Reach Prestige Ascension XII.',
      'secret',
      'legendary',
      prestigeLevel,
      12,
      (c, t) => `Ascension ${c} / ${t}`,
      undefined,
      { secret: true, secretHint: 'Ascend twelve times to join the Eternal Architects.' },
      'mythic'
    ),
    makeAch(
      'secret-1000-hours',
      '1,000-Hour Archive',
      'Cross 1,000 verified listening hours in your local Juice WRLD Vault.',
      'secret',
      'legendary',
      Math.floor(totalHours),
      1000,
      (c, t) => `${c.toLocaleString()} / ${t.toLocaleString()}h`,
      undefined,
      { secret: true, secretHint: 'Dedicate one thousand verified hours to the archive.' },
      'mythic'
    ),
    makeAch(
      'secret-5000-plays',
      'Five Thousand Spins',
      'Log 5,000 verified track plays in your local Vault.',
      'secret',
      'legendary',
      totalPlays,
      5000,
      (c, t) => `${c.toLocaleString()} / ${t.toLocaleString()} plays`,
      undefined,
      { secret: true, secretHint: 'Spin five thousand verified tracks from start to finish.' },
      'mythic'
    ),
    makeAch(
      'secret-streak-365',
      'Year of 999',
      'Maintain a 365-day consecutive listening streak.',
      'secret',
      'legendary',
      longestStreak,
      365,
      (c, t) => `${c} / ${t} days`,
      undefined,
      { secret: true, secretHint: 'Keep your Vault flame burning for an entire calendar year.' },
      'mythic'
    ),
    makeAch(
      'secret-mixtape-empire',
      'Custom Discography',
      'Create 10+ Custom Mixtapes with 150+ total sequenced tracks.',
      'secret',
      'diamond',
      (customMixtapesCount >= 10 ? 1 : 0) + (mixtapeTracksTotal >= 150 ? 1 : 0),
      2,
      (c, t) => `${c} / ${t} conditions`,
      customMixtapesCount >= 10 && mixtapeTracksTotal >= 150,
      { secret: true, secretHint: 'Build ten custom albums holding at least 150 tracks total.' }
    ),
    makeAch(
      'secret-999-eternal-crown',
      '999 Eternal Crown',
      'Reach Level 2,500, Prestige XX, and achieve at least 1 Weekly Bingo Blackout.',
      'secret',
      'legendary',
      (vaultLevel >= 2500 ? 1 : 0) +
        (prestigeLevel >= 20 ? 1 : 0) +
        (bingoBlackoutWeeksCount >= 1 ? 1 : 0),
      3,
      (c, t) => `${c} / ${t} eternal crowns`,
      vaultLevel >= 2500 && prestigeLevel >= 20 && bingoBlackoutWeeksCount >= 1,
      { secret: true, secretHint: 'Reach the final summit of level, ascension, and full-board mastery.' },
      'mythic'
    ),
  ];
}

/**
 * Summarizes achievement completion, trophy XP score, rank & division progression,
 * tier/rarity/category breakdowns, and closest locked non-secret milestones.
 */
export function summarizeVaultAchievements(achievements: VaultAchievement[]): AchievementSummary {
  const byTier: Record<AchievementTier, { unlocked: number; total: number }> = {
    bronze: { unlocked: 0, total: 0 },
    silver: { unlocked: 0, total: 0 },
    gold: { unlocked: 0, total: 0 },
    diamond: { unlocked: 0, total: 0 },
    legendary: { unlocked: 0, total: 0 },
  };
  const byRarity: Record<AchievementRarity, { unlocked: number; total: number }> = {
    common: { unlocked: 0, total: 0 },
    uncommon: { unlocked: 0, total: 0 },
    rare: { unlocked: 0, total: 0 },
    epic: { unlocked: 0, total: 0 },
    legendary: { unlocked: 0, total: 0 },
    mythic: { unlocked: 0, total: 0 },
  };
  const byCategory: Record<AchievementCategory, { unlocked: number; total: number }> = {
    listening: { unlocked: 0, total: 0 },
    streak: { unlocked: 0, total: 0 },
    collection: { unlocked: 0, total: 0 },
    eras: { unlocked: 0, total: 0 },
    studio: { unlocked: 0, total: 0 },
    vaultle: { unlocked: 0, total: 0 },
    arena: { unlocked: 0, total: 0 },
    mastery: { unlocked: 0, total: 0 },
    social: { unlocked: 0, total: 0 },
    mixtapes: { unlocked: 0, total: 0 },
    discovery: { unlocked: 0, total: 0 },
    producers: { unlocked: 0, total: 0 },
    secret: { unlocked: 0, total: 0 },
  };

  let unlocked = 0;
  let earnedPoints = 0;
  let maxPoints = 0;

  for (const ach of achievements) {
    maxPoints += ach.points;
    byTier[ach.tier].total += 1;
    byRarity[ach.rarity].total += 1;
    byCategory[ach.category].total += 1;
    if (ach.unlocked) {
      unlocked += 1;
      earnedPoints += ach.points;
      byTier[ach.tier].unlocked += 1;
      byRarity[ach.rarity].unlocked += 1;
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
    trophyDivision: currentRank.title,
    trophyDivisionAccent: currentRank.accent,
    nextDivisionTitle: nextRank?.title ?? null,
    nextDivisionPoints: nextRank?.minPoints ?? null,
    byTier,
    byRarity,
    byCategory,
    closestLocked,
  };
}
