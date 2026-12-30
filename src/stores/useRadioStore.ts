import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { makeId } from '../utils/format';
import { ALL_PREDEFINED_STATIONS, matchTracksForStation } from '../constants/eras';
import {
  isSmartMoodStationId,
  resolveSmartMoodStationEntries,
  sanitizeRadioUserOverrides,
  type ResolvedMoodTrackEntry,
} from '../audio/radioMoodClassifier';
import type {
  AudioTrack,
  LyricMoodFeatureVector,
  RadioMoodScanProgress,
  RadioStation,
  RadioUserOverrides,
} from '../types';

const DEFAULT_OVERRIDES: RadioUserOverrides = {
  hiddenByStation: {},
  pinnedByStation: {},
  dedupeVersions: true,
  sortByStation: {},
};

let lastScannedSignature = '';
let scanInFlight: Promise<void> | null = null;
let overridePersistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersistOverrides(overrides: RadioUserOverrides): void {
  if (overridePersistTimer !== null) {
    clearTimeout(overridePersistTimer);
  }
  overridePersistTimer = setTimeout(() => {
    overridePersistTimer = null;
    void (async () => {
      try {
        const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
        await vaultApi.storage.write('settings', {
          ...prev,
          radioOverrides: overrides,
        });
      } catch {
        // ignore storage errors
      }
    })();
  }, 160);
}

interface RadioState {
  customStations: RadioStation[];
  selectedStationId: string;
  hydrated: boolean;
  overrides: RadioUserOverrides;
  moodFeaturesByTrackId: Record<string, LyricMoodFeatureVector>;
  moodScanProgress: RadioMoodScanProgress | null;
  moodIndexReady: boolean;

  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  getAllStations: () => RadioStation[];
  getStationById: (id: string) => RadioStation | undefined;
  selectStation: (id: string) => void;
  createCustomStation: (station: Omit<RadioStation, 'id' | 'kind' | 'custom'>) => RadioStation;
  updateCustomStation: (id: string, patch: Partial<RadioStation>) => void;
  deleteCustomStation: (id: string) => void;

  scanMoodIndex: (tracks: AudioTrack[], force?: boolean) => Promise<void>;
  setStationSortMode: (stationId: string, mode: 'match' | 'az') => void;
  setDedupeVersions: (enabled: boolean) => void;
  hideTrackInStation: (stationId: string, trackId: string) => void;
  unhideTrackInStation: (stationId: string, trackId: string) => void;
  pinTrackInStation: (stationId: string, trackId: string) => void;
  unpinTrackInStation: (stationId: string, trackId: string) => void;
  resetStationOverrides: (stationId: string) => void;

  resolveStationEntries: (station: RadioStation, tracks: AudioTrack[]) => ResolvedMoodTrackEntry[];
  resolveStationTracks: (station: RadioStation, tracks: AudioTrack[]) => AudioTrack[];
}

export const useRadioStore = create<RadioState>((set, get) => ({
  customStations: [],
  selectedStationId: 'era-gbgr',
  hydrated: false,
  overrides: DEFAULT_OVERRIDES,
  moodFeaturesByTrackId: {},
  moodScanProgress: null,
  moodIndexReady: false,

  hydrate: async () => {
    const [savedRadios, savedSettings] = await Promise.all([
      vaultApi.storage.read<RadioStation[]>('radios', []),
      vaultApi.storage.read<{ radioOverrides?: unknown }>('settings', {}),
    ]);
    set({
      customStations: Array.isArray(savedRadios) ? savedRadios : [],
      overrides: sanitizeRadioUserOverrides(savedSettings?.radioOverrides),
      hydrated: true,
    });
  },

  persist: async () => {
    await vaultApi.storage.write('radios', get().customStations);
  },

  getAllStations: () => [...ALL_PREDEFINED_STATIONS, ...get().customStations],

  getStationById: (id) => get().getAllStations().find((s) => s.id === id),

  selectStation: (selectedStationId) => set({ selectedStationId }),

  createCustomStation: (input) => {
    const station: RadioStation = {
      ...input,
      id: makeId('radio'),
      kind: 'custom',
      custom: true,
    };
    set((s) => ({ customStations: [...s.customStations, station], selectedStationId: station.id }));
    void get().persist();
    return station;
  },

  updateCustomStation: (id, patch) => {
    set((s) => ({
      customStations: s.customStations.map((st) => (st.id === id ? { ...st, ...patch } : st)),
    }));
    void get().persist();
  },

  deleteCustomStation: (id) => {
    set((s) => ({
      customStations: s.customStations.filter((st) => st.id !== id),
      selectedStationId: s.selectedStationId === id ? 'era-gbgr' : s.selectedStationId,
    }));
    void get().persist();
  },

  scanMoodIndex: async (tracks, force = false) => {
    if (!tracks || tracks.length === 0) return;
    const sig = `${tracks.length}:${tracks[0]?.id ?? ''}:${tracks[tracks.length - 1]?.id ?? ''}:${tracks.reduce(
      (acc, t) => acc + (t.hasSyncedLyrics ? 1 : 0) + (t.lrcPath ? 2 : 0),
      0
    )}`;
    if (!force && sig === lastScannedSignature && get().moodIndexReady) return;
    if (scanInFlight && !force) return scanInFlight;

    const run = (async () => {
      let unsub: (() => void) | null = null;
      try {
        set({
          moodScanProgress: { phase: 'scanning', scanned: 0, total: tracks.length, lyricsFound: 0 },
        });
        unsub = vaultApi.radio.onMoodScanProgress((progress) => {
          set({ moodScanProgress: progress });
        });
        const inputs = tracks.map((t) => ({ id: t.id, lrcPath: t.lrcPath ?? null }));
        const result = await vaultApi.radio.scanMoodIndex(inputs);
        lastScannedSignature = sig;
        set({
          moodFeaturesByTrackId: result.featuresByTrackId ?? {},
          moodIndexReady: true,
          moodScanProgress: {
            phase: 'done',
            scanned: tracks.length,
            total: tracks.length,
            lyricsFound: result.lyricsFound ?? 0,
          },
        });
      } catch {
        set({
          moodScanProgress: { phase: 'error', scanned: 0, total: tracks.length, lyricsFound: 0 },
        });
      } finally {
        unsub?.();
        scanInFlight = null;
      }
    })();

    scanInFlight = run;
    return run;
  },

  setStationSortMode: (stationId, mode) => {
    set((s) => {
      const next: RadioUserOverrides = {
        ...s.overrides,
        sortByStation: {
          ...(s.overrides.sortByStation ?? {}),
          [stationId]: mode,
        },
      };
      schedulePersistOverrides(next);
      return { overrides: next };
    });
  },

  setDedupeVersions: (enabled) => {
    set((s) => {
      const next: RadioUserOverrides = {
        ...s.overrides,
        dedupeVersions: enabled,
      };
      schedulePersistOverrides(next);
      return { overrides: next };
    });
  },

  hideTrackInStation: (stationId, trackId) => {
    set((s) => {
      const prevHidden = s.overrides.hiddenByStation[stationId] ?? [];
      const prevPinned = s.overrides.pinnedByStation[stationId] ?? [];
      const nextHidden = Array.from(new Set([...prevHidden, trackId]));
      const nextPinned = prevPinned.filter((id) => id !== trackId);
      const next: RadioUserOverrides = {
        ...s.overrides,
        hiddenByStation: { ...s.overrides.hiddenByStation, [stationId]: nextHidden },
        pinnedByStation: { ...s.overrides.pinnedByStation, [stationId]: nextPinned },
      };
      schedulePersistOverrides(next);
      return { overrides: next };
    });
  },

  unhideTrackInStation: (stationId, trackId) => {
    set((s) => {
      const prevHidden = s.overrides.hiddenByStation[stationId] ?? [];
      const nextHidden = prevHidden.filter((id) => id !== trackId);
      const next: RadioUserOverrides = {
        ...s.overrides,
        hiddenByStation: { ...s.overrides.hiddenByStation, [stationId]: nextHidden },
      };
      schedulePersistOverrides(next);
      return { overrides: next };
    });
  },

  pinTrackInStation: (stationId, trackId) => {
    set((s) => {
      const prevPinned = s.overrides.pinnedByStation[stationId] ?? [];
      const prevHidden = s.overrides.hiddenByStation[stationId] ?? [];
      const next: RadioUserOverrides = {
        ...s.overrides,
        pinnedByStation: {
          ...s.overrides.pinnedByStation,
          [stationId]: Array.from(new Set([...prevPinned, trackId])),
        },
        hiddenByStation: {
          ...s.overrides.hiddenByStation,
          [stationId]: prevHidden.filter((id) => id !== trackId),
        },
      };
      schedulePersistOverrides(next);
      return { overrides: next };
    });
  },

  unpinTrackInStation: (stationId, trackId) => {
    set((s) => {
      const prevPinned = s.overrides.pinnedByStation[stationId] ?? [];
      const next: RadioUserOverrides = {
        ...s.overrides,
        pinnedByStation: {
          ...s.overrides.pinnedByStation,
          [stationId]: prevPinned.filter((id) => id !== trackId),
        },
      };
      schedulePersistOverrides(next);
      return { overrides: next };
    });
  },

  resetStationOverrides: (stationId) => {
    set((s) => {
      const nextHidden = { ...s.overrides.hiddenByStation };
      const nextPinned = { ...s.overrides.pinnedByStation };
      delete nextHidden[stationId];
      delete nextPinned[stationId];
      const next: RadioUserOverrides = {
        ...s.overrides,
        hiddenByStation: nextHidden,
        pinnedByStation: nextPinned,
      };
      schedulePersistOverrides(next);
      return { overrides: next };
    });
  },

  resolveStationEntries: (station, tracks) => {
    const state = get();
    if (isSmartMoodStationId(station.id)) {
      return resolveSmartMoodStationEntries(tracks, station, {
        lyricFeaturesByTrackId: state.moodFeaturesByTrackId,
        overrides: state.overrides,
        sortMode: state.overrides.sortByStation?.[station.id] ?? 'match',
        dedupeVersions: state.overrides.dedupeVersions !== false,
      });
    }
    return matchTracksForStation(tracks, station).map((track) => ({
      track,
      assessment: null,
      pinned: false,
    }));
  },

  resolveStationTracks: (station, tracks) => {
    return get()
      .resolveStationEntries(station, tracks)
      .map((entry) => entry.track);
  },
}));
