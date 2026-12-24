import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { makeId } from '../utils/format';
import { ALL_PREDEFINED_STATIONS, matchTracksForStation } from '../constants/eras';
import type { AudioTrack, RadioStation } from '../types';

interface RadioState {
  customStations: RadioStation[];
  selectedStationId: string;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  getAllStations: () => RadioStation[];
  getStationById: (id: string) => RadioStation | undefined;
  selectStation: (id: string) => void;
  createCustomStation: (station: Omit<RadioStation, 'id' | 'kind' | 'custom'>) => RadioStation;
  updateCustomStation: (id: string, patch: Partial<RadioStation>) => void;
  deleteCustomStation: (id: string) => void;
  resolveStationTracks: (station: RadioStation, tracks: AudioTrack[]) => AudioTrack[];
}

export const useRadioStore = create<RadioState>((set, get) => ({
  customStations: [],
  selectedStationId: 'era-gbgr',
  hydrated: false,

  hydrate: async () => {
    const saved = await vaultApi.storage.read<RadioStation[]>('radios', []);
    set({ customStations: Array.isArray(saved) ? saved : [], hydrated: true });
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

  resolveStationTracks: (station, tracks) => matchTracksForStation(tracks, station),
}));
