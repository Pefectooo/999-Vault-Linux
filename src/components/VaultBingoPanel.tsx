import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Crown,
  Dices,
  Download,
  Grid3X3,
  Info,
  Play,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStatsStore } from '../stores/useStatsStore';
import { useGamesStore } from '../stores/useGamesStore';
import { useXpStore } from '../stores/useXpStore';
import { useUIStore } from '../stores/useUIStore';
import { useAmbientStore } from '../stores/useAmbientStore';
import { getLocalDateKey } from '../utils/statsHelpers';
import { computeActivePerkModifiers } from '../utils/xpEngine';
import {
  BINGO_GRAIL_LINE_BONUS,
  BINGO_RARE_LINE_BONUS,
  BINGO_TILE_POOL_SIZE,
  DAILY_GRAIL_BASE_XP,
  evaluateWeeklyVaultBingo,
  type BingoActionKind,
  type BingoTileTier,
  type VaultBingoTile,
} from '../utils/vaultBingoEngine';
import { renderWeeklyBingoCardDataUrl } from '../utils/bingoCanvas';
import { downloadDataUrlPng } from '../utils/mixtapeCanvas';
import { getEraAccent } from '../constants/eras';
import { TrackCover } from './TrackCover';
import type { AudioTrack } from '../types';

const TIER_META: Record<
  BingoTileTier,
  { label: string; dotColor: string; textClass: string; borderHover: string; bonusNote: string }
> = {
  easy: {
    label: 'Easy',
    dotColor: '#94a3b8',
    textClass: 'text-slate-300',
    borderHover: 'hover:border-white/25',
    bonusNote: 'Standard line XP',
  },
  rare: {
    label: 'Rare',
    dotColor: '#38bdf8',
    textClass: 'text-sky-300',
    borderHover: 'hover:border-sky-400/50',
    bonusNote: `+${BINGO_RARE_LINE_BONUS} XP per line`,
  },
  grail: {
    label: 'Grail',
    dotColor: '#fbbf24',
    textClass: 'text-amber-300',
    borderHover: 'hover:border-amber-400/55',
    bonusNote: `+${BINGO_GRAIL_LINE_BONUS} XP per line`,
  },
};

function shuffleList<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

interface HoveredTooltipState {
  tile: VaultBingoTile;
  left: number;
  top: number;
  placement: 'above' | 'below';
}

export const VaultBingoPanel: React.FC<{
  onSwitchTab?: (tab: 'vaultle' | 'arena' | 'bingo') => void;
}> = ({ onSwitchTab }) => {
  const tracks = useLibraryStore((s) => s.tracks);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);

  const verifiedPlayLog = useStatsStore((s) => s.verifiedPlayLog);
  const dailyActivity = useStatsStore((s) => s.dailyActivity);
  const trackPlays = useStatsStore((s) => s.trackPlays);
  const dailyRecords = useGamesStore((s) => s.dailyRecords);

  const collectorHandle = useXpStore((s) => s.collectorHandle);
  const arenaStats = useXpStore((s) => s.arenaStats);
  const savedQuotes = useXpStore((s) => s.savedQuotes);
  const customMixtapes = useXpStore((s) => s.customMixtapes);
  const mixtapeCoverExports = useXpStore((s) => s.mixtapeCoverExports);
  const dailyGrailRolls = useXpStore((s) => s.dailyGrailRolls);
  const barFinderSearches = useXpStore((s) => s.barFinderSearches);
  const barFinderJumps = useXpStore((s) => s.barFinderJumps);
  const ambientMinutes = useXpStore((s) => s.ambientMinutes);
  const ambientSessionsStarted = useXpStore((s) => s.ambientSessionsStarted);
  const claimedBingoLines = useXpStore((s) => s.claimedBingoLines);
  const claimedBossWeeks = useXpStore((s) => s.claimedBossWeeks ?? {});
  const bingoBlackoutWeeks = useXpStore((s) => s.bingoBlackoutWeeks);
  const perkRanks = useXpStore((s) => s.perkRanks);
  const progressionResetAt = useXpStore((s) => s.progressionResetAt ?? null);

  const claimBingoLine = useXpStore((s) => s.claimBingoLine);
  const claimBingoBlackout = useXpStore((s) => s.claimBingoBlackout);
  const claimWeeklyBoss = useXpStore((s) => s.claimWeeklyBoss);
  const rollDailyGrail = useXpStore((s) => s.rollDailyGrail);

  const setActiveView = useUIStore((s) => s.setActiveView);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const pushToast = useUIStore((s) => s.pushToast);
  const setAmbientModalOpen = useAmbientStore((s) => s.setModalOpen);

  const [selectedTileIdx, setSelectedTileIdx] = useState<number>(12);
  const [rollingAnim, setRollingAnim] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [tooltip, setTooltip] = useState<HoveredTooltipState | null>(null);

  const closeTooltipTimerRef = useRef<number | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTooltipTimerRef.current !== null) {
      window.clearTimeout(closeTooltipTimerRef.current);
      closeTooltipTimerRef.current = null;
    }
  }, []);

  const scheduleCloseTooltip = useCallback(() => {
    clearCloseTimer();
    closeTooltipTimerRef.current = window.setTimeout(() => {
      setTooltip(null);
      closeTooltipTimerRef.current = null;
    }, 140);
  }, [clearCloseTimer]);

  useEffect(() => {
    const dismiss = () => {
      clearCloseTimer();
      setTooltip(null);
    };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      clearCloseTimer();
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [clearCloseTimer]);

  const perkMods = useMemo(() => computeActivePerkModifiers(perkRanks), [perkRanks]);
  const todayKey = useMemo(() => getLocalDateKey(), []);
  const todayGrail = dailyGrailRolls[todayKey] ?? null;
  const todayGrailTrack = useMemo(
    () => (todayGrail ? tracks.find((t) => t.id === todayGrail.trackId) ?? null : null),
    [todayGrail, tracks]
  );

  const grailExpectedXp = Math.round(DAILY_GRAIL_BASE_XP * perkMods.grailMixtapeXpMult);

  const board = useMemo(
    () =>
      evaluateWeeklyVaultBingo({
        tracks,
        verifiedPlayLog,
        dailyActivity,
        dailyRecords,
        arenaStats,
        savedQuotes,
        customMixtapes,
        dailyGrailRolls,
        barFinderSearches,
        barFinderJumps,
        mixtapeCoverExports,
        ambientMinutes,
        ambientSessionsStarted,
        claimedBingoLines,
        claimedBossWeeks,
        bingoBlackoutWeeks,
        questBingoXpMult: perkMods.questBingoXpMult,
        progressionResetAt,
      }),
    [
      tracks,
      verifiedPlayLog,
      dailyActivity,
      dailyRecords,
      arenaStats,
      savedQuotes,
      customMixtapes,
      dailyGrailRolls,
      barFinderSearches,
      barFinderJumps,
      mixtapeCoverExports,
      ambientMinutes,
      ambientSessionsStarted,
      claimedBingoLines,
      claimedBossWeeks,
      bingoBlackoutWeeks,
      perkMods.questBingoXpMult,
      progressionResetAt,
    ]
  );

  const completedLineIndices = useMemo(() => {
    const set = new Set<number>();
    for (const line of board.lines) {
      if (line.completed) {
        for (const idx of line.indices) set.add(idx);
      }
    }
    return set;
  }, [board.lines]);

  const selectedTile = board.tiles[selectedTileIdx] ?? board.tiles[12]!;

  const handleRollGrail = useCallback(() => {
    if (tracks.length === 0 || rollingAnim) return;
    setRollingAnim(true);
    window.setTimeout(() => {
      rollDailyGrail(tracks, trackPlays);
      setRollingAnim(false);
    }, 340);
  }, [tracks, rollingAnim, rollDailyGrail, trackPlays]);

  const playMatchingPool = useCallback(
    (predicate: (t: AudioTrack) => boolean, emptyMsg: string, successLabel: string) => {
      const matched = tracks.filter(predicate);
      if (matched.length === 0) {
        pushToast('No Matching Local Tracks', emptyMsg, 'warning');
        return;
      }
      const queue = shuffleList(matched);
      void playTrack(queue[0]!, queue);
      pushToast(`Playing ${successLabel}`, `${queue.length} matching tracks queued.`, 'info');
    },
    [tracks, playTrack, pushToast]
  );

  const runTileAction = useCallback(
    (actionKind?: BingoActionKind) => {
      if (!actionKind) return;
      clearCloseTimer();
      setTooltip(null);

      switch (actionKind) {
        case 'play-shuffle':
          playMatchingPool(
            () => true,
            'Import local music tracks first to start a Vault session.',
            'Vault Shuffle'
          );
          break;
        case 'play-unreleased':
          playMatchingPool(
            (t) => t.status === 'leaked' || t.status === 'unsurfaced' || t.status === 'session',
            'No leaked, unsurfaced, or studio session tracks found in your local Vault.',
            'Unreleased Cuts'
          );
          break;
        case 'play-released':
          playMatchingPool(
            (t) => t.status === 'released',
            'No officially released tracks tagged in your local Vault.',
            'Released Classics'
          );
          break;
        case 'play-lossless':
          playMatchingPool(
            (t) => {
              const fmt = `${t.codec ?? ''} ${t.filePath}`.toLowerCase();
              return Boolean(t.lossless || fmt.includes('flac') || fmt.includes('wav') || fmt.includes('alac'));
            },
            'No lossless (FLAC, WAV, ALAC) tracks found in your local Vault.',
            'Lossless Hi-Fi'
          );
          break;
        case 'play-synced':
          playMatchingPool(
            (t) => Boolean(t.hasSyncedLyrics),
            'No tracks with synced LRC lyrics found yet. Open Karaoke or auto-fetch lyrics first.',
            'Synced LRC Tracks'
          );
          break;
        case 'play-favorites':
          playMatchingPool(
            (t) => Boolean(t.isFavorite),
            'Heart a few tracks in your library first to build your Favorites rotation.',
            'Favorites'
          );
          break;
        case 'play-five-star':
          playMatchingPool(
            (t) => (t.rating ?? 0) >= 5,
            'Rate your favorite tracks 5 stars in Library or Song Info first.',
            '5-Star Grails'
          );
          break;
        case 'play-high-bpm':
          playMatchingPool(
            (t) => (t.bpm ?? 0) >= 140,
            'No 140+ BPM tracks tagged yet. Run BPM analysis or auto-tag tracks.',
            '140+ BPM Tracks'
          );
          break;
        case 'play-chill-bpm':
          playMatchingPool(
            (t) => (t.bpm ?? 0) > 0 && (t.bpm ?? 0) <= 115,
            'No tracks tagged at 115 BPM or slower yet.',
            'Chill Tempo Cuts'
          );
          break;
        case 'play-long':
          playMatchingPool(
            (t) => (t.duration || 0) >= 220,
            'No tracks 3m 40s or longer found in your local Vault.',
            'Extended Cuts'
          );
          break;
        case 'play-short':
          playMatchingPool(
            (t) => (t.duration || 0) > 0 && (t.duration || 0) <= 165,
            'No short tracks under 2m 45s found in your local Vault.',
            'Quick Cuts'
          );
          break;
        case 'play-era-gbgr':
          playMatchingPool(
            (t) => (t.eraCode ?? '').toUpperCase() === 'GB&GR',
            'No Goodbye & Good Riddance (GB&GR) tracks tagged in your local Vault.',
            'GB&GR Era'
          );
          break;
        case 'play-era-drfl':
          playMatchingPool(
            (t) => (t.eraCode ?? '').toUpperCase() === 'DRFL',
            'No Death Race For Love (DRFL) tracks tagged in your local Vault.',
            'DRFL Era'
          );
          break;
        case 'play-era-jw3':
          playMatchingPool(
            (t) => {
              const code = (t.eraCode ?? '').toUpperCase();
              return code === 'OUT' || code === 'JW3';
            },
            'No Outsiders / JW3 tracks tagged in your local Vault.',
            'Outsiders Era'
          );
          break;
        case 'play-era-wod':
          playMatchingPool(
            (t) => (t.eraCode ?? '').toUpperCase() === 'WOD',
            'No WRLD ON DRUGS (WOD) tracks tagged in your local Vault.',
            'WOD Era'
          );
          break;
        case 'play-era-lnd':
          playMatchingPool(
            (t) => (t.eraCode ?? '').toUpperCase() === 'POST',
            'No Posthumous (POST) tracks tagged in your local Vault.',
            'Posthumous Era'
          );
          break;
        case 'play-era-out':
          playMatchingPool(
            (t) => (t.eraCode ?? '').toUpperCase() === 'OUT',
            'No Outsiders (OUT) tracks tagged in your local Vault.',
            'Outsiders Era'
          );
          break;
        case 'play-era-999':
          playMatchingPool(
            (t) => {
              const code = (t.eraCode ?? '').toUpperCase();
              return ['WIL', 'JUTE', 'AFF', 'HIH 999', 'JW 999', 'BDM', 'ND </3'].includes(code);
            },
            'No early SoundCloud era tracks (WIL–ND </3) tagged in your local Vault.',
            'Early SoundCloud Eras'
          );
          break;
        case 'play-prod-nick-mira':
          playMatchingPool(
            (t) =>
              (t.producers ?? []).some((p) => {
                const low = p.name.toLowerCase();
                return low.includes('nick mira') || low.includes('internet money');
              }),
            'No Nick Mira or Internet Money produced tracks tagged in your local Vault.',
            'Nick Mira / Internet Money'
          );
          break;
        case 'play-prod-metro':
          playMatchingPool(
            (t) =>
              (t.producers ?? []).some((p) => {
                const low = p.name.toLowerCase();
                return low.includes('metro') || low.includes('dt') || low.includes('southside');
              }),
            'No Metro Boomin, DT, or Southside produced tracks tagged in your local Vault.',
            'Metro / DT / Southside'
          );
          break;
        case 'play-prod-max-lord':
          playMatchingPool(
            (t) =>
              (t.producers ?? []).some((p) => {
                const low = p.name.toLowerCase();
                return low.includes('maxlord') || low.includes('max lord');
              }),
            'No Maxlord produced tracks tagged in your local Vault.',
            'Maxlord Sessions'
          );
          break;
        case 'open-vaultle':
          if (onSwitchTab) onSwitchTab('vaultle');
          else setActiveView('games');
          break;
        case 'open-arena':
          if (onSwitchTab) onSwitchTab('arena');
          else setActiveView('games');
          break;
        case 'open-bar-finder':
          setActiveView('bar-finder');
          break;
        case 'open-ambient':
          setAmbientModalOpen(true);
          break;
        case 'open-mixtapes':
          setActiveView('mixtapes');
          break;
        case 'open-karaoke':
          if (currentTrackId) {
            setKaraokeOpen(true);
          } else {
            const lrcTrack = tracks.find((t) => t.hasSyncedLyrics) ?? tracks[0];
            if (lrcTrack) {
              void playTrack(lrcTrack, tracks);
              setKaraokeOpen(true);
            } else {
              pushToast('No Track Loaded', 'Import local tracks first to open Karaoke & Quote Cards.', 'warning');
            }
          }
          break;
        case 'open-vault-map':
          setActiveView('vault-map');
          break;
        case 'roll-grail':
          if (todayGrailTrack) {
            void playTrack(todayGrailTrack, tracks);
          } else {
            handleRollGrail();
          }
          break;
      }
    },
    [
      clearCloseTimer,
      playMatchingPool,
      onSwitchTab,
      setActiveView,
      setAmbientModalOpen,
      currentTrackId,
      setKaraokeOpen,
      tracks,
      playTrack,
      pushToast,
      todayGrailTrack,
      handleRollGrail,
    ]
  );

  const handleTilePointerEnter = (tile: VaultBingoTile, el: HTMLElement) => {
    clearCloseTimer();
    const rect = el.getBoundingClientRect();
    const tooltipWidth = 288;
    const margin = 14;
    const rawLeft = rect.left + rect.width / 2 - tooltipWidth / 2;
    const left = Math.max(margin, Math.min(window.innerWidth - tooltipWidth - margin, rawLeft));
    const preferAbove = rect.top > 225;
    setTooltip({
      tile,
      left,
      top: preferAbove ? rect.top - 10 : rect.bottom + 10,
      placement: preferAbove ? 'above' : 'below',
    });
  };

  const handleClaimAllReadyLines = () => {
    let claimedCount = 0;
    let totalXp = 0;
    for (const line of board.lines) {
      if (line.completed && !line.claimed) {
        claimBingoLine(line.id, line.label, line.xpReward);
        claimedCount += 1;
        totalXp += line.xpReward;
      }
    }
    if (claimedCount > 0) {
      pushToast(
        `Claimed ${claimedCount} Bingo Line${claimedCount > 1 ? 's' : ''}`,
        `+${totalXp.toLocaleString()} Collector XP added.`,
        'success'
      );
    }
  };

  const handleClaimBoss = () => {
    const boss = board.bossMilestone;
    if (!boss.completed || boss.claimed) return;
    const ok = claimWeeklyBoss(boss.weekKey, boss.title, boss.xpReward);
    if (ok) {
      pushToast(
        'Weekly Boss Cleared',
        `${boss.title} · +${boss.xpReward.toLocaleString()} XP claimed!`,
        'success'
      );
    }
  };

  const handleExportBingoPng = () => {
    if (exportingPng) return;
    setExportingPng(true);
    try {
      const accentHex =
        getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#f59e0b';
      const dataUrl = renderWeeklyBingoCardDataUrl({
        board,
        collectorHandle,
        accentColor: accentHex.startsWith('#') ? accentHex : '#f59e0b',
      });
      if (dataUrl) {
        downloadDataUrlPng(dataUrl, `999-vault-bingo-${board.weekKey}.png`);
        pushToast(
          'Bingo Card Exported',
          `Saved 1080×1350 PNG for ${board.weekKey}.`,
          'success'
        );
      }
    } finally {
      setExportingPng(false);
    }
  };

  const boss = board.bossMilestone;

  return (
    <div className="space-y-6">
      {/* Daily Grail Roll Section */}
      <div className="vault-glass rounded-2xl border border-[var(--border-subtle)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Dices size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white">Daily Grail Roll</h2>
                <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                  {todayKey}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Surfaces one unheard or least-played cut from your Vault. Finish 70%+ of it to earn{' '}
                <span className="font-mono font-semibold text-white">+{grailExpectedXp} XP</span>.
              </p>
            </div>
          </div>

          {!todayGrail ? (
            <button
              type="button"
              onClick={handleRollGrail}
              disabled={tracks.length === 0 || rollingAnim}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-2 transition hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
              style={{ background: 'var(--accent)' }}
            >
              <Dices size={14} className={rollingAnim ? 'animate-spin' : ''} />
              {rollingAnim
                ? 'Rolling Vault...'
                : tracks.length === 0
                  ? 'Add Tracks to Roll'
                  : "Roll Today's Grail"}
            </button>
          ) : (
            <div className="flex items-center gap-3 shrink-0">
              {todayGrail.completedAt !== null ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs font-semibold text-emerald-300 whitespace-nowrap">
                  <CheckCircle2 size={14} />
                  Claimed +{todayGrail.xpAwarded} XP
                </div>
              ) : (
                <span className="text-xs font-mono text-amber-300 whitespace-nowrap">
                  Play 70%+ to claim +{grailExpectedXp} XP
                </span>
              )}
              {todayGrailTrack && (
                <button
                  type="button"
                  onClick={() => void playTrack(todayGrailTrack, tracks)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 transition hover:opacity-90 whitespace-nowrap shrink-0"
                  style={{ background: 'var(--accent)' }}
                >
                  <Play size={13} fill="currentColor" />
                  Play Track
                </button>
              )}
            </div>
          )}
        </div>

        {todayGrail && (
          <div className="mt-4 p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.07] flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-lg overflow-hidden bg-white/[0.06] shrink-0">
              {todayGrailTrack ? (
                <TrackCover track={todayGrailTrack} iconSize={18} />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[var(--text-muted)]">
                  <Sparkles size={16} />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-white truncate">
                {todayGrailTrack?.title ?? todayGrail.trackTitle}
              </div>
              <div className="text-xs text-[var(--text-muted)] flex items-center gap-2 mt-0.5">
                <span className="truncate">{todayGrailTrack?.artist ?? 'Juice WRLD'}</span>
                {todayGrail.eraCode && (
                  <span
                    className="text-[10px] font-mono font-bold uppercase"
                    style={{ color: getEraAccent(todayGrail.eraCode) }}
                  >
                    {todayGrail.eraCode}
                  </span>
                )}
                <span className="font-mono tabular-nums">
                  · {(trackPlays[todayGrail.trackId] ?? 0)} prior plays
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Weekly 5x5 Vault Bingo + Right Bounty Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: 5x5 Board */}
        <div className="xl:col-span-8 vault-glass rounded-2xl border border-[var(--border-subtle)] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Grid3X3 size={17} style={{ color: 'var(--accent)' }} className="shrink-0" />
                <h2 className="text-base font-bold text-white">Weekly 5×5 Vault Bingo</h2>
                <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                  {board.weekKey}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Hover any square to view exact requirements &amp; quick actions · {BINGO_TILE_POOL_SIZE}-tile weekly deck.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <div className="text-right font-mono tabular-nums pr-1">
                <div className="text-sm font-bold text-white">
                  {board.completedTilesCount}/25 Tiles
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {board.completedLinesCount}/12 Lines
                </div>
              </div>

              <button
                type="button"
                onClick={handleExportBingoPng}
                disabled={exportingPng}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                title="Save shareable 1080×1350 PNG image of this week's Bingo card"
              >
                <Download size={13} style={{ color: 'var(--accent)' }} />
                <span>{exportingPng ? 'Rendering...' : 'Export PNG'}</span>
              </button>

              {board.claimableLinesCount > 0 && (
                <button
                  type="button"
                  onClick={handleClaimAllReadyLines}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition hover:opacity-90 whitespace-nowrap shrink-0"
                  style={{ background: 'var(--accent)' }}
                >
                  Claim {board.claimableLinesCount} Line{board.claimableLinesCount > 1 ? 's' : ''}
                </button>
              )}
            </div>
          </div>

          {/* Unboxed Tier Legend Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] pb-1 border-b border-white/[0.06]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {(['easy', 'rare', 'grail'] as BingoTileTier[]).map((tier) => (
                <span key={tier} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: TIER_META[tier].dotColor }}
                  />
                  <span className="font-medium text-white/80">{TIER_META[tier].label}</span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    ({TIER_META[tier].bonusNote})
                  </span>
                </span>
              ))}
            </div>
            <span className="inline-flex items-center gap-1 text-[10.5px] text-white/50">
              <Info size={11} /> Hover tile for guide
            </span>
          </div>

          {/* 5x5 Grid */}
          <div className="grid grid-cols-5 gap-2">
            {board.tiles.map((tile) => {
              const inCompletedLine = completedLineIndices.has(tile.index);
              const isSelected = selectedTileIdx === tile.index;
              const pct = tile.target > 0 ? Math.min(100, Math.round((tile.progress / tile.target) * 100)) : 100;
              const tierStyle = TIER_META[tile.tier];

              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => setSelectedTileIdx(tile.index)}
                  onMouseEnter={(e) => handleTilePointerEnter(tile, e.currentTarget)}
                  onMouseLeave={scheduleCloseTooltip}
                  onFocus={(e) => handleTilePointerEnter(tile, e.currentTarget)}
                  onBlur={scheduleCloseTooltip}
                  className={`relative p-2.5 rounded-xl border text-left flex flex-col justify-between min-h-[94px] transition overflow-hidden ${
                    tile.isFree
                      ? 'bg-[var(--accent)]/20 border-[var(--accent)]/70'
                      : tile.completed
                        ? inCompletedLine
                          ? 'bg-emerald-500/18 border-emerald-400/60'
                          : 'bg-emerald-500/10 border-emerald-500/35'
                        : isSelected
                          ? 'bg-white/[0.08] border-white/35'
                          : tile.tier === 'grail'
                            ? `bg-amber-500/[0.04] border-amber-400/20 ${tierStyle.borderHover}`
                            : tile.tier === 'rare'
                              ? `bg-sky-500/[0.04] border-sky-400/18 ${tierStyle.borderHover}`
                              : `bg-white/[0.03] border-white/[0.08] ${tierStyle.borderHover}`
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5 min-w-0 w-full">
                    <span className="text-[11px] font-bold leading-snug text-white break-words line-clamp-2 min-w-0">
                      {tile.title}
                    </span>
                    {tile.isFree ? (
                      <Star size={12} className="text-amber-300 shrink-0 fill-amber-300 mt-0.5" />
                    ) : tile.completed ? (
                      <Check size={12} className="text-emerald-300 shrink-0 mt-0.5" />
                    ) : (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0 mt-1"
                        style={{ background: tierStyle.dotColor }}
                        aria-label={`${tierStyle.label} difficulty`}
                      />
                    )}
                  </div>

                  <div className="mt-2 space-y-1 w-full">
                    <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                      <span className="truncate">{tile.progressLabel}</span>
                    </div>
                    <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          background: tile.completed
                            ? '#34d399'
                            : tile.isFree
                              ? 'var(--accent)'
                              : tierStyle.dotColor,
                        }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Tile Inspector Bar (persistent fallback for keyboard / touch users) */}
          <div className="px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.07] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-white">{selectedTile.title}</span>
                <span
                  className={`text-[10px] font-mono uppercase tracking-wider font-semibold ${
                    selectedTile.isFree ? 'text-amber-300' : TIER_META[selectedTile.tier].textClass
                  }`}
                >
                  · {selectedTile.isFree ? '999 Free' : TIER_META[selectedTile.tier].label}
                </span>
                <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                  · {selectedTile.completed ? 'Stamped' : selectedTile.progressLabel}
                </span>
              </div>
              <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
                {selectedTile.howTo}
              </p>
            </div>

            {selectedTile.actionKind && selectedTile.actionLabel && !selectedTile.completed && (
              <button
                type="button"
                onClick={() => runTileAction(selectedTile.actionKind)}
                className="px-3 py-1.5 rounded-lg text-[11px] font-semibold text-white bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.10] inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
              >
                <span>{selectedTile.actionLabel}</span>
                <ArrowRight size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Right: Weekly Boss Milestone, Blackout Jackpot & 12 Lines */}
        <div className="xl:col-span-4 space-y-4">
          {/* Weekly Boss Milestone (1,050+ XP Bounty) */}
          <div className="vault-glass rounded-2xl border border-amber-400/30 p-4 space-y-3 bg-gradient-to-b from-amber-500/[0.07] to-transparent">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-amber-300 font-bold">
                  <Crown size={12} />
                  <span>Weekly Boss Milestone</span>
                </div>
                <h3 className="text-sm font-bold text-white mt-0.5 truncate">{boss.title}</h3>
              </div>
              <span className="text-xs font-mono font-bold text-amber-300 tabular-nums shrink-0">
                +{boss.xpReward.toLocaleString()} XP
              </span>
            </div>

            <p className="text-[11.5px] text-[var(--text-secondary)] leading-snug">
              {boss.subtitle}
            </p>

            <div className="space-y-2 pt-0.5">
              {boss.objectives.map((obj) => {
                const objPct = Math.min(100, Math.round((obj.current / Math.max(1, obj.target)) * 100));
                return (
                  <div key={obj.label} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={obj.completed ? 'text-emerald-300 font-medium' : 'text-white/85'}>
                        {obj.label}
                      </span>
                      <span className="font-mono tabular-nums text-[10.5px] text-[var(--text-muted)] shrink-0">
                        {obj.current}/{obj.target} {obj.unit}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${objPct}%`,
                          background: obj.completed ? '#34d399' : '#fbbf24',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              disabled={!boss.completed || boss.claimed}
              onClick={handleClaimBoss}
              className={`w-full py-2 rounded-xl text-xs font-semibold transition ${
                boss.claimed
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : boss.completed
                    ? 'bg-amber-400 text-zinc-950 hover:bg-amber-300 font-bold'
                    : 'bg-white/[0.05] text-[var(--text-muted)] border border-white/[0.08] cursor-not-allowed'
              }`}
            >
              {boss.claimed
                ? `Boss Bounty Claimed (+${boss.xpReward.toLocaleString()} XP)`
                : boss.completed
                  ? `Claim Boss Bounty (+${boss.xpReward.toLocaleString()} XP)`
                  : `Boss Progress · ${boss.progressPct}%`}
            </button>
          </div>

          {/* Blackout Jackpot */}
          <div className="vault-glass rounded-2xl border border-white/[0.10] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trophy size={15} className="text-amber-300" />
                <span className="text-sm font-bold text-white">Full Blackout</span>
              </div>
              <span className="text-xs font-mono font-bold text-amber-300 tabular-nums">
                +{board.blackoutXpReward} XP
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Stamp all 25 squares in {board.weekKey} to claim the weekly Blackout Jackpot.
            </p>
            <button
              type="button"
              disabled={!board.isBlackout || board.blackoutClaimed}
              onClick={() => claimBingoBlackout(board.weekKey, board.blackoutXpReward)}
              className={`w-full py-2 rounded-xl text-xs font-semibold transition ${
                board.blackoutClaimed
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : board.isBlackout
                    ? 'bg-amber-400 text-zinc-950 hover:bg-amber-300'
                    : 'bg-white/[0.05] text-[var(--text-muted)] border border-white/[0.08] cursor-not-allowed'
              }`}
            >
              {board.blackoutClaimed
                ? 'Blackout Claimed'
                : board.isBlackout
                  ? `Claim Blackout (+${board.blackoutXpReward} XP)`
                  : `${board.completedTilesCount}/25 Squares Stamped`}
            </button>
          </div>

          {/* 12 Line Rewards */}
          <div className="vault-glass rounded-2xl border border-[var(--border-subtle)] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Bingo Lines (12)
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                {board.completedLinesCount}/12 done
              </span>
            </div>

            <div className="space-y-1.5 max-h-[290px] overflow-y-auto pr-1">
              {board.lines.map((line) => {
                const stamped = line.indices.filter((idx) => board.tiles[idx]?.completed).length;
                return (
                  <div
                    key={line.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{line.label}</div>
                      <div className="text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                        {stamped}/5 tiles
                        {line.grailCount > 0 ? ` · ${line.grailCount}G` : ''}
                        {line.rareCount > 0 ? ` · ${line.rareCount}R` : ''}
                      </div>
                    </div>

                    {line.claimed ? (
                      <span className="text-[11px] font-mono text-emerald-300 flex items-center gap-1 shrink-0">
                        <Check size={12} /> Claimed
                      </span>
                    ) : line.completed ? (
                      <button
                        type="button"
                        onClick={() => {
                          claimBingoLine(line.id, line.label, line.xpReward);
                          pushToast('Bingo Line Claimed', `${line.label} · +${line.xpReward} XP`, 'success');
                        }}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white transition hover:opacity-90 whitespace-nowrap shrink-0"
                        style={{ background: 'var(--accent)' }}
                      >
                        Claim +{line.xpReward} XP
                      </button>
                    ) : (
                      <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                        +{line.xpReward} XP
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Portaled Interactive Hover Tooltip */}
      {tooltip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleCloseTooltip}
            style={{
              position: 'fixed',
              left: `${tooltip.left}px`,
              top: `${tooltip.top}px`,
              transform: tooltip.placement === 'above' ? 'translateY(-100%)' : 'translateY(0)',
              width: '288px',
              zIndex: 110,
            }}
            className="rounded-xl border border-white/[0.14] bg-[#0e1018]/96 backdrop-blur-2xl shadow-[0_22px_50px_rgba(0,0,0,0.72)] p-3.5 space-y-2.5 animate-pop-in"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      background: tooltip.tile.isFree
                        ? 'var(--accent)'
                        : TIER_META[tooltip.tile.tier].dotColor,
                    }}
                  />
                  <span
                    className={
                      tooltip.tile.isFree
                        ? 'text-amber-300 font-semibold'
                        : `${TIER_META[tooltip.tile.tier].textClass} font-semibold`
                    }
                  >
                    {tooltip.tile.isFree
                      ? '999 Free Star'
                      : `${TIER_META[tooltip.tile.tier].label} · ${TIER_META[tooltip.tile.tier].bonusNote}`}
                  </span>
                </div>
                <div className="text-xs font-bold text-white mt-0.5">{tooltip.tile.title}</div>
              </div>
              {tooltip.tile.completed && (
                <span className="text-[10px] font-mono font-bold text-emerald-300 shrink-0">
                  DONE
                </span>
              )}
            </div>

            <p className="text-[11.5px] leading-relaxed text-white/80">
              {tooltip.tile.howTo}
            </p>

            {/* Progress bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums">
                <span className="text-[var(--text-muted)]">Progress</span>
                <span className={tooltip.tile.completed ? 'text-emerald-300 font-semibold' : 'text-white'}>
                  {tooltip.tile.progressLabel}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${
                      tooltip.tile.target > 0
                        ? Math.min(100, Math.round((tooltip.tile.progress / tooltip.tile.target) * 100))
                        : 100
                    }%`,
                    background: tooltip.tile.completed
                      ? '#34d399'
                      : tooltip.tile.isFree
                        ? 'var(--accent)'
                        : TIER_META[tooltip.tile.tier].dotColor,
                  }}
                />
              </div>
            </div>

            {tooltip.tile.actionKind && tooltip.tile.actionLabel && !tooltip.tile.completed && (
              <button
                type="button"
                onClick={() => runTileAction(tooltip.tile.actionKind)}
                className="w-full py-1.5 px-3 rounded-lg text-[11px] font-semibold text-white flex items-center justify-center gap-1.5 transition hover:brightness-110"
                style={{ background: 'var(--accent)' }}
              >
                <span>{tooltip.tile.actionLabel}</span>
                <ArrowRight size={12} />
              </button>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
