import { getSyntheticImpulseResponse } from './ReverbSynthesizer';
import { createSoftCeilingCurve } from './audioPipelineUtils';
import {
  ALL_AMBIENT_CHANNEL_IDS,
  AMBIENT_BUS_LIMITER_THRESHOLD_DB,
  AMBIENT_CHANNEL_META,
  computeAmbientChannelGain,
  computeAmbientEventIntervalMs,
  computeAmbientMasterGain,
  createZeroAmbientVolumes,
} from './ambientPresets';
import type { AmbientChannelId } from '../types';

interface ChannelNodes {
  /** Event/bed merge bus -> panner -> channel fader -> mixBus */
  inputBus: GainNode;
  panner: StereoPannerNode;
  gain: GainNode;
  sources: AudioScheduledSourceNode[];
  extraNodes: AudioNode[];
  lfoDepthGains: Array<{ node: GainNode; baseDepth: number }>;
  defaultPan: number;
  calibrationGain: number;
}

export interface EventScheduleConfig {
  id: AmbientChannelId;
  baseMinMs: number;
  baseMaxMs: number;
  onFire: () => void;
}

/**
 * Deterministic, leak-proof stochastic event scheduler for Ambient Lab micro-events.
 * Tracks every active timer handle so stop() / dispose() guarantees 0 remaining timers.
 */
export class AmbientEventScheduler {
  private running = false;
  private activity = 0.65;
  private configs = new Map<AmbientChannelId, EventScheduleConfig>();
  private timers = new Map<AmbientChannelId, ReturnType<typeof setTimeout>>();
  private pulses: Record<AmbientChannelId, number> = createZeroAmbientVolumes();
  private pulseTimestamps: Record<AmbientChannelId, number> = createZeroAmbientVolumes();
  private activeChannelCheck: (id: AmbientChannelId) => boolean;

  constructor(activeChannelCheck: (id: AmbientChannelId) => boolean) {
    this.activeChannelCheck = activeChannelCheck;
  }

  public register(config: EventScheduleConfig): void {
    this.configs.set(config.id, config);
    if (this.running) {
      this.scheduleNext(config.id);
    }
  }

  public setActivity(activity: number): void {
    const clamped = Number.isFinite(activity) ? Math.max(0, Math.min(1, activity)) : 0.65;
    const prev = this.activity;
    this.activity = clamped;
    // If activity jumped significantly upward while running, reschedule long timers so responsiveness feels instant
    if (this.running && Math.abs(clamped - prev) >= 0.12) {
      for (const id of this.configs.keys()) {
        this.scheduleNext(id);
      }
    }
  }

  public getActivity(): number {
    return this.activity;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    for (const id of this.configs.keys()) {
      this.scheduleNext(id, true);
    }
  }

  public stop(): void {
    this.running = false;
    for (const handle of this.timers.values()) {
      clearTimeout(handle);
    }
    this.timers.clear();
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      this.pulses[id] = 0;
      this.pulseTimestamps[id] = 0;
    }
  }

  public dispose(): void {
    this.stop();
    this.configs.clear();
  }

  public getPendingTimerCount(): number {
    return this.timers.size;
  }

  public markPulse(id: AmbientChannelId, strength = 1): void {
    this.pulses[id] = Math.max(0.25, Math.min(1, strength));
    this.pulseTimestamps[id] = Date.now();
  }

  public getChannelPulses(nowMs = Date.now()): Record<AmbientChannelId, number> {
    const out = createZeroAmbientVolumes();
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      const ts = this.pulseTimestamps[id] ?? 0;
      const peak = this.pulses[id] ?? 0;
      if (ts > 0 && peak > 0) {
        const elapsed = Math.max(0, nowMs - ts);
        const decay = Math.exp(-elapsed / 650);
        out[id] = decay > 0.03 ? peak * decay : 0;
      }
    }
    return out;
  }

  private scheduleNext(id: AmbientChannelId, initial = false): void {
    const existing = this.timers.get(id);
    if (existing !== undefined) {
      clearTimeout(existing);
      this.timers.delete(id);
    }
    if (!this.running) return;
    const cfg = this.configs.get(id);
    if (!cfg) return;

    const rawDelay = computeAmbientEventIntervalMs(
      cfg.baseMinMs,
      cfg.baseMaxMs,
      this.activity,
      Math.random()
    );
    const delay = initial ? Math.max(120, Math.round(rawDelay * (0.28 + Math.random() * 0.4))) : rawDelay;

    const handle = setTimeout(() => {
      this.timers.delete(id);
      if (!this.running) return;
      if (this.activity > 0.01 && this.activeChannelCheck(id)) {
        try {
          cfg.onFire();
        } catch {
          // isolate single-event errors so scheduler stays healthy
        }
      }
      if (this.running) {
        this.scheduleNext(id);
      }
    }, delay);

    this.timers.set(id, handle);
  }
}

/**
 * Procedural 10-channel Web Audio Ambient Soundscape Synthesizer (Wave 2).
 *
 * Signal Flow:
 *   10 Channels (Modulated Stereo Bed + Evolving Micro-Event Generator -> StereoPanner -> Calibrated Fader)
 *   -> MixBus -> Mix Pocket Vocal Carve EQ
 *   -> Parallel Dry + Procedural Stereo Space Reverb (ConvolverNode)
 *   -> Master Gain (Perceptual Taper + Optional +6 dB Boost)
 *   -> Fade Gain (250ms start / 300ms stop / Sleep Timer)
 *   -> Soft Limiter (-2.0 dB DynamicsCompressor) -> Unity Soft Ceiling (WaveShaper <= -1.0 dBFS)
 *   -> Bus RMS Analyser -> Destination
 */
class AmbientSoundscapeEngine {
  private ctx: AudioContext | null = null;
  private mixBus: GainNode | null = null;
  private mixPocketEq: BiquadFilterNode | null = null;
  private dryBusGain: GainNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private reverbConvolver: ConvolverNode | null = null;
  private masterGain: GainNode | null = null;
  private fadeGain: GainNode | null = null;
  private busLimiter: DynamicsCompressorNode | null = null;
  private busCeiling: WaveShaperNode | null = null;
  private busAnalyser: AnalyserNode | null = null;
  private rmsBuf: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(256 * 4));
  private softCeilingCurve: Float32Array<ArrayBuffer> = createSoftCeilingCurve();

  // Shared pre-generated seamless noise buffers cached per AudioContext sample rate
  private cachedBufferRate = 0;
  private pinkBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;
  private whiteBuffer: AudioBuffer | null = null;

  private channels = new Map<AmbientChannelId, ChannelNodes>();
  private running = false;
  private stopFinalizeTimer: ReturnType<typeof setTimeout> | null = null;

  private masterVolume = 0.6;
  private loudnessBoost = false;
  private activity = 0.65;
  private space = 0.65;
  private mixPocket = false;
  private fadeMultiplier = 1;

  private channelVolumes: Record<AmbientChannelId, number> = {
    ...createZeroAmbientVolumes(),
    'midnight-rain': 0.78,
    'highway-cabin': 0.58,
    'distant-thunder': 0.36,
    'city-hum': 0.24,
    'vinyl-crackle': 0.14,
  };
  private channelMuted: Record<AmbientChannelId, boolean> = {
    'midnight-rain': false,
    'vinyl-crackle': false,
    'highway-cabin': false,
    'tape-hiss': false,
    fireplace: false,
    'city-hum': false,
    'distant-thunder': false,
    'night-waves': false,
    'wind-trees': false,
    'cassette-flutter': false,
  };
  private channelSolo: Record<AmbientChannelId, boolean> = {
    'midnight-rain': false,
    'vinyl-crackle': false,
    'highway-cabin': false,
    'tape-hiss': false,
    fireplace: false,
    'city-hum': false,
    'distant-thunder': false,
    'night-waves': false,
    'wind-trees': false,
    'cassette-flutter': false,
  };

  private scheduler: AmbientEventScheduler;

  constructor() {
    this.scheduler = new AmbientEventScheduler((id) => this.isChannelAudible(id));
    this.registerEventGenerators();
  }

  private isChannelAudible(id: AmbientChannelId): boolean {
    if (!this.running || this.masterVolume <= 0.005) return false;
    return this.getEffectiveChannelGain(id) > 0.005;
  }

  private hasAnySolo(): boolean {
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      if (this.channelSolo[id]) return true;
    }
    return false;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx({ latencyHint: 'playback' });
      this.ctx = ctx;

      this.mixBus = ctx.createGain();
      this.mixBus.gain.value = 1;

      // Optional Mix Pocket carve (dips 1.1 kHz vocal pocket so loud ambience wraps around vocals)
      this.mixPocketEq = ctx.createBiquadFilter();
      this.mixPocketEq.type = 'peaking';
      this.mixPocketEq.frequency.value = 1100;
      this.mixPocketEq.Q.value = 0.72;
      this.mixPocketEq.gain.value = this.mixPocket ? -4.5 : 0;

      // Parallel Dry + Stereo Space Reverb send (generated once and cached)
      this.dryBusGain = ctx.createGain();
      this.dryBusGain.gain.value = 1;

      this.reverbSendGain = ctx.createGain();
      this.reverbSendGain.gain.value = this.computeSpaceWetSend();

      this.reverbConvolver = ctx.createConvolver();
      this.reverbConvolver.buffer = getSyntheticImpulseResponse(ctx, 2.8);

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = computeAmbientMasterGain(this.masterVolume, this.loudnessBoost);

      this.fadeGain = ctx.createGain();
      this.fadeGain.gain.value = 0.0001;

      // Ambient Bus Soft Limiter + Unity Peak Ceiling (prevents clipping even on 10-channel full stack)
      this.busLimiter = ctx.createDynamicsCompressor();
      this.busLimiter.threshold.value = AMBIENT_BUS_LIMITER_THRESHOLD_DB;
      this.busLimiter.knee.value = 6;
      this.busLimiter.ratio.value = 16;
      this.busLimiter.attack.value = 0.002;
      this.busLimiter.release.value = 0.085;

      this.busCeiling = ctx.createWaveShaper();
      this.busCeiling.curve = this.softCeilingCurve;
      this.busCeiling.oversample = 'none';

      this.busAnalyser = ctx.createAnalyser();
      this.busAnalyser.fftSize = 256;
      this.busAnalyser.smoothingTimeConstant = 0.75;

      this.mixBus.connect(this.mixPocketEq);
      this.mixPocketEq.connect(this.dryBusGain);
      this.mixPocketEq.connect(this.reverbSendGain);
      this.reverbSendGain.connect(this.reverbConvolver);

      this.dryBusGain.connect(this.masterGain);
      this.reverbConvolver.connect(this.masterGain);

      this.masterGain.connect(this.fadeGain);
      this.fadeGain.connect(this.busLimiter);
      this.busLimiter.connect(this.busCeiling);
      this.busCeiling.connect(this.busAnalyser);
      this.busAnalyser.connect(ctx.destination);

      this.ensureNoiseBuffers(ctx);
    }
    return this.ctx;
  }

  /**
   * Generates seamless crossfaded, RMS-normalized stereo noise buffers (pink, brown, white)
   * once per sample rate (~4–5 s loops) for low CPU and zero per-tick allocations.
   */
  private ensureNoiseBuffers(ctx: AudioContext): void {
    if (this.cachedBufferRate === ctx.sampleRate && this.pinkBuffer && this.brownBuffer && this.whiteBuffer) {
      return;
    }
    this.cachedBufferRate = ctx.sampleRate;
    this.pinkBuffer = this.createNormalizedNoiseBuffer(ctx, 5.2, 'pink', 0.24);
    this.brownBuffer = this.createNormalizedNoiseBuffer(ctx, 5.4, 'brown', 0.28);
    this.whiteBuffer = this.createNormalizedNoiseBuffer(ctx, 4.4, 'white', 0.22);
  }

  private createNormalizedNoiseBuffer(
    ctx: AudioContext,
    durationSec: number,
    kind: 'pink' | 'brown' | 'white',
    targetRms: number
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
      let sumSq = 0;

      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        let sample: number;
        if (kind === 'white') {
          sample = white;
        } else if (kind === 'pink') {
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.969 * b2 + white * 0.153852;
          b3 = 0.8665 * b3 + white * 0.3104856;
          b4 = 0.55 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.016898;
          sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
          b6 = white * 0.115926;
        } else {
          lastOut = (lastOut + 0.024 * white) / 1.024;
          sample = lastOut * 3.2;
        }
        data[i] = sample;
        sumSq += sample * sample;
      }

      // Normalize RMS to calibrated level
      const rms = Math.sqrt(sumSq / Math.max(1, length));
      const scale = rms > 1e-5 ? targetRms / rms : 1;
      for (let i = 0; i < length; i++) {
        data[i] = Math.max(-0.92, Math.min(0.92, data[i]! * scale));
      }

      // Equal-power crossfade loop seam for clickless infinite looping
      const fadeSamples = Math.min(3072, Math.floor(length * 0.06));
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const wIn = Math.sin(t * Math.PI * 0.5);
        const wOut = Math.cos(t * Math.PI * 0.5);
        data[i] = data[i]! * wIn + data[length - fadeSamples + i]! * wOut;
      }
    }

    return buffer;
  }

  private computeSpaceWetSend(): number {
    // 0% -> 0.03 dry intimacy; 65% -> 0.24 lush air; 100% -> 0.42 cinematic cavern
    return 0.03 + Math.pow(this.space, 1.25) * 0.39;
  }

  private computeActivityModScale(): number {
    return 0.35 + this.activity * 1.15;
  }

  private buildChannel(ctx: AudioContext, id: AmbientChannelId): ChannelNodes {
    const meta = AMBIENT_CHANNEL_META.find((m) => m.id === id)!;
    const inputBus = ctx.createGain();
    inputBus.gain.value = 1;

    const panner = ctx.createStereoPanner();
    panner.pan.value = meta.defaultPan * (0.25 + this.space * 0.95);

    const gain = ctx.createGain();
    gain.gain.value = this.getEffectiveChannelGain(id);

    inputBus.connect(panner);
    panner.connect(gain);
    gain.connect(this.mixBus!);

    const sources: AudioScheduledSourceNode[] = [];
    const extraNodes: AudioNode[] = [];
    const lfoDepthGains: Array<{ node: GainNode; baseDepth: number }> = [];
    const modScale = this.computeActivityModScale();

    const makeLoop = (buf: AudioBuffer, offsetSec = 0) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.start(0, offsetSec % Math.max(0.5, buf.duration - 0.1));
      sources.push(src);
      return src;
    };

    const addLfo = (freqHz: number, baseDepth: number, target: AudioParam) => {
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = freqHz;
      const depth = ctx.createGain();
      depth.gain.value = baseDepth * modScale;
      lfo.connect(depth);
      depth.connect(target);
      lfo.start();
      sources.push(lfo);
      extraNodes.push(depth);
      lfoDepthGains.push({ node: depth, baseDepth });
    };

    if (id === 'midnight-rain') {
      // Layer 1: warm low-mid rain body (pink)
      const bodySrc = makeLoop(this.pinkBuffer!, 0.2);
      const bodyHp = ctx.createBiquadFilter();
      bodyHp.type = 'highpass';
      bodyHp.frequency.value = 210;
      const bodyLp = ctx.createBiquadFilter();
      bodyLp.type = 'lowpass';
      bodyLp.frequency.value = 2600;
      const bodyGain = ctx.createGain();
      bodyGain.gain.value = 0.82;
      addLfo(0.085, 780, bodyLp.frequency);

      // Layer 2: crisp high rainfall sheet (white) with secondary slower wind-gust sweep
      const sheetSrc = makeLoop(this.whiteBuffer!, 1.3);
      const sheetBp = ctx.createBiquadFilter();
      sheetBp.type = 'bandpass';
      sheetBp.frequency.value = 4400;
      sheetBp.Q.value = 0.55;
      const sheetGain = ctx.createGain();
      sheetGain.gain.value = 0.28;
      addLfo(0.052, 1100, sheetBp.frequency);
      addLfo(0.11, 0.08, sheetGain.gain);

      bodySrc.connect(bodyHp);
      bodyHp.connect(bodyLp);
      bodyLp.connect(bodyGain);
      bodyGain.connect(inputBus);

      sheetSrc.connect(sheetBp);
      sheetBp.connect(sheetGain);
      sheetGain.connect(inputBus);
      extraNodes.push(bodyHp, bodyLp, bodyGain, sheetBp, sheetGain);
    } else if (id === 'vinyl-crackle') {
      // Warm wax groove bed (filtered pink) + subtle high needle air (white); lively pops fired by scheduler!
      const grooveSrc = makeLoop(this.pinkBuffer!, 1.7);
      const grooveHp = ctx.createBiquadFilter();
      grooveHp.type = 'highpass';
      grooveHp.frequency.value = 420;
      const grooveLp = ctx.createBiquadFilter();
      grooveLp.type = 'lowpass';
      grooveLp.frequency.value = 4600;
      const grooveGain = ctx.createGain();
      grooveGain.gain.value = 0.42;
      // 33.3 RPM subtle platter rotation breath (0.555 Hz)
      addLfo(0.555, 0.06, grooveGain.gain);

      const dustSrc = makeLoop(this.whiteBuffer!, 0.7);
      const dustBp = ctx.createBiquadFilter();
      dustBp.type = 'bandpass';
      dustBp.frequency.value = 5400;
      dustBp.Q.value = 1.1;
      const dustGain = ctx.createGain();
      dustGain.gain.value = 0.16;

      grooveSrc.connect(grooveHp);
      grooveHp.connect(grooveLp);
      grooveLp.connect(grooveGain);
      grooveGain.connect(inputBus);

      dustSrc.connect(dustBp);
      dustBp.connect(dustGain);
      dustGain.connect(inputBus);
      extraNodes.push(grooveHp, grooveLp, grooveGain, dustBp, dustGain);
    } else if (id === 'highway-cabin') {
      // Deep tire/asphalt sub rumble (brown) + subtle cabin airflow resonance (pink)
      const roadSrc = makeLoop(this.brownBuffer!, 0.4);
      const roadLp = ctx.createBiquadFilter();
      roadLp.type = 'lowpass';
      roadLp.frequency.value = 215;
      roadLp.Q.value = 0.9;
      const roadGain = ctx.createGain();
      roadGain.gain.value = 0.95;
      addLfo(0.13, 38, roadLp.frequency);

      const airSrc = makeLoop(this.pinkBuffer!, 2.4);
      const airBp = ctx.createBiquadFilter();
      airBp.type = 'bandpass';
      airBp.frequency.value = 620;
      airBp.Q.value = 0.85;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.28;
      addLfo(0.07, 140, airBp.frequency);

      roadSrc.connect(roadLp);
      roadLp.connect(roadGain);
      roadGain.connect(inputBus);

      airSrc.connect(airBp);
      airBp.connect(airGain);
      airGain.connect(inputBus);
      extraNodes.push(roadLp, roadGain, airBp, airGain);
    } else if (id === 'tape-hiss') {
      // Warm analog booth room tone + soft reel air + gentle stereo drift
      const roomSrc = makeLoop(this.pinkBuffer!, 3.1);
      const roomBp = ctx.createBiquadFilter();
      roomBp.type = 'bandpass';
      roomBp.frequency.value = 380;
      roomBp.Q.value = 0.6;
      const roomGain = ctx.createGain();
      roomGain.gain.value = 0.56;
      addLfo(0.06, 95, roomBp.frequency);

      const airSrc = makeLoop(this.whiteBuffer!, 1.9);
      const airBp = ctx.createBiquadFilter();
      airBp.type = 'bandpass';
      airBp.frequency.value = 4600;
      airBp.Q.value = 0.7;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.28;
      addLfo(0.09, 0.05, airGain.gain);
      addLfo(0.045, 0.22, panner.pan);

      roomSrc.connect(roomBp);
      roomBp.connect(roomGain);
      roomGain.connect(inputBus);

      airSrc.connect(airBp);
      airBp.connect(airGain);
      airGain.connect(inputBus);
      extraNodes.push(roomBp, roomGain, airBp, airGain);
    } else if (id === 'fireplace') {
      // Deep warm hearth roar (brown) + flickering mid flame swell (pink)
      const hearthSrc = makeLoop(this.brownBuffer!, 1.2);
      const hearthLp = ctx.createBiquadFilter();
      hearthLp.type = 'lowpass';
      hearthLp.frequency.value = 260;
      const hearthShelf = ctx.createBiquadFilter();
      hearthShelf.type = 'lowshelf';
      hearthShelf.frequency.value = 140;
      hearthShelf.gain.value = 4.5;
      const hearthGain = ctx.createGain();
      hearthGain.gain.value = 0.88;
      addLfo(0.24, 65, hearthLp.frequency);

      const flameSrc = makeLoop(this.pinkBuffer!, 0.9);
      const flameBp = ctx.createBiquadFilter();
      flameBp.type = 'bandpass';
      flameBp.frequency.value = 820;
      flameBp.Q.value = 0.9;
      const flameGain = ctx.createGain();
      flameGain.gain.value = 0.42;
      addLfo(0.38, 0.14, flameGain.gain);

      hearthSrc.connect(hearthLp);
      hearthLp.connect(hearthShelf);
      hearthShelf.connect(hearthGain);
      hearthGain.connect(inputBus);

      flameSrc.connect(flameBp);
      flameBp.connect(flameGain);
      flameGain.connect(inputBus);
      extraNodes.push(hearthLp, hearthShelf, hearthGain, flameBp, flameGain);
    } else if (id === 'city-hum') {
      // Distant urban skyline bed + warm C2/G2 harmonic undertone with slow breathing drift
      const urbanSrc = makeLoop(this.pinkBuffer!, 2.8);
      const urbanLp = ctx.createBiquadFilter();
      urbanLp.type = 'lowpass';
      urbanLp.frequency.value = 540;
      const urbanGain = ctx.createGain();
      urbanGain.gain.value = 0.78;
      addLfo(0.055, 130, urbanLp.frequency);

      const drone1 = ctx.createOscillator();
      drone1.type = 'sine';
      drone1.frequency.value = 65.41; // C2
      const drone2 = ctx.createOscillator();
      drone2.type = 'triangle';
      drone2.frequency.value = 98.0; // G2 subtle fifth
      const droneLp = ctx.createBiquadFilter();
      droneLp.type = 'lowpass';
      droneLp.frequency.value = 180;
      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.13;
      addLfo(0.04, 0.035, droneGain.gain);

      urbanSrc.connect(urbanLp);
      urbanLp.connect(urbanGain);
      urbanGain.connect(inputBus);

      drone1.connect(droneLp);
      drone2.connect(droneLp);
      droneLp.connect(droneGain);
      droneGain.connect(inputBus);
      drone1.start();
      drone2.start();
      sources.push(drone1, drone2);
      extraNodes.push(urbanLp, urbanGain, droneLp, droneGain);
    } else if (id === 'distant-thunder') {
      // Subtle barometric dark storm air bed (brown lowpass) — dramatic rolling rumbles triggered by scheduler!
      const stormSrc = makeLoop(this.brownBuffer!, 2.6);
      const stormLp = ctx.createBiquadFilter();
      stormLp.type = 'lowpass';
      stormLp.frequency.value = 125;
      const stormGain = ctx.createGain();
      stormGain.gain.value = 0.56;
      addLfo(0.06, 28, stormLp.frequency);

      stormSrc.connect(stormLp);
      stormLp.connect(stormGain);
      stormGain.connect(inputBus);
      extraNodes.push(stormLp, stormGain);
    } else if (id === 'night-waves') {
      // Rhythmic 8.5s shoreline swell (brown low body + pink foam wash)
      const swellSrc = makeLoop(this.brownBuffer!, 0.8);
      const swellLp = ctx.createBiquadFilter();
      swellLp.type = 'lowpass';
      swellLp.frequency.value = 340;
      const swellGain = ctx.createGain();
      swellGain.gain.value = 0.72;
      addLfo(0.115, 190, swellLp.frequency);
      addLfo(0.115, 0.28, swellGain.gain);

      const foamSrc = makeLoop(this.pinkBuffer!, 3.6);
      const foamBp = ctx.createBiquadFilter();
      foamBp.type = 'bandpass';
      foamBp.frequency.value = 1450;
      foamBp.Q.value = 0.65;
      const foamGain = ctx.createGain();
      foamGain.gain.value = 0.44;
      addLfo(0.115, 680, foamBp.frequency);
      addLfo(0.115, 0.22, foamGain.gain);
      addLfo(0.055, 0.32, panner.pan);

      swellSrc.connect(swellLp);
      swellLp.connect(swellGain);
      swellGain.connect(inputBus);

      foamSrc.connect(foamBp);
      foamBp.connect(foamGain);
      foamGain.connect(inputBus);
      extraNodes.push(swellLp, swellGain, foamBp, foamGain);
    } else if (id === 'wind-trees') {
      // Howling stereo bandpass gusts + soft leaf rustle texture
      const windSrc = makeLoop(this.pinkBuffer!, 1.1);
      const windBp = ctx.createBiquadFilter();
      windBp.type = 'bandpass';
      windBp.frequency.value = 480;
      windBp.Q.value = 1.6;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.68;
      addLfo(0.075, 240, windBp.frequency);
      addLfo(0.095, 0.22, windGain.gain);
      addLfo(0.06, 0.42, panner.pan);

      const leafSrc = makeLoop(this.whiteBuffer!, 2.2);
      const leafBp = ctx.createBiquadFilter();
      leafBp.type = 'bandpass';
      leafBp.frequency.value = 3200;
      leafBp.Q.value = 0.95;
      const leafGain = ctx.createGain();
      leafGain.gain.value = 0.22;
      addLfo(0.12, 0.09, leafGain.gain);

      windSrc.connect(windBp);
      windBp.connect(windGain);
      windGain.connect(inputBus);

      leafSrc.connect(leafBp);
      leafBp.connect(leafGain);
      leafGain.connect(inputBus);
      extraNodes.push(windBp, windGain, leafBp, leafGain);
    } else {
      // cassette-flutter: warm lo-fi deck motor whir + pitch-drifting harmonic tape air
      const tapeSrc = makeLoop(this.pinkBuffer!, 0.5);
      const tapeBp = ctx.createBiquadFilter();
      tapeBp.type = 'bandpass';
      tapeBp.frequency.value = 1850;
      tapeBp.Q.value = 0.75;
      const tapeGain = ctx.createGain();
      tapeGain.gain.value = 0.5;
      addLfo(0.28, 320, tapeBp.frequency);

      const motor = ctx.createOscillator();
      motor.type = 'sine';
      motor.frequency.value = 110;
      const motorGain = ctx.createGain();
      motorGain.gain.value = 0.075;
      // Subtle wow/flutter pitch modulation
      addLfo(1.75, 1.4, motor.frequency);
      addLfo(0.42, 0.02, motorGain.gain);

      tapeSrc.connect(tapeBp);
      tapeBp.connect(tapeGain);
      tapeGain.connect(inputBus);

      motor.connect(motorGain);
      motorGain.connect(inputBus);
      motor.start();
      sources.push(motor);
      extraNodes.push(tapeBp, tapeGain, motorGain);
    }

    return {
      inputBus,
      panner,
      gain,
      sources,
      extraNodes,
      lfoDepthGains,
      defaultPan: meta.defaultPan,
      calibrationGain: meta.calibrationGain,
    };
  }

  // -------------------------------------------------------------------------
  // Organic Procedural Stereo Micro-Event Generators (Scaled by Activity)
  // -------------------------------------------------------------------------

  private registerEventGenerators(): void {
    // 1. Midnight Rain: stereo windshield raindrops / soft metallic roof plinks
    this.scheduler.register({
      id: 'midnight-rain',
      baseMinMs: 260,
      baseMaxMs: 920,
      onFire: () => this.fireRaindropCluster(),
    });
    // 2. Vinyl Crackle: non-periodic organic warm pops & micro-ticks
    this.scheduler.register({
      id: 'vinyl-crackle',
      baseMinMs: 180,
      baseMaxMs: 740,
      onFire: () => this.fireVinylPopCluster(),
    });
    // 3. Highway Cabin: Doppler stereo-panned passing car whooshes (L->R or R->L)
    this.scheduler.register({
      id: 'highway-cabin',
      baseMinMs: 2800,
      baseMaxMs: 7400,
      onFire: () => this.firePassingCarWhoosh(),
    });
    // 4. Studio Booth Air: subtle stereo room tone breath swell
    this.scheduler.register({
      id: 'tape-hiss',
      baseMinMs: 3600,
      baseMaxMs: 8500,
      onFire: () => this.fireSoftAirSwell('tape-hiss', 1800, 3200, 0.12),
    });
    // 5. Fireplace: multi-band crackling embers & woody snaps
    this.scheduler.register({
      id: 'fireplace',
      baseMinMs: 240,
      baseMaxMs: 1050,
      onFire: () => this.fireFireplaceEmberSnap(),
    });
    // 6. City Night Drift: subtle distant urban shimmer / far subway rumble
    this.scheduler.register({
      id: 'city-hum',
      baseMinMs: 4200,
      baseMaxMs: 9800,
      onFire: () => this.fireCityDriftEvent(),
    });
    // 7. Distant Thunder: deep rolling multi-peak thunder rumbles
    this.scheduler.register({
      id: 'distant-thunder',
      baseMinMs: 4800,
      baseMaxMs: 12500,
      onFire: () => this.fireThunderRoll(false),
    });
    // 8. Night Waves: shoreline foam crest splash
    this.scheduler.register({
      id: 'night-waves',
      baseMinMs: 3800,
      baseMaxMs: 8200,
      onFire: () => this.fireWaveCrest(),
    });
    // 9. Wind & Trees: drifting stereo wind gust sweep
    this.scheduler.register({
      id: 'wind-trees',
      baseMinMs: 2600,
      baseMaxMs: 6800,
      onFire: () => this.fireWindGust(),
    });
    // 10. Analog Cassette: gentle tape head flutter / harmonic bloom
    this.scheduler.register({
      id: 'cassette-flutter',
      baseMinMs: 2200,
      baseMaxMs: 6200,
      onFire: () => this.fireSoftAirSwell('cassette-flutter', 900, 2400, 0.16),
    });
  }

  private fireRaindropCluster(): void {
    const ctx = this.ctx;
    const ch = this.channels.get('midnight-rain');
    if (!ctx || !ch || !this.whiteBuffer) return;

    const count = 1 + (Math.random() < 0.45 ? 1 : 0) + (Math.random() < this.activity * 0.35 ? 1 : 0);
    const now = ctx.currentTime;
    for (let i = 0; i < count; i++) {
      const start = now + i * (0.045 + Math.random() * 0.09);
      const dur = 0.032 + Math.random() * 0.055;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600 + Math.random() * 3400, start);
      bp.Q.value = 3.2 + Math.random() * 3.0;
      const env = ctx.createGain();
      const peak = 0.18 + Math.random() * 0.24;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(peak, start + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      const pan = ctx.createStereoPanner();
      pan.pan.value = (Math.random() * 2 - 1) * (0.35 + this.space * 0.6);

      src.connect(bp);
      bp.connect(env);
      env.connect(pan);
      pan.connect(ch.inputBus);
      src.start(start, Math.random() * 3.0, dur + 0.02);
    }
    this.scheduler.markPulse('midnight-rain', 0.65);
  }

  private fireVinylPopCluster(): void {
    const ctx = this.ctx;
    const ch = this.channels.get('vinyl-crackle');
    if (!ctx || !ch || !this.whiteBuffer) return;

    const pops = 1 + (Math.random() < 0.35 + this.activity * 0.25 ? 1 : 0);
    const now = ctx.currentTime;
    let strongest = 0.45;
    for (let i = 0; i < pops; i++) {
      const start = now + i * (0.025 + Math.random() * 0.08);
      const isWarmPop = Math.random() < 0.38;
      const dur = isWarmPop ? 0.014 + Math.random() * 0.018 : 0.005 + Math.random() * 0.008;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isWarmPop ? 1100 + Math.random() * 1600 : 2800 + Math.random() * 3400;
      bp.Q.value = isWarmPop ? 1.8 : 2.8;
      const env = ctx.createGain();
      const peak = isWarmPop ? 0.42 + Math.random() * 0.35 : 0.16 + Math.random() * 0.2;
      if (isWarmPop) strongest = 0.9;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(peak, start + 0.0018);
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      const pan = ctx.createStereoPanner();
      pan.pan.value = (Math.random() * 2 - 1) * (0.3 + this.space * 0.6);

      src.connect(bp);
      bp.connect(env);
      env.connect(pan);
      pan.connect(ch.inputBus);
      src.start(start, Math.random() * 3.0, dur + 0.015);
    }
    this.scheduler.markPulse('vinyl-crackle', strongest);
  }

  private firePassingCarWhoosh(): void {
    const ctx = this.ctx;
    const ch = this.channels.get('highway-cabin');
    if (!ctx || !ch || !this.pinkBuffer) return;

    const now = ctx.currentTime;
    const dur = 1.65 + Math.random() * 1.3;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const spread = 0.45 + this.space * 0.5;

    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    // Doppler frequency rise -> fall as the passing car crosses center
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1150 + Math.random() * 350, now + dur * 0.46);
    bp.frequency.exponentialRampToValueAtTime(240, now + dur);
    bp.Q.value = 1.35;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.55 + Math.random() * 0.25, now + dur * 0.44);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(-dir * spread, now);
    pan.pan.linearRampToValueAtTime(dir * spread, now + dur);

    src.connect(bp);
    bp.connect(env);
    env.connect(pan);
    pan.connect(ch.inputBus);
    src.start(now, Math.random() * 2.5, dur + 0.05);
    this.scheduler.markPulse('highway-cabin', 0.92);
  }

  private fireFireplaceEmberSnap(): void {
    const ctx = this.ctx;
    const ch = this.channels.get('fireplace');
    if (!ctx || !ch || !this.whiteBuffer) return;

    const now = ctx.currentTime;
    const burstCount = 1 + (Math.random() < 0.45 ? 1 : 0) + (Math.random() < this.activity * 0.35 ? 1 : 0);
    let strongest = 0.55;
    for (let i = 0; i < burstCount; i++) {
      const start = now + i * (0.02 + Math.random() * 0.075);
      const isWoodSnap = Math.random() < 0.34;
      const dur = isWoodSnap ? 0.028 + Math.random() * 0.025 : 0.009 + Math.random() * 0.014;

      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isWoodSnap ? 950 + Math.random() * 900 : 2400 + Math.random() * 3200;
      bp.Q.value = isWoodSnap ? 2.4 : 3.2;

      const env = ctx.createGain();
      const peak = isWoodSnap ? 0.55 + Math.random() * 0.35 : 0.24 + Math.random() * 0.22;
      if (isWoodSnap) strongest = 0.95;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(peak, start + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      const pan = ctx.createStereoPanner();
      pan.pan.value = (Math.random() * 2 - 1) * (0.28 + this.space * 0.52);

      src.connect(bp);
      bp.connect(env);
      env.connect(pan);
      pan.connect(ch.inputBus);
      src.start(start, Math.random() * 3.0, dur + 0.02);
    }
    this.scheduler.markPulse('fireplace', strongest);
  }

  private fireCityDriftEvent(): void {
    const ctx = this.ctx;
    const ch = this.channels.get('city-hum');
    if (!ctx || !ch || !this.brownBuffer) return;

    const now = ctx.currentTime;
    const isShimmer = Math.random() < 0.38;
    if (isShimmer) {
      // Ultra-subtle distant nocturnal harmonic shimmer (like far-away city siren/train horn)
      const dur = 2.6 + Math.random() * 1.8;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const baseHz = 392 + Math.random() * 140;
      osc.frequency.setValueAtTime(baseHz, now);
      osc.frequency.linearRampToValueAtTime(baseHz * 0.94, now + dur);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 680;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.045, now + dur * 0.45);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      const pan = ctx.createStereoPanner();
      pan.pan.value = (Math.random() * 2 - 1) * (0.4 + this.space * 0.5);
      osc.connect(lp);
      lp.connect(env);
      env.connect(pan);
      pan.connect(ch.inputBus);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    } else {
      // Distant subterranean subway / traffic low roll
      const dur = 3.2 + Math.random() * 2.2;
      const src = ctx.createBufferSource();
      src.buffer = this.brownBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 135;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.45, now + dur * 0.4);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(-0.4, now);
      pan.pan.linearRampToValueAtTime(0.4, now + dur);
      src.connect(lp);
      lp.connect(env);
      env.connect(pan);
      pan.connect(ch.inputBus);
      src.start(now, Math.random() * 2.0, dur + 0.05);
    }
    this.scheduler.markPulse('city-hum', 0.72);
  }

  private fireThunderRoll(manualCrack: boolean): void {
    const ctx = this.ctx;
    const ch = this.channels.get('distant-thunder');
    if (!ctx || !ch || !this.brownBuffer || !this.pinkBuffer) return;

    const now = ctx.currentTime;
    const totalDur = manualCrack ? 4.4 : 3.8 + Math.random() * 3.4;
    const startPan = (Math.random() * 2 - 1) * (0.35 + this.space * 0.55);
    const endPan = -startPan * 0.65;

    // 1. Initial distant crackle transient (stronger on manual Crack audition)
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = this.pinkBuffer;
    const crackBp = ctx.createBiquadFilter();
    crackBp.type = 'bandpass';
    crackBp.frequency.setValueAtTime(manualCrack ? 520 : 340, now);
    crackBp.frequency.exponentialRampToValueAtTime(110, now + 0.85);
    crackBp.Q.value = 0.9;
    const crackEnv = ctx.createGain();
    crackEnv.gain.setValueAtTime(0.0001, now);
    crackEnv.gain.linearRampToValueAtTime(manualCrack ? 0.85 : 0.48 + Math.random() * 0.28, now + 0.06);
    crackEnv.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

    // 2. Multi-peak rolling deep sub rumble
    const rollSrc = ctx.createBufferSource();
    rollSrc.buffer = this.brownBuffer;
    const rollLp = ctx.createBiquadFilter();
    rollLp.type = 'lowpass';
    rollLp.frequency.setValueAtTime(165, now);
    rollLp.frequency.exponentialRampToValueAtTime(75, now + totalDur);

    const rollEnv = ctx.createGain();
    const peak1 = manualCrack ? 1.15 : 0.85 + Math.random() * 0.35;
    rollEnv.gain.setValueAtTime(0.0001, now);
    rollEnv.gain.exponentialRampToValueAtTime(peak1, now + 0.18);
    rollEnv.gain.linearRampToValueAtTime(peak1 * 0.45, now + totalDur * 0.32);
    rollEnv.gain.linearRampToValueAtTime(peak1 * 0.78, now + totalDur * 0.52);
    rollEnv.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(startPan, now);
    pan.pan.linearRampToValueAtTime(endPan, now + totalDur);

    crackSrc.connect(crackBp);
    crackBp.connect(crackEnv);
    crackEnv.connect(pan);

    rollSrc.connect(rollLp);
    rollLp.connect(rollEnv);
    rollEnv.connect(pan);

    pan.connect(ch.inputBus);
    crackSrc.start(now, Math.random() * 2.0, 1.25);
    rollSrc.start(now, Math.random() * 1.5, totalDur + 0.1);
    this.scheduler.markPulse('distant-thunder', 1.0);
  }

  private fireWaveCrest(): void {
    const ctx = this.ctx;
    const ch = this.channels.get('night-waves');
    if (!ctx || !ch || !this.pinkBuffer) return;

    const now = ctx.currentTime;
    const dur = 2.6 + Math.random() * 1.8;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(600, now);
    bp.frequency.exponentialRampToValueAtTime(2100, now + dur * 0.38);
    bp.frequency.exponentialRampToValueAtTime(420, now + dur);
    bp.Q.value = 0.85;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.42, now + dur * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const pan = ctx.createStereoPanner();
    const s = (Math.random() * 2 - 1) * (0.4 + this.space * 0.45);
    pan.pan.setValueAtTime(s, now);
    pan.pan.linearRampToValueAtTime(-s * 0.5, now + dur);

    src.connect(bp);
    bp.connect(env);
    env.connect(pan);
    pan.connect(ch.inputBus);
    src.start(now, Math.random() * 2.0, dur + 0.05);
    this.scheduler.markPulse('night-waves', 0.8);
  }

  private fireWindGust(): void {
    const ctx = this.ctx;
    const ch = this.channels.get('wind-trees');
    if (!ctx || !ch || !this.pinkBuffer) return;

    const now = ctx.currentTime;
    const dur = 2.2 + Math.random() * 2.1;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const spread = 0.45 + this.space * 0.5;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(360, now);
    bp.frequency.exponentialRampToValueAtTime(980 + Math.random() * 420, now + dur * 0.48);
    bp.frequency.exponentialRampToValueAtTime(290, now + dur);
    bp.Q.value = 2.2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.46, now + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(-dir * spread, now);
    pan.pan.linearRampToValueAtTime(dir * spread, now + dur);

    src.connect(bp);
    bp.connect(env);
    env.connect(pan);
    pan.connect(ch.inputBus);
    src.start(now, Math.random() * 2.0, dur + 0.05);
    this.scheduler.markPulse('wind-trees', 0.85);
  }

  private fireSoftAirSwell(id: AmbientChannelId, loHz: number, hiHz: number, peakGain: number): void {
    const ctx = this.ctx;
    const ch = this.channels.get(id);
    if (!ctx || !ch || !this.pinkBuffer) return;

    const now = ctx.currentTime;
    const dur = 1.8 + Math.random() * 1.4;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(loHz, now);
    bp.frequency.exponentialRampToValueAtTime(hiHz, now + dur * 0.5);
    bp.frequency.exponentialRampToValueAtTime(loHz, now + dur);
    bp.Q.value = 1.2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peakGain, now + dur * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const pan = ctx.createStereoPanner();
    pan.pan.value = (Math.random() * 2 - 1) * (0.25 + this.space * 0.45);

    src.connect(bp);
    bp.connect(env);
    env.connect(pan);
    pan.connect(ch.inputBus);
    src.start(now, Math.random() * 2.0, dur + 0.05);
    this.scheduler.markPulse(id, 0.55);
  }

  private getEffectiveChannelGain(id: AmbientChannelId): number {
    if (this.channelMuted[id]) return 0;
    if (this.hasAnySolo() && !this.channelSolo[id]) return 0;
    const meta = AMBIENT_CHANNEL_META.find((m) => m.id === id);
    return computeAmbientChannelGain(this.channelVolumes[id] ?? 0, meta?.calibrationGain ?? 1.45);
  }

  public start(): void {
    if (this.stopFinalizeTimer !== null) {
      clearTimeout(this.stopFinalizeTimer);
      this.stopFinalizeTimer = null;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const alreadyRunning = this.running;
    this.running = true;

    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      if (!this.channels.has(id)) {
        this.channels.set(id, this.buildChannel(ctx, id));
      }
    }
    this.applyAllGains();
    this.applySpaceToNodes();
    this.applyActivityToLfos();
    this.applyMixPocketToNode();

    if (this.fadeGain) {
      const now = ctx.currentTime;
      try {
        this.fadeGain.gain.cancelScheduledValues(now);
        if (!alreadyRunning) {
          this.fadeGain.gain.setValueAtTime(0.0001, now);
        }
        // Smooth ~250 ms click-free fade-in
        this.fadeGain.gain.setTargetAtTime(this.fadeMultiplier, now, 0.08);
      } catch {
        this.fadeGain.gain.value = this.fadeMultiplier;
      }
    }

    this.scheduler.setActivity(this.activity);
    this.scheduler.start();
  }

  public stop(immediate = false): void {
    if (this.stopFinalizeTimer !== null) {
      clearTimeout(this.stopFinalizeTimer);
      this.stopFinalizeTimer = null;
    }
    this.scheduler.stop();
    if (!this.running && this.channels.size === 0) return;
    this.running = false;

    const teardownChannels = () => {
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
          ch.inputBus.disconnect();
          ch.panner.disconnect();
          ch.gain.disconnect();
        } catch {
          // ignore
        }
      }
      this.channels.clear();
      if (this.ctx && this.ctx.state === 'running' && !this.running) {
        void this.ctx.suspend().catch(() => {});
      }
    };

    if (immediate || !this.ctx || !this.fadeGain) {
      teardownChannels();
      return;
    }

    // Smooth ~300 ms click-free fade-out before disconnecting nodes
    const now = this.ctx.currentTime;
    try {
      this.fadeGain.gain.cancelScheduledValues(now);
      this.fadeGain.gain.setTargetAtTime(0.0001, now, 0.085);
    } catch {
      // ignore
    }

    this.stopFinalizeTimer = setTimeout(() => {
      this.stopFinalizeTimer = null;
      if (!this.running) {
        teardownChannels();
      }
    }, 310);
  }

  public async dispose(): Promise<void> {
    this.stop(true);
    this.scheduler.dispose();
    const ctx = this.ctx;
    this.ctx = null;
    this.mixBus = null;
    this.mixPocketEq = null;
    this.dryBusGain = null;
    this.reverbSendGain = null;
    this.reverbConvolver = null;
    this.masterGain = null;
    this.fadeGain = null;
    this.busLimiter = null;
    this.busCeiling = null;
    this.busAnalyser = null;
    this.pinkBuffer = null;
    this.brownBuffer = null;
    this.whiteBuffer = null;
    this.cachedBufferRate = 0;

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

  public getPendingTimerCount(): number {
    return this.scheduler.getPendingTimerCount() + (this.stopFinalizeTimer !== null ? 1 : 0);
  }

  public triggerThunderCrack(): void {
    if (!this.running) return;
    const ch = this.channels.get('distant-thunder');
    if (!ch || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.fireThunderRoll(true);
  }

  public getMasterRmsLevel(): number {
    if (!this.running || !this.busAnalyser) return 0;
    try {
      this.busAnalyser.getFloatTimeDomainData(this.rmsBuf);
      let sumSq = 0;
      for (let i = 0; i < this.rmsBuf.length; i++) {
        const s = this.rmsBuf[i] ?? 0;
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, this.rmsBuf.length));
      // Perceptual meter scaling so -30..-6 dBFS maps smoothly into 0..1 UI bar
      if (rms <= 0.001) return 0;
      const db = 20 * Math.log10(rms);
      return Math.max(0, Math.min(1, (db + 42) / 36));
    } catch {
      return 0;
    }
  }

  public getChannelPulses(): Record<AmbientChannelId, number> {
    if (!this.running) return createZeroAmbientVolumes();
    return this.scheduler.getChannelPulses();
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0.6;
    this.applyMasterGain();
  }

  public setLoudnessBoost(enabled: boolean): void {
    this.loudnessBoost = Boolean(enabled);
    this.applyMasterGain();
  }

  private applyMasterGain(): void {
    if (this.ctx && this.masterGain) {
      const target = computeAmbientMasterGain(this.masterVolume, this.loudnessBoost);
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    }
  }

  public setActivity(activity: number): void {
    this.activity = Number.isFinite(activity) ? Math.max(0, Math.min(1, activity)) : 0.65;
    this.scheduler.setActivity(this.activity);
    this.applyActivityToLfos();
  }

  private applyActivityToLfos(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const scale = this.computeActivityModScale();
    for (const ch of this.channels.values()) {
      for (const item of ch.lfoDepthGains) {
        item.node.gain.setTargetAtTime(item.baseDepth * scale, now, 0.05);
      }
    }
  }

  public setSpace(space: number): void {
    this.space = Number.isFinite(space) ? Math.max(0, Math.min(1, space)) : 0.65;
    this.applySpaceToNodes();
  }

  private applySpaceToNodes(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.reverbSendGain) {
      this.reverbSendGain.gain.setTargetAtTime(this.computeSpaceWetSend(), now, 0.04);
    }
    const widthScale = 0.25 + this.space * 0.95;
    for (const ch of this.channels.values()) {
      const pan = Math.max(-0.95, Math.min(0.95, ch.defaultPan * widthScale));
      ch.panner.pan.setTargetAtTime(pan, now, 0.04);
    }
  }

  public setMixPocket(enabled: boolean): void {
    this.mixPocket = Boolean(enabled);
    this.applyMixPocketToNode();
  }

  private applyMixPocketToNode(): void {
    if (!this.ctx || !this.mixPocketEq) return;
    this.mixPocketEq.gain.setTargetAtTime(this.mixPocket ? -4.5 : 0, this.ctx.currentTime, 0.04);
  }

  public setFadeMultiplier(mult: number): void {
    this.fadeMultiplier = Number.isFinite(mult) ? Math.max(0, Math.min(1, mult)) : 1;
    if (this.ctx && this.fadeGain && this.running) {
      this.fadeGain.gain.setTargetAtTime(this.fadeMultiplier, this.ctx.currentTime, 0.045);
    }
  }

  public setChannelVolume(id: AmbientChannelId, volume: number): void {
    this.channelVolumes[id] = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0;
    this.applyChannelGain(id);
  }

  public setChannelMuted(id: AmbientChannelId, muted: boolean): void {
    this.channelMuted[id] = Boolean(muted);
    this.applyChannelGain(id);
  }

  public setChannelSolo(id: AmbientChannelId, solo: boolean): void {
    this.channelSolo[id] = Boolean(solo);
    this.applyAllGains();
  }

  public applyVolumes(
    volumes: Partial<Record<AmbientChannelId, number>>,
    muted?: Partial<Record<AmbientChannelId, boolean>>,
    solo?: Partial<Record<AmbientChannelId, boolean>>
  ): void {
    for (const id of ALL_AMBIENT_CHANNEL_IDS) {
      if (typeof volumes[id] === 'number' && Number.isFinite(volumes[id])) {
        this.channelVolumes[id] = Math.max(0, Math.min(1, volumes[id]!));
      }
      if (muted && typeof muted[id] === 'boolean') {
        this.channelMuted[id] = Boolean(muted[id]);
      }
      if (solo && typeof solo[id] === 'boolean') {
        this.channelSolo[id] = Boolean(solo[id]);
      }
    }
    this.applyAllGains();
  }

  private applyChannelGain(id: AmbientChannelId): void {
    if (!this.ctx) return;
    const node = this.channels.get(id);
    if (!node) return;
    node.gain.gain.setTargetAtTime(this.getEffectiveChannelGain(id), this.ctx.currentTime, 0.035);
  }

  private applyAllGains(): void {
    for (const id of this.channels.keys()) {
      this.applyChannelGain(id);
    }
  }
}

export const ambientSoundscapeEngine = new AmbientSoundscapeEngine();
