import { usePlayerStore } from '../stores/usePlayerStore';
import type { GameAudioSourceKind } from '../types';

export interface GameAudioStateSnapshot {
  loading: boolean;
  ready: boolean;
  playing: boolean;
  sourceKind: GameAudioSourceKind;
  duration: number;
  clipStart: number;
  elapsed: number;
  segmentDuration: number;
  level: number;
  bars: number[];
  error: string | null;
}

export interface GameAudioLoadRequest {
  primaryUrls: string[];
  fallbackUrl: string | null;
  fallbackKind?: 'local-vault' | 'local-snippet';
  clipMode: 'full-track' | 'snippet';
  /** Deterministic ratio in [0, 1] used to select smart offset between 15% and 70% */
  offsetSeedRatio: number;
  /** Maximum clip duration needed so smart offset never runs off the end */
  maxSegmentSec: number;
  /** Timeout per remote source in ms (default 3000ms) */
  timeoutMs?: number;
}

const DEFAULT_BARS = new Array<number>(20).fill(0.08);

function computeSmartClipOffset(
  duration: number,
  clipMode: 'full-track' | 'snippet',
  offsetSeedRatio: number,
  maxSegmentSec: number
): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;

  if (clipMode === 'snippet') {
    // Snippets start from beginning (or 0:01 if longer than 15s)
    return duration > 15 ? 1 : 0;
  }

  // Modes 1 & 3: start between 15% and 70% of track duration, avoiding dead intro/outro
  const minStart = duration * 0.15;
  const maxByRatio = duration * 0.7;
  const maxByEnd = Math.max(0, duration - Math.min(maxSegmentSec + 1.5, duration * 0.4));
  const upper = Math.max(minStart, Math.min(maxByRatio, maxByEnd));
  if (upper <= minStart) {
    return Math.max(0, Math.min(minStart, Math.max(0, duration - 5)));
  }
  const ratio = Math.max(0, Math.min(1, offsetSeedRatio));
  return Math.round((minStart + (upper - minStart) * ratio) * 100) / 100;
}

/**
 * Isolated game audio controller with:
 * - Strict CRITICAL AUDIO RULE: pauses the main background player before any playback and leaves it paused on exit.
 * - Hybrid streaming loader: tries juicewrld.io URLs first (3s timeout) and seamlessly falls back to local vault-audio://.
 * - Live Web Audio AnalyserNode feeding audio-reactive ring & minimalist waveform bars.
 */
export class GameAudioController {
  private audio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private rafId: number | null = null;
  private loadGeneration = 0;

  private state: GameAudioStateSnapshot = {
    loading: false,
    ready: false,
    playing: false,
    sourceKind: 'none',
    duration: 0,
    clipStart: 0,
    elapsed: 0,
    segmentDuration: 0,
    level: 0,
    bars: [...DEFAULT_BARS],
    error: null,
  };

  private listeners = new Set<(snap: GameAudioStateSnapshot) => void>();

  public subscribe(listener: (snap: GameAudioStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): GameAudioStateSnapshot {
    return this.state;
  }

  private emit(patch: Partial<GameAudioStateSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) {
      l(this.state);
    }
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (!this.audio) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.volume = 0.92;
      this.audio = el;
    }
    return this.audio;
  }

  private ensureAnalyser(el: HTMLAudioElement): void {
    if (this.analyser || typeof window === 'undefined') return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.audioCtx = new Ctx({ latencyHint: 'playback' });
      this.sourceNode = this.audioCtx.createMediaElementSource(el);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.78;
      this.sourceNode.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
      this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    } catch {
      // Gracefully continue without analyser if AudioContext cannot attach
      this.analyser = null;
    }
  }

  private stopRaf(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private probeUrl(url: string, timeoutMs: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const el = this.ensureAudioElement();
      let settled = false;

      const cleanup = () => {
        el.removeEventListener('loadedmetadata', onReady);
        el.removeEventListener('canplay', onReady);
        el.removeEventListener('error', onError);
        clearTimeout(timer);
      };

      const onReady = () => {
        if (settled) return;
        const dur = el.duration;
        if (Number.isFinite(dur) && dur > 0.35) {
          settled = true;
          cleanup();
          resolve(dur);
        }
      };

      const onError = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Audio failed to load'));
      };

      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Audio load timed out'));
      }, timeoutMs);

      el.pause();
      el.addEventListener('loadedmetadata', onReady);
      el.addEventListener('canplay', onReady);
      el.addEventListener('error', onError);
      el.src = url;
      el.load();
    });
  }

  public async load(req: GameAudioLoadRequest): Promise<{
    ok: boolean;
    sourceKind: GameAudioSourceKind;
    duration: number;
    clipStart: number;
  }> {
    const gen = ++this.loadGeneration;
    this.stopPlaybackOnly();
    this.emit({
      loading: true,
      ready: false,
      playing: false,
      sourceKind: 'none',
      duration: 0,
      clipStart: 0,
      elapsed: 0,
      segmentDuration: 0,
      level: 0,
      bars: [...DEFAULT_BARS],
      error: null,
    });

    const timeoutMs = req.timeoutMs ?? 3000;

    // 1. Primary: juicewrld.io stream URLs
    for (const remoteUrl of req.primaryUrls) {
      if (gen !== this.loadGeneration) {
        return { ok: false, sourceKind: 'none', duration: 0, clipStart: 0 };
      }
      try {
        const dur = await this.probeUrl(remoteUrl, timeoutMs);
        if (gen !== this.loadGeneration) {
          return { ok: false, sourceKind: 'none', duration: 0, clipStart: 0 };
        }
        const clipStart = computeSmartClipOffset(dur, req.clipMode, req.offsetSeedRatio, req.maxSegmentSec);
        this.emit({
          loading: false,
          ready: true,
          sourceKind: 'juicewrld-stream',
          duration: dur,
          clipStart,
          elapsed: 0,
          error: null,
        });
        return { ok: true, sourceKind: 'juicewrld-stream', duration: dur, clipStart };
      } catch {
        // Try next primary URL or fall back to local vault
      }
    }

    // 2. Automatic Local Fallback (vault-audio://)
    if (req.fallbackUrl && gen === this.loadGeneration) {
      try {
        const dur = await this.probeUrl(req.fallbackUrl, 5000);
        if (gen !== this.loadGeneration) {
          return { ok: false, sourceKind: 'none', duration: 0, clipStart: 0 };
        }
        const clipStart = computeSmartClipOffset(dur, req.clipMode, req.offsetSeedRatio, req.maxSegmentSec);
        const sourceKind: GameAudioSourceKind = req.fallbackKind ?? 'local-vault';
        this.emit({
          loading: false,
          ready: true,
          sourceKind,
          duration: dur,
          clipStart,
          elapsed: 0,
          error: null,
        });
        return { ok: true, sourceKind, duration: dur, clipStart };
      } catch {
        // Local fallback also failed
      }
    }

    if (gen === this.loadGeneration) {
      this.emit({
        loading: false,
        ready: false,
        playing: false,
        sourceKind: 'none',
        error: 'Unable to load audio clip from juicewrld.io or local library.',
      });
    }
    return { ok: false, sourceKind: 'none', duration: 0, clipStart: 0 };
  }

  /**
   * Play a bounded segment starting from the smart clip offset.
   * Passing `segmentSec = null` plays through the full remaining snippet duration.
   */
  public async playSegment(segmentSec: number | null): Promise<void> {
    const el = this.audio;
    if (!el || !this.state.ready) return;

    // CRITICAL AUDIO RULE: Always pause main background music player before game audio plays
    usePlayerStore.getState().pause();

    this.ensureAnalyser(el);
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }

    this.stopRaf();
    const clipStart = this.state.clipStart;
    const remaining = Math.max(0.25, this.state.duration - clipStart);
    const effectiveSegment =
      segmentSec === null ? remaining : Math.min(segmentSec, remaining);

    try {
      el.currentTime = clipStart;
    } catch {
      // ignore seek race before metadata
    }

    this.emit({
      playing: true,
      elapsed: 0,
      segmentDuration: effectiveSegment,
      error: null,
    });

    try {
      await el.play();
    } catch (err) {
      this.emit({
        playing: false,
        error: err instanceof Error ? err.message : 'Playback blocked',
      });
      return;
    }

    const gen = this.loadGeneration;
    const tick = () => {
      if (gen !== this.loadGeneration || !this.audio || this.audio.paused) {
        this.stopRaf();
        return;
      }

      const elapsed = Math.max(0, this.audio.currentTime - clipStart);
      if (elapsed >= effectiveSegment || this.audio.ended) {
        this.audio.pause();
        try {
          this.audio.currentTime = clipStart;
        } catch {
          // ignore
        }
        this.stopRaf();
        this.emit({
          playing: false,
          elapsed: effectiveSegment,
          level: 0,
          bars: [...DEFAULT_BARS],
        });
        return;
      }

      let level = 0;
      const bars = new Array<number>(20);
      if (this.analyser && this.freqBins) {
        this.analyser.getByteFrequencyData(this.freqBins);
        const usable = Math.min(this.freqBins.length, 40);
        const step = Math.max(1, Math.floor(usable / 20));
        let sum = 0;
        for (let i = 0; i < 20; i++) {
          const v = (this.freqBins[Math.min(usable - 1, i * step)] ?? 0) / 255;
          bars[i] = Math.max(0.1, Math.min(1, v * 1.18));
          sum += v;
        }
        level = Math.min(1, (sum / 20) * 1.45);
      } else {
        // Gentle deterministic pulse when analyser is unavailable
        const t = performance.now() / 160;
        for (let i = 0; i < 20; i++) {
          bars[i] = 0.22 + 0.45 * Math.abs(Math.sin(t + i * 0.45));
        }
        level = 0.45;
      }

      this.emit({ elapsed, level, bars });
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  public stopPlaybackOnly(): void {
    this.stopRaf();
    if (this.audio) {
      this.audio.pause();
    }
    if (this.audioCtx && this.audioCtx.state === 'running') {
      void this.audioCtx.suspend().catch(() => {});
    }
    if (this.state.playing || this.state.level > 0) {
      this.emit({
        playing: false,
        level: 0,
        bars: [...DEFAULT_BARS],
      });
    }
  }

  public dispose(): void {
    this.loadGeneration++;
    this.stopRaf();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    if (this.audioCtx && this.audioCtx.state === 'running') {
      void this.audioCtx.suspend().catch(() => {});
    }
    this.emit({
      loading: false,
      ready: false,
      playing: false,
      elapsed: 0,
      level: 0,
      bars: [...DEFAULT_BARS],
    });
  }

  public async closeContext(): Promise<void> {
    this.dispose();
    const ctx = this.audioCtx;
    this.audioCtx = null;
    this.analyser = null;
    this.sourceNode = null;
    if (ctx && ctx.state !== 'closed') {
      try {
        await ctx.close();
      } catch {
        // ignore
      }
    }
  }
}

export const gameAudioController = new GameAudioController();
