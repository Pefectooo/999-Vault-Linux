import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  Flame,
  Shield,
  Target,
  Zap,
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useStatsStore } from '../stores/useStatsStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useGamesStore } from '../stores/useGamesStore';
import { useXpStore } from '../stores/useXpStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useRadioStore } from '../stores/useRadioStore';
import { useUIStore } from '../stores/useUIStore';
import {
  computeDailyGoalProgress,
  computeVaultAchievements,
  summarizeVaultAchievements,
} from '../utils/achievements';
import {
  computeActivePerkModifiers,
  computeActiveQuests,
  computeEraMasteryList,
  computeProducerMasteryList,
  computeUnifiedXpSummary,
} from '../utils/xpEngine';
import { computeListeningStreaks } from '../utils/statsHelpers';
import type { VaultQuest } from '../types';

export const HomeCollectorStrip: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const playlists = usePlaylistStore((s) => s.playlists);
  const gameStats = useGamesStore((s) => s.stats);
  const dailyRecords = useGamesStore((s) => s.dailyRecords);

  const totalSeconds = useStatsStore((s) => s.totalSeconds);
  const totalPlays = useStatsStore((s) => s.totalPlays);
  const trackPlays = useStatsStore((s) => s.trackPlays);
  const trackSeconds = useStatsStore((s) => s.trackSeconds);
  const eraSeconds = useStatsStore((s) => s.eraSeconds);
  const producerPlays = useStatsStore((s) => s.producerPlays);
  const statusPlays = useStatsStore((s) => s.statusPlays);
  const dailyActivity = useStatsStore((s) => s.dailyActivity);
  const verifiedPlayLog = useStatsStore((s) => s.verifiedPlayLog);
  const dailyGoalMinutes = useStatsStore((s) => s.dailyGoalMinutes);

  const claimedQuestIds = useXpStore((s) => s.claimedQuestIds);
  const savedQuotes = useXpStore((s) => s.savedQuotes);
  const topGrailIds = useXpStore((s) => s.topGrailIds);
  const arenaStats = useXpStore((s) => s.arenaStats);
  const savedTournaments = useXpStore((s) => s.savedTournaments);
  const savedTierLists = useXpStore((s) => s.savedTierLists);
  const bonusBoosterXp = useXpStore((s) => s.bonusBoosterXp);
  const prestigeLevel = useXpStore((s) => s.prestigeLevel);
  const streakShieldDates = useXpStore((s) => s.streakShieldDates);
  const dailyBoosterLastDateKey = useXpStore((s) => s.dailyBoosterLastDateKey);
  const dailyBoosterExpiresAt = useXpStore((s) => s.dailyBoosterExpiresAt);
  const pinnedAchievementIds = useXpStore((s) => s.pinnedAchievementIds);
  const passportExportCount = useXpStore((s) => s.passportExportCount);
  const dataExportCount = useXpStore((s) => s.dataExportCount);
  const perkRanks = useXpStore((s) => s.perkRanks);
  const claimedBingoLines = useXpStore((s) => s.claimedBingoLines);
  const claimedBossWeeks = useXpStore((s) => s.claimedBossWeeks ?? {});
  const bingoBlackoutWeeks = useXpStore((s) => s.bingoBlackoutWeeks);
  const dailyGrailRolls = useXpStore((s) => s.dailyGrailRolls);
  const customMixtapes = useXpStore((s) => s.customMixtapes);
  const mixtapeCoverExports = useXpStore((s) => s.mixtapeCoverExports);
  const barFinderSearches = useXpStore((s) => s.barFinderSearches);
  const barFinderJumps = useXpStore((s) => s.barFinderJumps);
  const ambientMinutes = useXpStore((s) => s.ambientMinutes);
  const ambientSessionsStarted = useXpStore((s) => s.ambientSessionsStarted);
  const stemZipExports = useXpStore((s) => s.stemZipExports ?? 0);
  const xpResetBaseline = useXpStore((s) => s.xpResetBaseline ?? 0);
  const progressionResetAt = useXpStore((s) => s.progressionResetAt ?? null);
  const claimQuest = useXpStore((s) => s.claimQuest);
  const stemsCacheEntries = useStemsStore((s) => s.cacheEntries);
  const stemsReadyByTrackId = useStemsStore((s) => s.readyByTrackId);
  const customRadioCount = useRadioStore((s) => s.customStations.length);

  const setActiveView = useUIStore((s) => s.setActiveView);
  const pushToast = useUIStore((s) => s.pushToast);

  const [questsExpanded, setQuestsExpanded] = useState(false);

  const perkMods = useMemo(() => computeActivePerkModifiers(perkRanks), [perkRanks]);

  const dailyGrailsCompletedCount = useMemo(
    () => Object.values(dailyGrailRolls).filter((g) => g.completedAt !== null).length,
    [dailyGrailRolls]
  );

  const mixtapeTracksTotal = useMemo(
    () => customMixtapes.reduce((sum, m) => sum + m.trackIds.length, 0),
    [customMixtapes]
  );

  const { xpSummary, totalTrophiesCount } = useMemo(() => {
    const eraMasteryList = computeEraMasteryList({
      tracks,
      eraSeconds,
      trackPlays,
      topGrailIds,
      masteryXpMult: perkMods.masteryXpMult,
    });
    const producerMasteryList = computeProducerMasteryList({
      tracks,
      trackPlays,
      trackSeconds,
      producerPlays,
      masteryXpMult: perkMods.masteryXpMult,
    });
    const achievements = computeVaultAchievements(
      {
        totalSeconds,
        totalPlays,
        trackPlays,
        eraSeconds,
        producerPlays,
        statusPlays,
        dailyActivity,
        verifiedPlayLog,
      },
      tracks,
      {
        playlists,
        gameStats,
        dailyRecords,
        dailyGoalMinutes,
        producerPlays,
        statusPlays,
        savedQuotesCount: savedQuotes.length,
        claimedQuestsCount: Object.keys(claimedQuestIds).length,
        topGrailIds,
        arenaStats,
        savedTournamentsCount: savedTournaments.length,
        savedTierListsCount: savedTierLists.length,
        prestigeLevel,
        shieldedDates: streakShieldDates,
        dailyBoosterUsed: Boolean(dailyBoosterLastDateKey),
        pinnedAchievementsCount: pinnedAchievementIds.length,
        passportExportCount,
        dataExportCount,
        eraMasteryList,
        producerMasteryList,
        customMixtapesCount: customMixtapes.length,
        mixtapeCoverExports,
        mixtapeTracksTotal,
        barFinderSearches,
        barFinderJumps,
        ambientMinutes,
        ambientSessionsStarted,
        bingoLinesClaimedCount: Object.keys(claimedBingoLines).length,
        bingoBlackoutWeeksCount: bingoBlackoutWeeks.length,
        dailyGrailsCompletedCount,
        perkRanksInvested: perkMods.totalRanksInvested,
        stemZipExports,
        cachedStemsCount: new Set([
          ...stemsCacheEntries.map((e) => e.trackHash),
          ...Object.values(stemsReadyByTrackId).map((e) => e.trackHash),
        ]).size,
        cachedDryStemsCount: new Set([
          ...stemsCacheEntries.filter((e) => e.hasDryVocals).map((e) => e.trackHash),
          ...Object.values(stemsReadyByTrackId)
            .filter((e) => e.hasDryVocals)
            .map((e) => e.trackHash),
        ]).size,
        claimedBossWeeksCount: Object.keys(claimedBossWeeks).length,
        customRadiosCount: customRadioCount,
      }
    );
    const achSummary = summarizeVaultAchievements(achievements);
    return {
      totalTrophiesCount: achSummary.total,
      xpSummary: computeUnifiedXpSummary({
        stats: { totalSeconds, totalPlays, dailyActivity },
        tracks,
        playlists,
        gameStats,
        dailyRecords,
        achievementsEarnedPoints: achSummary.earnedPoints,
        dailyGoalMinutes,
        claimedQuestIds,
        savedQuotesCount: savedQuotes.length,
        arenaStats,
        savedTournamentsCount: savedTournaments.length,
        savedTierListsCount: savedTierLists.length,
        bonusBoosterXp,
        prestigeLevel,
        shieldedDates: streakShieldDates,
        claimedBingoLines,
        claimedBossWeeks,
        bingoBlackoutWeeksCount: bingoBlackoutWeeks.length,
        dailyGrailsCompletedCount,
        customMixtapesCount: customMixtapes.length,
        mixtapeCoverExports,
        barFinderJumps,
        ambientMinutes,
        perkRanks,
        xpResetBaseline,
      }),
    };
  }, [
    tracks,
    playlists,
    gameStats,
    dailyRecords,
    totalSeconds,
    totalPlays,
    trackPlays,
    trackSeconds,
    eraSeconds,
    producerPlays,
    statusPlays,
    dailyActivity,
    verifiedPlayLog,
    dailyGoalMinutes,
    claimedQuestIds,
    savedQuotes.length,
    topGrailIds,
    arenaStats,
    savedTournaments.length,
    savedTierLists.length,
    bonusBoosterXp,
    prestigeLevel,
    streakShieldDates,
    dailyBoosterLastDateKey,
    pinnedAchievementIds.length,
    passportExportCount,
    dataExportCount,
    perkRanks,
    perkMods.masteryXpMult,
    perkMods.totalRanksInvested,
    claimedBingoLines,
    claimedBossWeeks,
    bingoBlackoutWeeks.length,
    dailyGrailsCompletedCount,
    customMixtapes.length,
    mixtapeCoverExports,
    mixtapeTracksTotal,
    barFinderSearches,
    barFinderJumps,
    ambientMinutes,
    ambientSessionsStarted,
    stemZipExports,
    stemsCacheEntries,
    stemsReadyByTrackId,
    customRadioCount,
    xpResetBaseline,
  ]);

  const activeQuests = useMemo(
    () =>
      computeActiveQuests({
        verifiedPlayLog,
        dailyActivity,
        dailyGoalMinutes,
        dailyRecords,
        savedQuotes,
        claimedQuestIds,
        dailyGrailRolls,
        claimedBingoLines,
        progressionResetAt,
      }),
    [
      verifiedPlayLog,
      dailyActivity,
      dailyGoalMinutes,
      dailyRecords,
      savedQuotes,
      claimedQuestIds,
      dailyGrailRolls,
      claimedBingoLines,
      progressionResetAt,
    ]
  );

  const dailyQuests = useMemo(
    () => activeQuests.filter((q) => q.cadence === 'daily'),
    [activeQuests]
  );

  const claimableDailyQuests = useMemo(
    () => dailyQuests.filter((q) => q.completed && !q.claimed),
    [dailyQuests]
  );

  const completedDailyCount = useMemo(
    () => dailyQuests.filter((q) => q.completed || q.claimed).length,
    [dailyQuests]
  );

  const streaks = useMemo(
    () => computeListeningStreaks(dailyActivity, undefined, streakShieldDates),
    [dailyActivity, streakShieldDates]
  );

  const dailyGoal = useMemo(
    () => computeDailyGoalProgress(dailyActivity, dailyGoalMinutes),
    [dailyActivity, dailyGoalMinutes]
  );

  const boosterActive = Boolean(dailyBoosterExpiresAt && dailyBoosterExpiresAt > Date.now());
  const { levelInfo } = xpSummary;

  const handleClaimQuest = (quest: VaultQuest) => {
    const ok = claimQuest(quest);
    if (ok) {
      pushToast('Quest Claimed', `${quest.title} · +${quest.xpReward} XP`, 'success');
    }
  };

  return (
    <section
      aria-label="Collector Profile & Daily Quests"
      className="vault-glass rounded-[calc(var(--radius-ui)+4px)] border border-white/[0.08] overflow-hidden"
    >
      {/* Top Primary Ribbon */}
      <div className="px-5 py-3.5 flex flex-col @3xl:flex-row @3xl:items-center justify-between gap-4">
        {/* Left: Level, Prestige & XP Bar */}
        <button
          type="button"
          onClick={() => setActiveView('stats')}
          className="flex items-center gap-4 min-w-0 text-left group flex-1"
          title="Open Collector Profile, Perks & Achievements"
        >
          <div
            className="w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0 border border-white/[0.12] font-mono tabular-nums"
            style={{
              background: `linear-gradient(145deg, ${levelInfo.rankAccent}26, rgba(15,17,24,0.85))`,
            }}
          >
            <span className="text-[9px] font-semibold tracking-wider text-white/60 leading-none">
              LVL
            </span>
            <span className="text-base font-bold text-white leading-tight">
              {levelInfo.level}
            </span>
          </div>

          <div className="min-w-0 flex-1 max-w-md">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
              <span className="font-semibold text-white group-hover:text-[var(--accent)] transition truncate">
                {levelInfo.rankTitle}
              </span>
              {xpSummary.prestigeLevel > 0 && (
                <>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <span
                    className="font-mono font-semibold whitespace-nowrap"
                    style={{ color: 'var(--accent)' }}
                  >
                    Prestige {xpSummary.prestigeRoman} ({xpSummary.prestigeMultiplier.toFixed(2)}x)
                  </span>
                </>
              )}
              {boosterActive && (
                <>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-300 whitespace-nowrap">
                    <Zap size={11} /> 2x Overdrive
                  </span>
                </>
              )}
            </div>

            <div className="mt-1.5 flex items-center gap-3">
              <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${levelInfo.levelProgressPct}%`,
                    background: 'var(--accent)',
                  }}
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                {levelInfo.xpIntoLevel.toLocaleString()} / {levelInfo.xpSpanForLevel.toLocaleString()} XP
              </span>
            </div>
          </div>
        </button>

        {/* Right: Clean Unboxed Streak / Daily Goal / Quests Actions */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 shrink-0 text-xs">
          <div className="flex items-center gap-4 text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Flame size={14} className="text-orange-400 shrink-0" />
              <span className="font-mono font-semibold tabular-nums text-white">
                {streaks.currentStreak}d
              </span>
              <span className="text-[var(--text-muted)]">streak</span>
            </span>

            <span aria-hidden="true" className="text-white/20">·</span>

            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Target size={14} style={{ color: dailyGoal.met ? '#34d399' : 'var(--accent)' }} className="shrink-0" />
              <span className="font-mono font-semibold tabular-nums text-white">
                {dailyGoal.todayMin}/{dailyGoal.goalMin}m
              </span>
              <span className="text-[var(--text-muted)]">goal</span>
            </span>

            {perkMods.weeklyShieldCharges > 0 && (
              <>
                <span aria-hidden="true" className="hidden sm:inline text-white/20">·</span>
                <span className="hidden sm:inline-flex items-center gap-1 text-[var(--text-muted)] whitespace-nowrap">
                  <Shield size={13} className="text-sky-400 shrink-0" />
                  <span className="font-mono tabular-nums">
                    {perkMods.weeklyShieldCharges}w shield
                  </span>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {claimableDailyQuests.length > 0 && (
              <button
                type="button"
                onClick={() => handleClaimQuest(claimableDailyQuests[0]!)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0a0b0e] bg-emerald-400 hover:bg-emerald-300 transition whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <Award size={13} />
                Claim +{claimableDailyQuests[0]!.xpReward} XP
              </button>
            )}

            <button
              type="button"
              onClick={() => setQuestsExpanded((v) => !v)}
              aria-expanded={questsExpanded}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-white transition whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
            >
              <span>
                Daily Quests{' '}
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  ({completedDailyCount}/{dailyQuests.length})
                </span>
              </span>
              {questsExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </div>
        </div>
      </div>

      {/* Expandable Inline Daily Quests Tray */}
      {questsExpanded && (
        <div className="px-5 py-4 border-t border-white/[0.07] bg-black/20">
          <div className="grid grid-cols-1 @2xl:grid-cols-3 gap-4 items-stretch">
            {dailyQuests.map((quest, idx) => {
              const pct = Math.min(100, Math.round((quest.progress / Math.max(1, quest.target)) * 100));
              return (
                <div
                  key={quest.id}
                  className={`flex flex-col justify-between gap-2.5 min-w-0 ${
                    idx < dailyQuests.length - 1
                      ? 'pb-3.5 @2xl:pb-0 @2xl:pr-4 border-b @2xl:border-b-0 @2xl:border-r border-white/[0.07]'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{quest.title}</div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                        {quest.description}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-[var(--accent)] shrink-0">
                      +{quest.xpReward} XP
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="flex-1 flex items-center gap-2 min-w-0">
                      <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{
                            width: `${pct}%`,
                            background: quest.completed ? '#34d399' : 'var(--accent)',
                          }}
                        />
                      </div>
                      <span className="text-[10.5px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                        {quest.progressLabel}
                      </span>
                    </div>

                    {quest.claimed ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 shrink-0">
                        <Check size={12} /> Claimed
                      </span>
                    ) : quest.completed ? (
                      <button
                        type="button"
                        onClick={() => handleClaimQuest(quest)}
                        className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-400 text-[#0a0b0e] hover:bg-emerald-300 transition whitespace-nowrap shrink-0"
                      >
                        Claim
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>Weekly challenges, Perk Tree &amp; {totalTrophiesCount} trophies live in Stats &amp; Profile.</span>
            <button
              type="button"
              onClick={() => setActiveView('stats')}
              className="inline-flex items-center gap-1 font-medium text-white/80 hover:text-white transition whitespace-nowrap"
            >
              Open Full XP Hub <ArrowRight size={12} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
