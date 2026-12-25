import React, { useMemo, useState } from 'react';
import { X, Tag, Check, Plus, Layers } from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useUIStore } from '../stores/useUIStore';
import { useUndoStore } from '../stores/useUndoStore';
import { ERA_STATIONS } from '../constants/eras';
import {
  buildBatchTagPatch,
  normalizeUserTag,
  SUGGESTED_USER_TAGS,
  type BatchTagSpec,
} from '../utils/libraryFilters';
import { StarRating } from './StarRating';
import type { AudioTrack, TrackStatus } from '../types';

interface BatchTagEditorModalProps {
  tracks: AudioTrack[];
  onClose: () => void;
}

export const BatchTagEditorModal: React.FC<BatchTagEditorModalProps> = ({ tracks, onClose }) => {
  const batchUpdateTracks = useLibraryStore((s) => s.batchUpdateTracks);
  const pushToast = useUIStore((s) => s.pushToast);

  const [applyEra, setApplyEra] = useState(false);
  const [eraCode, setEraCode] = useState<string>(ERA_STATIONS[0]?.eraCode ?? 'GBGR');

  const [applyStatus, setApplyStatus] = useState(false);
  const [status, setStatus] = useState<TrackStatus | ''>('leaked');

  const [applyAlbum, setApplyAlbum] = useState(false);
  const [album, setAlbum] = useState('');

  const [applyYear, setApplyYear] = useState(false);
  const [year, setYear] = useState('');

  const [applyAddProducer, setApplyAddProducer] = useState(false);
  const [addProducer, setAddProducer] = useState('');

  const [applyRating, setApplyRating] = useState(false);
  const [rating, setRating] = useState<number | null>(5);

  const [applyAddTags, setApplyAddTags] = useState(false);
  const [tagsToAdd, setTagsToAdd] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');

  const [applyRemoveTags, setApplyRemoveTags] = useState(false);
  const [tagsToRemove, setTagsToRemove] = useState<string[]>([]);

  const existingTagsInSelection = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tracks) {
      for (const raw of t.userTags ?? []) {
        const clean = normalizeUserTag(raw);
        if (clean && !map.has(clean.toLowerCase())) {
          map.set(clean.toLowerCase(), clean);
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [tracks]);

  const addDraftTag = (raw?: string) => {
    const clean = normalizeUserTag(raw ?? tagDraft);
    if (!clean) return;
    setApplyAddTags(true);
    setTagsToAdd((prev) =>
      prev.some((t) => t.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]
    );
    if (!raw) setTagDraft('');
  };

  const toggleRemoveTag = (tag: string) => {
    setApplyRemoveTags(true);
    setTagsToRemove((prev) =>
      prev.some((t) => t.toLowerCase() === tag.toLowerCase())
        ? prev.filter((t) => t.toLowerCase() !== tag.toLowerCase())
        : [...prev, tag]
    );
  };

  const hasAnyEnabledField =
    applyEra ||
    applyStatus ||
    applyAlbum ||
    applyYear ||
    applyAddProducer ||
    applyRating ||
    (applyAddTags && tagsToAdd.length > 0) ||
    (applyRemoveTags && tagsToRemove.length > 0);

  const handleApply = () => {
    const eraInfo = ERA_STATIONS.find((e) => e.eraCode === eraCode);
    const parsedYear = year.trim() ? Number(year.trim()) : null;

    const spec: BatchTagSpec = {};
    if (applyEra) {
      spec.eraCode = eraCode === 'CLEAR' ? null : eraCode;
      spec.eraName = eraCode === 'CLEAR' ? null : eraInfo?.shortName ?? eraCode;
    }
    if (applyStatus) {
      spec.status = status || null;
    }
    if (applyAlbum) {
      spec.album = album.trim();
    }
    if (applyYear) {
      spec.year = parsedYear && Number.isFinite(parsedYear) ? parsedYear : null;
    }
    if (applyAddProducer && addProducer.trim()) {
      spec.producerName = addProducer.trim();
    }
    if (applyRating) {
      spec.rating = rating ?? 0;
    }
    if (applyAddTags && tagsToAdd.length > 0) {
      spec.addUserTags = tagsToAdd;
    }
    if (applyRemoveTags && tagsToRemove.length > 0) {
      spec.removeUserTags = tagsToRemove;
    }

    const patches = tracks
      .map((track) => ({ trackId: track.id, patch: buildBatchTagPatch(track, spec) }))
      .filter((item) => Object.keys(item.patch).length > 0);

    if (patches.length === 0) {
      pushToast('No Changes Selected', 'Enable at least one field to update.', 'info');
      return;
    }

    const prevPatches = tracks
      .filter((track) => patches.some((p) => p.trackId === track.id))
      .map((track) => ({
        trackId: track.id,
        patch: {
          eraCode: track.eraCode,
          eraName: track.eraName,
          status: track.status,
          album: track.album,
          projectName: track.projectName,
          year: track.year,
          producers: [...track.producers],
          rating: track.rating ?? null,
          userTags: [...(track.userTags ?? [])],
        },
      }));

    batchUpdateTracks(patches);
    useUndoStore.getState().pushUndo(
      'Batch Metadata Updated',
      `Updated ${patches.length} track${patches.length === 1 ? '' : 's'}`,
      () => useLibraryStore.getState().batchUpdateTracks(prevPatches)
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="vault-modal animate-pop-in w-full max-w-2xl max-h-[86vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              <Layers size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[var(--text-primary)] truncate">
                Batch Tag Editor
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Editing {tracks.length} selected track{tracks.length === 1 ? '' : 's'} · Only checked fields are modified
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/[0.1] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition"
            aria-label="Close batch tag editor"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {/* Era & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyEra}
                  onChange={(e) => setApplyEra(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Set Era</span>
              </label>
              <select
                value={eraCode}
                onChange={(e) => {
                  setEraCode(e.target.value);
                  setApplyEra(true);
                }}
                className="vault-input w-full px-3 py-2 text-xs"
              >
                {ERA_STATIONS.map((era) => (
                  <option key={era.id} value={era.eraCode}>
                    {era.shortName} ({era.eraCode})
                  </option>
                ))}
                <option value="CLEAR">Clear Era (Untagged)</option>
              </select>
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyStatus}
                  onChange={(e) => setApplyStatus(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Set Release Status</span>
              </label>
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as TrackStatus | '');
                  setApplyStatus(true);
                }}
                className="vault-input w-full px-3 py-2 text-xs"
              >
                <option value="released">Released</option>
                <option value="leaked">Leaked</option>
                <option value="session">Studio Session</option>
                <option value="unsurfaced">Unsurfaced</option>
                <option value="misc">Misc</option>
                <option value="">Untagged</option>
              </select>
            </div>
          </div>

          {/* Album / Project & Year */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyAlbum}
                  onChange={(e) => setApplyAlbum(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Set Album / Project Name</span>
              </label>
              <input
                type="text"
                value={album}
                onChange={(e) => {
                  setAlbum(e.target.value);
                  setApplyAlbum(true);
                }}
                placeholder="e.g. Goodbye & Good Riddance Sessions"
                className="vault-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyYear}
                  onChange={(e) => setApplyYear(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Set Year</span>
              </label>
              <input
                type="number"
                min={2010}
                max={2035}
                value={year}
                onChange={(e) => {
                  setYear(e.target.value);
                  setApplyYear(true);
                }}
                placeholder="2019"
                className="vault-input w-full px-3 py-2 text-xs font-mono tabular-nums"
              />
            </div>
          </div>

          {/* Add Producer & Rating */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyAddProducer}
                  onChange={(e) => setApplyAddProducer(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Add Producer Credit</span>
              </label>
              <input
                type="text"
                value={addProducer}
                onChange={(e) => {
                  setAddProducer(e.target.value);
                  setApplyAddProducer(true);
                }}
                placeholder="e.g. Nick Mira, DT, Metro Boomin"
                className="vault-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyRating}
                  onChange={(e) => setApplyRating(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Set Star Rating</span>
              </label>
              <div className="flex items-center justify-between pt-1">
                <StarRating
                  value={rating}
                  size={18}
                  onChange={(next) => {
                    setRating(next);
                    setApplyRating(true);
                  }}
                />
                <span className="text-[11px] font-mono text-[var(--text-muted)]">
                  {rating ? `${rating} / 5` : 'Clear rating'}
                </span>
              </div>
            </div>
          </div>

          {/* Add Custom Tags */}
          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-2.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={applyAddTags}
                onChange={(e) => setApplyAddTags(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <Tag size={13} style={{ color: 'var(--accent)' }} />
              <span>Add Custom Tags</span>
            </label>

            <div className="flex gap-2">
              <input
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addDraftTag();
                  }
                }}
                placeholder="Type a tag and press Enter (e.g. Grail, Late Night)"
                className="vault-input flex-1 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => addDraftTag()}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-[var(--text-primary)] transition"
              >
                <Plus size={13} /> Add
              </button>
            </div>

            {tagsToAdd.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tagsToAdd.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTagsToAdd((prev) => prev.filter((t) => t !== tag))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--text-primary)] hover:bg-[var(--accent)]/25 transition"
                  >
                    <span>#{tag}</span>
                    <X size={11} />
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 pt-1">
              {SUGGESTED_USER_TAGS.map((preset) => {
                const already = tagsToAdd.some((t) => t.toLowerCase() === preset.toLowerCase());
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => addDraftTag(preset)}
                    disabled={already}
                    className="px-2 py-0.5 rounded-md text-[10.5px] bg-white/[0.05] hover:bg-white/[0.11] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-35 transition"
                  >
                    + {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Remove Custom Tags */}
          {existingTagsInSelection.length > 0 && (
            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyRemoveTags}
                  onChange={(e) => setApplyRemoveTags(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Remove Existing Tags from Selection</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                {existingTagsInSelection.map((tag) => {
                  const marked = tagsToRemove.some((t) => t.toLowerCase() === tag.toLowerCase());
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleRemoveTag(tag)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                        marked
                          ? 'border-rose-400/60 bg-rose-500/20 text-rose-200 line-through'
                          : 'border-[var(--border-subtle)] bg-white/[0.04] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={!hasAnyEnabledField}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110 disabled:opacity-40"
            style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
          >
            <Check size={14} />
            <span>Apply to {tracks.length} Track{tracks.length === 1 ? '' : 's'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
