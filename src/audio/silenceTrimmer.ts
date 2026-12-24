export const SILENCE_THRESHOLD_DB = -55;
export const MIN_SILENCE_MS = 1500;

export type SilenceAction = 'none' | 'skip-leading' | 'trim-trailing';

/**
 * Pure state machine detecting dead leading/trailing silence (< -55 dB for > 1.5s)
 * on raw studio leaks and multi-minute session files.
 */
export class SilenceTrimStateMachine {
  private heardAudio = false;
  private leadingSilentMs = 0;
  private trailingSilentMs = 0;
  private trailingTriggered = false;
  private lastLeadingSkipMs = -10000;
  private elapsedMs = 0;

  public reset(): void {
    this.heardAudio = false;
    this.leadingSilentMs = 0;
    this.trailingSilentMs = 0;
    this.trailingTriggered = false;
    this.lastLeadingSkipMs = -10000;
    this.elapsedMs = 0;
  }

  public evaluate(
    rmsDb: number,
    currentTimeSec: number,
    durationSec: number,
    dtMs: number
  ): SilenceAction {
    if (!Number.isFinite(durationSec) || durationSec <= 0 || dtMs <= 0) {
      return 'none';
    }
    this.elapsedMs += dtMs;
    const isSilent = rmsDb < SILENCE_THRESHOLD_DB;

    if (!isSilent) {
      this.heardAudio = true;
      this.leadingSilentMs = 0;
      this.trailingSilentMs = 0;
      return 'none';
    }

    // Leading silence detection (only before any real audio >= -55 dB)
    const maxIntroScanSec = Math.min(22, durationSec * 0.25);
    if (!this.heardAudio && currentTimeSec < maxIntroScanSec) {
      this.leadingSilentMs += dtMs;
      if (this.leadingSilentMs > MIN_SILENCE_MS && this.elapsedMs - this.lastLeadingSkipMs >= 600) {
        this.lastLeadingSkipMs = this.elapsedMs;
        return 'skip-leading';
      }
      return 'none';
    }

    // Trailing silence detection (only after track audio has started and near track end)
    if (
      this.heardAudio &&
      !this.trailingTriggered &&
      durationSec > 18 &&
      currentTimeSec > durationSec * 0.65 &&
      durationSec - currentTimeSec < 25 &&
      durationSec - currentTimeSec > 0.6
    ) {
      this.trailingSilentMs += dtMs;
      if (this.trailingSilentMs > MIN_SILENCE_MS) {
        this.trailingTriggered = true;
        return 'trim-trailing';
      }
    }

    return 'none';
  }
}
