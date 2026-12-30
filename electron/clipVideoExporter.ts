import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { parseFile } from 'music-metadata';
import { releaseGpuLock, tryAcquireGpuLock } from './gpuLock.js';
import {
  computeClipLayoutGeometry,
  getClipVideoDimensions,
  type ClipLayoutGeometry,
} from '../src/audio/karaokeVideoLayout.js';
import {
  isValidClipAnimationMode,
  isValidHexColor,
  parseCssColorRgba,
  resolveKaraokeVideoFont,
} from '../src/audio/resolveKaraokeVideoStyle.js';
import type {
  ClipVideoAnimationMode,
  ClipVideoAspect,
  ClipVideoCapabilities,
  ClipVideoExportProgress,
  ClipVideoExportResult,
  ClipVideoFps,
  ClipVideoLineCount,
} from './types.js';

export interface RunClipVideoExportOptions {
  jobId: string;
  wavBytes: Uint8Array;
  outputPath: string;
  durationSec: number;
  aspect: ClipVideoAspect;
  fps: ClipVideoFps;
  lineCount?: ClipVideoLineCount;
  animationMode?: ClipVideoAnimationMode;
  assContent?: string | null;
  hasAssEvents?: boolean;
  hasLyrics?: boolean;
  hasMetadata?: boolean;
  coverImagePath?: string | null;
  coverDataUrl?: string | null;
  sourceAudioPath?: string | null;
  showHeader: boolean;
  showWaveform: boolean;
  layoutHasCover?: boolean;
  animatedBackdrop?: boolean;
  accentHex?: string;
  fontFilePath?: string | null;
  preferVaapi?: boolean;
  onProgress?: (progress: ClipVideoExportProgress) => void;
}

export interface MaterializedCoverResult {
  loaded: boolean;
  coverPngPath: string | null;
  source: 'file' | 'dataUrl' | 'embedded' | 'none';
  warning?: string;
}

interface ActiveClipJob {
  child: ChildProcess | null;
  cancelled: boolean;
  partPath: string;
  tmpDir: string;
  killTimer: ReturnType<typeof setTimeout> | null;
}

const activeClipJobs = new Map<string, ActiveClipJob>();

let cachedCapabilities: { value: ClipVideoCapabilities; checkedAt: number } | null = null;

// ---------------------------------------------------------------------------
// Pure-Node Zero-Dependency RGBA PNG Generator (Rounded Cover Masks, Shadow,
// Accent Rim Border, Radial Cover Aura, and Frosted Rounded Spectrum Card)
// ---------------------------------------------------------------------------

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowOff + 1);
  }

  const compressed = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function roundedRectSignedDistance(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  radius: number
): number {
  const qx = Math.abs(px) - (halfW - radius);
  const qy = Math.abs(py) - (halfH - radius);
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - radius;
}

/**
 * Generates an anti-aliased grayscale rounded-rectangle mask PNG for FFmpeg `alphamerge`.
 */
export function createRoundedRectMaskPng(width: number, height: number, radiusPx: number): Buffer {
  const rgba = new Uint8Array(width * height * 4);
  const halfW = width / 2;
  const halfH = height / 2;
  const r = Math.max(1, Math.min(radiusPx, Math.min(halfW, halfH)));

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const d = roundedRectSignedDistance(px, py, halfW, halfH, r);
      const coverage = Math.max(0, Math.min(1, 0.5 - d / 1.3));
      const v = Math.round(coverage * 255);
      const idx = (y * width + x) * 4;
      rgba[idx] = v;
      rgba[idx + 1] = v;
      rgba[idx + 2] = v;
      rgba[idx + 3] = 255;
    }
  }
  return encodeRgbaPng(width, height, rgba);
}

/**
 * Generates a subtle translucent rounded glass rim border overlaid cleanly around cover art.
 */
export function createCoverRimPng(
  width: number,
  height: number,
  radiusPx: number,
  accentHex: string
): Buffer {
  const rgba = new Uint8Array(width * height * 4);
  const accent = parseCssColorRgba(accentHex) ?? { r: 168, g: 85, b: 247, a: 1 };
  const halfW = width / 2;
  const halfH = height / 2;
  const r = Math.max(2, Math.min(radiusPx, Math.min(halfW, halfH)));

  const rimR = Math.round(255 * 0.52 + accent.r * 0.48);
  const rimG = Math.round(255 * 0.52 + accent.g * 0.48);
  const rimB = Math.round(255 * 0.52 + accent.b * 0.48);

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const d = roundedRectSignedDistance(px, py, halfW, halfH, r);
      // 1.8px crisp rim sitting just inside the rounded edge
      if (d > -2.2 && d <= 0.6) {
        const edgeFade = Math.max(0, Math.min(1, 1 - Math.abs(d + 0.7) / 1.45));
        const idx = (y * width + x) * 4;
        rgba[idx] = rimR;
        rgba[idx + 1] = rimG;
        rgba[idx + 2] = rimB;
        rgba[idx + 3] = Math.round(0.32 * edgeFade * 255);
      }
    }
  }
  return encodeRgbaPng(width, height, rgba);
}

/**
 * Generates a soft dark drop-shadow plate behind rounded cover art.
 */
export function createCoverShadowPng(
  cardW: number,
  cardH: number,
  radiusPx: number,
  padPx = 28
): Buffer {
  const width = cardW + padPx * 2;
  const height = cardH + padPx * 2;
  const rgba = new Uint8Array(width * height * 4);
  const halfW = cardW / 2;
  const halfH = cardH / 2;
  const cx = width / 2;
  const cy = height / 2 + 6;
  const r = Math.max(1, Math.min(radiusPx, Math.min(halfW, halfH)));

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - cy;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - cx;
      const d = roundedRectSignedDistance(px, py, halfW, halfH, r);
      let alpha = 0;
      if (d <= 0) {
        alpha = 0.64;
      } else if (d < padPx) {
        const t = 1 - d / padPx;
        alpha = 0.58 * t * t * t;
      }
      const idx = (y * width + x) * 4;
      rgba[idx] = 0;
      rgba[idx + 1] = 0;
      rgba[idx + 2] = 0;
      rgba[idx + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    }
  }
  return encodeRgbaPng(width, height, rgba);
}

/**
 * Generates a smooth cover-tinted radial aura glow PNG.
 */
export function createRadialAuraPng(size: number, accentHex: string, peakAlpha = 0.28): Buffer {
  const rgba = new Uint8Array(size * size * 4);
  const rgb = parseCssColorRgba(accentHex) ?? { r: 168, g: 85, b: 247, a: 1 };
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    const dy = (y + 0.5 - half) / half;
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half;
      const dist = Math.hypot(dx, dy);
      const falloff = dist >= 1 ? 0 : Math.pow(1 - dist, 2.4);
      const idx = (y * size + x) * 4;
      rgba[idx] = rgb.r;
      rgba[idx + 1] = rgb.g;
      rgba[idx + 2] = rgb.b;
      rgba[idx + 3] = Math.round(Math.max(0, Math.min(1, falloff * peakAlpha)) * 255);
    }
  }
  return encodeRgbaPng(size, size, rgba);
}

/**
 * Generates a dark frosted rounded container card PNG (`rgba(14,16,20,0.72)`) for LIVE SPECTRUM.
 */
export function createSpectrumCardPng(
  width: number,
  height: number,
  radiusPx: number,
  accentHex: string
): Buffer {
  const rgba = new Uint8Array(width * height * 4);
  const accent = parseCssColorRgba(accentHex) ?? { r: 168, g: 85, b: 247, a: 1 };
  const halfW = width / 2;
  const halfH = height / 2;
  const r = Math.max(4, Math.min(radiusPx, Math.min(halfW, halfH)));

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const d = roundedRectSignedDistance(px, py, halfW, halfH, r);
      const inside = Math.max(0, Math.min(1, 0.5 - d / 1.2));
      if (inside <= 0) continue;

      const idx = (y * width + x) * 4;
      const isBorder = d > -1.5 && d <= 0.4;
      if (isBorder) {
        rgba[idx] = Math.round(255 * 0.68 + accent.r * 0.32);
        rgba[idx + 1] = Math.round(255 * 0.68 + accent.g * 0.32);
        rgba[idx + 2] = Math.round(255 * 0.68 + accent.b * 0.32);
        rgba[idx + 3] = Math.round(0.24 * inside * 255);
      } else {
        rgba[idx] = 14;
        rgba[idx + 1] = 16;
        rgba[idx + 2] = 20;
        rgba[idx + 3] = Math.round(0.72 * inside * 255);
      }
    }
  }
  return encodeRgbaPng(width, height, rgba);
}

// ---------------------------------------------------------------------------
// Host Toolchain & Font Discovery
// ---------------------------------------------------------------------------

function runSimpleCommand(
  command: string,
  args: string[],
  timeoutMs = 5000
): Promise<{ ok: boolean; stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let child: ChildProcess;

    try {
      child = spawn(command, args, {
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: String(err), code: -1 });
      return;
    }

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve({ ok: false, stdout, stderr: `${stderr}\nTimed out`, code: -1 });
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, stdout, stderr: err.message, code: -1 });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout, stderr, code });
    });
  });
}

// ---------------------------------------------------------------------------
// Multi-Source Cover Art Resolver & Opaque RGB PNG Materializer
// Supports: local path, file:// URL, data:image/*;base64,..., & embedded art
// ---------------------------------------------------------------------------

const MAX_COVER_BYTES = 24 * 1024 * 1024;

function decodeDataImageUrl(dataUrl: string): { buffer: Buffer; ext: string } | null {
  const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const rawSubtype = match[1]!.toLowerCase();
  const ext = rawSubtype === 'jpeg' ? 'jpg' : rawSubtype;
  const b64 = match[2]!.replace(/\s+/g, '');
  // Fast pre-decode size guard
  if (b64.length > Math.ceil((MAX_COVER_BYTES * 4) / 3) + 16) return null;
  const buffer = Buffer.from(b64, 'base64');
  if (buffer.length < 16 || buffer.length > MAX_COVER_BYTES) return null;

  // Verify basic image magic bytes
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isGif = buffer.subarray(0, 3).toString('ascii') === 'GIF';

  if (!isPng && !isJpeg && !isWebp && !isGif) return null;
  return { buffer, ext };
}

function normalizeLocalCoverPath(rawPath: string | null | undefined): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;
  if (/^file:\/\//i.test(trimmed)) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return null;
    }
  }
  return trimmed;
}

async function transcodeToStandardCoverPng(inputPath: string, outPngPath: string): Promise<boolean> {
  const res = await runSimpleCommand(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-vf',
      "scale='min(1200,iw)':'min(1200,ih)':force_original_aspect_ratio=decrease,scale='max(2,trunc(iw/2)*2)':'max(2,trunc(ih/2)*2)',setsar=1,format=rgb24",
      outPngPath,
    ],
    10_000
  );
  if (!res.ok) return false;
  try {
    const st = await fs.stat(outPngPath);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

/**
 * Resolves cover art from local path, `file://` URL, `data:image/...;base64,...`,
 * `music-metadata` embedded picture, or `ffmpeg -map 0:v:0 -frames:v 1`, and materializes
 * an even-dimension opaque RGB24 PNG at `<tmpDir>/cover.png`.
 */
export async function resolveAndMaterializeCoverPng(options: {
  tmpDir: string;
  coverImagePath?: string | null;
  coverDataUrl?: string | null;
  sourceAudioPath?: string | null;
}): Promise<MaterializedCoverResult> {
  const outPngPath = path.join(options.tmpDir, 'cover.png');

  // 1. Local file path or file:// URL
  const normalizedPath = normalizeLocalCoverPath(options.coverImagePath);
  if (normalizedPath) {
    try {
      const st = await fs.stat(normalizedPath);
      if (st.isFile() && st.size > 0 && st.size <= MAX_COVER_BYTES) {
        const ok = await transcodeToStandardCoverPng(normalizedPath, outPngPath);
        if (ok) {
          return { loaded: true, coverPngPath: outPngPath, source: 'file' };
        }
      }
    } catch {
      // fall through to data URL / embedded art
    }
  }

  // 2. Renderer-captured or inline data:image/*;base64,... URL
  if (options.coverDataUrl && typeof options.coverDataUrl === 'string') {
    const decoded = decodeDataImageUrl(options.coverDataUrl);
    if (decoded) {
      const rawFile = path.join(options.tmpDir, `cover_data.${decoded.ext}`);
      try {
        await fs.writeFile(rawFile, decoded.buffer);
        const ok = await transcodeToStandardCoverPng(rawFile, outPngPath);
        await fs.unlink(rawFile).catch(() => {});
        if (ok) {
          return { loaded: true, coverPngPath: outPngPath, source: 'dataUrl' };
        }
      } catch {
        await fs.unlink(rawFile).catch(() => {});
      }
    }
  }

  // 3. Embedded album art via music-metadata (fast, supports FLAC/MP3/M4A/OGG) before ffmpeg fallback
  const normalizedAudio = normalizeLocalCoverPath(options.sourceAudioPath);
  if (normalizedAudio) {
    try {
      const st = await fs.stat(normalizedAudio);
      if (st.isFile() && st.size > 0) {
        const meta = await parseFile(normalizedAudio, { skipCovers: false }).catch(() => null);
        const pic = meta?.common.picture?.[0];
        if (pic?.data && pic.data.length > 0 && pic.data.length <= MAX_COVER_BYTES) {
          const fmt = (pic.format || '').toLowerCase();
          const ext = fmt.includes('png') ? 'png' : fmt.includes('webp') ? 'webp' : 'jpg';
          const rawMetaFile = path.join(options.tmpDir, `cover_meta.${ext}`);
          try {
            await fs.writeFile(rawMetaFile, Buffer.from(pic.data));
            const ok = await transcodeToStandardCoverPng(rawMetaFile, outPngPath);
            await fs.unlink(rawMetaFile).catch(() => {});
            if (ok) {
              return { loaded: true, coverPngPath: outPngPath, source: 'embedded' };
            }
          } catch {
            await fs.unlink(rawMetaFile).catch(() => {});
          }
        }

        const extractedRaw = path.join(options.tmpDir, 'cover_embedded.png');
        const extRes = await runSimpleCommand(
          'ffmpeg',
          [
            '-y',
            '-hide_banner',
            '-loglevel',
            'error',
            '-i',
            normalizedAudio,
            '-an',
            '-map',
            '0:v:0',
            '-frames:v',
            '1',
            '-vf',
            "scale='min(1200,iw)':'min(1200,ih)':force_original_aspect_ratio=decrease,scale='max(2,trunc(iw/2)*2)':'max(2,trunc(ih/2)*2)',setsar=1,format=rgb24",
            extractedRaw,
          ],
          10_000
        );
        if (extRes.ok) {
          const extStat = await fs.stat(extractedRaw).catch(() => null);
          if (extStat && extStat.isFile() && extStat.size > 0) {
            await fs.rename(extractedRaw, outPngPath);
            return { loaded: true, coverPngPath: outPngPath, source: 'embedded' };
          }
        }
        await fs.unlink(extractedRaw).catch(() => {});
      }
    } catch {
      // fall through to none
    }
  }

  return {
    loaded: false,
    coverPngPath: null,
    source: 'none',
    warning: 'No cover art could be resolved; rendered with animated dark gradient backdrop.',
  };
}

function scoreFontFileCandidate(filePath: string): number {
  const lower = filePath.toLowerCase();
  let score = 0;
  if (lower.endsWith('.ttf') || lower.endsWith('.otf')) score += 10;
  if (lower.includes('bold') && !lower.includes('italic')) score += 5;
  else if (lower.includes('regular') || lower.includes('medium')) score += 3;
  if (lower.includes('italic') || lower.includes('oblique')) score -= 4;
  return score;
}

export async function probeInstalledFontMap(): Promise<{
  families: string[];
  fontFiles: Record<string, string>;
}> {
  const res = await runSimpleCommand('fc-list', [':', 'file', 'family'], 4500);
  if (!res.ok) return { families: [], fontFiles: {} };

  const familiesSet = new Set<string>();
  const bestFileByFamily = new Map<string, { filePath: string; score: number }>();

  for (const rawLine of res.stdout.split(/\r?\n/)) {
    const colonIdx = rawLine.indexOf(':');
    if (colonIdx <= 0) continue;
    const filePath = rawLine.slice(0, colonIdx).trim();
    const famPart = rawLine.slice(colonIdx + 1).trim();
    if (!famPart) continue;

    const isUsableFontFile = /\.(ttf|otf)$/i.test(filePath);
    const candidateScore = isUsableFontFile ? scoreFontFileCandidate(filePath) : -100;

    for (const part of famPart.split(',')) {
      const clean = part.trim();
      if (!clean) continue;
      familiesSet.add(clean);
      if (isUsableFontFile) {
        const prev = bestFileByFamily.get(clean);
        if (!prev || candidateScore > prev.score) {
          bestFileByFamily.set(clean, { filePath, score: candidateScore });
        }
      }
    }
  }

  const fontFiles: Record<string, string> = {};
  for (const [family, entry] of bestFileByFamily.entries()) {
    fontFiles[family] = entry.filePath;
  }

  return {
    families: Array.from(familiesSet),
    fontFiles,
  };
}

export async function probeInstalledFonts(): Promise<string[]> {
  const { families } = await probeInstalledFontMap();
  return families;
}

export function resolveAvailableFont(
  preferred: string | undefined | null,
  installed: string[],
  installedFontFiles?: Record<string, string> | null
): string {
  return resolveKaraokeVideoFont(preferred, installed, installedFontFiles).resolvedFamily;
}

function parseFfmpegMajorVersion(versionOutput: string): number {
  const firstLine = versionOutput.split(/\r?\n/)[0]?.trim() ?? '';
  const match = /ffmpeg version\s+([^\s]+)/i.exec(firstLine);
  const versionLabel = match?.[1] ?? null;
  if (!versionLabel) return 4;
  const numMatch = /(\d+)/.exec(versionLabel);
  const major = numMatch ? parseInt(numMatch[1]!, 10) : 4;
  return Number.isFinite(major) ? major : 4;
}

export async function probeFfmpegCapabilities(forceRefresh = false): Promise<ClipVideoCapabilities> {
  const now = Date.now();
  if (!forceRefresh && cachedCapabilities && now - cachedCapabilities.checkedAt < 60_000) {
    return cachedCapabilities.value;
  }

  const [ffVer, fpVer, encRes, fltRes, fontMap, driOk] = await Promise.all([
    runSimpleCommand('ffmpeg', ['-version'], 4000),
    runSimpleCommand('ffprobe', ['-version'], 4000),
    runSimpleCommand('ffmpeg', ['-hide_banner', '-encoders'], 4000),
    runSimpleCommand('ffmpeg', ['-hide_banner', '-filters'], 4000),
    probeInstalledFontMap(),
    fs
      .access('/dev/dri/renderD128')
      .then(() => true)
      .catch(() => false),
  ]);

  const ffmpegMajorVersion = parseFfmpegMajorVersion(ffVer.stdout || ffVer.stderr);
  const encText = `${encRes.stdout}\n${encRes.stderr}`;
  const fltText = `${fltRes.stdout}\n${fltRes.stderr}`;

  const libx264Available = /\blibx264\b/.test(encText);
  const vaapiEncoder = /\bh264_vaapi\b/.test(encText);
  const assFilterAvailable = /\bass\b/.test(fltText);
  const vaapiAvailable = Boolean(ffVer.ok && vaapiEncoder && driOk);

  const value: ClipVideoCapabilities = {
    ffmpegAvailable: ffVer.ok,
    ffprobeAvailable: fpVer.ok,
    libx264Available,
    vaapiAvailable,
    assFilterAvailable,
    installedFonts: fontMap.families,
    installedFontFiles: fontMap.fontFiles,
    ffmpegMajorVersion,
  };

  cachedCapabilities = { value, checkedAt: now };
  return value;
}

function sanitizeFfmpegColor(hex: string | undefined | null, fallback = '0xA855F7'): string {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `0x${clean.toUpperCase()}`;
  }
  return fallback;
}

export function getClipVideoResolution(aspect: ClipVideoAspect): { width: number; height: number } {
  return getClipVideoDimensions(aspect);
}

export interface BuildClipFiltergraphResult {
  filtergraph: string;
  extraInputFiles: string[];
  layout: ClipLayoutGeometry;
}

/**
 * Builds the Wave 3.2 true-CFR 30/60fps FFmpeg filtergraph using shared `computeClipLayoutGeometry`.
 *
 * Key Wave 3.2 fixes:
 * - Materialized opaque RGB24 `cover.png` passed with explicit `-framerate ${fps}` (no `image2` 25fps default!).
 * - Exact `settb=1/${fps},setpts=N,fps=${fps}` on the looped static canvas — eliminates `1/25` integer PTS
 *   quantization (`2-3-2-3` frame duplication) so `showfreqs`, `progressBar`, AND `libass` all advance
 *   smoothly at true 60fps (`16.667ms`/frame).
 * - Matching `W×H` + `setsar=1` on both `alphamerge` inputs + crisp accent-tinted rim border around rounded cover.
 * - Segmented `LIVE SPECTRUM` vertical bars (`showfreqs` at 93.75 Hz native hop -> `fps=${fps},settb=1/${fps}`)
 *   strictly bounded inside `layout.spectrumBarsBox` (below `LIVE SPECTRUM` label, zero title overlap).
 */
export function buildClipFiltergraphSpec(opts: {
  aspect: ClipVideoAspect;
  fps: ClipVideoFps;
  durationSec: number;
  lineCount?: ClipVideoLineCount;
  hasCover: boolean;
  layoutHasCover?: boolean;
  animatedBackdrop?: boolean;
  showHeader: boolean;
  showWaveform: boolean;
  hasLyrics?: boolean;
  hasMetadata?: boolean;
  hasAss: boolean;
  hasFontsDir?: boolean;
  accentHex?: string;
  useVaapiUpload?: boolean;
}): BuildClipFiltergraphResult {
  const effectiveLayoutHasCover =
    typeof opts.layoutHasCover === 'boolean' ? opts.layoutHasCover : opts.hasCover;
  const animatedBackdrop = opts.animatedBackdrop !== false;

  const layout = computeClipLayoutGeometry({
    aspect: opts.aspect,
    showHeader: opts.showHeader,
    showSpectrum: opts.showWaveform,
    hasCover: effectiveLayoutHasCover,
    hasLyrics: opts.hasLyrics ?? opts.hasAss,
    hasMetadata: opts.hasMetadata ?? false,
    lineCount: opts.lineCount ?? 3,
  });

  const { width, height } = layout;
  const fps = opts.fps === 60 ? 60 : 30;
  const durStr = Math.max(0.5, opts.durationSec).toFixed(3);
  const loopFrames = Math.max(1, Math.ceil(opts.durationSec * fps) + fps);
  const accentColor = sanitizeFfmpegColor(opts.accentHex, '0xA855F7');

  const extraInputFiles: string[] = [];
  const nextInputIdx = (filename: string): number => {
    extraInputFiles.push(filename);
    return extraInputFiles.length; // Input 0 is always audio.wav
  };

  const coverIdx = opts.hasCover ? nextInputIdx('cover.png') : -1;
  const auraPrimaryIdx = animatedBackdrop
    ? nextInputIdx('aura_primary.png')
    : layout.auraCenter
      ? nextInputIdx('aura.png')
      : -1;
  const auraSecondaryIdx = animatedBackdrop ? nextInputIdx('aura_secondary.png') : -1;
  const shadowIdx = opts.hasCover && layout.coverBox ? nextInputIdx('cover_shadow.png') : -1;
  const maskIdx = opts.hasCover && layout.coverBox ? nextInputIdx('cover_mask.png') : -1;
  const rimIdx = opts.hasCover && layout.coverBox ? nextInputIdx('cover_rim.png') : -1;
  const specCardIdx = opts.showWaveform && layout.spectrumBox ? nextInputIdx('spectrum_card.png') : -1;

  const chains: string[] = [];
  let currentLabel = 'base_v';

  if (animatedBackdrop) {
    // 1A. Animated 60fps Atmospheric Backdrop: oversized blurred cover + Ken Burns drift + dual drifting radial auras + pre-loop vignette
    if (opts.hasCover && coverIdx > 0) {
      const bgW = width + 160; // even (+160)
      const bgH = height + 100; // even (+100)
      if (layout.coverBox) {
        chains.push(`[${coverIdx}:v]split=2[cov_bg_src][cov_card_src]`);
      } else {
        chains.push(`[${coverIdx}:v]copy[cov_bg_src]`);
      }
      chains.push(
        `[cov_bg_src]scale=${bgW}:${bgH}:force_original_aspect_ratio=increase,crop=${bgW}:${bgH},setsar=1,gblur=sigma=42:steps=2,eq=brightness=-0.26:saturation=1.22,vignette=PI/4,format=yuv420p[bg_still]`
      );
      chains.push(
        `[bg_still]loop=loop=${loopFrames}:size=1:start=0,settb=1/${fps},setpts=N,trim=duration=${durStr},crop=w=${width}:h=${height}:x='(in_w-out_w)/2+48*sin(2*PI*t/12)':y='(in_h-out_h)/2+30*cos(2*PI*t/15)',setsar=1[bg_kb]`
      );
    } else {
      chains.push(
        `color=c=0x0B0C14:s=${width}x${height}:r=${fps}:d=${durStr},settb=1/${fps},setsar=1,format=yuv420p[bg_kb]`
      );
    }

    let bgLabel = 'bg_kb';
    if (auraPrimaryIdx > 0) {
      const a1W = opts.aspect === '16:9' ? 880 : 760;
      const a1H = opts.aspect === '16:9' ? 820 : 760;
      const cx1 = layout.auraCenter ? layout.auraCenter.x : Math.round(width * 0.25);
      const cy1 = layout.auraCenter ? layout.auraCenter.y : Math.round(height * 0.34);
      const baseX1 = Math.round(cx1 - a1W / 2);
      const baseY1 = Math.round(cy1 - a1H / 2);
      const ampX1 = opts.hasCover ? 52 : 110;
      const ampY1 = opts.hasCover ? 34 : 74;
      chains.push(`[${auraPrimaryIdx}:v]scale=${a1W}:${a1H}:flags=bilinear,setsar=1,format=yuva420p[aura_p]`);
      chains.push(
        `[${bgLabel}][aura_p]overlay=x='${baseX1}+${ampX1}*sin(2*PI*t/9)':y='${baseY1}+${ampY1}*cos(2*PI*t/11)':eval=frame:eof_action=repeat:format=yuv420[bg_a1]`
      );
      bgLabel = 'bg_a1';
    }
    if (auraSecondaryIdx > 0) {
      const a2W = opts.aspect === '16:9' ? 980 : 820;
      const a2H = opts.aspect === '16:9' ? 880 : 820;
      const cx2 = Math.round(width * 0.78);
      const cy2 = Math.round(height * 0.68);
      const baseX2 = Math.round(cx2 - a2W / 2);
      const baseY2 = Math.round(cy2 - a2H / 2);
      const ampX2 = opts.hasCover ? 68 : 130;
      const ampY2 = opts.hasCover ? 42 : 84;
      chains.push(`[${auraSecondaryIdx}:v]scale=${a2W}:${a2H}:flags=bilinear,setsar=1,format=yuva420p[aura_s2]`);
      chains.push(
        `[${bgLabel}][aura_s2]overlay=x='${baseX2}+${ampX2}*cos(2*PI*t/10)':y='${baseY2}+${ampY2}*sin(2*PI*t/13)':eval=frame:eof_action=repeat:format=yuv420[bg_a2]`
      );
      bgLabel = 'bg_a2';
    }
    currentLabel = bgLabel;
  } else {
    // 1B. Static Atmospheric Base (when user explicitly toggles Animated Backdrop OFF) — finite loop!
    if (opts.hasCover && coverIdx > 0) {
      if (layout.coverBox) {
        chains.push(`[${coverIdx}:v]split=2[cov_bg_src][cov_card_src]`);
        chains.push(
          `[cov_bg_src]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,gblur=sigma=42:steps=2,eq=brightness=-0.26:saturation=1.22,vignette=PI/4,format=yuv420p[still_0]`
        );
      } else {
        chains.push(
          `[${coverIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,gblur=sigma=42:steps=2,eq=brightness=-0.26:saturation=1.22,vignette=PI/4,format=yuv420p[still_0]`
        );
      }
    } else {
      chains.push(
        `color=c=0x0B0C14:s=${width}x${height}:d=1:r=${fps},trim=end_frame=1,setsar=1,vignette=PI/3.6,format=yuv420p[still_0]`
      );
    }

    let stillLabel = 'still_0';
    if (auraPrimaryIdx > 0 && layout.auraCenter) {
      const auraW = opts.aspect === '16:9' ? 980 : 780;
      const auraH = opts.aspect === '16:9' ? 900 : 780;
      const auraX = Math.round(layout.auraCenter.x - auraW / 2);
      const auraY = Math.round(layout.auraCenter.y - auraH / 2);
      chains.push(`[${auraPrimaryIdx}:v]scale=${auraW}:${auraH}:flags=bilinear,setsar=1,format=yuva420p[aura_s]`);
      chains.push(`[${stillLabel}][aura_s]overlay=x=${auraX}:y=${auraY}:format=yuv420[still_aura]`);
      stillLabel = 'still_aura';
    }
    chains.push(
      `[${stillLabel}]setsar=1,loop=loop=${loopFrames}:size=1:start=0,settb=1/${fps},setpts=N,trim=duration=${durStr},format=yuv420p[base_v]`
    );
  }

  // 2. Rounded Cover Art Card (single-frame overlays with eof_action=repeat — zero extra loops!)
  if (opts.hasCover && layout.coverBox && shadowIdx > 0 && maskIdx > 0 && rimIdx > 0) {
    const cb = layout.coverBox;
    const shadowPad = 28;
    chains.push(`[${shadowIdx}:v]setsar=1,format=yuva420p[cov_sh]`);
    chains.push(
      `[${currentLabel}][cov_sh]overlay=x=${cb.x - shadowPad}:y=${cb.y - shadowPad}:eof_action=repeat:format=yuv420[v_sh]`
    );
    chains.push(
      `[cov_card_src]scale=${cb.width}:${cb.height}:force_original_aspect_ratio=increase,crop=${cb.width}:${cb.height},setsar=1,format=rgba[cov_sq]`
    );
    chains.push(`[${maskIdx}:v]scale=${cb.width}:${cb.height},setsar=1,format=gray[cov_mask]`);
    chains.push(`[cov_sq][cov_mask]alphamerge,format=yuva420p[cov_round]`);
    chains.push(
      `[v_sh][cov_round]overlay=x=${cb.x}:y=${cb.y}:eof_action=repeat:format=yuv420[v_cov_inner]`
    );
    chains.push(`[${rimIdx}:v]scale=${cb.width}:${cb.height},setsar=1,format=yuva420p[cov_rim]`);
    chains.push(
      `[v_cov_inner][cov_rim]overlay=x=${cb.x}:y=${cb.y}:eof_action=repeat:format=yuv420[v_cov]`
    );
    currentLabel = 'v_cov';
  }

  // 3. Frosted Dark Rounded Card Container for LIVE SPECTRUM (strictly inside layout.spectrumBox)
  if (opts.showWaveform && layout.spectrumBox && specCardIdx > 0) {
    const sb = layout.spectrumBox;
    chains.push(`[${specCardIdx}:v]setsar=1,format=yuva420p[scard]`);
    chains.push(
      `[${currentLabel}][scard]overlay=x=${sb.x}:y=${sb.y}:eof_action=repeat:format=yuv420[v_scard]`
    );
    currentLabel = 'v_scard';
  }

  // 4. True-CFR Segmented LIVE SPECTRUM Vertical Bars strictly inside layout.spectrumBarsBox
  // Pass `r=${fps}` directly to showfreqs (which otherwise defaults to 25 fps!) and DO NOT
  // insert `fps=...,settb=...` between showfreqs and overlay — FFmpeg 6.1.1 hits a framesync/vf_fps
  // deadlock & multi-GB RAM leak when vf_fps sits upstream of overlay.
  if (opts.showWaveform && layout.spectrumBarsBox) {
    const bars = layout.spectrumBarsBox;
    const barStep = bars.width >= 400 ? 14 : bars.width >= 240 ? 11 : 9;

    chains.push(
      `[0:a]showfreqs=s=${bars.width}x${bars.height}:r=${fps}:mode=bar:ascale=log:fscale=log:win_size=2048:overlap=0.75:averaging=2:cmode=combined:colors=${accentColor}|${accentColor},drawgrid=w=${barStep}:h=7:t=2:c=0x000000,colorkey=0x000000:0.06:0.04,setsar=1,format=yuva420p[spec]`
    );
    chains.push(
      `[${currentLabel}][spec]overlay=x=${bars.x}:y=${bars.y}:eval=frame:shortest=1:format=yuv420[v_spec]`
    );
    currentLabel = 'v_spec';
  }

  // 5. True-CFR Accent-Matched Progress Bar strictly isolated inside layout.progressBarBox
  const pb = layout.progressBarBox;
  chains.push(
    `color=c=0xFFFFFF@0.16:s=${pb.width}x${pb.height}:r=${fps}:d=${durStr},settb=1/${fps},setsar=1,format=rgba[ptrack]`
  );
  chains.push(
    `color=c=${accentColor}@0.96:s=${pb.width}x${pb.height}:r=${fps}:d=${durStr},settb=1/${fps},setsar=1,format=rgba[pfill]`
  );
  chains.push(
    `[ptrack][pfill]overlay=x='-w+w*min(1,t/${durStr})':y=0:eval=frame:shortest=1:format=auto,format=yuva420p[pbar]`
  );
  chains.push(
    `[${currentLabel}][pbar]overlay=x=${pb.x}:y=${pb.y}:eval=frame:shortest=1:format=yuv420[v_bar]`
  );
  currentLabel = 'v_bar';

  // 6. Burned-in ASS Karaoke Subtitles, Smooth \move Transitions, Header & Metadata
  if (opts.hasAss) {
    const assFilter = opts.hasFontsDir
      ? `ass=filename='karaoke.ass':fontsdir='fonts'`
      : `ass=filename='karaoke.ass'`;
    chains.push(`[${currentLabel}]${assFilter}[v_ass]`);
    currentLabel = 'v_ass';
  }

  // 7. Final Pixel Format / Exact CFR Frame Rate Normalization
  if (opts.useVaapiUpload) {
    chains.push(`[${currentLabel}]fps=${fps},settb=1/${fps},setsar=1,format=nv12,hwupload[vout]`);
  } else {
    chains.push(`[${currentLabel}]fps=${fps},settb=1/${fps},setsar=1,format=yuv420p[vout]`);
  }

  return {
    filtergraph: chains.join(';\n'),
    extraInputFiles,
    layout,
  };
}

export function buildClipFiltergraph(opts: {
  aspect: ClipVideoAspect;
  fps: ClipVideoFps;
  durationSec: number;
  lineCount?: ClipVideoLineCount;
  hasCover: boolean;
  layoutHasCover?: boolean;
  animatedBackdrop?: boolean;
  showHeader: boolean;
  showWaveform: boolean;
  hasLyrics?: boolean;
  hasMetadata?: boolean;
  hasAss: boolean;
  hasFontsDir?: boolean;
  accentHex?: string;
  useVaapiUpload?: boolean;
}): string {
  return buildClipFiltergraphSpec(opts).filtergraph;
}

async function verifyMp4WithFfprobe(
  filePath: string,
  expectedDurationSec: number
): Promise<{
  ok: boolean;
  error?: string;
  durationSec?: number;
  rFrameRate?: string;
  avgFrameRate?: string;
}> {
  const res = await runSimpleCommand(
    'ffprobe',
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    8000
  );
  if (!res.ok) {
    return { ok: false, error: `ffprobe failed: ${res.stderr.trim() || 'invalid MP4'}` };
  }
  try {
    const parsed = JSON.parse(res.stdout) as {
      format?: { duration?: string };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        avg_frame_rate?: string;
      }>;
    };
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    if (!videoStream || !audioStream) {
      return { ok: false, error: 'Output MP4 is missing video or audio stream.' };
    }
    const actualDuration = Number(parsed.format?.duration ?? 0);
    if (!Number.isFinite(actualDuration) || actualDuration <= 0) {
      return { ok: false, error: 'Output MP4 has invalid duration.' };
    }
    if (Math.abs(actualDuration - expectedDurationSec) > 0.25) {
      return {
        ok: false,
        error: `Output MP4 duration mismatch (${actualDuration.toFixed(2)}s vs expected ${expectedDurationSec.toFixed(2)}s).`,
      };
    }
    return {
      ok: true,
      durationSec: actualDuration,
      rFrameRate: videoStream.r_frame_rate,
      avgFrameRate: videoStream.avg_frame_rate,
    };
  } catch (err) {
    return { ok: false, error: `ffprobe parse error: ${String(err)}` };
  }
}

function runFfmpegEncodePass(params: {
  job: ActiveClipJob;
  jobId: string;
  tmpDir: string;
  filterScriptPath: string;
  ffmpegMajor: number;
  fps: ClipVideoFps;
  extraInputFiles: string[];
  durationSec: number;
  partPath: string;
  useVaapi: boolean;
  onProgress?: (progress: ClipVideoExportProgress) => void;
}): Promise<{ ok: boolean; cancelled: boolean; stderr: string }> {
  return new Promise((resolve) => {
    const {
      job,
      jobId,
      tmpDir,
      filterScriptPath,
      ffmpegMajor,
      fps,
      extraInputFiles,
      durationSec,
      partPath,
      useVaapi,
      onProgress,
    } = params;

    if (job.cancelled) {
      resolve({ ok: false, cancelled: true, stderr: '' });
      return;
    }

    const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];
    if (useVaapi) {
      args.push('-vaapi_device', '/dev/dri/renderD128');
    }

    args.push('-i', 'audio.wav');
    // Explicitly stamp every static image input with target CFR framerate (never default 25fps!)
    for (const file of extraInputFiles) {
      args.push('-framerate', String(fps), '-i', file);
    }

    // Use modern -/filter_complex on ffmpeg >= 7 and -filter_complex_script on ffmpeg < 7
    if (ffmpegMajor >= 7) {
      args.push('-/filter_complex', filterScriptPath);
    } else {
      args.push('-filter_complex_script', filterScriptPath);
    }

    args.push('-map', '[vout]', '-map', '0:a:0');

    // Enforce strict CFR output cadence across FFmpeg 4.x (-vsync cfr) and FFmpeg 6+/7+/9+ (-fps_mode cfr)
    if (ffmpegMajor >= 6) {
      args.push('-fps_mode', 'cfr', '-r', String(fps));
    } else {
      args.push('-vsync', 'cfr', '-r', String(fps));
    }

    if (useVaapi) {
      args.push('-c:v', 'h264_vaapi', '-qp', '20', '-g', String(fps * 2), '-bf', '0');
    } else {
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '18',
        '-g',
        String(fps * 2),
        '-bf',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-profile:v',
        'high'
      );
    }

    args.push(
      '-c:a',
      'aac',
      '-b:a',
      '256k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      '-t',
      durationSec.toFixed(3),
      '-progress',
      'pipe:1',
      '-nostats',
      partPath
    );

    const encoder: 'h264_vaapi' | 'libx264' = useVaapi ? 'h264_vaapi' : 'libx264';
    let stderr = '';
    let stdoutBuf = '';
    let curFps: number | undefined;
    let curSpeed: number | undefined;
    let lastEmit = 0;

    let child: ChildProcess;
    try {
      child = spawn('ffmpeg', args, {
        cwd: tmpDir,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolve({ ok: false, cancelled: false, stderr: String(err) });
      return;
    }

    job.child = child;

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() ?? '';

      for (const line of lines) {
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        const val = line.slice(eqIdx + 1).trim();

        if (key === 'fps') {
          const parsedFps = parseFloat(val);
          if (Number.isFinite(parsedFps) && parsedFps >= 0) curFps = parsedFps;
        } else if (key === 'speed') {
          const parsedSpeed = parseFloat(val.replace(/x$/i, ''));
          if (Number.isFinite(parsedSpeed) && parsedSpeed > 0) curSpeed = parsedSpeed;
        } else if (key === 'out_time_us' || key === 'out_time_ms') {
          const rawNum = parseInt(val, 10);
          if (Number.isFinite(rawNum) && rawNum >= 0) {
            const elapsedSec = rawNum / 1_000_000;
            const now = Date.now();
            if (now - lastEmit >= 120) {
              lastEmit = now;
              const pct = Math.max(
                2,
                Math.min(97, Math.round((elapsedSec / Math.max(0.5, durationSec)) * 95) + 2)
              );
              const remainingClipSec = Math.max(0, durationSec - elapsedSec);
              const etaSec = curSpeed && curSpeed > 0.05 ? Math.round(remainingClipSec / curSpeed) : undefined;
              onProgress?.({
                jobId,
                stage: useVaapi ? 'Encoding H.264 (VAAPI GPU)…' : 'Encoding H.264 (CPU libx264)…',
                pct,
                fps: curFps,
                etaSec,
                encoder,
              });
            }
          }
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 8192) {
        stderr = stderr.slice(-8192);
      }
    });

    child.on('error', (err) => {
      job.child = null;
      resolve({ ok: false, cancelled: job.cancelled, stderr: `${stderr}\n${err.message}` });
    });

    child.on('close', (code) => {
      job.child = null;
      if (job.killTimer) {
        clearTimeout(job.killTimer);
        job.killTimer = null;
      }
      resolve({
        ok: code === 0 && !job.cancelled,
        cancelled: job.cancelled,
        stderr: stderr.trim(),
      });
    });
  });
}

async function stageOptionalFontFile(
  fontFilePath: string | null | undefined,
  tmpDir: string
): Promise<boolean> {
  if (!fontFilePath || typeof fontFilePath !== 'string') return false;
  const trimmed = fontFilePath.trim();
  if (!/\.(ttf|otf)$/i.test(trimmed)) return false;
  try {
    const resolved = await fs.realpath(trimmed);
    const st = await fs.stat(resolved);
    if (!st.isFile() || st.size <= 0 || st.size > 25 * 1024 * 1024) return false;
    const fontsDir = path.join(tmpDir, 'fonts');
    await fs.mkdir(fontsDir, { recursive: true });
    const ext = path.extname(resolved).toLowerCase() === '.otf' ? '.otf' : '.ttf';
    await fs.copyFile(resolved, path.join(fontsDir, `karaoke_font${ext}`));
    return true;
  } catch {
    return false;
  }
}

export async function exportClipKaraokeVideo(
  options: RunClipVideoExportOptions
): Promise<ClipVideoExportResult> {
  const { jobId, wavBytes, outputPath, durationSec, aspect, fps } = options;

  // Strict IPC/input validation
  if (!jobId || typeof jobId !== 'string') {
    return { ok: false, error: 'Missing export job ID.' };
  }
  if (!outputPath || typeof outputPath !== 'string') {
    return { ok: false, error: 'Missing destination MP4 path.' };
  }
  if (!(wavBytes instanceof Uint8Array) || wavBytes.byteLength <= 44) {
    return { ok: false, error: 'Rendered clip audio buffer is empty or invalid.' };
  }
  if (!Number.isFinite(durationSec) || durationSec < 0.5 || durationSec > 180) {
    return { ok: false, error: 'Clip video duration must be between 0.5s and 180s.' };
  }
  if (aspect !== '9:16' && aspect !== '1:1' && aspect !== '16:9') {
    return { ok: false, error: 'Unsupported aspect ratio.' };
  }
  if (fps !== 30 && fps !== 60) {
    return { ok: false, error: 'Unsupported frame rate.' };
  }
  if (options.lineCount !== undefined && options.lineCount !== 3 && options.lineCount !== 5) {
    return { ok: false, error: 'Unsupported karaoke line count (must be 3 or 5).' };
  }
  if (options.animationMode !== undefined && !isValidClipAnimationMode(options.animationMode)) {
    return { ok: false, error: 'Unsupported karaoke animation mode.' };
  }
  if (options.accentHex !== undefined && options.accentHex !== '' && !isValidHexColor(options.accentHex)) {
    return { ok: false, error: 'Invalid accent color hex (expected #RRGGBB).' };
  }

  const lineCount: ClipVideoLineCount = options.lineCount === 5 ? 5 : 3;
  const validatedAccentHex =
    options.accentHex && isValidHexColor(options.accentHex) ? options.accentHex : '#A855F7';

  const caps = await probeFfmpegCapabilities();
  if (!caps.ffmpegAvailable || !caps.ffprobeAvailable) {
    return {
      ok: false,
      error: 'ffmpeg and ffprobe are required for MP4 karaoke export. Install ffmpeg on your system and retry.',
    };
  }
  if (!caps.libx264Available && !caps.vaapiAvailable) {
    return {
      ok: false,
      error: 'No H.264 video encoder (libx264 or h264_vaapi) was found in your ffmpeg build.',
    };
  }

  const resolvedDest = path.resolve(outputPath);
  const destDir = path.dirname(resolvedDest);
  const baseNoExt = path.basename(resolvedDest, path.extname(resolvedDest));
  const partPath = path.join(destDir, `.${baseNoExt}.${jobId.replace(/[^a-zA-Z0-9_-]/g, '')}.part.mp4`);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-clip-'));
  const job: ActiveClipJob = {
    child: null,
    cancelled: false,
    partPath,
    tmpDir,
    killTimer: null,
  };
  activeClipJobs.set(jobId, job);

  let succeeded = false;
  const warnings: string[] = [];

  try {
    await fs.mkdir(destDir, { recursive: true });

    options.onProgress?.({
      jobId,
      stage: 'Preparing audio, cover art & karaoke subtitles…',
      pct: 2,
    });

    await fs.writeFile(path.join(tmpDir, 'audio.wav'), wavBytes);

    const coverResult = await resolveAndMaterializeCoverPng({
      tmpDir,
      coverImagePath: options.coverImagePath,
      coverDataUrl: options.coverDataUrl,
      sourceAudioPath: options.sourceAudioPath,
    });
    const hasCover = coverResult.loaded;
    if (!hasCover && options.showHeader && coverResult.warning) {
      warnings.push(coverResult.warning);
    }

    const hasAss = Boolean(
      caps.assFilterAvailable &&
      options.hasAssEvents &&
      options.assContent &&
      options.assContent.trim().length > 0
    );
    if (hasAss && options.assContent) {
      await fs.writeFile(path.join(tmpDir, 'karaoke.ass'), options.assContent, 'utf8');
    }

    const hasFontsDir = hasAss ? await stageOptionalFontFile(options.fontFilePath, tmpDir) : false;

    const effectiveLayoutHasCover =
      typeof options.layoutHasCover === 'boolean' ? options.layoutHasCover : hasCover;
    const animatedBackdrop = options.animatedBackdrop !== false;

    const commonSpecOpts = {
      aspect,
      fps,
      durationSec,
      lineCount,
      hasCover,
      layoutHasCover: effectiveLayoutHasCover,
      animatedBackdrop,
      showHeader: options.showHeader,
      showWaveform: options.showWaveform,
      hasLyrics: options.hasLyrics ?? hasAss,
      hasMetadata: options.hasMetadata ?? false,
      hasAss,
      hasFontsDir,
      accentHex: validatedAccentHex,
    };

    const previewSpec = buildClipFiltergraphSpec({
      ...commonSpecOpts,
      useVaapiUpload: false,
    });

    // Generate crisp zero-dependency PNG masks/plates matched pixel-for-pixel to layout geometry
    const assetWrites: Array<Promise<void>> = [];
    if (animatedBackdrop) {
      const primaryAlpha = hasCover ? 0.16 : 0.34;
      const secondaryAlpha = hasCover ? 0.18 : 0.28;
      assetWrites.push(
        fs.writeFile(
          path.join(tmpDir, 'aura_primary.png'),
          createRadialAuraPng(256, validatedAccentHex, primaryAlpha)
        )
      );
      assetWrites.push(
        fs.writeFile(
          path.join(tmpDir, 'aura_secondary.png'),
          createRadialAuraPng(256, validatedAccentHex, secondaryAlpha)
        )
      );
    } else if (previewSpec.layout.auraCenter) {
      assetWrites.push(
        fs.writeFile(path.join(tmpDir, 'aura.png'), createRadialAuraPng(256, validatedAccentHex, 0.28))
      );
    }
    if (hasCover && previewSpec.layout.coverBox) {
      const cb = previewSpec.layout.coverBox;
      assetWrites.push(
        fs.writeFile(
          path.join(tmpDir, 'cover_mask.png'),
          createRoundedRectMaskPng(cb.width, cb.height, previewSpec.layout.coverRadiusPx)
        )
      );
      assetWrites.push(
        fs.writeFile(
          path.join(tmpDir, 'cover_shadow.png'),
          createCoverShadowPng(cb.width, cb.height, previewSpec.layout.coverRadiusPx, 28)
        )
      );
      assetWrites.push(
        fs.writeFile(
          path.join(tmpDir, 'cover_rim.png'),
          createCoverRimPng(cb.width, cb.height, previewSpec.layout.coverRadiusPx, validatedAccentHex)
        )
      );
    }
    if (options.showWaveform && previewSpec.layout.spectrumBox) {
      const sb = previewSpec.layout.spectrumBox;
      assetWrites.push(
        fs.writeFile(
          path.join(tmpDir, 'spectrum_card.png'),
          createSpectrumCardPng(sb.width, sb.height, 18, validatedAccentHex)
        )
      );
    }
    await Promise.all(assetWrites);

    const filterScriptPath = path.join(tmpDir, 'filtergraph.txt');
    const tryVaapi = Boolean(options.preferVaapi && caps.vaapiAvailable);

    let usedEncoder: 'h264_vaapi' | 'libx264' = tryVaapi ? 'h264_vaapi' : 'libx264';
    let encodeResult: { ok: boolean; cancelled: boolean; stderr: string } = {
      ok: false,
      cancelled: false,
      stderr: '',
    };

    if (tryVaapi) {
      const gpuLockToken = `video-export-${jobId}-${Date.now()}`;
      if (tryAcquireGpuLock('video-export', gpuLockToken)) {
        try {
          const vaapiSpec = buildClipFiltergraphSpec({
            ...commonSpecOpts,
            useVaapiUpload: true,
          });
          await fs.writeFile(filterScriptPath, vaapiSpec.filtergraph, 'utf8');
          encodeResult = await runFfmpegEncodePass({
            job,
            jobId,
            tmpDir,
            filterScriptPath,
            ffmpegMajor: caps.ffmpegMajorVersion,
            fps,
            extraInputFiles: vaapiSpec.extraInputFiles,
            durationSec,
            partPath,
            useVaapi: true,
            onProgress: options.onProgress,
          });
        } finally {
          releaseGpuLock('video-export', gpuLockToken);
        }

        if (!encodeResult.ok && !encodeResult.cancelled && caps.libx264Available) {
          await fs.unlink(partPath).catch(() => {});
          usedEncoder = 'libx264';
          options.onProgress?.({
            jobId,
            stage: 'VAAPI unavailable — switching to CPU libx264…',
            pct: 5,
            encoder: 'libx264',
          });
        }
      } else {
        usedEncoder = 'libx264';
        warnings.push('GPU busy with another task — encoded using CPU libx264.');
        options.onProgress?.({
          jobId,
          stage: 'GPU busy — encoding on CPU libx264…',
          pct: 5,
          encoder: 'libx264',
        });
      }
    }

    if (!encodeResult.ok && !encodeResult.cancelled) {
      if (!caps.libx264Available) {
        return {
          ok: false,
          error: encodeResult.stderr || 'H.264 video encoding failed.',
        };
      }
      usedEncoder = 'libx264';
      await fs.writeFile(filterScriptPath, previewSpec.filtergraph, 'utf8');
      encodeResult = await runFfmpegEncodePass({
        job,
        jobId,
        tmpDir,
        filterScriptPath,
        ffmpegMajor: caps.ffmpegMajorVersion,
        fps,
        extraInputFiles: previewSpec.extraInputFiles,
        durationSec,
        partPath,
        useVaapi: false,
        onProgress: options.onProgress,
      });
    }

    if (encodeResult.cancelled || job.cancelled) {
      return { ok: false, cancelled: true };
    }

    if (!encodeResult.ok) {
      return {
        ok: false,
        error: encodeResult.stderr || 'ffmpeg exited with a non-zero status.',
      };
    }

    options.onProgress?.({
      jobId,
      stage: 'Verifying MP4 streams with ffprobe…',
      pct: 98,
      encoder: usedEncoder,
    });

    const probe = await verifyMp4WithFfprobe(partPath, durationSec);
    if (!probe.ok) {
      return {
        ok: false,
        error: probe.error || 'Exported MP4 failed verification.',
      };
    }

    await fs.rename(partPath, resolvedDest);
    succeeded = true;

    const { width, height } = getClipVideoResolution(aspect);
    options.onProgress?.({
      jobId,
      stage: 'Export complete',
      pct: 100,
      encoder: usedEncoder,
    });

    return {
      ok: true,
      filePath: resolvedDest,
      encoderUsed: usedEncoder,
      durationSec: probe.durationSec ?? durationSec,
      width,
      height,
      coverLoaded: hasCover,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  } catch (err) {
    if (job.cancelled) {
      return { ok: false, cancelled: true };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (job.killTimer) {
      clearTimeout(job.killTimer);
      job.killTimer = null;
    }
    activeClipJobs.delete(jobId);
    if (!succeeded) {
      await fs.unlink(partPath).catch(() => {});
    }
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export function cancelClipVideoExport(jobId: string): boolean {
  const job = activeClipJobs.get(jobId);
  if (!job) return false;
  job.cancelled = true;
  if (job.child && !job.child.killed) {
    try {
      job.child.kill('SIGTERM');
    } catch {
      // ignore
    }
    const childRef = job.child;
    job.killTimer = setTimeout(() => {
      try {
        if (!childRef.killed) childRef.kill('SIGKILL');
      } catch {
        // ignore
      }
    }, 1500);
  }
  return true;
}

export function stopAllClipVideoExports(): void {
  for (const jobId of Array.from(activeClipJobs.keys())) {
    cancelClipVideoExport(jobId);
  }
}
