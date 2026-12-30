import type { VocalCleanerFineTune, VocalCleanerLevel } from '../types';

export const DEFAULT_VOCAL_CLEANER_FINE_TUNE: VocalCleanerFineTune = {
  tightness: 0,
  deEss: 0,
  warmthAir: 0,
  bodyPresence: 0,
};

export function clampFineTuneValue(v: number | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return Math.max(-1, Math.min(1, v));
}

export function sanitizeVocalCleanerFineTune(
  fineTune?: Partial<VocalCleanerFineTune> | null
): VocalCleanerFineTune {
  if (!fineTune) return { ...DEFAULT_VOCAL_CLEANER_FINE_TUNE };
  return {
    tightness: clampFineTuneValue(fineTune.tightness),
    deEss: clampFineTuneValue(fineTune.deEss),
    warmthAir: clampFineTuneValue(fineTune.warmthAir),
    bodyPresence: clampFineTuneValue(fineTune.bodyPresence),
  };
}

export function isDefaultFineTune(fineTune?: Partial<VocalCleanerFineTune> | null): boolean {
  if (!fineTune) return true;
  const s = sanitizeVocalCleanerFineTune(fineTune);
  return (
    Math.abs(s.tightness) < 0.005 &&
    Math.abs(s.deEss) < 0.005 &&
    Math.abs(s.warmthAir) < 0.005 &&
    Math.abs(s.bodyPresence) < 0.005
  );
}

export interface VocalCleanerParamsOptions {
  fineTune?: Partial<VocalCleanerFineTune> | null;
  /** True when AI De-Reverb (`vocals_dry.flac`) is actively playing — backs off expander & top-end lift */
  isDryStem?: boolean;
}

export interface VocalCleanerDspParams {
  // 1. Sub-Rumble HPF (12 dB/oct on Light, 24 dB/oct cascaded on Studio/Ultra)
  hpfHz: number;
  hpfStages: 1 | 2;
  hpfQ: number;

  // 2. De-Mud / AI-Boxiness Carve (peaking bell 240–320 Hz)
  bleedNotchHz: number;
  bleedNotchDb: number;
  bleedNotchQ: number;

  // 3. Smooth Downward Expander with Hysteresis & Hold (never a hard choppy gate)
  /** Open threshold (dBFS) — mirrored as gateThresholdDb for backward compatibility */
  gateThresholdDb: number;
  gateOpenThresholdDb: number;
  gateCloseThresholdDb: number;
  expanderRatio: number;
  gateFloorDb: number;
  gateFloorGain: number;
  gateAttackSec: number;
  gateHoldSec: number;
  gateReleaseSec: number;

  // 4. Split-Band Dynamic De-Esser (5.2–8.5 kHz sidechain detector)
  deEsserHz: number;
  /** Max dynamic reduction in dB (negative) — mirrored as deEsserDb for compatibility */
  deEsserDb: number;
  deEsserMaxReductionDb: number;
  deEsserQ: number;
  deEsserBandLowHz: number;
  deEsserBandHighHz: number;
  deEsserThresholdDb: number;
  deEsserRatio: number;
  deEsserAttackSec: number;
  deEsserReleaseSec: number;

  // 5. Presence & Silky Air Sculpt (post-de-esser sheen)
  presenceHz: number;
  presenceDb: number;
  presenceQ: number;
  airShelfHz: number;
  airShelfDb: number;

  // 6. Musical Opto-Style Leveling Compressor
  levelerThresholdDb: number;
  levelerRatio: number;
  levelerKnee: number;
  levelerAttackSec: number;
  levelerReleaseSec: number;

  // 7. True-Peak-Safe Soft Ceiling Limiter + Loudness-Matched Makeup
  limiterThresholdDb: number;
  limiterRatio: number;
  limiterKnee: number;
  limiterAttackSec: number;
  limiterReleaseSec: number;
  makeupGainDb: number;
  makeupGainLinear: number;

  // Diagnostic metadata
  isDryCompensated: boolean;
}

export function dbToLinear(db: number): number {
  if (!Number.isFinite(db)) return 1;
  return Math.pow(10, db / 20);
}

export function linearToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 1e-6) return -120;
  return 20 * Math.log10(linear);
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes studio-calibrated Clean Vocals DSP parameters across Light, Studio, and Ultra Dry,
 * incorporating optional Fine-Tune offsets and automatic AI De-Reverb (`vocals_dry.flac`) compensation.
 */
export function getVocalCleanerParams(
  level: VocalCleanerLevel,
  options?: VocalCleanerParamsOptions
): VocalCleanerDspParams {
  const ft = sanitizeVocalCleanerFineTune(options?.fineTune);
  const isDry = Boolean(options?.isDryStem);

  let base: {
    hpfHz: number;
    hpfStages: 1 | 2;
    bleedNotchHz: number;
    bleedNotchDb: number;
    bleedNotchQ: number;
    openThresholdDb: number;
    hysteresisDb: number;
    expanderRatio: number;
    floorDb: number;
    gateAttackSec: number;
    gateHoldSec: number;
    gateReleaseSec: number;
    deEsserHz: number;
    deEsserQ: number;
    deEsserMaxReductionDb: number;
    deEsserThresholdDb: number;
    deEsserRatio: number;
    presenceHz: number;
    presenceDb: number;
    presenceQ: number;
    airShelfHz: number;
    airShelfDb: number;
    levelerThresholdDb: number;
    levelerRatio: number;
    levelerAttackSec: number;
    levelerReleaseSec: number;
    makeupGainDb: number;
  };

  if (level === 'light') {
    base = {
      hpfHz: 70,
      hpfStages: 1,
      bleedNotchHz: 260,
      bleedNotchDb: -1.2,
      bleedNotchQ: 1.15,
      openThresholdDb: -42,
      hysteresisDb: 4.5,
      expanderRatio: 1.8,
      floorDb: -8.0,
      gateAttackSec: 0.007,
      gateHoldSec: 0.105,
      gateReleaseSec: 0.24,
      deEsserHz: 6500,
      deEsserQ: 2.0,
      deEsserMaxReductionDb: -3.0,
      deEsserThresholdDb: -26,
      deEsserRatio: 3.0,
      presenceHz: 3350,
      presenceDb: 0.9,
      presenceQ: 0.9,
      airShelfHz: 11000,
      airShelfDb: 1.0,
      levelerThresholdDb: -18,
      levelerRatio: 2.0,
      levelerAttackSec: 0.017,
      levelerReleaseSec: 0.15,
      makeupGainDb: 0.45,
    };
  } else if (level === 'ultra') {
    base = {
      hpfHz: 115,
      hpfStages: 2,
      bleedNotchHz: 300,
      bleedNotchDb: -3.2,
      bleedNotchQ: 1.35,
      openThresholdDb: -32,
      hysteresisDb: 4.5,
      expanderRatio: 3.3,
      floorDb: -24.0,
      gateAttackSec: 0.0045,
      gateHoldSec: 0.068,
      gateReleaseSec: 0.155,
      deEsserHz: 6900,
      deEsserQ: 2.35,
      deEsserMaxReductionDb: -7.5,
      deEsserThresholdDb: -33,
      deEsserRatio: 5.5,
      presenceHz: 3650,
      presenceDb: 1.85,
      presenceQ: 0.95,
      airShelfHz: 11600,
      airShelfDb: 0.5,
      levelerThresholdDb: -22,
      levelerRatio: 3.1,
      levelerAttackSec: 0.012,
      levelerReleaseSec: 0.11,
      makeupGainDb: 1.35,
    };
  } else {
    // 'studio' — warm, clear, natural, unchoked studio vocal polish
    base = {
      hpfHz: 90,
      hpfStages: 2,
      bleedNotchHz: 280,
      bleedNotchDb: -2.2,
      bleedNotchQ: 1.25,
      openThresholdDb: -37,
      hysteresisDb: 4.5,
      expanderRatio: 2.5,
      floorDb: -16.0,
      gateAttackSec: 0.0055,
      gateHoldSec: 0.088,
      gateReleaseSec: 0.195,
      deEsserHz: 6700,
      deEsserQ: 2.15,
      deEsserMaxReductionDb: -5.5,
      deEsserThresholdDb: -30,
      deEsserRatio: 4.2,
      presenceHz: 3500,
      presenceDb: 1.45,
      presenceQ: 0.92,
      airShelfHz: 11200,
      airShelfDb: 1.5,
      levelerThresholdDb: -20,
      levelerRatio: 2.5,
      levelerAttackSec: 0.014,
      levelerReleaseSec: 0.13,
      makeupGainDb: 0.95,
    };
  }

  // Apply Fine-Tune offsets (all clamped safely within musical bounds)
  let hpfHz = base.hpfHz + ft.tightness * 14;
  let bleedNotchDb = base.bleedNotchDb - ft.tightness * 1.1 + ft.bodyPresence * -0.5;
  let openThresholdDb = base.openThresholdDb + ft.tightness * 4.5;
  let floorDb = base.floorDb - ft.tightness * 4.5;
  let expanderRatio = base.expanderRatio + ft.tightness * 0.6;
  let gateHoldSec = base.gateHoldSec - ft.tightness * 0.018;
  let gateReleaseSec = base.gateReleaseSec - ft.tightness * 0.035;

  let deEsserMaxReductionDb = base.deEsserMaxReductionDb - ft.deEss * 2.2;
  let deEsserThresholdDb = base.deEsserThresholdDb - ft.deEss * 4.0;

  let presenceDb = base.presenceDb + ft.bodyPresence * 1.4 + ft.warmthAir * 0.35;
  let airShelfDb = base.airShelfDb + ft.warmthAir * 1.8;

  // Automatic AI De-Reverb (`vocals_dry.flac`) compensation:
  // Dry AI stems already lack room tails and can sound brittle/choked if double-processed harshly.
  if (isDry) {
    hpfHz -= 10;
    floorDb += 5.0; // back off downward expander depth by 5 dB
    openThresholdDb -= 4.0;
    expanderRatio = Math.max(1.4, expanderRatio * 0.78);
    bleedNotchDb *= 0.72;
    presenceDb -= 0.45;
    airShelfDb = Math.max(0, airShelfDb - 0.65);
    gateHoldSec += 0.015;
    gateReleaseSec += 0.03;
  }

  hpfHz = clamp(hpfHz, 55, 140);
  bleedNotchDb = clamp(bleedNotchDb, -5.0, 0);
  openThresholdDb = clamp(openThresholdDb, -52, -24);
  const closeThresholdDb = clamp(openThresholdDb - base.hysteresisDb, -58, openThresholdDb - 2.0);
  floorDb = clamp(floorDb, -28, -4);
  expanderRatio = clamp(expanderRatio, 1.35, 4.2);
  gateHoldSec = clamp(gateHoldSec, 0.045, 0.14);
  gateReleaseSec = clamp(gateReleaseSec, 0.11, 0.32);

  deEsserMaxReductionDb = clamp(deEsserMaxReductionDb, -10.5, -1.0);
  deEsserThresholdDb = clamp(deEsserThresholdDb, -42, -16);

  presenceDb = clamp(presenceDb, -1.0, 3.2);
  airShelfDb = clamp(airShelfDb, -2.0, 3.2);

  // Subtle loudness-matched makeup compensation so toggling Off <-> Light <-> Studio <-> Ultra Dry
  // remains perceptually level-matched within ~±1.5 dB without clipping.
  const eqEnergyDeltaDb = bleedNotchDb * 0.18 + presenceDb * 0.22 + airShelfDb * 0.12;
  const makeupGainDb = clamp(base.makeupGainDb - eqEnergyDeltaDb * 0.25, -1.2, 2.2);

  return {
    hpfHz,
    hpfStages: base.hpfStages,
    hpfQ: 0.707,

    bleedNotchHz: base.bleedNotchHz,
    bleedNotchDb,
    bleedNotchQ: base.bleedNotchQ,

    gateThresholdDb: openThresholdDb,
    gateOpenThresholdDb: openThresholdDb,
    gateCloseThresholdDb: closeThresholdDb,
    expanderRatio,
    gateFloorDb: floorDb,
    gateFloorGain: dbToLinear(floorDb),
    gateAttackSec: base.gateAttackSec,
    gateHoldSec,
    gateReleaseSec,

    deEsserHz: base.deEsserHz,
    deEsserDb: deEsserMaxReductionDb,
    deEsserMaxReductionDb,
    deEsserQ: base.deEsserQ,
    deEsserBandLowHz: 5200,
    deEsserBandHighHz: 8500,
    deEsserThresholdDb,
    deEsserRatio: base.deEsserRatio,
    deEsserAttackSec: 0.003,
    deEsserReleaseSec: 0.065,

    presenceHz: base.presenceHz,
    presenceDb,
    presenceQ: base.presenceQ,
    airShelfHz: base.airShelfHz,
    airShelfDb,

    levelerThresholdDb: base.levelerThresholdDb,
    levelerRatio: base.levelerRatio,
    levelerKnee: 12,
    levelerAttackSec: base.levelerAttackSec,
    levelerReleaseSec: base.levelerReleaseSec,

    limiterThresholdDb: -1.5,
    limiterRatio: 16,
    limiterKnee: 3,
    limiterAttackSec: 0.002,
    limiterReleaseSec: 0.08,

    makeupGainDb,
    makeupGainLinear: dbToLinear(makeupGainDb),
    isDryCompensated: isDry,
  };
}

/**
 * Determines whether live Clean Vocals DSP should engage.
 * Strictly bypassed when Off, during Hold A/B compare, or in Full Mix / Instrumental modes.
 */
export function shouldEngageVocalCleaner(params: {
  enabled: boolean;
  abBypass?: boolean;
  stemsActive: boolean;
  vocalLevel: number;
  instLevel: number;
}): boolean {
  if (!params.enabled || params.abBypass || !params.stemsActive) return false;
  // Bypass in Instrumental mode (vocals muted)
  if (params.vocalLevel <= 0.005) return false;
  // Bypass in Full Mix mode (both stems at full unity)
  if (params.vocalLevel >= 0.99 && params.instLevel >= 0.99) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Pure, Unit-Testable DSP Kernels (Downward Expander & Split-Band De-Esser)
// ---------------------------------------------------------------------------

export interface DownwardExpanderState {
  isOpen: boolean;
  holdRemainingSec: number;
  currentGainDb: number;
  envelopeRms: number;
}

export function createDownwardExpanderState(initialFloorDb = 0): DownwardExpanderState {
  return {
    isOpen: true,
    holdRemainingSec: 0,
    currentGainDb: clamp(initialFloorDb, -36, 0),
    envelopeRms: 0,
  };
}

/**
 * Computes one control-frame update for the hysteretic downward expander.
 * Uses separate openThresholdDb and closeThresholdDb + hold timer + downward ratio + floorDb cap
 * so quiet breaths, ad-libs, and melodic vocal tails fade smoothly without hard-chopping or chatter.
 */
export function stepDownwardExpander(
  state: DownwardExpanderState,
  inputRms: number,
  dtSec: number,
  params: Pick<
    VocalCleanerDspParams,
    | 'gateOpenThresholdDb'
    | 'gateCloseThresholdDb'
    | 'expanderRatio'
    | 'gateFloorDb'
    | 'gateAttackSec'
    | 'gateHoldSec'
    | 'gateReleaseSec'
  >
): number {
  const safeRms = Number.isFinite(inputRms) && inputRms >= 0 ? inputRms : 0;
  const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0.01;

  // Smooth fast RMS detector to prevent micro-transients from toggling state
  const detAlpha = 1 - Math.exp(-dt / 0.008);
  state.envelopeRms += (safeRms - state.envelopeRms) * detAlpha;
  const levelDb = linearToDb(state.envelopeRms);

  // Hysteretic open/close state machine with hold time
  if (state.isOpen) {
    if (levelDb >= params.gateCloseThresholdDb) {
      state.holdRemainingSec = params.gateHoldSec;
    } else if (state.holdRemainingSec > 0) {
      state.holdRemainingSec = Math.max(0, state.holdRemainingSec - dt);
    } else {
      state.isOpen = false;
    }
  } else if (levelDb >= params.gateOpenThresholdDb) {
    state.isOpen = true;
    state.holdRemainingSec = params.gateHoldSec;
  }

  let targetGainDb = 0;
  if (!state.isOpen) {
    // Downward expansion relative to closeThresholdDb with soft 6 dB knee and bounded floorDb
    const underDb = Math.max(0, params.gateCloseThresholdDb - levelDb);
    const kneeDb = 6;
    const slope = Math.max(0, params.expanderRatio - 1) / Math.max(1, params.expanderRatio);
    let reductionDb: number;
    if (underDb < kneeDb) {
      reductionDb = slope * ((underDb * underDb) / (2 * kneeDb));
    } else {
      reductionDb = slope * (underDb - kneeDb * 0.5);
    }
    targetGainDb = Math.max(params.gateFloorDb, -reductionDb);
  }

  const tc = targetGainDb > state.currentGainDb ? params.gateAttackSec : params.gateReleaseSec;
  const alpha = 1 - Math.exp(-dt / Math.max(0.001, tc));
  state.currentGainDb += (targetGainDb - state.currentGainDb) * alpha;
  state.currentGainDb = clamp(state.currentGainDb, params.gateFloorDb, 0);

  return dbToLinear(state.currentGainDb);
}

/**
 * Processes a full mono PCM buffer through the pure downward expander kernel,
 * returning per-sample linear gains and processed output samples (for testing & offline export).
 */
export function processDownwardExpanderBuffer(
  samples: Float32Array,
  sampleRate: number,
  params: VocalCleanerDspParams,
  frameMs = 5
): { output: Float32Array; gains: Float32Array; stateTransitions: number } {
  const sr = Math.max(8000, sampleRate || 48000);
  const hop = Math.max(32, Math.round((sr * frameMs) / 1000));
  const dtSec = hop / sr;
  const output = new Float32Array(samples.length);
  const gains = new Float32Array(samples.length);
  const state = createDownwardExpanderState(0);

  let prevOpen = state.isOpen;
  let stateTransitions = 0;
  let prevGain = 1;

  for (let start = 0; start < samples.length; start += hop) {
    const end = Math.min(samples.length, start + hop);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      const s = samples[i] ?? 0;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    const nextGain = stepDownwardExpander(state, rms, dtSec, params);
    if (state.isOpen !== prevOpen) {
      stateTransitions += 1;
      prevOpen = state.isOpen;
    }
    const len = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const t = (i - start) / len;
      const g = prevGain + (nextGain - prevGain) * t;
      gains[i] = g;
      output[i] = (samples[i] ?? 0) * g;
    }
    prevGain = nextGain;
  }

  return { output, gains, stateTransitions };
}

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** Robert Bristow-Johnson (RBJ) Audio EQ Cookbook Bandpass (0 dB peak gain) */
export function computeBiquadBandpassCoeffs(
  sampleRate: number,
  centerHz: number,
  Q: number
): BiquadCoeffs {
  const sr = Math.max(8000, sampleRate || 48000);
  const freq = clamp(centerHz, 40, sr * 0.45);
  const qSafe = clamp(Q, 0.25, 12);
  const w0 = (2 * Math.PI * freq) / sr;
  const sinW0 = Math.sin(w0);
  const cosW0 = Math.cos(w0);
  const alpha = sinW0 / (2 * qSafe);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b1: 0,
    b2: -alpha / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

/** Robert Bristow-Johnson (RBJ) Audio EQ Cookbook Peaking EQ */
export function computeBiquadPeakingCoeffs(
  sampleRate: number,
  centerHz: number,
  Q: number,
  gainDb: number
): BiquadCoeffs {
  const sr = Math.max(8000, sampleRate || 48000);
  const freq = clamp(centerHz, 40, sr * 0.45);
  const qSafe = clamp(Q, 0.25, 12);
  const db = clamp(gainDb, -18, 18);
  const A = Math.pow(10, db / 40);
  const w0 = (2 * Math.PI * freq) / sr;
  const sinW0 = Math.sin(w0);
  const cosW0 = Math.cos(w0);
  const alpha = sinW0 / (2 * qSafe);

  const b0 = 1 + alpha * A;
  const b1 = -2 * cosW0;
  const b2 = 1 - alpha * A;
  const a0 = 1 + alpha / A;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha / A;

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: a1 / a0,
    a2: a2 / a0,
  };
}

export interface SplitBandDeEsserState {
  // Sidechain bandpass state (5.2–8.5 kHz)
  bpX1: number;
  bpX2: number;
  bpY1: number;
  bpY2: number;
  // Broadband vocal reference envelope & sibilance envelope
  sibEnv: number;
  broadEnv: number;
  currentReductionDb: number;
  // Dynamic peaking EQ filter state
  pkX1: number;
  pkX2: number;
  pkY1: number;
  pkY2: number;
}

export function createSplitBandDeEsserState(): SplitBandDeEsserState {
  return {
    bpX1: 0,
    bpX2: 0,
    bpY1: 0,
    bpY2: 0,
    sibEnv: 0,
    broadEnv: 0,
    currentReductionDb: 0,
    pkX1: 0,
    pkX2: 0,
    pkY1: 0,
    pkY2: 0,
  };
}

/**
 * Computes dynamic de-esser peaking reduction (0 down to deEsserMaxReductionDb)
 * from instantaneous sibilance-band RMS (5.2–8.5 kHz) and broadband RMS.
 * Shared by live Web Audio fallback AND pure unit tests.
 */
export function computeDynamicDeEsserGainDb(
  sibilanceRms: number,
  broadbandRms: number,
  currentReductionDb: number,
  dtSec: number,
  params: Pick<
    VocalCleanerDspParams,
    'deEsserThresholdDb' | 'deEsserRatio' | 'deEsserMaxReductionDb' | 'deEsserAttackSec' | 'deEsserReleaseSec'
  >
): number {
  const sibDb = linearToDb(Math.max(0, sibilanceRms));
  const broadDb = linearToDb(Math.max(0, broadbandRms));
  // Relative sibilance dominance guard: only duck hard when 5.2–8.5 kHz energy is genuinely
  // prominent relative to the vocal body (avoids dulling warm loud vowels).
  const relativeExcessDb = sibDb - (broadDb - 14);
  const absExcessDb = sibDb - params.deEsserThresholdDb;
  const effectiveExcessDb = Math.min(absExcessDb, Math.max(0, relativeExcessDb + 4));

  let targetReductionDb = 0;
  if (effectiveExcessDb > 0 && absExcessDb > 0) {
    const slope = Math.max(0, params.deEsserRatio - 1) / Math.max(1, params.deEsserRatio);
    targetReductionDb = clamp(-effectiveExcessDb * slope * 1.15, params.deEsserMaxReductionDb, 0);
  }

  const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0.01;
  const tc = targetReductionDb < currentReductionDb ? params.deEsserAttackSec : params.deEsserReleaseSec;
  const alpha = 1 - Math.exp(-dt / Math.max(0.001, tc));
  const next = currentReductionDb + (targetReductionDb - currentReductionDb) * alpha;
  return clamp(next, params.deEsserMaxReductionDb, 0);
}

/**
 * Pure sample-level Split-Band Dynamic De-Esser kernel:
 * - Bandpass sidechain centered at `params.deEsserHz` (`5.2–8.5 kHz` sibilance band)
 * - Dynamic peaking EQ at `params.deEsserHz` that stays 0 dB flat on non-sibilant vowels and upper air (`12 kHz`)
 *   and smoothly ducks only excess sibilance bursts.
 */
export function processSplitBandDeEsserBuffer(
  samples: Float32Array,
  sampleRate: number,
  params: VocalCleanerDspParams
): { output: Float32Array; maxReductionDb: number; avgReductionDb: number } {
  const sr = Math.max(8000, sampleRate || 48000);
  const bp = computeBiquadBandpassCoeffs(sr, params.deEsserHz, 2.0);
  const state = createSplitBandDeEsserState();
  const output = new Float32Array(samples.length);

  const blockSize = 64;
  const dtBlock = blockSize / sr;
  let maxReductionDb = 0;
  let sumReductionDb = 0;
  let blocks = 0;

  for (let start = 0; start < samples.length; start += blockSize) {
    const end = Math.min(samples.length, start + blockSize);
    let sibSq = 0;
    let broadSq = 0;

    for (let i = start; i < end; i++) {
      const x = samples[i] ?? 0;
      broadSq += x * x;
      const yBp =
        bp.b0 * x +
        bp.b1 * state.bpX1 +
        bp.b2 * state.bpX2 -
        bp.a1 * state.bpY1 -
        bp.a2 * state.bpY2;
      state.bpX2 = state.bpX1;
      state.bpX1 = x;
      state.bpY2 = state.bpY1;
      state.bpY1 = yBp;
      sibSq += yBp * yBp;
    }

    const n = Math.max(1, end - start);
    const sibRms = Math.sqrt(sibSq / n);
    const broadRms = Math.sqrt(broadSq / n);
    state.currentReductionDb = computeDynamicDeEsserGainDb(
      sibRms,
      broadRms,
      state.currentReductionDb,
      dtBlock,
      params
    );

    if (state.currentReductionDb < maxReductionDb) {
      maxReductionDb = state.currentReductionDb;
    }
    sumReductionDb += state.currentReductionDb;
    blocks += 1;

    // Zero-reduction = bit-transparent pass-through (zero comb filtering!)
    if (Math.abs(state.currentReductionDb) < 0.02) {
      for (let i = start; i < end; i++) {
        const x = samples[i] ?? 0;
        output[i] = x;
        state.pkX2 = state.pkX1;
        state.pkX1 = x;
        state.pkY2 = state.pkY1;
        state.pkY1 = x;
      }
    } else {
      const pk = computeBiquadPeakingCoeffs(sr, params.deEsserHz, params.deEsserQ, state.currentReductionDb);
      for (let i = start; i < end; i++) {
        const x = samples[i] ?? 0;
        const y =
          pk.b0 * x +
          pk.b1 * state.pkX1 +
          pk.b2 * state.pkX2 -
          pk.a1 * state.pkY1 -
          pk.a2 * state.pkY2;
        state.pkX2 = state.pkX1;
        state.pkX1 = x;
        state.pkY2 = state.pkY1;
        state.pkY1 = y;
        output[i] = y;
      }
    }
  }

  return {
    output,
    maxReductionDb,
    avgReductionDb: blocks > 0 ? sumReductionDb / blocks : 0,
  };
}
