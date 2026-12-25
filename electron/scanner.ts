import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { WebContents } from 'electron';
import { parseFile } from 'music-metadata';
import { AUDIO_EXTENSIONS } from './protocol.js';
import { saveCoverBuffer } from './diskCache.js';
import type { AudioTrack, ScanProgress } from './types.js';

let activeScanCancelled = false;

export function cancelActiveScan(): void {
  activeScanCancelled = true;
}

function inferMimeExt(format?: string): string {
  if (!format) return 'jpg';
  const f = format.toLowerCase();
  if (f.includes('png')) return 'png';
  if (f.includes('webp')) return 'webp';
  if (f.includes('gif')) return 'gif';
  return 'jpg';
}

export function cleanFileTitle(fileName: string): string {
  return fileName
    .replace(/\.[^/.]+$/, '')
    .replace(/^\d{1,3}\s*[-._)]\s*/, '')
    .replace(/^(juice\s*wrld|juicethekidd|jw)\s*[-–—]\s*/i, '')
    .replace(/\s*[\[(](cdq|hq|lq|og|flac|wav|mp3|320|master|v\d+(?:\.\d+)?)[\])]\s*/gi, ' ')
    .replace(/_/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function inferEraHint(text: string): { code: string; name: string } | null {
  const s = text.toLowerCase();
  if (/\b(what is love|early juicethekidd|2015)\b/.test(s)) return { code: 'WIL', name: 'What Is Love? / Early JuicetheKidd' };
  if (/\b(jute|juiced up the ep)\b/.test(s)) return { code: 'JUTE', name: 'JUICED UP THE EP' };
  if (/\b(affliction|aff)\b/.test(s)) return { code: 'AFF', name: 'affliction' };
  if (/\b(hih|heartbroken in hollywood)\b/.test(s)) return { code: 'HIH', name: 'Heartbroken In Hollywood 9 9 9' };
  if (/\b(jw999|jw 999|juicewrld 9 9 9|999 ep)\b/.test(s)) return { code: 'JW999', name: 'JuiceWRLD 9 9 9' };
  if (/\b(bdm|bingedrinkingmusic)\b/.test(s)) return { code: 'BDM', name: 'BINGEDRINKINGMUSIC' };
  if (/\b(nothing'?s different|nd\b)\b/.test(s)) return { code: 'ND', name: "NOTHING'S DIFFERENT </3" };
  if (/\b(gb&gr|gbgr|goodbye\s*(&|and)\s*good riddance)\b/.test(s)) return { code: 'GBGR', name: 'Goodbye & Good Riddance' };
  if (/\b(wod|wrld on drugs|too soon)\b/.test(s)) return { code: 'WOD', name: 'WRLD ON DRUGS' };
  if (/\b(drfl|death race for love)\b/.test(s)) return { code: 'DRFL', name: 'Death Race For Love' };
  if (/\b(outsiders|\bout\b)\b/.test(s)) return { code: 'OUT', name: 'Outsiders' };
  if (/\b(legends never die|fighting demons|tpne|party never ends|pre-party|posthumous)\b/.test(s)) return { code: 'POST', name: 'Posthumous' };
  return null;
}

async function discoverAudioFiles(roots: string[]): Promise<string[]> {
  const discovered: string[] = [];
  const seen = new Set<string>();

  async function walk(dir: string): Promise<void> {
    if (activeScanCancelled) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (activeScanCancelled) return;
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (AUDIO_EXTENSIONS.has(ext) && !seen.has(fullPath)) {
          seen.add(fullPath);
          discovered.push(fullPath);
        }
      }
    }
  }

  for (const root of roots) {
    await walk(path.resolve(root));
  }
  return discovered;
}

async function findSidecarLrc(audioPath: string): Promise<string | null> {
  const parsed = path.parse(audioPath);
  const candidate = path.join(parsed.dir, `${parsed.name}.lrc`);
  try {
    const st = await fs.stat(candidate);
    return st.isFile() ? candidate : null;
  } catch {
    return null;
  }
}

export async function parseSingleAudioFile(
  rawFilePath: string,
  existing?: AudioTrack
): Promise<AudioTrack | null> {
  const resolvedPath = path.resolve(rawFilePath);
  const fileName = path.basename(resolvedPath);
  const folderPath = path.dirname(resolvedPath);
  const ext = path.extname(fileName).toLowerCase();
  if (!AUDIO_EXTENSIONS.has(ext)) return null;

  let stat;
  try {
    stat = await fs.stat(resolvedPath);
    if (!stat.isFile() || stat.size <= 0) return null;
  } catch {
    return null;
  }

  const sidecarLrc = await findSidecarLrc(resolvedPath);
  if (existing && Math.abs(existing.mtimeMs - stat.mtimeMs) < 1 && existing.fileSize === stat.size) {
    return {
      ...existing,
      lrcPath: sidecarLrc ?? existing.lrcPath,
      hasSyncedLyrics: Boolean(sidecarLrc || existing.hasSyncedLyrics),
    };
  }

  let title = cleanFileTitle(fileName) || fileName;
  let artist = 'Juice WRLD';
  let album = path.basename(folderPath) || 'Local Vault';
  let year: number | null = null;
  let duration = 0;
  let codec = ext.replace('.', '').toUpperCase();
  let bitrate: number | null = null;
  let sampleRate: number | null = null;
  let channels: number | null = null;
  let lossless = ['.wav', '.flac'].includes(ext);
  let embeddedCoverKey: string | null = null;

  try {
    const metadata = await parseFile(resolvedPath, { duration: true, skipCovers: false });
    if (metadata.common.title?.trim()) title = metadata.common.title.trim();
    if (metadata.common.artist?.trim()) artist = metadata.common.artist.trim();
    if (metadata.common.album?.trim()) album = metadata.common.album.trim();
    if (metadata.common.year) year = metadata.common.year;
    if (metadata.format.duration) duration = metadata.format.duration;
    if (metadata.format.codec) codec = metadata.format.codec;
    if (metadata.format.bitrate) bitrate = Math.round(metadata.format.bitrate / 1000);
    if (metadata.format.sampleRate) sampleRate = metadata.format.sampleRate;
    if (metadata.format.numberOfChannels) channels = metadata.format.numberOfChannels;
    if (typeof metadata.format.lossless === 'boolean') lossless = metadata.format.lossless;

    const pic = metadata.common.picture?.[0];
    if (pic && pic.data && pic.data.length > 0) {
      const buf = Buffer.from(pic.data);
      embeddedCoverKey = await saveCoverBuffer(buf, inferMimeExt(pic.format));
    }
  } catch {
    // Keep filename fallback
  }

  const eraHint = inferEraHint(`${album} ${folderPath} ${fileName}`);
  const id = existing?.id ?? crypto.createHash('sha1').update(resolvedPath).digest('hex').slice(0, 16);

  if (existing) {
    return {
      ...existing,
      filePath: resolvedPath,
      fileName,
      folderPath,
      title: existing.autoTaggedAt ? existing.title : title,
      artist: existing.autoTaggedAt ? existing.artist : artist,
      album: existing.autoTaggedAt ? existing.album : album,
      year: existing.year ?? year,
      duration: duration || existing.duration,
      codec,
      bitrate,
      sampleRate,
      channels,
      lossless,
      fileSize: stat.size,
      mtimeMs: stat.mtimeMs,
      embeddedCoverKey: embeddedCoverKey ?? existing.embeddedCoverKey,
      lrcPath: sidecarLrc ?? existing.lrcPath,
      hasSyncedLyrics: Boolean(sidecarLrc || existing.hasSyncedLyrics),
      eraCode: existing.eraCode ?? eraHint?.code ?? null,
      eraName: existing.eraName ?? eraHint?.name ?? null,
    };
  }

  return {
    id,
    filePath: resolvedPath,
    fileName,
    folderPath,
    title,
    artist,
    album,
    year,
    duration,
    codec,
    bitrate,
    sampleRate,
    channels,
    lossless,
    fileSize: stat.size,
    mtimeMs: stat.mtimeMs,
    embeddedCoverKey,
    customCoverKey: null,
    customCoverUrl: null,
    coverCandidates: embeddedCoverKey
      ? [
          {
            id: `embedded-${embeddedCoverKey}`,
            url: `vault-media://art/${encodeURIComponent(embeddedCoverKey)}`,
            cacheKey: embeddedCoverKey,
            source: 'embedded',
            official: true,
          },
        ]
      : [],
    lrcPath: sidecarLrc,
    hasSyncedLyrics: Boolean(sidecarLrc),
    juicewrldId: null,
    juicewrldUrl: null,
    eraCode: eraHint?.code ?? null,
    eraName: eraHint?.name ?? null,
    projectName: null,
    status: null,
    statusLabel: null,
    altTitles: [],
    producers: [],
    engineers: [],
    recordedDate: null,
    releasedDate: null,
    surfacedDate: null,
    bpm: null,
    musicalKey: null,
    quality: lossless ? 'lossless' : null,
    location: null,
    notes: [],
    snippetCount: 0,
    customSnippets: [],
    autoTaggedAt: null,
    addedAt: Date.now(),
    playCount: 0,
    lastPlayedAt: null,
  };
}

export async function scanLibraryFolders(
  roots: string[],
  existingTracks: AudioTrack[],
  sender?: WebContents
): Promise<AudioTrack[]> {
  activeScanCancelled = false;
  const emit = (progress: ScanProgress) => {
    if (sender && !sender.isDestroyed()) {
      sender.send('scanner:progress', progress);
    }
  };

  emit({
    phase: 'discovering',
    total: 0,
    scanned: 0,
    added: 0,
    updated: 0,
    currentFile: 'Scanning directories...',
  });

  const files = await discoverAudioFiles(roots);
  if (activeScanCancelled) {
    emit({ phase: 'cancelled', total: files.length, scanned: 0, added: 0, updated: 0, currentFile: '' });
    return existingTracks;
  }

  const existingByPath = new Map<string, AudioTrack>();
  for (const t of existingTracks) {
    existingByPath.set(path.resolve(t.filePath), t);
  }

  const results: AudioTrack[] = [];
  let scanned = 0;
  let added = 0;
  let updated = 0;
  const concurrency = 6;
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < files.length && !activeScanCancelled) {
      const idx = cursor++;
      const filePath = files[idx];
      if (!filePath) continue;
      const resolvedPath = path.resolve(filePath);
      const fileName = path.basename(resolvedPath);
      const folderPath = path.dirname(resolvedPath);

      try {
        const stat = await fs.stat(resolvedPath);
        const existing = existingByPath.get(resolvedPath);
        const sidecarLrc = await findSidecarLrc(resolvedPath);

        // Reuse unchanged existing track quickly without re-parsing tags
        if (existing && Math.abs(existing.mtimeMs - stat.mtimeMs) < 1 && existing.fileSize === stat.size) {
          results.push({
            ...existing,
            lrcPath: sidecarLrc ?? existing.lrcPath,
            hasSyncedLyrics: Boolean(sidecarLrc || existing.hasSyncedLyrics),
          });
          scanned++;
          if (scanned % 12 === 0 || scanned === files.length) {
            emit({ phase: 'parsing', total: files.length, scanned, added, updated, currentFile: fileName });
          }
          continue;
        }

        let title = cleanFileTitle(fileName) || fileName;
        let artist = 'Juice WRLD';
        let album = path.basename(folderPath) || 'Local Vault';
        let year: number | null = null;
        let duration = 0;
        let codec = path.extname(fileName).replace('.', '').toUpperCase();
        let bitrate: number | null = null;
        let sampleRate: number | null = null;
        let channels: number | null = null;
        let lossless = ['.wav', '.flac'].includes(path.extname(fileName).toLowerCase());
        let embeddedCoverKey: string | null = null;

        try {
          const metadata = await parseFile(resolvedPath, { duration: true, skipCovers: false });
          if (metadata.common.title?.trim()) title = metadata.common.title.trim();
          if (metadata.common.artist?.trim()) artist = metadata.common.artist.trim();
          if (metadata.common.album?.trim()) album = metadata.common.album.trim();
          if (metadata.common.year) year = metadata.common.year;
          if (metadata.format.duration) duration = metadata.format.duration;
          if (metadata.format.codec) codec = metadata.format.codec;
          if (metadata.format.bitrate) bitrate = Math.round(metadata.format.bitrate / 1000);
          if (metadata.format.sampleRate) sampleRate = metadata.format.sampleRate;
          if (metadata.format.numberOfChannels) channels = metadata.format.numberOfChannels;
          if (typeof metadata.format.lossless === 'boolean') lossless = metadata.format.lossless;

          const pic = metadata.common.picture?.[0];
          if (pic && pic.data && pic.data.length > 0) {
            const buf = Buffer.from(pic.data);
            embeddedCoverKey = await saveCoverBuffer(buf, inferMimeExt(pic.format));
          }
        } catch {
          // Keep filename-based fallback if audio tag parser cannot read a corrupt/raw header
        }

        const eraHint = inferEraHint(`${album} ${folderPath} ${fileName}`);
        const id = existing?.id ?? crypto.createHash('sha1').update(resolvedPath).digest('hex').slice(0, 16);

        const merged: AudioTrack = existing
          ? {
              ...existing,
              filePath: resolvedPath,
              fileName,
              folderPath,
              title: existing.autoTaggedAt ? existing.title : title,
              artist: existing.autoTaggedAt ? existing.artist : artist,
              album: existing.autoTaggedAt ? existing.album : album,
              year: existing.year ?? year,
              duration: duration || existing.duration,
              codec,
              bitrate,
              sampleRate,
              channels,
              lossless,
              fileSize: stat.size,
              mtimeMs: stat.mtimeMs,
              embeddedCoverKey: embeddedCoverKey ?? existing.embeddedCoverKey,
              lrcPath: sidecarLrc ?? existing.lrcPath,
              hasSyncedLyrics: Boolean(sidecarLrc || existing.hasSyncedLyrics),
              eraCode: existing.eraCode ?? eraHint?.code ?? null,
              eraName: existing.eraName ?? eraHint?.name ?? null,
            }
          : {
              id,
              filePath: resolvedPath,
              fileName,
              folderPath,
              title,
              artist,
              album,
              year,
              duration,
              codec,
              bitrate,
              sampleRate,
              channels,
              lossless,
              fileSize: stat.size,
              mtimeMs: stat.mtimeMs,
              embeddedCoverKey,
              customCoverKey: null,
              customCoverUrl: null,
              coverCandidates: embeddedCoverKey
                ? [
                    {
                      id: `embedded-${embeddedCoverKey}`,
                      url: `vault-media://art/${encodeURIComponent(embeddedCoverKey)}`,
                      cacheKey: embeddedCoverKey,
                      source: 'embedded',
                      official: true,
                    },
                  ]
                : [],
              lrcPath: sidecarLrc,
              hasSyncedLyrics: Boolean(sidecarLrc),
              juicewrldId: null,
              juicewrldUrl: null,
              eraCode: eraHint?.code ?? null,
              eraName: eraHint?.name ?? null,
              projectName: null,
              status: null,
              statusLabel: null,
              altTitles: [],
              producers: [],
              engineers: [],
              recordedDate: null,
              releasedDate: null,
              surfacedDate: null,
              bpm: null,
              musicalKey: null,
              quality: lossless ? 'lossless' : null,
              location: null,
              notes: [],
              snippetCount: 0,
              customSnippets: [],
              autoTaggedAt: null,
              addedAt: Date.now(),
              playCount: 0,
              lastPlayedAt: null,
            };

        if (existing) updated++;
        else added++;
        results.push(merged);
      } catch {
        // skip unreadable file
      }

      scanned++;
      if (scanned % 8 === 0 || scanned === files.length) {
        emit({ phase: 'parsing', total: files.length, scanned, added, updated, currentFile: fileName });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, files.length)) }, () => worker()));

  if (activeScanCancelled) {
    emit({ phase: 'cancelled', total: files.length, scanned, added, updated, currentFile: '' });
    return existingTracks;
  }

  results.sort((a, b) => a.title.localeCompare(b.title));
  emit({ phase: 'done', total: files.length, scanned, added, updated, currentFile: '' });
  return results;
}
