import React, { useEffect, useState } from 'react';
import { X, Plus, Trash2, Save, Clock, Minus } from 'lucide-react';
import { karaokeClock } from '../audio/KaraokeClock';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useUIStore } from '../stores/useUIStore';
import { useLyricSyncStore } from '../stores/useLyricSyncStore';
import { serializeLrc } from '../utils/lrcParser';
import { vaultApi } from '../utils/vaultBridge';
import { formatDuration } from '../utils/format';
import type { AudioTrack, LyricLine, ParsedLyrics } from '../types';

interface LyricRetimeDrawerProps {
  open: boolean;
  track: AudioTrack | null | undefined;
  lyrics: ParsedLyrics | null;
  onClose: () => void;
}

interface EditableRow {
  id: string;
  origIndex: number;
  origStartMs: number;
  origText: string;
  startMs: number;
  text: string;
}

export const LyricRetimeDrawer: React.FC<LyricRetimeDrawerProps> = ({
  open,
  track,
  lyrics,
  onClose,
}) => {
  const setCurrentLyrics = usePlayerStore((s) => s.setCurrentLyrics);
  const updateTrack = useLibraryStore((s) => s.updateTrack);
  const writeSidecarLrc = useSettingsStore((s) => s.writeSidecarLrc);
  const pushHudToast = useUIStore((s) => s.pushHudToast);
  const pushToast = useUIStore((s) => s.pushToast);
  const aiEntry = useLyricSyncStore((s) => (track ? s.cacheByTrack[track.id] : undefined));
  const setLineRetimeDelta = useLyricSyncStore((s) => s.setLineRetimeDelta);
  const clearRetimeDeltas = useLyricSyncStore((s) => s.clearRetimeDeltas);

  const [rows, setRows] = useState<EditableRow[]>([]);
  const [cursorIdx, setCursorIdx] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (lyrics && lyrics.lines.length > 0) {
      setRows(
        lyrics.lines.map((l, idx) => ({
          id: `row_${idx}_${l.startMs}`,
          origIndex: idx,
          origStartMs: Math.max(0, Math.round(l.startMs)),
          origText: l.text,
          startMs: Math.max(0, Math.round(l.startMs)),
          text: l.text,
        }))
      );
    } else {
      setRows([{ id: 'row_new_0', origIndex: 0, origStartMs: 0, origText: '', startMs: 0, text: '' }]);
    }
    setCursorIdx(0);
  }, [open, lyrics, track?.id]);

  if (!open || !track) return null;

  const nudgeRow = (idx: number, deltaMs: number) => {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const nextStart = Math.max(0, r.startMs + deltaMs);
        if (r.text === r.origText && r.origIndex >= 0) {
          setLineRetimeDelta(track.id, r.origIndex, nextStart - r.origStartMs);
        }
        return { ...r, startMs: nextStart };
      })
    );
  };

  const stampNow = (idx: number) => {
    const nowMs = Math.max(0, Math.round(karaokeClock.getLastSmoothTimeSec() * 1000));
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        if (r.text === r.origText && r.origIndex >= 0) {
          setLineRetimeDelta(track.id, r.origIndex, nowMs - r.origStartMs);
        }
        return { ...r, startMs: nowMs };
      })
    );
    setCursorIdx(Math.min(rows.length - 1, idx + 1));
    pushHudToast('Stamped Line', `${formatDuration(nowMs / 1000)}`, 'info', 1000);
  };

  const addLineAfter = (idx: number) => {
    const baseMs = (rows[idx]?.startMs ?? 0) + 2500;
    const nextRow: EditableRow = {
      id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      origIndex: -1,
      origStartMs: baseMs,
      origText: '',
      startMs: baseMs,
      text: '',
    };
    setRows((prev) => {
      const copy = [...prev];
      copy.splice(idx + 1, 0, nextRow);
      return copy;
    });
    setCursorIdx(idx + 1);
  };

  const deleteRow = (idx: number) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
    setCursorIdx((c) => Math.max(0, Math.min(rows.length - 2, c)));
  };

  const handleSave = async () => {
    const cleaned = rows
      .map((r) => ({ ...r, text: r.text.trim() }))
      .filter((r) => r.text.length > 0)
      .sort((a, b) => a.startMs - b.startMs);

    if (cleaned.length === 0) {
      pushToast('Cannot save empty lyrics', 'Add at least one lyric line.', 'warning');
      return;
    }

    setSaving(true);
    try {
      const textUnchanged =
        lyrics !== null &&
        cleaned.length === lyrics.lines.length &&
        cleaned.every((r, i) => r.origIndex === i && r.text === r.origText.trim());

      const lines: LyricLine[] = cleaned.map((r, i) => {
        const nextStart = cleaned[i + 1]?.startMs;
        return {
          index: i,
          text: r.text,
          startMs: r.startMs,
          endMs: nextStart && nextStart > r.startMs ? nextStart : r.startMs + 4000,
          words: null,
        };
      });

      const nextParsed: ParsedLyrics = {
        synced: true,
        wordSynced: false,
        offsetMs: lyrics?.offsetMs ?? 0,
        lines,
        sections: lyrics?.sections ?? [],
        plain: lines.map((l) => l.text).join('\n'),
        source: 'vault',
      };
      const rawLrc = serializeLrc(nextParsed, {
        title: track.title,
        artist: track.artist,
        album: track.album,
      });
      nextParsed.rawLrc = rawLrc;

      const sidecarTarget = writeSidecarLrc ? track.filePath.replace(/\.[^/.]+$/, '.lrc') : null;
      const savedPath = await vaultApi.lyrics.write(track.id, rawLrc, sidecarTarget);
      updateTrack(track.id, { hasSyncedLyrics: true, lrcPath: savedPath });
      setCurrentLyrics(nextParsed);
      if (!textUnchanged) {
        clearRetimeDeltas(track.id);
      } else {
        cleaned.forEach((r) => {
          if (r.origIndex >= 0) {
            setLineRetimeDelta(track.id, r.origIndex, r.startMs - r.origStartMs);
          }
        });
      }
      pushHudToast('Lyrics Saved', `${lines.length} synced lines`, 'success', 1400);
      onClose();
    } catch (err) {
      pushToast('Save failed', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const aiByLineIdx = new Map((aiEntry?.lines ?? []).map((ln) => [ln.lineIndex, ln]));

  return (
    <aside className="fixed inset-y-0 right-0 w-full max-w-md z-[80] flex flex-col border-l border-white/12 bg-[#0c0f17]/96 backdrop-blur-2xl shadow-2xl animate-slide-up">
      <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Clock size={15} style={{ color: 'var(--karaoke-accent, var(--accent))' }} />
            <span>Edit &amp; Retime Lyrics</span>
            {aiEntry && (
              <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/35 text-[9.5px] font-mono font-bold text-violet-200">
                AI
              </span>
            )}
          </h2>
          <p className="text-[11px] text-white/55 truncate mt-0.5">
            {track.title} · Fix typos, nudge ±0.1s, or stamp live playback time
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-white/10 text-white/65 hover:text-white"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
        {rows.map((row, idx) => {
          const isCursor = idx === cursorIdx;
          const aiLine = row.origIndex >= 0 ? aiByLineIdx.get(row.origIndex) : undefined;
          const isAiAligned = aiLine?.source === 'aligned';
          const warning = aiLine?.warning;
          return (
            <div
              key={row.id}
              onClick={() => setCursorIdx(idx)}
              className={`p-2.5 rounded-xl border transition space-y-2 ${
                isCursor
                  ? 'bg-white/[0.08] border-[var(--accent)]/55'
                  : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.05]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      nudgeRow(idx, -100);
                    }}
                    className="p-1 rounded bg-white/[0.07] hover:bg-white/[0.14] text-white/80"
                    title="-0.1s"
                  >
                    <Minus size={11} />
                  </button>
                  <span className="px-2 py-0.5 rounded bg-black/35 font-mono text-[11px] text-white min-w-[68px] text-center tabular-nums">
                    {(row.startMs / 1000).toFixed(2)}s
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      nudgeRow(idx, 100);
                    }}
                    className="p-1 rounded bg-white/[0.07] hover:bg-white/[0.14] text-white/80"
                    title="+0.1s"
                  >
                    <Plus size={11} />
                  </button>
                  {isAiAligned && (
                    <span
                      className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/35 text-[9px] font-mono font-bold text-violet-200"
                      title={`AI Word-Sync aligned (confidence ${Math.round((aiLine?.confidence ?? 0) * 100)}%)`}
                    >
                      AI
                    </span>
                  )}
                  {warning && (
                    <span
                      className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                      title={`AI alignment notice: ${warning.replace(/_/g, ' ')}`}
                    />
                  )}
                  {aiLine?.warningFlags && aiLine.warningFlags.length > 0 && (
                    <span
                      className="px-1 py-[1px] rounded bg-amber-500/15 border border-amber-400/35 text-[8.5px] font-mono font-semibold text-amber-200 shrink-0"
                      title={`Check .lrc for missing verses/outro/bridge (${aiLine.warningFlags.map((f) => f.replace(/_/g, ' ')).join(', ')})`}
                    >
                      {aiLine.warningFlags.includes('stretched_line') ? '>8s' : 'gap'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      stampNow(idx);
                    }}
                    className="px-2 py-1 rounded-lg text-[10px] font-bold transition hover:brightness-110"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    title="Stamp current playback timestamp to this line"
                  >
                    Stamp Now
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      addLineAfter(idx);
                    }}
                    className="p-1 rounded bg-white/[0.06] hover:bg-white/[0.14] text-white/75"
                    title="Insert line below"
                  >
                    <Plus size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteRow(idx);
                    }}
                    className="p-1 rounded hover:bg-rose-500/20 text-white/50 hover:text-rose-400"
                    title="Delete line"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={row.text}
                onChange={(e) => {
                  const val = e.target.value;
                  setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, text: val } : r)));
                }}
                placeholder="Lyric line text..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/[0.08] text-xs text-white placeholder:text-white/30 outline-none focus:border-[var(--accent)]"
              />
            </div>
          );
        })}
      </div>

      <div className="px-5 py-3.5 border-t border-white/[0.08] flex items-center justify-between gap-3 bg-black/25 shrink-0">
        <button
          type="button"
          onClick={() => addLineAfter(rows.length - 1)}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-xs text-white"
        >
          <Plus size={13} /> Add Line
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 rounded-xl text-xs text-white/70 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
            style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
          >
            <Save size={13} />
            <span>{saving ? 'Saving...' : 'Save to Vault'}</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
