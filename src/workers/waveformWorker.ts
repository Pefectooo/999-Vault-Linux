// =========================================================================
//  WAVEFORM WORKER — HEAVY LIFTING, ZERO MERCY, NO MAIN-THREAD CRIME
// =========================================================================
//  We banish peak extraction to a Web Worker so chewing through a massive
//  uncompressed 24-bit studio-session WAV doesn't freeze the entire UI into
//  a modern art painting while Chromium tries to chew 200MB on thread 0.
//
//  2026-04-11: Dev A ran peak scanning inline "just to prototype it".
//              Pressing Next on a 28-minute WAV turned the whole window
//              into a slideshow and nearly made PipeWire underrun out of
//              second-hand embarrassment. Never again.
//
//  Rule #1: Transfer buffers where safe; don't structured-clone giant
//           Float32Arrays twice across postMessage like you're paying per
//           megabyte of RAM.
//  Rule #2: If the user skips tracks, ignore stale results on the caller
//           side before they paint Track A's waveform over Track B's bar.
//
//  Dev A: Can we just return a plain `number[]` instead?
//  Dev B: Sod off. It's a worker, not a JSON REST endpoint.
// =========================================================================

interface WaveformWorkerMessage {
  id: string;
  barCount: number;
  channelData?: Float32Array;
  rawBytes?: ArrayBuffer;
}

// Downsampling millions of raw PCM samples down to a sane bar count.
//
// Edge-case hall of fame (every single one of these has happened in the wild):
//   1. 0-sample empty buffer: return zeroed bars immediately instead of
//      dividing `0 / barCount` and inventing phantom loop indices.
//   2. 30-minute uncompressed WAV: `blockSize` is enormous, so we stride at
//      most ~512 reads per bucket (`step = floor((end - start) / 512)`) rather
//      than touching every single sample on Earth just to draw 160 pixels.
//   3. Corrupt float rips / NaN samples: `Math.max` / `sumSq` poisoned by one
//      rogue NaN turns the entire scrub bar into invisible nothingness.
//   4. RMS * 0.55 + peak * 0.45 blend: pure peak makes brickwalled MP3s look
//      like solid concrete rectangles; pure RMS hides transient snare hits.
function computeFromFloat32(samples: Float32Array, barCount: number): Float32Array {
  const out = new Float32Array(barCount);
  if (samples.length === 0) return out;
  const blockSize = Math.max(1, Math.floor(samples.length / barCount));
  let maxPeak = 0.01;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    // Stride large blocks for sub-millisecond computation
    const step = Math.max(1, Math.floor((end - start) / 512));
    let sumSq = 0;
    let count = 0;
    let peak = 0;
    for (let j = start; j < end; j += step) {
      const s = Math.abs(samples[j] ?? 0);
      if (s > peak) peak = s;
      sumSq += s * s;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    const val = rms * 0.55 + peak * 0.45;
    out[i] = val;
    if (val > maxPeak) maxPeak = val;
  }

  // Normalization guard: `maxPeak` starts at 0.01 specifically so three full
  // minutes of pure digital silence never divides `0 / 0` into a lovely
  // graveyard of NaNs. Floor every bar at 0.06 so quiet intros remain visible.
  for (let i = 0; i < barCount; i++) {
    out[i] = Math.max(0.06, Math.min(1, (out[i] ?? 0) / maxPeak));
  }
  return out;
}

// Last-resort byte-envelope approximation when Web Audio refuses to decode
// a cursed container or a file exceeds the direct-decode ceiling. It is NOT
// true acoustic amplitude — it skips the first ~2% (up to 4KB) to dodge ID3
// headers and measures unsigned-byte deviation around 128 so the scrub bar
// still has organic motion instead of a dead flatline.
function computeFromEnvelopeBytes(buffer: ArrayBuffer, barCount: number): Float32Array {
  const bytes = new Uint8Array(buffer);
  const out = new Float32Array(barCount);
  if (bytes.length === 0) return out;

  const startOffset = Math.min(4096, Math.floor(bytes.length * 0.02));
  const usable = Math.max(1, bytes.length - startOffset);
  const block = Math.max(1, Math.floor(usable / barCount));
  let minVal = 1;
  let maxVal = 0.01;

  for (let i = 0; i < barCount; i++) {
    const base = startOffset + i * block;
    const limit = Math.min(bytes.length, base + Math.min(block, 2048));
    let sum = 0;
    let count = 0;
    for (let j = base; j < limit; j += 2) {
      const b = bytes[j] ?? 128;
      sum += Math.abs(b - 128);
      count++;
    }
    const avg = count > 0 ? sum / count / 128 : 0.2;
    out[i] = avg;
    if (avg < minVal) minVal = avg;
    if (avg > maxVal) maxVal = avg;
  }

  const span = Math.max(0.01, maxVal - minVal);
  for (let i = 0; i < barCount; i++) {
    out[i] = Math.max(0.12, Math.min(0.98, 0.16 + (((out[i] ?? 0) - minVal) / span) * 0.82));
  }
  return out;
}

self.onmessage = (event: MessageEvent<WaveformWorkerMessage>) => {
  const { id, barCount, channelData, rawBytes } = event.data;
  const peaks = channelData
    ? computeFromFloat32(channelData, barCount)
    : rawBytes
      ? computeFromEnvelopeBytes(rawBytes, barCount)
      : new Float32Array(barCount).fill(0.2);

  // WARNING: Transfer ownership instead of structured-cloning float buffers.
  // Once `peaks.buffer` is handed to `postMessage`'s transfer list, it is
  // DETACHED on this side immediately (`byteLength === 0`). If you log it,
  // cache it, or touch it after this line, JavaScript slaps you with a
  // zero-length ghost and calls it a feature.
  self.postMessage({ id, peaks }, [peaks.buffer]);
};
