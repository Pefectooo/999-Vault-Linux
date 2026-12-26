import React, { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  X,
  Trash2,
  ArrowUp,
  ArrowDown,
  Play,
  Pause,
  GripVertical,
  ListPlus,
  Disc3,
  Shuffle,
  Search,
  ListStart,
  History,
  ListMusic,
  Plus,
  Square,
  Infinity as InfinityIcon,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useUndoStore } from '../stores/useUndoStore';
import { getEraAccent } from '../constants/eras';
import { formatDuration } from '../utils/format';
import { parseMusicalKeyToCamelot, sortTracksHarmonically } from '../utils/harmonicMix';
import { buildAuthoritativeUpNext } from '../utils/queueHelpers';
import { TrackCover } from './TrackCover';
import { VaultTooltip } from './VaultTooltip';
import type { AudioTrack } from '../types';

type DrawerTab = 'up-next' | 'history';

export const QueueDrawer: React.FC = () => {
  const open = useUIStore((s) => s.queueOpen);
  const close = () => useUIStore.getState().setQueueOpen(false);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const pushToast = useUIStore((s) => s.pushToast);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const queueIds = usePlayerStore((s) => s.queueIds);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const forwardIds = usePlayerStore((s) => s.forwardIds);
  const repeat = usePlayerStore((s) => s.repeat);
  const historyIds = usePlayerStore((s) => s.historyIds);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playQueueAtIndex = usePlayerStore((s) => s.playQueueAtIndex);
  const playForwardAtIndex = usePlayerStore((s) => s.playForwardAtIndex);
  const removeFromForwardStack = usePlayerStore((s) => s.removeFromForwardStack);
  const playNextInQueue = usePlayerStore((s) => s.playNextInQueue);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const moveQueueItem = usePlayerStore((s) => s.moveQueueItem);
  const moveToPlayNext = usePlayerStore((s) => s.moveToPlayNext);
  const shuffleRemainingQueue = usePlayerStore((s) => s.shuffleRemainingQueue);
  const clearQueue = usePlayerStore((s) => s.clearQueue);
  const setQueueOrder = usePlayerStore((s) => s.setQueueOrder);
  const stopAfterCurrentTrack = usePlayerStore((s) => s.stopAfterCurrentTrack);
  const toggleStopAfterCurrentTrack = usePlayerStore((s) => s.toggleStopAfterCurrentTrack);
  const autoMixEnabled = usePlayerStore((s) => s.autoMixEnabled);
  const autoMixCrossfadeSec = usePlayerStore((s) => s.autoMixCrossfadeSec);
  const autoMixLastTransition = usePlayerStore((s) => s.autoMixLastTransition);
  const toggleAutoMix = usePlayerStore((s) => s.toggleAutoMix);
  const setAutoMixCrossfadeSec = usePlayerStore((s) => s.setAutoMixCrossfadeSec);
  const autoQueueRefill = usePlayerStore((s) => s.autoQueueRefill);
  const toggleAutoQueueRefill = usePlayerStore((s) => s.toggleAutoQueueRefill);
  const tracks = useLibraryStore((s) => s.tracks);
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist);

  const [tab, setTab] = useState<DrawerTab>('up-next');
  const [filterQuery, setFilterQuery] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ idx: number; pos: 'before' | 'after' } | null>(null);

  const byId = useMemo(() => new Map<string, AudioTrack>(tracks.map((t) => [t.id, t])), [tracks]);
  const nowPlayingTrack = currentTrackId ? byId.get(currentTrackId) : undefined;

  const allNextUp = useMemo(() => {
    return buildAuthoritativeUpNext({
      queueIds,
      queueIndex,
      forwardIds,
      repeat,
      tracksById: byId,
    });
  }, [queueIds, queueIndex, forwardIds, repeat, byId]);

  const filteredNextUp = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return allNextUp;
    return allNextUp.filter(
      ({ track }) =>
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        (track.eraCode && track.eraCode.toLowerCase().includes(q)) ||
        (track.eraName && track.eraName.toLowerCase().includes(q))
    );
  }, [allNextUp, filterQuery]);

  const historyItems = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const list: AudioTrack[] = [];
    for (const id of historyIds) {
      const t = byId.get(id);
      if (!t) continue;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.artist.toLowerCase().includes(q) &&
        !(t.eraCode && t.eraCode.toLowerCase().includes(q))
      ) {
        continue;
      }
      list.push(t);
      if (list.length >= 120) break;
    }
    return list;
  }, [historyIds, byId, filterQuery]);

  const remainingDurationSec = useMemo(
    () => allNextUp.reduce((acc, item) => acc + (item.track.duration || 0), 0),
    [allNextUp]
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: tab === 'up-next' ? filteredNextUp.length : historyItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 56,
    overscan: 8,
  });

  if (!open) return null;

  const isFiltered = filterQuery.trim().length > 0;

  const handleSaveAsPlaylist = () => {
    const validIds = queueIds.filter((id) => byId.has(id));
    if (validIds.length === 0) {
      pushToast('Queue is empty', 'Play or queue some tracks first.', 'warning');
      return;
    }
    const stamp = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const pl = createPlaylist(`Queue Mix · ${stamp}`, `Saved from playback queue (${validIds.length} tracks)`, validIds);
    close();
    openPlaylist(pl.id);
    pushToast('Saved Queue as Playlist', `${pl.name} (${validIds.length} tracks)`, 'success');
  };

  const snapshotQueueUndo = (label: string, description?: string) => {
    const prevIds = [...usePlayerStore.getState().queueIds];
    useUndoStore.getState().pushUndo(label, description, () => {
      usePlayerStore.getState().setQueueOrder(prevIds);
    });
  };

  const handleHarmonicQueue = () => {
    const pool = queueIds.map((id) => byId.get(id)).filter((t): t is AudioTrack => Boolean(t));
    if (pool.length < 2) {
      pushToast('Need at least 2 tracks in queue', undefined, 'info');
      return;
    }
    const prevIds = [...queueIds];
    const res = sortTracksHarmonically(pool, currentTrackId);
    setQueueOrder(res.tracks.map((t) => t.id));
    useUndoStore.getState().pushUndo(
      'Queue sorted harmonically',
      `${res.smoothTransitions}/${res.totalTransitions} smooth Camelot & BPM transitions`,
      () => usePlayerStore.getState().setQueueOrder(prevIds)
    );
  };

  const handleShuffleRemaining = () => {
    const remainingCount = queueIds.length - Math.max(0, queueIndex + 1);
    if (remainingCount < 2) {
      pushToast('Need at least 2 upcoming tracks to shuffle', undefined, 'info');
      return;
    }
    const prevIds = [...queueIds];
    shuffleRemainingQueue();
    useUndoStore.getState().pushUndo(
      'Up Next Shuffled',
      `Reordered ${remainingCount} upcoming tracks`,
      () => usePlayerStore.getState().setQueueOrder(prevIds)
    );
  };

  const handleClearQueue = () => {
    if (queueIds.length === 0) return;
    const prevIds = [...queueIds];
    clearQueue();
    useUndoStore.getState().pushUndo(
      'Cleared Queue',
      `Removed ${Math.max(0, prevIds.length - 1)} upcoming tracks`,
      () => usePlayerStore.getState().setQueueOrder(prevIds)
    );
  };

  const handleRemoveQueueItem = (idx: number, title: string) => {
    const prevIds = [...queueIds];
    removeFromQueue(idx);
    useUndoStore.getState().pushUndo('Removed from Queue', title, () => {
      usePlayerStore.getState().setQueueOrder(prevIds);
    });
  };

  const handleDropOnRow = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      setDropTarget(null);
      return;
    }
    const pos = dropTarget?.pos ?? 'before';
    let destination = pos === 'after' ? targetIdx + 1 : targetIdx;
    if (dragIdx < destination) destination -= 1;
    const clampedDest = Math.max(0, Math.min(queueIds.length - 1, destination));
    if (clampedDest !== dragIdx) {
      const movedId = queueIds[dragIdx];
      const movedTrack = movedId ? byId.get(movedId) : undefined;
      snapshotQueueUndo('Reordered Queue', movedTrack?.title);
      moveQueueItem(dragIdx, clampedDest);
    }
    setDragIdx(null);
    setDropTarget(null);
  };

  return (
    <aside
      className="fixed top-0 right-0 z-30 w-[400px] max-w-full vault-glass border-l border-[var(--border-subtle)] flex flex-col shadow-2xl animate-pop-in"
      style={{
        bottom: 'var(--dock-offset-bottom, 78px)',
        background: 'color-mix(in srgb, var(--bg-elevated) 92%, transparent)',
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-subtle)] shrink-0 gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-white leading-tight">Playback Queue</h2>
          <p className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums truncate mt-0.5">
            {allNextUp.length} up next
            {remainingDurationSec > 0 ? ` · ${formatDuration(remainingDurationSec)} left` : ''}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <VaultTooltip label="Shuffle Remaining Up Next">
            <button
              type="button"
              disabled={queueIds.length - Math.max(0, queueIndex + 1) < 2}
              onClick={handleShuffleRemaining}
              className="p-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-white/80 hover:text-white disabled:opacity-35 transition"
              aria-label="Shuffle Remaining"
            >
              <Shuffle size={13} />
            </button>
          </VaultTooltip>
          <VaultTooltip label={autoMixEnabled ? `Auto-Mix DJ Active (${autoMixCrossfadeSec}s harmonic fade)` : 'Enable Auto-Mix DJ (Camelot Key & BPM Transitions)'}>
            <button
              type="button"
              onClick={() => {
                const on = toggleAutoMix();
                pushToast(
                  on ? 'Auto-Mix DJ Enabled' : 'Auto-Mix DJ Disabled',
                  on ? `Smooth ${autoMixCrossfadeSec}s Camelot & BPM transitions active.` : undefined,
                  'info'
                );
              }}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[10.5px] font-semibold transition whitespace-nowrap ${
                autoMixEnabled
                  ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                  : 'bg-white/[0.07] hover:bg-white/[0.14] text-white'
              }`}
            >
              <Disc3 size={12.5} style={{ color: autoMixEnabled ? '#34d399' : 'var(--accent)' }} />
              <span>DJ</span>
            </button>
          </VaultTooltip>
          <VaultTooltip
            label={
              autoQueueRefill
                ? 'Smart Queue Auto-Refill: ON (auto-queues era & vibe matched tracks near end)'
                : 'Enable Smart Queue Auto-Refill'
            }
          >
            <button
              type="button"
              onClick={() => {
                const on = toggleAutoQueueRefill();
                pushToast(
                  on ? 'Smart Queue Auto-Refill Enabled' : 'Smart Queue Auto-Refill Disabled',
                  on ? 'Fresh matching tracks will auto-append when your queue runs low.' : undefined,
                  'info'
                );
              }}
              className={`p-1.5 rounded-lg transition ${
                autoQueueRefill
                  ? 'bg-[var(--accent)]/20 border border-[var(--accent)]/40 text-white'
                  : 'bg-white/[0.07] hover:bg-white/[0.14] text-[var(--text-secondary)] hover:text-white'
              }`}
              aria-label="Toggle Smart Queue Auto-Refill"
            >
              <InfinityIcon size={13} style={{ color: autoQueueRefill ? 'var(--accent)' : undefined }} />
            </button>
          </VaultTooltip>
          <VaultTooltip label="Harmonic Sort Queue Now (Camelot Key & BPM)">
            <button
              type="button"
              disabled={queueIds.length < 2}
              onClick={handleHarmonicQueue}
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[10.5px] font-semibold text-white disabled:opacity-35 transition whitespace-nowrap"
            >
              <span>Mix</span>
            </button>
          </VaultTooltip>
          <VaultTooltip label="Save Queue as Playlist">
            <button
              type="button"
              disabled={queueIds.length === 0}
              onClick={handleSaveAsPlaylist}
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[10.5px] font-semibold text-white disabled:opacity-35 transition whitespace-nowrap"
            >
              <ListPlus size={12.5} style={{ color: 'var(--accent)' }} />
              <span>Save</span>
            </button>
          </VaultTooltip>
          <VaultTooltip label={stopAfterCurrentTrack ? 'Stop After Current Track: ON' : 'Stop After Current Track'}>
            <button
              type="button"
              onClick={() => {
                const nextArmed = !stopAfterCurrentTrack;
                toggleStopAfterCurrentTrack();
                pushToast(
                  nextArmed ? 'Stop After Current Track' : 'Stop After Track Cleared',
                  nextArmed ? 'Playback will stop after this track finishes.' : undefined,
                  'info'
                );
              }}
              className={`p-1.5 rounded-lg transition ${
                stopAfterCurrentTrack
                  ? 'bg-amber-500/20 border border-amber-400/40 text-amber-200'
                  : 'bg-white/[0.06] hover:bg-white/[0.12] text-[var(--text-secondary)] hover:text-white'
              }`}
              aria-label="Stop After Current Track"
            >
              <Square size={12} fill={stopAfterCurrentTrack ? 'currentColor' : 'none'} />
            </button>
          </VaultTooltip>
          <VaultTooltip label="Clear Upcoming Queue">
            <button
              type="button"
              disabled={queueIds.length === 0}
              onClick={handleClearQueue}
              className="px-2 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-[var(--text-secondary)] hover:text-white disabled:opacity-35 transition"
            >
              Clear
            </button>
          </VaultTooltip>
          <VaultTooltip label="Close Queue Drawer" shortcut="Q">
            <button
              type="button"
              onClick={close}
              className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)] hover:text-white transition"
              aria-label="Close Queue Drawer"
            >
              <X size={15} />
            </button>
          </VaultTooltip>
        </div>
      </div>

      {autoMixEnabled && (
        <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-emerald-500/[0.07] space-y-1.5 shrink-0">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
              <Disc3 size={12} className="animate-spin" style={{ animationDuration: '5s' }} />
              Auto-Mix DJ Active
            </span>
            <span className="font-mono tabular-nums text-white/75">{autoMixCrossfadeSec}s fade</span>
          </div>
          <input
            type="range"
            min={4}
            max={12}
            step={1}
            value={autoMixCrossfadeSec}
            onChange={(e) => setAutoMixCrossfadeSec(parseInt(e.target.value, 10))}
            className="vault-slider w-full"
          />
          {autoMixLastTransition && (
            <div className="text-[10.5px] text-white/65 font-mono tabular-nums truncate">
              Last cue: {autoMixLastTransition.fromCamelot || '—'} → {autoMixLastTransition.toCamelot || '—'}
              {autoMixLastTransition.toBpm ? ` · ${autoMixLastTransition.toBpm} BPM` : ''} · {autoMixLastTransition.compatibilityLabel}
            </div>
          )}
        </div>
      )}

      {/* Pinned Now Playing Card */}
      {nowPlayingTrack && (
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-white/[0.02] shrink-0">
          <div className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)] mb-2">
            Now Playing
          </div>
          <div
            onContextMenu={(e) => {
              e.preventDefault();
              openContextMenu({ track: nowPlayingTrack, x: e.clientX, y: e.clientY });
            }}
            className="vault-surface-subtle flex items-center gap-3 p-2"
          >
            <div className="w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-white/[0.08]">
              <TrackCover track={nowPlayingTrack} iconSize={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold truncate" style={{ color: 'var(--accent)' }}>
                {nowPlayingTrack.title}
              </div>
              <div className="text-[10.5px] text-[var(--text-secondary)] truncate flex items-center gap-1.5 mt-0.5">
                <span className="truncate">{nowPlayingTrack.artist}</span>
                {nowPlayingTrack.eraCode && (
                  <span
                    className="shrink-0 text-[8.5px] font-bold px-1 rounded"
                    style={{
                      background: `${getEraAccent(nowPlayingTrack.eraCode)}24`,
                      color: getEraAccent(nowPlayingTrack.eraCode),
                    }}
                  >
                    {nowPlayingTrack.eraCode}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void togglePlayPause()}
              className="w-8 h-8 rounded-full bg-white text-[#0b0c10] hover:scale-105 transition flex items-center justify-center shrink-0"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause' : 'Resume'}
            >
              {isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" className="ml-0.5" />}
            </button>
            <span className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums shrink-0">
              {formatDuration(nowPlayingTrack.duration)}
            </span>
          </div>
        </div>
      )}

      {/* Segmented Tabs (Up Next | History) + Filter Search */}
      <div className="px-4 pt-3 pb-2 space-y-2 border-b border-[var(--border-subtle)] shrink-0">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setTab('up-next')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
              tab === 'up-next'
                ? 'bg-white text-[#0a0b0e] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-white'
            }`}
          >
            <ListMusic size={12.5} />
            <span>Up Next ({allNextUp.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-semibold transition ${
              tab === 'history'
                ? 'bg-white text-[#0a0b0e] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-white'
            }`}
          >
            <History size={12.5} />
            <span>History ({historyIds.length})</span>
          </button>
        </div>

        <div className="relative">
          <Search size={12.5} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder={tab === 'up-next' ? 'Filter queued tracks...' : 'Filter listening history...'}
            className="vault-input w-full pl-8 pr-7 py-1.5 text-[11.5px] text-white placeholder:text-[var(--text-muted)]"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-white"
              aria-label="Clear filter"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* List Body */}
      {tab === 'up-next' ? (
        filteredNextUp.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-xs text-[var(--text-muted)] px-6 text-center gap-1">
            <span>
              {isFiltered
                ? 'No queued tracks match your filter.'
                : nowPlayingTrack
                  ? 'No upcoming tracks queued yet.'
                  : 'Queue is empty.'}
            </span>
          </div>
        ) : (
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-2 py-1.5">
            <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
              {virtualizer.getVirtualItems().map((row) => {
                const entry = filteredNextUp[row.index];
                if (!entry) return null;
                const { track, origin, queueIdx, forwardIdx, position } = entry;
                const isQueued = origin === 'queued' && queueIdx >= 0;
                const canDrag = !isFiltered && isQueued;
                const isBefore = isQueued && dropTarget?.idx === queueIdx && dropTarget.pos === 'before' && dragIdx !== queueIdx;
                const isAfter = isQueued && dropTarget?.idx === queueIdx && dropTarget.pos === 'after' && dragIdx !== queueIdx;
                const isFirstNext = position === 1;
                const handleActivate = () => {
                  if (origin === 'resume' && forwardIdx !== undefined) {
                    void playForwardAtIndex(forwardIdx);
                  } else if (queueIdx >= 0) {
                    void playQueueAtIndex(queueIdx);
                  }
                };
                const originTag =
                  isFirstNext && origin === 'resume'
                    ? 'Next · Resume'
                    : isFirstNext && origin === 'repeat'
                      ? 'Next · Repeat Loop'
                      : isFirstNext
                        ? 'Playing Next'
                        : origin === 'resume'
                          ? 'Resume'
                          : origin === 'repeat'
                            ? 'Repeat Loop'
                            : null;
                return (
                  <div
                    key={`${origin}-${track.id}-${queueIdx}-${forwardIdx ?? position}`}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${row.size}px`,
                      transform: `translate3d(0, ${row.start}px, 0)`,
                    }}
                  >
                    <div
                      draggable={canDrag}
                      onDragStart={(e) => {
                        if (!canDrag) return;
                        setDragIdx(queueIdx);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        if (!canDrag || dragIdx === null || dragIdx === queueIdx) return;
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const pos: 'before' | 'after' =
                          e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                        if (dropTarget?.idx !== queueIdx || dropTarget.pos !== pos) {
                          setDropTarget({ idx: queueIdx, pos });
                        }
                      }}
                      onDragLeave={() => {
                        if (dropTarget?.idx === queueIdx) setDropTarget(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (canDrag) handleDropOnRow(queueIdx);
                      }}
                      onDragEnd={() => {
                        setDragIdx(null);
                        setDropTarget(null);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openContextMenu({ track, x: e.clientX, y: e.clientY });
                      }}
                      className={`group relative flex items-center gap-2 h-[52px] px-2 rounded-xl transition ${
                        isQueued && dragIdx === queueIdx
                          ? 'opacity-40 bg-white/[0.06]'
                          : isFirstNext
                            ? 'bg-white/[0.05] hover:bg-white/[0.08]'
                            : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      {isBefore && (
                        <div
                          className="pointer-events-none absolute -top-0.5 left-2 right-2 h-0.5 rounded-full z-10"
                          style={{ background: 'var(--accent)', boxShadow: '0 0 8px var(--accent-glow)' }}
                        />
                      )}
                      {isAfter && (
                        <div
                          className="pointer-events-none absolute -bottom-0.5 left-2 right-2 h-0.5 rounded-full z-10"
                          style={{ background: 'var(--accent)', boxShadow: '0 0 8px var(--accent-glow)' }}
                        />
                      )}

                      <span
                        className={`shrink-0 ${
                          !canDrag
                            ? 'text-white/15 cursor-not-allowed'
                            : 'cursor-grab active:cursor-grabbing text-white/25 group-hover:text-white/60'
                        }`}
                        title={
                          !isQueued
                            ? 'Fixed queue slot'
                            : isFiltered
                              ? 'Clear filter to drag reorder'
                              : 'Drag to reorder'
                        }
                      >
                        <GripVertical size={13} />
                      </span>

                      <button
                        type="button"
                        onClick={handleActivate}
                        className="relative w-9 h-9 rounded-lg overflow-hidden bg-white/[0.07] shrink-0 flex items-center justify-center"
                        aria-label={`Play ${track.title}`}
                      >
                        <TrackCover track={track} iconSize={14} />
                        <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                          <Play size={12} fill="currentColor" />
                        </span>
                      </button>

                      <div className="min-w-0 flex-1 cursor-pointer" onClick={handleActivate}>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[10px] font-mono tabular-nums text-white/35 shrink-0">
                            {position}
                          </span>
                          <span className="text-xs font-medium truncate text-white">{track.title}</span>
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)] truncate tabular-nums">
                          {originTag && (
                            <span
                              className="font-semibold mr-1.5"
                              style={{ color: isFirstNext ? 'var(--accent)' : 'rgba(255,255,255,0.62)' }}
                            >
                              {originTag} ·
                            </span>
                          )}
                          {[
                            track.artist,
                            parseMusicalKeyToCamelot(track.musicalKey)?.code ?? null,
                            track.bpm ? `${track.bpm} BPM` : null,
                            formatDuration(track.duration),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition shrink-0">
                        {isQueued && !isFirstNext && (
                          <button
                            type="button"
                            onClick={() => moveToPlayNext(queueIdx)}
                            className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
                            title="Move to Play Next"
                            aria-label="Move to Play Next"
                          >
                            <ListStart size={12.5} />
                          </button>
                        )}
                        {origin === 'repeat' && (
                          <button
                            type="button"
                            onClick={() => {
                              playNextInQueue(track.id);
                              pushToast('Queued Next', track.title, 'success');
                            }}
                            className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
                            title="Move to Play Next"
                            aria-label="Move to Play Next"
                          >
                            <ListStart size={12.5} />
                          </button>
                        )}
                        {isQueued && queueIdx > queueIndex + 1 && (
                          <button
                            type="button"
                            onClick={() => moveQueueItem(queueIdx, queueIdx - 1)}
                            className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
                            title="Move up"
                            aria-label="Move up"
                          >
                            <ArrowUp size={12} />
                          </button>
                        )}
                        {isQueued && queueIdx < queueIds.length - 1 && (
                          <button
                            type="button"
                            onClick={() => moveQueueItem(queueIdx, queueIdx + 1)}
                            className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
                            title="Move down"
                            aria-label="Move down"
                          >
                            <ArrowDown size={12} />
                          </button>
                        )}
                        {isQueued && (
                          <button
                            type="button"
                            onClick={() => handleRemoveQueueItem(queueIdx, track.title)}
                            className="p-1 rounded hover:bg-rose-500/20 text-[var(--text-muted)] hover:text-rose-400"
                            title="Remove from queue"
                            aria-label="Remove from queue"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                        {origin === 'resume' && forwardIdx !== undefined && (
                          <button
                            type="button"
                            onClick={() => removeFromForwardStack(forwardIdx)}
                            className="p-1 rounded hover:bg-rose-500/20 text-[var(--text-muted)] hover:text-rose-400"
                            title="Remove from resume queue"
                            aria-label="Remove from resume queue"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : historyItems.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)] px-6 text-center">
          {isFiltered ? 'No history tracks match your filter.' : 'No recently played tracks yet.'}
        </div>
      ) : (
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-2 py-1.5">
          <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
            {virtualizer.getVirtualItems().map((row) => {
              const track = historyItems[row.index];
              if (!track) return null;
              return (
                <div
                  key={`${track.id}-hist-${row.index}`}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${row.size}px`,
                    transform: `translate3d(0, ${row.start}px, 0)`,
                  }}
                >
                  <div
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openContextMenu({ track, x: e.clientX, y: e.clientY });
                    }}
                    className="group flex items-center gap-2.5 h-[52px] px-2.5 rounded-xl hover:bg-white/[0.05] transition"
                  >
                    <button
                      type="button"
                      onClick={() => void playTrack(track)}
                      className="relative w-9 h-9 rounded-lg overflow-hidden bg-white/[0.07] shrink-0 flex items-center justify-center"
                      aria-label={`Replay ${track.title}`}
                    >
                      <TrackCover track={track} iconSize={14} />
                      <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition">
                        <Play size={12} fill="currentColor" />
                      </span>
                    </button>

                    <div className="min-w-0 flex-1 cursor-pointer" onClick={() => void playTrack(track)}>
                      <div className="text-xs font-medium truncate text-white">{track.title}</div>
                      <div className="text-[10.5px] text-[var(--text-muted)] truncate tabular-nums">
                        {track.artist} · {formatDuration(track.duration)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        playNextInQueue(track.id);
                        pushToast('Queued Next', track.title, 'success');
                      }}
                      className="opacity-0 group-hover:opacity-100 flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-[10.5px] font-semibold text-white transition shrink-0"
                      title="Play Next"
                    >
                      <Plus size={11} />
                      <span>Next</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
};
