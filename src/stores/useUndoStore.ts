import { create } from 'zustand';
import { makeId } from '../utils/format';
import { useUIStore } from './useUIStore';

export interface UndoEntry {
  id: string;
  label: string;
  detail?: string;
  undo: () => void;
  createdAt: number;
}

export interface PushUndoInput {
  label: string;
  detail?: string;
  undo: () => void;
  silentToast?: boolean;
}

interface UndoState {
  stack: UndoEntry[];
  pushUndo: {
    (entry: PushUndoInput): string;
    (label: string, detail: string | undefined, undo: () => void): string;
  };
  undoById: (id: string) => boolean;
  undoLast: () => boolean;
  clear: () => void;
}

const MAX_UNDO_ENTRIES = 25;

export const useUndoStore = create<UndoState>((set, get) => ({
  stack: [],

  pushUndo: ((
    arg1: PushUndoInput | string,
    arg2?: string,
    arg3?: () => void
  ): string => {
    const normalized: PushUndoInput =
      typeof arg1 === 'string'
        ? { label: arg1, detail: arg2, undo: arg3 ?? (() => {}) }
        : arg1;

    const { label, detail, undo, silentToast = false } = normalized;
    const id = makeId('undo');
    const item: UndoEntry = {
      id,
      label,
      detail,
      undo,
      createdAt: Date.now(),
    };
    set((s) => ({ stack: [...s.stack.slice(-(MAX_UNDO_ENTRIES - 1)), item] }));

    if (!silentToast && typeof window !== 'undefined') {
      try {
        useUIStore.getState().pushToast(label, detail, 'info', {
          actionLabel: 'Undo',
          onAction: () => {
            get().undoById(id);
          },
        });
      } catch {
        // ignore toast failures in headless/test environments
      }
    }
    return id;
  }) as UndoState['pushUndo'],

  undoById: (id) => {
    const entry = get().stack.find((e) => e.id === id);
    if (!entry) return false;
    set((s) => ({ stack: s.stack.filter((e) => e.id !== id) }));
    try {
      entry.undo();
    } catch {
      return false;
    }
    if (typeof window !== 'undefined') {
      try {
        useUIStore.getState().pushHudToast('Undone', entry.label, 'success');
      } catch {
        // ignore UI HUD failures in headless environments
      }
    }
    return true;
  },

  undoLast: () => {
    const stack = get().stack;
    if (stack.length === 0) return false;
    const last = stack[stack.length - 1]!;
    return get().undoById(last.id);
  },

  clear: () => set({ stack: [] }),
}));
