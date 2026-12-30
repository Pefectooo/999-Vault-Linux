/**
 * Neutral shared GPU mutex preventing circular imports between
 * `electron/aiStems.ts`, `electron/lyricSyncService.ts`, and `electron/clipVideoExporter.ts`.
 *
 * Guarantees single-owner GPU access (ROCm / CUDA / VAAPI) with unconditional `finally` release.
 */

export type GpuLockOwner = 'ai-stems' | 'word-sync' | 'video-export';

interface LockState {
  owner: GpuLockOwner;
  token: string;
  acquiredAt: number;
}

let activeLock: LockState | null = null;
let tokenCounter = 0;

function nextToken(owner: GpuLockOwner): string {
  tokenCounter += 1;
  return `${owner}-${Date.now()}-${tokenCounter}`;
}

export function tryAcquireGpuLock(owner: GpuLockOwner, token?: string): boolean {
  if (activeLock) {
    if (token && activeLock.owner === owner && activeLock.token === token) {
      return true;
    }
    return false;
  }
  activeLock = {
    owner,
    token: token || nextToken(owner),
    acquiredAt: Date.now(),
  };
  return true;
}

export function releaseGpuLock(owner: GpuLockOwner, token?: string): void {
  if (!activeLock) return;
  if (activeLock.owner !== owner) return;
  if (token && activeLock.token !== token) return;
  activeLock = null;
}

export function getGpuLockOwner(): GpuLockOwner | null {
  return activeLock ? activeLock.owner : null;
}

export function isGpuBusy(): boolean {
  return activeLock !== null;
}

export async function withGpuLock<T>(
  owner: GpuLockOwner,
  fn: () => Promise<T>
): Promise<{ acquired: true; value: T } | { acquired: false; owner: GpuLockOwner }> {
  const token = nextToken(owner);
  if (!tryAcquireGpuLock(owner, token)) {
    return {
      acquired: false,
      owner: activeLock?.owner ?? owner,
    };
  }
  try {
    const value = await fn();
    return { acquired: true, value };
  } finally {
    releaseGpuLock(owner, token);
  }
}

export function resetGpuLockForTests(): void {
  activeLock = null;
}
