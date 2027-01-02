import React from 'react';
import {
  Home,
  Library,
  CalendarClock,
  Film,
  Radio,
  BarChart3,
  Search,
  FolderPlus,
  Mic2,
  Layers,
  HelpCircle,
  Quote,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useThemeStore } from '../stores/useThemeStore';
import { VaultTooltip } from './VaultTooltip';
import type { ActiveView } from '../types';

const NAV_TABS: Array<{ id: ActiveView; label: string; icon: React.ReactNode }> = [
  { id: 'home', label: 'Home', icon: <Home size={14} /> },
  { id: 'library', label: 'Library', icon: <Library size={14} /> },
  { id: 'stems-vault', label: 'Stems', icon: <Mic2 size={14} /> },
  { id: 'mashup', label: 'Mashup', icon: <Layers size={14} /> },
  { id: 'tracker', label: 'Tracker', icon: <CalendarClock size={14} /> },
  { id: 'snippets', label: 'Snippets', icon: <Film size={14} /> },
  { id: 'radio', label: 'Radio', icon: <Radio size={14} /> },
  { id: 'stats', label: 'Stats', icon: <BarChart3 size={14} /> },
];

export const TopBar: React.FC = () => {
  const activeView = useUIStore((s) => s.activeView);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const setCommandSearchOpen = useUIStore((s) => s.setCommandSearchOpen);
  const setShortcutsModalOpen = useUIStore((s) => s.setShortcutsModalOpen);
  const pushToast = useUIStore((s) => s.pushToast);

  const scanning = useLibraryStore((s) => s.scanning);
  const addFoldersAndScan = useLibraryStore((s) => s.addFoldersAndScan);
  const accentButtonStyle = useThemeStore((s) => s.layout.accentButtonStyle);
  const topBarStyle = useThemeStore((s) => s.layout.topBarStyle);

  if (topBarStyle === 'hidden') return null;

  const isCompact = topBarStyle === 'compact';
  const isMinimal = topBarStyle === 'minimal';

  const handleImport = async () => {
    const added = await addFoldersAndScan();
    if (added > 0) pushToast('Library Scanned', `Added ${added} folder(s)`, 'success');
  };

  return (
    <header
      className={`theme-surface shrink-0 px-4 md:px-5 border-b border-[var(--border-subtle)] grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 z-20 select-none ${
        isCompact || isMinimal ? 'h-[48px]' : 'h-[58px]'
      }`}
      style={{
        background: 'color-mix(in srgb, var(--bg-elevated) calc(var(--topbar-opacity, 0.62) * 100%), transparent)',
        backdropFilter: 'blur(var(--glass-blur, 26px)) saturate(1.32)',
        WebkitBackdropFilter: 'blur(var(--glass-blur, 26px)) saturate(1.32)',
      }}
    >
      {/* Left: Crisp Minimalist Wordmark */}
      <div className="justify-self-start min-w-0 flex items-center">
        {!isMinimal ? (
          <button
            type="button"
            onClick={() => setActiveView('home')}
            className="flex items-center gap-2 shrink-0 group px-1 whitespace-nowrap"
          >
            <span className="font-bold tracking-tight text-[15px] text-white group-hover:opacity-90 transition whitespace-nowrap">
              999 Vault
            </span>
          </button>
        ) : (
          <div className="w-6 shrink-0" />
        )}
      </div>

      {/* Center: Optically Centered Navigation Pill with Instant Tooltips */}
      <nav
        aria-label="Primary Navigation"
        className="justify-self-center flex items-center gap-0.5 p-1 rounded-full bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] overflow-x-auto max-w-full min-w-0"
      >
        {NAV_TABS.map((tab) => {
          const active =
            activeView === tab.id || (tab.id === 'library' && activeView === 'favorites');
          return (
            <VaultTooltip key={tab.id} label={tab.label} placement="bottom">
              <button
                type="button"
                onClick={() => setActiveView(tab.id)}
                className={`flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  isCompact || isMinimal ? 'px-2.5 py-1' : 'px-3 py-1.5'
                } rounded-full text-xs font-semibold transition-all duration-200 ${
                  active
                    ? 'bg-white/[0.15] text-white shadow-[0_2px_10px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.16)]'
                    : 'text-white/60 hover:text-white hover:bg-white/[0.06]'
                }`}
                style={
                  active && accentButtonStyle === 'outline'
                    ? { border: '1px solid var(--accent)', color: '#ffffff' }
                    : active && accentButtonStyle === 'gradient'
                      ? { background: 'var(--accent-gradient)', color: 'var(--accent-contrast)' }
                      : undefined
                }
              >
                {tab.icon}
                <span className={`${active ? 'inline' : 'hidden xl:inline'} whitespace-nowrap`}>
                  {tab.label}
                </span>
              </button>
            </VaultTooltip>
          );
        })}
      </nav>

      {/* Right: Shortcuts Help, Command Palette & Import Audio */}
      <div className="justify-self-end flex items-center gap-1.5 shrink-0 min-w-0">
        <VaultTooltip label="Keyboard Shortcuts Guide" shortcut="?" placement="bottom">
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(true)}
            className="p-2 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-white/65 hover:text-white transition shrink-0"
            aria-label="Keyboard Shortcuts"
          >
            <HelpCircle size={14} />
          </button>
        </VaultTooltip>

        <VaultTooltip label="Search Songs by Lyrics (Local .LRC + juicewrld.io)" placement="bottom">
          <button
            type="button"
            onClick={() => setCommandSearchOpen(true, 'lyrics')}
            className="p-2 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-amber-200/80 hover:text-amber-200 transition shrink-0"
            aria-label="Search Songs by Lyrics"
          >
            <Quote size={14} />
          </button>
        </VaultTooltip>

        <VaultTooltip label="Command Palette & Quick Search" shortcut="Ctrl+K" placement="bottom">
          <button
            type="button"
            onClick={() => setCommandSearchOpen(true, 'all')}
            className={`flex items-center gap-2 whitespace-nowrap shrink-0 ${
              isMinimal ? 'p-1.5' : 'px-3 py-1.5'
            } rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-white/70 hover:text-white text-xs transition`}
          >
            <Search size={13} />
            {!isMinimal && !isCompact && <span className="hidden lg:inline">Search...</span>}
            {!isMinimal && (
              <kbd className="hidden md:inline px-1.5 py-[1px] text-[9.5px] rounded-md bg-white/[0.08] text-white/60 font-mono">
                Ctrl+K
              </kbd>
            )}
          </button>
        </VaultTooltip>

        {!isMinimal && (
          <VaultTooltip label="Add Local Music Folders" placement="bottom">
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={scanning}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[var(--accent)]/18 hover:bg-[var(--accent)]/28 border border-[var(--accent)]/40 text-white shadow-[0_4px_16px_rgba(0,0,0,0.22)] transition disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FolderPlus size={13} style={{ color: 'var(--accent)' }} />
              <span className="hidden sm:inline">{scanning ? 'Scanning...' : 'Import'}</span>
            </button>
          </VaultTooltip>
        )}
      </div>
    </header>
  );
};
