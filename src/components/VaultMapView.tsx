import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronRight,
  Compass,
  ExternalLink,
  Headphones,
  LayoutGrid,
  Map as MapIcon,
  Maximize2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { fetchAllCatalogSongsCached } from '../api/juicewrldApi';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStatsStore } from '../stores/useStatsStore';
import { useGamesStore } from '../stores/useGamesStore';
import { useUIStore } from '../stores/useUIStore';
import { computeCollectorBadges, computeVaultCompletion } from '../utils/vaultExplorer';
import {
  buildVaultConstellationGraph,
  normalizeVaultEraCode,
  type ConstellationNode,
  type VaultMapLens,
} from '../utils/vaultConstellation';
import { formatDuration } from '../utils/format';
import type { AudioTrack, TrackerCatalogSong, TrackStatus } from '../types';

type MissingStatusFilter = 'all' | 'released' | 'leaked' | 'unsurfaced';
type MapDisplayMode = 'constellation' | 'grid';

const LENS_OPTIONS: Array<{ id: VaultMapLens; label: string; color: string }> = [
  { id: 'all', label: 'All Archive', color: '#e4e4e7' },
  { id: 'owned', label: 'Owned', color: '#34d399' },
  { id: 'missing', label: 'Missing', color: '#a78bfa' },
  { id: 'unsurfaced', label: 'Unsurfaced Grails', color: '#fbbf24' },
];

export const VaultMapView: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const totalSeconds = useStatsStore((s) => s.totalSeconds);
  const totalPlays = useStatsStore((s) => s.totalPlays);
  const trackPlays = useStatsStore((s) => s.trackPlays);
  const gamesStats = useGamesStore((s) => s.stats);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);
  const pushToast = useUIStore((s) => s.pushToast);

  const [catalogSongs, setCatalogSongs] = useState<TrackerCatalogSong[]>([]);
  const [loading, setLoading] = useState(true);
  const [displayMode, setDisplayMode] = useState<MapDisplayMode>('constellation');
  const [lens, setLens] = useState<VaultMapLens>('all');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [mapSearch, setMapSearch] = useState('');

  // Inspector sub-filters
  const [inspectorTab, setInspectorTab] = useState<'local' | 'missing'>('local');
  const [missingStatus, setMissingStatus] = useState<MissingStatusFilter>('all');
  const [inspectorSearch, setInspectorSearch] = useState('');

  // Interactive SVG Pan & Zoom transform state
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(null);
  const didDragMoveRef = useRef(false);
  const mapContainerRef = useRef<HTMLElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const songs = await fetchAllCatalogSongsCached();
      setCatalogSongs(songs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, []);

  const completion = useMemo(
    () => computeVaultCompletion(tracks, catalogSongs),
    [tracks, catalogSongs]
  );

  const badges = useMemo(
    () =>
      computeCollectorBadges(
        tracks,
        { totalSeconds, totalPlays },
        gamesStats,
        completion
      ),
    [tracks, totalSeconds, totalPlays, gamesStats, completion]
  );

  const graph = useMemo(
    () =>
      buildVaultConstellationGraph({
        completion,
        tracks,
        trackPlays,
        lens,
      }),
    [completion, tracks, trackPlays, lens]
  );

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes]
  );

  const selectedNode = useMemo(
    () => (selectedNodeId ? nodeById.get(selectedNodeId) ?? null : null),
    [selectedNodeId, nodeById]
  );

  const selectedEra = useMemo(() => {
    if (!selectedNode || selectedNode.kind !== 'era' || !selectedNode.eraCode) return null;
    return completion.eras.find((e) => e.eraCode === selectedNode.eraCode) ?? null;
  }, [selectedNode, completion.eras]);

  // Local tracks belonging to the selected Era or Producer node
  const selectedNodeLocalTracks = useMemo<AudioTrack[]>(() => {
    if (!selectedNode) return [];
    if (selectedNode.kind === 'era' && selectedNode.eraCode) {
      return tracks.filter((t) => normalizeVaultEraCode(t.eraCode) === selectedNode.eraCode);
    }
    if (selectedNode.kind === 'producer' && selectedNode.producerName) {
      const target = selectedNode.producerName.toLowerCase();
      return tracks.filter((t) =>
        (t.producers ?? []).some((p) => p.name.trim().toLowerCase() === target)
      );
    }
    return [];
  }, [selectedNode, tracks]);

  const selectedNodeUnheardTracks = useMemo<AudioTrack[]>(
    () => selectedNodeLocalTracks.filter((t) => (trackPlays[t.id] ?? 0) === 0),
    [selectedNodeLocalTracks, trackPlays]
  );

  // Auto-switch inspector tab sensibly when picking a node
  const selectNode = useCallback(
    (node: ConstellationNode | null) => {
      setSelectedNodeId(node ? node.id : null);
      setInspectorSearch('');
      setMissingStatus(lens === 'unsurfaced' ? 'unsurfaced' : 'all');
      if (node) {
        if (node.kind === 'era') {
          setInspectorTab(node.localCount > 0 && lens !== 'missing' && lens !== 'unsurfaced' ? 'local' : 'missing');
        } else {
          setInspectorTab('local');
        }
      }
    },
    [lens]
  );

  // Search matches across Constellation nodes
  const searchMatchedIds = useMemo(() => {
    const q = mapSearch.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<string>();
    for (const n of graph.nodes) {
      if (
        n.label.toLowerCase().includes(q) ||
        n.shortLabel.toLowerCase().includes(q) ||
        (n.eraCode ?? '').toLowerCase().includes(q)
      ) {
        set.add(n.id);
      }
    }
    return set;
  }, [graph.nodes, mapSearch]);

  const focusNodeInCamera = (node: ConstellationNode) => {
    const targetZoom = 1.45;
    setZoom(targetZoom);
    setPan({
      x: (graph.width / 2 - node.x) * targetZoom,
      y: (graph.height / 2 - node.y) * targetZoom,
    });
    selectNode(node);
  };

  const resetCamera = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const adjustZoom = (delta: number) => {
    setZoom((prev) => Math.max(0.65, Math.min(2.2, Math.round((prev + delta) * 100) / 100)));
  };

  // Capture wheel events natively with passive: false so scrolling over the map
  // exclusively zooms the constellation and never scrolls the outer Vault Map view.
  useEffect(() => {
    if (displayMode !== 'constellation') return;
    const container = mapContainerRef.current;
    if (!container) return;

    const handleNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY === 0) return;

      const clampedDelta = Math.max(-140, Math.min(140, e.deltaY));
      const step =
        Math.abs(e.deltaY) >= 50
          ? e.deltaY > 0
            ? -0.14
            : 0.14
          : -(clampedDelta / 100) * 0.18;

      setZoom((prev) => Math.max(0.65, Math.min(2.2, prev + step)));
    };

    container.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleNativeWheel);
    };
  }, [displayMode]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    setDragging(true);
    didDragMoveRef.current = false;
    dragOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging || !dragOriginRef.current || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = graph.width / Math.max(1, rect.width);
    const scaleY = graph.height / Math.max(1, rect.height);
    const dx = (e.clientX - dragOriginRef.current.clientX) * scaleX;
    const dy = (e.clientY - dragOriginRef.current.clientY) * scaleY;
    if (Math.hypot(dx, dy) > 4) didDragMoveRef.current = true;
    setPan({
      x: Math.max(-520, Math.min(520, dragOriginRef.current.panX + dx)),
      y: Math.max(-320, Math.min(320, dragOriginRef.current.panY + dy)),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragOriginRef.current = null;
  };

  const handlePlayNodeTracks = (mode: 'all' | 'unheard') => {
    if (!selectedNode) return;
    const list = mode === 'unheard' ? selectedNodeUnheardTracks : selectedNodeLocalTracks;
    if (list.length === 0) {
      pushToast(
        mode === 'unheard' ? 'No Unheard Local Cuts' : 'No Local Tracks Found',
        mode === 'unheard'
          ? `Every local track in ${selectedNode.shortLabel} has already been played.`
          : `Import or auto-tag tracks for ${selectedNode.shortLabel} to play directly from the map.`,
        'warning'
      );
      return;
    }
    void playTrack(list[0]!, list);
    pushToast(
      mode === 'unheard'
        ? `Playing Unheard · ${selectedNode.shortLabel}`
        : `Playing ${selectedNode.shortLabel}`,
      `${list.length} local track${list.length === 1 ? '' : 's'} queued.`,
      'info'
    );
  };

  const filteredLocalTracks = useMemo(() => {
    const q = inspectorSearch.trim().toLowerCase();
    return selectedNodeLocalTracks.filter((t) => {
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.producers ?? []).some((p) => p.name.toLowerCase().includes(q))
      );
    });
  }, [selectedNodeLocalTracks, inspectorSearch]);

  const filteredMissingSongs = useMemo(() => {
    if (!selectedEra) return [];
    const q = inspectorSearch.trim().toLowerCase();
    return selectedEra.missingSongs.filter((s) => {
      if (missingStatus !== 'all' && s.status !== missingStatus) return false;
      if (q && !s.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [selectedEra, missingStatus, inspectorSearch]);

  const activeFocusId = hoveredNodeId ?? selectedNodeId;
  const activeFocusNode = activeFocusId ? nodeById.get(activeFocusId) ?? null : null;
  const activeConnectedSet = useMemo(() => {
    if (!activeFocusNode) return null;
    return new Set([activeFocusNode.id, ...activeFocusNode.connectedNodeIds]);
  }, [activeFocusNode]);

  const unlockedCount = badges.filter((b) => b.unlocked).length;

  const statusTextColor = (status: TrackStatus): string => {
    if (status === 'released') return 'text-emerald-400';
    if (status === 'leaked') return 'text-violet-400';
    if (status === 'unsurfaced') return 'text-amber-400';
    return 'text-white/50';
  };

  return (
    <div className="h-full overflow-y-auto px-6 md:px-8 pt-6 pb-14 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.18em] text-[var(--text-muted)]">
            <MapIcon size={13} style={{ color: 'var(--accent)' }} />
            <span>Vault Constellation Map</span>
          </div>
          <h1 className="mt-1 text-2xl md:text-3xl font-bold tracking-tight text-white">
            Era &amp; Producer Archive Constellation
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Live interactive map comparing your local Vault library against the full juicewrld.io discography.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadCatalog()}
          disabled={loading}
          className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.05] px-4 py-2 text-xs font-semibold text-white/85 transition hover:bg-white/[0.1] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw size={13.5} className={loading ? 'animate-spin' : ''} />
          <span>{loading ? 'Syncing Catalog...' : 'Refresh Catalog'}</span>
        </button>
      </div>

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="vault-glass rounded-2xl border border-white/[0.08] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            Obtainable Coverage
          </div>
          <div className="mt-1.5 font-mono text-2xl md:text-3xl font-bold text-white tabular-nums">
            {completion.obtainablePercent}%
          </div>
          <div className="mt-1 text-xs text-white/50 tabular-nums">
            {completion.releasedOwned + completion.leakedOwned} / {completion.obtainableCatalogCount} leaked &amp; released
          </div>
        </div>

        <div className="vault-glass rounded-2xl border border-white/[0.08] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            Released Discography
          </div>
          <div className="mt-1.5 font-mono text-2xl md:text-3xl font-bold text-emerald-400 tabular-nums">
            {completion.releasedOwned}
            <span className="text-sm font-normal text-white/35"> / {completion.releasedTotal}</span>
          </div>
          <div className="mt-1 text-xs text-white/50">
            Official singles, albums &amp; SoundCloud
          </div>
        </div>

        <div className="vault-glass rounded-2xl border border-white/[0.08] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            Leaked Vault
          </div>
          <div className="mt-1.5 font-mono text-2xl md:text-3xl font-bold text-violet-400 tabular-nums">
            {completion.leakedOwned}
            <span className="text-sm font-normal text-white/35"> / {completion.leakedTotal}</span>
          </div>
          <div className="mt-1 text-xs text-white/50 tabular-nums">
            {completion.unsurfacedTotal} unsurfaced grails tracked
          </div>
        </div>

        <div className="vault-glass rounded-2xl border border-white/[0.08] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            Collector Milestones
          </div>
          <div className="mt-1.5 font-mono text-2xl md:text-3xl font-bold text-white tabular-nums">
            {unlockedCount}
            <span className="text-sm font-normal text-white/35"> / {badges.length}</span>
          </div>
          <div className="mt-1 text-xs text-white/50">
            Computed from live vault &amp; stats
          </div>
        </div>
      </div>

      {/* Interactive Map Control Bar: Status Lens + Search Jump + Mode & Zoom */}
      <div className="vault-glass rounded-2xl border border-white/[0.08] p-3 flex flex-wrap items-center justify-between gap-3">
        {/* Status Lens Filter */}
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-black/30 border border-white/[0.07]">
          {LENS_OPTIONS.map((opt) => {
            const active = lens === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLens(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                  active
                    ? 'bg-white/[0.14] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: opt.color }}
                />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search & Mode Controls */}
        <div className="flex flex-wrap items-center gap-2.5 flex-1 justify-end min-w-[240px]">
          <div className="relative flex-1 max-w-[230px]">
            <Search
              size={13}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40"
            />
            <input
              type="text"
              value={mapSearch}
              onChange={(e) => setMapSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchMatchedIds && searchMatchedIds.size > 0) {
                  const firstId = Array.from(searchMatchedIds)[0]!;
                  const hit = nodeById.get(firstId);
                  if (hit) focusNodeInCamera(hit);
                }
              }}
              placeholder="Find era or producer..."
              className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-black/30 border border-white/[0.09] text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-[var(--accent)]"
            />
            {mapSearch && (
              <button
                type="button"
                onClick={() => setMapSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
                aria-label="Clear map search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-black/30 border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setDisplayMode('constellation')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                displayMode === 'constellation'
                  ? 'bg-white/[0.15] text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <Compass size={13} />
              <span>Constellation</span>
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('grid')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                displayMode === 'grid'
                  ? 'bg-white/[0.15] text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <LayoutGrid size={13} />
              <span>Grid</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Map Stage: Constellation Canvas OR Grid View */}
      {displayMode === 'constellation' ? (
        <section
          ref={mapContainerRef}
          className="relative rounded-2xl border border-white/[0.09] bg-[#08090f] overflow-hidden overscroll-contain shadow-2xl"
        >
          {/* Subtle Ambient Radial Nebulae */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 22% 35%, rgba(139,92,246,0.14), transparent 52%), radial-gradient(circle at 78% 65%, rgba(245,158,11,0.12), transparent 50%)',
            }}
          />

          {/* Floating Zoom Controls (Top-Right) */}
          <div className="absolute top-3.5 right-3.5 z-20 flex items-center gap-1 p-1 rounded-xl bg-[#0d1018]/90 border border-white/[0.10] backdrop-blur-md">
            <button
              type="button"
              onClick={() => adjustZoom(-0.2)}
              title="Zoom out"
              className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition"
            >
              <ZoomOut size={14} />
            </button>
            <span className="px-1.5 text-[11px] font-mono tabular-nums text-white/75 min-w-[44px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => adjustZoom(0.2)}
              title="Zoom in"
              className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition"
            >
              <ZoomIn size={14} />
            </button>
            <button
              type="button"
              onClick={resetCamera}
              title="Reset camera view"
              className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition border-l border-white/[0.08] ml-0.5 pl-2"
            >
              <Maximize2 size={13} />
            </button>
          </div>

          {/* Interactive SVG Constellation Canvas */}
          <svg
            ref={svgRef}
            viewBox={`0 0 ${graph.width} ${graph.height}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onDoubleClick={resetCamera}
            className={`w-full h-[470px] md:h-[540px] select-none touch-none ${
              dragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
            aria-label="Interactive Era and Producer Vault Constellation"
          >
            <defs>
              <filter id="star-glow" x="-60%" y="-60%" width="220%" height="220%">
                <feGaussianBlur stdDeviation="4.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Camera Transform Group */}
            <g
              transform={`translate(${graph.width / 2 + pan.x}, ${graph.height / 2 + pan.y}) scale(${zoom}) translate(${-graph.width / 2}, ${-graph.height / 2})`}
            >
              {/* Deep Space Starfield */}
              {graph.stars.map((s, i) => (
                <circle
                  key={i}
                  cx={s.x}
                  cy={s.y}
                  r={s.r}
                  fill="#ffffff"
                  opacity={s.opacity}
                />
              ))}

              {/* Subtle Orbit Guide Lines */}
              <line
                x1={60}
                y1={92}
                x2={graph.width - 60}
                y2={92}
                stroke="rgba(255,255,255,0.035)"
                strokeDasharray="4 8"
              />
              <line
                x1={60}
                y1={548}
                x2={graph.width - 60}
                y2={548}
                stroke="rgba(255,255,255,0.035)"
                strokeDasharray="4 8"
              />

              {/* Constellation Connection Threads */}
              {graph.edges.map((edge) => {
                const a = nodeById.get(edge.fromId);
                const b = nodeById.get(edge.toId);
                if (!a || !b) return null;

                const isHighlighted =
                  activeFocusId !== null &&
                  (edge.fromId === activeFocusId || edge.toId === activeFocusId);
                const isDimmed = activeFocusId !== null && !isHighlighted;

                if (edge.kind === 'timeline') {
                  const midX = (a.x + b.x) / 2;
                  const pathD = `M ${a.x} ${a.y} C ${midX} ${a.y}, ${midX} ${b.y}, ${b.x} ${b.y}`;
                  return (
                    <path
                      key={edge.id}
                      d={pathD}
                      fill="none"
                      stroke={isHighlighted ? '#ffffff' : 'rgba(255,255,255,0.18)'}
                      strokeWidth={isHighlighted ? 2.2 : 1.3}
                      strokeDasharray={isHighlighted ? undefined : '5 5'}
                      opacity={isDimmed ? 0.16 : 0.72}
                    />
                  );
                }

                // Era <-> Producer graceful curved filament
                const ctrlY = a.y < b.y ? a.y + (b.y - a.y) * 0.45 : a.y - (a.y - b.y) * 0.45;
                const pathD = `M ${a.x} ${a.y} Q ${a.x} ${ctrlY}, ${b.x} ${b.y}`;
                return (
                  <path
                    key={edge.id}
                    d={pathD}
                    fill="none"
                    stroke={edge.accent}
                    strokeWidth={isHighlighted ? 2.2 : 0.9 + edge.weight * 0.25}
                    opacity={
                      isHighlighted
                        ? 0.9
                        : isDimmed
                          ? 0.05
                          : a.lensActive && b.lensActive
                            ? 0.24
                            : 0.07
                    }
                  />
                );
              })}

              {/* Star & Satellite Nodes */}
              {graph.nodes.map((node) => {
                const isSelected = selectedNodeId === node.id;
                const isHovered = hoveredNodeId === node.id;
                const isSearchHit = searchMatchedIds ? searchMatchedIds.has(node.id) : true;
                const isConnected = activeConnectedSet ? activeConnectedSet.has(node.id) : true;

                const dimmed =
                  (!node.lensActive && !isSelected && !isHovered) ||
                  (searchMatchedIds !== null && !isSearchHit) ||
                  (activeConnectedSet !== null && !isConnected);

                const ringRadius = node.radius + 6;
                const ringCirc = 2 * Math.PI * ringRadius;
                const ringPct =
                  lens === 'unsurfaced'
                    ? node.unsurfacedCount > 0
                      ? Math.min(100, 20 + node.unsurfacedCount * 2)
                      : 0
                    : lens === 'missing'
                      ? node.totalCount > 0
                        ? Math.round((node.missingObtainableCount / node.totalCount) * 100)
                        : 0
                      : node.coveragePct;
                const ringOffset = ringCirc * (1 - Math.max(0, Math.min(100, ringPct)) / 100);
                const ringColor =
                  lens === 'unsurfaced'
                    ? '#fbbf24'
                    : lens === 'missing'
                      ? '#a78bfa'
                      : lens === 'owned'
                        ? '#34d399'
                        : node.accent;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    opacity={dimmed ? 0.24 : 1}
                    style={{ cursor: 'pointer', transition: 'opacity 180ms ease' }}
                    onMouseEnter={() => setHoveredNodeId(node.id)}
                    onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (didDragMoveRef.current) return;
                      selectNode(isSelected ? null : node);
                    }}
                  >
                    {node.kind === 'era' ? (
                      <>
                        {/* Selection / Hover Halo */}
                        {(isSelected || isHovered || (searchMatchedIds !== null && isSearchHit)) && (
                          <circle
                            r={ringRadius + 7}
                            fill="none"
                            stroke={ringColor}
                            strokeWidth="1.5"
                            opacity="0.65"
                            filter="url(#star-glow)"
                          />
                        )}

                        {/* Background Coverage Track */}
                        <circle
                          r={ringRadius}
                          fill="rgba(10,12,20,0.88)"
                          stroke="rgba(255,255,255,0.12)"
                          strokeWidth="2.5"
                        />

                        {/* Active Coverage Arc */}
                        {ringPct > 0 && (
                          <circle
                            r={ringRadius}
                            fill="none"
                            stroke={ringColor}
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeDasharray={ringCirc}
                            strokeDashoffset={ringOffset}
                            transform="rotate(-90)"
                            filter="url(#star-glow)"
                          />
                        )}

                        {/* Luminous Star Core */}
                        <circle
                          r={node.radius}
                          fill={`${node.accent}2e`}
                          stroke={node.accent}
                          strokeWidth={isSelected ? 2.5 : 1.5}
                        />
                        <circle
                          r={Math.max(4, Math.round(node.radius * 0.34))}
                          fill={node.accent}
                          filter="url(#star-glow)"
                        />

                        {/* Era Short Label & Lens Stat */}
                        <text
                          y={ringRadius + 18}
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="12"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {node.shortLabel}
                        </text>
                        <text
                          y={ringRadius + 32}
                          textAnchor="middle"
                          fill="rgba(255,255,255,0.58)"
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {node.lensCaption}
                        </text>
                      </>
                    ) : (
                      <>
                        {/* Producer Satellite Diamond Node */}
                        {(isSelected || isHovered) && (
                          <circle
                            r={node.radius + 7}
                            fill="none"
                            stroke={node.accent}
                            strokeWidth="1.5"
                            opacity="0.7"
                            filter="url(#star-glow)"
                          />
                        )}
                        <polygon
                          points={`0,${-node.radius} ${node.radius},0 0,${node.radius} ${-node.radius},0`}
                          fill={node.localCount > 0 ? `${node.accent}44` : 'rgba(20,23,34,0.92)'}
                          stroke={node.accent}
                          strokeWidth={isSelected ? 2.2 : 1.4}
                        />
                        <circle r={3} fill={node.accent} />
                        <text
                          y={node.y < 300 ? -node.radius - 9 : node.radius + 15}
                          textAnchor="middle"
                          fill="#f4f4f5"
                          fontSize="11"
                          fontWeight="600"
                          fontFamily="Inter, system-ui, sans-serif"
                        >
                          {node.label}
                        </text>
                        <text
                          y={node.y < 300 ? -node.radius - 21 : node.radius + 27}
                          textAnchor="middle"
                          fill="rgba(255,255,255,0.48)"
                          fontSize="9.5"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {node.lensCaption}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Floating Bottom-Left Legend Strip */}
          <div className="pointer-events-none absolute bottom-3.5 left-4 z-10 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-white/55 bg-[#0a0c13]/80 border border-white/[0.08] px-3 py-1.5 rounded-xl backdrop-blur-md">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border-2 border-[var(--accent)]" />
              <span>12 Era Stars (ring = progress)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rotate-45 bg-sky-400" />
              <span>Producer Satellites</span>
            </span>
            <span className="hidden sm:inline text-white/40">
              Drag to pan · Scroll to zoom · Click any node to play or inspect
            </span>
          </div>
        </section>
      ) : (
        /* Classic Grid View (Preserved & Upgraded) */
        <section className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {completion.eras.map((era) => {
              const nodeId = `era:${era.eraCode}`;
              const node = nodeById.get(nodeId);
              const isSelected = selectedNodeId === nodeId;
              const missingObtainable = era.missingSongs.filter(
                (s) => s.status === 'released' || s.status === 'leaked'
              ).length;
              const dimmed =
                (lens === 'owned' && era.ownedCount === 0 && era.localCount === 0) ||
                (lens === 'missing' && missingObtainable === 0) ||
                (lens === 'unsurfaced' && era.unsurfacedCount === 0);

              return (
                <button
                  key={era.eraCode}
                  type="button"
                  onClick={() => node && selectNode(isSelected ? null : node)}
                  className={`group rounded-2xl border p-4 text-left transition ${
                    isSelected
                      ? 'border-white/35 bg-white/[0.08]'
                      : dimmed
                        ? 'border-white/[0.05] bg-white/[0.015] opacity-45 hover:opacity-80'
                        : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold" style={{ color: era.accent }}>
                          {era.shortName}
                        </span>
                        <span className="text-[11px] text-white/40">{era.dateSpan}</span>
                      </div>
                      <div className="mt-0.5 truncate text-sm font-semibold text-white">
                        {era.name}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-lg font-bold text-white tabular-nums">
                        {era.obtainablePercent}%
                      </div>
                      <div className="text-[10.5px] font-mono text-white/45 tabular-nums">
                        {era.ownedCount}/{era.totalCount || era.localCount}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(era.obtainablePercent > 0 ? 3 : 0, era.obtainablePercent)}%`,
                        backgroundColor: era.accent,
                      }}
                    />
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-white/50 tabular-nums">
                    <span>
                      Rel {era.releasedOwned}/{era.releasedTotal} · Leak {era.leakedOwned}/{era.leakedTotal} · Grails{' '}
                      {era.unsurfacedCount}
                    </span>
                    <ChevronRight
                      size={13}
                      className={`transition-transform ${isSelected ? 'rotate-90 text-white' : 'text-white/35 group-hover:translate-x-0.5'}`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Selected Node Inspector Panel (Quick Play Era / Producer + Play Unheard + Owned & Missing Catalog) */}
      {selectedNode && (
        <section className="vault-glass rounded-2xl border border-white/[0.12] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ background: selectedNode.accent }}
                />
                <span className="text-[11px] font-mono uppercase tracking-wider text-white/55">
                  {selectedNode.kind === 'era' ? 'Era Star Node' : 'Producer Satellite'}
                </span>
                <span className="text-xs font-mono text-white/40">· {selectedNode.sublabel}</span>
              </div>
              <h2 className="text-lg font-bold text-white mt-0.5">{selectedNode.label}</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                {selectedNodeLocalTracks.length} local tracks · {selectedNodeUnheardTracks.length} unheard
                {selectedEra
                  ? ` · ${selectedEra.missingSongs.length} catalog entries not matched locally · ${selectedEra.unsurfacedCount} unsurfaced grails`
                  : selectedNode.isCanonicalFallback
                    ? ' · Canonical studio collaborator (Auto-Tag your Vault to match local credits)'
                    : ''}
              </p>
            </div>

            {/* Direct Playback & Tracker Actions */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handlePlayNodeTracks('all')}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 transition hover:brightness-110 whitespace-nowrap"
                style={{ background: selectedNode.accent }}
              >
                <Play size={12.5} fill="currentColor" />
                <span>
                  Play {selectedNode.kind === 'era' ? selectedNode.shortLabel : 'Producer'} ({selectedNodeLocalTracks.length})
                </span>
              </button>

              <button
                type="button"
                onClick={() => handlePlayNodeTracks('unheard')}
                className="px-3 py-2 rounded-xl text-xs font-semibold bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.10] text-white flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <Sparkles size={12.5} className="text-amber-300" />
                <span>Play Unheard ({selectedNodeUnheardTracks.length})</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  openTrackerWithFilter(
                    selectedNode.kind === 'era'
                      ? {
                          kind: 'era',
                          label: `Era: ${selectedNode.label}`,
                          value: selectedNode.eraCode ?? selectedNode.shortLabel,
                        }
                      : {
                          kind: 'producer',
                          label: `Producer: ${selectedNode.label}`,
                          value: selectedNode.producerName ?? selectedNode.label,
                        }
                  )
                }
                className="px-3 py-2 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.10] border border-white/[0.08] text-white/85 flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <ExternalLink size={12.5} />
                <span>Open in Tracker</span>
              </button>

              <button
                type="button"
                onClick={() => selectNode(null)}
                className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.10] text-white/55 hover:text-white transition"
                aria-label="Close node inspector"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Inspector Sub-Tabs & Search */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.07]">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 rounded-xl bg-black/30 border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setInspectorTab('local')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                    inspectorTab === 'local'
                      ? 'bg-white text-black'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  Owned Local ({selectedNodeLocalTracks.length})
                </button>
                {selectedEra && (
                  <button
                    type="button"
                    onClick={() => setInspectorTab('missing')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                      inspectorTab === 'missing'
                        ? 'bg-white text-black'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    Missing &amp; Grails ({selectedEra.missingSongs.length})
                  </button>
                )}
              </div>

              {inspectorTab === 'missing' && selectedEra && (
                <div className="flex flex-wrap items-center gap-1">
                  {(['all', 'released', 'leaked', 'unsurfaced'] as MissingStatusFilter[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setMissingStatus(st)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                        missingStatus === st
                          ? 'border-white/30 bg-white/[0.15] text-white'
                          : 'border-white/[0.07] bg-white/[0.02] text-white/55 hover:text-white'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                size={13}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40"
              />
              <input
                type="text"
                value={inspectorSearch}
                onChange={(e) => setInspectorSearch(e.target.value)}
                placeholder="Filter tracks in this node..."
                className="w-full rounded-xl border border-white/[0.1] bg-black/30 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          {/* Inspector List Body */}
          {inspectorTab === 'local' ? (
            filteredLocalTracks.length === 0 ? (
              <div className="py-8 text-center text-xs text-white/45">
                No local tracks matched for {selectedNode.label}. Import local audio files or run Auto-Tag in Settings.
              </div>
            ) : (
              <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {filteredLocalTracks.slice(0, 120).map((track) => {
                  const plays = trackPlays[track.id] ?? 0;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => void playTrack(track, filteredLocalTracks)}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 text-left transition hover:border-white/20 hover:bg-white/[0.06]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">{track.title}</div>
                        <div className="mt-0.5 truncate text-[11px] font-mono tabular-nums text-white/45">
                          {formatDuration(track.duration)} ·{' '}
                          <span className={plays === 0 ? 'text-amber-300' : 'text-white/45'}>
                            {plays === 0 ? 'Unheard' : `${plays} plays`}
                          </span>
                        </div>
                      </div>
                      <Play size={12.5} className="shrink-0 text-white/45" fill="currentColor" />
                    </button>
                  );
                })}
              </div>
            )
          ) : filteredMissingSongs.length === 0 ? (
            <p className="py-8 text-center text-xs text-white/45">
              {selectedEra && selectedEra.missingSongs.length === 0
                ? '100% of catalog songs in this era are matched in your local Vault.'
                : 'No missing songs match your current filter.'}
            </p>
          ) : (
            <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {filteredMissingSongs.slice(0, 120).map((song) => (
                <button
                  key={song.id}
                  type="button"
                  onClick={() => openCatalogSongInfo(song.id)}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 text-left transition hover:border-white/20 hover:bg-white/[0.06]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-white">{song.title}</div>
                    <div className="mt-0.5 truncate text-[11px] text-white/45">
                      <span className={`capitalize ${statusTextColor(song.status)}`}>{song.status}</span>
                      {song.dates?.recorded?.text ? ` · ${song.dates.recorded.text}` : ''}
                    </div>
                  </div>
                  <ExternalLink size={12.5} className="shrink-0 text-white/35" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Top Producers Vault Coverage */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users size={16} style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-bold text-white">Top Producers in Your Vault</h2>
          </div>
          <span className="text-xs text-white/45">
            Click a producer to focus in Constellation or browse Tracker
          </span>
        </div>
        {completion.producers.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5 text-xs text-white/50 flex items-center gap-2.5">
            <Headphones size={15} className="text-white/40 shrink-0" />
            <span>
              Run Auto-Tag in Settings to populate producer credits across your local Vault. Canonical studio collaborators are shown on the Constellation map above.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {completion.producers.slice(0, 16).map((prod) => (
              <button
                key={prod.name}
                type="button"
                onClick={() => {
                  const prodNodeId = `prod:${prod.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
                  const node = nodeById.get(prodNodeId);
                  if (node && displayMode === 'constellation') {
                    focusNodeInCamera(node);
                  } else {
                    openTrackerWithFilter({ kind: 'producer', label: prod.name, value: prod.name });
                  }
                }}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 py-3 text-left transition hover:border-white/20 hover:bg-white/[0.05]"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">{prod.name}</div>
                  <div className="mt-0.5 truncate text-[11px] text-white/45 tabular-nums">
                    {prod.eras.slice(0, 3).join(' · ') || 'Vault'}
                    {prod.totalPlays > 0 ? ` · ${prod.totalPlays} plays` : ''}
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono text-sm font-bold text-[var(--accent)] tabular-nums">
                  {prod.trackCount}
                  <div className="text-[10px] font-normal text-white/40">tracks</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Data-Driven Collector Milestones */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Award size={16} style={{ color: 'var(--accent)' }} />
          <h2 className="text-base font-bold text-white">Collector Milestones</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {badges.map((badge) => {
            const pct = Math.min(100, Math.round((badge.current / Math.max(1, badge.target)) * 100));
            return (
              <div
                key={badge.id}
                className={`rounded-2xl border p-4 ${
                  badge.unlocked
                    ? 'border-[var(--accent)]/40 bg-[var(--accent)]/[0.07]'
                    : 'border-white/[0.08] bg-white/[0.02]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">{badge.title}</div>
                    <p className="mt-0.5 text-xs text-white/50">{badge.subtitle}</p>
                  </div>
                  {badge.unlocked && (
                    <CheckCircle2 size={16} className="shrink-0" style={{ color: 'var(--accent)' }} />
                  )}
                </div>

                <div className="mt-3.5 flex items-center justify-between font-mono text-[11px] text-white/55 tabular-nums">
                  <span>
                    {Math.min(badge.current, badge.target)} / {badge.target} {badge.unit}
                  </span>
                  <span>{pct}%</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: badge.unlocked ? 'var(--accent)' : 'rgba(255,255,255,0.35)',
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
