import type { EqualizerConfig } from '../types';

export const MIN_REPLAYGAIN_CUT_DB = -12;
export const MAX_REPLAYGAIN_BOOST_DB = 6;
export const MIN_PREAMP_DB = -18;
export const MAX_PREAMP_DB = 6;

/** True-peak safety margin (-0.3 dBFS) to avoid inter-sample clipping across 44.1/48/96 kHz resampling. */
export const SOFT_CEILING_KNEE_START_DB = -2.0;
export const SOFT_CEILING_MAX_DB = -0.3;

export const CLICK_FREE_RAMP_SEC = 0.015;
export const DSP_PARAM_TC_SEC = 0.02;

export function dbToLinear(db: number): number {
  if (!Number.isFinite(db)) return 1;
  return Math.pow(10, db / 20);
}

/**
 * Sanitizes per-track ReplayGain / EBU R128 loudness gain.
 * Protects against missing, NaN, Infinity, or extreme corrupted tags while capping positive boost
 * at +6 dB to preserve peak headroom on hot-mastered tracks.
 */
export function sanitizeLoudnessGainDb(gainDb: unknown, replayGainEnabled: boolean): number {
  if (!replayGainEnabled) return 0;
  if (typeof gainDb !== 'number' || !Number.isFinite(gainDb)) return 0;
  return Math.max(MIN_REPLAYGAIN_CUT_DB, Math.min(MAX_REPLAYGAIN_BOOST_DB, gainDb));
}

export function computeLoudnessGainLinear(gainDb: unknown, replayGainEnabled: boolean): number {
  return dbToLinear(sanitizeLoudnessGainDb(gainDb, replayGainEnabled));
}

/**
 * Returns true when the 10-band EQ + bass shelf have zero audible effect and can be
 * dynamically bypassed out of the live Web Audio render graph.
 */
export function isEqFlatOrBypassed(config: Pick<EqualizerConfig, 'enabled' | 'bandsDb' | 'bassBoostDb'>): boolean {
  if (!config.enabled) return true;
  const bass = Number.isFinite(config.bassBoostDb) ? config.bassBoostDb : 0;
  if (Math.abs(bass) >= 0.05) return false;
  if (!Array.isArray(config.bandsDb)) return true;
  for (const band of config.bandsDb) {
    if (Number.isFinite(band) && Math.abs(band) >= 0.05) {
      return false;
    }
  }
  return true;
}

/**
 * Computes the effective preamp gain in dB.
 * Importantly, preampDb ALWAYS applies even when the 10-band EQ is bypassed (`enabled: false`),
 * so users lowering preamp (e.g. -5 dB) for extra headroom retain that attenuation.
 * When EQ is active with heavy positive boosts and limiter protection is enabled, applies a gentle
 * excess-boost headroom trim so peaks do not slam into digital full-scale clipping.
 */
export function computeEffectivePreampDb(
  config: Pick<EqualizerConfig, 'enabled' | 'preampDb' | 'bandsDb' | 'bassBoostDb' | 'limiterEnabled'>
): number {
  const rawPreamp = Number.isFinite(config.preampDb) ? config.preampDb : 0;
  const clampedPreamp = Math.max(MIN_PREAMP_DB, Math.min(MAX_PREAMP_DB, rawPreamp));

  if (!config.enabled || !config.limiterEnabled) {
    return clampedPreamp;
  }

  let maxBandBoost = 0;
  if (Array.isArray(config.bandsDb)) {
    for (const band of config.bandsDb) {
      if (Number.isFinite(band) && band > maxBandBoost) {
        maxBandBoost = band;
      }
    }
  }
  const bassBoost = Number.isFinite(config.bassBoostDb) ? Math.max(0, config.bassBoostDb) : 0;
  // Adjacent low bands + bass shelf sum conservatively (~60% overlap weight)
  const peakBoostDb = Math.max(maxBandBoost, bassBoost) + Math.min(maxBandBoost, bassBoost) * 0.35;
  const projectedGainDb = clampedPreamp + peakBoostDb;

  // Allow up to +1.5 dB of net positive boost before applying automatic peak-safety trim
  const excessDb = Math.max(0, projectedGainDb - 1.5);
  const autoTrimDb = Math.min(6, excessDb * 0.65);

  return Math.max(MIN_PREAMP_DB, clampedPreamp - autoTrimDb);
}

export function computeEffectivePreampLinear(
  config: Pick<EqualizerConfig, 'enabled' | 'preampDb' | 'bandsDb' | 'bassBoostDb' | 'limiterEnabled'>
): number {
  return dbToLinear(computeEffectivePreampDb(config));
}

/**
 * Generates a C1-continuous, unity-gain soft-knee peak ceiling transfer curve for WaveShaperNode.
 * - Strictly linear (y = x, 0 dB gain, zero coloration) below kneeStartDb (-2.0 dBFS).
 * - Smooth tanh knee above kneeStartDb asymptotically bounded below ceilingDb (-0.3 dBFS).
 * - Zero automatic makeup gain and zero lookahead delay (unlike Chromium's DynamicsCompressorNode).
 */
export function createSoftCeilingCurve(
  samples = 4097,
  kneeStartDb = SOFT_CEILING_KNEE_START_DB,
  ceilingDb = SOFT_CEILING_MAX_DB
): Float32Array<ArrayBuffer> {
  // Odd sample count guarantees an exact midpoint sample at x = 0 -> y = 0 (zero DC offset)
  const count = Math.max(257, samples % 2 === 0 ? samples + 1 : samples);
  const curve = new Float32Array(new ArrayBuffer(count * 4));
  const kneeLinear = Math.min(0.95, Math.max(0.2, dbToLinear(kneeStartDb)));
  const ceilingLinear = Math.min(0.99, Math.max(kneeLinear + 0.02, dbToLinear(ceilingDb)));
  const headroom = ceilingLinear - kneeLinear;

  for (let i = 0; i < count; i++) {
    const x = (i * 2) / (count - 1) - 1;
    const absX = Math.abs(x);
    if (absX <= kneeLinear) {
      curve[i] = x;
    } else {
      const excess = absX - kneeLinear;
      const shaped = kneeLinear + headroom * Math.tanh(excess / headroom);
      curve[i] = x < 0 ? -shaped : shaped;
    }
  }

  return curve;
}

/**
 * Normalizes audio output sink IDs so 'default' and '' both map to '' (system default sink).
 */
export function normalizeSinkId(sinkId: unknown): string {
  if (typeof sinkId !== 'string') return '';
  const trimmed = sinkId.trim();
  if (!trimmed || trimmed === 'default') return '';
  return trimmed;
}

/**
 * Resolves the target output sink ID against the currently available audiooutput devices.
 * Falls back cleanly to '' (PipeWire/system default) if a previously saved device was unplugged
 * or renamed, preventing repeated failed setSinkId rebind loops.
 */
export function resolveTargetSinkId(
  requestedSinkId: string,
  availableOutputIds: readonly string[]
): { targetSinkId: string; fellBackToDefault: boolean } {
  const normalized = normalizeSinkId(requestedSinkId);
  if (!normalized) {
    return { targetSinkId: '', fellBackToDefault: false };
  }
  if (availableOutputIds.includes(normalized)) {
    return { targetSinkId: normalized, fellBackToDefault: false };
  }
  return { targetSinkId: '', fellBackToDefault: true };
}

/**
 * Deduplicates redundant sink switches to avoid disrupting active PipeWire streams.
 */
export function shouldApplySinkSwitch(appliedSinkId: string | null, nextSinkId: string): boolean {
  const normalizedNext = normalizeSinkId(nextSinkId);
  if (appliedSinkId === null) {
    // No explicit sink switch needed on initial graph setup if targeting system default ''
    return normalizedNext !== '';
  }
  return normalizeSinkId(appliedSinkId) !== normalizedNext;
}

/**
 * Stable signature for deduplicating rapid PipeWire devicechange bursts.
 */
export function createDeviceSignature(deviceId: string | undefined, label: string | undefined): string {
  return `${normalizeSinkId(deviceId)}::${(label ?? '').trim().toLowerCase()}`;
}
