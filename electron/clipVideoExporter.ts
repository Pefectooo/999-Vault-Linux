import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import {
  computeClipLayoutGeometry,
  isValidHexColor,
  parseCssColorRgba,
  resolveKaraokeVideoFont,
  type ClipLayoutGeometry,
} from '../src/audio/resolveKaraokeVideoStyle.js';
import type {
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
  assContent?: string | null;
  hasAssEvents?: boolean;
  hasLyrics?: boolean;
  hasMetadata?: boolean;
  coverImagePath?: string | null;
  showHeader: boolean;
  showWaveform: boolean;
  accentHex?: string;
  fontFilePath?: string | null;
  preferVaapi?: boolean;
  onProgress?: (progress: ClipVideoExportProgress) => void;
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
// Radial Cover Aura, and Sleek Dark Rounded Spectrum Card)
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
      // Smooth ~1.3px anti-aliased transition across the rounded corner edge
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
 * Generates a soft dark drop-shadow + subtle translucent rim plate behind rounded cover art.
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
  const cy = height / 2 + 6; // subtle downward drop offset
  const r = Math.max(1, Math.min(radiusPx, Math.min(halfW, halfH)));

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - cy;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - cx;
      const d = roundedRectSignedDistance(px, py, halfW, halfH, r);
      let alpha = 0;
      if (d <= 0) {
        alpha = 0.62;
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
 * Generates a smooth cover-tinted radial aura glow PNG (scaled smoothly by FFmpeg).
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
 * Generates a dark frosted rounded container card PNG for the LIVE SPECTRUM panel.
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
      const isBorder = d > -1.7 && d <= 0.4;
      if (isBorder) {
        // Subtle 1.5px glass rim subtly tinted with accent
        rgba[idx] = Math.round(255 * 0.72 + accent.r * 0.28);
        rgba[idx + 1] = Math.round(255 * 0.72 + accent.g * 0.28);
        rgba[idx + 2] = Math.round(255 * 0.72 + accent.b * 0.28);
        rgba[idx + 3] = Math.round(0.2 * inside * 255);
      } else {
        // Deep matte obsidian tint (0x0A0C12 @ 64%)
        rgba[idx] = 10;
        rgba[idx + 1] = 12;
        rgba[idx + 2] = 18;
        rgba[idx + 3] = Math.round(0.64 * inside * 255);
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
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  if (aspect === '16:9') return { width: 1920, height: 1080 };
  return { width: 1080, height: 1920 };
}

export interface BuildClipFiltergraphResult {
  filtergraph: string;
  extraInputFiles: string[];
  layout: ClipLayoutGeometry;
}

/**
 * Builds the non-overlapping Wave 3.1 FFmpeg filtergraph using shared `computeClipLayoutGeometry`.
 * Static layers (blurred cover backdrop, radial aura glow, rounded cover + shadow, dark frosted
 * spectrum card) are composited ONCE onto a single still frame and looped cleanly, keeping CPU
 * utilization minimal while running smooth segmented LIVE SPECTRUM bars + thin progress bar + libass.
 */
export function buildClipFiltergraphSpec(opts: {
  aspect: ClipVideoAspect;
  fps: ClipVideoFps;
  durationSec: number;
  lineCount?: ClipVideoLineCount;
  hasCover: boolean;
  showHeader: boolean;
  showWaveform: boolean;
  hasLyrics?: boolean;
  hasMetadata?: boolean;
  hasAss: boolean;
  hasFontsDir?: boolean;
  accentHex?: string;
  useVaapiUpload?: boolean;
}): BuildClipFiltergraphResult {
  const layout = computeClipLayoutGeometry({
    aspect: opts.aspect,
    showHeader: opts.showHeader,
    showSpectrum: opts.showWaveform,
    hasCover: opts.hasCover,
    hasLyrics: opts.hasLyrics ?? opts.hasAss,
    hasMetadata: opts.hasMetadata ?? false,
    lineCount: opts.lineCount ?? 3,
  });

  const { width, height } = layout;
  const durStr = Math.max(0.5, opts.durationSec).toFixed(3);
  const accentColor = sanitizeFfmpegColor(opts.accentHex, '0xA855F7');

  const extraInputFiles: string[] = [];
  const nextInputIdx = (filename: string): number => {
    extraInputFiles.push(filename);
    return extraInputFiles.length; // Input 0 is always audio.wav
  };

  const coverIdx = opts.hasCover ? nextInputIdx('cover.img') : -1;
  const auraIdx = layout.auraCenter ? nextInputIdx('aura.png') : -1;
  const shadowIdx = opts.hasCover && layout.coverBox ? nextInputIdx('cover_shadow.png') : -1;
  const maskIdx = opts.hasCover && layout.coverBox ? nextInputIdx('cover_mask.png') : -1;
  const specCardIdx = opts.showWaveform && layout.spectrumBox ? nextInputIdx('spectrum_card.png') : -1;

  const chains: string[] = [];

  // 1. Static Still Base Frame: blurred & dimmed cover backdrop OR dark obsidian matte fallback
  if (opts.hasCover && coverIdx > 0) {
    if (layout.coverBox) {
      chains.push(`[${coverIdx}:v]split=2[cov_bg_src][cov_card_src]`);
      chains.push(
        `[cov_bg_src]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=42:steps=2,eq=brightness=-0.27:saturation=1.20,vignette=PI/3.8,format=rgba[still_0]`
      );
    } else {
      chains.push(
        `[${coverIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=42:steps=2,eq=brightness=-0.27:saturation=1.20,vignette=PI/3.8,format=rgba[still_0]`
      );
    }
  } else {
    chains.push(
      `color=c=0x0B0C14:s=${width}x${height}:d=0.1:r=10,trim=end_frame=1,vignette=PI/3.6,format=rgba[still_0]`
    );
  }

  let stillLabel = 'still_0';

  // 2. Soft Cover/Accent-Tinted Radial Aura Glow anchored behind left column / cover card
  if (auraIdx > 0 && layout.auraCenter) {
    const auraW = opts.aspect === '16:9' ? 980 : 780;
    const auraH = opts.aspect === '16:9' ? 900 : 780;
    const auraX = Math.round(layout.auraCenter.x - auraW / 2);
    const auraY = Math.round(layout.auraCenter.y - auraH / 2);
    chains.push(`[${auraIdx}:v]scale=${auraW}:${auraH}:flags=bilinear,format=rgba[aura_s]`);
    chains.push(`[${stillLabel}][aura_s]overlay=x=${auraX}:y=${auraY}:format=auto[still_aura]`);
    stillLabel = 'still_aura';
  }

  // 3. Rounded Cover Art Card (anti-aliased PNG alpha mask via alphamerge + soft drop shadow)
  if (opts.hasCover && layout.coverBox && shadowIdx > 0 && maskIdx > 0) {
    const cb = layout.coverBox;
    const shadowPad = 28;
    chains.push(
      `[${stillLabel}][${shadowIdx}:v]overlay=x=${cb.x - shadowPad}:y=${cb.y - shadowPad}:format=auto[still_sh]`
    );
    chains.push(
      `[cov_card_src]scale=${cb.width}:${cb.height}:force_original_aspect_ratio=increase,crop=${cb.width}:${cb.height},format=rgba[cov_sq]`
    );
    chains.push(`[${maskIdx}:v]format=gray[cov_mask]`);
    chains.push(`[cov_sq][cov_mask]alphamerge[cov_round]`);
    chains.push(`[still_sh][cov_round]overlay=x=${cb.x}:y=${cb.y}:format=auto[still_cov]`);
    stillLabel = 'still_cov';
  }

  // 4. Frosted Dark Rounded Card Container for LIVE SPECTRUM (strictly inside spectrumBox)
  if (opts.showWaveform && layout.spectrumBox && specCardIdx > 0) {
    const sb = layout.spectrumBox;
    chains.push(
      `[${stillLabel}][${specCardIdx}:v]overlay=x=${sb.x}:y=${sb.y}:format=auto[still_scard]`
    );
    stillLabel = 'still_scard';
  }

  // Loop the finished static canvas cleanly to target FPS & clip duration (blazing fast encode!)
  chains.push(
    `[${stillLabel}]loop=loop=-1:size=1:start=0,setpts=N/(${opts.fps}*TB),trim=duration=${durStr},format=rgba[base_v]`
  );

  let currentLabel = 'base_v';

  // 5. Segmented LIVE SPECTRUM Vertical Bar Visualizer strictly inside spectrumBox (replaces horizontal showwaves)
  if (opts.showWaveform && layout.spectrumBox) {
    const sb = layout.spectrumBox;
    const padX = 16;
    const padTop = sb.height >= 88 ? 32 : 10;
    const padBottom = 12;
    const innerW = Math.max(64, sb.width - padX * 2);
    const innerH = Math.max(28, sb.height - padTop - padBottom);
    const barStep = innerW >= 420 ? 14 : innerW >= 240 ? 11 : 9;

    chains.push(
      `[0:a]showfreqs=s=${innerW}x${innerH}:mode=bar:ascale=sqrt:fscale=log:win_size=1024:overlap=0.5:averaging=3:cmode=combined:colors=${accentColor}|${accentColor},fps=${opts.fps},drawgrid=w=${barStep}:h=7:t=2:c=0x000000,colorkey=0x000000:0.06:0.04,format=rgba[spec]`
    );
    chains.push(
      `[${currentLabel}][spec]overlay=x=${sb.x + padX}:y=${sb.y + padTop}:shortest=1[v_spec]`
    );
    currentLabel = 'v_spec';
  }

  // 6. Ultra-Thin Accent-Matched Progress Bar pinned cleanly at progressBarBox (strictly below all content)
  const pb = layout.progressBarBox;
  chains.push(`color=c=0xFFFFFF@0.15:s=${pb.width}x${pb.height}:r=${opts.fps},format=rgba[ptrack]`);
  chains.push(`color=c=${accentColor}@0.96:s=${pb.width}x${pb.height}:r=${opts.fps},format=rgba[pfill]`);
  chains.push(
    `[ptrack][pfill]overlay=x='-w*(1-min(1,t/${durStr}))':y=0:shortest=1[pbar]`
  );
  chains.push(`[${currentLabel}][pbar]overlay=x=${pb.x}:y=${pb.y}:shortest=1[v_bar]`);
  currentLabel = 'v_bar';

  // 7. Burned-in ASS Karaoke Subtitles, Glow Halo, Header & Metadata (with optional local fontsdir)
  if (opts.hasAss) {
    const assFilter = opts.hasFontsDir
      ? `ass=filename='karaoke.ass':fontsdir='fonts'`
      : `ass=filename='karaoke.ass'`;
    chains.push(`[${currentLabel}]${assFilter}[v_ass]`);
    currentLabel = 'v_ass';
  }

  // 8. Final Pixel Format / Frame Rate Normalization
  if (opts.useVaapiUpload) {
    chains.push(`[${currentLabel}]fps=${opts.fps},setsar=1,format=nv12,hwupload[vout]`);
  } else {
    chains.push(`[${currentLabel}]fps=${opts.fps},setsar=1,format=yuv420p[vout]`);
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
): Promise<{ ok: boolean; error?: string; durationSec?: number }> {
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
      streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number }>;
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
    return { ok: true, durationSec: actualDuration };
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
    for (const file of extraInputFiles) {
      args.push('-i', file);
    }

    // Use modern -/filter_complex on ffmpeg >= 7 and -filter_complex_script on ffmpeg < 7
    if (ffmpegMajor >= 7) {
      args.push('-/filter_complex', filterScriptPath);
    } else {
      args.push('-filter_complex_script', filterScriptPath);
    }

    args.push('-map', '[vout]', '-map', '0:a:0');

    if (useVaapi) {
      args.push('-c:v', 'h264_vaapi', '-qp', '20');
    } else {
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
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

  try {
    await fs.mkdir(destDir, { recursive: true });

    options.onProgress?.({
      jobId,
      stage: 'Preparing audio, cover masks & karaoke subtitles…',
      pct: 2,
    });

    await fs.writeFile(path.join(tmpDir, 'audio.wav'), wavBytes);

    let hasCover = false;
    if (options.coverImagePath) {
      try {
        const st = await fs.stat(options.coverImagePath);
        if (st.isFile() && st.size > 0 && st.size <= 32 * 1024 * 1024) {
          await fs.copyFile(options.coverImagePath, path.join(tmpDir, 'cover.img'));
          hasCover = true;
        }
      } catch {
        hasCover = false;
      }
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

    const commonSpecOpts = {
      aspect,
      fps,
      durationSec,
      lineCount,
      hasCover,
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
    if (previewSpec.layout.auraCenter) {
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
        extraInputFiles: vaapiSpec.extraInputFiles,
        durationSec,
        partPath,
        useVaapi: true,
        onProgress: options.onProgress,
      });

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
