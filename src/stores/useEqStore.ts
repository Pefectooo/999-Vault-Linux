import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { makeId } from '../utils/format';
import { audioEngine, EQ_PRESETS } from '../audio/AudioEngine';
import type { AudioDeviceProfile, EqCustomPreset, EqualizerConfig, TransitionStyle } from '../types';
import { findMatchingDeviceProfile } from '../utils/deviceProfiles';

interface EqState extends EqualizerConfig {
  customPresets: EqCustomPreset[];
  deviceProfiles: AudioDeviceProfile[];
  activeDeviceProfileLabel: string | null;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  setConfig: (patch: Partial<EqualizerConfig>) => void;
  setBand: (index: number, db: number) => void;
  applyPreset: (presetId: string) => void;
  saveCustomPreset: (name: string) => EqCustomPreset;
  deleteCustomPreset: (id: string) => void;
  saveDeviceProfile: (deviceId: string, deviceLabel: string, outputVolume?: number) => AudioDeviceProfile;
  deleteDeviceProfile: (deviceId: string) => void;
  applyProfileForDevice: (deviceId: string, deviceLabel?: string) => AudioDeviceProfile | null;
  resetFlat: () => void;
}

export const DEFAULT_EQ_CONFIG: EqualizerConfig = {
  enabled: true,
  presetId: 'flat',
  preampDb: 0,
  bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bassBoostDb: 0,
  stereoPan: 0,
  concertHallReverb: 0,
  replayGainEnabled: true,
  limiterEnabled: true,
  transitionStyle: 'crossfade',
  transitionLengthSec: 0,
};

function syncEngine(s: EqualizerConfig): void {
  audioEngine.setEqConfig(s);
  audioEngine.setTransitionConfig(s.transitionStyle, s.transitionLengthSec);
}

export const useEqStore = create<EqState>((set, get) => ({
  ...DEFAULT_EQ_CONFIG,
  customPresets: [],
  deviceProfiles: [],
  activeDeviceProfileLabel: null,
  hydrated: false,

  // Defensive hydration: merge persisted fields over `DEFAULT_EQ_CONFIG` and
  // verify `bandsDb.length === 10` strictly. An older schema or half-edited
  // settings JSON with 5 or 12 EQ bands will leave the AudioEngine biquad
  // array out of sync and crash the EQ modal on render.
  hydrate: async () => {
    const saved = await vaultApi.storage.read<{
      eq?: Partial<EqualizerConfig> & {
        customPresets?: EqCustomPreset[];
        deviceProfiles?: AudioDeviceProfile[];
      };
      audio?: { eqConfig?: Partial<EqualizerConfig>; crossfadeSeconds?: number };
    }>('settings', {});

    const src = saved.eq ?? saved.audio?.eqConfig;
    const next: EqualizerConfig = {
      ...DEFAULT_EQ_CONFIG,
      ...(src ?? {}),
      bandsDb: Array.isArray(src?.bandsDb) && src.bandsDb.length === 10
        ? [...src.bandsDb]
        : [...DEFAULT_EQ_CONFIG.bandsDb],
      transitionLengthSec:
        typeof saved.eq?.transitionLengthSec === 'number'
          ? saved.eq.transitionLengthSec
          : typeof saved.audio?.crossfadeSeconds === 'number'
            ? saved.audio.crossfadeSeconds
            : 0,
      stereoPan: typeof src?.stereoPan === 'number' ? src.stereoPan : 0,
      concertHallReverb: typeof src?.concertHallReverb === 'number' ? src.concertHallReverb : 0,
      replayGainEnabled: typeof src?.replayGainEnabled === 'boolean' ? src.replayGainEnabled : true,
      transitionStyle: (src?.transitionStyle as TransitionStyle) ?? 'crossfade',
    };

    const customPresets = Array.isArray(saved.eq?.customPresets) ? saved.eq.customPresets : [];
    const deviceProfiles = Array.isArray(saved.eq?.deviceProfiles) ? saved.eq.deviceProfiles : [];
    syncEngine(next);
    set({ ...next, customPresets, deviceProfiles, hydrated: true });
  },

  persist: async () => {
    const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
    const s = get();
    await vaultApi.storage.write('settings', {
      ...prev,
      eq: {
        enabled: s.enabled,
        presetId: s.presetId,
        preampDb: s.preampDb,
        bandsDb: s.bandsDb,
        bassBoostDb: s.bassBoostDb,
        stereoPan: s.stereoPan,
        concertHallReverb: s.concertHallReverb,
        replayGainEnabled: s.replayGainEnabled,
        limiterEnabled: s.limiterEnabled,
        transitionStyle: s.transitionStyle,
        transitionLengthSec: s.transitionLengthSec,
        customPresets: s.customPresets,
        deviceProfiles: s.deviceProfiles,
      },
    });
  },

  setConfig: (patch) => {
    set((s) => {
      const next: EqualizerConfig = {
        enabled: patch.enabled ?? s.enabled,
        presetId: patch.presetId ?? s.presetId,
        preampDb: patch.preampDb ?? s.preampDb,
        bandsDb: patch.bandsDb ? [...patch.bandsDb] : [...s.bandsDb],
        bassBoostDb: patch.bassBoostDb ?? s.bassBoostDb,
        stereoPan: patch.stereoPan ?? s.stereoPan,
        concertHallReverb: patch.concertHallReverb ?? s.concertHallReverb,
        replayGainEnabled: patch.replayGainEnabled ?? s.replayGainEnabled,
        limiterEnabled: patch.limiterEnabled ?? s.limiterEnabled,
        transitionStyle: patch.transitionStyle ?? s.transitionStyle,
        transitionLengthSec: patch.transitionLengthSec ?? s.transitionLengthSec,
      };
      syncEngine(next);
      return next;
    });
    void get().persist();
  },

  setBand: (index, db) => {
    const bandsDb = [...get().bandsDb];
    bandsDb[index] = Math.max(-12, Math.min(12, db));
    get().setConfig({ bandsDb, presetId: 'custom', enabled: true });
  },

  applyPreset: (presetId) => {
    const builtIn = EQ_PRESETS.find((p) => p.id === presetId);
    if (builtIn) {
      get().setConfig({
        presetId: builtIn.id,
        bandsDb: [...builtIn.bands],
        preampDb: builtIn.preamp ?? 0,
        bassBoostDb: builtIn.bassBoost ?? 0,
        enabled: true,
      });
      return;
    }
    const custom = get().customPresets.find((p) => p.id === presetId);
    if (custom) {
      get().setConfig({
        presetId: custom.id,
        bandsDb: [...custom.bands],
        preampDb: custom.preamp,
        concertHallReverb: custom.concertHallReverb,
        enabled: true,
      });
    }
  },

  saveCustomPreset: (name) => {
    const s = get();
    const preset: EqCustomPreset = {
      id: makeId('eqp'),
      name: name.trim() || `Custom ${s.customPresets.length + 1}`,
      bands: [...s.bandsDb],
      preamp: s.preampDb,
      concertHallReverb: s.concertHallReverb,
    };
    set((prev) => ({
      customPresets: [...prev.customPresets, preset],
      presetId: preset.id,
    }));
    void get().persist();
    return preset;
  },

  deleteCustomPreset: (id) => {
    set((prev) => ({
      customPresets: prev.customPresets.filter((p) => p.id !== id),
      presetId: prev.presetId === id ? 'flat' : prev.presetId,
    }));
    void get().persist();
  },

  saveDeviceProfile: (deviceId, deviceLabel, outputVolume) => {
    const s = get();
    const cleanId = deviceId || 'default';
    const cleanLabel = deviceLabel.trim() || (cleanId === 'default' ? 'Default Output' : cleanId);
    const profile: AudioDeviceProfile = {
      deviceId: cleanId,
      deviceLabel: cleanLabel,
      presetId: s.presetId,
      bandsDb: [...s.bandsDb],
      preampDb: s.preampDb,
      bassBoostDb: s.bassBoostDb,
      replayGainEnabled: s.replayGainEnabled,
      limiterEnabled: s.limiterEnabled,
      outputVolume: typeof outputVolume === 'number' ? Math.max(0, Math.min(1, outputVolume)) : undefined,
      updatedAt: Date.now(),
    };
    set((prev) => ({
      deviceProfiles: [
        profile,
        ...prev.deviceProfiles.filter(
          (p) => p.deviceId !== cleanId && p.deviceLabel.toLowerCase() !== cleanLabel.toLowerCase()
        ),
      ],
      activeDeviceProfileLabel: cleanLabel,
    }));
    void get().persist();
    return profile;
  },

  deleteDeviceProfile: (deviceId) => {
    set((prev) => {
      const removed = prev.deviceProfiles.find((p) => p.deviceId === deviceId);
      return {
        deviceProfiles: prev.deviceProfiles.filter((p) => p.deviceId !== deviceId),
        activeDeviceProfileLabel:
          removed && prev.activeDeviceProfileLabel === removed.deviceLabel
            ? null
            : prev.activeDeviceProfileLabel,
      };
    });
    void get().persist();
  },

  applyProfileForDevice: (deviceId, deviceLabel) => {
    const match = findMatchingDeviceProfile(get().deviceProfiles, deviceId, deviceLabel);
    if (!match) {
      set({ activeDeviceProfileLabel: null });
      return null;
    }
    const cur = get();
    const next: EqualizerConfig = {
      ...DEFAULT_EQ_CONFIG,
      enabled: cur.enabled,
      stereoPan: cur.stereoPan,
      concertHallReverb: cur.concertHallReverb,
      transitionStyle: cur.transitionStyle,
      transitionLengthSec: cur.transitionLengthSec,
      presetId: match.presetId,
      preampDb: match.preampDb,
      bassBoostDb: match.bassBoostDb,
      replayGainEnabled: match.replayGainEnabled,
      limiterEnabled: match.limiterEnabled,
      bandsDb:
        Array.isArray(match.bandsDb) && match.bandsDb.length === 10
          ? [...match.bandsDb]
          : [...DEFAULT_EQ_CONFIG.bandsDb],
    };
    syncEngine(next);
    set({ ...next, activeDeviceProfileLabel: match.deviceLabel });
    void get().persist();
    return match;
  },

  resetFlat: () => {
    get().applyPreset('flat');
    get().setConfig({ stereoPan: 0, concertHallReverb: 0, bassBoostDb: 0 });
  },
}));
