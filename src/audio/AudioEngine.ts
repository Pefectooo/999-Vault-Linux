import type {
  EqualizerConfig,
  SlowedReverbConfig,
  StudioFxConfig,
  TransitionStyle,
  VocalCleanerConfig,
} from '../types';
import { getSyntheticImpulseResponse, clearImpulseCache } from './ReverbSynthesizer';
import { SilenceTrimStateMachine } from './silenceTrimmer';
import { registerCleanupHook } from '../utils/memoryManager';
import {
  computeDynamicDeEsserGainDb,
  createDownwardExpanderState,
  getVocalCleanerParams,
  shouldEngageVocalCleaner,
  stepDownwardExpander,
  type DownwardExpanderState,
  type VocalCleanerDspParams,
} from './vocalCleanerDsp';
import {
  CLICK_FREE_RAMP_SEC,
  DSP_PARAM_TC_SEC,
  computeEffectivePreampLinear,
  computeLoudnessGainLinear,
  createSoftCeilingCurve,
  isEqFlatOrBypassed,
  normalizeSinkId,
  sanitizeLoudnessGainDb,
  shouldApplySinkSwitch,
} from './audioPipelineUtils';
export { getVocalCleanerParams, type VocalCleanerDspParams };

function createEqualPowerCurves(steps = 128): {
  fadeIn: Float32Array<ArrayBuffer>;
  fadeOut: Float32Array<ArrayBuffer>;
} {
  const fadeIn = new Float32Array(new ArrayBuffer(steps * 4));
  const fadeOut = new Float32Array(new ArrayBuffer(steps * 4));
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    fadeIn[i] = Math.max(0.0001, Math.sin(t * Math.PI * 0.5));
    fadeOut[i] = Math.max(0.0001, Math.cos(t * Math.PI * 0.5));
  }
  return { fadeIn, fadeOut };
}

function createTapeSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const drive = 1 + Math.max(0, Math.min(1, amount)) * 5.0;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}

export type ClockEventKind = 'play' | 'pause' | 'seeked' | 'ratechange' | 'load';
export type ClockEventListener = (kind: ClockEventKind, timeSec: number, playbackRate: number) => void;

// =========================================================================
//  AUDIO ENGINE — ABANDON ALL HOPE, YE WHO CALL `ctx.resume()` HERE
// =========================================================================
//  Web Audio API was designed by committees who clearly never had to play
//  an 18-minute lossless WAV leak on Linux without PipeWire, Chromium,
//  and the playback clock getting into a three-way knife fight.
//
//  Life cycle of an AudioContext in the wild (5 stages of grief):
//    1. `suspended`   — born asleep because Chromium thinks a desktop music
//                       player is a scammy casino pop-up ad.
//    2. `running`     — glorious sound for 4 minutes until a Bluetooth
//                       headset disconnects and ruins everyone's evening.
//    3. `interrupted` — rare OS audio-session ambush; treated like suspended.
//    4. `closed`      — dead forever. Do not attempt CPR, build a new one.
//    5. `phantom`     — state says `running`, ears hear sweet fuck-all.
//
//  INCIDENT LOG:
//    2026-03-02: Pressed Play on first boot. Zero sound, zero errors.
//                Chromium happily ate every sample while `ctx.state` sat on
//                `suspended`. Fixed by resuming on gesture AND on play.
//    2026-04-19: AudioContext paused silently after suspend/resume cycle.
//                Wired `statechange` recovery timer below.
//
//  Dev A: Why is audio completely silent after pressing Play the first time?
//  Dev B: Because Chromium treats a desktop music player the same as a
//         scammy pop-up ad and suspends AudioContext out of pure spite.
//  Dev A: Should we resume it on user gesture?
//  Dev B: Resume it on gesture, resume it on play, and pray to God the
//         browser doesn't invent a fourth autoplay policy next Tuesday.
// =========================================================================
export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

// =========================================================================
//  DSP / EQ CHAIN — WHERE AUDIO ENGINEERING MEETS POOR DECISIONS
// =========================================================================
//  WARNING: Someone WILL eventually drag every single bass slider to +12dB
//  simultaneously, crank preamp to max, and blame us when their headphones
//  start vibrating like a broken washing machine.
//
//  Quick physics reminder for whoever gets tempted to remove headroom:
//    +6 dB  = ~2x voltage amplitude
//    +12 dB = ~4x voltage amplitude (hello, instant square-wave clipping)
//    -5 dB  = our safety blanket so modern brickwalled masters survive.
//
//  Keep the headroom/limiter intact unless you enjoy explaining digital
//  clipping to people who think red meters mean "extra loud mode".
// =========================================================================
export const EQ_PRESETS: Array<{ id: string; name: string; bands: number[]; bassBoost?: number; preamp?: number }> = [
  { id: 'flat', name: 'Flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], bassBoost: 0, preamp: 0 },
  { id: 'bass-boost', name: 'Bass Boost', bands: [6, 5.5, 4, 2, 0, 0, 0.5, 1, 1.5, 2], bassBoost: 4, preamp: -1.5 },
  { id: '808-sub', name: '808 & Sub', bands: [7.5, 7, 4.5, 1.5, -0.5, 0, 0.5, 1.5, 2, 1.5], bassBoost: 5, preamp: -2.5 },
  { id: 'vocal-clarity', name: 'Vocal Clarity', bands: [-2, -1, 0, 1.5, 2.5, 3.5, 3, 2, 1, 0.5], bassBoost: 0, preamp: -1 },
  { id: 'studio-ref', name: 'Studio Reference', bands: [0.5, 0.5, 0, 0, 0, 0.5, 1, 1, 0.5, 0.5], bassBoost: 0, preamp: 0 },
  { id: 'late-night', name: 'Late Night', bands: [3, 2.5, 1.5, 0.5, -1, -1, 0, 1, 2, 1.5], bassBoost: 2, preamp: -0.5 },
];

export const TRANSITION_STYLES: Array<{ id: TransitionStyle; name: string; description: string }> = [
  { id: 'crossfade', name: 'Smooth Crossfade', description: 'Overlapping equal-power blend between tracks.' },
  { id: 'vinyl-brake', name: 'Vinyl Brake Stop', description: 'Turntable spin-down pitch drop into next track.' },
  { id: 'echo-out', name: 'Concert Echo Out', description: 'Lush hall reverb wash tail blending into the intro.' },
  { id: 'dj-filter', name: 'DJ Filter Sweep', description: 'Low-pass sweep out and resonant sweep back in.' },
  { id: 'dip-fade', name: 'Clean Dip Fade', description: 'Smooth dip to silence before fading the next song in.' },
  { id: 'gapless', name: 'Gapless Direct', description: 'Instant sample-tight handoff with zero overlap.' },
];

export interface AudioBands {
  bass: number;
  mid: number;
  high: number;
  energy: number;
}

type AudioEventCallbacks = {
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
  onTransitionStart?: () => void;
  onError?: (message: string) => void;
};

interface DeckSlot {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  filter: BiquadFilterNode | null;
  gain: GainNode | null;
  loadedUrl: string | null;
}

/**
 * Glitch-free dual-deck Web Audio API DSP chain with dynamic true-bypass:
 * MediaElementAudioSourceNode -> Deck Filter -> Deck Gain -> LoudnessNorm (ReplayGain)
 *   -> Preamp (always active, even when EQ bypassed)
 *   -> [Dynamic True-Bypass: 10-Band EQ -> Bass Shelf]
 *   -> [Dynamic True-Bypass: Vinyl/Cassette Lo-Fi Rack + On-Demand Crackle]
 *   -> Unity-Gain Soft-Knee Peak Ceiling (WaveShaperNode, zero auto makeup gain)
 *   -> [Dynamic True-Bypass Parallel ConvolverNode (Reverb)]
 *   -> StereoPannerNode (+ On-Demand 8D Spatial Orbit LFO)
 *   -> Transport Click-Free Envelope Gain -> Master Gain -> AnalyserNode -> Destination
 */
class AudioEngineImpl {
  private ctx: AudioContext | null = null;
  private deckA: DeckSlot;
  private deckB: DeckSlot;
  private activeDeck: 'A' | 'B' = 'A';
  private loudnessNormGain: GainNode | null = null;
  private trackLoudnessGainDb = 0;
  private preampNode: GainNode | null = null;
  private eqBypassGain: GainNode | null = null;
  private eqWetGain: GainNode | null = null;
  private postEqBus: GainNode | null = null;
  private eqChainConnected = false;
  private eqDisconnectTimer: number | null = null;
  private eqNodes: BiquadFilterNode[] = [];
  private bassBoostNode: BiquadFilterNode | null = null;
  // Synchronized AI Stems dual-track playback (Vocals + Instrumental -> LoudnessNorm -> Preamp)
  private stemVocalsAudio: HTMLAudioElement;
  private stemInstAudio: HTMLAudioElement;
  private stemVocalsSource: MediaElementAudioSourceNode | null = null;
  private stemInstSource: MediaElementAudioSourceNode | null = null;
  // Live Vocal Polish DSP chain (strictly on isolated Vocal bus with true-bypass split)
  private vocalCleanerBypassGain: GainNode | null = null;
  private vocalCleanerWetGain: GainNode | null = null;
  private vocalHpfNode: BiquadFilterNode | null = null;
  private vocalHpfNode2: BiquadFilterNode | null = null;
  private vocalBleedNotchNode: BiquadFilterNode | null = null;
  private vocalPresenceNode: BiquadFilterNode | null = null;
  private vocalAirShelfNode: BiquadFilterNode | null = null;
  private vocalDeEsserNode: BiquadFilterNode | null = null;
  private vocalDeEsserBandpassNode: BiquadFilterNode | null = null;
  private vocalDeEsserAnalyser: AnalyserNode | null = null;
  private vocalDeEsserBuf: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(256 * 4));
  private vocalDeEsserReductionDb = 0;
  private vocalGateAnalyser: AnalyserNode | null = null;
  private vocalGateBuf: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(256 * 4));
  private vocalGateGainNode: GainNode | null = null;
  private vocalExpanderState: DownwardExpanderState = createDownwardExpanderState(0);
  private vocalLevelerNode: DynamicsCompressorNode | null = null;
  private vocalMakeupGainNode: GainNode | null = null;
  private vocalLimiterNode: DynamicsCompressorNode | null = null;
  private vocalWorkletNode: AudioWorkletNode | null = null;
  private vocalWorkletReady = false;
  private vocalWorkletLoading = false;
  private vocalWorkletFailed = false;
  private vocalGateTimer: number | null = null;
  private vocalCleanerAbBypass = false;
  private vocalCleaner: VocalCleanerConfig = {
    enabled: false,
    level: 'studio',
    useAiDereverb: false,
  };
  private stemVocalsGain: GainNode | null = null;
  private stemInstGain: GainNode | null = null;
  private stemBusGain: GainNode | null = null;
  private stemsActive = false;
  private stemTrackId: string | null = null;
  private loadedStemVocalsUrl: string | null = null;
  private loadedStemInstUrl: string | null = null;
  private stemVocalLevel = 1.0;
  private stemInstLevel = 1.0;
  private stemSyncTimer: number | null = null;
  private stemSwapToken = 0;
  private stemSwapInFlight = false;
  private stemSwapIntendedPlaying: boolean | null = null;
  private stemSwapCapturedPos: number | null = null;
  // Studio FX Lab DSP nodes (dynamically bypassed/disconnected when inactive)
  private lofiBypassGain: GainNode | null = null;
  private lofiWetGain: GainNode | null = null;
  private postLofiBus: GainNode | null = null;
  private lofiChainConnected = false;
  private lofiDisconnectTimer: number | null = null;
  private lofiHighPass: BiquadFilterNode | null = null;
  private lofiLowPass: BiquadFilterNode | null = null;
  private lofiShaper: WaveShaperNode | null = null;
  private lofiNoiseGain: GainNode | null = null;
  private lofiNoiseSource: AudioBufferSourceNode | null = null;
  private lofiCrackleBuffer: AudioBuffer | null = null;
  private spatialLfo: OscillatorNode | null = null;
  private spatialLfoGain: GainNode | null = null;
  private spatialLfoStopTimer: number | null = null;
  // Unity-gain soft-knee peak ceiling (replaces DynamicsCompressorNode to prevent auto-makeup clipping)
  private softLimiterNode: WaveShaperNode | null = null;
  private softCeilingCurve: Float32Array<ArrayBuffer> = createSoftCeilingCurve();
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private convolverNode: ConvolverNode | null = null;
  private convolverConnected = false;
  private convolverDisconnectTimer: number | null = null;
  private pannerNode: StereoPannerNode | null = null;
  private transportGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private vuSplitter: ChannelSplitterNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private vuBufL: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(256 * 4));
  private vuBufR: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(256 * 4));
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));
  private timeDomainData: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(512 * 4));
  private callbacks: AudioEventCallbacks = {};
  private clockListeners = new Set<ClockEventListener>();

  private silenceTrimmerEnabled = false;
  private silenceMachine = new SilenceTrimStateMachine();
  private silenceTimer: number | null = null;

  private volume = 0.85;
  private fadeMultiplier = 1;
  private previewDuckMultiplier = 1;
  private muted = false;
  private transitionStyle: TransitionStyle = 'crossfade';
  private transitionLengthSec = 0;
  private isTransitioning = false;
  private transitionToken = 0;
  private transitionTimer: number | null = null;
  private brakeInterval: number | null = null;
  private currentSinkId = '';
  private appliedSinkId: string | null = null;
  private sinkSwitchChain: Promise<boolean> = Promise.resolve(true);
  private transportToken = 0;
  private pauseFadeTimer: number | null = null;
  private seekToken = 0;
  private seekFadeTimer: number | null = null;
  private loadToken = 0;
  private ctxRecoveryTimer: number | null = null;
  private ctxRecoveryAttempts = 0;
  private disposed = false;

  private eqConfig: EqualizerConfig = {
    enabled: true,
    presetId: 'flat',
    preampDb: 0,
    bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bassBoostDb: 0,
    stereoPan: 0,
    concertHallReverb: 0,
    replayGainEnabled: true,
    limiterEnabled: true,
    transitionStyle: 'crossfade',
    transitionLengthSec: 0,
  };

  private slowedReverb: SlowedReverbConfig = {
    enabled: false,
    speed: 0.8,
    tapePitchShift: true,
    wetMix: 0.42,
    decay: 3.2,
  };

  private studioFx: StudioFxConfig = {
    spatial8DEnabled: false,
    spatial8DSpeed: 0.14,
    spatial8DDepth: 0.82,
    nightcoreEnabled: false,
    nightcoreSpeed: 1.2,
    nightcorePitchShift: true,
    lofiEnabled: false,
    lofiWarmth: 0.55,
    lofiCrackle: 0.18,
  };

  constructor() {
    this.deckA = this.createDeck('A');
    this.deckB = this.createDeck('B');
    this.stemVocalsAudio = this.createStemAudioElement(false);
    this.stemInstAudio = this.createStemAudioElement(true);
    registerCleanupHook(() => this.cleanupInactiveDeck());
  }

  private createStemAudioElement(isMasterClock: boolean): HTMLAudioElement {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.preservesPitch = true;

    if (isMasterClock) {
      audio.addEventListener('timeupdate', () => {
        if (!this.stemsActive) return;
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        this.callbacks.onTimeUpdate?.(audio.currentTime, dur);

        if (
          this.transitionStyle !== 'gapless' &&
          this.transitionLengthSec > 0 &&
          !this.isTransitioning &&
          dur > this.transitionLengthSec + 4 &&
          dur - audio.currentTime <= this.transitionLengthSec &&
          !audio.paused
        ) {
          this.callbacks.onTransitionStart?.();
        }
      });

      audio.addEventListener('ended', () => {
        if (!this.stemsActive) return;
        this.stemVocalsAudio.pause();
        this.stopStemSyncGuard();
        if (!this.isTransitioning) {
          this.callbacks.onEnded?.();
        }
      });

      audio.addEventListener('play', () => {
        if (!this.stemsActive) return;
        this.emitClock('play', audio.currentTime || 0, audio.playbackRate || 1);
        this.startStemSyncGuard();
        this.applyStudioFxToNodes();
        this.callbacks.onPlayStateChange?.(true);
      });

      audio.addEventListener('pause', () => {
        if (!this.stemsActive || this.isTransitioning || this.stemSwapInFlight) return;
        this.emitClock('pause', audio.currentTime || 0, audio.playbackRate || 1);
        this.stopStemSyncGuard();
        this.applyStudioFxToNodes();
        this.callbacks.onPlayStateChange?.(false);
      });

      audio.addEventListener('seeked', () => {
        if (!this.stemsActive) return;
        this.emitClock('seeked', audio.currentTime || 0, audio.playbackRate || 1);
      });

      audio.addEventListener('ratechange', () => {
        if (!this.stemsActive) return;
        this.emitClock('ratechange', audio.currentTime || 0, audio.playbackRate || 1);
      });
    }

    return audio;
  }

  private createDeck(id: 'A' | 'B'): DeckSlot {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.preservesPitch = true;

    audio.addEventListener('timeupdate', () => {
      if (this.stemsActive || this.activeDeck !== id) return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      this.callbacks.onTimeUpdate?.(audio.currentTime, dur);

      if (
        this.transitionStyle !== 'gapless' &&
        this.transitionLengthSec > 0 &&
        !this.isTransitioning &&
        dur > this.transitionLengthSec + 4 &&
        dur - audio.currentTime <= this.transitionLengthSec &&
        !audio.paused
      ) {
        this.callbacks.onTransitionStart?.();
      }
    });

    audio.addEventListener('ended', () => {
      if (this.stemsActive || this.activeDeck !== id) return;
      if (!this.isTransitioning) {
        this.callbacks.onEnded?.();
      }
    });

    audio.addEventListener('play', () => {
      if (!this.stemsActive && this.activeDeck === id) {
        this.emitClock('play', audio.currentTime || 0, audio.playbackRate || 1);
        this.startSilenceMonitorIfNeeded();
        this.applyStudioFxToNodes();
        this.callbacks.onPlayStateChange?.(true);
      }
    });

    audio.addEventListener('pause', () => {
      if (!this.stemsActive && this.activeDeck === id && !this.isTransitioning && !this.stemSwapInFlight) {
        this.emitClock('pause', audio.currentTime || 0, audio.playbackRate || 1);
        this.stopSilenceMonitor();
        this.applyStudioFxToNodes();
        this.callbacks.onPlayStateChange?.(false);
      }
    });

    audio.addEventListener('seeked', () => {
      if (!this.stemsActive && this.activeDeck === id) {
        this.emitClock('seeked', audio.currentTime || 0, audio.playbackRate || 1);
      }
    });

    audio.addEventListener('ratechange', () => {
      if (!this.stemsActive && this.activeDeck === id) {
        this.emitClock('ratechange', audio.currentTime || 0, audio.playbackRate || 1);
      }
    });

    audio.addEventListener('error', () => {
      if (!this.stemsActive && this.activeDeck === id && audio.getAttribute('src')) {
        this.callbacks.onError?.('Failed to decode or stream local audio file.');
      }
    });

    return { audio, source: null, filter: null, gain: null, loadedUrl: null };
  }

  public onClockEvent(cb: ClockEventListener): () => void {
    this.clockListeners.add(cb);
    return () => {
      this.clockListeners.delete(cb);
    };
  }

  private emitClock(kind: ClockEventKind, timeSec: number, rate: number): void {
    for (const cb of this.clockListeners) {
      cb(kind, timeSec, rate);
    }
  }

  public setSilenceTrimmerEnabled(enabled: boolean): void {
    this.silenceTrimmerEnabled = enabled;
    this.silenceMachine.reset();
    if (enabled && !this.getActiveDeck().audio.paused) {
      this.startSilenceMonitorIfNeeded();
    } else {
      this.stopSilenceMonitor();
    }
  }

  public getCurrentRmsDb(): number {
    if (!this.analyser || this.getMasterAudio().paused) return -100;
    this.analyser.getFloatTimeDomainData(this.timeDomainData);
    let sumSq = 0;
    for (let i = 0; i < this.timeDomainData.length; i++) {
      const s = this.timeDomainData[i] ?? 0;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, this.timeDomainData.length));
    if (rms <= 0.00001) return -100;
    return 20 * Math.log10(rms);
  }

  private startSilenceMonitorIfNeeded(): void {
    if (!this.silenceTrimmerEnabled || this.silenceTimer !== null) return;
    this.silenceTimer = window.setInterval(() => {
      if (!this.silenceTrimmerEnabled || this.isTransitioning) return;
      const deck = this.getActiveDeck();
      const audio = deck.audio;
      if (audio.paused) return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      if (dur <= 0) return;

      const rmsDb = this.getCurrentRmsDb();
      const action = this.silenceMachine.evaluate(rmsDb, audio.currentTime || 0, dur, 125);
      if (action === 'skip-leading') {
        const nextPos = Math.min(dur - 1.5, (audio.currentTime || 0) + 0.85);
        if (deck.gain && this.ctx) {
          const now = this.ctx.currentTime;
          deck.gain.gain.setTargetAtTime(0.05, now, 0.01);
          audio.currentTime = nextPos;
          deck.gain.gain.setTargetAtTime(1, now + 0.025, 0.02);
        } else {
          audio.currentTime = nextPos;
        }
        this.emitClock('seeked', nextPos, audio.playbackRate || 1);
      } else if (action === 'trim-trailing') {
        if (deck.gain && this.ctx) {
          deck.gain.gain.setTargetAtTime(0.001, this.ctx.currentTime, 0.045);
        }
        window.setTimeout(() => {
          if (this.transitionStyle !== 'gapless' && this.transitionLengthSec > 0) {
            this.callbacks.onTransitionStart?.();
          } else {
            this.callbacks.onEnded?.();
          }
        }, 140);
      }
    }, 125);
  }

  private stopSilenceMonitor(): void {
    if (this.silenceTimer !== null) {
      window.clearInterval(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  public setCallbacks(cb: AudioEventCallbacks): void {
    this.callbacks = cb;
  }

  private ensureGraph(): AudioContext {
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
    this.disposed = false;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    // Match native PipeWire/OS graph sample rate with xrun-resistant playback latency buffering
    const ctx = new AudioCtx({ latencyHint: 'playback' });
    this.ctx = ctx;
    this.appliedSinkId = '';
    this.ctxRecoveryAttempts = 0;

    // Recover gracefully if PipeWire transiently restarts or suspends the sink mid-playback
    ctx.addEventListener('statechange', () => {
      if (this.disposed || this.ctx !== ctx) return;
      if (ctx.state === 'running') {
        this.ctxRecoveryAttempts = 0;
        if (this.ctxRecoveryTimer !== null) {
          window.clearTimeout(this.ctxRecoveryTimer);
          this.ctxRecoveryTimer = null;
        }
        return;
      }
      if ((ctx.state === 'suspended' || (ctx.state as string) === 'interrupted') && this.isActivelyPlaying()) {
        this.scheduleContextRecovery(ctx);
      }
    });

    // Dual Deck sources -> per-deck low-pass filter (for DJ Filter Sweep) -> per-deck gain
    // WARNING: You can only call `createMediaElementSource(el)` ONCE per
    // media element in its entire miserable lifetime. Call it twice during
    // a React StrictMode double-mount and Web Audio throws a tantrum,
    // detaches the output, and mutes your graph straight into the shadow realm.
    //
    // Dev A: Cool, I'll wrap it in a try/catch and call it again on reconnect.
    // Dev B: No, you absolute walnut — the spec literally forbids a second
    //        source node for the same `<audio>` element. Wire once, keep it.
    const wireDeck = (deck: DeckSlot, initialGain: number) => {
      deck.source = ctx.createMediaElementSource(deck.audio);
      deck.filter = ctx.createBiquadFilter();
      deck.filter.type = 'lowpass';
      deck.filter.frequency.value = 20000;
      deck.filter.Q.value = 1.0;
      deck.gain = ctx.createGain();
      deck.gain.gain.value = initialGain;
      deck.source.connect(deck.filter);
      deck.filter.connect(deck.gain);
    };

    wireDeck(this.deckA, 1);
    wireDeck(this.deckB, 0);

    // True Loudness Normalization (LUFS ReplayGain) -> Preamp
    this.loudnessNormGain = ctx.createGain();
    this.loudnessNormGain.gain.value = 1;
    this.preampNode = ctx.createGain();
    this.preampNode.gain.value = 1;
    this.deckA.gain!.connect(this.loudnessNormGain);
    this.deckB.gain!.connect(this.loudnessNormGain);
    this.loudnessNormGain.connect(this.preampNode);

    // Synchronized AI Stems bus:
    // Vocals -> True-Bypass Split:
    //   Dry/Bypass: stemVocalsSource -> vocalCleanerBypassGain -> stemVocalsGain
    //   Wet DSP:    stemVocalsSource -> HPF1 -> HPF2 -> De-Mud Carve -> [Worklet OR Expander + Split-Band Dynamic De-Esser]
    //               -> Presence -> Air Shelf -> Opto Leveler -> Loudness Makeup -> Ceiling Limiter -> vocalCleanerWetGain -> stemVocalsGain
    // Instrumental -> InstGain -> StemBus -> LoudnessNorm -> Preamp
    this.stemVocalsSource = ctx.createMediaElementSource(this.stemVocalsAudio);
    this.stemInstSource = ctx.createMediaElementSource(this.stemInstAudio);

    this.vocalCleanerBypassGain = ctx.createGain();
    this.vocalCleanerBypassGain.gain.value = 1;
    this.vocalCleanerWetGain = ctx.createGain();
    this.vocalCleanerWetGain.gain.value = 0;

    this.vocalHpfNode = ctx.createBiquadFilter();
    this.vocalHpfNode.type = 'highpass';
    this.vocalHpfNode.frequency.value = 20;
    this.vocalHpfNode.Q.value = 0.707;

    this.vocalHpfNode2 = ctx.createBiquadFilter();
    this.vocalHpfNode2.type = 'highpass';
    this.vocalHpfNode2.frequency.value = 10;
    this.vocalHpfNode2.Q.value = 0.707;

    this.vocalBleedNotchNode = ctx.createBiquadFilter();
    this.vocalBleedNotchNode.type = 'peaking';
    this.vocalBleedNotchNode.frequency.value = 280;
    this.vocalBleedNotchNode.Q.value = 1.25;
    this.vocalBleedNotchNode.gain.value = 0;

    this.vocalGateAnalyser = ctx.createAnalyser();
    this.vocalGateAnalyser.fftSize = 256;
    this.vocalGateAnalyser.smoothingTimeConstant = 0.35;

    this.vocalGateGainNode = ctx.createGain();
    this.vocalGateGainNode.gain.value = 1;

    this.vocalDeEsserBandpassNode = ctx.createBiquadFilter();
    this.vocalDeEsserBandpassNode.type = 'bandpass';
    this.vocalDeEsserBandpassNode.frequency.value = 6700;
    this.vocalDeEsserBandpassNode.Q.value = 2.0;

    this.vocalDeEsserAnalyser = ctx.createAnalyser();
    this.vocalDeEsserAnalyser.fftSize = 256;
    this.vocalDeEsserAnalyser.smoothingTimeConstant = 0.25;

    this.vocalDeEsserNode = ctx.createBiquadFilter();
    this.vocalDeEsserNode.type = 'peaking';
    this.vocalDeEsserNode.frequency.value = 6700;
    this.vocalDeEsserNode.Q.value = 2.15;
    this.vocalDeEsserNode.gain.value = 0;

    this.vocalPresenceNode = ctx.createBiquadFilter();
    this.vocalPresenceNode.type = 'peaking';
    this.vocalPresenceNode.frequency.value = 3500;
    this.vocalPresenceNode.Q.value = 0.92;
    this.vocalPresenceNode.gain.value = 0;

    this.vocalAirShelfNode = ctx.createBiquadFilter();
    this.vocalAirShelfNode.type = 'highshelf';
    this.vocalAirShelfNode.frequency.value = 11200;
    this.vocalAirShelfNode.gain.value = 0;

    this.vocalLevelerNode = ctx.createDynamicsCompressor();
    this.vocalLevelerNode.threshold.value = -20;
    this.vocalLevelerNode.knee.value = 12;
    this.vocalLevelerNode.ratio.value = 2.5;
    this.vocalLevelerNode.attack.value = 0.014;
    this.vocalLevelerNode.release.value = 0.13;

    this.vocalMakeupGainNode = ctx.createGain();
    this.vocalMakeupGainNode.gain.value = 1;

    this.vocalLimiterNode = ctx.createDynamicsCompressor();
    this.vocalLimiterNode.threshold.value = -1.5;
    this.vocalLimiterNode.knee.value = 3;
    this.vocalLimiterNode.ratio.value = 16;
    this.vocalLimiterNode.attack.value = 0.002;
    this.vocalLimiterNode.release.value = 0.08;

    this.stemVocalsGain = ctx.createGain();
    this.stemInstGain = ctx.createGain();
    this.stemBusGain = ctx.createGain();
    this.stemVocalsGain.gain.value = this.stemVocalLevel;
    this.stemInstGain.gain.value = this.stemInstLevel;
    this.stemBusGain.gain.value = 0;

    // True-bypass direct branch
    this.stemVocalsSource.connect(this.vocalCleanerBypassGain);
    this.vocalCleanerBypassGain.connect(this.stemVocalsGain);

    // Wet Clean Vocals branch (default Web Audio fallback dynamics slot; upgraded seamlessly if AudioWorklet loads)
    this.stemVocalsSource.connect(this.vocalHpfNode);
    this.vocalHpfNode.connect(this.vocalHpfNode2);
    this.vocalHpfNode2.connect(this.vocalBleedNotchNode);

    this.vocalBleedNotchNode.connect(this.vocalGateAnalyser);
    this.vocalBleedNotchNode.connect(this.vocalDeEsserBandpassNode);
    this.vocalDeEsserBandpassNode.connect(this.vocalDeEsserAnalyser);
    this.vocalBleedNotchNode.connect(this.vocalGateGainNode);
    this.vocalGateGainNode.connect(this.vocalDeEsserNode);
    this.vocalDeEsserNode.connect(this.vocalPresenceNode);

    this.vocalPresenceNode.connect(this.vocalAirShelfNode);
    this.vocalAirShelfNode.connect(this.vocalLevelerNode);
    this.vocalLevelerNode.connect(this.vocalMakeupGainNode);
    this.vocalMakeupGainNode.connect(this.vocalLimiterNode);
    this.vocalLimiterNode.connect(this.vocalCleanerWetGain);
    this.vocalCleanerWetGain.connect(this.stemVocalsGain);

    this.vocalWorkletNode = null;
    this.vocalWorkletReady = false;
    this.vocalWorkletLoading = false;
    this.vocalWorkletFailed = false;

    this.stemInstSource.connect(this.stemInstGain);
    this.stemVocalsGain.connect(this.stemBusGain);
    this.stemInstGain.connect(this.stemBusGain);
    this.stemBusGain.connect(this.loudnessNormGain);

    // Dynamic True-Bypass 10-Band Equalizer + Bass Shelf
    // Default path routes preamp -> eqBypassGain -> postEqBus so 11 biquads consume zero audio-thread CPU when flat/bypassed
    this.eqBypassGain = ctx.createGain();
    this.eqBypassGain.gain.value = 1;
    this.eqWetGain = ctx.createGain();
    this.eqWetGain.gain.value = 0;
    this.postEqBus = ctx.createGain();
    this.postEqBus.gain.value = 1;

    this.preampNode.connect(this.eqBypassGain);
    this.eqBypassGain.connect(this.postEqBus);

    // Clamp `frequency` safely below Nyquist (`sampleRate / 2`) and guard `Q`
    // and `gain` against NaN. Hand a biquad filter a frequency above Nyquist
    // or a wild coefficient and Web Audio will happily blast white-noise hell
    // straight into your eardrums at 0 dBFS.
    //
    //   2026-02-18: Somebody fed `Q = 0` during a slider reset.
    //               Result: silence followed by a tiny pop of pure rage.
    //               Keep the shelf/peaking Q constants sane (0.7 / 1.35).
    this.eqNodes = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      if (idx === 0) filter.type = 'lowshelf';
      else if (idx === EQ_FREQUENCIES.length - 1) filter.type = 'highshelf';
      else filter.type = 'peaking';
      filter.frequency.value = freq;
      filter.Q.value = idx === 0 || idx === EQ_FREQUENCIES.length - 1 ? 0.7 : 1.35;
      filter.gain.value = 0;
      return filter;
    });
    for (let i = 0; i < this.eqNodes.length - 1; i++) {
      this.eqNodes[i]!.connect(this.eqNodes[i + 1]!);
    }

    // Dedicated subtle Bass Shelf (wired at tail of EQ chain only when EQ is active)
    this.bassBoostNode = ctx.createBiquadFilter();
    this.bassBoostNode.type = 'lowshelf';
    this.bassBoostNode.frequency.value = 85;
    this.bassBoostNode.gain.value = 0;
    this.eqNodes[this.eqNodes.length - 1]!.connect(this.bassBoostNode);
    this.bassBoostNode.connect(this.eqWetGain);
    this.eqChainConnected = false;

    // Dynamic True-Bypass Vinyl / Cassette Lo-Fi rack
    // Disconnected by default so WaveShaper 2x oversampling & noise buffer never run when Lo-Fi is off
    this.lofiBypassGain = ctx.createGain();
    this.lofiBypassGain.gain.value = 1;
    this.lofiWetGain = ctx.createGain();
    this.lofiWetGain.gain.value = 0;
    this.postLofiBus = ctx.createGain();
    this.postLofiBus.gain.value = 1;

    this.postEqBus.connect(this.lofiBypassGain);
    this.lofiBypassGain.connect(this.postLofiBus);

    this.lofiHighPass = ctx.createBiquadFilter();
    this.lofiHighPass.type = 'highpass';
    this.lofiHighPass.frequency.value = 20;
    this.lofiLowPass = ctx.createBiquadFilter();
    this.lofiLowPass.type = 'lowpass';
    this.lofiLowPass.frequency.value = 20000;
    this.lofiLowPass.Q.value = 0.7;
    this.lofiShaper = ctx.createWaveShaper();
    this.lofiShaper.curve = null;
    this.lofiShaper.oversample = 'none';
    this.lofiHighPass.connect(this.lofiLowPass);
    this.lofiLowPass.connect(this.lofiShaper);
    this.lofiShaper.connect(this.lofiWetGain);
    this.lofiChainConnected = false;

    this.lofiNoiseGain = ctx.createGain();
    this.lofiNoiseGain.gain.value = 0;

    // Unity-gain Soft-Knee Peak Ceiling (WaveShaperNode, linear below -2 dBFS, smooth cap at -0.3 dBFS, zero auto makeup gain)
    this.softLimiterNode = ctx.createWaveShaper();
    this.softLimiterNode.oversample = 'none';
    this.softLimiterNode.curve =
      this.eqConfig.limiterEnabled || this.eqConfig.replayGainEnabled ? this.softCeilingCurve : null;
    this.postLofiBus.connect(this.softLimiterNode);

    // Parallel Dry/Wet ConvolverNode (connected ONLY when effective wet mix > 0)
    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();
    this.convolverNode = ctx.createConvolver();
    this.convolverNode.normalize = true;
    this.dryGain.gain.value = 1;
    this.wetGain.gain.value = 0;
    this.convolverConnected = false;

    this.softLimiterNode.connect(this.dryGain);

    // True Stereo Balance Pan (L — C — R) + On-Demand 8D Spatial Orbit LFO
    this.pannerNode = ctx.createStereoPanner();
    this.pannerNode.pan.value = 0;
    this.dryGain.connect(this.pannerNode);

    this.spatialLfoGain = ctx.createGain();
    this.spatialLfoGain.gain.value = 0;

    // Click-Free Transport Envelope -> Master Gain -> AnalyserNode -> Destination
    this.transportGain = ctx.createGain();
    this.transportGain.gain.value = 1;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume * this.fadeMultiplier * this.previewDuckMultiplier;
    this.pannerNode.connect(this.transportGain);
    this.transportGain.connect(this.masterGain);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.82;
    this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

    this.vuSplitter = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserL.fftSize = 256;
    this.analyserR = ctx.createAnalyser();
    this.analyserR.fftSize = 256;

    this.masterGain.connect(this.analyser);
    this.masterGain.connect(this.vuSplitter);
    this.vuSplitter.connect(this.analyserL, 0);
    this.vuSplitter.connect(this.analyserR, 1);
    this.analyser.connect(ctx.destination);

    this.applyEqToNodes();
    this.applyLoudnessNormToNode();
    this.applyVocalCleanerToNodes();
    this.applyReverbToNodes();
    this.applyStudioFxToNodes();
    this.applyDeckPlaybackRate(this.getActiveDeck().audio);
    this.applyDeckPlaybackRate(this.getInactiveDeck().audio);

    if (this.currentSinkId) {
      void this.setOutputDevice(this.currentSinkId);
    }

    return ctx;
  }

  private scheduleContextRecovery(ctx: AudioContext): void {
    if (this.ctxRecoveryTimer !== null || this.ctxRecoveryAttempts >= 3) return;
    const delays = [120, 320, 750];
    const delayMs = delays[this.ctxRecoveryAttempts] ?? 750;
    this.ctxRecoveryAttempts += 1;
    this.ctxRecoveryTimer = window.setTimeout(() => {
      this.ctxRecoveryTimer = null;
      if (this.disposed || this.ctx !== ctx || !this.isActivelyPlaying()) return;
      if (ctx.state !== 'running') {
        void ctx.resume().catch(() => {});
      }
    }, delayMs);
  }

  private getOrCreateLofiCrackleBuffer(ctx: AudioContext): AudioBuffer {
    if (this.lofiCrackleBuffer && this.lofiCrackleBuffer.sampleRate === ctx.sampleRate) {
      return this.lofiCrackleBuffer;
    }
    const crackleLen = Math.floor(ctx.sampleRate * 4);
    const crackleBuf = ctx.createBuffer(2, crackleLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = crackleBuf.getChannelData(ch);
      for (let i = 0; i < crackleLen; i++) {
        const hiss = (Math.random() * 2 - 1) * 0.024;
        const pop = Math.random() < 0.00032 ? (Math.random() * 2 - 1) * 0.55 : 0;
        data[i] = hiss + pop;
      }
    }
    this.lofiCrackleBuffer = crackleBuf;
    return crackleBuf;
  }

  private ensureLofiNoiseRunning(): void {
    if (!this.ctx || !this.lofiNoiseGain || !this.postLofiBus || this.lofiNoiseSource) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.getOrCreateLofiCrackleBuffer(this.ctx);
    src.loop = true;
    src.connect(this.lofiNoiseGain);
    try {
      this.lofiNoiseGain.connect(this.postLofiBus);
    } catch {
      // already connected
    }
    src.start();
    this.lofiNoiseSource = src;
  }

  private stopLofiNoiseSource(): void {
    if (this.lofiNoiseSource) {
      try {
        this.lofiNoiseSource.stop();
        this.lofiNoiseSource.disconnect();
      } catch {
        // ignore already stopped
      }
      this.lofiNoiseSource = null;
    }
    if (this.lofiNoiseGain && this.postLofiBus) {
      try {
        this.lofiNoiseGain.disconnect(this.postLofiBus);
      } catch {
        // ignore if not connected
      }
    }
  }

  private ensureSpatialLfoRunning(): void {
    if (!this.ctx || !this.spatialLfoGain || !this.pannerNode) return;
    if (this.spatialLfoStopTimer !== null) {
      window.clearTimeout(this.spatialLfoStopTimer);
      this.spatialLfoStopTimer = null;
    }
    if (!this.spatialLfo) {
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = Math.max(0.05, Math.min(0.5, this.studioFx.spatial8DSpeed));
      lfo.connect(this.spatialLfoGain);
      try {
        this.spatialLfoGain.connect(this.pannerNode.pan);
      } catch {
        // already connected
      }
      lfo.start();
      this.spatialLfo = lfo;
    }
  }

  private scheduleStopSpatialLfo(): void {
    if (!this.spatialLfo || this.spatialLfoStopTimer !== null) return;
    this.spatialLfoStopTimer = window.setTimeout(() => {
      this.spatialLfoStopTimer = null;
      if (this.studioFx.spatial8DEnabled) return;
      this.stopSpatialLfoImmediate();
    }, 140);
  }

  private stopSpatialLfoImmediate(): void {
    if (this.spatialLfoStopTimer !== null) {
      window.clearTimeout(this.spatialLfoStopTimer);
      this.spatialLfoStopTimer = null;
    }
    if (this.spatialLfo) {
      try {
        this.spatialLfo.stop();
        this.spatialLfo.disconnect();
      } catch {
        // ignore
      }
      this.spatialLfo = null;
    }
    if (this.spatialLfoGain && this.pannerNode) {
      try {
        this.spatialLfoGain.disconnect(this.pannerNode.pan);
      } catch {
        // ignore
      }
    }
  }

  private getActiveDeck(): DeckSlot {
    return this.activeDeck === 'A' ? this.deckA : this.deckB;
  }

  private getInactiveDeck(): DeckSlot {
    return this.activeDeck === 'A' ? this.deckB : this.deckA;
  }

  private getMasterAudio(): HTMLAudioElement {
    return this.stemsActive ? this.stemInstAudio : this.getActiveDeck().audio;
  }

  private startStemSyncGuard(): void {
    if (this.stemSyncTimer !== null) return;
    this.stemSyncTimer = window.setInterval(() => {
      if (!this.stemsActive || this.stemSwapInFlight) return;
      const inst = this.stemInstAudio;
      const vox = this.stemVocalsAudio;
      if (inst.paused || inst.seeking || vox.seeking) return;
      if (inst.readyState < 2 || vox.readyState < 2) return;
      if (vox.paused && this.loadedStemVocalsUrl) {
        const voxDur = Number.isFinite(vox.duration) && vox.duration > 0.1 ? vox.duration : inst.currentTime + 1;
        const clamped = Math.max(0, Math.min(voxDur - 0.05, inst.currentTime));
        try {
          vox.currentTime = clamped;
        } catch {
          // ignore
        }
        void vox.play().catch(() => {});
        return;
      }
      const drift = Math.abs(vox.currentTime - inst.currentTime);
      // 65ms tolerance prevents Chromium FLAC Range-request thrashing while staying tightly locked
      if (drift > 0.065) {
        const voxDur = Number.isFinite(vox.duration) && vox.duration > 0.1 ? vox.duration : inst.currentTime + 1;
        const clamped = Math.max(0, Math.min(voxDur - 0.05, inst.currentTime));
        try {
          vox.currentTime = clamped;
        } catch {
          // ignore
        }
      }
    }, 450);
  }

  private stopStemSyncGuard(): void {
    if (this.stemSyncTimer !== null) {
      window.clearInterval(this.stemSyncTimer);
      this.stemSyncTimer = null;
    }
  }

  private isLoadedVocalStemDry(): boolean {
    if (!this.loadedStemVocalsUrl) return Boolean(this.vocalCleaner.useAiDereverb);
    return this.loadedStemVocalsUrl.toLowerCase().includes('vocals_dry');
  }

  private isVocalCleanerEngaged(): boolean {
    return shouldEngageVocalCleaner({
      enabled: this.vocalCleaner.enabled,
      abBypass: this.vocalCleanerAbBypass,
      stemsActive: this.stemsActive,
      vocalLevel: this.stemVocalLevel,
      instLevel: this.stemInstLevel,
    });
  }

  private ensureVocalWorkletLoaded(): void {
    if (
      !this.ctx ||
      this.vocalWorkletReady ||
      this.vocalWorkletLoading ||
      this.vocalWorkletFailed ||
      typeof AudioWorkletNode === 'undefined' ||
      !this.ctx.audioWorklet ||
      typeof this.ctx.audioWorklet.addModule !== 'function'
    ) {
      return;
    }

    const ctx = this.ctx;
    this.vocalWorkletLoading = true;
    const moduleUrl =
      typeof window !== 'undefined' && window.location
        ? new URL('./worklets/clean-vocals-processor.js', window.location.href).href
        : './worklets/clean-vocals-processor.js';

    void ctx.audioWorklet
      .addModule(moduleUrl)
      .then(() => {
        this.vocalWorkletLoading = false;
        if (this.disposed || this.ctx !== ctx || !this.vocalBleedNotchNode || !this.vocalPresenceNode) {
          return;
        }
        try {
          const node = new AudioWorkletNode(ctx, 'clean-vocals-processor', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });

          // Rewire dynamics slot from fallback (gateGain -> deEsser) to sample-accurate AudioWorkletNode
          try {
            this.vocalBleedNotchNode.disconnect(this.vocalGateGainNode!);
          } catch {
            // ignore
          }
          try {
            this.vocalDeEsserNode?.disconnect(this.vocalPresenceNode);
          } catch {
            // ignore
          }
          this.vocalBleedNotchNode.connect(node);
          node.connect(this.vocalPresenceNode);
          this.vocalWorkletNode = node;
          this.vocalWorkletReady = true;
          this.stopVocalGateMonitor();
          this.applyVocalCleanerToNodes();
        } catch {
          this.vocalWorkletFailed = true;
        }
      })
      .catch(() => {
        this.vocalWorkletLoading = false;
        this.vocalWorkletFailed = true;
      });
  }

  private startVocalGateMonitorIfNeeded(): void {
    // When AudioWorklet is active, sample-accurate dynamics run directly on the audio thread
    if (this.vocalWorkletReady || !this.isVocalCleanerEngaged() || this.vocalGateTimer !== null) return;
    this.vocalExpanderState = createDownwardExpanderState(0);
    this.vocalDeEsserReductionDb = 0;

    const dtSec = 0.015;
    this.vocalGateTimer = window.setInterval(() => {
      if (!this.ctx || !this.vocalGateAnalyser || !this.vocalGateGainNode || !this.vocalDeEsserNode) return;
      if (!this.isVocalCleanerEngaged() || this.stemSwapInFlight || this.stemVocalsAudio.paused) {
        this.safeSetTarget(this.vocalGateGainNode.gain, 1, this.ctx.currentTime, 0.02);
        this.safeSetTarget(this.vocalDeEsserNode.gain, 0, this.ctx.currentTime, 0.02);
        return;
      }

      const p = getVocalCleanerParams(this.vocalCleaner.level, {
        fineTune: this.vocalCleaner.fineTune,
        isDryStem: this.isLoadedVocalStemDry(),
      });

      this.vocalGateAnalyser.getFloatTimeDomainData(this.vocalGateBuf);
      let broadSumSq = 0;
      for (let i = 0; i < this.vocalGateBuf.length; i++) {
        const s = this.vocalGateBuf[i] ?? 0;
        broadSumSq += s * s;
      }
      const broadRms = Math.sqrt(broadSumSq / Math.max(1, this.vocalGateBuf.length));

      // Hysteretic downward expander with hold time & smooth floor
      const targetGain = stepDownwardExpander(this.vocalExpanderState, broadRms, dtSec, p);
      this.safeSetTarget(this.vocalGateGainNode.gain, targetGain, this.ctx.currentTime, 0.012);

      // Split-band dynamic de-esser (5.2–8.5 kHz sidechain bandpass -> dynamic peaking gain)
      if (this.vocalDeEsserAnalyser) {
        this.vocalDeEsserAnalyser.getFloatTimeDomainData(this.vocalDeEsserBuf);
        let sibSumSq = 0;
        for (let i = 0; i < this.vocalDeEsserBuf.length; i++) {
          const s = this.vocalDeEsserBuf[i] ?? 0;
          sibSumSq += s * s;
        }
        const sibRms = Math.sqrt(sibSumSq / Math.max(1, this.vocalDeEsserBuf.length));
        this.vocalDeEsserReductionDb = computeDynamicDeEsserGainDb(
          sibRms,
          broadRms,
          this.vocalDeEsserReductionDb,
          dtSec,
          p
        );
        this.safeSetTarget(this.vocalDeEsserNode.gain, this.vocalDeEsserReductionDb, this.ctx.currentTime, 0.008);
      }
    }, 15);
  }

  private safeCancelParam(param: AudioParam, now: number): void {
    try {
      const ext = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
      if (typeof ext.cancelAndHoldAtTime === 'function') {
        ext.cancelAndHoldAtTime(now);
      }
      param.cancelScheduledValues(now);
    } catch {
      try {
        param.cancelScheduledValues(now);
      } catch {
        // ignore Web Audio param cancel errors
      }
    }
  }

  private safeSetValue(param: AudioParam, value: number, now: number): void {
    const v = Number.isFinite(value) ? value : 0;
    try {
      this.safeCancelParam(param, now);
      param.setValueAtTime(v, now);
    } catch {
      try {
        param.value = v;
      } catch {
        // ignore
      }
    }
  }

  // Parameter smoothing = anti-zipper-noise shield.
  //
  // Dev A: Why not just write `param.value = nextValue` on slider drag?
  // Dev B: Because writing a step change straight onto an active AudioParam
  //        sounds like ripping Velcro off a live stage microphone.
  // Always cancel any pending linearRamp/curve first so an old fade-out
  // cannot hijack the new target three seconds later and mute the deck.
  private safeSetTarget(param: AudioParam, value: number, now: number, timeConstant: number): void {
    const v = Number.isFinite(value) ? value : 0;
    const tc = Number.isFinite(timeConstant) && timeConstant > 0.001 ? timeConstant : 0.015;
    try {
      // Cancel any pending linearRamp/curve so an earlier fade-out can never override this target
      this.safeCancelParam(param, now);
      param.setTargetAtTime(v, now, tc);
    } catch {
      try {
        param.value = v;
      } catch {
        // ignore
      }
    }
  }

  private safeScheduleCurve(param: AudioParam, curve: Float32Array, now: number, durSec: number): void {
    const safeDur = Math.max(0.05, Number.isFinite(durSec) ? durSec : 0.5);
    const startVal = curve.length > 0 && Number.isFinite(curve[0]) ? curve[0]! : 0;
    const endVal = curve.length > 0 && Number.isFinite(curve[curve.length - 1]) ? curve[curve.length - 1]! : 1;
    try {
      this.safeCancelParam(param, now);
      // Avoid Chromium NotSupportedError when a prior setTargetAtTime is still active at `now`
      param.setValueCurveAtTime(curve, now + 0.004, safeDur);
    } catch {
      try {
        this.safeCancelParam(param, now);
        param.setValueAtTime(startVal, now);
        param.linearRampToValueAtTime(endVal, now + safeDur);
      } catch {
        try {
          param.value = endVal;
        } catch {
          // ignore
        }
      }
    }
  }

  private stopVocalGateMonitor(): void {
    if (this.vocalGateTimer !== null) {
      window.clearInterval(this.vocalGateTimer);
      this.vocalGateTimer = null;
    }
    this.vocalDeEsserReductionDb = 0;
    if (this.ctx && this.vocalGateGainNode) {
      this.safeSetTarget(this.vocalGateGainNode.gain, 1, this.ctx.currentTime, 0.015);
    }
    if (this.ctx && this.vocalDeEsserNode) {
      this.safeSetTarget(this.vocalDeEsserNode.gain, 0, this.ctx.currentTime, 0.015);
    }
  }

  private applyVocalCleanerToNodes(): void {
    if (
      !this.ctx ||
      !this.vocalCleanerBypassGain ||
      !this.vocalCleanerWetGain ||
      !this.vocalHpfNode ||
      !this.vocalHpfNode2 ||
      !this.vocalBleedNotchNode ||
      !this.vocalPresenceNode ||
      !this.vocalAirShelfNode ||
      !this.vocalDeEsserNode ||
      !this.vocalDeEsserBandpassNode ||
      !this.vocalGateGainNode ||
      !this.vocalLevelerNode ||
      !this.vocalMakeupGainNode ||
      !this.vocalLimiterNode
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const engaged = this.isVocalCleanerEngaged();

    if (!engaged) {
      // Pure bit-clean bypass (smooth 18 ms crossfade so zero clicks occur on toggle / Hold A/B)
      this.safeSetTarget(this.vocalCleanerBypassGain.gain, 1, now, 0.018);
      this.safeSetTarget(this.vocalCleanerWetGain.gain, 0, now, 0.018);
      this.safeSetTarget(this.vocalDeEsserNode.gain, 0, now, 0.02);
      this.stopVocalGateMonitor();
      if (this.vocalWorkletReady && this.vocalWorkletNode) {
        try {
          this.vocalWorkletNode.port.postMessage({ enabled: false });
        } catch {
          // ignore
        }
      }
      return;
    }

    const p = getVocalCleanerParams(this.vocalCleaner.level, {
      fineTune: this.vocalCleaner.fineTune,
      isDryStem: this.isLoadedVocalStemDry(),
    });

    // 1. Sub-Rumble HPF (12 dB/oct on Light, 24 dB/oct cascaded on Studio/Ultra)
    this.safeSetTarget(this.vocalHpfNode.frequency, p.hpfHz, now, 0.02);
    this.safeSetTarget(this.vocalHpfNode.Q, p.hpfQ, now, 0.02);
    this.safeSetTarget(this.vocalHpfNode2.frequency, p.hpfStages === 2 ? p.hpfHz : 10, now, 0.02);
    this.safeSetTarget(this.vocalHpfNode2.Q, p.hpfQ, now, 0.02);

    // 2. De-Mud / Boxiness Carve
    this.safeSetTarget(this.vocalBleedNotchNode.frequency, p.bleedNotchHz, now, 0.02);
    this.safeSetTarget(this.vocalBleedNotchNode.Q, p.bleedNotchQ, now, 0.02);
    this.safeSetTarget(this.vocalBleedNotchNode.gain, p.bleedNotchDb, now, 0.02);

    // 3–4. Downward Expander + Split-Band Dynamic De-Esser
    this.safeSetTarget(this.vocalDeEsserBandpassNode.frequency, p.deEsserHz, now, 0.02);
    this.safeSetTarget(this.vocalDeEsserNode.frequency, p.deEsserHz, now, 0.02);
    this.safeSetTarget(this.vocalDeEsserNode.Q, p.deEsserQ, now, 0.02);

    if (this.vocalWorkletReady && this.vocalWorkletNode) {
      try {
        this.vocalWorkletNode.port.postMessage({
          enabled: true,
          gateOpenThresholdDb: p.gateOpenThresholdDb,
          gateCloseThresholdDb: p.gateCloseThresholdDb,
          expanderRatio: p.expanderRatio,
          gateFloorDb: p.gateFloorDb,
          gateAttackSec: p.gateAttackSec,
          gateHoldSec: p.gateHoldSec,
          gateReleaseSec: p.gateReleaseSec,
          deEsserHz: p.deEsserHz,
          deEsserQ: p.deEsserQ,
          deEsserThresholdDb: p.deEsserThresholdDb,
          deEsserRatio: p.deEsserRatio,
          deEsserMaxReductionDb: p.deEsserMaxReductionDb,
          deEsserAttackSec: p.deEsserAttackSec,
          deEsserReleaseSec: p.deEsserReleaseSec,
        });
      } catch {
        // ignore
      }
      this.stopVocalGateMonitor();
    } else {
      this.ensureVocalWorkletLoaded();
      this.startVocalGateMonitorIfNeeded();
    }

    // 5. Presence & Silky Air Sculpt
    this.safeSetTarget(this.vocalPresenceNode.frequency, p.presenceHz, now, 0.02);
    this.safeSetTarget(this.vocalPresenceNode.Q, p.presenceQ, now, 0.02);
    this.safeSetTarget(this.vocalPresenceNode.gain, p.presenceDb, now, 0.02);

    this.safeSetTarget(this.vocalAirShelfNode.frequency, p.airShelfHz, now, 0.02);
    this.safeSetTarget(this.vocalAirShelfNode.gain, p.airShelfDb, now, 0.02);

    // 6. Opto-Style Leveling Compressor
    this.safeSetTarget(this.vocalLevelerNode.threshold, p.levelerThresholdDb, now, 0.02);
    this.safeSetTarget(this.vocalLevelerNode.knee, p.levelerKnee, now, 0.02);
    this.safeSetTarget(this.vocalLevelerNode.ratio, p.levelerRatio, now, 0.02);
    this.safeSetTarget(this.vocalLevelerNode.attack, p.levelerAttackSec, now, 0.02);
    this.safeSetTarget(this.vocalLevelerNode.release, p.levelerReleaseSec, now, 0.02);

    // 7. Loudness-Matched Makeup + Soft Ceiling Safety Limiter
    this.safeSetTarget(this.vocalMakeupGainNode.gain, p.makeupGainLinear, now, 0.02);
    this.safeSetTarget(this.vocalLimiterNode.threshold, p.limiterThresholdDb, now, 0.02);
    this.safeSetTarget(this.vocalLimiterNode.knee, p.limiterKnee, now, 0.02);
    this.safeSetTarget(this.vocalLimiterNode.ratio, p.limiterRatio, now, 0.02);
    this.safeSetTarget(this.vocalLimiterNode.attack, p.limiterAttackSec, now, 0.02);
    this.safeSetTarget(this.vocalLimiterNode.release, p.limiterReleaseSec, now, 0.02);

    // Smooth click-free crossfade into processed chain
    this.safeSetTarget(this.vocalCleanerBypassGain.gain, 0, now, 0.018);
    this.safeSetTarget(this.vocalCleanerWetGain.gain, 1, now, 0.018);
  }

  public setVocalCleanerConfig(config: VocalCleanerConfig): void {
    this.vocalCleaner = {
      ...config,
      fineTune: config.fineTune ? { ...config.fineTune } : undefined,
    };
    this.applyVocalCleanerToNodes();
  }

  public setVocalCleanerAbBypass(bypass: boolean): void {
    const next = Boolean(bypass);
    if (this.vocalCleanerAbBypass === next) return;
    this.vocalCleanerAbBypass = next;
    this.applyVocalCleanerToNodes();
  }

  public getVocalCleanerConfig(): VocalCleanerConfig {
    return {
      ...this.vocalCleaner,
      fineTune: this.vocalCleaner.fineTune ? { ...this.vocalCleaner.fineTune } : undefined,
    };
  }

  private applyLoudnessNormToNode(): void {
    if (!this.ctx || !this.loudnessNormGain) return;
    const now = this.ctx.currentTime;
    const linear = computeLoudnessGainLinear(this.trackLoudnessGainDb, this.eqConfig.replayGainEnabled);
    this.safeSetTarget(this.loudnessNormGain.gain, linear, now, 0.035);
  }

  public setTrackLoudnessGainDb(gainDb: number): void {
    this.trackLoudnessGainDb = sanitizeLoudnessGainDb(gainDb, true);
    this.applyLoudnessNormToNode();
  }

  private clampToMediaDuration(audio: HTMLAudioElement, targetSec: number): number {
    const safeTarget = Number.isFinite(targetSec) ? Math.max(0, targetSec) : 0;
    const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    if (dur <= 0) return safeTarget;
    return Math.max(0, Math.min(Math.max(0, dur - 0.06), safeTarget));
  }

  private async playMediaReliable(audio: HTMLAudioElement): Promise<void> {
    if (this.ctx && this.ctx.state !== 'running') {
      await this.ctx.resume().catch(() => {});
    }
    try {
      await audio.play();
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (!isAbort) throw err;
      // Chromium often throws transient AbortError right after load/seek; wait briefly and retry once
      await new Promise((r) => window.setTimeout(r, 55));
      if (audio.readyState < 2) {
        await this.waitForMediaReady(audio, 4000).catch(() => {});
      }
      await audio.play();
    }
  }

  private waitForMediaReady(audio: HTMLAudioElement, timeoutMs = 9000): Promise<void> {
    if (audio.readyState >= 2 && !audio.error) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let done = false;
      const cleanup = () => {
        audio.removeEventListener('canplay', onReady);
        audio.removeEventListener('loadeddata', onReady);
        audio.removeEventListener('error', onErr);
        window.clearTimeout(timer);
      };
      const onReady = () => {
        if (done) return;
        done = true;
        cleanup();
        resolve();
      };
      const onErr = () => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error('Failed to load isolated stem audio file.'));
      };
      const timer = window.setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error('Timed out loading isolated stem audio.'));
      }, timeoutMs);
      audio.addEventListener('canplay', onReady, { once: true });
      audio.addEventListener('loadeddata', onReady, { once: true });
      audio.addEventListener('error', onErr, { once: true });
    });
  }

  private seekMediaExact(audio: HTMLAudioElement, targetSec: number): Promise<void> {
    const clamped = this.clampToMediaDuration(audio, targetSec);
    if (Math.abs(audio.currentTime - clamped) < 0.015 && !audio.seeking) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        audio.removeEventListener('seeked', finish);
        audio.removeEventListener('canplay', finish);
        window.clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(finish, 900);
      audio.addEventListener('seeked', finish, { once: true });
      try {
        audio.currentTime = clamped;
      } catch {
        finish();
      }
    });
  }

  /**
   * Recover cleanly back onto the primary single-track deck if a stem swap fails,
   * ensuring playback is never stuck muted or frozen.
   */
  private recoverToActiveDeckAfterStemError(intendedPlaying: boolean, fallbackPos: number): void {
    const activeDeck = this.getActiveDeck();
    const now = this.ctx?.currentTime ?? 0;
    this.stopStemSyncGuard();
    this.stopVocalGateMonitor();
    this.stemsActive = false;
    this.stemTrackId = null;
    this.loadedStemVocalsUrl = null;
    this.loadedStemInstUrl = null;
    this.stemVocalsAudio.pause();
    this.stemInstAudio.pause();
    if (this.ctx && this.stemBusGain) {
      this.safeSetValue(this.stemBusGain.gain, 0, now);
    }
    if (this.ctx && activeDeck.gain) {
      this.safeSetValue(activeDeck.gain.gain, 1, now);
    }
    if (activeDeck.loadedUrl) {
      if (Number.isFinite(fallbackPos) && fallbackPos > 0) {
        try {
          const dur = Number.isFinite(activeDeck.audio.duration) ? activeDeck.audio.duration : fallbackPos;
          activeDeck.audio.currentTime = Math.max(0, Math.min(dur > 0.1 ? dur - 0.05 : fallbackPos, fallbackPos));
        } catch {
          // ignore
        }
      }
      if (intendedPlaying && activeDeck.audio.paused) {
        void activeDeck.audio.play().catch(() => {});
      }
    }
  }

  /**
   * Seamlessly hot-swaps the currently playing track onto the millisecond-synchronized
   * dual-stem Web Audio graph (Vocals GainNode + Instrumental GainNode) without stutter.
   */
  public async enableStemsForCurrentTrack(
    trackId: string,
    vocalsUrl: string,
    instrumentalUrl: string,
    vocalLevel = 1.0,
    instLevel = 1.0
  ): Promise<boolean> {
    const ctx = this.ensureGraph();
    if (ctx.state !== 'running') {
      await ctx.resume().catch(() => {});
    }

    const token = ++this.stemSwapToken;
    this.stemVocalLevel = Number.isFinite(vocalLevel) ? Math.max(0, Math.min(1, vocalLevel)) : 1.0;
    this.stemInstLevel = Number.isFinite(instLevel) ? Math.max(0, Math.min(1, instLevel)) : 1.0;

    // If already active for this exact track AND identical stem URLs, just update stem gains
    if (
      !this.stemSwapInFlight &&
      this.stemsActive &&
      this.stemTrackId === trackId &&
      this.loadedStemVocalsUrl === vocalsUrl &&
      this.loadedStemInstUrl === instrumentalUrl &&
      Boolean(this.stemInstAudio.getAttribute('src')) &&
      !this.stemInstAudio.error &&
      !this.stemVocalsAudio.error
    ) {
      if (this.stemBusGain) {
        this.safeSetTarget(this.stemBusGain.gain, 1, ctx.currentTime, 0.015);
      }
      this.setStemMix(this.stemVocalLevel, this.stemInstLevel);
      this.applyVocalCleanerToNodes();
      // Self-heal if vocals element drifted into paused state while instrumental is playing
      if (!this.stemInstAudio.paused && this.stemVocalsAudio.paused) {
        const clamped = this.clampToMediaDuration(this.stemVocalsAudio, this.stemInstAudio.currentTime || 0);
        try {
          this.stemVocalsAudio.currentTime = clamped;
        } catch {
          // ignore
        }
        void this.playMediaReliable(this.stemVocalsAudio).catch(() => {});
      }
      return true;
    }

    // Fast vocals-only live hot-swap (e.g. toggling AI De-Reverb vocals_dry.flac <-> vocals.flac
    // without touching or interrupting the instrumental clock!)
    if (
      !this.stemSwapInFlight &&
      this.stemsActive &&
      this.stemTrackId === trackId &&
      this.loadedStemInstUrl === instrumentalUrl &&
      this.loadedStemVocalsUrl !== vocalsUrl &&
      Boolean(this.stemInstAudio.getAttribute('src')) &&
      !this.stemInstAudio.error
    ) {
      const prevVocalsUrl = this.loadedStemVocalsUrl;
      const wasPlaying = !this.stemInstAudio.paused;
      this.stemSwapInFlight = true;
      this.stemSwapIntendedPlaying = wasPlaying;
      this.stemSwapCapturedPos = this.stemInstAudio.currentTime || 0;

      try {
        const nowFade = ctx.currentTime;
        if (this.stemVocalsGain) {
          this.safeSetTarget(this.stemVocalsGain.gain, 0.0001, nowFade, 0.012);
        }

        this.stemVocalsAudio.pause();
        this.stemVocalsAudio.src = vocalsUrl;
        this.applyDeckPlaybackRate(this.stemVocalsAudio);
        this.stemVocalsAudio.load();
        await this.waitForMediaReady(this.stemVocalsAudio);
        if (token !== this.stemSwapToken) return false;

        const currentPos = this.stemInstAudio.currentTime || this.stemSwapCapturedPos || 0;
        await this.seekMediaExact(this.stemVocalsAudio, currentPos);
        if (token !== this.stemSwapToken) return false;

        const shouldPlayNow = this.stemSwapIntendedPlaying ?? (wasPlaying || !this.stemInstAudio.paused);
        if (shouldPlayNow || !this.stemInstAudio.paused) {
          const liveTarget = this.clampToMediaDuration(this.stemVocalsAudio, this.stemInstAudio.currentTime || currentPos);
          if (Math.abs(this.stemVocalsAudio.currentTime - liveTarget) > 0.06) {
            await this.seekMediaExact(this.stemVocalsAudio, liveTarget);
          }
          if (token !== this.stemSwapToken) return false;
          await this.playMediaReliable(this.stemVocalsAudio).catch(() => {});
        }
        this.loadedStemVocalsUrl = vocalsUrl;
        if (this.stemVocalsGain) {
          this.safeSetTarget(this.stemVocalsGain.gain, this.stemVocalLevel, ctx.currentTime, 0.015);
        }
        if (this.stemBusGain) {
          this.safeSetTarget(this.stemBusGain.gain, 1, ctx.currentTime, 0.015);
        }
        this.applyVocalCleanerToNodes();
        return true;
      } catch {
        // Restore previous vocals stem or unmute gain so playback never dies on hot-swap error
        if (token === this.stemSwapToken) {
          if (prevVocalsUrl) {
            try {
              this.stemVocalsAudio.src = prevVocalsUrl;
              this.applyDeckPlaybackRate(this.stemVocalsAudio);
              this.stemVocalsAudio.load();
              await this.waitForMediaReady(this.stemVocalsAudio, 4000);
              const pos = this.clampToMediaDuration(this.stemVocalsAudio, this.stemInstAudio.currentTime || 0);
              await this.seekMediaExact(this.stemVocalsAudio, pos);
              if (!this.stemInstAudio.paused) {
                await this.playMediaReliable(this.stemVocalsAudio).catch(() => {});
              }
              this.loadedStemVocalsUrl = prevVocalsUrl;
            } catch {
              // keep instrumental playing
            }
          }
          if (this.stemVocalsGain) {
            this.safeSetTarget(this.stemVocalsGain.gain, this.stemVocalLevel, ctx.currentTime, 0.015);
          }
          if (this.stemBusGain) {
            this.safeSetTarget(this.stemBusGain.gain, 1, ctx.currentTime, 0.015);
          }
        }
        return false;
      } finally {
        if (token === this.stemSwapToken) {
          this.stemSwapInFlight = false;
          this.stemSwapIntendedPlaying = null;
          this.stemSwapCapturedPos = null;
        }
      }
    }

    // Switching quality variants (e.g. Balanced -> Studio Max) or activating from single deck.
    // Latch intendedPlaying & capturedPos if another swap was already mid-flight so rapid clicks
    // never misread a temporarily paused stem element as "user paused"!
    const swappingBetweenStemVariants = this.stemsActive && this.stemTrackId === trackId;
    const refClockAudio = swappingBetweenStemVariants ? this.stemInstAudio : this.getActiveDeck().audio;
    const wasPlaying =
      this.stemSwapInFlight && this.stemSwapIntendedPlaying !== null
        ? this.stemSwapIntendedPlaying
        : !refClockAudio.paused;
    const capturedPos =
      this.stemSwapInFlight && this.stemSwapCapturedPos !== null
        ? this.stemSwapCapturedPos
        : refClockAudio.currentTime || 0;

    this.stemSwapInFlight = true;
    this.stemSwapIntendedPlaying = wasPlaying;
    this.stemSwapCapturedPos = capturedPos;

    try {
      if (swappingBetweenStemVariants && this.stemBusGain) {
        this.safeSetTarget(this.stemBusGain.gain, 0.0001, ctx.currentTime, 0.012);
      }

      // Prepare both stem elements in the background while original track keeps playing uninterrupted
      this.stopStemSyncGuard();
      this.stemVocalsAudio.pause();
      this.stemInstAudio.pause();
      this.stemVocalsAudio.src = vocalsUrl;
      this.stemInstAudio.src = instrumentalUrl;
      this.applyDeckPlaybackRate(this.stemVocalsAudio);
      this.applyDeckPlaybackRate(this.stemInstAudio);
      this.stemVocalsAudio.load();
      this.stemInstAudio.load();

      await Promise.all([
        this.waitForMediaReady(this.stemVocalsAudio),
        this.waitForMediaReady(this.stemInstAudio),
      ]);

      if (token !== this.stemSwapToken) return false;

      const activeDeck = this.getActiveDeck();
      const rate = this.getTargetPlaybackRate();
      const initialPos = swappingBetweenStemVariants
        ? capturedPos
        : !activeDeck.audio.paused && activeDeck.audio.currentTime > 0
          ? activeDeck.audio.currentTime
          : capturedPos;
      const perfBeforeSeek = performance.now();

      await Promise.all([
        this.seekMediaExact(this.stemVocalsAudio, initialPos),
        this.seekMediaExact(this.stemInstAudio, initialPos),
      ]);

      if (token !== this.stemSwapToken) return false;

      // Honour any user play/pause click that occurred while stems were loading
      const shouldPlay = this.stemSwapIntendedPlaying ?? wasPlaying;

      // Set requested stem mix levels before bringing stem bus up
      const now = ctx.currentTime;
      if (this.stemVocalsGain && this.stemInstGain && this.stemBusGain) {
        this.safeSetValue(this.stemVocalsGain.gain, this.stemVocalLevel, now);
        this.safeSetValue(this.stemInstGain.gain, this.stemInstLevel, now);
        this.safeSetValue(this.stemBusGain.gain, shouldPlay ? 0.0001 : 1, now);
      }

      if (shouldPlay) {
        // Compensate for elapsed seek time only if drift is noticeable; avoid unnecessary re-seek right before play()
        const elapsedSec = ((performance.now() - perfBeforeSeek) / 1000) * rate;
        const rawLivePos = swappingBetweenStemVariants
          ? initialPos + elapsedSec
          : !activeDeck.audio.paused && activeDeck.audio.currentTime > 0
            ? activeDeck.audio.currentTime
            : initialPos + elapsedSec;

        const instTarget = this.clampToMediaDuration(this.stemInstAudio, rawLivePos);
        const voxTarget = this.clampToMediaDuration(this.stemVocalsAudio, rawLivePos);

        const reseeks: Promise<void>[] = [];
        if (Math.abs(this.stemInstAudio.currentTime - instTarget) > 0.08) {
          reseeks.push(this.seekMediaExact(this.stemInstAudio, instTarget));
        }
        if (Math.abs(this.stemVocalsAudio.currentTime - voxTarget) > 0.08) {
          reseeks.push(this.seekMediaExact(this.stemVocalsAudio, voxTarget));
        }
        if (reseeks.length > 0) {
          await Promise.all(reseeks);
          if (token !== this.stemSwapToken) return false;
        }

        await Promise.all([
          this.playMediaReliable(this.stemInstAudio),
          this.playMediaReliable(this.stemVocalsAudio).catch(() => {}),
        ]);

        if (token !== this.stemSwapToken) {
          this.stemInstAudio.pause();
          this.stemVocalsAudio.pause();
          return false;
        }

        // Only nudge vocals if noticeably out of sync after lock
        if (Math.abs(this.stemVocalsAudio.currentTime - this.stemInstAudio.currentTime) > 0.045) {
          try {
            this.stemVocalsAudio.currentTime = this.clampToMediaDuration(
              this.stemVocalsAudio,
              this.stemInstAudio.currentTime
            );
          } catch {
            // ignore
          }
        }

        const swapNow = ctx.currentTime;
        this.stemsActive = true;
        this.stemTrackId = trackId;
        this.loadedStemVocalsUrl = vocalsUrl;
        this.loadedStemInstUrl = instrumentalUrl;
        this.startStemSyncGuard();
        this.applyVocalCleanerToNodes();

        // 25ms click-free handoff from single deck (or prior stem variant) to dual-stem bus
        if (!swappingBetweenStemVariants && activeDeck.gain) {
          this.safeSetValue(activeDeck.gain.gain, 1, swapNow);
          activeDeck.gain.gain.linearRampToValueAtTime(0.0001, swapNow + 0.025);
        }
        if (this.stemBusGain) {
          this.safeSetValue(this.stemBusGain.gain, 0.0001, swapNow);
          this.stemBusGain.gain.linearRampToValueAtTime(1, swapNow + 0.025);
        }

        if (!swappingBetweenStemVariants) {
          window.setTimeout(() => {
            if (token === this.stemSwapToken && this.stemsActive && this.stemTrackId === trackId) {
              activeDeck.audio.pause();
            }
          }, 36);
        }

        this.emitClock('play', this.stemInstAudio.currentTime || instTarget, rate);
        this.callbacks.onPlayStateChange?.(true);
      } else {
        this.stemsActive = true;
        this.stemTrackId = trackId;
        this.loadedStemVocalsUrl = vocalsUrl;
        this.loadedStemInstUrl = instrumentalUrl;
        this.applyVocalCleanerToNodes();
        if (activeDeck.gain) {
          this.safeSetValue(activeDeck.gain.gain, 0, now);
        }
        if (this.stemBusGain) {
          this.safeSetValue(this.stemBusGain.gain, 1, now);
        }
        this.emitClock('pause', this.stemInstAudio.currentTime || initialPos, rate);
      }

      return true;
    } catch (err) {
      if (token === this.stemSwapToken) {
        const shouldRecoverPlaying = this.stemSwapIntendedPlaying ?? wasPlaying;
        this.recoverToActiveDeckAfterStemError(shouldRecoverPlaying, capturedPos);
        this.callbacks.onError?.(
          err instanceof Error ? err.message : 'Unable to switch vocal stems; reverted to original track.'
        );
      }
      return false;
    } finally {
      if (token === this.stemSwapToken) {
        this.stemSwapInFlight = false;
        this.stemSwapIntendedPlaying = null;
        this.stemSwapCapturedPos = null;
      }
    }
  }

  public setStemMix(vocalLevel: number, instLevel: number): void {
    this.stemVocalLevel = Number.isFinite(vocalLevel) ? Math.max(0, Math.min(1, vocalLevel)) : 1.0;
    this.stemInstLevel = Number.isFinite(instLevel) ? Math.max(0, Math.min(1, instLevel)) : 1.0;
    if (!this.ctx || !this.stemVocalsGain || !this.stemInstGain) return;
    if (this.ctx.state !== 'running') {
      void this.ctx.resume().catch(() => {});
    }
    const now = this.ctx.currentTime;
    this.safeSetTarget(this.stemVocalsGain.gain, this.stemVocalLevel, now, 0.015);
    this.safeSetTarget(this.stemInstGain.gain, this.stemInstLevel, now, 0.015);
    if (this.stemsActive && !this.stemSwapInFlight && this.stemBusGain) {
      this.safeSetTarget(this.stemBusGain.gain, 1, now, 0.015);
    }
    this.applyVocalCleanerToNodes();
  }

  public isStemsActive(): boolean {
    return this.stemsActive;
  }

  public isStemSwapInFlight(): boolean {
    return this.stemSwapInFlight;
  }

  public disableStems(unloadElements = false): void {
    this.stemSwapToken++;
    this.stemSwapInFlight = false;
    this.stemSwapIntendedPlaying = null;
    this.stemSwapCapturedPos = null;
    this.stopStemSyncGuard();
    this.stopVocalGateMonitor();
    this.stemsActive = false;
    this.stemTrackId = null;
    this.loadedStemVocalsUrl = null;
    this.loadedStemInstUrl = null;
    this.stemVocalsAudio.pause();
    this.stemInstAudio.pause();
    // Avoid repeated removeAttribute('src') + load() on active MediaElementAudioSourceNode elements
    // during track switches (which can stall Chromium's Linux audio pipeline); unload only on full stop/GC.
    if (unloadElements) {
      if (this.stemVocalsAudio.getAttribute('src')) {
        this.stemVocalsAudio.removeAttribute('src');
        this.stemVocalsAudio.load();
      }
      if (this.stemInstAudio.getAttribute('src')) {
        this.stemInstAudio.removeAttribute('src');
        this.stemInstAudio.load();
      }
    }
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.stemBusGain) {
        this.safeSetTarget(this.stemBusGain.gain, 0, now, CLICK_FREE_RAMP_SEC * 0.5);
      }
      const activeDeck = this.getActiveDeck();
      if (activeDeck.gain && activeDeck.loadedUrl) {
        this.safeSetTarget(activeDeck.gain.gain, 1, now, CLICK_FREE_RAMP_SEC * 0.5);
      }
    }
  }

  private getTargetPlaybackRate(): number {
    if (this.studioFx.nightcoreEnabled) {
      return Math.max(1.05, Math.min(1.35, this.studioFx.nightcoreSpeed));
    }
    return this.slowedReverb.enabled ? Math.max(0.5, Math.min(1.25, this.slowedReverb.speed)) : 1.0;
  }

  // Note: toggling `preservesPitch` at weird moments on huge streams can make
  // Chromium briefly sound like it's chewing a thrift-store cassette tape.
  // Keep `playbackRate` applied before flipping the vendor-prefixed flag, and
  // remember: `preservesPitch = false` turns Slowed+Reverb into genuine vinyl
  // drop while `true` keeps vocals natural (until you push past 0.70x and
  // start summoning haunted underwater demons).
  private applyDeckPlaybackRate(audio: HTMLAudioElement): void {
    const rate = this.getTargetPlaybackRate();
    audio.playbackRate = rate;
    const preservesPitch = this.studioFx.nightcoreEnabled
      ? !this.studioFx.nightcorePitchShift
      : this.slowedReverb.enabled
        ? !this.slowedReverb.tapePitchShift
        : true;
    audio.preservesPitch = preservesPitch;
    (audio as HTMLAudioElement & { mozPreservesPitch?: boolean; webkitPreservesPitch?: boolean }).webkitPreservesPitch = preservesPitch;
  }

  private applyEqToNodes(): void {
    if (
      !this.ctx ||
      !this.preampNode ||
      !this.eqBypassGain ||
      !this.eqWetGain ||
      !this.postEqBus ||
      !this.bassBoostNode ||
      !this.softLimiterNode ||
      !this.pannerNode
    ) {
      return;
    }
    const now = this.ctx.currentTime;

    // Preamp ALWAYS applies (even when 10-band EQ is bypassed) so -5 dB headroom stays intact
    // Decibels are logarithmic, human ears are weird, and digital full scale
    // has ZERO chill past 0 dBFS. Preamp headroom stops a +10dB bass boost
    // from turning snare hits into square-wave chainsaw audio.
    const preampLinear = computeEffectivePreampLinear(this.eqConfig);
    this.safeSetTarget(this.preampNode.gain, preampLinear, now, DSP_PARAM_TC_SEC);

    const bypassEq = isEqFlatOrBypassed(this.eqConfig);
    if (bypassEq) {
      this.eqNodes.forEach((filter) => {
        this.safeSetTarget(filter.gain, 0, now, DSP_PARAM_TC_SEC);
      });
      this.safeSetTarget(this.bassBoostNode.gain, 0, now, DSP_PARAM_TC_SEC);
      this.safeSetTarget(this.eqBypassGain.gain, 1, now, CLICK_FREE_RAMP_SEC);
      this.safeSetTarget(this.eqWetGain.gain, 0, now, CLICK_FREE_RAMP_SEC);
      if (this.eqChainConnected && this.eqDisconnectTimer === null) {
        this.eqDisconnectTimer = window.setTimeout(() => {
          this.eqDisconnectTimer = null;
          if (!isEqFlatOrBypassed(this.eqConfig) || !this.eqChainConnected) return;
          if (this.preampNode && this.eqNodes[0] && this.eqWetGain && this.postEqBus) {
            try {
              this.preampNode.disconnect(this.eqNodes[0]);
            } catch {
              // ignore
            }
            try {
              this.eqWetGain.disconnect(this.postEqBus);
            } catch {
              // ignore
            }
            this.eqChainConnected = false;
          }
        }, 70);
      }
    } else {
      if (this.eqDisconnectTimer !== null) {
        window.clearTimeout(this.eqDisconnectTimer);
        this.eqDisconnectTimer = null;
      }
      if (!this.eqChainConnected && this.eqNodes[0]) {
        this.preampNode.connect(this.eqNodes[0]);
        this.eqWetGain.connect(this.postEqBus);
        this.eqChainConnected = true;
      }
      this.eqNodes.forEach((filter, idx) => {
        const gainDb = this.eqConfig.bandsDb[idx] ?? 0;
        this.safeSetTarget(filter.gain, Number.isFinite(gainDb) ? Math.max(-12, Math.min(12, gainDb)) : 0, now, DSP_PARAM_TC_SEC);
      });
      const bassDb = Number.isFinite(this.eqConfig.bassBoostDb) ? Math.max(-6, Math.min(12, this.eqConfig.bassBoostDb)) : 0;
      this.safeSetTarget(this.bassBoostNode.gain, bassDb, now, DSP_PARAM_TC_SEC);
      this.safeSetTarget(this.eqWetGain.gain, 1, now, CLICK_FREE_RAMP_SEC);
      this.safeSetTarget(this.eqBypassGain.gain, 0, now, CLICK_FREE_RAMP_SEC);
    }

    // ReplayGain LUFS loudness gain + Unity-Gain Soft-Knee Peak Ceiling (zero automatic makeup gain)
    this.applyLoudnessNormToNode();
    const usePeakCeiling = Boolean(this.eqConfig.limiterEnabled || this.eqConfig.replayGainEnabled);
    const targetCurve = usePeakCeiling ? this.softCeilingCurve : null;
    if (this.softLimiterNode.curve !== targetCurve) {
      this.softLimiterNode.curve = targetCurve;
    }

    const basePan = this.studioFx.spatial8DEnabled ? 0 : Math.max(-1, Math.min(1, this.eqConfig.stereoPan));
    this.safeSetTarget(this.pannerNode.pan, basePan, now, DSP_PARAM_TC_SEC);
  }

  private getEffectiveWetMix(): number {
    const hall = Math.max(0, Math.min(1, this.eqConfig.concertHallReverb));
    const sr = this.slowedReverb.enabled ? Math.max(0, Math.min(1, this.slowedReverb.wetMix)) : 0;
    const spatial = this.studioFx.spatial8DEnabled ? 0.16 : 0;
    return Math.min(1, Math.max(hall, sr, spatial) + Math.min(hall, sr) * 0.25);
  }

  private applyReverbToNodes(boostWet?: number): void {
    this.applyDeckPlaybackRate(this.deckA.audio);
    this.applyDeckPlaybackRate(this.deckB.audio);
    this.applyDeckPlaybackRate(this.stemVocalsAudio);
    this.applyDeckPlaybackRate(this.stemInstAudio);

    if (!this.ctx || !this.softLimiterNode || !this.dryGain || !this.wetGain || !this.convolverNode || !this.pannerNode) {
      return;
    }
    const now = this.ctx.currentTime;
    const wet = boostWet !== undefined ? Math.max(0, Math.min(1, boostWet)) : this.getEffectiveWetMix();

    if (wet <= 0.001) {
      this.safeSetTarget(this.dryGain.gain, 1.0, now, 0.03);
      this.safeSetTarget(this.wetGain.gain, 0.0, now, 0.03);
      if (this.convolverConnected && this.convolverDisconnectTimer === null) {
        this.convolverDisconnectTimer = window.setTimeout(() => {
          this.convolverDisconnectTimer = null;
          if (this.getEffectiveWetMix() > 0.001 || !this.convolverConnected) return;
          if (this.softLimiterNode && this.convolverNode && this.wetGain && this.pannerNode) {
            try {
              this.softLimiterNode.disconnect(this.convolverNode);
            } catch {
              // ignore
            }
            try {
              this.convolverNode.disconnect(this.wetGain);
            } catch {
              // ignore
            }
            try {
              this.wetGain.disconnect(this.pannerNode);
            } catch {
              // ignore
            }
            this.convolverConnected = false;
          }
        }, 160);
      }
      return;
    }

    if (this.convolverDisconnectTimer !== null) {
      window.clearTimeout(this.convolverDisconnectTimer);
      this.convolverDisconnectTimer = null;
    }

    const decay = this.slowedReverb.enabled ? this.slowedReverb.decay : Math.max(2.2, 1.4 + wet * 3.4);
    const impulse = getSyntheticImpulseResponse(this.ctx, decay);
    if (this.convolverNode.buffer !== impulse) {
      // Briefly duck wet gain before swapping convolver buffer to prevent impulse swap clicks
      this.safeSetValue(this.wetGain.gain, 0.0001, now);
      this.convolverNode.buffer = impulse;
    }

    if (!this.convolverConnected) {
      this.softLimiterNode.connect(this.convolverNode);
      this.convolverNode.connect(this.wetGain);
      this.wetGain.connect(this.pannerNode);
      this.convolverConnected = true;
    }

    const dryLevel = Math.cos(wet * Math.PI * 0.42);
    const wetLevel = Math.sin(wet * Math.PI * 0.5) * 0.92;
    this.safeSetTarget(this.dryGain.gain, dryLevel, now, 0.04);
    this.safeSetTarget(this.wetGain.gain, wetLevel, now, 0.04);
  }

  private applyStudioFxToNodes(): void {
    this.applyDeckPlaybackRate(this.deckA.audio);
    this.applyDeckPlaybackRate(this.deckB.audio);
    this.applyDeckPlaybackRate(this.stemVocalsAudio);
    this.applyDeckPlaybackRate(this.stemInstAudio);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    // 1. Dynamic True-Bypass Vinyl / Cassette Lo-Fi
    if (
      this.postEqBus &&
      this.lofiBypassGain &&
      this.lofiWetGain &&
      this.postLofiBus &&
      this.lofiHighPass &&
      this.lofiLowPass &&
      this.lofiShaper &&
      this.lofiNoiseGain
    ) {
      if (this.studioFx.lofiEnabled) {
        if (this.lofiDisconnectTimer !== null) {
          window.clearTimeout(this.lofiDisconnectTimer);
          this.lofiDisconnectTimer = null;
        }
        if (!this.lofiChainConnected) {
          this.postEqBus.connect(this.lofiHighPass);
          this.lofiWetGain.connect(this.postLofiBus);
          this.lofiChainConnected = true;
        }
        const w = Math.max(0, Math.min(1, this.studioFx.lofiWarmth));
        this.safeSetTarget(this.lofiHighPass.frequency, 45 + w * 210, now, 0.03);
        this.safeSetTarget(this.lofiLowPass.frequency, 14000 - w * 10200, now, 0.03);
        this.safeSetTarget(this.lofiLowPass.Q, 0.85, now, 0.03);
        this.lofiShaper.oversample = '2x';
        this.lofiShaper.curve = createTapeSaturationCurve(w * 0.65);
        this.safeSetTarget(this.lofiWetGain.gain, 1, now, CLICK_FREE_RAMP_SEC);
        this.safeSetTarget(this.lofiBypassGain.gain, 0, now, CLICK_FREE_RAMP_SEC);

        const playingNow = !this.getMasterAudio().paused;
        const crackleTarget = playingNow ? Math.max(0, Math.min(0.45, this.studioFx.lofiCrackle)) * 0.35 : 0;
        if (crackleTarget > 0.001) {
          this.ensureLofiNoiseRunning();
          this.safeSetTarget(this.lofiNoiseGain.gain, crackleTarget, now, 0.05);
        } else {
          this.safeSetTarget(this.lofiNoiseGain.gain, 0, now, 0.03);
          this.stopLofiNoiseSource();
        }
      } else {
        this.safeSetTarget(this.lofiBypassGain.gain, 1, now, CLICK_FREE_RAMP_SEC);
        this.safeSetTarget(this.lofiWetGain.gain, 0, now, CLICK_FREE_RAMP_SEC);
        this.safeSetTarget(this.lofiNoiseGain.gain, 0, now, 0.02);
        if ((this.lofiChainConnected || this.lofiNoiseSource) && this.lofiDisconnectTimer === null) {
          this.lofiDisconnectTimer = window.setTimeout(() => {
            this.lofiDisconnectTimer = null;
            if (this.studioFx.lofiEnabled) return;
            this.stopLofiNoiseSource();
            if (this.lofiShaper) {
              this.lofiShaper.curve = null;
              this.lofiShaper.oversample = 'none';
            }
            if (this.lofiChainConnected && this.postEqBus && this.lofiHighPass && this.lofiWetGain && this.postLofiBus) {
              try {
                this.postEqBus.disconnect(this.lofiHighPass);
              } catch {
                // ignore
              }
              try {
                this.lofiWetGain.disconnect(this.postLofiBus);
              } catch {
                // ignore
              }
              this.lofiChainConnected = false;
            }
          }, 70);
        }
      }
    }

    // 2. On-Demand 8D Spatial Orbit LFO
    if (this.spatialLfoGain && this.pannerNode) {
      if (this.studioFx.spatial8DEnabled) {
        this.ensureSpatialLfoRunning();
        this.safeSetTarget(this.pannerNode.pan, 0, now, 0.04);
        if (this.spatialLfo) {
          this.safeSetTarget(
            this.spatialLfo.frequency,
            Math.max(0.05, Math.min(0.5, this.studioFx.spatial8DSpeed)),
            now,
            0.04
          );
        }
        this.safeSetTarget(
          this.spatialLfoGain.gain,
          Math.max(0, Math.min(0.92, this.studioFx.spatial8DDepth)),
          now,
          0.05
        );
      } else {
        this.safeSetTarget(this.spatialLfoGain.gain, 0, now, 0.03);
        this.safeSetTarget(this.pannerNode.pan, Math.max(-1, Math.min(1, this.eqConfig.stereoPan)), now, 0.04);
        this.scheduleStopSpatialLfo();
      }
    }
  }

  private resetDeckFilter(deck: DeckSlot): void {
    if (deck.filter && this.ctx) {
      deck.filter.frequency.cancelScheduledValues(this.ctx.currentTime);
      deck.filter.frequency.setValueAtTime(20000, this.ctx.currentTime);
      deck.filter.Q.setValueAtTime(1.0, this.ctx.currentTime);
    }
  }

  private clearPendingTransportFades(): void {
    this.transportToken++;
    if (this.pauseFadeTimer !== null) {
      window.clearTimeout(this.pauseFadeTimer);
      this.pauseFadeTimer = null;
    }
    if (this.seekFadeTimer !== null) {
      window.clearTimeout(this.seekFadeTimer);
      this.seekFadeTimer = null;
    }
  }

  public async loadAndPlay(url: string, startPosition = 0, allowTransition = false): Promise<void> {
    const ctx = this.ensureGraph();
    if (ctx.state !== 'running') {
      await ctx.resume().catch(() => {});
    }
    this.clearPendingTransportFades();
    const myLoadToken = ++this.loadToken;

    const wasStems = this.stemsActive;
    const stemsWerePlaying = wasStems && !this.stemInstAudio.paused;

    const canTransitionFromStems =
      stemsWerePlaying &&
      !this.stemSwapInFlight &&
      allowTransition &&
      this.transitionStyle !== 'gapless' &&
      this.transitionLengthSec > 0;

    if (canTransitionFromStems) {
      if (this.transportGain) this.safeSetTarget(this.transportGain.gain, 1, ctx.currentTime, CLICK_FREE_RAMP_SEC);
      await this.transitionFromStemsTo(url, startPosition);
      return;
    }

    // ALWAYS cancel any active or in-flight stem swap so a slow stem load from the
    // previous track can NEVER hijack, mute, or pause the newly loaded track!
    if (wasStems || this.stemSwapInFlight || this.loadedStemInstUrl || this.loadedStemVocalsUrl) {
      this.disableStems(false);
    }

    const canTransition =
      !wasStems &&
      allowTransition &&
      this.transitionStyle !== 'gapless' &&
      this.transitionLengthSec > 0 &&
      Boolean(this.getActiveDeck().loadedUrl) &&
      !this.getActiveDeck().audio.paused;

    if (canTransition) {
      if (this.transportGain) this.safeSetTarget(this.transportGain.gain, 1, ctx.currentTime, CLICK_FREE_RAMP_SEC);
      await this.transitionTo(url, startPosition);
      return;
    }

    this.cancelTransition();
    const active = this.getActiveDeck();
    const inactive = this.getInactiveDeck();

    // Short 12ms click-free fade-out before hard track cut when switching mid-playback
    if (!active.audio.paused && this.transportGain && ctx.state === 'running') {
      const fadeNow = ctx.currentTime;
      this.safeCancelParam(this.transportGain.gain, fadeNow);
      this.transportGain.gain.linearRampToValueAtTime(0.0001, fadeNow + 0.012);
      await new Promise((r) => window.setTimeout(r, 15));
      if (myLoadToken !== this.loadToken || this.disposed) return;
    }

    this.unloadDeck(inactive);
    this.resetDeckFilter(active);
    this.resetDeckFilter(inactive);
    const now = ctx.currentTime;
    if (this.stemBusGain) {
      this.safeSetValue(this.stemBusGain.gain, 0, now);
    }
    if (inactive.gain) {
      this.safeSetValue(inactive.gain.gain, 0, now);
    }
    if (active.gain) {
      this.safeSetValue(active.gain.gain, 1, now);
    }
    if (this.transportGain) {
      this.safeSetValue(this.transportGain.gain, 0.0001, now);
    }

    active.audio.pause();
    active.audio.src = url;
    active.loadedUrl = url;
    this.silenceMachine.reset();
    this.applyDeckPlaybackRate(active.audio);
    this.applyReverbToNodes();
    active.audio.load();
    this.emitClock('load', startPosition, this.getTargetPlaybackRate());

    if (startPosition > 0) {
      active.audio.addEventListener(
        'loadedmetadata',
        () => {
          active.audio.currentTime = Math.min(startPosition, Math.max(0, (active.audio.duration || startPosition) - 0.1));
        },
        { once: true }
      );
    }

    try {
      await this.playMediaReliable(active.audio);
      if (myLoadToken !== this.loadToken || this.disposed) return;
      if (this.transportGain && this.ctx) {
        const playNow = this.ctx.currentTime;
        this.safeCancelParam(this.transportGain.gain, playNow);
        this.transportGain.gain.linearRampToValueAtTime(1, playNow + CLICK_FREE_RAMP_SEC);
      }
    } catch (err) {
      if (this.transportGain && this.ctx) {
        this.safeSetTarget(this.transportGain.gain, 1, this.ctx.currentTime, CLICK_FREE_RAMP_SEC);
      }
      // Yes, `media.play()` rejects with AbortError whenever the user clicks
      // Next before the previous promise resolves. No, that is not a real crash.
      // Swallow AbortError quietly; log actual decode failures loudly.
      if (err instanceof DOMException && err.name === 'AbortError') return;
      this.callbacks.onError?.(err instanceof Error ? err.message : 'Playback failed');
    }
  }

  public async loadPaused(url: string, startPosition = 0): Promise<void> {
    if (this.stemsActive || this.stemSwapInFlight || this.loadedStemInstUrl || this.loadedStemVocalsUrl) {
      this.disableStems(false);
    }
    this.cancelTransition();

    const active = this.getActiveDeck();
    const inactive = this.getInactiveDeck();
    this.unloadDeck(inactive);

    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.resetDeckFilter(active);
      this.resetDeckFilter(inactive);
      if (this.stemBusGain) {
        this.safeSetValue(this.stemBusGain.gain, 0, now);
      }
      if (inactive.gain) {
        this.safeSetValue(inactive.gain.gain, 0, now);
      }
      if (active.gain) {
        this.safeSetValue(active.gain.gain, 1, now);
      }
    }

    active.audio.pause();
    active.audio.src = url;
    active.loadedUrl = url;
    this.silenceMachine.reset();
    this.applyDeckPlaybackRate(active.audio);
    active.audio.load();
    this.emitClock('load', Math.max(0, startPosition), this.getTargetPlaybackRate());

    if (startPosition > 0) {
      const targetPos = Math.max(0, startPosition);
      active.audio.addEventListener(
        'loadedmetadata',
        () => {
          const maxPos = Math.max(0, (active.audio.duration || targetPos) - 0.1);
          active.audio.currentTime = Math.min(targetPos, maxPos);
          this.emitClock('seeked', active.audio.currentTime, this.getTargetPlaybackRate());
        },
        { once: true }
      );
    }
  }

  private async transitionFromStemsTo(nextUrl: string, startPosition = 0): Promise<void> {
    const ctx = this.ensureGraph();
    this.cancelTransition();
    const txToken = ++this.transitionToken;

    const incoming = this.getActiveDeck();
    const inactive = this.getInactiveDeck();
    this.unloadDeck(inactive);
    if (inactive.gain) {
      this.safeSetValue(inactive.gain.gain, 0, ctx.currentTime);
    }

    const durSec = Math.max(0.5, Math.min(12, this.transitionLengthSec));
    const { fadeIn, fadeOut } = createEqualPowerCurves(128);

    // Detach stem clock events immediately so incoming deck owns UI progress
    this.stemsActive = false;
    this.stemTrackId = null;
    this.loadedStemVocalsUrl = null;
    this.loadedStemInstUrl = null;
    this.stopStemSyncGuard();
    this.stopVocalGateMonitor();

    incoming.audio.pause();
    incoming.audio.src = nextUrl;
    incoming.loadedUrl = nextUrl;
    this.silenceMachine.reset();
    this.applyDeckPlaybackRate(incoming.audio);
    this.resetDeckFilter(incoming);
    incoming.audio.currentTime = startPosition;
    incoming.audio.load();

    this.isTransitioning = true;
    this.emitClock('load', startPosition, this.getTargetPlaybackRate());
    const now = ctx.currentTime;

    try {
      if (incoming.gain) {
        this.safeScheduleCurve(incoming.gain.gain, fadeIn, now, durSec);
      }
      if (this.stemBusGain) {
        this.safeScheduleCurve(this.stemBusGain.gain, fadeOut, now, durSec);
      }
      await incoming.audio.play().catch(() => {});
    } catch {
      this.isTransitioning = false;
      if (incoming.gain) this.safeSetValue(incoming.gain.gain, 1, ctx.currentTime);
      if (this.stemBusGain) this.safeSetValue(this.stemBusGain.gain, 0, ctx.currentTime);
      await incoming.audio.play().catch(() => {});
      return;
    }

    this.transitionTimer = window.setTimeout(() => {
      if (txToken !== this.transitionToken) return;
      if (!this.stemsActive) {
        this.stemVocalsAudio.pause();
        this.stemInstAudio.pause();
        if (this.stemVocalsAudio.getAttribute('src')) {
          this.stemVocalsAudio.removeAttribute('src');
          this.stemVocalsAudio.load();
        }
        if (this.stemInstAudio.getAttribute('src')) {
          this.stemInstAudio.removeAttribute('src');
          this.stemInstAudio.load();
        }
        if (this.ctx && this.stemBusGain) {
          this.safeSetValue(this.stemBusGain.gain, 0, this.ctx.currentTime);
        }
      }
      this.isTransitioning = false;
      this.transitionTimer = null;
    }, durSec * 1000 + 140);
  }

  private async transitionTo(nextUrl: string, startPosition = 0): Promise<void> {
    const ctx = this.ensureGraph();
    this.cancelTransition();
    const txToken = ++this.transitionToken;

    const outgoing = this.getActiveDeck();
    const incoming = this.getInactiveDeck();
    const durSec = Math.max(0.5, Math.min(12, this.transitionLengthSec));
    const style = this.transitionStyle;

    incoming.audio.pause();
    incoming.audio.src = nextUrl;
    incoming.loadedUrl = nextUrl;
    this.silenceMachine.reset();
    this.applyDeckPlaybackRate(incoming.audio);
    this.resetDeckFilter(incoming);
    this.resetDeckFilter(outgoing);
    incoming.audio.currentTime = startPosition;
    incoming.audio.load();

    this.isTransitioning = true;
    this.activeDeck = this.activeDeck === 'A' ? 'B' : 'A';
    this.emitClock('load', startPosition, this.getTargetPlaybackRate());
    const now = ctx.currentTime;

    try {
      // =====================================================================
      //  CROSSFADING — TWO TURNTABLES, ONE PRAYER, ZERO EXCUSES
      // =====================================================================
      //  Crossfading two 200MB lossless WAV files simultaneously looks
      //  gorgeous on a whiteboard. In practice, one tiny timer drift turns
      //  the beat transition into two drunk DJs arguing over the same deck.
      //  Equal-power curves keep the midpoint from dipping -3 dB into a
      //  sad hole; keep teardown tight and release the outgoing deck fast.
      if (style === 'crossfade') {
        const { fadeIn, fadeOut } = createEqualPowerCurves(128);
        if (incoming.gain) {
          this.safeScheduleCurve(incoming.gain.gain, fadeIn, now, durSec);
        }
        if (outgoing.gain) {
          this.safeScheduleCurve(outgoing.gain.gain, fadeOut, now, durSec);
        }
        await incoming.audio.play().catch(() => {});
      } else if (style === 'vinyl-brake') {
        const startRate = outgoing.audio.playbackRate || 1;
        const steps = 16;
        const stepMs = Math.max(40, Math.floor((Math.min(durSec, 3.2) * 1000) / steps));
        let step = 0;
        outgoing.audio.preservesPitch = false;
        (outgoing.audio as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;

        this.brakeInterval = window.setInterval(() => {
          if (txToken !== this.transitionToken) {
            if (this.brakeInterval !== null) {
              window.clearInterval(this.brakeInterval);
              this.brakeInterval = null;
            }
            return;
          }
          step++;
          const p = Math.min(1, step / steps);
          outgoing.audio.playbackRate = Math.max(0.14, startRate * (1 - p * 0.86));
          if (outgoing.gain) {
            this.safeSetTarget(outgoing.gain.gain, Math.max(0.001, 1 - p), ctx.currentTime, 0.04);
          }
          if (step >= steps && this.brakeInterval !== null) {
            window.clearInterval(this.brakeInterval);
            this.brakeInterval = null;
          }
        }, stepMs);

        const startIncomingDelay = Math.min(durSec * 650, 1800);
        window.setTimeout(() => {
          if (txToken !== this.transitionToken || !this.isTransitioning) return;
          if (incoming.gain) {
            this.safeSetValue(incoming.gain.gain, 0.01, ctx.currentTime);
            incoming.gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.35);
          }
          void incoming.audio.play().catch(() => {});
        }, startIncomingDelay);
      } else if (style === 'echo-out') {
        // Wash wet reverb high as outgoing fades, then return to user reverb setting
        this.applyReverbToNodes(Math.max(0.82, this.getEffectiveWetMix()));
        if (outgoing.gain) {
          this.safeSetValue(outgoing.gain.gain, 1, now);
          outgoing.gain.gain.exponentialRampToValueAtTime(0.001, now + durSec * 0.72);
        }
        if (incoming.gain) {
          this.safeSetValue(incoming.gain.gain, 0.001, now);
          incoming.gain.gain.setValueAtTime(0.001, now + durSec * 0.35);
          incoming.gain.gain.linearRampToValueAtTime(1, now + durSec);
        }
        await incoming.audio.play().catch(() => {});
      } else if (style === 'dj-filter') {
        if (outgoing.filter) {
          this.safeSetValue(outgoing.filter.frequency, 20000, now);
          outgoing.filter.frequency.exponentialRampToValueAtTime(220, now + durSec * 0.85);
        }
        if (outgoing.gain) {
          this.safeSetValue(outgoing.gain.gain, 1, now);
          outgoing.gain.gain.linearRampToValueAtTime(0.001, now + durSec);
        }
        if (incoming.filter) {
          this.safeSetValue(incoming.filter.frequency, 260, now);
          incoming.filter.frequency.exponentialRampToValueAtTime(20000, now + durSec);
        }
        if (incoming.gain) {
          this.safeSetValue(incoming.gain.gain, 0.001, now);
          incoming.gain.gain.linearRampToValueAtTime(1, now + durSec);
        }
        await incoming.audio.play().catch(() => {});
      } else if (style === 'dip-fade') {
        const half = durSec * 0.5;
        if (outgoing.gain) {
          this.safeSetValue(outgoing.gain.gain, 1, now);
          outgoing.gain.gain.linearRampToValueAtTime(0.001, now + half);
        }
        if (incoming.gain) {
          this.safeSetValue(incoming.gain.gain, 0.001, now);
          incoming.gain.gain.setValueAtTime(0.001, now + half);
          incoming.gain.gain.linearRampToValueAtTime(1, now + durSec);
        }
        await incoming.audio.play().catch(() => {});
      }
    } catch {
      this.isTransitioning = false;
      this.unloadDeck(outgoing);
      if (incoming.gain) this.safeSetValue(incoming.gain.gain, 1, ctx.currentTime);
      await incoming.audio.play().catch(() => {});
      return;
    }

    this.transitionTimer = window.setTimeout(() => {
      if (txToken !== this.transitionToken) return;
      this.unloadDeck(outgoing);
      this.resetDeckFilter(outgoing);
      this.resetDeckFilter(incoming);
      this.applyDeckPlaybackRate(outgoing.audio);
      this.applyReverbToNodes();
      this.isTransitioning = false;
      this.transitionTimer = null;
    }, durSec * 1000 + 140);
  }

  private cancelTransition(): void {
    this.transitionToken++;
    if (this.transitionTimer !== null) {
      window.clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
    if (this.brakeInterval !== null) {
      window.clearInterval(this.brakeInterval);
      this.brakeInterval = null;
    }
    this.isTransitioning = false;
  }

  private unloadDeck(deck: DeckSlot): void {
    deck.audio.pause();
    if (deck.loadedUrl) {
      deck.audio.removeAttribute('src');
      deck.audio.load();
      deck.loadedUrl = null;
    }
  }

  public cleanupInactiveDeck(): void {
    if (!this.isTransitioning) {
      this.unloadDeck(this.getInactiveDeck());
    }
    if (this.getEffectiveWetMix() <= 0.001 && this.convolverNode) {
      this.convolverNode.buffer = null;
      clearImpulseCache();
    }
  }

  public hasLoadedAudio(): boolean {
    return this.stemsActive || Boolean(this.getActiveDeck().loadedUrl);
  }

  public async play(): Promise<void> {
    const ctx = this.ensureGraph();
    if (ctx.state !== 'running') {
      await ctx.resume().catch(() => {});
    }
    this.clearPendingTransportFades();
    if (this.stemSwapInFlight) {
      this.stemSwapIntendedPlaying = true;
    }
    const now = ctx.currentTime;
    if (this.transportGain) {
      if (this.getMasterAudio().paused) {
        this.safeSetValue(this.transportGain.gain, 0.0001, now);
      }
      this.safeSetTarget(this.transportGain.gain, 1, now, CLICK_FREE_RAMP_SEC * 0.6);
    }
    if (this.masterGain) {
      const targetVol = this.muted ? 0 : this.volume * this.fadeMultiplier * this.previewDuckMultiplier;
      this.safeSetTarget(this.masterGain.gain, targetVol, now, CLICK_FREE_RAMP_SEC);
    }
    if (!this.vocalCleaner.enabled && this.vocalGateGainNode) {
      this.safeSetValue(this.vocalGateGainNode.gain, 1, now);
    }

    if (this.stemsActive) {
      if (!this.stemInstAudio.getAttribute('src') || this.stemInstAudio.error || this.stemVocalsAudio.error) {
        // Stem element lost its source or errored; recover cleanly to primary deck
        const pos = Number.isFinite(this.stemInstAudio.currentTime) ? this.stemInstAudio.currentTime : 0;
        this.recoverToActiveDeckAfterStemError(true, pos);
        return;
      } else {
        if (this.stemBusGain) this.safeSetTarget(this.stemBusGain.gain, 1, now, 0.015);
        if (this.stemVocalsGain) this.safeSetTarget(this.stemVocalsGain.gain, this.stemVocalLevel, now, 0.015);
        if (this.stemInstGain) this.safeSetTarget(this.stemInstGain.gain, this.stemInstLevel, now, 0.015);
        const activeDeck = this.getActiveDeck();
        if (activeDeck.gain) this.safeSetValue(activeDeck.gain.gain, 0, now);

        const pos = this.clampToMediaDuration(this.stemInstAudio, this.stemInstAudio.currentTime || 0);
        if (this.stemVocalsAudio.getAttribute('src')) {
          try {
            const vPos = this.clampToMediaDuration(this.stemVocalsAudio, pos);
            if (Math.abs(this.stemVocalsAudio.currentTime - vPos) > 0.04) {
              this.stemVocalsAudio.currentTime = vPos;
            }
          } catch {
            // ignore
          }
        }
        try {
          await Promise.all([
            this.playMediaReliable(this.stemInstAudio),
            this.stemVocalsAudio.getAttribute('src')
              ? this.playMediaReliable(this.stemVocalsAudio).catch(() => {})
              : Promise.resolve(),
          ]);
          return;
        } catch (err) {
          const isAbort = err instanceof DOMException && err.name === 'AbortError';
          if (isAbort) return;
          // Auto-recover to original track instead of leaving playback permanently dead
          this.recoverToActiveDeckAfterStemError(true, pos);
          this.callbacks.onError?.(err instanceof Error ? err.message : 'Stem play failed; switched to original audio.');
          return;
        }
      }
    }

    const active = this.getActiveDeck();
    if (!active.loadedUrl) return;
    if (active.gain && !this.isTransitioning) {
      this.safeSetTarget(active.gain.gain, 1, now, 0.015);
    }
    if (this.stemBusGain && !this.isTransitioning) {
      this.safeSetValue(this.stemBusGain.gain, 0, now);
    }
    // Self-heal if active deck media element entered an error state
    if (active.audio.error) {
      const resumePos = Number.isFinite(active.audio.currentTime) ? active.audio.currentTime : 0;
      active.audio.src = active.loadedUrl;
      active.audio.load();
      await this.waitForMediaReady(active.audio, 5000).catch(() => {});
      if (resumePos > 0) {
        await this.seekMediaExact(active.audio, resumePos);
      }
    }
    await this.playMediaReliable(active.audio).catch((err) => {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      this.callbacks.onError?.(err instanceof Error ? err.message : 'Play failed');
    });
  }

  public pause(): void {
    if (this.stemSwapInFlight) {
      this.stemSwapIntendedPlaying = false;
    }
    const doPause = () => {
      if (this.stemsActive) {
        this.stemInstAudio.pause();
        this.stemVocalsAudio.pause();
        return;
      }
      this.getActiveDeck().audio.pause();
      if (this.isTransitioning) {
        this.getInactiveDeck().audio.pause();
      }
    };

    if (!this.isActivelyPlaying() || !this.ctx || !this.transportGain || this.ctx.state !== 'running') {
      doPause();
      return;
    }

    const token = ++this.transportToken;
    if (this.pauseFadeTimer !== null) {
      window.clearTimeout(this.pauseFadeTimer);
      this.pauseFadeTimer = null;
    }
    const now = this.ctx.currentTime;
    this.safeCancelParam(this.transportGain.gain, now);
    this.transportGain.gain.linearRampToValueAtTime(0.0001, now + 0.012);
    this.pauseFadeTimer = window.setTimeout(() => {
      this.pauseFadeTimer = null;
      if (token !== this.transportToken) return;
      doPause();
    }, 16);
  }

  public stop(): void {
    this.clearPendingTransportFades();
    this.loadToken++;
    if (this.ctx && this.transportGain && this.ctx.state === 'running') {
      this.safeSetTarget(this.transportGain.gain, 0.0001, this.ctx.currentTime, 0.006);
    }
    this.disableStems(true);
    this.cancelTransition();
    this.stopSilenceMonitor();
    this.silenceMachine.reset();
    this.resetDeckFilter(this.deckA);
    this.resetDeckFilter(this.deckB);
    this.unloadDeck(this.deckA);
    this.unloadDeck(this.deckB);
    this.emitClock('pause', 0, this.getTargetPlaybackRate());
    this.callbacks.onPlayStateChange?.(false);
    this.callbacks.onTimeUpdate?.(0, 0);
  }

  // Clamp seek targets inside [0, duration] and guard against `NaN`/`Infinity`
  // because HTMLMediaElement loves reporting `duration === NaN` while loading
  // and then throwing an InvalidStateError directly at your forehead when
  // you dare drag the progress bar 12ms too early.
  public seek(seconds: number): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!Number.isFinite(seconds)) return;

    const applySeekNow = () => {
      if (this.stemsActive) {
        const dur = Number.isFinite(this.stemInstAudio.duration) ? this.stemInstAudio.duration : seconds;
        const clamped = Math.max(0, Math.min(dur, seconds));
        this.stemInstAudio.currentTime = clamped;
        this.stemVocalsAudio.currentTime = clamped;
        this.emitClock('seeked', clamped, this.stemInstAudio.playbackRate || 1);
        this.callbacks.onTimeUpdate?.(
          clamped,
          Number.isFinite(this.stemInstAudio.duration) ? this.stemInstAudio.duration : 0
        );
        return;
      }
      const audio = this.getActiveDeck().audio;
      const dur = Number.isFinite(audio.duration) ? audio.duration : seconds;
      const clamped = Math.max(0, Math.min(dur, seconds));
      audio.currentTime = clamped;
      this.emitClock('seeked', clamped, audio.playbackRate || 1);
      this.callbacks.onTimeUpdate?.(audio.currentTime, Number.isFinite(audio.duration) ? audio.duration : 0);
    };

    if (!this.isActivelyPlaying() || !this.ctx || !this.transportGain || this.ctx.state !== 'running') {
      applySeekNow();
      return;
    }

    // 10ms click-free micro-duck around live seek discontinuity
    const mySeek = ++this.seekToken;
    if (this.seekFadeTimer !== null) {
      window.clearTimeout(this.seekFadeTimer);
      this.seekFadeTimer = null;
    }
    const now = this.ctx.currentTime;
    this.safeCancelParam(this.transportGain.gain, now);
    this.transportGain.gain.linearRampToValueAtTime(0.0001, now + 0.01);
    this.seekFadeTimer = window.setTimeout(() => {
      this.seekFadeTimer = null;
      if (mySeek !== this.seekToken || this.disposed) return;
      applySeekNow();
      if (this.ctx && this.transportGain) {
        const restoreNow = this.ctx.currentTime;
        this.safeCancelParam(this.transportGain.gain, restoreNow);
        this.transportGain.gain.linearRampToValueAtTime(1, restoreNow + CLICK_FREE_RAMP_SEC);
      }
    }, 12);
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.safeSetTarget(
        this.masterGain.gain,
        this.muted ? 0 : this.volume * this.fadeMultiplier * this.previewDuckMultiplier,
        this.ctx.currentTime,
        CLICK_FREE_RAMP_SEC
      );
    }
  }

  public setFadeMultiplier(mult: number): void {
    this.fadeMultiplier = Math.max(0, Math.min(1, mult));
    if (this.masterGain && this.ctx) {
      this.safeSetTarget(
        this.masterGain.gain,
        this.muted ? 0 : this.volume * this.fadeMultiplier * this.previewDuckMultiplier,
        this.ctx.currentTime,
        0.03
      );
    }
  }

  public setPreviewDuckMultiplier(mult: number): void {
    this.previewDuckMultiplier = Math.max(0, Math.min(1, mult));
    if (this.masterGain && this.ctx) {
      this.safeSetTarget(
        this.masterGain.gain,
        this.muted ? 0 : this.volume * this.fadeMultiplier * this.previewDuckMultiplier,
        this.ctx.currentTime,
        0.045
      );
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.safeSetTarget(
        this.masterGain.gain,
        muted ? 0 : this.volume * this.fadeMultiplier * this.previewDuckMultiplier,
        this.ctx.currentTime,
        CLICK_FREE_RAMP_SEC
      );
    }
  }

  public setTransitionConfig(style: TransitionStyle, lengthSec: number): void {
    this.transitionStyle = style;
    this.transitionLengthSec = Math.max(0, Math.min(12, lengthSec));
  }

  public getTransitionLengthSec(): number {
    return this.transitionLengthSec;
  }

  public setCrossfadeSeconds(sec: number): void {
    this.transitionLengthSec = Math.max(0, Math.min(12, sec));
  }

  public setEqConfig(config: EqualizerConfig): void {
    this.eqConfig = { ...config, bandsDb: [...config.bandsDb] };
    this.transitionStyle = config.transitionStyle;
    this.transitionLengthSec = Math.max(0, Math.min(12, config.transitionLengthSec));
    this.applyEqToNodes();
    this.applyReverbToNodes();
  }

  public setSlowedReverb(config: SlowedReverbConfig): void {
    this.slowedReverb = { ...config };
    this.applyReverbToNodes();
    this.applyStudioFxToNodes();
  }

  public setStudioFx(config: StudioFxConfig): void {
    this.studioFx = { ...config };
    this.applyStudioFxToNodes();
    this.applyReverbToNodes();
  }

  public getStudioFx(): StudioFxConfig {
    return { ...this.studioFx };
  }

  public getStereoLevels(): { left: number; right: number } {
    if (!this.analyserL || !this.analyserR || this.getMasterAudio().paused) {
      return { left: 0, right: 0 };
    }
    this.analyserL.getFloatTimeDomainData(this.vuBufL);
    this.analyserR.getFloatTimeDomainData(this.vuBufR);
    let sumL = 0;
    let sumR = 0;
    for (let i = 0; i < this.vuBufL.length; i++) {
      const l = this.vuBufL[i] ?? 0;
      const r = this.vuBufR[i] ?? 0;
      sumL += l * l;
      sumR += r * r;
    }
    const rmsL = Math.sqrt(sumL / Math.max(1, this.vuBufL.length));
    const rmsR = Math.sqrt(sumR / Math.max(1, this.vuBufR.length));
    return {
      left: Math.min(1, rmsL * 2.8),
      right: Math.min(1, rmsR * 2.8),
    };
  }

  public getTimeDomainWave(sampleCount = 128): number[] {
    const out = new Array<number>(sampleCount).fill(0);
    if (!this.analyser || this.getMasterAudio().paused) return out;
    this.analyser.getFloatTimeDomainData(this.timeDomainData);
    const step = Math.max(1, Math.floor(this.timeDomainData.length / sampleCount));
    for (let i = 0; i < sampleCount; i++) {
      out[i] = this.timeDomainData[Math.min(this.timeDomainData.length - 1, i * step)] ?? 0;
    }
    return out;
  }

  /**
   * Routes output strictly through the single owning AudioContext (never calling setSinkId on
   * MediaElementAudioSourceNode-captured HTMLAudioElements, which causes PipeWire stream conflicts/xruns).
   * Deduplicates unchanged sink IDs, serializes concurrent changes, applies a click-free dip,
   * and falls back cleanly to system default ('') if a requested sink disappeared.
   */
  public async setOutputDevice(sinkId: string): Promise<boolean> {
    const normalized = normalizeSinkId(sinkId);
    this.currentSinkId = normalized;

    const runSwitch = async (): Promise<boolean> => {
      if (this.disposed) return false;
      const ctxWithSink = this.ctx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
      if (!ctxWithSink || typeof ctxWithSink.setSinkId !== 'function') {
        return true;
      }
      if (!shouldApplySinkSwitch(this.appliedSinkId, normalized)) {
        return true;
      }

      const wasPlaying = this.isActivelyPlaying() && ctxWithSink.state === 'running';
      if (wasPlaying && this.transportGain) {
        const now = ctxWithSink.currentTime;
        this.safeCancelParam(this.transportGain.gain, now);
        this.transportGain.gain.linearRampToValueAtTime(0.0001, now + 0.012);
        await new Promise((r) => window.setTimeout(r, 15));
      }

      let ok = true;
      try {
        await ctxWithSink.setSinkId(normalized);
        this.appliedSinkId = normalized;
      } catch {
        ok = false;
        // Gracefully recover to system default PipeWire sink if saved sink is gone
        if (normalized !== '') {
          try {
            await ctxWithSink.setSinkId('');
            this.appliedSinkId = '';
            this.currentSinkId = '';
          } catch {
            // ignore fallback failure
          }
        }
      }

      if (wasPlaying && this.transportGain && this.ctx === ctxWithSink && !this.disposed) {
        const restoreNow = ctxWithSink.currentTime;
        this.safeCancelParam(this.transportGain.gain, restoreNow);
        this.transportGain.gain.linearRampToValueAtTime(1, restoreNow + CLICK_FREE_RAMP_SEC);
      }
      return ok;
    };

    const next = this.sinkSwitchChain.then(runSwitch, runSwitch);
    this.sinkSwitchChain = next;
    return next;
  }

  public isActivelyPlaying(): boolean {
    if (this.disposed) return false;
    return !this.getMasterAudio().paused;
  }

  /**
   * Clean stream, timer, media element, and AudioContext teardown on app exit
   * so zero orphaned PipeWire audio nodes remain.
   */
  public async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.clearPendingTransportFades();
    this.loadToken++;
    this.cancelTransition();
    this.stopSilenceMonitor();
    this.stopStemSyncGuard();
    this.stopVocalGateMonitor();
    this.stopLofiNoiseSource();
    this.stopSpatialLfoImmediate();

    if (this.eqDisconnectTimer !== null) {
      window.clearTimeout(this.eqDisconnectTimer);
      this.eqDisconnectTimer = null;
    }
    if (this.lofiDisconnectTimer !== null) {
      window.clearTimeout(this.lofiDisconnectTimer);
      this.lofiDisconnectTimer = null;
    }
    if (this.convolverDisconnectTimer !== null) {
      window.clearTimeout(this.convolverDisconnectTimer);
      this.convolverDisconnectTimer = null;
    }
    if (this.ctxRecoveryTimer !== null) {
      window.clearTimeout(this.ctxRecoveryTimer);
      this.ctxRecoveryTimer = null;
    }

    if (this.ctx && this.transportGain) {
      this.safeSetValue(this.transportGain.gain, 0, this.ctx.currentTime);
    }
    if (this.ctx && this.masterGain) {
      this.safeSetValue(this.masterGain.gain, 0, this.ctx.currentTime);
    }

    this.disableStems(true);
    this.unloadDeck(this.deckA);
    this.unloadDeck(this.deckB);

    this.stopVocalGateMonitor();
    if (this.vocalWorkletNode) {
      try {
        this.vocalWorkletNode.port.postMessage({ enabled: false });
        this.vocalWorkletNode.disconnect();
      } catch {
        // ignore
      }
      this.vocalWorkletNode = null;
      this.vocalWorkletReady = false;
      this.vocalWorkletLoading = false;
    }

    if (this.convolverNode) {
      try {
        this.convolverNode.buffer = null;
      } catch {
        // ignore
      }
    }
    clearImpulseCache();

    const ctxToClose = this.ctx;
    this.ctx = null;
    this.appliedSinkId = null;
    if (ctxToClose && ctxToClose.state !== 'closed') {
      try {
        await ctxToClose.close();
      } catch {
        // ignore close errors on unload
      }
    }
  }

  public getPreciseCurrentTime(): number {
    return this.getMasterAudio().currentTime || 0;
  }

  public getDuration(): number {
    const d = this.getMasterAudio().duration;
    return Number.isFinite(d) ? d : 0;
  }

  public isPaused(): boolean {
    return this.getMasterAudio().paused;
  }

  public getPlaybackRate(): number {
    return this.getMasterAudio().playbackRate || 1;
  }

  public getSpectrumBars(barCount = 28): number[] {
    const out = new Array<number>(barCount);
    if (!this.analyser || this.getMasterAudio().paused) {
      const t = performance.now() * 0.0018;
      for (let i = 0; i < barCount; i++) {
        out[i] = 0.08 + 0.06 * Math.sin(t + i * 0.45);
      }
      return out;
    }

    this.analyser.getByteFrequencyData(this.freqData);
    const usableBins = Math.max(barCount, Math.floor(this.freqData.length * 0.72));
    for (let i = 0; i < barCount; i++) {
      // Musical log-like frequency distribution
      const loFrac = Math.pow(i / barCount, 1.55);
      const hiFrac = Math.pow((i + 1) / barCount, 1.55);
      const lo = Math.min(usableBins - 1, Math.floor(loFrac * usableBins));
      const hi = Math.max(lo + 1, Math.min(usableBins, Math.ceil(hiFrac * usableBins)));
      let sum = 0;
      for (let b = lo; b < hi; b++) sum += this.freqData[b] ?? 0;
      const avg = sum / Math.max(1, (hi - lo) * 255);
      out[i] = Math.max(0.06, Math.min(1, avg * 1.15));
    }
    return out;
  }

  // Hot path. Called at 144Hz–240Hz by the karaoke clock AND any visualizers.
  // Reuse the pre-allocated Uint8Array buffer instead of calling `new` every
  // frame, unless you personally enjoy inviting the garbage collector to
  // kick your frame pacing in the teeth.
  public getAudioBands(): AudioBands {
    if (!this.analyser || this.getMasterAudio().paused) {
      return { bass: 0, mid: 0, high: 0, energy: 0 };
    }
    this.analyser.getByteFrequencyData(this.freqData);
    const bins = this.freqData.length;
    if (bins === 0) return { bass: 0, mid: 0, high: 0, energy: 0 };

    const bassEnd = Math.max(1, Math.floor(bins * 0.08));
    const midEnd = Math.max(bassEnd + 1, Math.floor(bins * 0.42));

    let bassSum = 0;
    let midSum = 0;
    let highSum = 0;
    for (let i = 0; i < bassEnd; i++) bassSum += this.freqData[i] ?? 0;
    for (let i = bassEnd; i < midEnd; i++) midSum += this.freqData[i] ?? 0;
    for (let i = midEnd; i < bins; i++) highSum += this.freqData[i] ?? 0;

    const bass = bassSum / (bassEnd * 255);
    const mid = midSum / ((midEnd - bassEnd) * 255);
    const high = highSum / ((bins - midEnd) * 255);
    const energy = bass * 0.55 + mid * 0.3 + high * 0.15;
    return { bass, mid, high, energy };
  }
}

export const audioEngine = new AudioEngineImpl();
