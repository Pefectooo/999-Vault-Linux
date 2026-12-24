import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Send, X } from 'lucide-react';
import { searchGameSongs, type SongSearchSuggestion } from '../../utils/vaultleEngine';
import type { GameSongRecord } from '../../types';

interface SongAutocompleteProps {
  pool: GameSongRecord[];
  excludedIds: Set<string>;
  disabled?: boolean;
  placeholder?: string;
  submitLabel?: string;
  onSubmitSong: (song: GameSongRecord, matchedAlias: string | null) => void;
  onSubmitFreeText?: (rawText: string) => void;
}

export const SongAutocomplete: React.FC<SongAutocompleteProps> = ({
  pool,
  excludedIds,
  disabled = false,
  placeholder = 'Search song title or AKA alias...',
  submitLabel = 'Guess',
  onSubmitSong,
  onSubmitFreeText,
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selected, setSelected] = useState<SongSearchSuggestion | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const suggestions = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return searchGameSongs(trimmed, pool, 14).filter((s) => !excludedIds.has(s.song.id)).slice(0, 8);
  }, [query, pool, excludedIds]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const commitSuggestion = (item: SongSearchSuggestion) => {
    setSelected(item);
    setQuery(item.matchedAlias ? `${item.song.title} (${item.matchedAlias})` : item.song.title);
    setOpen(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) return;

    if (selected) {
      onSubmitSong(selected.song, selected.matchedAlias);
      setQuery('');
      setSelected(null);
      setOpen(false);
      return;
    }

    if (suggestions.length > 0) {
      const pick = suggestions[Math.min(activeIndex, suggestions.length - 1)]!;
      onSubmitSong(pick.song, pick.matchedAlias);
      setQuery('');
      setSelected(null);
      setOpen(false);
      return;
    }

    const raw = query.trim();
    if (raw.length >= 2 && onSubmitFreeText) {
      onSubmitFreeText(raw);
      setQuery('');
      setSelected(null);
      setOpen(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setActiveIndex((i) => (i + 1) % suggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setActiveIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Enter' && open && suggestions.length > 0 && !selected) {
      e.preventDefault();
      const pick = suggestions[Math.min(activeIndex, suggestions.length - 1)]!;
      onSubmitSong(pick.song, pick.matchedAlias);
      setQuery('');
      setSelected(null);
      setOpen(false);
    }
  };

  const canSubmit = !disabled && (Boolean(selected) || suggestions.length > 0 || (Boolean(onSubmitFreeText) && query.trim().length >= 2));

  return (
    <div ref={containerRef} className="relative w-full">
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            size={15}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            disabled={disabled}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(null);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
            className="w-full h-11 pl-10 pr-9 rounded-xl bg-white/[0.06] border border-white/[0.12] text-sm text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)] focus:bg-white/[0.08] transition disabled:opacity-50"
          />
          {query && !disabled && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelected(null);
                inputRef.current?.focus();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--text-muted)] hover:text-white transition"
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={!canSubmit}
          className="h-11 px-5 rounded-xl text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
          style={{
            background: 'var(--accent)',
            color: 'var(--accent-contrast)',
          }}
        >
          <Send size={14} />
          <span>{submitLabel}</span>
        </button>
      </form>

      {open && query.trim().length > 0 && (
        <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl bg-[#0e1017]/96 backdrop-blur-2xl border border-white/[0.12] shadow-[0_20px_50px_rgba(0,0,0,0.72)] overflow-hidden">
          {suggestions.length === 0 ? (
            <div className="px-4 py-3 text-xs text-[var(--text-muted)]">
              No matching catalog or vault titles found for &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            <ul role="listbox" className="max-h-72 overflow-y-auto divide-y divide-white/[0.05]">
              {suggestions.map((item, idx) => {
                const isActive = idx === activeIndex;
                const altsPreview = item.song.altTitles.slice(0, 3);
                return (
                  <li key={item.song.id} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitSuggestion(item);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition ${
                        isActive ? 'bg-white/[0.1]' : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-white truncate">
                          {item.song.title}
                        </div>
                        {altsPreview.length > 0 && (
                          <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                            AKA:{' '}
                            {altsPreview.map((alt, aIdx) => (
                              <React.Fragment key={alt}>
                                {aIdx > 0 && <span className="text-[var(--text-muted)]"> · </span>}
                                <span
                                  className={
                                    item.matchedAlias === alt
                                      ? 'font-semibold text-[var(--accent)]'
                                      : undefined
                                  }
                                >
                                  {alt}
                                </span>
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                        {item.song.eraCode && <span>{item.song.eraCode}</span>}
                        {item.song.eraCode && item.song.recordedYear && <span aria-hidden="true">·</span>}
                        {item.song.recordedYear && <span>{item.song.recordedYear}</span>}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
