import React, { useMemo, useState } from 'react';
import { X, Keyboard, Search } from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { usePlayerStore } from '../stores/usePlayerStore';

interface ShortcutItem {
  keys: string[];
  label: string;
  category: 'Odtwarzanie' | 'Nawigacja i Widoki' | 'Studio i Edycja' | 'Cue i Pętla A–B';
  action?: () => void;
}

export const ShortcutsModal: React.FC = () => {
  const open = useUIStore((s) => s.shortcutsModalOpen);
  const setOpen = useUIStore((s) => s.setShortcutsModalOpen);
  const [query, setQuery] = useState('');

  const items: ShortcutItem[] = useMemo(
    () => [
      // Odtwarzanie
      {
        keys: ['Spacja'],
        label: 'Odtwarzaj / Pauza',
        category: 'Odtwarzanie',
        action: () => void usePlayerStore.getState().togglePlayPause(),
      },
      {
        keys: ['←', '→'],
        label: 'Przewiń -5s / +5s',
        category: 'Odtwarzanie',
      },
      {
        keys: ['Shift', '← / →'],
        label: 'Poprzedni / Następny utwór',
        category: 'Odtwarzanie',
      },
      {
        keys: ['↑', '↓'],
        label: 'Zwiększ / Zmniejsz głośność',
        category: 'Odtwarzanie',
      },
      {
        keys: ['M'],
        label: 'Wycisz / Odcisz dźwięk',
        category: 'Odtwarzanie',
        action: () => usePlayerStore.getState().toggleMute(),
      },
      {
        keys: ['S'],
        label: 'Przełącz Smart Shuffle',
        category: 'Odtwarzanie',
        action: () => usePlayerStore.getState().toggleShuffle(),
      },
      {
        keys: ['R'],
        label: 'Zmień tryb powtarzania (Wył. / Wszystkie / Jeden)',
        category: 'Odtwarzanie',
        action: () => usePlayerStore.getState().cycleRepeat(),
      },

      // Nawigacja i Widoki
      {
        keys: ['Ctrl', 'K'],
        label: 'Otwórz Paletę Komend i wyszukiwanie',
        category: 'Nawigacja i Widoki',
        action: () => {
          setOpen(false);
          useUIStore.getState().setCommandSearchOpen(true);
        },
      },
      {
        keys: ['?'],
        label: 'Pokaż / Ukryj ściągawkę skrótów',
        category: 'Nawigacja i Widoki',
      },
      {
        keys: ['F'],
        label: 'Pełnoekranowy tryb Karaoke',
        category: 'Nawigacja i Widoki',
        action: () => {
          setOpen(false);
          useUIStore.getState().setKaraokeOpen(true);
        },
      },
      {
        keys: ['V'],
        label: 'Pełnoekranowy Cinema Visualizer',
        category: 'Nawigacja i Widoki',
        action: () => {
          setOpen(false);
          useUIStore.getState().setCinemaOpen(true);
        },
      },
      {
        keys: ['Q'],
        label: 'Otwórz / Zamknij kolejkę odtwarzania',
        category: 'Nawigacja i Widoki',
        action: () => {
          setOpen(false);
          const ui = useUIStore.getState();
          ui.setQueueOpen(!ui.queueOpen);
        },
      },
      {
        keys: ['I'],
        label: 'Informacje o bieżącym utworze',
        category: 'Nawigacja i Widoki',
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
        label: 'Zamknij aktywne okno / tryb pełnoekranowy',
        category: 'Nawigacja i Widoki',
      },

      // Studio i Edycja
      {
        keys: ['X'],
        label: 'Otwórz Studio FX Lab (8D, Lo-Fi, Nightcore, AI Stems)',
        category: 'Studio i Edycja',
        action: () => {
          setOpen(false);
          useUIStore.getState().setStudioFxOpen(true);
        },
      },
      {
        keys: ['C'],
        label: 'Wytnij fragment bieżącego utworu (Clip Maker)',
        category: 'Studio i Edycja',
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
        label: 'Tryb Karaoke / Tekst utworu',
        category: 'Studio i Edycja',
      },

      // Cue i Pętla A-B
      {
        keys: ['B'],
        label: 'Pętla A–B (ustaw A → ustaw B → wyłącz)',
        category: 'Cue i Pętla A–B',
      },
      {
        keys: ['1', '–', '8'],
        label: 'Skocz do punktu Cue 1–8 (lub ustaw jeśli pusty)',
        category: 'Cue i Pętla A–B',
      },
      {
        keys: ['Shift', '1–8'],
        label: 'Zapisz / nadpisz punkt Cue 1–8 w bieżącym czasie',
        category: 'Cue i Pętla A–B',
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

  const categories = ['Odtwarzanie', 'Nawigacja i Widoki', 'Studio i Edycja', 'Cue i Pętla A–B'] as const;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-2xl border border-white/[0.12] bg-[#0b0e16]/96 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-[var(--accent)]">
              <Keyboard size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Skróty klawiszowe</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Kliknij dowolną akcję z symbolem uruchomienia lub naciśnij skrót z klawiatury
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition"
            aria-label="Zamknij"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-6 py-3 border-b border-white/[0.07]">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/45" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj skrótu (np. Clip, Cue, Karaoke, Cinema)..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/40 border border-white/[0.1] text-xs text-white placeholder:text-white/40 outline-none focus:border-[var(--accent)]"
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
              Brak pasujących skrótów dla „{query}”.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
