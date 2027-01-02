import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, Trash2, X } from 'lucide-react';
import {
  findPlaylistDuplicates,
  selectDuplicateIndicesToRemove,
  type DuplicateGroup,
} from '../utils/playlistDedup';
import { formatBytes, formatDuration } from '../utils/format';
import type { AudioTrack } from '../types';

interface PlaylistDuplicatesModalProps {
  open: boolean;
  playlistName: string;
  trackIds: string[];
  tracksById: Map<string, AudioTrack>;
  onClose: () => void;
  onApplyRemoval: (indicesToRemove: number[]) => void;
}

export const PlaylistDuplicatesModal: React.FC<PlaylistDuplicatesModalProps> = ({
  open,
  playlistName,
  trackIds,
  tracksById,
  onClose,
  onApplyRemoval,
}) => {
  const report = useMemo(
    () => findPlaylistDuplicates(trackIds, tracksById),
    [trackIds, tracksById]
  );

  const [tab, setTab] = useState<'exact' | 'potential'>('exact');
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() =>
    selectDuplicateIndicesToRemove(report.exactGroups, 'first')
  );

  if (!open) return null;

  const activeGroups: DuplicateGroup[] =
    tab === 'exact' ? report.exactGroups : report.potentialGroups;

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const applyStrategy = (strategy: 'first' | 'last' | 'highest-quality') => {
    const picked = selectDuplicateIndicesToRemove(activeGroups, strategy);
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      for (const g of activeGroups) {
        for (const e of g.entries) next.delete(e.index);
      }
      for (const i of picked) next.add(i);
      return next;
    });
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[82vh] flex flex-col rounded-2xl bg-[#11131b] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Copy size={16} className="text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">
                Duplicate Detector — {playlistName}
              </h2>
              <p className="text-[11px] text-white/55">
                Versioned edits like [Session Edit], (Stem), (v2), (Demo), and (Slowed) are kept distinct.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-white/75"
            aria-label="Close duplicate detector"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-white/[0.06] bg-black/20">
          <div className="inline-flex rounded-xl bg-white/[0.05] border border-white/[0.08] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('exact')}
              className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                tab === 'exact' ? 'bg-amber-400 text-black' : 'text-white/70 hover:text-white'
              }`}
            >
              Exact Duplicates ({report.exactRemoveCount})
            </button>
            <button
              type="button"
              onClick={() => setTab('potential')}
              className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                tab === 'potential' ? 'bg-violet-400 text-black' : 'text-white/70 hover:text-white'
              }`}
            >
              Potential Duplicates ({report.potentialCount})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => applyStrategy('first')}
              className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-white/85 font-medium cursor-pointer"
            >
              Keep First
            </button>
            <button
              type="button"
              onClick={() => applyStrategy('last')}
              className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-white/85 font-medium cursor-pointer"
            >
              Keep Last
            </button>
            <button
              type="button"
              onClick={() => applyStrategy('highest-quality')}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-200 font-medium cursor-pointer"
            >
              Keep Highest Quality
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {activeGroups.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Check size={24} className="mx-auto text-emerald-400" />
              <p className="text-sm font-semibold text-white">
                No {tab === 'exact' ? 'exact' : 'potential'} duplicates found
              </p>
            </div>
          ) : (
            activeGroups.map((group) => (
              <div
                key={group.key}
                className="rounded-xl bg-white/[0.03] border border-white/[0.08] overflow-hidden"
              >
                <div className="px-3.5 py-2 border-b border-white/[0.06] flex items-center justify-between gap-2 bg-black/20">
                  <span className="text-xs font-semibold text-white truncate">{group.label}</span>
                  <span className="text-[10px] font-mono text-white/50">
                    {group.entries.length} entries
                  </span>
                </div>
                <div className="divide-y divide-white/[0.05]">
                  {group.entries.map((entry) => {
                    const checked = selectedIndices.has(entry.index);
                    return (
                      <label
                        key={`${group.key}-${entry.index}`}
                        className={`flex items-center gap-3 px-3.5 py-2.5 text-[11px] cursor-pointer transition ${
                          checked ? 'bg-rose-500/10' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleIndex(entry.index)}
                          className="accent-rose-400 shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-white/45">#{entry.index + 1}</span>
                            <span className="text-white/90 font-medium truncate">
                              {entry.track?.title || entry.trackId}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.07] font-mono text-[9.5px] text-white/75">
                              {entry.format || 'AUDIO'}
                            </span>
                            {entry.bitrate > 0 && (
                              <span className="font-mono text-[10px] text-white/50">
                                {Math.round(entry.bitrate)} kbps
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-white/40 truncate mt-0.5">
                            {formatDuration(entry.duration)} · {formatBytes(entry.fileSize)} · {entry.filePath || entry.trackId}
                          </div>
                        </div>
                        {checked && (
                          <span className="shrink-0 text-[10px] font-mono font-semibold text-rose-300">
                            Remove
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))
          )}
          {tab === 'potential' && activeGroups.length > 0 && (
            <div className="flex items-center gap-2 text-[11px] text-amber-200/80 bg-amber-500/10 border border-amber-400/25 rounded-lg px-3 py-2">
              <AlertTriangle size={13} className="shrink-0" />
              <span>Potential matches default to unchecked — review file paths and bitrates before removing.</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-white/[0.08] bg-black/25">
          <span className="text-xs font-mono text-white/70">
            Selected to remove:{' '}
            <strong className={selectedIndices.size > 0 ? 'text-rose-300' : 'text-white'}>
              {selectedIndices.size}
            </strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white/80 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedIndices.size === 0}
              onClick={() => {
                onApplyRemoval(Array.from(selectedIndices));
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/85 hover:bg-rose-500 text-xs font-bold text-white transition disabled:opacity-40 cursor-pointer"
            >
              <Trash2 size={13} />
              <span>Remove {selectedIndices.size} Selected</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
