import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import type {
  SavedLyricQuote,
  VaultQuest,
  XpEventSource,
  XpLedgerEntry,
  XpProfileData,
} from '../types';

const EMPTY_XP_PROFILE: XpProfileData = {
  version: 1,
  claimedQuestIds: {},
  xpLedger: [],
  topGrailIds: [],
  savedQuotes: [],
  dailyGoalRewardedDates: [],
};

interface XpStoreState extends XpProfileData {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  logXpEvent: (source: XpEventSource, xp: number, label: string, detail?: string) => void;
  claimQuest: (quest: VaultQuest) => boolean;
  recordDailyGoalReachedIfNew: (dateKey: string, goalMinutes: number) => boolean;
  setTopGrailIds: (ids: string[]) => void;
  toggleGrailTrack: (trackId: string) => 'added' | 'removed' | 'full';
  saveLyricQuote: (input: Omit<SavedLyricQuote, 'id' | 'createdAt'>) => SavedLyricQuote;
  deleteLyricQuote: (quoteId: string) => void;
  resetXpProfile: () => Promise<void>;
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

export const useXpStore = create<XpStoreState>((set, get) => ({
  ...EMPTY_XP_PROFILE,
  hydrated: false,

  hydrate: async () => {
    const saved = await vaultApi.storage.read<Partial<XpProfileData> | null>('xp-profile', null);
    if (!saved || typeof saved !== 'object') {
      set({ ...EMPTY_XP_PROFILE, hydrated: true });
      return;
    }
    set({
      version: 1,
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
      hydrated: true,
    });
  },

  persist: async () => {
    const s = get();
    const payload: XpProfileData = {
      version: 1,
      claimedQuestIds: s.claimedQuestIds,
      xpLedger: s.xpLedger.slice(0, 200),
      topGrailIds: s.topGrailIds.slice(0, 5),
      savedQuotes: s.savedQuotes.slice(0, 100),
      dailyGoalRewardedDates: s.dailyGoalRewardedDates.slice(-60),
    };
    await vaultApi.storage.write('xp-profile', payload);
  },

  logXpEvent: (source, xp, label, detail) => {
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
    set((s) => ({
      xpLedger: [entry, ...s.xpLedger].slice(0, 200),
    }));
    scheduleXpPersist(() => get().persist());
  },

  claimQuest: (quest) => {
    if (!quest.completed) return false;
    const state = get();
    if (state.claimedQuestIds[quest.id]) return false;

    const entry: XpLedgerEntry = {
      id: makeId('xpq'),
      source: 'quest',
      xp: quest.xpReward,
      label: `${quest.cadence === 'daily' ? 'Daily Quest' : 'Weekly Challenge'}: ${quest.title}`,
      detail: quest.progressLabel,
      timestamp: Date.now(),
    };

    set((s) => ({
      claimedQuestIds: {
        ...s.claimedQuestIds,
        [quest.id]: {
          xp: quest.xpReward,
          claimedAt: Date.now(),
          title: quest.title,
        },
      },
      xpLedger: [entry, ...s.xpLedger].slice(0, 200),
    }));
    scheduleXpPersist(() => get().persist());
    return true;
  },

  recordDailyGoalReachedIfNew: (dateKey, goalMinutes) => {
    const state = get();
    if (state.dailyGoalRewardedDates.includes(dateKey)) return false;
    const entry: XpLedgerEntry = {
      id: makeId('xpg'),
      source: 'daily-goal',
      xp: 80,
      label: 'Daily Listening Goal Reached',
      detail: `${goalMinutes} min target met (${dateKey})`,
      timestamp: Date.now(),
    };
    set((s) => ({
      dailyGoalRewardedDates: [...s.dailyGoalRewardedDates, dateKey].slice(-60),
      xpLedger: [entry, ...s.xpLedger].slice(0, 200),
    }));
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
    const entry: XpLedgerEntry = {
      id: makeId('xpcard'),
      source: 'quote-card',
      xp: 10,
      label: `Saved Lyric Quote · ${input.title}`,
      detail: input.lines[0]?.slice(0, 48),
      timestamp: Date.now(),
    };
    set((s) => ({
      savedQuotes: [quote, ...s.savedQuotes].slice(0, 100),
      xpLedger: [entry, ...s.xpLedger].slice(0, 200),
    }));
    scheduleXpPersist(() => get().persist());
    return quote;
  },

  deleteLyricQuote: (quoteId) => {
    set((s) => ({
      savedQuotes: s.savedQuotes.filter((q) => q.id !== quoteId),
    }));
    scheduleXpPersist(() => get().persist());
  },

  resetXpProfile: async () => {
    set({ ...EMPTY_XP_PROFILE });
    await get().persist();
  },
}));
