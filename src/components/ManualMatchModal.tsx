import React, { useEffect, useState } from 'react';
import { X, Search, RefreshCw, Disc3, Link2, CheckCircle2 } from 'lucide-react';
import { searchJuiceWrldSongsWithAlts, type SearchSongHit } from '../api/juicewrldApi';
import { applyManualSongLink } from '../api/autoTagger';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';
import { cleanTrackTitle } from '../utils/fuzzyMatch';
import { getEraAccent } from '../constants/eras';
import { formatDuration } from '../utils/format';
import type { AudioTrack, JuiceWrldSongDetail } from '../types';

interface ManualMatchModalProps {
  open: boolean;
  track: AudioTrack;
  onClose: () => void;
  onLinked: (detail: JuiceWrldSongDetail) => void;
}

export const ManualMatchModal: React.FC<ManualMatchModalProps> = ({
  open,
  track,
  onClose,
  onLinked,
}) => {
  const updateTrack = useLibraryStore((s) => s.updateTrack);
  const loadLyricsForTrack = usePlayerStore((s) => s.loadLyricsForTrack);
  const pushToast = useUIStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchSongHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [linkingId, setLinkingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery(cleanTrackTitle(track.title || track.fileName));
    setHits([]);
  }, [open, track.id, track.title, track.fileName]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void searchJuiceWrldSongsWithAlts(q, 15)
        .then((res) => {
          if (active) setHits(res);
        })
        .catch(() => {
          if (active) setHits([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 240);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const handleLink = async (hit: SearchSongHit) => {
    setLinkingId(hit.id);
    const res = await applyManualSongLink(track, hit.id);
    setLinkingId(null);
    if (!res.ok || !res.patch || !res.detail) {
      pushToast('Link failed', res.error ?? 'Could not fetch song details.', 'error');
      return;
    }
    updateTrack(track.id, res.patch);
    const mergedTrack: AudioTrack = { ...track, ...res.patch };
    void loadLyricsForTrack(mergedTrack, true);
    pushToast('Song linked', `Linked to "${res.detail.title}"`, 'success');
    onLinked(res.detail);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/72 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="animate-pop-in w-full max-w-2xl max-h-[82vh] flex flex-col rounded-2xl border border-white/12 bg-[#0f121a]/95 backdrop-blur-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white">Manual Match / Search juicewrld.io</h2>
            <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
              File: {track.fileName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-secondary)] hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-[var(--border-subtle)]">
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by official title or alternate title (e.g. What I Claim)..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
              <RefreshCw size={18} className="animate-spin" style={{ color: 'var(--accent)' }} />
              <span>Searching juicewrld.io catalog...</span>
            </div>
          ) : hits.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-muted)]">
              No matches yet. Try searching by an alternate title, leak name, or studio title.
            </div>
          ) : (
            hits.map((hit) => {
              const accent = getEraAccent(hit.era);
              const isCurrent = track.juicewrldId === hit.id;
              return (
                <div
                  key={hit.id}
                  className={`flex items-center gap-3.5 p-3 rounded-xl border transition ${
                    isCurrent
                      ? 'border-[var(--accent)]/60 bg-white/[0.08]'
                      : 'border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center">
                    {hit.cover ? (
                      <img src={hit.cover} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Disc3 size={20} className="text-[var(--text-muted)]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-white truncate">{hit.title}</span>
                      {hit.era && (
                        <span
                          className="shrink-0 px-1.5 py-[1px] rounded text-[9.5px] font-bold"
                          style={{ background: `${accent}24`, color: accent }}
                        >
                          {hit.era}
                        </span>
                      )}
                      <span className="shrink-0 px-1.5 py-[1px] rounded text-[9.5px] font-medium bg-white/[0.08] text-white/80 capitalize">
                        {hit.status}
                      </span>
                    </div>

                    {hit.altTitles && hit.altTitles.length > 0 && (
                      <div className="text-[11px] text-[var(--accent)]/90 truncate mt-0.5">
                        AKA: {hit.altTitles.join(' · ')}
                      </div>
                    )}

                    <div className="text-[10.5px] text-[var(--text-muted)] truncate mt-0.5 font-mono">
                      {hit.dates?.recorded?.text || hit.dates?.released?.text || 'Date unknown'}
                      {hit.duration?.seconds ? ` · ${formatDuration(hit.duration.seconds)}` : ''}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={linkingId !== null}
                    onClick={() => void handleLink(hit)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 transition hover:brightness-110 disabled:opacity-40"
                    style={{
                      background: isCurrent ? 'rgba(16,185,129,0.22)' : 'var(--accent-btn-bg)',
                      color: isCurrent ? '#6ee7b7' : 'var(--accent-btn-color)',
                    }}
                  >
                    {linkingId === hit.id ? (
                      <RefreshCw size={12} className="animate-spin" />
                    ) : isCurrent ? (
                      <CheckCircle2 size={12} />
                    ) : (
                      <Link2 size={12} />
                    )}
                    <span>{linkingId === hit.id ? 'Linking...' : isCurrent ? 'Re-Apply' : 'Link & Apply'}</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
