import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { computeListeningStreaks, getLocalDateKey, getStreakShieldStatus } from '../utils/statsHelpers';
import { computeActivePerkModifiers, computeStreakMultiplier } from '../utils/xpEngine';
import { useXpStore } from './useXpStore';
import { useGamesStore } from './useGamesStore';
import type { AudioTrack, ListeningStats } from '../types';

interface StatsState extends ListeningStats {
  hydrated: boolean;
  dailyGoalMinutes: number;
  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  setDailyGoalMinutes: (minutes: number) => void;
  recordTrackOpened: (trackId: string) => void;
  recordListeningTick: (deltaSeconds: number, trackId: string | null, eraCode: string | null) => void;
  recordVerifiedPlay: (track: AudioTrack) => void;
  resetStats: (opts?: { passiveBaselineXp?: number }) => Promise<void>;
}

let statsPersistTimer: number | null = null;
function scheduleStatsPersist(fn: () => Promise<void>): void {
  if (statsPersistTimer !== null) return;
  statsPersistTimer = window.setTimeout(() => {
    void fn();
    statsPersistTimer = null;
  }, 5000);
}

const EMPTY: ListeningStats = {
  totalSeconds: 0,
  totalPlays: 0,
  trackPlays: {},
  trackSeconds: {},
  eraSeconds: {},
  producerPlays: {},
  statusPlays: {},
  dailyActivity: {},
  verifiedPlayLog: [],
  recentTrackIds: [],
};

export const useStatsStore = create<StatsState>((set, get) => ({
  ...EMPTY,
  hydrated: false,
  dailyGoalMinutes: 30,

  hydrate: async () => {
    const saved = await vaultApi.storage.read<Partial<ListeningStats> & { dailyGoalMinutes?: number }>('stats', EMPTY);
    const rawGoal = typeof saved.dailyGoalMinutes === 'number' && Number.isFinite(saved.dailyGoalMinutes)
      ? Math.max(5, Math.min(480, Math.round(saved.dailyGoalMinutes)))
      : 30;
    set({
      totalSeconds: saved.totalSeconds ?? 0,
      totalPlays: saved.totalPlays ?? 0,
      trackPlays: saved.trackPlays ?? {},
      trackSeconds: saved.trackSeconds ?? {},
      eraSeconds: saved.eraSeconds ?? {},
      producerPlays: saved.producerPlays ?? {},
      statusPlays: saved.statusPlays ?? {},
      dailyActivity: saved.dailyActivity ?? {},
      verifiedPlayLog: Array.isArray(saved.verifiedPlayLog) ? saved.verifiedPlayLog.slice(0, 2000) : [],
      recentTrackIds: Array.isArray(saved.recentTrackIds) ? saved.recentTrackIds : [],
      dailyGoalMinutes: rawGoal,
      hydrated: true,
    });
  },

  persist: async () => {
    const s = get();
    await vaultApi.storage.write('stats', {
      totalSeconds: s.totalSeconds,
      totalPlays: s.totalPlays,
      trackPlays: s.trackPlays,
      trackSeconds: s.trackSeconds,
      eraSeconds: s.eraSeconds,
      producerPlays: s.producerPlays,
      statusPlays: s.statusPlays,
      dailyActivity: s.dailyActivity,
      verifiedPlayLog: s.verifiedPlayLog.slice(0, 2000),
      recentTrackIds: s.recentTrackIds,
      dailyGoalMinutes: s.dailyGoalMinutes,
    });
  },

  setDailyGoalMinutes: (minutes) => {
    const clamped = Math.max(5, Math.min(480, Math.round(minutes)));
    set({ dailyGoalMinutes: clamped });
    void get().persist();
  },

  // Updates Recently Played ONLY — does NOT increment play count (70% anti-cheat rule)
  recordTrackOpened: (trackId) => {
    set((s) => ({
      recentTrackIds: [trackId, ...s.recentTrackIds.filter((id) => id !== trackId)].slice(0, 30),
    }));
    scheduleStatsPersist(() => get().persist());
  },

  recordListeningTick: (deltaSeconds, trackId, eraCode) => {
    if (deltaSeconds <= 0) return;
    const eraKey = eraCode || 'UNTAGGED';
    const dayKey = getLocalDateKey();
    let reachedGoalToday = false;
    let goalMin = 30;
    set((s) => {
      const prevDay = s.dailyActivity[dayKey] ?? { seconds: 0, plays: 0 };
      const nextSeconds = prevDay.seconds + deltaSeconds;
      goalMin = s.dailyGoalMinutes || 30;
      if (nextSeconds >= goalMin * 60) {
        reachedGoalToday = true;
      }
      return {
        totalSeconds: s.totalSeconds + deltaSeconds,
        eraSeconds: { ...s.eraSeconds, [eraKey]: (s.eraSeconds[eraKey] ?? 0) + deltaSeconds },
        trackSeconds: trackId
          ? { ...s.trackSeconds, [trackId]: (s.trackSeconds[trackId] ?? 0) + deltaSeconds }
          : s.trackSeconds,
        dailyActivity: {
          ...s.dailyActivity,
          [dayKey]: { seconds: nextSeconds, plays: prevDay.plays },
        },
      };
    });
    if (reachedGoalToday) {
      useXpStore.getState().recordDailyGoalReachedIfNew(dayKey, goalMin);
    }
    scheduleStatsPersist(() => get().persist());
  },

  // Strictly called ONLY after >= 70% genuine accumulated playback
  recordVerifiedPlay: (track) => {
    const dayKey = getLocalDateKey();
    set((s) => {
      const nextProducers = { ...s.producerPlays };
      for (const p of track.producers ?? []) {
        const name = p.name?.trim();
        if (name) nextProducers[name] = (nextProducers[name] ?? 0) + 1;
      }
      const statusKey = track.status ?? 'untagged';
      const prevDay = s.dailyActivity[dayKey] ?? { seconds: 0, plays: 0 };
      const logEntry = {
        id: `vp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        eraCode: track.eraCode,
        playedAt: Date.now(),
        durationSec: track.duration || 0,
        producers: (track.producers ?? []).map((p) => p.name).filter(Boolean),
        status: track.status ?? null,
      };

      return {
        totalPlays: s.totalPlays + 1,
        trackPlays: { ...s.trackPlays, [track.id]: (s.trackPlays[track.id] ?? 0) + 1 },
        producerPlays: nextProducers,
        statusPlays: { ...s.statusPlays, [statusKey]: (s.statusPlays[statusKey] ?? 0) + 1 },
        dailyActivity: {
          ...s.dailyActivity,
          [dayKey]: { seconds: prevDay.seconds, plays: prevDay.plays + 1 },
        },
        verifiedPlayLog: [logEntry, ...s.verifiedPlayLog].slice(0, 2000),
        recentTrackIds: [track.id, ...s.recentTrackIds.filter((id) => id !== track.id)].slice(0, 50),
      };
    });

    const xpState = useXpStore.getState();
    const dailyAct = get().dailyActivity;

    // Auto-engage Weekly Streak Shield if yesterday was a single missed gap
    if (xpState.streakShieldAutoProtect) {
      const { weeklyShieldCharges } = computeActivePerkModifiers(xpState.perkRanks);
      const shieldStatus = getStreakShieldStatus(
        dailyAct,
        xpState.streakShieldDates,
        new Date(),
        weeklyShieldCharges
      );
      if (shieldStatus.availableThisWeek && shieldStatus.yesterdayNeedsShield) {
        xpState.useStreakShieldForDate(shieldStatus.yesterdayKey, dailyAct);
      }
    }

    // Complete today's Daily Grail Roll automatically if this track matches
    xpState.completeDailyGrailIfMatched(track.id);

    const { currentStreak } = computeListeningStreaks(
      dailyAct,
      new Date(),
      useXpStore.getState().streakShieldDates
    );
    const streakMult = computeStreakMultiplier(currentStreak);
    const { comboCount, comboMultiplier, boosterActive } = xpState.registerVerifiedPlayCombo();

    const baseWithStreak = Math.round(12 * streakMult);
    const comboExtra = Math.round(baseWithStreak * (comboMultiplier - 1));
    const boosterExtra = boosterActive ? baseWithStreak + comboExtra : 0;
    const totalShownXp = baseWithStreak + comboExtra + boosterExtra;
    const bonusPoolAdd = comboExtra + boosterExtra;

    const tags: string[] = [];
    if (streakMult > 1) tags.push(`${streakMult.toFixed(2)}x streak`);
    if (comboMultiplier > 1) tags.push(`${comboMultiplier.toFixed(2)}x combo (${comboCount})`);
    if (boosterActive) tags.push('2x Overdrive');

    useXpStore.getState().logXpEvent(
      'verified-play',
      totalShownXp,
      `Verified Play · ${track.title}`,
      tags.length > 0 ? tags.join(' · ') : track.artist,
      {
        addToBonusPool: bonusPoolAdd,
        multiplierText: tags.length > 0 ? tags[tags.length - 1] : undefined,
      }
    );

    scheduleStatsPersist(() => get().persist());
  },

  resetStats: async (opts) => {
    set({ ...EMPTY });
    await Promise.all([
      get().persist(),
      useGamesStore.getState().resetAllGameStats(),
      useXpStore.getState().resetXpProfile({
        baselinePassiveXp: opts?.passiveBaselineXp ?? 0,
        preserveCollections: true,
      }),
    ]);
  },
}));
