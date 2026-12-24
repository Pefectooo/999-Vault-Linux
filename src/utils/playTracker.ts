/**
 * Anti-cheat real-time playback session tracker.
 * A play is ONLY counted after accumulating >= 70% of the track's total duration
 * in genuine continuous playback time. Seeking or scrubbing forward NEVER counts.
 */
export interface PlayTickResult {
  addedSec: number;
  justCounted: boolean;
  progressRatio: number;
  accumulatedSec: number;
}

export class PlaySessionTracker {
  private trackId: string | null = null;
  private durationSec = 0;
  private accumulatedSec = 0;
  private counted = false;
  private lastWallMs: number | null = null;
  private lastAudioTimeSec: number | null = null;

  public startSession(trackId: string, durationSec: number, nowMs: number | null = null): void {
    this.trackId = trackId;
    this.durationSec = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
    this.accumulatedSec = 0;
    this.counted = false;
    this.lastWallMs = nowMs;
    this.lastAudioTimeSec = nowMs !== null ? 0 : null;
  }

  public resetForLoop(durationSec: number, nowMs: number): void {
    if (!this.trackId) return;
    this.durationSec = Math.max(0, Number.isFinite(durationSec) ? durationSec : this.durationSec);
    this.accumulatedSec = 0;
    this.counted = false;
    this.lastWallMs = nowMs;
    this.lastAudioTimeSec = 0;
  }

  public onPlayStateChange(isPlaying: boolean, currentAudioTime: number, nowMs: number): void {
    if (isPlaying) {
      this.lastWallMs = nowMs;
      this.lastAudioTimeSec = currentAudioTime;
    } else {
      this.lastWallMs = null;
      this.lastAudioTimeSec = null;
    }
  }

  public onSeek(newAudioTime: number, nowMs: number): void {
    // Re-anchor strictly with zero credit added — scrubbing forward NEVER adds to accumulatedSec
    this.lastAudioTimeSec = newAudioTime;
    this.lastWallMs = nowMs;
  }

  public onTick(
    isPlaying: boolean,
    currentAudioTime: number,
    durationSec: number,
    playbackRate: number,
    nowMs: number
  ): PlayTickResult {
    const effectiveDur =
      Number.isFinite(durationSec) && durationSec > 0 ? durationSec : this.durationSec;
    if (effectiveDur > 0) this.durationSec = effectiveDur;

    const ratio = this.durationSec > 0 ? Math.min(1, this.accumulatedSec / this.durationSec) : 0;

    if (!isPlaying || playbackRate <= 0 || !this.trackId) {
      return { addedSec: 0, justCounted: false, progressRatio: ratio, accumulatedSec: this.accumulatedSec };
    }

    if (this.lastWallMs === null || this.lastAudioTimeSec === null) {
      this.lastWallMs = nowMs;
      this.lastAudioTimeSec = currentAudioTime;
      return { addedSec: 0, justCounted: false, progressRatio: ratio, accumulatedSec: this.accumulatedSec };
    }

    const wallDelta = (nowMs - this.lastWallMs) / 1000;
    const audioDelta = currentAudioTime - this.lastAudioTimeSec;

    this.lastWallMs = nowMs;
    this.lastAudioTimeSec = currentAudioTime;

    // Anti-cheat guard: discard jumps (seeks, tab sleeps, backward scrubs, stalls)
    const maxAllowedAudioDelta = wallDelta * Math.max(1.25, playbackRate) + 0.65;
    if (wallDelta <= 0 || wallDelta > 3.5 || audioDelta < -0.05 || audioDelta > maxAllowedAudioDelta) {
      return { addedSec: 0, justCounted: false, progressRatio: ratio, accumulatedSec: this.accumulatedSec };
    }

    // Credit genuine elapsed audio seconds (handles slowed 0.80x accurately too)
    const addedSec = Math.min(wallDelta * Math.max(1, playbackRate), Math.max(0, audioDelta));
    if (addedSec <= 0) {
      return { addedSec: 0, justCounted: false, progressRatio: ratio, accumulatedSec: this.accumulatedSec };
    }

    this.accumulatedSec += addedSec;

    let justCounted = false;
    if (!this.counted && this.durationSec > 5 && this.accumulatedSec >= this.durationSec * 0.7) {
      this.counted = true;
      justCounted = true;
    }

    return {
      addedSec,
      justCounted,
      progressRatio: this.durationSec > 0 ? Math.min(1, this.accumulatedSec / this.durationSec) : 0,
      accumulatedSec: this.accumulatedSec,
    };
  }

  public getAccumulatedSec(): number {
    return this.accumulatedSec;
  }

  public isCounted(): boolean {
    return this.counted;
  }
}
