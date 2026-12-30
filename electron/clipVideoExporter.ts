import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  ClipVideoAspect,
  ClipVideoCapabilities,
  ClipVideoExportProgress,
  ClipVideoExportResult,
  ClipVideoFps,
} from './types.js';

export interface RunClipVideoExportOptions {
  jobId: string;
  wavBytes: Uint8Array;
  outputPath: string;
  durationSec: number;
  aspect: ClipVideoAspect;
  fps: ClipVideoFps;
  assContent?: string | null;
  hasAssEvents?: boolean;
  coverImagePath?: string | null;
  showHeader: boolean;
  showWaveform: boolean;
  accentHex?: string;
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

export async function probeInstalledFonts(): Promise<string[]> {
  const res = await runSimpleCommand('fc-list', [':', 'family'], 4000);
  if (!res.ok) return [];
  const seen = new Set<string>();
  for (const rawLine of res.stdout.split(/\r?\n/)) {
    for (const part of rawLine.split(',')) {
      const clean = part.trim();
      if (clean) seen.add(clean);
    }
  }
  return Array.from(seen);
}

const FONT_FALLBACK_ORDER = [
  'Inter',
  'DejaVu Sans',
  'Noto Sans',
  'Liberation Sans',
  'Ubuntu',
  'Cantarell',
  'Roboto',
  'FreeSans',
];

export function resolveAvailableFont(preferred: string | undefined | null, installed: string[]): string {
  const byLower = new Map<string, string>();
  for (const f of installed) {
    const key = f.toLowerCase();
    if (!byLower.has(key)) byLower.set(key, f);
  }

  if (preferred && preferred.trim()) {
    const candidates = preferred
      .split(',')
      .map((s) => s.replace(/^['"]+|['"]+$/g, '').trim())
      .filter(Boolean);
    for (const cand of candidates) {
      const exact = byLower.get(cand.toLowerCase());
      if (exact) return exact;
    }
  }

  for (const fb of FONT_FALLBACK_ORDER) {
    const hit = byLower.get(fb.toLowerCase());
    if (hit) return hit;
  }

  return installed[0] ?? 'DejaVu Sans';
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

  const [ffVer, fpVer, encRes, fltRes, installedFonts, driOk] = await Promise.all([
    runSimpleCommand('ffmpeg', ['-version'], 4000),
    runSimpleCommand('ffprobe', ['-version'], 4000),
    runSimpleCommand('ffmpeg', ['-hide_banner', '-encoders'], 4000),
    runSimpleCommand('ffmpeg', ['-hide_banner', '-filters'], 4000),
    probeInstalledFonts(),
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
    installedFonts,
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

export function buildClipFiltergraph(opts: {
  aspect: ClipVideoAspect;
  fps: ClipVideoFps;
  durationSec: number;
  hasCover: boolean;
  showHeader: boolean;
  showWaveform: boolean;
  hasAss: boolean;
  accentHex?: string;
  useVaapiUpload?: boolean;
}): string {
  const { width, height } = getClipVideoResolution(opts.aspect);
  const durStr = Math.max(0.5, opts.durationSec).toFixed(3);
  const accentColor = sanitizeFfmpegColor(opts.accentHex, '0xA855F7');

  const chains: string[] = [];

  // 1. Background: blurred & dimmed cover backdrop OR dark obsidian gradient fallback
  if (opts.hasCover) {
    chains.push(
      `[1:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=34:steps=2,eq=brightness=-0.24:saturation=1.18,vignette=PI/4,format=rgba[bg]`
    );
  } else {
    chains.push(
      `color=c=0x0D0B18:s=${width}x${height}:r=${opts.fps},vignette=PI/3.5,format=rgba[bg]`
    );
  }

  let currentLabel = 'bg';

  // 2. Optional centered cover art card in the top safe zone
  if (opts.hasCover && opts.showHeader) {
    const cardSize = opts.aspect === '9:16' ? 320 : opts.aspect === '1:1' ? 220 : 230;
    const cardX = Math.round((width - cardSize) / 2);
    const cardY = opts.aspect === '9:16' ? 230 : 88;
    const padSize = cardSize + 16;
    const padX = Math.round((width - padSize) / 2);
    const padY = cardY - 8;

    chains.push(
      `color=c=0x000000@0.48:s=${padSize}x${padSize}:r=${opts.fps},format=rgba[cplate]`
    );
    chains.push(`[${currentLabel}][cplate]overlay=x=${padX}:y=${padY}:shortest=1[v_plate]`);
    chains.push(
      `[1:v]scale=${cardSize}:${cardSize}:force_original_aspect_ratio=increase,crop=${cardSize}:${cardSize},format=rgba[covercard]`
    );
    chains.push(`[v_plate][covercard]overlay=x=${cardX}:y=${cardY}:shortest=1[v_card]`);
    currentLabel = 'v_card';
  }

  // 3. Optional subtle audio waveform band above the progress bar
  if (opts.showWaveform) {
    const waveW = opts.aspect === '16:9' ? 1120 : 760;
    const waveH = opts.aspect === '9:16' ? 86 : 64;
    const waveX = Math.round((width - waveW) / 2);
    const waveY = opts.aspect === '9:16' ? height - 290 : opts.aspect === '1:1' ? height - 138 : height - 120;

    chains.push(
      `[0:a]showwaves=s=${waveW}x${waveH}:mode=cline:rate=${opts.fps}:colors=${accentColor}@0.44:scale=sqrt,format=rgba[wave]`
    );
    chains.push(`[${currentLabel}][wave]overlay=x=${waveX}:y=${waveY}:shortest=1[v_wave]`);
    currentLabel = 'v_wave';
  }

  // 4. Smooth animated progress bar (overlay=x expression works identically on ffmpeg 4.x through 9.x)
  const barW = opts.aspect === '16:9' ? 1120 : 760;
  const barH = 8;
  const barX = Math.round((width - barW) / 2);
  const barY = opts.aspect === '9:16' ? height - 184 : opts.aspect === '1:1' ? height - 62 : height - 54;

  chains.push(`color=c=0xFFFFFF@0.18:s=${barW}x${barH}:r=${opts.fps},format=rgba[ptrack]`);
  chains.push(`color=c=${accentColor}@0.92:s=${barW}x${barH}:r=${opts.fps},format=rgba[pfill]`);
  chains.push(
    `[ptrack][pfill]overlay=x='-w*(1-min(1,t/${durStr}))':y=0:shortest=1[pbar]`
  );
  chains.push(`[${currentLabel}][pbar]overlay=x=${barX}:y=${barY}:shortest=1[v_bar]`);
  currentLabel = 'v_bar';

  // 5. Burned-in ASS karaoke subtitles & track header (referenced locally inside tmpDir)
  if (opts.hasAss) {
    chains.push(`[${currentLabel}]ass=filename='karaoke.ass'[v_ass]`);
    currentLabel = 'v_ass';
  }

  // 6. Final pixel format / frame rate normalization
  if (opts.useVaapiUpload) {
    chains.push(`[${currentLabel}]fps=${opts.fps},setsar=1,format=nv12,hwupload[vout]`);
  } else {
    chains.push(`[${currentLabel}]fps=${opts.fps},setsar=1,format=yuv420p[vout]`);
  }

  return chains.join(';\n');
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
  hasCover: boolean;
  durationSec: number;
  partPath: string;
  useVaapi: boolean;
  onProgress?: (progress: ClipVideoExportProgress) => void;
}): Promise<{ ok: boolean; cancelled: boolean; stderr: string }> {
  return new Promise((resolve) => {
    const { job, jobId, tmpDir, filterScriptPath, ffmpegMajor, hasCover, durationSec, partPath, useVaapi, onProgress } =
      params;

    if (job.cancelled) {
      resolve({ ok: false, cancelled: true, stderr: '' });
      return;
    }

    const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];
    if (useVaapi) {
      args.push('-vaapi_device', '/dev/dri/renderD128');
    }

    args.push('-i', 'audio.wav');
    if (hasCover) {
      args.push('-loop', '1', '-i', 'cover.img');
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
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high');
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
              const pct = Math.max(2, Math.min(97, Math.round((elapsedSec / Math.max(0.5, durationSec)) * 95) + 2));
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

export async function exportClipKaraokeVideo(
  options: RunClipVideoExportOptions
): Promise<ClipVideoExportResult> {
  const { jobId, wavBytes, outputPath, durationSec, aspect, fps } = options;

  // Strict input validation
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
      stage: 'Preparing audio, cover & karaoke subtitles…',
      pct: 2,
    });

    // Write ASCII-safe temp inputs inside isolated tmpDir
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

    const filterScriptPath = path.join(tmpDir, 'filtergraph.txt');
    const tryVaapi = Boolean(options.preferVaapi && caps.vaapiAvailable);

    let usedEncoder: 'h264_vaapi' | 'libx264' = tryVaapi ? 'h264_vaapi' : 'libx264';
    let encodeResult: { ok: boolean; cancelled: boolean; stderr: string } = {
      ok: false,
      cancelled: false,
      stderr: '',
    };

    if (tryVaapi) {
      const vaapiFilter = buildClipFiltergraph({
        aspect,
        fps,
        durationSec,
        hasCover,
        showHeader: options.showHeader,
        showWaveform: options.showWaveform,
        hasAss,
        accentHex: options.accentHex,
        useVaapiUpload: true,
      });
      await fs.writeFile(filterScriptPath, vaapiFilter, 'utf8');
      encodeResult = await runFfmpegEncodePass({
        job,
        jobId,
        tmpDir,
        filterScriptPath,
        ffmpegMajor: caps.ffmpegMajorVersion,
        hasCover,
        durationSec,
        partPath,
        useVaapi: true,
        onProgress: options.onProgress,
      });

      if (!encodeResult.ok && !encodeResult.cancelled && caps.libx264Available) {
        // Automatic seamless CPU fallback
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
      const cpuFilter = buildClipFiltergraph({
        aspect,
        fps,
        durationSec,
        hasCover,
        showHeader: options.showHeader,
        showWaveform: options.showWaveform,
        hasAss,
        accentHex: options.accentHex,
        useVaapiUpload: false,
      });
      await fs.writeFile(filterScriptPath, cpuFilter, 'utf8');
      encodeResult = await runFfmpegEncodePass({
        job,
        jobId,
        tmpDir,
        filterScriptPath,
        ffmpegMajor: caps.ffmpegMajorVersion,
        hasCover,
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
