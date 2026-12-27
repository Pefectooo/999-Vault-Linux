import type {
  ArenaModeStats,
  AudioTrack,
  DailyGameRecord,
  DailyGrailRollRecord,
  GameModeId,
  ListeningStats,
  ModeGameStats,
  Playlist,
  SavedLyricQuote,
  UnlockableItem,
  VaultArenaModeId,
  VaultQuest,
  VerifiedPlayEntry,
} from '../types';
import { ERA_STATIONS } from '../constants/eras';
import { computeListeningStreaks, getLocalDateKey } from './statsHelpers';

export interface CollectorRankDef {
  minLevel: number;
  title: string;
  accent: string;
}

export const MAX_VAULT_LEVEL = 2500;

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
  { minLevel: 750, title: '999 Mythic', accent: '#f43f5e' },
  { minLevel: 1000, title: 'Vault Celestial', accent: '#38bdf8' },
  { minLevel: 1350, title: 'Abyss Sovereign', accent: '#c084fc' },
  { minLevel: 1750, title: 'Eternal Architect', accent: '#fbbf24' },
  { minLevel: 2100, title: '999 Transcendent', accent: '#fb7185' },
  { minLevel: 2500, title: 'Eternal 999 Legend', accent: '#fde047' },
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

const XP_AT_LEVEL_999 = 220 * 998 + 30 * 998 * 998;

/**
 * Total cumulative XP required to reach a given level (1..2500).
 * Preserves the exact Level 1..999 formula so no existing user level ever regresses,
 * and extends smoothly through Level 2,500 for endgame collectors.
 */
export function xpRequiredForLevel(level: number): number {
  const clamped = Math.max(1, Math.min(MAX_VAULT_LEVEL, Math.floor(level)));
  if (clamped <= 1) return 0;
  if (clamped <= 999) {
    const n = clamped - 1;
    return 220 * n + 30 * n * n;
  }
  const over = clamped - 999;
  return XP_AT_LEVEL_999 + 60_500 * over + 45 * over * over;
}

export function computeLevelFromXp(totalXp: number): LevelProgressInfo {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));

  // Binary search level 1..2500
  let lo = 1;
  let hi = MAX_VAULT_LEVEL;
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
  const nextLevelXp = level >= MAX_VAULT_LEVEL ? currentLevelFloorXp : xpRequiredForLevel(level + 1);
  const xpSpanForLevel = Math.max(1, nextLevelXp - currentLevelFloorXp);
  const xpIntoLevel = level >= MAX_VAULT_LEVEL ? xpSpanForLevel : Math.max(0, safeXp - currentLevelFloorXp);
  const levelProgressPct =
    level >= MAX_VAULT_LEVEL ? 100 : Math.min(100, Math.round((xpIntoLevel / xpSpanForLevel) * 100));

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

export const PRESTIGE_MIN_LEVEL = 100;
export const MAX_PRESTIGE_LEVEL = 20;
export const PRESTIGE_ROMAN = [
  '',
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
  'XVI',
  'XVII',
  'XVIII',
  'XIX',
  'XX',
] as const;

export function getPrestigeLevelRequirement(currentPrestigeLevel: number): number | null {
  const safe = Math.max(0, Math.floor(currentPrestigeLevel || 0));
  if (safe >= MAX_PRESTIGE_LEVEL) return null;
  if (safe < 10) {
    return PRESTIGE_MIN_LEVEL + safe * 50; // 100..550
  }
  // Prestige XI..XX scales across 650..2000
  return Math.min(MAX_VAULT_LEVEL, 650 + (safe - 10) * 150);
}

/**
 * Permanent +10% Prestige XP multiplier per Ascension tier (Ascension I = 1.10x .. XX = 3.00x).
 */
export function computePrestigeMultiplier(prestigeLevel: number): number {
  const safe = Math.max(0, Math.min(MAX_PRESTIGE_LEVEL, Math.floor(prestigeLevel || 0)));
  return Math.round((1 + safe * 0.1) * 100) / 100;
}

/**
 * Session Combo Multiplier: consecutive verified plays in a listening session ramp XP.
 * Optional maxCap (1.35..1.65) can be raised via the Combo Mastery collector perk.
 */
export function computeSessionComboMultiplier(
  sessionComboCount: number,
  maxCap = 1.35
): number {
  const safe = Math.max(0, Math.floor(sessionComboCount || 0));
  const cap = Math.max(1.35, Math.min(1.75, maxCap));
  const perkBonus = cap - 1.35;
  if (safe >= 10) return Math.round(cap * 100) / 100;
  if (safe >= 6) return Math.round((1.2 + perkBonus * 0.6) * 100) / 100;
  if (safe >= 3) return Math.round((1.1 + perkBonus * 0.35) * 100) / 100;
  return 1.0;
}

// ── COLLECTOR PERK TREE (EARNED VIA LEVELS + PRESTIGE) ───────────────────────

export const VAULT_PERK_DEFINITIONS: Array<{
  id:
    | 'extended-overdrive'
    | 'reinforced-shield'
    | 'combo-mastery'
    | 'quest-broker'
    | 'arena-prodigy'
    | 'trophy-gallery'
    | 'grail-scout'
    | 'mastery-scholar';
  name: string;
  branch: 'xp-boost' | 'streak-defense' | 'collector-craft';
  description: string;
  maxRank: number;
  costPerRank: number;
  rankSummaries: string[];
  accent: string;
}> = [
  {
    id: 'extended-overdrive',
    name: 'Extended Overdrive',
    branch: 'xp-boost',
    description: 'Extends your Daily 2x XP Overdrive duration.',
    maxRank: 3,
    costPerRank: 1,
    rankSummaries: ['40 min Overdrive', '50 min Overdrive', '60 min Overdrive'],
    accent: '#f59e0b',
  },
  {
    id: 'combo-mastery',
    name: 'Combo Mastery',
    branch: 'xp-boost',
    description: 'Raises the maximum Session Combo XP multiplier cap.',
    maxRank: 3,
    costPerRank: 1,
    rankSummaries: ['1.45x max combo', '1.55x max combo', '1.65x max combo'],
    accent: '#fb923c',
  },
  {
    id: 'quest-broker',
    name: 'Quest & Bingo Broker',
    branch: 'xp-boost',
    description: 'Multiplies XP claimed from Daily/Weekly Quests and Vault Bingo lines.',
    maxRank: 3,
    costPerRank: 1,
    rankSummaries: ['+8% Quest & Bingo XP', '+16% Quest & Bingo XP', '+25% Quest & Bingo XP'],
    accent: '#34d399',
  },
  {
    id: 'arena-prodigy',
    name: 'Arena Prodigy',
    branch: 'xp-boost',
    description: 'Multiplies XP earned from Vaultle and Vault Arena mini-games.',
    maxRank: 3,
    costPerRank: 1,
    rankSummaries: ['+10% Arena XP', '+20% Arena XP', '+30% Arena XP'],
    accent: '#f43f5e',
  },
  {
    id: 'reinforced-shield',
    name: 'Reinforced Shield',
    branch: 'streak-defense',
    description: 'Increases your Weekly Streak Shield allowance to safeguard long streaks.',
    maxRank: 2,
    costPerRank: 2,
    rankSummaries: ['2 Streak Shields / week', '3 Streak Shields / week'],
    accent: '#38bdf8',
  },
  {
    id: 'trophy-gallery',
    name: 'Trophy Gallery Expansion',
    branch: 'collector-craft',
    description: 'Adds extra Pinned Trophy Showcase slots to your collector profile.',
    maxRank: 3,
    costPerRank: 1,
    rankSummaries: ['7 Pinned Trophy slots', '8 Pinned Trophy slots', '9 Pinned Trophy slots'],
    accent: '#facc15',
  },
  {
    id: 'grail-scout',
    name: 'Grail & Tape Scout',
    branch: 'collector-craft',
    description: 'Boosts XP from Daily Grail Rolls, Custom Mixtapes, and Cover exports.',
    maxRank: 3,
    costPerRank: 1,
    rankSummaries: ['+25% Grail & Tape XP', '+50% Grail & Tape XP', '+75% Grail & Tape XP'],
    accent: '#a78bfa',
  },
  {
    id: 'mastery-scholar',
    name: 'Mastery Scholar',
    branch: 'collector-craft',
    description: 'Accelerates both 12-Era Mastery and Producer Mastery XP progression.',
    maxRank: 3,
    costPerRank: 1,
    rankSummaries: ['+10% Mastery XP', '+20% Mastery XP', '+30% Mastery XP'],
    accent: '#e879f9',
  },
];

export interface ActivePerkModifiers {
  overdriveDurationMin: number;
  weeklyShieldCharges: number;
  sessionComboMaxMult: number;
  questBingoXpMult: number;
  arenaXpMult: number;
  pinnedTrophySlots: number;
  grailMixtapeXpMult: number;
  masteryXpMult: number;
  totalRanksInvested: number;
}

export function computeTotalPerkPoints(level: number, prestigeLevel = 0): number {
  const safeLvl = Math.max(1, Math.floor(level || 1));
  const safePrestige = Math.max(0, Math.floor(prestigeLevel || 0));
  return Math.floor(safeLvl / 10) + safePrestige * 2;
}

export function computeSpentPerkPoints(perkRanks: Partial<Record<string, number>> = {}): number {
  let spent = 0;
  for (const def of VAULT_PERK_DEFINITIONS) {
    const r = Math.max(0, Math.min(def.maxRank, Math.floor(perkRanks[def.id] ?? 0)));
    spent += r * def.costPerRank;
  }
  return spent;
}

export function computeActivePerkModifiers(
  perkRanks: Partial<Record<string, number>> = {}
): ActivePerkModifiers {
  const rank = (id: string, max: number) =>
    Math.max(0, Math.min(max, Math.floor(perkRanks[id] ?? 0)));

  const rOverdrive = rank('extended-overdrive', 3);
  const rShield = rank('reinforced-shield', 2);
  const rCombo = rank('combo-mastery', 3);
  const rQuest = rank('quest-broker', 3);
  const rArena = rank('arena-prodigy', 3);
  const rGallery = rank('trophy-gallery', 3);
  const rGrail = rank('grail-scout', 3);
  const rMastery = rank('mastery-scholar', 3);

  const questTable = [1.0, 1.08, 1.16, 1.25] as const;
  return {
    overdriveDurationMin: 30 + rOverdrive * 10,
    weeklyShieldCharges: 1 + rShield,
    sessionComboMaxMult: Math.round((1.35 + rCombo * 0.1) * 100) / 100,
    questBingoXpMult: questTable[rQuest] ?? 1.0,
    arenaXpMult: Math.round((1 + rArena * 0.1) * 100) / 100,
    pinnedTrophySlots: 6 + rGallery,
    grailMixtapeXpMult: Math.round((1 + rGrail * 0.25) * 100) / 100,
    masteryXpMult: Math.round((1 + rMastery * 0.1) * 100) / 100,
    totalRanksInvested:
      rOverdrive + rShield + rCombo + rQuest + rArena + rGallery + rGrail + rMastery,
  };
}

export type XpBreakdownBucketId =
  | 'listening'
  | 'vaultle'
  | 'arena'
  | 'quests-goals'
  | 'curation'
  | 'trophies'
  | 'studio-discovery'
  | 'streak-bonus'
  | 'prestige-bonus';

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
  prestigeLevel: number;
  prestigeRoman: string;
  prestigeMultiplier: number;
  canAscend: boolean;
  nextAscensionLevelReq: number | null;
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
  arenaStats?: Partial<Record<VaultArenaModeId, ArenaModeStats>>;
  savedTournamentsCount?: number;
  savedTierListsCount?: number;
  bonusBoosterXp?: number;
  prestigeLevel?: number;
  shieldedDates?: string[];
  claimedBingoLines?: Record<string, { xp: number; claimedAt: number; label: string }>;
  claimedBossWeeks?: Record<string, { xp: number; claimedAt: number; title: string }>;
  bingoBlackoutWeeksCount?: number;
  dailyGrailsCompletedCount?: number;
  customMixtapesCount?: number;
  mixtapeCoverExports?: number;
  barFinderJumps?: number;
  ambientMinutes?: number;
  perkRanks?: Partial<Record<string, number>>;
  xpResetBaseline?: number;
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
    arenaStats,
    savedTournamentsCount = 0,
    savedTierListsCount = 0,
    bonusBoosterXp = 0,
    prestigeLevel = 0,
    shieldedDates = [],
    claimedBingoLines = {},
    claimedBossWeeks = {},
    bingoBlackoutWeeksCount = 0,
    dailyGrailsCompletedCount = 0,
    customMixtapesCount = 0,
    mixtapeCoverExports = 0,
    barFinderJumps = 0,
    ambientMinutes = 0,
    perkRanks = {},
    xpResetBaseline = 0,
    now = new Date(),
  } = params;

  const perkMods = computeActivePerkModifiers(perkRanks);

  const { currentStreak, longestStreak } = computeListeningStreaks(
    stats.dailyActivity,
    now,
    shieldedDates
  );
  const streakMultiplier = computeStreakMultiplier(currentStreak);
  const safePrestige = Math.max(0, Math.min(MAX_PRESTIGE_LEVEL, Math.floor(prestigeLevel || 0)));
  const prestigeMultiplier = computePrestigeMultiplier(safePrestige);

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

  // 2b. Vault Arena & Grail Tournaments XP
  const arenaModes: VaultArenaModeId[] = ['lyric-fill', 'era-clash', 'speed-blitz'];
  let arenaPlayed = 0;
  let arenaWins = 0;
  let arenaXpDirect = 0;
  if (arenaStats) {
    for (const m of arenaModes) {
      const st = arenaStats[m];
      if (!st) continue;
      arenaPlayed += st.gamesPlayed || 0;
      arenaWins += st.gamesWon || 0;
      arenaXpDirect += st.totalXpEarned || 0;
    }
  }
  const tournamentXp = Math.max(0, savedTournamentsCount) * 120;
  const tierListXp = Math.max(0, savedTierListsCount) * 60;
  const arenaAndBracketsXp = arenaXpDirect + tournamentXp + tierListXp;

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

  // 5b. Studio Craft, Mixtapes, Bingo, Weekly Bosses & Daily Grail Discovery XP
  const bingoLinesXp = Object.values(claimedBingoLines).reduce(
    (sum, item) => sum + (item?.xp ?? 0),
    0
  );
  const bossMilestonesXp = Object.values(claimedBossWeeks).reduce(
    (sum, item) => sum + (item?.xp ?? 0),
    0
  );
  const bingoBlackoutXp = Math.max(0, bingoBlackoutWeeksCount) * Math.round(750 * perkMods.questBingoXpMult);
  const dailyGrailsXp = Math.max(0, dailyGrailsCompletedCount) * Math.round(180 * perkMods.grailMixtapeXpMult);
  const mixtapeXp =
    Math.round((Math.max(0, customMixtapesCount) * 85 + Math.max(0, mixtapeCoverExports) * 40) * perkMods.grailMixtapeXpMult);
  const barAndAmbientXp = Math.min(2500, Math.max(0, barFinderJumps) * 12 + Math.floor(Math.max(0, ambientMinutes)) * 3);
  const studioDiscoveryXp =
    bingoLinesXp + bossMilestonesXp + bingoBlackoutXp + dailyGrailsXp + mixtapeXp + barAndAmbientXp;

  // 6. Active Streak Multiplier Bonus applied to Listening + Vaultle + Arena
  const streakBonusXp = Math.round(
    (listeningXp + vaultleXp + arenaAndBracketsXp) * (streakMultiplier - 1)
  );

  // 7. Prestige Ascension + Daily Booster / Combo Bonus XP
  const subtotalBeforePrestige =
    listeningXp +
    vaultleXp +
    arenaAndBracketsXp +
    questsAndGoalsXp +
    curationXp +
    trophiesXp +
    studioDiscoveryXp +
    streakBonusXp;

  const prestigeAndBoosterXp =
    Math.round(subtotalBeforePrestige * (prestigeMultiplier - 1)) +
    Math.max(0, Math.round(bonusBoosterXp || 0));

  const rawTotalXp = subtotalBeforePrestige + prestigeAndBoosterXp;
  const safeResetBaseline = Math.max(0, Math.round(xpResetBaseline || 0));
  const totalXp = Math.max(0, rawTotalXp - safeResetBaseline);
  const levelInfo = computeLevelFromXp(totalXp);

  // Prestige Ascension I..XX requirements
  const nextAscensionLevelReq = getPrestigeLevelRequirement(safePrestige);
  const canAscend =
    nextAscensionLevelReq !== null && levelInfo.level >= nextAscensionLevelReq;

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
    ...(studioDiscoveryXp > 0 || customMixtapesCount > 0 || dailyGrailsCompletedCount > 0 || Object.keys(claimedBossWeeks).length > 0
      ? [
          {
            id: 'studio-discovery' as const,
            label: 'Mixtapes, Bingo & Grail Rolls',
            xp: studioDiscoveryXp,
            pct: pct(studioDiscoveryXp),
            detail: `${customMixtapesCount} tapes · ${Object.keys(claimedBingoLines).length} bingo lines · ${Object.keys(claimedBossWeeks).length} bosses · ${dailyGrailsCompletedCount} grails`,
          },
        ]
      : []),
    {
      id: 'vaultle',
      label: '999 Vaultle',
      xp: vaultleXp,
      pct: pct(vaultleXp),
      detail: `${vaultleWins} wins · ${vaultlePlayed} played`,
    },
    ...(arenaAndBracketsXp > 0 || arenaPlayed > 0 || savedTournamentsCount > 0 || savedTierListsCount > 0
      ? [
          {
            id: 'arena' as const,
            label: 'Vault Arena & Brackets',
            xp: arenaAndBracketsXp,
            pct: pct(arenaAndBracketsXp),
            detail: `${arenaWins}/${arenaPlayed} Arena · ${savedTournamentsCount} Brackets · ${savedTierListsCount} Tiers`,
          },
        ]
      : []),
    {
      id: 'streak-bonus',
      label: 'Streak Multiplier Bonus',
      xp: streakBonusXp,
      pct: pct(streakBonusXp),
      detail: `${currentStreak}d active (${streakMultiplier.toFixed(2)}x)`,
    },
    ...(prestigeAndBoosterXp > 0 || safePrestige > 0
      ? [
          {
            id: 'prestige-bonus' as const,
            label: 'Prestige & Booster Bonus',
            xp: prestigeAndBoosterXp,
            pct: pct(prestigeAndBoosterXp),
            detail:
              safePrestige > 0
                ? `Ascension ${PRESTIGE_ROMAN[safePrestige]} (${prestigeMultiplier.toFixed(2)}x) + Overdrive`
                : 'Daily 2x Overdrive & Session Combos',
          },
        ]
      : []),
  ];

  return {
    totalXp,
    levelInfo,
    currentStreak,
    longestStreak,
    streakMultiplier,
    prestigeLevel: safePrestige,
    prestigeRoman: PRESTIGE_ROMAN[safePrestige] ?? '',
    prestigeMultiplier,
    canAscend,
    nextAscensionLevelReq,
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

export const DAILY_QUEST_POOL_SIZE = 72;
export const WEEKLY_QUEST_POOL_SIZE = 51;

interface QuestTemplate {
  group: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  progressLabel: string;
  xpReward: number;
}

function deterministicShuffle<T>(items: T[], seedKey: string): T[] {
  const copy = [...items];
  let seed = hashSeed(seedKey);
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Deals non-overlapping hands of `handSize` quests from the entire pool over a full cycle
 * (e.g. 42 daily quests -> 14 straight days with ZERO repeats; 30 weekly challenges -> 10 straight
 * weeks with ZERO repeats), ensuring every hand contains quests from distinct metric groups.
 */
function pickNonRepeatingCycleQuests(
  pool: QuestTemplate[],
  handSize: number,
  periodIndex: number,
  cadenceKey: string
): QuestTemplate[] {
  const safeHandSize = Math.max(1, Math.min(handSize, pool.length));
  const slotsPerCycle = Math.max(1, Math.floor(pool.length / safeHandSize));
  const normalizedPeriod = ((Math.floor(periodIndex) % 1000000) + 1000000) % 1000000;
  const cycleIndex = Math.floor(normalizedPeriod / slotsPerCycle);
  const slotInCycle = normalizedPeriod % slotsPerCycle;

  const remaining = deterministicShuffle(pool, `${cadenceKey}:cycle:${cycleIndex}`);
  const hands: QuestTemplate[][] = [];

  for (let slot = 0; slot < slotsPerCycle; slot++) {
    const hand: QuestTemplate[] = [];
    const usedGroups = new Set<string>();
    for (let k = 0; k < safeHandSize && remaining.length > 0; k++) {
      let pickIdx = remaining.findIndex((q) => !usedGroups.has(q.group));
      if (pickIdx < 0) pickIdx = 0;
      const [chosen] = remaining.splice(pickIdx, 1);
      if (chosen) {
        hand.push(chosen);
        usedGroups.add(chosen.group);
      }
    }
    hands.push(hand);
  }

  return hands[slotInCycle] ?? pool.slice(0, safeHandSize);
}

function getStartOfIsoWeekLocal(now: Date): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = d.getDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getLocalDayIndex(now: Date): number {
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000);
}

function getIsoWeekIndex(now: Date): number {
  const monLocal = new Date(getStartOfIsoWeekLocal(now));
  const monUtc = Date.UTC(monLocal.getFullYear(), monLocal.getMonth(), monLocal.getDate());
  return Math.floor(monUtc / (7 * 86_400_000));
}

function getMaxCountByKey(keys: string[]): number {
  const counts = new Map<string, number>();
  let best = 0;
  for (const key of keys) {
    if (!key) continue;
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    if (next > best) best = next;
  }
  return best;
}

export function computeActiveQuests(params: {
  verifiedPlayLog: VerifiedPlayEntry[];
  dailyActivity: Record<string, { seconds: number; plays: number }>;
  dailyGoalMinutes: number;
  dailyRecords?: Record<string, DailyGameRecord>;
  savedQuotes?: SavedLyricQuote[];
  claimedQuestIds?: Record<string, { xp: number; claimedAt: number }>;
  dailyGrailRolls?: Record<string, DailyGrailRollRecord>;
  claimedBingoLines?: Record<string, { xp: number; claimedAt: number; label: string }>;
  progressionResetAt?: number | null;
  now?: Date;
}): VaultQuest[] {
  const {
    verifiedPlayLog,
    dailyActivity,
    dailyGoalMinutes,
    dailyRecords = {},
    savedQuotes = [],
    claimedQuestIds = {},
    dailyGrailRolls = {},
    claimedBingoLines = {},
    progressionResetAt = null,
    now = new Date(),
  } = params;

  const resetCutoff = typeof progressionResetAt === 'number' && Number.isFinite(progressionResetAt)
    ? progressionResetAt
    : 0;

  const todayKey = getLocalDateKey(now);
  const weekKey = getIsoWeekKey(now);
  const weekStartMs = getStartOfIsoWeekLocal(now);

  // Filter logs cleanly against any progression reset timestamp
  const validPlayLog = resetCutoff > 0
    ? verifiedPlayLog.filter((e) => e.playedAt >= resetCutoff)
    : verifiedPlayLog;
  const validQuotes = resetCutoff > 0
    ? savedQuotes.filter((q) => q.createdAt >= resetCutoff)
    : savedQuotes;
  const validDailyRecords = Object.values(dailyRecords).filter(
    (r) => resetCutoff <= 0 || r.completedAt >= resetCutoff
  );

  // ── Today's rich metrics ──
  const todayAct = dailyActivity[todayKey] ?? { seconds: 0, plays: 0 };
  const todayMinutes = Math.floor((todayAct.seconds || 0) / 60);
  const todayPlaysLog = validPlayLog.filter((e) => getLocalDateKey(e.playedAt) === todayKey);
  const todayPlaysCount = Math.max(todayAct.plays || 0, todayPlaysLog.length);
  const todayEras = new Set(
    todayPlaysLog.map((e) => e.eraCode).filter((c): c is string => Boolean(c && c !== 'UNTAGGED'))
  ).size;
  const todayUnreleasedPlays = todayPlaysLog.filter(
    (e) => e.status === 'leaked' || e.status === 'unsurfaced' || e.status === 'session'
  ).length;
  const todayReleasedPlays = todayPlaysLog.filter((e) => e.status === 'released').length;
  const todayUniqueTracks = new Set(todayPlaysLog.map((e) => e.trackId)).size;
  const todayProducers = new Set(
    todayPlaysLog.flatMap((e) => e.producers ?? []).filter(Boolean)
  ).size;
  const todayLongTracks = todayPlaysLog.filter((e) => (e.durationSec || 0) >= 210).length;
  const todayShortTracks = todayPlaysLog.filter(
    (e) => (e.durationSec || 0) > 0 && (e.durationSec || 0) <= 165
  ).length;
  const todayRepeatBest = getMaxCountByKey(todayPlaysLog.map((e) => e.trackId));
  const todayEraDepth = getMaxCountByKey(
    todayPlaysLog
      .map((e) => e.eraCode)
      .filter((c): c is string => Boolean(c && c !== 'UNTAGGED'))
  );
  const todayProducerDepth = getMaxCountByKey(
    todayPlaysLog.flatMap((e) => e.producers ?? []).filter(Boolean)
  );
  const todayAfterHoursPlays = todayPlaysLog.filter((e) => {
    const hr = new Date(e.playedAt).getHours();
    return hr >= 21 || hr < 5;
  }).length;
  const todayDaytimePlays = todayPlaysLog.filter((e) => {
    const hr = new Date(e.playedAt).getHours();
    return hr >= 6 && hr < 18;
  }).length;
  const todayMorningPlays = todayPlaysLog.filter((e) => {
    const hr = new Date(e.playedAt).getHours();
    return hr >= 5 && hr < 12;
  }).length;
  const todayEveningPlays = todayPlaysLog.filter((e) => {
    const hr = new Date(e.playedAt).getHours();
    return hr >= 18 && hr < 23;
  }).length;
  const todayDistinctHours = new Set(
    todayPlaysLog.map((e) => new Date(e.playedAt).getHours())
  ).size;
  const todayEraCount = (code: string) =>
    todayPlaysLog.filter((e) => (e.eraCode ?? '').toUpperCase() === code).length;
  const EARLY_ERA_CODES = new Set(['WIL', 'JUTE', 'AFF', 'HIH 999', 'JW 999', 'BDM', 'ND </3']);
  const todayEarlyEraPlays = todayPlaysLog.filter((e) =>
    EARLY_ERA_CODES.has((e.eraCode ?? '').toUpperCase())
  ).length;
  const todayNickMiraPlays = todayPlaysLog.filter((e) =>
    (e.producers ?? []).some((p) => p.toLowerCase().includes('nick mira'))
  ).length;

  const todayVaultlePlayed = validDailyRecords.filter((r) => r.dateKey === todayKey).length;
  const todayVaultleWon = validDailyRecords.filter((r) => r.dateKey === todayKey && r.won).length;
  const todayQuotes = validQuotes.filter((q) => getLocalDateKey(q.createdAt) === todayKey).length;
  const todayGrailEntry = dailyGrailRolls[todayKey];
  const todayGrailValid =
    todayGrailEntry && (resetCutoff <= 0 || todayGrailEntry.rolledAt >= resetCutoff)
      ? todayGrailEntry
      : null;
  const todayGrailRolled = todayGrailValid ? 1 : 0;
  const todayGrailCompleted = todayGrailValid?.completedAt ? 1 : 0;

  // ── This week's rich metrics (ISO week Mon..Sun) ──
  const weekPlaysLog = validPlayLog.filter((e) => e.playedAt >= weekStartMs);
  let weekSeconds = 0;
  let weekActiveDays = 0;
  let weekWeekdayActiveDays = 0;
  let weekPlaysFromDaily = 0;
  let weekHighPlayDays = 0;
  let weekBestDayMinutes = 0;
  let weekWeekendPlays = 0;
  const cursor = new Date(weekStartMs);
  for (let i = 0; i < 7; i++) {
    const k = getLocalDateKey(cursor);
    const rec = dailyActivity[k];
    const dayOfWeek = cursor.getDay();
    if (rec) {
      const sec = rec.seconds || 0;
      const pls = rec.plays || 0;
      weekSeconds += sec;
      weekPlaysFromDaily += pls;
      const dayMin = Math.floor(sec / 60);
      if (dayMin > weekBestDayMinutes) weekBestDayMinutes = dayMin;
      if (sec >= 60 || pls >= 1) {
        weekActiveDays += 1;
        if (dayOfWeek >= 1 && dayOfWeek <= 5) weekWeekdayActiveDays += 1;
      }
      if (pls >= 6) weekHighPlayDays += 1;
      if (dayOfWeek === 0 || dayOfWeek === 6) weekWeekendPlays += pls;
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  const weekMinutes = Math.floor(weekSeconds / 60);
  const weekPlays = Math.max(weekPlaysFromDaily, weekPlaysLog.length);
  const weekEras = new Set(
    weekPlaysLog.map((e) => e.eraCode).filter((c): c is string => Boolean(c && c !== 'UNTAGGED'))
  ).size;
  const weekUniqueTracks = new Set(weekPlaysLog.map((e) => e.trackId)).size;
  const weekProducers = new Set(
    weekPlaysLog.flatMap((e) => e.producers ?? []).filter(Boolean)
  ).size;
  const weekUnreleasedPlays = weekPlaysLog.filter(
    (e) => e.status === 'leaked' || e.status === 'unsurfaced' || e.status === 'session'
  ).length;
  const weekReleasedPlays = weekPlaysLog.filter((e) => e.status === 'released').length;
  const weekLongTracks = weekPlaysLog.filter((e) => (e.durationSec || 0) >= 210).length;
  const weekShortTracks = weekPlaysLog.filter(
    (e) => (e.durationSec || 0) > 0 && (e.durationSec || 0) <= 165
  ).length;
  const weekDistinctHours = new Set(
    weekPlaysLog.map((e) => new Date(e.playedAt).getHours())
  ).size;
  const weekEraCount = (code: string) =>
    weekPlaysLog.filter((e) => (e.eraCode ?? '').toUpperCase() === code).length;
  const weekAfterHoursPlays = weekPlaysLog.filter((e) => {
    const hr = new Date(e.playedAt).getHours();
    return hr >= 21 || hr < 5;
  }).length;
  const weekEraDepth = getMaxCountByKey(
    weekPlaysLog
      .map((e) => e.eraCode)
      .filter((c): c is string => Boolean(c && c !== 'UNTAGGED'))
  );
  const weekRepeatBest = getMaxCountByKey(weekPlaysLog.map((e) => e.trackId));
  const weekProducerDepth = getMaxCountByKey(
    weekPlaysLog.flatMap((e) => e.producers ?? []).filter(Boolean)
  );
  const weekVaultlePlayed = validDailyRecords.filter((r) => r.completedAt >= weekStartMs).length;
  const weekVaultleWins = validDailyRecords.filter(
    (r) => r.completedAt >= weekStartMs && r.won
  ).length;
  const weekQuotes = validQuotes.filter((q) => q.createdAt >= weekStartMs).length;
  const weekGrailsCompleted = Object.values(dailyGrailRolls).filter(
    (g) => g.completedAt && g.completedAt >= weekStartMs && (resetCutoff <= 0 || g.completedAt >= resetCutoff)
  ).length;
  const weekBingoClaimed = Object.values(claimedBingoLines).filter(
    (b) => b.claimedAt >= weekStartMs && (resetCutoff <= 0 || b.claimedAt >= resetCutoff)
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
  const doubleGoalMin = Math.min(120, Math.max(30, Math.round(goalTargetMin * 1.5)));

  // ── 72 DISTINCT DAILY QUESTS (24 straight days with ZERO repeats) ──
  const dailyPool: QuestTemplate[] = [
    // Group: plays
    {
      group: 'plays',
      title: 'Daily Rotation',
      description: 'Complete 5 anti-cheat verified track plays today.',
      progress: todayPlaysCount,
      target: 5,
      progressLabel: `${Math.min(todayPlaysCount, 5)} / 5 plays`,
      xpReward: 75,
    },
    {
      group: 'plays',
      title: 'Warm-Up Spin',
      description: 'Log 3 verified listens in your Vault today.',
      progress: todayPlaysCount,
      target: 3,
      progressLabel: `${Math.min(todayPlaysCount, 3)} / 3 plays`,
      xpReward: 60,
    },
    {
      group: 'plays',
      title: 'Double-Digit Session',
      description: 'Finish 10 verified tracks before midnight.',
      progress: todayPlaysCount,
      target: 10,
      progressLabel: `${Math.min(todayPlaysCount, 10)} / 10 plays`,
      xpReward: 115,
    },
    {
      group: 'plays',
      title: 'Studio Marathon',
      description: 'Push through 15 verified track plays in a single day.',
      progress: todayPlaysCount,
      target: 15,
      progressLabel: `${Math.min(todayPlaysCount, 15)} / 15 plays`,
      xpReward: 150,
    },
    // Group: minutes
    {
      group: 'minutes',
      title: 'Daily Listening Goal',
      description: `Log at least ${goalTargetMin} minutes of genuine Vault playback today.`,
      progress: todayMinutes,
      target: goalTargetMin,
      progressLabel: `${Math.min(todayMinutes, goalTargetMin)} / ${goalTargetMin} min`,
      xpReward: 100,
    },
    {
      group: 'minutes',
      title: 'Quick 15-Minute Check-In',
      description: 'Spend 15 uninterrupted minutes listening in your Vault today.',
      progress: todayMinutes,
      target: 15,
      progressLabel: `${Math.min(todayMinutes, 15)} / 15 min`,
      xpReward: 70,
    },
    {
      group: 'minutes',
      title: 'Hour of 999',
      description: 'Log a full 60 minutes of verified audio playback today.',
      progress: todayMinutes,
      target: 60,
      progressLabel: `${Math.min(todayMinutes, 60)} / 60 min`,
      xpReward: 135,
    },
    {
      group: 'minutes',
      title: 'Overtime Session',
      description: `Go beyond your target and reach ${doubleGoalMin} listening minutes today.`,
      progress: todayMinutes,
      target: doubleGoalMin,
      progressLabel: `${Math.min(todayMinutes, doubleGoalMin)} / ${doubleGoalMin} min`,
      xpReward: 145,
    },
    // Group: eras
    {
      group: 'eras',
      title: 'Era Hopper',
      description: 'Listen to tracks from 3 different Juice WRLD eras today.',
      progress: todayEras,
      target: 3,
      progressLabel: `${Math.min(todayEras, 3)} / 3 eras`,
      xpReward: 90,
    },
    {
      group: 'eras',
      title: 'Two-Chapter Contrast',
      description: 'Compare 2 distinct eras during today’s listening session.',
      progress: todayEras,
      target: 2,
      progressLabel: `${Math.min(todayEras, 2)} / 2 eras`,
      xpReward: 65,
    },
    {
      group: 'eras',
      title: 'Archive Time Traveler',
      description: 'Jump across 4 separate Juice WRLD eras in one day.',
      progress: todayEras,
      target: 4,
      progressLabel: `${Math.min(todayEras, 4)} / 4 eras`,
      xpReward: 120,
    },
    {
      group: 'eras',
      title: 'Five-Era Tour',
      description: 'Spin tracks spanning 5 different eras today.',
      progress: todayEras,
      target: 5,
      progressLabel: `${Math.min(todayEras, 5)} / 5 eras`,
      xpReward: 155,
    },
    // Group: unique
    {
      group: 'unique',
      title: 'Fresh Ears',
      description: 'Spin 6 distinct tracks from your local Vault today.',
      progress: todayUniqueTracks,
      target: 6,
      progressLabel: `${Math.min(todayUniqueTracks, 6)} / 6 tracks`,
      xpReward: 85,
    },
    {
      group: 'unique',
      title: 'Crate Digger',
      description: 'Listen to 9 unique songs without relying on repeats today.',
      progress: todayUniqueTracks,
      target: 9,
      progressLabel: `${Math.min(todayUniqueTracks, 9)} / 9 tracks`,
      xpReward: 115,
    },
    {
      group: 'unique',
      title: 'Mixtape Length',
      description: 'Explore 12 different tracks across your library today.',
      progress: todayUniqueTracks,
      target: 12,
      progressLabel: `${Math.min(todayUniqueTracks, 12)} / 12 tracks`,
      xpReward: 140,
    },
    {
      group: 'unique',
      title: 'Four-Track Sampler',
      description: 'Play 4 unique songs from your local archive today.',
      progress: todayUniqueTracks,
      target: 4,
      progressLabel: `${Math.min(todayUniqueTracks, 4)} / 4 tracks`,
      xpReward: 65,
    },
    // Group: unreleased
    {
      group: 'unreleased',
      title: 'Deep Cuts Run',
      description: 'Log 3 verified plays on leaked, unsurfaced, or studio session tracks today.',
      progress: todayUnreleasedPlays,
      target: 3,
      progressLabel: `${Math.min(todayUnreleasedPlays, 3)} / 3 cuts`,
      xpReward: 95,
    },
    {
      group: 'unreleased',
      title: 'Vault Excavation',
      description: 'Complete 5 verified plays on unreleased or session recordings today.',
      progress: todayUnreleasedPlays,
      target: 5,
      progressLabel: `${Math.min(todayUnreleasedPlays, 5)} / 5 cuts`,
      xpReward: 125,
    },
    {
      group: 'unreleased',
      title: 'Hidden Tape Check',
      description: 'Spin at least 2 leaked or studio session files today.',
      progress: todayUnreleasedPlays,
      target: 2,
      progressLabel: `${Math.min(todayUnreleasedPlays, 2)} / 2 cuts`,
      xpReward: 75,
    },
    // Group: released
    {
      group: 'released',
      title: 'Official Discography Spin',
      description: 'Listen to 2 officially released tracks today.',
      progress: todayReleasedPlays,
      target: 2,
      progressLabel: `${Math.min(todayReleasedPlays, 2)} / 2 tracks`,
      xpReward: 75,
    },
    {
      group: 'released',
      title: 'Classic Album Run',
      description: 'Log 4 verified plays on officially released tracks today.',
      progress: todayReleasedPlays,
      target: 4,
      progressLabel: `${Math.min(todayReleasedPlays, 4)} / 4 tracks`,
      xpReward: 105,
    },
    // Group: producers
    {
      group: 'producers',
      title: 'Beatmaker Tour',
      description: 'Listen to tracks credited to 2 different producers today.',
      progress: todayProducers,
      target: 2,
      progressLabel: `${Math.min(todayProducers, 2)} / 2 producers`,
      xpReward: 80,
    },
    {
      group: 'producers',
      title: 'Producer Showcase',
      description: 'Explore beats from 3 distinct producers in your Vault today.',
      progress: todayProducers,
      target: 3,
      progressLabel: `${Math.min(todayProducers, 3)} / 3 producers`,
      xpReward: 105,
    },
    {
      group: 'producers',
      title: 'Producer Focus',
      description: 'Log 3 plays produced by the same beatmaker today.',
      progress: todayProducerDepth,
      target: 3,
      progressLabel: `${Math.min(todayProducerDepth, 3)} / 3 plays`,
      xpReward: 95,
    },
    // Group: vaultle
    {
      group: 'vaultle',
      title: 'Vaultle Daily Challenge',
      description: 'Complete a daily round in any 999 Vaultle game mode.',
      progress: todayVaultlePlayed,
      target: 1,
      progressLabel: `${Math.min(todayVaultlePlayed, 1)} / 1 round`,
      xpReward: 85,
    },
    {
      group: 'vaultle',
      title: 'Vaultle Sharp Ear',
      description: 'Win at least 1 daily 999 Vaultle challenge today.',
      progress: todayVaultleWon,
      target: 1,
      progressLabel: `${Math.min(todayVaultleWon, 1)} / 1 win`,
      xpReward: 110,
    },
    {
      group: 'vaultle',
      title: 'Double Daily Trivia',
      description: 'Play 2 different daily 999 Vaultle modes today.',
      progress: todayVaultlePlayed,
      target: 2,
      progressLabel: `${Math.min(todayVaultlePlayed, 2)} / 2 modes`,
      xpReward: 120,
    },
    {
      group: 'vaultle',
      title: 'Vaultle Sweep',
      description: 'Win 2 daily 999 Vaultle challenges today.',
      progress: todayVaultleWon,
      target: 2,
      progressLabel: `${Math.min(todayVaultleWon, 2)} / 2 wins`,
      xpReward: 150,
    },
    // Group: quotes
    {
      group: 'quotes',
      title: 'Quote Collector',
      description: 'Save a favorite verse as a Lyric Quote Card today.',
      progress: todayQuotes,
      target: 1,
      progressLabel: `${Math.min(todayQuotes, 1)} / 1 quote`,
      xpReward: 75,
    },
    {
      group: 'quotes',
      title: 'Verse Archivist',
      description: 'Save 2 memorable Lyric Quote Cards from karaoke or Bar Finder today.',
      progress: todayQuotes,
      target: 2,
      progressLabel: `${Math.min(todayQuotes, 2)} / 2 quotes`,
      xpReward: 110,
    },
    // Group: grail
    {
      group: 'grail',
      title: 'Daily Grail Scout',
      description: 'Roll today’s unheard Daily Grail track from Home or Vault Bingo.',
      progress: todayGrailRolled,
      target: 1,
      progressLabel: `${Math.min(todayGrailRolled, 1)} / 1 roll`,
      xpReward: 70,
    },
    {
      group: 'grail',
      title: 'Grail Hunter',
      description: 'Roll and finish a verified listen of today’s Daily Grail track.',
      progress: todayGrailCompleted,
      target: 1,
      progressLabel: `${Math.min(todayGrailCompleted, 1)} / 1 grail`,
      xpReward: 130,
    },
    // Group: era-depth
    {
      group: 'era-depth',
      title: 'Era Immersion',
      description: 'Complete 4 verified plays within a single Juice WRLD era today.',
      progress: todayEraDepth,
      target: 4,
      progressLabel: `${Math.min(todayEraDepth, 4)} / 4 plays`,
      xpReward: 95,
    },
    {
      group: 'era-depth',
      title: 'Chapter Devotion',
      description: 'Stay locked into one era for 6 verified plays today.',
      progress: todayEraDepth,
      target: 6,
      progressLabel: `${Math.min(todayEraDepth, 6)} / 6 plays`,
      xpReward: 130,
    },
    {
      group: 'era-depth',
      title: 'Mini Era Trio',
      description: 'Play 3 songs from the same era during today’s session.',
      progress: todayEraDepth,
      target: 3,
      progressLabel: `${Math.min(todayEraDepth, 3)} / 3 plays`,
      xpReward: 80,
    },
    // Group: repeat
    {
      group: 'repeat',
      title: 'Run It Back',
      description: 'Spin the same favorite track 2 times today.',
      progress: todayRepeatBest,
      target: 2,
      progressLabel: `${Math.min(todayRepeatBest, 2)} / 2 spins`,
      xpReward: 70,
    },
    {
      group: 'repeat',
      title: 'Heavy Rotation Replay',
      description: 'Play one standout track 3 verified times today.',
      progress: todayRepeatBest,
      target: 3,
      progressLabel: `${Math.min(todayRepeatBest, 3)} / 3 spins`,
      xpReward: 100,
    },
    // Group: duration
    {
      group: 'duration',
      title: 'Long-Form Storytelling',
      description: 'Finish 2 full tracks longer than 3m 30s today.',
      progress: todayLongTracks,
      target: 2,
      progressLabel: `${Math.min(todayLongTracks, 2)} / 2 tracks`,
      xpReward: 85,
    },
    {
      group: 'duration',
      title: 'Extended Cuts Run',
      description: 'Complete 4 extended tracks (3m 30s or longer) today.',
      progress: todayLongTracks,
      target: 4,
      progressLabel: `${Math.min(todayLongTracks, 4)} / 4 tracks`,
      xpReward: 120,
    },
    {
      group: 'duration',
      title: 'Rapid-Fire Bangers',
      description: 'Complete 3 tight, punchy tracks under 2m 45s today.',
      progress: todayShortTracks,
      target: 3,
      progressLabel: `${Math.min(todayShortTracks, 3)} / 3 tracks`,
      xpReward: 85,
    },
    // Group: time-window
    {
      group: 'time-window',
      title: 'After-Hours Listening',
      description: 'Complete 3 verified plays between 9 PM and 5 AM.',
      progress: todayAfterHoursPlays,
      target: 3,
      progressLabel: `${Math.min(todayAfterHoursPlays, 3)} / 3 plays`,
      xpReward: 95,
    },
    {
      group: 'time-window',
      title: 'Daylight Session',
      description: 'Log 4 verified plays during daytime hours (6 AM – 6 PM).',
      progress: todayDaytimePlays,
      target: 4,
      progressLabel: `${Math.min(todayDaytimePlays, 4)} / 4 plays`,
      xpReward: 90,
    },
    // ── 30 ADDITIONAL DAILY QUESTS (TOTAL 72 = 24 STRAIGHT DAYS ZERO REPEATS) ──
    {
      group: 'plays',
      title: 'Opening Act',
      description: 'Kick off your session with 2 verified Vault plays today.',
      progress: todayPlaysCount,
      target: 2,
      progressLabel: `${Math.min(todayPlaysCount, 2)} / 2 plays`,
      xpReward: 50,
    },
    {
      group: 'plays',
      title: 'Eight-Track Run',
      description: 'Log 8 verified track listens before midnight.',
      progress: todayPlaysCount,
      target: 8,
      progressLabel: `${Math.min(todayPlaysCount, 8)} / 8 plays`,
      xpReward: 100,
    },
    {
      group: 'plays',
      title: 'Twenty-Track Odyssey',
      description: 'Power through 20 verified plays in a single day.',
      progress: todayPlaysCount,
      target: 20,
      progressLabel: `${Math.min(todayPlaysCount, 20)} / 20 plays`,
      xpReward: 180,
    },
    {
      group: 'minutes',
      title: 'Half-Hour Groove',
      description: 'Reach 30 minutes of verified audio listening today.',
      progress: todayMinutes,
      target: 30,
      progressLabel: `${Math.min(todayMinutes, 30)} / 30 min`,
      xpReward: 85,
    },
    {
      group: 'minutes',
      title: 'Forty-Five Minute Flow',
      description: 'Stay dialed in for 45 verified listening minutes today.',
      progress: todayMinutes,
      target: 45,
      progressLabel: `${Math.min(todayMinutes, 45)} / 45 min`,
      xpReward: 110,
    },
    {
      group: 'minutes',
      title: '90-Minute Studio Cut',
      description: 'Accumulate 90 minutes of uninterrupted Vault playback today.',
      progress: todayMinutes,
      target: 90,
      progressLabel: `${Math.min(todayMinutes, 90)} / 90 min`,
      xpReward: 165,
    },
    {
      group: 'eras',
      title: 'Six-Era Panorama',
      description: 'Explore tracks across 6 distinct Juice WRLD eras today.',
      progress: todayEras,
      target: 6,
      progressLabel: `${Math.min(todayEras, 6)} / 6 eras`,
      xpReward: 175,
    },
    {
      group: 'unique',
      title: 'Eight-Song Rotation',
      description: 'Spin 8 distinct songs from your Vault library today.',
      progress: todayUniqueTracks,
      target: 8,
      progressLabel: `${Math.min(todayUniqueTracks, 8)} / 8 tracks`,
      xpReward: 100,
    },
    {
      group: 'unique',
      title: 'Fifteen-Track Deep Dive',
      description: 'Play 15 unique tracks without repeats today.',
      progress: todayUniqueTracks,
      target: 15,
      progressLabel: `${Math.min(todayUniqueTracks, 15)} / 15 tracks`,
      xpReward: 165,
    },
    {
      group: 'unreleased',
      title: 'Leak Vault Patrol',
      description: 'Log 4 verified plays on leaked or studio session files today.',
      progress: todayUnreleasedPlays,
      target: 4,
      progressLabel: `${Math.min(todayUnreleasedPlays, 4)} / 4 cuts`,
      xpReward: 110,
    },
    {
      group: 'unreleased',
      title: 'Unreleased Overload',
      description: 'Complete 8 verified plays on unreleased Vault cuts today.',
      progress: todayUnreleasedPlays,
      target: 8,
      progressLabel: `${Math.min(todayUnreleasedPlays, 8)} / 8 cuts`,
      xpReward: 160,
    },
    {
      group: 'released',
      title: 'Discography Trio',
      description: 'Play 3 officially released tracks from your Vault today.',
      progress: todayReleasedPlays,
      target: 3,
      progressLabel: `${Math.min(todayReleasedPlays, 3)} / 3 tracks`,
      xpReward: 90,
    },
    {
      group: 'released',
      title: 'Official Six-Pack',
      description: 'Finish 6 officially released classics in one day.',
      progress: todayReleasedPlays,
      target: 6,
      progressLabel: `${Math.min(todayReleasedPlays, 6)} / 6 tracks`,
      xpReward: 130,
    },
    {
      group: 'producers',
      title: 'Four-Producer Circuit',
      description: 'Spin tracks produced by 4 different beatmakers today.',
      progress: todayProducers,
      target: 4,
      progressLabel: `${Math.min(todayProducers, 4)} / 4 producers`,
      xpReward: 130,
    },
    {
      group: 'producers',
      title: 'Beatmaker Deep Study',
      description: 'Complete 5 verified plays from a single producer today.',
      progress: todayProducerDepth,
      target: 5,
      progressLabel: `${Math.min(todayProducerDepth, 5)} / 5 plays`,
      xpReward: 125,
    },
    {
      group: 'producers',
      title: 'Nick Mira Spotlight',
      description: 'Complete 2 verified plays produced by Nick Mira today.',
      progress: todayNickMiraPlays,
      target: 2,
      progressLabel: `${Math.min(todayNickMiraPlays, 2)} / 2 plays`,
      xpReward: 85,
    },
    {
      group: 'era-spotlight',
      title: 'GB&GR Throwback Spin',
      description: 'Listen to 2 verified tracks from the Goodbye & Good Riddance era today.',
      progress: todayEraCount('GB&GR'),
      target: 2,
      progressLabel: `${Math.min(todayEraCount('GB&GR'), 2)} / 2 tracks`,
      xpReward: 80,
    },
    {
      group: 'era-spotlight',
      title: 'Death Race Session',
      description: 'Complete 2 verified listens from the Death Race For Love era today.',
      progress: todayEraCount('DRFL'),
      target: 2,
      progressLabel: `${Math.min(todayEraCount('DRFL'), 2)} / 2 tracks`,
      xpReward: 80,
    },
    {
      group: 'era-spotlight',
      title: 'WRLD ON DRUGS Run',
      description: 'Play 2 tracks from the WRLD ON DRUGS (WOD) era today.',
      progress: todayEraCount('WOD'),
      target: 2,
      progressLabel: `${Math.min(todayEraCount('WOD'), 2)} / 2 tracks`,
      xpReward: 85,
    },
    {
      group: 'era-spotlight',
      title: 'Outsiders Night Shift',
      description: 'Spin 2 tracks from the Outsiders (OUT) studio era today.',
      progress: todayEraCount('OUT'),
      target: 2,
      progressLabel: `${Math.min(todayEraCount('OUT'), 2)} / 2 tracks`,
      xpReward: 85,
    },
    {
      group: 'era-spotlight',
      title: 'Early SoundCloud Roots',
      description: 'Spin 2 early-era tracks (WIL through ND </3) today.',
      progress: todayEarlyEraPlays,
      target: 2,
      progressLabel: `${Math.min(todayEarlyEraPlays, 2)} / 2 tracks`,
      xpReward: 95,
    },
    {
      group: 'era-spotlight',
      title: 'Posthumous Legends Tribute',
      description: 'Complete 2 verified plays from the Posthumous (POST) era today.',
      progress: todayEraCount('POST'),
      target: 2,
      progressLabel: `${Math.min(todayEraCount('POST'), 2)} / 2 tracks`,
      xpReward: 80,
    },
    {
      group: 'duration',
      title: 'Five-Track Sprint',
      description: 'Finish 5 tight tracks under 2m 45s today.',
      progress: todayShortTracks,
      target: 5,
      progressLabel: `${Math.min(todayShortTracks, 5)} / 5 tracks`,
      xpReward: 115,
    },
    {
      group: 'duration',
      title: 'Long-Cut Trio',
      description: 'Complete 3 full tracks 3m 30s or longer today.',
      progress: todayLongTracks,
      target: 3,
      progressLabel: `${Math.min(todayLongTracks, 3)} / 3 tracks`,
      xpReward: 100,
    },
    {
      group: 'time-window',
      title: 'Morning Warmup',
      description: 'Log 2 verified plays between 5 AM and 12 PM.',
      progress: todayMorningPlays,
      target: 2,
      progressLabel: `${Math.min(todayMorningPlays, 2)} / 2 plays`,
      xpReward: 80,
    },
    {
      group: 'time-window',
      title: 'Evening Unwind',
      description: 'Log 3 verified plays between 6 PM and 11 PM.',
      progress: todayEveningPlays,
      target: 3,
      progressLabel: `${Math.min(todayEveningPlays, 3)} / 3 plays`,
      xpReward: 85,
    },
    {
      group: 'time-window',
      title: 'Multi-Hour Presence',
      description: 'Listen to tracks across 3 different clock hours today.',
      progress: todayDistinctHours,
      target: 3,
      progressLabel: `${Math.min(todayDistinctHours, 3)} / 3 hours`,
      xpReward: 105,
    },
    {
      group: 'time-window',
      title: 'Late-Night Marathon',
      description: 'Log 5 verified plays during after-hours (9 PM – 5 AM).',
      progress: todayAfterHoursPlays,
      target: 5,
      progressLabel: `${Math.min(todayAfterHoursPlays, 5)} / 5 plays`,
      xpReward: 125,
    },
    {
      group: 'repeat',
      title: 'Obsessed Loop',
      description: 'Replay one standout track 4 verified times today.',
      progress: todayRepeatBest,
      target: 4,
      progressLabel: `${Math.min(todayRepeatBest, 4)} / 4 spins`,
      xpReward: 120,
    },
    {
      group: 'era-depth',
      title: 'Single-Era Eight',
      description: 'Complete 8 verified plays inside one Juice WRLD era today.',
      progress: todayEraDepth,
      target: 8,
      progressLabel: `${Math.min(todayEraDepth, 8)} / 8 plays`,
      xpReward: 155,
    },
  ];

  // ── 51 DISTINCT WEEKLY CHALLENGES (17 straight weeks with ZERO repeats) ──
  const weeklyPool: QuestTemplate[] = [
    // Group: week-plays
    {
      group: 'week-plays',
      title: 'Weekly Tape Grind',
      description: 'Complete 35 verified plays across the current week.',
      progress: weekPlays,
      target: 35,
      progressLabel: `${Math.min(weekPlays, 35)} / 35 plays`,
      xpReward: 260,
    },
    {
      group: 'week-plays',
      title: 'Heavy Weekly Rotation',
      description: 'Log 50 verified track plays before Sunday night.',
      progress: weekPlays,
      target: 50,
      progressLabel: `${Math.min(weekPlays, 50)} / 50 plays`,
      xpReward: 340,
    },
    {
      group: 'week-plays',
      title: 'Steady Spin Week',
      description: 'Reach 20 verified plays this ISO week.',
      progress: weekPlays,
      target: 20,
      progressLabel: `${Math.min(weekPlays, 20)} / 20 plays`,
      xpReward: 210,
    },
    // Group: week-days
    {
      group: 'week-days',
      title: 'Five-Day Consistency',
      description: 'Stay active in your Vault on at least 5 days this week.',
      progress: weekActiveDays,
      target: 5,
      progressLabel: `${Math.min(weekActiveDays, 5)} / 5 days`,
      xpReward: 300,
    },
    {
      group: 'week-days',
      title: 'Perfect 7-Day Week',
      description: 'Log genuine listening activity every single day this week.',
      progress: weekActiveDays,
      target: 7,
      progressLabel: `${Math.min(weekActiveDays, 7)} / 7 days`,
      xpReward: 420,
    },
    {
      group: 'week-days',
      title: 'Weekday Regular',
      description: 'Listen in your Vault on 4 weekdays (Monday–Friday).',
      progress: weekWeekdayActiveDays,
      target: 4,
      progressLabel: `${Math.min(weekWeekdayActiveDays, 4)} / 4 weekdays`,
      xpReward: 270,
    },
    // Group: week-minutes
    {
      group: 'week-minutes',
      title: 'Weekly Time Capsule',
      description: 'Log 180 minutes (3 hours) of verified listening this week.',
      progress: weekMinutes,
      target: 180,
      progressLabel: `${Math.min(weekMinutes, 180)} / 180 min`,
      xpReward: 280,
    },
    {
      group: 'week-minutes',
      title: 'Five-Hour Immersion',
      description: 'Accumulate 300 minutes (5 hours) of Vault playback this week.',
      progress: weekMinutes,
      target: 300,
      progressLabel: `${Math.min(weekMinutes, 300)} / 300 min`,
      xpReward: 380,
    },
    {
      group: 'week-minutes',
      title: 'Marathon Day Peak',
      description: 'Hit at least 75 minutes of listening on any single day this week.',
      progress: weekBestDayMinutes,
      target: 75,
      progressLabel: `${Math.min(weekBestDayMinutes, 75)} / 75 min`,
      xpReward: 290,
    },
    // Group: week-eras
    {
      group: 'week-eras',
      title: 'Timeline Explorer',
      description: 'Listen across 5 distinct Juice WRLD eras this week.',
      progress: weekEras,
      target: 5,
      progressLabel: `${Math.min(weekEras, 5)} / 5 eras`,
      xpReward: 250,
    },
    {
      group: 'week-eras',
      title: 'Full Archive Chronicle',
      description: 'Spin tracks from 7 different Juice WRLD eras this week.',
      progress: weekEras,
      target: 7,
      progressLabel: `${Math.min(weekEras, 7)} / 7 eras`,
      xpReward: 340,
    },
    {
      group: 'week-eras',
      title: 'Era Loyalist Week',
      description: 'Complete 15 verified plays inside a single favorite era this week.',
      progress: weekEraDepth,
      target: 15,
      progressLabel: `${Math.min(weekEraDepth, 15)} / 15 plays`,
      xpReward: 280,
    },
    // Group: week-unique
    {
      group: 'week-unique',
      title: 'Catalog Diversity',
      description: 'Play 25 unique tracks from your library this week.',
      progress: weekUniqueTracks,
      target: 25,
      progressLabel: `${Math.min(weekUniqueTracks, 25)} / 25 tracks`,
      xpReward: 270,
    },
    {
      group: 'week-unique',
      title: 'Deep Library Sweep',
      description: 'Explore 45 distinct songs across your Vault this week.',
      progress: weekUniqueTracks,
      target: 45,
      progressLabel: `${Math.min(weekUniqueTracks, 45)} / 45 tracks`,
      xpReward: 360,
    },
    {
      group: 'week-unique',
      title: 'Weekly Anthem Repeat',
      description: 'Replay one signature track at least 5 verified times this week.',
      progress: weekRepeatBest,
      target: 5,
      progressLabel: `${Math.min(weekRepeatBest, 5)} / 5 spins`,
      xpReward: 240,
    },
    // Group: week-vaultle
    {
      group: 'week-vaultle',
      title: 'Vaultle Weekly Trio',
      description: 'Win 3 daily 999 Vaultle challenges this week.',
      progress: weekVaultleWins,
      target: 3,
      progressLabel: `${Math.min(weekVaultleWins, 3)} / 3 wins`,
      xpReward: 320,
    },
    {
      group: 'week-vaultle',
      title: 'Vaultle Weekly Veteran',
      description: 'Complete 5 daily 999 Vaultle rounds this week.',
      progress: weekVaultlePlayed,
      target: 5,
      progressLabel: `${Math.min(weekVaultlePlayed, 5)} / 5 rounds`,
      xpReward: 290,
    },
    {
      group: 'week-vaultle',
      title: 'Vaultle Dominator',
      description: 'Score 5 daily 999 Vaultle wins in a single week.',
      progress: weekVaultleWins,
      target: 5,
      progressLabel: `${Math.min(weekVaultleWins, 5)} / 5 wins`,
      xpReward: 410,
    },
    // Group: week-goals
    {
      group: 'week-goals',
      title: 'Goal Discipline',
      description: 'Hit your daily listening target on 4 days this week.',
      progress: weekGoalDaysMet,
      target: 4,
      progressLabel: `${Math.min(weekGoalDaysMet, 4)} / 4 days`,
      xpReward: 310,
    },
    {
      group: 'week-goals',
      title: 'Unbroken Target Week',
      description: 'Reach your daily listening goal on 6 days this week.',
      progress: weekGoalDaysMet,
      target: 6,
      progressLabel: `${Math.min(weekGoalDaysMet, 6)} / 6 days`,
      xpReward: 400,
    },
    {
      group: 'week-goals',
      title: 'High-Output Days',
      description: 'Finish at least 6 verified plays on 3 separate days this week.',
      progress: weekHighPlayDays,
      target: 3,
      progressLabel: `${Math.min(weekHighPlayDays, 3)} / 3 days`,
      xpReward: 280,
    },
    // Group: week-status
    {
      group: 'week-status',
      title: 'Unreleased Archeologist',
      description: 'Log 15 verified plays on leaked, unsurfaced, or studio session files this week.',
      progress: weekUnreleasedPlays,
      target: 15,
      progressLabel: `${Math.min(weekUnreleasedPlays, 15)} / 15 cuts`,
      xpReward: 300,
    },
    {
      group: 'week-status',
      title: 'Official Classics Week',
      description: 'Complete 12 verified plays on officially released tracks this week.',
      progress: weekReleasedPlays,
      target: 12,
      progressLabel: `${Math.min(weekReleasedPlays, 12)} / 12 tracks`,
      xpReward: 260,
    },
    {
      group: 'week-status',
      title: 'Extended Cuts Showcase',
      description: 'Finish 10 full tracks longer than 3m 30s this week.',
      progress: weekLongTracks,
      target: 10,
      progressLabel: `${Math.min(weekLongTracks, 10)} / 10 tracks`,
      xpReward: 270,
    },
    // Group: week-producers
    {
      group: 'week-producers',
      title: 'Producer Directory',
      description: 'Spin tracks credited to 6 different producers this week.',
      progress: weekProducers,
      target: 6,
      progressLabel: `${Math.min(weekProducers, 6)} / 6 producers`,
      xpReward: 260,
    },
    {
      group: 'week-producers',
      title: 'Beatmaker Loyalty',
      description: 'Log 8 verified plays from a single producer this week.',
      progress: weekProducerDepth,
      target: 8,
      progressLabel: `${Math.min(weekProducerDepth, 8)} / 8 plays`,
      xpReward: 275,
    },
    {
      group: 'week-producers',
      title: 'Midnight Syndicate',
      description: 'Log 12 verified plays during after-hours (9 PM – 5 AM) this week.',
      progress: weekAfterHoursPlays,
      target: 12,
      progressLabel: `${Math.min(weekAfterHoursPlays, 12)} / 12 plays`,
      xpReward: 290,
    },
    // Group: week-collect
    {
      group: 'week-collect',
      title: 'Weekly Grail Collector',
      description: 'Complete 2 Daily Grail Rolls this week.',
      progress: weekGrailsCompleted,
      target: 2,
      progressLabel: `${Math.min(weekGrailsCompleted, 2)} / 2 grails`,
      xpReward: 320,
    },
    {
      group: 'week-collect',
      title: 'Quote Anthology',
      description: 'Save 3 Lyric Quote Cards across the current week.',
      progress: weekQuotes,
      target: 3,
      progressLabel: `${Math.min(weekQuotes, 3)} / 3 quotes`,
      xpReward: 250,
    },
    {
      group: 'week-collect',
      title: 'Weekend & Bingo Hustle',
      description: 'Log 10 weekend plays or claim a Weekly Vault Bingo line.',
      progress: weekBingoClaimed > 0 ? 10 : weekWeekendPlays,
      target: 10,
      progressLabel:
        weekBingoClaimed > 0
          ? 'Bingo line claimed'
          : `${Math.min(weekWeekendPlays, 10)} / 10 weekend plays`,
      xpReward: 285,
    },
    // ── 21 ADDITIONAL WEEKLY CHALLENGES (TOTAL 51 = 17 STRAIGHT WEEKS ZERO REPEATS) ──
    {
      group: 'week-plays',
      title: 'Seventy-Five Spins',
      description: 'Complete 75 verified plays across the current ISO week.',
      progress: weekPlays,
      target: 75,
      progressLabel: `${Math.min(weekPlays, 75)} / 75 plays`,
      xpReward: 420,
    },
    {
      group: 'week-plays',
      title: 'Century Spin Week',
      description: 'Reach 100 verified plays before Sunday night.',
      progress: weekPlays,
      target: 100,
      progressLabel: `${Math.min(weekPlays, 100)} / 100 plays`,
      xpReward: 500,
    },
    {
      group: 'week-days',
      title: 'Three-Day Spark',
      description: 'Log genuine Vault listening on at least 3 separate days this week.',
      progress: weekActiveDays,
      target: 3,
      progressLabel: `${Math.min(weekActiveDays, 3)} / 3 days`,
      xpReward: 220,
    },
    {
      group: 'week-days',
      title: 'Six-Day Dedication',
      description: 'Stay active in your Vault on 6 of 7 days this week.',
      progress: weekActiveDays,
      target: 6,
      progressLabel: `${Math.min(weekActiveDays, 6)} / 6 days`,
      xpReward: 360,
    },
    {
      group: 'week-minutes',
      title: 'Two-Hour Session Week',
      description: 'Accumulate 120 minutes (2 hours) of verified audio this week.',
      progress: weekMinutes,
      target: 120,
      progressLabel: `${Math.min(weekMinutes, 120)} / 120 min`,
      xpReward: 230,
    },
    {
      group: 'week-minutes',
      title: 'Eight-Hour Vault Week',
      description: 'Log 480 minutes (8 hours) of verified listening this week.',
      progress: weekMinutes,
      target: 480,
      progressLabel: `${Math.min(weekMinutes, 480)} / 480 min`,
      xpReward: 470,
    },
    {
      group: 'week-minutes',
      title: 'Two-Hour Peak Day',
      description: 'Hit at least 120 minutes of listening on any single day this week.',
      progress: weekBestDayMinutes,
      target: 120,
      progressLabel: `${Math.min(weekBestDayMinutes, 120)} / 120 min`,
      xpReward: 370,
    },
    {
      group: 'week-eras',
      title: 'Nine-Era Archive Tour',
      description: 'Spin tracks spanning 9 distinct Juice WRLD eras this week.',
      progress: weekEras,
      target: 9,
      progressLabel: `${Math.min(weekEras, 9)} / 9 eras`,
      xpReward: 430,
    },
    {
      group: 'week-eras',
      title: 'Era Devotee Marathon',
      description: 'Complete 25 verified plays inside a single era this week.',
      progress: weekEraDepth,
      target: 25,
      progressLabel: `${Math.min(weekEraDepth, 25)} / 25 plays`,
      xpReward: 350,
    },
    {
      group: 'week-unique',
      title: 'Sixty-Track Expedition',
      description: 'Listen to 60 unique tracks from your local Vault this week.',
      progress: weekUniqueTracks,
      target: 60,
      progressLabel: `${Math.min(weekUniqueTracks, 60)} / 60 tracks`,
      xpReward: 430,
    },
    {
      group: 'week-unique',
      title: 'Weekly Replay Crown',
      description: 'Spin one standout song at least 8 verified times this week.',
      progress: weekRepeatBest,
      target: 8,
      progressLabel: `${Math.min(weekRepeatBest, 8)} / 8 spins`,
      xpReward: 310,
    },
    {
      group: 'week-status',
      title: 'Deep Leak Haul',
      description: 'Log 30 verified plays on leaked, unsurfaced, or session cuts this week.',
      progress: weekUnreleasedPlays,
      target: 30,
      progressLabel: `${Math.min(weekUnreleasedPlays, 30)} / 30 cuts`,
      xpReward: 390,
    },
    {
      group: 'week-status',
      title: 'Official Discography Marathon',
      description: 'Complete 25 verified plays on officially released songs this week.',
      progress: weekReleasedPlays,
      target: 25,
      progressLabel: `${Math.min(weekReleasedPlays, 25)} / 25 tracks`,
      xpReward: 340,
    },
    {
      group: 'week-status',
      title: 'Quick-Cut Blitz',
      description: 'Finish 15 punchy tracks under 2m 45s this week.',
      progress: weekShortTracks,
      target: 15,
      progressLabel: `${Math.min(weekShortTracks, 15)} / 15 tracks`,
      xpReward: 290,
    },
    {
      group: 'week-producers',
      title: 'Ten-Producer Network',
      description: 'Explore beats from 10 distinct producers this week.',
      progress: weekProducers,
      target: 10,
      progressLabel: `${Math.min(weekProducers, 10)} / 10 producers`,
      xpReward: 360,
    },
    {
      group: 'week-producers',
      title: 'Producer Superfan',
      description: 'Log 15 verified plays from a single beatmaker this week.',
      progress: weekProducerDepth,
      target: 15,
      progressLabel: `${Math.min(weekProducerDepth, 15)} / 15 plays`,
      xpReward: 340,
    },
    {
      group: 'week-era-focus',
      title: 'GB&GR Weekly Tribute',
      description: 'Complete 6 verified plays from the Goodbye & Good Riddance era this week.',
      progress: weekEraCount('GB&GR'),
      target: 6,
      progressLabel: `${Math.min(weekEraCount('GB&GR'), 6)} / 6 tracks`,
      xpReward: 250,
    },
    {
      group: 'week-era-focus',
      title: 'Death Race Weekly Drive',
      description: 'Complete 6 verified plays from the Death Race For Love era this week.',
      progress: weekEraCount('DRFL'),
      target: 6,
      progressLabel: `${Math.min(weekEraCount('DRFL'), 6)} / 6 tracks`,
      xpReward: 250,
    },
    {
      group: 'week-era-focus',
      title: 'Outsiders Archive Run',
      description: 'Complete 6 verified plays from the Outsiders (OUT) era this week.',
      progress: weekEraCount('OUT'),
      target: 6,
      progressLabel: `${Math.min(weekEraCount('OUT'), 6)} / 6 tracks`,
      xpReward: 265,
    },
    {
      group: 'week-time',
      title: 'Clock-Span Listener',
      description: 'Log verified listening across 8 different clock hours this week.',
      progress: weekDistinctHours,
      target: 8,
      progressLabel: `${Math.min(weekDistinctHours, 8)} / 8 hours`,
      xpReward: 310,
    },
    {
      group: 'week-collect',
      title: 'Bingo Multi-Line Pusher',
      description: 'Claim 2 Weekly Vault Bingo lines or finish 3 Daily Grail Rolls this week.',
      progress: Math.max(weekBingoClaimed, Math.floor((weekGrailsCompleted * 2) / 3)),
      target: 2,
      progressLabel:
        weekBingoClaimed >= 2
          ? '2 / 2 Bingo lines'
          : weekGrailsCompleted >= 3
            ? '3 / 3 Daily Grails'
            : `${weekBingoClaimed}/2 lines · ${weekGrailsCompleted}/3 grails`,
      xpReward: 360,
    },
  ];

  const dayIndex = getLocalDayIndex(now);
  const weekIndex = getIsoWeekIndex(now);

  const pickedDaily = pickNonRepeatingCycleQuests(dailyPool, 3, dayIndex, 'daily').map((q, idx) => {
    const slug = q.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const id = `daily:${todayKey}:${slug}:${idx}`;
    const clamped = Math.min(q.progress, q.target);
    return {
      id,
      cadence: 'daily' as const,
      periodKey: todayKey,
      title: q.title,
      description: q.description,
      progress: clamped,
      target: q.target,
      progressLabel: q.progressLabel,
      xpReward: q.xpReward,
      completed: q.progress >= q.target,
      claimed: Boolean(claimedQuestIds[id]),
    };
  });

  const pickedWeekly = pickNonRepeatingCycleQuests(weeklyPool, 3, weekIndex, 'weekly').map((q, idx) => {
    const slug = q.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const id = `weekly:${weekKey}:${slug}:${idx}`;
    const clamped = Math.min(q.progress, q.target);
    return {
      id,
      cadence: 'weekly' as const,
      periodKey: weekKey,
      title: q.title,
      description: q.description,
      progress: clamped,
      target: q.target,
      progressLabel: q.progressLabel,
      xpReward: q.xpReward,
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

// ── QUARTERLY SEASONAL COLLECTOR RANK ────────────────────────────────────────

export interface SeasonalRankInfo {
  seasonId: string;
  seasonLabel: string;
  seasonXp: number;
  seasonPlays: number;
  seasonHours: number;
  tierTitle: string;
  tierAccent: string;
  nextTierTitle: string | null;
  nextTierXp: number | null;
  progressPct: number;
  daysRemaining: number;
}

const SEASONAL_TIERS = [
  { minXp: 0, title: 'Bronze Listener', accent: '#cd7f32' },
  { minXp: 400, title: 'Silver Regular', accent: '#cbd5e1' },
  { minXp: 1200, title: 'Gold Curator', accent: '#facc15' },
  { minXp: 2800, title: 'Emerald Archivist', accent: '#34d399' },
  { minXp: 5500, title: 'Diamond Specialist', accent: '#38bdf8' },
  { minXp: 10000, title: 'Abyss Apex', accent: '#f43f5e' },
  { minXp: 18000, title: '999 Mythic Champion', accent: '#e879f9' },
];

export function computeSeasonalRankInfo(
  dailyActivity: Record<string, { seconds: number; plays: number }>,
  now = new Date()
): SeasonalRankInfo {
  const year = now.getFullYear();
  const month = now.getMonth(); // 0..11
  const quarter = Math.floor(month / 3) + 1;
  const seasonNames = ['Winter', 'Spring', 'Summer', 'Autumn'] as const;
  const seasonLabel = `${seasonNames[quarter - 1]} ${year} · S${quarter}`;
  const seasonId = `${year}-Q${quarter}`;

  const startMonth = (quarter - 1) * 3;
  const startDate = new Date(year, startMonth, 1);
  const endDate = new Date(year, startMonth + 3, 0); // last day of quarter
  const startMs = startDate.getTime();
  const endMs = new Date(year, startMonth + 3, 1).getTime();

  let seasonSec = 0;
  let seasonPlays = 0;
  for (const [dateKey, rec] of Object.entries(dailyActivity)) {
    const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
    const dt = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime();
    if (dt >= startMs && dt < endMs) {
      seasonSec += rec?.seconds ?? 0;
      seasonPlays += rec?.plays ?? 0;
    }
  }

  const seasonXp = Math.floor(seasonSec / 60) * 4 + seasonPlays * 18;
  let tierIdx = 0;
  for (let i = 0; i < SEASONAL_TIERS.length; i++) {
    if (seasonXp >= SEASONAL_TIERS[i]!.minXp) tierIdx = i;
  }
  const tier = SEASONAL_TIERS[tierIdx]!;
  const nextTier = SEASONAL_TIERS[tierIdx + 1] ?? null;
  const progressPct = nextTier
    ? Math.min(
        100,
        Math.round(((seasonXp - tier.minXp) / Math.max(1, nextTier.minXp - tier.minXp)) * 100)
      )
    : 100;

  const daysRemaining = Math.max(
    1,
    Math.ceil((endDate.getTime() - new Date(year, month, now.getDate()).getTime()) / 86400000) + 1
  );

  return {
    seasonId,
    seasonLabel,
    seasonXp,
    seasonPlays,
    seasonHours: Math.round((seasonSec / 3600) * 10) / 10,
    tierTitle: tier.title,
    tierAccent: tier.accent,
    nextTierTitle: nextTier?.title ?? null,
    nextTierXp: nextTier?.minXp ?? null,
    progressPct,
    daysRemaining,
  };
}

// ── 12-ERA MASTERY SYSTEM (LEVELS 1..100 PER ERA) ────────────────────────────

export const ERA_MASTERY_MAX_LEVEL = 100;

export interface EraMasteryInfo {
  eraCode: string;
  eraName: string;
  shortName: string;
  accent: string;
  dateSpan: string;
  eraXp: number;
  level: number;
  nextLevelXp: number;
  currentLevelFloorXp: number;
  progressPct: number;
  emblemTitle: string;
  emblemColor: string;
  listeningSeconds: number;
  listeningHours: number;
  ownedTracks: number;
  uniquePlayedTracks: number;
  coveragePct: number;
  favoritesInEra: number;
}

export const ERA_MASTERY_EMBLEMS = [
  { minLevel: 1, title: 'Era Initiate', color: '#94a3b8' },
  { minLevel: 5, title: 'Era Listener', color: '#60a5fa' },
  { minLevel: 12, title: 'Era Archivist', color: '#34d399' },
  { minLevel: 25, title: 'Era Virtuoso', color: '#facc15' },
  { minLevel: 40, title: 'Era Specialist', color: '#a78bfa' },
  { minLevel: 50, title: '999 Era Sovereign', color: '#f43f5e' },
  { minLevel: 65, title: 'Era Grandmaster', color: '#fb923c' },
  { minLevel: 85, title: 'Era Mythic', color: '#e879f9' },
  { minLevel: 100, title: '999 Era Eternal', color: '#fde047' },
] as const;

export function xpRequiredForEraMasteryLevel(level: number): number {
  const clamped = Math.max(1, Math.min(ERA_MASTERY_MAX_LEVEL, Math.floor(level)));
  if (clamped <= 1) return 0;
  const n = clamped - 1;
  return 80 * n + 18 * n * n;
}

export function computeEraMasteryList(params: {
  tracks: AudioTrack[];
  eraSeconds: Record<string, number>;
  trackPlays: Record<string, number>;
  topGrailIds?: string[];
  masteryXpMult?: number;
}): EraMasteryInfo[] {
  const { tracks, eraSeconds, trackPlays, topGrailIds = [], masteryXpMult = 1 } = params;
  const grailSet = new Set(topGrailIds);
  const mult = Math.max(1, masteryXpMult);

  const byEra = new Map<
    string,
    {
      owned: number;
      playedUnique: number;
      favorites: number;
      rated: number;
      syncedLrc: number;
      grails: number;
      playsSum: number;
    }
  >();

  for (const t of tracks) {
    const code = t.eraCode;
    if (!code || code === 'UNTAGGED') continue;
    let bucket = byEra.get(code);
    if (!bucket) {
      bucket = { owned: 0, playedUnique: 0, favorites: 0, rated: 0, syncedLrc: 0, grails: 0, playsSum: 0 };
      byEra.set(code, bucket);
    }
    bucket.owned += 1;
    const p = trackPlays[t.id] ?? 0;
    if (p > 0) {
      bucket.playedUnique += 1;
      bucket.playsSum += p;
    }
    if (t.isFavorite) bucket.favorites += 1;
    if (typeof t.rating === 'number' && t.rating >= 4) bucket.rated += 1;
    if (t.hasSyncedLyrics) bucket.syncedLrc += 1;
    if (grailSet.has(t.id)) bucket.grails += 1;
  }

  return ERA_STATIONS.filter((e) => Boolean(e.eraCode)).map((era) => {
    const code = era.eraCode!;
    const bucket = byEra.get(code) ?? {
      owned: 0,
      playedUnique: 0,
      favorites: 0,
      rated: 0,
      syncedLrc: 0,
      grails: 0,
      playsSum: 0,
    };
    const listeningSeconds = Math.max(0, eraSeconds[code] ?? 0);
    const listeningMinutes = Math.floor(listeningSeconds / 60);

    const baseEraXp =
      listeningMinutes * 6 +
      bucket.playsSum * 14 +
      bucket.playedUnique * 20 +
      bucket.favorites * 10 +
      bucket.rated * 8 +
      bucket.syncedLrc * 5 +
      bucket.grails * 50;
    const eraXp = Math.round(baseEraXp * mult);

    let lo = 1;
    let hi = ERA_MASTERY_MAX_LEVEL;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (xpRequiredForEraMasteryLevel(mid) <= eraXp) lo = mid;
      else hi = mid - 1;
    }
    const level = lo;
    const currentLevelFloorXp = xpRequiredForEraMasteryLevel(level);
    const nextLevelXp =
      level >= ERA_MASTERY_MAX_LEVEL ? currentLevelFloorXp : xpRequiredForEraMasteryLevel(level + 1);
    const span = Math.max(1, nextLevelXp - currentLevelFloorXp);
    const progressPct =
      level >= ERA_MASTERY_MAX_LEVEL
        ? 100
        : Math.min(100, Math.round(((eraXp - currentLevelFloorXp) / span) * 100));

    let emblem: (typeof ERA_MASTERY_EMBLEMS)[number] = ERA_MASTERY_EMBLEMS[0];
    for (const em of ERA_MASTERY_EMBLEMS) {
      if (level >= em.minLevel) emblem = em;
    }

    const coveragePct =
      bucket.owned > 0 ? Math.min(100, Math.round((bucket.playedUnique / bucket.owned) * 100)) : 0;

    return {
      eraCode: code,
      eraName: era.name,
      shortName: era.shortName,
      accent: era.accent,
      dateSpan: era.dateSpan ?? '',
      eraXp,
      level,
      nextLevelXp,
      currentLevelFloorXp,
      progressPct,
      emblemTitle: emblem.title,
      emblemColor: emblem.color,
      listeningSeconds,
      listeningHours: Math.round((listeningSeconds / 3600) * 10) / 10,
      ownedTracks: bucket.owned,
      uniquePlayedTracks: bucket.playedUnique,
      coveragePct,
      favoritesInEra: bucket.favorites,
    };
  });
}

// ── PRODUCER MASTERY SYSTEM (LEVELS 1..100 PER PRODUCER) ─────────────────────

export const PRODUCER_MASTERY_MAX_LEVEL = 100;

export interface ProducerMasteryInfo {
  producerKey: string;
  producerName: string;
  accent: string;
  producerXp: number;
  level: number;
  nextLevelXp: number;
  currentLevelFloorXp: number;
  progressPct: number;
  emblemTitle: string;
  emblemColor: string;
  totalPlays: number;
  listeningSeconds: number;
  listeningHours: number;
  ownedTracks: number;
  uniquePlayedTracks: number;
  coveragePct: number;
  favoritesCount: number;
}

export const PRODUCER_MASTERY_EMBLEMS = [
  { minLevel: 1, title: 'Beat Listener', color: '#94a3b8' },
  { minLevel: 5, title: 'Studio Regular', color: '#60a5fa' },
  { minLevel: 15, title: 'Producer Fan', color: '#34d399' },
  { minLevel: 30, title: 'Tag Connoisseur', color: '#facc15' },
  { minLevel: 50, title: 'Executive Ear', color: '#a78bfa' },
  { minLevel: 75, title: 'Master Collaborator', color: '#f43f5e' },
  { minLevel: 100, title: '999 Producer Eternal', color: '#fde047' },
] as const;

const PRODUCER_ACCENTS = [
  '#38bdf8',
  '#a78bfa',
  '#f59e0b',
  '#34d399',
  '#f472b6',
  '#fb923c',
  '#f43f5e',
  '#60a5fa',
] as const;

export function xpRequiredForProducerMasteryLevel(level: number): number {
  const clamped = Math.max(1, Math.min(PRODUCER_MASTERY_MAX_LEVEL, Math.floor(level)));
  if (clamped <= 1) return 0;
  const n = clamped - 1;
  return 65 * n + 14 * n * n;
}

export function computeProducerMasteryList(params: {
  tracks: AudioTrack[];
  trackPlays: Record<string, number>;
  trackSeconds?: Record<string, number>;
  producerPlays?: Record<string, number>;
  masteryXpMult?: number;
  limit?: number;
}): ProducerMasteryInfo[] {
  const {
    tracks,
    trackPlays,
    trackSeconds = {},
    producerPlays = {},
    masteryXpMult = 1,
    limit = 36,
  } = params;
  const mult = Math.max(1, masteryXpMult);

  const map = new Map<
    string,
    {
      name: string;
      owned: number;
      playedUnique: number;
      playsSum: number;
      secondsSum: number;
      favorites: number;
      rated: number;
    }
  >();

  for (const t of tracks) {
    const prods = t.producers ?? [];
    if (prods.length === 0) continue;
    const pCount = trackPlays[t.id] ?? 0;
    const secCount = trackSeconds[t.id] ?? 0;
    const seenInTrack = new Set<string>();
    for (const pr of prods) {
      const cleanName = (pr?.name ?? '').trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      if (seenInTrack.has(key)) continue;
      seenInTrack.add(key);

      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          name: cleanName,
          owned: 0,
          playedUnique: 0,
          playsSum: 0,
          secondsSum: 0,
          favorites: 0,
          rated: 0,
        };
        map.set(key, bucket);
      }
      bucket.owned += 1;
      if (pCount > 0) {
        bucket.playedUnique += 1;
        bucket.playsSum += pCount;
      }
      bucket.secondsSum += secCount;
      if (t.isFavorite) bucket.favorites += 1;
      if (typeof t.rating === 'number' && t.rating >= 4) bucket.rated += 1;
    }
  }

  // Merge producerPlays counts that might exceed per-track plays (e.g. from verifiedPlayLog)
  for (const [rawName, count] of Object.entries(producerPlays)) {
    const cleanName = rawName.trim();
    if (!cleanName || count <= 0) continue;
    const key = cleanName.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.playsSum = Math.max(existing.playsSum, count);
    } else {
      map.set(key, {
        name: cleanName,
        owned: 0,
        playedUnique: 0,
        playsSum: count,
        secondsSum: 0,
        favorites: 0,
        rated: 0,
      });
    }
  }

  const list: ProducerMasteryInfo[] = [];
  for (const [key, b] of map.entries()) {
    const listeningMinutes = Math.floor(b.secondsSum / 60);
    const baseXp =
      listeningMinutes * 6 +
      b.playsSum * 18 +
      b.playedUnique * 22 +
      b.owned * 4 +
      b.favorites * 12 +
      b.rated * 8;
    const producerXp = Math.round(baseXp * mult);

    let lo = 1;
    let hi = PRODUCER_MASTERY_MAX_LEVEL;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (xpRequiredForProducerMasteryLevel(mid) <= producerXp) lo = mid;
      else hi = mid - 1;
    }
    const level = lo;
    const currentLevelFloorXp = xpRequiredForProducerMasteryLevel(level);
    const nextLevelXp =
      level >= PRODUCER_MASTERY_MAX_LEVEL
        ? currentLevelFloorXp
        : xpRequiredForProducerMasteryLevel(level + 1);
    const span = Math.max(1, nextLevelXp - currentLevelFloorXp);
    const progressPct =
      level >= PRODUCER_MASTERY_MAX_LEVEL
        ? 100
        : Math.min(100, Math.round(((producerXp - currentLevelFloorXp) / span) * 100));

    let emblem: (typeof PRODUCER_MASTERY_EMBLEMS)[number] = PRODUCER_MASTERY_EMBLEMS[0];
    for (const em of PRODUCER_MASTERY_EMBLEMS) {
      if (level >= em.minLevel) emblem = em;
    }

    const accentIdx = hashSeed(key) % PRODUCER_ACCENTS.length;
    const coveragePct =
      b.owned > 0 ? Math.min(100, Math.round((b.playedUnique / b.owned) * 100)) : 0;

    list.push({
      producerKey: key,
      producerName: b.name,
      accent: PRODUCER_ACCENTS[accentIdx] ?? '#38bdf8',
      producerXp,
      level,
      nextLevelXp,
      currentLevelFloorXp,
      progressPct,
      emblemTitle: emblem.title,
      emblemColor: emblem.color,
      totalPlays: b.playsSum,
      listeningSeconds: b.secondsSum,
      listeningHours: Math.round((b.secondsSum / 3600) * 10) / 10,
      ownedTracks: b.owned,
      uniquePlayedTracks: b.playedUnique,
      coveragePct,
      favoritesCount: b.favorites,
    });
  }

  return list
    .sort((a, b) => {
      if (b.producerXp !== a.producerXp) return b.producerXp - a.producerXp;
      if (b.totalPlays !== a.totalPlays) return b.totalPlays - a.totalPlays;
      return b.ownedTracks - a.ownedTracks;
    })
    .slice(0, limit);
}

// ── LEVEL UNLOCKABLES CATALOG (TITLES, PROFILE FRAMES & UI AURAS) ────────────

export const VAULT_UNLOCKABLE_TITLES: UnlockableItem[] = [
  { id: 'title-initiate', kind: 'title', name: '999 Initiate', description: 'Starting Vault collector title.', unlockLevel: 1, previewColor: '#94a3b8' },
  { id: 'title-crate-digger', kind: 'title', name: 'Crate Digger', description: 'Unlocked at Level 5.', unlockLevel: 5, previewColor: '#60a5fa' },
  { id: 'title-late-night', kind: 'title', name: 'Late Night Archivist', description: 'Unlocked at Level 10.', unlockLevel: 10, previewColor: '#38bdf8' },
  { id: 'title-studio-ghost', kind: 'title', name: 'Studio Ghost', description: 'Unlocked at Level 18.', unlockLevel: 18, previewColor: '#34d399' },
  { id: 'title-tape-curator', kind: 'title', name: 'Tape Curator', description: 'Unlocked at Level 28.', unlockLevel: 28, previewColor: '#a78bfa' },
  { id: 'title-grail-hunter', kind: 'title', name: 'Grail Hunter', description: 'Unlocked at Level 40.', unlockLevel: 40, previewColor: '#f472b6' },
  { id: 'title-abyss-navigator', kind: 'title', name: 'Abyss Navigator', description: 'Unlocked at Level 60.', unlockLevel: 60, previewColor: '#fb923c' },
  { id: 'title-999-virtuoso', kind: 'title', name: '999 Virtuoso', description: 'Unlocked at Level 85.', unlockLevel: 85, previewColor: '#facc15' },
  { id: 'title-vault-sovereign', kind: 'title', name: 'Vault Sovereign', description: 'Unlocked at Level 120.', unlockLevel: 120, previewColor: '#f43f5e' },
  { id: 'title-ascended-999', kind: 'title', name: 'Ascended 999', description: 'Unlocked upon Prestige Ascension I.', unlockLevel: 100, minPrestige: 1, previewColor: '#e879f9' },
  { id: 'title-mythic-architect', kind: 'title', name: 'Mythic Architect', description: 'Unlocked upon Prestige Ascension III.', unlockLevel: 200, minPrestige: 3, previewColor: '#fbbf24' },
  { id: 'title-immortal-999', kind: 'title', name: 'Immortal 999', description: 'Unlocked upon Prestige Ascension V.', unlockLevel: 300, minPrestige: 5, previewColor: '#f43f5e' },
  { id: 'title-celestial-1000', kind: 'title', name: 'Vault Celestial', description: 'Unlocked at Level 1,000.', unlockLevel: 1000, previewColor: '#38bdf8' },
  { id: 'title-eternal-architect', kind: 'title', name: 'Eternal Architect', description: 'Unlocked at Level 1,750 or Prestige XII.', unlockLevel: 1750, minPrestige: 12, previewColor: '#fbbf24' },
  { id: 'title-eternal-999', kind: 'title', name: 'Eternal 999 Legend', description: 'Unlocked at Level 2,500 or Prestige XX.', unlockLevel: 2500, minPrestige: 20, previewColor: '#fde047' },
];

export const VAULT_UNLOCKABLE_FRAMES: UnlockableItem[] = [
  { id: 'frame-obsidian', kind: 'frame', name: 'Obsidian Hairline', description: 'Clean subtle studio frame.', unlockLevel: 1, previewColor: 'rgba(255,255,255,0.14)' },
  { id: 'frame-cobalt', kind: 'frame', name: 'Cobalt Signal', description: 'Crisp sapphire perimeter trim (Level 8).', unlockLevel: 8, previewColor: '#38bdf8' },
  { id: 'frame-emerald', kind: 'frame', name: 'Emerald Archive', description: 'Precision studio-meter emerald trim (Level 20).', unlockLevel: 20, previewColor: '#34d399' },
  { id: 'frame-violet', kind: 'frame', name: 'Violet Resonance', description: 'Deep amethyst edge luminescence (Level 35).', unlockLevel: 35, previewColor: '#a78bfa' },
  { id: 'frame-gold', kind: 'frame', name: 'Gold Foil 999', description: 'Collector gold collector trim (Level 55).', unlockLevel: 55, previewColor: '#f5b942' },
  { id: 'frame-crimson', kind: 'frame', name: 'Crimson Abyss', description: 'High-contrast crimson studio ring (Level 80).', unlockLevel: 80, previewColor: '#f43f5e' },
  { id: 'frame-prism', kind: 'frame', name: 'Prism Holo', description: 'Dual-tone cyan-to-magenta spectral trim (Level 110).', unlockLevel: 110, previewColor: '#38bdf8', secondaryColor: '#e879f9' },
  { id: 'frame-ascended', kind: 'frame', name: 'Ascended Obsidian', description: 'Prestige-exclusive gold-crimson crest frame.', unlockLevel: 100, minPrestige: 1, previewColor: '#f59e0b', secondaryColor: '#f43f5e' },
  { id: 'frame-celestial', kind: 'frame', name: 'Celestial Crown', description: 'Overlevel sapphire-diamond rim (Level 1,000 or Prestige X).', unlockLevel: 1000, minPrestige: 10, previewColor: '#38bdf8', secondaryColor: '#fde047' },
  { id: 'frame-eternal-999', kind: 'frame', name: 'Eternal 999 Crest', description: 'Apex gold-violet perimeter (Level 2,000 or Prestige XX).', unlockLevel: 2000, minPrestige: 20, previewColor: '#fde047', secondaryColor: '#e879f9' },
];

export const VAULT_UNLOCKABLE_AURAS: UnlockableItem[] = [
  { id: 'aura-default', kind: 'aura', name: 'Adaptive Vault', description: 'Uses your current theme accent palette.', unlockLevel: 1, previewColor: '#a855f7', secondaryColor: '#38bdf8' },
  { id: 'aura-midnight-blue', kind: 'aura', name: 'Midnight Studio', description: 'Cool sapphire + cyan dual glow (Level 12).', unlockLevel: 12, previewColor: '#3b82f6', secondaryColor: '#06b6d4' },
  { id: 'aura-gbgr-ember', kind: 'aura', name: 'GB&GR Ember', description: 'Warm amber + rose sunset aura (Level 25).', unlockLevel: 25, previewColor: '#f59e0b', secondaryColor: '#f43f5e' },
  { id: 'aura-drfl-crimson', kind: 'aura', name: 'DRFL Redline', description: 'Bold crimson + orange studio aura (Level 45).', unlockLevel: 45, previewColor: '#ef4444', secondaryColor: '#fb923c' },
  { id: 'aura-lnd-violet', kind: 'aura', name: 'Legends Violet', description: 'Royal violet + rose aura (Level 70).', unlockLevel: 70, previewColor: '#a855f7', secondaryColor: '#f472b6' },
  { id: 'aura-999-gold', kind: 'aura', name: 'Ascended Gold 999', description: 'Prestige gold + magenta aura.', unlockLevel: 100, minPrestige: 1, previewColor: '#facc15', secondaryColor: '#e879f9' },
  { id: 'aura-celestial-cyan', kind: 'aura', name: 'Celestial Overdrive', description: 'Overlevel cyan + gold aurora (Level 1,000 or Prestige X).', unlockLevel: 1000, minPrestige: 10, previewColor: '#38bdf8', secondaryColor: '#fde047' },
  { id: 'aura-eternal-eclipse', kind: 'aura', name: 'Eternal 999 Eclipse', description: 'Apex solar-gold + crimson aura (Level 2,000 or Prestige XV).', unlockLevel: 2000, minPrestige: 15, previewColor: '#fde047', secondaryColor: '#f43f5e' },
];

export const ALL_VAULT_UNLOCKABLES: UnlockableItem[] = [
  ...VAULT_UNLOCKABLE_TITLES,
  ...VAULT_UNLOCKABLE_FRAMES,
  ...VAULT_UNLOCKABLE_AURAS,
];

export function isUnlockableEarned(
  item: UnlockableItem,
  level: number,
  prestigeLevel: number
): boolean {
  const meetsPrestige = item.minPrestige ? prestigeLevel >= item.minPrestige : true;
  const meetsLevel = level >= item.unlockLevel || (item.minPrestige ? prestigeLevel >= item.minPrestige : false);
  return meetsPrestige && meetsLevel;
}

export function getNewlyUnlockedItemsBetweenLevels(
  fromLevel: number,
  toLevel: number,
  prestigeLevel: number
): UnlockableItem[] {
  if (toLevel <= fromLevel) return [];
  return ALL_VAULT_UNLOCKABLES.filter(
    (item) =>
      !isUnlockableEarned(item, fromLevel, prestigeLevel) &&
      isUnlockableEarned(item, toLevel, prestigeLevel)
  );
}
