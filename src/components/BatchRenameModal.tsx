import React, { useMemo, useState } from 'react';
import {
  X,
  FileEdit,
  AlertTriangle,
  Check,
  ArrowRight,
  Loader2,
  Subtitles,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import {
  AVAILABLE_FILENAME_TOKENS,
  buildBatchRenamePreview,
  FILENAME_TEMPLATE_PRESETS,
} from '../utils/filenameFormatter';
import { vaultApi } from '../utils/vaultBridge';
import type { AudioTrack } from '../types';

export const BatchRenameModal: React.FC = () => {
  const trackIds = useUIStore((s) => s.batchRenameTrackIds);
  const close = useUIStore((s) => s.closeBatchRename);
  const pushToast = useUIStore((s) => s.pushToast);

  const allTracks = useLibraryStore((s) => s.tracks);
  const batchUpdateTracks = useLibraryStore((s) => s.batchUpdateTracks);

  const [template, setTemplate] = useState<string>(FILENAME_TEMPLATE_PRESETS[0]!.template);
  const [applying, setApplying] = useState(false);

  const selectedTracks = useMemo(() => {
    if (!trackIds || trackIds.length === 0) return [];
    const byId = new Map<string, AudioTrack>(allTracks.map((t) => [t.id, t]));
    return trackIds.map((id) => byId.get(id)).filter((t): t is AudioTrack => Boolean(t));
  }, [trackIds, allTracks]);

  const previewItems = useMemo(
    () => buildBatchRenamePreview(selectedTracks, template, allTracks),
    [selectedTracks, template, allTracks]
  );

  const stats = useMemo(() => {
    let ready = 0;
    let unchanged = 0;
    let conflicts = 0;
    let lrcSidecars = 0;
    for (const item of previewItems) {
      if (item.conflict) conflicts++;
      else if (!item.changed) unchanged++;
      else {
        ready++;
        if (item.hasSidecarLrc) lrcSidecars++;
      }
    }
    return { ready, unchanged, conflicts, lrcSidecars };
  }, [previewItems]);

  if (!trackIds || selectedTracks.length === 0) return null;

  const insertToken = (token: string) => {
    setTemplate((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed) return token;
      return `${trimmed} ${token}`;
    });
  };

  const handleApplyRename = async () => {
    if (applying || stats.ready === 0) return;
    if (!vaultApi.isElectron) {
      pushToast(
        'Desktop App Required',
        'Batch disk file renaming is only available in the Linux Electron app.',
        'warning'
      );
      return;
    }

    const actionable = previewItems.filter((item) => item.changed && !item.conflict);
    if (actionable.length === 0) return;

    setApplying(true);
    try {
      const results = await vaultApi.shell.batchRenameFiles(
        actionable.map((item) => ({
          trackId: item.track.id,
          sourcePath: item.track.filePath,
          targetFileName: item.proposedFileName,
          lrcPath: item.track.lrcPath,
        }))
      );

      const updates: Array<{ trackId: string; patch: Partial<AudioTrack> }> = [];
      let failedCount = 0;
      let firstError = '';

      for (const r of results) {
        if (r.ok) {
          const patch: Partial<AudioTrack> = {
            filePath: r.newPath,
            fileName: r.newFileName,
          };
          if (r.newLrcPath) {
            patch.lrcPath = r.newLrcPath;
          }
          updates.push({ trackId: r.trackId, patch });
        } else {
          failedCount++;
          if (!firstError && r.error) firstError = r.error;
        }
      }

      if (updates.length > 0) {
        batchUpdateTracks(updates);
      }

      if (failedCount === 0) {
        pushToast(
          'Batch Rename Complete',
          `Renamed ${updates.length} file${updates.length === 1 ? '' : 's'} cleanly on disk.`,
          'success'
        );
        close();
      } else {
        pushToast(
          `Renamed ${updates.length} of ${actionable.length} files`,
          `${failedCount} skipped${firstError ? `: ${firstError}` : ''}`,
          'warning'
        );
      }
    } catch (err) {
      pushToast(
        'Batch Rename Failed',
        err instanceof Error ? err.message : 'Unable to rename files on disk.',
        'error'
      );
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[94] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={() => !applying && close()}
    >
      <div
        className="vault-modal animate-pop-in w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              <FileEdit size={17} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[var(--text-primary)] truncate">
                Batch Filename Formatter
              </h2>
              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                {selectedTracks.length} selected file{selectedTracks.length === 1 ? '' : 's'} · Sibling .lrc sidecars are co-renamed automatically
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={applying}
            onClick={close}
            className="p-2 rounded-xl hover:bg-white/[0.1] text-[var(--text-muted)] hover:text-white transition"
            aria-label="Close batch filename formatter"
          >
            <X size={16} />
          </button>
        </div>

        {/* Template Editor & Presets */}
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] bg-white/[0.02] space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Presets
            </span>
            {FILENAME_TEMPLATE_PRESETS.map((preset) => {
              const active = template === preset.template;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setTemplate(preset.template)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                    active
                      ? 'border-[var(--accent)]/60 bg-[var(--accent)]/18 text-white'
                      : 'border-[var(--border-subtle)] bg-white/[0.04] text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-2">
            <label className="block text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Filename Pattern (extension preserved automatically)
            </label>
            <input
              type="text"
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              placeholder="[{era}] {title} ({version})"
              className="vault-input w-full px-3.5 py-2.5 text-xs font-mono text-white"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] text-[var(--text-muted)] mr-1">Insert token:</span>
              {AVAILABLE_FILENAME_TOKENS.map((t) => (
                <button
                  key={t.token}
                  type="button"
                  onClick={() => insertToken(t.token)}
                  title={t.description}
                  className="px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] text-[10.5px] font-mono text-white/85 transition"
                >
                  {t.token}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Live Preview Table */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-3">
          <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)_96px] gap-3 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
            <span>Current Filename</span>
            <span />
            <span>New Filename</span>
            <span className="text-right">Status</span>
          </div>

          <div className="divide-y divide-white/[0.05]">
            {previewItems.map((item) => {
              const isEmpty = item.conflict === 'empty-name';
              const hasIssue = Boolean(item.conflict);
              const unchanged = !item.changed && !hasIssue;
              return (
                <div
                  key={item.track.id}
                  className={`grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)_96px] items-center gap-3 px-3 py-2.5 text-xs ${
                    hasIssue ? 'bg-rose-500/[0.07]' : unchanged ? 'opacity-55' : ''
                  }`}
                >
                  <div className="font-mono text-[11.5px] text-[var(--text-secondary)] truncate" title={item.currentFileName}>
                    {item.currentFileName}
                  </div>
                  <div className="flex items-center justify-center text-[var(--text-muted)]">
                    <ArrowRight size={13} />
                  </div>
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span
                      className={`font-mono text-[11.5px] truncate ${
                        hasIssue ? 'text-rose-300' : unchanged ? 'text-[var(--text-muted)]' : 'text-white'
                      }`}
                      title={item.proposedFileName}
                    >
                      {item.proposedFileName || '(empty)'}
                    </span>
                    {item.hasSidecarLrc && !unchanged && !hasIssue && (
                      <span
                        className="shrink-0 inline-flex items-center gap-0.5 text-[10px] font-mono text-[var(--text-muted)]"
                        title="Matching .lrc sidecar will also be renamed"
                      >
                        <Subtitles size={11} />
                        .lrc
                      </span>
                    )}
                  </div>
                  <div className="text-right text-[10.5px] font-mono whitespace-nowrap">
                    {isEmpty ? (
                      <span className="text-rose-300">Empty</span>
                    ) : item.conflict ? (
                      <span className="text-rose-300 inline-flex items-center gap-1">
                        <AlertTriangle size={11} />
                        Collision
                      </span>
                    ) : unchanged ? (
                      <span className="text-[var(--text-muted)]">Unchanged</span>
                    ) : (
                      <span className="text-emerald-300">Ready</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-[var(--border-subtle)] bg-white/[0.02]">
          <div className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
            {stats.ready} ready
            {stats.lrcSidecars > 0 ? ` · ${stats.lrcSidecars} .lrc sidecars` : ''}
            {stats.unchanged > 0 ? ` · ${stats.unchanged} unchanged` : ''}
            {stats.conflicts > 0 ? (
              <span className="text-rose-300"> · {stats.conflicts} collision{stats.conflicts === 1 ? '' : 's'} skipped</span>
            ) : null}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={applying}
              onClick={close}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[var(--text-secondary)] hover:text-white transition"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={applying || stats.ready === 0}
              onClick={() => void handleApplyRename()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110 disabled:opacity-40"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              {applying ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              <span>
                {applying
                  ? 'Renaming...'
                  : `Rename ${stats.ready} File${stats.ready === 1 ? '' : 's'}`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
