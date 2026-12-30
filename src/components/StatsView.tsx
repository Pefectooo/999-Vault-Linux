import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Clock,
  Disc3,
  Flame,
  Music,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  Award,
  Calendar,
  MapPin,
  Users,
  Headphones,
  Heart,
  FileAudio,
  Gamepad2,
  ArrowUpRight,
  Sliders,
  History,
  Star,
  Tag,
  Trophy,
  Repeat,
  Activity,
  Target,
  Lock,
  Search,
  EyeOff,
  Download,
  Shield,
  Pin,
  GitBranch,
} from 'lucide-react';
import { useStatsStore } from '../stores/useStatsStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';
import { useGamesStore } from '../stores/useGamesStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useXpStore } from '../stores/useXpStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useRadioStore } from '../stores/useRadioStore';
import { ERA_STATIONS, getEraAccent } from '../constants/eras';
import { formatBytes, formatMinutes } from '../utils/format';
import {
  computeActivitySummary,
  computeListeningClock,
  computeListeningStreaks,
  computeListenerPersona,
  computeSonicAndVaultAnalytics,
  getLocalDateKey,
} from '../utils/statsHelpers';
import {
  computeActivityHeatmap,
  computeRangeStats,
  computeVaultDeepStats,
  type StatsTimeRange,
} from '../utils/historyAnalytics';
import {
  ACHIEVEMENT_RARITY_META,
  computeDailyGoalProgress,
  computeVaultAchievements,
  summarizeVaultAchievements,
} from '../utils/achievements';
import {
  computeActivePerkModifiers,
  computeActiveQuests,
  computeEraMasteryList,
  computePeriodComparisons,
  computePersonalRecords,
  computeProducerMasteryList,
  computeSeasonalRankInfo,
  computeUnifiedXpSummary,
} from '../utils/xpEngine';
import {
  buildAchievementsCsv,
  buildTracksStatsCsv,
  buildVaultStatsJsonExport,
  triggerFileDownload,
} from '../utils/statsExport';
import { TrackCover } from './TrackCover';
import { WrappedCardModal } from './WrappedCardModal';
import { CollectorPassportModal } from './CollectorPassportModal';
import {
  PeriodComparisonsAndRecordsSection,
  QuestsChallengesSection,
  SavedLyricQuotesSection,
  TopGrailsShowcaseSection,
  VaultXpHubSection,
} from './StatsXpHubSections';
import {
  ActiveBuffsAndShieldSection,
  CollectorPerkTreeSection,
  EraMasteryGridSection,
  PrestigeSeasonalAndPinnedSection,
  ProducerMasteryGridSection,
  UnlockablesWardrobeSection,
} from './StatsMasteryAndPrestigeSections';
import type { AchievementRarity, GameModeId, VaultAchievement } from '../types';

const ERA_BY_CODE = new Map(
  ERA_STATIONS.flatMap((e) => (e.eraCode ? [[e.eraCode, e] as const] : []))
);

function formatHourLabel(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour === 12) return '12 PM';
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

export const StatsView: React.FC = () => {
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
  const setDailyGoalMinutes = useStatsStore((s) => s.setDailyGoalMinutes);
  const resetStats = useStatsStore((s) => s.resetStats);

  const tracks = useLibraryStore((s) => s.tracks);
  const setUserTagFilter = useLibraryStore((s) => s.setUserTagFilter);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const pushToast = useUIStore((s) => s.pushToast);
  const gameStats = useGamesStore((s) => s.stats);
  const dailyRecords = useGamesStore((s) => s.dailyRecords);
  const playlists = usePlaylistStore((s) => s.playlists);
  const claimedQuestIds = useXpStore((s) => s.claimedQuestIds);
  const xpLedger = useXpStore((s) => s.xpLedger);
  const topGrailIds = useXpStore((s) => s.topGrailIds);
  const savedQuotes = useXpStore((s) => s.savedQuotes);
  const collectorHandle = useXpStore((s) => s.collectorHandle);
  const prestigeLevel = useXpStore((s) => s.prestigeLevel);
  const streakShieldDates = useXpStore((s) => s.streakShieldDates);
  const dailyBoosterLastDateKey = useXpStore((s) => s.dailyBoosterLastDateKey);
  const bonusBoosterXp = useXpStore((s) => s.bonusBoosterXp);
  const arenaStats = useXpStore((s) => s.arenaStats);
  const savedTournaments = useXpStore((s) => s.savedTournaments);
  const savedTierLists = useXpStore((s) => s.savedTierLists);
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
  const togglePinnedAchievement = useXpStore((s) => s.togglePinnedAchievement);
  const recordDataExport = useXpStore((s) => s.recordDataExport);
  const stemsCacheEntries = useStemsStore((s) => s.cacheEntries);
  const stemsReadyByTrackId = useStemsStore((s) => s.readyByTrackId);
  const customRadioCount = useRadioStore((s) => s.customStations.length);

  const [confirmReset, setConfirmReset] = useState(false);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [passportOpen, setPassportOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [exportMenuOpen]);
  const [activityDays, setActivityDays] = useState<14 | 30>(14);
  const [topTrackSort, setTopTrackSort] = useState<'plays' | 'time'>('plays');
  const [timeRange, setTimeRange] = useState<StatsTimeRange>('all');
  const [achievementFilter, setAchievementFilter] = useState<'all' | VaultAchievement['category']>('all');
  const [achievementStatusFilter, setAchievementStatusFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [achievementRarityFilter, setAchievementRarityFilter] = useState<'all' | AchievementRarity>('all');
  const [achievementSearch, setAchievementSearch] = useState('');
  const [achievementSort, setAchievementSort] = useState<
    'default' | 'closest' | 'xp-desc' | 'rarity-desc' | 'unlocked-first'
  >('default');
  const [groupChains, setGroupChains] = useState(true);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const rangeStats = useMemo(
    () =>
      computeRangeStats(
        {
          totalSeconds,
          totalPlays,
          trackPlays,
          trackSeconds,
          eraSeconds,
          producerPlays,
          dailyActivity,
          verifiedPlayLog,
        },
        tracks,
        timeRange,
        topTrackSort
      ),
    [
      totalSeconds,
      totalPlays,
      trackPlays,
      trackSeconds,
      eraSeconds,
      producerPlays,
      dailyActivity,
      verifiedPlayLog,
      tracks,
      timeRange,
      topTrackSort,
    ]
  );

  const topTracks = rangeStats.topTracks;
  const topEras = rangeStats.topEras;
  const topProducers = rangeStats.topProducers;

  const statusBreakdown = useMemo(() => {
    const entries = Object.entries(statusPlays).filter(([, p]) => p > 0);
    const sum = entries.reduce((acc, [, p]) => acc + p, 0) || 1;
    return entries
      .sort((a, b) => b[1] - a[1])
      .map(([status, plays]) => ({ status, plays, pct: Math.round((plays / sum) * 100) }));
  }, [statusPlays]);

  const activityBars = useMemo(() => {
    const days: Array<{ key: string; label: string; seconds: number; plays: number }> = [];
    const now = new Date();
    for (let i = activityDays - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = getLocalDateKey(d);
      const rec = dailyActivity[key] ?? { seconds: 0, plays: 0 };
      days.push({
        key,
        label:
          activityDays === 14
            ? d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })
            : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        seconds: rec.seconds,
        plays: rec.plays,
      });
    }
    return days;
  }, [dailyActivity, activityDays]);

  const maxDailySec = Math.max(60, ...activityBars.map((d) => d.seconds));
  const maxEraSec = topEras[0]?.seconds ?? 1;
  const scopedTotalSeconds = rangeStats.totalSeconds;
  const scopedTotalPlays = rangeStats.totalPlays;
  const uniqueTracksPlayed = rangeStats.uniqueTracks;

  const { currentStreak, longestStreak } = useMemo(
    () => computeListeningStreaks(dailyActivity, undefined, streakShieldDates),
    [dailyActivity, streakShieldDates]
  );

  const activitySummary = useMemo(
    () => computeActivitySummary(dailyActivity),
    [dailyActivity]
  );

  const clockStats = useMemo(
    () => computeListeningClock(rangeStats.filteredLog),
    [rangeStats.filteredLog]
  );

  const sonic = useMemo(
    () => computeSonicAndVaultAnalytics(tracks, trackPlays, trackSeconds),
    [tracks, trackPlays, trackSeconds]
  );

  const persona = useMemo(
    () =>
      computeListenerPersona({
        clock: clockStats,
        statusPlays,
        totalPlays,
        losslessPct: sonic.vaultHealth.losslessPct,
        avgBpm: sonic.avgBpm,
        exploredPct: sonic.vaultHealth.exploredPct,
      }),
    [clockStats, statusPlays, totalPlays, sonic]
  );

  const vaultleSummary = useMemo(() => {
    const modes: GameModeId[] = ['audio', 'lyrics', 'era-year', 'unsurfaced'];
    let played = 0;
    let won = 0;
    let bestStreak = 0;
    let activeStreak = 0;
    let totalPoints = 0;
    for (const m of modes) {
      const st = gameStats[m];
      if (!st) continue;
      played += st.gamesPlayed;
      won += st.gamesWon;
      if (st.bestStreak > bestStreak) bestStreak = st.bestStreak;
      if (st.currentStreak > activeStreak) activeStreak = st.currentStreak;
      totalPoints += st.totalPoints;
    }
    return {
      played,
      won,
      winRate: played > 0 ? Math.round((won / played) * 100) : 0,
      bestStreak,
      activeStreak,
      totalPoints,
    };
  }, [gameStats]);

  const heatmap = useMemo(() => computeActivityHeatmap(dailyActivity, 16), [dailyActivity]);

  const eraCatalog = useMemo(
    () =>
      ERA_STATIONS.flatMap((e) => (e.eraCode ? [{ eraCode: e.eraCode, name: e.name }] : [])),
    []
  );

  const deepStats = useMemo(
    () =>
      computeVaultDeepStats(
        tracks,
        rangeStats.filteredLog,
        trackPlays,
        trackSeconds,
        eraCatalog,
        { totalSeconds, totalPlays, longestStreak }
      ),
    [tracks, rangeStats.filteredLog, trackPlays, trackSeconds, eraCatalog, totalSeconds, totalPlays, longestStreak]
  );

  const dailyGoal = useMemo(
    () => computeDailyGoalProgress(dailyActivity, dailyGoalMinutes),
    [dailyActivity, dailyGoalMinutes]
  );

  const perkMods = useMemo(() => computeActivePerkModifiers(perkRanks), [perkRanks]);

  const dailyGrailsCompletedCount = useMemo(
    () => Object.values(dailyGrailRolls).filter((g) => g.completedAt !== null).length,
    [dailyGrailRolls]
  );

  const mixtapeTracksTotal = useMemo(
    () => customMixtapes.reduce((sum, m) => sum + m.trackIds.length, 0),
    [customMixtapes]
  );

  const eraMasteryList = useMemo(
    () =>
      computeEraMasteryList({
        tracks,
        eraSeconds,
        trackPlays,
        topGrailIds,
        masteryXpMult: perkMods.masteryXpMult,
      }),
    [tracks, eraSeconds, trackPlays, topGrailIds, perkMods.masteryXpMult]
  );

  const producerMasteryList = useMemo(
    () =>
      computeProducerMasteryList({
        tracks,
        trackPlays,
        trackSeconds,
        producerPlays,
        masteryXpMult: perkMods.masteryXpMult,
      }),
    [tracks, trackPlays, trackSeconds, producerPlays, perkMods.masteryXpMult]
  );

  const seasonalRank = useMemo(
    () => computeSeasonalRankInfo(dailyActivity),
    [dailyActivity]
  );

  const achievements = useMemo(
    () =>
      computeVaultAchievements(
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
      ),
    [
      totalSeconds,
      totalPlays,
      trackPlays,
      eraSeconds,
      producerPlays,
      statusPlays,
      dailyActivity,
      verifiedPlayLog,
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
      eraMasteryList,
      producerMasteryList,
      customMixtapes.length,
      mixtapeCoverExports,
      mixtapeTracksTotal,
      barFinderSearches,
      barFinderJumps,
      ambientMinutes,
      ambientSessionsStarted,
      claimedBingoLines,
      claimedBossWeeks,
      bingoBlackoutWeeks.length,
      dailyGrailsCompletedCount,
      perkMods.totalRanksInvested,
      stemZipExports,
      stemsCacheEntries,
      stemsReadyByTrackId,
      customRadioCount,
    ]
  );

  const achievementSummary = useMemo(
    () => summarizeVaultAchievements(achievements),
    [achievements]
  );

  const xpSummary = useMemo(
    () =>
      computeUnifiedXpSummary({
        stats: { totalSeconds, totalPlays, dailyActivity },
        tracks,
        playlists,
        gameStats,
        dailyRecords,
        achievementsEarnedPoints: achievementSummary.earnedPoints,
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
    [
      totalSeconds,
      totalPlays,
      dailyActivity,
      tracks,
      playlists,
      gameStats,
      dailyRecords,
      achievementSummary.earnedPoints,
      dailyGoalMinutes,
      claimedQuestIds,
      savedQuotes.length,
      arenaStats,
      savedTournaments.length,
      savedTierLists.length,
      bonusBoosterXp,
      prestigeLevel,
      streakShieldDates,
      claimedBingoLines,
      claimedBossWeeks,
      bingoBlackoutWeeks.length,
      dailyGrailsCompletedCount,
      customMixtapes.length,
      mixtapeCoverExports,
      barFinderJumps,
      ambientMinutes,
      perkRanks,
      xpResetBaseline,
    ]
  );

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

  const handleConfirmFullReset = async () => {
    const emptyEraMastery = computeEraMasteryList({
      tracks,
      eraSeconds: {},
      trackPlays: {},
      topGrailIds,
    });
    const emptyProducerMastery = computeProducerMasteryList({
      tracks,
      trackPlays: {},
      trackSeconds: {},
      producerPlays: {},
    });
    const passiveAchievements = computeVaultAchievements(
      {
        totalSeconds: 0,
        totalPlays: 0,
        trackPlays: {},
        eraSeconds: {},
        producerPlays: {},
        statusPlays: {},
        dailyActivity: {},
        verifiedPlayLog: [],
      },
      tracks,
      {
        playlists,
        dailyGoalMinutes,
        savedQuotesCount: savedQuotes.length,
        claimedQuestsCount: 0,
        topGrailIds,
        savedTournamentsCount: savedTournaments.length,
        savedTierListsCount: savedTierLists.length,
        prestigeLevel: 0,
        eraMasteryList: emptyEraMastery,
        producerMasteryList: emptyProducerMastery,
        customMixtapesCount: customMixtapes.length,
        mixtapeTracksTotal,
      }
    );
    const passiveAchSummary = summarizeVaultAchievements(passiveAchievements);
    const passiveXpSummary = computeUnifiedXpSummary({
      stats: { totalSeconds: 0, totalPlays: 0, dailyActivity: {} },
      tracks,
      playlists,
      achievementsEarnedPoints: passiveAchSummary.earnedPoints,
      dailyGoalMinutes,
      savedQuotesCount: savedQuotes.length,
      savedTournamentsCount: savedTournaments.length,
      savedTierListsCount: savedTierLists.length,
      customMixtapesCount: customMixtapes.length,
      prestigeLevel: 0,
    });
    await resetStats({ passiveBaselineXp: passiveXpSummary.totalXp });
    setConfirmReset(false);
    pushToast(
      'Stats, Level & Quests Reset',
      'Reset to LVL 1 with cleared XP, quests, and listening counters.',
      'info'
    );
  };

  const periodComparisons = useMemo(
    () => computePeriodComparisons(verifiedPlayLog, dailyActivity),
    [verifiedPlayLog, dailyActivity]
  );

  const personalRecords = useMemo(
    () =>
      computePersonalRecords({
        verifiedPlayLog,
        dailyActivity,
        eraSeconds,
        producerPlays,
        totalSeconds,
      }),
    [verifiedPlayLog, dailyActivity, eraSeconds, producerPlays, totalSeconds]
  );

  const visibleAchievements = useMemo(() => {
    const q = achievementSearch.trim().toLowerCase();
    const filtered = achievements.filter((a) => {
      if (achievementFilter !== 'all' && a.category !== achievementFilter) return false;
      if (achievementStatusFilter === 'unlocked' && !a.unlocked) return false;
      if (achievementStatusFilter === 'locked' && a.unlocked) return false;
      if (achievementRarityFilter !== 'all' && a.rarity !== achievementRarityFilter) return false;
      if (q) {
        const isHiddenSecret = Boolean(a.secret && !a.unlocked);
        const hay = isHiddenSecret
          ? `secret vault trophy ${a.secretHint ?? ''}`.toLowerCase()
          : `${a.title} ${a.description} ${a.rarity} ${a.category} ${a.chainLabel ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (achievementSort === 'default') return filtered;
    const copy = [...filtered];
    if (achievementSort === 'closest') {
      copy.sort((a, b) => {
        if (a.unlocked !== b.unlocked) return a.unlocked ? 1 : -1;
        const pctA = a.secret && !a.unlocked ? -1 : a.target > 0 ? a.progress / a.target : 0;
        const pctB = b.secret && !b.unlocked ? -1 : b.target > 0 ? b.progress / b.target : 0;
        return pctB - pctA;
      });
    } else if (achievementSort === 'xp-desc') {
      copy.sort((a, b) => b.points - a.points);
    } else if (achievementSort === 'rarity-desc') {
      copy.sort((a, b) => {
        const diff = ACHIEVEMENT_RARITY_META[b.rarity].order - ACHIEVEMENT_RARITY_META[a.rarity].order;
        return diff !== 0 ? diff : b.points - a.points;
      });
    } else if (achievementSort === 'unlocked-first') {
      copy.sort((a, b) => {
        if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
        return b.points - a.points;
      });
    }
    return copy;
  }, [
    achievements,
    achievementFilter,
    achievementStatusFilter,
    achievementRarityFilter,
    achievementSearch,
    achievementSort,
  ]);

  const groupedAchievementDisplay = useMemo(() => {
    if (!groupChains || achievementStatusFilter !== 'all' || achievementRarityFilter !== 'all') {
      return {
        chains: [] as Array<{ chainId: string; chainLabel: string; steps: VaultAchievement[] }>,
        singles: visibleAchievements,
      };
    }
    const chainMap = new Map<string, { chainId: string; chainLabel: string; steps: VaultAchievement[] }>();
    const singles: VaultAchievement[] = [];
    for (const ach of visibleAchievements) {
      if (ach.chainId && ach.chainStep) {
        let bucket = chainMap.get(ach.chainId);
        if (!bucket) {
          bucket = {
            chainId: ach.chainId,
            chainLabel: ach.chainLabel ?? ach.title,
            steps: [],
          };
          chainMap.set(ach.chainId, bucket);
        }
        bucket.steps.push(ach);
      } else {
        singles.push(ach);
      }
    }
    const chains: Array<{ chainId: string; chainLabel: string; steps: VaultAchievement[] }> = [];
    for (const bucket of chainMap.values()) {
      bucket.steps.sort((a, b) => (a.chainStep ?? 0) - (b.chainStep ?? 0));
      if (bucket.steps.length >= 2) {
        chains.push(bucket);
      } else {
        singles.push(...bucket.steps);
      }
    }
    return { chains, singles };
  }, [visibleAchievements, groupChains, achievementStatusFilter, achievementRarityFilter]);

  const topGrailTracks = useMemo(
    () => topGrailIds.map((id) => trackById.get(id)).filter((t): t is NonNullable<typeof t> => Boolean(t)),
    [topGrailIds, trackById]
  );

  const handleExportJson = () => {
    const json = buildVaultStatsJsonExport({
      collectorHandle,
      stats: { totalSeconds, totalPlays, eraSeconds, producerPlays, statusPlays, dailyActivity },
      xpSummary,
      seasonalRank,
      eraMastery: eraMasteryList,
      achievementSummary,
      achievements,
      topGrailTitles: topGrailTracks.map((t) => t.title),
      savedTournaments,
      savedTierLists,
    });
    triggerFileDownload(json, `999-vault-stats-${getLocalDateKey()}.json`, 'application/json;charset=utf-8');
    recordDataExport();
    setExportMenuOpen(false);
    pushToast('Stats Exported (JSON)', 'Saved full Vault stats snapshot.', 'success');
  };

  const handleExportTracksCsv = () => {
    const csv = buildTracksStatsCsv({ tracks, trackPlays, trackSeconds, topGrailIds });
    triggerFileDownload(csv, `999-vault-tracks-${getLocalDateKey()}.csv`, 'text/csv;charset=utf-8');
    recordDataExport();
    setExportMenuOpen(false);
    pushToast('Track Ledger Exported (CSV)', `Exported ${tracks.length} tracks with plays & metadata.`, 'success');
  };

  const handleExportTrophiesCsv = () => {
    const csv = buildAchievementsCsv(achievements);
    triggerFileDownload(csv, `999-vault-trophies-${getLocalDateKey()}.csv`, 'text/csv;charset=utf-8');
    recordDataExport();
    setExportMenuOpen(false);
    pushToast('Trophy Report Exported (CSV)', `Exported all ${achievements.length} Vault achievements.`, 'success');
  };

  const handlePinToggle = (ach: VaultAchievement) => {
    if (!ach.unlocked) return;
    const res = togglePinnedAchievement(ach.id);
    if (res === 'full') {
      pushToast(
        `Showcase Full (${perkMods.pinnedTrophySlots}/${perkMods.pinnedTrophySlots})`,
        'Unpin a badge in the Pinned Trophy Showcase or upgrade Trophy Gallery Expansion.',
        'warning'
      );
    } else if (res === 'pinned') {
      pushToast('Trophy Pinned', `${ach.title} added to your Profile & Collector Passport.`, 'success');
    }
  };

  const handleReplayLongestSession = () => {
    const sess = deepStats.sessions.longestSession;
    if (!sess) return;
    const queue = sess.uniqueTrackIds
      .map((id) => trackById.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
    if (queue.length > 0) {
      void playTrack(queue[0]!, queue);
    }
  };

  const handleOpenTagInLibrary = (tag: string) => {
    setUserTagFilter(tag);
    setActiveView('library');
  };

  const topEraCode = topEras[0]?.era ?? null;
  const topEraName = topEraCode ? (ERA_BY_CODE.get(topEraCode)?.name ?? topEraCode) : '—';
  const topProducerName = topProducers[0]?.name ?? '—';
  const maxHourCount = Math.max(1, ...clockStats.hours);
  const maxWeekdayCount = Math.max(1, ...clockStats.weekdays.map((w) => w.plays));
  const maxYearTracks = Math.max(1, ...sonic.yearTimeline.map((y) => Math.max(y.plays, y.tracksCount)));

  const avgPlaysPerTrack = uniqueTracksPlayed > 0 ? (scopedTotalPlays / uniqueTracksPlayed).toFixed(1) : '0.0';
  const rangeLabel =
    timeRange === '7d' ? 'Last 7 Days' : timeRange === '30d' ? 'Last 30 Days' : timeRange === '1y' ? 'Last 12 Months' : 'All-Time';

  return (
    <div className="h-full overflow-y-auto">
      <div className="vault-view-pad pb-24 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white flex items-center gap-2.5">
              <BarChart3 size={24} style={{ color: 'var(--accent)' }} />
              <span>Listening Stats &amp; Wrapped</span>
            </h1>
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-semibold border border-white/10"
              style={{ background: 'color-mix(in srgb, var(--accent) 18%, transparent)', color: 'var(--accent)' }}
            >
              <Award size={12} />
              <span>{persona.title}</span>
            </span>
          </div>
          <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1 flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
            <span>
              Anti-Cheat Verified: play counts increment only after listening to 70%+ of a track genuinely.
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)]">
            {(
              [
                ['7d', '7D'],
                ['30d', '30D'],
                ['1y', '1Y'],
                ['all', 'All-Time'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTimeRange(key)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
                  timeRange === key ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setActiveView('history')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs font-semibold text-white transition"
          >
            <History size={13} style={{ color: 'var(--accent)' }} />
            <span>History</span>
          </button>

          <button
            type="button"
            onClick={() => setPassportOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
          >
            <Shield size={13} style={{ color: 'var(--accent)' }} />
            <span>Passport PNG</span>
          </button>

          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
            >
              <Download size={13} style={{ color: 'var(--accent)' }} />
              <span>Export</span>
            </button>
            {exportMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-56 rounded-xl bg-[#0e1018] border border-white/15 shadow-2xl p-1.5 z-40 space-y-0.5">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-white hover:bg-white/10 transition flex items-center justify-between"
                >
                  <span>Full Stats Snapshot</span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">.JSON</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportTracksCsv}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-white hover:bg-white/10 transition flex items-center justify-between"
                >
                  <span>Track Listening Ledger</span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">.CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportTrophiesCsv}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-white hover:bg-white/10 transition flex items-center justify-between"
                >
                  <span>{achievements.length}-Trophy Report</span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">.CSV</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setWrappedOpen(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition hover:brightness-110 whitespace-nowrap shrink-0"
            style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
          >
            <Sparkles size={13} />
            <span>Interactive Wrapped</span>
          </button>

          {confirmReset ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleConfirmFullReset()}
                className="px-3 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition whitespace-nowrap shrink-0"
              >
                Reset Stats, LVL &amp; Quests
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-white transition whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setExportMenuOpen(false);
                setConfirmReset(true);
              }}
              title="Reset listening stats, Vault Level, XP, Prestige & completed quests"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-white transition whitespace-nowrap shrink-0"
            >
              <RotateCcw size={13} />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="vault-glass rounded-2xl border p-5">
          <div className="flex items-center justify-between text-[var(--text-muted)] text-[11px] uppercase tracking-wider">
            <span>Listening Time</span>
            <Clock size={14} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="text-3xl font-bold text-white mt-2 tabular-nums">{formatMinutes(scopedTotalSeconds)}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
            {timeRange === 'all' && activitySummary.activeDays > 0
              ? `Avg ${formatMinutes(activitySummary.avgSecondsPerActiveDay)}/active day (${activitySummary.activeDays}d)`
              : `${rangeLabel} listening total`}
          </div>
        </div>

        <div className="vault-glass rounded-2xl border p-5">
          <div className="flex items-center justify-between text-[var(--text-muted)] text-[11px] uppercase tracking-wider">
            <span>Verified Plays</span>
            <Flame size={14} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="text-3xl font-bold text-white mt-2 tabular-nums">{scopedTotalPlays.toLocaleString()}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
            {avgPlaysPerTrack} plays/song · {rangeLabel}
          </div>
        </div>

        <div className="vault-glass rounded-2xl border p-5">
          <div className="flex items-center justify-between text-[var(--text-muted)] text-[11px] uppercase tracking-wider">
            <span>Vault Discovery</span>
            <Music size={14} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="text-3xl font-bold text-white mt-2 tabular-nums">
            {uniqueTracksPlayed.toLocaleString()}
            <span className="text-sm font-mono text-[var(--text-muted)] font-normal ml-1.5">
              / {tracks.length.toLocaleString()}
            </span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
            {sonic.vaultHealth.exploredPct}% of local vault explored
          </div>
        </div>

        <div className="vault-glass rounded-2xl border p-5">
          <div className="flex items-center justify-between text-[var(--text-muted)] text-[11px] uppercase tracking-wider">
            <span>Daily Streak</span>
            <Award size={14} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="text-3xl font-bold text-white mt-2 tabular-nums">
            {currentStreak}
            <span className="text-base font-normal text-[var(--text-muted)] ml-1">day{currentStreak === 1 ? '' : 's'}</span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
            All-time best: {longestStreak} day{longestStreak === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {/* Daily Listening Goal Tracker */}
      <section className="vault-glass rounded-2xl border p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative w-16 h-16 shrink-0">
            <svg viewBox="0 0 64 64" className="w-16 h-16 -rotate-90">
              <circle
                cx="32"
                cy="32"
                r="26"
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="5"
              />
              <circle
                cx="32"
                cy="32"
                r="26"
                fill="none"
                stroke={dailyGoal.met ? '#34d399' : 'var(--accent)'}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={`${2 * Math.PI * 26}`}
                strokeDashoffset={`${2 * Math.PI * 26 * (1 - dailyGoal.pct / 100)}`}
                style={{ transition: 'stroke-dashoffset 400ms ease' }}
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center text-xs font-bold font-mono text-white tabular-nums">
              {dailyGoal.pct}%
            </div>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Target size={14} style={{ color: dailyGoal.met ? '#34d399' : 'var(--accent)' }} className="shrink-0" />
              <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">
                Daily Listening Goal
              </h2>
              {dailyGoal.met && (
                <span className="text-[10.5px] font-mono font-bold text-emerald-400 whitespace-nowrap shrink-0">
                  GOAL MET
                </span>
              )}
            </div>
            <div className="text-lg font-bold text-white mt-0.5 tabular-nums">
              {dailyGoal.todayMin} <span className="text-xs font-normal text-[var(--text-muted)]">/ {dailyGoal.goalMin} min today</span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
              {dailyGoal.met
                ? `Daily target complete · Goal reached on ${dailyGoal.daysMetLast14} of last 14 days`
                : `${dailyGoal.remainingMin} min left today · Goal reached on ${dailyGoal.daysMetLast14} of last 14 days`}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <span className="text-[10.5px] font-mono uppercase text-[var(--text-muted)] mr-1">Target</span>
          {[15, 30, 60, 90, 120].map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => setDailyGoalMinutes(mins)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold transition whitespace-nowrap ${
                dailyGoalMinutes === mins
                  ? 'bg-white text-black'
                  : 'bg-white/[0.06] text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.12]'
              }`}
            >
              {mins}m
            </button>
          ))}
        </div>
      </section>

      {/* Unified Vault Collector XP Hub, Active Buffs, Perk Tree, Prestige/Seasonal/Pinned, Quests, Wardrobe, Grails & Analytics */}
      <VaultXpHubSection xpSummary={xpSummary} xpLedger={xpLedger} />
      <ActiveBuffsAndShieldSection dailyActivity={dailyActivity} />
      <CollectorPerkTreeSection
        currentLevel={xpSummary.levelInfo.level}
        prestigeLevel={xpSummary.prestigeLevel}
      />
      <PrestigeSeasonalAndPinnedSection
        xpSummary={xpSummary}
        seasonalRank={seasonalRank}
        achievements={achievements}
      />
      <QuestsChallengesSection quests={activeQuests} />
      <UnlockablesWardrobeSection
        level={xpSummary.levelInfo.level}
        prestigeLevel={xpSummary.prestigeLevel}
      />
      <TopGrailsShowcaseSection tracks={tracks} trackPlays={trackPlays} topEras={topEras} />
      <PeriodComparisonsAndRecordsSection
        comparisons={periodComparisons}
        records={personalRecords}
        tracks={tracks}
      />

      {/* Compact Secondary Highlights Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="vault-glass rounded-xl border px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Peak Listening Day</div>
            <div className="text-sm font-bold text-white truncate mt-0.5 tabular-nums">
              {activitySummary.peakDay ? formatMinutes(activitySummary.peakDay.seconds) : '—'}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] truncate">
              {activitySummary.peakDay ? `${activitySummary.peakDay.label} · ${activitySummary.peakDay.plays} plays` : 'No active day yet'}
            </div>
          </div>
          <Calendar size={15} className="text-[var(--text-muted)] shrink-0" />
        </div>

        <div className="vault-glass rounded-xl border px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Sonic Center</div>
            <div className="text-sm font-bold font-mono text-white truncate mt-0.5 tabular-nums">
              {sonic.avgBpm ? `${sonic.avgBpm} BPM` : '—'}
              {sonic.topKeys[0] ? ` · ${sonic.topKeys[0].key}` : ''}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] truncate">
              {sonic.bpmSource === 'plays' ? 'Weighted by verified plays' : 'Across tagged vault'}
            </div>
          </div>
          <Sliders size={15} className="text-[var(--text-muted)] shrink-0" />
        </div>

        <div className="vault-glass rounded-xl border px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Favorites &amp; Runtime</div>
            <div className="text-sm font-bold text-white truncate mt-0.5 tabular-nums">
              {sonic.vaultHealth.favoritesCount.toLocaleString()} Liked
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] truncate tabular-nums">
              {formatMinutes(sonic.vaultHealth.totalDurationSec)} total vault audio
            </div>
          </div>
          <Heart size={15} className="text-rose-400 shrink-0" />
        </div>

        <div className="vault-glass rounded-xl border px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Archive Footprint</div>
            <div className="text-sm font-bold font-mono text-white truncate mt-0.5 tabular-nums">
              {formatBytes(sonic.vaultHealth.totalSizeBytes)}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] truncate tabular-nums">
              {sonic.vaultHealth.losslessPct}% lossless · {sonic.vaultHealth.avgBitrateKbps ? `${sonic.vaultHealth.avgBitrateKbps} kbps avg` : 'Local files'}
            </div>
          </div>
          <FileAudio size={15} className="text-[var(--text-muted)] shrink-0" />
        </div>
      </div>

      {/* Daily Activity Bar Chart (14D / 30D Toggle) */}
      <section className="vault-glass rounded-2xl border p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">
              Last {activityDays} Days Activity
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Hover any day for exact listening time and verified plays.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.05] border border-[var(--border-subtle)]">
              {([14, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setActivityDays(d)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                    activityDays === d ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>
            <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
              Peak: {formatMinutes(maxDailySec)}
            </span>
          </div>
        </div>
        <div className="grid gap-1.5 items-end h-36 pt-2" style={{ gridTemplateColumns: `repeat(${activityDays}, minmax(0, 1fr))` }}>
          {activityBars.map((d, idx) => {
            const pct = Math.max(d.seconds > 0 ? 8 : 3, Math.round((d.seconds / maxDailySec) * 100));
            const isToday = idx === activityBars.length - 1;
            const showLabel = activityDays === 14 ? idx % 2 === 0 || isToday : idx % 5 === 0 || isToday;
            return (
              <div
                key={d.key}
                className="flex flex-col items-center gap-1.5 h-full justify-end group"
                title={`${d.label}: ${formatMinutes(d.seconds)} (${d.plays} verified plays)`}
              >
                <div className="w-full flex-1 flex items-end">
                  <div
                    className="w-full rounded-t-md transition-all duration-300 group-hover:brightness-125"
                    style={{
                      height: `${pct}%`,
                      background:
                        d.seconds > 0
                          ? isToday
                            ? 'var(--accent)'
                            : 'color-mix(in srgb, var(--accent) 72%, rgba(255,255,255,0.22))'
                          : 'rgba(255,255,255,0.06)',
                    }}
                  />
                </div>
                <span className="text-[9px] font-mono text-[var(--text-muted)] truncate max-w-full h-3">
                  {showLabel ? d.label.split(' ')[1] ?? d.label : ''}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Listening Rhythm: 24-Hour Clock + Day of Week & Persona / Vaultle */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="vault-glass rounded-2xl border p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">24-Hour Listening Clock</h2>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                {clockStats.peakHour !== null
                  ? `Peak hour: ${formatHourLabel(clockStats.peakHour)} · ${persona.subtitle}`
                  : 'Complete verified plays to map your listening hours.'}
              </p>
            </div>
            <span
              className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase shrink-0"
              style={{ background: 'color-mix(in srgb, var(--accent) 18%, transparent)', color: 'var(--accent)' }}
            >
              {persona.tag}
            </span>
          </div>

          <div className="grid gap-1 items-end h-24 pt-2" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
            {clockStats.hours.map((count, h) => {
              const pct = count > 0 ? Math.max(12, Math.round((count / maxHourCount) * 100)) : 5;
              const isPeak = clockStats.peakHour === h && count > 0;
              return (
                <div
                  key={h}
                  className="h-full flex items-end group"
                  title={`${formatHourLabel(h)}: ${count} verified play${count === 1 ? '' : 's'}`}
                >
                  <div
                    className="w-full rounded-t transition-all group-hover:brightness-125"
                    style={{
                      height: `${pct}%`,
                      background: isPeak
                        ? 'var(--accent)'
                        : count > 0
                          ? 'color-mix(in srgb, var(--accent) 62%, rgba(255,255,255,0.2))'
                          : 'rgba(255,255,255,0.06)',
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[9.5px] font-mono text-[var(--text-muted)]">
            <span>12 AM</span>
            <span>6 AM</span>
            <span>12 PM</span>
            <span>6 PM</span>
            <span>11 PM</span>
          </div>

          <div className="grid grid-cols-4 gap-2 pt-1 border-t border-[var(--border-subtle)] text-center">
            {[
              ['Late Night', clockStats.timeBands.lateNight],
              ['Morning', clockStats.timeBands.morning],
              ['Afternoon', clockStats.timeBands.afternoon],
              ['Evening', clockStats.timeBands.evening],
            ].map(([label, pct]) => (
              <div key={String(label)} className="p-2 rounded-lg bg-white/[0.03]">
                <div className="text-[9.5px] text-[var(--text-muted)]">{label}</div>
                <div className="text-xs font-bold font-mono tabular-nums text-white mt-0.5">{pct}%</div>
              </div>
            ))}
          </div>
        </section>

        <section className="vault-glass rounded-2xl border p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">Day of Week Rhythm</h2>
              {clockStats.peakWeekday && (
                <span className="text-[11px] font-mono text-[var(--text-muted)]">
                  Top: <span className="text-white font-semibold">{clockStats.peakWeekday}</span>
                </span>
              )}
            </div>
            <div className="space-y-2">
              {clockStats.weekdays.map((w) => {
                const pct = w.plays > 0 ? Math.max(6, Math.round((w.plays / maxWeekdayCount) * 100)) : 0;
                const isPeak = clockStats.peakWeekday === w.day && w.plays > 0;
                return (
                  <div key={w.day} className="flex items-center gap-2.5 text-xs">
                    <span className="w-8 font-mono text-[11px] text-[var(--text-secondary)]">{w.short}</span>
                    <div className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          background: isPeak ? 'var(--accent)' : 'rgba(255,255,255,0.34)',
                        }}
                      />
                    </div>
                    <span className="w-10 text-right font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                      {w.plays}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 999 Vaultle Daily Games Summary */}
          <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: 'color-mix(in srgb, var(--accent) 18%, transparent)', color: 'var(--accent)' }}
              >
                <Gamepad2 size={16} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">999 Vaultle Daily Games</div>
                <div className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                  {vaultleSummary.played > 0
                    ? `${vaultleSummary.played} played · ${vaultleSummary.winRate}% win rate · Best streak ${vaultleSummary.bestStreak}d`
                    : '4 daily & endless Juice WRLD guessing modes'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('games')}
              className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white shrink-0 transition"
            >
              Play
            </button>
          </div>
        </section>
      </div>

      {/* Top Tracks + Top Eras */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Tracks */}
        <section className="vault-glass rounded-2xl border p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">Top 10 Tracks</h2>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.05] border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setTopTrackSort('plays')}
                className={`px-2 py-0.5 rounded text-[10.5px] font-semibold transition ${
                  topTrackSort === 'plays' ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                Plays
              </button>
              <button
                type="button"
                onClick={() => setTopTrackSort('time')}
                className={`px-2 py-0.5 rounded text-[10.5px] font-semibold transition ${
                  topTrackSort === 'time' ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                Time
              </button>
            </div>
          </div>
          {topTracks.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">
              Listen to at least 70% of a song to earn your first verified play!
            </p>
          ) : (
            <div className="space-y-1.5">
              {topTracks.map(({ track, plays, seconds }, idx) => (
                <div
                  key={track.id}
                  onClick={() => void playTrack(track, tracks)}
                  className="group flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.06] cursor-pointer transition"
                >
                  <span className="w-5 text-center font-mono text-xs font-bold text-[var(--text-muted)] tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="w-10 h-10 rounded-lg overflow-hidden bg-white/[0.06] shrink-0">
                    <TrackCover track={track} iconSize={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">{track.title}</div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {track.artist} {track.eraCode ? `· ${track.eraCode}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono font-bold tabular-nums" style={{ color: 'var(--accent)' }}>
                      {topTrackSort === 'plays' ? `${plays} plays` : formatMinutes(seconds)}
                    </div>
                    <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                      {topTrackSort === 'plays' ? formatMinutes(seconds) : `${plays} plays`}
                    </div>
                  </div>
                  <Play size={13} className="opacity-0 group-hover:opacity-100 text-white shrink-0" fill="currentColor" />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Top Eras (Clickable -> Tracker) */}
        <section className="vault-glass rounded-2xl border p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">Top Eras by Listening Time</h2>
            <span className="text-[10.5px] text-[var(--text-muted)]">Click to filter Tracker</span>
          </div>
          {topEras.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">No era listening data in {rangeLabel.toLowerCase()}.</p>
          ) : (
            <div className="space-y-3">
              {topEras.map(({ era: code, seconds: secs, pct: sharePct }) => {
                const era = ERA_BY_CODE.get(code);
                const accent = getEraAccent(code);
                const barPct = Math.max(4, Math.round((secs / maxEraSec) * 100));
                const clickable = code !== 'UNTAGGED';
                return (
                  <button
                    key={code}
                    type="button"
                    disabled={!clickable}
                    onClick={() =>
                      clickable &&
                      openTrackerWithFilter({
                        kind: 'era',
                        label: `Era: ${era?.name ?? code}`,
                        value: code,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="group w-full text-left space-y-1.5 disabled:cursor-default cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white group-hover:text-[var(--accent)] transition inline-flex items-center gap-1">
                        <span>{era?.name ?? code}</span>
                        {clickable && <ArrowUpRight size={11} className="opacity-0 group-hover:opacity-100" />}
                      </span>
                      <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                        {formatMinutes(secs)} · <span className="text-white/80">{sharePct}%</span>
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                      <div className="h-full rounded-full transition-all" style={{ width: `${barPct}%`, background: accent }} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Creators Row: Top Producers, Top Engineers, Top Featured Artists (All Clickable -> Tracker) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <section className="vault-glass rounded-2xl border p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
              <Disc3 size={14} style={{ color: 'var(--accent)' }} />
              <span>Top Producers</span>
            </h2>
            <span className="text-[10px] font-mono text-[var(--text-muted)]">{rangeLabel}</span>
          </div>
          {topProducers.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">Auto-tag tracks to track favorite producers.</p>
          ) : (
            <div className="space-y-1.5">
              {topProducers.slice(0, 6).map(({ name, plays }, i) => (
                <button
                  key={name}
                  type="button"
                  onClick={() =>
                    openTrackerWithFilter({
                      kind: 'producer',
                      label: `Producer: ${name}`,
                      value: name,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="group w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] text-xs transition cursor-pointer"
                >
                  <span className="text-white font-medium truncate group-hover:text-[var(--accent)] transition">
                    <span className="font-mono text-[var(--text-muted)] mr-2">{i + 1}.</span>
                    {name}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)] shrink-0 ml-2">{plays}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="vault-glass rounded-2xl border p-5 space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Headphones size={14} style={{ color: 'var(--accent)' }} />
            <span>Top Engineers</span>
          </h2>
          {sonic.topEngineers.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">Auto-tag tracks to see top studio engineers.</p>
          ) : (
            <div className="space-y-1.5">
              {sonic.topEngineers.map((eng, i) => (
                <button
                  key={eng.name}
                  type="button"
                  onClick={() =>
                    openTrackerWithFilter({
                      kind: 'engineer',
                      label: `Engineer: ${eng.name}`,
                      value: eng.name,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="group w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] text-xs transition cursor-pointer"
                >
                  <span className="text-white font-medium truncate group-hover:text-[var(--accent)] transition">
                    <span className="font-mono text-[var(--text-muted)] mr-2">{i + 1}.</span>
                    {eng.name}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)] shrink-0 ml-2">
                    {eng.plays > 0 ? `${eng.plays}p` : `${eng.tracksCount}t`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="vault-glass rounded-2xl border p-5 space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Users size={14} style={{ color: 'var(--accent)' }} />
            <span>Top Collaborators</span>
          </h2>
          {sonic.topFeaturedArtists.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">Featured collaborators appear once vault tracks are tagged.</p>
          ) : (
            <div className="space-y-1.5">
              {sonic.topFeaturedArtists.map((fa, i) => (
                <button
                  key={fa.name}
                  type="button"
                  onClick={() =>
                    openTrackerWithFilter({
                      kind: 'artist',
                      label: `Artist: ${fa.name}`,
                      value: fa.name,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="group w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] text-xs transition cursor-pointer"
                >
                  <span className="text-white font-medium truncate group-hover:text-[var(--accent)] transition">
                    <span className="font-mono text-[var(--text-muted)] mr-2">{i + 1}.</span>
                    {fa.name}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)] shrink-0 ml-2">
                    {fa.plays > 0 ? `${fa.plays}p` : `${fa.tracksCount}t`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Sonic DNA + Top Studios & Recording Years */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Tempo (BPM) & Musical Keys */}
        <section className="vault-glass rounded-2xl border p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">Sonic DNA · Tempo &amp; Keys</h2>
            {sonic.avgBpm && (
              <span className="text-xs font-mono font-bold tabular-nums" style={{ color: 'var(--accent)' }}>
                Avg {sonic.avgBpm} BPM
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            {sonic.bpmBuckets.map((b) => (
              <div key={b.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/90 font-medium">
                    {b.label} <span className="text-[10.5px] font-mono text-[var(--text-muted)] ml-1">{b.range}</span>
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">{b.pct}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${b.pct}%`, background: 'var(--accent)' }}
                  />
                </div>
              </div>
            ))}
          </div>

          {sonic.topKeys.length > 0 && (
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
              <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                Top Musical Keys (Click to Filter Tracker)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {sonic.topKeys.map((k) => (
                  <button
                    key={k.key}
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'key',
                        label: `Musical Key: ${k.key}`,
                        value: k.key,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-[var(--accent)] hover:text-black text-xs font-mono font-semibold text-white transition cursor-pointer"
                  >
                    <span>{k.key}</span>
                    <span className="text-[10px] opacity-65 tabular-nums">
                      {k.weight > 0 ? `${k.weight}p` : `${k.tracksCount}`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Recording Studios / Places & Recording Year Timeline */}
        <section className="vault-glass rounded-2xl border p-5 space-y-4">
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
              <MapPin size={14} style={{ color: 'var(--accent)' }} />
              <span>Top Recording Studios &amp; Places</span>
            </h2>
            {sonic.topLocations.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-2">
                Auto-tag songs with juicewrld.io metadata to discover Juice WRLD&apos;s recording locations in your vault.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {sonic.topLocations.map((loc) => (
                  <button
                    key={loc.location}
                    type="button"
                    onClick={() =>
                      openTrackerWithFilter({
                        kind: 'location',
                        label: `Location: ${loc.location}`,
                        value: loc.location,
                        sortMode: 'oldest-recorded',
                      })
                    }
                    className="group flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.06] text-left transition cursor-pointer"
                  >
                    <span className="text-xs font-medium text-white truncate group-hover:text-[var(--accent)] transition" title={loc.location}>
                      {loc.location}
                    </span>
                    <span className="text-[10.5px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                      {loc.plays > 0 ? `${loc.plays}p · ` : ''}{loc.tracksCount}t
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {sonic.yearTimeline.length > 0 && (
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                  Recording Year Distribution
                </div>
                <span className="text-[10px] text-[var(--text-muted)]">Click year to view in Tracker</span>
              </div>
              <div className="grid gap-1.5 items-end h-24 pt-1" style={{ gridTemplateColumns: `repeat(${sonic.yearTimeline.length}, minmax(0, 1fr))` }}>
                {sonic.yearTimeline.map((y) => {
                  const metric = y.plays > 0 ? y.plays : y.tracksCount;
                  const pct = Math.max(12, Math.round((metric / maxYearTracks) * 100));
                  return (
                    <button
                      key={y.year}
                      type="button"
                      onClick={() =>
                        openTrackerWithFilter({
                          kind: 'recordedDate',
                          label: `Recorded in ${y.year}`,
                          value: String(y.year),
                          dateText: String(y.year),
                          sortMode: 'oldest-recorded',
                        })
                      }
                      className="h-full flex flex-col items-center justify-end gap-1 group cursor-pointer"
                      title={`${y.year}: ${y.tracksCount} tracks · ${y.plays} plays · ${formatMinutes(y.seconds)}`}
                    >
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className="w-full rounded-t-md transition-all group-hover:brightness-125"
                          style={{
                            height: `${pct}%`,
                            background:
                              y.plays > 0
                                ? 'var(--accent)'
                                : 'color-mix(in srgb, var(--accent) 45%, rgba(255,255,255,0.22))',
                          }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-[var(--text-secondary)] group-hover:text-white">
                        {y.year}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Vault Health & Status Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="vault-glass rounded-2xl border p-5 space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">Vault Collection Coverage</h2>
          <div className="space-y-3">
            {[
              {
                label: 'Vault Explored (Played)',
                count: `${sonic.vaultHealth.exploredCount.toLocaleString()} / ${sonic.vaultHealth.totalTracks.toLocaleString()}`,
                pct: sonic.vaultHealth.exploredPct,
                color: 'var(--accent)',
              },
              {
                label: 'Enriched with juicewrld.io',
                count: `${sonic.vaultHealth.taggedCount.toLocaleString()} tracks`,
                pct: sonic.vaultHealth.taggedPct,
                color: '#38bdf8',
              },
              {
                label: 'Synced .LRC Lyrics Ready',
                count: `${sonic.vaultHealth.lyricsCount.toLocaleString()} tracks`,
                pct: sonic.vaultHealth.lyricsPct,
                color: '#c084fc',
              },
              {
                label: 'Lossless Audio (FLAC / WAV)',
                count: `${sonic.vaultHealth.losslessCount.toLocaleString()} tracks`,
                pct: sonic.vaultHealth.losslessPct,
                color: '#34d399',
              },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/90 font-medium">{row.label}</span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                    {row.count} · <span className="text-white font-semibold">{row.pct}%</span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${row.pct}%`, background: row.color }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Status Mix */}
        <section className="vault-glass rounded-2xl border p-5 space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">Release Status Mix</h2>
          {statusBreakdown.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6">
              Play tagged tracks to see Released vs Leaked vs Session listening ratios.
            </p>
          ) : (
            <div className="space-y-3">
              {statusBreakdown.map((item) => (
                <button
                  key={item.status}
                  type="button"
                  disabled={item.status === 'untagged'}
                  onClick={() =>
                    item.status !== 'untagged' &&
                    openTrackerWithFilter({
                      kind: 'status',
                      label: `Status: ${item.status}`,
                      value: item.status,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="group w-full text-left space-y-1 disabled:cursor-default cursor-pointer"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="capitalize font-medium text-white group-hover:text-[var(--accent)] transition">
                      {item.status}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                      {item.plays} plays · {item.pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${item.pct}%`,
                        background:
                          item.status === 'released'
                            ? '#4ade80'
                            : item.status === 'leaked'
                              ? '#c084fc'
                              : 'var(--accent)',
                      }}
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 16-Week Listening Heatmap + Session & Loyalty Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 vault-glass rounded-2xl border p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
                <Activity size={14} style={{ color: 'var(--accent)' }} />
                <span>16-Week Listening Heatmap</span>
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                {heatmap.activeDays} active days · {formatMinutes(heatmap.totalSeconds)} · {heatmap.totalPlays} verified plays
              </p>
            </div>
            <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
              <span>Less</span>
              {[0, 1, 2, 3, 4].map((lvl) => (
                <span
                  key={lvl}
                  className="w-2.5 h-2.5 rounded-[3px] inline-block"
                  style={{
                    background:
                      lvl === 0
                        ? 'rgba(255,255,255,0.06)'
                        : lvl === 1
                          ? 'color-mix(in srgb, var(--accent) 26%, rgba(255,255,255,0.06))'
                          : lvl === 2
                            ? 'color-mix(in srgb, var(--accent) 50%, rgba(255,255,255,0.06))'
                            : lvl === 3
                              ? 'color-mix(in srgb, var(--accent) 76%, rgba(255,255,255,0.08))'
                              : 'var(--accent)',
                  }}
                />
              ))}
              <span>More</span>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="flex items-start gap-2 min-w-[420px]">
              <div className="grid grid-rows-7 gap-1.5 text-[9px] font-mono text-[var(--text-muted)] pt-0.5 shrink-0">
                <span className="h-3.5 leading-[14px]">Sun</span>
                <span className="h-3.5 leading-[14px]" />
                <span className="h-3.5 leading-[14px]">Tue</span>
                <span className="h-3.5 leading-[14px]" />
                <span className="h-3.5 leading-[14px]">Thu</span>
                <span className="h-3.5 leading-[14px]" />
                <span className="h-3.5 leading-[14px]">Sat</span>
              </div>
              <div
                className="grid grid-rows-7 grid-flow-col gap-1.5 flex-1"
                style={{ gridAutoColumns: 'minmax(12px, 1fr)' }}
              >
                {heatmap.cells.map((cell) => (
                  <div
                    key={cell.dateKey}
                    className="h-3.5 rounded-[3px] transition-transform hover:scale-110"
                    title={`${cell.label}: ${formatMinutes(cell.seconds)} (${cell.plays} verified plays)`}
                    style={{
                      background:
                        cell.level === 0
                          ? 'rgba(255,255,255,0.06)'
                          : cell.level === 1
                            ? 'color-mix(in srgb, var(--accent) 28%, rgba(255,255,255,0.06))'
                            : cell.level === 2
                              ? 'color-mix(in srgb, var(--accent) 52%, rgba(255,255,255,0.06))'
                              : cell.level === 3
                                ? 'color-mix(in srgb, var(--accent) 78%, rgba(255,255,255,0.08))'
                                : 'var(--accent)',
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="lg:col-span-5 vault-glass rounded-2xl border p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
              <Repeat size={14} style={{ color: 'var(--accent)' }} />
              <span>Sessions &amp; Loyalty</span>
            </h2>
            <span className="text-[10.5px] font-mono text-[var(--text-muted)]">{rangeLabel}</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Listening Sessions</div>
              <div className="text-lg font-bold font-mono text-white tabular-nums mt-0.5">
                {deepStats.sessions.totalSessions.toLocaleString()}
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)] tabular-nums">
                Avg {formatMinutes(deepStats.sessions.avgSessionSec)} · {deepStats.sessions.avgTracksPerSession} tracks
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Replay Loyalty</div>
              <div className="text-lg font-bold font-mono text-white tabular-nums mt-0.5">
                {deepStats.sessions.repeatRatePct}%
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)] tabular-nums">
                Top 10 share: {deepStats.sessions.loyaltyTop10Pct}% of plays
              </div>
            </div>
          </div>

          {deepStats.sessions.longestSession && (
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Longest Binge Session</div>
                <div className="text-xs font-semibold text-white truncate tabular-nums mt-0.5">
                  {formatMinutes(deepStats.sessions.longestSession.totalSeconds)} ·{' '}
                  {deepStats.sessions.longestSession.entries.length} plays
                  {deepStats.sessions.longestSession.dominantEra
                    ? ` · ${deepStats.sessions.longestSession.dominantEra}`
                    : ''}
                </div>
                <div className="text-[10.5px] text-[var(--text-muted)] tabular-nums">
                  {new Date(deepStats.sessions.longestSession.startedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </div>
              </div>
              <button
                type="button"
                onClick={handleReplayLongestSession}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-semibold text-white shrink-0 transition"
              >
                Replay
              </button>
            </div>
          )}

          {deepStats.sessions.obsessedTrack && (
            <div
              onClick={() => void playTrack(deepStats.sessions.obsessedTrack!.track, tracks)}
              className="rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] px-3 py-2.5 flex items-center gap-3 cursor-pointer transition"
            >
              <div className="w-9 h-9 rounded-lg overflow-hidden bg-white/[0.06] shrink-0">
                <TrackCover track={deepStats.sessions.obsessedTrack.track} iconSize={14} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Most Obsessed Track</div>
                <div className="text-xs font-semibold text-white truncate">
                  {deepStats.sessions.obsessedTrack.track.title}
                </div>
              </div>
              <div className="text-right shrink-0 font-mono tabular-nums">
                <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
                  {deepStats.sessions.obsessedTrack.plays}p
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  {deepStats.sessions.obsessedTrack.sharePct}% share
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 12-Era Mastery Progression (Levels 1-100 & Emblems) */}
      <EraMasteryGridSection eraMastery={eraMasteryList} />

      {/* Producer Mastery Progression (Levels 1-100 & Emblems) */}
      <ProducerMasteryGridSection producerMastery={producerMasteryList} />

      {/* 5-Star Ratings & Custom Tags Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="vault-glass rounded-2xl border p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
              <Star size={14} className="text-amber-400" fill="currentColor" />
              <span>5-Star Rating Distribution</span>
            </h2>
            <span className="text-xs font-mono font-bold text-amber-300 tabular-nums">
              {deepStats.ratings.avgRating !== null
                ? `${deepStats.ratings.avgRating.toFixed(2)} ★ avg`
                : 'No ratings yet'}
            </span>
          </div>

          <div className="space-y-2.5">
            {deepStats.ratings.distribution.map((row) => (
              <div key={row.stars} className="flex items-center gap-3 text-xs">
                <span className="w-10 font-mono text-[11px] text-amber-300 font-semibold tabular-nums shrink-0">
                  {row.stars} ★
                </span>
                <div className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${row.pct}%`,
                      background: row.stars >= 4 ? '#f59e0b' : 'rgba(255,255,255,0.32)',
                    }}
                  />
                </div>
                <span className="w-16 text-right font-mono text-[11px] text-[var(--text-secondary)] tabular-nums shrink-0">
                  {row.count} ({row.pct}%)
                </span>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
            <span>{deepStats.ratings.ratedCount.toLocaleString()} rated tracks</span>
            <span>{deepStats.ratings.unratedCount.toLocaleString()} unrated</span>
          </div>
        </section>

        <section className="vault-glass rounded-2xl border p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
              <Tag size={14} style={{ color: 'var(--accent)' }} />
              <span>Custom User Tags</span>
            </h2>
            <span className="text-[10.5px] text-[var(--text-muted)]">Click tag to filter Library</span>
          </div>

          {deepStats.topTags.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">
              Add custom tags to tracks (e.g. Grail, Late Night, Studio, Hype) to see tag analytics here.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {deepStats.topTags.map((t) => (
                <button
                  key={t.tag}
                  type="button"
                  onClick={() => handleOpenTagInLibrary(t.tag)}
                  className="group flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] text-xs transition cursor-pointer"
                >
                  <span className="font-medium text-white truncate group-hover:text-[var(--accent)] transition">
                    #{t.tag}
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)] tabular-nums shrink-0">
                    {t.tracksCount}t · {t.plays}p
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Audio Codecs, Track Length Distribution & Vault Enrichment */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="vault-glass rounded-2xl border p-5 space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <FileAudio size={14} style={{ color: 'var(--accent)' }} />
            <span>Audio Format &amp; Storage Mix</span>
          </h2>
          {deepStats.formats.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">Scan local tracks to inspect audio codecs.</p>
          ) : (
            <div className="space-y-3">
              {deepStats.formats.map((f) => (
                <div key={f.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-white font-medium">{f.label}</span>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                      {f.count.toLocaleString()} ({f.pct}%) · {formatBytes(f.bytes)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${f.pct}%`,
                        background:
                          f.id === 'flac' || f.id === 'wav'
                            ? '#34d399'
                            : f.id === 'mp3_320'
                              ? 'var(--accent)'
                              : 'rgba(255,255,255,0.35)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-[var(--border-subtle)] grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            {[
              ['Saved DSP', deepStats.enrichment.dspProfilesCount],
              ['Session Edits', deepStats.enrichment.sessionEditsCount],
              ['Pinned Notes', deepStats.enrichment.notesCount],
              ['Chapters', deepStats.enrichment.chaptersCount],
            ].map(([label, val]) => (
              <div key={String(label)} className="rounded-lg bg-white/[0.03] px-2 py-2">
                <div className="text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">{label}</div>
                <div className="text-sm font-bold font-mono text-white tabular-nums mt-0.5">{val}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="vault-glass rounded-2xl border p-5 space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Clock size={14} style={{ color: 'var(--accent)' }} />
            <span>Track Runtime Distribution</span>
          </h2>
          <div className="space-y-3">
            {deepStats.lengthBuckets.map((b) => (
              <div key={b.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white font-medium">
                    {b.label}{' '}
                    <span className="text-[10.5px] font-mono text-[var(--text-muted)] ml-1">{b.range}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {b.count.toLocaleString()}t ({b.pct}%) · {b.plays}p
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${b.pct}%`, background: 'var(--accent)' }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Listening Milestones */}
      <section className="vault-glass rounded-2xl border p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Trophy size={14} className="text-amber-400" />
            <span>Vault Milestones</span>
          </h2>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">All-Time Progression</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {deepStats.milestones.map((m) => (
            <div key={m.id} className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] truncate">
                  {m.label}
                </span>
                <span className="text-[10px] font-mono font-semibold text-white/80 shrink-0">{m.tier}</span>
              </div>
              <div className="text-base font-bold font-mono text-white tabular-nums">
                {m.current}
                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                  {' '}
                  / {m.target} {m.unit}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${m.pct}%`, background: 'var(--accent)' }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Saved Lyric Quote Cards Gallery */}
      <SavedLyricQuotesSection quotes={savedQuotes} tracks={tracks} />

      {/* 999 Vault Trophy Room (Dynamic Catalog, 6 Rarities & Multi-Tier Chains) */}
      <section className="vault-glass rounded-2xl border p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
              <Trophy size={14} className="text-amber-400" />
              <span>999 Vault Trophy Room</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {achievementSummary.unlocked} of {achievementSummary.total} achievements unlocked ({achievementSummary.completionPct}%) ·{' '}
              <span className="font-semibold" style={{ color: achievementSummary.trophyDivisionAccent }}>
                {achievementSummary.trophyDivision}
              </span>{' '}
              ·{' '}
              <span className="font-mono">
                {achievementSummary.earnedPoints.toLocaleString()} / {achievementSummary.maxPoints.toLocaleString()} Trophy Score
              </span>
            </p>
          </div>

          {/* Search, Chain Grouping, Sort & Status Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={achievementSearch}
                onChange={(e) => setAchievementSearch(e.target.value)}
                placeholder={`Search ${achievementSummary.total} trophies...`}
                className="vault-input pl-7 pr-2.5 py-1 text-[11px] text-white placeholder:text-[var(--text-muted)] w-44"
              />
            </div>

            <button
              type="button"
              onClick={() => setGroupChains((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-semibold border transition whitespace-nowrap ${
                groupChains
                  ? 'bg-white text-black border-white'
                  : 'bg-white/[0.04] border-white/[0.1] text-[var(--text-secondary)] hover:text-white'
              }`}
              title="Group multi-tier Tier I–V progression chains into compact cards"
            >
              <GitBranch size={11} />
              <span>Group Chains</span>
            </button>

            <select
              value={achievementSort}
              onChange={(e) => setAchievementSort(e.target.value as typeof achievementSort)}
              className="vault-input px-2.5 py-1 text-[11px] text-white"
              aria-label="Sort achievements"
            >
              <option value="default">Sort: Default</option>
              <option value="closest">Sort: Closest</option>
              <option value="rarity-desc">Sort: Rarity</option>
              <option value="xp-desc">Sort: Highest XP</option>
              <option value="unlocked-first">Sort: Unlocked First</option>
            </select>

            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.05] border border-[var(--border-subtle)]">
              {(
                [
                  ['all', `All (${achievementSummary.total})`],
                  ['unlocked', `Unlocked (${achievementSummary.unlocked})`],
                  ['locked', `Locked (${achievementSummary.total - achievementSummary.unlocked})`],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setAchievementStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold transition whitespace-nowrap ${
                    achievementStatusFilter === st
                      ? 'bg-white text-black'
                      : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Trophy Score Division & 6-Rarity Breakdown Banner */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 rounded-xl bg-white/[0.03] border border-white/[0.07] p-4">
          <div className="lg:col-span-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                Trophy Score Division
              </span>
              <span className="text-[11px] font-mono font-bold text-amber-400 tabular-nums">
                {achievementSummary.earnedPoints.toLocaleString()} pts
              </span>
            </div>
            <div
              className="text-lg font-extrabold tracking-tight"
              style={{ color: achievementSummary.trophyDivisionAccent }}
            >
              {achievementSummary.trophyDivision}
            </div>
            <div className="h-2 rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${
                    achievementSummary.nextDivisionPoints
                      ? Math.min(100, Math.round((achievementSummary.earnedPoints / achievementSummary.nextDivisionPoints) * 100))
                      : 100
                  }%`,
                  background: `linear-gradient(90deg, var(--accent), ${achievementSummary.trophyDivisionAccent})`,
                }}
              />
            </div>
            <div className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
              {achievementSummary.nextDivisionTitle && achievementSummary.nextDivisionPoints
                ? `${Math.max(0, achievementSummary.nextDivisionPoints - achievementSummary.earnedPoints).toLocaleString()} pts to ${achievementSummary.nextDivisionTitle}`
                : 'Highest Trophy Division Reached'}
            </div>
          </div>

          {/* 6-Rarity Filter Buttons */}
          <div className="lg:col-span-8 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                Trophies by Rarity (Click to Filter)
              </span>
              {achievementRarityFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setAchievementRarityFilter('all')}
                  className="text-[10px] font-semibold hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  Clear Rarity
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {(
                ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'] as AchievementRarity[]
              ).map((rarity) => {
                const meta = ACHIEVEMENT_RARITY_META[rarity];
                const counts = achievementSummary.byRarity[rarity];
                const active = achievementRarityFilter === rarity;
                return (
                  <button
                    key={rarity}
                    type="button"
                    onClick={() => setAchievementRarityFilter(active ? 'all' : rarity)}
                    className={`rounded-lg border px-2.5 py-2 text-left transition cursor-pointer ${
                      active
                        ? 'bg-white/[0.14] border-white/35'
                        : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="text-[9.5px] font-mono uppercase font-bold truncate" style={{ color: meta.color }}>
                      {meta.label}
                    </div>
                    <div className="text-xs font-bold font-mono text-white tabular-nums mt-0.5">
                      {counts.unlocked}
                      <span className="text-[var(--text-muted)] font-normal">/{counts.total}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Closest Next Unlocks */}
        {achievementSummary.closestLocked.length > 0 && (
          <div className="space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Closest Next Unlocks
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {achievementSummary.closestLocked.map((ach) => {
                const pct = ach.target > 0 ? Math.min(100, Math.round((ach.progress / ach.target) * 100)) : 0;
                const rMeta = ACHIEVEMENT_RARITY_META[ach.rarity];
                return (
                  <div
                    key={ach.id}
                    className="rounded-xl bg-white/[0.03] border border-white/[0.08] px-3 py-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">{ach.title}</span>
                      <span className="text-[10px] font-mono font-semibold shrink-0 tabular-nums" style={{ color: rMeta.color }}>
                        +{ach.points} XP · {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, background: rMeta.color }}
                      />
                    </div>
                    <div className="text-[10px] font-mono text-[var(--text-muted)] truncate tabular-nums">
                      {ach.progressLabel}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* All 13 Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', 'All', achievementSummary.unlocked, achievementSummary.total],
              ['listening', 'Listening', achievementSummary.byCategory.listening.unlocked, achievementSummary.byCategory.listening.total],
              ['streak', 'Streaks', achievementSummary.byCategory.streak.unlocked, achievementSummary.byCategory.streak.total],
              ['collection', 'Collection', achievementSummary.byCategory.collection.unlocked, achievementSummary.byCategory.collection.total],
              ['eras', 'Eras', achievementSummary.byCategory.eras.unlocked, achievementSummary.byCategory.eras.total],
              ['producers', 'Producers', achievementSummary.byCategory.producers.unlocked, achievementSummary.byCategory.producers.total],
              ['studio', 'Studio', achievementSummary.byCategory.studio.unlocked, achievementSummary.byCategory.studio.total],
              ['mixtapes', 'Tape Deck', achievementSummary.byCategory.mixtapes.unlocked, achievementSummary.byCategory.mixtapes.total],
              ['discovery', 'Discovery & Bingo', achievementSummary.byCategory.discovery.unlocked, achievementSummary.byCategory.discovery.total],
              ['vaultle', 'Vaultle', achievementSummary.byCategory.vaultle.unlocked, achievementSummary.byCategory.vaultle.total],
              ['arena', 'Arena & Brackets', achievementSummary.byCategory.arena.unlocked, achievementSummary.byCategory.arena.total],
              ['mastery', 'Mastery & Prestige', achievementSummary.byCategory.mastery.unlocked, achievementSummary.byCategory.mastery.total],
              ['social', 'Profile & Social', achievementSummary.byCategory.social.unlocked, achievementSummary.byCategory.social.total],
              ['secret', 'Secrets', achievementSummary.byCategory.secret.unlocked, achievementSummary.byCategory.secret.total],
            ] as const
          ).map(([cat, label, uCount, tCount]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setAchievementFilter(cat)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition whitespace-nowrap tabular-nums border ${
                achievementFilter === cat
                  ? 'bg-white text-black border-white'
                  : 'bg-white/[0.04] border-white/[0.08] text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              {label}{' '}
              <span className={achievementFilter === cat ? 'opacity-70' : 'text-[var(--text-muted)]'}>
                {uCount}/{tCount}
              </span>
            </button>
          ))}
        </div>

        {/* Grouped Multi-Tier Tier I-V Chains */}
        {groupedAchievementDisplay.chains.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Multi-Tier Progressive Chains (Tier I → V)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {groupedAchievementDisplay.chains.map((chain) => {
                const unlockedSteps = chain.steps.filter((s) => s.unlocked);
                const highestUnlocked = unlockedSteps[unlockedSteps.length - 1] ?? null;
                const activeStep = chain.steps.find((s) => !s.unlocked) ?? chain.steps[chain.steps.length - 1]!;
                const activeMeta = ACHIEVEMENT_RARITY_META[activeStep.rarity];
                const pct =
                  activeStep.target > 0
                    ? Math.min(100, Math.round((activeStep.progress / activeStep.target) * 100))
                    : 0;
                const isPinned = highestUnlocked
                  ? pinnedAchievementIds.includes(highestUnlocked.id)
                  : false;
                const chainXpEarned = unlockedSteps.reduce((sum, s) => sum + s.points, 0);
                const chainXpTotal = chain.steps.reduce((sum, s) => sum + s.points, 0);

                return (
                  <div
                    key={chain.chainId}
                    className="rounded-xl border border-white/[0.1] bg-white/[0.03] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold text-white truncate">
                            {chain.chainLabel}
                          </span>
                          <span className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums shrink-0">
                            {unlockedSteps.length}/{chain.steps.length} Tiers
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                          {activeStep.unlocked
                            ? `Chain Complete · ${activeStep.title}`
                            : `Next: ${activeStep.title} — ${activeStep.description}`}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {highestUnlocked && (
                          <button
                            type="button"
                            onClick={() => handlePinToggle(highestUnlocked)}
                            className={`p-1.5 rounded-lg border text-[10px] transition ${
                              isPinned
                                ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                                : 'bg-white/[0.04] border-white/[0.1] text-white/60 hover:text-white'
                            }`}
                            title={isPinned ? 'Unpin from Showcase' : `Pin ${highestUnlocked.title}`}
                          >
                            <Pin size={11} />
                          </button>
                        )}
                        <div className="text-right font-mono tabular-nums">
                          <div className="text-[10.5px] font-bold text-amber-300">
                            {chainXpEarned}/{chainXpTotal} XP
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 5-Pip Staircase */}
                    <div className="grid grid-cols-5 gap-1.5">
                      {chain.steps.map((st, idx) => {
                        const rMeta = ACHIEVEMENT_RARITY_META[st.rarity];
                        const roman = ['I', 'II', 'III', 'IV', 'V'][idx] ?? String(idx + 1);
                        return (
                          <div
                            key={st.id}
                            title={`${st.title} (${rMeta.label}, +${st.points} XP) — ${st.progressLabel}`}
                            className={`rounded-lg px-2 py-1.5 text-center border font-mono ${
                              st.unlocked
                                ? 'bg-white/[0.08] text-white'
                                : 'bg-white/[0.02] border-white/[0.06] text-[var(--text-muted)]'
                            }`}
                            style={st.unlocked ? { borderColor: `${rMeta.color}66` } : undefined}
                          >
                            <div className="text-[10px] font-black" style={{ color: st.unlocked ? rMeta.color : undefined }}>
                              {roman}
                            </div>
                            <div className="text-[9px] tabular-nums opacity-75">+{st.points}</div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="space-y-1">
                      <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${pct}%`,
                            background: activeStep.unlocked ? activeMeta.color : 'var(--accent)',
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                        <span>{activeStep.progressLabel}</span>
                        <span style={{ color: activeMeta.color }}>{activeMeta.label}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Standalone / Flat Achievements Grid */}
        {visibleAchievements.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            No achievements match the selected filters.
          </div>
        ) : (
          groupedAchievementDisplay.singles.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {groupedAchievementDisplay.singles.map((ach) => {
                const isHiddenSecret = Boolean(ach.secret && !ach.unlocked);
                const pct = ach.target > 0 ? Math.min(100, Math.round((ach.progress / ach.target) * 100)) : 0;
                const rMeta = ACHIEVEMENT_RARITY_META[ach.rarity];
                const isPinned = pinnedAchievementIds.includes(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`rounded-xl border p-3.5 space-y-2.5 transition ${
                      ach.unlocked
                        ? 'bg-white/[0.05] border-white/[0.15]'
                        : isHiddenSecret
                          ? 'bg-purple-500/[0.04] border-purple-400/20'
                          : 'bg-white/[0.02] border-white/[0.06] opacity-85'
                    }`}
                    style={ach.unlocked && ach.rarity === 'mythic' ? { borderColor: `${rMeta.color}66` } : undefined}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                          style={{
                            background: ach.unlocked
                              ? `${rMeta.color}22`
                              : isHiddenSecret
                                ? 'rgba(192,132,252,0.14)'
                                : 'rgba(255,255,255,0.05)',
                            color: ach.unlocked
                              ? rMeta.color
                              : isHiddenSecret
                                ? '#c084fc'
                                : 'rgba(255,255,255,0.35)',
                          }}
                        >
                          {ach.unlocked ? (
                            <Trophy size={14} />
                          ) : isHiddenSecret ? (
                            <EyeOff size={13} />
                          ) : (
                            <Lock size={13} />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">
                            {isHiddenSecret ? 'Secret Vault Trophy' : ach.title}
                          </div>
                          <div
                            className="text-[10px] font-mono uppercase tracking-wider truncate"
                            style={{ color: isHiddenSecret ? '#c084fc' : rMeta.color }}
                          >
                            {ach.secret ? 'Secret · ' : ''}
                            {rMeta.label} · {ach.unlocked ? 'Unlocked' : 'Locked'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {ach.unlocked && (
                          <button
                            type="button"
                            onClick={() => handlePinToggle(ach)}
                            className={`p-1 rounded-md border transition ${
                              isPinned
                                ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                                : 'bg-white/[0.04] border-white/[0.08] text-white/50 hover:text-white'
                            }`}
                            title={isPinned ? 'Unpin from Showcase' : 'Pin to Profile & Passport (max 6)'}
                          >
                            <Pin size={10.5} />
                          </button>
                        )}
                        <div className="text-right">
                          <div className="text-[10px] font-mono font-bold text-amber-300 tabular-nums">
                            +{ach.points} XP
                          </div>
                          <div className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
                            {isHiddenSecret ? '???' : `${pct}%`}
                          </div>
                        </div>
                      </div>
                    </div>

                    <p className={`text-[11px] text-[var(--text-muted)] leading-snug ${isHiddenSecret ? 'italic' : ''}`}>
                      {isHiddenSecret
                        ? ach.secretHint ?? 'Hidden Vault milestone — keep exploring to uncover.'
                        : ach.description}
                    </p>

                    <div className="space-y-1">
                      <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${isHiddenSecret ? 0 : pct}%`,
                            background: ach.unlocked ? rMeta.color : 'var(--accent)',
                          }}
                        />
                      </div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                        {isHiddenSecret ? 'Hidden progress — unlock to reveal' : ach.progressLabel}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}
      </section>

      {/* Recent Verified Plays Log */}
      <section className="vault-glass rounded-2xl border p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <CheckCircle2 size={14} className="text-emerald-400" />
            <span>Recent Verified Plays Log</span>
          </h2>
          <div className="flex items-center gap-3">
            <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
              {rangeStats.filteredLog.length} in {rangeLabel.toLowerCase()}
            </span>
            <button
              type="button"
              onClick={() => setActiveView('history')}
              className="text-[11px] font-semibold hover:underline flex items-center gap-1"
              style={{ color: 'var(--accent)' }}
            >
              <span>Full Timeline</span>
              <ArrowUpRight size={11} />
            </button>
          </div>
        </div>

        {rangeStats.filteredLog.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            No verified plays in {rangeLabel.toLowerCase()}. Tracks appear here once you listen to 70%+ genuinely.
          </p>
        ) : (
          <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
            {rangeStats.filteredLog.slice(0, 30).map((entry) => {
              const t = trackById.get(entry.trackId);
              return (
                <div
                  key={entry.id}
                  onClick={() => t && void playTrack(t, tracks)}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.05] text-xs cursor-pointer transition"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-white font-medium truncate">{entry.title}</div>
                    <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                      {entry.artist}
                      {entry.eraCode ? ` · ${entry.eraCode}` : ''}
                    </div>
                  </div>
                  <span className="text-[10.5px] font-mono text-[var(--text-muted)] shrink-0 tabular-nums">
                    {new Date(entry.playedAt).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <WrappedCardModal
        open={wrappedOpen}
        onClose={() => setWrappedOpen(false)}
        totalSeconds={scopedTotalSeconds}
        verifiedPlays={scopedTotalPlays}
        uniqueTracks={uniqueTracksPlayed}
        currentStreak={currentStreak}
        longestStreak={longestStreak}
        topTrack={topTracks[0]?.track ?? null}
        topTrackPlays={topTracks[0]?.plays ?? 0}
        topEraName={topEraName}
        topProducerName={topProducerName}
        personaTitle={persona.title}
        peakDayLabel={activitySummary.peakDay ? `${activitySummary.peakDay.label} (${formatMinutes(activitySummary.peakDay.seconds)})` : null}
        vaultCoveragePct={sonic.vaultHealth.exploredPct}
        avgBpm={sonic.avgBpm}
        topKey={sonic.topKeys[0]?.key ?? null}
        topLocation={sonic.topLocations[0]?.location ?? null}
      />

      <CollectorPassportModal
        open={passportOpen}
        onClose={() => setPassportOpen(false)}
        xpSummary={xpSummary}
        seasonalRank={seasonalRank}
        achievementSummary={achievementSummary}
        achievements={achievements}
        eraMastery={eraMasteryList}
        topGrails={topGrailTracks}
        verifiedHours={totalSeconds / 3600}
        verifiedPlays={totalPlays}
      />
      </div>
    </div>
  );
};
