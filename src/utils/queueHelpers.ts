import type { AudioTrack } from '../types';
import { getNormalizedBaseTitle } from './versionGrouping';
import { pickBestAutoMixCandidate, scoreAutoMixPair, type AutoMixPairScore } from './harmonicMix';

export interface AuthoritativeUpNextItem {
  track: AudioTrack;
  origin: 'resume' | 'queued' | 'repeat';
  queueIdx: number;
  forwardIdx?: number;
  position: number;
}

export function moveQueueItemInArray(
  queueIds: string[],
  queueIndex: number,
  from: number,
  to: number
): { queueIds: string[]; queueIndex: number } {
  if (
    from === to ||
    from < 0 ||
    from >= queueIds.length ||
    to < 0 ||
    to >= queueIds.length
  ) {
    return { queueIds, queueIndex };
  }
  const next = [...queueIds];
  const [moved] = next.splice(from, 1);
  if (!moved) return { queueIds, queueIndex };
  next.splice(to, 0, moved);

  let nextIdx = queueIndex;
  if (queueIndex === from) {
    nextIdx = to;
  } else if (from < queueIndex && to >= queueIndex) {
    nextIdx -= 1;
  } else if (from > queueIndex && to <= queueIndex) {
    nextIdx += 1;
  }
  return { queueIds: next, queueIndex: nextIdx };
}

export function moveQueueItemToNext(
  queueIds: string[],
  queueIndex: number,
  from: number
): { queueIds: string[]; queueIndex: number } {
  if (from < 0 || from >= queueIds.length || from === queueIndex) {
    return { queueIds, queueIndex };
  }
  const target = from < queueIndex ? queueIndex : Math.min(queueIds.length - 1, queueIndex + 1);
  return moveQueueItemInArray(queueIds, queueIndex, from, target);
}

// Actual Fisher-Yates shuffle on everything strictly AFTER `queueIndex`.
// If you replace this with `.sort(() => Math.random() - 0.5)`, I will
// personally haunt your pull requests until the end of time.
export function shuffleRemainingQueueIds(
  queueIds: string[],
  queueIndex: number,
  rng: () => number = Math.random
): string[] {
  const splitAt = Math.max(0, queueIndex + 1);
  if (splitAt >= queueIds.length - 1) return [...queueIds];
  const prefix = queueIds.slice(0, splitAt);
  const rest = queueIds.slice(splitAt);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = rest[i]!;
    rest[i] = rest[j]!;
    rest[j] = tmp;
  }
  return [...prefix, ...rest];
}

// Keep the currently playing track pinned at slot 0 as the anchor so toggling
// smart shuffle mid-chorus doesn't yeet the active index off into Narnia.
/**
 * Materializes a smart-shuffled playback queue anchored on the currently playing track
 * at index 0, spacing out alternate versions of the same base song title and optionally
 * biasing rare/unplayed gems toward earlier slots.
 */
export function buildSmartShuffledQueueIds(
  queueIds: string[],
  currentIndex: number,
  tracksById: Map<string, AudioTrack>,
  opts?: { favorRareGems?: boolean; rng?: () => number }
): { queueIds: string[]; queueIndex: number } {
  const n = queueIds.length;
  if (n <= 1) {
    return { queueIds: [...queueIds], queueIndex: n === 1 ? 0 : -1 };
  }

  const rng = opts?.rng ?? Math.random;
  const favorRareGems = Boolean(opts?.favorRareGems);
  const safeIdx = currentIndex >= 0 && currentIndex < n ? currentIndex : 0;
  const anchorId = queueIds[safeIdx]!;
  const anchorTrack = tracksById.get(anchorId);
  const anchorBase = anchorTrack ? getNormalizedBaseTitle(anchorTrack) : '';

  const pool = queueIds.filter((_, idx) => idx !== safeIdx);

  // Initial randomized ordering (weighted if favorRareGems is enabled)
  let remaining: string[];
  if (favorRareGems) {
    remaining = [...pool]
      .map((id) => {
        const plays = tracksById.get(id)?.playCount ?? 0;
        const weight = 1 / (1 + Math.max(0, plays) * 1.6);
        const key = Math.pow(Math.max(1e-6, rng()), 1 / weight);
        return { id, key };
      })
      .sort((a, b) => b.key - a.key)
      .map((item) => item.id);
  } else {
    remaining = [...pool];
    for (let i = remaining.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = remaining[i]!;
      remaining[i] = remaining[j]!;
      remaining[j] = tmp;
    }
  }

  // Spacing pass: avoid placing two tracks with the same normalized base title back-to-back
  const spaced: string[] = [];
  let prevBase = anchorBase;
  const pending = [...remaining];

  while (pending.length > 0) {
    let pickIdx = 0;
    if (prevBase) {
      const altIdx = pending.findIndex((id) => {
        const t = tracksById.get(id);
        return !t || getNormalizedBaseTitle(t) !== prevBase;
      });
      if (altIdx >= 0) pickIdx = altIdx;
    }
    const [chosen] = pending.splice(pickIdx, 1);
    if (!chosen) break;
    spaced.push(chosen);
    const chosenTrack = tracksById.get(chosen);
    prevBase = chosenTrack ? getNormalizedBaseTitle(chosenTrack) : '';
  }

  return {
    queueIds: [anchorId, ...spaced],
    queueIndex: 0,
  };
}

/**
 * Restores the unshuffled queue order anchored on the currently playing track while
 * preserving any tracks manually added after the current track during shuffle mode.
 */
export function restoreUnshuffledQueueIds(
  originalQueueIds: string[],
  currentQueueIds: string[],
  currentIndex: number,
  currentTrackId: string | null
): { queueIds: string[]; queueIndex: number } {
  if (originalQueueIds.length === 0) {
    return { queueIds: [...currentQueueIds], queueIndex: currentIndex };
  }

  const origSet = new Set(originalQueueIds);
  const manualExtras: string[] = [];
  const startAfter = Math.max(0, currentIndex + 1);
  for (let i = startAfter; i < currentQueueIds.length; i++) {
    const id = currentQueueIds[i]!;
    if (!origSet.has(id)) {
      manualExtras.push(id);
    }
  }

  const restored = [...originalQueueIds];
  let anchorIdx = currentTrackId ? restored.indexOf(currentTrackId) : -1;
  if (anchorIdx < 0 && currentTrackId) {
    restored.unshift(currentTrackId);
    anchorIdx = 0;
  }

  if (manualExtras.length > 0) {
    restored.splice(anchorIdx + 1, 0, ...manualExtras);
  }

  return {
    queueIds: restored,
    queueIndex: restored.length > 0 ? Math.max(0, anchorIdx) : -1,
  };
}

/**
 * When Auto-Mix DJ is active, promotes the best Camelot Key + BPM harmonic match
 * directly into slot `queueIndex + 1` so Up Next UIs always display the exact song
 * Auto-Mix will transition into.
 */
export function promoteAutoMixNextInQueue(
  queueIds: string[],
  queueIndex: number,
  currentTrack: AudioTrack | undefined,
  tracksById: Map<string, AudioTrack>
): {
  queueIds: string[];
  promotedTrack: AudioTrack | null;
  pair: AutoMixPairScore | null;
} {
  if (!currentTrack || queueIndex < 0 || queueIndex + 1 >= queueIds.length) {
    return { queueIds, promotedTrack: null, pair: null };
  }

  const upcoming: Array<{ track: AudioTrack; queueIdx: number }> = [];
  for (let i = queueIndex + 1; i < queueIds.length; i++) {
    const cand = tracksById.get(queueIds[i] ?? '');
    if (cand && cand.id !== currentTrack.id) {
      upcoming.push({ track: cand, queueIdx: i });
    }
  }
  if (upcoming.length === 0) {
    return { queueIds, promotedTrack: null, pair: null };
  }

  const best = pickBestAutoMixCandidate(currentTrack, upcoming);
  if (!best) {
    return { queueIds, promotedTrack: null, pair: null };
  }

  if (best.queueIdx === queueIndex + 1) {
    return { queueIds, promotedTrack: best.track, pair: best.pair };
  }

  const reordered = [...queueIds];
  const [pickedId] = reordered.splice(best.queueIdx, 1);
  const insertPos = Math.min(reordered.length, queueIndex + 1);
  reordered.splice(insertPos, 0, pickedId!);
  return { queueIds: reordered, promotedTrack: best.track, pair: best.pair };
}

/**
 * Picks fresh tracks from the local Vault library to automatically extend the queue
 * when Auto-Refill is enabled and the user approaches the end of their current queue.
 */
export function pickAutoRefillTrackIds(
  allTracks: AudioTrack[],
  currentTrack: AudioTrack | undefined,
  existingQueueIds: string[],
  historyIds: string[],
  count = 10,
  rng: () => number = Math.random
): string[] {
  if (allTracks.length === 0 || count <= 0) return [];

  const inQueue = new Set(existingQueueIds);
  const recentHistory = new Set(historyIds.slice(0, 40));
  const currentBase = currentTrack ? getNormalizedBaseTitle(currentTrack) : '';

  let candidates = allTracks.filter((t) => !inQueue.has(t.id) && !recentHistory.has(t.id));
  if (candidates.length < count) {
    candidates = allTracks.filter((t) => !inQueue.has(t.id));
  }
  if (candidates.length === 0) {
    candidates = allTracks.filter((t) => t.id !== currentTrack?.id);
  }
  if (candidates.length === 0) return [];

  const scored = candidates.map((cand) => {
    let score = rng() * 18;
    if (currentTrack) {
      if (cand.eraCode && currentTrack.eraCode && cand.eraCode === currentTrack.eraCode) {
        score += 24;
      }
      if (cand.status && currentTrack.status && cand.status === currentTrack.status) {
        score += 6;
      }
      const mix = scoreAutoMixPair(currentTrack, cand);
      score += (mix.score / 100) * 28;
    }
    if (cand.isFavorite) score += 10;
    if ((cand.playCount ?? 0) === 0) score += 9;
    return { track: cand, score };
  });

  scored.sort((a, b) => b.score - a.score);

  const picked: string[] = [];
  const usedBases = new Set<string>(currentBase ? [currentBase] : []);

  for (const item of scored) {
    if (picked.length >= count) break;
    const base = getNormalizedBaseTitle(item.track);
    if (base && usedBases.has(base)) continue;
    picked.push(item.track.id);
    if (base) usedBases.add(base);
  }

  // Fill remaining slots if library is small and all bases were already seen
  if (picked.length < count) {
    const pickedSet = new Set(picked);
    for (const item of scored) {
      if (picked.length >= count) break;
      if (pickedSet.has(item.track.id)) continue;
      picked.push(item.track.id);
      pickedSet.add(item.track.id);
    }
  }

  return picked;
}

/**
 * Single authoritative Up Next selector shared by Playback Queue Drawer, Fullscreen Karaoke
 * Up Next tab, Lyrics Sidebar Up Next tab, and the playback engine so every surface displays
 * the exact next song that will actually play.
 */
export function buildAuthoritativeUpNext(params: {
  queueIds: string[];
  queueIndex: number;
  forwardIds: string[];
  repeat: 'off' | 'all' | 'one';
  tracksById: Map<string, AudioTrack>;
  maxItems?: number;
}): AuthoritativeUpNextItem[] {
  const { queueIds, queueIndex, forwardIds, repeat, tracksById, maxItems = 500 } = params;
  const result: AuthoritativeUpNextItem[] = [];
  let pos = 1;

  // 1. Forward stack (when user pressed Previous, Next steps forward through these first)
  let lastResumeQueueIdx = -1;
  for (let i = 0; i < forwardIds.length && result.length < maxItems; i++) {
    const id = forwardIds[i];
    if (!id) continue;
    const track = tracksById.get(id);
    if (!track) continue;
    const qIdx = queueIds.indexOf(id);
    if (qIdx >= 0) lastResumeQueueIdx = qIdx;
    result.push({
      track,
      origin: 'resume',
      queueIdx: qIdx,
      forwardIdx: i,
      position: pos++,
    });
  }

  // 2. Remaining materialized queue tracks after the active anchor
  const startIdx = lastResumeQueueIdx >= 0 ? lastResumeQueueIdx + 1 : queueIndex + 1;
  for (let i = Math.max(0, startIdx); i < queueIds.length && result.length < maxItems; i++) {
    if (i === queueIndex && lastResumeQueueIdx < 0) continue;
    const id = queueIds[i];
    if (!id) continue;
    const track = tracksById.get(id);
    if (!track) continue;
    result.push({
      track,
      origin: 'queued',
      queueIdx: i,
      position: pos++,
    });
  }

  // 3. Repeat-All wrap preview so user can see what loops around after the tail
  if (repeat === 'all' && queueIds.length > 1 && result.length < maxItems) {
    const wrapLimit = Math.max(0, Math.min(queueIndex, queueIds.length - 1));
    for (let i = 0; i <= wrapLimit && result.length < maxItems; i++) {
      const id = queueIds[i];
      if (!id) continue;
      if (i === queueIndex && queueIds.length === 1) continue;
      const track = tracksById.get(id);
      if (!track) continue;
      result.push({
        track,
        origin: 'repeat',
        queueIdx: i,
        position: pos++,
      });
    }
  }

  return result;
}
