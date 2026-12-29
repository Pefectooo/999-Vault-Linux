import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Clock,
  Disc3,
  Hash,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  TextQuote,
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useXpStore } from '../stores/useXpStore';
import { vaultApi } from '../utils/vaultBridge';
import { getEffectiveCoverUrl } from '../utils/format';
import {
  computeLyricConcordance,
  highlightBarQuerySegments,
  searchAllLyricsHits,
  type BarFinderLineHit,
  type BarFinderMode,
} from '../utils/lyricSearch';
import type { AudioTrack } from '../types';

interface IndexedLyricEntry {
  trackId: string;
  rawLrc: string;
  source: 'sidecar' | 'vault';
}

interface BarSearchResultRow {
  track: AudioTrack;
  hit: BarFinderLineHit;
  source: 'sidecar' | 'vault';
}

const DEFAULT_MOTIFS = ['999', 'shadows', 'heartbreak', 'demons', 'lucid', 'abyss', 'percs', 'dreams'];

function formatTimestampMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--';
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const BarFinderView: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const seek = usePlayerStore((s) => s.seek);

  const barFinderSearches = useXpStore((s) => s.barFinderSearches);
  const barFinderJumps = useXpStore((s) => s.barFinderJumps);
  const recordBarFinderSearch = useXpStore((s) => s.recordBarFinderSearch);
  const recordBarFinderJump = useXpStore((s) => s.recordBarFinderJump);
  const saveLyricQuote = useXpStore((s) => s.saveLyricQuote);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const [indexedEntries, setIndexedEntries] = useState<IndexedLyricEntry[]>([]);
  const [indexing, setIndexing] = useState(false);
  const [indexProgress, setIndexProgress] = useState({ done: 0, total: 0 });
  const [hasIndexedOnce, setHasIndexedOnce] = useState(false);

  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<BarFinderMode>('phrase');
  const [eraFilter, setEraFilter] = useState<string>('ALL');
  const [syncedOnly, setSyncedOnly] = useState(false);
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});
  const lastLoggedQueryRef = useRef<string>('');

  const availableEras = useMemo(() => {
    const set = new Set<string>();
    for (const t of tracks) {
      if (t.eraCode) set.add(t.eraCode);
    }
    return Array.from(set).sort();
  }, [tracks]);

  const buildIndex = useCallback(async () => {
    if (indexing) return;
    setIndexing(true);
    try {
      const vaultList = await vaultApi.lyrics.list();
      const candidateIds = new Map<string, string | null>();

      for (const item of vaultList) {
        if (!item.empty && trackById.has(item.key)) {
          const track = trackById.get(item.key)!;
          candidateIds.set(track.id, track.lrcPath ?? null);
        }
      }
      for (const t of tracks) {
        if (t.lrcPath && !candidateIds.has(t.id)) {
          candidateIds.set(t.id, t.lrcPath);
        }
      }

      const entriesToLoad = Array.from(candidateIds.entries());
      setIndexProgress({ done: 0, total: entriesToLoad.length });

      const loaded: IndexedLyricEntry[] = [];
      const BATCH = 20;
      for (let i = 0; i < entriesToLoad.length; i += BATCH) {
        const chunk = entriesToLoad.slice(i, i + BATCH);
        const batchRes = await Promise.all(
          chunk.map(async ([trackId, sidecarPath]) => {
            try {
              const res = await vaultApi.lyrics.read(trackId, sidecarPath);
              if (res && res.content.trim().length > 0) {
                return { trackId, rawLrc: res.content, source: res.source };
              }
            } catch {
              // ignore unreadable lrc
            }
            return null;
          })
        );
        for (const item of batchRes) {
          if (item) loaded.push(item);
        }
        setIndexProgress({
          done: Math.min(entriesToLoad.length, i + BATCH),
          total: entriesToLoad.length,
        });
      }

      setIndexedEntries(loaded);
      setHasIndexedOnce(true);
    } finally {
      setIndexing(false);
    }
  }, [indexing, trackById, tracks]);

  useEffect(() => {
    if (!hasIndexedOnce && tracks.length > 0) {
      void buildIndex();
    }
  }, [hasIndexedOnce, tracks.length, buildIndex]);

  const concordance = useMemo(
    () => computeLyricConcordance(indexedEntries, 24),
    [indexedEntries]
  );

  const searchResults = useMemo<BarSearchResultRow[]>(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];

    const rows: BarSearchResultRow[] = [];
    for (const entry of indexedEntries) {
      const track = trackById.get(entry.trackId);
      if (!track) continue;
      if (eraFilter !== 'ALL' && (track.eraCode ?? '') !== eraFilter) continue;

      const hits = searchAllLyricsHits(entry.rawLrc, trimmed, mode, 10);
      for (const hit of hits) {
        if (syncedOnly && hit.startMs === null) continue;
        rows.push({ track, hit, source: entry.source });
      }
    }

    rows.sort((a, b) => {
      if (b.hit.score !== a.hit.score) return b.hit.score - a.hit.score;
      return a.track.title.localeCompare(b.track.title);
    });
    return rows.slice(0, 140);
  }, [query, indexedEntries, trackById, eraFilter, mode, syncedOnly]);

  // Log unique meaningful search for XP/achievements
  useEffect(() => {
    const trimmed = query.trim().toLowerCase();
    if (trimmed.length < 2 || searchResults.length === 0) return;
    if (lastLoggedQueryRef.current === `${mode}:${trimmed}`) return;
    const timer = window.setTimeout(() => {
      lastLoggedQueryRef.current = `${mode}:${trimmed}`;
      recordBarFinderSearch();
    }, 650);
    return () => window.clearTimeout(timer);
  }, [query, mode, searchResults.length, recordBarFinderSearch]);

  const handlePlayAndJump = (row: BarSearchResultRow) => {
    const uniqueTracks = Array.from(new Map(searchResults.map((r) => [r.track.id, r.track])).values());
    const queue = uniqueTracks.length > 0 ? uniqueTracks : [row.track];
    playTrack(row.track, queue);

    if (row.hit.startMs !== null) {
      const targetSec = Math.max(0, row.hit.startMs / 1000 - 0.35);
      // Seek once track audio loads (immediate + staggered fallback)
      window.setTimeout(() => seek(targetSec), 220);
      window.setTimeout(() => seek(targetSec), 650);
    }
    recordBarFinderJump();
  };

  const handleSaveBarQuote = (row: BarSearchResultRow) => {
    const key = `${row.track.id}:${row.hit.lineIndex}`;
    const lines = [row.hit.prevLine, row.hit.matchedLine, row.hit.nextLine].filter(
      (l): l is string => Boolean(l && l.trim().length > 0)
    );
    saveLyricQuote({
      trackId: row.track.id,
      title: row.track.title,
      artist: row.track.artist,
      eraCode: row.track.eraCode ?? null,
      lines: lines.length > 0 ? lines : [row.hit.matchedLine],
      timestampMs: row.hit.startMs ?? null,
      accentColor: '#8b5cf6',
      aspect: 'square',
    });
    setSavedKeys((prev) => ({ ...prev, [key]: true }));
  };

  const uniqueMatchedTrackCount = useMemo(() => {
    return new Set(searchResults.map((r) => r.track.id)).size;
  }, [searchResults]);

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent">
      {/* Header */}
      <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <div className="flex items-center gap-2.5">
            <TextQuote size={20} style={{ color: 'var(--accent)' }} />
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              Bar Finder
            </h1>
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Full-vault lyric concordance across synced `.lrc` archives with exact-second playback jump.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-4 text-xs text-[var(--text-secondary)] font-mono tabular-nums pr-3 border-r border-white/[0.08]">
            <span>{indexedEntries.length} Indexed</span>
            <span>{barFinderSearches} Searches</span>
            <span>{barFinderJumps} Jumps</span>
          </div>

          <button
            onClick={() => void buildIndex()}
            disabled={indexing}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.09] text-[var(--text-primary)] border border-white/[0.08] hover:border-[var(--accent)]/40 flex items-center gap-1.5 disabled:opacity-50 transition"
          >
            <RefreshCw size={13} className={indexing ? 'animate-spin' : ''} />
            {indexing
              ? `Indexing ${indexProgress.done}/${indexProgress.total}`
              : 'Re-Index Vault'}
          </button>
        </div>
      </div>

      {/* Search & Controls Panel */}
      <div className="px-6 py-4 border-b border-white/[0.08] bg-white/[0.015] space-y-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px]">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                mode === 'rhyme'
                  ? 'Enter a rhyme ending word (e.g. pain, sky, heart)...'
                  : mode === 'all-words'
                    ? 'Enter words that appear together in any bar...'
                    : 'Search any lyric phrase or bar across your vault...'
              }
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-sm text-[var(--text-primary)] placeholder:text-white/30 focus:outline-none focus:border-[var(--accent)]/60 focus:ring-1 focus:ring-[var(--accent)]/25 transition"
            />
          </div>

          {/* Search Mode Switcher */}
          <div className="flex items-center bg-white/[0.03] border border-white/[0.08] rounded-xl p-1">
            {(
              [
                { id: 'phrase', label: 'Exact Phrase' },
                { id: 'all-words', label: 'All Words' },
                { id: 'rhyme', label: 'Rhyme End' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setMode(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  mode === opt.id
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.04]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={eraFilter}
            onChange={(e) => setEraFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[#11131c] border border-white/[0.08] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]/60 transition"
          >
            <option value="ALL">All Eras</option>
            {availableEras.map((era) => (
              <option key={era} value={era}>
                {era}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:border-white/[0.14] text-xs text-[var(--text-secondary)] cursor-pointer select-none transition">
            <input
              type="checkbox"
              checked={syncedOnly}
              onChange={(e) => setSyncedOnly(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Timed bars only
          </label>
        </div>

        {/* Indexing Progress Bar */}
        {indexing && indexProgress.total > 0 && (
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-200"
              style={{
                width: `${Math.round((indexProgress.done / indexProgress.total) * 100)}%`,
                background: 'var(--accent)',
              }}
            />
          </div>
        )}

        {/* Concordance Motif Chips */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] shrink-0 flex items-center gap-1">
            <Hash size={12} />
            Vault Motifs:
          </span>
          {(concordance.length > 0
            ? concordance.slice(0, 14).map((c) => ({ word: c.word, count: c.count }))
            : DEFAULT_MOTIFS.map((word) => ({ word, count: null }))
          ).map((motif) => (
            <button
              key={motif.word}
              onClick={() => setQuery(motif.word)}
              className={`px-2.5 py-1 rounded-lg text-xs border shrink-0 transition flex items-center gap-1.5 ${
                query.trim().toLowerCase() === motif.word
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)]/60 ring-1 ring-[var(--accent)]/25 text-[var(--text-primary)]'
                  : 'bg-white/[0.03] border-white/[0.08] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)]/45 hover:bg-white/[0.05]'
              }`}
            >
              <span>{motif.word}</span>
              {motif.count !== null && (
                <span className="text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                  {motif.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Results Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
        {indexedEntries.length === 0 && !indexing ? (
          <div className="max-w-lg mx-auto my-12 p-6 rounded-2xl border border-white/[0.08] bg-white/[0.03] text-center space-y-3">
            <Sparkles size={28} className="mx-auto text-[var(--accent)]" />
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              No Local Lyrics Indexed Yet
            </h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Bar Finder scans every cached `.lrc` file in your Vault plus local sidecar `.lrc` files beside your audio tracks. Open Karaoke on tracks or attach `.lrc` files, then click Re-Index Vault.
            </p>
            <button
              onClick={() => void buildIndex()}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--accent)] text-white inline-flex items-center gap-1.5"
            >
              <RefreshCw size={13} />
              Scan Vault Lyrics Now
            </button>
          </div>
        ) : query.trim().length < 2 ? (
          /* Concordance Overview when query is empty */
          <div className="max-w-5xl mx-auto space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Top Recurring Vocabulary Across {indexedEntries.length} Indexed Tracks
              </h2>
              <span className="text-xs text-[var(--text-muted)]">
                Click any word to inspect every timestamped bar
              </span>
            </div>

            {concordance.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {concordance.map((item) => (
                  <button
                    key={item.word}
                    onClick={() => setQuery(item.word)}
                    className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.05] hover:border-[var(--accent)]/45 hover:ring-1 hover:ring-[var(--accent)]/20 text-left transition group"
                  >
                    <div className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition">
                      {item.word}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                      <span>{item.count} mentions</span>
                      <span>{item.trackCount} tracks</span>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="p-6 rounded-xl border border-dashed border-white/[0.10] bg-white/[0.02] text-center text-xs text-[var(--text-muted)]">
                Type at least 2 characters above to search across your indexed bars.
              </div>
            )}
          </div>
        ) : searchResults.length === 0 ? (
          <div className="max-w-md mx-auto my-14 text-center space-y-2">
            <Search size={28} className="mx-auto text-[var(--text-muted)]" />
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              No matching bars for &ldquo;{query.trim()}&rdquo;
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Try switching to All Words or Rhyme End mode, or clear the Era filter.
            </p>
          </div>
        ) : (
          <div className="max-w-5xl mx-auto space-y-3">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-mono tabular-nums">
              <span>
                {searchResults.length} matching bars across {uniqueMatchedTrackCount} tracks
              </span>
              <span>Jump plays track at exact bar timestamp (+15 XP)</span>
            </div>

            {searchResults.map((row) => {
              const rowKey = `${row.track.id}:${row.hit.lineIndex}`;
              const artUrl = getEffectiveCoverUrl(row.track);
              const segments = highlightBarQuerySegments(row.hit.matchedLine, query, mode);
              const isSaved = Boolean(savedKeys[rowKey]);

              return (
                <div
                  key={rowKey}
                  className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.045] hover:border-[var(--accent)]/45 hover:ring-1 hover:ring-[var(--accent)]/20 transition flex flex-col sm:flex-row sm:items-center gap-4"
                >
                  {/* Track Meta + Bar Context */}
                  <div className="flex items-start gap-3.5 flex-1 min-w-0">
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/[0.05] shrink-0 flex items-center justify-center border border-white/[0.08]">
                      {artUrl ? (
                        <img src={artUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
                      ) : (
                        <Disc3 size={20} className="text-[var(--text-muted)]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                          {row.track.title}
                        </span>
                        <span className="text-xs text-[var(--text-muted)] truncate">
                          {row.track.artist}
                        </span>
                        {row.track.eraCode && (
                          <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--accent)]">
                            {row.track.eraCode}
                          </span>
                        )}
                      </div>

                      {row.hit.prevLine && (
                        <p className="text-xs text-[var(--text-muted)] truncate">
                          {row.hit.prevLine}
                        </p>
                      )}

                      <p className="text-sm font-semibold text-[var(--text-primary)] leading-snug">
                        {segments.map((seg, i) =>
                          seg.highlight ? (
                            <mark
                              key={i}
                              className="px-1 py-0.5 rounded bg-[var(--accent)]/25 text-[var(--text-primary)]"
                            >
                              {seg.text}
                            </mark>
                          ) : (
                            <React.Fragment key={i}>{seg.text}</React.Fragment>
                          )
                        )}
                      </p>

                      {row.hit.nextLine && (
                        <p className="text-xs text-[var(--text-muted)] truncate">
                          {row.hit.nextLine}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Timestamp + Actions */}
                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                    <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                      <Clock size={12} className="text-[var(--accent)]" />
                      {formatTimestampMs(row.hit.startMs)}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handlePlayAndJump(row)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent)] hover:opacity-90 text-white flex items-center gap-1.5 transition"
                      >
                        <Play size={12} fill="currentColor" />
                        {row.hit.startMs !== null ? 'Jump to Bar' : 'Play Track'}
                      </button>

                      <button
                        onClick={() => handleSaveBarQuote(row)}
                        disabled={isSaved}
                        title="Save as Lyric Quote Card"
                        className={`p-1.5 rounded-lg border transition ${
                          isSaved
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            : 'border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.10] hover:border-[var(--accent)]/40 text-[var(--text-secondary)]'
                        }`}
                      >
                        {isSaved ? <BookmarkCheck size={14} /> : <BookmarkPlus size={14} />}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
