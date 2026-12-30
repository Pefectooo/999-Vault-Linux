import type {
  AmbientChannelId,
  AmbientCustomPreset,
  AmbientPersistedState,
} from '../types';

export interface AmbientChannelMeta {
  id: AmbientChannelId;
  label: string;
  shortLabel: string;
  subtitle: string;
  accent: string;
  /** Stereo base pan (-1..+1), scaled smoothly by the Space / Stereo Width macro */
  defaultPan: number;
  /** Filter-insertion-loss calibration gain targeting -15..-12 dBFS RMS at 100% channel fader */
  calibrationGain: number;
  /** Short label for the procedural event layer shown in mixer tooltips */
  eventLabel: string;
  /** Supports a manual audition trigger button (e.g. Distant Thunder "Crack") */
  supportsManualTrigger?: boolean;
}

export interface AmbientPresetDef {
  id: string;
  name: string;
  description: string;
  /** Compact 2–3 word tag summary for popover/quick-deck cards */
  tags: string;
  accent: string;
  masterVolume: number;
  activity: number;
  space: number;
  mixPocket?: boolean;
  loudnessBoost?: boolean;
  volumes: Record<AmbientChannelId, number>;
  isCustom?: boolean;
}

export const ALL_AMBIENT_CHANNEL_IDS: AmbientChannelId[] = [
  'midnight-rain',
  'vinyl-crackle',
  'highway-cabin',
  'tape-hiss',
  'fireplace',
  'city-hum',
  'distant-thunder',
  'night-waves',
  'wind-trees',
  'cassette-flutter',
];

export const AMBIENT_CHANNEL_META: AmbientChannelMeta[] = [
  {
    id: 'midnight-rain',
    label: 'Midnight Rain',
    shortLabel: 'Rain',
    subtitle: 'Layered sheet rain, gust swells & windshield drops',
    accent: '#38bdf8',
    defaultPan: -0.18,
    calibrationGain: 1.45,
    eventLabel: 'Windshield raindrops',
  },
  {
    id: 'vinyl-crackle',
    label: 'Vinyl Crackle',
    shortLabel: 'Vinyl',
    subtitle: 'Warm wax groove floor & organic stereo pops',
    accent: '#f59e0b',
    defaultPan: 0.14,
    calibrationGain: 1.65,
    eventLabel: 'Warm dust pops & ticks',
  },
  {
    id: 'highway-cabin',
    label: '3 AM Highway Cabin',
    shortLabel: 'Highway',
    subtitle: 'Deep asphalt hum & Doppler passing cars',
    accent: '#a78bfa',
    defaultPan: 0.0,
    calibrationGain: 1.55,
    eventLabel: 'Doppler passing cars',
  },
  {
    id: 'tape-hiss',
    label: 'Studio Booth Air',
    shortLabel: 'Booth Air',
    subtitle: 'Warm analog room tone & late-night HVAC breath',
    accent: '#34d399',
    defaultPan: -0.1,
    calibrationGain: 1.5,
    eventLabel: 'Stereo room drift',
  },
  {
    id: 'fireplace',
    label: 'Late Night Fireplace',
    shortLabel: 'Fireplace',
    subtitle: 'Deep hearth roar, flickering flame & woody snaps',
    accent: '#fb923c',
    defaultPan: 0.22,
    calibrationGain: 1.48,
    eventLabel: 'Ember snaps & crackles',
  },
  {
    id: 'city-hum',
    label: 'City Night Drift',
    shortLabel: 'City Drift',
    subtitle: 'Nocturnal skyline bed, far shimmer & subway low',
    accent: '#f472b6',
    defaultPan: -0.24,
    calibrationGain: 1.42,
    eventLabel: 'Distant skyline motion',
  },
  {
    id: 'distant-thunder',
    label: 'Distant Thunder',
    shortLabel: 'Thunder',
    subtitle: 'Rolling low storm rumbles & crackling stereo echoes',
    accent: '#818cf8',
    defaultPan: 0.28,
    calibrationGain: 1.6,
    eventLabel: 'Rolling storm rumbles',
    supportsManualTrigger: true,
  },
  {
    id: 'night-waves',
    label: 'Night Waves / Lake',
    shortLabel: 'Waves',
    subtitle: 'Slow 6–11 s shoreline swells & stereo foam wash',
    accent: '#22d3ee',
    defaultPan: -0.26,
    calibrationGain: 1.45,
    eventLabel: 'Shoreline wave crests',
  },
  {
    id: 'wind-trees',
    label: 'Wind & Trees',
    shortLabel: 'Wind',
    subtitle: 'Drifting stereo gusts & dry nocturnal leaf rustle',
    accent: '#4ade80',
    defaultPan: 0.25,
    calibrationGain: 1.5,
    eventLabel: 'Stereo wind gusts',
  },
  {
    id: 'cassette-flutter',
    label: 'Analog Cassette',
    shortLabel: 'Cassette',
    subtitle: 'Warm deck motor hum & pitch-drifting tape flutter',
    accent: '#fbbf24',
    defaultPan: -0.15,
    calibrationGain: 1.45,
    eventLabel: 'Tape flutter swells',
  },
];

export function createZeroAmbientVolumes(): Record<AmbientChannelId, number> {
  return {
    'midnight-rain': 0,
    'vinyl-crackle': 0,
    'highway-cabin': 0,
    'tape-hiss': 0,
    fireplace: 0,
    'city-hum': 0,
    'distant-thunder': 0,
    'night-waves': 0,
    'wind-trees': 0,
    'cassette-flutter': 0,
  };
}

function makeVolumes(partial: Partial<Record<AmbientChannelId, number>>): Record<AmbientChannelId, number> {
  return {
    ...createZeroAmbientVolumes(),
    ...partial,
  };
}

export const AMBIENT_PRESETS: AmbientPresetDef[] = [
  // Preserved & re-voiced original 5 preset IDs
  {
    id: 'rain-drive',
    name: '3 AM Rain Drive',
    description: 'Windshield rain, Doppler passing cars, subtle distant thunder & cabin warmth.',
    tags: 'Rain · Cars · Thunder',
    accent: '#38bdf8',
    masterVolume: 0.6,
    activity: 0.68,
    space: 0.7,
    volumes: makeVolumes({
      'midnight-rain': 0.78,
      'highway-cabin': 0.58,
      'distant-thunder': 0.36,
      'city-hum': 0.24,
      'vinyl-crackle': 0.14,
    }),
  },
  {
    id: 'vinyl-booth',
    name: 'Vinyl Studio Booth',
    description: 'Active warm vinyl pops, booth room tone & subtle cassette tape warmth.',
    tags: 'Vinyl · Booth · Tape',
    accent: '#f59e0b',
    masterVolume: 0.58,
    activity: 0.62,
    space: 0.52,
    volumes: makeVolumes({
      'vinyl-crackle': 0.76,
      'tape-hiss': 0.48,
      'cassette-flutter': 0.34,
      'city-hum': 0.16,
    }),
  },
  {
    id: 'late-fireplace',
    name: 'Late Night Fireplace',
    description: 'Deep hearth roar, vivid ember snaps, soft window rain & subtle warm vinyl.',
    tags: 'Hearth · Embers · Rain',
    accent: '#fb923c',
    masterVolume: 0.62,
    activity: 0.7,
    space: 0.64,
    volumes: makeVolumes({
      fireplace: 0.82,
      'midnight-rain': 0.42,
      'vinyl-crackle': 0.26,
      'wind-trees': 0.18,
    }),
  },
  {
    id: 'highway-freestyle',
    name: 'Highway Freestyle',
    description: 'Road rumble, stereo passing traffic, drifting night wind & faint drizzle.',
    tags: 'Highway · Wind · City',
    accent: '#a78bfa',
    masterVolume: 0.6,
    activity: 0.72,
    space: 0.68,
    volumes: makeVolumes({
      'highway-cabin': 0.76,
      'city-hum': 0.52,
      'wind-trees': 0.42,
      'midnight-rain': 0.26,
      'tape-hiss': 0.16,
    }),
  },
  {
    id: 'deep-focus-rain',
    name: 'Deep Focus Rain',
    description: 'Clean immersive rainfall with warm booth room air & subtle stereo depth.',
    tags: 'Rain · Booth · Calm',
    accent: '#34d399',
    masterVolume: 0.56,
    activity: 0.48,
    space: 0.6,
    volumes: makeVolumes({
      'midnight-rain': 0.84,
      'tape-hiss': 0.34,
      'wind-trees': 0.22,
    }),
  },
  // 5 new evocative Wave 2 presets (10 curated presets total)
  {
    id: 'thunderstorm-penthouse',
    name: 'Thunderstorm Penthouse',
    description: 'Heavy high-rise window downpour, rolling storm thunder & cozy interior air.',
    tags: 'Storm · Thunder · Rain',
    accent: '#818cf8',
    masterVolume: 0.64,
    activity: 0.78,
    space: 0.82,
    volumes: makeVolumes({
      'midnight-rain': 0.88,
      'distant-thunder': 0.82,
      'wind-trees': 0.36,
      'tape-hiss': 0.24,
    }),
  },
  {
    id: 'abandoned-tape-session',
    name: 'Abandoned Tape Session',
    description: 'Rich vinyl crackle, analog cassette flutter, booth air & far storm outside.',
    tags: 'Vinyl · Cassette · Storm',
    accent: '#fbbf24',
    masterVolume: 0.6,
    activity: 0.64,
    space: 0.66,
    volumes: makeVolumes({
      'vinyl-crackle': 0.72,
      'cassette-flutter': 0.68,
      'tape-hiss': 0.44,
      'distant-thunder': 0.32,
      'midnight-rain': 0.28,
    }),
  },
  {
    id: 'midnight-lake-walk',
    name: 'Midnight Lake Walk',
    description: 'Rolling shoreline waves, drifting tree wind & distant muffled skyline rumble.',
    tags: 'Waves · Wind · Horizon',
    accent: '#22d3ee',
    masterVolume: 0.6,
    activity: 0.58,
    space: 0.84,
    volumes: makeVolumes({
      'night-waves': 0.86,
      'wind-trees': 0.54,
      'city-hum': 0.26,
      'distant-thunder': 0.18,
    }),
  },
  {
    id: 'empty-suburb-4am',
    name: 'Empty Suburb 4 AM',
    description: 'Gusting wind through trees, light drizzle, rare passing cars & distant thunder.',
    tags: 'Wind · Drizzle · Quiet',
    accent: '#4ade80',
    masterVolume: 0.58,
    activity: 0.54,
    space: 0.76,
    volumes: makeVolumes({
      'wind-trees': 0.72,
      'midnight-rain': 0.42,
      'highway-cabin': 0.24,
      'distant-thunder': 0.3,
      'city-hum': 0.22,
    }),
  },
  {
    id: 'analog-cassette-rain',
    name: 'Analog Cassette Rain',
    description: 'Warm wax crackle, steady rain, cozy cassette tape air & soft hearth bed.',
    tags: 'Cassette · Rain · Fire',
    accent: '#f472b6',
    masterVolume: 0.62,
    activity: 0.64,
    space: 0.62,
    volumes: makeVolumes({
      'midnight-rain': 0.68,
      'cassette-flutter': 0.6,
      'vinyl-crackle': 0.48,
      fireplace: 0.44,
      'tape-hiss': 0.24,
    }),
  },
];

export const MAX_CUSTOM_AMBIENT_PRESETS = 24;
export const AMBIENT_BUS_LIMITER_THRESHOLD_DB = -2.0;
export const AMBIENT_BUS_MAX_PEAK_DB = -1.0;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/**
 * Legacy pre-Wave-2 gain formula (kept strictly for quantitative dB comparison tests):
 * Raw pink buffer scaled *0.055 (~-25 dBFS), multiplied by 0.55 channel cap * channelVol * linear masterVol.
 */
export function computeLegacyAmbientEffectiveGain(masterVol: number, channelVol: number): number {
  const m = clamp01(masterVol);
  const c = clamp01(channelVol);
  // Pre-Wave-2 pink buffer nominal RMS ~0.055 * filter loss ~0.63 * hardcoded 0.55 channel scalar
  return m * c * 0.55 * 0.055 * 0.63;
}

/**
 * Wave 2 perceptual Master Bed Level taper:
 * At 50–60% Master, provides clearly audible, lush atmosphere right underneath mastered music
 * instead of disappearing into -40 dBFS silence. Optional +6 dB Loudness Boost drives safely
 * into the bus soft-limiter (-2.0 dB threshold / <= -1.0 dBFS peak ceiling).
 */
export function computeAmbientMasterGain(masterVol: number, loudnessBoost = false): number {
  const m = clamp01(masterVol);
  if (m <= 0.0005) return 0;
  const curved = Math.pow(m, 1.35) * 1.18;
  return loudnessBoost ? curved * 1.995 : curved;
}

/**
 * Wave 2 calibrated per-channel gain compensating filter insertion loss so every channel
 * reaches a consistent nominal RMS target (-15..-12 dBFS at 100% channel fader).
 */
export function computeAmbientChannelGain(channelVol: number, calibrationGain = 1.45): number {
  const c = clamp01(channelVol);
  if (c <= 0.0005) return 0;
  const cal = Number.isFinite(calibrationGain) && calibrationGain > 0 ? Math.min(2.5, calibrationGain) : 1.45;
  return Math.pow(c, 1.18) * cal;
}

/**
 * Estimates Wave 2 linear RMS for a single calibrated channel (nominal normalized bed RMS ~0.18 -> -14.9 dBFS)
 * at given master & channel faders, bounded by the ambient bus soft ceiling (<= -1.0 dBFS = 0.891 linear).
 */
export function computeAmbientEffectiveRms(
  masterVol: number,
  channelVol: number,
  calibrationGain = 1.45,
  loudnessBoost = false
): number {
  const calibratedBedRms = 0.16; // -15.9 dBFS nominal bed post-filter before calibrationGain
  const raw =
    calibratedBedRms *
    computeAmbientChannelGain(channelVol, calibrationGain) *
    computeAmbientMasterGain(masterVol, loudnessBoost);
  const ceilingLin = Math.pow(10, AMBIENT_BUS_MAX_PEAK_DB / 20);
  // Soft-knee bus limiter approximation
  if (raw <= 0.65) return raw;
  const excess = raw - 0.65;
  return Math.min(ceilingLin, 0.65 + (ceilingLin - 0.65) * Math.tanh(excess / (ceilingLin - 0.65)));
}

/**
 * Evaluates worst-case simultaneous 10-channel stack through the ambient bus limiter ceiling.
 * Guarantees finite, strictly bounded output <= -1.0 dBFS even at 10x100% + Master 100% + Boost.
 */
export function computeAmbientStackOutputPeakLinear(
  volumes: Record<AmbientChannelId, number>,
  masterVol: number,
  loudnessBoost: boolean
): number {
  let sumSq = 0;
  for (const meta of AMBIENT_CHANNEL_META) {
    const chVol = clamp01(volumes[meta.id] ?? 0);
    if (chVol <= 0.001) continue;
    const chRms = 0.16 * computeAmbientChannelGain(chVol, meta.calibrationGain);
    sumSq += chRms * chRms;
  }
  const combinedPeakApprox = Math.sqrt(sumSq) * 1.9 * computeAmbientMasterGain(masterVol, loudnessBoost);
  const ceilingLin = Math.pow(10, AMBIENT_BUS_MAX_PEAK_DB / 20); // 0.89125 (-1.0 dBFS)
  const thresholdLin = Math.pow(10, AMBIENT_BUS_LIMITER_THRESHOLD_DB / 20); // 0.7943 (-2.0 dBFS)
  if (!Number.isFinite(combinedPeakApprox) || combinedPeakApprox <= 0) return 0;
  if (combinedPeakApprox <= thresholdLin) return combinedPeakApprox;
  const span = ceilingLin - thresholdLin;
  const over = combinedPeakApprox - thresholdLin;
  return Math.min(ceilingLin, thresholdLin + span * Math.tanh(over / Math.max(0.01, span)));
}

/**
 * Computes stochastic next-event delay (ms) scaled strictly monotonically by Activity (0..1).
 * Higher Activity -> shorter delay -> higher micro-event density.
 * At Activity <= 0.02, slows to a rare ambient trickle (never 0ms spin loop).
 */
export function computeAmbientEventIntervalMs(
  baseMinMs: number,
  baseMaxMs: number,
  activity: number,
  rand01 = 0.5
): number {
  const act = clamp01(activity);
  const r = clamp01(rand01);
  const lo = Math.max(80, Number.isFinite(baseMinMs) ? baseMinMs : 400);
  const hi = Math.max(lo, Number.isFinite(baseMaxMs) ? baseMaxMs : lo * 2);
  // Monotonic cadence multiplier: act=0 -> 4.2x slower, act=0.5 -> 1.25x, act=1.0 -> 0.42x faster
  const speedScale = 4.2 * Math.pow(0.1, act);
  const base = lo + (hi - lo) * r;
  return Math.max(65, Math.round(base * speedScale));
}

export function derivePresetTagsFromVolumes(volumes: Record<AmbientChannelId, number>): string {
  const top = AMBIENT_CHANNEL_META.map((m) => ({ short: m.shortLabel, vol: clamp01(volumes[m.id] ?? 0) }))
    .filter((x) => x.vol >= 0.12)
    .sort((a, b) => b.vol - a.vol)
    .slice(0, 3)
    .map((x) => x.short);
  return top.length > 0 ? top.join(' · ') : 'Custom Mix';
}

export function sanitizeCustomAmbientPreset(
  raw: Omit<Partial<AmbientCustomPreset>, 'volumes'> & {
    name?: string;
    volumes?: Partial<Record<AmbientChannelId, number>>;
  },
  existingCount = 0
): AmbientCustomPreset | null {
  if (existingCount >= MAX_CUSTOM_AMBIENT_PRESETS) return null;
  const trimmedName = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  if (!trimmedName) return null;

  const volumes = createZeroAmbientVolumes();
  let hasAnyAudio = false;
  if (raw.volumes && typeof raw.volumes === 'object') {
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      const val = (raw.volumes as Record<string, unknown>)[id];
      const clean = typeof val === 'number' && Number.isFinite(val) ? clamp01(val) : 0;
      volumes[id] = Math.round(clean * 100) / 100;
      if (volumes[id] > 0.01) hasAnyAudio = true;
    }
  }
  if (!hasAnyAudio) return null;

  const id =
    typeof raw.id === 'string' && raw.id.startsWith('custom-') && raw.id.length <= 64
      ? raw.id
      : `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const masterVolume =
    typeof raw.masterVolume === 'number' && Number.isFinite(raw.masterVolume)
      ? clamp01(raw.masterVolume)
      : 0.6;
  const activity =
    typeof raw.activity === 'number' && Number.isFinite(raw.activity) ? clamp01(raw.activity) : 0.65;
  const space =
    typeof raw.space === 'number' && Number.isFinite(raw.space) ? clamp01(raw.space) : 0.65;
  const tags = derivePresetTagsFromVolumes(volumes);

  return {
    id,
    name: trimmedName,
    description:
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim().slice(0, 120)
        : `Custom mix (${tags}).`,
    tags,
    accent: typeof raw.accent === 'string' && /^#[0-9a-f]{3,8}$/i.test(raw.accent) ? raw.accent : '#f59e0b',
    masterVolume,
    activity,
    space,
    mixPocket: Boolean(raw.mixPocket),
    loudnessBoost: Boolean(raw.loudnessBoost),
    volumes,
    isCustom: true,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
  };
}

/**
 * Migrates older 6-channel or partial saved Ambient Lab preferences safely into full 10-channel state.
 */
export function migrateAmbientPersistedState(raw: unknown): AmbientPersistedState {
  const defaultPreset = AMBIENT_PRESETS[0]!;
  const fallback: AmbientPersistedState = {
    masterVolume: defaultPreset.masterVolume,
    loudnessBoost: false,
    activity: defaultPreset.activity,
    space: defaultPreset.space,
    mixPocket: false,
    autoPauseWithMusic: false,
    activePresetId: defaultPreset.id,
    volumes: { ...defaultPreset.volumes },
    muted: {},
    customPresets: [],
  };

  if (!raw || typeof raw !== 'object') return fallback;
  const rec = raw as Record<string, unknown>;

  const volumes: Partial<Record<AmbientChannelId, number>> = { ...createZeroAmbientVolumes() };
  let hasSavedVolumes = false;
  if (rec.volumes && typeof rec.volumes === 'object') {
    const vObj = rec.volumes as Record<string, unknown>;
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      const val = vObj[id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        volumes[id] = clamp01(val);
        hasSavedVolumes = true;
      }
    }
  }
  if (!hasSavedVolumes) {
    Object.assign(volumes, defaultPreset.volumes);
  }

  const muted: Partial<Record<AmbientChannelId, boolean>> = {};
  if (rec.muted && typeof rec.muted === 'object') {
    const mObj = rec.muted as Record<string, unknown>;
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      if (typeof mObj[id] === 'boolean') {
        muted[id] = mObj[id] as boolean;
      }
    }
  }

  const customPresets: AmbientCustomPreset[] = [];
  if (Array.isArray(rec.customPresets)) {
    for (const item of rec.customPresets) {
      if (customPresets.length >= MAX_CUSTOM_AMBIENT_PRESETS) break;
      if (item && typeof item === 'object') {
        const clean = sanitizeCustomAmbientPreset(item as Partial<AmbientCustomPreset>, customPresets.length);
        if (clean) customPresets.push(clean);
      }
    }
  }

  const activePresetId =
    typeof rec.activePresetId === 'string' &&
    (AMBIENT_PRESETS.some((p) => p.id === rec.activePresetId) ||
      customPresets.some((p) => p.id === rec.activePresetId))
      ? rec.activePresetId
      : rec.activePresetId === null
        ? null
        : defaultPreset.id;

  return {
    masterVolume:
      typeof rec.masterVolume === 'number' && Number.isFinite(rec.masterVolume)
        ? clamp01(rec.masterVolume)
        : defaultPreset.masterVolume,
    loudnessBoost: Boolean(rec.loudnessBoost),
    activity:
      typeof rec.activity === 'number' && Number.isFinite(rec.activity)
        ? clamp01(rec.activity)
        : defaultPreset.activity,
    space:
      typeof rec.space === 'number' && Number.isFinite(rec.space)
        ? clamp01(rec.space)
        : defaultPreset.space,
    mixPocket: Boolean(rec.mixPocket),
    autoPauseWithMusic: Boolean(rec.autoPauseWithMusic),
    activePresetId,
    volumes,
    muted,
    customPresets,
  };
}
