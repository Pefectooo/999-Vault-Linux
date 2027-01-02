import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronUp,
  CloudRain,
  Disc3,
  FolderPlus,
  GitCompareArrows,
  Keyboard,
  LayoutGrid,
  Scissors,
  Search,
  Settings,
  Sliders,
  SlidersHorizontal,
  TextQuote,
  X,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useAmbientStore } from '../stores/useAmbientStore';
import { VaultTooltip } from './VaultTooltip';

interface SidebarStudioDockProps {
  compact: boolean;
}

interface StudioToolItem {
  id: string;
  label: string;
  description: string;
  shortcut?: string;
  icon: React.ReactNode;
  active?: boolean;
  activeLabel?: string;
  disabled?: boolean;
  onClick: () => void;
}

interface StudioToolGroup {
  title: string;
  items: StudioToolItem[];
}

export const SidebarStudioDock: React.FC<SidebarStudioDockProps> = ({ compact }) => {
  const activeView = useUIStore((s) => s.activeView);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const setCommandSearchOpen = useUIStore((s) => s.setCommandSearchOpen);
  const setEqModalOpen = useUIStore((s) => s.setEqModalOpen);
  const setStudioFxOpen = useUIStore((s) => s.setStudioFxOpen);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);
  const openAbCompare = useUIStore((s) => s.openAbCompare);
  const openClipMaker = useUIStore((s) => s.openClipMaker);
  const setShortcutsModalOpen = useUIStore((s) => s.setShortcutsModalOpen);
  const pushToast = useUIStore((s) => s.pushToast);

  const tracks = useLibraryStore((s) => s.tracks);
  const scanning = useLibraryStore((s) => s.scanning);
  const addFoldersAndScan = useLibraryStore((s) => s.addFoldersAndScan);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const studioFx = usePlayerStore((s) => s.studioFx);

  const ambientActive = useAmbientStore((s) => s.enabled);
  const setAmbientModalOpen = useAmbientStore((s) => s.setModalOpen);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPos, setDrawerPos] = useState<{
    left: number;
    bottom: number;
    width: number;
    maxHeight: number;
  }>({ left: 14, bottom: 100, width: 312, maxHeight: 460 });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);

  const studioFxActive =
    studioFx.spatial8DEnabled ||
    studioFx.nightcoreEnabled ||
    studioFx.lofiEnabled;

  const activeEngineCount = (ambientActive ? 1 : 0) + (studioFxActive ? 1 : 0);

  const updateDrawerPosition = useCallback(() => {
    const el = containerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const topSafe = 66;
    const bottomSafe = 16;
    const width = Math.min(316, vw - 24);

    if (compact) {
      const left = Math.max(12, Math.min(vw - width - 12, rect.right + 10));
      const bottom = Math.max(bottomSafe, Math.min(vh - topSafe - 240, vh - rect.bottom));
      const maxHeight = Math.max(240, Math.min(500, vh - bottom - topSafe));
      setDrawerPos({ left, bottom, width, maxHeight });
    } else {
      const left = Math.max(12, Math.min(vw - width - 12, rect.left));
      const bottom = Math.max(bottomSafe, vh - rect.top + 8);
      const maxHeight = Math.max(220, Math.min(480, rect.top - topSafe - 8));
      setDrawerPos({ left, bottom, width, maxHeight });
    }
  }, [compact]);

  useEffect(() => {
    if (!drawerOpen) return;
    updateDrawerPosition();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        drawerRef.current?.contains(target)
      ) {
        return;
      }
      setDrawerOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updateDrawerPosition);
    window.addEventListener('scroll', updateDrawerPosition, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updateDrawerPosition);
      window.removeEventListener('scroll', updateDrawerPosition, true);
    };
  }, [drawerOpen, updateDrawerPosition]);

  useEffect(() => {
    const onOpenDrawer = () => setDrawerOpen(true);
    window.addEventListener('vault:open-studio-drawer', onOpenDrawer);
    return () => window.removeEventListener('vault:open-studio-drawer', onOpenDrawer);
  }, []);

  const handleScanFolder = async () => {
    setDrawerOpen(false);
    const added = await addFoldersAndScan();
    if (added > 0) pushToast('Library scanned', `Added ${added} folder(s)`, 'success');
  };

  const handleOpenClipMaker = () => {
    setDrawerOpen(false);
    const seedId = currentTrackId ?? tracks[0]?.id;
    if (!seedId) {
      pushToast('No Tracks Loaded', 'Add a music folder first to cut a clip.', 'info');
      return;
    }
    openClipMaker(seedId);
  };

  const handleOpenAbCompare = () => {
    setDrawerOpen(false);
    const seedId = currentTrackId ?? tracks[0]?.id;
    if (!seedId) {
      pushToast('No tracks loaded', 'Scan a music folder first to compare versions.', 'info');
      return;
    }
    openAbCompare(seedId);
  };

  const toolGroups: StudioToolGroup[] = [
    {
      title: 'Audio & DSP',
      items: [
        {
          id: 'studio-fx',
          label: 'Studio FX Lab',
          description: 'Slowed + reverb, 8D spatial, tape & export',
          shortcut: 'X',
          icon: <SlidersHorizontal size={15} />,
          active: studioFxActive,
          activeLabel: studioFxActive ? 'Active' : undefined,
          onClick: () => {
            setDrawerOpen(false);
            setStudioFxOpen(true);
          },
        },
        {
          id: 'ambient-lab',
          label: 'Ambient Soundscape Lab',
          description: 'Rain, vinyl crackle & late-night studio mixer',
          icon: <CloudRain size={15} />,
          active: ambientActive,
          activeLabel: ambientActive ? 'On' : undefined,
          onClick: () => {
            setDrawerOpen(false);
            setAmbientModalOpen(true);
          },
        },
        {
          id: 'eq',
          label: 'Equalizer & DSP',
          description: '10-band parametric EQ & loudness shaping',
          icon: <Sliders size={15} />,
          onClick: () => {
            setDrawerOpen(false);
            setEqModalOpen(true);
          },
        },
        {
          id: 'ab-compare',
          label: 'A/B Version Comparator',
          description: 'Instant sync-compare alternate mixes & leaks',
          icon: <GitCompareArrows size={15} />,
          onClick: handleOpenAbCompare,
        },
      ],
    },
    {
      title: 'Visuals & Creation',
      items: [
        {
          id: 'cinema',
          label: 'Cinema Visualizer',
          description: 'Fullscreen reactive audio spectrum stage',
          shortcut: 'V',
          icon: <Disc3 size={15} />,
          onClick: () => {
            setDrawerOpen(false);
            setCinemaOpen(true);
          },
        },
        {
          id: 'clip-maker',
          label: 'Clip Maker',
          description: 'Precision waveform trimmer & snippet export',
          shortcut: 'C',
          icon: <Scissors size={15} />,
          onClick: handleOpenClipMaker,
        },
        {
          id: 'tape-deck',
          label: '999 Tape Deck',
          description: 'Sequence mixtapes & render PNG covers',
          icon: <Disc3 size={15} />,
          active: activeView === 'mixtapes',
          onClick: () => {
            setDrawerOpen(false);
            setActiveView('mixtapes');
          },
        },
        {
          id: 'bar-finder',
          label: 'Bar Finder',
          description: 'Search lyrics & jump to exact timestamps',
          icon: <TextQuote size={15} />,
          active: activeView === 'bar-finder',
          onClick: () => {
            setDrawerOpen(false);
            setActiveView('bar-finder');
          },
        },
      ],
    },
    {
      title: 'Vault Utilities',
      items: [
        {
          id: 'scan',
          label: scanning ? 'Scanning Library...' : 'Scan Music Folder',
          description: 'Index local FLAC, WAV, MP3 & .LRC sidecars',
          icon: <FolderPlus size={15} />,
          disabled: scanning,
          onClick: () => void handleScanFolder(),
        },
        {
          id: 'command',
          label: 'Command Palette',
          description: 'Instant search across tracks, eras & actions',
          shortcut: 'Ctrl+K',
          icon: <Search size={15} />,
          onClick: () => {
            setDrawerOpen(false);
            setCommandSearchOpen(true);
          },
        },
        {
          id: 'shortcuts',
          label: 'Keyboard Shortcuts',
          description: 'Full desktop hotkey reference guide',
          shortcut: '?',
          icon: <Keyboard size={15} />,
          onClick: () => {
            setDrawerOpen(false);
            setShortcutsModalOpen(true);
          },
        },
        {
          id: 'settings',
          label: 'Vault Settings',
          description: 'Themes, audio engine, lyrics & storage',
          icon: <Settings size={15} />,
          active: activeView === 'settings',
          onClick: () => {
            setDrawerOpen(false);
            setActiveView('settings');
          },
        },
      ],
    },
  ];

  const drawerNode =
    drawerOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={drawerRef}
            role="dialog"
            aria-label="Studio Tools Drawer"
            className="fixed z-50 rounded-2xl border border-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.78)] overflow-hidden flex flex-col"
            style={{
              left: `${drawerPos.left}px`,
              bottom: `${drawerPos.bottom}px`,
              width: `${drawerPos.width}px`,
              maxHeight: `${drawerPos.maxHeight}px`,
              background: 'color-mix(in srgb, var(--bg-elevated) 94%, #06070a)',
              backdropFilter: 'blur(28px) saturate(1.35)',
              WebkitBackdropFilter: 'blur(28px) saturate(1.35)',
            }}
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.08] shrink-0">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white tracking-tight">Studio Drawer</div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">
                  Audio DSP, visualizers &amp; vault utilities
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08] transition shrink-0"
                aria-label="Close Studio Drawer"
              >
                <X size={14} />
              </button>
            </div>

            {/* Categorized Tool Groups */}
            <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-3">
              {toolGroups.map((group, idx) => (
                <div
                  key={group.title}
                  className={idx > 0 ? 'pt-2.5 border-t border-white/[0.06]' : undefined}
                >
                  <div className="px-2 mb-1.5 text-[10.5px] font-semibold text-[var(--text-muted)] tracking-wide">
                    {group.title}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={item.disabled}
                        onClick={item.onClick}
                        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition duration-150 disabled:opacity-50 ${
                          item.active
                            ? 'bg-white/[0.09] text-white'
                            : 'text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="shrink-0"
                            style={item.active ? { color: 'var(--accent)' } : undefined}
                          >
                            {item.icon}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-white truncate flex items-center gap-1.5">
                              <span className="truncate">{item.label}</span>
                              {item.activeLabel && (
                                <span
                                  className="text-[10px] font-mono font-semibold shrink-0"
                                  style={{ color: 'var(--accent)' }}
                                >
                                  · {item.activeLabel}
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                              {item.description}
                            </div>
                          </div>
                        </div>
                        {item.shortcut && (
                          <kbd className="shrink-0 px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/[0.08] text-[9.5px] font-mono text-[var(--text-muted)]">
                            {item.shortcut}
                          </kbd>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className="relative pt-2.5 mt-2 border-t border-[var(--border-subtle)] shrink-0">
      {/* Categorized Floating Studio Drawer (portaled to body for zero clipping/overlap) */}
      {drawerNode}

      {/* Primary Studio Drawer Trigger */}
      <VaultTooltip label="Open Studio Tools Drawer" placement="right" disabled={!compact} className="w-full">
        <button
          type="button"
          onClick={() => setDrawerOpen((v) => !v)}
          aria-expanded={drawerOpen}
          className={`w-full flex items-center ${
            compact ? 'justify-center px-0' : 'justify-between px-3'
          } py-2 rounded-xl text-xs font-semibold transition duration-150 mb-2 border ${
            drawerOpen
              ? 'bg-white/[0.11] text-white border-white/[0.16]'
              : 'bg-white/[0.04] hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-white border-white/[0.06]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <LayoutGrid
              size={14}
              style={drawerOpen || activeEngineCount > 0 ? { color: 'var(--accent)' } : undefined}
            />
            {!compact && <span className="truncate">Studio Tools</span>}
          </span>
          {!compact && (
            <span className="flex items-center gap-1.5 shrink-0">
              {activeEngineCount > 0 && (
                <span
                  className="text-[10px] font-mono font-semibold tabular-nums"
                  style={{ color: 'var(--accent)' }}
                >
                  {activeEngineCount} on
                </span>
              )}
              <ChevronUp
                size={13}
                className={`transition-transform duration-150 ${drawerOpen ? 'rotate-180' : ''}`}
              />
            </span>
          )}
        </button>
      </VaultTooltip>

      {/* Compact 4-Icon Quick Footer Dock */}
      <div className={compact ? 'flex flex-col items-center gap-1' : 'grid grid-cols-4 gap-1'}>
        <VaultTooltip
          label={scanning ? 'Scanning Library...' : 'Scan Music Folder'}
          placement={compact ? 'right' : 'top'}
          className="w-full"
        >
          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScanFolder()}
            aria-label="Scan Music Folder"
            className="w-full h-9 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] border border-transparent hover:border-white/[0.08] transition disabled:opacity-50"
          >
            <FolderPlus size={15} style={{ color: 'var(--accent)' }} />
          </button>
        </VaultTooltip>

        <VaultTooltip
          label={ambientActive ? 'Ambient Soundscape Lab (On)' : 'Ambient Soundscape Lab'}
          placement={compact ? 'right' : 'top'}
          className="w-full"
        >
          <button
            type="button"
            onClick={() => setAmbientModalOpen(true)}
            aria-label="Ambient Soundscape Lab"
            className={`w-full h-9 rounded-xl flex items-center justify-center border transition ${
              ambientActive
                ? 'bg-white/[0.1] border-white/[0.14] text-white'
                : 'text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] border-transparent hover:border-white/[0.08]'
            }`}
          >
            <CloudRain size={15} style={ambientActive ? { color: 'var(--accent)' } : undefined} />
          </button>
        </VaultTooltip>

        <VaultTooltip
          label={studioFxActive ? 'Studio FX Lab (Active)' : '10-Band Equalizer & DSP'}
          placement={compact ? 'right' : 'top'}
          className="w-full"
        >
          <button
            type="button"
            onClick={() => (studioFxActive ? setStudioFxOpen(true) : setEqModalOpen(true))}
            aria-label={studioFxActive ? 'Studio FX Lab' : 'Equalizer & DSP'}
            className={`w-full h-9 rounded-xl flex items-center justify-center border transition ${
              studioFxActive
                ? 'bg-white/[0.1] border-white/[0.14] text-white'
                : 'text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] border-transparent hover:border-white/[0.08]'
            }`}
          >
            <Sliders size={15} style={studioFxActive ? { color: 'var(--accent)' } : undefined} />
          </button>
        </VaultTooltip>

        <VaultTooltip label="Settings" placement={compact ? 'right' : 'top'} className="w-full">
          <button
            type="button"
            onClick={() => setActiveView('settings')}
            aria-label="Settings"
            className={`w-full h-9 rounded-xl flex items-center justify-center border transition ${
              activeView === 'settings'
                ? 'bg-white/[0.11] border-white/[0.14] text-white'
                : 'text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] border-transparent hover:border-white/[0.08]'
            }`}
          >
            <Settings
              size={15}
              style={activeView === 'settings' ? { color: 'var(--accent)' } : undefined}
            />
          </button>
        </VaultTooltip>
      </div>
    </div>
  );
};
