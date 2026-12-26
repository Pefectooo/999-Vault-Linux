import React, { useEffect, useState } from 'react';
import {
  Home,
  Library,
  Heart,
  CalendarClock,
  Film,
  Radio,
  BarChart3,
  Settings,
  FolderPlus,
  Plus,
  ListMusic,
  Search,
  Sliders,
  Trash2,
  ChevronDown,
  ChevronRight,
  Upload,
  Gamepad2,
  Map as MapIcon,
  Sparkles,
  Disc3,
  SlidersHorizontal,
  GitCompareArrows,
  Mic2,
  Layers,
  Scissors,
  Keyboard,
  History,
  Pin,
  Tag,
  Swords,
  X,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useThemeStore } from '../stores/useThemeStore';
import { usePinsStore } from '../stores/usePinsStore';
import { ERA_STATIONS } from '../constants/eras';
import { VaultTooltip } from './VaultTooltip';
import { PlaylistCollageCover } from './PlaylistCollageCover';
import type { ActiveView } from '../types';

export const Sidebar: React.FC = () => {
  const activeView = useUIStore((s) => s.activeView);
  const activePlaylistId = useUIStore((s) => s.activePlaylistId);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const setCommandSearchOpen = useUIStore((s) => s.setCommandSearchOpen);
  const setEqModalOpen = useUIStore((s) => s.setEqModalOpen);
  const setStudioFxOpen = useUIStore((s) => s.setStudioFxOpen);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);
  const openAbCompare = useUIStore((s) => s.openAbCompare);
  const openClipMaker = useUIStore((s) => s.openClipMaker);
  const setShortcutsModalOpen = useUIStore((s) => s.setShortcutsModalOpen);
  const openSmartPlaylistModal = useUIStore((s) => s.openSmartPlaylistModal);
  const pushToast = useUIStore((s) => s.pushToast);

  const tracks = useLibraryStore((s) => s.tracks);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const eraFilter = useLibraryStore((s) => s.eraFilter);
  const setEraFilter = useLibraryStore((s) => s.setEraFilter);
  const setUserTagFilter = useLibraryStore((s) => s.setUserTagFilter);
  const scanning = useLibraryStore((s) => s.scanning);
  const addFoldersAndScan = useLibraryStore((s) => s.addFoldersAndScan);

  const playlists = usePlaylistStore((s) => s.playlists);
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist);
  const deletePlaylist = usePlaylistStore((s) => s.deletePlaylist);
  const importPlaylistM3u8 = usePlaylistStore((s) => s.importPlaylistM3u8);

  const pins = usePinsStore((s) => s.pins);
  const togglePin = usePinsStore((s) => s.togglePin);
  const removePin = usePinsStore((s) => s.removePin);
  const removePlaylistPin = usePinsStore((s) => s.removePlaylistPin);

  const sidebarWidth = useThemeStore((s) => s.layout.sidebarWidth);
  const topBarStyle = useThemeStore((s) => s.layout.topBarStyle);
  const sidebarLayout = useThemeStore((s) => s.sidebarLayout);
  const [pinsOpen, setPinsOpen] = useState(true);
  const [erasOpen, setErasOpen] = useState(true);
  const [newPlOpen, setNewPlOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');

  const compact = sidebarWidth === 'compact' || sidebarLayout === 'compact';
  const floating = sidebarLayout === 'floating';

  useEffect(() => {
    if (compact) setErasOpen(false);
  }, [compact]);

  const stemsQueueActive = useStemsStore(
    (s) => s.batchQueue.filter((j) => j.status === 'queued' || j.status === 'running').length
  );
  const stemsCacheCount = useStemsStore((s) => s.status?.cacheCount ?? 0);

  if (sidebarWidth === 'hidden') return null;
  const favCount = tracks.filter((t) => t.isFavorite).length;

  const uniqueCollectionItems: Array<{ id: ActiveView; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'favorites', label: 'Favorites', icon: <Heart size={16} />, badge: favCount || undefined },
    { id: 'snippets', label: 'Snippets Vault', icon: <Film size={16} /> },
    { id: 'games', label: '999 Vaultle & Arena', icon: <Gamepad2 size={16} /> },
    { id: 'grail-arena', label: 'Grail Brackets & Tiers', icon: <Swords size={16} /> },
    { id: 'vault-map', label: 'Vault Map', icon: <MapIcon size={16} /> },
    { id: 'history', label: 'Listening History', icon: <History size={16} /> },
  ];

  // If the Top Bar is hidden, restore primary navigation items so no workspace view is ever unreachable
  const collectionItems: Array<{ id: ActiveView; label: string; icon: React.ReactNode; badge?: number }> =
    topBarStyle === 'hidden'
      ? [
          { id: 'home', label: 'Home Hub', icon: <Home size={16} /> },
          { id: 'library', label: 'All Local Tracks', icon: <Library size={16} />, badge: tracks.length || undefined },
          { id: 'favorites', label: 'Favorites', icon: <Heart size={16} />, badge: favCount || undefined },
          { id: 'stems-vault', label: 'Stems Vault', icon: <Mic2 size={16} />, badge: stemsQueueActive || stemsCacheCount || undefined },
          { id: 'mashup', label: 'Mashup Studio', icon: <Layers size={16} /> },
          { id: 'tracker', label: 'Tracker & Timeline', icon: <CalendarClock size={16} /> },
          { id: 'snippets', label: 'Snippets Vault', icon: <Film size={16} /> },
          { id: 'radio', label: 'Smart Radio', icon: <Radio size={16} /> },
          { id: 'games', label: '999 Vaultle & Arena', icon: <Gamepad2 size={16} /> },
          { id: 'grail-arena', label: 'Grail Brackets & Tiers', icon: <Swords size={16} /> },
          { id: 'vault-map', label: 'Vault Map', icon: <MapIcon size={16} /> },
          { id: 'stats', label: 'Listening Stats', icon: <BarChart3 size={16} /> },
          { id: 'history', label: 'Listening History', icon: <History size={16} /> },
        ]
      : uniqueCollectionItems;

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlName.trim()) return;
    const pl = createPlaylist(newPlName.trim());
    setNewPlName('');
    setNewPlOpen(false);
    openPlaylist(pl.id);
    pushToast('Playlist created', pl.name, 'success');
  };

  const handleScanFolder = async () => {
    const added = await addFoldersAndScan();
    if (added > 0) pushToast('Library scanned', `Added ${added} folder(s)`, 'success');
  };

  const handleImportM3u8 = async () => {
    const res = await importPlaylistM3u8();
    if (!res.cancelled && res.playlist) {
      openPlaylist(res.playlist.id);
      pushToast('Imported .M3U8 playlist', `${res.matchedCount} track(s) matched`, 'success');
    }
  };

  return (
    <aside
      className={`theme-surface shrink-0 flex flex-col z-10 select-none py-4 overflow-hidden ${
        compact ? 'px-2' : 'px-3'
      } ${
        floating
          ? 'my-2.5 ml-2.5 rounded-[var(--radius-ui)] border border-[var(--border-subtle)] shadow-2xl'
          : 'border-r border-[var(--border-subtle)]'
      }`}
      style={{
        width: compact ? '68px' : 'var(--sidebar-w, 236px)',
        background: floating
          ? 'color-mix(in srgb, var(--bg-elevated) calc(var(--sidebar-opacity, 0.72) * 100%), transparent)'
          : 'color-mix(in srgb, var(--bg-surface) calc(var(--sidebar-opacity, 0.56) * 100%), transparent)',
        backdropFilter: 'blur(var(--glass-blur, 24px)) saturate(1.25)',
        WebkitBackdropFilter: 'blur(var(--glass-blur, 24px)) saturate(1.25)',
      }}
    >
      <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-5">
        {/* Pinned Quick-Jump Section */}
        {!compact && pins.length > 0 && (
          <section>
            <button
              type="button"
              onClick={() => setPinsOpen((v) => !v)}
              className="w-full flex items-center justify-between px-2.5 mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] hover:text-white transition"
            >
              <span className="flex items-center gap-1.5">
                <Pin size={11} style={{ color: 'var(--accent)' }} />
                <span>Pinned ({pins.length})</span>
              </span>
              {pinsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
            {pinsOpen && (
              <div className="space-y-0.5">
                {pins.map((pin) => (
                  <div
                    key={pin.id}
                    onClick={() => {
                      if (pin.kind === 'playlist') {
                        openPlaylist(pin.targetId);
                      } else if (pin.kind === 'era') {
                        setUserTagFilter('ALL');
                        setEraFilter(pin.targetId);
                        setActiveView('library');
                      } else if (pin.kind === 'tag') {
                        setEraFilter('ALL');
                        setUserTagFilter(pin.targetId);
                        setActiveView('library');
                      }
                    }}
                    className="group flex items-center justify-between px-2.5 py-1.5 rounded-lg cursor-pointer text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-white transition"
                    title={`Pinned ${pin.kind}: ${pin.label}`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {pin.kind === 'playlist' && <ListMusic size={13} className="shrink-0" style={{ color: 'var(--accent)' }} />}
                      {pin.kind === 'era' && (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: pin.accent || 'var(--accent)' }}
                        />
                      )}
                      {pin.kind === 'tag' && <Tag size={12.5} className="shrink-0" style={{ color: 'var(--accent)' }} />}
                      <span className="text-xs truncate">
                        {pin.kind === 'tag' ? `#${pin.label}` : pin.label}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removePin(pin.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-white/[0.12] text-[var(--text-muted)] hover:text-white transition"
                      title="Unpin"
                      aria-label={`Unpin ${pin.label}`}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Collection */}
        <section>
          {!compact && (
            <div className="px-2.5 mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Collection
            </div>
          )}
          <nav className="flex flex-col gap-0.5">
            {collectionItems.map((item) => {
              const active = activeView === item.id;
              return (
                <VaultTooltip key={item.id} label={item.label} placement="right" disabled={!compact} className="w-full">
                  <button
                    type="button"
                    onClick={() => {
                      if (item.id === 'library') {
                        setEraFilter('ALL');
                        setUserTagFilter('ALL');
                      }
                      setActiveView(item.id);
                    }}
                    className={`w-full flex items-center ${
                      compact ? 'justify-center px-0' : 'justify-between px-3'
                    } py-2 rounded-[var(--radius-ui)] text-[13px] font-medium transition ${
                      active
                        ? 'bg-white/[0.1] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span style={active ? { color: 'var(--accent)' } : undefined}>{item.icon}</span>
                      {!compact && <span className="truncate">{item.label}</span>}
                    </span>
                    {!compact && item.badge !== undefined && (
                      <span className="text-[10.5px] font-mono tabular-nums text-[var(--text-muted)]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                </VaultTooltip>
              );
            })}
          </nav>
        </section>

        {/* Library Eras Tag Grid (Clean tags only; full name on hover tooltip) */}
        {!compact && (
          <section>
            <button
              type="button"
              onClick={() => setErasOpen((v) => !v)}
              className="w-full flex items-center justify-between px-2.5 mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] hover:text-white transition"
            >
              <span>Library Eras (12)</span>
              {erasOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
            {erasOpen && (
              <div className="grid grid-cols-3 gap-1.5 px-1">
                {ERA_STATIONS.map((era) => {
                  const code = era.eraCode!;
                  const tagLabel = code === 'WIL' ? 'WIL' : era.shortName;
                  const active = activeView === 'library' && eraFilter === code;
                  const pinned = pins.some((p) => p.kind === 'era' && p.targetId === code);
                  return (
                    <button
                      key={era.id}
                      type="button"
                      title={`${era.name}${era.dateSpan ? ` (${era.dateSpan})` : ''} · Right-click to ${pinned ? 'unpin' : 'pin'}`}
                      onClick={() => {
                        setEraFilter(active ? 'ALL' : code);
                        setActiveView('library');
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        const added = togglePin({ kind: 'era', targetId: code, label: era.shortName, accent: era.accent });
                        pushToast(added ? `Pinned ${era.shortName}` : `Unpinned ${era.shortName}`, undefined, 'info');
                      }}
                      className={`px-1.5 py-1.5 rounded-lg text-[9.5px] font-bold font-mono text-center truncate border transition ${
                        active
                          ? 'ring-1 ring-white/40 brightness-125'
                          : 'hover:brightness-125'
                      }`}
                      style={{
                        background: active ? `${era.accent}36` : `${era.accent}18`,
                        color: era.accent,
                        borderColor: active ? `${era.accent}88` : `${era.accent}30`,
                      }}
                    >
                      {tagLabel}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Playlists */}
        <section>
          {!compact && (
            <div className="flex items-center justify-between px-2.5 mb-1.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Playlists
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => openSmartPlaylistModal(null)}
                  className="p-1 rounded hover:bg-white/[0.08] text-[var(--text-muted)] hover:text-white"
                  title="Create Smart Playlist (Live Rules)"
                >
                  <Sparkles size={13} style={{ color: 'var(--accent)' }} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportM3u8()}
                  className="p-1 rounded hover:bg-white/[0.08] text-[var(--text-muted)] hover:text-white"
                  title="Import .M3U / .M3U8 Playlist"
                >
                  <Upload size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setNewPlOpen((v) => !v)}
                  className="p-1 rounded hover:bg-white/[0.08] text-[var(--text-muted)] hover:text-white"
                  title="Create Playlist"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          )}

          {newPlOpen && !compact && (
            <form onSubmit={handleCreatePlaylist} className="mb-2 px-1.5">
              <input
                autoFocus
                type="text"
                value={newPlName}
                onChange={(e) => setNewPlName(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setNewPlOpen(false)}
                placeholder="Playlist name..."
                className="w-full px-3 py-1.5 rounded-lg bg-white/[0.07] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
              />
            </form>
          )}

          <div className="space-y-0.5">
            {playlists.length === 0 && !compact && (
              <div className="px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
                No playlists yet. Click + to create one.
              </div>
            )}
            {playlists.map((pl) => {
              const active = activeView === 'playlist' && activePlaylistId === pl.id;
              const pinned = pins.some((p) => p.kind === 'playlist' && p.targetId === pl.id);
              const previewTracks = pl.isSmart
                ? []
                : pl.trackIds
                    .slice(0, 12)
                    .map((id) => tracks.find((t) => t.id === id))
                    .filter((t): t is NonNullable<typeof t> => Boolean(t));
              return (
                <div
                  key={pl.id}
                  onClick={() => openPlaylist(pl.id)}
                  className={`group flex items-center ${
                    compact ? 'justify-center px-0' : 'justify-between px-2.5'
                  } py-1.5 rounded-lg cursor-pointer transition ${
                    active ? 'bg-white/[0.09] text-white' : 'text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-white'
                  }`}
                  title={pl.name}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded overflow-hidden shrink-0 border border-white/[0.08]">
                      <PlaylistCollageCover playlist={pl} tracks={previewTracks} iconSize={13} />
                    </div>
                    {!compact && <span className="text-xs truncate">{pl.name}</span>}
                  </div>
                  {!compact && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const added = togglePin({ kind: 'playlist', targetId: pl.id, label: pl.name });
                          pushToast(added ? 'Pinned Playlist' : 'Unpinned Playlist', pl.name, 'info');
                        }}
                        className={`p-1 rounded hover:bg-white/[0.1] transition ${
                          pinned
                            ? 'opacity-100 text-[var(--accent)]'
                            : 'opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-white'
                        }`}
                        title={pinned ? 'Unpin playlist' : 'Pin playlist to top'}
                      >
                        <Pin size={11.5} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deletePlaylist(pl.id);
                          removePlaylistPin(pl.id);
                          if (active) setActiveView('library');
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/20 text-[var(--text-muted)] hover:text-rose-400"
                        title="Delete playlist"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Studio Tools pinned bottom */}
      <div className="pt-3 mt-3 border-t border-[var(--border-subtle)] space-y-0.5">
        {!compact && (
          <div className="px-2.5 mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            Studio Tools
          </div>
        )}
        <VaultTooltip label="Scan Music Folder" placement="right" disabled={!compact} className="w-full">
          <button
            type="button"
            onClick={() => void handleScanFolder()}
            disabled={scanning}
            className={`w-full flex items-center ${compact ? 'justify-center' : 'gap-2.5 px-3'} py-1.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.06] transition`}
          >
            <FolderPlus size={15} style={{ color: 'var(--accent)' }} />
            {!compact && <span className="truncate">{scanning ? 'Scanning...' : 'Scan Music Folder'}</span>}
          </button>
        </VaultTooltip>
        <VaultTooltip label="Command Palette" shortcut="Ctrl+K" placement="right" disabled={!compact} className="w-full">
          <button
            type="button"
            onClick={() => setCommandSearchOpen(true)}
            className={`w-full flex items-center ${compact ? 'justify-center' : 'gap-2.5 px-3'} py-1.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.06] transition`}
          >
            <Search size={15} />
            {!compact && <span className="truncate">Command Palette</span>}
          </button>
        </VaultTooltip>
        <VaultTooltip label="Cut Audio Clip (Clip Maker)" shortcut="C" placement="right" disabled={!compact} className="w-full">
          <button
            type="button"
            onClick={() => {
              const seedId = currentTrackId ?? tracks[0]?.id;
              if (!seedId) {
                pushToast('No Tracks Loaded', 'Add a music folder first to cut a clip.', 'info');
                return;
              }
              openClipMaker(seedId);
            }}
            className={`w-full flex items-center ${compact ? 'justify-center' : 'gap-2.5 px-3'} py-1.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.06] transition`}
          >
            <Scissors size={15} />
            {!compact && <span className="truncate">Clip Maker</span>}
          </button>
        </VaultTooltip>
        <VaultTooltip label="Cinema Visualizer" shortcut="V" placement="right" disabled={!compact} className="w-full">
          <button
            type="button"
            onClick={() => setCinemaOpen(true)}
            className={`w-full flex items-center ${compact ? 'justify-center' : 'gap-2.5 px-3'} py-1.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.06] transition`}
          >
            <Disc3 size={15} />
            {!compact && <span className="truncate">Cinema Visualizer</span>}
          </button>
        </VaultTooltip>
        <VaultTooltip label="Studio FX Lab & Export" shortcut="X" placement="right" disabled={!compact} className="w-full">
          <button
            type="button"
            onClick={() => setStudioFxOpen(true)}
            className={`w-full flex items-center ${compact ? 'justify-center' : 'gap-2.5 px-3'} py-1.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.06] transition`}
          >
            <SlidersHorizontal size={15} />
            {!compact && <span className="truncate">Studio FX Lab</span>}
          </button>
        </VaultTooltip>
        <VaultTooltip label="A/B Version Comparator" placement="right" disabled={!compact} className="w-full">
          <button
            type="button"
            onClick={() => {
              const seedId = currentTrackId ?? tracks[0]?.id;
              if (!seedId) {
                pushToast('No tracks loaded', 'Scan a music folder first to compare versions.', 'info');
                return;
              }
              openAbCompare(seedId);
            }}
            className={`w-full flex items-center ${compact ? 'justify-center' : 'gap-2.5 px-3'} py-1.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.06] transition`}
          >
            <GitCompareArrows size={15} />
            {!compact && <span className="truncate">A/B Comparator</span>}
          </button>
        </VaultTooltip>
        <VaultTooltip label="10-Band Equalizer & DSP" placement="right" disabled={!compact} className="w-full">
          <button
            type="button"
            onClick={() => setEqModalOpen(true)}
            className={`w-full flex items-center ${compact ? 'justify-center' : 'gap-2.5 px-3'} py-1.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.06] transition`}
          >
            <Sliders size={15} />
            {!compact && <span className="truncate">Equalizer &amp; DSP</span>}
          </button>
        </VaultTooltip>
        <VaultTooltip label="Keyboard Shortcuts" shortcut="?" placement="right" disabled={!compact} className="w-full">
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(true)}
            className={`w-full flex items-center ${compact ? 'justify-center' : 'gap-2.5 px-3'} py-1.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.06] transition`}
          >
            <Keyboard size={15} />
            {!compact && <span className="truncate">Keyboard Shortcuts</span>}
          </button>
        </VaultTooltip>
        <VaultTooltip label="Settings" placement="right" disabled={!compact} className="w-full">
          <button
            type="button"
            onClick={() => setActiveView('settings')}
            className={`w-full flex items-center ${compact ? 'justify-center' : 'gap-2.5 px-3'} py-1.5 rounded-xl text-xs font-medium transition ${
              activeView === 'settings'
                ? 'bg-white/[0.1] text-white'
                : 'text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Settings size={15} style={activeView === 'settings' ? { color: 'var(--accent)' } : undefined} />
            {!compact && <span className="truncate">Settings</span>}
          </button>
        </VaultTooltip>
      </div>
    </aside>
  );
};
