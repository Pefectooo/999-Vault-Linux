import type { VocalCleanerConfig } from '../types';
import { getVocalCleanerParams } from './vocalCleanerDsp';
import { encodeAudioBufferToWav } from './wavExporter';

export interface MashupDeckParams {
  gain: number; // 0..1.4
  rate: number; // 0.6..1.5 (combined BPM match + pitch)
  muted: boolean;
  highpassHz: number; // 20..800
  lowpassHz: number; // 1200..20000
}

export interface MashupMixParams {
  vocalDeck: MashupDeckParams;
  instDeck: MashupDeckParams;
  /** Beat-grid alignment offset of Vocal Deck relative to Instrumental Deck in milliseconds (-5000..+5000) */
  vocalOffsetMs: number;
  /** Crossfader: -1 = 100% Vocals, 0 = Equal, +1 = 100% Instrumental */
  crossfader: number;
  vocalCleaner: VocalCleanerConfig;
}

export const DEFAULT_MASHUP_PARAMS: MashupMixParams = {
  vocalDeck: { gain: 1.0, rate: 1.0, muted: false, highpassHz: 85, lowpassHz: 18500 },
  instDeck: { gain: 0.95, rate: 1.0, muted: false, highpassHz: 20, lowpassHz: 20000 },
  vocalOffsetMs: 0,
  crossfader: 0,
  vocalCleaner: { enabled: true, level: 'studio', useAiDereverb: false },
};

function computeCrossfaderGains(crossfader: number): { vocalMul: number; instMul: number } {
  const cf = Math.max(-1, Math.min(1, crossfader));
  // Equal-power-friendly center plateau: at 0 both are 1.0; moving toward -1 attenuates inst; toward +1 attenuates vocal
  const vocalMul = cf <= 0 ? 1.0 : Math.cos((cf * Math.PI) / 2);
  const instMul = cf >= 0 ? 1.0 : Math.cos((Math.abs(cf) * Math.PI) / 2);
  return { vocalMul, instMul };
}

/**
 * Sample-accurate dual-deck Web Audio engine for Studio Mashup (Deck A Vocals + Deck B Instrumental).
 * Uses decoded AudioBuffers scheduled on the exact same AudioContext clock for tight beat-grid sync.
 */
export class MashupEngine {
  private ctx: AudioContext | null = null;
  private vocalBuffer: AudioBuffer | null = null;
  private instBuffer: AudioBuffer | null = null;

  private vocalSource: AudioBufferSourceNode | null = null;
  private instSource: AudioBufferSourceNode | null = null;
  private vocalGainNode: GainNode | null = null;
  private instGainNode: GainNode | null = null;
  private vocalHpNode: BiquadFilterNode | null = null;
  private vocalLpNode: BiquadFilterNode | null = null;
  private instHpNode: BiquadFilterNode | null = null;
  private instLpNode: BiquadFilterNode | null = null;

  private playing = false;
  private playheadSec = 0;
  private startedAtCtxTime = 0;
  private params: MashupMixParams = structuredClone(DEFAULT_MASHUP_PARAMS);

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  public async loadDeckBuffer(deck: 'vocal' | 'inst', audioUrl: string): Promise<AudioBuffer> {
    const ctx = this.ensureContext();
    const res = await fetch(audioUrl);
    if (!res.ok) throw new Error(`Failed to load audio file (${res.status})`);
    const raw = await res.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    if (deck === 'vocal') {
      this.vocalBuffer = decoded;
    } else {
      this.instBuffer = decoded;
    }
    if (this.playing) {
      const pos = this.getCurrentTime();
      this.stopSources();
      this.startFrom(pos);
    }
    return decoded;
  }

  public clearDeck(deck: 'vocal' | 'inst'): void {
    if (deck === 'vocal') this.vocalBuffer = null;
    else this.instBuffer = null;
    if (this.playing) {
      const pos = this.getCurrentTime();
      this.stopSources();
      if (this.vocalBuffer || this.instBuffer) {
        this.startFrom(pos);
      } else {
        this.playing = false;
      }
    }
  }

  public getDuration(): number {
    const vDur = this.vocalBuffer ? this.vocalBuffer.duration / Math.max(0.5, this.params.vocalDeck.rate) : 0;
    const iDur = this.instBuffer ? this.instBuffer.duration / Math.max(0.5, this.params.instDeck.rate) : 0;
    return Math.max(vDur, iDur);
  }

  public getCurrentTime(): number {
    if (!this.playing || !this.ctx) return this.playheadSec;
    const elapsed = Math.max(0, this.ctx.currentTime - this.startedAtCtxTime);
    const dur = this.getDuration();
    return dur > 0 ? Math.min(dur, this.playheadSec + elapsed) : this.playheadSec + elapsed;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public updateParams(next: MashupMixParams): void {
    const needsReschedule =
      this.playing &&
      (Math.abs(next.vocalOffsetMs - this.params.vocalOffsetMs) > 0.5 ||
        next.vocalCleaner.enabled !== this.params.vocalCleaner.enabled ||
        next.vocalCleaner.level !== this.params.vocalCleaner.level);

    this.params = structuredClone(next);

    if (needsReschedule) {
      const pos = this.getCurrentTime();
      this.stopSources();
      this.startFrom(pos);
      return;
    }

    if (this.ctx && this.playing) {
      const now = this.ctx.currentTime;
      const { vocalMul, instMul } = computeCrossfaderGains(next.crossfader);

      if (this.vocalSource) {
        this.vocalSource.playbackRate.setTargetAtTime(next.vocalDeck.rate, now, 0.02);
      }
      if (this.instSource) {
        this.instSource.playbackRate.setTargetAtTime(next.instDeck.rate, now, 0.02);
      }
      if (this.vocalGainNode) {
        const g = next.vocalDeck.muted ? 0 : next.vocalDeck.gain * vocalMul;
        this.vocalGainNode.gain.setTargetAtTime(g, now, 0.02);
      }
      if (this.instGainNode) {
        const g = next.instDeck.muted ? 0 : next.instDeck.gain * instMul;
        this.instGainNode.gain.setTargetAtTime(g, now, 0.02);
      }
      if (this.vocalHpNode) {
        this.vocalHpNode.frequency.setTargetAtTime(next.vocalDeck.highpassHz, now, 0.02);
      }
      if (this.vocalLpNode) {
        this.vocalLpNode.frequency.setTargetAtTime(next.vocalDeck.lowpassHz, now, 0.02);
      }
      if (this.instHpNode) {
        this.instHpNode.frequency.setTargetAtTime(next.instDeck.highpassHz, now, 0.02);
      }
      if (this.instLpNode) {
        this.instLpNode.frequency.setTargetAtTime(next.instDeck.lowpassHz, now, 0.02);
      }
    }
  }

  public async play(fromSec?: number): Promise<void> {
    if (!this.vocalBuffer && !this.instBuffer) return;
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const startPos = typeof fromSec === 'number' ? Math.max(0, fromSec) : this.playheadSec;
    this.stopSources();
    this.startFrom(startPos);
  }

  public pause(): void {
    if (!this.playing) return;
    this.playheadSec = this.getCurrentTime();
    this.stopSources();
    this.playing = false;
  }

  public stop(): void {
    this.stopSources();
    this.playing = false;
    this.playheadSec = 0;
  }

  public seek(sec: number): void {
    const dur = this.getDuration();
    const clamped = Math.max(0, dur > 0 ? Math.min(dur, sec) : sec);
    this.playheadSec = clamped;
    if (this.playing) {
      this.stopSources();
      this.startFrom(clamped);
    }
  }

  private stopSources(): void {
    try {
      this.vocalSource?.stop();
    } catch {
      // ignore
    }
    try {
      this.instSource?.stop();
    } catch {
      // ignore
    }
    this.vocalSource?.disconnect();
    this.instSource?.disconnect();
    this.vocalSource = null;
    this.instSource = null;
    this.vocalGainNode = null;
    this.instGainNode = null;
  }

  private startFrom(timelineSec: number): void {
    const ctx = this.ensureContext();
    const startAt = ctx.currentTime + 0.03;
    this.playheadSec = timelineSec;
    this.startedAtCtxTime = startAt;
    this.playing = true;

    const { vocalMul, instMul } = computeCrossfaderGains(this.params.crossfader);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 6;
    limiter.ratio.value = 10;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;
    limiter.connect(ctx.destination);

    // Deck A: Vocals (with optional offset + Vocal Cleaner DSP)
    if (this.vocalBuffer) {
      const vSrc = ctx.createBufferSource();
      vSrc.buffer = this.vocalBuffer;
      vSrc.playbackRate.value = this.params.vocalDeck.rate;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = this.params.vocalDeck.highpassHz;
      hp.Q.value = 0.707;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = this.params.vocalDeck.lowpassHz;
      lp.Q.value = 0.707;

      let tail: AudioNode = lp;
      vSrc.connect(hp);
      hp.connect(lp);

      if (this.params.vocalCleaner.enabled) {
        const p = getVocalCleanerParams(this.params.vocalCleaner.level, {
          fineTune: this.params.vocalCleaner.fineTune,
          isDryStem: this.params.vocalCleaner.useAiDereverb,
        });
        const bleed = ctx.createBiquadFilter();
        bleed.type = 'peaking';
        bleed.frequency.value = p.bleedNotchHz;
        bleed.Q.value = p.bleedNotchQ;
        bleed.gain.value = p.bleedNotchDb;

        const deEsser = ctx.createBiquadFilter();
        deEsser.type = 'peaking';
        deEsser.frequency.value = p.deEsserHz;
        deEsser.Q.value = p.deEsserQ;
        deEsser.gain.value = p.deEsserMaxReductionDb * 0.35;

        const presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = p.presenceHz;
        presence.Q.value = p.presenceQ;
        presence.gain.value = p.presenceDb;

        const airShelf = ctx.createBiquadFilter();
        airShelf.type = 'highshelf';
        airShelf.frequency.value = p.airShelfHz;
        airShelf.gain.value = p.airShelfDb;

        const vLeveler = ctx.createDynamicsCompressor();
        vLeveler.threshold.value = p.levelerThresholdDb;
        vLeveler.knee.value = p.levelerKnee;
        vLeveler.ratio.value = p.levelerRatio;
        vLeveler.attack.value = p.levelerAttackSec;
        vLeveler.release.value = p.levelerReleaseSec;

        const vMakeup = ctx.createGain();
        vMakeup.gain.value = p.makeupGainLinear;

        const vComp = ctx.createDynamicsCompressor();
        vComp.threshold.value = p.limiterThresholdDb;
        vComp.knee.value = p.limiterKnee;
        vComp.ratio.value = p.limiterRatio;
        vComp.attack.value = p.limiterAttackSec;
        vComp.release.value = p.limiterReleaseSec;

        tail.connect(bleed);
        bleed.connect(deEsser);
        deEsser.connect(presence);
        presence.connect(airShelf);
        airShelf.connect(vLeveler);
        vLeveler.connect(vMakeup);
        vMakeup.connect(vComp);
        tail = vComp;
      }

      const vGain = ctx.createGain();
      vGain.gain.value = this.params.vocalDeck.muted ? 0 : this.params.vocalDeck.gain * vocalMul;
      tail.connect(vGain);
      vGain.connect(limiter);

      const offsetSec = this.params.vocalOffsetMs / 1000;
      const vocalTimelinePos = timelineSec - offsetSec;
      if (vocalTimelinePos >= 0) {
        const bufferOffset = vocalTimelinePos * this.params.vocalDeck.rate;
        if (bufferOffset < this.vocalBuffer.duration) {
          vSrc.start(startAt, bufferOffset);
        }
      } else {
        // Delayed start (vocal starts after beat)
        vSrc.start(startAt + Math.abs(vocalTimelinePos), 0);
      }

      this.vocalSource = vSrc;
      this.vocalGainNode = vGain;
      this.vocalHpNode = hp;
      this.vocalLpNode = lp;
    }

    // Deck B: Instrumental
    if (this.instBuffer) {
      const iSrc = ctx.createBufferSource();
      iSrc.buffer = this.instBuffer;
      iSrc.playbackRate.value = this.params.instDeck.rate;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = this.params.instDeck.highpassHz;
      hp.Q.value = 0.707;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = this.params.instDeck.lowpassHz;
      lp.Q.value = 0.707;

      const iGain = ctx.createGain();
      iGain.gain.value = this.params.instDeck.muted ? 0 : this.params.instDeck.gain * instMul;

      iSrc.connect(hp);
      hp.connect(lp);
      lp.connect(iGain);
      iGain.connect(limiter);

      const bufferOffset = timelineSec * this.params.instDeck.rate;
      if (bufferOffset < this.instBuffer.duration) {
        iSrc.start(startAt, bufferOffset);
      }

      this.instSource = iSrc;
      this.instGainNode = iGain;
      this.instHpNode = hp;
      this.instLpNode = lp;
    }
  }

  /**
   * Renders the active 2-deck mashup offline to lossless 16-bit PCM WAV bytes.
   */
  public async renderMashupToWav(onProgress?: (pct: number, stage: string) => void): Promise<Uint8Array> {
    if (!this.vocalBuffer && !this.instBuffer) {
      throw new Error('Load at least one track into Mashup Studio.');
    }

    onProgress?.(12, 'Preparing Mashup DSP graph...');
    const sampleRate = Math.min(
      48000,
      Math.max(44100, this.vocalBuffer?.sampleRate ?? this.instBuffer?.sampleRate ?? 44100)
    );
    const offsetSec = this.params.vocalOffsetMs / 1000;
    const vEnd = this.vocalBuffer
      ? Math.max(0, offsetSec) + this.vocalBuffer.duration / Math.max(0.5, this.params.vocalDeck.rate)
      : 0;
    const iEnd = this.instBuffer
      ? this.instBuffer.duration / Math.max(0.5, this.params.instDeck.rate)
      : 0;
    const totalSec = Math.max(1, Math.max(vEnd, iEnd));
    const totalFrames = Math.ceil(totalSec * sampleRate);

    const offline = new OfflineAudioContext(2, totalFrames, sampleRate);
    const { vocalMul, instMul } = computeCrossfaderGains(this.params.crossfader);

    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = -1.2;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;
    limiter.connect(offline.destination);

    if (this.vocalBuffer && !this.params.vocalDeck.muted) {
      const vSrc = offline.createBufferSource();
      vSrc.buffer = this.vocalBuffer;
      vSrc.playbackRate.value = this.params.vocalDeck.rate;

      const hp = offline.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = this.params.vocalDeck.highpassHz;

      const lp = offline.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = this.params.vocalDeck.lowpassHz;

      vSrc.connect(hp);
      hp.connect(lp);
      let tail: AudioNode = lp;

      if (this.params.vocalCleaner.enabled) {
        const p = getVocalCleanerParams(this.params.vocalCleaner.level, {
          fineTune: this.params.vocalCleaner.fineTune,
          isDryStem: this.params.vocalCleaner.useAiDereverb,
        });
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

        const vLeveler = offline.createDynamicsCompressor();
        vLeveler.threshold.value = p.levelerThresholdDb;
        vLeveler.knee.value = p.levelerKnee;
        vLeveler.ratio.value = p.levelerRatio;
        vLeveler.attack.value = p.levelerAttackSec;
        vLeveler.release.value = p.levelerReleaseSec;

        const vMakeup = offline.createGain();
        vMakeup.gain.value = p.makeupGainLinear;

        const vComp = offline.createDynamicsCompressor();
        vComp.threshold.value = p.limiterThresholdDb;
        vComp.knee.value = p.limiterKnee;
        vComp.ratio.value = p.limiterRatio;
        vComp.attack.value = p.limiterAttackSec;
        vComp.release.value = p.limiterReleaseSec;

        tail.connect(bleed);
        bleed.connect(deEsser);
        deEsser.connect(presence);
        presence.connect(airShelf);
        airShelf.connect(vLeveler);
        vLeveler.connect(vMakeup);
        vMakeup.connect(vComp);
        tail = vComp;
      }

      const vGain = offline.createGain();
      vGain.gain.value = this.params.vocalDeck.gain * vocalMul;
      tail.connect(vGain);
      vGain.connect(limiter);

      if (offsetSec >= 0) {
        vSrc.start(offsetSec, 0);
      } else {
        const trimIn = Math.abs(offsetSec) * this.params.vocalDeck.rate;
        if (trimIn < this.vocalBuffer.duration) {
          vSrc.start(0, trimIn);
        }
      }
    }

    if (this.instBuffer && !this.params.instDeck.muted) {
      const iSrc = offline.createBufferSource();
      iSrc.buffer = this.instBuffer;
      iSrc.playbackRate.value = this.params.instDeck.rate;

      const hp = offline.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = this.params.instDeck.highpassHz;

      const lp = offline.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = this.params.instDeck.lowpassHz;

      const iGain = offline.createGain();
      iGain.gain.value = this.params.instDeck.gain * instMul;

      iSrc.connect(hp);
      hp.connect(lp);
      lp.connect(iGain);
      iGain.connect(limiter);
      iSrc.start(0, 0);
    }

    onProgress?.(48, 'Rendering Mashup mix offline...');
    const rendered = await offline.startRendering();
    onProgress?.(88, 'Encoding 16-bit PCM...');
    const wav = encodeAudioBufferToWav(rendered);
    onProgress?.(100, 'Done');
    return wav;
  }

  public dispose(): void {
    this.stop();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.vocalBuffer = null;
    this.instBuffer = null;
  }
}
