import { create } from 'zustand';
import { ambientSoundscapeEngine } from '../audio/AmbientSoundscapeEngine';
import { useXpStore } from './useXpStore';
import type { AmbientChannelId, AmbientLayerState } from '../types';

export interface AmbientPresetDef {
  id: string;
  name: string;
  description: string;
  accent: string;
  masterVolume: number;
  volumes: Record<AmbientChannelId, number>;
}

export const AMBIENT_CHANNEL_META: Array<{
  id: AmbientChannelId;
  label: string;
  subtitle: string;
  accent: string;
}> = [
  {
    id: 'midnight-rain',
    label: 'Midnight Rain',
    subtitle: 'Soft windshield downpour with gentle swell',
    accent: '#38bdf8',
  },
  {
    id: 'vinyl-crackle',
    label: 'Vinyl Crackle',
    subtitle: 'Warm analog dust & wax surface texture',
    accent: '#f59e0b',
  },
  {
    id: 'highway-cabin',
    label: '3 AM Highway Cabin',
    subtitle: 'Deep late-night interior road hum',
    accent: '#a78bfa',
  },
  {
    id: 'tape-hiss',
    label: 'Studio Tape Hiss',
    subtitle: 'Subtle reel-to-reel booth air',
    accent: '#34d399',
  },
  {
    id: 'fireplace',
    label: 'Late Night Fireplace',
    subtitle: 'Warm hearth rumble & ember pops',
    accent: '#fb923c',
  },
  {
    id: 'city-hum',
    label: 'Distant City Hum',
    subtitle: 'Low harmonic midnight skyline bed',
    accent: '#f472b6',
  },
];

export const AMBIENT_PRESETS: AmbientPresetDef[] = [
  {
    id: 'rain-drive',
    name: '3 AM Rain Drive',
    description: 'Windshield rain layered over a deep late-night highway cabin hum.',
    accent: '#38bdf8',
    masterVolume: 0.48,
    volumes: {
      'midnight-rain': 0.68,
      'vinyl-crackle': 0.12,
      'highway-cabin': 0.52,
      'tape-hiss': 0,
      fireplace: 0,
      'city-hum': 0.2,
    },
  },
  {
    id: 'vinyl-booth',
    name: 'Vinyl Studio Booth',
    description: 'Warm wax crackle with subtle reel-to-reel studio air.',
    accent: '#f59e0b',
    masterVolume: 0.45,
    volumes: {
      'midnight-rain': 0,
      'vinyl-crackle': 0.65,
      'highway-cabin': 0,
      'tape-hiss': 0.36,
      fireplace: 0,
      'city-hum': 0.15,
    },
  },
  {
    id: 'late-fireplace',
    name: 'Late Night Fireplace',
    description: 'Cozy hearth crackles paired with gentle rain outside the window.',
    accent: '#fb923c',
    masterVolume: 0.5,
    volumes: {
      'midnight-rain': 0.34,
      'vinyl-crackle': 0.18,
      'highway-cabin': 0,
      'tape-hiss': 0,
      fireplace: 0.72,
      'city-hum': 0,
    },
  },
  {
    id: 'highway-freestyle',
    name: 'Highway Freestyle',
    description: 'Cabin rumble and distant midnight skyline tone for long drives.',
    accent: '#a78bfa',
    masterVolume: 0.46,
    volumes: {
      'midnight-rain': 0.18,
      'vinyl-crackle': 0,
      'highway-cabin': 0.7,
      'tape-hiss': 0.14,
      fireplace: 0,
      'city-hum': 0.45,
    },
  },
  {
    id: 'deep-focus-rain',
    name: 'Deep Focus Rain',
    description: 'Clean steady rain and subtle analog tape warmth.',
    accent: '#34d399',
    masterVolume: 0.42,
    volumes: {
      'midnight-rain': 0.78,
      'vinyl-crackle': 0,
      'highway-cabin': 0,
      'tape-hiss': 0.22,
      fireplace: 0,
      'city-hum': 0,
    },
  },
];

function createDefaultLayers(): Record<AmbientChannelId, AmbientLayerState> {
  const defaultPreset = AMBIENT_PRESETS[0]!;
  const map = {} as Record<AmbientChannelId, AmbientLayerState>;
  for (const m of AMBIENT_CHANNEL_META) {
    map[m.id] = {
      id: m.id,
      label: m.label,
      subtitle: m.subtitle,
      volume: defaultPreset.volumes[m.id],
      muted: false,
    };
  }
  return map;
}

let ambientMinuteTimer: number | null = null;

function stopAmbientMinuteTracker(): void {
  if (ambientMinuteTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(ambientMinuteTimer);
    ambientMinuteTimer = null;
  }
}

function startAmbientMinuteTracker(getEnabled: () => boolean): void {
  stopAmbientMinuteTracker();
  if (typeof window === 'undefined') return;
  ambientMinuteTimer = window.setInterval(() => {
    if (getEnabled()) {
      useXpStore.getState().addAmbientMinutes(1);
    }
  }, 60_000);
}

interface AmbientStoreState {
  modalOpen: boolean;
  enabled: boolean;
  masterVolume: number;
  activePresetId: string | null;
  autoPauseWithMusic: boolean;
  pausedByMusic: boolean;
  layers: Record<AmbientChannelId, AmbientLayerState>;

  setModalOpen: (open: boolean) => void;
  setEnabled: (enabled: boolean) => void;
  toggleEnabled: () => void;
  setMasterVolume: (vol: number) => void;
  setChannelVolume: (id: AmbientChannelId, vol: number) => void;
  toggleChannelMute: (id: AmbientChannelId) => void;
  applyPreset: (presetId: string) => void;
  setAutoPauseWithMusic: (enabled: boolean) => void;
  syncWithMusicPlaying: (isMusicPlaying: boolean) => void;
  setSleepFadeMultiplier: (mult: number) => void;
  stopForSleepTimer: () => void;
}

export const useAmbientStore = create<AmbientStoreState>((set, get) => ({
  modalOpen: false,
  enabled: false,
  masterVolume: AMBIENT_PRESETS[0]!.masterVolume,
  activePresetId: AMBIENT_PRESETS[0]!.id,
  autoPauseWithMusic: false,
  pausedByMusic: false,
  layers: createDefaultLayers(),

  setModalOpen: (modalOpen) => set({ modalOpen }),

  setEnabled: (enabled) => {
    const prev = get().enabled;
    if (enabled === prev) return;
    if (enabled) {
      const s = get();
      const vols = {} as Record<AmbientChannelId, number>;
      const mutes = {} as Record<AmbientChannelId, boolean>;
      for (const ch of Object.values(s.layers)) {
        vols[ch.id] = ch.volume;
        mutes[ch.id] = ch.muted;
      }
      ambientSoundscapeEngine.setFadeMultiplier(1);
      ambientSoundscapeEngine.setMasterVolume(s.masterVolume);
      ambientSoundscapeEngine.applyVolumes(vols, mutes);
      ambientSoundscapeEngine.start();
      useXpStore.getState().recordAmbientSessionStart();
      startAmbientMinuteTracker(() => get().enabled && !get().pausedByMusic);
      set({ enabled: true, pausedByMusic: false });
    } else {
      ambientSoundscapeEngine.stop();
      stopAmbientMinuteTracker();
      set({ enabled: false, pausedByMusic: false });
    }
  },

  toggleEnabled: () => {
    get().setEnabled(!get().enabled);
  },

  setMasterVolume: (vol) => {
    const clamped = Math.max(0, Math.min(1, vol));
    ambientSoundscapeEngine.setMasterVolume(clamped);
    set({ masterVolume: clamped });
  },

  setChannelVolume: (id, vol) => {
    const clamped = Math.max(0, Math.min(1, vol));
    ambientSoundscapeEngine.setChannelVolume(id, clamped);
    set((s) => ({
      activePresetId: null,
      layers: {
        ...s.layers,
        [id]: { ...s.layers[id], volume: clamped, muted: clamped === 0 ? s.layers[id].muted : false },
      },
    }));
  },

  toggleChannelMute: (id) => {
    const nextMuted = !get().layers[id].muted;
    ambientSoundscapeEngine.setChannelMuted(id, nextMuted);
    set((s) => ({
      layers: {
        ...s.layers,
        [id]: { ...s.layers[id], muted: nextMuted },
      },
    }));
  },

  applyPreset: (presetId) => {
    const preset = AMBIENT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const nextLayers = { ...get().layers };
    const mutes = {} as Record<AmbientChannelId, boolean>;
    for (const id of Object.keys(preset.volumes) as AmbientChannelId[]) {
      nextLayers[id] = {
        ...nextLayers[id],
        volume: preset.volumes[id],
        muted: false,
      };
      mutes[id] = false;
    }
    ambientSoundscapeEngine.setMasterVolume(preset.masterVolume);
    ambientSoundscapeEngine.applyVolumes(preset.volumes, mutes);
    set({
      activePresetId: preset.id,
      masterVolume: preset.masterVolume,
      layers: nextLayers,
    });
    if (!get().enabled) {
      get().setEnabled(true);
    }
  },

  setAutoPauseWithMusic: (autoPauseWithMusic) => set({ autoPauseWithMusic }),

  syncWithMusicPlaying: (isMusicPlaying) => {
    const s = get();
    if (!s.enabled || !s.autoPauseWithMusic) return;
    if (!isMusicPlaying && !s.pausedByMusic) {
      ambientSoundscapeEngine.stop();
      set({ pausedByMusic: true });
    } else if (isMusicPlaying && s.pausedByMusic) {
      ambientSoundscapeEngine.start();
      set({ pausedByMusic: false });
    }
  },

  setSleepFadeMultiplier: (mult) => {
    if (get().enabled) {
      ambientSoundscapeEngine.setFadeMultiplier(mult);
    }
  },

  stopForSleepTimer: () => {
    if (get().enabled) {
      ambientSoundscapeEngine.stop();
      ambientSoundscapeEngine.setFadeMultiplier(1);
      stopAmbientMinuteTracker();
      set({ enabled: false, pausedByMusic: false });
    }
  },
}));
