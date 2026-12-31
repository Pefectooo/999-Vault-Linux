import { vaultApi } from './vaultBridge';
import type { AudioTrack } from '../types';

// =========================================================================
//  WAVEFORM PEAK LOADER — THREE TIERS OF DESPERATION
// =========================================================================
//  Tier 1: Electron disk-cached peaks (cheap, instant, survives restarts).
//  Tier 2: Web Audio `decodeAudioData` straight from the stream URL (capped
//          at 95MB so a 2GB studio dump doesn't OOM the renderer).
//  Tier 3: Deterministic FNV-seeded fallback envelope so the scrub bar never
//          sits blank waiting for a miracle on a corrupted rip.
//
//  Dev A: What if two components request peaks for the same track at once?
//  Dev B: That's literally why `inFlight` exists, you absolute walnut.
//         Keep the dedup map unless you like decoding the same FLAC twice
//         in parallel while the user flicks between PlayerDock and Lyrics.
// =========================================================================
const peakCache = new Map<string, number[]>();
const inFlight = new Map<string, Promise<number[]>>();

// Bucket-resample any incoming peak array to `targetBars` and normalize
// against `maxVal`. The 0.001 floor prevents digital silence from blowing up
// into NaN bars, and the 0.06 clamp keeps quiet intros clickable.
function normalizePeaks(raw: number[], targetBars: number): number[] {
  if (raw.length === 0) return new Array(targetBars).fill(0.15);
  const resampled: number[] = [];
  const step = raw.length / targetBars;
  let maxVal = 0.001;
  for (let i = 0; i < targetBars; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let peak = 0;
    for (let j = start; j < end && j < raw.length; j++) {
      const v = Math.abs(raw[j] ?? 0);
      if (v > peak) peak = v;
    }
    resampled.push(peak);
    if (peak > maxVal) maxVal = peak;
  }
  return resampled.map((v) => Math.max(0.06, Math.min(1, v / maxVal)));
}

// Deterministic visual fallback keyed by FNV-1a hash of the cache key.
// If decoding blows up on a sketchy rip or exotic codec header, we degrade
// to a repeatable fake envelope instead of leaving a dead spinner forever.
// Same track always gets the same silhouette so it doesn't strobe on remount.
// Ugly scrub bar beats broken player every bloody day of the week.
function buildFallbackPeaks(seed: string, bars: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    const r = ((h >>> 0) % 1000) / 1000;
    const envelope = Math.sin((i / bars) * Math.PI) * 0.55 + 0.45;
    out.push(Math.max(0.1, Math.min(0.95, (0.25 + r * 0.7) * envelope)));
  }
  return out;
}

// WARNING: Chromium caps simultaneous live AudioContexts and leaks PipeWire
// streams if you forget to close throwaway decode contexts. Always call
// `ctx.close()` inside `finally`, and keep the 95MB ceiling so a 45-minute
// lossless WAV doesn't chew the renderer heap to death during decode.
// Also: `arrayBuffer.slice(0)` isn't paranoia — `decodeAudioData` detaches
// the passed buffer in Chromium, even when it throws mid-parse.
async function decodePeaksFromUrl(url: string, bars: number): Promise<number[] | null> {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  let ctx: AudioContext | null = null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > 95 * 1024 * 1024) return null;

    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;
    const blockSize = Math.max(1, Math.floor(ch0.length / bars));
    const raw: number[] = [];

    for (let i = 0; i < bars; i++) {
      const start = i * blockSize;
      const end = Math.min(ch0.length, start + blockSize);
      const stride = Math.max(1, Math.floor((end - start) / 128));
      let peak = 0;
      for (let j = start; j < end; j += stride) {
        const v0 = Math.abs(ch0[j] ?? 0);
        const v1 = ch1 ? Math.abs(ch1[j] ?? 0) : 0;
        const v = Math.max(v0, v1);
        if (v > peak) peak = v;
      }
      raw.push(peak);
    }
    return normalizePeaks(raw, bars);
  } catch {
    return null;
  } finally {
    if (ctx) void ctx.close().catch(() => {});
  }
}

/**
 * Loads normalized waveform peaks for a track or stem URL with disk + memory caching.
 */
export async function loadWaveformPeaks(
  cacheKey: string,
  options: {
    track?: Pick<AudioTrack, 'id' | 'filePath' | 'mtimeMs'> | null;
    audioUrl?: string | null;
    bars?: number;
  }
): Promise<number[]> {
  const bars = options.bars ?? 180;
  const fullKey = `${cacheKey}:${bars}`;
  const cached = peakCache.get(fullKey);
  if (cached) return cached;

  const existing = inFlight.get(fullKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      // 1. Try Electron disk-cached peaks first if track is provided and not a custom stem URL
      if (options.track && !options.audioUrl && vaultApi.isElectron) {
        try {
          const sample = await vaultApi.waveform.sample(
            options.track.id,
            options.track.filePath,
            options.track.mtimeMs
          );
          if (sample.kind === 'pcm-peaks' && sample.peaks && sample.peaks.length >= 24) {
            const norm = normalizePeaks(sample.peaks, bars);
            peakCache.set(fullKey, norm);
            return norm;
          }
        } catch {
          // fall through to decode
        }
      }

      // 2. Decode audio directly via Web Audio
      const url =
        options.audioUrl ||
        (options.track?.filePath ? vaultApi.toAudioUrl(options.track.filePath) : null);
      if (url) {
        const decoded = await decodePeaksFromUrl(url, bars);
        if (decoded) {
          peakCache.set(fullKey, decoded);
          if (options.track && !options.audioUrl && vaultApi.isElectron) {
            void vaultApi.waveform
              .savePeaks(options.track.id, options.track.mtimeMs, decoded)
              .catch(() => {});
          }
          return decoded;
        }
      }

      // 3. Deterministic visual fallback so canvases never stay blank
      const fallback = buildFallbackPeaks(cacheKey, bars);
      peakCache.set(fullKey, fallback);
      return fallback;
    } finally {
      inFlight.delete(fullKey);
    }
  })();

  inFlight.set(fullKey, task);
  return task;
}
