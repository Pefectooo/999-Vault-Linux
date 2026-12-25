import React from 'react';
import { X, ExternalLink, CheckCircle2, ThumbsUp, BookOpen } from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { vaultApi } from '../utils/vaultBridge';

export const GeniusDrawer: React.FC = () => {
  const drawer = useUIStore((s) => s.geniusDrawer);
  const close = useUIStore((s) => s.closeGeniusDrawer);

  if (!drawer.open || !drawer.data) return null;
  const { data, activeAnnotationId } = drawer;

  const sortedAnnotations = activeAnnotationId
    ? [...data.annotations].sort((a, b) =>
        a.id === activeAnnotationId ? -1 : b.id === activeAnnotationId ? 1 : b.votesTotal - a.votesTotal
      )
    : data.annotations;

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md vault-modal rounded-none border-l border-[var(--border-strong)] shadow-2xl flex flex-col animate-pop-in">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#ffff64]/15 text-[#ffff64] flex items-center justify-center shrink-0">
            <BookOpen size={16} />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">Genius Annotations</div>
            <div className="text-[11px] text-[var(--text-muted)] truncate">{data.fullTitle}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={close}
          className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {data.description && (
          <div className="p-4 rounded-xl bg-white/[0.04] border border-[var(--border-subtle)]">
            <div className="text-[10.5px] uppercase tracking-[0.14em] text-[#ffff64] font-semibold mb-1.5">
              About This Track
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
              {data.description}
            </p>
          </div>
        )}

        {sortedAnnotations.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            No Genius annotations were found for this song.
          </div>
        ) : (
          sortedAnnotations.map((ann) => {
            const focused = ann.id === activeAnnotationId;
            return (
              <div
                key={ann.id}
                className={`p-4 rounded-xl border transition ${
                  focused
                    ? 'bg-[#ffff64]/[0.08] border-[#ffff64]/45'
                    : 'bg-white/[0.04] border-[var(--border-subtle)]'
                }`}
              >
                <blockquote className="text-xs font-semibold text-white italic border-l-2 border-[#ffff64]/70 pl-3 mb-2.5 whitespace-pre-line">
                  “{ann.fragment}”
                </blockquote>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
                  {ann.body}
                </p>
                <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                  <span className="flex items-center gap-2">
                    {ann.verified && (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 size={11} /> Verified
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <ThumbsUp size={10} /> {ann.votesTotal}
                    </span>
                    {ann.authors[0] && <span>by {ann.authors[0]}</span>}
                  </span>
                  <button
                    type="button"
                    onClick={() => void vaultApi.shell.openExternal(ann.url)}
                    className="inline-flex items-center gap-1 hover:text-white"
                  >
                    <span>Genius</span>
                    <ExternalLink size={10} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
