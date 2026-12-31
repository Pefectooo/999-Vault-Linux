/**
 * Neutral shared GPU mutex preventing circular imports between
 * `electron/aiStems.ts`, `electron/lyricSyncService.ts`, and `electron/clipVideoExporter.ts`.
 *
 * Guarantees single-owner GPU access (ROCm / CUDA / VAAPI) with unconditional `finally` release.
 */

// =========================================================================
//  ONE GPU JOB AT A TIME. JUST. ONE.
// =========================================================================
//  Ignore this lock and watch PyTorch, Chromium, and ROCm immediately
//  launch a glorious bare-knuckle street fight over VRAM until the whole
//  desktop politely gives up the ghost and black-screens.
// =========================================================================

export type GpuLockOwner = 'ai-stems' | 'word-sync' | 'video-export';
export type GpuLockChangeListener = (owner: GpuLockOwner | null) => void;

interface LockState {
  owner: GpuLockOwner;
  token: string;
  acquiredAt: number;
}

let activeLock: LockState | null = null;
let tokenCounter = 0;
const listeners = new Set<GpuLockChangeListener>();

function notifyGpuLockListeners(owner: GpuLockOwner | null): void {
  for (const fn of Array.from(listeners)) {
    try {
      fn(owner);
    } catch {
      // Never let one subscriber break GPU lock notifications
    }
  }
}

export function subscribeGpuLockChange(listener: GpuLockChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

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
  notifyGpuLockListeners(activeLock.owner);
  return true;
}

export function releaseGpuLock(owner: GpuLockOwner, token?: string): void {
  if (!activeLock) return;
  if (activeLock.owner !== owner) return;
  if (token && activeLock.token !== token) return;
  activeLock = null;
  notifyGpuLockListeners(null);
}

export function getGpuLockOwner(): GpuLockOwner | null {
  return activeLock ? activeLock.owner : null;
}

export function isGpuBusy(): boolean {
  return activeLock !== null;
}

// ALWAYS release inside `finally`. A leaked GPU lock turns the entire
// batch queue into an eternal purgatory where every track waits forever
// for a dead process that clocked out twenty minutes ago.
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
  listeners.clear();
}
