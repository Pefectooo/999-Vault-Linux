import type {
  EqualizerConfig,
  SlowedReverbConfig,
  StudioFxConfig,
  VocalCleanerConfig,
} from '../types';
import {
  createDownwardExpanderState,
  getVocalCleanerParams,
  stepDownwardExpander,
  type VocalCleanerDspParams,
} from './vocalCleanerDsp';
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

/**
 * Computes a smoothed hysteretic downward-expander gain envelope curve from decoded vocal PCM,
 * matching the live AudioEngine Clean Vocals expander for offline WAV/FLAC export.
 */
function buildOfflineVocalGateCurve(
  vocalBuffer: AudioBuffer,
  params: VocalCleanerDspParams,
  playbackRate: number
): Float32Array<ArrayBuffer> {
  const sr = vocalBuffer.sampleRate || 44100;
  const ch0 = vocalBuffer.getChannelData(0);
  const ch1 = vocalBuffer.numberOfChannels > 1 ? vocalBuffer.getChannelData(1) : ch0;
  const hopSamples = Math.max(128, Math.round(sr * 0.01)); // 10ms frames
  const frameCount = Math.max(2, Math.ceil(vocalBuffer.length / hopSamples));
  const curve = new Float32Array(new ArrayBuffer(frameCount * 4));
  const dt = (hopSamples / sr) / Math.max(0.25, playbackRate);
  const state = createDownwardExpanderState(0);

  for (let f = 0; f < frameCount; f++) {
    const start = f * hopSamples;
    const end = Math.min(vocalBuffer.length, start + hopSamples);
    let sumSq = 0;
    const count = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const mono = 0.5 * ((ch0[i] ?? 0) + (ch1[i] ?? 0));
      sumSq += mono * mono;
    }
    const rms = Math.sqrt(sumSq / count);
    const g = stepDownwardExpander(state, rms, dt, params);
    curve[f] = Math.max(0.001, Math.min(1, g));
  }
  return curve;
}

export interface OfflineMixExportOptions {
  audioUrl: string;
  eqConfig: EqualizerConfig;
  slowedReverb: SlowedReverbConfig;
  studioFx: StudioFxConfig;
  /** Optional separated AI stems (Vocals + Instrumental) for custom mix or cleaned acapella export */
  stemVocalsUrl?: string | null;
  stemInstUrl?: string | null;
  vocalLevel?: number;
  instLevel?: number;
  vocalCleaner?: VocalCleanerConfig | null;
  /** When true, exports pure cleaned stem without EQ / Slowed+Reverb / Lo-Fi / 8D master FX */
  bypassMasterFx?: boolean;
  onProgress?: (pct: number, stage: string) => void;
}

async function fetchAndDecodeAudio(decodeCtx: AudioContext, url: string): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not read audio source (${response.status})`);
  }
  const rawBytes = await response.arrayBuffer();
  return decodeCtx.decodeAudioData(rawBytes.slice(0));
}

/**
 * Renders the source track (or separated AI Stems + Vocal Cleaner DSP) through the active
 * 999 Vault DSP chain via OfflineAudioContext into a lossless 16-bit WAV byte array.
 */
export async function renderTrackMixToWav(options: OfflineMixExportOptions): Promise<Uint8Array> {
  const {
    audioUrl,
    eqConfig,
    slowedReverb,
    studioFx,
    stemVocalsUrl,
    stemInstUrl,
    vocalLevel = 1.0,
    instLevel = 1.0,
    vocalCleaner,
    bypassMasterFx = false,
    onProgress,
  } = options;

  const useStems = Boolean(stemVocalsUrl || stemInstUrl);
  const wantVocals = Boolean(stemVocalsUrl && vocalLevel > 0.001);
  const wantInst = Boolean(stemInstUrl && instLevel > 0.001);

  onProgress?.(8, useStems ? 'Loading isolated stems...' : 'Loading audio source...');
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new AudioCtx();

  let singleDecoded: AudioBuffer | null = null;
  let vocalsDecoded: AudioBuffer | null = null;
  let instDecoded: AudioBuffer | null = null;

  try {
    if (useStems) {
      onProgress?.(20, 'Decoding stem audio buffers...');
      const [vBuf, iBuf] = await Promise.all([
        wantVocals && stemVocalsUrl ? fetchAndDecodeAudio(decodeCtx, stemVocalsUrl) : Promise.resolve(null),
        wantInst && stemInstUrl ? fetchAndDecodeAudio(decodeCtx, stemInstUrl) : Promise.resolve(null),
      ]);
      vocalsDecoded = vBuf;
      instDecoded = iBuf;
      if (!vocalsDecoded && !instDecoded) {
        singleDecoded = await fetchAndDecodeAudio(decodeCtx, audioUrl);
      }
    } else {
      onProgress?.(22, 'Decoding audio buffer...');
      singleDecoded = await fetchAndDecodeAudio(decodeCtx, audioUrl);
    }
  } finally {
    await decodeCtx.close().catch(() => {});
  }

  const refBuffer = vocalsDecoded ?? instDecoded ?? singleDecoded!;
  const effectiveRate = bypassMasterFx
    ? 1.0
    : studioFx.nightcoreEnabled
      ? Math.max(1.05, Math.min(1.35, studioFx.nightcoreSpeed))
      : slowedReverb.enabled
        ? Math.max(0.5, Math.min(1.25, slowedReverb.speed))
        : 1.0;

  const hallWet = bypassMasterFx ? 0 : Math.max(0, Math.min(1, eqConfig.concertHallReverb));
  const srWet = !bypassMasterFx && slowedReverb.enabled ? Math.max(0, Math.min(1, slowedReverb.wetMix)) : 0;
  const spatialWet = !bypassMasterFx && studioFx.spatial8DEnabled ? 0.14 : 0;
  const effectiveWet = Math.min(1, Math.max(hallWet, srWet, spatialWet) + Math.min(hallWet, srWet) * 0.2);
  const reverbTailSec = effectiveWet > 0.01 ? (slowedReverb.enabled ? slowedReverb.decay : 2.2) : 0.2;

  const maxSourceDur = Math.max(
    vocalsDecoded?.duration ?? 0,
    instDecoded?.duration ?? 0,
    singleDecoded?.duration ?? 0
  );
  const targetSampleRate = Math.min(48000, Math.max(44100, refBuffer.sampleRate || 44100));
  const renderedDurationSec = maxSourceDur / effectiveRate + reverbTailSec;
  const totalFrames = Math.max(1, Math.ceil(renderedDurationSec * targetSampleRate));

  onProgress?.(44, 'Building offline DSP graph...');
  const offline = new OfflineAudioContext(2, totalFrames, targetSampleRate);

  const mixBus = offline.createGain();
  mixBus.gain.value = 1;

  const sourcesToStart: AudioBufferSourceNode[] = [];

  if (vocalsDecoded || instDecoded) {
    if (vocalsDecoded) {
      const vSrc = offline.createBufferSource();
      vSrc.buffer = vocalsDecoded;
      vSrc.playbackRate.value = effectiveRate;
      sourcesToStart.push(vSrc);

      let vTail: AudioNode = vSrc;

      // Bake Studio Vocal Polish DSP strictly on the isolated vocal stem
      if (vocalCleaner?.enabled) {
        const isDryStem = Boolean(
          vocalCleaner.useAiDereverb || (stemVocalsUrl && stemVocalsUrl.toLowerCase().includes('vocals_dry'))
        );
        const p = getVocalCleanerParams(vocalCleaner.level, {
          fineTune: vocalCleaner.fineTune,
          isDryStem,
        });

        const hpf = offline.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.value = p.hpfHz;
        hpf.Q.value = p.hpfQ;

        const hpf2 = offline.createBiquadFilter();
        hpf2.type = 'highpass';
        hpf2.frequency.value = p.hpfStages === 2 ? p.hpfHz : 10;
        hpf2.Q.value = p.hpfQ;

        const bleedNotch = offline.createBiquadFilter();
        bleedNotch.type = 'peaking';
        bleedNotch.frequency.value = p.bleedNotchHz;
        bleedNotch.Q.value = p.bleedNotchQ;
        bleedNotch.gain.value = p.bleedNotchDb;

        const gateGain = offline.createGain();
        const gateCurve = buildOfflineVocalGateCurve(vocalsDecoded, p, effectiveRate);
        const gateDur = Math.max(0.05, vocalsDecoded.duration / effectiveRate);
        gateGain.gain.setValueCurveAtTime(gateCurve, 0, gateDur);

        const deEsser = offline.createBiquadFilter();
        deEsser.type = 'peaking';
        deEsser.frequency.value = p.deEsserHz;
        deEsser.Q.value = p.deEsserQ;
        // Gentle offline static sibilance trim (35% of dynamic peak) so non-sibilants remain silky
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

        const vLeveler = offline.createDynamicsCompressor();
        vLeveler.threshold.value = p.levelerThresholdDb;
        vLeveler.knee.value = p.levelerKnee;
        vLeveler.ratio.value = p.levelerRatio;
        vLeveler.attack.value = p.levelerAttackSec;
        vLeveler.release.value = p.levelerReleaseSec;

        const vMakeup = offline.createGain();
        vMakeup.gain.value = p.makeupGainLinear;

        const vLimiter = offline.createDynamicsCompressor();
        vLimiter.threshold.value = p.limiterThresholdDb;
        vLimiter.knee.value = p.limiterKnee;
        vLimiter.ratio.value = p.limiterRatio;
        vLimiter.attack.value = p.limiterAttackSec;
        vLimiter.release.value = p.limiterReleaseSec;

        vTail.connect(hpf);
        hpf.connect(hpf2);
        hpf2.connect(bleedNotch);
        bleedNotch.connect(gateGain);
        gateGain.connect(deEsser);
        deEsser.connect(presence);
        presence.connect(airShelf);
        airShelf.connect(vLeveler);
        vLeveler.connect(vMakeup);
        vMakeup.connect(vLimiter);
        vTail = vLimiter;
      }

      const vGain = offline.createGain();
      vGain.gain.value = Math.max(0, Math.min(1, vocalLevel));
      vTail.connect(vGain);
      vGain.connect(mixBus);
    }

    if (instDecoded) {
      const iSrc = offline.createBufferSource();
      iSrc.buffer = instDecoded;
      iSrc.playbackRate.value = effectiveRate;
      sourcesToStart.push(iSrc);

      const iGain = offline.createGain();
      iGain.gain.value = Math.max(0, Math.min(1, instLevel));
      iSrc.connect(iGain);
      iGain.connect(mixBus);
    }
  } else if (singleDecoded) {
    const source = offline.createBufferSource();
    source.buffer = singleDecoded;
    source.playbackRate.value = effectiveRate;
    sourcesToStart.push(source);
    source.connect(mixBus);
  }

  if (bypassMasterFx) {
    const safetyLimiter = offline.createDynamicsCompressor();
    safetyLimiter.threshold.value = -1.0;
    safetyLimiter.knee.value = 6;
    safetyLimiter.ratio.value = 12;
    safetyLimiter.attack.value = 0.002;
    safetyLimiter.release.value = 0.08;
    mixBus.connect(safetyLimiter);
    safetyLimiter.connect(offline.destination);
  } else {
    // Preamp + 10-band EQ + Bass shelf
    const preamp = offline.createGain();
    preamp.gain.value = eqConfig.enabled ? Math.pow(10, eqConfig.preampDb / 20) : 1;
    mixBus.connect(preamp);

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
    limiter.threshold.value = eqConfig.replayGainEnabled ? -2.0 : eqConfig.limiterEnabled ? -1.5 : 0;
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
  }

  for (const s of sourcesToStart) {
    s.start(0);
  }

  onProgress?.(65, 'Rendering audio mix offline...');
  const rendered = await offline.startRendering();

  onProgress?.(90, 'Encoding 16-bit PCM WAV...');
  const wavBytes = encodeAudioBufferToWav(rendered);
  onProgress?.(100, 'Ready to save');
  return wavBytes;
}
