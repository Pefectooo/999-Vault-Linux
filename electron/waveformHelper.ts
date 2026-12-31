import fsp from 'node:fs/promises';
import path from 'node:path';
import { getAudioMimeType, isPathAllowed } from './protocol.js';
import { readWaveformCache, writeWaveformCache } from './diskCache.js';
import type { WaveformSamplePayload } from './types.js';

// =========================================================================
//  MAIN-PROCESS WAVEFORM HELPER — FAST PCM STRIDING & 28MB SANITY CEILING
// =========================================================================
//  When the renderer asks for waveform data on a 200MB studio-session WAV,
//  reading the whole file over IPC just to paint 160 tiny scrub bars is
//  absolute madness. So we sniff the RIFF header, stride-read <= 256 frames
//  per bar (~256KB total disk I/O), and hand back normalized floats.
//
//  Anything compressed over MAX_DIRECT_DECODE_BYTES (28MB) drops to a
//  strided byte-envelope fallback so we don't blow IPC message limits or
//  make the renderer allocate half a gigabyte to draw a progress bar.
// =========================================================================
const BAR_COUNT = 160;
const MAX_DIRECT_DECODE_BYTES = 28 * 1024 * 1024;

interface WavInfo {
  audioFormat: number;
  channels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataSize: number;
}

// Walk RIFF/WAVE chunks like it's 1991. Do NOT assume `data` starts at byte
// 44 — DAWs love shoving `LIST`, `JUNK`, `bext`, and `id3 ` chunks right
// between `fmt ` and `data`, and odd-length chunks include a secret padding
// byte (`chunkSize % 2`) that will completely scramble your offsets if you
// forget it. Also bail on `chunkSize === 0` so corrupt headers don't spin
// this loop into the heat death of the universe.
async function parseWavHeader(fh: fsp.FileHandle, fileSize: number): Promise<WavInfo | null> {
  const headerBuf = Buffer.alloc(Math.min(1024 * 64, fileSize));
  const { bytesRead } = await fh.read(headerBuf, 0, headerBuf.length, 0);
  if (bytesRead < 44) return null;
  if (headerBuf.toString('ascii', 0, 4) !== 'RIFF' || headerBuf.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = 1;
  let channels = 2;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= bytesRead) {
    const chunkId = headerBuf.toString('ascii', offset, offset + 4);
    const chunkSize = headerBuf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ' && bodyStart + 16 <= bytesRead) {
      audioFormat = headerBuf.readUInt16LE(bodyStart);
      channels = headerBuf.readUInt16LE(bodyStart + 2);
      bitsPerSample = headerBuf.readUInt16LE(bodyStart + 14);
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, fileSize - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
    if (chunkSize === 0) break;
  }

  if (dataOffset < 0 || dataSize <= 0) return null;
  return { audioFormat, channels, bitsPerSample, dataOffset, dataSize };
}

// Stride-sample straight out of the WAV `data` chunk instead of slurping
// 200MB of uncompressed PCM into RAM just to draw 160 tiny scrub bars.
//
// Format support notes:
//   - audioFormat 3 / 32-bit: IEEE float32 LE (already normalized near [-1, 1])
//   - 16-bit PCM: signed int16 LE / 32768
//   - 24-bit PCM: manual 3-byte little-endian sign-extension (`0x800000`),
//     guarded by `pos + 3 <= bytesRead` so a truncated tail never throws.
//   - 32-bit PCM: signed int32 LE / 2147483648
//   - 8-bit PCM: unsigned byte centered at 128 because the 90s hated us.
// Notice we only bail on `audioFormat` outside [1, 3] — ADPCM/extensible
// weirdness falls through cleanly to the caller.
async function computeWavPeaksStrided(filePath: string, fileSize: number): Promise<number[] | null> {
  let fh: fsp.FileHandle | null = null;
  try {
    fh = await fsp.open(filePath, 'r');
    const info = await parseWavHeader(fh, fileSize);
    if (!info) return null;
    if (![1, 3].includes(info.audioFormat)) return null;

    const bytesPerSample = Math.max(1, info.bitsPerSample / 8);
    const frameSize = bytesPerSample * info.channels;
    const totalFrames = Math.floor(info.dataSize / frameSize);
    if (totalFrames < BAR_COUNT) return null;

    const framesPerBar = Math.floor(totalFrames / BAR_COUNT);
    // Read at most 256 frames per bar (~1–2 KB each = <= 256 KB total even for 200 MB WAVs)
    const sampleFramesToRead = Math.min(framesPerBar, 256);
    const chunkBytes = sampleFramesToRead * frameSize;
    const buf = Buffer.alloc(chunkBytes);
    const peaks: number[] = [];

    for (let i = 0; i < BAR_COUNT; i++) {
      const startFrame = i * framesPerBar;
      const bytePos = info.dataOffset + startFrame * frameSize;
      const { bytesRead } = await fh.read(buf, 0, Math.min(chunkBytes, info.dataOffset + info.dataSize - bytePos), bytePos);
      let peak = 0;

      for (let pos = 0; pos + bytesPerSample <= bytesRead; pos += frameSize) {
        let val = 0;
        if (info.audioFormat === 3 && info.bitsPerSample === 32) {
          val = Math.abs(buf.readFloatLE(pos));
        } else if (info.bitsPerSample === 16) {
          val = Math.abs(buf.readInt16LE(pos)) / 32768;
        } else if (info.bitsPerSample === 24 && pos + 3 <= bytesRead) {
          const b0 = buf[pos] ?? 0;
          const b1 = buf[pos + 1] ?? 0;
          const b2 = buf[pos + 2] ?? 0;
          let sample = (b2 << 16) | (b1 << 8) | b0;
          if (sample & 0x800000) sample -= 0x1000000;
          val = Math.abs(sample) / 8388608;
        } else if (info.bitsPerSample === 32) {
          val = Math.abs(buf.readInt32LE(pos)) / 2147483648;
        } else if (info.bitsPerSample === 8) {
          val = Math.abs((buf[pos] ?? 128) - 128) / 128;
        }
        if (val > peak) peak = val;
      }
      peaks.push(Math.min(1, peak));
    }

    // Clamp `maxPeak` floor at 0.01 so pure digital silence doesn't divide
    // by zero into NaN soup and evaporate the seekbar.
    const maxPeak = Math.max(...peaks, 0.01);
    return peaks.map((p) => Math.max(0.06, Math.min(1, p / maxPeak)));
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => {});
  }
}

// Crude byte-spread fallback for oversized non-WAV files (> 28MB). Skips
// leading metadata bytes and samples 1KB windows evenly across the file.
// Better an honest rough silhouette than spiking RAM to decode a 120MB FLAC.
async function computeStridedEnvelopePeaks(filePath: string, fileSize: number): Promise<number[]> {
  let fh: fsp.FileHandle | null = null;
  try {
    fh = await fsp.open(filePath, 'r');
    const chunkSize = 1024;
    const buf = Buffer.alloc(chunkSize);
    const peaks: number[] = [];
    const usableStart = Math.min(4096, Math.floor(fileSize * 0.02));
    const usableLen = Math.max(chunkSize, fileSize - usableStart);

    for (let i = 0; i < BAR_COUNT; i++) {
      const pos = usableStart + Math.floor((i / BAR_COUNT) * Math.max(0, usableLen - chunkSize));
      const { bytesRead } = await fh.read(buf, 0, chunkSize, pos);
      if (bytesRead <= 0) {
        peaks.push(0.15);
        continue;
      }
      let sum = 0;
      for (let j = 0; j < bytesRead; j += 2) {
        const b = buf[j] ?? 128;
        sum += Math.abs(b - 128);
      }
      peaks.push(sum / (bytesRead / 2) / 128);
    }

    const maxP = Math.max(...peaks, 0.01);
    const minP = Math.min(...peaks);
    const spread = Math.max(0.01, maxP - minP);
    return peaks.map((p) => Math.max(0.12, Math.min(0.98, 0.18 + ((p - minP) / spread) * 0.8)));
  } finally {
    await fh?.close().catch(() => {});
  }
}

export async function getWaveformSample(
  trackId: string,
  filePath: string,
  mtimeMs: number
): Promise<WaveformSamplePayload> {
  if (!isPathAllowed(filePath)) {
    return { kind: 'error', error: 'File path is not inside allowed library folders' };
  }

  const cached = await readWaveformCache(trackId, mtimeMs);
  if (cached && cached.length > 0) {
    return { kind: 'pcm-peaks', peaks: cached };
  }

  try {
    const stat = await fsp.stat(filePath);
    const ext = path.extname(filePath).toLowerCase();

    if (ext === '.wav') {
      const peaks = await computeWavPeaksStrided(filePath, stat.size);
      if (peaks) {
        await writeWaveformCache(trackId, mtimeMs, peaks);
        return { kind: 'pcm-peaks', peaks };
      }
    }

    if (stat.size <= MAX_DIRECT_DECODE_BYTES) {
      const buf = await fsp.readFile(filePath);
      return {
        kind: 'audio-bytes',
        bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
        fileSize: stat.size,
        mimeType: getAudioMimeType(filePath),
      };
    }

    const peaks = await computeStridedEnvelopePeaks(filePath, stat.size);
    await writeWaveformCache(trackId, mtimeMs, peaks);
    return { kind: 'pcm-peaks', peaks };
  } catch (err) {
    return { kind: 'error', error: err instanceof Error ? err.message : String(err) };
  }
}

export async function saveComputedWaveformPeaks(
  trackId: string,
  mtimeMs: number,
  peaks: number[]
): Promise<void> {
  if (!Array.isArray(peaks) || peaks.length === 0) return;
  await writeWaveformCache(trackId, mtimeMs, peaks.slice(0, 256));
}
