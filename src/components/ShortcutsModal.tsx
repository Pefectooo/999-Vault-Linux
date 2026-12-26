import React, { useEffect, useMemo, useState } from 'react';
import { X, Keyboard, Search, RotateCcw, AlertTriangle, ArrowLeftRight } from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import {
  useShortcutsStore,
  SHORTCUT_META,
  DEFAULT_SHORTCUT_BINDINGS,
  bindingEquals,
  eventToKeyBinding,
  findBindingConflict,
  formatBindingKeys,
} from '../stores/useShortcutsStore';
import type { KeyBinding, ShortcutActionId } from '../types';

const EXTRA_REFERENCE_SHORTCUTS = [
  { keys: ['1', '–', '8'], label: 'Jump to Hot Cue 1–8 (or save if empty)' },
  { keys: ['Shift', '1–8'], label: 'Overwrite Hot Cue 1–8 at current time' },
  { keys: ['[', ']'], label: 'Nudge Karaoke Sync Offset ±50ms (Shift ±500ms)' },
  { keys: ['Ctrl', 'Z'], label: 'Undo Last Queue / Playlist / Tag Action' },
  { keys: ['V'], label: 'Toggle Cinema Visualizer' },
  { keys: ['X'], label: 'Open Studio FX Lab' },
  { keys: ['C'], label: 'Cut Audio Clip (Clip Maker)' },
  { keys: ['S'], label: 'Toggle Smart Shuffle' },
  { keys: ['R'], label: 'Cycle Repeat Mode' },
  { keys: ['I'], label: 'Current Track Info & Snippets' },
  { keys: ['Esc'], label: 'Close Active Modal / Fullscreen Mode' },
];

export const ShortcutsModal: React.FC = () => {
  const open = useUIStore((s) => s.shortcutsModalOpen);
  const setOpen = useUIStore((s) => s.setShortcutsModalOpen);
  const pushToast = useUIStore((s) => s.pushToast);

  const bindings = useShortcutsStore((s) => s.bindings);
  const recordingAction = useShortcutsStore((s) => s.recordingAction);
  const setRecordingAction = useShortcutsStore((s) => s.setRecordingAction);
  const setBinding = useShortcutsStore((s) => s.setBinding);
  const swapBindings = useShortcutsStore((s) => s.swapBindings);
  const resetBinding = useShortcutsStore((s) => s.resetBinding);
  const resetAllBindings = useShortcutsStore((s) => s.resetAllBindings);

  const [query, setQuery] = useState('');
  const [conflict, setConflict] = useState<{
    targetAction: ShortcutActionId;
    existingAction: ShortcutActionId;
    candidate: KeyBinding;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setRecordingAction(null);
      setConflict(null);
    }
  }, [open, setRecordingAction]);

  useEffect(() => {
    if (!open || !recordingAction) return;
    const handleCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingAction(null);
        setConflict(null);
        return;
      }
      const captured = eventToKeyBinding(e);
      if (!captured) return;

      const existing = findBindingConflict(bindings, recordingAction, captured);
      if (existing) {
        setConflict({
          targetAction: recordingAction,
          existingAction: existing,
          candidate: captured,
        });
        setRecordingAction(null);
        return;
      }
      setBinding(recordingAction, captured);
      setConflict(null);
      pushToast('Shortcut Updated', formatBindingKeys(captured).join(' + '), 'success');
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [open, recordingAction, bindings, setRecordingAction, setBinding, pushToast]);

  const filteredMeta = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SHORTCUT_META;
    return SHORTCUT_META.filter((m) => {
      const keys = formatBindingKeys(bindings[m.id]).join(' ').toLowerCase();
      return (
        m.label.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        keys.includes(q)
      );
    });
  }, [query, bindings]);

  const filteredExtra = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return EXTRA_REFERENCE_SHORTCUTS;
    return EXTRA_REFERENCE_SHORTCUTS.filter(
      (x) =>
        x.label.toLowerCase().includes(q) ||
        x.keys.join(' ').toLowerCase().includes(q)
    );
  }, [query]);

  const hasCustomBindings = useMemo(
    () => SHORTCUT_META.some((m) => !bindingEquals(bindings[m.id], DEFAULT_SHORTCUT_BINDINGS[m.id])),
    [bindings]
  );

  if (!open) return null;

  const categories = ['Playback', 'Studio & Audio', 'Navigation & Views'] as const;
  const conflictTargetLabel = conflict
    ? SHORTCUT_META.find((m) => m.id === conflict.targetAction)?.label
    : null;
  const conflictExistingLabel = conflict
    ? SHORTCUT_META.find((m) => m.id === conflict.existingAction)?.label
    : null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
      onClick={() => {
        setRecordingAction(null);
        setOpen(false);
      }}
    >
      <div
        className="vault-modal w-full max-w-3xl max-h-[86vh] flex flex-col overflow-hidden animate-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-[var(--accent)] shrink-0">
              <Keyboard size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white">Keyboard Shortcuts &amp; Keybind Editor</h2>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                Click any binding below to record a custom key combo. Saved automatically.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasCustomBindings && (
              <button
                type="button"
                onClick={() => {
                  resetAllBindings();
                  setConflict(null);
                  pushToast('Shortcuts Reset', 'Restored all default keyboard bindings.', 'info');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white/85 whitespace-nowrap transition"
              >
                <RotateCcw size={12.5} />
                <span>Reset All</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setRecordingAction(null);
                setOpen(false);
              }}
              className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="px-6 py-3 border-b border-[var(--border-subtle)] space-y-2.5 shrink-0">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/45" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search shortcuts (e.g. Play, Auto-Mix, Karaoke, Equalizer)..."
              className="vault-input w-full pl-9 pr-3 py-2 text-xs text-white placeholder:text-white/40"
            />
          </div>

          {conflict && (
            <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-400/35 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-200 min-w-0">
                <AlertTriangle size={14} className="shrink-0" />
                <span>
                  <strong className="font-mono text-white">
                    {formatBindingKeys(conflict.candidate).join(' + ')}
                  </strong>{' '}
                  is already assigned to <strong>{conflictExistingLabel}</strong>.
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    swapBindings(conflict.targetAction, conflict.existingAction, conflict.candidate);
                    pushToast(
                      'Shortcuts Swapped',
                      `${conflictTargetLabel} ↔ ${conflictExistingLabel}`,
                      'success'
                    );
                    setConflict(null);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 text-black font-semibold text-[11px] hover:brightness-110 transition"
                >
                  <ArrowLeftRight size={11} /> Swap Keys
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBinding(conflict.targetAction, conflict.candidate);
                    setConflict(null);
                    pushToast('Shortcut Replaced', conflictTargetLabel ?? undefined, 'info');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold transition"
                >
                  Assign Anyway
                </button>
                <button
                  type="button"
                  onClick={() => setConflict(null)}
                  className="px-2 py-1 rounded-lg text-white/65 hover:text-white text-[11px]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {categories.map((cat) => {
              const group = filteredMeta.filter((m) => m.category === cat);
              if (group.length === 0) return null;
              return (
                <div key={cat} className="space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-white/50 px-1">
                    {cat}
                  </h3>
                  <div className="space-y-1.5">
                    {group.map((meta) => {
                      const current = bindings[meta.id];
                      const isRecording = recordingAction === meta.id;
                      const isModified = !bindingEquals(current, DEFAULT_SHORTCUT_BINDINGS[meta.id]);
                      const keys = formatBindingKeys(current);
                      return (
                        <div
                          key={meta.id}
                          className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border text-xs transition ${
                            isRecording
                              ? 'border-[var(--accent)] bg-[var(--accent)]/15'
                              : 'border-white/[0.06] bg-white/[0.025] hover:border-white/[0.14]'
                          }`}
                        >
                          <span className="text-white/88 truncate">{meta.label}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isModified && !isRecording && (
                              <button
                                type="button"
                                onClick={() => resetBinding(meta.id)}
                                className="p-1 rounded-md text-white/45 hover:text-white hover:bg-white/10 transition"
                                title="Reset to default"
                              >
                                <RotateCcw size={11} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setConflict(null);
                                setRecordingAction(isRecording ? null : meta.id);
                              }}
                              className={`flex items-center gap-1 px-2 py-1 rounded-lg border transition whitespace-nowrap ${
                                isRecording
                                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)] border-transparent font-semibold animate-pulse'
                                  : 'bg-white/[0.08] hover:bg-white/[0.15] border-white/[0.14] text-white'
                              }`}
                              title="Click to rebind shortcut"
                            >
                              {isRecording ? (
                                <span className="text-[10.5px]">Press key… (Esc)</span>
                              ) : (
                                keys.map((k, idx) => (
                                  <kbd
                                    key={idx}
                                    className="font-mono text-[10.5px] font-semibold"
                                  >
                                    {idx > 0 ? `+ ${k}` : k}
                                  </kbd>
                                ))
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {filteredExtra.length > 0 && (
            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-white/45 px-1">
                Built-in Studio &amp; Cue Keys
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {filteredExtra.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-white/[0.05] bg-white/[0.02] text-xs"
                  >
                    <span className="text-white/70 truncate">{item.label}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k, idx) => (
                        <kbd
                          key={idx}
                          className="px-1.5 py-0.5 rounded-md bg-white/[0.08] border border-white/[0.1] font-mono text-[10px] font-semibold text-white/85 whitespace-nowrap"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {filteredMeta.length === 0 && filteredExtra.length === 0 && (
            <div className="py-10 text-center text-xs text-white/45">
              No shortcuts matched “{query}”.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
