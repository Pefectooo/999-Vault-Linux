import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { mergeUserTags, normalizeUserTag } from '../utils/libraryFilters';
import type { AlternateCover, AudioTrack, QualityFilter, ScanProgress, TrackCuePoint, TrackSnippet } from '../types';

export type LibrarySortKey = 'title' | 'artist' | 'album' | 'era' | 'duration' | 'bitrate' | 'addedAt' | 'playCount' | 'rating';

export const CUE_SLOT_COLORS: Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, string> = {
  1: '#ef4444', // Red
  2: '#f97316', // Orange
  3: '#eab308', // Yellow
  4: '#22c55e', // Green
  5: '#06b6d4', // Cyan
  6: '#3b82f6', // Blue
  7: '#a855f7', // Purple
  8: '#ec4899', // Pink
};

interface LibraryState {
  folders: string[];
  tracks: AudioTrack[];
  hydrated: boolean;
  scanning: boolean;
  scanProgress: ScanProgress | null;
  searchQuery: string;
  eraFilter: string;
  statusFilter: string;
  userTagFilter: string;
  qualityFilter: QualityFilter;
  sortKey: LibrarySortKey;
  sortDir: 'asc' | 'desc';

  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  addFoldersAndScan: () => Promise<number>;
  rescanLibrary: () => Promise<void>;
  cancelScan: () => Promise<void>;
  removeFolder: (folder: string) => Promise<void>;
  setSearchQuery: (q: string) => void;
  setEraFilter: (era: string) => void;
  setStatusFilter: (status: string) => void;
  setUserTagFilter: (tag: string) => void;
  setQualityFilter: (q: QualityFilter) => void;
  setSort: (key: LibrarySortKey) => void;
  updateTrack: (trackId: string, patch: Partial<AudioTrack>) => void;
  batchUpdateTracks: (patches: Array<{ trackId: string; patch: Partial<AudioTrack> }>) => void;
  setTrackCover: (trackId: string, cover: AlternateCover) => Promise<void>;
  addCustomSnippet: (trackId: string, snippet: TrackSnippet) => void;
  toggleFavorite: (trackId: string) => void;
  setFavoriteBulk: (trackIds: string[], isFavorite: boolean) => void;
  setTrackRating: (trackId: string, rating: number | null) => void;
  addUserTag: (trackId: string, tag: string) => void;
  removeUserTag: (trackId: string, tag: string) => void;
  setUserTags: (trackId: string, tags: string[]) => void;
  applyWatcherDelta: (addedOrUpdated: AudioTrack[], removedPaths: string[]) => { added: number; updated: number; removed: number };
  addTimestampNote: (trackId: string, timeSec: number, text: string) => void;
  deleteTimestampNote: (trackId: string, noteId: string) => void;
  setTrackSyncOffset: (trackId: string, offsetMs: number) => void;
  addChapter: (trackId: string, timeSec: number, label: string, color?: string) => void;
  updateChapter: (trackId: string, chapterId: string, patch: { label?: string; timeSec?: number; color?: string }) => void;
  deleteChapter: (trackId: string, chapterId: string) => void;
  setCuePoint: (trackId: string, slot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, timeSec: number, label?: string) => void;
  deleteCuePoint: (trackId: string, slot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8) => void;
  clearCuePoints: (trackId: string) => void;
  removeTrack: (trackId: string, deleteFromDisk?: boolean) => Promise<boolean>;
  incrementPlayCount: (trackId: string) => void;
  getTrackById: (trackId: string | null) => AudioTrack | undefined;
}

let persistTimer: number | null = null;
function schedulePersist(fn: () => Promise<void>): void {
  if (persistTimer !== null) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    void fn();
    persistTimer = null;
  }, 450);
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  folders: [],
  tracks: [],
  hydrated: false,
  scanning: false,
  scanProgress: null,
  searchQuery: '',
  eraFilter: 'ALL',
  statusFilter: 'ALL',
  userTagFilter: 'ALL',
  qualityFilter: 'ALL',
  sortKey: 'title',
  sortDir: 'asc',

  hydrate: async () => {
    const saved = await vaultApi.storage.read<{ folders?: string[]; tracks?: AudioTrack[] }>('library', {});
    const folders = Array.isArray(saved.folders) ? saved.folders : [];
    const tracks = Array.isArray(saved.tracks) ? saved.tracks : [];
    await vaultApi.library.setFolders(folders);
    set({ folders, tracks, hydrated: true });
  },

  persist: async () => {
    const { folders, tracks } = get();
    await vaultApi.storage.write('library', { folders, tracks });
  },

  addFoldersAndScan: async () => {
    const picked = await vaultApi.dialogs.pickFolders();
    if (picked.length === 0) return 0;
    const mergedFolders = Array.from(new Set([...get().folders, ...picked]));
    set({ folders: mergedFolders });
    await vaultApi.library.setFolders(mergedFolders);
    await get().rescanLibrary();
    return picked.length;
  },

  rescanLibrary: async () => {
    const { folders, tracks, scanning } = get();
    if (scanning || folders.length === 0) return;

    set({
      scanning: true,
      scanProgress: {
        phase: 'discovering',
        total: 0,
        scanned: 0,
        added: 0,
        updated: 0,
        currentFile: 'Scanning folders...',
      },
    });

    const unsub = vaultApi.library.onScanProgress((progress) => {
      set({ scanProgress: progress });
    });

    try {
      const updatedTracks = await vaultApi.library.scan(folders, tracks);
      set({ tracks: updatedTracks, scanning: false });
      await get().persist();
    } catch (err) {
      set({
        scanning: false,
        scanProgress: {
          phase: 'error',
          total: 0,
          scanned: 0,
          added: 0,
          updated: 0,
          currentFile: '',
          error: err instanceof Error ? err.message : String(err),
        },
      });
    } finally {
      unsub();
    }
  },

  cancelScan: async () => {
    await vaultApi.library.cancelScan();
    set({ scanning: false });
  },

  removeFolder: async (folder) => {
    const nextFolders = get().folders.filter((f) => f !== folder);
    const nextTracks = get().tracks.filter(
      (t) => !t.filePath.startsWith(folder.endsWith('/') ? folder : `${folder}/`)
    );
    set({ folders: nextFolders, tracks: nextTracks });
    await vaultApi.library.setFolders(nextFolders);
    await get().persist();
  },

  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setEraFilter: (eraFilter) => set({ eraFilter }),
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  setUserTagFilter: (userTagFilter) => set({ userTagFilter }),
  setQualityFilter: (qualityFilter) => set({ qualityFilter }),

  setSort: (key) => {
    const { sortKey, sortDir } = get();
    if (sortKey === key) {
      set({ sortDir: sortDir === 'asc' ? 'desc' : 'asc' });
    } else {
      set({
        sortKey: key,
        sortDir: key === 'playCount' || key === 'addedAt' || key === 'bitrate' || key === 'rating' ? 'desc' : 'asc',
      });
    }
  },

  updateTrack: (trackId, patch) => {
    set((state) => ({
      tracks: state.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
    }));
    schedulePersist(() => get().persist());
  },

  batchUpdateTracks: (patches) => {
    if (patches.length === 0) return;
    const map = new Map(patches.map((p) => [p.trackId, p.patch]));
    set((state) => ({
      tracks: state.tracks.map((t) => {
        const patch = map.get(t.id);
        return patch ? { ...t, ...patch } : t;
      }),
    }));
    schedulePersist(() => get().persist());
  },

  setTrackCover: async (trackId, cover) => {
    if (cover.source === 'embedded') {
      set((state) => ({
        tracks: state.tracks.map((t) =>
          t.id === trackId
            ? {
                ...t,
                customCoverKey: null,
                customCoverUrl: null,
              }
            : t
        ),
      }));
      schedulePersist(() => get().persist());
      return;
    }

    let resolvedKey = cover.cacheKey && !cover.cacheKey.startsWith('http') ? cover.cacheKey : null;
    const resolvedUrl = cover.url;

    if (!resolvedKey && cover.url.startsWith('https://')) {
      try {
        const saved = await vaultApi.api.downloadCover(cover.url);
        if (saved.cacheKey && !saved.cacheKey.startsWith('http')) {
          resolvedKey = saved.cacheKey;
        }
      } catch {
        // Keep remote URL fallback if caching fails
      }
    }

    set((state) => ({
      tracks: state.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const alreadyListed = t.coverCandidates.some((c) => c.id === cover.id || c.url === cover.url);
        const candidates = alreadyListed
          ? t.coverCandidates.map((c) =>
              c.id === cover.id || c.url === cover.url ? { ...c, cacheKey: resolvedKey ?? c.cacheKey } : c
            )
          : [{ ...cover, cacheKey: resolvedKey ?? undefined }, ...t.coverCandidates];
        return {
          ...t,
          customCoverKey: resolvedKey,
          customCoverUrl: resolvedUrl,
          coverCandidates: candidates,
        };
      }),
    }));
    schedulePersist(() => get().persist());
  },

  addCustomSnippet: (trackId, snippet) => {
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId ? { ...t, customSnippets: [snippet, ...t.customSnippets] } : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  toggleFavorite: (trackId) => {
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId ? { ...t, isFavorite: !t.isFavorite } : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  setFavoriteBulk: (trackIds, isFavorite) => {
    if (trackIds.length === 0) return;
    const idSet = new Set(trackIds);
    set((state) => ({
      tracks: state.tracks.map((t) => (idSet.has(t.id) ? { ...t, isFavorite } : t)),
    }));
    schedulePersist(() => get().persist());
  },

  setTrackRating: (trackId, rating) => {
    const clean = rating && rating >= 1 && rating <= 5 ? Math.round(rating) : null;
    set((state) => ({
      tracks: state.tracks.map((t) => (t.id === trackId ? { ...t, rating: clean } : t)),
    }));
    schedulePersist(() => get().persist());
  },

  addUserTag: (trackId, tag) => {
    const clean = normalizeUserTag(tag);
    if (!clean) return;
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId ? { ...t, userTags: mergeUserTags(t.userTags, [clean]) } : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  removeUserTag: (trackId, tag) => {
    const needle = normalizeUserTag(tag).toLowerCase();
    if (!needle) return;
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId
          ? { ...t, userTags: (t.userTags ?? []).filter((x) => x.toLowerCase() !== needle) }
          : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  setUserTags: (trackId, tags) => {
    const cleaned = mergeUserTags([], tags);
    set((state) => ({
      tracks: state.tracks.map((t) => (t.id === trackId ? { ...t, userTags: cleaned } : t)),
    }));
    schedulePersist(() => get().persist());
  },

  applyWatcherDelta: (addedOrUpdated, removedPaths) => {
    const removedSet = new Set(removedPaths);
    let added = 0;
    let updated = 0;
    let removed = 0;

    set((state) => {
      const byPath = new Map<string, AudioTrack>();
      for (const t of state.tracks) {
        if (removedSet.has(t.filePath)) {
          removed++;
          continue;
        }
        byPath.set(t.filePath, t);
      }

      for (const incoming of addedOrUpdated) {
        const existing = byPath.get(incoming.filePath);
        if (existing) {
          updated++;
          // Preserve all user-curated metadata when updating a modified file on disk
          byPath.set(incoming.filePath, {
            ...incoming,
            id: existing.id,
            title: existing.autoTaggedAt ? existing.title : incoming.title,
            customCoverKey: existing.customCoverKey,
            customCoverUrl: existing.customCoverUrl,
            coverCandidates: existing.coverCandidates,
            isFavorite: existing.isFavorite,
            rating: existing.rating,
            userTags: existing.userTags,
            analyzedAt: existing.analyzedAt,
            bpm: existing.bpm ?? incoming.bpm,
            musicalKey: existing.musicalKey ?? incoming.musicalKey,
            eraCode: existing.eraCode ?? incoming.eraCode,
            eraName: existing.eraName ?? incoming.eraName,
            status: existing.status ?? incoming.status,
            statusLabel: existing.statusLabel ?? incoming.statusLabel,
            juicewrldId: existing.juicewrldId,
            juicewrldUrl: existing.juicewrldUrl,
            producers: existing.producers.length > 0 ? existing.producers : incoming.producers,
            engineers: existing.engineers.length > 0 ? existing.engineers : incoming.engineers,
            cuePoints: existing.cuePoints,
            chapters: existing.chapters,
            timestampNotes: existing.timestampNotes,
            customSnippets: existing.customSnippets,
            syncOffsetMs: existing.syncOffsetMs,
            dspProfile: existing.dspProfile,
            notes: existing.notes,
            playCount: existing.playCount,
            lastPlayedAt: existing.lastPlayedAt,
            addedAt: existing.addedAt,
          });
        } else {
          added++;
          byPath.set(incoming.filePath, incoming);
        }
      }

      return { tracks: Array.from(byPath.values()) };
    });

    if (added > 0 || updated > 0 || removed > 0) {
      schedulePersist(() => get().persist());
    }
    return { added, updated, removed };
  },

  addTimestampNote: (trackId, timeSec, text) => {
    const clean = text.trim();
    if (!clean) return;
    const note = {
      id: `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timeSec: Math.max(0, timeSec),
      text: clean,
      createdAt: Date.now(),
    };
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              timestampNotes: [...(t.timestampNotes ?? []), note].sort((a, b) => a.timeSec - b.timeSec),
            }
          : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  deleteTimestampNote: (trackId, noteId) => {
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId
          ? { ...t, timestampNotes: (t.timestampNotes ?? []).filter((n) => n.id !== noteId) }
          : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  setTrackSyncOffset: (trackId, offsetMs) => {
    const clamped = Math.max(-60000, Math.min(60000, Math.round(offsetMs)));
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId ? { ...t, syncOffsetMs: clamped } : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  addChapter: (trackId, timeSec, label, color) => {
    const clean = label.trim();
    if (!clean) return;
    const chapter = {
      id: `chap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timeSec: Math.max(0, timeSec),
      label: clean,
      color,
      createdAt: Date.now(),
    };
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              chapters: [...(t.chapters ?? []), chapter].sort((a, b) => a.timeSec - b.timeSec),
            }
          : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  updateChapter: (trackId, chapterId, patch) => {
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId
          ? {
              ...t,
              chapters: (t.chapters ?? [])
                .map((c) => (c.id === chapterId ? { ...c, ...patch } : c))
                .sort((a, b) => a.timeSec - b.timeSec),
            }
          : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  deleteChapter: (trackId, chapterId) => {
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId
          ? { ...t, chapters: (t.chapters ?? []).filter((c) => c.id !== chapterId) }
          : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  setCuePoint: (trackId, slot, timeSec, label) => {
    const cleanTime = Math.max(0, Math.round(timeSec * 100) / 100);
    set((state) => ({
      tracks: state.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const existing = t.cuePoints ?? [];
        const prev = existing.find((c) => c.slot === slot);
        const nextCue: TrackCuePoint = {
          slot,
          timeSec: cleanTime,
          label: label?.trim() || prev?.label || `Cue ${slot}`,
          color: prev?.color || CUE_SLOT_COLORS[slot],
          createdAt: prev?.createdAt ?? Date.now(),
        };
        const updated = [...existing.filter((c) => c.slot !== slot), nextCue].sort((a, b) => a.slot - b.slot);
        return { ...t, cuePoints: updated };
      }),
    }));
    schedulePersist(() => get().persist());
  },

  deleteCuePoint: (trackId, slot) => {
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId
          ? { ...t, cuePoints: (t.cuePoints ?? []).filter((c) => c.slot !== slot) }
          : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  clearCuePoints: (trackId) => {
    set((state) => ({
      tracks: state.tracks.map((t) => (t.id === trackId ? { ...t, cuePoints: [] } : t)),
    }));
    schedulePersist(() => get().persist());
  },

  removeTrack: async (trackId, deleteFromDisk = false) => {
    const track = get().tracks.find((t) => t.id === trackId);
    if (!track) return false;
    if (deleteFromDisk) {
      const trashed = await vaultApi.shell.trashItem(track.filePath);
      if (!trashed) return false;
    }
    set((state) => ({
      tracks: state.tracks.filter((t) => t.id !== trackId),
    }));
    await get().persist();
    return true;
  },

  incrementPlayCount: (trackId) => {
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId ? { ...t, playCount: t.playCount + 1, lastPlayedAt: Date.now() } : t
      ),
    }));
    schedulePersist(() => get().persist());
  },

  getTrackById: (trackId) => {
    if (!trackId) return undefined;
    return get().tracks.find((t) => t.id === trackId);
  },
}));
