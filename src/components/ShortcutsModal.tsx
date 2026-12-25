import React, { useMemo, useState } from 'react';
import { X, Keyboard, Search } from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { usePlayerStore } from '../stores/usePlayerStore';

interface ShortcutItem {
  keys: string[];
  label: string;
  category: 'Playback' | 'Navigation & Views' | 'Studio & Editing' | 'Cues & A–B Loop';
  action?: () => void;
}

export const ShortcutsModal: React.FC = () => {
  const open = useUIStore((s) => s.shortcutsModalOpen);
  const setOpen = useUIStore((s) => s.setShortcutsModalOpen);
  const [query, setQuery] = useState('');

  const items: ShortcutItem[] = useMemo(
    () => [
      // Playback
      {
        keys: ['Space'],
        label: 'Play / Pause',
        category: 'Playback',
        action: () => void usePlayerStore.getState().togglePlayPause(),
      },
      {
        keys: ['←', '→'],
        label: 'Seek -5s / +5s',
        category: 'Playback',
      },
      {
        keys: ['Shift', '← / →'],
        label: 'Previous / Next Track',
        category: 'Playback',
      },
      {
        keys: ['↑', '↓'],
        label: 'Volume Up / Down',
        category: 'Playback',
      },
      {
        keys: ['M'],
        label: 'Mute / Unmute',
        category: 'Playback',
        action: () => usePlayerStore.getState().toggleMute(),
      },
      {
        keys: ['S'],
        label: 'Toggle Smart Shuffle',
        category: 'Playback',
        action: () => usePlayerStore.getState().toggleShuffle(),
      },
      {
        keys: ['R'],
        label: 'Cycle Repeat Mode (Off / All / One)',
        category: 'Playback',
        action: () => usePlayerStore.getState().cycleRepeat(),
      },

      // Navigation & Views
      {
        keys: ['Ctrl', 'K'],
        label: 'Open Command Palette & Quick Search',
        category: 'Navigation & Views',
        action: () => {
          setOpen(false);
          useUIStore.getState().setCommandSearchOpen(true);
        },
      },
      {
        keys: ['?'],
        label: 'Toggle Keyboard Shortcuts Guide',
        category: 'Navigation & Views',
      },
      {
        keys: ['F'],
        label: 'Fullscreen Karaoke Mode',
        category: 'Navigation & Views',
        action: () => {
          setOpen(false);
          useUIStore.getState().setKaraokeOpen(true);
        },
      },
      {
        keys: ['V'],
        label: 'Fullscreen Cinema Visualizer',
        category: 'Navigation & Views',
        action: () => {
          setOpen(false);
          useUIStore.getState().setCinemaOpen(true);
        },
      },
      {
        keys: ['Q'],
        label: 'Toggle Playback Queue Drawer',
        category: 'Navigation & Views',
        action: () => {
          setOpen(false);
          const ui = useUIStore.getState();
          ui.setQueueOpen(!ui.queueOpen);
        },
      },
      {
        keys: ['I'],
        label: 'Current Track Info & Snippets',
        category: 'Navigation & Views',
        action: () => {
          const id = usePlayerStore.getState().currentTrackId;
          if (id) {
            setOpen(false);
            useUIStore.getState().openSongInfo(id);
          }
        },
      },
      {
        keys: ['Esc'],
        label: 'Close Active Modal / Fullscreen Mode',
        category: 'Navigation & Views',
      },

      // Studio & Editing
      {
        keys: ['X'],
        label: 'Open Studio FX Lab (8D, Lo-Fi, Nightcore, AI Stems)',
        category: 'Studio & Editing',
        action: () => {
          setOpen(false);
          useUIStore.getState().setStudioFxOpen(true);
        },
      },
      {
        keys: ['C'],
        label: 'Cut Audio Clip from Current Track (Clip Maker)',
        category: 'Studio & Editing',
        action: () => {
          const st = usePlayerStore.getState();
          if (st.currentTrackId) {
            setOpen(false);
            useUIStore.getState().openClipMaker(st.currentTrackId, st.loopA, st.loopB);
          }
        },
      },
      {
        keys: ['L'],
        label: 'Karaoke Mode / Synced Lyrics',
        category: 'Studio & Editing',
      },

      // Cues & A-B Loop
      {
        keys: ['B'],
        label: 'A–B Loop (Set A → Set B → Clear)',
        category: 'Cues & A–B Loop',
      },
      {
        keys: ['1', '–', '8'],
        label: 'Jump to Hot Cue 1–8 (or set if empty)',
        category: 'Cues & A–B Loop',
      },
      {
        keys: ['Shift', '1–8'],
        label: 'Save / Overwrite Hot Cue 1–8 at current time',
        category: 'Cues & A–B Loop',
      },
    ],
    [setOpen]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        i.keys.some((k) => k.toLowerCase().includes(q))
    );
  }, [items, query]);

  const categories = ['Playback', 'Navigation & Views', 'Studio & Editing', 'Cues & A–B Loop'] as const;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="vault-modal w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden animate-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-[var(--accent)]">
              <Keyboard size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Keyboard Shortcuts</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Click any interactive action below or press its shortcut on your keyboard
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-6 py-3 border-b border-[var(--border-subtle)]">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/45" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search shortcuts (e.g. Clip, Cue, Karaoke, Cinema)..."
              className="vault-input w-full pl-9 pr-3 py-2 text-xs text-white placeholder:text-white/40"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-5">
          {categories.map((cat) => {
            const group = filtered.filter((i) => i.category === cat);
            if (group.length === 0) return null;
            return (
              <div key={cat} className="space-y-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-white/50 px-1">
                  {cat}
                </h3>
                <div className="space-y-1">
                  {group.map((item) => (
                    <div
                      key={`${cat}:${item.label}`}
                      onClick={() => item.action?.()}
                      className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-white/[0.06] bg-white/[0.025] text-xs ${
                        item.action ? 'cursor-pointer hover:bg-white/[0.08] hover:border-white/[0.14] transition' : ''
                      }`}
                    >
                      <span className="text-white/85">{item.label}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.keys.map((k, idx) => (
                          <kbd
                            key={idx}
                            className="px-1.5 py-0.5 rounded-md bg-white/[0.1] border border-white/[0.14] font-mono text-[10.5px] font-semibold text-white whitespace-nowrap"
                          >
                            {k}
                          </kbd>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="col-span-full py-10 text-center text-xs text-white/45">
              No shortcuts matched “{query}”.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
