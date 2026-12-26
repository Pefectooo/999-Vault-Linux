import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { makeId } from '../utils/format';
import { evaluateSmartPlaylist } from '../utils/harmonicMix';
import { useLibraryStore } from './useLibraryStore';
import type { AudioTrack, Playlist, PlaylistSortBy, PlaylistViewMode, SmartPlaylistRules } from '../types';

interface PlaylistState {
  playlists: Playlist[];
  hydrated: boolean;

  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  createPlaylist: (name: string, description?: string, initialTrackIds?: string[]) => Playlist;
  createSmartPlaylist: (name: string, description: string, rules: SmartPlaylistRules) => Playlist;
  updateSmartPlaylistRules: (id: string, name: string, description: string, rules: SmartPlaylistRules) => void;
  updatePlaylist: (id: string, patch: Partial<Pick<Playlist, 'name' | 'description' | 'coverKey' | 'coverUrl'>>) => void;
  setPlaylistViewPrefs: (
    id: string,
    prefs: Partial<{ sortBy: PlaylistSortBy; sortDir: 'asc' | 'desc'; viewMode: PlaylistViewMode }>
  ) => void;
  deletePlaylist: (id: string) => void;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, index: number) => void;
  reorderPlaylistTracks: (playlistId: string, fromIndex: number, toIndex: number) => void;
  setPlaylistTrackOrder: (playlistId: string, trackIds: string[]) => void;
  exportTracksAsM3u8: (name: string, tracks: AudioTrack[]) => Promise<string | null>;
  exportPlaylistM3u8: (playlistId: string) => Promise<string | null>;
  importPlaylistM3u8: () => Promise<{ playlist: Playlist | null; matchedCount: number; cancelled?: boolean }>;
}

export const usePlaylistStore = create<PlaylistState>((set, get) => ({
  playlists: [],
  hydrated: false,

  hydrate: async () => {
    const saved = await vaultApi.storage.read<Playlist[]>('playlists', []);
    set({ playlists: Array.isArray(saved) ? saved : [], hydrated: true });
  },

  persist: async () => {
    await vaultApi.storage.write('playlists', get().playlists);
  },

  createPlaylist: (name, description = '', initialTrackIds = []) => {
    const pl: Playlist = {
      id: makeId('pl'),
      name: name.trim() || 'Untitled Playlist',
      description: description.trim(),
      coverKey: null,
      coverUrl: null,
      trackIds: initialTrackIds,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    set((s) => ({ playlists: [...s.playlists, pl] }));
    void get().persist();
    return pl;
  },

  createSmartPlaylist: (name, description, rules) => {
    const pl: Playlist = {
      id: makeId('spl'),
      name: name.trim() || 'Smart Playlist',
      description: description.trim(),
      coverKey: null,
      coverUrl: null,
      trackIds: [],
      isSmart: true,
      smartRules: rules,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    set((s) => ({ playlists: [...s.playlists, pl] }));
    void get().persist();
    return pl;
  },

  updateSmartPlaylistRules: (id, name, description, rules) => {
    set((s) => ({
      playlists: s.playlists.map((p) =>
        p.id === id
          ? {
              ...p,
              name: name.trim() || p.name,
              description: description.trim(),
              isSmart: true,
              smartRules: rules,
              updatedAt: Date.now(),
            }
          : p
      ),
    }));
    void get().persist();
  },

  updatePlaylist: (id, patch) => {
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p)),
    }));
    void get().persist();
  },

  setPlaylistViewPrefs: (id, prefs) => {
    set((s) => ({
      playlists: s.playlists.map((p) =>
        p.id === id ? { ...p, ...prefs, updatedAt: Date.now() } : p
      ),
    }));
    void get().persist();
  },

  deletePlaylist: (id) => {
    set((s) => ({ playlists: s.playlists.filter((p) => p.id !== id) }));
    void get().persist();
  },

  addTrackToPlaylist: (playlistId, trackId) => {
    set((s) => ({
      playlists: s.playlists.map((p) =>
        p.id === playlistId && !p.isSmart
          ? { ...p, trackIds: [...p.trackIds, trackId], updatedAt: Date.now() }
          : p
      ),
    }));
    void get().persist();
  },

  removeTrackFromPlaylist: (playlistId, index) => {
    set((s) => ({
      playlists: s.playlists.map((p) => {
        if (p.id !== playlistId || p.isSmart) return p;
        const next = [...p.trackIds];
        next.splice(index, 1);
        return { ...p, trackIds: next, updatedAt: Date.now() };
      }),
    }));
    void get().persist();
  },

  reorderPlaylistTracks: (playlistId, fromIndex, toIndex) => {
    set((s) => ({
      playlists: s.playlists.map((p) => {
        if (p.id !== playlistId || p.isSmart) return p;
        const next = [...p.trackIds];
        const [moved] = next.splice(fromIndex, 1);
        if (!moved) return p;
        next.splice(toIndex, 0, moved);
        return { ...p, trackIds: next, updatedAt: Date.now() };
      }),
    }));
    void get().persist();
  },

  setPlaylistTrackOrder: (playlistId, trackIds) => {
    set((s) => ({
      playlists: s.playlists.map((p) =>
        p.id === playlistId ? { ...p, trackIds: [...trackIds], updatedAt: Date.now() } : p
      ),
    }));
    void get().persist();
  },

  exportTracksAsM3u8: async (name, tracks) => {
    const resolved = tracks.map((t) => ({
      title: t.title,
      artist: t.artist,
      duration: t.duration,
      filePath: t.filePath,
    }));
    return vaultApi.dialogs.saveM3u8File({ name, tracks: resolved });
  },

  exportPlaylistM3u8: async (playlistId) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return null;
    const allTracks = useLibraryStore.getState().tracks;
    let resolved: AudioTrack[];
    if (pl.isSmart && pl.smartRules) {
      resolved = evaluateSmartPlaylist(allTracks, pl.smartRules);
    } else {
      const byId = new Map<string, AudioTrack>(allTracks.map((t) => [t.id, t]));
      resolved = pl.trackIds
        .map((id) => byId.get(id))
        .filter((t): t is AudioTrack => Boolean(t));
    }
    return get().exportTracksAsM3u8(pl.name, resolved);
  },

  importPlaylistM3u8: async () => {
    const res = await vaultApi.dialogs.pickM3u8File();
    if (res.cancelled) return { playlist: null, matchedCount: 0, cancelled: true };
    const allTracks = useLibraryStore.getState().tracks;
    const byPath = new Map(allTracks.map((t) => [t.filePath, t.id]));
    const byFileName = new Map(allTracks.map((t) => [t.fileName.toLowerCase(), t.id]));
    const matchedIds: string[] = [];

    for (const rawPath of res.paths) {
      let cleaned = rawPath.trim();
      if (cleaned.startsWith('file://')) {
        try {
          cleaned = decodeURIComponent(new URL(cleaned).pathname);
        } catch {
          cleaned = cleaned.replace(/^file:\/\//, '');
        }
      }
      const exact = byPath.get(cleaned) ?? byPath.get(rawPath);
      if (exact) {
        matchedIds.push(exact);
      } else {
        const base = cleaned.split(/[/\\]/).pop()?.toLowerCase();
        if (base && byFileName.has(base)) {
          matchedIds.push(byFileName.get(base)!);
        }
      }
    }

    const pl = get().createPlaylist(res.name || 'Imported Playlist', `Imported from .m3u8 (${matchedIds.length} matched)`, matchedIds);
    return { playlist: pl, matchedCount: matchedIds.length };
  },
}));
