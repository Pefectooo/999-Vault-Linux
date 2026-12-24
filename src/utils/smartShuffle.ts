import type { AudioTrack } from '../types';
import { getNormalizedBaseTitle } from './versionGrouping';

export interface SmartShuffleParams {
  queueIds: string[];
  currentIndex: number;
  recentTrackIds: string[];
  recentBaseTitles: string[];
  tracksById: Map<string, AudioTrack>;
  favorRareGems?: boolean;
  windowSize?: number;
  rng?: () => number;
}

/**
 * Smart Shuffle selector avoiding repeats of the last 50 played track IDs AND
 * alternate versions sharing the same normalized base song title (e.g. `734` vs `734 (v2)`),
 * with optional rare-gem weighting favoring unplayed / least-played tracks.
 */
export function pickSmartShuffleIndex({
  queueIds,
  currentIndex,
  recentTrackIds,
  recentBaseTitles,
  tracksById,
  favorRareGems = false,
  windowSize = 50,
  rng = Math.random,
}: SmartShuffleParams): number {
  const n = queueIds.length;
  if (n <= 1) return Math.max(0, currentIndex);

  const currentId = queueIds[currentIndex];
  const currentTrack = currentId ? tracksById.get(currentId) : undefined;
  const currentBase = currentTrack ? getNormalizedBaseTitle(currentTrack) : '';

  const allOther = queueIds.map((id, idx) => ({ id, idx })).filter((item) => item.idx !== currentIndex);
  if (allOther.length === 1) return allOther[0]!.idx;

  const blockedIds = new Set(recentTrackIds.slice(0, windowSize));
  const blockedBases = new Set(recentBaseTitles.slice(0, windowSize));
  if (currentBase) blockedBases.add(currentBase);

  // Tier 1: Neither track ID nor normalized base title appeared in last 50
  let pool = allOther.filter(({ id }) => {
    if (blockedIds.has(id)) return false;
    const t = tracksById.get(id);
    if (!t) return true;
    const base = getNormalizedBaseTitle(t);
    return !base || !blockedBases.has(base);
  });

  // Tier 2: Gradually shrink history window when library/queue has < 50 unique songs
  if (pool.length === 0) {
    const halfWindow = Math.max(1, Math.floor(Math.min(windowSize, allOther.length) * 0.5));
    const halfIds = new Set(recentTrackIds.slice(0, halfWindow));
    const halfBases = new Set(recentBaseTitles.slice(0, halfWindow));
    if (currentBase) halfBases.add(currentBase);
    pool = allOther.filter(({ id }) => {
      if (halfIds.has(id)) return false;
      const t = tracksById.get(id);
      if (!t) return true;
      const base = getNormalizedBaseTitle(t);
      return !base || !halfBases.has(base);
    });
  }

  // Tier 3: Avoid repeating the exact same base song as current track if any other exists
  if (pool.length === 0) {
    pool = allOther.filter(({ id }) => {
      const t = tracksById.get(id);
      if (!t || !currentBase) return true;
      return getNormalizedBaseTitle(t) !== currentBase;
    });
  }

  // Tier 4: Fallback to any other track
  if (pool.length === 0) {
    pool = allOther;
  }

  if (!favorRareGems) {
    return pool[Math.floor(rng() * pool.length)]?.idx ?? allOther[0]!.idx;
  }

  // Rare-gem inverse playCount weighting: unplayed=1.0, 1 play=0.38, 5 plays=0.11, 10 plays=0.06
  const weights = pool.map(({ id }) => {
    const plays = tracksById.get(id)?.playCount ?? 0;
    return 1 / (1 + Math.max(0, plays) * 1.6);
  });
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) {
    return pool[Math.floor(rng() * pool.length)]?.idx ?? allOther[0]!.idx;
  }

  let pick = rng() * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    pick -= weights[i]!;
    if (pick <= 0) return pool[i]!.idx;
  }
  return pool[pool.length - 1]!.idx;
}
