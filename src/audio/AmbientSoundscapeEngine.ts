import type { AmbientChannelId } from '../types';

interface ChannelNodes {
  gain: GainNode;
  sources: AudioScheduledSourceNode[];
  extraNodes: AudioNode[];
}

/**
 * Procedural Web Audio API ambient soundscape synthesizer.
 * Generates 6 seamless studio-tuned atmospheric beds entirely offline with zero external audio files:
 * - midnight-rain: filtered pink noise + soft high-band patter + gentle LFO swell
 * - vinyl-crackle: warm low hiss + organic sparse impulse pops
 * - highway-cabin: deep low-passed road bed + gentle cabin airflow
 * - tape-hiss: calibrated reel-to-reel analog warmth
 * - fireplace: warm sub rumble + bandpassed ember crackles
 * - city-hum: soft harmonic low drone + distant filtered urban air
 */
class AmbientSoundscapeEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private fadeGain: GainNode | null = null;
  private channels = new Map<AmbientChannelId, ChannelNodes>();
  private running = false;
  private masterVolume = 0.45;
  private fadeMultiplier = 1;
  private channelVolumes: Record<AmbientChannelId, number> = {
    'midnight-rain': 0.55,
    'vinyl-crackle': 0.25,
    'highway-cabin': 0,
    'tape-hiss': 0,
    fireplace: 0,
    'city-hum': 0,
  };
  private channelMuted: Record<AmbientChannelId, boolean> = {
    'midnight-rain': false,
    'vinyl-crackle': false,
    'highway-cabin': false,
    'tape-hiss': false,
    fireplace: false,
    'city-hum': false,
  };

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: 'playback' });
      this.masterGain = this.ctx.createGain();
      this.fadeGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.fadeGain.gain.value = this.fadeMultiplier;
      this.masterGain.connect(this.fadeGain);
      this.fadeGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private createNoiseBuffer(
    ctx: AudioContext,
    durationSec: number,
    kind: 'pink' | 'brown' | 'white' | 'vinyl' | 'embers'
  ): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      let lastOut = 0;

      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (kind === 'white') {
          data[i] = white * 0.28;
        } else if (kind === 'pink') {
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
          b6 = white * 0.115926;
        } else if (kind === 'brown') {
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 2.4;
        } else if (kind === 'vinyl') {
          // Subtle surface floor + realistic sparse vinyl dust pops
          let sample = white * 0.018;
          const r = Math.random();
          if (r > 0.99945) {
            sample += (Math.random() * 2 - 1) * 0.72;
          } else if (r > 0.9982) {
            sample += (Math.random() * 2 - 1) * 0.22;
          }
          data[i] = sample;
        } else {
          // Fireplace crackle impulses over gentle low ember bed
          lastOut = (lastOut + 0.03 * white) / 1.03;
          let sample = lastOut * 1.65;
          const r = Math.random();
          if (r > 0.9991) {
            sample += (Math.random() * 2 - 1) * 0.85;
          } else if (r > 0.9975) {
            sample += (Math.random() * 2 - 1) * 0.28;
          }
          data[i] = sample;
        }
      }

      // Crossfade buffer boundaries for clickless infinite loop
      const fadeSamples = Math.min(2048, Math.floor(length * 0.05));
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        data[i] = data[i]! * t + data[length - fadeSamples + i]! * (1 - t);
      }
    }

    return buffer;
  }

  private buildChannel(ctx: AudioContext, id: AmbientChannelId): ChannelNodes {
    const gain = ctx.createGain();
    gain.gain.value = this.getEffectiveChannelGain(id);
    gain.connect(this.masterGain!);

    const sources: AudioScheduledSourceNode[] = [];
    const extraNodes: AudioNode[] = [];

    if (id === 'midnight-rain') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 5, 'pink');
      src.loop = true;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 280;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3400;

      // Subtle slow rainfall swell modulation
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.09;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 620;
      lfo.connect(lfoDepth);
      lfoDepth.connect(lp.frequency);

      src.connect(hp);
      hp.connect(lp);
      lp.connect(gain);

      src.start();
      lfo.start();
      sources.push(src, lfo);
      extraNodes.push(hp, lp, lfoDepth);
    } else if (id === 'vinyl-crackle') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 6, 'vinyl');
      src.loop = true;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 650;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 6500;

      src.connect(hp);
      hp.connect(lp);
      lp.connect(gain);
      src.start();
      sources.push(src);
      extraNodes.push(hp, lp);
    } else if (id === 'highway-cabin') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 5, 'brown');
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 185;
      lp.Q.value = 0.7;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 26;
      lfo.connect(lfoGain);
      lfoGain.connect(lp.frequency);

      src.connect(lp);
      lp.connect(gain);
      src.start();
      lfo.start();
      sources.push(src, lfo);
      extraNodes.push(lp, lfoGain);
    } else if (id === 'tape-hiss') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 4, 'white');
      src.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 4200;
      bp.Q.value = 0.65;

      const trim = ctx.createGain();
      trim.gain.value = 0.24;

      src.connect(bp);
      bp.connect(trim);
      trim.connect(gain);
      src.start();
      sources.push(src);
      extraNodes.push(bp, trim);
    } else if (id === 'fireplace') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 6, 'embers');
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2200;

      const shelf = ctx.createBiquadFilter();
      shelf.type = 'lowshelf';
      shelf.frequency.value = 160;
      shelf.gain.value = 5;

      src.connect(lp);
      lp.connect(shelf);
      shelf.connect(gain);
      src.start();
      sources.push(src);
      extraNodes.push(lp, shelf);
    } else {
      // city-hum: warm low harmonic pad + soft filtered pink bed
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 5, 'pink');
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;

      const drone = ctx.createOscillator();
      drone.type = 'sine';
      drone.frequency.value = 65.41; // C2 soft urban undertone
      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.08;

      src.connect(lp);
      lp.connect(gain);
      drone.connect(droneGain);
      droneGain.connect(gain);

      src.start();
      drone.start();
      sources.push(src, drone);
      extraNodes.push(lp, droneGain);
    }

    return { gain, sources, extraNodes };
  }

  private getEffectiveChannelGain(id: AmbientChannelId): number {
    if (this.channelMuted[id]) return 0;
    return Math.max(0, Math.min(1, this.channelVolumes[id] ?? 0)) * 0.55;
  }

  public start(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    if (this.running) return;
    this.running = true;

    const allIds: AmbientChannelId[] = [
      'midnight-rain',
      'vinyl-crackle',
      'highway-cabin',
      'tape-hiss',
      'fireplace',
      'city-hum',
    ];
    for (const id of allIds) {
      if (!this.channels.has(id)) {
        this.channels.set(id, this.buildChannel(ctx, id));
      }
    }
    this.applyAllGains();
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.ctx && this.fadeGain) {
      try {
        this.fadeGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.fadeGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.01);
      } catch {
        // ignore
      }
    }
    for (const ch of this.channels.values()) {
      for (const s of ch.sources) {
        try {
          s.stop();
          s.disconnect();
        } catch {
          // ignore
        }
      }
      for (const n of ch.extraNodes) {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      }
      try {
        ch.gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.channels.clear();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  public async dispose(): Promise<void> {
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.fadeGain = null;
    if (ctx && ctx.state !== 'closed') {
      try {
        await ctx.close();
      } catch {
        // ignore
      }
    }
  }

  public isRunning(): boolean {
    return this.running;
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.05);
    }
  }

  public setFadeMultiplier(mult: number): void {
    this.fadeMultiplier = Math.max(0, Math.min(1, mult));
    if (this.ctx && this.fadeGain) {
      this.fadeGain.gain.setTargetAtTime(this.fadeMultiplier, this.ctx.currentTime, 0.05);
    }
  }

  public setChannelVolume(id: AmbientChannelId, volume: number): void {
    this.channelVolumes[id] = Math.max(0, Math.min(1, volume));
    this.applyChannelGain(id);
  }

  public setChannelMuted(id: AmbientChannelId, muted: boolean): void {
    this.channelMuted[id] = muted;
    this.applyChannelGain(id);
  }

  public applyVolumes(volumes: Record<AmbientChannelId, number>, muted?: Partial<Record<AmbientChannelId, boolean>>): void {
    for (const id of Object.keys(volumes) as AmbientChannelId[]) {
      this.channelVolumes[id] = Math.max(0, Math.min(1, volumes[id] ?? 0));
      if (muted && typeof muted[id] === 'boolean') {
        this.channelMuted[id] = Boolean(muted[id]);
      }
    }
    this.applyAllGains();
  }

  private applyChannelGain(id: AmbientChannelId): void {
    if (!this.ctx) return;
    const node = this.channels.get(id);
    if (!node) return;
    node.gain.gain.setTargetAtTime(this.getEffectiveChannelGain(id), this.ctx.currentTime, 0.05);
  }

  private applyAllGains(): void {
    for (const id of this.channels.keys()) {
      this.applyChannelGain(id);
    }
  }
}

export const ambientSoundscapeEngine = new AmbientSoundscapeEngine();
