import { computeCamelotDistance, parseMusicalKeyToCamelot } from '../utils/harmonicMix';

/**
 * Computes the natural playback rate to match `sourceBpm` to `targetBpm`,
 * automatically accounting for half-time / double-time hip-hop & trap BPMs (e.g., 75 vs 150 BPM).
 */
export function computeBpmMatchRate(
  sourceBpm: number | null | undefined,
  targetBpm: number | null | undefined
): number {
  if (!sourceBpm || !targetBpm || sourceBpm <= 0 || targetBpm <= 0) return 1.0;
  const candidates = [
    targetBpm / sourceBpm,
    (targetBpm * 2) / sourceBpm,
    (targetBpm * 0.5) / sourceBpm,
  ];
  let best = candidates[0]!;
  let bestDist = Math.abs(Math.log2(best));
  for (const c of candidates.slice(1)) {
    const d = Math.abs(Math.log2(c));
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return Math.max(0.6, Math.min(1.5, Math.round(best * 1000) / 1000));
}

/**
 * Converts a semitone pitch offset (-12..+12) to a Web Audio playbackRate multiplier.
 */
export function semitonesToPlaybackRate(semitones: number): number {
  const clamped = Math.max(-12, Math.min(12, semitones));
  return Math.pow(2, clamped / 12);
}

export interface MashupKeyCompatibility {
  status: 'perfect' | 'compatible' | 'clash' | 'unknown';
  label: string;
  camelotA: string | null;
  camelotB: string | null;
  distance: number | null;
}

export function evaluateMashupKeyCompatibility(
  keyA: string | null | undefined,
  keyB: string | null | undefined
): MashupKeyCompatibility {
  const camA = parseMusicalKeyToCamelot(keyA);
  const camB = parseMusicalKeyToCamelot(keyB);
  if (!camA || !camB) {
    return {
      status: 'unknown',
      label: 'Brak danych tonacji',
      camelotA: camA?.code ?? null,
      camelotB: camB?.code ?? null,
      distance: null,
    };
  }
  const dist = computeCamelotDistance(camA, camB);
  if (dist === 0) {
    return {
      status: 'perfect',
      label: 'Idealne dopasowanie tonacji',
      camelotA: camA.code,
      camelotB: camB.code,
      distance: dist,
    };
  }
  if (dist === 1) {
    return {
      status: 'compatible',
      label: 'Harmonicznie kompatybilne (±1 Camelot)',
      camelotA: camA.code,
      camelotB: camB.code,
      distance: dist,
    };
  }
  return {
    status: 'clash',
    label: `Rozbieżność tonacji (dystans ${dist}) — rozważ zmianę pitch`,
    camelotA: camA.code,
    camelotB: camB.code,
    distance: dist,
  };
}

/**
 * Clamps a Clip Maker [startSec, endSec] selection safely within [0, duration]
 * enforcing a minimum clip duration (default 0.5s).
 */
export function clampClipRange(
  startSec: number,
  endSec: number,
  duration: number,
  minLengthSec = 0.5
): { startSec: number; endSec: number } {
  const safeDur = Math.max(minLengthSec, Number.isFinite(duration) ? duration : minLengthSec);
  let s = Number.isFinite(startSec) ? Math.max(0, Math.min(safeDur - minLengthSec, startSec)) : 0;
  let e = Number.isFinite(endSec) ? Math.max(s + minLengthSec, Math.min(safeDur, endSec)) : safeDur;
  if (e - s < minLengthSec) {
    e = Math.min(safeDur, s + minLengthSec);
    s = Math.max(0, e - minLengthSec);
  }
  return {
    startSec: Math.round(s * 10) / 10,
    endSec: Math.round(e * 10) / 10,
  };
}

export function formatPreciseTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${mins}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export function parsePreciseTime(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (/^\d+(\.\d+)?$/.test(clean)) {
    return parseFloat(clean);
  }
  const match = clean.match(/^(\d+):(\d{1,2})(?:\.(\d+))?$/);
  if (!match) return null;
  const m = parseInt(match[1]!, 10);
  const s = parseInt(match[2]!, 10);
  const frac = match[3] ? parseFloat(`0.${match[3]}`) : 0;
  if (s >= 60) return null;
  return m * 60 + s + frac;
}
