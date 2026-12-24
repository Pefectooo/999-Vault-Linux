import React, { useEffect, useState } from 'react';
import { Film, Search, RefreshCw, Play, Pause, ExternalLink, Info, Music2, Video } from 'lucide-react';
import { fetchAllSnippets } from '../api/juicewrldApi';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useUIStore } from '../stores/useUIStore';
import { vaultApi } from '../utils/vaultBridge';
import type { TrackSnippet } from '../types';

export const SnippetsVault: React.FC = () => {
  const pauseForSnippet = usePlayerStore((s) => s.pauseForSnippet);
  const resumeAfterSnippet = usePlayerStore((s) => s.resumeAfterSnippet);
  const localTracks = useLibraryStore((s) => s.tracks);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const snippetsSearchQuery = useUIStore((s) => s.snippetsSearchQuery);
  const clearSnippetsSearchQuery = useUIStore((s) => s.clearSnippetsSearchQuery);

  const [snippets, setSnippets] = useState<TrackSnippet[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(() => snippetsSearchQuery ?? '');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'video' | 'audio'>('all');
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);

  const loadSnippets = async (nextOffset: number, replace: boolean, bypassCache = false) => {
    setLoading(true);
    try {
      const res = await fetchAllSnippets({
        kind: mediaFilter === 'all' ? undefined : mediaFilter,
        q: search,
        limit: 24,
        offset: nextOffset,
        bypassCache,
      });
      setSnippets((prev) => (replace ? res.snippets : [...prev, ...res.snippets]));
      setTotal(res.total);
      setOffset(nextOffset + res.snippets.length);
      setHasMore(res.hasMore);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (snippetsSearchQuery) {
      setSearch(snippetsSearchQuery);
      clearSnippetsSearchQuery();
    }
  }, [snippetsSearchQuery, clearSnippetsSearchQuery]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadSnippets(0, true);
    }, search ? 260 : 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, mediaFilter]);

  useEffect(() => {
    return () => {
      if (activePreviewId) resumeAfterSnippet();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePreview = (id: string) => {
    if (activePreviewId === id) {
      setActivePreviewId(null);
      resumeAfterSnippet();
    } else {
      if (!activePreviewId) pauseForSnippet();
      setActivePreviewId(id);
    }
  };

  const openLinkedSong = (songId: string) => {
    const local = localTracks.find((t) => t.juicewrldId === songId);
    if (local) openSongInfo(local.id);
    else openCatalogSongInfo(songId);
  };

  return (
    <div className="@container h-full overflow-y-auto px-5 md:px-7 py-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Film size={24} style={{ color: 'var(--accent)' }} />
            <span>Snippets Vault</span>
          </h1>
          <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1">
            Instagram Lives, studio clips &amp; audio previews streamed live from juicewrld.io ({total.toLocaleString()} indexed).
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadSnippets(0, true, true)}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs text-white"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Search + Media Pills */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search snippets, Instagram Lives, tags..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {([
            ['all', 'All Media'],
            ['video', 'Video Clips'],
            ['audio', 'Audio Only'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMediaFilter(id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                mediaFilter === id
                  ? 'text-[#0a0b0e]'
                  : 'bg-white/[0.04] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
              }`}
              style={mediaFilter === id ? { background: 'var(--accent)', borderColor: 'var(--accent)' } : undefined}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Snippets Grid */}
      {snippets.length === 0 && !loading ? (
        <div className="py-16 text-center text-sm text-[var(--text-muted)] vault-panel">
          No snippets found matching your filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 @md:grid-cols-2 @4xl:grid-cols-3 gap-4">
          {snippets.map((snip) => {
            const isPreviewing = activePreviewId === snip.id;
            const linkedSongId = snip.songs?.[0];
            const linkedLocalTrack = linkedSongId
              ? localTracks.find((t) => t.juicewrldId === linkedSongId)
              : undefined;
            return (
              <div
                key={snip.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openContextMenu({
                    snippet: {
                      snippet: snip,
                      linkedLocalTrack,
                      isPreviewing,
                      onTogglePreview: () => togglePreview(snip.id),
                    },
                    x: e.clientX,
                    y: e.clientY,
                  });
                }}
                className="vault-glass rounded-2xl border border-[var(--border-subtle)] overflow-hidden flex flex-col cursor-context-menu"
              >
                <div className="relative h-44 bg-black/45 flex items-center justify-center overflow-hidden">
                  {isPreviewing ? (
                    vaultApi.isElectron ? (
                      <webview src={snip.url} className="w-full h-full" title={snip.title} />
                    ) : (
                      <iframe
                        src={snip.url}
                        title={snip.title}
                        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                        className="w-full h-full border-0"
                      />
                    )
                  ) : snip.poster ? (
                    <img src={snip.poster} alt="" loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-[var(--text-muted)]">
                      {snip.kind === 'audio' ? <Music2 size={32} /> : <Video size={32} />}
                      <span className="text-[11px] font-mono">{snip.category}</span>
                    </div>
                  )}

                  <span
                    className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wider ${
                      snip.kind === 'audio'
                        ? 'bg-sky-500/85 text-black'
                        : 'bg-rose-500/85 text-white'
                    }`}
                  >
                    {snip.kind}
                  </span>

                  {!isPreviewing && (
                    <button
                      type="button"
                      onClick={() => togglePreview(snip.id)}
                      className="absolute inset-0 bg-black/30 hover:bg-black/50 flex items-center justify-center transition group"
                      title="Preview snippet inline (pauses main playback)"
                    >
                      <span
                        className="w-12 h-12 rounded-full flex items-center justify-center shadow-2xl group-hover:scale-110 transition"
                        style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                      >
                        <Play size={18} fill="currentColor" className="ml-0.5" />
                      </span>
                    </button>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white truncate">{snip.title}</h3>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {snip.tagLabels.slice(0, 3).map((tag) => (
                        <span key={tag} className="px-2 py-0.5 rounded bg-white/[0.06] text-[10px] text-[var(--text-secondary)]">
                          {tag}
                        </span>
                      ))}
                      {snip.dateText && (
                        <span className="text-[10.5px] font-mono text-[var(--text-muted)] self-center">
                          {snip.dateText}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => togglePreview(snip.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                      >
                        {isPreviewing ? <Pause size={11} /> : <Play size={11} />}
                        <span>{isPreviewing ? 'Close & Resume' : 'Preview'}</span>
                      </button>

                      {linkedSongId && (
                        <button
                          type="button"
                          onClick={() => openLinkedSong(linkedSongId)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0"
                          style={{ background: 'var(--accent-glow)', color: 'var(--accent)' }}
                        >
                          <Info size={11} /> Linked Song
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void vaultApi.shell.openExternal(snip.url)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/10 shrink-0"
                      title="Open on juicewrld.io"
                    >
                      <ExternalLink size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {hasMore && (
        <div className="pt-2 pb-6 flex justify-center">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadSnippets(offset, false)}
            className="px-5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-[var(--border-subtle)] text-xs font-semibold text-white disabled:opacity-40"
          >
            {loading ? 'Loading...' : `Load More Snippets (${total - snippets.length} left)`}
          </button>
        </div>
      )}
    </div>
  );
};
