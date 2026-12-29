import React, { useEffect, useState } from 'react';
import {
  X,
  Search,
  RefreshCw,
  Disc3,
  Sparkles,
  Check,
  Eye,
  Subtitles,
} from 'lucide-react';
import {
  fetchJuiceWrldLyrics,
  matchLocalTrackToJuiceWrld,
  searchJuiceWrldSongsWithAlts,
  type SearchSongHit,
} from '../api/juicewrldApi';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';
import { vaultApi } from '../utils/vaultBridge';
import { cleanTrackTitle, extractAlternateTitles, scoreCatalogCandidate } from '../utils/fuzzyMatch';
import { serializeLrc } from '../utils/lrcParser';
import { isSessionEditTrack } from '../utils/sessionEdits';
import { getEraAccent } from '../constants/eras';
import { formatDuration } from '../utils/format';
import type { ParsedLyrics } from '../types';

type PreviewEntry = ParsedLyrics | 'loading' | 'none';

export const LyricsSyncModal: React.FC = () => {
  const trackId = useUIStore((s) => s.lyricsSyncTrackId);
  const close = () => useUIStore.getState().openLyricsSync(null);
  const pushToast = useUIStore((s) => s.pushToast);

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === trackId));
  const updateTrack = useLibraryStore((s) => s.updateTrack);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const setCurrentLyrics = usePlayerStore((s) => s.setCurrentLyrics);

  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchSongHit[]>([]);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, PreviewEntry>>({});

  useEffect(() => {
    if (!trackId || !track) return;
    setQuery(cleanTrackTitle(track.title || track.fileName));
    setHits([]);
    setExpandedId(null);
    setPreviews({});
    setAutoSyncing(false);
    setApplyingId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId]);

  useEffect(() => {
    if (!trackId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [trackId]);

  useEffect(() => {
    if (!trackId) return;
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoadingSearch(true);
      void searchJuiceWrldSongsWithAlts(q, 15)
        .then((res) => {
          if (active) setHits(res);
        })
        .catch(() => {
          if (active) setHits([]);
        })
        .finally(() => {
          if (active) setLoadingSearch(false);
        });
    }, 240);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [trackId, query]);

  if (!trackId || !track) return null;

  const commitLyrics = async (
    parsed: ParsedLyrics,
    songId: string,
    songTitle: string
  ) => {
    const lrcContent =
      parsed.rawLrc && parsed.rawLrc.trim().length > 0
        ? parsed.rawLrc
        : serializeLrc(parsed, { title: songTitle, artist: track.artist });
    await vaultApi.lyrics.write(track.id, lrcContent, null);
    updateTrack(track.id, {
      hasSyncedLyrics: parsed.synced,
      ...(isSessionEditTrack(track) ? { customSessionLyrics: true } : {}),
      ...(track.juicewrldId ? {} : { juicewrldId: songId }),
    });
    if (currentTrackId === track.id) {
      setCurrentLyrics({ ...parsed, rawLrc: lrcContent });
    }
    pushToast(
      'Lyrics synced',
      `Applied from "${songTitle}"`,
      'success'
    );
    close();
  };

  const handleAutoSync = async () => {
    setAutoSyncing(true);
    try {
      const match = await matchLocalTrackToJuiceWrld(track);
      if (!match) {
        pushToast('Auto sync found no match', 'Try searching manually below.', 'warning');
        return;
      }
      if (!match.matchScore.autoApplySafe) {
        pushToast(
          'Duration or title mismatch — confirm manually',
          `"${match.detail.title}" scored ${Math.round(match.confidence * 100)}% (${match.matchScore.reason}). Preview and apply manually below.`,
          'warning'
        );
        return;
      }
      const songId = match.detail.id;
      const songTitle = match.detail.title;
      const remote = await fetchJuiceWrldLyrics(songId);
      if (!remote || remote.lines.length === 0) {
        pushToast('No lyrics returned', `Search manually below for "${track.title}".`, 'warning');
        return;
      }
      await commitLyrics(remote, songId, songTitle);
    } catch {
      pushToast('Auto sync failed', 'Try searching manually below.', 'error');
    } finally {
      setAutoSyncing(false);
    }
  };

  const handleTogglePreview = async (hit: SearchSongHit) => {
    if (expandedId === hit.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(hit.id);
    if (previews[hit.id]) return;

    setPreviews((prev) => ({ ...prev, [hit.id]: 'loading' }));
    try {
      const remote = await fetchJuiceWrldLyrics(hit.id);
      if (remote && remote.lines.length > 0) {
        setPreviews((prev) => ({ ...prev, [hit.id]: remote }));
      } else {
        setPreviews((prev) => ({ ...prev, [hit.id]: 'none' }));
      }
    } catch {
      setPreviews((prev) => ({ ...prev, [hit.id]: 'none' }));
    }
  };

  const handleApplySong = async (hit: SearchSongHit) => {
    setApplyingId(hit.id);
    try {
      const cached = previews[hit.id];
      const remote =
        cached && cached !== 'loading' && cached !== 'none'
          ? cached
          : await fetchJuiceWrldLyrics(hit.id);
      if (!remote || remote.lines.length === 0) {
        setPreviews((prev) => ({ ...prev, [hit.id]: 'none' }));
        pushToast('No lyrics available', `"${hit.title}" has no lyrics on juicewrld.io.`, 'warning');
        return;
      }
      await commitLyrics(remote, hit.id, hit.title);
    } catch {
      pushToast('Failed to fetch lyrics', `Could not load lyrics for "${hit.title}".`, 'error');
    } finally {
      setApplyingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={close}
    >
      <div
        className="animate-pop-in w-full max-w-2xl max-h-[84vh] flex flex-col rounded-2xl border border-white/12 bg-[#0f121a]/95 backdrop-blur-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Subtitles size={16} style={{ color: 'var(--accent)' }} />
              <span>Sync Lyrics</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
              {track.title} — {track.fileName}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-secondary)] hover:text-white transition"
          >
            <X size={16} />
          </button>
        </div>

        {/* Auto Sync Quick Action */}
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-white/[0.025] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white">Automatic Match</div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Best match via linked ID or title, or pick manually &amp; preview lines below.
            </div>
          </div>
          <button
            type="button"
            disabled={autoSyncing || applyingId !== null}
            onClick={() => void handleAutoSync()}
            className="shrink-0 flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110 disabled:opacity-50"
            style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {autoSyncing ? (
              <RefreshCw size={13} className="animate-spin" />
            ) : (
              <Sparkles size={13} />
            )}
            <span>{autoSyncing ? 'Syncing...' : 'Auto Sync from juicewrld.io'}</span>
          </button>
        </div>

        {/* Manual Search Bar */}
        <div className="px-5 py-3 border-b border-[var(--border-subtle)]">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)] mb-2">
            Or Search juicewrld.io Manually &amp; Preview Verse
          </div>
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by official title or alternate title..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        {/* Search Results with Expandable Verse Preview */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {loadingSearch ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
              <RefreshCw size={18} className="animate-spin" style={{ color: 'var(--accent)' }} />
              <span>Searching juicewrld.io catalog...</span>
            </div>
          ) : hits.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-muted)]">
              No matching songs yet. Try searching another title, leak name, or alternate name.
            </div>
          ) : (
            hits
              .map((hit) => ({
                hit,
                score: scoreCatalogCandidate(
                  {
                    title: track.title,
                    fileName: track.fileName,
                    altTitles: track.altTitles ?? [],
                    durationSec: track.duration || null,
                    artist: track.artist,
                    eraCode: track.eraCode,
                  },
                  {
                    title: hit.title,
                    altTitles: extractAlternateTitles(hit),
                    durationSec: hit.duration?.seconds ?? null,
                    eraCode: hit.era ?? null,
                    versionLabel: hit.versionLabel ?? null,
                  }
                ),
              }))
              .sort((a, b) => b.score.confidence - a.score.confidence)
              .map(({ hit, score }) => {
              const accent = getEraAccent(hit.era);
              const isExpanded = expandedId === hit.id;
              const isCurrentLink = track.juicewrldId === hit.id;
              const preview = previews[hit.id];
              const previewLines =
                preview && preview !== 'loading' && preview !== 'none'
                  ? preview.lines.filter((l) => l.text.trim().length > 0).slice(0, 8)
                  : [];
              const pct = Math.round(score.confidence * 100);
              const confidenceTone =
                score.durationGuardStatus === 'mismatch'
                  ? 'bg-rose-500/18 text-rose-300 border border-rose-500/30'
                  : pct >= 90
                    ? 'bg-emerald-500/18 text-emerald-300 border border-emerald-500/30'
                    : pct >= 72
                      ? 'bg-amber-500/18 text-amber-300 border border-amber-500/30'
                      : 'bg-white/[0.07] text-[var(--text-muted)] border border-white/[0.08]';

              return (
                <div
                  key={hit.id}
                  className={`rounded-xl border transition overflow-hidden ${
                    isExpanded || isCurrentLink
                      ? 'border-[var(--accent)]/50 bg-white/[0.06]'
                      : 'border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.05]'
                  }`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => void handleTogglePreview(hit)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void handleTogglePreview(hit);
                      }
                    }}
                    className="flex items-center gap-3 p-3 cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-lg overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center">
                      {hit.cover ? (
                        <img src={hit.cover} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <Disc3 size={18} className="text-[var(--text-muted)]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-xs sm:text-sm font-semibold text-white truncate">
                          {hit.title}
                        </span>
                        <span
                          title={score.reason}
                          className={`shrink-0 px-1.5 py-[1px] rounded text-[9.5px] font-mono font-semibold ${confidenceTone}`}
                        >
                          {pct}%
                        </span>
                        {score.aliasMatched && (
                          <span className="shrink-0 px-1.5 py-[1px] rounded text-[9.5px] font-medium bg-indigo-500/18 text-indigo-300 border border-indigo-500/25">
                            Alias
                          </span>
                        )}
                        {hit.era && (
                          <span
                            className="shrink-0 px-1.5 py-[1px] rounded text-[9.5px] font-bold"
                            style={{ background: `${accent}24`, color: accent }}
                          >
                            {hit.era}
                          </span>
                        )}
                        <span
                          className={`shrink-0 px-1.5 py-[1px] rounded text-[9.5px] font-semibold ${
                            hit.hasLyrics
                              ? 'bg-emerald-500/18 text-emerald-300'
                              : 'bg-white/[0.07] text-[var(--text-muted)]'
                          }`}
                        >
                          {hit.hasLyrics ? 'Has Lyrics' : 'No Lyrics'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[var(--text-muted)] mt-0.5">
                        {hit.duration?.seconds ? (
                          <span className="font-mono">
                            {formatDuration(hit.duration.seconds)}
                            {score.durationDeltaSec !== null && (
                              <span
                                className={
                                  score.durationGuardStatus === 'mismatch'
                                    ? ' ml-1 text-rose-300 font-semibold'
                                    : score.durationGuardStatus === 'warn'
                                      ? ' ml-1 text-amber-300'
                                      : ' ml-1 text-emerald-300/80'
                                }
                              >
                                (Δ{Math.round(score.durationDeltaSec)}s)
                              </span>
                            )}
                          </span>
                        ) : null}
                        {hit.versionLabel && <span>{hit.versionLabel}</span>}
                        {hit.altTitles && hit.altTitles.length > 0 && (
                          <span className="truncate">AKA: {hit.altTitles.slice(0, 3).join(', ')}</span>
                        )}
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void handleTogglePreview(hit)}
                        className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition ${
                          isExpanded
                            ? 'bg-white/15 border-white/20 text-white'
                            : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-[var(--text-secondary)] hover:text-white'
                        }`}
                        title="Preview opening verse"
                      >
                        <Eye size={12} />
                        <span>{isExpanded ? 'Hide' : 'Preview'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={applyingId !== null || autoSyncing || preview === 'none'}
                        onClick={() => void handleApplySong(hit)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition hover:brightness-110 disabled:opacity-40"
                        style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                      >
                        {applyingId === hit.id ? (
                          <RefreshCw size={12} className="animate-spin" />
                        ) : (
                          <Check size={12} />
                        )}
                        <span>Apply</span>
                      </button>
                    </div>
                  </div>

                  {/* Expandable Verse Preview */}
                  {isExpanded && (
                    <div className="px-4 pb-3.5 pt-2 border-t border-white/[0.07] bg-black/25 space-y-2.5">
                      {preview === 'loading' ? (
                        <div className="flex items-center gap-2 py-3 text-xs text-[var(--text-muted)]">
                          <RefreshCw size={13} className="animate-spin" style={{ color: 'var(--accent)' }} />
                          <span>Loading lyric preview...</span>
                        </div>
                      ) : preview === 'none' || !preview ? (
                        <p className="text-xs text-[var(--text-muted)] py-2">
                          No lyrics found on juicewrld.io for this entry.
                        </p>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-white/[0.08] text-[10px] font-semibold text-white/90">
                                {preview.wordSynced
                                  ? 'Word Sync'
                                  : preview.synced
                                    ? 'Line Sync'
                                    : 'Plain Text'}
                              </span>
                              <span className="text-[10.5px] font-mono text-[var(--text-muted)]">
                                {preview.lines.length} lines
                              </span>
                            </div>
                            <span className="text-[10px] text-[var(--text-muted)]">
                              Opening preview
                            </span>
                          </div>

                          <div className="rounded-xl bg-black/35 border border-white/[0.06] px-3.5 py-2.5 space-y-1">
                            {previewLines.length === 0 ? (
                              <p className="text-xs text-[var(--text-muted)] italic">Empty lyric text.</p>
                            ) : (
                              previewLines.map((line, i) => (
                                <p
                                  key={`${hit.id}-p-${i}`}
                                  className="text-xs text-white/88 leading-relaxed"
                                >
                                  {line.text}
                                </p>
                              ))
                            )}
                            {preview.lines.length > previewLines.length && (
                              <p className="text-[10.5px] text-[var(--text-muted)] pt-1 italic">
                                … +{preview.lines.length - previewLines.length} more lines
                              </p>
                            )}
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="button"
                              disabled={applyingId !== null || autoSyncing}
                              onClick={() => void handleApplySong(hit)}
                              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition hover:brightness-110 disabled:opacity-40"
                              style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                            >
                              {applyingId === hit.id ? (
                                <RefreshCw size={12} className="animate-spin" />
                              ) : (
                                <Check size={12} />
                              )}
                              <span>Apply These Lyrics</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
