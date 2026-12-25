import type { PlaybackSessionSnapshot } from '../types';

export function sanitizeSessionSnapshot(
  raw: unknown,
  validTrackIds: Set<string>
): PlaybackSessionSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const snap = raw as Partial<PlaybackSessionSnapshot>;
  const rawQueue = Array.isArray(snap.queueIds)
    ? snap.queueIds.filter((id): id is string => typeof id === 'string' && validTrackIds.has(id))
    : [];
  const trackId =
    typeof snap.trackId === 'string' && validTrackIds.has(snap.trackId)
      ? snap.trackId
      : rawQueue[0] ?? null;
  if (!trackId) return null;

  const queueIds = rawQueue.includes(trackId) ? rawQueue : [trackId, ...rawQueue];
  const queueIndex = Math.max(0, queueIds.indexOf(trackId));
  const positionSeconds =
    typeof snap.positionSeconds === 'number' &&
    Number.isFinite(snap.positionSeconds) &&
    snap.positionSeconds >= 0
      ? snap.positionSeconds
      : 0;
  const repeat: 'off' | 'all' | 'one' =
    snap.repeat === 'one' || snap.repeat === 'all' ? snap.repeat : 'off';

  return {
    trackId,
    positionSeconds,
    queueIds: queueIds.slice(0, 2000),
    queueIndex,
    shuffle: Boolean(snap.shuffle),
    repeat,
    activeStationId: typeof snap.activeStationId === 'string' ? snap.activeStationId : null,
    savedAt: typeof snap.savedAt === 'number' ? snap.savedAt : Date.now(),
  };
}
