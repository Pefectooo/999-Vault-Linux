import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Check, GitCompareArrows } from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';
import { findTrackVersions, getVersionDisplayLabel } from '../utils/versionGrouping';
import { formatDuration } from '../utils/format';
import type { AudioTrack } from '../types';

interface VersionSwitcherProps {
  track: AudioTrack | null | undefined;
  placement?: 'up' | 'down';
  align?: 'left' | 'right';
}

export const VersionSwitcher: React.FC<VersionSwitcherProps> = ({
  track,
  placement = 'up',
  align = 'left',
}) => {
  const tracks = useLibraryStore((s) => s.tracks);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const pushHudToast = useUIStore((s) => s.pushHudToast);
  const openAbCompare = useUIStore((s) => s.openAbCompare);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const versions = useMemo(() => findTrackVersions(track, tracks), [track, tracks]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!track || versions.length <= 1) return null;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="inline-flex items-center gap-1 px-2 py-[2px] rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-[10px] font-semibold text-white transition whitespace-nowrap"
        title="Switch between local versions/mixes of this track"
      >
        <Layers size={10} style={{ color: 'var(--accent)' }} />
        <span>Versions ({versions.length})</span>
      </button>

      {open && (
        <div
          className={`animate-pop-in absolute ${placement === 'up' ? 'bottom-8' : 'top-8'} ${
            align === 'right' ? 'right-0' : 'left-0'
          } w-72 p-2 rounded-2xl border border-white/14 bg-[#10131c]/96 backdrop-blur-2xl shadow-2xl z-50 space-y-1`}
        >
          <div className="px-2 py-1 text-[10px] uppercase tracking-wider font-bold text-white/55">
            Local Versions ({versions.length})
          </div>
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {versions.map((v) => {
              const isCurrent = v.id === currentTrackId;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    void playTrack(v);
                    pushHudToast('Switched Version', getVersionDisplayLabel(v), 'info');
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition ${
                    isCurrent ? 'bg-white/[0.12] text-white' : 'hover:bg-white/[0.07] text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold truncate text-white">{v.title}</span>
                      <span
                        className="shrink-0 text-[9px] font-mono px-1.5 py-[1px] rounded"
                        style={{ background: 'var(--accent-glow)', color: 'var(--accent)' }}
                      >
                        {getVersionDisplayLabel(v)}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                      {v.codec}
                      {v.lossless ? ' LOSSLESS' : v.bitrate ? ` · ${v.bitrate}k` : ''} · {formatDuration(v.duration)}
                    </div>
                  </div>
                  {isCurrent && <Check size={13} className="shrink-0" style={{ color: 'var(--accent)' }} />}
                </button>
              );
            })}
          </div>
          <div className="pt-1 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                const sibling = versions.find((v) => v.id !== track.id) ?? versions[1];
                openAbCompare(track.id, sibling?.id ?? null);
                setOpen(false);
              }}
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white transition"
            >
              <GitCompareArrows size={13} style={{ color: 'var(--accent)' }} />
              <span>Compare A/B Synced</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
