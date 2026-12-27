import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  Flame,
  CheckCircle2,
  Play,
  Crown,
  TrendingUp,
  TrendingDown,
  Minus,
  Quote,
  Trash2,
  Search,
  X,
  Plus,
  ArrowUp,
  ArrowDown,
  Clock,
  Calendar,
  Repeat,
  Disc3,
  Zap,
  Compass,
  Award,
  Wand2,
} from 'lucide-react';
import { useXpStore } from '../stores/useXpStore';
import { useUIStore } from '../stores/useUIStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { ERA_STATIONS, getEraAccent } from '../constants/eras';
import { formatDuration, formatMinutes } from '../utils/format';
import { TrackCover } from './TrackCover';
import type {
  AudioTrack,
  SavedLyricQuote,
  VaultQuest,
  XpEventSource,
  XpLedgerEntry,
} from '../types';
import {
  DAILY_QUEST_POOL_SIZE,
  PRESTIGE_ROMAN,
  VAULT_UNLOCKABLE_AURAS,
  VAULT_UNLOCKABLE_FRAMES,
  VAULT_UNLOCKABLE_TITLES,
  WEEKLY_QUEST_POOL_SIZE,
  type PeriodComparisonsResult,
  type PeriodMetricDelta,
  type PersonalRecordsSummary,
  type UnifiedXpSummary,
} from '../utils/xpEngine';

const ERA_BY_CODE = new Map(
  ERA_STATIONS.flatMap((e) => (e.eraCode ? [[e.eraCode, e] as const] : []))
);

function formatSourceLabel(source: XpEventSource): string {
  switch (source) {
    case 'verified-play':
      return 'Play';
    case 'listening':
      return 'Listening';
    case 'vaultle':
      return 'Vaultle';
    case 'arena':
      return 'Vault Arena';
    case 'tournament':
      return 'Tournament';
    case 'tier-list':
      return 'Tier List';
    case 'quest':
      return 'Quest';
    case 'daily-goal':
      return 'Daily Goal';
    case 'quote-card':
      return 'Quote';
    case 'curation':
      return 'Curation';
    case 'booster':
      return '2x Overdrive';
    case 'prestige':
      return 'Prestige';
    default:
      return 'Vault XP';
  }
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// ── 1. UNIFIED XP HUB & ACTIVITY LEDGER ──────────────────────────────────────

export const VaultXpHubSection: React.FC<{
  xpSummary: UnifiedXpSummary;
  xpLedger: XpLedgerEntry[];
}> = ({ xpSummary, xpLedger }) => {
  const collectorHandle = useXpStore((s) => s.collectorHandle);
  const equippedTitleId = useXpStore((s) => s.equippedTitleId);
  const equippedFrameId = useXpStore((s) => s.equippedFrameId);
  const equippedAuraId = useXpStore((s) => s.equippedAuraId);

  const { levelInfo, streakMultiplier, currentStreak, prestigeLevel, prestigeMultiplier, sources } = xpSummary;
  const xpToNext = Math.max(0, levelInfo.nextLevelXp - levelInfo.totalXp);

  const equippedTitle =
    VAULT_UNLOCKABLE_TITLES.find((t) => t.id === equippedTitleId)?.name ?? null;
  const equippedFrame =
    VAULT_UNLOCKABLE_FRAMES.find((f) => f.id === equippedFrameId) ?? VAULT_UNLOCKABLE_FRAMES[0]!;
  const equippedAura =
    VAULT_UNLOCKABLE_AURAS.find((a) => a.id === equippedAuraId) ?? VAULT_UNLOCKABLE_AURAS[0]!;

  const frameBorderColor =
    equippedFrame.id === 'frame-obsidian'
      ? undefined
      : equippedFrame.previewColor.startsWith('#')
        ? `${equippedFrame.previewColor}66`
        : undefined;
  const barStart = equippedAura.id === 'aura-default' ? 'var(--accent)' : equippedAura.previewColor;
  const barEnd =
    equippedAura.id === 'aura-default'
      ? levelInfo.rankAccent
      : equippedAura.secondaryColor ?? levelInfo.rankAccent;

  return (
    <section
      className="vault-glass rounded-2xl border p-5 space-y-5"
      style={frameBorderColor ? { borderColor: frameBorderColor } : undefined}
    >
      {/* Top Level & Rank Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-4 min-w-0">
          <div
            className="w-14 h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 border"
            style={{
              borderColor: frameBorderColor ?? 'rgba(255,255,255,0.15)',
              background: `color-mix(in srgb, ${levelInfo.rankAccent} 18%, rgba(255,255,255,0.03))`,
            }}
          >
            <span className="text-[9px] font-mono uppercase tracking-widest text-white/60">LVL</span>
            <span
              className="text-xl font-black font-mono tabular-nums leading-none"
              style={{ color: levelInfo.rankAccent }}
            >
              {levelInfo.level}
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h2 className="text-lg font-extrabold text-white tracking-tight">
                {collectorHandle}
              </h2>
              <span className="text-xs font-semibold text-white/80">
                · {equippedTitle && equippedTitle !== '999 Initiate' ? equippedTitle : levelInfo.rankTitle}
              </span>
              {prestigeLevel > 0 && (
                <span className="text-[11px] font-mono font-bold text-amber-300 tabular-nums">
                  · Ascension {PRESTIGE_ROMAN[prestigeLevel]}
                </span>
              )}
              <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                · {levelInfo.totalXp.toLocaleString()} Total XP
              </span>
            </div>
            <div className="mt-2 flex items-center gap-3 max-w-xl">
              <div className="flex-1 h-2 rounded-full bg-white/[0.07] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${levelInfo.levelProgressPct}%`,
                    background: `linear-gradient(90deg, ${barStart}, ${barEnd})`,
                  }}
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
                {levelInfo.levelProgressPct}%
              </span>
            </div>
            <div className="text-[11px] font-mono text-[var(--text-muted)] mt-1 tabular-nums">
              {levelInfo.level >= 2500
                ? 'Maximum Vault Level 2,500 Reached'
                : `${levelInfo.xpIntoLevel.toLocaleString()} / ${levelInfo.xpSpanForLevel.toLocaleString()} XP · ${xpToNext.toLocaleString()} XP to Level ${levelInfo.level + 1}`}
              {levelInfo.nextRankTitle && levelInfo.nextRankLevel
                ? ` · Next rank: ${levelInfo.nextRankTitle} (Lv. ${levelInfo.nextRankLevel})`
                : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-5 shrink-0 text-right">
          {prestigeLevel > 0 && (
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                Prestige Mult
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                {prestigeMultiplier.toFixed(2)}x
              </div>
              <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                Ascension {PRESTIGE_ROMAN[prestigeLevel]}
              </div>
            </div>
          )}
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Streak Multiplier
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
              {streakMultiplier.toFixed(2)}x
            </div>
            <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
              {currentStreak}d active · max 1.50x
            </div>
          </div>
        </div>
      </div>

      {/* XP Sources Breakdown + Recent XP Activity Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-white/80 flex items-center gap-1.5">
              <Zap size={13} style={{ color: 'var(--accent)' }} />
              <span>XP Source Breakdown</span>
            </h3>
            <span className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
              {sources.length} active channels
            </span>
          </div>
          <div className="space-y-2.5 pt-1">
            {sources.map((src) => (
              <div key={src.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 truncate">
                    <span className="font-semibold text-white">{src.label}</span>
                    <span className="text-[10.5px] text-[var(--text-muted)] ml-2">{src.detail}</span>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-white/85 shrink-0">
                    {src.xp.toLocaleString()} XP · <span className="text-[var(--text-muted)]">{src.pct}%</span>
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(src.xp > 0 ? 3 : 0, src.pct)}%`,
                      background:
                        src.id === 'streak-bonus'
                          ? '#34d399'
                          : src.id === 'trophies'
                            ? '#f5b942'
                            : src.id === 'prestige-bonus'
                              ? '#f43f5e'
                              : src.id === 'arena'
                                ? '#38bdf8'
                                : 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-2.5 lg:border-l lg:border-[var(--border-subtle)] lg:pl-6">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-white/80 flex items-center gap-1.5">
              <Sparkles size={13} style={{ color: 'var(--accent)' }} />
              <span>Recent XP Ledger</span>
            </h3>
            <span className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
              {xpLedger.length} events
            </span>
          </div>

          {xpLedger.length === 0 ? (
            <div className="py-8 text-xs text-[var(--text-muted)]">
              Verified plays, 999 Vaultle rounds, daily goals, quests, and saved quotes log live XP events here.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {xpLedger.slice(0, 25).map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 py-1.5 border-b border-white/[0.05] last:border-b-0 text-xs"
                >
                  <div className="min-w-0">
                    <div className="text-white font-medium truncate">{entry.label}</div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate font-mono">
                      {formatSourceLabel(entry.source)}
                      {entry.detail ? ` · ${entry.detail}` : ''} · {formatRelativeTime(entry.timestamp)}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-emerald-400 tabular-nums shrink-0 text-[11px]">
                    +{entry.xp} XP
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

// ── 2. DAILY QUESTS & WEEKLY CHALLENGES ──────────────────────────────────────

export const QuestsChallengesSection: React.FC<{
  quests: VaultQuest[];
}> = ({ quests }) => {
  const claimQuest = useXpStore((s) => s.claimQuest);
  const pushToast = useUIStore((s) => s.pushToast);

  const dailyQuests = quests.filter((q) => q.cadence === 'daily');
  const weeklyQuests = quests.filter((q) => q.cadence === 'weekly');

  const handleClaim = (q: VaultQuest) => {
    const ok = claimQuest(q);
    if (ok) {
      pushToast(`Claimed +${q.xpReward} XP`, q.title, 'success');
    }
  };

  const renderList = (title: string, subtitle: string, list: VaultQuest[]) => (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-white/85">{title}</h3>
        <span className="text-[10.5px] font-mono text-[var(--text-muted)]">{subtitle}</span>
      </div>
      <div className="space-y-2.5">
        {list.map((q) => {
          const pct = q.target > 0 ? Math.min(100, Math.round((q.progress / q.target) * 100)) : 0;
          return (
            <div
              key={q.id}
              className="py-3 px-3.5 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{q.title}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                    {q.description}
                  </div>
                </div>
                {q.claimed ? (
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-mono font-semibold text-emerald-400 shrink-0">
                    <CheckCircle2 size={12} />
                    Claimed
                  </span>
                ) : q.completed ? (
                  <button
                    type="button"
                    onClick={() => handleClaim(q)}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-mono font-bold shrink-0 transition hover:brightness-110"
                    style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                  >
                    Claim +{q.xpReward} XP
                  </button>
                ) : (
                  <span className="text-[10.5px] font-mono font-bold text-amber-300 tabular-nums shrink-0">
                    +{q.xpReward} XP
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <div className="flex-1 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      background: q.completed ? '#34d399' : 'var(--accent)',
                    }}
                  />
                </div>
                <span className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums shrink-0">
                  {q.progressLabel}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <section className="vault-glass rounded-2xl border p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Flame size={14} style={{ color: 'var(--accent)' }} />
            <span>Daily Quests &amp; Weekly Challenges</span>
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Rotating {DAILY_QUEST_POOL_SIZE}-quest Daily &amp; {WEEKLY_QUEST_POOL_SIZE}-challenge Weekly decks with zero back-to-back repeats · Claim completed tasks for Collector XP.
          </p>
        </div>
        <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
          {quests.filter((q) => q.completed && !q.claimed).length} ready to claim
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {renderList('Daily Quests', dailyQuests[0]?.periodKey ?? 'Today', dailyQuests)}
        {renderList('Weekly Challenges', weeklyQuests[0]?.periodKey ?? 'This Week', weeklyQuests)}
      </div>
    </section>
  );
};

// ── 3. PROFILE TOP 5 GRAILS & FAVORITE ERAS SHOWCASE ─────────────────────────

export const TopGrailsShowcaseSection: React.FC<{
  tracks: AudioTrack[];
  trackPlays: Record<string, number>;
  topEras: Array<{ era: string; seconds: number; pct: number }>;
}> = ({ tracks, trackPlays, topEras }) => {
  const topGrailIds = useXpStore((s) => s.topGrailIds);
  const setTopGrailIds = useXpStore((s) => s.setTopGrailIds);
  const toggleGrailTrack = useXpStore((s) => s.toggleGrailTrack);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);
  const pushToast = useUIStore((s) => s.pushToast);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');

  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const pinnedTracks = useMemo(
    () => topGrailIds.map((id) => byId.get(id)).filter((t): t is AudioTrack => Boolean(t)),
    [topGrailIds, byId]
  );

  const pickerResults = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const list = q
      ? tracks.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            (t.eraCode && t.eraCode.toLowerCase().includes(q))
        )
      : [...tracks].sort((a, b) => (trackPlays[b.id] ?? 0) - (trackPlays[a.id] ?? 0));
    return list.slice(0, 60);
  }, [tracks, pickerQuery, trackPlays]);

  const handleAutoFill = () => {
    const sorted = [...tracks]
      .sort((a, b) => {
        const pa = trackPlays[a.id] ?? 0;
        const pb = trackPlays[b.id] ?? 0;
        if (pb !== pa) return pb - pa;
        return (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0);
      })
      .slice(0, 5)
      .map((t) => t.id);
    if (sorted.length === 0) return;
    setTopGrailIds(sorted);
    pushToast('Top 5 Grails Updated', 'Filled from your highest played & favorite tracks.', 'success');
  };

  const moveGrail = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= topGrailIds.length) return;
    const copy = [...topGrailIds];
    const tmp = copy[idx]!;
    copy[idx] = copy[nextIdx]!;
    copy[nextIdx] = tmp;
    setTopGrailIds(copy);
  };

  return (
    <section className="vault-glass rounded-2xl border p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Crown size={14} className="text-amber-400" />
            <span>Top 5 Grails &amp; Favorite Eras Showcase</span>
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Pin up to 5 defining Juice WRLD grails to headline your Vault collector profile.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {pinnedTracks.length > 0 && (
            <button
              type="button"
              onClick={() => void playTrack(pinnedTracks[0]!, pinnedTracks)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition hover:brightness-110"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              <Play size={11} fill="currentColor" />
              <span>Play Grails</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleAutoFill}
            disabled={tracks.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-[11px] font-semibold text-white disabled:opacity-40 transition"
          >
            <Wand2 size={11.5} style={{ color: 'var(--accent)' }} />
            <span>Auto-Fill</span>
          </button>
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-[11px] font-semibold text-white transition"
          >
            <Plus size={12} />
            <span>{pickerOpen ? 'Done' : 'Edit Grails'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Top 5 Grails Column */}
        <div className="lg:col-span-8">
          {pinnedTracks.length === 0 ? (
            <div className="py-8 px-4 text-center rounded-xl bg-white/[0.02] border border-dashed border-white/12 space-y-2">
              <p className="text-xs text-[var(--text-muted)]">
                No Grails pinned yet. Pin 5 tracks to unlock the hidden collector trophy.
              </p>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="text-xs font-semibold hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                Pick Your Top 5 Grails
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              {pinnedTracks.map((t, idx) => (
                <div
                  key={t.id}
                  className="group flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.05] transition"
                >
                  <span className="w-6 text-center font-mono text-xs font-black text-amber-300 tabular-nums">
                    #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => void playTrack(t, pinnedTracks)}
                    className="relative w-10 h-10 rounded-lg overflow-hidden bg-white/[0.07] shrink-0"
                  >
                    <TrackCover track={t} iconSize={16} />
                    <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                      <Play size={12} fill="currentColor" />
                    </span>
                  </button>
                  <div
                    className="min-w-0 flex-1 cursor-pointer"
                    onClick={() => void playTrack(t, pinnedTracks)}
                  >
                    <div className="text-xs font-bold text-white truncate">{t.title}</div>
                    <div className="text-[10.5px] text-[var(--text-muted)] truncate font-mono tabular-nums">
                      {t.artist}
                      {t.eraCode ? ` · ${t.eraCode}` : ''} · {trackPlays[t.id] ?? 0} verified plays
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition shrink-0">
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => moveGrail(idx, -1)}
                        className="p-1 rounded hover:bg-white/10 text-white/60 hover:text-white"
                        aria-label="Move grail up"
                      >
                        <ArrowUp size={12} />
                      </button>
                    )}
                    {idx < pinnedTracks.length - 1 && (
                      <button
                        type="button"
                        onClick={() => moveGrail(idx, 1)}
                        className="p-1 rounded hover:bg-white/10 text-white/60 hover:text-white"
                        aria-label="Move grail down"
                      >
                        <ArrowDown size={12} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleGrailTrack(t.id)}
                      className="p-1 rounded hover:bg-rose-500/20 text-white/50 hover:text-rose-400"
                      aria-label="Unpin grail"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Favorite Eras Column */}
        <div className="lg:col-span-4 lg:border-l lg:border-[var(--border-subtle)] lg:pl-6 space-y-2.5">
          <div className="text-[10.5px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
            Signature Eras
          </div>
          {topEras.filter((e) => e.era !== 'UNTAGGED').length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">
              Listen to era-tagged tracks to highlight your top 3 eras.
            </p>
          ) : (
            <div className="space-y-2.5">
              {topEras
                .filter((e) => e.era !== 'UNTAGGED')
                .slice(0, 3)
                .map((item, idx) => {
                  const eraInfo = ERA_BY_CODE.get(item.era);
                  const color = getEraAccent(item.era);
                  return (
                    <button
                      key={item.era}
                      type="button"
                      onClick={() =>
                        openTrackerWithFilter({
                          kind: 'era',
                          label: `Era: ${eraInfo?.name ?? item.era}`,
                          value: item.era,
                          sortMode: 'oldest-recorded',
                        })
                      }
                      className="w-full text-left py-2 px-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] transition space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">
                          <span className="font-mono text-white/40 mr-1.5">#{idx + 1}</span>
                          {eraInfo?.name ?? item.era}
                        </span>
                        <span className="text-[11px] font-mono font-bold tabular-nums shrink-0" style={{ color }}>
                          {item.pct}%
                        </span>
                      </div>
                      <div className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
                        {formatMinutes(item.seconds)} listened
                      </div>
                    </button>
                  );
                })}
            </div>
          )}
        </div>
      </div>

      {/* Inline Grails Picker Drawer */}
      {pickerOpen && (
        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Search local Vault tracks to pin (max 5)..."
                className="vault-input w-full pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[var(--text-muted)]"
              />
            </div>
            <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
              {topGrailIds.length} / 5 pinned
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
            {pickerResults.map((t) => {
              const pinned = topGrailIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    const res = toggleGrailTrack(t.id);
                    if (res === 'full') {
                      pushToast('Top 5 Grails Full', 'Unpin a track first to swap in a new grail.', 'warning');
                    }
                  }}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition border ${
                    pinned
                      ? 'bg-amber-500/15 border-amber-400/35 text-white'
                      : 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.07] text-white/85'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{t.title}</div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate font-mono">
                      {t.eraCode || t.artist} · {trackPlays[t.id] ?? 0} plays
                    </div>
                  </div>
                  <span className="text-[10.5px] font-mono font-bold shrink-0">
                    {pinned ? 'Pinned' : '+ Pin'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

// ── 4. PERIOD COMPARISONS & HALL OF PERSONAL RECORDS ─────────────────────────

const DeltaBadge: React.FC<{ delta: PeriodMetricDelta }> = ({ delta }) => {
  const color =
    delta.direction === 'up'
      ? 'text-emerald-400'
      : delta.direction === 'down'
        ? 'text-rose-400'
        : 'text-[var(--text-muted)]';
  const Icon =
    delta.direction === 'up' ? TrendingUp : delta.direction === 'down' ? TrendingDown : Minus;
  const pctText =
    delta.deltaPct === null
      ? '—'
      : `${delta.deltaPct > 0 ? '+' : ''}${delta.deltaPct}%`;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-mono font-bold tabular-nums ${color}`}>
      <Icon size={12} />
      {pctText}
    </span>
  );
};

export const PeriodComparisonsAndRecordsSection: React.FC<{
  comparisons: PeriodComparisonsResult;
  records: PersonalRecordsSummary;
  tracks: AudioTrack[];
}> = ({ comparisons, records, tracks }) => {
  const [windowMode, setWindowMode] = useState<'week' | 'month'>('week');
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);

  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const activeComp = windowMode === 'week' ? comparisons.week : comparisons.month;

  const handleReplaySession = () => {
    const sess = records.longestSession;
    if (!sess) return;
    const list = sess.trackIds
      .map((id) => byId.get(id))
      .filter((t): t is AudioTrack => Boolean(t));
    if (list.length > 0) {
      void playTrack(list[0]!, list);
    }
  };

  return (
    <div className="space-y-6">
      {/* Period-over-Period Comparison */}
      <section className="vault-glass rounded-2xl border p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
              <TrendingUp size={14} style={{ color: 'var(--accent)' }} />
              <span>Period-over-Period Comparison</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              {activeComp.currentLabel} compared directly against {activeComp.previousLabel}.
            </p>
          </div>
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.05] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setWindowMode('week')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                windowMode === 'week' ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              This Week vs Last
            </button>
            <button
              type="button"
              onClick={() => setWindowMode('month')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                windowMode === 'month' ? 'bg-white text-black' : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              This Month vs Last
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Listening Time
              </span>
              <DeltaBadge delta={activeComp.seconds} />
            </div>
            <div className="text-xl font-bold font-mono text-white tabular-nums">
              {formatMinutes(activeComp.seconds.current)}
            </div>
            <div className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
              Prev: {formatMinutes(activeComp.seconds.previous)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Verified Plays
              </span>
              <DeltaBadge delta={activeComp.plays} />
            </div>
            <div className="text-xl font-bold font-mono text-white tabular-nums">
              {activeComp.plays.current.toLocaleString()}
            </div>
            <div className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
              Prev: {activeComp.plays.previous.toLocaleString()}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Unique Tracks
              </span>
              <DeltaBadge delta={activeComp.uniqueTracks} />
            </div>
            <div className="text-xl font-bold font-mono text-white tabular-nums">
              {activeComp.uniqueTracks.current.toLocaleString()}
            </div>
            <div className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
              Prev: {activeComp.uniqueTracks.previous.toLocaleString()}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Daily Average
              </span>
              <DeltaBadge delta={activeComp.avgDailyMinutes} />
            </div>
            <div className="text-xl font-bold font-mono text-white tabular-nums">
              {activeComp.avgDailyMinutes.current}m / day
            </div>
            <div className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
              Prev: {activeComp.avgDailyMinutes.previous}m / day
            </div>
          </div>
        </div>
      </section>

      {/* Hall of Personal Records */}
      <section className="vault-glass rounded-2xl border p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
              <Award size={14} className="text-amber-400" />
              <span>Hall of Personal Records</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Your all-time peak sessions, single-day marathons, and era devotion records.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {/* Longest Session */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
              <span>Longest Session</span>
              <Clock size={13} style={{ color: 'var(--accent)' }} />
            </div>
            {records.longestSession ? (
              <>
                <div className="text-lg font-bold font-mono text-white tabular-nums">
                  {formatMinutes(records.longestSession.durationSec)}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                    {records.longestSession.plays} plays
                    {records.longestSession.topEra ? ` · ${records.longestSession.topEra}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleReplaySession}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline shrink-0"
                    style={{ color: 'var(--accent)' }}
                  >
                    <Play size={10} fill="currentColor" />
                    Replay
                  </button>
                </div>
              </>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">No continuous session recorded yet.</div>
            )}
          </div>

          {/* Biggest Listening Day */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
              <span>Biggest Listening Day</span>
              <Calendar size={13} style={{ color: 'var(--accent)' }} />
            </div>
            {records.biggestDay ? (
              <>
                <div className="text-lg font-bold font-mono text-white tabular-nums">
                  {formatMinutes(records.biggestDay.seconds)}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums truncate">
                  {records.biggestDay.label} · {records.biggestDay.plays} verified plays
                </div>
              </>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">No daily activity logged yet.</div>
            )}
          </div>

          {/* Top Track in Single Day */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
              <span>Most Played in 1 Day</span>
              <Repeat size={13} style={{ color: 'var(--accent)' }} />
            </div>
            {records.topTrackInSingleDay ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const t = byId.get(records.topTrackInSingleDay!.trackId);
                    if (t) void playTrack(t, tracks);
                  }}
                  className="text-left text-base font-bold text-white hover:text-[var(--accent)] truncate transition"
                >
                  {records.topTrackInSingleDay.title}
                </button>
                <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums truncate">
                  {records.topTrackInSingleDay.plays} plays · {records.topTrackInSingleDay.label}
                </div>
              </>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">Play tracks to set a single-day repeat record.</div>
            )}
          </div>

          {/* Era Loyalty Leader */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
              <span>Era Loyalty Leader</span>
              <Compass size={13} style={{ color: 'var(--accent)' }} />
            </div>
            {records.eraLoyalty ? (
              <>
                <div className="text-base font-bold text-white truncate">
                  {ERA_BY_CODE.get(records.eraLoyalty.eraCode)?.name ?? records.eraLoyalty.eraCode}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                  <span style={{ color: getEraAccent(records.eraLoyalty.eraCode) }} className="font-bold">
                    {records.eraLoyalty.sharePct}% loyalty
                  </span>{' '}
                  · {records.eraLoyalty.hours} hrs total
                </div>
              </>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">Tag tracks with eras to compute era loyalty.</div>
            )}
          </div>

          {/* Peak Listening Hour */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
              <span>Peak Listening Hour</span>
              <Clock size={13} style={{ color: 'var(--accent)' }} />
            </div>
            {records.peakHour ? (
              <>
                <div className="text-lg font-bold font-mono text-white tabular-nums">
                  {records.peakHour.label}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                  {records.peakHour.plays} verified plays in this hour
                </div>
              </>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">Complete verified plays to map peak hour.</div>
            )}
          </div>

          {/* Top Producer Record */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
              <span>All-Time Producer #1</span>
              <Disc3 size={13} style={{ color: 'var(--accent)' }} />
            </div>
            {records.topProducer ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    openTrackerWithFilter({
                      kind: 'producer',
                      label: `Producer: ${records.topProducer!.name}`,
                      value: records.topProducer!.name,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="text-left text-base font-bold text-white hover:text-[var(--accent)] truncate transition"
                >
                  {records.topProducer.name}
                </button>
                <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                  {records.topProducer.plays} verified plays · Click to browse Tracker
                </div>
              </>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">Auto-tag tracks to track top producers.</div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};

// ── 5. SAVED LYRIC QUOTE CARDS GALLERY ───────────────────────────────────────

export const SavedLyricQuotesSection: React.FC<{
  quotes: SavedLyricQuote[];
  tracks: AudioTrack[];
}> = ({ quotes, tracks }) => {
  const deleteLyricQuote = useXpStore((s) => s.deleteLyricQuote);
  const setLyricCardModalOpen = useUIStore((s) => s.setLyricCardModalOpen);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const seek = usePlayerStore((s) => s.seek);

  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const handleJumpToQuote = async (q: SavedLyricQuote) => {
    const t = byId.get(q.trackId);
    if (!t) return;
    await playTrack(t, tracks);
    if (typeof q.timestampMs === 'number' && q.timestampMs > 0) {
      window.setTimeout(() => {
        seek(q.timestampMs! / 1000);
      }, 220);
    }
  };

  return (
    <section className="vault-glass rounded-2xl border p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white flex items-center gap-2">
            <Quote size={14} style={{ color: 'var(--accent)' }} />
            <span>Saved Lyric Quotes ({quotes.length})</span>
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Archive your favorite karaoke verses with exact verse timestamps (+10 XP each).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setLyricCardModalOpen(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-[var(--border-subtle)] text-xs font-semibold text-white transition"
        >
          <Sparkles size={12.5} style={{ color: 'var(--accent)' }} />
          <span>Open Quote Card Studio</span>
        </button>
      </div>

      {quotes.length === 0 ? (
        <div className="py-8 text-center text-xs text-[var(--text-muted)]">
          No saved quotes yet. Open the Lyric Quote Card Studio from any track and click{' '}
          <span className="text-white font-semibold">Save Quote (+10 XP)</span>.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {quotes.map((q) => {
            const hasTrack = byId.has(q.trackId);
            return (
              <div
                key={q.id}
                className="group p-4 rounded-xl bg-white/[0.03] border border-white/[0.08] flex flex-col justify-between gap-3"
                style={{
                  borderLeftWidth: 3,
                  borderLeftColor: q.accentColor || 'var(--accent)',
                }}
              >
                <div className="space-y-1">
                  {q.lines.slice(0, 4).map((line, i) => (
                    <p key={i} className="text-xs font-semibold text-white leading-snug">
                      “{line}”
                    </p>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-white truncate">{q.title}</div>
                    <div className="text-[10px] font-mono text-[var(--text-muted)] truncate tabular-nums">
                      {q.artist}
                      {q.eraCode ? ` · ${q.eraCode}` : ''}
                      {typeof q.timestampMs === 'number'
                        ? ` · ${formatDuration(q.timestampMs / 1000)}`
                        : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {hasTrack && (
                      <button
                        type="button"
                        onClick={() => void handleJumpToQuote(q)}
                        className="p-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.15] text-white transition"
                        title="Play track at verse"
                        aria-label={`Play ${q.title}`}
                      >
                        <Play size={11} fill="currentColor" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteLyricQuote(q.id)}
                      className="p-1.5 rounded-lg hover:bg-rose-500/20 text-white/45 hover:text-rose-400 transition"
                      title="Delete quote"
                      aria-label="Delete quote"
                    >
                      <Trash2 size={11.5} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
