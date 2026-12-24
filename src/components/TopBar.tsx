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
  Gamepad2,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useThemeStore } from '../stores/useThemeStore';
import type { ActiveView } from '../types';

const NAV_TABS: Array<{ id: ActiveView; label: string; icon: React.ReactNode }> = [
  { id: 'home', label: 'Home Hub', icon: <Home size={14} /> },
  { id: 'library', label: 'Library', icon: <Library size={14} /> },
  { id: 'tracker', label: 'Tracker', icon: <CalendarClock size={14} /> },
  { id: 'snippets', label: 'Snippets', icon: <Film size={14} /> },
  { id: 'radio', label: 'Radio', icon: <Radio size={14} /> },
  { id: 'games', label: 'Vaultle', icon: <Gamepad2 size={14} /> },
  { id: 'stats', label: 'Stats', icon: <BarChart3 size={14} /> },
];

export const TopBar: React.FC = () => {
  const activeView = useUIStore((s) => s.activeView);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const setCommandSearchOpen = useUIStore((s) => s.setCommandSearchOpen);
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
    if (added > 0) pushToast('Library scanned', `Added ${added} Linux folder(s)`, 'success');
  };

  return (
    <header
      className={`theme-surface shrink-0 px-4 md:px-5 border-b border-white/[0.06] flex items-center justify-between gap-3 z-20 select-none ${
        isCompact || isMinimal ? 'h-[48px]' : 'h-[58px]'
      }`}
      style={{
        background: 'rgba(10, 11, 15, 0.56)',
        backdropFilter: 'blur(26px) saturate(1.32)',
        WebkitBackdropFilter: 'blur(26px) saturate(1.32)',
      }}
    >
      {/* Left: Crisp Minimalist Wordmark */}
      {!isMinimal ? (
        <button
          type="button"
          onClick={() => setActiveView('home')}
          className="flex items-center gap-2 shrink-0 group px-1"
        >
          <span className="font-bold tracking-tight text-[15px] text-white group-hover:opacity-90 transition whitespace-nowrap">
            999 Vault
          </span>
        </button>
      ) : (
        <div className="w-6 shrink-0" />
      )}

      {/* Center: Sleek Dark-Glass Navigation Pill with Frosted White Active Tab */}
      <nav
        aria-label="Primary navigation"
        className="flex items-center gap-1 p-1 rounded-full bg-white/[0.045] backdrop-blur-xl border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
      >
        {NAV_TABS.map((tab) => {
          const active =
            activeView === tab.id || (tab.id === 'library' && activeView === 'favorites');
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              title={tab.label}
              className={`flex items-center gap-1.5 ${
                isCompact || isMinimal ? 'px-2.5 py-1' : 'px-3.5 py-1.5'
              } rounded-full text-xs font-semibold transition-all duration-200 ${
                active
                  ? 'bg-white/[0.14] text-white shadow-[0_2px_10px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.16)]'
                  : 'text-white/55 hover:text-white/95 hover:bg-white/[0.06]'
              }`}
              style={
                active && accentButtonStyle === 'outline'
                  ? { border: '1px solid var(--accent)', color: '#ffffff' }
                  : undefined
              }
            >
              {tab.icon}
              {active && <span className="whitespace-nowrap pr-0.5">{tab.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Right: Translucent Search Pill & Crisp White Import Audio Pill */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setCommandSearchOpen(true)}
          className={`flex items-center gap-2 ${
            isMinimal ? 'p-1.5' : 'px-3.5 py-1.5'
          } rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-white/65 hover:text-white text-xs transition`}
          title="Command Palette (Ctrl+K)"
        >
          <Search size={13} />
          {!isMinimal && !isCompact && <span className="hidden lg:inline">Search...</span>}
          {!isMinimal && (
            <kbd className="hidden md:inline px-1.5 py-[1px] text-[9.5px] rounded-md bg-white/[0.08] text-white/55 font-mono">
              Ctrl+K
            </kbd>
          )}
        </button>

        {!isMinimal && (
          <button
            type="button"
            onClick={() => void handleImport()}
            disabled={scanning}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white text-[#0a0b0e] hover:bg-white/90 shadow-[0_4px_16px_rgba(0,0,0,0.28)] transition disabled:opacity-50"
          >
            <FolderPlus size={13} />
            <span className="hidden sm:inline">{scanning ? 'Scanning...' : 'Import Audio'}</span>
          </button>
        )}
      </div>
    </header>
  );
};
