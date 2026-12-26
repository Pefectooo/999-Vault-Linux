import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crown,
  Download,
  ListOrdered,
  Pause,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Swords,
  Trash2,
  Trophy,
  Undo2,
  X,
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useXpStore } from '../stores/useXpStore';
import { useUIStore } from '../stores/useUIStore';
import { ERA_STATIONS, getEraAccent } from '../constants/eras';
import { vaultApi } from '../utils/vaultBridge';
import {
  createTournamentBracket,
  DEFAULT_TIER_LABELS,
  pickBracketWinner,
  TIER_COLORS,
  TIER_ORDER,
  undoLastBracketPick,
  type GrailTournamentState,
} from '../utils/grailBracketEngine';
import { TrackCover } from './TrackCover';
import type { AudioTrack, SavedTierList, TierRankId } from '../types';

function emptyTierMap(): Record<TierRankId, string[]> {
  return { 'S+': [], S: [], A: [], B: [], C: [], D: [] };
}

export const GrailArenaView: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const playlists = usePlaylistStore((s) => s.playlists);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const pauseMainPlayer = usePlayerStore((s) => s.pause);
  const isMainPlaying = usePlayerStore((s) => s.isPlaying);
  const pushToast = useUIStore((s) => s.pushToast);

  const topGrailIds = useXpStore((s) => s.topGrailIds);
  const toggleGrailTrack = useXpStore((s) => s.toggleGrailTrack);
  const savedTournaments = useXpStore((s) => s.savedTournaments);
  const saveTournamentResult = useXpStore((s) => s.saveTournamentResult);
  const savedTierLists = useXpStore((s) => s.savedTierLists);
  const saveTierList = useXpStore((s) => s.saveTierList);
  const deleteTierList = useXpStore((s) => s.deleteTierList);

  const [tab, setTab] = useState<'tournament' | 'tierlist'>('tournament');

  // ── 1v1 TOURNAMENT STATE ─────────────────────────────────────────────────
  const [bracketSize, setBracketSize] = useState<8 | 16 | 32>(16);
  const [poolFilter, setPoolFilter] = useState<string>('all');
  const [tournament, setTournament] = useState<GrailTournamentState | null>(null);
  const [previewTrackId, setPreviewTrackId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const savedChampionRef = useRef<string | null>(null);

  const stopPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.src = '';
    }
    setPreviewTrackId(null);
  };

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current.src = '';
      }
    };
  }, []);

  const togglePreviewTrack = (track: AudioTrack) => {
    if (previewTrackId === track.id) {
      stopPreview();
      return;
    }
    if (isMainPlaying) pauseMainPlayer();
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.onended = () => setPreviewTrackId(null);
    }
    const audio = previewAudioRef.current;
    audio.pause();
    audio.src = vaultApi.toAudioUrl(track.filePath);
    audio.currentTime = Math.min(30, Math.max(0, (track.duration || 0) * 0.25));
    audio.volume = 0.85;
    setPreviewTrackId(track.id);
    void audio.play().catch(() => {
      setPreviewTrackId(null);
    });
  };

  const trackById = useMemo(() => {
    const map = new Map<string, AudioTrack>();
    for (const t of tracks) map.set(t.id, t);
    return map;
  }, [tracks]);

  const { poolTracks, poolLabel } = useMemo(() => {
    if (poolFilter === 'all') return { poolTracks: tracks, poolLabel: 'All Local Library' };
    if (poolFilter === 'favorites') {
      return {
        poolTracks: tracks.filter((t) => t.isFavorite),
        poolLabel: 'Favorites',
      };
    }
    if (poolFilter === 'unreleased') {
      return {
        poolTracks: tracks.filter(
          (t) => t.status === 'leaked' || t.status === 'unsurfaced' || t.status === 'session'
        ),
        poolLabel: 'Unreleased & Leaks',
      };
    }
    if (poolFilter.startsWith('era:')) {
      const code = poolFilter.slice(4);
      const era = ERA_STATIONS.find((e) => e.eraCode === code);
      return {
        poolTracks: tracks.filter((t) => t.eraCode === code),
        poolLabel: era ? `${era.shortName} Era` : code,
      };
    }
    if (poolFilter.startsWith('pl:')) {
      const plId = poolFilter.slice(3);
      const pl = playlists.find((p) => p.id === plId);
      const list = (pl?.trackIds ?? [])
        .map((id) => trackById.get(id))
        .filter((t): t is AudioTrack => Boolean(t));
      return { poolTracks: list, poolLabel: pl?.name ?? 'Playlist' };
    }
    return { poolTracks: tracks, poolLabel: 'All Local Library' };
  }, [poolFilter, tracks, playlists, trackById]);

  const handleStartBracket = () => {
    stopPreview();
    savedChampionRef.current = null;
    const created = createTournamentBracket(poolTracks, bracketSize, poolLabel);
    if (!created) {
      pushToast(
        'Not enough tracks in pool',
        `Select a smaller bracket size or a pool with at least ${bracketSize} tracks.`,
        'warning'
      );
      return;
    }
    setTournament(created);
  };

  const handlePickSide = (side: 'A' | 'B') => {
    if (!tournament) return;
    stopPreview();
    const next = pickBracketWinner(tournament, side);
    setTournament(next);

    if (next.champion && next.runnerUp && savedChampionRef.current !== next.champion.id) {
      savedChampionRef.current = next.champion.id;
      saveTournamentResult({
        bracketSize: next.bracketSize,
        poolLabel: next.poolLabel,
        championTrackId: next.champion.id,
        championTitle: next.champion.title,
        championArtist: next.champion.artist,
        championEraCode: next.champion.eraCode,
        runnerUpTitle: next.runnerUp.title,
      });
    }
  };

  const currentRound = tournament ? tournament.rounds[tournament.currentRoundIndex] ?? null : null;
  const currentMatch = currentRound ? currentRound.matchups[tournament?.currentMatchupIndex ?? 0] ?? null : null;

  const totalMatchesInBracket = tournament ? tournament.bracketSize - 1 : 0;
  const completedMatches = tournament
    ? tournament.rounds.reduce(
        (sum, r) => sum + r.matchups.filter((m) => Boolean(m.winnerId)).length,
        0
      )
    : 0;

  // ── TIER LIST MAKER STATE ────────────────────────────────────────────────
  const [editingTierListId, setEditingTierListId] = useState<string | undefined>(undefined);
  const [tierListName, setTierListName] = useState('My 999 Vault Tier List');
  const [tierLabels, setTierLabels] = useState<Record<TierRankId, string>>({
    ...DEFAULT_TIER_LABELS,
  });
  const [tiers, setTiers] = useState<Record<TierRankId, string[]>>(emptyTierMap);
  const [tierSearch, setTierSearch] = useState('');
  const [tierEraFilter, setTierEraFilter] = useState<string>('ALL');
  const [draggingTrackId, setDraggingTrackId] = useState<string | null>(null);
  const [dragOverTier, setDragOverTier] = useState<TierRankId | null>(null);

  const rankedTrackIds = useMemo(() => {
    const set = new Set<string>();
    for (const rank of TIER_ORDER) {
      for (const id of tiers[rank]) set.add(id);
    }
    return set;
  }, [tiers]);

  const unrankedPool = useMemo(() => {
    const q = tierSearch.trim().toLowerCase();
    return tracks
      .filter((t) => {
        if (rankedTrackIds.has(t.id)) return false;
        if (tierEraFilter !== 'ALL' && t.eraCode !== tierEraFilter) return false;
        if (q && !`${t.title} ${t.artist} ${t.eraCode ?? ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, 60);
  }, [tracks, rankedTrackIds, tierSearch, tierEraFilter]);

  const assignTrackToTier = (trackId: string, targetTier: TierRankId) => {
    setTiers((prev) => {
      const next = emptyTierMap();
      for (const rank of TIER_ORDER) {
        next[rank] = prev[rank].filter((id) => id !== trackId);
      }
      next[targetTier] = [...next[targetTier], trackId];
      return next;
    });
  };

  const removeTrackFromTiers = (trackId: string) => {
    setTiers((prev) => {
      const next = emptyTierMap();
      for (const rank of TIER_ORDER) {
        next[rank] = prev[rank].filter((id) => id !== trackId);
      }
      return next;
    });
  };

  const handleSaveTierList = () => {
    if (rankedTrackIds.size === 0) {
      pushToast('Tier list is empty', 'Place at least one track into a tier first.', 'warning');
      return;
    }
    const saved = saveTierList({
      id: editingTierListId,
      name: tierListName,
      tierLabels,
      tiers,
    });
    setEditingTierListId(saved.id);
    pushToast('Tier List Saved', `${saved.name} (${rankedTrackIds.size} tracks ranked)`, 'success');
  };

  const handleLoadTierList = (item: SavedTierList) => {
    setEditingTierListId(item.id);
    setTierListName(item.name);
    setTierLabels({ ...DEFAULT_TIER_LABELS, ...item.tierLabels });
    setTiers({
      'S+': [...(item.tiers['S+'] ?? [])],
      S: [...(item.tiers.S ?? [])],
      A: [...(item.tiers.A ?? [])],
      B: [...(item.tiers.B ?? [])],
      C: [...(item.tiers.C ?? [])],
      D: [...(item.tiers.D ?? [])],
    });
  };

  const handleExportTierListPng = () => {
    const canvas = document.createElement('canvas');
    const width = 1400;
    const rowHeight = 112;
    const headerHeight = 110;
    const padding = 36;
    const height = headerHeight + TIER_ORDER.length * rowHeight + padding;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Obsidian canvas background
    ctx.fillStyle = '#090a10';
    ctx.fillRect(0, 0, width, height);

    // Header
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 32px system-ui, -apple-system, sans-serif';
    ctx.fillText(tierListName || '999 Vault Tier List', padding, 58);

    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '500 15px monospace';
    ctx.fillText(
      `999 VAULT TIER LIST · ${rankedTrackIds.size} TRACKS RANKED · ${new Date().toLocaleDateString('en-US')}`,
      padding,
      86
    );

    TIER_ORDER.forEach((rank, idx) => {
      const y = headerHeight + idx * rowHeight;
      const color = TIER_COLORS[rank];

      // Row container
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      ctx.fillRect(padding, y, width - padding * 2, rowHeight - 10);
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 1;
      ctx.strokeRect(padding, y, width - padding * 2, rowHeight - 10);

      // Tier label block
      ctx.fillStyle = color.bg;
      ctx.fillRect(padding, y, 138, rowHeight - 10);
      ctx.fillStyle = color.text;
      ctx.font = '700 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(tierLabels[rank] || rank, padding + 18, y + 60);

      // Track tiles inside row
      const ids = tiers[rank];
      let xCursor = padding + 154;
      for (const id of ids) {
        const tr = trackById.get(id);
        if (!tr) continue;
        const label = tr.title.length > 22 ? `${tr.title.slice(0, 21)}…` : tr.title;
        ctx.font = '600 14px system-ui, -apple-system, sans-serif';
        const tileW = Math.min(220, Math.max(115, ctx.measureText(label).width + 28));
        if (xCursor + tileW > width - padding - 12) break;

        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(xCursor, y + 18, tileW, rowHeight - 46);
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.strokeRect(xCursor, y + 18, tileW, rowHeight - 46);

        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, xCursor + 12, y + 48);
        if (tr.eraCode) {
          ctx.fillStyle = getEraAccent(tr.eraCode);
          ctx.font = '600 11px monospace';
          ctx.fillText(tr.eraCode, xCursor + 12, y + 68);
        }
        xCursor += tileW + 10;
      }
    });

    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(tierListName || '999-tier-list').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
    pushToast('PNG Exported', 'Tier List image downloaded.', 'success');
  };

  return (
    <div className="h-full overflow-y-auto px-5 md:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6 pb-12">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Swords size={24} style={{ color: 'var(--accent)' }} />
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
                Grail Brackets &amp; Tier Lists
              </h1>
            </div>
            <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1">
              Crown your ultimate 999 grail in 1v1 elimination tournaments or rank tracks across custom S+ to D tier boards.
            </p>
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.05] border border-white/[0.09]">
            <button
              type="button"
              onClick={() => {
                stopPreview();
                setTab('tournament');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                tab === 'tournament'
                  ? 'bg-white/[0.14] text-white shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <Trophy size={13} />
              <span>1v1 Grail Tournament</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopPreview();
                setTab('tierlist');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                tab === 'tierlist'
                  ? 'bg-white/[0.14] text-white shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <ListOrdered size={13} />
              <span>Tier List Maker</span>
            </button>
          </div>
        </div>

        {/* ── TAB 1: 1v1 GRAIL TOURNAMENT ────────────────────────────────── */}
        {tab === 'tournament' && (
          <div className="space-y-6">
            {!tournament && (
              <div className="vault-glass rounded-2xl border border-white/[0.08] p-6 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2.5">
                    <label className="block text-xs font-semibold text-white">
                      1. Select Track Pool
                    </label>
                    <select
                      value={poolFilter}
                      onChange={(e) => setPoolFilter(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/[0.12] text-sm text-white outline-none focus:border-[var(--accent)]"
                    >
                      <option value="all" className="bg-[#111218]">
                        All Local Library ({tracks.length})
                      </option>
                      <option value="favorites" className="bg-[#111218]">
                        Favorites ({tracks.filter((t) => t.isFavorite).length})
                      </option>
                      <option value="unreleased" className="bg-[#111218]">
                        Unreleased &amp; Leaks (
                        {
                          tracks.filter(
                            (t) =>
                              t.status === 'leaked' ||
                              t.status === 'unsurfaced' ||
                              t.status === 'session'
                          ).length
                        }
                        )
                      </option>
                      <optgroup label="By Juice WRLD Era" className="bg-[#111218]">
                        {ERA_STATIONS.filter((e) => e.eraCode).map((era) => {
                          const cnt = tracks.filter((t) => t.eraCode === era.eraCode).length;
                          return (
                            <option
                              key={era.eraCode}
                              value={`era:${era.eraCode}`}
                              className="bg-[#111218]"
                            >
                              {era.name} ({cnt})
                            </option>
                          );
                        })}
                      </optgroup>
                      {playlists.length > 0 && (
                        <optgroup label="By Playlist" className="bg-[#111218]">
                          {playlists.map((pl) => (
                            <option key={pl.id} value={`pl:${pl.id}`} className="bg-[#111218]">
                              {pl.name} ({pl.trackIds.length})
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <div className="text-xs text-[var(--text-muted)]">
                      Eligible tracks in pool:{' '}
                      <span className="font-mono tabular-nums font-semibold text-white">
                        {poolTracks.length}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-white">2. Bracket Size</div>
                    <div className="grid grid-cols-3 gap-2.5">
                      {([8, 16, 32] as const).map((sz) => {
                        const active = bracketSize === sz;
                        const enough = poolTracks.length >= sz;
                        return (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setBracketSize(sz)}
                            className={`py-3 rounded-xl border text-center transition ${
                              active
                                ? 'bg-white/[0.14] border-white/30 text-white'
                                : 'bg-white/[0.04] border-white/[0.08] text-[var(--text-secondary)] hover:text-white'
                            } ${!enough ? 'opacity-45' : ''}`}
                          >
                            <div className="text-lg font-bold font-mono tabular-nums">{sz}</div>
                            <div className="text-[10.5px] text-[var(--text-muted)]">
                              {sz - 1} matchups
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.07]">
                  <div className="text-xs text-[var(--text-secondary)]">
                    Crowning a bracket champion awards{' '}
                    <span className="font-mono font-semibold text-emerald-300">+120 XP</span> and
                    lets you pin the winner straight to Top 5 Grails.
                  </div>
                  <button
                    type="button"
                    disabled={poolTracks.length < bracketSize}
                    onClick={handleStartBracket}
                    className="px-6 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition hover:brightness-110 disabled:opacity-45 whitespace-nowrap"
                    style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                  >
                    <Swords size={15} />
                    <span>Launch {bracketSize}-Track Bracket</span>
                  </button>
                </div>
              </div>
            )}

            {/* Active Matchup Stage */}
            {tournament && !tournament.champion && currentRound && currentMatch && (
              <div className="space-y-5">
                <div className="vault-glass rounded-xl border border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-white">{currentRound.label}</span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                      Match {tournament.currentMatchupIndex + 1} / {currentRound.matchups.length}
                    </span>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <span className="font-mono tabular-nums text-[var(--text-muted)]">
                      Overall {completedMatches + 1} / {totalMatchesInBracket}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={tournament.historyStack.length === 0}
                      onClick={() => {
                        stopPreview();
                        setTournament((prev) => (prev ? undoLastBracketPick(prev) : prev));
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-white text-xs font-medium flex items-center gap-1.5 transition"
                    >
                      <Undo2 size={13} />
                      <span>Undo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopPreview();
                        setTournament(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-white/80 hover:text-rose-200 text-xs font-medium transition"
                    >
                      Exit Bracket
                    </button>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.round((completedMatches / Math.max(1, totalMatchesInBracket)) * 100)}%`,
                      background: 'var(--accent)',
                    }}
                  />
                </div>

                {/* Head-to-Head Contender Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
                  {(['A', 'B'] as const).map((side) => {
                    const track = side === 'A' ? currentMatch.trackA : currentMatch.trackB;
                    const isPreviewing = previewTrackId === track.id;
                    return (
                      <div
                        key={track.id}
                        className="vault-glass rounded-2xl border border-white/[0.1] p-5 flex flex-col justify-between gap-5 hover:border-white/25 transition"
                      >
                        <div className="flex items-start gap-4">
                          <div className="w-24 h-24 rounded-xl overflow-hidden shrink-0 border border-white/[0.1]">
                            <TrackCover track={track} iconSize={28} />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="text-[11px] font-mono text-[var(--text-muted)]">
                              Contender {side}
                              {track.eraCode ? ` · ${track.eraCode}` : ''}
                            </div>
                            <h3 className="text-lg font-bold text-white leading-snug break-words">
                              {track.title}
                            </h3>
                            <div className="text-xs text-[var(--text-secondary)] truncate">
                              {track.artist}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums pt-1">
                              {track.bpm ? `${Math.round(track.bpm)} BPM` : 'BPM —'}
                              {track.musicalKey ? ` · ${track.musicalKey}` : ''}
                              {track.status ? ` · ${track.status.toUpperCase()}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 pt-3 border-t border-white/[0.08]">
                          <button
                            type="button"
                            onClick={() => togglePreviewTrack(track)}
                            className="px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition"
                          >
                            {isPreviewing ? <Pause size={13} /> : <Play size={13} />}
                            <span>{isPreviewing ? 'Stop Preview' : 'Preview Audio'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePickSide(side)}
                            className="flex-1 py-2 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition hover:brightness-110 whitespace-nowrap"
                            style={{
                              background: 'var(--accent-btn-bg)',
                              color: 'var(--accent-btn-color)',
                            }}
                          >
                            <Crown size={14} />
                            <span>Advance {side}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Champion Podium */}
            {tournament && tournament.champion && (
              <div className="vault-glass rounded-2xl border border-amber-400/35 p-6 md:p-8 text-center space-y-6">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <Crown size={16} />
                  <span>
                    {tournament.bracketSize}-Track Bracket Champion · {tournament.poolLabel}
                  </span>
                </div>

                <div className="flex flex-col items-center gap-4">
                  <div className="w-32 h-32 rounded-2xl overflow-hidden border-2 border-amber-400/50 shadow-2xl">
                    <TrackCover track={tournament.champion} iconSize={34} />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-2xl font-bold text-white">{tournament.champion.title}</h2>
                    <div className="text-sm text-[var(--text-secondary)]">
                      {tournament.champion.artist}
                      {tournament.champion.eraCode ? ` · ${tournament.champion.eraCode}` : ''}
                    </div>
                    {tournament.runnerUp && (
                      <div className="text-xs text-[var(--text-muted)] pt-1">
                        Defeated <span className="text-white/80">{tournament.runnerUp.title}</span>{' '}
                        in the Grand Final
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => void playTrack(tournament.champion!)}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition hover:brightness-110"
                    style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                  >
                    <Play size={14} fill="currentColor" />
                    <span>Play Champion</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = toggleGrailTrack(tournament.champion!.id);
                      if (res === 'added') {
                        pushToast('Pinned to Top 5 Grails', tournament.champion!.title, 'success');
                      } else if (res === 'removed') {
                        pushToast('Removed from Grails', tournament.champion!.title, 'info');
                      } else {
                        pushToast('Top 5 Grails Full', 'Remove one grail in Stats to pin a new one.', 'warning');
                      }
                    }}
                    className="px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white flex items-center gap-1.5 transition"
                  >
                    <Pin size={13} />
                    <span>
                      {topGrailIds.includes(tournament.champion.id)
                        ? 'Pinned in Top 5 Grails'
                        : 'Pin to Top 5 Grails'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTournament(null)}
                    className="px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-white/85 flex items-center gap-1.5 transition"
                  >
                    <RefreshCw size={13} />
                    <span>New Tournament</span>
                  </button>
                </div>
              </div>
            )}

            {/* Past Champions History */}
            {savedTournaments.length > 0 && (
              <div className="vault-glass rounded-2xl border border-white/[0.08] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">Past Bracket Champions</h3>
                  <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                    {savedTournaments.length} completed
                  </span>
                </div>
                <div className="divide-y divide-white/[0.06]">
                  {savedTournaments.slice(0, 8).map((rec) => {
                    const local = trackById.get(rec.championTrackId);
                    return (
                      <div
                        key={rec.id}
                        className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">
                            {rec.championTitle}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {rec.bracketSize}-track · {rec.poolLabel} · Defeated {rec.runnerUpTitle}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-mono text-[var(--text-muted)]">
                            {new Date(rec.completedAt).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                          {local && (
                            <button
                              type="button"
                              onClick={() => void playTrack(local)}
                              className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-white transition"
                              aria-label={`Play ${local.title}`}
                            >
                              <Play size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── TAB 2: TIER LIST MAKER ─────────────────────────────────────── */}
        {tab === 'tierlist' && (
          <div className="space-y-6">
            {/* Toolbar */}
            <div className="vault-glass rounded-2xl border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-1 min-w-[220px]">
                <input
                  type="text"
                  value={tierListName}
                  onChange={(e) => setTierListName(e.target.value)}
                  placeholder="Tier List Name..."
                  className="flex-1 max-w-sm px-3.5 py-2 rounded-xl bg-white/[0.06] border border-white/[0.12] text-sm font-semibold text-white outline-none focus:border-[var(--accent)]"
                />
                <span className="text-xs font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                  {rankedTrackIds.size} ranked
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingTierListId(undefined);
                    setTierListName('New 999 Tier List');
                    setTierLabels({ ...DEFAULT_TIER_LABELS });
                    setTiers(emptyTierMap());
                  }}
                  className="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-white/85 flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <Plus size={13} />
                  <span>New Board</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportTierListPng}
                  disabled={rankedTrackIds.size === 0}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <Download size={13} />
                  <span>Export PNG</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveTierList}
                  className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition hover:brightness-110 whitespace-nowrap"
                  style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                >
                  <Save size={13} />
                  <span>{editingTierListId ? 'Update List' : 'Save (+60 XP)'}</span>
                </button>
              </div>
            </div>

            {/* Tier Rows S+ -> D */}
            <div className="space-y-2.5">
              {TIER_ORDER.map((rank) => {
                const c = TIER_COLORS[rank];
                const ids = tiers[rank];
                const isDropTarget = dragOverTier === rank;
                return (
                  <div
                    key={rank}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverTier(rank);
                    }}
                    onDragLeave={() => setDragOverTier((prev) => (prev === rank ? null : prev))}
                    onDrop={(e) => {
                      e.preventDefault();
                      const droppedId = e.dataTransfer.getData('text/plain') || draggingTrackId;
                      if (droppedId) assignTrackToTier(droppedId, rank);
                      setDragOverTier(null);
                      setDraggingTrackId(null);
                    }}
                    className={`rounded-xl border transition flex flex-col sm:flex-row overflow-hidden ${
                      isDropTarget
                        ? 'border-white/40 bg-white/[0.08]'
                        : 'border-white/[0.08] bg-white/[0.025]'
                    }`}
                  >
                    {/* Editable Tier Header */}
                    <div
                      className="sm:w-32 shrink-0 px-3 py-3 flex items-center justify-center border-b sm:border-b-0 sm:border-r"
                      style={{ background: c.bg, borderColor: c.border }}
                    >
                      <input
                        type="text"
                        value={tierLabels[rank]}
                        onChange={(e) =>
                          setTierLabels((prev) => ({ ...prev, [rank]: e.target.value.slice(0, 14) }))
                        }
                        aria-label={`Tier ${rank} label`}
                        className="w-full bg-transparent text-center text-sm font-bold outline-none"
                        style={{ color: c.text }}
                      />
                    </div>

                    {/* Ranked Track Tiles */}
                    <div className="flex-1 p-2.5 min-h-[68px] flex flex-wrap items-center gap-2">
                      {ids.length === 0 && (
                        <span className="text-xs text-[var(--text-muted)] px-2">
                          Drag tracks here or click {rank} below
                        </span>
                      )}
                      {ids.map((id) => {
                        const tr = trackById.get(id);
                        if (!tr) return null;
                        return (
                          <div
                            key={id}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData('text/plain', id);
                              setDraggingTrackId(id);
                            }}
                            onDragEnd={() => {
                              setDraggingTrackId(null);
                              setDragOverTier(null);
                            }}
                            className="group flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-lg bg-white/[0.07] border border-white/[0.1] cursor-grab active:cursor-grabbing max-w-[240px]"
                          >
                            <div className="w-7 h-7 rounded overflow-hidden shrink-0">
                              <TrackCover track={tr} iconSize={13} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">
                                {tr.title}
                              </div>
                              {tr.eraCode && (
                                <div
                                  className="text-[10px] font-mono"
                                  style={{ color: getEraAccent(tr.eraCode) }}
                                >
                                  {tr.eraCode}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => removeTrackFromTiers(id)}
                              className="p-0.5 rounded text-white/40 hover:text-rose-300 transition"
                              aria-label={`Remove ${tr.title}`}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Unranked Library Pool with Quick-Assign Buttons */}
            <div className="vault-glass rounded-2xl border border-white/[0.08] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-white">Library Pool (Drag or Quick-Assign)</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search
                      size={13}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                    />
                    <input
                      type="text"
                      value={tierSearch}
                      onChange={(e) => setTierSearch(e.target.value)}
                      placeholder="Filter tracks..."
                      className="pl-8 pr-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <select
                    value={tierEraFilter}
                    onChange={(e) => setTierEraFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-white outline-none"
                  >
                    <option value="ALL" className="bg-[#111218]">
                      All Eras
                    </option>
                    {ERA_STATIONS.filter((e) => e.eraCode).map((era) => (
                      <option key={era.eraCode} value={era.eraCode} className="bg-[#111218]">
                        {era.shortName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {unrankedPool.length === 0 ? (
                <div className="text-xs text-[var(--text-muted)] py-6 text-center">
                  No matching unranked tracks found.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[340px] overflow-y-auto pr-1">
                  {unrankedPool.map((tr) => (
                    <div
                      key={tr.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', tr.id);
                        setDraggingTrackId(tr.id);
                      }}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] cursor-grab"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0">
                          <TrackCover track={tr} iconSize={14} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {tr.title}
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                            {tr.eraCode ?? 'Vault'} · {tr.artist}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {TIER_ORDER.map((rank) => (
                          <button
                            key={rank}
                            type="button"
                            onClick={() => assignTrackToTier(tr.id, rank)}
                            className="w-6 h-6 rounded text-[10px] font-bold font-mono transition hover:brightness-125"
                            style={{
                              background: TIER_COLORS[rank].bg,
                              color: TIER_COLORS[rank].text,
                            }}
                            title={`Assign to ${rank}`}
                          >
                            {rank}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Saved Tier Lists */}
            {savedTierLists.length > 0 && (
              <div className="vault-glass rounded-2xl border border-white/[0.08] p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">Saved Tier Lists</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {savedTierLists.map((item) => {
                    const count = TIER_ORDER.reduce((s, r) => s + (item.tiers[r]?.length ?? 0), 0);
                    const active = editingTierListId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`rounded-xl border p-3.5 flex items-center justify-between gap-2 ${
                          active
                            ? 'border-white/30 bg-white/[0.08]'
                            : 'border-white/[0.08] bg-white/[0.03]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleLoadTierList(item)}
                          className="text-left min-w-0 flex-1"
                        >
                          <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                            {active && <Check size={12} className="text-emerald-400 shrink-0" />}
                            <span className="truncate">{item.name}</span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums mt-0.5">
                            {count} tracks ·{' '}
                            {new Date(item.updatedAt).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteTierList(item.id);
                            if (editingTierListId === item.id) setEditingTierListId(undefined);
                          }}
                          className="p-1.5 rounded-lg text-white/40 hover:text-rose-400 hover:bg-rose-500/15 transition"
                          aria-label={`Delete ${item.name}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
