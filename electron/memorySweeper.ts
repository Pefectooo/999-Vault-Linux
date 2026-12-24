import { app } from 'electron';
import { getCacheStats, pruneAllCaches } from './diskCache.js';
import type { MemoryStats, SweepResult } from './types.js';

let lastSweepAt: number | null = null;

function toMB(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10;
}

export async function collectMemoryStats(): Promise<MemoryStats> {
  const mem = process.memoryUsage();
  const appMetrics = app.getAppMetrics();
  const processBreakdown = appMetrics.map((m) => ({
    type: m.type,
    pid: m.pid,
    workingSetMB: Math.round((m.memory.workingSetSize / 1024) * 10) / 10,
  }));
  const totalWorkingSetMB = Math.round(
    processBreakdown.reduce((sum, p) => sum + p.workingSetMB, 0) * 10
  ) / 10;

  const diskCache = await getCacheStats();
  const gcExposed = typeof globalThis.gc === 'function';

  return {
    timestamp: Date.now(),
    mainRssMB: toMB(mem.rss),
    mainHeapUsedMB: toMB(mem.heapUsed),
    mainHeapTotalMB: toMB(mem.heapTotal),
    mainExternalMB: toMB(mem.external),
    totalWorkingSetMB,
    processBreakdown,
    gcExposed,
    diskCache,
    lastSweepAt,
  };
}

export async function performMemorySweep(): Promise<SweepResult> {
  const before = await collectMemoryStats();
  const freedDiskBytes = await pruneAllCaches(true);

  if (typeof globalThis.gc === 'function') {
    try {
      globalThis.gc();
    } catch {
      // ignore
    }
  }

  lastSweepAt = Date.now();
  const after = await collectMemoryStats();
  const freedMainMB = Math.max(0, Math.round((before.totalWorkingSetMB - after.totalWorkingSetMB) * 10) / 10);

  return {
    timestamp: lastSweepAt,
    freedMainMB,
    freedDiskBytes,
    before,
    after,
  };
}
