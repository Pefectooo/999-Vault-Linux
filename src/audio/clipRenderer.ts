import type { SlowedReverbConfig, VocalCleanerConfig } from '../types';
import { getVocalCleanerParams } from './vocalCleanerDsp';
import { getSyntheticImpulseResponse } from './ReverbSynthesizer';
import { clampClipRange } from './mashupMath';
import { encodeAudioBufferToWav } from './wavExporter';

export interface RenderClipOptions {
  audioUrl: string;
  startSec: number;
  endSec: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  vocalCleaner?: VocalCleanerConfig | null;
  slowedReverb?: SlowedReverbConfig | null;
  onProgress?: (pct: number, stage: string) => void;
}

export function getEffectiveClipPlaybackRate(slowedReverb?: SlowedReverbConfig | null): number {
  if (!slowedReverb?.enabled) return 1.0;
  const raw = slowedReverb.speed;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1.0;
  return Math.max(0.5, Math.min(1.25, raw));
}

export function computeClipOutputDurationSec(
  startSec: number,
  endSec: number,
  slowedReverb?: SlowedReverbConfig | null
): number {
  const sourceDur = Math.max(0.5, endSec - startSec);
  const rate = getEffectiveClipPlaybackRate(slowedReverb);
  return sourceDur / rate;
}

export function extractWaveformPeaksFromBuffer(audioBuffer: AudioBuffer, barCount = 128): number[] {
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
  const step = Math.max(1, Math.floor(ch0.length / barCount));
  const peaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < barCount; i++) {
    const start = i * step;
    const end = Math.min(ch0.length, start + step);
    let peak = 0;
    const stride = Math.max(1, Math.floor((end - start) / 48));
    for (let j = start; j < end; j += stride) {
      const v = Math.max(Math.abs(ch0[j] ?? 0), Math.abs(ch1[j] ?? 0));
      if (v > peak) peak = v;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.12, Math.min(1, p / maxPeak)));
}

/**
 * Renders a trimmed audio clip [startSec..endSec] with optional Fade-In, Fade-Out,
 * Wave 2 Studio Vocal Polish DSP, and optional Slowed + Reverb parity via OfflineAudioContext
 * into lossless 16-bit WAV bytes.
 */
export async function renderClipToWav(options: RenderClipOptions): Promise<Uint8Array> {
  const {
    audioUrl,
    startSec,
    endSec,
    fadeInSec = 0,
    fadeOutSec = 0,
    vocalCleaner,
    slowedReverb,
    onProgress,
  } = options;

  onProgress?.(10, 'Loading source audio...');
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    const res = await fetch(audioUrl);
    if (!res.ok) throw new Error(`Failed to read audio (${res.status})`);
    const raw = await res.arrayBuffer();
    onProgress?.(32, 'Decoding audio...');
    decoded = await decodeCtx.decodeAudioData(raw.slice(0));
  } finally {
    await decodeCtx.close().catch(() => {});
  }

  const range = clampClipRange(startSec, endSec, decoded.duration, 0.5);
  const playbackRate = getEffectiveClipPlaybackRate(slowedReverb);
  const outputDur = computeClipOutputDurationSec(range.startSec, range.endSec, slowedReverb);
  const sampleRate = Math.min(48000, Math.max(44100, decoded.sampleRate || 44100));
  const totalFrames = Math.max(1, Math.ceil(outputDur * sampleRate));

  onProgress?.(52, 'Rendering clip (Fade & DSP)...');
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.playbackRate.value = playbackRate;

  let tail: AudioNode = src;

  if (vocalCleaner?.enabled) {
    const p = getVocalCleanerParams(vocalCleaner.level, {
      fineTune: vocalCleaner.fineTune,
      isDryStem: vocalCleaner.useAiDereverb,
    });
    const hpf = offline.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = p.hpfHz;
    hpf.Q.value = p.hpfQ;

    const bleed = offline.createBiquadFilter();
    bleed.type = 'peaking';
    bleed.frequency.value = p.bleedNotchHz;
    bleed.Q.value = p.bleedNotchQ;
    bleed.gain.value = p.bleedNotchDb;

    const deEsser = offline.createBiquadFilter();
    deEsser.type = 'peaking';
    deEsser.frequency.value = p.deEsserHz;
    deEsser.Q.value = p.deEsserQ;
    deEsser.gain.value = p.deEsserMaxReductionDb * 0.35;

    const presence = offline.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = p.presenceHz;
    presence.Q.value = p.presenceQ;
    presence.gain.value = p.presenceDb;

    const airShelf = offline.createBiquadFilter();
    airShelf.type = 'highshelf';
    airShelf.frequency.value = p.airShelfHz;
    airShelf.gain.value = p.airShelfDb;

    const makeup = offline.createGain();
    makeup.gain.value = p.makeupGainLinear;

    tail.connect(hpf);
    hpf.connect(bleed);
    bleed.connect(deEsser);
    deEsser.connect(presence);
    presence.connect(airShelf);
    airShelf.connect(makeup);
    tail = makeup;
  }

  // Optional Slowed + Reverb wet/dry plate hall stage (parity with live AudioEngine)
  if (slowedReverb?.enabled && slowedReverb.wetMix > 0.01) {
    const wet = Math.max(0, Math.min(1, slowedReverb.wetMix));
    const dryGain = offline.createGain();
    dryGain.gain.value = 1 - wet * 0.42;

    const convolver = offline.createConvolver();
    convolver.buffer = getSyntheticImpulseResponse(offline, slowedReverb.decay || 2.8);

    const wetGain = offline.createGain();
    wetGain.gain.value = wet * 0.85;

    const srMerge = offline.createGain();
    srMerge.gain.value = 1.0;

    tail.connect(dryGain);
    dryGain.connect(srMerge);

    tail.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(srMerge);

    tail = srMerge;
  }

  const fadeGain = offline.createGain();
  const safeIn = Math.max(0, Math.min(outputDur * 0.45, fadeInSec));
  const safeOut = Math.max(0, Math.min(outputDur * 0.45, fadeOutSec));

  if (safeIn > 0.01) {
    fadeGain.gain.setValueAtTime(0.0001, 0);
    fadeGain.gain.linearRampToValueAtTime(1.0, safeIn);
  } else {
    fadeGain.gain.setValueAtTime(1.0, 0);
  }

  if (safeOut > 0.01) {
    const outStart = Math.max(safeIn, outputDur - safeOut);
    fadeGain.gain.setValueAtTime(1.0, outStart);
    fadeGain.gain.linearRampToValueAtTime(0.0001, outputDur);
  }

  const limiter = offline.createDynamicsCompressor();
  limiter.threshold.value = -1.0;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;

  tail.connect(fadeGain);
  fadeGain.connect(limiter);
  limiter.connect(offline.destination);

  // Per Web Audio spec, start(when, offset, duration) duration is in rendered output time
  src.start(0, range.startSec, outputDur);

  const rendered = await offline.startRendering();
  onProgress?.(88, 'Encoding audio...');
  const wav = encodeAudioBufferToWav(rendered);
  onProgress?.(100, 'Done');
  return wav;
}
