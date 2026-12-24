import React, { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { X, Trash2, ArrowUp, ArrowDown, Play, Pause, GripVertical, ListPlus, Disc3 } from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { getEraAccent } from '../constants/eras';
import { formatDuration } from '../utils/format';
import { parseMusicalKeyToCamelot, sortTracksHarmonically } from '../utils/harmonicMix';
import { TrackCover } from './TrackCover';
import type { AudioTrack } from '../types';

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
  const playQueueAtIndex = usePlayerStore((s) => s.playQueueAtIndex);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const moveQueueItem = usePlayerStore((s) => s.moveQueueItem);
  const clearQueue = usePlayerStore((s) => s.clearQueue);
  const setQueueOrder = usePlayerStore((s) => s.setQueueOrder);
  const tracks = useLibraryStore((s) => s.tracks);
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist);

  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  const byId = useMemo(() => new Map<string, AudioTrack>(tracks.map((t) => [t.id, t])), [tracks]);
  const nowPlayingTrack = currentTrackId ? byId.get(currentTrackId) : undefined;

  const nextUp = useMemo(() => {
    return queueIds
      .map((id, idx) => ({ track: byId.get(id), idx }))
      .filter((x): x is { track: AudioTrack; idx: number } => Boolean(x.track) && x.idx !== queueIndex);
  }, [queueIds, queueIndex, byId]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: nextUp.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 56,
    overscan: 8,
  });

  if (!open) return null;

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

  const handleHarmonicQueue = () => {
    const pool = queueIds.map((id) => byId.get(id)).filter((t): t is AudioTrack => Boolean(t));
    if (pool.length < 2) {
      pushToast('Need at least 2 tracks in queue', undefined, 'info');
      return;
    }
    const res = sortTracksHarmonically(pool, currentTrackId);
    setQueueOrder(res.tracks.map((t) => t.id));
    pushToast(
      'Queue sorted harmonically',
      `${res.smoothTransitions}/${res.totalTransitions} smooth Camelot & BPM transitions`,
      'success'
    );
  };

  return (
    <aside className="fixed top-0 right-0 bottom-[78px] z-30 w-96 max-w-full vault-glass bg-[#0e1017]/95 backdrop-blur-2xl border-l border-white/12 flex flex-col shadow-2xl animate-pop-in">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)] shrink-0">
        <div>
          <h2 className="text-sm font-bold text-white">Playback Queue</h2>
          <p className="text-[11px] text-[var(--text-muted)] font-mono">
            {queueIds.length} queued · drag rows to reorder
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={queueIds.length < 2}
            onClick={handleHarmonicQueue}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-[10.5px] font-semibold text-white disabled:opacity-35 transition"
            title="Sort queue by Camelot Wheel musical key & BPM"
          >
            <Disc3 size={12.5} style={{ color: 'var(--accent)' }} />
            <span>Mix</span>
          </button>
          <button
            type="button"
            disabled={queueIds.length === 0}
            onClick={handleSaveAsPlaylist}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-[10.5px] font-semibold text-white disabled:opacity-35 transition"
            title="Save entire queue as a playlist"
          >
            <ListPlus size={12.5} style={{ color: 'var(--accent)' }} />
            <span>Save</span>
          </button>
          <button
            type="button"
            disabled={queueIds.length === 0}
            onClick={clearQueue}
            className="px-2 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-[var(--text-secondary)] hover:text-white disabled:opacity-35 transition"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={close}
            className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Pinned Now Playing Section */}
      {nowPlayingTrack && (
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-white/[0.025] shrink-0">
          <div className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)] mb-2">
            Now Playing
          </div>
          <div
            onContextMenu={(e) => {
              e.preventDefault();
              openContextMenu({ track: nowPlayingTrack, x: e.clientX, y: e.clientY });
            }}
            className="flex items-center gap-3 p-2 rounded-xl bg-white/[0.06] border border-white/[0.08]"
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
            <span className="text-[10.5px] font-mono text-[var(--text-muted)] shrink-0">
              {formatDuration(nowPlayingTrack.duration)}
            </span>
          </div>
        </div>
      )}

      {/* Next Up (Drag-and-Drop Reorderable Virtualized List) */}
      <div className="px-5 pt-3 pb-1 text-[9.5px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)] shrink-0">
        Next Up ({nextUp.length})
      </div>

      {nextUp.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)] px-6 text-center">
          {nowPlayingTrack ? 'No upcoming tracks queued yet.' : 'Queue is empty.'}
        </div>
      ) : (
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-2 py-1.5">
          <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
            {virtualizer.getVirtualItems().map((row) => {
              const entry = nextUp[row.index];
              if (!entry) return null;
              const { track, idx } = entry;
              const isDropTarget = overIdx === idx && dragIdx !== idx;
              return (
                <div
                  key={`${track.id}-${idx}`}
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
                    draggable
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (overIdx !== idx) setOverIdx(idx);
                    }}
                    onDragLeave={() => {
                      if (overIdx === idx) setOverIdx(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIdx !== null && dragIdx !== idx) {
                        moveQueueItem(dragIdx, idx);
                      }
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openContextMenu({ track, x: e.clientX, y: e.clientY });
                    }}
                    className={`group flex items-center gap-2 h-[52px] px-2 rounded-xl transition ${
                      isDropTarget
                        ? 'bg-white/[0.12] border border-[var(--accent)]'
                        : 'hover:bg-white/[0.05] border border-transparent'
                    } ${dragIdx === idx ? 'opacity-45' : ''}`}
                  >
                    <span className="cursor-grab active:cursor-grabbing text-white/25 hover:text-white/60 shrink-0">
                      <GripVertical size={13} />
                    </span>

                    <button
                      type="button"
                      onClick={() => void playQueueAtIndex(idx)}
                      className="relative w-9 h-9 rounded-lg overflow-hidden bg-white/[0.07] shrink-0 flex items-center justify-center"
                    >
                      <TrackCover track={track} iconSize={14} />
                      <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white">
                        <Play size={12} fill="currentColor" />
                      </span>
                    </button>

                    <div className="min-w-0 flex-1 cursor-pointer" onClick={() => void playQueueAtIndex(idx)}>
                      <div className="text-xs font-medium truncate text-white">{track.title}</div>
                      <div className="text-[10.5px] text-[var(--text-muted)] truncate tabular-nums">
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
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() => moveQueueItem(idx, idx - 1)}
                          className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
                          title="Move up"
                        >
                          <ArrowUp size={12} />
                        </button>
                      )}
                      {idx < queueIds.length - 1 && (
                        <button
                          type="button"
                          onClick={() => moveQueueItem(idx, idx + 1)}
                          className="p-1 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
                          title="Move down"
                        >
                          <ArrowDown size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeFromQueue(idx)}
                        className="p-1 rounded hover:bg-rose-500/20 text-[var(--text-muted)] hover:text-rose-400"
                        title="Remove from queue"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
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
