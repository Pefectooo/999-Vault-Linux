interface WaveformWorkerMessage {
  id: string;
  barCount: number;
  channelData?: Float32Array;
  rawBytes?: ArrayBuffer;
}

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

  for (let i = 0; i < barCount; i++) {
    out[i] = Math.max(0.06, Math.min(1, (out[i] ?? 0) / maxPeak));
  }
  return out;
}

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

  self.postMessage({ id, peaks }, [peaks.buffer]);
};
