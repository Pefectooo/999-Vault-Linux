import React, { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Play,
  Pause,
  Shuffle,
  Download,
  Upload,
  Image as ImageIcon,
  Search,
  Edit3,
  Check,
  Trash2,
  X,
  Disc3,
  Sliders,
  Mic2,
  GripVertical,
  Pin,
  ArrowUpDown,
  List,
  LayoutGrid,
  AlignJustify,
  Heart,
  Copy,
} from 'lucide-react';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useUIStore } from '../stores/useUIStore';
import { usePinsStore } from '../stores/usePinsStore';
import { useUndoStore } from '../stores/useUndoStore';
import { vaultApi } from '../utils/vaultBridge';
import { formatDuration, getEffectiveCoverUrl } from '../utils/format';
import { evaluateSmartPlaylist, sortTracksHarmonically } from '../utils/harmonicMix';
import { sortPlaylistEntries } from '../utils/playlistSort';
import { findPlaylistDuplicates } from '../utils/playlistDedup';
import { TrackRow } from './TrackRow';
import { TrackCover } from './TrackCover';
import { PlaylistCollageCover } from './PlaylistCollageCover';
import { PlaylistDuplicatesModal } from './PlaylistDuplicatesModal';
import type { AudioTrack, PlaylistSortBy, PlaylistViewMode } from '../types';

export const PlaylistView: React.FC = () => {
  const activePlaylistId = useUIStore((s) => s.activePlaylistId);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const openSmartPlaylistModal = useUIStore((s) => s.openSmartPlaylistModal);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const pushToast = useUIStore((s) => s.pushToast);

  const playlists = usePlaylistStore((s) => s.playlists);
  const updatePlaylist = usePlaylistStore((s) => s.updatePlaylist);
  const setPlaylistViewPrefs = usePlaylistStore((s) => s.setPlaylistViewPrefs);
  const updateSmartPlaylistRules = usePlaylistStore((s) => s.updateSmartPlaylistRules);
  const deletePlaylist = usePlaylistStore((s) => s.deletePlaylist);
  const reorderPlaylistTracks = usePlaylistStore((s) => s.reorderPlaylistTracks);
  const setPlaylistTrackOrder = usePlaylistStore((s) => s.setPlaylistTrackOrder);
  const exportPlaylistM3u8 = usePlaylistStore((s) => s.exportPlaylistM3u8);
  const importPlaylistM3u8 = usePlaylistStore((s) => s.importPlaylistM3u8);

  const allTracks = useLibraryStore((s) => s.tracks);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const setShuffle = usePlayerStore((s) => s.setShuffle);

  const pins = usePinsStore((s) => s.pins);
  const togglePin = usePinsStore((s) => s.togglePin);
  const syncPlaylistLabel = usePinsStore((s) => s.syncPlaylistLabel);
  const removePlaylistPin = usePinsStore((s) => s.removePlaylistPin);

  const playlist = playlists.find((p) => p.id === activePlaylistId);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [coverModalOpen, setCoverModalOpen] = useState(false);
  const [coverScope, setCoverScope] = useState<'playlist' | 'all'>('playlist');
  const [coverSearch, setCoverSearch] = useState('');
  const [dragPlIndex, setDragPlIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ plIndex: number; pos: 'before' | 'after' } | null>(null);
  const [dedupOpen, setDedupOpen] = useState(false);
  const [dedupUndoSnapshot, setDedupUndoSnapshot] = useState<{ playlistId: string; prevIds: string[]; removedCount: number } | null>(null);

  const isSmart = Boolean(playlist?.isSmart && playlist.smartRules);

  const tracksById = useMemo(
    () => new Map<string, AudioTrack>(allTracks.map((t) => [t.id, t])),
    [allTracks]
  );

  const dupReport = useMemo(
    () =>
      playlist && !isSmart
        ? findPlaylistDuplicates(playlist.trackIds, tracksById)
        : null,
    [playlist, isSmart, tracksById]
  );

  const resolvedTracks = useMemo(() => {
    if (!playlist) return [];
    if (playlist.isSmart && playlist.smartRules) {
      return evaluateSmartPlaylist(allTracks, playlist.smartRules).map((track, plIndex) => ({
        track,
        plIndex,
      }));
    }
    return playlist.trackIds
      .map((id, plIndex) => ({ track: tracksById.get(id), plIndex }))
      .filter((x): x is { track: AudioTrack; plIndex: number } => Boolean(x.track));
  }, [playlist, allTracks, tracksById]);

  const sortBy: PlaylistSortBy = playlist?.sortBy ?? 'custom';
  const sortDir: 'asc' | 'desc' = playlist?.sortDir ?? 'asc';
  const viewMode: PlaylistViewMode = playlist?.viewMode ?? 'table';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const searched = q
      ? resolvedTracks.filter(
          ({ track }) =>
            track.title.toLowerCase().includes(q) ||
            track.artist.toLowerCase().includes(q) ||
            (track.eraCode ?? '').toLowerCase().includes(q)
        )
      : resolvedTracks;
    return sortPlaylistEntries(searched, sortBy, sortDir);
  }, [resolvedTracks, search, sortBy, sortDir]);

  const coverChoices = useMemo(() => {
    const source = coverScope === 'playlist' ? resolvedTracks.map((r) => r.track) : allTracks;
    const q = coverSearch.trim().toLowerCase();
    const seen = new Set<string>();
    const out: Array<{ track: AudioTrack; url: string }> = [];
    for (const t of source) {
      const url = getEffectiveCoverUrl(t);
      if (!url || seen.has(url)) continue;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.artist.toLowerCase().includes(q) &&
        !(t.eraCode ?? '').toLowerCase().includes(q)
      ) {
        continue;
      }
      seen.add(url);
      out.push({ track: t, url });
      if (out.length >= 120) break;
    }
    return out;
  }, [coverScope, resolvedTracks, allTracks, coverSearch]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (viewMode === 'compact' ? 46 : 60),
    overscan: 10,
  });

  if (!playlist) {
    return (
      <div className="h-full flex items-center justify-center text-[var(--text-muted)] text-sm">
        Select or create a playlist from the sidebar.
      </div>
    );
  }

  const totalSec = resolvedTracks.reduce((sum, x) => sum + (x.track.duration || 0), 0);

  const beginEdit = () => {
    setDraftName(playlist.name);
    setDraftDesc(playlist.description);
    setEditing(true);
  };

  const commitEdit = () => {
    const nextName = draftName.trim() || playlist.name;
    updatePlaylist(playlist.id, { name: nextName, description: draftDesc.trim() });
    syncPlaylistLabel(playlist.id, nextName);
    setEditing(false);
  };

  const handleUploadCustomCover = async () => {
    const res = await vaultApi.dialogs.pickImageFile();
    if (res) {
      updatePlaylist(playlist.id, { coverKey: res.cacheKey, coverUrl: res.mediaUrl });
      pushToast('Playlist cover updated', 'Custom image applied', 'success');
      setCoverModalOpen(false);
    }
  };

  const handlePickSongCover = (t: AudioTrack, url: string) => {
    updatePlaylist(playlist.id, {
      coverKey: t.customCoverKey ?? t.embeddedCoverKey ?? null,
      coverUrl: url,
    });
    pushToast('Playlist cover updated', `Using cover from ${t.title}`, 'success');
    setCoverModalOpen(false);
  };

  const handleImport = async () => {
    const res = await importPlaylistM3u8();
    if (!res.cancelled && res.playlist) {
      openPlaylist(res.playlist.id);
      pushToast('Imported .m3u8 playlist', `${res.matchedCount} tracks matched`, 'success');
    }
  };

  const handleExport = async () => {
    const path = await exportPlaylistM3u8(playlist.id);
    if (path) pushToast('Exported .m3u8', path, 'success');
  };

  const handleHarmonicSort = () => {
    const rawTracks = resolvedTracks.map((r) => r.track);
    if (rawTracks.length < 2) {
      pushToast('Need at least 2 tracks', 'Add more tracks to run DJ Harmonic Mix.', 'info');
      return;
    }
    const seed = rawTracks.some((t) => t.id === currentTrackId) ? currentTrackId : null;
    const res = sortTracksHarmonically(rawTracks, seed);
    if (isSmart && playlist.smartRules) {
      updateSmartPlaylistRules(playlist.id, playlist.name, playlist.description, {
        ...playlist.smartRules,
        sortBy: 'harmonic',
      });
      pushToast(
        'Harmonic Mix applied',
        `${res.smoothTransitions}/${res.totalTransitions} smooth Camelot & BPM transitions`,
        'success'
      );
    } else {
      const prevOrder = [...playlist.trackIds];
      const plId = playlist.id;
      setPlaylistTrackOrder(
        plId,
        res.tracks.map((t) => t.id)
      );
      useUndoStore.getState().pushUndo(
        'Harmonic Mix Applied',
        `${res.smoothTransitions}/${res.totalTransitions} smooth Camelot & BPM transitions`,
        () => usePlaylistStore.getState().setPlaylistTrackOrder(plId, prevOrder)
      );
    }
  };

  const handleDropReorder = (targetPlIndex: number) => {
    if (isSmart || dragPlIndex === null || dragPlIndex === targetPlIndex) {
      setDragPlIndex(null);
      setDropTarget(null);
      return;
    }
    const pos = dropTarget?.pos ?? 'before';
    let destination = pos === 'after' ? targetPlIndex + 1 : targetPlIndex;
    if (dragPlIndex < destination) destination -= 1;
    const clampedDest = Math.max(0, Math.min(playlist.trackIds.length - 1, destination));
    if (clampedDest !== dragPlIndex) {
      const prevOrder = [...playlist.trackIds];
      const plId = playlist.id;
      const movedTrack = resolvedTracks.find((r) => r.plIndex === dragPlIndex)?.track;
      reorderPlaylistTracks(plId, dragPlIndex, clampedDest);
      useUndoStore.getState().pushUndo('Reordered Playlist', movedTrack?.title, () => {
        usePlaylistStore.getState().setPlaylistTrackOrder(plId, prevOrder);
      });
    }
    setDragPlIndex(null);
    setDropTarget(null);
  };

  const isPinned = pins.some((p) => p.kind === 'playlist' && p.targetId === playlist.id);
  const canDragReorder = !isSmart && !search.trim() && sortBy === 'custom' && viewMode !== 'grid';
  const resolvedTrackList = resolvedTracks.map((r) => r.track);
  const queueTracks = filtered.map((f) => f.track);

  const handleSeekPlayTrack = (track: AudioTrack, targetSec: number) => {
    const player = usePlayerStore.getState();
    if (player.currentTrackId === track.id) {
      player.seek(targetSec);
      if (!player.isPlaying) void player.togglePlayPause();
    } else {
      void player.playTrack(track, queueTracks).then(() => {
        usePlayerStore.getState().seek(targetSec);
      });
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 px-7 pt-6 pb-4">
      {/* Header Banner */}
      <div className="flex flex-wrap items-end gap-6 mb-6">
        <button
          type="button"
          onClick={() => {
            setCoverScope(resolvedTracks.length > 0 ? 'playlist' : 'all');
            setCoverSearch('');
            setCoverModalOpen(true);
          }}
          className="group relative w-36 h-36 rounded-2xl overflow-hidden bg-white/[0.06] border border-[var(--border-subtle)] flex items-center justify-center shrink-0 shadow-xl"
          title="Change playlist cover (auto-collage when unset)"
        >
          <PlaylistCollageCover playlist={playlist} tracks={resolvedTrackList} iconSize={40} />
          <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-white text-xs gap-1 transition">
            <ImageIcon size={18} />
            <span>Change Cover</span>
          </div>
        </button>

        <div className="flex-1 min-w-[240px]">
          <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--text-muted)] mb-1 flex items-center gap-2">
            <span>{isSmart ? 'Smart Playlist · Auto-Updating' : 'Playlist'}</span>
          </div>
          {editing ? (
            <div className="space-y-2 max-w-lg">
              <input
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-white/[0.08] border border-[var(--accent)] text-2xl font-bold text-white outline-none"
              />
              <div className="flex items-center gap-2">
                <input
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  placeholder="Add description..."
                  className="flex-1 px-3 py-1.5 rounded-lg bg-white/[0.06] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] outline-none"
                />
                <button
                  type="button"
                  onClick={commitEdit}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1"
                  style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  <Check size={13} /> Save
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <h1 className="text-3xl font-bold tracking-tight text-[var(--text-primary)]">{playlist.name}</h1>
                <button
                  type="button"
                  onClick={beginEdit}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)] hover:text-white transition"
                  title="Rename playlist"
                >
                  <Edit3 size={15} />
                </button>
              </div>
              {playlist.description && (
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{playlist.description}</p>
              )}
            </>
          )}
          <div className="mt-2 text-xs text-[var(--text-muted)] font-mono tabular-nums">
            {resolvedTracks.length} tracks · {formatDuration(totalSec)} ·{' '}
            {isSmart ? 'Live rules active' : 'Drag rows to reorder'}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 mt-4">
            {queueTracks.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const hasCurrentInPlaylist = queueTracks.some((t) => t.id === currentTrackId);
                    if (hasCurrentInPlaylist) {
                      void togglePlayPause();
                    } else {
                      void playOrToggleTrack(queueTracks[0]!, queueTracks);
                    }
                  }}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110"
                  style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  {isPlaying && queueTracks.some((t) => t.id === currentTrackId) ? (
                    <>
                      <Pause size={14} fill="currentColor" /> Pause
                    </>
                  ) : (
                    <>
                      <Play size={14} fill="currentColor" /> Play
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShuffle(true);
                    const pick = queueTracks[Math.floor(Math.random() * queueTracks.length)]!;
                    void playTrack(pick, queueTracks);
                  }}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-[var(--border-subtle)] text-xs text-white"
                >
                  <Shuffle size={14} /> Shuffle
                </button>
                <button
                  type="button"
                  onClick={handleHarmonicSort}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-[var(--border-subtle)] text-xs text-white"
                  title="Order tracks by Camelot Wheel musical key & BPM for DJ-smooth transitions"
                >
                  <Disc3 size={13.5} style={{ color: 'var(--accent)' }} /> Harmonic Mix
                </button>
                <button
                  type="button"
                  onClick={() => {
                    useStemsStore.getState().enqueueBatchSeparation(queueTracks);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-[var(--border-subtle)] text-xs text-white"
                  title="Separate all playlist tracks in the background (AI Stems Queue)"
                >
                  <Mic2 size={13.5} style={{ color: 'var(--accent)' }} /> AI Stems Queue
                </button>
                {!isSmart && (
                  <button
                    type="button"
                    onClick={() => setDedupOpen(true)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-[var(--border-subtle)] text-xs text-white cursor-pointer"
                    title="Detect exact and potential duplicate tracks in this playlist"
                  >
                    <Copy size={13} className={dupReport && dupReport.exactRemoveCount > 0 ? 'text-amber-300' : 'text-white/70'} />
                    <span>Find Duplicates</span>
                    {dupReport && (dupReport.exactRemoveCount > 0 || dupReport.potentialCount > 0) && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/40 text-amber-200 text-[9.5px] font-mono font-bold">
                        {dupReport.exactRemoveCount + dupReport.potentialCount}
                      </span>
                    )}
                  </button>
                )}
                {dedupUndoSnapshot && playlist && dedupUndoSnapshot.playlistId === playlist.id && (
                  <button
                    type="button"
                    onClick={() => {
                      usePlaylistStore.getState().setPlaylistTrackOrder(
                        dedupUndoSnapshot.playlistId,
                        dedupUndoSnapshot.prevIds
                      );
                      pushToast('Restored Playlist Order', `Restored ${dedupUndoSnapshot.removedCount} removed item(s).`, 'info');
                      setDedupUndoSnapshot(null);
                    }}
                    className="px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-xs font-semibold text-amber-200 cursor-pointer"
                  >
                    Undo Remove ({dedupUndoSnapshot.removedCount})
                  </button>
                )}
              </>
            )}
            {isSmart && (
              <button
                type="button"
                onClick={() => openSmartPlaylistModal(playlist)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-[var(--border-subtle)] text-xs text-white"
              >
                <Sliders size={13} /> Edit Rules
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const added = togglePin({ kind: 'playlist', targetId: playlist.id, label: playlist.name });
                pushToast(added ? 'Pinned Playlist' : 'Unpinned Playlist', playlist.name, 'info');
              }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs transition ${
                isPinned
                  ? 'border-[var(--accent)]/60 bg-[var(--accent)]/15 text-white font-semibold'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
              }`}
              title={isPinned ? 'Unpin from Sidebar' : 'Pin to Sidebar'}
            >
              <Pin size={13} style={isPinned ? { color: 'var(--accent)' } : undefined} />
              <span>{isPinned ? 'Pinned' : 'Pin'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-white"
            >
              <Upload size={13} /> Import .M3U8
            </button>
            <button
              type="button"
              onClick={() => void handleExport()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-white"
            >
              <Download size={13} /> Export .M3U8
            </button>
            <button
              type="button"
              onClick={() => {
                deletePlaylist(playlist.id);
                removePlaylistPin(playlist.id);
                setActiveView('library');
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-xs text-rose-300"
            >
              <Trash2 size={13} /> Delete
            </button>
          </div>
        </div>
      </div>

      {/* Search + Remembered Per-Playlist Sort & View Mode Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search inside playlist..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <select
              value={sortBy}
              onChange={(e) =>
                setPlaylistViewPrefs(playlist.id, { sortBy: e.target.value as PlaylistSortBy })
              }
              aria-label="Sort playlist tracks"
              className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)] text-xs text-white outline-none focus:border-[var(--accent)] cursor-pointer"
            >
              <option value="custom" className="bg-[#11131a]">Sort: Custom Order</option>
              <option value="title" className="bg-[#11131a]">Sort: Title</option>
              <option value="artist" className="bg-[#11131a]">Sort: Artist</option>
              <option value="era" className="bg-[#11131a]">Sort: Era</option>
              <option value="bpm" className="bg-[#11131a]">Sort: BPM</option>
              <option value="duration" className="bg-[#11131a]">Sort: Duration</option>
              <option value="addedAt" className="bg-[#11131a]">Sort: Date Added</option>
              <option value="rating" className="bg-[#11131a]">Sort: Rating</option>
            </select>
            {sortBy !== 'custom' && (
              <button
                type="button"
                onClick={() =>
                  setPlaylistViewPrefs(playlist.id, { sortDir: sortDir === 'asc' ? 'desc' : 'asc' })
                }
                title={sortDir === 'asc' ? 'Ascending (click to reverse)' : 'Descending (click to reverse)'}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs font-mono text-white transition whitespace-nowrap shrink-0"
              >
                <ArrowUpDown size={12} />
                <span>{sortDir === 'asc' ? 'ASC' : 'DESC'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)]">
            {(
              [
                ['table', 'Table', List],
                ['compact', 'Compact', AlignJustify],
                ['grid', 'Grid', LayoutGrid],
              ] as const
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setPlaylistViewPrefs(playlist.id, { viewMode: mode })}
                title={`${label} view (remembered for this playlist)`}
                className={`p-1.5 rounded-lg transition ${
                  viewMode === mode
                    ? 'bg-white text-black'
                    : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                <Icon size={13} />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Track List or Grid View */}
      <div className="flex-1 min-h-0 vault-glass rounded-[var(--radius-ui)] border overflow-hidden flex flex-col">
        {filtered.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-sm text-[var(--text-muted)] px-6 text-center">
            {isSmart
              ? 'No local tracks currently match this Smart Playlist rule set. Click Edit Rules to adjust criteria.'
              : 'This playlist is empty. Right-click any track in your Library or Radio to add it.'}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
              {filtered.map((entry) => {
                const isCur = currentTrackId === entry.track.id;
                return (
                  <div
                    key={`${entry.track.id}-${entry.plIndex}`}
                    onClick={() => void playOrToggleTrack(entry.track, queueTracks)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openContextMenu({
                        track: entry.track,
                        x: e.clientX,
                        y: e.clientY,
                        playlistId: isSmart ? undefined : playlist.id,
                        playlistIndex: isSmart ? undefined : entry.plIndex,
                      });
                    }}
                    className={`group rounded-2xl border p-2.5 cursor-pointer transition hover:-translate-y-0.5 ${
                      isCur
                        ? 'bg-white/[0.1] border-[var(--accent)]/60'
                        : 'bg-white/[0.03] hover:bg-white/[0.07] border-[var(--border-subtle)]'
                    }`}
                  >
                    <div className="relative aspect-square rounded-xl overflow-hidden bg-black/40 mb-2.5">
                      <TrackCover track={entry.track} iconSize={28} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                        <span
                          className="w-10 h-10 rounded-full flex items-center justify-center shadow-lg"
                          style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                        >
                          {isCur && isPlaying ? (
                            <Pause size={16} fill="currentColor" />
                          ) : (
                            <Play size={16} fill="currentColor" className="ml-0.5" />
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(entry.track.id);
                        }}
                        className={`absolute top-2 right-2 p-1.5 rounded-lg bg-black/55 backdrop-blur-sm transition ${
                          entry.track.isFavorite
                            ? 'text-rose-400 opacity-100'
                            : 'text-white/70 opacity-0 group-hover:opacity-100 hover:text-rose-300'
                        }`}
                        title={entry.track.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                      >
                        <Heart size={13} fill={entry.track.isFavorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                    <div
                      className={`text-xs font-semibold truncate ${isCur ? '' : 'text-white'}`}
                      style={isCur ? { color: 'var(--accent)' } : undefined}
                    >
                      {entry.track.title}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                      <span className="truncate">{entry.track.eraCode || entry.track.artist}</span>
                      <span className="font-mono tabular-nums shrink-0">{formatDuration(entry.track.duration)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-1.5 py-1.5">
            <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
              {virtualizer.getVirtualItems().map((row) => {
                const entry = filtered[row.index];
                if (!entry) return null;
                const isBefore =
                  dropTarget?.plIndex === entry.plIndex &&
                  dropTarget.pos === 'before' &&
                  dragPlIndex !== entry.plIndex;
                const isAfter =
                  dropTarget?.plIndex === entry.plIndex &&
                  dropTarget.pos === 'after' &&
                  dragPlIndex !== entry.plIndex;
                const isDragging = dragPlIndex === entry.plIndex;
                return (
                  <div
                    key={`${entry.track.id}-${entry.plIndex}`}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${row.size}px`,
                      transform: `translate3d(0, ${row.start}px, 0)`,
                    }}
                    className={`relative flex items-center transition-opacity ${isDragging ? 'opacity-40' : ''}`}
                    onDragEnd={() => {
                      setDragPlIndex(null);
                      setDropTarget(null);
                    }}
                  >
                    {isBefore && (
                      <div
                        className="pointer-events-none absolute top-0 left-3 right-3 h-0.5 rounded-full z-10"
                        style={{ background: 'var(--accent)', boxShadow: '0 0 8px var(--accent-glow)' }}
                      />
                    )}
                    {isAfter && (
                      <div
                        className="pointer-events-none absolute bottom-0 left-3 right-3 h-0.5 rounded-full z-10"
                        style={{ background: 'var(--accent)', boxShadow: '0 0 8px var(--accent-glow)' }}
                      />
                    )}
                    {canDragReorder && (
                      <span
                        className="pl-2 pr-0.5 text-white/25 hover:text-white/70 cursor-grab active:cursor-grabbing shrink-0"
                        title="Drag to reorder"
                      >
                        <GripVertical size={13} />
                      </span>
                    )}
                    <div className="flex-1 min-w-0">
                      <TrackRow
                        track={entry.track}
                        index={row.index}
                        compact={viewMode === 'compact'}
                        draggable={canDragReorder}
                        onDragStart={(e) => {
                          if (!canDragReorder) return;
                          setDragPlIndex(entry.plIndex);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(e) => {
                          if (!canDragReorder || dragPlIndex === null || dragPlIndex === entry.plIndex) return;
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pos: 'before' | 'after' =
                            e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                          if (dropTarget?.plIndex !== entry.plIndex || dropTarget.pos !== pos) {
                            setDropTarget({ plIndex: entry.plIndex, pos });
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleDropReorder(entry.plIndex);
                        }}
                        isCurrent={currentTrackId === entry.track.id}
                        isPlaying={isPlaying}
                        onPlay={() => void playOrToggleTrack(entry.track, queueTracks)}
                        onSeekPlay={(sec) => handleSeekPlayTrack(entry.track, sec)}
                        onInfo={() => openSongInfo(entry.track.id)}
                        onCoverPicker={() => openCoverPicker(entry.track.id)}
                        onToggleFavorite={() => toggleFavorite(entry.track.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openContextMenu({
                            track: entry.track,
                            x: e.clientX,
                            y: e.clientY,
                            playlistId: isSmart ? undefined : playlist.id,
                            playlistIndex: isSmart ? undefined : entry.plIndex,
                          });
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Playlist Cover Picker Modal */}
      {coverModalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setCoverModalOpen(false)}
        >
          <div
            className="animate-pop-in w-full max-w-3xl max-h-[82vh] flex flex-col vault-panel bg-[#101218] border border-white/12 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)]">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <ImageIcon size={17} style={{ color: 'var(--accent)' }} />
                  <span>Playlist Cover</span>
                </h2>
                <p className="text-xs text-[var(--text-muted)] truncate">
                  Choose any song&apos;s cover or upload your own image
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleUploadCustomCover()}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold"
                  style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  <Upload size={13} />
                  <span>Upload Custom Image</span>
                </button>
                {playlist.coverUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      updatePlaylist(playlist.id, { coverKey: null, coverUrl: null });
                      pushToast('Playlist cover removed', undefined, 'success');
                      setCoverModalOpen(false);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-[var(--text-secondary)] hover:text-white"
                  >
                    Remove
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCoverModalOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)]"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="px-6 py-3 flex flex-wrap items-center gap-2.5 border-b border-white/[0.06]">
              <div className="inline-flex p-0.5 rounded-xl bg-white/[0.05] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setCoverScope('playlist')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                    coverScope === 'playlist' ? 'bg-white text-[#0a0b0e] font-semibold' : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  This Playlist
                </button>
                <button
                  type="button"
                  onClick={() => setCoverScope('all')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                    coverScope === 'all' ? 'bg-white text-[#0a0b0e] font-semibold' : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  All Local Songs
                </button>
              </div>
              <div className="relative flex-1 min-w-[200px]">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  value={coverSearch}
                  onChange={(e) => setCoverSearch(e.target.value)}
                  placeholder="Search songs by title, artist, or era..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {coverChoices.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                  No matching songs with cover art found. Try switching to All Local Songs or uploading a custom image.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3.5">
                  {coverChoices.map(({ track: t, url }) => {
                    const isSelected = playlist.coverUrl === url;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handlePickSongCover(t, url)}
                        className={`group rounded-xl overflow-hidden border text-left transition hover:-translate-y-0.5 ${
                          isSelected ? 'ring-2 border-[var(--accent)]' : 'border-white/10 hover:border-white/30'
                        }`}
                      >
                        <div className="aspect-square bg-black/40 relative">
                          <TrackCover track={t} iconSize={22} className="w-full h-full object-cover" />
                          {isSelected && (
                            <div
                              className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center shadow"
                              style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                            >
                              <Check size={11} strokeWidth={3} />
                            </div>
                          )}
                        </div>
                        <div className="px-2 py-1.5 bg-white/[0.03]">
                          <div className="text-[11px] font-medium text-white truncate">{t.title}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {playlist && !isSmart && (
        <PlaylistDuplicatesModal
          open={dedupOpen}
          playlistName={playlist.name}
          trackIds={playlist.trackIds}
          tracksById={tracksById}
          onClose={() => setDedupOpen(false)}
          onApplyRemoval={(indices) => {
            const removeSet = new Set(indices);
            const prevIds = [...playlist.trackIds];
            const nextIds = prevIds.filter((_, idx) => !removeSet.has(idx));
            setDedupUndoSnapshot({
              playlistId: playlist.id,
              prevIds,
              removedCount: prevIds.length - nextIds.length,
            });
            usePlaylistStore.getState().setPlaylistTrackOrder(playlist.id, nextIds);
            pushToast(
              'Removed Duplicates',
              `Removed ${prevIds.length - nextIds.length} duplicate track(s) from ${playlist.name}. Click Undo Remove to restore.`,
              'success'
            );
          }}
        />
      )}
    </div>
  );
};
