import { create } from 'zustand';
import { ambientSoundscapeEngine } from '../audio/AmbientSoundscapeEngine';
import {
  ALL_AMBIENT_CHANNEL_IDS,
  AMBIENT_CHANNEL_META,
  AMBIENT_PRESETS,
  createZeroAmbientVolumes,
  migrateAmbientPersistedState,
  sanitizeCustomAmbientPreset,
  type AmbientPresetDef,
} from '../audio/ambientPresets';
import { vaultApi } from '../utils/vaultBridge';
import { useXpStore } from './useXpStore';
import type {
  AmbientChannelId,
  AmbientCustomPreset,
  AmbientLayerState,
  AmbientPersistedState,
} from '../types';

export { AMBIENT_CHANNEL_META, AMBIENT_PRESETS, type AmbientPresetDef };

function createLayersFromVolumes(
  volumes: Partial<Record<AmbientChannelId, number>>,
  muted: Partial<Record<AmbientChannelId, boolean>> = {}
): Record<AmbientChannelId, AmbientLayerState> {
  const map = {} as Record<AmbientChannelId, AmbientLayerState>;
  for (const m of AMBIENT_CHANNEL_META) {
    map[m.id] = {
      id: m.id,
      label: m.label,
      subtitle: m.subtitle,
      volume: Math.max(0, Math.min(1, volumes[m.id] ?? 0)),
      muted: Boolean(muted[m.id]),
      solo: false,
    };
  }
  return map;
}

let ambientMinuteTimer: number | null = null;
let persistDebounceTimer: ReturnType<typeof setTimeout> | null = null;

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

function schedulePersistAmbientPrefs(state: AmbientStoreState): void {
  if (persistDebounceTimer !== null) {
    clearTimeout(persistDebounceTimer);
  }
  persistDebounceTimer = setTimeout(() => {
    persistDebounceTimer = null;
    const volumes = createZeroAmbientVolumes();
    const muted: Partial<Record<AmbientChannelId, boolean>> = {};
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      volumes[id] = state.layers[id]?.volume ?? 0;
      if (state.layers[id]?.muted) muted[id] = true;
    }
    const payload: AmbientPersistedState = {
      masterVolume: state.masterVolume,
      loudnessBoost: state.loudnessBoost,
      activity: state.activity,
      space: state.space,
      mixPocket: state.mixPocket,
      autoPauseWithMusic: state.autoPauseWithMusic,
      activePresetId: state.activePresetId,
      volumes,
      muted,
      customPresets: state.customPresets,
    };
    void (async () => {
      try {
        const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
        await vaultApi.storage.write('settings', {
          ...prev,
          ambientLab: payload,
        });
      } catch {
        // ignore storage errors
      }
    })();
  }, 180);
}

interface AmbientStoreState {
  modalOpen: boolean;
  enabled: boolean;
  masterVolume: number;
  loudnessBoost: boolean;
  activity: number;
  space: number;
  mixPocket: boolean;
  activePresetId: string | null;
  /** When false, Ambient Lab keeps playing while music is paused (i.e. Play while paused = ON) */
  autoPauseWithMusic: boolean;
  pausedByMusic: boolean;
  layers: Record<AmbientChannelId, AmbientLayerState>;
  customPresets: AmbientCustomPreset[];

  hydrate: () => Promise<void>;
  setModalOpen: (open: boolean) => void;
  setEnabled: (enabled: boolean) => void;
  toggleEnabled: () => void;
  setMasterVolume: (vol: number) => void;
  setLoudnessBoost: (enabled: boolean) => void;
  setActivity: (val: number) => void;
  setSpace: (val: number) => void;
  setMixPocket: (enabled: boolean) => void;
  setChannelVolume: (id: AmbientChannelId, vol: number) => void;
  toggleChannelMute: (id: AmbientChannelId) => void;
  toggleChannelSolo: (id: AmbientChannelId) => void;
  applyPreset: (presetId: string) => void;
  saveCustomPreset: (name: string) => AmbientCustomPreset | null;
  deleteCustomPreset: (presetId: string) => void;
  triggerThunderCrack: () => void;
  setAutoPauseWithMusic: (enabled: boolean) => void;
  setPlayWhilePaused: (playWhilePaused: boolean) => void;
  syncWithMusicPlaying: (isMusicPlaying: boolean) => void;
  setSleepFadeMultiplier: (mult: number) => void;
  stopForSleepTimer: () => void;
}

const initialPreset = AMBIENT_PRESETS[0]!;

export const useAmbientStore = create<AmbientStoreState>((set, get) => ({
  modalOpen: false,
  enabled: false,
  masterVolume: initialPreset.masterVolume,
  loudnessBoost: false,
  activity: initialPreset.activity,
  space: initialPreset.space,
  mixPocket: false,
  activePresetId: initialPreset.id,
  autoPauseWithMusic: false,
  pausedByMusic: false,
  layers: createLayersFromVolumes(initialPreset.volumes),
  customPresets: [],

  hydrate: async () => {
    try {
      const saved = await vaultApi.storage.read<{ ambientLab?: unknown }>('settings', {});
      if (!saved.ambientLab) return;
      const migrated = migrateAmbientPersistedState(saved.ambientLab);
      const layers = createLayersFromVolumes(migrated.volumes, migrated.muted);
      ambientSoundscapeEngine.setMasterVolume(migrated.masterVolume);
      ambientSoundscapeEngine.setLoudnessBoost(migrated.loudnessBoost);
      ambientSoundscapeEngine.setActivity(migrated.activity);
      ambientSoundscapeEngine.setSpace(migrated.space);
      ambientSoundscapeEngine.setMixPocket(migrated.mixPocket);
      ambientSoundscapeEngine.applyVolumes(migrated.volumes, migrated.muted);
      set({
        masterVolume: migrated.masterVolume,
        loudnessBoost: migrated.loudnessBoost,
        activity: migrated.activity,
        space: migrated.space,
        mixPocket: migrated.mixPocket,
        autoPauseWithMusic: migrated.autoPauseWithMusic,
        activePresetId: migrated.activePresetId,
        layers,
        customPresets: migrated.customPresets,
      });
    } catch {
      // ignore storage errors
    }
  },

  setModalOpen: (modalOpen) => set({ modalOpen }),

  setEnabled: (enabled) => {
    const prev = get().enabled;
    if (enabled === prev) return;
    if (enabled) {
      const s = get();
      const vols = createZeroAmbientVolumes();
      const mutes: Partial<Record<AmbientChannelId, boolean>> = {};
      const solos: Partial<Record<AmbientChannelId, boolean>> = {};
      for (const ch of Object.values(s.layers)) {
        vols[ch.id] = ch.volume;
        mutes[ch.id] = ch.muted;
        solos[ch.id] = Boolean(ch.solo);
      }
      ambientSoundscapeEngine.setFadeMultiplier(1);
      ambientSoundscapeEngine.setMasterVolume(s.masterVolume);
      ambientSoundscapeEngine.setLoudnessBoost(s.loudnessBoost);
      ambientSoundscapeEngine.setActivity(s.activity);
      ambientSoundscapeEngine.setSpace(s.space);
      ambientSoundscapeEngine.setMixPocket(s.mixPocket);
      ambientSoundscapeEngine.applyVolumes(vols, mutes, solos);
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
    const clamped = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0.6;
    ambientSoundscapeEngine.setMasterVolume(clamped);
    set({ masterVolume: clamped });
    schedulePersistAmbientPrefs(get());
  },

  setLoudnessBoost: (loudnessBoost) => {
    ambientSoundscapeEngine.setLoudnessBoost(loudnessBoost);
    set({ loudnessBoost });
    schedulePersistAmbientPrefs(get());
  },

  setActivity: (val) => {
    const clamped = Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0.65;
    ambientSoundscapeEngine.setActivity(clamped);
    set({ activity: clamped });
    schedulePersistAmbientPrefs(get());
  },

  setSpace: (val) => {
    const clamped = Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0.65;
    ambientSoundscapeEngine.setSpace(clamped);
    set({ space: clamped });
    schedulePersistAmbientPrefs(get());
  },

  setMixPocket: (mixPocket) => {
    ambientSoundscapeEngine.setMixPocket(mixPocket);
    set({ mixPocket });
    schedulePersistAmbientPrefs(get());
  },

  setChannelVolume: (id, vol) => {
    const clamped = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0;
    ambientSoundscapeEngine.setChannelVolume(id, clamped);
    set((s) => ({
      activePresetId: null,
      layers: {
        ...s.layers,
        [id]: { ...s.layers[id], volume: clamped, muted: clamped === 0 ? s.layers[id].muted : false },
      },
    }));
    schedulePersistAmbientPrefs(get());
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
    schedulePersistAmbientPrefs(get());
  },

  toggleChannelSolo: (id) => {
    const nextSolo = !get().layers[id].solo;
    ambientSoundscapeEngine.setChannelSolo(id, nextSolo);
    set((s) => ({
      layers: {
        ...s.layers,
        [id]: { ...s.layers[id], solo: nextSolo },
      },
    }));
  },

  applyPreset: (presetId) => {
    const preset: AmbientPresetDef | undefined =
      AMBIENT_PRESETS.find((p) => p.id === presetId) ??
      get().customPresets.find((p) => p.id === presetId);
    if (!preset) return;

    const nextLayers = createLayersFromVolumes(preset.volumes);
    const mutes: Partial<Record<AmbientChannelId, boolean>> = {};
    const solos: Partial<Record<AmbientChannelId, boolean>> = {};
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      mutes[id] = false;
      solos[id] = false;
    }

    ambientSoundscapeEngine.setMasterVolume(preset.masterVolume);
    ambientSoundscapeEngine.setActivity(preset.activity);
    ambientSoundscapeEngine.setSpace(preset.space);
    if (typeof preset.mixPocket === 'boolean') {
      ambientSoundscapeEngine.setMixPocket(preset.mixPocket);
    }
    if (typeof preset.loudnessBoost === 'boolean') {
      ambientSoundscapeEngine.setLoudnessBoost(preset.loudnessBoost);
    }
    ambientSoundscapeEngine.applyVolumes(preset.volumes, mutes, solos);

    set((s) => ({
      activePresetId: preset.id,
      masterVolume: preset.masterVolume,
      activity: preset.activity,
      space: preset.space,
      mixPocket: typeof preset.mixPocket === 'boolean' ? preset.mixPocket : s.mixPocket,
      loudnessBoost: typeof preset.loudnessBoost === 'boolean' ? preset.loudnessBoost : s.loudnessBoost,
      layers: nextLayers,
    }));
    schedulePersistAmbientPrefs(get());

    if (!get().enabled) {
      get().setEnabled(true);
    }
  },

  saveCustomPreset: (name) => {
    const s = get();
    const volumes = createZeroAmbientVolumes();
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      volumes[id] = s.layers[id]?.muted ? 0 : (s.layers[id]?.volume ?? 0);
    }
    const created = sanitizeCustomAmbientPreset(
      {
        name,
        masterVolume: s.masterVolume,
        activity: s.activity,
        space: s.space,
        mixPocket: s.mixPocket,
        loudnessBoost: s.loudnessBoost,
        volumes,
      },
      s.customPresets.length
    );
    if (!created) return null;

    set((cur) => ({
      customPresets: [...cur.customPresets, created],
      activePresetId: created.id,
    }));
    schedulePersistAmbientPrefs(get());
    return created;
  },

  deleteCustomPreset: (presetId) => {
    set((s) => ({
      customPresets: s.customPresets.filter((p) => p.id !== presetId),
      activePresetId: s.activePresetId === presetId ? null : s.activePresetId,
    }));
    schedulePersistAmbientPrefs(get());
  },

  triggerThunderCrack: () => {
    const s = get();
    if ((s.layers['distant-thunder']?.volume ?? 0) < 0.25) {
      get().setChannelVolume('distant-thunder', 0.65);
    }
    if (!s.enabled) {
      get().setEnabled(true);
    }
    ambientSoundscapeEngine.triggerThunderCrack();
  },

  setAutoPauseWithMusic: (autoPauseWithMusic) => {
    set({ autoPauseWithMusic });
    if (!autoPauseWithMusic && get().enabled && get().pausedByMusic) {
      ambientSoundscapeEngine.start();
      set({ pausedByMusic: false });
    }
    schedulePersistAmbientPrefs(get());
  },

  setPlayWhilePaused: (playWhilePaused) => {
    get().setAutoPauseWithMusic(!playWhilePaused);
  },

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
