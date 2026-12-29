export interface KaraokeClockFrame {
  smoothTimeSec: number;
  rawAudioTimeSec: number;
  playbackRate: number;
  rateScale: number;
  isPlaying: boolean;
  dtSec: number;
}

export type KaraokeClockListener = (frame: KaraokeClockFrame) => void;

type AudioStateProvider = () => {
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
};

/**
 * High-precision interpolated audio clock driven by a single shared requestAnimationFrame loop.
 * Eliminates the 4–15Hz jitter of raw HTML5 audio.currentTime on Linux PipeWire/Chromium,
 * applies gentle drift correction (>80ms), snaps cleanly on seeks, and scales CSS/spring
 * timing dynamically by 1 / playbackRate so Slowed + Reverb (0.80x) locks seamlessly.
 */
export class KaraokeClock {
  private lastAudioTime = 0;
  private lastPerfNow = 0;
  private lastSeenRawTime = -1;
  private lastSmoothTime = 0;
  private lastFramePerfNow = 0;
  private lastPlaybackRate = 1;
  private trackSyncOffsetSec = 0;
  private rafId: number | null = null;
  private listeners = new Set<KaraokeClockListener>();
  private stateProvider: AudioStateProvider | null = null;
  private unbindEngine: (() => void) | null = null;

  public bindProvider(
    provider: AudioStateProvider,
    subscribeEvents?: (cb: (kind: 'play' | 'pause' | 'seeked' | 'ratechange' | 'load', timeSec: number, rate: number) => void) => () => void
  ): void {
    this.unbindEngine?.();
    this.stateProvider = provider;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const initial = provider();
    this.anchor(initial.currentTime, now, initial.playbackRate);
    if (subscribeEvents) {
      this.unbindEngine = subscribeEvents((kind, timeSec, rate) => {
        const ts = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (kind === 'seeked' || kind === 'load' || kind === 'pause' || kind === 'play' || kind === 'ratechange') {
          this.anchor(timeSec, ts, rate);
        }
      });
    }
  }

  public setTrackSyncOffsetMs(offsetMs: number): void {
    const safe = Number.isFinite(offsetMs) ? Math.max(-60000, Math.min(60000, offsetMs)) : 0;
    this.trackSyncOffsetSec = safe / 1000;
  }

  public getTrackSyncOffsetMs(): number {
    return Math.round(this.trackSyncOffsetSec * 1000);
  }

  public getLastSmoothTimeSec(): number {
    return this.lastSmoothTime;
  }

  /**
   * Synchronous read-only snapshot of the current clock position (used inside
   * React `useLayoutEffect` to prime active Karaoke DOM attributes BEFORE browser paint,
   * eliminating 1–3 frame (~16–50ms) unstyled flicker on line/mode/effect transitions).
   */
  public getSnapshotFrame(): KaraokeClockFrame {
    const snap = this.stateProvider
      ? this.stateProvider()
      : { currentTime: this.lastAudioTime, isPlaying: false, playbackRate: this.lastPlaybackRate };
    const safeRate = Math.max(0.25, Math.min(2.0, Number.isFinite(snap.playbackRate) ? snap.playbackRate : 1));
    const rateScale = 1 / Math.max(0.5, Math.min(1.5, safeRate));
    const baseTime = snap.isPlaying
      ? Math.max(0, this.lastSmoothTime > 0 ? this.lastSmoothTime : snap.currentTime)
      : Math.max(0, Number.isFinite(snap.currentTime) ? snap.currentTime : this.lastSmoothTime);
    return {
      smoothTimeSec: Math.max(0, baseTime + this.trackSyncOffsetSec),
      rawAudioTimeSec: Math.max(0, Number.isFinite(snap.currentTime) ? snap.currentTime : baseTime),
      playbackRate: safeRate,
      rateScale,
      isPlaying: snap.isPlaying,
      dtSec: 0,
    };
  }

  public anchor(audioTimeSec: number, perfNowMs = typeof performance !== 'undefined' ? performance.now() : Date.now(), playbackRate = 1): void {
    const safeTime = Math.max(0, Number.isFinite(audioTimeSec) ? audioTimeSec : 0);
    const safeRate = Math.max(0.25, Math.min(2.0, Number.isFinite(playbackRate) ? playbackRate : 1));
    this.lastAudioTime = safeTime;
    this.lastSeenRawTime = safeTime;
    this.lastSmoothTime = safeTime;
    this.lastPerfNow = perfNowMs;
    this.lastFramePerfNow = perfNowMs;
    this.lastPlaybackRate = safeRate;
  }

  /**
   * Pure deterministic calculation step (also unit-testable outside a browser RAF loop).
   */
  public computeSmoothTime(
    rawAudioTimeSec: number,
    isPlaying: boolean,
    playbackRate: number,
    perfNowMs: number
  ): KaraokeClockFrame {
    const safeRaw = Math.max(0, Number.isFinite(rawAudioTimeSec) ? rawAudioTimeSec : 0);
    const safeRate = Math.max(0.25, Math.min(2.0, Number.isFinite(playbackRate) ? playbackRate : 1));
    const dtSec = this.lastFramePerfNow > 0 ? Math.max(0, Math.min(0.1, (perfNowMs - this.lastFramePerfNow) / 1000)) : 0.016;
    this.lastFramePerfNow = perfNowMs;

    if (!isPlaying) {
      this.lastAudioTime = safeRaw;
      this.lastSeenRawTime = safeRaw;
      this.lastSmoothTime = safeRaw;
      this.lastPerfNow = perfNowMs;
      this.lastPlaybackRate = safeRate;
      const rateScale = 1 / Math.max(0.5, Math.min(1.5, safeRate));
      return {
        smoothTimeSec: Math.max(0, safeRaw + this.trackSyncOffsetSec),
        rawAudioTimeSec: safeRaw,
        playbackRate: safeRate,
        rateScale,
        isPlaying: false,
        dtSec,
      };
    }

    // If playbackRate changed mid-stream, re-anchor at current extrapolated position first
    if (Math.abs(safeRate - this.lastPlaybackRate) > 0.001) {
      const elapsedBeforeRate = Math.max(0, (perfNowMs - this.lastPerfNow) / 1000);
      const extrapolatedBeforeRate = this.lastAudioTime + elapsedBeforeRate * this.lastPlaybackRate;
      this.lastAudioTime = Math.max(0, extrapolatedBeforeRate);
      this.lastPerfNow = perfNowMs;
      this.lastPlaybackRate = safeRate;
    }

    const elapsedSec = Math.max(0, (perfNowMs - this.lastPerfNow) / 1000);
    const projected = this.lastAudioTime + elapsedSec * safeRate;
    let jumped = false;

    if (Math.abs(safeRaw - this.lastSeenRawTime) > 0.0005) {
      const drift = safeRaw - projected;
      if (Math.abs(drift) > 0.45) {
        // Hard seek or track jump — snap cleanly
        this.lastAudioTime = safeRaw;
        this.lastSmoothTime = safeRaw;
        jumped = true;
      } else if (Math.abs(drift) > 0.08) {
        // Gentle drift correction — never snaps harshly
        this.lastAudioTime = projected + drift * 0.28;
      } else {
        // Micro-nudge to keep locked to hardware audio clock
        this.lastAudioTime = projected + drift * 0.14;
      }
      this.lastPerfNow = perfNowMs;
      this.lastSeenRawTime = safeRaw;
    } else if (Math.abs(safeRaw - projected) > 0.65) {
      // Handle unexpected external seek or tab sleep where raw equals stale anchor
      this.lastAudioTime = safeRaw;
      this.lastSmoothTime = safeRaw;
      this.lastPerfNow = perfNowMs;
      jumped = true;
    } else if (projected - safeRaw > 0.28) {
      // Cap runaway extrapolation when audio buffers/stalls so lyrics never race ahead of audio
      this.lastAudioTime = safeRaw + 0.28;
      this.lastPerfNow = perfNowMs;
    }

    const postElapsedSec = Math.max(0, (perfNowMs - this.lastPerfNow) / 1000);
    let smooth = this.lastAudioTime + postElapsedSec * safeRate;
    if (!jumped && smooth < this.lastSmoothTime) {
      // Keep visually monotonic between audio clock ticks unless audio fell significantly behind
      if (this.lastSmoothTime - safeRaw > 0.35) {
        smooth = Math.max(safeRaw, this.lastSmoothTime - 0.04);
      } else {
        smooth = this.lastSmoothTime;
      }
    }
    smooth = Math.max(0, smooth);
    this.lastSmoothTime = smooth;

    const rateScale = 1 / Math.max(0.5, Math.min(1.5, safeRate));
    return {
      smoothTimeSec: Math.max(0, smooth + this.trackSyncOffsetSec),
      rawAudioTimeSec: safeRaw,
      playbackRate: safeRate,
      rateScale,
      isPlaying: true,
      dtSec,
    };
  }

  public subscribe(listener: KaraokeClockListener): () => void {
    const wasIdle = this.listeners.size === 0;
    this.listeners.add(listener);
    if (wasIdle && this.stateProvider) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const snap = this.stateProvider();
      this.anchor(snap.currentTime, now, snap.playbackRate);
    }
    if (this.rafId === null && typeof window !== 'undefined') {
      this.startLoop();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.rafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    };
  }

  private startLoop(): void {
    const tick = (nowMs: number) => {
      if (this.listeners.size === 0) {
        this.rafId = null;
        return;
      }
      const snapshot = this.stateProvider
        ? this.stateProvider()
        : { currentTime: this.lastAudioTime, isPlaying: false, playbackRate: 1 };
      const frame = this.computeSmoothTime(
        snapshot.currentTime,
        snapshot.isPlaying,
        snapshot.playbackRate,
        nowMs
      );
      for (const listener of this.listeners) {
        listener(frame);
      }
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }
}

export const karaokeClock = new KaraokeClock();
