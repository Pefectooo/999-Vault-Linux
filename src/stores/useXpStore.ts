import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { getLocalDateKey, getStreakShieldStatus } from '../utils/statsHelpers';
import {
  computeActivePerkModifiers,
  computeSessionComboMultiplier,
  computeSpentPerkPoints,
  computeTotalPerkPoints,
  getNewlyUnlockedItemsBetweenLevels,
  getPrestigeLevelRequirement,
  MAX_PRESTIGE_LEVEL,
  PRESTIGE_ROMAN,
  VAULT_PERK_DEFINITIONS,
  type LevelProgressInfo,
} from '../utils/xpEngine';
import { DAILY_GRAIL_BASE_XP, selectDailyGrailTrack } from '../utils/vaultBingoEngine';
import type {
  ArenaModeStats,
  AudioTrack,
  CustomMixtape,
  DailyGrailRollRecord,
  LevelUpCelebration,
  LiveXpToast,
  SavedLyricQuote,
  SavedTierList,
  SavedTournamentRecord,
  TrophyUnlockToast,
  UnlockableKind,
  VaultAchievement,
  VaultArenaModeId,
  VaultPerkId,
  VaultQuest,
  XpEventSource,
  XpLedgerEntry,
  XpProfileData,
} from '../types';

function createEmptyArenaModeStats(): ArenaModeStats {
  return {
    gamesPlayed: 0,
    gamesWon: 0,
    highScore: 0,
    bestCombo: 0,
    totalCorrect: 0,
    totalXpEarned: 0,
    lastPlayedAt: null,
  };
}

function createEmptyArenaStats(): Record<VaultArenaModeId, ArenaModeStats> {
  return {
    'lyric-fill': createEmptyArenaModeStats(),
    'era-clash': createEmptyArenaModeStats(),
    'speed-blitz': createEmptyArenaModeStats(),
  };
}

const EMPTY_XP_PROFILE: XpProfileData = {
  version: 3,
  claimedQuestIds: {},
  xpLedger: [],
  topGrailIds: [],
  savedQuotes: [],
  dailyGoalRewardedDates: [],
  collectorHandle: '999 Collector',
  prestigeLevel: 0,
  prestigeHistory: [],
  equippedTitleId: 'title-initiate',
  equippedFrameId: 'frame-obsidian',
  equippedAuraId: 'aura-default',
  dailyBoosterLastDateKey: null,
  dailyBoosterExpiresAt: null,
  bonusBoosterXp: 0,
  streakShieldDates: [],
  streakShieldAutoProtect: true,
  pinnedAchievementIds: [],
  seenUnlockedAchievementIds: [],
  lastCelebratedLevel: null,
  arenaStats: createEmptyArenaStats(),
  savedTournaments: [],
  savedTierLists: [],
  passportExportCount: 0,
  dataExportCount: 0,
  // v3 endgame & studio fields
  perkRanks: {},
  claimedBingoLines: {},
  bingoBlackoutWeeks: [],
  claimedBossWeeks: {},
  dailyGrailRolls: {},
  customMixtapes: [],
  mixtapeCoverExports: 0,
  barFinderSearches: 0,
  barFinderJumps: 0,
  ambientMinutes: 0,
  ambientSessionsStarted: 0,
  stemZipExports: 0,
  xpResetBaseline: 0,
  progressionResetAt: null,
};

const SESSION_COMBO_TIMEOUT_MS = 45 * 60 * 1000;

interface XpStoreState extends XpProfileData {
  hydrated: boolean;
  // Ephemeral live session & HUD notification state
  sessionComboCount: number;
  sessionLastPlayAt: number | null;
  liveXpToasts: LiveXpToast[];
  trophyUnlockToasts: TrophyUnlockToast[];
  levelUpBanner: LevelUpCelebration | null;
  baselineInitialized: boolean;

  hydrate: () => Promise<void>;
  persist: () => Promise<void>;

  logXpEvent: (
    source: XpEventSource,
    xp: number,
    label: string,
    detail?: string,
    opts?: { multiplierText?: string; addToBonusPool?: number; silentToast?: boolean }
  ) => void;
  claimQuest: (quest: VaultQuest) => boolean;
  recordDailyGoalReachedIfNew: (dateKey: string, goalMinutes: number) => boolean;
  setTopGrailIds: (ids: string[]) => void;
  toggleGrailTrack: (trackId: string) => 'added' | 'removed' | 'full';
  saveLyricQuote: (input: Omit<SavedLyricQuote, 'id' | 'createdAt'>) => SavedLyricQuote;
  deleteLyricQuote: (quoteId: string) => void;

  // Major Update v2 actions
  registerVerifiedPlayCombo: (nowMs?: number) => {
    comboCount: number;
    comboMultiplier: number;
    boosterActive: boolean;
  };
  isDailyBoosterActive: (nowMs?: number) => boolean;
  activateDailyBooster: (now?: Date) => boolean;
  useStreakShieldForDate: (
    dateKey: string,
    dailyActivity: Record<string, { seconds: number; plays: number }>,
    now?: Date
  ) => boolean;
  setStreakShieldAutoProtect: (enabled: boolean) => void;
  ascendPrestige: (currentLevel: number, currentTotalXp: number) => boolean;
  setCollectorHandle: (handle: string) => void;
  equipUnlockable: (kind: UnlockableKind, itemId: string) => void;
  togglePinnedAchievement: (achievementId: string) => 'pinned' | 'unpinned' | 'full';
  recordArenaRun: (input: {
    mode: VaultArenaModeId;
    won: boolean;
    score: number;
    combo: number;
    correctCount: number;
    baseXp: number;
  }) => { earnedXp: number; isNewHighScore: boolean };
  saveTournamentResult: (
    input: Omit<SavedTournamentRecord, 'id' | 'completedAt'>
  ) => SavedTournamentRecord;
  saveTierList: (
    input: Omit<SavedTierList, 'id' | 'updatedAt'> & { id?: string }
  ) => SavedTierList;
  deleteTierList: (id: string) => void;
  recordPassportExport: () => void;
  recordDataExport: () => void;
  // v3 endgame & studio actions
  investPerkPoint: (perkId: VaultPerkId, currentLevel: number) => boolean;
  resetAllPerks: () => void;
  claimBingoLine: (lineId: string, label: string, xpReward: number) => boolean;
  claimBingoBlackout: (weekKey: string, xpReward: number) => boolean;
  claimWeeklyBoss: (weekKey: string, title: string, xpReward: number) => boolean;
  rollDailyGrail: (
    tracks: AudioTrack[],
    trackPlays: Record<string, number>,
    now?: Date
  ) => DailyGrailRollRecord | null;
  completeDailyGrailIfMatched: (trackId: string, now?: Date) => boolean;
  saveCustomMixtape: (
    input: Omit<CustomMixtape, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => CustomMixtape;
  deleteCustomMixtape: (id: string) => void;
  recordMixtapeCoverExport: () => void;
  recordBarFinderSearch: () => void;
  recordBarFinderJump: () => void;
  recordAmbientSessionStart: () => void;
  addAmbientMinutes: (minutes: number) => void;
  recordStemZipExport: () => void;
  syncProgressionAndNotify: (
    achievements: VaultAchievement[],
    levelInfo: LevelProgressInfo
  ) => void;
  dismissLiveXpToast: (id: string) => void;
  dismissTrophyToast: (id: string) => void;
  dismissLevelUpBanner: () => void;
  resetXpProfile: (opts?: {
    baselinePassiveXp?: number;
    preserveCollections?: boolean;
  }) => Promise<void>;
}

let xpPersistTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleXpPersist(fn: () => Promise<void>): void {
  if (xpPersistTimer) clearTimeout(xpPersistTimer);
  xpPersistTimer = setTimeout(() => {
    void fn();
    xpPersistTimer = null;
  }, 250);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function mergeArenaStats(
  raw: Partial<Record<VaultArenaModeId, Partial<ArenaModeStats>>> | undefined
): Record<VaultArenaModeId, ArenaModeStats> {
  const base = createEmptyArenaStats();
  if (!raw || typeof raw !== 'object') return base;
  for (const mode of ['lyric-fill', 'era-clash', 'speed-blitz'] as VaultArenaModeId[]) {
    const incoming = raw[mode];
    if (!incoming || typeof incoming !== 'object') continue;
    base[mode] = {
      gamesPlayed: typeof incoming.gamesPlayed === 'number' ? incoming.gamesPlayed : 0,
      gamesWon: typeof incoming.gamesWon === 'number' ? incoming.gamesWon : 0,
      highScore: typeof incoming.highScore === 'number' ? incoming.highScore : 0,
      bestCombo: typeof incoming.bestCombo === 'number' ? incoming.bestCombo : 0,
      totalCorrect: typeof incoming.totalCorrect === 'number' ? incoming.totalCorrect : 0,
      totalXpEarned: typeof incoming.totalXpEarned === 'number' ? incoming.totalXpEarned : 0,
      lastPlayedAt: typeof incoming.lastPlayedAt === 'number' ? incoming.lastPlayedAt : null,
    };
  }
  return base;
}

export const useXpStore = create<XpStoreState>((set, get) => ({
  ...EMPTY_XP_PROFILE,
  hydrated: false,
  sessionComboCount: 0,
  sessionLastPlayAt: null,
  liveXpToasts: [],
  trophyUnlockToasts: [],
  levelUpBanner: null,
  baselineInitialized: false,

  hydrate: async () => {
    const saved = await vaultApi.storage.read<Partial<XpProfileData> | null>('xp-profile', null);
    if (!saved || typeof saved !== 'object') {
      set({
        ...EMPTY_XP_PROFILE,
        arenaStats: createEmptyArenaStats(),
        hydrated: true,
        baselineInitialized: false,
      });
      return;
    }
    set({
      version: 2,
      claimedQuestIds:
        saved.claimedQuestIds && typeof saved.claimedQuestIds === 'object'
          ? { ...saved.claimedQuestIds }
          : {},
      xpLedger: Array.isArray(saved.xpLedger) ? saved.xpLedger.slice(0, 200) : [],
      topGrailIds: Array.isArray(saved.topGrailIds)
        ? saved.topGrailIds.filter((id): id is string => typeof id === 'string').slice(0, 5)
        : [],
      savedQuotes: Array.isArray(saved.savedQuotes) ? saved.savedQuotes.slice(0, 100) : [],
      dailyGoalRewardedDates: Array.isArray(saved.dailyGoalRewardedDates)
        ? saved.dailyGoalRewardedDates.slice(-60)
        : [],
      collectorHandle:
        typeof saved.collectorHandle === 'string' && saved.collectorHandle.trim()
          ? saved.collectorHandle.trim().slice(0, 28)
          : '999 Collector',
      prestigeLevel:
        typeof saved.prestigeLevel === 'number' && Number.isFinite(saved.prestigeLevel)
          ? Math.max(0, Math.min(MAX_PRESTIGE_LEVEL, Math.floor(saved.prestigeLevel)))
          : 0,
      prestigeHistory: Array.isArray(saved.prestigeHistory) ? saved.prestigeHistory.slice(0, 20) : [],
      equippedTitleId:
        typeof saved.equippedTitleId === 'string' && saved.equippedTitleId
          ? saved.equippedTitleId
          : 'title-initiate',
      equippedFrameId:
        typeof saved.equippedFrameId === 'string' && saved.equippedFrameId
          ? saved.equippedFrameId
          : 'frame-obsidian',
      equippedAuraId:
        typeof saved.equippedAuraId === 'string' && saved.equippedAuraId
          ? saved.equippedAuraId
          : 'aura-default',
      dailyBoosterLastDateKey:
        typeof saved.dailyBoosterLastDateKey === 'string' ? saved.dailyBoosterLastDateKey : null,
      dailyBoosterExpiresAt:
        typeof saved.dailyBoosterExpiresAt === 'number' ? saved.dailyBoosterExpiresAt : null,
      bonusBoosterXp:
        typeof saved.bonusBoosterXp === 'number' && Number.isFinite(saved.bonusBoosterXp)
          ? Math.max(0, Math.round(saved.bonusBoosterXp))
          : 0,
      streakShieldDates: Array.isArray(saved.streakShieldDates)
        ? saved.streakShieldDates.filter((d): d is string => typeof d === 'string').slice(-60)
        : [],
      streakShieldAutoProtect:
        typeof saved.streakShieldAutoProtect === 'boolean' ? saved.streakShieldAutoProtect : true,
      pinnedAchievementIds: Array.isArray(saved.pinnedAchievementIds)
        ? saved.pinnedAchievementIds.filter((id): id is string => typeof id === 'string').slice(0, 9)
        : [],
      seenUnlockedAchievementIds: Array.isArray(saved.seenUnlockedAchievementIds)
        ? saved.seenUnlockedAchievementIds.filter((id): id is string => typeof id === 'string')
        : [],
      lastCelebratedLevel:
        typeof saved.lastCelebratedLevel === 'number' && Number.isFinite(saved.lastCelebratedLevel)
          ? saved.lastCelebratedLevel
          : null,
      arenaStats: mergeArenaStats(saved.arenaStats),
      savedTournaments: Array.isArray(saved.savedTournaments)
        ? saved.savedTournaments.slice(0, 50)
        : [],
      savedTierLists: Array.isArray(saved.savedTierLists) ? saved.savedTierLists.slice(0, 20) : [],
      passportExportCount:
        typeof saved.passportExportCount === 'number' ? Math.max(0, saved.passportExportCount) : 0,
      dataExportCount:
        typeof saved.dataExportCount === 'number' ? Math.max(0, saved.dataExportCount) : 0,
      perkRanks:
        saved.perkRanks && typeof saved.perkRanks === 'object' ? { ...saved.perkRanks } : {},
      claimedBingoLines:
        saved.claimedBingoLines && typeof saved.claimedBingoLines === 'object'
          ? { ...saved.claimedBingoLines }
          : {},
      bingoBlackoutWeeks: Array.isArray(saved.bingoBlackoutWeeks)
        ? saved.bingoBlackoutWeeks.filter((w): w is string => typeof w === 'string').slice(-52)
        : [],
      claimedBossWeeks:
        saved.claimedBossWeeks && typeof saved.claimedBossWeeks === 'object'
          ? { ...saved.claimedBossWeeks }
          : {},
      dailyGrailRolls:
        saved.dailyGrailRolls && typeof saved.dailyGrailRolls === 'object'
          ? { ...saved.dailyGrailRolls }
          : {},
      customMixtapes: Array.isArray(saved.customMixtapes) ? saved.customMixtapes.slice(0, 40) : [],
      mixtapeCoverExports:
        typeof saved.mixtapeCoverExports === 'number' ? Math.max(0, saved.mixtapeCoverExports) : 0,
      barFinderSearches:
        typeof saved.barFinderSearches === 'number' ? Math.max(0, saved.barFinderSearches) : 0,
      barFinderJumps:
        typeof saved.barFinderJumps === 'number' ? Math.max(0, saved.barFinderJumps) : 0,
      ambientMinutes:
        typeof saved.ambientMinutes === 'number' && Number.isFinite(saved.ambientMinutes)
          ? Math.max(0, saved.ambientMinutes)
          : 0,
      ambientSessionsStarted:
        typeof saved.ambientSessionsStarted === 'number'
          ? Math.max(0, saved.ambientSessionsStarted)
          : 0,
      stemZipExports:
        typeof saved.stemZipExports === 'number' && Number.isFinite(saved.stemZipExports)
          ? Math.max(0, Math.floor(saved.stemZipExports))
          : 0,
      xpResetBaseline:
        typeof saved.xpResetBaseline === 'number' && Number.isFinite(saved.xpResetBaseline)
          ? Math.max(0, Math.round(saved.xpResetBaseline))
          : 0,
      progressionResetAt:
        typeof saved.progressionResetAt === 'number' && Number.isFinite(saved.progressionResetAt)
          ? saved.progressionResetAt
          : null,
      hydrated: true,
      baselineInitialized: false,
    });
  },

  persist: async () => {
    const s = get();
    const payload: XpProfileData = {
      version: 3,
      claimedQuestIds: s.claimedQuestIds,
      xpLedger: s.xpLedger.slice(0, 200),
      topGrailIds: s.topGrailIds.slice(0, 5),
      savedQuotes: s.savedQuotes.slice(0, 100),
      dailyGoalRewardedDates: s.dailyGoalRewardedDates.slice(-60),
      collectorHandle: s.collectorHandle,
      prestigeLevel: s.prestigeLevel,
      prestigeHistory: s.prestigeHistory.slice(0, 30),
      equippedTitleId: s.equippedTitleId,
      equippedFrameId: s.equippedFrameId,
      equippedAuraId: s.equippedAuraId,
      dailyBoosterLastDateKey: s.dailyBoosterLastDateKey,
      dailyBoosterExpiresAt: s.dailyBoosterExpiresAt,
      bonusBoosterXp: s.bonusBoosterXp,
      streakShieldDates: s.streakShieldDates.slice(-90),
      streakShieldAutoProtect: s.streakShieldAutoProtect,
      pinnedAchievementIds: s.pinnedAchievementIds.slice(0, 9),
      seenUnlockedAchievementIds: s.seenUnlockedAchievementIds.slice(0, 600),
      lastCelebratedLevel: s.lastCelebratedLevel,
      arenaStats: s.arenaStats,
      savedTournaments: s.savedTournaments.slice(0, 50),
      savedTierLists: s.savedTierLists.slice(0, 20),
      passportExportCount: s.passportExportCount,
      dataExportCount: s.dataExportCount,
      perkRanks: s.perkRanks,
      claimedBingoLines: s.claimedBingoLines,
      bingoBlackoutWeeks: s.bingoBlackoutWeeks.slice(-52),
      claimedBossWeeks: s.claimedBossWeeks ?? {},
      dailyGrailRolls: s.dailyGrailRolls,
      customMixtapes: s.customMixtapes.slice(0, 40),
      mixtapeCoverExports: s.mixtapeCoverExports,
      barFinderSearches: s.barFinderSearches,
      barFinderJumps: s.barFinderJumps,
      ambientMinutes: Math.round(s.ambientMinutes * 10) / 10,
      ambientSessionsStarted: s.ambientSessionsStarted,
      stemZipExports: s.stemZipExports ?? 0,
      xpResetBaseline: s.xpResetBaseline ?? 0,
      progressionResetAt: s.progressionResetAt ?? null,
    };
    await vaultApi.storage.write('xp-profile', payload);
  },

  logXpEvent: (source, xp, label, detail, opts) => {
    const safeXp = Math.round(xp);
    if (!Number.isFinite(safeXp) || safeXp <= 0) return;
    const entry: XpLedgerEntry = {
      id: makeId('xp'),
      source,
      xp: safeXp,
      label,
      detail,
      timestamp: Date.now(),
    };
    const toastId = makeId('xpt');
    const toast: LiveXpToast = {
      id: toastId,
      xp: safeXp,
      label,
      detail,
      source,
      multiplierText: opts?.multiplierText,
    };
    const addBonus = opts?.addToBonusPool ? Math.max(0, Math.round(opts.addToBonusPool)) : 0;

    set((s) => ({
      xpLedger: [entry, ...s.xpLedger].slice(0, 200),
      bonusBoosterXp: s.bonusBoosterXp + addBonus,
      liveXpToasts: opts?.silentToast ? s.liveXpToasts : [...s.liveXpToasts.slice(-2), toast],
    }));

    if (!opts?.silentToast && typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().dismissLiveXpToast(toastId);
      }, 3600);
    }

    scheduleXpPersist(() => get().persist());
  },

  claimQuest: (quest) => {
    if (!quest.completed) return false;
    const state = get();
    if (state.claimedQuestIds[quest.id]) return false;

    const perkMods = computeActivePerkModifiers(state.perkRanks);
    const perkScaledXp = Math.round(quest.xpReward * perkMods.questBingoXpMult);
    const boosterActive = state.isDailyBoosterActive();
    const bonusXp = boosterActive ? perkScaledXp : 0;
    const totalShownXp = perkScaledXp + bonusXp;

    const entry: XpLedgerEntry = {
      id: makeId('xpq'),
      source: 'quest',
      xp: totalShownXp,
      label: `${quest.cadence === 'daily' ? 'Daily Quest' : 'Weekly Challenge'}: ${quest.title}`,
      detail: boosterActive ? `${quest.progressLabel} · 2x Overdrive` : quest.progressLabel,
      timestamp: Date.now(),
    };
    const toastId = makeId('xpt');

    set((s) => ({
      claimedQuestIds: {
        ...s.claimedQuestIds,
        [quest.id]: {
          xp: perkScaledXp,
          claimedAt: Date.now(),
          title: quest.title,
        },
      },
      bonusBoosterXp: s.bonusBoosterXp + bonusXp,
      xpLedger: [entry, ...s.xpLedger].slice(0, 200),
      liveXpToasts: [
        ...s.liveXpToasts.slice(-2),
        {
          id: toastId,
          xp: totalShownXp,
          label: `Quest Claimed · ${quest.title}`,
          detail: quest.progressLabel,
          source: 'quest',
          multiplierText: boosterActive
            ? '2x Overdrive'
            : perkMods.questBingoXpMult > 1
              ? `+${Math.round((perkMods.questBingoXpMult - 1) * 100)}% Perk`
              : undefined,
        },
      ],
    }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => get().dismissLiveXpToast(toastId), 3800);
    }
    scheduleXpPersist(() => get().persist());
    return true;
  },

  recordDailyGoalReachedIfNew: (dateKey, goalMinutes) => {
    const state = get();
    if (state.dailyGoalRewardedDates.includes(dateKey)) return false;
    const boosterActive = state.isDailyBoosterActive();
    const bonusXp = boosterActive ? 80 : 0;
    const entry: XpLedgerEntry = {
      id: makeId('xpg'),
      source: 'daily-goal',
      xp: 80 + bonusXp,
      label: 'Daily Listening Goal Reached',
      detail: `${goalMinutes} min target met (${dateKey})`,
      timestamp: Date.now(),
    };
    const toastId = makeId('xpt');
    set((s) => ({
      dailyGoalRewardedDates: [...s.dailyGoalRewardedDates, dateKey].slice(-60),
      bonusBoosterXp: s.bonusBoosterXp + bonusXp,
      xpLedger: [entry, ...s.xpLedger].slice(0, 200),
      liveXpToasts: [
        ...s.liveXpToasts.slice(-2),
        {
          id: toastId,
          xp: 80 + bonusXp,
          label: 'Daily Listening Goal Met',
          detail: `${goalMinutes} min target`,
          source: 'daily-goal',
          multiplierText: boosterActive ? '2x Overdrive' : undefined,
        },
      ],
    }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => get().dismissLiveXpToast(toastId), 4000);
    }
    scheduleXpPersist(() => get().persist());
    return true;
  },

  setTopGrailIds: (ids) => {
    const deduped: string[] = [];
    for (const id of ids) {
      if (typeof id === 'string' && id && !deduped.includes(id)) {
        deduped.push(id);
        if (deduped.length >= 5) break;
      }
    }
    set({ topGrailIds: deduped });
    scheduleXpPersist(() => get().persist());
  },

  toggleGrailTrack: (trackId) => {
    const current = get().topGrailIds;
    if (current.includes(trackId)) {
      set({ topGrailIds: current.filter((id) => id !== trackId) });
      scheduleXpPersist(() => get().persist());
      return 'removed';
    }
    if (current.length >= 5) {
      return 'full';
    }
    set({ topGrailIds: [...current, trackId] });
    scheduleXpPersist(() => get().persist());
    return 'added';
  },

  saveLyricQuote: (input) => {
    const quote: SavedLyricQuote = {
      ...input,
      id: makeId('quote'),
      createdAt: Date.now(),
    };
    set((s) => ({
      savedQuotes: [quote, ...s.savedQuotes].slice(0, 100),
    }));
    get().logXpEvent(
      'quote-card',
      10,
      `Saved Lyric Quote · ${input.title}`,
      input.lines[0]?.slice(0, 48)
    );
    return quote;
  },

  deleteLyricQuote: (quoteId) => {
    set((s) => ({
      savedQuotes: s.savedQuotes.filter((q) => q.id !== quoteId),
    }));
    scheduleXpPersist(() => get().persist());
  },

  registerVerifiedPlayCombo: (nowMs = Date.now()) => {
    const s = get();
    const perkMods = computeActivePerkModifiers(s.perkRanks);
    const expired =
      s.sessionLastPlayAt === null || nowMs - s.sessionLastPlayAt > SESSION_COMBO_TIMEOUT_MS;
    const nextCombo = expired ? 1 : s.sessionComboCount + 1;
    set({
      sessionComboCount: nextCombo,
      sessionLastPlayAt: nowMs,
    });
    return {
      comboCount: nextCombo,
      comboMultiplier: computeSessionComboMultiplier(nextCombo, perkMods.sessionComboMaxMult),
      boosterActive: s.isDailyBoosterActive(nowMs),
    };
  },

  isDailyBoosterActive: (nowMs = Date.now()) => {
    const exp = get().dailyBoosterExpiresAt;
    return typeof exp === 'number' && exp > nowMs;
  },

  activateDailyBooster: (now = new Date()) => {
    const todayKey = getLocalDateKey(now);
    const s = get();
    if (s.dailyBoosterLastDateKey === todayKey) {
      return false;
    }
    const perkMods = computeActivePerkModifiers(s.perkRanks);
    const durationMin = perkMods.overdriveDurationMin;
    const expiresAt = now.getTime() + durationMin * 60 * 1000;
    set({
      dailyBoosterLastDateKey: todayKey,
      dailyBoosterExpiresAt: expiresAt,
    });
    get().logXpEvent(
      'booster',
      25,
      '2x XP Overdrive Activated',
      `${durationMin} min double XP boost active`,
      {
        addToBonusPool: 25,
        multiplierText: '2.0x Active',
      }
    );
    return true;
  },

  useStreakShieldForDate: (dateKey, dailyActivity, now = new Date()) => {
    const s = get();
    const perkMods = computeActivePerkModifiers(s.perkRanks);
    const status = getStreakShieldStatus(
      dailyActivity,
      s.streakShieldDates,
      now,
      perkMods.weeklyShieldCharges
    );
    if (!status.availableThisWeek) return false;
    if (s.streakShieldDates.includes(dateKey)) return false;

    set((prev) => ({
      streakShieldDates: [...prev.streakShieldDates, dateKey].slice(-90),
    }));
    get().logXpEvent('curation', 30, 'Weekly Streak Shield Engaged', `Protected ${dateKey}`, {
      addToBonusPool: 30,
    });
    return true;
  },

  setStreakShieldAutoProtect: (enabled) => {
    set({ streakShieldAutoProtect: enabled });
    scheduleXpPersist(() => get().persist());
  },

  ascendPrestige: (currentLevel, currentTotalXp) => {
    const s = get();
    if (s.prestigeLevel >= MAX_PRESTIGE_LEVEL) return false;
    const reqLevel = getPrestigeLevelRequirement(s.prestigeLevel);
    if (reqLevel === null || currentLevel < reqLevel) return false;

    const nextAscension = s.prestigeLevel + 1;
    const historyEntry = {
      ascension: nextAscension,
      ascendedAt: Date.now(),
      levelAtAscension: currentLevel,
      totalXpAtAscension: currentTotalXp,
    };
    set((prev) => ({
      prestigeLevel: nextAscension,
      prestigeHistory: [historyEntry, ...prev.prestigeHistory].slice(0, 30),
    }));
    get().logXpEvent(
      'prestige',
      250,
      `999 Prestige Ascension ${PRESTIGE_ROMAN[nextAscension]}`,
      `Permanent +${nextAscension * 10}% Vault XP Multiplier + 2 Perk Points unlocked`,
      { addToBonusPool: 250, multiplierText: `Ascension ${PRESTIGE_ROMAN[nextAscension]}` }
    );
    return true;
  },

  setCollectorHandle: (handle) => {
    const clean = handle.trim().slice(0, 28) || '999 Collector';
    set({ collectorHandle: clean });
    scheduleXpPersist(() => get().persist());
  },

  equipUnlockable: (kind, itemId) => {
    if (kind === 'title') set({ equippedTitleId: itemId });
    else if (kind === 'frame') set({ equippedFrameId: itemId });
    else if (kind === 'aura') set({ equippedAuraId: itemId });
    scheduleXpPersist(() => get().persist());
  },

  togglePinnedAchievement: (achievementId) => {
    const s = get();
    const current = s.pinnedAchievementIds;
    const maxSlots = computeActivePerkModifiers(s.perkRanks).pinnedTrophySlots;
    if (current.includes(achievementId)) {
      set({ pinnedAchievementIds: current.filter((id) => id !== achievementId) });
      scheduleXpPersist(() => get().persist());
      return 'unpinned';
    }
    if (current.length >= maxSlots) {
      return 'full';
    }
    set({ pinnedAchievementIds: [...current, achievementId] });
    scheduleXpPersist(() => get().persist());
    return 'pinned';
  },

  recordArenaRun: ({ mode, won, score, combo, correctCount, baseXp }) => {
    const s = get();
    const prev = s.arenaStats[mode] ?? createEmptyArenaModeStats();
    const isNewHighScore = score > prev.highScore;
    const perkMods = computeActivePerkModifiers(s.perkRanks);
    const boosterActive = s.isDailyBoosterActive();
    const cleanBaseXp = Math.max(10, Math.round(baseXp * perkMods.arenaXpMult));
    const bonusXp = boosterActive ? cleanBaseXp : 0;
    const earnedXp = cleanBaseXp + bonusXp;

    const updated: ArenaModeStats = {
      gamesPlayed: prev.gamesPlayed + 1,
      gamesWon: prev.gamesWon + (won ? 1 : 0),
      highScore: Math.max(prev.highScore, score),
      bestCombo: Math.max(prev.bestCombo, combo),
      totalCorrect: prev.totalCorrect + Math.max(0, correctCount),
      totalXpEarned: prev.totalXpEarned + cleanBaseXp,
      lastPlayedAt: Date.now(),
    };

    set((state) => ({
      arenaStats: {
        ...state.arenaStats,
        [mode]: updated,
      },
    }));

    const modeName =
      mode === 'lyric-fill'
        ? 'Lyric Fill'
        : mode === 'era-clash'
          ? 'Era Clash'
          : 'Speed Blitz';
    get().logXpEvent(
      'arena',
      earnedXp,
      `Vault Arena · ${modeName}`,
      `${score} pts · ${combo}x best combo${isNewHighScore ? ' · New PB!' : ''}`,
      {
        addToBonusPool: bonusXp,
        multiplierText: boosterActive
          ? '2x Overdrive'
          : perkMods.arenaXpMult > 1
            ? `+${Math.round((perkMods.arenaXpMult - 1) * 100)}% Perk`
            : undefined,
      }
    );

    return { earnedXp, isNewHighScore };
  },

  saveTournamentResult: (input) => {
    const rec: SavedTournamentRecord = {
      ...input,
      id: makeId('tourney'),
      completedAt: Date.now(),
    };
    const boosterActive = get().isDailyBoosterActive();
    const bonusXp = boosterActive ? 120 : 0;
    set((s) => ({
      savedTournaments: [rec, ...s.savedTournaments].slice(0, 50),
    }));
    get().logXpEvent(
      'tournament',
      120 + bonusXp,
      `Grail Champion · ${input.championTitle}`,
      `${input.bracketSize}-track bracket (${input.poolLabel})`,
      {
        addToBonusPool: bonusXp,
        multiplierText: boosterActive ? '2x Overdrive' : undefined,
      }
    );
    return rec;
  },

  saveTierList: (input) => {
    const s = get();
    const existing = input.id ? s.savedTierLists.find((t) => t.id === input.id) : null;
    const saved: SavedTierList = {
      id: existing?.id ?? makeId('tier'),
      name: input.name.trim() || 'Untitled Vault Tier List',
      updatedAt: Date.now(),
      tierLabels: { ...input.tierLabels },
      tiers: {
        'S+': [...input.tiers['S+']],
        S: [...input.tiers.S],
        A: [...input.tiers.A],
        B: [...input.tiers.B],
        C: [...input.tiers.C],
        D: [...input.tiers.D],
      },
    };
    const nextList = existing
      ? s.savedTierLists.map((t) => (t.id === saved.id ? saved : t))
      : [saved, ...s.savedTierLists].slice(0, 20);
    set({ savedTierLists: nextList });

    if (!existing) {
      const boosterActive = get().isDailyBoosterActive();
      const bonusXp = boosterActive ? 60 : 0;
      get().logXpEvent('tier-list', 60 + bonusXp, `Tier List Saved · ${saved.name}`, 'Curation reward', {
        addToBonusPool: bonusXp,
        multiplierText: boosterActive ? '2x Overdrive' : undefined,
      });
    } else {
      scheduleXpPersist(() => get().persist());
    }
    return saved;
  },

  deleteTierList: (id) => {
    set((s) => ({
      savedTierLists: s.savedTierLists.filter((t) => t.id !== id),
    }));
    scheduleXpPersist(() => get().persist());
  },

  recordPassportExport: () => {
    set((s) => ({ passportExportCount: s.passportExportCount + 1 }));
    scheduleXpPersist(() => get().persist());
  },

  recordDataExport: () => {
    set((s) => ({ dataExportCount: s.dataExportCount + 1 }));
    scheduleXpPersist(() => get().persist());
  },

  investPerkPoint: (perkId, currentLevel) => {
    const s = get();
    const def = VAULT_PERK_DEFINITIONS.find((p) => p.id === perkId);
    if (!def) return false;
    const currentRank = Math.max(0, Math.floor(s.perkRanks[perkId] ?? 0));
    if (currentRank >= def.maxRank) return false;

    const totalPts = computeTotalPerkPoints(currentLevel, s.prestigeLevel);
    const spentPts = computeSpentPerkPoints(s.perkRanks);
    if (totalPts - spentPts < def.costPerRank) return false;

    const nextRank = currentRank + 1;
    set((prev) => ({
      perkRanks: {
        ...prev.perkRanks,
        [perkId]: nextRank,
      },
    }));
    get().logXpEvent(
      'perk',
      25,
      `Perk Upgraded · ${def.name} (Rank ${nextRank}/${def.maxRank})`,
      def.rankSummaries[nextRank - 1],
      { addToBonusPool: 25 }
    );
    return true;
  },

  resetAllPerks: () => {
    set((prev) => ({
      perkRanks: {},
      pinnedAchievementIds: prev.pinnedAchievementIds.slice(0, 6),
    }));
    scheduleXpPersist(() => get().persist());
  },

  claimBingoLine: (lineId, label, xpReward) => {
    const s = get();
    if (s.claimedBingoLines[lineId]) return false;
    const boosterActive = s.isDailyBoosterActive();
    const bonusXp = boosterActive ? xpReward : 0;
    const totalShown = xpReward + bonusXp;
    set((prev) => ({
      claimedBingoLines: {
        ...prev.claimedBingoLines,
        [lineId]: { xp: xpReward, claimedAt: Date.now(), label },
      },
    }));
    get().logXpEvent('bingo', totalShown, `Vault Bingo Line · ${label}`, '5-tile streak cleared', {
      addToBonusPool: bonusXp,
      multiplierText: boosterActive ? '2x Overdrive' : undefined,
    });
    return true;
  },

  claimBingoBlackout: (weekKey, xpReward) => {
    const s = get();
    if (s.bingoBlackoutWeeks.includes(weekKey)) return false;
    const boosterActive = s.isDailyBoosterActive();
    const bonusXp = boosterActive ? xpReward : 0;
    set((prev) => ({
      bingoBlackoutWeeks: [...prev.bingoBlackoutWeeks, weekKey].slice(-52),
    }));
    get().logXpEvent(
      'bingo',
      xpReward + bonusXp,
      `Vault Bingo 5x5 Blackout (${weekKey})`,
      'All 25 tiles completed!',
      {
        addToBonusPool: bonusXp,
        multiplierText: boosterActive ? '2x Overdrive' : 'JACKPOT',
      }
    );
    return true;
  },

  claimWeeklyBoss: (weekKey, title, xpReward) => {
    const s = get();
    const existing = s.claimedBossWeeks ?? {};
    if (existing[weekKey]) return false;
    const boosterActive = s.isDailyBoosterActive();
    const bonusXp = boosterActive ? xpReward : 0;
    set((prev) => ({
      claimedBossWeeks: {
        ...(prev.claimedBossWeeks ?? {}),
        [weekKey]: { xp: xpReward, claimedAt: Date.now(), title },
      },
    }));
    get().logXpEvent(
      'bingo',
      xpReward + bonusXp,
      `Weekly Boss Slain · ${title}`,
      `${weekKey} Milestone Cleared`,
      {
        addToBonusPool: bonusXp,
        multiplierText: boosterActive ? '2x Overdrive' : 'BOSS CLEAR',
      }
    );
    return true;
  },

  rollDailyGrail: (tracks, trackPlays, now = new Date()) => {
    const dateKey = getLocalDateKey(now);
    const s = get();
    const existing = s.dailyGrailRolls[dateKey];
    if (existing) return existing;

    const recentIds = Object.values(s.dailyGrailRolls)
      .slice(-14)
      .map((r) => r.trackId);
    const picked = selectDailyGrailTrack(tracks, trackPlays, dateKey, recentIds);
    if (!picked) return null;

    const record: DailyGrailRollRecord = {
      dateKey,
      trackId: picked.id,
      trackTitle: picked.title,
      eraCode: picked.eraCode ?? null,
      rolledAt: Date.now(),
      completedAt: null,
      xpAwarded: 0,
    };
    set((prev) => ({
      dailyGrailRolls: {
        ...prev.dailyGrailRolls,
        [dateKey]: record,
      },
    }));
    scheduleXpPersist(() => get().persist());
    return record;
  },

  completeDailyGrailIfMatched: (trackId, now = new Date()) => {
    const dateKey = getLocalDateKey(now);
    const s = get();
    const rec = s.dailyGrailRolls[dateKey];
    if (!rec || rec.completedAt !== null || rec.trackId !== trackId) return false;

    const perkMods = computeActivePerkModifiers(s.perkRanks);
    const baseXp = Math.round(DAILY_GRAIL_BASE_XP * perkMods.grailMixtapeXpMult);
    const boosterActive = s.isDailyBoosterActive();
    const bonusXp = boosterActive ? baseXp : 0;

    set((prev) => ({
      dailyGrailRolls: {
        ...prev.dailyGrailRolls,
        [dateKey]: {
          ...rec,
          completedAt: Date.now(),
          xpAwarded: baseXp + bonusXp,
        },
      },
    }));
    get().logXpEvent(
      'daily-grail',
      baseXp + bonusXp,
      `Daily Grail Discovered · ${rec.trackTitle}`,
      '70%+ verified discovery spin',
      {
        addToBonusPool: bonusXp,
        multiplierText: boosterActive ? '2x Overdrive' : undefined,
      }
    );
    return true;
  },

  saveCustomMixtape: (input) => {
    const s = get();
    const existing = input.id ? s.customMixtapes.find((m) => m.id === input.id) : null;
    const nowTs = Date.now();
    const saved: CustomMixtape = {
      id: existing?.id ?? makeId('tape'),
      title: input.title.trim() || 'Untitled 999 Tape',
      subtitle: input.subtitle.trim(),
      eraTag: input.eraTag.trim() || 'CUSTOM',
      yearLabel: input.yearLabel.trim() || String(new Date().getFullYear()),
      trackIds: [...input.trackIds],
      sideBSplitIndex: input.sideBSplitIndex,
      template: input.template,
      accentColor: input.accentColor,
      secondaryColor: input.secondaryColor,
      parentalAdvisory: Boolean(input.parentalAdvisory),
      customCoverDataUrl: input.customCoverDataUrl ?? existing?.customCoverDataUrl ?? null,
      createdAt: existing?.createdAt ?? nowTs,
      updatedAt: nowTs,
    };
    const nextList = existing
      ? s.customMixtapes.map((m) => (m.id === saved.id ? saved : m))
      : [saved, ...s.customMixtapes].slice(0, 40);
    set({ customMixtapes: nextList });

    if (!existing) {
      const perkMods = computeActivePerkModifiers(s.perkRanks);
      const baseXp = Math.round(85 * perkMods.grailMixtapeXpMult);
      const boosterActive = s.isDailyBoosterActive();
      const bonusXp = boosterActive ? baseXp : 0;
      get().logXpEvent(
        'mixtape',
        baseXp + bonusXp,
        `Custom Mixtape Built · ${saved.title}`,
        `${saved.trackIds.length} tracks sequenced`,
        {
          addToBonusPool: bonusXp,
          multiplierText: boosterActive ? '2x Overdrive' : undefined,
        }
      );
    } else {
      scheduleXpPersist(() => get().persist());
    }
    return saved;
  },

  deleteCustomMixtape: (id) => {
    set((s) => ({
      customMixtapes: s.customMixtapes.filter((m) => m.id !== id),
    }));
    scheduleXpPersist(() => get().persist());
  },

  recordMixtapeCoverExport: () => {
    const s = get();
    const perkMods = computeActivePerkModifiers(s.perkRanks);
    const baseXp = Math.round(40 * perkMods.grailMixtapeXpMult);
    set((prev) => ({ mixtapeCoverExports: prev.mixtapeCoverExports + 1 }));
    get().logXpEvent('mixtape', baseXp, 'Mixtape Artwork Exported', 'High-res PNG saved', {
      silentToast: false,
    });
  },

  recordBarFinderSearch: () => {
    set((s) => ({ barFinderSearches: s.barFinderSearches + 1 }));
    scheduleXpPersist(() => get().persist());
  },

  recordBarFinderJump: () => {
    set((s) => ({ barFinderJumps: s.barFinderJumps + 1 }));
    get().logXpEvent('bar-finder', 12, 'Bar Finder Timestamp Jump', 'Jumped directly to lyric line', {
      silentToast: true,
    });
  },

  recordAmbientSessionStart: () => {
    set((s) => ({ ambientSessionsStarted: s.ambientSessionsStarted + 1 }));
    scheduleXpPersist(() => get().persist());
  },

  addAmbientMinutes: (minutes) => {
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    set((s) => ({ ambientMinutes: s.ambientMinutes + minutes }));
    scheduleXpPersist(() => get().persist());
  },

  recordStemZipExport: () => {
    set((s) => ({ stemZipExports: (s.stemZipExports ?? 0) + 1 }));
    get().logXpEvent('curation', 15, 'Stem Pack Exported (.zip)', 'Archived isolated stems pack', {
      silentToast: true,
    });
    scheduleXpPersist(() => get().persist());
  },

  syncProgressionAndNotify: (achievements, levelInfo) => {
    const s = get();
    if (!s.hydrated) return;

    const currentUnlockedIds = achievements.filter((a) => a.unlocked).map((a) => a.id);

    // Cold-boot silent baseline so upgrading/booting never spams popups
    if (!s.baselineInitialized) {
      const mergedSeen = Array.from(new Set([...s.seenUnlockedAchievementIds, ...currentUnlockedIds]));
      const baselineLevel =
        s.lastCelebratedLevel === null ? levelInfo.level : Math.max(s.lastCelebratedLevel, levelInfo.level);
      set({
        baselineInitialized: true,
        seenUnlockedAchievementIds: mergedSeen,
        lastCelebratedLevel: baselineLevel,
      });
      if (
        mergedSeen.length !== s.seenUnlockedAchievementIds.length ||
        baselineLevel !== s.lastCelebratedLevel
      ) {
        scheduleXpPersist(() => get().persist());
      }
      return;
    }

    const seenSet = new Set(s.seenUnlockedAchievementIds);
    const newlyUnlocked = achievements.filter((a) => a.unlocked && !seenSet.has(a.id));

    let nextTrophyToasts = s.trophyUnlockToasts;
    let nextSeen = s.seenUnlockedAchievementIds;
    let changed = false;

    if (newlyUnlocked.length > 0) {
      changed = true;
      nextSeen = [...s.seenUnlockedAchievementIds, ...newlyUnlocked.map((a) => a.id)];
      const addedToasts: TrophyUnlockToast[] = newlyUnlocked.slice(0, 3).map((a) => ({
        id: makeId('trp'),
        achievementId: a.id,
        title: a.title,
        rarity: a.rarity,
        points: a.points,
        secret: a.secret,
      }));
      nextTrophyToasts = [...s.trophyUnlockToasts, ...addedToasts].slice(-3);
      if (typeof window !== 'undefined') {
        for (const t of addedToasts) {
          window.setTimeout(() => get().dismissTrophyToast(t.id), 5200);
        }
      }
    }

    let nextBanner = s.levelUpBanner;
    let nextCelebratedLevel = s.lastCelebratedLevel ?? levelInfo.level;
    if (levelInfo.level > nextCelebratedLevel) {
      changed = true;
      const unlockedCosmetics = getNewlyUnlockedItemsBetweenLevels(
        nextCelebratedLevel,
        levelInfo.level,
        s.prestigeLevel
      );
      const bannerId = makeId('lvlup');
      nextBanner = {
        id: bannerId,
        fromLevel: nextCelebratedLevel,
        toLevel: levelInfo.level,
        rankTitle: levelInfo.rankTitle,
        rankAccent: levelInfo.rankAccent,
        newlyUnlockedNames: unlockedCosmetics.map((u) => u.name),
        prestigeLevel: s.prestigeLevel,
      };
      nextCelebratedLevel = levelInfo.level;
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          if (get().levelUpBanner?.id === bannerId) {
            get().dismissLevelUpBanner();
          }
        }, 6000);
      }
    }

    if (changed) {
      set({
        seenUnlockedAchievementIds: nextSeen,
        trophyUnlockToasts: nextTrophyToasts,
        lastCelebratedLevel: nextCelebratedLevel,
        levelUpBanner: nextBanner,
      });
      scheduleXpPersist(() => get().persist());
    }
  },

  dismissLiveXpToast: (id) =>
    set((s) => ({ liveXpToasts: s.liveXpToasts.filter((t) => t.id !== id) })),

  dismissTrophyToast: (id) =>
    set((s) => ({ trophyUnlockToasts: s.trophyUnlockToasts.filter((t) => t.id !== id) })),

  dismissLevelUpBanner: () => set({ levelUpBanner: null }),

  resetXpProfile: async (opts) => {
    const prev = get();
    const keepCollections = Boolean(opts?.preserveCollections);
    const baselinePassiveXp = Math.max(0, Math.round(opts?.baselinePassiveXp ?? 0));
    set({
      ...EMPTY_XP_PROFILE,
      collectorHandle: keepCollections ? prev.collectorHandle : EMPTY_XP_PROFILE.collectorHandle,
      topGrailIds: keepCollections ? prev.topGrailIds : [],
      savedQuotes: keepCollections ? prev.savedQuotes : [],
      customMixtapes: keepCollections ? prev.customMixtapes : [],
      savedTournaments: keepCollections ? prev.savedTournaments : [],
      savedTierLists: keepCollections ? prev.savedTierLists : [],
      arenaStats: createEmptyArenaStats(),
      xpResetBaseline: baselinePassiveXp,
      progressionResetAt: Date.now(),
      lastCelebratedLevel: 1,
      sessionComboCount: 0,
      sessionLastPlayAt: null,
      liveXpToasts: [],
      trophyUnlockToasts: [],
      levelUpBanner: null,
      baselineInitialized: false,
    });
    await get().persist();
  },
}));
