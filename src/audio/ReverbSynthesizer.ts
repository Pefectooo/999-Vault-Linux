import { LRUCache } from '../utils/lruCache';
import { registerCache } from '../utils/memoryManager';

const impulseCache = new LRUCache<string, AudioBuffer>({
  maxEntries: 6,
  ttlMs: 30 * 60 * 1000,
});

registerCache({
  name: 'reverb-impulses',
  size: () => impulseCache.size,
  bytes: () => impulseCache.size * 1024 * 1024,
  prune: (aggressive) => impulseCache.pruneExpired() + (aggressive ? impulseCache.trimToRatio(0.35) : 0),
});

function seededNoise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

export function getSyntheticImpulseResponse(
  ctx: BaseAudioContext,
  decaySeconds: number
): AudioBuffer {
  const clampedDecay = Math.max(0.5, Math.min(8.0, Math.round(decaySeconds * 10) / 10));
  const key = `${ctx.sampleRate}:${clampedDecay}`;
  const cached = impulseCache.get(key);
  if (cached) return cached;

  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * clampedDecay);
  const impulse = ctx.createBuffer(2, length, sampleRate);

  const preDelaySamples = Math.floor(sampleRate * 0.018); // 18ms spacious hall pre-delay
  const earlyTaps = [0.024, 0.039, 0.056, 0.078, 0.105].map((t) => Math.floor(t * sampleRate));

  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    const rand = seededNoise(ch === 0 ? 9991337 : 9997331);
    let lpState = 0;

    // Diffuse tail with progressive high-frequency damping (warm analog plate/hall)
    for (let i = preDelaySamples; i < length; i++) {
      const t = (i - preDelaySamples) / (length - preDelaySamples);
      const env = Math.pow(1 - t, 2.55) * (1 - Math.exp(-(i - preDelaySamples) / (sampleRate * 0.025)));
      const white = rand();
      const damping = 0.22 + 0.58 * (1 - t);
      lpState = lpState + damping * (white - lpState);
      channelData[i] = lpState * env * 0.65;
    }

    // Subtle stereo early reflections
    for (let e = 0; e < earlyTaps.length; e++) {
      const pos = (earlyTaps[e] ?? 0) + (ch === 1 ? Math.floor(sampleRate * 0.004) : 0);
      if (pos >= 0 && pos < length) {
        const gain = (0.34 - e * 0.05) * (e % 2 === 0 ? 1 : -0.8);
        channelData[pos] = (channelData[pos] ?? 0) + gain;
      }
    }
  }

  impulseCache.set(key, impulse);
  return impulse;
}

export function clearImpulseCache(): void {
  impulseCache.clear();
}
