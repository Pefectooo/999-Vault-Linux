import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { getLyricsDir } from './storage.js';
import { isPathAllowed } from './protocol.js';
import {
  extractLyricMoodFeatures,
  MOOD_CLASSIFIER_VERSION,
} from '../src/audio/radioMoodClassifier.js';
import type {
  LyricMoodFeatureVector,
  RadioMoodIndexEntry,
  RadioMoodScanProgress,
  RadioMoodScanTrackInput,
} from './types.js';

interface PersistedMoodIndexFile {
  version: number;
  updatedAt: number;
  entries: Record<string, RadioMoodIndexEntry>;
}

export function getRadioMoodIndexCachePath(customCacheDir?: string): string {
  if (customCacheDir && customCacheDir.trim().length > 0) {
    return path.join(path.resolve(customCacheDir), 'radio-mood-index.json');
  }
  const xdgCache = process.env.XDG_CACHE_HOME?.trim();
  const base = xdgCache && xdgCache.length > 0 ? xdgCache : path.join(os.homedir(), '.cache');
  return path.join(base, '999-vault', 'radio-mood-index.json');
}

function safeLyricsKey(trackId: string): string {
  return trackId.replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function readCacheFile(cachePath: string): Promise<Record<string, RadioMoodIndexEntry>> {
  try {
    const raw = await fs.readFile(cachePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedMoodIndexFile>;
    if (
      parsed &&
      parsed.version === MOOD_CLASSIFIER_VERSION &&
      parsed.entries &&
      typeof parsed.entries === 'object'
    ) {
      return parsed.entries;
    }
  } catch {
    // Missing or outdated cache — rebuild smoothly
  }
  return {};
}

async function writeCacheFileAtomic(
  cachePath: string,
  entries: Record<string, RadioMoodIndexEntry>
): Promise<void> {
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
  const doc: PersistedMoodIndexFile = {
    version: MOOD_CLASSIFIER_VERSION,
    updatedAt: Date.now(),
    entries,
  };
  await fs.writeFile(tmpPath, JSON.stringify(doc), 'utf8');
  await fs.rename(tmpPath, cachePath);
}

async function resolveReadableLrcForTrack(
  track: RadioMoodScanTrackInput,
  lyricsDir: string,
  allowPathFn: (p: string) => boolean
): Promise<{ filePath: string; mtimeMs: number; sizeBytes: number } | null> {
  // 1. Check sidecar .lrc next to audio file (strictly read-only + allowlisted)
  if (track.lrcPath && typeof track.lrcPath === 'string' && allowPathFn(track.lrcPath)) {
    try {
      const st = await fs.stat(track.lrcPath);
      if (st.isFile() && st.size > 0 && st.size <= 2 * 1024 * 1024) {
        return { filePath: track.lrcPath, mtimeMs: Math.round(st.mtimeMs), sizeBytes: st.size };
      }
    } catch {
      // Fall through to vault lyrics dir
    }
  }

  // 2. Check vault lyrics dir (<config>/lyrics/<trackId>.lrc)
  const vaultLrc = path.join(lyricsDir, `${safeLyricsKey(track.id)}.lrc`);
  try {
    const st = await fs.stat(vaultLrc);
    if (st.isFile() && st.size > 0 && st.size <= 2 * 1024 * 1024) {
      return { filePath: vaultLrc, mtimeMs: Math.round(st.mtimeMs), sizeBytes: st.size };
    }
  } catch {
    // No lyrics file on disk
  }

  return null;
}

export interface ScanMoodIndexOptions {
  tracks: RadioMoodScanTrackInput[];
  cachePath?: string;
  lyricsDir?: string;
  allowPathFn?: (p: string) => boolean;
  onProgress?: (progress: RadioMoodScanProgress) => void;
  batchSize?: number;
}

/**
 * Non-blocking, batched read-only lyric feature scanner for Mood Radio.
 * Reuses cached feature vectors whenever `(trackId, mtimeMs, sizeBytes, MOOD_CLASSIFIER_VERSION)` match,
 * yields to the event loop between batches, and writes ONLY compact derived numeric features into
 * `~/.cache/999-vault/radio-mood-index.json` (never touching `.lrc` files or `vault-db.json`).
 */
export async function scanRadioMoodLyricIndex(
  options: ScanMoodIndexOptions
): Promise<{
  classifierVersion: number;
  featuresByTrackId: Record<string, LyricMoodFeatureVector>;
  lyricsFound: number;
  reusedFromCache: number;
  newlyAnalyzed: number;
}> {
  const tracks = Array.isArray(options.tracks) ? options.tracks : [];
  const cachePath = options.cachePath ?? getRadioMoodIndexCachePath();
  const lyricsDir = options.lyricsDir ?? getLyricsDir();
  const allowPathFn = options.allowPathFn ?? isPathAllowed;
  const batchSize = Math.max(8, Math.min(64, options.batchSize ?? 24));

  const cachedEntries = await readCacheFile(cachePath);
  const nextEntries: Record<string, RadioMoodIndexEntry> = {};
  const featuresByTrackId: Record<string, LyricMoodFeatureVector> = {};

  let scanned = 0;
  let lyricsFound = 0;
  let reusedFromCache = 0;
  let newlyAnalyzed = 0;
  let dirty = false;
  let lastProgressEmit = 0;

  const total = tracks.length;
  options.onProgress?.({ phase: 'scanning', scanned: 0, total, lyricsFound: 0 });

  for (let i = 0; i < total; i += batchSize) {
    const slice = tracks.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (track) => {
        if (!track || typeof track.id !== 'string' || !track.id) return;
        const resolved = await resolveReadableLrcForTrack(track, lyricsDir, allowPathFn);
        if (!resolved) return;

        lyricsFound += 1;
        const prev = cachedEntries[track.id];
        if (
          prev &&
          prev.classifierVersion === MOOD_CLASSIFIER_VERSION &&
          prev.mtimeMs === resolved.mtimeMs &&
          prev.sizeBytes === resolved.sizeBytes &&
          prev.features
        ) {
          nextEntries[track.id] = prev;
          featuresByTrackId[track.id] = prev.features;
          reusedFromCache += 1;
          return;
        }

        try {
          const content = await fs.readFile(resolved.filePath, 'utf8');
          const features = extractLyricMoodFeatures(content);
          const entry: RadioMoodIndexEntry = {
            trackId: track.id,
            mtimeMs: resolved.mtimeMs,
            sizeBytes: resolved.sizeBytes,
            classifierVersion: MOOD_CLASSIFIER_VERSION,
            features,
          };
          nextEntries[track.id] = entry;
          featuresByTrackId[track.id] = features;
          newlyAnalyzed += 1;
          dirty = true;
        } catch {
          // Ignore single unreadable .lrc file
        }
      })
    );

    scanned = Math.min(total, i + slice.length);
    const now = Date.now();
    if (now - lastProgressEmit >= 110 || scanned === total) {
      lastProgressEmit = now;
      options.onProgress?.({ phase: 'scanning', scanned, total, lyricsFound });
    }

    // Yield cleanly between batches so Electron audio/IPC never blocks
    await new Promise<void>((resolve) => setImmediate(resolve));
  }

  // Persist derived cache if anything changed or stale entries were pruned
  if (dirty || Object.keys(nextEntries).length !== Object.keys(cachedEntries).length) {
    try {
      await writeCacheFileAtomic(cachePath, nextEntries);
    } catch (err) {
      console.warn('[radioMoodScanner] Failed writing radio mood cache:', err);
    }
  }

  options.onProgress?.({ phase: 'done', scanned: total, total, lyricsFound });

  return {
    classifierVersion: MOOD_CLASSIFIER_VERSION,
    featuresByTrackId,
    lyricsFound,
    reusedFromCache,
    newlyAnalyzed,
  };
}
