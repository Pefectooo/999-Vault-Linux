import type {
  ArenaModeStats,
  AudioTrack,
  CustomMixtape,
  DailyGameRecord,
  DailyGrailRollRecord,
  SavedLyricQuote,
  VaultArenaModeId,
  VerifiedPlayEntry,
} from '../types';
import { getLocalDateKey } from './statsHelpers';
import { getIsoWeekKey } from './xpEngine';

export type BingoTileTier = 'easy' | 'rare' | 'grail';

export type BingoActionKind =
  | 'play-shuffle'
  | 'play-unreleased'
  | 'play-released'
  | 'play-lossless'
  | 'play-synced'
  | 'play-favorites'
  | 'play-five-star'
  | 'play-high-bpm'
  | 'play-chill-bpm'
  | 'play-long'
  | 'play-short'
  | 'play-era-gbgr'
  | 'play-era-drfl'
  | 'play-era-jw3'
  | 'play-era-wod'
  | 'play-era-lnd'
  | 'play-era-out'
  | 'play-era-999'
  | 'play-prod-nick-mira'
  | 'play-prod-metro'
  | 'play-prod-max-lord'
  | 'open-vaultle'
  | 'open-arena'
  | 'open-bar-finder'
  | 'open-ambient'
  | 'open-mixtapes'
  | 'open-karaoke'
  | 'open-vault-map'
  | 'roll-grail';

export interface VaultBingoTile {
  index: number; // 0..24 (12 is Free 999 Star)
  id: string;
  title: string;
  detail: string;
  /** Clear, actionable plain-English explanation shown in the hover tooltip */
  howTo: string;
  tier: BingoTileTier;
  actionKind?: BingoActionKind;
  actionLabel?: string;
  progress: number;
  target: number;
  progressLabel: string;
  completed: boolean;
  isFree?: boolean;
}

export interface VaultBingoLine {
  id: string; // e.g. 2026-W52:row-0
  label: string;
  indices: [number, number, number, number, number];
  completed: boolean;
  claimed: boolean;
  xpReward: number;
  rareCount: number;
  grailCount: number;
}

export interface WeeklyBossObjective {
  label: string;
  current: number;
  target: number;
  unit: string;
  completed: boolean;
}

export interface WeeklyBossMilestone {
  weekKey: string;
  id: string;
  title: string;
  subtitle: string;
  objectives: WeeklyBossObjective[];
  progressPct: number;
  completed: boolean;
  claimed: boolean;
  xpReward: number;
}

export interface VaultBingoBoard {
  weekKey: string;
  tiles: VaultBingoTile[];
  completedTilesCount: number;
  lines: VaultBingoLine[];
  completedLinesCount: number;
  claimableLinesCount: number;
  isBlackout: boolean;
  blackoutClaimed: boolean;
  blackoutXpReward: number;
  bossMilestone: WeeklyBossMilestone;
}

export const BINGO_TILE_POOL_SIZE = 54;
export const WEEKLY_BOSS_POOL_SIZE = 16;
export const BINGO_LINE_BASE_XP = 150;
export const BINGO_RARE_LINE_BONUS = 25;
export const BINGO_GRAIL_LINE_BONUS = 50;
export const BINGO_BLACKOUT_BASE_XP = 750;
export const DAILY_GRAIL_BASE_XP = 180;
export const WEEKLY_BOSS_BASE_XP = 1050;

const BINGO_LINE_DEFS: Array<{
  key: string;
  label: string;
  indices: [number, number, number, number, number];
}> = [
  { key: 'row-0', label: 'Row 1', indices: [0, 1, 2, 3, 4] },
  { key: 'row-1', label: 'Row 2', indices: [5, 6, 7, 8, 9] },
  { key: 'row-2', label: 'Row 3', indices: [10, 11, 12, 13, 14] },
  { key: 'row-3', label: 'Row 4', indices: [15, 16, 17, 18, 19] },
  { key: 'row-4', label: 'Row 5', indices: [20, 21, 22, 23, 24] },
  { key: 'col-0', label: 'Column 1', indices: [0, 5, 10, 15, 20] },
  { key: 'col-1', label: 'Column 2', indices: [1, 6, 11, 16, 21] },
  { key: 'col-2', label: 'Column 3', indices: [2, 7, 12, 17, 22] },
  { key: 'col-3', label: 'Column 4', indices: [3, 8, 13, 18, 23] },
  { key: 'col-4', label: 'Column 5', indices: [4, 9, 14, 19, 24] },
  { key: 'diag-main', label: 'Diagonal ↘', indices: [0, 6, 12, 18, 24] },
  { key: 'diag-anti', label: 'Diagonal ↙', indices: [4, 8, 12, 16, 20] },
];

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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

function getStartOfIsoWeekMs(now: Date): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getIsoWeekSerial(now: Date): number {
  const monLocal = new Date(getStartOfIsoWeekMs(now));
  const monUtc = Date.UTC(monLocal.getFullYear(), monLocal.getMonth(), monLocal.getDate());
  return Math.floor(monUtc / (7 * 86_400_000));
}

function normalizeEraMatch(eraCode: string | null | undefined): string {
  const clean = (eraCode ?? '').trim().toUpperCase();
  if (clean === 'GBGR' || clean === 'GB&GR') return 'GB&GR';
  if (clean === '999' || clean === 'JW999' || clean === 'JW 999') return '999';
  return clean;
}

function getMaxCount(values: string[]): number {
  const map = new Map<string, number>();
  let best = 0;
  for (const v of values) {
    if (!v) continue;
    const n = (map.get(v) ?? 0) + 1;
    map.set(v, n);
    if (n > best) best = n;
  }
  return best;
}

export interface BingoEvalInput {
  tracks: AudioTrack[];
  verifiedPlayLog: VerifiedPlayEntry[];
  dailyActivity: Record<string, { seconds: number; plays: number }>;
  dailyRecords?: Record<string, DailyGameRecord>;
  arenaStats?: Partial<Record<VaultArenaModeId, ArenaModeStats>>;
  savedQuotes?: SavedLyricQuote[];
  customMixtapes?: CustomMixtape[];
  dailyGrailRolls?: Record<string, DailyGrailRollRecord>;
  barFinderSearches?: number;
  barFinderJumps?: number;
  ambientMinutes?: number;
  ambientSessionsStarted?: number;
  mixtapeCoverExports?: number;
  claimedBingoLines?: Record<string, { xp: number; claimedAt: number; label: string }>;
  bingoBlackoutWeeks?: string[];
  claimedBossWeeks?: Record<string, { xp: number; claimedAt: number; title: string }>;
  questBingoXpMult?: number;
  progressionResetAt?: number | null;
  now?: Date;
}

export function evaluateWeeklyVaultBingo(input: BingoEvalInput): VaultBingoBoard {
  const {
    tracks,
    verifiedPlayLog,
    dailyActivity,
    dailyRecords = {},
    arenaStats = {},
    savedQuotes = [],
    customMixtapes = [],
    dailyGrailRolls = {},
    barFinderSearches = 0,
    barFinderJumps = 0,
    ambientMinutes = 0,
    ambientSessionsStarted = 0,
    mixtapeCoverExports = 0,
    claimedBingoLines = {},
    bingoBlackoutWeeks = [],
    claimedBossWeeks = {},
    questBingoXpMult = 1,
    progressionResetAt = null,
    now = new Date(),
  } = input;

  const weekKey = getIsoWeekKey(now);
  const weekStartMs = getStartOfIsoWeekMs(now);
  const resetCutoff =
    typeof progressionResetAt === 'number' && Number.isFinite(progressionResetAt)
      ? progressionResetAt
      : 0;
  const effectiveStartMs = Math.max(weekStartMs, resetCutoff);

  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  const weekLogs = verifiedPlayLog.filter((e) => e.playedAt >= effectiveStartMs);
  const weekPlays = weekLogs.length;
  const weekUniqueTracks = new Set(weekLogs.map((e) => e.trackId)).size;
  const weekEras = new Set(
    weekLogs.map((e) => normalizeEraMatch(e.eraCode)).filter((c) => Boolean(c && c !== 'UNTAGGED'))
  );
  const weekUnreleased = weekLogs.filter(
    (e) => e.status === 'leaked' || e.status === 'unsurfaced' || e.status === 'session'
  ).length;
  const weekReleased = weekLogs.filter((e) => e.status === 'released').length;
  const weekLateNight = weekLogs.filter((e) => {
    const h = new Date(e.playedAt).getHours();
    return h >= 22 || h < 5;
  }).length;
  const weekMorning = weekLogs.filter((e) => {
    const h = new Date(e.playedAt).getHours();
    return h >= 5 && h < 11;
  }).length;
  const weekAfternoon = weekLogs.filter((e) => {
    const h = new Date(e.playedAt).getHours();
    return h >= 12 && h < 18;
  }).length;
  const weekHighBpm = weekLogs.filter((e) => {
    const tr = trackMap.get(e.trackId);
    return typeof tr?.bpm === 'number' && tr.bpm >= 140;
  }).length;
  const weekChillBpm = weekLogs.filter((e) => {
    const tr = trackMap.get(e.trackId);
    return typeof tr?.bpm === 'number' && tr.bpm > 0 && tr.bpm <= 115;
  }).length;
  const weekLongTracks = weekLogs.filter((e) => (e.durationSec || 0) >= 210).length;
  const weekShortTracks = weekLogs.filter(
    (e) => (e.durationSec || 0) > 0 && (e.durationSec || 0) <= 165
  ).length;
  const weekSyncedLyricsPlays = weekLogs.filter((e) => Boolean(trackMap.get(e.trackId)?.hasSyncedLyrics)).length;
  const weekFavoritePlays = weekLogs.filter((e) => Boolean(trackMap.get(e.trackId)?.isFavorite)).length;
  const weekFiveStarPlays = weekLogs.filter((e) => (trackMap.get(e.trackId)?.rating ?? 0) === 5).length;
  const weekLosslessPlays = weekLogs.filter((e) => Boolean(trackMap.get(e.trackId)?.lossless)).length;
  const weekTaggedPlays = weekLogs.filter((e) => (trackMap.get(e.trackId)?.userTags?.length ?? 0) > 0).length;
  const weekRepeatBest = getMaxCount(weekLogs.map((e) => e.trackId));
  const weekEraDepth = getMaxCount(
    weekLogs.map((e) => normalizeEraMatch(e.eraCode)).filter((c) => Boolean(c && c !== 'UNTAGGED'))
  );

  const weekProducers = new Set<string>();
  let weekNickMira = 0;
  let weekMetro = 0;
  let weekMaxLord = 0;
  let weekGbgr = 0;
  let weekDrfl = 0;
  let weekJw3 = 0;
  let weekWod = 0;
  let weekLnd = 0;
  let weekOut = 0;
  let week999 = 0;

  for (const e of weekLogs) {
    const era = normalizeEraMatch(e.eraCode);
    if (era === 'GB&GR') weekGbgr++;
    if (era === 'DRFL') weekDrfl++;
    if (era === 'JW3') weekJw3++;
    if (era === 'WOD') weekWod++;
    if (era === 'LND') weekLnd++;
    if (era === 'OUT') weekOut++;
    if (era === '999') week999++;
    const prods =
      e.producers && e.producers.length > 0
        ? e.producers
        : (trackMap.get(e.trackId)?.producers ?? []).map((p) => p.name);
    for (const p of prods) {
      const clean = p.trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      weekProducers.add(lower);
      if (lower.includes('nick mira')) weekNickMira++;
      if (lower.includes('metro')) weekMetro++;
      if (lower.includes('max lord') || lower.includes('maxlord')) weekMaxLord++;
    }
  }

  let weekMinutes = 0;
  let weekActiveDays = 0;
  let weekWeekendPlays = 0;
  let weekBestDayMinutes = 0;
  const cursor = new Date(weekStartMs);
  for (let i = 0; i < 7; i++) {
    const dk = getLocalDateKey(cursor);
    const rec = dailyActivity[dk];
    if (rec) {
      const sec = rec.seconds ?? 0;
      const pls = rec.plays ?? 0;
      const mins = Math.floor(sec / 60);
      weekMinutes += mins;
      if (mins > weekBestDayMinutes) weekBestDayMinutes = mins;
      if (sec >= 60 || pls >= 1) weekActiveDays++;
      const dow = cursor.getDay();
      if (dow === 0 || dow === 6) weekWeekendPlays += pls;
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  const weekVaultlePlayed = Object.values(dailyRecords).filter(
    (r) => r.completedAt >= effectiveStartMs
  ).length;
  const weekVaultleWins = Object.values(dailyRecords).filter(
    (r) => r.completedAt >= effectiveStartMs && r.won
  ).length;
  const weekArenaPlayed = Object.values(arenaStats).filter(
    (st) => st && typeof st.lastPlayedAt === 'number' && st.lastPlayedAt >= effectiveStartMs
  ).length;
  const weekQuotes = savedQuotes.filter((q) => q.createdAt >= effectiveStartMs).length;
  const weekMixtapes = customMixtapes.filter((m) => m.updatedAt >= effectiveStartMs).length;
  const weekGrailsRolled = Object.values(dailyGrailRolls).filter(
    (g) => g.rolledAt >= effectiveStartMs
  ).length;
  const weekGrailsDone = Object.values(dailyGrailRolls).filter(
    (g) => g.completedAt !== null && g.completedAt >= effectiveStartMs
  ).length;

  // ── 54 DISTINCT BINGO TILES (24 Easy, 18 Rare, 12 Grail) ──
  const pool: Array<Omit<VaultBingoTile, 'index'>> = [
    // ── EASY TIER (24 tiles) ──
    {
      id: 'b-plays-10',
      title: '10 Spins',
      detail: 'Log 10 verified plays this week',
      howTo: 'Listen past 70% of any 10 tracks without skipping forward to stamp this square.',
      tier: 'easy',
      actionKind: 'play-shuffle',
      actionLabel: 'Shuffle Vault',
      progress: Math.min(10, weekPlays),
      target: 10,
      progressLabel: `${Math.min(10, weekPlays)}/10`,
      completed: weekPlays >= 10,
    },
    {
      id: 'b-mins-60',
      title: 'Studio Hour',
      detail: 'Listen for 60 minutes this week',
      howTo: 'Accumulate 60 total minutes of genuine audio playback between Monday and Sunday.',
      tier: 'easy',
      actionKind: 'play-shuffle',
      actionLabel: 'Start Listening',
      progress: Math.min(60, weekMinutes),
      target: 60,
      progressLabel: `${Math.min(60, weekMinutes)}/60m`,
      completed: weekMinutes >= 60,
    },
    {
      id: 'b-days-3',
      title: '3 Active Days',
      detail: 'Listen on 3 separate days this week',
      howTo: 'Open your Vault and log at least 1 minute or 1 verified play on 3 different days this week.',
      tier: 'easy',
      actionKind: 'play-shuffle',
      actionLabel: 'Spin Today',
      progress: Math.min(3, weekActiveDays),
      target: 3,
      progressLabel: `${Math.min(3, weekActiveDays)}/3d`,
      completed: weekActiveDays >= 3,
    },
    {
      id: 'b-unique-8',
      title: '8 Fresh Cuts',
      detail: 'Play 8 unique tracks this week',
      howTo: 'Finish 8 distinct songs from your local library (replays of the same file count once).',
      tier: 'easy',
      actionKind: 'play-shuffle',
      actionLabel: 'Shuffle Unique',
      progress: Math.min(8, weekUniqueTracks),
      target: 8,
      progressLabel: `${Math.min(8, weekUniqueTracks)}/8`,
      completed: weekUniqueTracks >= 8,
    },
    {
      id: 'b-eras-3',
      title: '3 Eras Tour',
      detail: 'Spin tracks from 3 different eras',
      howTo: 'Complete verified plays across 3 distinct Juice WRLD eras (e.g. GB&GR, DRFL, JW3).',
      tier: 'easy',
      actionKind: 'open-vault-map',
      actionLabel: 'Open Vault Map',
      progress: Math.min(3, weekEras.size),
      target: 3,
      progressLabel: `${Math.min(3, weekEras.size)}/3`,
      completed: weekEras.size >= 3,
    },
    {
      id: 'b-unreleased-5',
      title: 'Vault Diver',
      detail: 'Play 5 unreleased or session cuts',
      howTo: 'Listen through 5 tracks tagged as leaked, unsurfaced, or studio session.',
      tier: 'easy',
      actionKind: 'play-unreleased',
      actionLabel: 'Play Unreleased',
      progress: Math.min(5, weekUnreleased),
      target: 5,
      progressLabel: `${Math.min(5, weekUnreleased)}/5`,
      completed: weekUnreleased >= 5,
    },
    {
      id: 'b-released-5',
      title: 'Official Rotation',
      detail: 'Play 5 released catalog cuts',
      howTo: 'Finish 5 officially released Juice WRLD album tracks or singles.',
      tier: 'easy',
      actionKind: 'play-released',
      actionLabel: 'Play Released',
      progress: Math.min(5, weekReleased),
      target: 5,
      progressLabel: `${Math.min(5, weekReleased)}/5`,
      completed: weekReleased >= 5,
    },
    {
      id: 'b-morning',
      title: 'Morning Warmup',
      detail: 'Log 2 plays between 5 AM and 11 AM',
      howTo: 'Finish 2 verified tracks during morning hours (5:00 AM – 11:00 AM local time).',
      tier: 'easy',
      actionKind: 'play-shuffle',
      actionLabel: 'Spin Track',
      progress: Math.min(2, weekMorning),
      target: 2,
      progressLabel: `${Math.min(2, weekMorning)}/2`,
      completed: weekMorning >= 2,
    },
    {
      id: 'b-afternoon',
      title: 'Midday Drive',
      detail: 'Log 3 plays between 12 PM and 6 PM',
      howTo: 'Complete 3 verified plays in the afternoon window (12:00 PM – 6:00 PM local time).',
      tier: 'easy',
      actionKind: 'play-shuffle',
      actionLabel: 'Spin Track',
      progress: Math.min(3, weekAfternoon),
      target: 3,
      progressLabel: `${Math.min(3, weekAfternoon)}/3`,
      completed: weekAfternoon >= 3,
    },
    {
      id: 'b-high-bpm',
      title: '140+ BPM Rush',
      detail: 'Play 3 high-tempo tracks (140+ BPM)',
      howTo: 'Spin 3 energetic local tracks analyzed or tagged at 140 BPM or faster.',
      tier: 'easy',
      actionKind: 'play-high-bpm',
      actionLabel: 'Play 140+ BPM',
      progress: Math.min(3, weekHighBpm),
      target: 3,
      progressLabel: `${Math.min(3, weekHighBpm)}/3`,
      completed: weekHighBpm >= 3,
    },
    {
      id: 'b-chill-bpm',
      title: 'Slow Burn',
      detail: 'Play 2 mellow cuts (<=115 BPM)',
      howTo: 'Listen to 2 laid-back tracks tagged at 115 BPM or slower.',
      tier: 'easy',
      actionKind: 'play-chill-bpm',
      actionLabel: 'Play Mellow Cuts',
      progress: Math.min(2, weekChillBpm),
      target: 2,
      progressLabel: `${Math.min(2, weekChillBpm)}/2`,
      completed: weekChillBpm >= 2,
    },
    {
      id: 'b-karaoke-plays',
      title: 'Karaoke Ready',
      detail: 'Play 4 tracks with synced .LRC lyrics',
      howTo: 'Complete 4 verified listens on tracks that have synced .LRC karaoke lyrics loaded.',
      tier: 'easy',
      actionKind: 'play-synced',
      actionLabel: 'Play Synced Tracks',
      progress: Math.min(4, weekSyncedLyricsPlays),
      target: 4,
      progressLabel: `${Math.min(4, weekSyncedLyricsPlays)}/4`,
      completed: weekSyncedLyricsPlays >= 4,
    },
    {
      id: 'b-favorites',
      title: 'Hearted Rotation',
      detail: 'Play 4 favorited tracks this week',
      howTo: 'Spin 4 songs you have marked with a Heart in your Favorites collection.',
      tier: 'easy',
      actionKind: 'play-favorites',
      actionLabel: 'Play Favorites',
      progress: Math.min(4, weekFavoritePlays),
      target: 4,
      progressLabel: `${Math.min(4, weekFavoritePlays)}/4`,
      completed: weekFavoritePlays >= 4,
    },
    {
      id: 'b-producers-3',
      title: '3 Producers',
      detail: 'Hear beats from 3 distinct producers',
      howTo: 'Complete plays across tracks credited to 3 different producers this week.',
      tier: 'easy',
      actionKind: 'open-vault-map',
      actionLabel: 'Explore Producers',
      progress: Math.min(3, weekProducers.size),
      target: 3,
      progressLabel: `${Math.min(3, weekProducers.size)}/3`,
      completed: weekProducers.size >= 3,
    },
    {
      id: 'b-nick-mira',
      title: 'Internet Money',
      detail: 'Play 2 Nick Mira produced cuts',
      howTo: 'Listen through 2 tracks produced by Nick Mira.',
      tier: 'easy',
      actionKind: 'play-prod-nick-mira',
      actionLabel: 'Play Nick Mira',
      progress: Math.min(2, weekNickMira),
      target: 2,
      progressLabel: `${Math.min(2, weekNickMira)}/2`,
      completed: weekNickMira >= 2,
    },
    {
      id: 'b-era-gbgr',
      title: 'GB&GR Throwback',
      detail: 'Play 2 tracks from GB&GR era',
      howTo: 'Complete 2 verified listens from the Goodbye & Good Riddance era.',
      tier: 'easy',
      actionKind: 'play-era-gbgr',
      actionLabel: 'Play GB&GR',
      progress: Math.min(2, weekGbgr),
      target: 2,
      progressLabel: `${Math.min(2, weekGbgr)}/2`,
      completed: weekGbgr >= 2,
    },
    {
      id: 'b-era-drfl',
      title: 'Death Race Spin',
      detail: 'Play 2 tracks from DRFL era',
      howTo: 'Complete 2 verified listens from the Death Race For Love era.',
      tier: 'easy',
      actionKind: 'play-era-drfl',
      actionLabel: 'Play DRFL',
      progress: Math.min(2, weekDrfl),
      target: 2,
      progressLabel: `${Math.min(2, weekDrfl)}/2`,
      completed: weekDrfl >= 2,
    },
    {
      id: 'b-era-jw3',
      title: 'JW3 Deep Cut',
      detail: 'Play 2 tracks from JW3 era',
      howTo: 'Complete 2 verified listens from the JW3 / Outsiders 2019 era.',
      tier: 'easy',
      actionKind: 'play-era-jw3',
      actionLabel: 'Play JW3',
      progress: Math.min(2, weekJw3),
      target: 2,
      progressLabel: `${Math.min(2, weekJw3)}/2`,
      completed: weekJw3 >= 2,
    },
    {
      id: 'b-quote-card',
      title: 'Quote Archivist',
      detail: 'Save 1 Lyric Quote Card this week',
      howTo: 'Open Karaoke mode on a synced song and save any favorite lyric bar as a Quote Card.',
      tier: 'easy',
      actionKind: 'open-karaoke',
      actionLabel: 'Open Karaoke',
      progress: Math.min(1, weekQuotes),
      target: 1,
      progressLabel: `${Math.min(1, weekQuotes)}/1`,
      completed: weekQuotes >= 1,
    },
    {
      id: 'b-mixtape',
      title: 'Tape Architect',
      detail: 'Create or edit a Custom Mixtape',
      howTo: 'Open 999 Tape Deck and save a custom mixtape pressing.',
      tier: 'easy',
      actionKind: 'open-mixtapes',
      actionLabel: 'Open Tape Deck',
      progress: Math.min(1, weekMixtapes),
      target: 1,
      progressLabel: `${Math.min(1, weekMixtapes)}/1`,
      completed: weekMixtapes >= 1,
    },
    {
      id: 'b-bar-finder',
      title: 'Bar Detective',
      detail: 'Run a lyric search in Bar Finder',
      howTo: 'Open Bar Finder and search your local .LRC lyrics for any phrase or rhyme.',
      tier: 'easy',
      actionKind: 'open-bar-finder',
      actionLabel: 'Open Bar Finder',
      progress: Math.min(1, barFinderSearches > 0 ? 1 : 0),
      target: 1,
      progressLabel: `${barFinderSearches > 0 ? 1 : 0}/1`,
      completed: barFinderSearches > 0,
    },
    {
      id: 'b-ambient-lab',
      title: 'Ambient Layer',
      detail: 'Activate Ambient Soundscape Lab',
      howTo: 'Turn on Ambient Soundscape Lab to layer rain, vinyl crackle, or studio air beneath your music.',
      tier: 'easy',
      actionKind: 'open-ambient',
      actionLabel: 'Open Ambient Lab',
      progress: Math.min(1, ambientSessionsStarted > 0 || ambientMinutes > 0 ? 1 : 0),
      target: 1,
      progressLabel: `${ambientSessionsStarted > 0 || ambientMinutes > 0 ? 1 : 0}/1`,
      completed: ambientSessionsStarted > 0 || ambientMinutes > 0,
    },
    {
      id: 'b-lossless',
      title: 'Hi-Fi Purist',
      detail: 'Play 2 lossless FLAC/WAV tracks',
      howTo: 'Listen through 2 lossless studio masters (FLAC, WAV, or ALAC) in your Vault.',
      tier: 'easy',
      actionKind: 'play-lossless',
      actionLabel: 'Play Lossless',
      progress: Math.min(2, weekLosslessPlays),
      target: 2,
      progressLabel: `${Math.min(2, weekLosslessPlays)}/2`,
      completed: weekLosslessPlays >= 2,
    },
    {
      id: 'b-grail-roll',
      title: 'Grail Roller',
      detail: 'Roll a Daily Grail this week',
      howTo: 'Click Roll Today\'s Grail above or on the Home Hub to surface an unheard local cut.',
      tier: 'easy',
      actionKind: 'roll-grail',
      actionLabel: 'Roll Daily Grail',
      progress: Math.min(1, weekGrailsRolled),
      target: 1,
      progressLabel: `${Math.min(1, weekGrailsRolled)}/1`,
      completed: weekGrailsRolled >= 1,
    },

    // ── RARE TIER (18 tiles) ──
    {
      id: 'b-plays-25',
      title: '25 Spins',
      detail: 'Log 25 verified plays this week',
      howTo: 'Complete 25 genuine anti-cheat verified plays across the current week.',
      tier: 'rare',
      actionKind: 'play-shuffle',
      actionLabel: 'Shuffle Vault',
      progress: Math.min(25, weekPlays),
      target: 25,
      progressLabel: `${Math.min(25, weekPlays)}/25`,
      completed: weekPlays >= 25,
    },
    {
      id: 'b-days-4',
      title: '4 Active Days',
      detail: 'Listen on 4 separate days this week',
      howTo: 'Keep your weekly streak moving by logging playback on 4 different days Monday–Sunday.',
      tier: 'rare',
      actionKind: 'play-shuffle',
      actionLabel: 'Keep Streak Alive',
      progress: Math.min(4, weekActiveDays),
      target: 4,
      progressLabel: `${Math.min(4, weekActiveDays)}/4d`,
      completed: weekActiveDays >= 4,
    },
    {
      id: 'b-unique-15',
      title: '15 Unique Cuts',
      detail: 'Play 15 different tracks this week',
      howTo: 'Spin 15 distinct songs from your Vault without counting repeats.',
      tier: 'rare',
      actionKind: 'play-shuffle',
      actionLabel: 'Shuffle Library',
      progress: Math.min(15, weekUniqueTracks),
      target: 15,
      progressLabel: `${Math.min(15, weekUniqueTracks)}/15`,
      completed: weekUniqueTracks >= 15,
    },
    {
      id: 'b-eras-5',
      title: '5 Eras Journey',
      detail: 'Spin tracks from 5 different eras',
      howTo: 'Explore 5 separate Juice WRLD eras across your verified weekly plays.',
      tier: 'rare',
      actionKind: 'open-vault-map',
      actionLabel: 'Open Vault Map',
      progress: Math.min(5, weekEras.size),
      target: 5,
      progressLabel: `${Math.min(5, weekEras.size)}/5`,
      completed: weekEras.size >= 5,
    },
    {
      id: 'b-late-night',
      title: '3 AM Session',
      detail: 'Log 3 plays between 10 PM and 5 AM',
      howTo: 'Complete 3 verified plays late at night (10:00 PM – 5:00 AM local time).',
      tier: 'rare',
      actionKind: 'play-shuffle',
      actionLabel: 'Late-Night Spin',
      progress: Math.min(3, weekLateNight),
      target: 3,
      progressLabel: `${Math.min(3, weekLateNight)}/3`,
      completed: weekLateNight >= 3,
    },
    {
      id: 'b-five-star',
      title: '5-Star Crown',
      detail: 'Play 3 tracks rated 5 stars',
      howTo: 'Listen through 3 tracks you have rated 5/5 stars in your library.',
      tier: 'rare',
      actionKind: 'play-five-star',
      actionLabel: 'Play 5-Star Cuts',
      progress: Math.min(3, weekFiveStarPlays),
      target: 3,
      progressLabel: `${Math.min(3, weekFiveStarPlays)}/3`,
      completed: weekFiveStarPlays >= 3,
    },
    {
      id: 'b-vaultle-win',
      title: 'Vaultle Victor',
      detail: 'Win 1 Daily Vaultle game this week',
      howTo: 'Switch to the Daily Vaultle tab and solve today\'s Audio, Lyrics, Era, or Unsurfaced challenge.',
      tier: 'rare',
      actionKind: 'open-vaultle',
      actionLabel: 'Play Vaultle',
      progress: Math.min(1, weekVaultleWins),
      target: 1,
      progressLabel: `${Math.min(1, weekVaultleWins)}/1`,
      completed: weekVaultleWins >= 1,
    },
    {
      id: 'b-arena-run',
      title: 'Arena Contender',
      detail: 'Complete 1 Vault Arena round this week',
      howTo: 'Finish any round in Vault Arena (Lyric Fill, Era Clash, or Speed Blitz).',
      tier: 'rare',
      actionKind: 'open-arena',
      actionLabel: 'Enter Arena',
      progress: Math.min(1, weekArenaPlayed),
      target: 1,
      progressLabel: `${Math.min(1, weekArenaPlayed)}/1`,
      completed: weekArenaPlayed >= 1,
    },
    {
      id: 'b-daily-grail',
      title: 'Grail Discovery',
      detail: 'Complete 1 Daily Grail Roll this week',
      howTo: 'Roll a Daily Grail and finish at least 70% of the chosen unheard track.',
      tier: 'rare',
      actionKind: 'roll-grail',
      actionLabel: 'Play Daily Grail',
      progress: Math.min(1, weekGrailsDone),
      target: 1,
      progressLabel: `${Math.min(1, weekGrailsDone)}/1`,
      completed: weekGrailsDone >= 1,
    },
    {
      id: 'b-era-wod',
      title: 'WRLD On Drugs',
      detail: 'Play 2 tracks from WOD era',
      howTo: 'Spin 2 tracks tagged in the WRLD On Drugs (May – Oct 2018) era.',
      tier: 'rare',
      actionKind: 'play-era-wod',
      actionLabel: 'Play WOD Era',
      progress: Math.min(2, weekWod),
      target: 2,
      progressLabel: `${Math.min(2, weekWod)}/2`,
      completed: weekWod >= 2,
    },
    {
      id: 'b-era-lnd',
      title: 'Legends Never Die',
      detail: 'Play 2 tracks from LND / Post era',
      howTo: 'Spin 2 tracks from the Legends Never Die or Posthumous catalog.',
      tier: 'rare',
      actionKind: 'play-era-lnd',
      actionLabel: 'Play LND Era',
      progress: Math.min(2, weekLnd),
      target: 2,
      progressLabel: `${Math.min(2, weekLnd)}/2`,
      completed: weekLnd >= 2,
    },
    {
      id: 'b-era-out',
      title: 'Outsiders Vault',
      detail: 'Play 2 tracks from Outsiders era',
      howTo: 'Complete 2 verified plays from the Outsiders (OUT) sessions.',
      tier: 'rare',
      actionKind: 'play-era-out',
      actionLabel: 'Play OUT Era',
      progress: Math.min(2, weekOut),
      target: 2,
      progressLabel: `${Math.min(2, weekOut)}/2`,
      completed: weekOut >= 2,
    },
    {
      id: 'b-era-999',
      title: '999 EP Origins',
      detail: 'Play 2 tracks from JuiceWRLD 999 era',
      howTo: 'Revisit Juice\'s 2017 breakout by playing 2 tracks from the 999 EP era.',
      tier: 'rare',
      actionKind: 'play-era-999',
      actionLabel: 'Play 999 Era',
      progress: Math.min(2, week999),
      target: 2,
      progressLabel: `${Math.min(2, week999)}/2`,
      completed: week999 >= 2,
    },
    {
      id: 'b-long-cuts',
      title: 'Extended Cuts',
      detail: 'Finish 4 tracks over 3m 30s',
      howTo: 'Listen past 70% on 4 longer tracks (runtime 3:30 or above).',
      tier: 'rare',
      actionKind: 'play-long',
      actionLabel: 'Play Long Cuts',
      progress: Math.min(4, weekLongTracks),
      target: 4,
      progressLabel: `${Math.min(4, weekLongTracks)}/4`,
      completed: weekLongTracks >= 4,
    },
    {
      id: 'b-short-cuts',
      title: 'Quick Bangers',
      detail: 'Finish 4 tight tracks under 2m 45s',
      howTo: 'Spin 4 punchy cuts with runtime 2:45 or shorter.',
      tier: 'rare',
      actionKind: 'play-short',
      actionLabel: 'Play Short Cuts',
      progress: Math.min(4, weekShortTracks),
      target: 4,
      progressLabel: `${Math.min(4, weekShortTracks)}/4`,
      completed: weekShortTracks >= 4,
    },
    {
      id: 'b-repeat-3',
      title: 'On Repeat ×3',
      detail: 'Replay one favorite track 3 times',
      howTo: 'Run back any single track for 3 verified plays across the week.',
      tier: 'rare',
      actionKind: 'play-favorites',
      actionLabel: 'Play Favorites',
      progress: Math.min(3, weekRepeatBest),
      target: 3,
      progressLabel: `${Math.min(3, weekRepeatBest)}/3`,
      completed: weekRepeatBest >= 3,
    },
    {
      id: 'b-bar-jump',
      title: 'Timestamp Sniper',
      detail: 'Jump to 2 lyrics in Bar Finder',
      howTo: 'Search any verse in Bar Finder and click 2 matching lines to jump straight to that second.',
      tier: 'rare',
      actionKind: 'open-bar-finder',
      actionLabel: 'Open Bar Finder',
      progress: Math.min(2, barFinderJumps),
      target: 2,
      progressLabel: `${Math.min(2, barFinderJumps)}/2`,
      completed: barFinderJumps >= 2,
    },
    {
      id: 'b-weekend-6',
      title: 'Weekend Spin',
      detail: 'Log 6 plays on Saturday or Sunday',
      howTo: 'Finish 6 verified track plays during the weekend (Saturday or Sunday).',
      tier: 'rare',
      actionKind: 'play-shuffle',
      actionLabel: 'Spin Vault',
      progress: Math.min(6, weekWeekendPlays),
      target: 6,
      progressLabel: `${Math.min(6, weekWeekendPlays)}/6`,
      completed: weekWeekendPlays >= 6,
    },

    // ── GRAIL TIER (12 tiles) ──
    {
      id: 'b-mins-180',
      title: '3-Hour Tape',
      detail: 'Listen for 180 minutes this week',
      howTo: 'Log 3 full hours (180 minutes) of genuine Vault playback before Monday reset.',
      tier: 'grail',
      actionKind: 'play-shuffle',
      actionLabel: 'Start Session',
      progress: Math.min(180, weekMinutes),
      target: 180,
      progressLabel: `${Math.min(180, weekMinutes)}/180m`,
      completed: weekMinutes >= 180,
    },
    {
      id: 'b-plays-45',
      title: '45 Vault Spins',
      detail: 'Log 45 verified plays this week',
      howTo: 'Push your weekly rotation to 45 genuine verified listens.',
      tier: 'grail',
      actionKind: 'play-shuffle',
      actionLabel: 'Shuffle Vault',
      progress: Math.min(45, weekPlays),
      target: 45,
      progressLabel: `${Math.min(45, weekPlays)}/45`,
      completed: weekPlays >= 45,
    },
    {
      id: 'b-days-6',
      title: '6-Day Lock-In',
      detail: 'Stay active 6 days this week',
      howTo: 'Log listening activity on 6 out of 7 days this week.',
      tier: 'grail',
      actionKind: 'play-shuffle',
      actionLabel: 'Spin Today',
      progress: Math.min(6, weekActiveDays),
      target: 6,
      progressLabel: `${Math.min(6, weekActiveDays)}/6d`,
      completed: weekActiveDays >= 6,
    },
    {
      id: 'b-eras-7',
      title: '7 Eras Odyssey',
      detail: 'Play tracks from 7 distinct eras',
      howTo: 'Tour 7 separate eras across Juice WRLD\'s timeline in a single week.',
      tier: 'grail',
      actionKind: 'open-vault-map',
      actionLabel: 'Open Vault Map',
      progress: Math.min(7, weekEras.size),
      target: 7,
      progressLabel: `${Math.min(7, weekEras.size)}/7`,
      completed: weekEras.size >= 7,
    },
    {
      id: 'b-unreleased-15',
      title: 'Deep Vault Grail',
      detail: 'Log 15 unreleased / session plays',
      howTo: 'Finish 15 verified listens across leaked, unsurfaced, or studio session recordings.',
      tier: 'grail',
      actionKind: 'play-unreleased',
      actionLabel: 'Play Unreleased',
      progress: Math.min(15, weekUnreleased),
      target: 15,
      progressLabel: `${Math.min(15, weekUnreleased)}/15`,
      completed: weekUnreleased >= 15,
    },
    {
      id: 'b-lossless-10',
      title: 'Audiophile Gold',
      detail: 'Play 10 lossless FLAC/WAV masters',
      howTo: 'Complete 10 verified plays strictly on lossless audio files.',
      tier: 'grail',
      actionKind: 'play-lossless',
      actionLabel: 'Play Lossless',
      progress: Math.min(10, weekLosslessPlays),
      target: 10,
      progressLabel: `${Math.min(10, weekLosslessPlays)}/10`,
      completed: weekLosslessPlays >= 10,
    },
    {
      id: 'b-producers-6',
      title: '6 Beatmakers',
      detail: 'Hear beats from 6 distinct producers',
      howTo: 'Spin tracks credited to 6 different producers this week.',
      tier: 'grail',
      actionKind: 'open-vault-map',
      actionLabel: 'Explore Producers',
      progress: Math.min(6, weekProducers.size),
      target: 6,
      progressLabel: `${Math.min(6, weekProducers.size)}/6`,
      completed: weekProducers.size >= 6,
    },
    {
      id: 'b-era-loyalist-10',
      title: 'Era Devotee ×10',
      detail: 'Log 10 plays inside one single era',
      howTo: 'Complete 10 verified listens all within any single Juice WRLD era.',
      tier: 'grail',
      actionKind: 'open-vault-map',
      actionLabel: 'Pick an Era',
      progress: Math.min(10, weekEraDepth),
      target: 10,
      progressLabel: `${Math.min(10, weekEraDepth)}/10`,
      completed: weekEraDepth >= 10,
    },
    {
      id: 'b-vaultle-3',
      title: 'Vaultle Hat-Trick',
      detail: 'Win 3 Daily Vaultle games this week',
      howTo: 'Log 3 Daily Vaultle wins across any modes before Sunday night.',
      tier: 'grail',
      actionKind: 'open-vaultle',
      actionLabel: 'Play Vaultle',
      progress: Math.min(3, weekVaultleWins),
      target: 3,
      progressLabel: `${Math.min(3, weekVaultleWins)}/3`,
      completed: weekVaultleWins >= 3,
    },
    {
      id: 'b-grails-2',
      title: 'Double Grail Hunt',
      detail: 'Complete 2 Daily Grail Rolls this week',
      howTo: 'Roll and finish 70%+ of your Daily Grail track on 2 separate days this week.',
      tier: 'grail',
      actionKind: 'roll-grail',
      actionLabel: 'Roll Daily Grail',
      progress: Math.min(2, weekGrailsDone),
      target: 2,
      progressLabel: `${Math.min(2, weekGrailsDone)}/2`,
      completed: weekGrailsDone >= 2,
    },
    {
      id: 'b-cover-export',
      title: 'Pressing Plant',
      detail: 'Export a Tape Deck PNG cover/poster',
      howTo: 'Open 999 Tape Deck → Cover & Poster Studio and export a PNG cover or tracklist poster.',
      tier: 'grail',
      actionKind: 'open-mixtapes',
      actionLabel: 'Open Tape Studio',
      progress: Math.min(1, mixtapeCoverExports > 0 ? 1 : 0),
      target: 1,
      progressLabel: `${mixtapeCoverExports > 0 ? 1 : 0}/1`,
      completed: mixtapeCoverExports > 0,
    },
    {
      id: 'b-metro-max',
      title: 'Elite Producers',
      detail: 'Play 3 Metro Boomin or Max Lord cuts',
      howTo: 'Listen to 3 tracks produced by Metro Boomin or Max Lord (or tagged custom tracks).',
      tier: 'grail',
      actionKind: 'play-prod-max-lord',
      actionLabel: 'Play Producer Cuts',
      progress: Math.min(3, weekMetro + weekMaxLord + Math.min(1, weekTaggedPlays)),
      target: 3,
      progressLabel: `${Math.min(3, weekMetro + weekMaxLord + Math.min(1, weekTaggedPlays))}/3`,
      completed: weekMetro + weekMaxLord + Math.min(1, weekTaggedPlays) >= 3,
    },
  ];

  // Guaranteed balanced weekly hand: 12 Easy + 8 Rare + 4 Grail (24 tiles around center 999 FREE)
  const easyShuffled = deterministicShuffle(
    pool.filter((t) => t.tier === 'easy'),
    `vault-bingo-easy:${weekKey}`
  ).slice(0, 12);
  const rareShuffled = deterministicShuffle(
    pool.filter((t) => t.tier === 'rare'),
    `vault-bingo-rare:${weekKey}`
  ).slice(0, 8);
  const grailShuffled = deterministicShuffle(
    pool.filter((t) => t.tier === 'grail'),
    `vault-bingo-grail:${weekKey}`
  ).slice(0, 4);

  const picked24 = deterministicShuffle(
    [...easyShuffled, ...rareShuffled, ...grailShuffled],
    `vault-bingo-layout:${weekKey}`
  );

  const tiles: VaultBingoTile[] = [];
  let pIdx = 0;
  for (let i = 0; i < 25; i++) {
    if (i === 12) {
      tiles.push({
        index: 12,
        id: 'b-free-999',
        title: '999 FREE',
        detail: 'Center Vault Star — always stamped',
        howTo: 'Your free center anchor tile. Use it to complete Row 3, Column 3, or either Diagonal faster!',
        tier: 'easy',
        progress: 1,
        target: 1,
        progressLabel: 'FREE',
        completed: true,
        isFree: true,
      });
    } else {
      const item = picked24[pIdx++]!;
      tiles.push({ ...item, index: i });
    }
  }

  const mult = Math.max(1, questBingoXpMult);
  const blackoutXp = Math.round(BINGO_BLACKOUT_BASE_XP * mult);

  const lines: VaultBingoLine[] = BINGO_LINE_DEFS.map((def) => {
    const id = `${weekKey}:${def.key}`;
    const lineTiles = def.indices.map((idx) => tiles[idx]!);
    const completed = lineTiles.every((t) => Boolean(t?.completed));
    const claimed = Boolean(claimedBingoLines[id]);
    const rareCount = lineTiles.filter((t) => !t.isFree && t.tier === 'rare').length;
    const grailCount = lineTiles.filter((t) => !t.isFree && t.tier === 'grail').length;
    const rawLineXp =
      BINGO_LINE_BASE_XP + rareCount * BINGO_RARE_LINE_BONUS + grailCount * BINGO_GRAIL_LINE_BONUS;
    return {
      id,
      label: def.label,
      indices: def.indices,
      completed,
      claimed,
      xpReward: Math.round(rawLineXp * mult),
      rareCount,
      grailCount,
    };
  });

  const completedTilesCount = tiles.filter((t) => t.completed).length;
  const completedLinesCount = lines.filter((l) => l.completed).length;
  const claimableLinesCount = lines.filter((l) => l.completed && !l.claimed).length;
  const isBlackout = completedTilesCount === 25;
  const blackoutClaimed = bingoBlackoutWeeks.includes(weekKey);

  // ── 16-BOSS ROTATING WEEKLY BOSS MILESTONE (1,050–1,250 Base XP, 16-week zero-repeat) ──
  const bossPool: Array<{
    id: string;
    title: string;
    subtitle: string;
    baseXp: number;
    objectives: WeeklyBossObjective[];
  }> = [
    {
      id: 'boss-studio-titan',
      title: 'The Studio Titan',
      subtitle: 'Log 4 hours of playback and 40 verified plays across the week.',
      baseXp: 1150,
      objectives: [
        { label: 'Listening Time', current: Math.min(240, weekMinutes), target: 240, unit: 'min', completed: weekMinutes >= 240 },
        { label: 'Verified Plays', current: Math.min(40, weekPlays), target: 40, unit: 'plays', completed: weekPlays >= 40 },
      ],
    },
    {
      id: 'boss-era-emperor',
      title: 'Chronicle Emperor',
      subtitle: 'Journey across 6 Juice WRLD eras and spin 30 unique tracks.',
      baseXp: 1100,
      objectives: [
        { label: 'Distinct Eras', current: Math.min(6, weekEras.size), target: 6, unit: 'eras', completed: weekEras.size >= 6 },
        { label: 'Unique Tracks', current: Math.min(30, weekUniqueTracks), target: 30, unit: 'tracks', completed: weekUniqueTracks >= 30 },
      ],
    },
    {
      id: 'boss-vault-raider',
      title: 'Deep Vault Raider',
      subtitle: 'Complete 20 unreleased plays and finish 2 Daily Grail Rolls.',
      baseXp: 1200,
      objectives: [
        { label: 'Unreleased Cuts', current: Math.min(20, weekUnreleased), target: 20, unit: 'cuts', completed: weekUnreleased >= 20 },
        { label: 'Daily Grails Done', current: Math.min(2, weekGrailsDone), target: 2, unit: 'grails', completed: weekGrailsDone >= 2 },
      ],
    },
    {
      id: 'boss-iron-streak',
      title: 'Iron 7-Day Lock',
      subtitle: 'Stay active 6 days this week and log 180+ listening minutes.',
      baseXp: 1150,
      objectives: [
        { label: 'Active Days', current: Math.min(6, weekActiveDays), target: 6, unit: 'days', completed: weekActiveDays >= 6 },
        { label: 'Weekly Minutes', current: Math.min(180, weekMinutes), target: 180, unit: 'min', completed: weekMinutes >= 180 },
      ],
    },
    {
      id: 'boss-bingo-architect',
      title: 'Grid Mastermind',
      subtitle: 'Complete 3 Bingo lines and stamp at least 14 squares.',
      baseXp: 1250,
      objectives: [
        { label: 'Bingo Lines', current: Math.min(3, completedLinesCount), target: 3, unit: 'lines', completed: completedLinesCount >= 3 },
        { label: 'Squares Stamped', current: Math.min(14, completedTilesCount), target: 14, unit: 'tiles', completed: completedTilesCount >= 14 },
      ],
    },
    {
      id: 'boss-audiophile',
      title: 'Master Tape Purist',
      subtitle: 'Spin 15 lossless masters and complete 15 synced-lyrics plays.',
      baseXp: 1100,
      objectives: [
        { label: 'Lossless Masters', current: Math.min(15, weekLosslessPlays), target: 15, unit: 'FLAC/WAV', completed: weekLosslessPlays >= 15 },
        { label: 'Synced .LRC Plays', current: Math.min(15, weekSyncedLyricsPlays), target: 15, unit: 'tracks', completed: weekSyncedLyricsPlays >= 15 },
      ],
    },
    {
      id: 'boss-midnight-syndicate',
      title: 'Midnight Syndicate Boss',
      subtitle: 'Log 12 after-hours plays (10 PM–5 AM) and 35 total plays.',
      baseXp: 1150,
      objectives: [
        { label: 'After-Hours Plays', current: Math.min(12, weekLateNight), target: 12, unit: 'plays', completed: weekLateNight >= 12 },
        { label: 'Total Plays', current: Math.min(35, weekPlays), target: 35, unit: 'plays', completed: weekPlays >= 35 },
      ],
    },
    {
      id: 'boss-producer-connoisseur',
      title: 'Boardroom Producer Boss',
      subtitle: 'Hear beats from 8 distinct producers and play 25 unique songs.',
      baseXp: 1100,
      objectives: [
        { label: 'Distinct Producers', current: Math.min(8, weekProducers.size), target: 8, unit: 'producers', completed: weekProducers.size >= 8 },
        { label: 'Unique Tracks', current: Math.min(25, weekUniqueTracks), target: 25, unit: 'tracks', completed: weekUniqueTracks >= 25 },
      ],
    },
    {
      id: 'boss-vaultle-champion',
      title: '999 Trivia Sovereign',
      subtitle: 'Play 4 Daily Vaultle challenges and log 25 verified plays.',
      baseXp: 1150,
      objectives: [
        { label: 'Daily Vaultle Rounds', current: Math.min(4, weekVaultlePlayed), target: 4, unit: 'rounds', completed: weekVaultlePlayed >= 4 },
        { label: 'Verified Plays', current: Math.min(25, weekPlays), target: 25, unit: 'plays', completed: weekPlays >= 25 },
      ],
    },
    {
      id: 'boss-tempo-overlord',
      title: 'Velocity & Mood Overlord',
      subtitle: 'Finish 10 high-BPM rush cuts (140+) and 6 mellow cuts (<=115 BPM).',
      baseXp: 1100,
      objectives: [
        { label: '140+ BPM Cuts', current: Math.min(10, weekHighBpm), target: 10, unit: 'cuts', completed: weekHighBpm >= 10 },
        { label: 'Mellow Cuts', current: Math.min(6, weekChillBpm), target: 6, unit: 'cuts', completed: weekChillBpm >= 6 },
      ],
    },
    {
      id: 'boss-marathon-peak',
      title: 'Single-Day Marathon',
      subtitle: 'Hit 90 listening minutes in a single day and 50 plays all week.',
      baseXp: 1200,
      objectives: [
        { label: 'Best Single Day', current: Math.min(90, weekBestDayMinutes), target: 90, unit: 'min', completed: weekBestDayMinutes >= 90 },
        { label: 'Weekly Plays', current: Math.min(50, weekPlays), target: 50, unit: 'plays', completed: weekPlays >= 50 },
      ],
    },
    {
      id: 'boss-era-devotion',
      title: 'Era Citadel',
      subtitle: 'Complete 20 plays inside one signature era and 200 total minutes.',
      baseXp: 1150,
      objectives: [
        { label: 'Single-Era Depth', current: Math.min(20, weekEraDepth), target: 20, unit: 'plays', completed: weekEraDepth >= 20 },
        { label: 'Weekly Minutes', current: Math.min(200, weekMinutes), target: 200, unit: 'min', completed: weekMinutes >= 200 },
      ],
    },
    {
      id: 'boss-tape-executive',
      title: 'Executive Producer',
      subtitle: 'Build a custom mixtape, save 2 lyric quotes, and log 30 plays.',
      baseXp: 1200,
      objectives: [
        { label: 'Mixtape Saved', current: Math.min(1, weekMixtapes), target: 1, unit: 'tape', completed: weekMixtapes >= 1 },
        { label: 'Lyric Quotes', current: Math.min(2, weekQuotes), target: 2, unit: 'quotes', completed: weekQuotes >= 2 },
        { label: 'Verified Plays', current: Math.min(30, weekPlays), target: 30, unit: 'plays', completed: weekPlays >= 30 },
      ],
    },
    {
      id: 'boss-dual-catalog',
      title: 'Two Worlds Archive',
      subtitle: 'Play 15 released catalog classics and 15 unreleased vault gems.',
      baseXp: 1150,
      objectives: [
        { label: 'Released Classics', current: Math.min(15, weekReleased), target: 15, unit: 'tracks', completed: weekReleased >= 15 },
        { label: 'Unreleased Gems', current: Math.min(15, weekUnreleased), target: 15, unit: 'cuts', completed: weekUnreleased >= 15 },
      ],
    },
    {
      id: 'boss-favorites-royalty',
      title: 'Crown Collection Boss',
      subtitle: 'Spin 15 favorited tracks and replay one anthem 5 times this week.',
      baseXp: 1100,
      objectives: [
        { label: 'Favorited Plays', current: Math.min(15, weekFavoritePlays), target: 15, unit: 'plays', completed: weekFavoritePlays >= 15 },
        { label: 'Top Repeat', current: Math.min(5, weekRepeatBest), target: 5, unit: 'spins', completed: weekRepeatBest >= 5 },
      ],
    },
    {
      id: 'boss-grand-collector',
      title: '999 Grand Collector',
      subtitle: 'Stamp 12 Bingo tiles, complete 35 plays, and play 4 active days.',
      baseXp: 1250,
      objectives: [
        { label: 'Bingo Tiles', current: Math.min(12, completedTilesCount), target: 12, unit: 'tiles', completed: completedTilesCount >= 12 },
        { label: 'Verified Plays', current: Math.min(35, weekPlays), target: 35, unit: 'plays', completed: weekPlays >= 35 },
        { label: 'Active Days', current: Math.min(4, weekActiveDays), target: 4, unit: 'days', completed: weekActiveDays >= 4 },
      ],
    },
  ];

  const weekSerial = getIsoWeekSerial(now);
  const bossCycle = Math.floor(Math.max(0, weekSerial) / bossPool.length);
  const bossSlot = ((weekSerial % bossPool.length) + bossPool.length) % bossPool.length;
  const shuffledBosses = deterministicShuffle(bossPool, `weekly-boss-cycle:${bossCycle}`);
  const pickedBoss = shuffledBosses[bossSlot] ?? bossPool[0]!;
  const bossCompleted = pickedBoss.objectives.every((o) => o.completed);
  const bossProgressPct = Math.round(
    (pickedBoss.objectives.reduce((sum, o) => sum + Math.min(1, o.current / Math.max(1, o.target)), 0) /
      Math.max(1, pickedBoss.objectives.length)) *
      100
  );
  const bossMilestone: WeeklyBossMilestone = {
    weekKey,
    id: `${weekKey}:${pickedBoss.id}`,
    title: pickedBoss.title,
    subtitle: pickedBoss.subtitle,
    objectives: pickedBoss.objectives,
    progressPct: bossProgressPct,
    completed: bossCompleted,
    claimed: Boolean(claimedBossWeeks[weekKey]),
    xpReward: Math.round(pickedBoss.baseXp * mult),
  };

  return {
    weekKey,
    tiles,
    completedTilesCount,
    lines,
    completedLinesCount,
    claimableLinesCount,
    isBlackout,
    blackoutClaimed,
    blackoutXpReward: blackoutXp,
    bossMilestone,
  };
}

/**
 * Picks a curated forgotten/unheard Daily Grail track from the local library.
 * Prioritizes 0-play tracks first, then lowest playCount tracks, seeded deterministically by dateKey + salt.
 */
export function selectDailyGrailTrack(
  tracks: AudioTrack[],
  trackPlays: Record<string, number>,
  dateKey = getLocalDateKey(),
  excludeTrackIds: string[] = []
): AudioTrack | null {
  if (tracks.length === 0) return null;
  const excludeSet = new Set(excludeTrackIds);
  const eligible = tracks.filter((t) => !excludeSet.has(t.id));
  const pool = eligible.length > 0 ? eligible : tracks;

  const unheard = pool.filter((t) => (trackPlays[t.id] ?? t.playCount ?? 0) === 0);
  let candidates: AudioTrack[];
  if (unheard.length > 0) {
    candidates = unheard;
  } else {
    const sorted = [...pool].sort(
      (a, b) => (trackPlays[a.id] ?? a.playCount ?? 0) - (trackPlays[b.id] ?? b.playCount ?? 0)
    );
    const sliceLen = Math.max(1, Math.min(25, Math.ceil(sorted.length * 0.25)));
    candidates = sorted.slice(0, sliceLen);
  }

  const idx = hashSeed(`daily-grail:${dateKey}:${candidates.length}`) % candidates.length;
  return candidates[idx] ?? candidates[0] ?? null;
}
