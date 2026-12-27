import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  Check,
  Crown,
  Flame,
  Layers,
  Lock,
  Pin,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { useXpStore } from '../stores/useXpStore';
import { useUIStore } from '../stores/useUIStore';
import { formatMinutes } from '../utils/format';
import { getStreakShieldStatus } from '../utils/statsHelpers';
import { ACHIEVEMENT_RARITY_META } from '../utils/achievements';
import {
  computeActivePerkModifiers,
  computeSessionComboMultiplier,
  computeSpentPerkPoints,
  computeTotalPerkPoints,
  isUnlockableEarned,
  MAX_PRESTIGE_LEVEL,
  PRESTIGE_ROMAN,
  VAULT_PERK_DEFINITIONS,
  VAULT_UNLOCKABLE_AURAS,
  VAULT_UNLOCKABLE_FRAMES,
  VAULT_UNLOCKABLE_TITLES,
  type EraMasteryInfo,
  type ProducerMasteryInfo,
  type SeasonalRankInfo,
  type UnifiedXpSummary,
} from '../utils/xpEngine';
import type { UnlockableKind, VaultAchievement } from '../types';

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ── 1. ACTIVE BUFFS, SESSION COMBO & WEEKLY STREAK SHIELD ────────────────────

export const ActiveBuffsAndShieldSection: React.FC<{
  dailyActivity: Record<string, { seconds: number; plays: number }>;
}> = ({ dailyActivity }) => {
  const dailyBoosterLastDateKey = useXpStore((s) => s.dailyBoosterLastDateKey);
  const dailyBoosterExpiresAt = useXpStore((s) => s.dailyBoosterExpiresAt);
  const activateDailyBooster = useXpStore((s) => s.activateDailyBooster);
  const sessionComboCount = useXpStore((s) => s.sessionComboCount);
  const streakShieldDates = useXpStore((s) => s.streakShieldDates);
  const streakShieldAutoProtect = useXpStore((s) => s.streakShieldAutoProtect);
  const perkRanks = useXpStore((s) => s.perkRanks);
  const useStreakShieldForDate = useXpStore((s) => s.useStreakShieldForDate);
  const setStreakShieldAutoProtect = useXpStore((s) => s.setStreakShieldAutoProtect);
  const pushToast = useUIStore((s) => s.pushToast);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const perkMods = useMemo(() => computeActivePerkModifiers(perkRanks), [perkRanks]);

  const boosterRemainingMs =
    typeof dailyBoosterExpiresAt === 'number' ? Math.max(0, dailyBoosterExpiresAt - nowMs) : 0;
  const boosterActive = boosterRemainingMs > 0;

  useEffect(() => {
    if (!boosterActive) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [boosterActive]);

  const todayKey = useMemo(() => {
    const d = new Date(nowMs);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, [nowMs]);

  const boosterUsedToday = dailyBoosterLastDateKey === todayKey;
  const comboMult = computeSessionComboMultiplier(sessionComboCount, perkMods.sessionComboMaxMult);
  const shieldStatus = useMemo(
    () =>
      getStreakShieldStatus(
        dailyActivity,
        streakShieldDates,
        new Date(nowMs),
        perkMods.weeklyShieldCharges
      ),
    [dailyActivity, streakShieldDates, nowMs, perkMods.weeklyShieldCharges]
  );

  const handleActivateBooster = () => {
    const ok = activateDailyBooster(new Date());
    if (ok) {
      setNowMs(Date.now());
      pushToast(
        '2x XP Overdrive Active',
        `${perkMods.overdriveDurationMin} minutes of double XP across plays, quests, and Arena.`,
        'success'
      );
    }
  };

  const handleProtectYesterday = () => {
    const ok = useStreakShieldForDate(shieldStatus.yesterdayKey, dailyActivity, new Date());
    if (ok) {
      pushToast('Streak Shield Engaged', `Protected ${shieldStatus.yesterdayKey} to keep your streak alive.`, 'success');
    }
  };

  return (
    <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {/* Daily 2x XP Overdrive */}
      <div className="vault-glass rounded-2xl border p-4 flex flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Daily XP Booster
            </div>
            <div className="text-sm font-bold text-white mt-0.5 flex items-center gap-1.5">
              <Zap size={14} className={boosterActive ? 'text-amber-400' : 'text-[var(--accent)]'} />
              <span>2x XP Overdrive</span>
            </div>
          </div>
          <span
            className={`text-xs font-mono font-bold tabular-nums shrink-0 ${
              boosterActive ? 'text-amber-300' : boosterUsedToday ? 'text-[var(--text-muted)]' : 'text-emerald-400'
            }`}
          >
            {boosterActive ? formatCountdown(boosterRemainingMs) : boosterUsedToday ? 'Used Today' : 'Ready'}
          </span>
        </div>

        <p className="text-[11px] text-[var(--text-muted)] leading-snug">
          {boosterActive
            ? `Double XP active for ${perkMods.overdriveDurationMin} min on verified plays, quests, Arena, and brackets.`
            : boosterUsedToday
              ? 'Daily overdrive already spent today. Recharges at midnight.'
              : `Activate once per day for ${perkMods.overdriveDurationMin} minutes of 2x XP across the Vault.`}
        </p>

        <button
          type="button"
          disabled={boosterActive || boosterUsedToday}
          onClick={handleActivateBooster}
          className="w-full py-2 px-3 rounded-xl text-xs font-bold transition disabled:opacity-45 disabled:cursor-not-allowed hover:brightness-110"
          style={
            !boosterActive && !boosterUsedToday
              ? { background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }
              : { background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.75)' }
          }
        >
          {boosterActive
            ? `2x Overdrive Running · ${formatCountdown(boosterRemainingMs)}`
            : boosterUsedToday
              ? 'Available Tomorrow'
              : `Activate 2x Overdrive (${perkMods.overdriveDurationMin}m)`}
        </button>
      </div>

      {/* Live Session Combo Multiplier */}
      <div className="vault-glass rounded-2xl border p-4 flex flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Session Momentum
            </div>
            <div className="text-sm font-bold text-white mt-0.5 flex items-center gap-1.5">
              <Flame size={14} className="text-orange-400" />
              <span>Session Combo</span>
            </div>
          </div>
          <span className="text-lg font-black font-mono tabular-nums text-white leading-none">
            {comboMult.toFixed(2)}x
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
            <span>{sessionComboCount} verified play{sessionComboCount === 1 ? '' : 's'} this session</span>
            <span>Max {perkMods.sessionComboMaxMult.toFixed(2)}x at 10+</span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {[
              { req: 1, label: '1.0x' },
              { req: 3, label: '1.1x' },
              { req: 6, label: '1.2x' },
              { req: 10, label: `${perkMods.sessionComboMaxMult.toFixed(2)}x` },
            ].map((step) => {
              const reached = sessionComboCount >= step.req;
              return (
                <div
                  key={step.label}
                  className={`py-1 rounded-md text-center text-[10px] font-mono font-bold tabular-nums border ${
                    reached
                      ? 'bg-orange-500/15 border-orange-400/35 text-orange-300'
                      : 'bg-white/[0.03] border-white/[0.07] text-[var(--text-muted)]'
                  }`}
                >
                  {step.label}
                </div>
              );
            })}
          </div>
        </div>

        <div className="text-[10.5px] text-[var(--text-muted)]">
          Chain verified plays within 45 min gaps to stack live bonus XP.
        </div>
      </div>

      {/* Weekly Streak Shield */}
      <div className="vault-glass rounded-2xl border p-4 flex flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Weekly Protection · {shieldStatus.weekKey}
            </div>
            <div className="text-sm font-bold text-white mt-0.5 flex items-center gap-1.5">
              <Shield size={14} className={shieldStatus.availableThisWeek ? 'text-sky-400' : 'text-emerald-400'} />
              <span>Streak Shield</span>
            </div>
          </div>
          <span
            className={`text-xs font-mono font-bold tabular-nums shrink-0 ${
              shieldStatus.availableThisWeek ? 'text-sky-400' : 'text-emerald-400'
            }`}
          >
            {shieldStatus.availableThisWeek
              ? `${shieldStatus.remainingThisWeek} / ${shieldStatus.maxPerWeek} Ready`
              : 'Protected'}
          </span>
        </div>

        <p className="text-[11px] text-[var(--text-muted)] leading-snug">
          {shieldStatus.yesterdayNeedsShield && shieldStatus.availableThisWeek
            ? `Gap detected on ${shieldStatus.yesterdayKey}. Engage a weekly shield to bridge your streak.`
            : shieldStatus.usedDateThisWeek
              ? `Shield bridged ${shieldStatus.usedDateThisWeek} this week · ${shieldStatus.protectedCount} total saves.`
              : `Protects up to ${shieldStatus.maxPerWeek} missed day${shieldStatus.maxPerWeek === 1 ? '' : 's'} per ISO week · ${shieldStatus.protectedCount} all-time save${shieldStatus.protectedCount === 1 ? '' : 's'}.`}
        </p>

        <div className="flex items-center justify-between gap-2">
          {shieldStatus.yesterdayNeedsShield && shieldStatus.availableThisWeek ? (
            <button
              type="button"
              onClick={handleProtectYesterday}
              className="flex-1 py-2 px-3 rounded-xl text-xs font-bold bg-sky-500 text-slate-950 hover:brightness-110 transition"
            >
              Protect {shieldStatus.yesterdayKey}
            </button>
          ) : (
            <span className="text-[11px] font-mono text-[var(--text-secondary)]">
              Auto-Protect on play
            </span>
          )}
          <button
            type="button"
            onClick={() => setStreakShieldAutoProtect(!streakShieldAutoProtect)}
            className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-mono font-bold border transition shrink-0 ${
              streakShieldAutoProtect
                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                : 'bg-white/[0.04] border-white/[0.1] text-[var(--text-muted)]'
            }`}
          >
            {streakShieldAutoProtect ? 'Auto: ON' : 'Auto: OFF'}
          </button>
        </div>
      </div>
    </section>
  );
};

// ── 2. PRESTIGE 999 ASCENSION, SEASONAL RANK & 6-SLOT PINNED TROPHIES ────────

export const PrestigeSeasonalAndPinnedSection: React.FC<{
  xpSummary: UnifiedXpSummary;
  seasonalRank: SeasonalRankInfo;
  achievements: VaultAchievement[];
}> = ({ xpSummary, seasonalRank, achievements }) => {
  const ascendPrestige = useXpStore((s) => s.ascendPrestige);
  const pinnedAchievementIds = useXpStore((s) => s.pinnedAchievementIds);
  const perkRanks = useXpStore((s) => s.perkRanks);
  const togglePinnedAchievement = useXpStore((s) => s.togglePinnedAchievement);
  const pushToast = useUIStore((s) => s.pushToast);

  const [confirmAscend, setConfirmAscend] = useState(false);
  const perkMods = useMemo(() => computeActivePerkModifiers(perkRanks), [perkRanks]);
  const maxSlots = perkMods.pinnedTrophySlots;

  const achById = useMemo(() => new Map(achievements.map((a) => [a.id, a])), [achievements]);
  const pinnedTrophies = useMemo(
    () =>
      pinnedAchievementIds
        .map((id) => achById.get(id))
        .filter((a): a is VaultAchievement => Boolean(a && a.unlocked))
        .slice(0, maxSlots),
    [pinnedAchievementIds, achById, maxSlots]
  );

  const nextRoman =
    xpSummary.prestigeLevel < MAX_PRESTIGE_LEVEL
      ? PRESTIGE_ROMAN[xpSummary.prestigeLevel + 1]
      : null;

  const handleAscend = () => {
    const ok = ascendPrestige(xpSummary.levelInfo.level, xpSummary.totalXp);
    if (ok) {
      setConfirmAscend(false);
      pushToast(
        `Prestige Ascension ${nextRoman ?? ''} Unlocked`,
        `Permanent +${(xpSummary.prestigeLevel + 1) * 10}% Vault XP Multiplier active.`,
        'success'
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Prestige Ascension + Seasonal Rank Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Prestige 999 Ascension */}
        <section className="vault-glass rounded-2xl border p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                Endgame Progression
              </div>
              <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white mt-0.5 flex items-center gap-2">
                <Crown size={14} className="text-amber-400" />
                <span>Prestige 999 Ascension</span>
              </h2>
            </div>
            <div className="text-right font-mono shrink-0">
              <div className="text-lg font-black text-amber-300 tabular-nums">
                {xpSummary.prestigeLevel > 0 ? `Ascension ${xpSummary.prestigeRoman}` : 'Tier 0'}
              </div>
              <div className="text-[10.5px] text-emerald-400 tabular-nums">
                {xpSummary.prestigeMultiplier.toFixed(2)}x Permanent XP
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-10 gap-1">
              {Array.from({ length: MAX_PRESTIGE_LEVEL }, (_, i) => {
                const tier = i + 1;
                const unlocked = xpSummary.prestigeLevel >= tier;
                return (
                  <div
                    key={tier}
                    title={`Ascension ${PRESTIGE_ROMAN[tier]} (+${tier * 10}% XP)`}
                    className={`py-1.5 rounded-md text-center text-[10px] font-mono font-bold border ${
                      unlocked
                        ? 'bg-amber-500/20 border-amber-400/45 text-amber-300'
                        : 'bg-white/[0.03] border-white/[0.07] text-[var(--text-muted)]'
                    }`}
                  >
                    {PRESTIGE_ROMAN[tier]}
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
              {xpSummary.nextAscensionLevelReq === null
                ? 'Maximum Ascension XX achieved · Permanent 3.00x Vault XP multiplier active.'
                : xpSummary.canAscend
                  ? `Eligible for Ascension ${nextRoman} (+10% permanent XP, +2 Perk Points & Prestige cosmetics).`
                  : `Reach Level ${xpSummary.nextAscensionLevelReq} to unlock Ascension ${nextRoman} (Current: Lv. ${xpSummary.levelInfo.level}).`}
            </p>
          </div>

          {xpSummary.canAscend && nextRoman && (
            <div className="flex items-center gap-2">
              {confirmAscend ? (
                <>
                  <button
                    type="button"
                    onClick={handleAscend}
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-bold bg-amber-400 text-slate-950 hover:brightness-110 transition"
                  >
                    Confirm Ascension {nextRoman} (+250 XP)
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAscend(false)}
                    className="py-2 px-3 rounded-xl text-xs font-semibold bg-white/[0.07] text-white hover:bg-white/[0.12] transition"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmAscend(true)}
                  className="w-full py-2 px-3 rounded-xl text-xs font-bold transition hover:brightness-110"
                  style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                >
                  Ascend to Prestige {nextRoman} (+10% Permanent XP)
                </button>
              )}
            </div>
          )}
        </section>

        {/* Quarterly Seasonal Rank */}
        <section className="vault-glass rounded-2xl border p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                {seasonalRank.seasonLabel} · {seasonalRank.daysRemaining}d remaining
              </div>
              <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white mt-0.5 flex items-center gap-2">
                <Sparkles size={14} style={{ color: seasonalRank.tierAccent }} />
                <span>Seasonal Collector Rank</span>
              </h2>
            </div>
            <div className="text-right font-mono shrink-0">
              <div className="text-base font-extrabold tabular-nums" style={{ color: seasonalRank.tierAccent }}>
                {seasonalRank.tierTitle}
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)] tabular-nums">
                {seasonalRank.seasonXp.toLocaleString()} Season XP
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="h-2 rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${seasonalRank.progressPct}%`,
                  background: seasonalRank.tierAccent,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
              <span>
                {seasonalRank.seasonHours}h · {seasonalRank.seasonPlays.toLocaleString()} verified plays
              </span>
              <span>
                {seasonalRank.nextTierTitle && seasonalRank.nextTierXp
                  ? `${Math.max(0, seasonalRank.nextTierXp - seasonalRank.seasonXp).toLocaleString()} XP to ${seasonalRank.nextTierTitle}`
                  : 'Max Seasonal Tier Reached'}
              </span>
            </div>
          </div>

          <div className="text-[11px] text-[var(--text-muted)]">
            Resets every calendar quarter · Featured on your 999 Collector Passport stamp.
          </div>
        </section>
      </div>

      {/* 6-Slot Pinned Trophy Showcase */}
      <section className="vault-glass rounded-2xl border p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
              <Pin size={14} style={{ color: 'var(--accent)' }} />
              <span>Pinned Trophy Showcase</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Display up to {maxSlots} unlocked achievements on your profile and Collector Passport PNG. Pin any unlocked badge in the Trophy Room below.
            </p>
          </div>
          <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            {pinnedTrophies.length} / {maxSlots} pinned
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {Array.from({ length: maxSlots }, (_, idx) => {
            const ach = pinnedTrophies[idx];
            if (!ach) {
              return (
                <div
                  key={`empty-${idx}`}
                  className="rounded-xl border border-dashed border-white/[0.1] bg-white/[0.02] p-3 flex flex-col items-center justify-center text-center min-h-[88px] gap-1"
                >
                  <Trophy size={14} className="text-white/20" />
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">
                    Slot {idx + 1}
                  </span>
                </div>
              );
            }
            const rMeta = ACHIEVEMENT_RARITY_META[ach.rarity];
            return (
              <div
                key={ach.id}
                className="group relative rounded-xl border p-3 bg-white/[0.04] flex flex-col justify-between gap-2 min-h-[88px]"
                style={{ borderColor: `${rMeta.color}44` }}
              >
                <button
                  type="button"
                  onClick={() => togglePinnedAchievement(ach.id)}
                  aria-label={`Unpin ${ach.title}`}
                  className="absolute top-1.5 right-1.5 p-1 rounded-md opacity-0 group-hover:opacity-100 bg-black/50 text-white/70 hover:text-rose-400 transition"
                >
                  <X size={11} />
                </button>
                <div className="flex items-center gap-1.5">
                  <Trophy size={13} style={{ color: rMeta.color }} className="shrink-0" />
                  <span className="text-[9.5px] font-mono font-bold uppercase truncate" style={{ color: rMeta.color }}>
                    {rMeta.label}
                  </span>
                </div>
                <div>
                  <div className="text-xs font-bold text-white leading-tight line-clamp-2">
                    {ach.title}
                  </div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums mt-0.5">
                    +{ach.points} XP
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

// ── 3. 12-ERA MASTERY SYSTEM (LEVELS 1..50 PER ERA) ──────────────────────────

export const EraMasteryGridSection: React.FC<{
  eraMastery: EraMasteryInfo[];
}> = ({ eraMastery }) => {
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);
  const [sortBy, setSortBy] = useState<'level' | 'chronological'>('level');

  const sorted = useMemo(() => {
    if (sortBy === 'chronological') return eraMastery;
    return [...eraMastery].sort((a, b) => b.eraXp - a.eraXp || b.ownedTracks - a.ownedTracks);
  }, [eraMastery, sortBy]);

  const totalMasteryLevels = useMemo(
    () => eraMastery.reduce((sum, e) => sum + e.level, 0),
    [eraMastery]
  );

  return (
    <section className="vault-glass rounded-2xl border p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Layers size={14} style={{ color: 'var(--accent)' }} />
            <span>12-Era Mastery Progression</span>
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Dedicated Levels 1–100 and Emblems per Juice WRLD era from verified listening, exploration, and grails. Click any era to open Tracker.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            {totalMasteryLevels} combined Lvls
          </span>
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.05] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setSortBy('level')}
              className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold transition ${
                sortBy === 'level' ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              By Mastery
            </button>
            <button
              type="button"
              onClick={() => setSortBy('chronological')}
              className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold transition ${
                sortBy === 'chronological' ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              Timeline
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {sorted.map((item) => (
          <button
            key={item.eraCode}
            type="button"
            onClick={() =>
              openTrackerWithFilter({
                kind: 'era',
                label: `Era: ${item.eraName}`,
                value: item.eraCode,
                sortMode: 'oldest-recorded',
              })
            }
            className="group text-left rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.07] p-3.5 space-y-2.5 transition cursor-pointer"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate flex items-center gap-1 group-hover:text-[var(--accent)] transition">
                  <span className="truncate">{item.eraName}</span>
                  <ArrowUpRight size={11} className="opacity-0 group-hover:opacity-100 shrink-0" />
                </div>
                <div className="text-[10px] font-mono mt-0.5 truncate" style={{ color: item.emblemColor }}>
                  {item.emblemTitle}
                  {item.dateSpan ? <span className="text-[var(--text-muted)]"> · {item.dateSpan}</span> : null}
                </div>
              </div>
              <div className="text-right font-mono shrink-0">
                <div className="text-sm font-black tabular-nums leading-none" style={{ color: item.accent }}>
                  LV {item.level}
                </div>
                <div className="text-[9.5px] text-[var(--text-muted)] tabular-nums mt-0.5">
                  {item.eraXp.toLocaleString()} XP
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${Math.max(item.eraXp > 0 ? 4 : 0, item.progressPct)}%`, background: item.accent }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                <span>
                  {item.uniquePlayedTracks}/{item.ownedTracks} explored ({item.coveragePct}%)
                </span>
                <span>
                  {item.listeningSeconds > 0 ? formatMinutes(item.listeningSeconds) : '0m'}
                </span>
              </div>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
};

// ── 4. LEVEL UNLOCKABLES WARDROBE (TITLES, FRAMES & UI AURAS) ────────────────

export const UnlockablesWardrobeSection: React.FC<{
  level: number;
  prestigeLevel: number;
}> = ({ level, prestigeLevel }) => {
  const equippedTitleId = useXpStore((s) => s.equippedTitleId);
  const equippedFrameId = useXpStore((s) => s.equippedFrameId);
  const equippedAuraId = useXpStore((s) => s.equippedAuraId);
  const equipUnlockable = useXpStore((s) => s.equipUnlockable);
  const pushToast = useUIStore((s) => s.pushToast);

  const [tab, setTab] = useState<UnlockableKind>('title');

  const items =
    tab === 'title'
      ? VAULT_UNLOCKABLE_TITLES
      : tab === 'frame'
        ? VAULT_UNLOCKABLE_FRAMES
        : VAULT_UNLOCKABLE_AURAS;

  const equippedId =
    tab === 'title' ? equippedTitleId : tab === 'frame' ? equippedFrameId : equippedAuraId;

  const unlockedCount = items.filter((item) => isUnlockableEarned(item, level, prestigeLevel)).length;

  const handleEquip = (item: (typeof items)[number]) => {
    if (!isUnlockableEarned(item, level, prestigeLevel)) return;
    equipUnlockable(item.kind, item.id);
    pushToast('Wardrobe Updated', `Equipped ${item.name}.`, 'success');
  };

  return (
    <section className="vault-glass rounded-2xl border p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Award size={14} style={{ color: 'var(--accent)' }} />
            <span>Level Unlockables Wardrobe</span>
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Equip Collector Titles, Profile Frames, and UI Auras earned by leveling up and ascending Prestige tiers.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            {unlockedCount} / {items.length} unlocked
          </span>
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.05] border border-[var(--border-subtle)]">
            {(
              [
                ['title', `Titles (${VAULT_UNLOCKABLE_TITLES.length})`],
                ['frame', `Frames (${VAULT_UNLOCKABLE_FRAMES.length})`],
                ['aura', `UI Auras (${VAULT_UNLOCKABLE_AURAS.length})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold transition whitespace-nowrap ${
                  tab === k ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {items.map((item) => {
          const earned = isUnlockableEarned(item, level, prestigeLevel);
          const isEquipped = equippedId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={!earned}
              onClick={() => handleEquip(item)}
              className={`text-left rounded-xl border p-3.5 flex items-center justify-between gap-3 transition ${
                isEquipped
                  ? 'bg-white/[0.09] border-white/35'
                  : earned
                    ? 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.07] cursor-pointer'
                    : 'bg-white/[0.015] border-white/[0.05] opacity-60 cursor-not-allowed'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center border border-white/15"
                  style={{
                    background: item.secondaryColor
                      ? `linear-gradient(135deg, ${item.previewColor}, ${item.secondaryColor})`
                      : item.previewColor,
                  }}
                >
                  {!earned && <Lock size={12} className="text-black/80" />}
                  {earned && isEquipped && <Check size={13} className="text-black" />}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{item.name}</div>
                  <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                    {item.description}
                  </div>
                </div>
              </div>

              <span
                className={`text-[10px] font-mono font-bold uppercase shrink-0 tabular-nums ${
                  isEquipped
                    ? 'text-emerald-400'
                    : earned
                      ? 'text-white/80'
                      : 'text-[var(--text-muted)]'
                }`}
              >
                {isEquipped
                  ? 'Equipped'
                  : earned
                    ? 'Equip'
                    : item.minPrestige
                      ? `Asc ${PRESTIGE_ROMAN[item.minPrestige]}`
                      : `Lv ${item.unlockLevel}`}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

// ── 5. COLLECTOR PERK TREE (REAL PASSIVE VAULT MODIFIERS) ────────────────────

const PERK_BRANCH_LABELS: Record<'xp-boost' | 'streak-defense' | 'collector-craft', string> = {
  'xp-boost': 'XP & Momentum',
  'streak-defense': 'Streak Defense',
  'collector-craft': 'Collector Craft',
};

export const CollectorPerkTreeSection: React.FC<{
  currentLevel: number;
  prestigeLevel: number;
}> = ({ currentLevel, prestigeLevel }) => {
  const perkRanks = useXpStore((s) => s.perkRanks);
  const investPerkPoint = useXpStore((s) => s.investPerkPoint);
  const resetAllPerks = useXpStore((s) => s.resetAllPerks);
  const pushToast = useUIStore((s) => s.pushToast);

  const totalPoints = computeTotalPerkPoints(currentLevel, prestigeLevel);
  const spentPoints = computeSpentPerkPoints(perkRanks);
  const availablePoints = Math.max(0, totalPoints - spentPoints);

  const handleInvest = (perkId: (typeof VAULT_PERK_DEFINITIONS)[number]['id'], name: string) => {
    const ok = investPerkPoint(perkId, currentLevel);
    if (ok) {
      pushToast('Perk Upgraded', `${name} ranked up and active across 999 Vault.`, 'success');
    }
  };

  return (
    <section className="vault-glass rounded-2xl border p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Sparkles size={14} style={{ color: 'var(--accent)' }} />
            <span>Collector Perk Tree</span>
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Earn 1 Perk Point every 10 Vault Levels + 2 per Prestige Ascension. Free unlimited respec.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right font-mono tabular-nums">
            <div className="text-sm font-black text-white">
              {availablePoints} <span className="text-xs font-normal text-[var(--text-muted)]">Available</span>
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {spentPoints} / {totalPoints} pts spent
            </div>
          </div>
          {spentPoints > 0 && (
            <button
              type="button"
              onClick={() => {
                resetAllPerks();
                pushToast('Perks Respecced', 'All Collector Perk Points refunded.', 'info');
              }}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white/[0.06] hover:bg-white/[0.12] text-[var(--text-secondary)] hover:text-white border border-white/[0.1] flex items-center gap-1.5 transition"
            >
              <RotateCcw size={12} />
              Reset Perks
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {VAULT_PERK_DEFINITIONS.map((perk) => {
          const rank = Math.max(0, Math.min(perk.maxRank, Math.floor(perkRanks[perk.id] ?? 0)));
          const maxed = rank >= perk.maxRank;
          const canAfford = !maxed && availablePoints >= perk.costPerRank;
          const currentSummary = rank > 0 ? perk.rankSummaries[rank - 1] : 'Not active yet';
          const nextSummary = !maxed ? perk.rankSummaries[rank] : 'Max rank active';

          return (
            <div
              key={perk.id}
              className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 flex flex-col justify-between gap-3"
              style={rank > 0 ? { borderColor: `${perk.accent}55` } : undefined}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9.5px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                    {PERK_BRANCH_LABELS[perk.branch]}
                  </span>
                  <span className="text-[10.5px] font-mono font-bold tabular-nums" style={{ color: perk.accent }}>
                    Rank {rank}/{perk.maxRank}
                  </span>
                </div>

                <div className="text-xs font-bold text-white">{perk.name}</div>
                <p className="text-[11px] text-[var(--text-muted)] leading-snug">{perk.description}</p>

                {/* Rank pips */}
                <div className="flex items-center gap-1 pt-1">
                  {Array.from({ length: perk.maxRank }, (_, i) => (
                    <div
                      key={i}
                      className="h-1.5 flex-1 rounded-full"
                      style={{
                        background: i < rank ? perk.accent : 'rgba(255,255,255,0.1)',
                      }}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                <div className="text-[10.5px] font-mono text-white/85 truncate">
                  {rank > 0 ? currentSummary : `Next: ${nextSummary}`}
                </div>
                <button
                  type="button"
                  disabled={!canAfford}
                  onClick={() => handleInvest(perk.id, perk.name)}
                  className={`w-full py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition ${
                    maxed
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 cursor-default'
                      : canAfford
                        ? 'text-white hover:brightness-110'
                        : 'bg-white/[0.04] text-[var(--text-muted)] border border-white/[0.07] cursor-not-allowed'
                  }`}
                  style={canAfford ? { background: perk.accent, color: '#09090d' } : undefined}
                >
                  {maxed
                    ? 'Maxed Out'
                    : `Upgrade (${perk.costPerRank} pt${perk.costPerRank > 1 ? 's' : ''})`}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

// ── 6. PRODUCER MASTERY GRID (LEVELS 1..100 PER PRODUCER) ────────────────────

export const ProducerMasteryGridSection: React.FC<{
  producerMastery: ProducerMasteryInfo[];
}> = ({ producerMastery }) => {
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);
  const [sortBy, setSortBy] = useState<'level' | 'tracks'>('level');
  const [showAll, setShowAll] = useState(false);

  const sorted = useMemo(() => {
    if (sortBy === 'tracks') {
      return [...producerMastery].sort((a, b) => b.ownedTracks - a.ownedTracks || b.producerXp - a.producerXp);
    }
    return producerMastery;
  }, [producerMastery, sortBy]);

  const visible = showAll ? sorted : sorted.slice(0, 12);

  if (producerMastery.length === 0) return null;

  return (
    <section className="vault-glass rounded-2xl border p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Sliders size={14} style={{ color: 'var(--accent)' }} />
            <span>Producer Mastery Progression</span>
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Dedicated Levels 1–100 per Juice WRLD collaborator (Nick Mira, DT, Metro Boomin, Maxlord, etc.). Click any producer to inspect their catalog.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            {producerMastery.length} producers tracked
          </span>
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.05] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setSortBy('level')}
              className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold transition ${
                sortBy === 'level' ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              By Mastery
            </button>
            <button
              type="button"
              onClick={() => setSortBy('tracks')}
              className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold transition ${
                sortBy === 'tracks' ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              Most Tracks
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {visible.map((item) => (
          <button
            key={item.producerKey}
            type="button"
            onClick={() =>
              openTrackerWithFilter({
                kind: 'producer',
                label: `Producer: ${item.producerName}`,
                value: item.producerName,
                sortMode: 'oldest-recorded',
              })
            }
            className="group text-left rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.07] p-3.5 space-y-2.5 transition cursor-pointer"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate flex items-center gap-1 group-hover:text-[var(--accent)] transition">
                  <span className="truncate">{item.producerName}</span>
                  <ArrowUpRight size={11} className="opacity-0 group-hover:opacity-100 shrink-0" />
                </div>
                <div className="text-[10px] font-mono mt-0.5 truncate" style={{ color: item.emblemColor }}>
                  {item.emblemTitle} · {item.totalPlays.toLocaleString()} plays
                </div>
              </div>
              <div className="text-right font-mono shrink-0">
                <div className="text-sm font-black tabular-nums leading-none" style={{ color: item.accent }}>
                  LV {item.level}
                </div>
                <div className="text-[9.5px] text-[var(--text-muted)] tabular-nums mt-0.5">
                  {item.producerXp.toLocaleString()} XP
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.max(item.producerXp > 0 ? 4 : 0, item.progressPct)}%`,
                    background: item.accent,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                <span>
                  {item.uniquePlayedTracks}/{item.ownedTracks} explored ({item.coveragePct}%)
                </span>
                <span>
                  {item.listeningSeconds > 0 ? formatMinutes(item.listeningSeconds) : '0m'}
                </span>
              </div>
            </div>
          </button>
        ))}
      </div>

      {sorted.length > 12 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.1] text-white/85 border border-white/[0.08] transition"
          >
            {showAll ? 'Show Top 12 Producers' : `Show All ${sorted.length} Producers`}
          </button>
        </div>
      )}
    </section>
  );
};
