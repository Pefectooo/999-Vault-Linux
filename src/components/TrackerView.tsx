import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  CalendarClock,
  Search,
  RefreshCw,
  Play,
  Pause,
  Info,
  CheckCircle2,
  X,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from 'lucide-react';
import {
  fetchAllCatalogSongsCached,
  fetchJuiceWrldPersonCredits,
  fetchTrackerSongsPage,
  filterCatalogByDate,
  filterTrackerByMetadataAttribute,
  localTrackToTrackerSong,
} from '../api/juicewrldApi';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';
import { ERA_STATIONS, getEraAccent } from '../constants/eras';
import { normalizeText } from '../utils/fuzzyMatch';
import { TrackCover } from './TrackCover';
import type { AudioTrack, TrackerCatalogSong, TrackStatus } from '../types';

type OwnershipFilter = 'all' | 'in-vault' | 'missing' | 'solo' | 'feat';
type SortMode =
  | 'newest-recorded'
  | 'oldest-recorded'
  | 'newest-leaked'
  | 'oldest-leaked'
  | 'newest-released'
  | 'oldest-released'
  | 'title'
  | 'title-desc'
  | 'era-asc'
  | 'era-desc'
  | 'status-asc'
  | 'status-desc';

const TRACKER_GRID_COLS = 'grid-cols-[minmax(190px,1fr)_76px_minmax(174px,196px)_minmax(174px,196px)_102px_74px]';

const ERA_RANK = new Map<string, number>(
  ERA_STATIONS.flatMap((e, i) => (e.eraCode ? [[e.eraCode.toUpperCase(), i] as const] : []))
);
const STATUS_RANK: Record<string, number> = {
  released: 0,
  leaked: 1,
  session: 2,
  unsurfaced: 3,
};

function statusBadgeStyle(status: TrackStatus) {
  if (status === 'released') return { bg: 'rgba(34,197,94,0.16)', color: '#4ade80', label: 'Released' };
  if (status === 'leaked') return { bg: 'rgba(168,85,247,0.18)', color: '#c084fc', label: 'Leaked' };
  if (status === 'session') return { bg: 'rgba(56,189,248,0.18)', color: '#38bdf8', label: 'Session' };
  return { bg: 'rgba(245,158,11,0.18)', color: '#fbbf24', label: 'Unsurfaced' };
}

export const TrackerView: React.FC = () => {
  const localTracks = useLibraryStore((s) => s.tracks);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const trackerFilter = useUIStore((s) => s.trackerFilter);
  const clearTrackerFilter = useUIStore((s) => s.clearTrackerFilter);

  const [songs, setSongs] = useState<TrackerCatalogSong[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<TrackStatus | 'ALL'>('ALL');
  const [eraFilter, setEraFilter] = useState('ALL');
  const [extraFilter, setExtraFilter] = useState<OwnershipFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('oldest-recorded');

  const isSpecialCreditFilter = Boolean(
    trackerFilter &&
      trackerFilter.kind !== 'era' &&
      trackerFilter.kind !== 'status'
  );

  const localLookup = useMemo(() => {
    const byJwId = new Map<string, AudioTrack>();
    const byNorm = new Map<string, AudioTrack>();
    for (const t of localTracks) {
      if (t.juicewrldId) byJwId.set(t.juicewrldId, t);
      const norm = normalizeText(t.title);
      if (norm) byNorm.set(norm, t);
    }
    return { byJwId, byNorm };
  }, [localTracks]);

  const matchLocal = (s: TrackerCatalogSong): AudioTrack | undefined =>
    localLookup.byJwId.get(s.id) ?? localLookup.byNorm.get(normalizeText(s.title));

  // Sync incoming clickable credit filter from Song Info / Karaoke Credits / Stats / Now Playing
  useEffect(() => {
    if (!trackerFilter) return;
    if (trackerFilter.sortMode) setSortMode(trackerFilter.sortMode);

    if (trackerFilter.kind === 'era') {
      setEraFilter(trackerFilter.value.toUpperCase());
      setStatusFilter('ALL');
      setSearch('');
      return;
    }
    if (trackerFilter.kind === 'status') {
      setStatusFilter(trackerFilter.value as TrackStatus);
      setEraFilter('ALL');
      setSearch('');
      return;
    }

    // Specialized credit / date / metadata filters
    let active = true;
    setLoading(true);
    setHasMore(false);
    setEraFilter('ALL');
    setStatusFilter('ALL');
    setSearch('');
    void (async () => {
      try {
        let result: TrackerCatalogSong[] = [];
        if (
          trackerFilter.kind === 'producer' ||
          trackerFilter.kind === 'engineer' ||
          trackerFilter.kind === 'artist'
        ) {
          result = await fetchJuiceWrldPersonCredits(
            trackerFilter.value,
            trackerFilter.slug,
            trackerFilter.kind === 'artist' ? undefined : trackerFilter.kind
          );
          // Also merge local tracks matching that producer/engineer/artist if not already in result
          const seen = new Set(result.map((r) => r.id));
          const needle = trackerFilter.value.trim().toLowerCase();
          for (const t of localTracks) {
            const match =
              trackerFilter.kind === 'producer'
                ? (t.producers ?? []).some((p) => p.name.toLowerCase() === needle)
                : trackerFilter.kind === 'engineer'
                  ? (t.engineers ?? []).some((p) => p.name.toLowerCase() === needle)
                  : (t.featuredArtists ?? []).some((a) => a.toLowerCase() === needle) ||
                    t.artist.toLowerCase().includes(needle);
            if (match) {
              const id = t.juicewrldId || `local-${t.id}`;
              if (!seen.has(id)) {
                seen.add(id);
                result.push(localTrackToTrackerSong(t));
              }
            }
          }
        } else if (
          trackerFilter.kind === 'recordedDate' ||
          trackerFilter.kind === 'releaseDate' ||
          trackerFilter.kind === 'previewedDate'
        ) {
          const all = await fetchAllCatalogSongsCached();
          result = filterCatalogByDate(all, trackerFilter.value, trackerFilter.kind);
          if (result.length === 0 && trackerFilter.dateText && trackerFilter.dateText !== trackerFilter.value) {
            result = filterCatalogByDate(all, trackerFilter.dateText, trackerFilter.kind);
          }
        } else if (
          trackerFilter.kind === 'location' ||
          trackerFilter.kind === 'project' ||
          trackerFilter.kind === 'bpm' ||
          trackerFilter.kind === 'key' ||
          trackerFilter.kind === 'trackType' ||
          trackerFilter.kind === 'quality'
        ) {
          const all = await fetchAllCatalogSongsCached();
          result = filterTrackerByMetadataAttribute(all, localTracks, trackerFilter.kind, trackerFilter.value);
          // For locations/projects, also merge any juicewrld.io catalog search matches
          if (trackerFilter.kind === 'location' || trackerFilter.kind === 'project') {
            const apiHits = await fetchTrackerSongsPage({ q: trackerFilter.value, limit: 120, offset: 0 }).catch(() => ({
              songs: [] as TrackerCatalogSong[],
            }));
            const seen = new Set(result.map((s) => s.id));
            for (const hit of apiHits.songs) {
              if (!seen.has(hit.id)) {
                seen.add(hit.id);
                result.push(hit);
              }
            }
          }
        }
        if (!active) return;
        setSongs(result);
        setTotal(result.length);
        setOffset(result.length);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackerFilter]);

  const loadPage = async (nextOffset: number, replace: boolean) => {
    if (isSpecialCreditFilter) return;
    setLoading(true);
    try {
      const res = await fetchTrackerSongsPage({
        q: search,
        status: statusFilter,
        era: eraFilter,
        limit: 120,
        offset: nextOffset,
      });
      setSongs((prev) => (replace ? res.songs : [...prev, ...res.songs]));
      setTotal(res.total);
      setOffset(nextOffset + res.songs.length);
      setHasMore(res.hasMore);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isSpecialCreditFilter) return;
    const timer = window.setTimeout(() => {
      void loadPage(0, true);
    }, search ? 260 : 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, statusFilter, eraFilter, isSpecialCreditFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = songs.filter((s) => {
      if (isSpecialCreditFilter) {
        if (eraFilter !== 'ALL' && (s.era ?? '').toUpperCase() !== eraFilter) return false;
        if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
        if (q && !s.title.toLowerCase().includes(q) && !(s.versionLabel ?? '').toLowerCase().includes(q)) {
          return false;
        }
      }
      const local = matchLocal(s);
      if (extraFilter === 'in-vault' && !local) return false;
      if (extraFilter === 'missing' && local) return false;
      const hasFeat = /\b(feat\.?|ft\.?|with)\b/i.test(s.title);
      if (extraFilter === 'solo' && hasFeat) return false;
      if (extraFilter === 'feat' && !hasFeat) return false;
      return true;
    });

    const dateKey = (s: TrackerCatalogSong, field: 'recorded' | 'surfaced' | 'released') =>
      s.dates?.[field]?.date || (sortMode.startsWith('oldest') ? '9999-99-99' : '0000-00-00');

    return [...list].sort((a, b) => {
      switch (sortMode) {
        case 'title':
          return a.title.localeCompare(b.title);
        case 'title-desc':
          return b.title.localeCompare(a.title);
        case 'era-asc': {
          const ra = ERA_RANK.get((a.era ?? '').toUpperCase()) ?? 99;
          const rb = ERA_RANK.get((b.era ?? '').toUpperCase()) ?? 99;
          return ra !== rb ? ra - rb : a.title.localeCompare(b.title);
        }
        case 'era-desc': {
          const ra = ERA_RANK.get((a.era ?? '').toUpperCase()) ?? -1;
          const rb = ERA_RANK.get((b.era ?? '').toUpperCase()) ?? -1;
          return ra !== rb ? rb - ra : a.title.localeCompare(b.title);
        }
        case 'status-asc': {
          const sa = STATUS_RANK[a.status] ?? 9;
          const sb = STATUS_RANK[b.status] ?? 9;
          return sa !== sb ? sa - sb : a.title.localeCompare(b.title);
        }
        case 'status-desc': {
          const sa = STATUS_RANK[a.status] ?? -1;
          const sb = STATUS_RANK[b.status] ?? -1;
          return sa !== sb ? sb - sa : a.title.localeCompare(b.title);
        }
        case 'newest-recorded':
          return dateKey(b, 'recorded').localeCompare(dateKey(a, 'recorded'));
        case 'oldest-recorded':
          return dateKey(a, 'recorded').localeCompare(dateKey(b, 'recorded'));
        case 'newest-leaked':
          return dateKey(b, 'surfaced').localeCompare(dateKey(a, 'surfaced'));
        case 'oldest-leaked':
          return dateKey(a, 'surfaced').localeCompare(dateKey(b, 'surfaced'));
        case 'newest-released':
          return dateKey(b, 'released').localeCompare(dateKey(a, 'released'));
        case 'oldest-released':
          return dateKey(a, 'released').localeCompare(dateKey(b, 'released'));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songs, extraFilter, sortMode, localLookup, isSpecialCreditFilter, search, eraFilter, statusFilter]);

  const toggleColSort = (col: 'title' | 'era' | 'recorded' | 'released' | 'status') => {
    setSortMode((prev) => {
      switch (col) {
        case 'title':
          return prev === 'title' ? 'title-desc' : 'title';
        case 'era':
          return prev === 'era-asc' ? 'era-desc' : 'era-asc';
        case 'recorded':
          return prev === 'oldest-recorded' ? 'newest-recorded' : 'oldest-recorded';
        case 'released':
          return prev === 'newest-released' ? 'oldest-released' : 'newest-released';
        case 'status':
          return prev === 'status-asc' ? 'status-desc' : 'status-asc';
      }
    });
  };

  const renderSortHeader = (
    label: string,
    col: 'title' | 'era' | 'recorded' | 'released' | 'status',
    alignClass = 'justify-start text-left'
  ) => {
    const activeAsc =
      (col === 'title' && sortMode === 'title') ||
      (col === 'era' && sortMode === 'era-asc') ||
      (col === 'recorded' && sortMode === 'oldest-recorded') ||
      (col === 'released' && sortMode === 'oldest-released') ||
      (col === 'status' && sortMode === 'status-asc');
    const activeDesc =
      (col === 'title' && sortMode === 'title-desc') ||
      (col === 'era' && sortMode === 'era-desc') ||
      (col === 'recorded' && sortMode === 'newest-recorded') ||
      (col === 'released' && sortMode === 'newest-released') ||
      (col === 'status' && sortMode === 'status-desc');
    const isActive = activeAsc || activeDesc;
    return (
      <button
        type="button"
        onClick={() => toggleColSort(col)}
        className={`group flex items-center gap-1 uppercase tracking-[0.12em] whitespace-nowrap cursor-pointer transition ${
          isActive ? 'text-white' : 'text-[var(--text-muted)] hover:text-white'
        } ${alignClass}`}
      >
        <span>{label}</span>
        {activeAsc ? (
          <ArrowUp size={11} style={{ color: 'var(--accent)' }} />
        ) : activeDesc ? (
          <ArrowDown size={11} style={{ color: 'var(--accent)' }} />
        ) : (
          <ArrowUpDown size={10} className="opacity-35 group-hover:opacity-80" />
        )}
      </button>
    );
  };

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 58,
    overscan: 10,
  });

  const statusPills: Array<{ id: TrackStatus | 'ALL'; label: string }> = [
    { id: 'ALL', label: 'All Statuses' },
    { id: 'leaked', label: 'Leaked' },
    { id: 'released', label: 'Released' },
    { id: 'unsurfaced', label: 'Unsurfaced / Grails' },
  ];

  const extraPills: Array<{ id: OwnershipFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'in-vault', label: 'In My Vault' },
    { id: 'missing', label: 'Missing From Vault' },
    { id: 'solo', label: 'Solo Only' },
    { id: 'feat', label: 'With Feat.' },
  ];

  const handleClearCreditFilter = () => {
    clearTrackerFilter();
    setEraFilter('ALL');
    setStatusFilter('ALL');
    setSearch('');
  };

  return (
    <div className="flex flex-col h-full min-h-0 px-6 md:px-7 pt-5 pb-4 gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <CalendarClock size={24} style={{ color: 'var(--accent)' }} />
            <span>Chronological Tracker &amp; Timeline</span>
          </h1>
          <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1">
            Live juicewrld.io catalog ({total.toLocaleString()} entries) matched dynamically against your local vault.
          </p>
        </div>
        <button
          type="button"
          onClick={() => (isSpecialCreditFilter ? clearTrackerFilter() : void loadPage(0, true))}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs text-white"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>{isSpecialCreditFilter ? 'Show Full Catalog' : 'Refresh'}</span>
        </button>
      </div>

      {/* Removable Active Credit Filter Banner */}
      {trackerFilter && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/12 animate-pop-in">
          <div className="flex items-center gap-2 text-xs text-white min-w-0">
            <span className="font-semibold" style={{ color: 'var(--accent)' }}>
              Filtered by {trackerFilter.label}
            </span>
            <span className="text-[var(--text-muted)] font-mono">
              ({filtered.length.toLocaleString()} {filtered.length === 1 ? 'entry' : 'entries'})
            </span>
          </div>
          <button
            type="button"
            onClick={handleClearCreditFilter}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white shrink-0 transition"
          >
            <span>Clear</span>
            <X size={12} />
          </button>
        </div>
      )}

      {/* Search + Sort + Era */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chronological tracker..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
          />
        </div>

        <select
          value={eraFilter}
          onChange={(e) => setEraFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-[#141720] border border-[var(--border-subtle)] text-xs text-white outline-none"
        >
          <option value="ALL">All Eras</option>
          {ERA_STATIONS.map((era) => (
            <option key={era.id} value={era.eraCode}>
              {era.shortName}
            </option>
          ))}
        </select>

        <select
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as SortMode)}
          className="px-3 py-2 rounded-xl bg-[#141720] border border-[var(--border-subtle)] text-xs text-white outline-none"
        >
          <option value="oldest-recorded">Oldest Recorded First</option>
          <option value="newest-recorded">Newest Recorded First</option>
          <option value="oldest-released">Oldest Released First</option>
          <option value="newest-released">Newest Released First</option>
          <option value="newest-leaked">Newest Leaked First</option>
          <option value="oldest-leaked">Oldest Leaked First</option>
          <option value="era-asc">Era (Chronological)</option>
          <option value="status-asc">Status (Released → Unsurfaced)</option>
          <option value="title">Title (A–Z)</option>
          <option value="title-desc">Title (Z–A)</option>
        </select>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {statusPills.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setStatusFilter(p.id)}
            className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition ${
              statusFilter === p.id
                ? 'text-[#0a0b0e]'
                : 'bg-white/[0.04] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
            }`}
            style={statusFilter === p.id ? { background: 'var(--accent)', borderColor: 'var(--accent)' } : undefined}
          >
            {p.label}
          </button>
        ))}
        <span className="h-4 w-px bg-white/10 mx-1" />
        {extraPills.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setExtraFilter(p.id)}
            className={`px-3 py-1 rounded-full text-[11px] font-medium border transition ${
              extraFilter === p.id
                ? 'bg-white text-black border-white font-semibold'
                : 'bg-white/[0.04] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Virtualized Table */}
      <div className="flex-1 min-h-0 flex flex-col vault-glass rounded-[var(--radius-ui)] border overflow-x-auto overflow-y-hidden">
        <div className="min-w-[840px] flex-1 min-h-0 flex flex-col">
          <div
            className={`grid ${TRACKER_GRID_COLS} gap-3 items-center pl-4 pr-[22px] py-2.5 border-b border-[var(--border-subtle)] bg-black/25 text-[10.5px] font-semibold`}
          >
            {renderSortHeader('Song', 'title', 'justify-start text-left')}
            {renderSortHeader('Era', 'era', 'justify-center text-center')}
            {renderSortHeader('Recorded', 'recorded', 'justify-start text-left')}
            {renderSortHeader('Released / Leaked', 'released', 'justify-start text-left')}
            {renderSortHeader('Status', 'status', 'justify-center text-center')}
            <span className="text-right uppercase tracking-[0.12em] text-[var(--text-muted)]">Action</span>
          </div>

          <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-1.5 py-1.5">
            {loading && filtered.length === 0 ? (
              <div className="py-16 flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
                <RefreshCw size={18} className="animate-spin" style={{ color: 'var(--accent)' }} />
                <span>Loading filtered tracker results...</span>
              </div>
            ) : filtered.length === 0 && !loading ? (
              <div className="py-16 text-center text-sm text-[var(--text-muted)]">
                No tracker entries match your active filters.
              </div>
            ) : (
              <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
                {virtualizer.getVirtualItems().map((row) => {
                  const s = filtered[row.index];
                  if (!s) return null;
                  const local = matchLocal(s);
                  const badge = statusBadgeStyle(s.status);
                  const eraAccent = getEraAccent(s.era);
                  return (
                    <div
                      key={s.id}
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
                          openContextMenu({
                            trackerSong: { song: s, localTrack: local },
                            x: e.clientX,
                            y: e.clientY,
                          });
                        }}
                        className={`grid ${TRACKER_GRID_COLS} gap-3 items-center px-2.5 h-[54px] rounded-xl hover:bg-white/[0.05] transition cursor-context-menu`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg overflow-hidden bg-white/[0.06] shrink-0">
                            <TrackCover src={s.cover} eraCode={s.era} title={s.title} iconSize={15} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-semibold text-white truncate" title={s.title}>
                                {s.title}
                              </span>
                              {local && (
                                <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold">
                                  <CheckCircle2 size={9} /> In Vault
                                </span>
                              )}
                            </div>
                            {s.versionLabel && (
                              <div className="text-[10.5px] text-[var(--text-muted)] truncate">{s.versionLabel}</div>
                            )}
                          </div>
                        </div>

                        <div className="flex justify-center">
                          {s.era ? (
                            <span
                              className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                              style={{ background: `${eraAccent}22`, color: eraAccent }}
                            >
                              {s.era}
                            </span>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">—</span>
                          )}
                        </div>

                        <span
                          className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] truncate text-left"
                          title={s.dates?.recorded?.text ?? undefined}
                        >
                          {s.dates?.recorded?.text ?? '—'}
                        </span>

                        <span
                          className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] truncate text-left"
                          title={s.dates?.released?.text ?? s.dates?.surfaced?.text ?? undefined}
                        >
                          {s.dates?.released?.text ?? s.dates?.surfaced?.text ?? '—'}
                        </span>

                        <div className="flex justify-center">
                          <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
                            style={{ background: badge.bg, color: badge.color }}
                          >
                            {badge.label}
                          </span>
                        </div>

                        <div className="flex items-center justify-end gap-1">
                          {local && (
                            <button
                              type="button"
                              onClick={() => void playOrToggleTrack(local, localTracks)}
                              className="p-1.5 rounded-lg bg-[var(--accent)]/20 hover:bg-[var(--accent)]/40 text-[var(--accent)]"
                              title={currentTrackId === local.id && isPlaying ? 'Pause local track' : 'Play from local vault'}
                            >
                              {currentTrackId === local.id && isPlaying ? (
                                <Pause size={12} fill="currentColor" />
                              ) : (
                                <Play size={12} fill="currentColor" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => (local ? openSongInfo(local.id) : openCatalogSongInfo(s.id))}
                            className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-[var(--text-secondary)] hover:text-white"
                            title="Open Song Info"
                          >
                            <Info size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {hasMore && !isSpecialCreditFilter && (
              <div className="py-4 flex justify-center">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadPage(offset, false)}
                  className="px-5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-[var(--border-subtle)] text-xs font-semibold text-white disabled:opacity-40"
                >
                  {loading ? 'Loading...' : `Load More (${total - songs.length} remaining)`}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
