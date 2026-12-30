import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export type StemZipPerformanceMode = 'fast' | 'balanced' | 'studio';

export type ZipSourceEntry =
  | { archivePath: string; sourceFilePath: string }
  | { archivePath: string; content: Buffer };

export interface StemZipPackOptions {
  destZipPath: string;
  stemsCacheRoot: string;
  lyricsDir: string;
  isAllowedLibraryPath?: (targetPath: string) => boolean;
  trackId: string;
  trackTitle: string;
  trackArtist?: string | null;
  eraName?: string | null;
  bpm?: number | null;
  musicalKey?: string | null;
  performanceMode?: StemZipPerformanceMode | null;
  vocalsPath: string;
  instrumentalPath: string;
  dryVocalsPath?: string | null;
  sidecarLrcPath?: string | null;
}

export interface StemZipPackWriteResult {
  filePath: string;
  fileCount: number;
  totalBytes: number;
  includedFiles: string[];
  includedDryVocals: boolean;
  includedLyrics: boolean;
}

export interface RawZipWriteResult {
  destPath: string;
  totalBytes: number;
  entryCount: number;
  entryNames: string[];
}

const MAX_UINT32 = 0xffffffff;
const STREAM_CHUNK_BYTES = 256 * 1024;
const ZIP_FLAG_UTF8 = 0x0800;
const ZIP_METHOD_STORE = 0;
const ZIP_VERSION_NEEDED = 20;
const ZIP_VERSION_MADE_BY = (3 << 8) | 20; // Unix + spec 2.0
const UNIX_REGULAR_FILE_MODE = (0o100644 << 16) >>> 0;

// Precomputed IEEE 802.3 CRC-32 lookup table (polynomial 0xEDB88320).
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let bit = 0; bit < 8; bit++) {
    c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

/**
 * Computes unsigned IEEE 802.3 CRC-32 for a buffer chunk, optionally chaining a prior seed.
 */
export function crc32Buffer(buf: Buffer, seed = 0): number {
  let crc = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) {
    crc = (CRC32_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Streams a file in fixed-size chunks to compute CRC-32 and exact byte length without
 * loading large lossless FLAC/WAV stems into memory.
 */
export async function computeFileCrc32AndSize(
  filePath: string
): Promise<{ crc32: number; size: number }> {
  let crc = 0;
  let size = 0;
  const stream = fs.createReadStream(filePath, { highWaterMark: STREAM_CHUNK_BYTES });
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    crc = crc32Buffer(buf, crc);
    size += buf.length;
    if (size > MAX_UINT32) {
      stream.destroy();
      throw new Error('Stem file exceeds the 4 GiB standard ZIP entry limit.');
    }
  }
  return { crc32: crc >>> 0, size };
}

function sanitizeFileKeyLocal(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
}

/**
 * Sanitizes a single ZIP filename/folder segment while preserving readable Unicode characters
 * (e.g. Polish diacritics, `&`, `'`, spaces). Strips illegal chars, controls, and dot traversal.
 */
export function sanitizeZipSegment(raw: string, fallback = 'Track'): string {
  const cleaned = raw
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[/\\?%*:|"<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  return cleaned.slice(0, 110).trim() || fallback;
}

/**
 * Validates and sanitizes an archive entry path against Zip-Slip traversal (`../`, leading `/`, `\`).
 */
export function sanitizeZipEntryPath(entryPath: string): string {
  if (!entryPath || typeof entryPath !== 'string' || entryPath.includes('\0')) {
    throw new Error('Invalid archive entry path.');
  }
  const normalized = entryPath.replace(/\\/g, '/');
  if (normalized.startsWith('/')) {
    throw new Error('Invalid archive entry path traversal (absolute path).');
  }
  const rawParts = normalized.split('/');
  const safeParts: string[] = [];
  for (const part of rawParts) {
    if (part === '..') {
      throw new Error('Invalid archive entry path traversal (parent reference).');
    }
    if (!part || part === '.') continue;
    safeParts.push(sanitizeZipSegment(part, 'file'));
  }
  if (safeParts.length === 0) {
    throw new Error('Invalid empty archive entry path.');
  }
  return safeParts.join('/');
}

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = Math.max(1, Math.min(12, date.getMonth() + 1));
  const day = Math.max(1, Math.min(31, date.getDate()));
  const hours = Math.max(0, Math.min(23, date.getHours()));
  const minutes = Math.max(0, Math.min(59, date.getMinutes()));
  const seconds = Math.floor(Math.max(0, Math.min(59, date.getSeconds())) / 2);
  return {
    dosTime: ((hours << 11) | (minutes << 5) | seconds) & 0xffff,
    dosDate: (((year - 1980) << 9) | (month << 5) | day) & 0xffff,
  };
}

function formatPerformanceLabel(mode?: StemZipPerformanceMode | null): string {
  switch (mode) {
    case 'studio':
      return 'Studio Max';
    case 'balanced':
      return 'Balanced';
    case 'fast':
      return 'Fast';
    default:
      return 'Standard';
  }
}

function normalizeAudioExtension(filePath: string, fallback = 'flac'): string {
  const ext = path.extname(filePath).replace(/^\./, '').toLowerCase();
  if (/^[a-z0-9]{1,8}$/.test(ext)) return ext;
  return fallback;
}

async function writeAll(fh: fsp.FileHandle, buf: Buffer, position: number): Promise<number> {
  let written = 0;
  while (written < buf.length) {
    const res = await fh.write(buf, written, buf.length - written, position + written);
    if (res.bytesWritten <= 0) {
      throw new Error('Short write while creating ZIP archive.');
    }
    written += res.bytesWritten;
  }
  return position + written;
}

/**
 * Pure-Node atomic streaming ZIP writer using STORE (method 0) + IEEE CRC32 + UTF-8 flag (0x0800).
 * STORE mode is ideal for already-compressed FLAC stems (lossless, zero wasted CPU, fast streaming).
 */
export async function writeStoreZipAtomic(
  destZipPath: string,
  entries: ZipSourceEntry[]
): Promise<RawZipWriteResult> {
  if (entries.length === 0) {
    throw new Error('Cannot create an empty ZIP archive.');
  }

  interface PreparedEntry {
    archivePath: string;
    nameBuf: Buffer;
    crc32: number;
    size: number;
    sourceFilePath: string | null;
    content: Buffer | null;
    localHeaderOffset: number;
  }

  const prepared: PreparedEntry[] = [];
  for (const entry of entries) {
    const safeArchivePath = sanitizeZipEntryPath(entry.archivePath);
    const nameBuf = Buffer.from(safeArchivePath, 'utf8');
    if ('sourceFilePath' in entry) {
      const { crc32, size } = await computeFileCrc32AndSize(entry.sourceFilePath);
      prepared.push({
        archivePath: safeArchivePath,
        nameBuf,
        crc32,
        size,
        sourceFilePath: entry.sourceFilePath,
        content: null,
        localHeaderOffset: 0,
      });
    } else {
      const buf = entry.content;
      if (buf.length > MAX_UINT32) {
        throw new Error('Buffer entry exceeds the 4 GiB standard ZIP entry limit.');
      }
      prepared.push({
        archivePath: safeArchivePath,
        nameBuf,
        crc32: crc32Buffer(buf),
        size: buf.length,
        sourceFilePath: null,
        content: buf,
        localHeaderOffset: 0,
      });
    }
  }

  const estimatedSize =
    prepared.reduce((sum, e) => sum + 30 + e.nameBuf.length + e.size + 46 + e.nameBuf.length, 22);
  if (estimatedSize > MAX_UINT32) {
    throw new Error('Combined ZIP archive exceeds the 4 GiB standard ZIP format limit.');
  }

  const resolvedDest = path.resolve(destZipPath);
  await fsp.mkdir(path.dirname(resolvedDest), { recursive: true });
  const tmpPath = `${resolvedDest}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  const { dosTime, dosDate } = toDosDateTime(new Date());

  let fh: fsp.FileHandle | null = null;
  try {
    fh = await fsp.open(tmpPath, 'w');
    let offset = 0;

    for (const item of prepared) {
      item.localHeaderOffset = offset;
      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
      localHeader.writeUInt16LE(ZIP_VERSION_NEEDED, 4);
      localHeader.writeUInt16LE(ZIP_FLAG_UTF8, 6);
      localHeader.writeUInt16LE(ZIP_METHOD_STORE, 8);
      localHeader.writeUInt16LE(dosTime, 10);
      localHeader.writeUInt16LE(dosDate, 12);
      localHeader.writeUInt32LE(item.crc32 >>> 0, 14);
      localHeader.writeUInt32LE(item.size >>> 0, 18);
      localHeader.writeUInt32LE(item.size >>> 0, 22);
      localHeader.writeUInt16LE(item.nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28); // extra field length

      offset = await writeAll(fh, localHeader, offset);
      offset = await writeAll(fh, item.nameBuf, offset);

      if (item.sourceFilePath) {
        let streamedBytes = 0;
        const stream = fs.createReadStream(item.sourceFilePath, {
          highWaterMark: STREAM_CHUNK_BYTES,
        });
        for await (const chunk of stream) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          offset = await writeAll(fh, buf, offset);
          streamedBytes += buf.length;
        }
        if (streamedBytes !== item.size) {
          throw new Error(`Source file changed during ZIP export: ${item.archivePath}`);
        }
      } else if (item.content && item.content.length > 0) {
        offset = await writeAll(fh, item.content, offset);
      }
    }

    const centralDirOffset = offset;
    for (const item of prepared) {
      const cdHeader = Buffer.alloc(46);
      cdHeader.writeUInt32LE(0x02014b50, 0); // Central directory file header signature
      cdHeader.writeUInt16LE(ZIP_VERSION_MADE_BY, 4);
      cdHeader.writeUInt16LE(ZIP_VERSION_NEEDED, 6);
      cdHeader.writeUInt16LE(ZIP_FLAG_UTF8, 8);
      cdHeader.writeUInt16LE(ZIP_METHOD_STORE, 10);
      cdHeader.writeUInt16LE(dosTime, 12);
      cdHeader.writeUInt16LE(dosDate, 14);
      cdHeader.writeUInt32LE(item.crc32 >>> 0, 16);
      cdHeader.writeUInt32LE(item.size >>> 0, 20);
      cdHeader.writeUInt32LE(item.size >>> 0, 24);
      cdHeader.writeUInt16LE(item.nameBuf.length, 28);
      cdHeader.writeUInt16LE(0, 30); // extra field length
      cdHeader.writeUInt16LE(0, 32); // file comment length
      cdHeader.writeUInt16LE(0, 34); // disk number start
      cdHeader.writeUInt16LE(0, 36); // internal file attributes
      cdHeader.writeUInt32LE(UNIX_REGULAR_FILE_MODE, 38); // external file attributes
      cdHeader.writeUInt32LE(item.localHeaderOffset >>> 0, 42);

      offset = await writeAll(fh, cdHeader, offset);
      offset = await writeAll(fh, item.nameBuf, offset);
    }

    const centralDirSize = offset - centralDirOffset;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
    eocd.writeUInt16LE(0, 4); // number of this disk
    eocd.writeUInt16LE(0, 6); // disk where central dir starts
    eocd.writeUInt16LE(prepared.length, 8); // entries on this disk
    eocd.writeUInt16LE(prepared.length, 10); // total entries
    eocd.writeUInt32LE(centralDirSize >>> 0, 12);
    eocd.writeUInt32LE(centralDirOffset >>> 0, 16);
    eocd.writeUInt16LE(0, 20); // comment length

    offset = await writeAll(fh, eocd, offset);

    await fh.sync();
    await fh.close();
    fh = null;

    await fsp.rename(tmpPath, resolvedDest);
    return {
      destPath: resolvedDest,
      totalBytes: offset,
      entryCount: prepared.length,
      entryNames: prepared.map((p) => p.archivePath),
    };
  } catch (err) {
    if (fh) {
      await fh.close().catch(() => {});
      fh = null;
    }
    await fsp.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

/**
 * Validates that a stem file exists, is a regular non-empty file, and canonically resolves
 * strictly inside the configured stems cache root (blocks symlinks & `../` escapes).
 */
export async function validateStemFileInRoot(
  stemPath: string,
  stemsCacheRoot: string
): Promise<string> {
  if (!stemPath || typeof stemPath !== 'string') {
    throw new Error('Missing stem file path.');
  }
  const realRoot = await fsp.realpath(stemsCacheRoot);
  const realFile = await fsp.realpath(stemPath);
  if (!realFile.startsWith(realRoot + path.sep)) {
    throw new Error('Forbidden stem export path outside stems cache root.');
  }
  const stat = await fsp.stat(realFile);
  if (!stat.isFile() || stat.size <= 0) {
    throw new Error('Stem file is missing or empty.');
  }
  return realFile;
}

/**
 * Resolves an optional `.lrc` companion file strictly from either an allowlisted library sidecar
 * or the app's local `lyrics/` directory via canonical `realpath` checks.
 */
export async function resolveValidatedLrcPath(opts: {
  sidecarLrcPath?: string | null;
  trackId?: string | null;
  lyricsDir: string;
  isAllowedLibraryPath?: (targetPath: string) => boolean;
}): Promise<string | null> {
  const realLyricsDir = await fsp.realpath(opts.lyricsDir).catch(() => path.resolve(opts.lyricsDir));

  if (
    opts.sidecarLrcPath &&
    typeof opts.sidecarLrcPath === 'string' &&
    opts.sidecarLrcPath.toLowerCase().endsWith('.lrc')
  ) {
    try {
      const realSidecar = await fsp.realpath(opts.sidecarLrcPath);
      const allowed =
        realSidecar.startsWith(realLyricsDir + path.sep) ||
        Boolean(opts.isAllowedLibraryPath?.(realSidecar));
      if (allowed) {
        const stat = await fsp.stat(realSidecar);
        if (stat.isFile() && stat.size > 0) return realSidecar;
      }
    } catch {
      // fall through to cached vault lyrics file
    }
  }

  if (opts.trackId && typeof opts.trackId === 'string' && opts.trackId.trim()) {
    const candidate = path.join(opts.lyricsDir, `${sanitizeFileKeyLocal(opts.trackId)}.lrc`);
    try {
      const realCached = await fsp.realpath(candidate);
      if (realCached.startsWith(realLyricsDir + path.sep)) {
        const stat = await fsp.stat(realCached);
        if (stat.isFile() && stat.size > 0) return realCached;
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Packages isolated stems (Vocals + Instrumental + optional Dry Vocals + optional .lrc + README.txt)
 * into a spec-compliant atomic `.zip` archive without mutating any source cache or lyrics file.
 */
export async function exportStemZipPack(
  options: StemZipPackOptions
): Promise<StemZipPackWriteResult> {
  const realVocalsPath = await validateStemFileInRoot(options.vocalsPath, options.stemsCacheRoot);
  const realInstPath = await validateStemFileInRoot(
    options.instrumentalPath,
    options.stemsCacheRoot
  );

  let realDryPath: string | null = null;
  if (options.dryVocalsPath && typeof options.dryVocalsPath === 'string') {
    try {
      realDryPath = await validateStemFileInRoot(options.dryVocalsPath, options.stemsCacheRoot);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        throw err;
      }
      realDryPath = null;
    }
  }

  const realLrcPath = await resolveValidatedLrcPath({
    sidecarLrcPath: options.sidecarLrcPath,
    trackId: options.trackId,
    lyricsDir: options.lyricsDir,
    isAllowedLibraryPath: options.isAllowedLibraryPath,
  });

  const qualityLabel = formatPerformanceLabel(options.performanceMode);
  const safeTitle = sanitizeZipSegment(options.trackTitle || '999 Vault Track', '999 Vault Track');
  const rootDir = `${safeTitle} - Stems`;

  const vocalsExt = normalizeAudioExtension(realVocalsPath, 'flac');
  const instExt = normalizeAudioExtension(realInstPath, 'flac');

  const entries: ZipSourceEntry[] = [
    {
      archivePath: `${rootDir}/${safeTitle} - Vocals (${qualityLabel}).${vocalsExt}`,
      sourceFilePath: realVocalsPath,
    },
    {
      archivePath: `${rootDir}/${safeTitle} - Instrumental (${qualityLabel}).${instExt}`,
      sourceFilePath: realInstPath,
    },
  ];

  if (realDryPath) {
    const dryExt = normalizeAudioExtension(realDryPath, 'flac');
    entries.push({
      archivePath: `${rootDir}/${safeTitle} - Vocals Dry (RoFormer).${dryExt}`,
      sourceFilePath: realDryPath,
    });
  }

  if (realLrcPath) {
    entries.push({
      archivePath: `${rootDir}/${safeTitle} - Lyrics.lrc`,
      sourceFilePath: realLrcPath,
    });
  }

  const includedFileList = entries.map((e) => path.posix.basename(e.archivePath));
  const readmeLines = [
    '999 Vault — AI Stem Pack Export',
    '================================',
    `Track:   ${options.trackTitle || 'Untitled'}`,
    `Artist:  ${options.trackArtist || 'Juice WRLD'}`,
    `Era:     ${options.eraName || 'Untagged'}`,
    `BPM:     ${typeof options.bpm === 'number' && options.bpm > 0 ? Math.round(options.bpm) : 'Unknown'}`,
    `Key:     ${options.musicalKey || 'Unknown'}`,
    `Quality: ${qualityLabel}`,
    `Exported: ${new Date().toISOString()}`,
    '',
    'Included Files:',
    ...includedFileList.map((f) => `- ${f}`),
    '- README.txt',
    '',
    'Generated losslessly in STORE mode (original stem bytes preserved bit-for-bit).',
  ];
  entries.push({
    archivePath: `${rootDir}/README.txt`,
    content: Buffer.from(readmeLines.join('\n') + '\n', 'utf8'),
  });

  const written = await writeStoreZipAtomic(options.destZipPath, entries);
  return {
    filePath: written.destPath,
    fileCount: written.entryCount,
    totalBytes: written.totalBytes,
    includedFiles: written.entryNames,
    includedDryVocals: Boolean(realDryPath),
    includedLyrics: Boolean(realLrcPath),
  };
}
