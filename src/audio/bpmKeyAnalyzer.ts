import { parseMusicalKeyToCamelot } from '../utils/harmonicMix';
import { vaultApi } from '../utils/vaultBridge';
import type { AudioTrack } from '../types';

export interface AudioAnalysisResult {
  bpm: number | null;
  bpmConfidence: number;
  musicalKey: string | null;
  camelot: string | null;
  keyConfidence: number;
}

// Krumhansl–Schmuckler key profiles (pitch classes C, C#, D, Eb, E, F, F#, G, Ab, A, Bb, B)
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

function pearsonCorrelation(a: number[], b: number[]): number {
  const n = a.length;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i]!;
    meanB += b[i]!;
  }
  meanA /= n;
  meanB /= n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i]! - meanA;
    const db = b[i]! - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const denom = Math.sqrt(denA * denB);
  return denom > 1e-12 ? num / denom : 0;
}

/**
 * Downsample mono PCM cleanly by integer stride with box averaging (anti-alias prefilter).
 */
export function downsampleMono(samples: Float32Array, srcRate: number, targetRate = 11025): {
  samples: Float32Array;
  sampleRate: number;
} {
  if (srcRate <= targetRate) {
    return { samples, sampleRate: srcRate };
  }
  const factor = Math.max(1, Math.round(srcRate / targetRate));
  const outLen = Math.floor(samples.length / factor);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    let sum = 0;
    const base = i * factor;
    for (let j = 0; j < factor; j++) {
      sum += samples[base + j]!;
    }
    out[i] = sum / factor;
  }
  return { samples: out, sampleRate: srcRate / factor };
}

/**
 * Detects tempo (BPM) from mono PCM using low-pass accented onset envelope + autocorrelation.
 */
export function detectBpmFromPcm(
  rawSamples: Float32Array,
  rawSampleRate: number
): { bpm: number; confidence: number } | null {
  if (rawSamples.length < rawSampleRate * 2) return null;

  const { samples, sampleRate } = downsampleMono(rawSamples, rawSampleRate, 11025);

  // Frame hop ~11.6ms (128 samples @ 11025Hz) -> ~86.13 envelopes/sec
  const hopSize = Math.max(64, Math.round(sampleRate * 0.0116));
  const frameSize = hopSize * 2;
  const numFrames = Math.floor((samples.length - frameSize) / hopSize);
  if (numFrames < 160) return null;

  // Compute short-time RMS energy with gentle 1-pole low-pass focus (emphasizes kick/bass pulse)
  const energy = new Float32Array(numFrames);
  const alpha = 0.25;
  let lp = 0;
  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSize;
    let sumSq = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = samples[start + i]!;
      lp = lp + alpha * (s - lp);
      // Blend low-pass (kick/808) + raw transient (snare/hi-hat)
      const combined = lp * 0.72 + s * 0.28;
      sumSq += combined * combined;
    }
    energy[f] = Math.sqrt(sumSq / frameSize);
  }

  // Half-wave rectified onset flux (positive energy increases)
  const flux = new Float32Array(numFrames);
  for (let f = 1; f < numFrames; f++) {
    const diff = energy[f]! - energy[f - 1]!;
    flux[f] = diff > 0 ? diff : 0;
  }

  // Local moving-average adaptive threshold subtraction (radius ~8 frames = ~93ms)
  const onset = new Float32Array(numFrames);
  let meanOnset = 0;
  const win = 8;
  for (let f = 0; f < numFrames; f++) {
    let localSum = 0;
    const lo = Math.max(0, f - win);
    const hi = Math.min(numFrames - 1, f + win);
    for (let k = lo; k <= hi; k++) localSum += flux[k]!;
    const localAvg = localSum / (hi - lo + 1);
    const val = Math.max(0, flux[f]! - localAvg * 1.05);
    onset[f] = val;
    meanOnset += val;
  }
  meanOnset /= numFrames;

  let energyNorm = 0;
  for (let f = 0; f < numFrames; f++) {
    const centered = onset[f]! - meanOnset;
    onset[f] = centered;
    energyNorm += centered * centered;
  }
  if (energyNorm < 1e-9) return null;

  const envRate = sampleRate / hopSize;
  const minBpm = 62;
  const maxBpm = 192;
  const minLag = Math.max(1, Math.floor((envRate * 60) / maxBpm));
  const maxLag = Math.min(Math.floor(numFrames / 2), Math.ceil((envRate * 60) / minBpm));
  if (maxLag <= minLag + 2) return null;

  const ac = new Float32Array(maxLag + 2);
  let maxRawScore = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    const limit = numFrames - lag;
    for (let i = 0; i < limit; i++) {
      sum += onset[i]! * onset[i + lag]!;
    }
    const normalized = sum / (energyNorm * (limit / numFrames));
    ac[lag] = normalized;
    if (normalized > maxRawScore) maxRawScore = normalized;
  }

  if (maxRawScore <= 0.02) return null;

  // Score each lag with harmonic reinforcement (2x lag & 0.5x lag) + gentle musical tempo prior
  let bestLag = minLag;
  let bestScore = -Infinity;

  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (envRate * 60) / lag;
    // Gentle Gaussian prior centered around 124 BPM (covers 75–170 BPM naturally)
    const prior = 0.85 + 0.15 * Math.exp(-0.5 * Math.pow((bpm - 124) / 42, 2));
    let score = ac[lag]! * prior;
    const doubleLag = lag * 2;
    if (doubleLag <= maxLag) {
      score += Math.max(0, ac[doubleLag]!) * 0.35 * prior;
    }
    const halfLag = Math.round(lag / 2);
    if (halfLag >= minLag) {
      score += Math.max(0, ac[halfLag]!) * 0.2 * prior;
    }
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  // Parabolic interpolation around bestLag for sub-frame precision
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y0 = ac[bestLag - 1]!;
    const y1 = ac[bestLag]!;
    const y2 = ac[bestLag + 1]!;
    const denom = 2 * (y0 - 2 * y1 + y2);
    if (Math.abs(denom) > 1e-9) {
      const delta = (y0 - y2) / denom;
      if (Math.abs(delta) < 1) {
        refinedLag = bestLag + delta;
      }
    }
  }

  let detectedBpm = (envRate * 60) / refinedLag;
  // Normalize extreme outliers into comfortable DJ range (68..178 BPM)
  while (detectedBpm < 68) detectedBpm *= 2;
  while (detectedBpm > 178) detectedBpm /= 2;

  const confidence = Math.max(0, Math.min(1, ac[bestLag]! / Math.max(0.25, maxRawScore)));
  return {
    bpm: Math.round(detectedBpm),
    confidence: Math.round(confidence * 100) / 100,
  };
}

/**
 * Goertzel magnitude squared at exact target frequency on a Hann-windowed frame.
 */
function goertzelPower(frame: Float32Array, freqHz: number, sampleRate: number): number {
  const omega = (2 * Math.PI * freqHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < frame.length; i++) {
    s0 = frame[i]! + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2);
}

/**
 * Detects Musical Key (Major / Minor) from mono PCM using log-spaced Goertzel
 * pitch-class chromagram + Krumhansl–Schmuckler key profile correlation.
 */
export function detectKeyFromPcm(
  rawSamples: Float32Array,
  rawSampleRate: number
): { musicalKey: string; camelot: string | null; confidence: number } | null {
  if (rawSamples.length < rawSampleRate) return null;

  const { samples, sampleRate } = downsampleMono(rawSamples, rawSampleRate, 11025);

  const frameSize = 2048; // ~185ms window for crisp pitch resolution
  if (samples.length < frameSize) return null;

  // Sample up to 44 evenly spaced frames across the audio segment
  const maxFrames = 44;
  const step = Math.max(frameSize, Math.floor((samples.length - frameSize) / maxFrames));

  // Precompute Hann window
  const hann = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameSize - 1)));
  }

  // Semitones MIDI 36 (C2 = 65.41Hz) to MIDI 83 (B5 = 987.77Hz)
  const midiNotes: Array<{ pc: number; freq: number; weight: number }> = [];
  for (let midi = 36; midi <= 83; midi++) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    if (freq < sampleRate * 0.45) {
      // Slight mid-range preference (C3–C5 carries clearest harmony)
      const weight = midi >= 48 && midi <= 72 ? 1.15 : 0.85;
      midiNotes.push({ pc: midi % 12, freq, weight });
    }
  }

  const chroma = new Array<number>(12).fill(0);
  const frameBuf = new Float32Array(frameSize);
  let framesUsed = 0;

  for (let offset = 0; offset + frameSize <= samples.length && framesUsed < maxFrames; offset += step) {
    let rms = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = samples[offset + i]!;
      rms += s * s;
      frameBuf[i] = s * hann[i]!;
    }
    // Skip near-silent frames
    if (Math.sqrt(rms / frameSize) < 0.008) continue;

    for (const note of midiNotes) {
      const pwr = goertzelPower(frameBuf, note.freq, sampleRate);
      // Compressed magnitude prevents a single resonant bass peak from drowning chords
      chroma[note.pc]! += Math.sqrt(pwr) * note.weight;
    }
    framesUsed++;
  }

  if (framesUsed === 0) return null;

  const maxChroma = Math.max(...chroma);
  if (maxChroma <= 1e-6) return null;
  for (let i = 0; i < 12; i++) {
    chroma[i] = chroma[i]! / maxChroma;
  }

  let bestKey = 'Am';
  let bestScore = -Infinity;
  let secondBest = -Infinity;

  for (let root = 0; root < 12; root++) {
    const rotated = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      rotated[i] = chroma[(i + root) % 12]!;
    }

    const majCorr = pearsonCorrelation(rotated, MAJOR_PROFILE);
    const minCorr = pearsonCorrelation(rotated, MINOR_PROFILE);

    const candidates: Array<{ name: string; score: number }> = [
      { name: MAJOR_NAMES[root]!, score: majCorr },
      { name: MINOR_NAMES[root]!, score: minCorr },
    ];

    for (const c of candidates) {
      if (c.score > bestScore) {
        secondBest = bestScore;
        bestScore = c.score;
        bestKey = c.name;
      } else if (c.score > secondBest) {
        secondBest = c.score;
      }
    }
  }

  if (bestScore < 0.15) return null;

  const margin = Math.max(0, bestScore - Math.max(0, secondBest));
  const confidence = Math.max(0, Math.min(1, bestScore * 0.7 + margin * 1.4));
  const camelot = parseMusicalKeyToCamelot(bestKey)?.code ?? null;

  return {
    musicalKey: bestKey,
    camelot,
    confidence: Math.round(confidence * 100) / 100,
  };
}

/**
 * Decodes a local track's audio via Web Audio and analyzes BPM & Musical Key
 * using a representative middle window (up to 45s) for fast, accurate results.
 */
export async function analyzeAudioTrackBpmAndKey(track: AudioTrack): Promise<AudioAnalysisResult> {
  const url = vaultApi.toAudioUrl(track.filePath);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Could not read audio (${res.status})`);
  }
  const arrayBuf = await res.arrayBuffer();

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    const sr = decoded.sampleRate;
    const totalLen = decoded.length;
    const maxWindowSamples = Math.min(totalLen, Math.round(sr * 45));
    // Skip intro silence: start around 20% in if track is longer than 55s
    const startSample =
      totalLen > sr * 55
        ? Math.min(Math.floor(totalLen * 0.2), totalLen - maxWindowSamples)
        : Math.max(0, Math.floor((totalLen - maxWindowSamples) / 2));

    const mono = new Float32Array(maxWindowSamples);
    const chCount = decoded.numberOfChannels;
    for (let ch = 0; ch < chCount; ch++) {
      const chData = decoded.getChannelData(ch);
      for (let i = 0; i < maxWindowSamples; i++) {
        mono[i]! += chData[startSample + i]! / chCount;
      }
    }

    const bpmRes = detectBpmFromPcm(mono, sr);
    const keyRes = detectKeyFromPcm(mono, sr);

    return {
      bpm: bpmRes?.bpm ?? null,
      bpmConfidence: bpmRes?.confidence ?? 0,
      musicalKey: keyRes?.musicalKey ?? null,
      camelot: keyRes?.camelot ?? null,
      keyConfidence: keyRes?.confidence ?? 0,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}
