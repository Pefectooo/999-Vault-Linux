import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { getCacheDir } from './storage.js';
import type { DiskCacheStats } from './types.js';

export type CacheNamespace = 'covers' | 'api' | 'waveforms';

const CAPS: Record<CacheNamespace, number> = {
  covers: 200 * 1024 * 1024, // 200 MB
  api: 50 * 1024 * 1024,     // 50 MB
  waveforms: 20 * 1024 * 1024, // 20 MB
};

interface CachedApiEntry {
  etag: string | null;
  expiresAt: number;
  storedAt: number;
  contentType: string;
  body: string;
}

function safeKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function hashKey(input: string): string {
  return crypto.createHash('sha1').update(input).digest('hex');
}

export function getCacheNamespaceDir(ns: CacheNamespace): string {
  return path.join(getCacheDir(), ns);
}

export function getCacheFilePath(ns: CacheNamespace, key: string): string {
  return path.join(getCacheNamespaceDir(ns), safeKey(key));
}

async function listFilesSortedOldest(dir: string): Promise<Array<{ filePath: string; size: number; touchMs: number }>> {
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return [];
  }
  const items: Array<{ filePath: string; size: number; touchMs: number }> = [];
  for (const name of entries) {
    const filePath = path.join(dir, name);
    try {
      const st = await fs.stat(filePath);
      if (st.isFile()) {
        items.push({ filePath, size: st.size, touchMs: Math.max(st.atimeMs, st.mtimeMs) });
      }
    } catch {
      // ignore disappeared file
    }
  }
  items.sort((a, b) => a.touchMs - b.touchMs);
  return items;
}

export async function pruneNamespace(ns: CacheNamespace, targetBytes?: number): Promise<number> {
  const maxBytes = targetBytes ?? CAPS[ns];
  const dir = getCacheNamespaceDir(ns);
  const files = await listFilesSortedOldest(dir);
  let total = files.reduce((acc, f) => acc + f.size, 0);
  let freed = 0;

  for (const f of files) {
    if (total <= maxBytes) break;
    try {
      await fs.unlink(f.filePath);
      total -= f.size;
      freed += f.size;
    } catch {
      // ignore
    }
  }
  return freed;
}

export async function pruneAllCaches(aggressive = false): Promise<number> {
  const factor = aggressive ? 0.75 : 1.0;
  const results = await Promise.all([
    pruneNamespace('covers', Math.floor(CAPS.covers * factor)),
    pruneNamespace('api', Math.floor(CAPS.api * factor)),
    pruneNamespace('waveforms', Math.floor(CAPS.waveforms * factor)),
  ]);
  return results.reduce((a, b) => a + b, 0);
}

export async function getCacheStats(): Promise<DiskCacheStats> {
  const namespaces: CacheNamespace[] = ['covers', 'api', 'waveforms'];
  const statsMap: Record<CacheNamespace, { bytes: number; count: number }> = {
    covers: { bytes: 0, count: 0 },
    api: { bytes: 0, count: 0 },
    waveforms: { bytes: 0, count: 0 },
  };
  await Promise.all(
    namespaces.map(async (ns) => {
      const files = await listFilesSortedOldest(getCacheNamespaceDir(ns));
      statsMap[ns] = {
        bytes: files.reduce((acc, f) => acc + f.size, 0),
        count: files.length,
      };
    })
  );
  return {
    coversBytes: statsMap.covers.bytes,
    coversCount: statsMap.covers.count,
    coversMaxBytes: CAPS.covers,
    apiBytes: statsMap.api.bytes,
    apiCount: statsMap.api.count,
    apiMaxBytes: CAPS.api,
    waveformsBytes: statsMap.waveforms.bytes,
    waveformsCount: statsMap.waveforms.count,
    waveformsMaxBytes: CAPS.waveforms,
    totalBytes: statsMap.covers.bytes + statsMap.api.bytes + statsMap.waveforms.bytes,
  };
}

export async function saveCoverBuffer(buffer: Buffer, ext = 'jpg', customKey?: string): Promise<string> {
  const normalizedExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'jpg';
  const digest = customKey ?? crypto.createHash('sha1').update(buffer).digest('hex');
  const cacheKey = `${digest}.${normalizedExt}`;
  const dir = getCacheNamespaceDir('covers');
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, safeKey(cacheKey));
  try {
    await fs.access(filePath);
    const now = new Date();
    await fs.utimes(filePath, now, now).catch(() => {});
  } catch {
    const tmp = `${filePath}.tmp`;
    await fs.writeFile(tmp, buffer);
    await fs.rename(tmp, filePath);
    void pruneNamespace('covers');
  }
  return cacheKey;
}

export async function resolveCoverFilePath(cacheKey: string): Promise<string | null> {
  if (!cacheKey || cacheKey.includes('..') || cacheKey.includes('/')) return null;
  const filePath = path.join(getCacheNamespaceDir('covers'), safeKey(cacheKey));
  try {
    const st = await fs.stat(filePath);
    if (!st.isFile()) return null;
    const now = new Date();
    fs.utimes(filePath, now, now).catch(() => {});
    return filePath;
  } catch {
    return null;
  }
}

export async function readApiCache(url: string): Promise<CachedApiEntry | null> {
  const filePath = getCacheFilePath('api', `${hashKey(url)}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as CachedApiEntry;
    const now = new Date();
    fs.utimes(filePath, now, now).catch(() => {});
    return parsed;
  } catch {
    return null;
  }
}

export async function writeApiCache(url: string, entry: CachedApiEntry): Promise<void> {
  const dir = getCacheNamespaceDir('api');
  await fs.mkdir(dir, { recursive: true });
  const filePath = getCacheFilePath('api', `${hashKey(url)}.json`);
  const tmp = `${filePath}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(entry), 'utf8');
  await fs.rename(tmp, filePath);
  void pruneNamespace('api');
}

export async function readWaveformCache(trackId: string, mtimeMs: number): Promise<number[] | null> {
  const key = `${hashKey(`${trackId}:${mtimeMs}`)}.wf`;
  const filePath = getCacheFilePath('waveforms', key);
  try {
    const buf = await fs.readFile(filePath);
    if (buf.length === 0) return null;
    return Array.from(buf, (b) => b / 255);
  } catch {
    return null;
  }
}

export async function writeWaveformCache(trackId: string, mtimeMs: number, peaks: number[]): Promise<void> {
  const dir = getCacheNamespaceDir('waveforms');
  await fs.mkdir(dir, { recursive: true });
  const key = `${hashKey(`${trackId}:${mtimeMs}`)}.wf`;
  const filePath = getCacheFilePath('waveforms', key);
  const clamped = Buffer.from(peaks.map((v) => Math.max(0, Math.min(255, Math.round(v * 255)))));
  await fs.writeFile(filePath, clamped);
  void pruneNamespace('waveforms');
}
