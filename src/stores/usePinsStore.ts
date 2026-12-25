import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import type { PinnedItem, PinnedItemKind } from '../types';

interface PinsState {
  pins: PinnedItem[];
  hydrated: boolean;
  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  isPinned: (kind: PinnedItemKind, targetId: string) => boolean;
  togglePin: (item: { kind: PinnedItemKind; targetId: string; label: string; accent?: string | null }) => boolean;
  removePin: (id: string) => void;
  syncPlaylistLabel: (playlistId: string, label: string) => void;
  removePlaylistPin: (playlistId: string) => void;
}

function makePinId(kind: PinnedItemKind, targetId: string): string {
  return `${kind}:${targetId}`;
}

export const usePinsStore = create<PinsState>((set, get) => ({
  pins: [],
  hydrated: false,

  hydrate: async () => {
    const saved = await vaultApi.storage.read<PinnedItem[]>('pins', []);
    set({
      pins: Array.isArray(saved) ? saved.filter((p) => p && p.id && p.kind && p.targetId) : [],
      hydrated: true,
    });
  },

  persist: async () => {
    await vaultApi.storage.write('pins', get().pins);
  },

  isPinned: (kind, targetId) => {
    const id = makePinId(kind, targetId);
    return get().pins.some((p) => p.id === id);
  },

  togglePin: ({ kind, targetId, label, accent = null }) => {
    const id = makePinId(kind, targetId);
    const exists = get().pins.some((p) => p.id === id);
    if (exists) {
      set((s) => ({ pins: s.pins.filter((p) => p.id !== id) }));
      void get().persist();
      return false;
    }
    const next: PinnedItem = {
      id,
      kind,
      targetId,
      label,
      accent,
      pinnedAt: Date.now(),
    };
    set((s) => ({ pins: [...s.pins, next] }));
    void get().persist();
    return true;
  },

  removePin: (id) => {
    set((s) => ({ pins: s.pins.filter((p) => p.id !== id) }));
    void get().persist();
  },

  syncPlaylistLabel: (playlistId, label) => {
    const id = makePinId('playlist', playlistId);
    if (!get().pins.some((p) => p.id === id)) return;
    set((s) => ({
      pins: s.pins.map((p) => (p.id === id ? { ...p, label } : p)),
    }));
    void get().persist();
  },

  removePlaylistPin: (playlistId) => {
    const id = makePinId('playlist', playlistId);
    if (!get().pins.some((p) => p.id === id)) return;
    set((s) => ({ pins: s.pins.filter((p) => p.id !== id) }));
    void get().persist();
  },
}));
