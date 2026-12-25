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
} from 'lucide-react';
import { useLibraryStore, type LibrarySortKey } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { ERA_STATIONS, getEraAccent } from '../constants/eras';
import { TrackRow } from './TrackRow';
import { TrackCover } from './TrackCover';
import { formatDuration } from '../utils/format';
import { computeResponsiveGridMetrics } from '../utils/gridLayout';
import {
  buildSmartPlaylistRulesFromFilter,
  countActiveSmartFilters,
  DEFAULT_SMART_FILTER,
  extractUniqueMusicalKeys,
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
  const sortKey = useLibraryStore((s) => s.sortKey);
  const sortDir = useLibraryStore((s) => s.sortDir);

  const setSearchQuery = useLibraryStore((s) => s.setSearchQuery);
  const setEraFilter = useLibraryStore((s) => s.setEraFilter);
  const setStatusFilter = useLibraryStore((s) => s.setStatusFilter);
  const setSort = useLibraryStore((s) => s.setSort);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const addFoldersAndScan = useLibraryStore((s) => s.addFoldersAndScan);
  const rescanLibrary = useLibraryStore((s) => s.rescanLibrary);
  const cancelScan = useLibraryStore((s) => s.cancelScan);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const setShuffle = usePlayerStore((s) => s.setShuffle);

  const exportTracksAsM3u8 = usePlaylistStore((s) => s.exportTracksAsM3u8);
  const importPlaylistM3u8 = usePlaylistStore((s) => s.importPlaylistM3u8);
  const createSmartPlaylist = usePlaylistStore((s) => s.createSmartPlaylist);
  const cacheEntries = useStemsStore((s) => s.cacheEntries);
  const refreshCacheEntries = useStemsStore((s) => s.refreshCacheEntries);

  const libraryViewMode = useThemeStore((s) => s.layout.libraryViewMode);
  const rowDensity = useThemeStore((s) => s.layout.rowDensity);
  const uiScalePct = useThemeStore((s) => s.layout.uiScalePct);
  const setLayoutConfig = useThemeStore((s) => s.setLayoutConfig);

  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const pushToast = useUIStore((s) => s.pushToast);

  const [smartFilterOpen, setSmartFilterOpen] = useState(false);
  const [smartFilter, setSmartFilter] = useState<LibrarySmartFilterState>(DEFAULT_SMART_FILTER);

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
    const name = parts.length > 0 ? `Smart · ${parts.join(' · ')}` : 'Moja Smart Playlista';
    const pl = createSmartPlaylist(name, 'Utworzono z inteligentnych filtrów biblioteki', rules);
    openPlaylist(pl.id);
    pushToast('Zapisano Smart Playlistę', pl.name, 'success');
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
        t.producers.some((p) => p.name.toLowerCase().includes(q))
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
          className="px-3 py-2 rounded-xl bg-[#141720] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] outline-none"
        >
          <option value="ALL">All Eras</option>
          {ERA_STATIONS.map((era) => (
            <option key={era.id} value={era.eraCode}>
              {era.shortName} ({era.dateSpan})
            </option>
          ))}
          <option value="UNTAGGED">Untagged</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-[#141720] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] outline-none"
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
          <span>Filtry</span>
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
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Tonacja</span>
              <select
                value={smartFilter.musicalKey}
                onChange={(e) => setSmartFilter((p) => ({ ...p, musicalKey: e.target.value }))}
                className="px-2.5 py-1 rounded-lg bg-[#141720] border border-white/[0.1] text-xs text-white outline-none"
              >
                <option value="ALL">Wszystkie tonacje</option>
                {musicalKeyOptions.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label} ({k.count})
                  </option>
                ))}
              </select>
            </div>

            {/* Quality Tier */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Jakość</span>
              <select
                value={smartFilter.quality}
                onChange={(e) => setSmartFilter((p) => ({ ...p, quality: e.target.value as QualityFilter }))}
                className="px-2.5 py-1 rounded-lg bg-[#141720] border border-white/[0.1] text-xs text-white outline-none"
              >
                <option value="ALL">Dowolna jakość</option>
                <option value="lossless">Lossless (FLAC / WAV)</option>
                <option value="320k">Wysoka (320 kbps)</option>
                <option value="low">Standard / Niska (&lt;300k)</option>
              </select>
            </div>
          </div>

          {/* Audit Toggles + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'missing-cover', label: 'Bez okładki' },
                  { id: 'missing-lyrics', label: 'Bez .LRC' },
                  { id: 'untagged', label: 'Bez tagów' },
                  { id: 'has-stems', label: 'Ma AI Stems' },
                  { id: 'has-cues', label: 'Ma Cue' },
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
                  onClick={() => setSmartFilter(DEFAULT_SMART_FILTER)}
                  className="px-2.5 py-1 rounded-lg text-[11px] text-white/60 hover:text-white hover:bg-white/[0.08] transition"
                >
                  Wyczyść filtry
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveAsSmartPlaylist}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-[11px] font-semibold text-white transition whitespace-nowrap"
              >
                <Sparkles size={12} style={{ color: 'var(--accent)' }} />
                Zapisz jako Smart Playlistę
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
                ? 'grid-cols-[36px_minmax(0,1fr)_90px_68px_112px]'
                : 'grid-cols-[40px_minmax(180px,2.4fr)_minmax(110px,1.25fr)_90px_62px_116px]'
            }`}>
              <span className="text-[11px] text-[var(--text-muted)] text-center font-mono">#</span>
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
                        onPlay={() => void playOrToggleTrack(track, filteredTracks)}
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
                      {rowTracks.map((track) => {
                        const isCurrent = currentTrackId === track.id;
                        const eraAccent = getEraAccent(track.eraCode);
                        return (
                          <div
                            key={track.id}
                            onDoubleClick={() => void playOrToggleTrack(track, filteredTracks)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              openContextMenu({ track, x: e.clientX, y: e.clientY });
                            }}
                            className={`group min-w-0 rounded-2xl p-3 border transition cursor-pointer ${
                              isCurrent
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
                            <div className="flex items-center justify-end mt-2 text-[10.5px] font-mono text-[var(--text-muted)] gap-1">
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
    </div>
  );
};
