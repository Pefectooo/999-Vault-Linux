import React, { useEffect, useMemo, useRef } from 'react';
import { Award, Crown, Sparkles, Trophy, X, Zap } from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useStatsStore } from '../stores/useStatsStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useGamesStore } from '../stores/useGamesStore';
import { useXpStore } from '../stores/useXpStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useRadioStore } from '../stores/useRadioStore';
import { useUIStore } from '../stores/useUIStore';
import {
  ACHIEVEMENT_RARITY_META,
  computeVaultAchievements,
  summarizeVaultAchievements,
} from '../utils/achievements';
import {
  computeActivePerkModifiers,
  computeEraMasteryList,
  computeProducerMasteryList,
  computeUnifiedXpSummary,
  PRESTIGE_ROMAN,
} from '../utils/xpEngine';

function playSoftProgressionChime(kind: 'trophy' | 'levelup'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = kind === 'levelup' ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.08);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.3);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Ignore autoplay restrictions cleanly
  }
}

/**
 * Global progression watcher + non-blocking Live XP Toasts, Trophy Unlock Toasts,
 * and Level-Up Celebration Banner. Establishes a silent baseline on cold boot.
 */
export const ProgressionHudOverlay: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const libHydrated = useLibraryStore((s) => s.hydrated);
  const playlists = usePlaylistStore((s) => s.playlists);
  const gameStats = useGamesStore((s) => s.stats);
  const dailyRecords = useGamesStore((s) => s.dailyRecords);
  const gamesHydrated = useGamesStore((s) => s.hydrated);

  const totalSeconds = useStatsStore((s) => s.totalSeconds);
  const totalPlays = useStatsStore((s) => s.totalPlays);
  const trackPlays = useStatsStore((s) => s.trackPlays);
  const eraSeconds = useStatsStore((s) => s.eraSeconds);
  const producerPlays = useStatsStore((s) => s.producerPlays);
  const statusPlays = useStatsStore((s) => s.statusPlays);
  const dailyActivity = useStatsStore((s) => s.dailyActivity);
  const verifiedPlayLog = useStatsStore((s) => s.verifiedPlayLog);
  const trackSeconds = useStatsStore((s) => s.trackSeconds);
  const dailyGoalMinutes = useStatsStore((s) => s.dailyGoalMinutes);
  const statsHydrated = useStatsStore((s) => s.hydrated);

  const xpHydrated = useXpStore((s) => s.hydrated);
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
  const stemsCacheEntries = useStemsStore((s) => s.cacheEntries);
  const stemsReadyByTrackId = useStemsStore((s) => s.readyByTrackId);
  const customRadioCount = useRadioStore((s) => s.customStations.length);

  const liveXpToasts = useXpStore((s) => s.liveXpToasts);
  const trophyUnlockToasts = useXpStore((s) => s.trophyUnlockToasts);
  const levelUpBanner = useXpStore((s) => s.levelUpBanner);
  const syncProgressionAndNotify = useXpStore((s) => s.syncProgressionAndNotify);
  const dismissLiveXpToast = useXpStore((s) => s.dismissLiveXpToast);
  const dismissTrophyToast = useXpStore((s) => s.dismissTrophyToast);
  const dismissLevelUpBanner = useXpStore((s) => s.dismissLevelUpBanner);

  const setActiveView = useUIStore((s) => s.setActiveView);

  const allHydrated = libHydrated && statsHydrated && gamesHydrated && xpHydrated;

  const { achievements, xpSummary } = useMemo(() => {
    const perkMods = computeActivePerkModifiers(perkRanks);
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
    const dailyGrailsCompletedCount = Object.values(dailyGrailRolls).filter(
      (g) => g.completedAt !== null
    ).length;
    const mixtapeTracksTotal = customMixtapes.reduce((s, m) => s + m.trackIds.length, 0);

    const achs = computeVaultAchievements(
      {
        totalSeconds,
        totalPlays,
        trackPlays,
        eraSeconds,
        dailyActivity,
        verifiedPlayLog,
        producerPlays,
        statusPlays,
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
    const achSummary = summarizeVaultAchievements(achs);
    const xp = computeUnifiedXpSummary({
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
    });
    return { achievements: achs, xpSummary: xp };
  }, [
    totalSeconds,
    totalPlays,
    trackPlays,
    trackSeconds,
    eraSeconds,
    dailyActivity,
    verifiedPlayLog,
    producerPlays,
    statusPlays,
    tracks,
    playlists,
    gameStats,
    dailyRecords,
    dailyGoalMinutes,
    savedQuotes.length,
    claimedQuestIds,
    topGrailIds,
    arenaStats,
    savedTournaments.length,
    savedTierLists.length,
    prestigeLevel,
    streakShieldDates,
    dailyBoosterLastDateKey,
    pinnedAchievementIds.length,
    passportExportCount,
    dataExportCount,
    bonusBoosterXp,
    perkRanks,
    claimedBingoLines,
    claimedBossWeeks,
    bingoBlackoutWeeks,
    dailyGrailRolls,
    customMixtapes,
    mixtapeCoverExports,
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

  useEffect(() => {
    if (!allHydrated) return;
    syncProgressionAndNotify(achievements, xpSummary.levelInfo);
  }, [allHydrated, achievements, xpSummary.levelInfo, syncProgressionAndNotify]);

  // Trigger subtle audio chime on newly displayed Trophy toast or Level-Up banner
  const lastBannerIdRef = useRef<string | null>(null);
  const lastTrophyIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (levelUpBanner && levelUpBanner.id !== lastBannerIdRef.current) {
      lastBannerIdRef.current = levelUpBanner.id;
      playSoftProgressionChime('levelup');
    }
  }, [levelUpBanner]);

  useEffect(() => {
    const latest = trophyUnlockToasts[trophyUnlockToasts.length - 1];
    if (latest && latest.id !== lastTrophyIdRef.current) {
      lastTrophyIdRef.current = latest.id;
      playSoftProgressionChime('trophy');
    }
  }, [trophyUnlockToasts]);

  return (
    <>
      {/* Level-Up Celebration Banner (top-center, dismissible, non-blocking) */}
      {levelUpBanner && (
        <div
          key={levelUpBanner.id}
          role="status"
          aria-live="polite"
          className="animate-pop-in fixed top-[70px] left-1/2 -translate-x-1/2 z-[98] w-[min(460px,calc(100vw-32px))] rounded-2xl border px-5 py-4 shadow-[0_20px_60px_rgba(0,0,0,0.65)] backdrop-blur-2xl"
          style={{
            background:
              'linear-gradient(135deg, rgba(16,18,28,0.95) 0%, rgba(24,20,38,0.95) 100%)',
            borderColor: `${levelUpBanner.rankAccent}66`,
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border"
                style={{
                  background: `${levelUpBanner.rankAccent}22`,
                  borderColor: `${levelUpBanner.rankAccent}55`,
                  color: levelUpBanner.rankAccent,
                }}
              >
                <Crown size={20} />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold tracking-wide text-white/65">
                  Level Up Reached
                  {levelUpBanner.prestigeLevel > 0
                    ? ` · Ascension ${PRESTIGE_ROMAN[levelUpBanner.prestigeLevel]}`
                    : ''}
                </div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-sm font-mono tabular-nums text-white/45">
                    LVL {levelUpBanner.fromLevel}
                  </span>
                  <span className="text-white/40">→</span>
                  <span
                    className="text-xl font-bold font-mono tabular-nums"
                    style={{ color: levelUpBanner.rankAccent }}
                  >
                    LVL {levelUpBanner.toLevel}
                  </span>
                  <span className="text-xs font-semibold text-white truncate">
                    {levelUpBanner.rankTitle}
                  </span>
                </div>
                {levelUpBanner.newlyUnlockedNames.length > 0 && (
                  <div className="text-[11px] text-emerald-300 mt-1 flex items-center gap-1.5 truncate">
                    <Sparkles size={11} className="shrink-0" />
                    <span className="truncate">
                      Unlocked: {levelUpBanner.newlyUnlockedNames.slice(0, 2).join(', ')}
                    </span>
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={dismissLevelUpBanner}
              className="p-1 rounded-lg text-white/45 hover:text-white hover:bg-white/[0.08] transition shrink-0"
              aria-label="Dismiss level up notification"
            >
              <X size={14} />
            </button>
          </div>
          <div className="mt-3 pt-2.5 border-t border-white/[0.08] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveView('stats');
                dismissLevelUpBanner();
              }}
              className="px-3 py-1 rounded-lg text-[11px] font-semibold text-white bg-white/[0.1] hover:bg-white/[0.16] transition whitespace-nowrap"
            >
              Open Stats &amp; Rewards
            </button>
          </div>
        </div>
      )}

      {/* Trophy Unlocked Toast Stack (top-right below TopBar) */}
      {trophyUnlockToasts.length > 0 && (
        <div className="fixed top-[70px] right-5 z-[96] flex flex-col gap-2 w-[min(340px,calc(100vw-32px))] pointer-events-none">
          {trophyUnlockToasts.map((tr) => {
            const meta = ACHIEVEMENT_RARITY_META[tr.rarity];
            return (
              <div
                key={tr.id}
                onClick={() => {
                  setActiveView('stats');
                  dismissTrophyToast(tr.id);
                }}
                className="animate-pop-in pointer-events-auto cursor-pointer rounded-xl border px-3.5 py-3 shadow-2xl backdrop-blur-xl flex items-center gap-3"
                style={{
                  background: 'rgba(13, 15, 22, 0.94)',
                  borderColor: `${meta.color}55`,
                }}
              >
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border"
                  style={{
                    background: `${meta.color}20`,
                    borderColor: `${meta.color}45`,
                    color: meta.color,
                  }}
                >
                  {tr.secret ? <Award size={17} /> : <Trophy size={17} />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-semibold">
                    <span style={{ color: meta.color }}>
                      {tr.secret ? 'Secret Trophy' : meta.label}
                    </span>
                    <span aria-hidden="true" className="text-white/25">·</span>
                    <span className="font-mono tabular-nums text-emerald-300">+{tr.points} XP</span>
                  </div>
                  <div className="text-xs font-semibold text-white truncate mt-0.5">{tr.title}</div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    dismissTrophyToast(tr.id);
                  }}
                  className="p-1 text-white/40 hover:text-white transition"
                  aria-label="Dismiss trophy toast"
                >
                  <X size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Live XP Gain Chips (bottom-left above PlayerBar, crisp & non-intrusive) */}
      {liveXpToasts.length > 0 && (
        <div
          className="fixed left-5 z-[89] flex flex-col gap-1.5 max-w-xs pointer-events-none"
          style={{ bottom: 'calc(var(--dock-offset-bottom, 78px) + 18px)' }}
        >
          {liveXpToasts.map((item) => (
            <div
              key={item.id}
              onClick={() => dismissLiveXpToast(item.id)}
              className="animate-pop-in pointer-events-auto cursor-pointer rounded-xl border border-white/[0.11] px-3 py-2 backdrop-blur-xl shadow-xl flex items-center gap-2.5"
              style={{ background: 'rgba(13, 15, 22, 0.9)' }}
            >
              <Zap size={13} style={{ color: 'var(--accent)' }} className="shrink-0" />
              <span
                className="text-xs font-bold font-mono tabular-nums shrink-0"
                style={{ color: 'var(--accent)' }}
              >
                +{item.xp} XP
              </span>
              <span className="text-[11px] text-white/85 truncate">{item.label}</span>
              {item.multiplierText && (
                <span className="text-[10px] font-mono text-amber-300 whitespace-nowrap shrink-0">
                  {item.multiplierText}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
};
