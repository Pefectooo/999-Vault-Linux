import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Trophy,
  Flame,
  Disc3,
  Clock,
  Sliders,
  Award,
} from 'lucide-react';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { useStatsStore } from '../stores/useStatsStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useGamesStore } from '../stores/useGamesStore';
import { useXpStore } from '../stores/useXpStore';
import { ERA_STATIONS, getEraAccent } from '../constants/eras';
import { formatMinutes, getEffectiveCoverUrl } from '../utils/format';
import { computeRangeStats, type StatsTimeRange } from '../utils/historyAnalytics';
import {
  computeListeningClock,
  computeListeningStreaks,
  computeListenerPersona,
  computeSonicAndVaultAnalytics,
} from '../utils/statsHelpers';
import { computeVaultAchievements, summarizeVaultAchievements } from '../utils/achievements';
import { useStemsStore } from '../stores/useStemsStore';
import { useRadioStore } from '../stores/useRadioStore';
import { TrackCover } from './TrackCover';
import type { AudioTrack } from '../types';

type CardThemeId = 'obsidian-gold' | 'crimson-velvet' | 'violet-neon' | 'midnight-emerald';

interface CardTheme {
  id: CardThemeId;
  label: string;
  bgStart: string;
  bgMid: string;
  bgEnd: string;
  accent: string;
  secondary: string;
}

const CARD_THEMES: CardTheme[] = [
  {
    id: 'obsidian-gold',
    label: 'Obsidian Gold',
    bgStart: '#07080d',
    bgMid: '#181410',
    bgEnd: '#07080c',
    accent: '#f5b942',
    secondary: '#d97706',
  },
  {
    id: 'crimson-velvet',
    label: 'Crimson Velvet',
    bgStart: '#0c0609',
    bgMid: '#240b15',
    bgEnd: '#09060a',
    accent: '#fb4d6a',
    secondary: '#e11d48',
  },
  {
    id: 'violet-neon',
    label: 'Violet Neon',
    bgStart: '#090714',
    bgMid: '#1b1138',
    bgEnd: '#080612',
    accent: '#a855f7',
    secondary: '#38bdf8',
  },
  {
    id: 'midnight-emerald',
    label: 'Midnight Emerald',
    bgStart: '#060c0b',
    bgMid: '#0c241e',
    bgEnd: '#060a09',
    accent: '#34d399',
    secondary: '#06b6d4',
  },
];

const ERA_BY_CODE = new Map(
  ERA_STATIONS.flatMap((e) => (e.eraCode ? [[e.eraCode, e] as const] : []))
);

const SLIDE_TITLES = [
  'Persona & Time',
  'Top Anthems',
  'Era & Producer DNA',
  'Sonic & Trophies',
  'Shareable Card',
] as const;

interface WrappedCardModalProps {
  open: boolean;
  onClose: () => void;
  totalSeconds?: number;
  verifiedPlays?: number;
  uniqueTracks?: number;
  currentStreak?: number;
  longestStreak?: number;
  topTrack?: AudioTrack | null;
  topTrackPlays?: number;
  topEraName?: string;
  topProducerName?: string;
  personaTitle?: string;
  peakDayLabel?: string | null;
  vaultCoveragePct?: number;
  avgBpm?: number | null;
  topKey?: string | null;
  topLocation?: string | null;
}

export const WrappedCardModal: React.FC<WrappedCardModalProps> = ({
  open,
  onClose,
  peakDayLabel = null,
}) => {
  const palette = useThemeStore((s) => s.adaptivePalette);
  const pushToast = useUIStore((s) => s.pushToast);

  const totalSeconds = useStatsStore((s) => s.totalSeconds);
  const totalPlays = useStatsStore((s) => s.totalPlays);
  const trackPlays = useStatsStore((s) => s.trackPlays);
  const trackSeconds = useStatsStore((s) => s.trackSeconds);
  const eraSeconds = useStatsStore((s) => s.eraSeconds);
  const producerPlays = useStatsStore((s) => s.producerPlays);
  const statusPlays = useStatsStore((s) => s.statusPlays);
  const dailyActivity = useStatsStore((s) => s.dailyActivity);
  const verifiedPlayLog = useStatsStore((s) => s.verifiedPlayLog);
  const tracks = useLibraryStore((s) => s.tracks);
  const stemsCacheEntries = useStemsStore((s) => s.cacheEntries);
  const stemsReadyByTrackId = useStemsStore((s) => s.readyByTrackId);
  const customRadioCount = useRadioStore((s) => s.customStations.length);
  const stemZipExports = useXpStore((s) => s.stemZipExports ?? 0);
  const claimedBossWeeks = useXpStore((s) => s.claimedBossWeeks ?? {});

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [timeframe, setTimeframe] = useState<StatsTimeRange>('all');
  const [cardThemeId, setCardThemeId] = useState<CardThemeId>('obsidian-gold');

  const activeCardTheme = useMemo(
    () => CARD_THEMES.find((t) => t.id === cardThemeId) ?? CARD_THEMES[0]!,
    [cardThemeId]
  );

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
        timeframe,
        'plays'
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
      timeframe,
    ]
  );

  const dailyGoalMinutes = useStatsStore((s) => s.dailyGoalMinutes);
  const playlists = usePlaylistStore((s) => s.playlists);
  const gameStats = useGamesStore((s) => s.stats);
  const dailyRecords = useGamesStore((s) => s.dailyRecords);
  const claimedQuestIds = useXpStore((s) => s.claimedQuestIds);
  const savedQuotes = useXpStore((s) => s.savedQuotes);
  const topGrailIds = useXpStore((s) => s.topGrailIds);
  const streakShieldDates = useXpStore((s) => s.streakShieldDates);
  const arenaStats = useXpStore((s) => s.arenaStats);
  const savedTournaments = useXpStore((s) => s.savedTournaments);
  const savedTierLists = useXpStore((s) => s.savedTierLists);
  const prestigeLevel = useXpStore((s) => s.prestigeLevel);
  const dailyBoosterLastDateKey = useXpStore((s) => s.dailyBoosterLastDateKey);
  const pinnedAchievementIds = useXpStore((s) => s.pinnedAchievementIds);
  const passportExportCount = useXpStore((s) => s.passportExportCount);
  const dataExportCount = useXpStore((s) => s.dataExportCount);

  const streaks = useMemo(
    () => computeListeningStreaks(dailyActivity, undefined, streakShieldDates),
    [dailyActivity, streakShieldDates]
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
        totalPlays: rangeStats.totalPlays,
        losslessPct: sonic.vaultHealth.losslessPct,
        avgBpm: sonic.avgBpm,
        exploredPct: sonic.vaultHealth.exploredPct,
      }),
    [clockStats, statusPlays, rangeStats.totalPlays, sonic]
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
      stemZipExports,
      stemsCacheEntries,
      stemsReadyByTrackId,
      claimedBossWeeks,
      customRadioCount,
    ]
  );

  const achievementSummary = useMemo(
    () => summarizeVaultAchievements(achievements),
    [achievements]
  );

  const unlockedAchievements = useMemo(
    () => [...achievements.filter((a) => a.unlocked)].sort((a, b) => b.points - a.points),
    [achievements]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSlideIndex((i) => Math.min(SLIDE_TITLES.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSlideIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !autoAdvance) return;
    const timer = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % SLIDE_TITLES.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [open, autoAdvance]);

  if (!open) return null;

  const year = new Date().getFullYear();
  const topTrackEntry = rangeStats.topTracks[0] ?? null;
  const topTrack = topTrackEntry?.track ?? null;
  const topTrackPlays = topTrackEntry?.plays ?? 0;
  const topEraCode = rangeStats.topEras[0]?.era ?? null;
  const topEraName = topEraCode ? (ERA_BY_CODE.get(topEraCode)?.name ?? topEraCode) : '—';
  const topProducerName = rangeStats.topProducers[0]?.name ?? '—';
  const topKey = sonic.topKeys[0]?.key ?? null;
  const topLocation = sonic.topLocations[0]?.location ?? null;
  const sonicSummary =
    sonic.avgBpm && topKey ? `${sonic.avgBpm} BPM · ${topKey}` : sonic.avgBpm ? `${sonic.avgBpm} BPM` : topKey || '—';

  const timeframeLabel =
    timeframe === '30d' ? 'LAST 30 DAYS' : timeframe === '1y' ? 'THIS YEAR' : 'ALL-TIME';

  const handleDownload = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setExporting(true);
    try {
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const themeAccent = activeCardTheme.accent || palette.vibrant;
      const themeSecondary = activeCardTheme.secondary || palette.dominant || themeAccent;

      const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
      bg.addColorStop(0, activeCardTheme.bgStart);
      bg.addColorStop(0.5, activeCardTheme.bgMid);
      bg.addColorStop(1, activeCardTheme.bgEnd);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1080, 1350);

      // Ambient orbs
      const g1 = ctx.createRadialGradient(240, 260, 40, 240, 260, 640);
      g1.addColorStop(0, `${themeAccent}55`);
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, 1080, 1350);

      const g2 = ctx.createRadialGradient(840, 1040, 40, 840, 1040, 580);
      g2.addColorStop(0, `${themeSecondary}44`);
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, 1080, 1350);

      // Outer glass frame
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(64, 64, 952, 1222, 48);
      ctx.stroke();

      // Header
      ctx.fillStyle = themeAccent;
      ctx.font = '700 24px "JetBrains Mono", monospace';
      ctx.fillText(`999 VAULT WRAPPED · ${timeframeLabel} · ${year}`, 120, 142);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 54px "Outfit", sans-serif';
      ctx.fillText(persona.title, 120, 214, 840);
      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      ctx.font = '500 23px "Inter", sans-serif';
      ctx.fillText(
        `Anti-cheat verified (70%+ playback) · ${sonic.vaultHealth.exploredPct}% vault explored · ${unlockedAchievements.length}/${achievements.length} trophies`,
        120,
        258,
        840
      );

      // Top Track Cover Card
      const coverUrl = topTrack ? getEffectiveCoverUrl(topTrack) : null;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.roundRect(120, 304, 840, 204, 28);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (coverUrl) {
        try {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise<void>((res, rej) => {
            img.onload = () => res();
            img.onerror = () => rej();
            img.src = coverUrl;
          });
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(152, 336, 140, 140, 20);
          ctx.clip();
          ctx.drawImage(img, 152, 336, 140, 140);
          ctx.restore();
        } catch {
          // ignore tainted/missing cover
        }
      }

      const textX = coverUrl ? 328 : 160;
      ctx.fillStyle = themeAccent;
      ctx.font = '700 20px "JetBrains Mono", monospace';
      ctx.fillText('TOP ANTHEM', textX, 376);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 40px "Outfit", sans-serif';
      ctx.fillText(topTrack?.title ?? 'Start Listening', textX, 426, 580);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '500 23px "Inter", sans-serif';
      ctx.fillText(
        topTrack ? `${topTrack.artist} · ${topTrackPlays} verified play${topTrackPlays === 1 ? '' : 's'}` : 'No verified plays yet',
        textX,
        466,
        580
      );

      // 2x2 KPI Grid
      const kpis: Array<[string, string]> = [
        ['LISTENING TIME', formatMinutes(rangeStats.totalSeconds)],
        ['VERIFIED PLAYS', rangeStats.totalPlays.toLocaleString()],
        ['UNIQUE TRACKS', rangeStats.uniqueTracks.toLocaleString()],
        ['DAILY STREAK', `${streaks.currentStreak}d (Best ${streaks.longestStreak}d)`],
      ];

      kpis.forEach(([label, value], idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = 120 + col * 432;
        const y = 544 + row * 168;
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.beginPath();
        ctx.roundRect(x, y, 408, 144, 24);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.52)';
        ctx.font = '600 19px "JetBrains Mono", monospace';
        ctx.fillText(label, x + 30, y + 48);
        ctx.fillStyle = idx === 0 ? themeAccent : '#ffffff';
        ctx.font = '800 44px "Outfit", sans-serif';
        ctx.fillText(value, x + 30, y + 110, 348);
      });

      // Highlights Rows
      const highlights: Array<[string, string]> = [
        ['TOP ERA', topEraName || '—'],
        ['TOP PRODUCER', topProducerName || '—'],
        ['SONIC DNA', sonicSummary],
        [topLocation ? 'TOP STUDIO' : 'PEAK DAY', topLocation || peakDayLabel || '—'],
      ];
      highlights.forEach(([label, val], idx) => {
        const y = 894 + idx * 78;
        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        ctx.beginPath();
        ctx.roundRect(120, y, 840, 64, 18);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '600 18px "JetBrains Mono", monospace';
        ctx.fillText(label, 152, y + 39);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 26px "Outfit", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(val, 928, y + 42, 540);
        ctx.textAlign = 'left';
      });

      // Footer
      ctx.fillStyle = 'rgba(255,255,255,0.38)';
      ctx.font = '500 21px "JetBrains Mono", monospace';
      ctx.fillText('999 Vault · Native Linux Local Audio Player', 120, 1244);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `999-vault-wrapped-${timeframe}-${year}.png`;
      a.click();
      pushToast('Wrapped card exported', `Saved 999-vault-wrapped-${timeframe}-${year}.png`, 'success');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="animate-pop-in w-full max-w-2xl rounded-3xl border border-white/12 bg-[#0b0e15]/96 backdrop-blur-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Story Progress Bars */}
        <div className="px-5 pt-4 pb-2 flex items-center gap-1.5">
          {SLIDE_TITLES.map((title, idx) => (
            <button
              key={title}
              type="button"
              onClick={() => setSlideIndex(idx)}
              title={title}
              className="flex-1 h-1.5 rounded-full overflow-hidden bg-white/12 cursor-pointer transition-opacity hover:opacity-100"
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: idx <= slideIndex ? '100%' : '0%',
                  background: idx === slideIndex ? activeCardTheme.accent : 'rgba(255,255,255,0.55)',
                }}
              />
            </button>
          ))}
        </div>

        {/* Header Controls */}
        <div className="px-5 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles size={15} style={{ color: activeCardTheme.accent }} className="shrink-0" />
            <span className="text-sm font-bold text-white truncate">
              999 Vault Wrapped
            </span>
            <span className="text-[11px] font-mono text-[var(--text-muted)] whitespace-nowrap shrink-0 tabular-nums">
              {slideIndex + 1} / {SLIDE_TITLES.length} · {SLIDE_TITLES[slideIndex]}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.06] border border-white/10">
              {(
                [
                  ['30d', '30D'],
                  ['1y', '1Y'],
                  ['all', 'All-Time'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTimeframe(key)}
                  className={`px-2 py-1 rounded-md text-[10.5px] font-semibold transition whitespace-nowrap ${
                    timeframe === key ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoAdvance((v) => !v)}
              title={autoAdvance ? 'Pause auto-advance' : 'Auto-advance slides'}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${
                autoAdvance
                  ? 'bg-white/15 border-white/25 text-white'
                  : 'bg-white/[0.05] border-white/10 text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              {autoAdvance ? <Pause size={12} /> : <Play size={12} />}
              <span>{autoAdvance ? 'Auto' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Wrapped"
              className="p-1.5 rounded-lg hover:bg-white/10 text-white/70 hover:text-white transition"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Slide Stage */}
        <div
          className="flex-1 overflow-y-auto p-6"
          style={{
            background: `radial-gradient(circle at 18% 12%, ${activeCardTheme.accent}24 0%, transparent 55%), radial-gradient(circle at 86% 88%, ${activeCardTheme.secondary}1d 0%, transparent 50%)`,
          }}
        >
          {/* Slide 1: Listening Persona & Total Time */}
          {slideIndex === 0 && (
            <div className="space-y-6">
              <div className="space-y-2">
                <div
                  className="text-[11px] font-mono uppercase tracking-[0.22em] font-semibold"
                  style={{ color: activeCardTheme.accent }}
                >
                  {timeframeLabel} · LISTENING IDENTITY
                </div>
                <h2 className="text-3xl md:text-4xl font-extrabold text-white tracking-tight">
                  {persona.title}
                </h2>
                <p className="text-sm text-white/70 max-w-lg">{persona.subtitle}</p>
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4">
                  <div className="flex items-center justify-between text-[10.5px] font-mono uppercase text-white/55">
                    <span>Listening Time</span>
                    <Clock size={14} style={{ color: activeCardTheme.accent }} />
                  </div>
                  <div
                    className="text-3xl font-extrabold mt-2 tabular-nums"
                    style={{ color: activeCardTheme.accent }}
                  >
                    {formatMinutes(rangeStats.totalSeconds)}
                  </div>
                </div>
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4">
                  <div className="flex items-center justify-between text-[10.5px] font-mono uppercase text-white/55">
                    <span>Verified Plays</span>
                    <Flame size={14} style={{ color: activeCardTheme.accent }} />
                  </div>
                  <div className="text-3xl font-extrabold text-white mt-2 tabular-nums">
                    {rangeStats.totalPlays.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4">
                  <div className="flex items-center justify-between text-[10.5px] font-mono uppercase text-white/55">
                    <span>Unique Tracks</span>
                    <Disc3 size={14} style={{ color: activeCardTheme.secondary }} />
                  </div>
                  <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                    {rangeStats.uniqueTracks.toLocaleString()}
                    <span className="text-xs font-normal text-white/45 ml-1.5">
                      ({sonic.vaultHealth.exploredPct}% vault)
                    </span>
                  </div>
                </div>
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4">
                  <div className="flex items-center justify-between text-[10.5px] font-mono uppercase text-white/55">
                    <span>Daily Streak</span>
                    <Award size={14} style={{ color: activeCardTheme.secondary }} />
                  </div>
                  <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                    {streaks.currentStreak}d
                    <span className="text-xs font-normal text-white/45 ml-1.5">
                      best {streaks.longestStreak}d
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Slide 2: Top Anthem & Top 5 Tracks */}
          {slideIndex === 1 && (
            <div className="space-y-5">
              <div>
                <div
                  className="text-[11px] font-mono uppercase tracking-[0.22em] font-semibold"
                  style={{ color: activeCardTheme.accent }}
                >
                  {timeframeLabel} · TOP ANTHEMS
                </div>
                <h2 className="text-2xl font-extrabold text-white mt-1">
                  Your Heavy Rotation
                </h2>
              </div>

              {topTrack ? (
                <div className="rounded-2xl bg-white/[0.06] border border-white/12 p-4 flex items-center gap-4">
                  <div className="w-20 h-20 rounded-xl overflow-hidden bg-white/10 shrink-0 shadow-lg">
                    <TrackCover track={topTrack} iconSize={26} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-[10px] font-mono font-bold uppercase tracking-widest"
                      style={{ color: activeCardTheme.accent }}
                    >
                      #1 MOST PLAYED
                    </div>
                    <div className="text-xl font-extrabold text-white truncate mt-0.5">
                      {topTrack.title}
                    </div>
                    <div className="text-xs text-white/65 truncate mt-0.5">
                      {topTrack.artist} {topTrack.eraCode ? `· ${topTrack.eraCode}` : ''}
                    </div>
                    <div className="text-xs font-mono text-white/80 mt-2 tabular-nums">
                      {topTrackPlays} verified play{topTrackPlays === 1 ? '' : 's'} ·{' '}
                      {formatMinutes(topTrackEntry?.seconds ?? 0)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-6 text-center text-xs text-white/60">
                  Listen to at least 70% of tracks to crown your Top Anthem.
                </div>
              )}

              {rangeStats.topTracks.length > 1 && (
                <div className="space-y-2">
                  {rangeStats.topTracks.slice(1, 5).map(({ track, plays, seconds }, idx) => (
                    <div
                      key={track.id}
                      className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07]"
                    >
                      <span className="w-5 font-mono text-xs font-bold text-white/45 tabular-nums">
                        #{idx + 2}
                      </span>
                      <div className="w-9 h-9 rounded-lg overflow-hidden bg-white/10 shrink-0">
                        <TrackCover track={track} iconSize={14} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-white truncate">{track.title}</div>
                        <div className="text-[10.5px] text-white/55 truncate">{track.artist}</div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-xs font-bold text-white">{plays} plays</div>
                        <div className="text-[10px] text-white/45">{formatMinutes(seconds)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Slide 3: Era & Producer DNA */}
          {slideIndex === 2 && (
            <div className="space-y-5">
              <div>
                <div
                  className="text-[11px] font-mono uppercase tracking-[0.22em] font-semibold"
                  style={{ color: activeCardTheme.accent }}
                >
                  {timeframeLabel} · ERA &amp; PRODUCER DNA
                </div>
                <h2 className="text-2xl font-extrabold text-white mt-1">
                  {topEraName !== '—' ? `${topEraName} Dominated Your Speakers` : 'Your Vault Eras'}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4 space-y-3">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-white/55">
                    Top Eras
                  </div>
                  {rangeStats.topEras.length === 0 ? (
                    <p className="text-xs text-white/50 py-4">No era data in this timeframe yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {rangeStats.topEras.slice(0, 4).map((e) => {
                        const eraName = ERA_BY_CODE.get(e.era)?.name ?? e.era;
                        return (
                          <div key={e.era} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-white truncate pr-2">{eraName}</span>
                              <span className="font-mono text-[11px] text-white/70 tabular-nums shrink-0">
                                {e.pct}%
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(6, e.pct)}%`,
                                  background: getEraAccent(e.era),
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4 space-y-3">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-white/55">
                    Top Producers
                  </div>
                  {rangeStats.topProducers.length === 0 ? (
                    <p className="text-xs text-white/50 py-4">
                      Auto-tag vault tracks to track top producers.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {rangeStats.topProducers.slice(0, 4).map((p, idx) => (
                        <div
                          key={p.name}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04]"
                        >
                          <span className="text-xs font-semibold text-white truncate">
                            <span className="font-mono text-white/45 mr-2">{idx + 1}.</span>
                            {p.name}
                          </span>
                          <span className="text-xs font-mono text-white/75 tabular-nums shrink-0">
                            {p.plays}p
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Slide 4: Sonic Profile & Achievements */}
          {slideIndex === 3 && (
            <div className="space-y-5">
              <div>
                <div
                  className="text-[11px] font-mono uppercase tracking-[0.22em] font-semibold"
                  style={{ color: activeCardTheme.accent }}
                >
                  SONIC SIGNATURE &amp; TROPHIES
                </div>
                <h2 className="text-2xl font-extrabold text-white mt-1">
                  {unlockedAchievements.length} of {achievements.length} Achievements Unlocked
                </h2>
                <p className="text-xs font-mono text-white/65 mt-1 tabular-nums">
                  Rank: <span className="text-white font-bold">{achievementSummary.rankTitle}</span> ·{' '}
                  {achievementSummary.earnedPoints.toLocaleString()} XP
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5">
                  <div className="text-[10px] font-mono uppercase text-white/50 flex items-center gap-1">
                    <Sliders size={11} /> Avg Tempo
                  </div>
                  <div className="text-xl font-extrabold font-mono text-white mt-1.5 tabular-nums">
                    {sonic.avgBpm ? `${sonic.avgBpm} BPM` : '—'}
                  </div>
                </div>
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5">
                  <div className="text-[10px] font-mono uppercase text-white/50">Favorite Key</div>
                  <div className="text-xl font-extrabold font-mono text-white mt-1.5 truncate">
                    {topKey || '—'}
                  </div>
                </div>
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5">
                  <div className="text-[10px] font-mono uppercase text-white/50">Lossless Share</div>
                  <div className="text-xl font-extrabold font-mono text-emerald-400 mt-1.5 tabular-nums">
                    {sonic.vaultHealth.losslessPct}%
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(unlockedAchievements.length > 0 ? unlockedAchievements : achievements)
                  .slice(0, 4)
                  .map((ach) => (
                    <div
                      key={ach.id}
                      className={`rounded-xl border px-3.5 py-3 flex items-center gap-3 ${
                        ach.unlocked
                          ? 'bg-white/[0.06] border-white/14'
                          : 'bg-white/[0.02] border-white/[0.06] opacity-70'
                      }`}
                    >
                      <Trophy
                        size={16}
                        className="shrink-0"
                        style={{ color: ach.unlocked ? activeCardTheme.accent : 'rgba(255,255,255,0.35)' }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">{ach.title}</div>
                        <div className="text-[10.5px] text-white/55 truncate">{ach.progressLabel}</div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Slide 5: Shareable 1080x1350 Wrapped Card Export */}
          {slideIndex === 4 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div
                    className="text-[11px] font-mono uppercase tracking-[0.22em] font-semibold"
                    style={{ color: activeCardTheme.accent }}
                  >
                    READY TO SHARE · 1080×1350 PNG
                  </div>
                  <h2 className="text-lg font-extrabold text-white mt-0.5">
                    Pick Your Card Theme
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  {CARD_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setCardThemeId(t.id)}
                      title={t.label}
                      className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-semibold border transition flex items-center gap-1.5 whitespace-nowrap ${
                        cardThemeId === t.id
                          ? 'bg-white/15 border-white/40 text-white'
                          : 'bg-white/[0.04] border-white/10 text-white/65 hover:text-white'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: t.accent }}
                      />
                      <span className="hidden sm:inline">{t.label.split(' ')[0]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Card Preview */}
              <div
                className="rounded-2xl border border-white/14 p-5 space-y-3.5"
                style={{
                  background: `radial-gradient(circle at 20% 15%, ${activeCardTheme.accent}35 0%, ${activeCardTheme.bgMid} 55%, ${activeCardTheme.bgEnd} 100%)`,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="text-[10px] font-mono uppercase tracking-[0.2em]"
                    style={{ color: activeCardTheme.accent }}
                  >
                    999 Vault Wrapped · {timeframeLabel} · {year}
                  </div>
                  <span className="text-[10px] font-mono text-white/60 tabular-nums">
                    {sonic.vaultHealth.exploredPct}% explored
                  </span>
                </div>
                <div>
                  <div className="text-lg font-extrabold text-white leading-tight">{persona.title}</div>
                  <div
                    className="text-2xl font-extrabold mt-1 tabular-nums"
                    style={{ color: activeCardTheme.accent }}
                  >
                    {formatMinutes(rangeStats.totalSeconds)}
                  </div>
                  <div className="text-[11px] text-white/60 tabular-nums">
                    {rangeStats.totalPlays} verified plays · {rangeStats.uniqueTracks} unique tracks ·{' '}
                    {streaks.currentStreak}d streak
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-white/[0.06]">
                    <div className="text-[9.5px] font-mono text-white/45">TOP ANTHEM</div>
                    <div className="font-bold text-white truncate mt-0.5">{topTrack?.title ?? '—'}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.06]">
                    <div className="text-[9.5px] font-mono text-white/45">TOP ERA</div>
                    <div className="font-bold text-white truncate mt-0.5">{topEraName}</div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="px-3 py-2 rounded-xl bg-white/[0.04] flex items-center justify-between gap-2">
                    <span className="text-[9.5px] font-mono text-white/45 shrink-0">PRODUCER</span>
                    <span className="font-semibold text-white truncate">{topProducerName}</span>
                  </div>
                  <div className="px-3 py-2 rounded-xl bg-white/[0.04] flex items-center justify-between gap-2">
                    <span className="text-[9.5px] font-mono text-white/45 shrink-0">SONIC</span>
                    <span className="font-semibold font-mono text-white truncate">{sonicSummary}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleDownload()}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-bold transition hover:brightness-110 disabled:opacity-50"
                style={{ background: activeCardTheme.accent, color: '#090a0f' }}
              >
                <Download size={15} />
                <span>{exporting ? 'Rendering PNG...' : 'Download 1080×1350 Wrapped PNG'}</span>
              </button>
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Footer Slide Controls */}
        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 bg-black/25">
          <button
            type="button"
            disabled={slideIndex === 0}
            onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white disabled:opacity-35 disabled:cursor-not-allowed transition"
          >
            <ChevronLeft size={14} />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-1.5">
            {SLIDE_TITLES.map((title, idx) => (
              <button
                key={title}
                type="button"
                onClick={() => setSlideIndex(idx)}
                aria-label={`Slide ${idx + 1}: ${title}`}
                className="h-2 rounded-full transition-all"
                style={{
                  width: idx === slideIndex ? 20 : 8,
                  background: idx === slideIndex ? activeCardTheme.accent : 'rgba(255,255,255,0.22)',
                }}
              />
            ))}
          </div>

          {slideIndex < SLIDE_TITLES.length - 1 ? (
            <button
              type="button"
              onClick={() => setSlideIndex((i) => Math.min(SLIDE_TITLES.length - 1, i + 1))}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition hover:brightness-110"
              style={{ background: activeCardTheme.accent, color: '#090a0f' }}
            >
              <span>Next</span>
              <ChevronRight size={14} />
            </button>
          ) : (
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleDownload()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition hover:brightness-110 disabled:opacity-50"
              style={{ background: activeCardTheme.accent, color: '#090a0f' }}
            >
              <Download size={13} />
              <span>Export PNG</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
