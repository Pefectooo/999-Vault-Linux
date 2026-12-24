import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

let customStorageRoot: string | null = null;

/**
 * Configure the persistent userData root directory from Electron's main process
 * (`app.getPath('userData')`), keeping storage.ts pure Node for Vitest compatibility.
 */
export function setStorageRootDir(dir: string): void {
  if (dir && dir.trim().length > 0) {
    customStorageRoot = path.resolve(dir);
  }
}

export function getAppConfigDir(): string {
  if (customStorageRoot) return customStorageRoot;
  const xdgConfig = process.env.XDG_CONFIG_HOME;
  if (xdgConfig && xdgConfig.trim().length > 0) {
    return path.join(xdgConfig, '999-vault-linux');
  }
  return path.join(os.homedir(), '.config', '999-vault-linux');
}

export function getVaultDbPath(): string {
  return path.join(getAppConfigDir(), 'vault-db.json');
}

export function getLyricsDir(): string {
  return path.join(getAppConfigDir(), 'lyrics');
}

export function getCacheDir(): string {
  return path.join(getAppConfigDir(), 'cache');
}

const allowedStores = ['library', 'playlists', 'radios', 'settings', 'stats', 'games'] as const;
type StoreName = (typeof allowedStores)[number];
const allowedStoreSet = new Set<string>(allowedStores);

export function getStoreFilePath(name: string): string {
  if (!allowedStoreSet.has(name)) {
    throw new Error(`Invalid store name: ${name}`);
  }
  return path.join(getAppConfigDir(), `${name}.json`);
}

interface VaultDbDocument {
  version: number;
  updatedAt: number;
  stores: Partial<Record<StoreName, unknown>>;
}

let dbCache: VaultDbDocument | null = null;
let dbLock: Promise<void> = Promise.resolve();

function getLegacyCandidateDirs(): string[] {
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  const home = os.homedir();
  const dirs = [
    getAppConfigDir(),
    xdg ? path.join(xdg, '999-vault-linux') : path.join(home, '.config', '999-vault-linux'),
    xdg ? path.join(xdg, '999-vault') : path.join(home, '.config', '999-vault'),
  ];
  return Array.from(new Set(dirs));
}

async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, content, 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function loadOrMigrateVaultDb(): Promise<VaultDbDocument> {
  if (dbCache) return dbCache;
  const dbPath = getVaultDbPath();

  try {
    const raw = await fs.readFile(dbPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<VaultDbDocument>;
    if (parsed && typeof parsed === 'object' && parsed.stores && typeof parsed.stores === 'object') {
      dbCache = {
        version: typeof parsed.version === 'number' ? parsed.version : 1,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
        stores: parsed.stores,
      };
      return dbCache;
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      console.warn('[storage] Failed reading vault-db.json, attempting legacy migration:', err);
    }
  }

  // First boot or upgrade: auto-migrate any legacy per-store JSON files into atomic vault-db.json
  const stores: Partial<Record<StoreName, unknown>> = {};
  const candidateDirs = getLegacyCandidateDirs();
  let migratedAny = false;

  for (const name of allowedStores) {
    for (const dir of candidateDirs) {
      const legacyPath = path.join(dir, `${name}.json`);
      try {
        const raw = await fs.readFile(legacyPath, 'utf8');
        stores[name] = JSON.parse(raw);
        migratedAny = true;
        break;
      } catch {
        // try next candidate
      }
    }
  }

  dbCache = {
    version: 1,
    updatedAt: Date.now(),
    stores,
  };

  if (migratedAny) {
    try {
      await atomicWriteFile(dbPath, JSON.stringify(dbCache));
    } catch (err) {
      console.warn('[storage] Could not write migrated vault-db.json:', err);
    }
  }

  return dbCache;
}

export async function ensureAppDirs(): Promise<void> {
  await Promise.all([
    fs.mkdir(getAppConfigDir(), { recursive: true }),
    fs.mkdir(getLyricsDir(), { recursive: true }),
    fs.mkdir(path.join(getCacheDir(), 'covers'), { recursive: true }),
    fs.mkdir(path.join(getCacheDir(), 'api'), { recursive: true }),
    fs.mkdir(path.join(getCacheDir(), 'waveforms'), { recursive: true }),
  ]);
  await loadOrMigrateVaultDb();
}

export async function readJsonStore<T>(name: string, fallback: T): Promise<T> {
  if (!allowedStoreSet.has(name)) {
    throw new Error(`Invalid store name: ${name}`);
  }
  const db = await loadOrMigrateVaultDb();
  const value = db.stores[name as StoreName];
  if (value === undefined) return fallback;
  return value as T;
}

export async function writeJsonStore<T>(name: string, data: T): Promise<void> {
  if (!allowedStoreSet.has(name)) {
    throw new Error(`Invalid store name: ${name}`);
  }
  const previous = dbLock;
  const next = previous
    .catch(() => {})
    .then(async () => {
      const db = await loadOrMigrateVaultDb();
      db.stores[name as StoreName] = data;
      db.updatedAt = Date.now();
      await atomicWriteFile(getVaultDbPath(), JSON.stringify(db));
    });

  dbLock = next;
  await next;
}

export interface VaultBackupBundle {
  app: '999-vault-linux';
  version: number;
  exportedAt: number;
  dbPath: string;
  stores: Partial<Record<StoreName, unknown>>;
  lyrics: Record<string, string>;
}

export async function exportFullBackup(): Promise<VaultBackupBundle> {
  const db = await loadOrMigrateVaultDb();
  const lyrics: Record<string, string> = {};
  try {
    const entries = await fs.readdir(getLyricsDir());
    for (const file of entries) {
      if (!file.endsWith('.lrc')) continue;
      try {
        lyrics[file] = await fs.readFile(path.join(getLyricsDir(), file), 'utf8');
      } catch {
        // skip unreadable file
      }
    }
  } catch {
    // lyrics dir empty
  }

  return {
    app: '999-vault-linux',
    version: 1,
    exportedAt: Date.now(),
    dbPath: getVaultDbPath(),
    stores: { ...db.stores },
    lyrics,
  };
}

export async function restoreFullBackup(rawBundle: unknown): Promise<{
  ok: boolean;
  storesRestored: number;
  lyricsRestored: number;
  folders: string[];
  error?: string;
}> {
  if (!rawBundle || typeof rawBundle !== 'object') {
    return { ok: false, storesRestored: 0, lyricsRestored: 0, folders: [], error: 'Invalid backup JSON object.' };
  }
  const b = rawBundle as Partial<VaultBackupBundle>;
  if (!b.stores || typeof b.stores !== 'object') {
    return { ok: false, storesRestored: 0, lyricsRestored: 0, folders: [], error: 'Backup is missing stores payload.' };
  }

  const nextStores: Partial<Record<StoreName, unknown>> = {};
  let storesRestored = 0;
  for (const name of allowedStores) {
    if (name in b.stores && b.stores[name] !== undefined) {
      nextStores[name] = b.stores[name];
      storesRestored++;
    }
  }

  const nextDb: VaultDbDocument = {
    version: typeof b.version === 'number' ? b.version : 1,
    updatedAt: Date.now(),
    stores: nextStores,
  };

  await atomicWriteFile(getVaultDbPath(), JSON.stringify(nextDb));
  dbCache = nextDb;

  let lyricsRestored = 0;
  if (b.lyrics && typeof b.lyrics === 'object') {
    await fs.mkdir(getLyricsDir(), { recursive: true });
    for (const [fileName, content] of Object.entries(b.lyrics)) {
      if (typeof content !== 'string') continue;
      const safeName = sanitizeFileKey(fileName.endsWith('.lrc') ? fileName : `${fileName}.lrc`);
      await atomicWriteFile(path.join(getLyricsDir(), safeName), content);
      lyricsRestored++;
    }
  }

  const lib = nextStores.library as { folders?: unknown } | undefined;
  const folders = Array.isArray(lib?.folders)
    ? lib.folders.filter((f): f is string => typeof f === 'string')
    : [];

  return { ok: true, storesRestored, lyricsRestored, folders };
}

export function sanitizeFileKey(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
}

export async function readLyricsFile(trackId: string, sidecarPath?: string | null): Promise<{ content: string; source: 'sidecar' | 'vault' } | null> {
  if (sidecarPath) {
    try {
      const content = await fs.readFile(sidecarPath, 'utf8');
      if (content.trim().length > 0) return { content, source: 'sidecar' };
    } catch {
      // fall through to vault lyrics cache
    }
  }
  const vaultPath = path.join(getLyricsDir(), `${sanitizeFileKey(trackId)}.lrc`);
  try {
    const content = await fs.readFile(vaultPath, 'utf8');
    if (content.trim().length > 0) return { content, source: 'vault' };
  } catch {
    return null;
  }
  return null;
}

export async function writeLyricsFile(
  trackId: string,
  content: string,
  sidecarTargetPath?: string | null
): Promise<string> {
  await fs.mkdir(getLyricsDir(), { recursive: true });
  const vaultPath = path.join(getLyricsDir(), `${sanitizeFileKey(trackId)}.lrc`);
  await atomicWriteFile(vaultPath, content);

  if (sidecarTargetPath) {
    try {
      await atomicWriteFile(sidecarTargetPath, content);
      return sidecarTargetPath;
    } catch (err) {
      console.warn('[storage] Could not write sidecar LRC, kept in vault dir:', err);
    }
  }
  return vaultPath;
}

export async function deleteLyricsFile(trackId: string): Promise<void> {
  const vaultPath = path.join(getLyricsDir(), `${sanitizeFileKey(trackId)}.lrc`);
  try {
    await fs.unlink(vaultPath);
  } catch {
    // ignore
  }
}

export async function listLyricsEntries(): Promise<
  Array<{ key: string; fileName: string; sizeBytes: number; empty: boolean }>
> {
  const dir = getLyricsDir();
  const out: Array<{ key: string; fileName: string; sizeBytes: number; empty: boolean }> = [];
  try {
    const files = await fs.readdir(dir);
    for (const fileName of files) {
      if (!fileName.endsWith('.lrc')) continue;
      const full = path.join(dir, fileName);
      try {
        const st = await fs.stat(full);
        const raw = st.size > 0 ? await fs.readFile(full, 'utf8') : '';
        out.push({
          key: fileName.replace(/\.lrc$/i, ''),
          fileName,
          sizeBytes: st.size,
          empty: raw.trim().length === 0,
        });
      } catch {
        out.push({
          key: fileName.replace(/\.lrc$/i, ''),
          fileName,
          sizeBytes: 0,
          empty: true,
        });
      }
    }
  } catch {
    return [];
  }
  return out;
}

