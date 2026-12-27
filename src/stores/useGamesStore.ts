import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { getPreviousDateKey } from '../utils/vaultleEngine';
import { useXpStore } from './useXpStore';
import type {
  DailyGameRecord,
  GameModeId,
  GamesStorePayload,
  ModeGameStats,
} from '../types';

const ALL_MODES: GameModeId[] = ['audio', 'lyrics', 'era-year', 'unsurfaced'];

function createDefaultModeStats(mode: GameModeId): ModeGameStats {
  return {
    currentStreak: 0,
    bestStreak: 0,
    gamesPlayed: 0,
    gamesWon: 0,
    distribution: mode === 'era-year' ? [0, 0, 0, 0] : [0, 0, 0, 0, 0, 0],
    totalPoints: 0,
    lastDailyDate: null,
    lastDailyWon: false,
  };
}

function createInitialPayload(): GamesStorePayload {
  return {
    version: 1,
    stats: {
      audio: createDefaultModeStats('audio'),
      lyrics: createDefaultModeStats('lyrics'),
      'era-year': createDefaultModeStats('era-year'),
      unsurfaced: createDefaultModeStats('unsurfaced'),
    },
    dailyRecords: {},
  };
}

function mergeHydratedPayload(raw: Partial<GamesStorePayload> | null | undefined): GamesStorePayload {
  const base = createInitialPayload();
  if (!raw || typeof raw !== 'object') return base;
  for (const mode of ALL_MODES) {
    const incoming = raw.stats?.[mode];
    if (incoming && typeof incoming === 'object') {
      const expectedDistLen = mode === 'era-year' ? 4 : 6;
      const dist = Array.isArray(incoming.distribution) && incoming.distribution.length === expectedDistLen
        ? incoming.distribution.map((n) => (typeof n === 'number' && Number.isFinite(n) ? n : 0))
        : base.stats[mode].distribution;
      base.stats[mode] = {
        currentStreak: typeof incoming.currentStreak === 'number' ? incoming.currentStreak : 0,
        bestStreak: typeof incoming.bestStreak === 'number' ? incoming.bestStreak : 0,
        gamesPlayed: typeof incoming.gamesPlayed === 'number' ? incoming.gamesPlayed : 0,
        gamesWon: typeof incoming.gamesWon === 'number' ? incoming.gamesWon : 0,
        distribution: dist,
        totalPoints: typeof incoming.totalPoints === 'number' ? incoming.totalPoints : 0,
        lastDailyDate: typeof incoming.lastDailyDate === 'string' ? incoming.lastDailyDate : null,
        lastDailyWon: Boolean(incoming.lastDailyWon),
      };
    }
  }
  if (raw.dailyRecords && typeof raw.dailyRecords === 'object') {
    base.dailyRecords = { ...raw.dailyRecords };
  }
  return base;
}

export interface RecordRoundInput {
  mode: GameModeId;
  playStyle: 'daily' | 'endless';
  dateKey: string;
  won: boolean;
  attemptsUsed: number;
  maxAttempts: number;
  points?: number;
  eraYearTier?: 'perfect' | 'era-only' | 'year-only' | 'miss';
  dailyRecord?: DailyGameRecord;
}

interface GamesState {
  hydrated: boolean;
  stats: Record<GameModeId, ModeGameStats>;
  dailyRecords: Record<string, DailyGameRecord>;

  hydrate: () => Promise<void>;
  getDailyRecord: (dateKey: string, mode: GameModeId) => DailyGameRecord | null;
  recordRoundResult: (input: RecordRoundInput) => ModeGameStats;
  resetModeStats: (mode: GameModeId) => void;
  resetAllGameStats: () => Promise<void>;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist(getState: () => GamesState): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const s = getState();
    const payload: GamesStorePayload = {
      version: 1,
      stats: s.stats,
      dailyRecords: s.dailyRecords,
    };
    void vaultApi.storage.write('games', payload);
  }, 150);
}

export const useGamesStore = create<GamesState>((set, get) => ({
  hydrated: false,
  ...createInitialPayload(),

  hydrate: async () => {
    const saved = await vaultApi.storage.read<Partial<GamesStorePayload> | null>('games', null);
    const merged = mergeHydratedPayload(saved);
    set({
      hydrated: true,
      stats: merged.stats,
      dailyRecords: merged.dailyRecords,
    });
  },

  getDailyRecord: (dateKey, mode) => {
    return get().dailyRecords[`${dateKey}:${mode}`] ?? null;
  },

  recordRoundResult: (input) => {
    const current = get().stats[input.mode] ?? createDefaultModeStats(input.mode);
    const dailyKey = `${input.dateKey}:${input.mode}`;

    // Guard against double-recording an already completed daily puzzle
    if (input.playStyle === 'daily' && get().dailyRecords[dailyKey]) {
      return current;
    }

    const nextDist = [...current.distribution];
    if (input.mode === 'era-year') {
      const idx =
        input.eraYearTier === 'perfect'
          ? 0
          : input.eraYearTier === 'era-only'
            ? 1
            : input.eraYearTier === 'year-only'
              ? 2
              : 3;
      nextDist[idx] = (nextDist[idx] ?? 0) + 1;
    } else {
      const idx = input.won
        ? Math.max(0, Math.min(4, input.attemptsUsed - 1))
        : 5;
      nextDist[idx] = (nextDist[idx] ?? 0) + 1;
    }

    // Daily streak calculation (consecutive calendar days for Daily Challenge)
    let nextStreak = current.currentStreak;
    let nextBest = current.bestStreak;
    let nextLastDate = current.lastDailyDate;
    let nextLastWon = current.lastDailyWon;

    if (input.playStyle === 'daily') {
      const yesterday = getPreviousDateKey(input.dateKey);
      if (input.won) {
        if (current.lastDailyDate === yesterday && current.lastDailyWon) {
          nextStreak = current.currentStreak + 1;
        } else {
          nextStreak = 1;
        }
        nextBest = Math.max(nextBest, nextStreak);
      } else {
        nextStreak = 0;
      }
      nextLastDate = input.dateKey;
      nextLastWon = input.won;
    }

    const updatedModeStats: ModeGameStats = {
      currentStreak: nextStreak,
      bestStreak: nextBest,
      gamesPlayed: current.gamesPlayed + 1,
      gamesWon: current.gamesWon + (input.won ? 1 : 0),
      distribution: nextDist,
      totalPoints: current.totalPoints + (input.points ?? 0),
      lastDailyDate: nextLastDate,
      lastDailyWon: nextLastWon,
    };

    const nextDailyRecords = { ...get().dailyRecords };
    if (input.playStyle === 'daily' && input.dailyRecord) {
      nextDailyRecords[dailyKey] = input.dailyRecord;
      // Keep last 120 daily records so vault-db.json stays compact
      const keys = Object.keys(nextDailyRecords).sort();
      if (keys.length > 120) {
        for (const oldKey of keys.slice(0, keys.length - 120)) {
          delete nextDailyRecords[oldKey];
        }
      }
    }

    set((state) => ({
      stats: {
        ...state.stats,
        [input.mode]: updatedModeStats,
      },
      dailyRecords: nextDailyRecords,
    }));

    const isFirstGuessPerfect =
      (input.mode === 'era-year' && input.eraYearTier === 'perfect') ||
      (input.mode !== 'era-year' && input.won && input.attemptsUsed === 1);
    const roundXp =
      10 +
      (input.won ? 45 : 0) +
      (input.playStyle === 'daily' && input.won ? 25 : 0) +
      (isFirstGuessPerfect ? 20 : 0) +
      Math.floor((input.points ?? 0) / 25);
    const modeLabel =
      input.mode === 'audio'
        ? 'Audio'
        : input.mode === 'lyrics'
          ? 'Lyrics'
          : input.mode === 'era-year'
            ? 'Era & Year'
            : 'Unsurfaced';
    const styleLabel = input.playStyle === 'daily' ? 'Daily' : 'Endless';
    useXpStore.getState().logXpEvent(
      'vaultle',
      roundXp,
      `999 Vaultle · ${modeLabel} ${styleLabel} ${input.won ? 'Win' : 'Round'}`,
      isFirstGuessPerfect
        ? 'First-guess sniper bonus'
        : input.points
          ? `+${input.points} pts`
          : undefined
    );

    schedulePersist(get);
    return updatedModeStats;
  },

  resetModeStats: (mode) => {
    set((state) => ({
      stats: {
        ...state.stats,
        [mode]: createDefaultModeStats(mode),
      },
    }));
    schedulePersist(get);
  },

  resetAllGameStats: async () => {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    const fresh = createInitialPayload();
    set({
      stats: fresh.stats,
      dailyRecords: {},
    });
    await vaultApi.storage.write('games', fresh);
  },
}));
