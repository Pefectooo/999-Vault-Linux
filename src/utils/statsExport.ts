import type {
  AudioTrack,
  ListeningStats,
  SavedTierList,
  SavedTournamentRecord,
  VaultAchievement,
} from '../types';
import type { AchievementSummary } from './achievements';
import type { EraMasteryInfo, SeasonalRankInfo, UnifiedXpSummary } from './xpEngine';

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildTracksStatsCsv(params: {
  tracks: AudioTrack[];
  trackPlays: Record<string, number>;
  trackSeconds: Record<string, number>;
  topGrailIds: string[];
}): string {
  const { tracks, trackPlays, trackSeconds, topGrailIds } = params;
  const grailSet = new Set(topGrailIds);
  const headers = [
    'Track ID',
    'Title',
    'Artist',
    'Era',
    'Status',
    'Verified Plays',
    'Listening Minutes',
    'Duration Sec',
    'BPM',
    'Key',
    'Rating',
    'Favorite',
    'Top 5 Grail',
    'Synced Lyrics',
    'Lossless',
  ];

  const rows = [...tracks]
    .sort((a, b) => (trackPlays[b.id] ?? 0) - (trackPlays[a.id] ?? 0))
    .map((t) => {
      const plays = trackPlays[t.id] ?? 0;
      const mins = Math.round(((trackSeconds[t.id] ?? 0) / 60) * 10) / 10;
      return [
        t.id,
        t.title,
        t.artist,
        t.eraCode ?? 'UNTAGGED',
        t.status ?? 'untagged',
        plays,
        mins,
        Math.round(t.duration || 0),
        t.bpm ? Math.round(t.bpm) : '',
        t.musicalKey ?? '',
        t.rating ?? '',
        t.isFavorite ? 'Yes' : 'No',
        grailSet.has(t.id) ? 'Yes' : 'No',
        t.hasSyncedLyrics ? 'Yes' : 'No',
        t.lossless ? 'Yes' : 'No',
      ]
        .map(escapeCsvCell)
        .join(',');
    });

  return `\uFEFF${headers.map(escapeCsvCell).join(',')}\r\n${rows.join('\r\n')}`;
}

export function buildAchievementsCsv(achievements: VaultAchievement[]): string {
  const headers = [
    'ID',
    'Title',
    'Category',
    'Rarity',
    'Points (XP)',
    'Unlocked',
    'Progress',
    'Target',
    'Progress Label',
    'Secret',
    'Chain',
    'Chain Step',
  ];

  const rows = achievements.map((a) =>
    [
      a.id,
      a.secret && !a.unlocked ? 'Hidden Secret Trophy' : a.title,
      a.category,
      a.rarity,
      a.points,
      a.unlocked ? 'Unlocked' : 'Locked',
      a.secret && !a.unlocked ? '' : a.progress,
      a.secret && !a.unlocked ? '' : a.target,
      a.secret && !a.unlocked ? 'Hidden' : a.progressLabel,
      a.secret ? 'Yes' : 'No',
      a.chainLabel ?? '',
      a.chainStep ? `${a.chainStep}/${a.chainTotal ?? 5}` : '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return `\uFEFF${headers.map(escapeCsvCell).join(',')}\r\n${rows.join('\r\n')}`;
}

export function buildVaultStatsJsonExport(params: {
  collectorHandle: string;
  stats: Pick<
    ListeningStats,
    'totalSeconds' | 'totalPlays' | 'eraSeconds' | 'producerPlays' | 'statusPlays' | 'dailyActivity'
  >;
  xpSummary: UnifiedXpSummary;
  seasonalRank: SeasonalRankInfo;
  eraMastery: EraMasteryInfo[];
  achievementSummary: AchievementSummary;
  achievements: VaultAchievement[];
  topGrailTitles: string[];
  savedTournaments: SavedTournamentRecord[];
  savedTierLists: SavedTierList[];
}): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: '999 Vault',
    collectorHandle: params.collectorHandle,
    progression: {
      level: params.xpSummary.levelInfo.level,
      rankTitle: params.xpSummary.levelInfo.rankTitle,
      totalXp: params.xpSummary.totalXp,
      prestigeLevel: params.xpSummary.prestigeLevel,
      prestigeMultiplier: params.xpSummary.prestigeMultiplier,
      currentStreakDays: params.xpSummary.currentStreak,
      longestStreakDays: params.xpSummary.longestStreak,
      streakMultiplier: params.xpSummary.streakMultiplier,
      xpBreakdown: params.xpSummary.sources,
      seasonalRank: params.seasonalRank,
    },
    listening: {
      totalVerifiedHours: Math.round((params.stats.totalSeconds / 3600) * 100) / 100,
      totalVerifiedPlays: params.stats.totalPlays,
      eraSeconds: params.stats.eraSeconds,
      producerPlays: params.stats.producerPlays,
      statusPlays: params.stats.statusPlays,
      activeDays: Object.keys(params.stats.dailyActivity).length,
    },
    eraMastery: params.eraMastery.map((e) => ({
      eraCode: e.eraCode,
      eraName: e.eraName,
      level: e.level,
      emblem: e.emblemTitle,
      eraXp: e.eraXp,
      hours: e.listeningHours,
      coveragePct: e.coveragePct,
    })),
    trophies: {
      unlocked: params.achievementSummary.unlocked,
      total: params.achievementSummary.total,
      completionPct: params.achievementSummary.completionPct,
      trophyScore: params.achievementSummary.earnedPoints,
      maxTrophyScore: params.achievementSummary.maxPoints,
      division: params.achievementSummary.trophyDivision,
      byRarity: params.achievementSummary.byRarity,
      unlockedIds: params.achievements.filter((a) => a.unlocked).map((a) => a.id),
    },
    top5Grails: params.topGrailTitles,
    tournamentsCompleted: params.savedTournaments.length,
    tierListsSaved: params.savedTierLists.length,
  };
  return JSON.stringify(payload, null, 2);
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
