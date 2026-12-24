import type { EqualizerConfig, SlowedReverbConfig, StudioFxConfig } from '../types';
import { getSyntheticImpulseResponse } from './ReverbSynthesizer';

const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

/**
 * Pure 16-bit signed PCM RIFF/WAVE encoder from stereo/mono Float32 channel data.
 * Designed to be dependency-free and unit-testable in Node/Vitest.
 */
export function encodePcmChannelsToWav(
  channels: Float32Array[],
  sampleRate: number
): Uint8Array {
  const numChannels = Math.max(1, Math.min(2, channels.length));
  const length = channels[0]?.length ?? 0;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = length * blockAlign;

  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = channels[ch]?.[i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

export function encodeAudioBufferToWav(audioBuffer: AudioBuffer): Uint8Array {
  const numChannels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels));
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }
  return encodePcmChannelsToWav(channels, audioBuffer.sampleRate);
}

function createSoftSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const drive = 1 + Math.max(0, Math.min(1, amount)) * 5.5;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}

export interface OfflineMixExportOptions {
  audioUrl: string;
  eqConfig: EqualizerConfig;
  slowedReverb: SlowedReverbConfig;
  studioFx: StudioFxConfig;
  onProgress?: (pct: number, stage: string) => void;
}

/**
 * Renders the source track through the active 999 Vault DSP chain (speed/pitch,
 * 10-band EQ, bass boost, bass-safe Mid/Side Vocal Cut, Vinyl Lo-Fi, Convolver Reverb,
 * 8D Spatial Orbit, and soft limiter) via OfflineAudioContext into a lossless 16-bit WAV.
 */
export async function renderTrackMixToWav(options: OfflineMixExportOptions): Promise<Uint8Array> {
  const { audioUrl, eqConfig, slowedReverb, studioFx, onProgress } = options;

  onProgress?.(8, 'Loading audio source...');
  const response = await fetch(audioUrl);
  if (!response.ok) {
    throw new Error(`Could not read audio source (${response.status})`);
  }
  const rawBytes = await response.arrayBuffer();

  onProgress?.(24, 'Decoding audio buffer...');
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(rawBytes.slice(0));
  } finally {
    await decodeCtx.close().catch(() => {});
  }

  const effectiveRate = studioFx.nightcoreEnabled
    ? Math.max(1.05, Math.min(1.35, studioFx.nightcoreSpeed))
    : slowedReverb.enabled
      ? Math.max(0.5, Math.min(1.25, slowedReverb.speed))
      : 1.0;

  const hallWet = Math.max(0, Math.min(1, eqConfig.concertHallReverb));
  const srWet = slowedReverb.enabled ? Math.max(0, Math.min(1, slowedReverb.wetMix)) : 0;
  const spatialWet = studioFx.spatial8DEnabled ? 0.14 : 0;
  const effectiveWet = Math.min(1, Math.max(hallWet, srWet, spatialWet) + Math.min(hallWet, srWet) * 0.2);
  const reverbTailSec = effectiveWet > 0.01 ? (slowedReverb.enabled ? slowedReverb.decay : 2.2) : 0.25;

  const targetSampleRate = Math.min(48000, Math.max(44100, decoded.sampleRate || 44100));
  const renderedDurationSec = decoded.duration / effectiveRate + reverbTailSec;
  const totalFrames = Math.max(1, Math.ceil(renderedDurationSec * targetSampleRate));

  onProgress?.(44, 'Building offline DSP graph...');
  const offline = new OfflineAudioContext(2, totalFrames, targetSampleRate);

  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.playbackRate.value = effectiveRate;

  // Preamp + 10-band EQ + Bass shelf
  const preamp = offline.createGain();
  preamp.gain.value = eqConfig.enabled ? Math.pow(10, eqConfig.preampDb / 20) : 1;
  source.connect(preamp);

  let tail: AudioNode = preamp;
  EQ_FREQUENCIES.forEach((freq, idx) => {
    const f = offline.createBiquadFilter();
    f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
    f.frequency.value = freq;
    f.Q.value = idx === 0 || idx === EQ_FREQUENCIES.length - 1 ? 0.7 : 1.35;
    f.gain.value = eqConfig.enabled ? (eqConfig.bandsDb[idx] ?? 0) : 0;
    tail.connect(f);
    tail = f;
  });

  const bassBoost = offline.createBiquadFilter();
  bassBoost.type = 'lowshelf';
  bassBoost.frequency.value = 85;
  bassBoost.gain.value = eqConfig.enabled ? eqConfig.bassBoostDb : 0;
  tail.connect(bassBoost);
  tail = bassBoost;

  // Bass-safe Mid/Side Vocal Cut (>160 Hz center removal, <160 Hz bass preserved)
  if (studioFx.vocalCutEnabled && studioFx.vocalCutAmount > 0.01) {
    const amt = Math.max(0, Math.min(1, studioFx.vocalCutAmount));
    const sum = offline.createGain();

    const dry = offline.createGain();
    dry.gain.value = 1 - amt;
    tail.connect(dry);
    dry.connect(sum);

    const low = offline.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 160;
    const lowGain = offline.createGain();
    lowGain.gain.value = amt;
    tail.connect(low);
    low.connect(lowGain);
    lowGain.connect(sum);

    const high = offline.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 160;
    const splitter = offline.createChannelSplitter(2);
    const merger = offline.createChannelMerger(2);
    const invR = offline.createGain();
    invR.gain.value = -1;
    const invL = offline.createGain();
    invL.gain.value = -1;
    const sideGain = offline.createGain();
    sideGain.gain.value = amt * 0.92;

    tail.connect(high);
    high.connect(splitter);
    splitter.connect(merger, 0, 0);
    splitter.connect(invR, 1);
    invR.connect(merger, 0, 0);
    splitter.connect(merger, 1, 1);
    splitter.connect(invL, 0);
    invL.connect(merger, 0, 1);
    merger.connect(sideGain);
    sideGain.connect(sum);

    tail = sum;
  }

  // Vinyl / Cassette Lo-Fi filter + warm tape saturation
  if (studioFx.lofiEnabled) {
    const w = Math.max(0, Math.min(1, studioFx.lofiWarmth));
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 45 + w * 210;
    const lp = offline.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 14000 - w * 10200;
    lp.Q.value = 0.85;
    const shaper = offline.createWaveShaper();
    shaper.curve = createSoftSaturationCurve(w * 0.7);
    shaper.oversample = '2x';
    tail.connect(hp);
    hp.connect(lp);
    lp.connect(shaper);
    tail = shaper;

    if (studioFx.lofiCrackle > 0.005) {
      const noiseBuf = offline.createBuffer(2, Math.min(totalFrames, targetSampleRate * 4), targetSampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = noiseBuf.getChannelData(ch);
        for (let i = 0; i < d.length; i++) {
          const hiss = (Math.random() * 2 - 1) * 0.028;
          const pop = Math.random() < 0.00035 ? (Math.random() * 2 - 1) * 0.55 : 0;
          d[i] = hiss + pop;
        }
      }
      const noiseSrc = offline.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;
      const noiseGain = offline.createGain();
      noiseGain.gain.value = studioFx.lofiCrackle * 0.35;
      const mix = offline.createGain();
      tail.connect(mix);
      noiseSrc.connect(noiseGain);
      noiseGain.connect(mix);
      noiseSrc.start(0);
      tail = mix;
    }
  }

  // Soft Limiter
  const limiter = offline.createDynamicsCompressor();
  limiter.threshold.value = eqConfig.replayGainEnabled ? -3.5 : eqConfig.limiterEnabled ? -1.5 : 0;
  limiter.knee.value = 8;
  limiter.ratio.value = eqConfig.limiterEnabled || eqConfig.replayGainEnabled ? 10 : 1;
  tail.connect(limiter);

  // Parallel Dry/Wet Reverb
  const dryGain = offline.createGain();
  const wetGain = offline.createGain();
  const postReverb = offline.createGain();

  if (effectiveWet > 0.005) {
    const convolver = offline.createConvolver();
    convolver.normalize = true;
    convolver.buffer = getSyntheticImpulseResponse(offline, slowedReverb.enabled ? slowedReverb.decay : 2.6);
    dryGain.gain.value = Math.cos(effectiveWet * Math.PI * 0.42);
    wetGain.gain.value = Math.sin(effectiveWet * Math.PI * 0.5) * 0.92;
    limiter.connect(dryGain);
    limiter.connect(convolver);
    convolver.connect(wetGain);
    dryGain.connect(postReverb);
    wetGain.connect(postReverb);
  } else {
    limiter.connect(postReverb);
  }

  // Stereo Panner + optional 8D Spatial Orbit LFO
  const panner = offline.createStereoPanner();
  panner.pan.value = studioFx.spatial8DEnabled ? 0 : Math.max(-1, Math.min(1, eqConfig.stereoPan));
  if (studioFx.spatial8DEnabled && studioFx.spatial8DDepth > 0.01) {
    const lfo = offline.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = Math.max(0.05, Math.min(0.5, studioFx.spatial8DSpeed));
    const lfoGain = offline.createGain();
    lfoGain.gain.value = Math.max(0, Math.min(0.92, studioFx.spatial8DDepth));
    lfo.connect(lfoGain);
    lfoGain.connect(panner.pan);
    lfo.start(0);
  }

  postReverb.connect(panner);
  panner.connect(offline.destination);

  source.start(0);
  onProgress?.(65, 'Rendering audio mix offline...');
  const rendered = await offline.startRendering();

  onProgress?.(90, 'Encoding 16-bit PCM WAV...');
  const wavBytes = encodeAudioBufferToWav(rendered);
  onProgress?.(100, 'Ready to save');
  return wavBytes;
}
