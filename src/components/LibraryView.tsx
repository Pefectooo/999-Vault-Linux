import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Search,
  RefreshCw,
  FolderPlus,
  Play,
  Pause,
  Shuffle,
  ArrowUpDown,
  X,
  HardDrive,
  Disc3,
  Heart,
  LayoutGrid,
  List,
  Info,
  MoreHorizontal,
  Download,
  Upload,
  SlidersHorizontal,
  Sparkles,
  CheckSquare,
  Check,
  Activity,
  Star,
  ListMusic,
  Mic2,
  Tags,
  Plus,
  FileEdit,
  Pin,
} from 'lucide-react';
import { useLibraryStore, type LibrarySortKey } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useAnalyzerStore } from '../stores/useAnalyzerStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { usePinsStore } from '../stores/usePinsStore';
import { useUndoStore } from '../stores/useUndoStore';
import { ERA_STATIONS, getEraAccent } from '../constants/eras';
import { TrackRow } from './TrackRow';
import { TrackCover } from './TrackCover';
import { BatchTagEditorModal } from './BatchTagEditorModal';
import { StarRating } from './StarRating';
import { formatDuration } from '../utils/format';
import { computeResponsiveGridMetrics } from '../utils/gridLayout';
import {
  buildSmartPlaylistRulesFromFilter,
  countActiveSmartFilters,
  DEFAULT_SMART_FILTER,
  extractUniqueMusicalKeys,
  extractUniqueUserTags,
  filterTracksSmart,
  type LibrarySmartFilterState,
} from '../utils/libraryFilters';
import type { LibraryAuditFilter, QualityFilter } from '../types';

interface LibraryViewProps {
  favoritesOnly?: boolean;
}

const ROW_HEIGHTS = {
  compact: 50,
  comfortable: 60,
  spacious: 70,
} as const;

export const LibraryView: React.FC<LibraryViewProps> = ({ favoritesOnly = false }) => {
  const tracks = useLibraryStore((s) => s.tracks);
  const folders = useLibraryStore((s) => s.folders);
  const scanning = useLibraryStore((s) => s.scanning);
  const scanProgress = useLibraryStore((s) => s.scanProgress);
  const searchQuery = useLibraryStore((s) => s.searchQuery);
  const eraFilter = useLibraryStore((s) => s.eraFilter);
  const statusFilter = useLibraryStore((s) => s.statusFilter);
  const userTagFilter = useLibraryStore((s) => s.userTagFilter);
  const sortKey = useLibraryStore((s) => s.sortKey);
  const sortDir = useLibraryStore((s) => s.sortDir);

  const setSearchQuery = useLibraryStore((s) => s.setSearchQuery);
  const setEraFilter = useLibraryStore((s) => s.setEraFilter);
  const setStatusFilter = useLibraryStore((s) => s.setStatusFilter);
  const setUserTagFilter = useLibraryStore((s) => s.setUserTagFilter);
  const setSort = useLibraryStore((s) => s.setSort);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const setFavoriteBulk = useLibraryStore((s) => s.setFavoriteBulk);
  const batchUpdateTracks = useLibraryStore((s) => s.batchUpdateTracks);
  const addFoldersAndScan = useLibraryStore((s) => s.addFoldersAndScan);
  const rescanLibrary = useLibraryStore((s) => s.rescanLibrary);
  const cancelScan = useLibraryStore((s) => s.cancelScan);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const setShuffle = usePlayerStore((s) => s.setShuffle);

  const playlists = usePlaylistStore((s) => s.playlists);
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist);
  const addTrackToPlaylist = usePlaylistStore((s) => s.addTrackToPlaylist);
  const exportTracksAsM3u8 = usePlaylistStore((s) => s.exportTracksAsM3u8);
  const importPlaylistM3u8 = usePlaylistStore((s) => s.importPlaylistM3u8);
  const createSmartPlaylist = usePlaylistStore((s) => s.createSmartPlaylist);
  const cacheEntries = useStemsStore((s) => s.cacheEntries);
  const refreshCacheEntries = useStemsStore((s) => s.refreshCacheEntries);
  const enqueueBatchSeparation = useStemsStore((s) => s.enqueueBatchSeparation);

  const analyzerRunning = useAnalyzerStore((s) => s.running);
  const analyzeBatch = useAnalyzerStore((s) => s.analyzeBatch);

  const libraryViewMode = useThemeStore((s) => s.layout.libraryViewMode);
  const rowDensity = useThemeStore((s) => s.layout.rowDensity);
  const uiScalePct = useThemeStore((s) => s.layout.uiScalePct);
  const setLayoutConfig = useThemeStore((s) => s.setLayoutConfig);

  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const openBatchRename = useUIStore((s) => s.openBatchRename);
  const pushToast = useUIStore((s) => s.pushToast);

  const pins = usePinsStore((s) => s.pins);
  const togglePin = usePinsStore((s) => s.togglePin);

  const [smartFilterOpen, setSmartFilterOpen] = useState(false);
  const [smartFilter, setSmartFilter] = useState<LibrarySmartFilterState>(DEFAULT_SMART_FILTER);

  // Sync pinned sidebar tag selection into smartFilter
  useEffect(() => {
    setSmartFilter((prev) => (prev.userTag === userTagFilter ? prev : { ...prev, userTag: userTagFilter }));
  }, [userTagFilter]);

  // Multi-select & bulk tools state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastSelectedIndexRef = useRef<number | null>(null);
  const [batchEditorOpen, setBatchEditorOpen] = useState(false);
  const [bulkPopover, setBulkPopover] = useState<'none' | 'playlist' | 'rating'>('none');

  useEffect(() => {
    if (smartFilterOpen && cacheEntries.length === 0) {
      void refreshCacheEntries();
    }
  }, [smartFilterOpen, cacheEntries.length, refreshCacheEntries]);

  const stemsTrackPaths = useMemo(
    () => new Set(cacheEntries.map((e) => e.sourceFilePath).filter(Boolean) as string[]),
    [cacheEntries]
  );

  const musicalKeyOptions = useMemo(() => extractUniqueMusicalKeys(tracks), [tracks]);
  const userTagOptions = useMemo(() => extractUniqueUserTags(tracks), [tracks]);
  const activeSmartFilterCount = useMemo(() => countActiveSmartFilters(smartFilter), [smartFilter]);

  const toggleAuditFlag = (flag: LibraryAuditFilter) => {
    setSmartFilter((prev) => ({
      ...prev,
      audit: prev.audit.includes(flag) ? prev.audit.filter((f) => f !== flag) : [...prev.audit, flag],
    }));
  };

  const handleSaveAsSmartPlaylist = () => {
    const rules = buildSmartPlaylistRulesFromFilter(smartFilter, eraFilter, statusFilter);
    const parts: string[] = [];
    if (eraFilter !== 'ALL') parts.push(eraFilter);
    if (smartFilter.bpmMin !== null || smartFilter.bpmMax !== null) {
      parts.push(`${smartFilter.bpmMin ?? 0}-${smartFilter.bpmMax ?? '∞'} BPM`);
    }
    if (smartFilter.musicalKey !== 'ALL') parts.push(smartFilter.musicalKey);
    if (smartFilter.quality === 'lossless') parts.push('Lossless');
    const name = parts.length > 0 ? `Smart · ${parts.join(' · ')}` : 'My Smart Playlist';
    const pl = createSmartPlaylist(name, 'Created from smart library filters', rules);
    openPlaylist(pl.id);
    pushToast('Saved Smart Playlist', pl.name, 'success');
  };

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const baseList = tracks.filter((t) => {
      if (favoritesOnly && !t.isFavorite) return false;
      if (eraFilter !== 'ALL' && (t.eraCode ?? 'UNTAGGED').toUpperCase() !== eraFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && (t.status ?? 'untagged') !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.fileName.toLowerCase().includes(q) ||
        (t.eraName ?? '').toLowerCase().includes(q) ||
        t.altTitles.some((a) => a.toLowerCase().includes(q)) ||
        t.producers.some((p) => p.name.toLowerCase().includes(q)) ||
        (t.userTags ?? []).some((tag) => tag.toLowerCase().includes(q))
      );
    });

    const list =
      activeSmartFilterCount > 0 ? filterTracksSmart(baseList, smartFilter, stemsTrackPaths) : baseList;

    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortKey) {
        case 'artist': return a.artist.localeCompare(b.artist) * mult;
        case 'album': return (a.projectName || a.album).localeCompare(b.projectName || b.album) * mult;
        case 'era': return (a.eraCode || 'ZZZ').localeCompare(b.eraCode || 'ZZZ') * mult;
        case 'duration': return (a.duration - b.duration) * mult;
        case 'bitrate': return ((a.bitrate ?? 0) - (b.bitrate ?? 0)) * mult;
        case 'addedAt': return (a.addedAt - b.addedAt) * mult;
        case 'playCount': return (a.playCount - b.playCount) * mult;
        case 'rating': return ((a.rating ?? 0) - (b.rating ?? 0)) * mult;
        default: return a.title.localeCompare(b.title) * mult;
      }
    });
  }, [
    tracks,
    favoritesOnly,
    searchQuery,
    eraFilter,
    statusFilter,
    sortKey,
    sortDir,
    smartFilter,
    activeSmartFilterCount,
    stemsTrackPaths,
  ]);

  const selectedTracks = useMemo(
    () => filteredTracks.filter((t) => selectedIds.has(t.id)),
    [filteredTracks, selectedIds]
  );

  const missingBpmKeyCount = useMemo(
    () => filteredTracks.filter((t) => !t.bpm || !t.musicalKey).length,
    [filteredTracks]
  );

  const clearSelection = () => {
    setSelectedIds(new Set());
    setSelectionMode(false);
    setBulkPopover('none');
    lastSelectedIndexRef.current = null;
  };

  const toggleSelectTrackAt = (index: number, e?: React.MouseEvent) => {
    const track = filteredTracks[index];
    if (!track) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (e?.shiftKey && lastSelectedIndexRef.current !== null) {
        const start = Math.min(lastSelectedIndexRef.current, index);
        const end = Math.max(lastSelectedIndexRef.current, index);
        for (let i = start; i <= end; i++) {
          const id = filteredTracks[i]?.id;
          if (id) next.add(id);
        }
      } else if (next.has(track.id)) {
        next.delete(track.id);
      } else {
        next.add(track.id);
      }
      return next;
    });
    lastSelectedIndexRef.current = index;
  };

  const toggleSelectAllVisible = () => {
    if (selectedTracks.length === filteredTracks.length && filteredTracks.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredTracks.map((t) => t.id)));
      setSelectionMode(true);
    }
  };

  // Keyboard shortcuts: Ctrl/Cmd+A selects visible tracks when in selection mode; Escape clears
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inInput) return;

      if (e.key === 'Escape' && (selectedIds.size > 0 || selectionMode)) {
        e.preventDefault();
        clearSelection();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && filteredTracks.length > 0) {
        e.preventDefault();
        setSelectionMode(true);
        setSelectedIds(new Set(filteredTracks.map((t) => t.id)));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filteredTracks, selectedIds.size, selectionMode]);

  const totalDuration = useMemo(
    () => filteredTracks.reduce((sum, t) => sum + (t.duration || 0), 0),
    [filteredTracks]
  );

  const isTableMode = libraryViewMode === 'table' || libraryViewMode === 'compact-table';
  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const [gridContainerWidth, setGridContainerWidth] = useState(860);

  useEffect(() => {
    const el = scrollParentRef.current;
    if (!el || libraryViewMode !== 'grid') return;
    const updateWidth = () => {
      const next = el.clientWidth;
      if (next > 0) setGridContainerWidth(next);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [libraryViewMode, filteredTracks.length]);

  const gridMetrics = useMemo(
    () =>
      computeResponsiveGridMetrics(gridContainerWidth, {
        paddingPx: 32,
        gapPx: 16,
        cardPaddingPx: 24,
        metaHeightPx: rowDensity === 'spacious' ? 92 : rowDensity === 'compact' ? 76 : 82,
        rowGapPx: 16,
        minCardWidth: rowDensity === 'spacious' ? 200 : rowDensity === 'compact' ? 156 : 176,
        maxCols: 6,
        uiScalePct,
      }),
    [gridContainerWidth, rowDensity, uiScalePct]
  );

  const gridCols = gridMetrics.cols;
  const gridRowCount = Math.ceil(filteredTracks.length / gridCols);

  const tableVirtualizer = useVirtualizer({
    count: filteredTracks.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => (libraryViewMode === 'compact-table' ? 44 : ROW_HEIGHTS[rowDensity]),
    overscan: 12,
    enabled: isTableMode,
  });

  const gridVirtualizer = useVirtualizer({
    count: gridRowCount,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => gridMetrics.rowHeight,
    overscan: 4,
    enabled: libraryViewMode === 'grid',
  });

  useEffect(() => {
    if (libraryViewMode === 'grid') {
      gridVirtualizer.measure();
    } else {
      tableVirtualizer.measure();
    }
  }, [libraryViewMode, gridCols, gridMetrics.rowHeight, rowDensity, uiScalePct, gridVirtualizer, tableVirtualizer]);

  const sortHeader = (label: string, key: LibrarySortKey, className = '') => (
    <button
      type="button"
      onClick={() => setSort(key)}
      className={`flex items-center gap-1 text-[11px] uppercase tracking-[0.12em] font-semibold hover:text-[var(--text-primary)] transition ${
        sortKey === key ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
      } ${className}`}
    >
      <span>{label}</span>
      {sortKey === key && <ArrowUpDown size={11} />}
    </button>
  );

  return (
    <div className="flex flex-col h-full min-h-0 px-6 md:px-7 pt-6 pb-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-3">
            {favoritesOnly && <Heart size={26} className="text-rose-400" fill="currentColor" />}
            <span>{favoritesOnly ? 'Favorites' : 'Local Library'}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {filteredTracks.length.toLocaleString()} track{filteredTracks.length === 1 ? '' : 's'}
            {!favoritesOnly && filteredTracks.length !== tracks.length ? ` of ${tracks.length.toLocaleString()}` : ''}
            {totalDuration > 0 ? ` • ${formatDuration(totalDuration)} total` : ''}
            {!favoritesOnly && folders.length > 0 ? ` • ${folders.length} Linux folder${folders.length === 1 ? '' : 's'}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {filteredTracks.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => void playOrToggleTrack(filteredTracks[0]!, filteredTracks)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110"
                style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
              >
                {currentTrackId === filteredTracks[0]?.id && isPlaying ? (
                  <>
                    <Pause size={14} fill="currentColor" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play size={14} fill="currentColor" />
                    <span>Play All</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  const pick = filteredTracks[Math.floor(Math.random() * filteredTracks.length)];
                  if (pick) {
                    setShuffle(true);
                    void playTrack(pick, filteredTracks);
                  }
                }}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] transition"
              >
                <Shuffle size={14} />
                <span>Shuffle</span>
              </button>
            </>
          )}
          {filteredTracks.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (selectionMode) {
                  clearSelection();
                } else {
                  setSelectionMode(true);
                }
              }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition whitespace-nowrap ${
                selectionMode || selectedIds.size > 0
                  ? 'border-[var(--accent)]/60 bg-[var(--accent)]/18 text-white'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Toggle multi-select mode (Shift+Click range, Ctrl+A all)"
            >
              <CheckSquare size={13.5} style={selectionMode ? { color: 'var(--accent)' } : undefined} />
              <span>{selectionMode ? 'Done' : 'Select'}</span>
            </button>
          )}
          {filteredTracks.length > 0 && (
            <button
              type="button"
              disabled={analyzerRunning || missingBpmKeyCount === 0}
              onClick={() => void analyzeBatch(filteredTracks, { onlyMissing: true })}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition disabled:opacity-40 whitespace-nowrap"
              title="Analyze missing BPM and Musical Key locally for visible tracks"
            >
              <Activity size={13.5} className={analyzerRunning ? 'animate-pulse text-[var(--accent)]' : ''} />
              <span className="hidden lg:inline">
                {missingBpmKeyCount > 0 ? `Analyze BPM/Key (${missingBpmKeyCount})` : 'BPM/Key Ready'}
              </span>
            </button>
          )}
          {filteredTracks.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void exportTracksAsM3u8(favoritesOnly ? 'Favorites' : '999 Vault Library', filteredTracks).then((saved) => {
                  if (saved) pushToast('Exported .M3U8', saved, 'success');
                });
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
              title="Export visible tracks to UTF-8 .m3u8 playlist"
            >
              <Download size={13.5} />
              <span className="hidden sm:inline">Export .M3U8</span>
            </button>
          )}
          {!favoritesOnly && (
            <>
              <button
                type="button"
                onClick={() => {
                  void importPlaylistM3u8().then((res) => {
                    if (res.cancelled) return;
                    if (res.playlist) {
                      pushToast('Imported .M3U8', `${res.playlist.name} (${res.matchedCount} matched)`, 'success');
                    }
                  });
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
                title="Import .m3u / .m3u8 playlist"
              >
                <Upload size={13.5} />
                <span className="hidden sm:inline">Import .M3U8</span>
              </button>
              <button
                type="button"
                onClick={() => void rescanLibrary()}
                disabled={scanning || folders.length === 0}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition disabled:opacity-40"
                title="Rescan folders"
              >
                <RefreshCw size={14} className={scanning ? 'animate-spin' : ''} />
                <span>Rescan</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Scan Progress Bar */}
      {scanning && scanProgress && (
        <div className="mb-4 px-4 py-3 vault-panel flex items-center gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-medium text-[var(--text-primary)] truncate">
                {scanProgress.phase === 'discovering'
                  ? 'Discovering local audio files...'
                  : `Scanning (${scanProgress.scanned}/${scanProgress.total}): ${scanProgress.currentFile}`}
              </span>
              <span className="font-mono text-[var(--text-muted)] shrink-0 ml-2">
                +{scanProgress.added} new
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-150"
                style={{
                  background: 'var(--accent)',
                  width: scanProgress.total > 0 ? `${Math.round((scanProgress.scanned / scanProgress.total) * 100)}%` : '25%',
                }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => void cancelScan()}
            className="p-1.5 rounded-lg hover:bg-white/[0.1] text-[var(--text-muted)] hover:text-white"
            title="Cancel scan"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Filter, Search & View Toggle Toolbar */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, alt name, producer, era..."
            className="w-full pl-10 pr-8 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] outline-none transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-white"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <select
          value={eraFilter}
          onChange={(e) => setEraFilter(e.target.value)}
          className="px-3 py-2 vault-input text-xs"
        >
          <option value="ALL">All Eras</option>
          {ERA_STATIONS.map((era) => (
            <option key={era.id} value={era.eraCode}>
              {era.shortName} ({era.dateSpan})
            </option>
          ))}
          <option value="UNTAGGED">Untagged</option>
        </select>

        {eraFilter !== 'ALL' && eraFilter !== 'UNTAGGED' && (
          <button
            type="button"
            onClick={() => {
              const era = ERA_STATIONS.find((s) => s.eraCode === eraFilter);
              const added = togglePin({
                kind: 'era',
                targetId: eraFilter,
                label: era?.shortName ?? eraFilter,
                accent: era?.accent,
              });
              pushToast(
                added ? `Pinned ${era?.shortName ?? eraFilter}` : `Unpinned ${era?.shortName ?? eraFilter}`,
                undefined,
                'info'
              );
            }}
            className={`p-2 rounded-xl border transition ${
              pins.some((p) => p.kind === 'era' && p.targetId === eraFilter)
                ? 'border-[var(--accent)]/60 bg-[var(--accent)]/15 text-[var(--accent)]'
                : 'border-[var(--border-subtle)] bg-white/[0.04] text-[var(--text-muted)] hover:text-white'
            }`}
            title="Pin this Era to Sidebar"
          >
            <Pin size={13} />
          </button>
        )}

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 vault-input text-xs"
        >
          <option value="ALL">All Statuses</option>
          <option value="released">Released</option>
          <option value="leaked">Leaked</option>
          <option value="session">Studio Session</option>
          <option value="unsurfaced">Unsurfaced</option>
          <option value="misc">Misc</option>
          <option value="untagged">Untagged</option>
        </select>

        {/* Smart Filters Toggle Button */}
        <button
          type="button"
          onClick={() => setSmartFilterOpen((v) => !v)}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition whitespace-nowrap ${
            smartFilterOpen || activeSmartFilterCount > 0
              ? 'border-[var(--accent)]/60 bg-[var(--accent)]/15 text-white'
              : 'border-[var(--border-subtle)] bg-white/[0.04] text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          <SlidersHorizontal size={13.5} style={activeSmartFilterCount > 0 ? { color: 'var(--accent)' } : undefined} />
          <span>Filters</span>
          {activeSmartFilterCount > 0 && (
            <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--accent)' }}>
              ({activeSmartFilterCount})
            </span>
          )}
        </button>

        {/* Table / Grid Virtualized Toggle */}
        <div className="ml-auto flex items-center gap-1 p-1 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setLayoutConfig({ libraryViewMode: 'table' })}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
              libraryViewMode === 'table' ? 'bg-white/[0.14] text-white' : 'text-[var(--text-muted)] hover:text-white'
            }`}
            title="Table List View"
          >
            <List size={14} />
            <span className="hidden sm:inline">List</span>
          </button>
          <button
            type="button"
            onClick={() => setLayoutConfig({ libraryViewMode: 'compact-table' })}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
              libraryViewMode === 'compact-table' ? 'bg-white/[0.14] text-white' : 'text-[var(--text-muted)] hover:text-white'
            }`}
            title="Compact Table View"
          >
            <span className="hidden sm:inline text-[11px] font-semibold">Compact</span>
            <span className="sm:hidden text-[10px] font-mono">C</span>
          </button>
          <button
            type="button"
            onClick={() => setLayoutConfig({ libraryViewMode: 'grid' })}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
              libraryViewMode === 'grid' ? 'bg-white/[0.14] text-white' : 'text-[var(--text-muted)] hover:text-white'
            }`}
            title="Artwork Grid View"
          >
            <LayoutGrid size={14} />
            <span className="hidden sm:inline">Grid</span>
          </button>
        </div>
      </div>

      {/* Collapsible Smart Library Filters Strip (BPM, Key/Camelot, Quality, Audit) */}
      {smartFilterOpen && (
        <div className="mb-4 p-4 rounded-2xl border border-white/[0.08] bg-white/[0.025] space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* BPM Range + Presets */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">BPM</span>
              <input
                type="number"
                min={40}
                max={240}
                placeholder="Min"
                value={smartFilter.bpmMin ?? ''}
                onChange={(e) =>
                  setSmartFilter((p) => ({ ...p, bpmMin: e.target.value ? Number(e.target.value) : null }))
                }
                className="w-16 px-2 py-1 rounded-lg bg-black/40 border border-white/[0.1] text-xs font-mono text-white tabular-nums outline-none focus:border-[var(--accent)]"
              />
              <span className="text-white/35">–</span>
              <input
                type="number"
                min={40}
                max={240}
                placeholder="Max"
                value={smartFilter.bpmMax ?? ''}
                onChange={(e) =>
                  setSmartFilter((p) => ({ ...p, bpmMax: e.target.value ? Number(e.target.value) : null }))
                }
                className="w-16 px-2 py-1 rounded-lg bg-black/40 border border-white/[0.1] text-xs font-mono text-white tabular-nums outline-none focus:border-[var(--accent)]"
              />
              <div className="hidden md:flex items-center gap-1 ml-1">
                {[
                  { label: '<110', min: null, max: 110 },
                  { label: '110–140', min: 110, max: 140 },
                  { label: '140+', min: 140, max: null },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setSmartFilter((p) => ({ ...p, bpmMin: preset.min, bpmMax: preset.max }))}
                    className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] font-mono text-white/75 transition"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Musical Key / Camelot */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Key</span>
              <select
                value={smartFilter.musicalKey}
                onChange={(e) => setSmartFilter((p) => ({ ...p, musicalKey: e.target.value }))}
                className="px-2.5 py-1 vault-input text-xs"
              >
                <option value="ALL">All Keys</option>
                {musicalKeyOptions.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label} ({k.count})
                  </option>
                ))}
              </select>
            </div>

            {/* Quality Tier */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Quality</span>
              <select
                value={smartFilter.quality}
                onChange={(e) => setSmartFilter((p) => ({ ...p, quality: e.target.value as QualityFilter }))}
                className="px-2.5 py-1 vault-input text-xs"
              >
                <option value="ALL">Any Quality</option>
                <option value="lossless">Lossless (FLAC / WAV)</option>
                <option value="320k">High (320 kbps)</option>
                <option value="low">Standard / Low (&lt;300k)</option>
              </select>
            </div>

            {/* Min Star Rating */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Rating</span>
              <select
                value={smartFilter.minRating ?? ''}
                onChange={(e) =>
                  setSmartFilter((p) => ({ ...p, minRating: e.target.value ? Number(e.target.value) : null }))
                }
                className="px-2.5 py-1 vault-input text-xs"
              >
                <option value="">Any Rating</option>
                <option value="5">5 ★ Only</option>
                <option value="4">4 ★ &amp; up</option>
                <option value="3">3 ★ &amp; up</option>
                <option value="2">2 ★ &amp; up</option>
                <option value="1">1 ★ &amp; up</option>
              </select>
            </div>

            {/* Custom User Tag */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Tag</span>
              <select
                value={smartFilter.userTag}
                onChange={(e) => {
                  const val = e.target.value;
                  setUserTagFilter(val);
                  setSmartFilter((p) => ({ ...p, userTag: val }));
                }}
                className="px-2.5 py-1 vault-input text-xs"
              >
                <option value="ALL">All Tags</option>
                {userTagOptions.map((t) => (
                  <option key={t.tag} value={t.tag}>
                    #{t.tag} ({t.count})
                  </option>
                ))}
              </select>
              {smartFilter.userTag && smartFilter.userTag !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => {
                    const tag = smartFilter.userTag!;
                    const added = togglePin({
                      kind: 'tag',
                      targetId: tag,
                      label: tag,
                    });
                    pushToast(
                      added ? `Pinned #${tag}` : `Unpinned #${tag}`,
                      undefined,
                      'info'
                    );
                  }}
                  className={`p-1.5 rounded-lg border transition ${
                    pins.some((p) => p.kind === 'tag' && p.targetId === smartFilter.userTag)
                      ? 'border-[var(--accent)]/60 bg-[var(--accent)]/15 text-[var(--accent)]'
                      : 'border-white/[0.1] bg-white/[0.04] text-[var(--text-muted)] hover:text-white'
                  }`}
                  title="Pin this custom tag to Sidebar"
                >
                  <Pin size={12} />
                </button>
              )}
            </div>

            {/* Sort By (including Rating) */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Sort</span>
              <select
                value={sortKey}
                onChange={(e) => setSort(e.target.value as LibrarySortKey)}
                className="px-2.5 py-1 vault-input text-xs"
              >
                <option value="title">Title</option>
                <option value="artist">Artist</option>
                <option value="album">Album / Project</option>
                <option value="era">Era</option>
                <option value="rating">Star Rating</option>
                <option value="playCount">Play Count</option>
                <option value="addedAt">Date Added</option>
                <option value="duration">Duration</option>
                <option value="bitrate">Bitrate</option>
              </select>
            </div>
          </div>

          {/* Audit Toggles + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'missing-cover', label: 'Missing Cover' },
                  { id: 'missing-lyrics', label: 'Missing .LRC' },
                  { id: 'missing-bpm-key', label: 'Missing BPM / Key' },
                  { id: 'untagged', label: 'Untagged' },
                  { id: 'has-stems', label: 'Has AI Stems' },
                  { id: 'has-cues', label: 'Has Cues' },
                ] as const
              ).map((flag) => {
                const active = smartFilter.audit.includes(flag.id);
                return (
                  <button
                    key={flag.id}
                    type="button"
                    onClick={() => toggleAuditFlag(flag.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition whitespace-nowrap ${
                      active
                        ? 'border-[var(--accent)]/60 bg-[var(--accent)]/18 text-white'
                        : 'border-white/[0.08] bg-white/[0.03] text-white/65 hover:text-white hover:bg-white/[0.07]'
                    }`}
                  >
                    {flag.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              {activeSmartFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setUserTagFilter('ALL');
                    setSmartFilter(DEFAULT_SMART_FILTER);
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] text-white/60 hover:text-white hover:bg-white/[0.08] transition"
                >
                  Clear Filters
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveAsSmartPlaylist}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-[11px] font-semibold text-white transition whitespace-nowrap"
              >
                <Sparkles size={12} style={{ color: 'var(--accent)' }} />
                Save as Smart Playlist
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Empty State vs Virtualized List / Grid */}
      {tracks.length === 0 && !scanning && !favoritesOnly ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12 vault-glass border rounded-[var(--radius-ui)]">
          <div
            className="w-20 h-20 rounded-3xl flex items-center justify-center mb-6"
            style={{
              background: 'linear-gradient(135deg, rgba(245,158,11,0.22), rgba(225,29,72,0.16))',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <HardDrive size={34} style={{ color: 'var(--accent)' }} />
          </div>
          <h2 className="text-xl font-semibold text-[var(--text-primary)] mb-2">
            Connect your local Juice WRLD vault
          </h2>
          <p className="max-w-md text-sm text-[var(--text-secondary)] leading-relaxed mb-7">
            Select one or more Linux music folders containing MP3, WAV, FLAC, M4A, OGG, or AAC files.
            999 Vault streams directly from disk via <code className="text-white">vault-audio://</code> with
            zero memory leaks and enriches metadata, covers, snippets, and synced lyrics live on demand.
          </p>
          <button
            type="button"
            onClick={() => void addFoldersAndScan()}
            className="flex items-center gap-2.5 px-6 py-3 rounded-xl text-sm font-semibold transition hover:brightness-110"
            style={{
              background: 'var(--accent-btn-bg)',
              color: 'var(--accent-btn-color)',
              boxShadow: '0 10px 30px -8px var(--accent-glow)',
            }}
          >
            <FolderPlus size={17} />
            <span>Select Music Folder(s)</span>
          </button>
        </div>
      ) : (
        <div
          className={`flex-1 min-h-0 flex flex-col vault-glass rounded-[var(--radius-ui)] border ${
            isTableMode ? 'overflow-x-auto overflow-y-hidden' : 'overflow-hidden'
          }`}
        >
          <div
            className={
              isTableMode
                ? 'min-w-[680px] flex-1 min-h-0 flex flex-col'
                : 'flex-1 min-h-0 flex flex-col'
            }
          >
          {isTableMode && (
            <div className={`grid items-center gap-3 px-4 py-2.5 border-b border-[var(--border-subtle)] bg-black/20 ${
              libraryViewMode === 'compact-table'
                ? 'grid-cols-[36px_minmax(0,1fr)_90px_84px_138px]'
                : 'grid-cols-[40px_minmax(180px,2.4fr)_minmax(110px,1.25fr)_90px_88px_142px]'
            }`}>
              <div className="flex items-center justify-center">
                {selectionMode || selectedIds.size > 0 ? (
                  <button
                    type="button"
                    onClick={toggleSelectAllVisible}
                    className={`w-4.5 h-4.5 rounded border flex items-center justify-center transition ${
                      selectedTracks.length > 0 && selectedTracks.length === filteredTracks.length
                        ? 'border-[var(--accent)] text-[var(--accent-contrast)]'
                        : 'border-white/35 hover:border-white/70'
                    }`}
                    style={
                      selectedTracks.length > 0 && selectedTracks.length === filteredTracks.length
                        ? { background: 'var(--accent)' }
                        : undefined
                    }
                    title="Select or deselect all visible tracks"
                  >
                    {selectedTracks.length > 0 && selectedTracks.length === filteredTracks.length && (
                      <Check size={11} strokeWidth={3} />
                    )}
                  </button>
                ) : (
                  <span className="text-[11px] text-[var(--text-muted)] text-center font-mono">#</span>
                )}
              </div>
              {sortHeader('Title', 'title')}
              {libraryViewMode === 'table' && sortHeader('Project / Album', 'album')}
              {sortHeader('Era', 'era')}
              {sortHeader('Time', 'duration', 'justify-end')}
              <span />
            </div>
          )}

          {filteredTracks.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-[var(--text-muted)] text-sm gap-2 px-6 text-center">
              {favoritesOnly ? <Heart size={28} /> : <Disc3 size={28} />}
              <span>
                {favoritesOnly
                  ? 'No favorite tracks yet. Click the heart icon on any song to pin it here.'
                  : 'No local tracks match your active filters.'}
              </span>
            </div>
          ) : isTableMode ? (
            <div ref={scrollParentRef} className="flex-1 min-h-0 overflow-y-auto px-1 py-1.5">
              <div
                style={{
                  height: `${tableVirtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {tableVirtualizer.getVirtualItems().map((row) => {
                  const track = filteredTracks[row.index];
                  if (!track) return null;
                  return (
                    <div
                      key={track.id}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${row.size}px`,
                        transform: `translate3d(0, ${row.start}px, 0)`,
                      }}
                    >
                      <TrackRow
                        track={track}
                        index={row.index}
                        compact={libraryViewMode === 'compact-table'}
                        density={rowDensity}
                        isCurrent={currentTrackId === track.id}
                        isPlaying={isPlaying}
                        selected={selectedIds.has(track.id)}
                        selectionMode={selectionMode || selectedIds.size > 0}
                        onToggleSelect={(e) => toggleSelectTrackAt(row.index, e)}
                        onPlay={() => void playOrToggleTrack(track, filteredTracks)}
                        onSeekPlay={(sec) => {
                          const player = usePlayerStore.getState();
                          if (player.currentTrackId === track.id) {
                            player.seek(sec);
                            if (!player.isPlaying) void player.togglePlayPause();
                          } else {
                            void player.playTrack(track, filteredTracks).then(() => {
                              usePlayerStore.getState().seek(sec);
                            });
                          }
                        }}
                        onInfo={() => openSongInfo(track.id)}
                        onCoverPicker={() => openCoverPicker(track.id)}
                        onToggleFavorite={() => toggleFavorite(track.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openContextMenu({ track, x: e.clientX, y: e.clientY });
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div ref={scrollParentRef} className="flex-1 min-h-0 overflow-y-auto p-4">
              <div
                style={{
                  height: `${gridVirtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {gridVirtualizer.getVirtualItems().map((vRow) => {
                  const startIdx = vRow.index * gridCols;
                  const rowTracks = filteredTracks.slice(startIdx, startIdx + gridCols);
                  return (
                    <div
                      key={vRow.index}
                      ref={gridVirtualizer.measureElement}
                      data-index={vRow.index}
                      className="grid gap-4 pb-4"
                      style={{
                        gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translate3d(0, ${vRow.start}px, 0)`,
                      }}
                    >
                      {rowTracks.map((track, offsetIdx) => {
                        const globalIdx = startIdx + offsetIdx;
                        const isCurrent = currentTrackId === track.id;
                        const isSelected = selectedIds.has(track.id);
                        const eraAccent = getEraAccent(track.eraCode);
                        return (
                          <div
                            key={track.id}
                            onClick={(e) => {
                              if (selectionMode || selectedIds.size > 0 || e.shiftKey || e.ctrlKey || e.metaKey) {
                                e.preventDefault();
                                toggleSelectTrackAt(globalIdx, e);
                              }
                            }}
                            onDoubleClick={() => {
                              if (!selectionMode) void playOrToggleTrack(track, filteredTracks);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              openContextMenu({ track, x: e.clientX, y: e.clientY });
                            }}
                            className={`group min-w-0 rounded-2xl p-3 border transition cursor-pointer ${
                              isSelected
                                ? 'bg-[var(--accent)]/15 border-[var(--accent)]/70'
                                : isCurrent
                                  ? 'bg-white/[0.09] border-[var(--accent)]/60'
                                  : 'bg-white/[0.03] hover:bg-white/[0.07] border-[var(--border-subtle)]'
                            }`}
                          >
                            <div
                              className="relative aspect-square rounded-xl overflow-hidden bg-white/[0.06] mb-3 flex items-center justify-center"
                              style={{ boxShadow: 'var(--artwork-shadow)' }}
                            >
                              <TrackCover
                                track={track}
                                iconSize={34}
                                className="w-full h-full object-cover transition group-hover:scale-105"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSelectTrackAt(globalIdx, e);
                                }}
                                className={`absolute top-2 left-2 w-6 h-6 rounded-lg border flex items-center justify-center backdrop-blur-md transition ${
                                  isSelected
                                    ? 'opacity-100 border-[var(--accent)] text-[var(--accent-contrast)]'
                                    : selectionMode || selectedIds.size > 0
                                      ? 'opacity-100 bg-black/55 border-white/40 text-white'
                                      : 'opacity-0 group-hover:opacity-100 bg-black/55 border-white/30 text-white'
                                }`}
                                style={isSelected ? { background: 'var(--accent)' } : undefined}
                                aria-label={isSelected ? 'Deselect track' : 'Select track'}
                              >
                                {isSelected && <Check size={13} strokeWidth={3} />}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void playOrToggleTrack(track, filteredTracks);
                                }}
                                className={`absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full flex items-center justify-center shadow-xl transition ${
                                  isCurrent
                                    ? 'opacity-100 translate-y-0'
                                    : 'opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0'
                                }`}
                                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                                aria-label={isCurrent && isPlaying ? 'Pause' : 'Play'}
                              >
                                {isCurrent && isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleFavorite(track.id);
                                }}
                                className={`absolute top-2 right-2 p-1.5 rounded-full bg-black/55 backdrop-blur-md transition ${
                                  track.isFavorite ? 'opacity-100 text-rose-400' : 'opacity-0 group-hover:opacity-100 text-white/80 hover:text-rose-300'
                                }`}
                                title={track.isFavorite ? 'Remove Favorite' : 'Favorite'}
                              >
                                <Heart size={13} fill={track.isFavorite ? 'currentColor' : 'none'} />
                              </button>
                            </div>

                            <div
                              className={`text-sm font-semibold truncate ${isCurrent ? '' : 'text-white'}`}
                              style={isCurrent ? { color: 'var(--accent)' } : undefined}
                            >
                              {track.title}
                            </div>
                            <div className="flex items-center justify-between gap-2 mt-1">
                              <span className="text-[11px] text-[var(--text-muted)] truncate">{track.artist}</span>
                              {track.eraCode && (
                                <span
                                  className="shrink-0 px-1.5 py-[1px] rounded text-[9px] font-bold"
                                  style={{ background: `${eraAccent}22`, color: eraAccent }}
                                >
                                  {track.eraCode}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between mt-2 text-[10.5px] font-mono text-[var(--text-muted)] gap-1">
                              <div>
                                {typeof track.rating === 'number' && track.rating > 0 && (
                                  <span className="inline-flex items-center gap-0.5 text-amber-400 tabular-nums">
                                    <Star size={10} fill="currentColor" />
                                    {track.rating}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); openSongInfo(track.id); }}
                                  className="p-1 rounded hover:bg-white/10 text-white/80"
                                  title="Song Info"
                                >
                                  <Info size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); openContextMenu({ track, x: e.clientX, y: e.clientY }); }}
                                  className="p-1 rounded hover:bg-white/10 text-white/80"
                                  title="More options"
                                >
                                  <MoreHorizontal size={12} />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          </div>
        </div>
      )}

      {/* Floating Multi-Select Bulk Action Bar */}
      {selectedTracks.length > 0 && (
        <div
          className="vault-popover animate-pop-in fixed left-1/2 -translate-x-1/2 z-[78] flex flex-wrap items-center gap-1.5 px-3 py-2 rounded-2xl shadow-2xl max-w-[94vw]"
          style={{ bottom: 'calc(var(--dock-offset-bottom, 96px) + 14px)' }}
        >
          <span className="px-2 py-1 text-xs font-bold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
            {selectedTracks.length} selected
          </span>

          <button
            type="button"
            onClick={toggleSelectAllVisible}
            className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition whitespace-nowrap"
          >
            {selectedTracks.length === filteredTracks.length ? 'Deselect All' : 'Select All'}
          </button>

          <div className="w-px h-5 bg-[var(--border-subtle)] mx-0.5" />

          <button
            type="button"
            onClick={() => {
              setBulkPopover('none');
              setBatchEditorOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition whitespace-nowrap"
            style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
          >
            <Tags size={13} />
            <span>Batch Edit</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setBulkPopover('none');
              openBatchRename(selectedTracks.map((t) => t.id));
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-[var(--text-primary)] transition whitespace-nowrap"
            title="Batch rename local files using Vault metadata template"
          >
            <FileEdit size={13} style={{ color: 'var(--accent)' }} />
            <span className="hidden sm:inline">Rename Files</span>
          </button>

          {/* Add to Playlist Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setBulkPopover((p) => (p === 'playlist' ? 'none' : 'playlist'))}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-[var(--text-primary)] transition whitespace-nowrap"
            >
              <ListMusic size={13} />
              <span>Playlist</span>
            </button>
            {bulkPopover === 'playlist' && (
              <div className="vault-popover animate-pop-in absolute bottom-full left-0 mb-2 w-56 p-1.5 max-h-60 overflow-y-auto z-10">
                <button
                  type="button"
                  onClick={() => {
                    const pl = createPlaylist(
                      `Selection (${selectedTracks.length})`,
                      '',
                      selectedTracks.map((t) => t.id)
                    );
                    setBulkPopover('none');
                    openPlaylist(pl.id);
                    pushToast('Playlist Created', `${pl.name} · ${selectedTracks.length} tracks`, 'success');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[var(--accent)] hover:bg-white/[0.09]"
                >
                  <Plus size={13} /> New Playlist from Selection
                </button>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                {playlists.length === 0 ? (
                  <div className="px-3 py-2 text-[11px] text-[var(--text-muted)]">No playlists yet</div>
                ) : (
                  playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        for (const t of selectedTracks) addTrackToPlaylist(pl.id, t.id);
                        setBulkPopover('none');
                        pushToast(`Added to ${pl.name}`, `${selectedTracks.length} track(s)`, 'success');
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs text-[var(--text-primary)] hover:bg-white/[0.09] truncate"
                    >
                      {pl.name}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Bulk Rate Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setBulkPopover((p) => (p === 'rating' ? 'none' : 'rating'))}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-[var(--text-primary)] transition whitespace-nowrap"
            >
              <Star size={13} className="text-amber-400" />
              <span>Rate</span>
            </button>
            {bulkPopover === 'rating' && (
              <div className="vault-popover animate-pop-in absolute bottom-full left-0 mb-2 p-3 z-10 flex items-center gap-2">
                <StarRating
                  value={0}
                  size={17}
                  onChange={(next) => {
                    const prevSnapshot = selectedTracks.map((t) => ({ trackId: t.id, patch: { rating: t.rating ?? null } }));
                    batchUpdateTracks(selectedTracks.map((t) => ({ trackId: t.id, patch: { rating: next } })));
                    setBulkPopover('none');
                    useUndoStore.getState().pushUndo(
                      next ? `Rated ${next} ★` : 'Ratings Cleared',
                      `${selectedTracks.length} track(s) updated`,
                      () => useLibraryStore.getState().batchUpdateTracks(prevSnapshot)
                    );
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const prevSnapshot = selectedTracks.map((t) => ({ trackId: t.id, patch: { rating: t.rating ?? null } }));
                    batchUpdateTracks(selectedTracks.map((t) => ({ trackId: t.id, patch: { rating: null } })));
                    setBulkPopover('none');
                    useUndoStore.getState().pushUndo(
                      'Ratings Cleared',
                      `${selectedTracks.length} track(s) updated`,
                      () => useLibraryStore.getState().batchUpdateTracks(prevSnapshot)
                    );
                  }}
                  className="px-2 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[10.5px] text-[var(--text-secondary)]"
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              const allFav = selectedTracks.every((t) => t.isFavorite);
              const prevSnapshot = selectedTracks.map((t) => ({ trackId: t.id, patch: { isFavorite: t.isFavorite } }));
              setFavoriteBulk(
                selectedTracks.map((t) => t.id),
                !allFav
              );
              useUndoStore.getState().pushUndo(
                allFav ? 'Removed from Favorites' : 'Added to Favorites',
                `${selectedTracks.length} track(s)`,
                () => useLibraryStore.getState().batchUpdateTracks(prevSnapshot)
              );
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-[var(--text-primary)] transition whitespace-nowrap"
            title="Toggle Favorite for selected tracks"
          >
            <Heart size={13} className="text-rose-400" />
            <span className="hidden sm:inline">Favorite</span>
          </button>

          <button
            type="button"
            disabled={analyzerRunning}
            onClick={() => {
              void analyzeBatch(selectedTracks, { onlyMissing: false });
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-[var(--text-primary)] transition disabled:opacity-40 whitespace-nowrap"
            title="Analyze BPM & Musical Key for selected tracks"
          >
            <Activity size={13} style={{ color: 'var(--accent)' }} />
            <span className="hidden md:inline">Analyze BPM/Key</span>
          </button>

          <button
            type="button"
            onClick={() => {
              enqueueBatchSeparation(selectedTracks);
              pushToast('Queued for AI Stems', `${selectedTracks.length} track(s) added`, 'info');
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-[var(--text-primary)] transition whitespace-nowrap"
            title="Add selected tracks to AI Stems Queue"
          >
            <Mic2 size={13} className="text-sky-300" />
            <span className="hidden lg:inline">AI Stems</span>
          </button>

          <button
            type="button"
            onClick={clearSelection}
            className="p-1.5 rounded-xl hover:bg-white/[0.12] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition"
            title="Clear selection (Esc)"
            aria-label="Clear selection"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {batchEditorOpen && selectedTracks.length > 0 && (
        <BatchTagEditorModal
          tracks={selectedTracks}
          onClose={() => setBatchEditorOpen(false)}
        />
      )}
    </div>
  );
};
