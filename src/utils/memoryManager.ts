export interface SweepableCache {
  name: string;
  size: () => number;
  bytes: () => number;
  prune: (aggressive: boolean) => number;
}

class ObjectUrlRegistry {
  private byOwner = new Map<string, string>();
  private refUrls = new Set<string>();

  register(ownerKey: string, blobOrFile: Blob): string {
    this.release(ownerKey);
    const url = URL.createObjectURL(blobOrFile);
    this.byOwner.set(ownerKey, url);
    this.refUrls.add(url);
    return url;
  }

  track(ownerKey: string, existingObjectUrl: string): void {
    if (!existingObjectUrl.startsWith('blob:')) return;
    this.release(ownerKey);
    this.byOwner.set(ownerKey, existingObjectUrl);
    this.refUrls.add(existingObjectUrl);
  }

  release(ownerKey: string): void {
    const existing = this.byOwner.get(ownerKey);
    if (!existing) return;
    this.byOwner.delete(ownerKey);
    if (this.refUrls.has(existing)) {
      this.refUrls.delete(existing);
      try {
        URL.revokeObjectURL(existing);
      } catch {
        // ignore invalid url
      }
    }
  }

  releaseAll(): number {
    const count = this.refUrls.size;
    for (const url of this.refUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
    this.byOwner.clear();
    this.refUrls.clear();
    return count;
  }

  get count(): number {
    return this.refUrls.size;
  }
}

export const objectUrlRegistry = new ObjectUrlRegistry();

const registeredCaches = new Map<string, SweepableCache>();
let sweepIntervalId: number | null = null;
let idleTimeoutId: number | null = null;
let cleanupCallbacks = new Set<() => void>();

export function registerCache(cache: SweepableCache): () => void {
  registeredCaches.set(cache.name, cache);
  return () => registeredCaches.delete(cache.name);
}

export function registerCleanupHook(fn: () => void): () => void {
  cleanupCallbacks.add(fn);
  return () => cleanupCallbacks.delete(fn);
}

export function getRegisteredCacheSummary(): Array<{ name: string; entries: number; bytes: number }> {
  return Array.from(registeredCaches.values()).map((c) => ({
    name: c.name,
    entries: c.size(),
    bytes: c.bytes(),
  }));
}

export function getRendererHeapMB(): number | null {
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
  };
  if (perf.memory) {
    return Math.round((perf.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
  }
  return null;
}

export function runRendererMemorySweep(
  aggressive = false,
  skipGc = false
): { evictedEntries: number; revokedUrls: number } {
  let evictedEntries = 0;
  for (const cache of registeredCaches.values()) {
    evictedEntries += cache.prune(aggressive);
  }
  for (const hook of cleanupCallbacks) {
    try {
      hook();
    } catch {
      // ignore
    }
  }
  const revokedUrls = aggressive ? objectUrlRegistry.releaseAll() : 0;

  if (!skipGc) {
    const maybeGc = (globalThis as { gc?: () => void }).gc;
    if (typeof maybeGc === 'function') {
      try {
        maybeGc();
      } catch {
        // ignore
      }
    }
  }

  return { evictedEntries, revokedUrls };
}

export function configurePeriodicGc(intervalMinutes: number, onSweep: (aggressive: boolean) => void): void {
  if (sweepIntervalId !== null) {
    window.clearInterval(sweepIntervalId);
    sweepIntervalId = null;
  }
  if (intervalMinutes <= 0) return;
  sweepIntervalId = window.setInterval(() => {
    onSweep(false);
  }, intervalMinutes * 60 * 1000);
}

export function scheduleIdleGc(isPlaying: boolean, onSweep: (aggressive: boolean) => void): void {
  if (idleTimeoutId !== null) {
    window.clearTimeout(idleTimeoutId);
    idleTimeoutId = null;
  }
  if (isPlaying) return;
  idleTimeoutId = window.setTimeout(() => {
    onSweep(false);
  }, 2 * 60 * 1000);
}
