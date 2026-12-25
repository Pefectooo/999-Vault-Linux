import { audioEngine } from './AudioEngine';
import { vaultApi } from '../utils/vaultBridge';
import type { AudioTrack } from '../types';

type PreviewListener = (activeTrackId: string | null) => void;

/**
 * Lightweight secondary audition deck for Hold-to-Preview in Library & Playlists.
 * Ducks main AudioEngine volume smoothly without disturbing queue, play counts, or AI stems.
 */
class PreviewAudioControllerImpl {
  private audio: HTMLAudioElement | null = null;
  private activeTrackId: string | null = null;
  private listeners = new Set<PreviewListener>();
  private boundStopHandlers = false;
  private previewToken = 0;

  private ensureAudio(): HTMLAudioElement {
    if (!this.audio) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.volume = 0.85;
      el.addEventListener('ended', () => {
        this.stop();
      });
      this.audio = el;
    }
    if (!this.boundStopHandlers && typeof window !== 'undefined') {
      this.boundStopHandlers = true;
      const stopOnRelease = () => {
        if (this.activeTrackId) this.stop();
      };
      window.addEventListener('pointerup', stopOnRelease, { passive: true });
      window.addEventListener('pointercancel', stopOnRelease, { passive: true });
      window.addEventListener('blur', stopOnRelease, { passive: true });
    }
    return this.audio;
  }

  private emit(): void {
    for (const cb of this.listeners) {
      cb(this.activeTrackId);
    }
  }

  public subscribe(listener: PreviewListener): () => void {
    this.listeners.add(listener);
    listener(this.activeTrackId);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getActiveTrackId(): string | null {
    return this.activeTrackId;
  }

  public start(track: AudioTrack): void {
    if (!track?.filePath) return;
    const token = ++this.previewToken;
    const el = this.ensureAudio();
    const url = vaultApi.toAudioUrl(track.filePath);

    this.activeTrackId = track.id;
    this.emit();

    // Smoothly duck main playback so the audition snippet is crystal clear
    audioEngine.setPreviewDuckMultiplier(0.12);

    const startOffset =
      track.duration && track.duration > 20
        ? Math.min(Math.max(12, track.duration * 0.3), Math.max(0, track.duration - 12))
        : 0;

    try {
      el.pause();
      el.src = url;
      el.volume = 0.88;

      const beginPlay = () => {
        if (token !== this.previewToken) return;
        try {
          if (startOffset > 0 && Number.isFinite(el.duration) && el.duration > startOffset + 2) {
            el.currentTime = startOffset;
          }
        } catch {
          // ignore seek error before buffer ready
        }
        void el.play().catch(() => {});
      };

      if (el.readyState >= 1) {
        beginPlay();
      } else {
        const onMeta = () => {
          el.removeEventListener('loadedmetadata', onMeta);
          beginPlay();
        };
        el.addEventListener('loadedmetadata', onMeta);
        el.load();
      }
    } catch {
      this.stop();
    }
  }

  public stop(): void {
    this.previewToken++;
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
      } catch {
        // ignore cleanup error
      }
    }
    audioEngine.setPreviewDuckMultiplier(1);
    if (this.activeTrackId !== null) {
      this.activeTrackId = null;
      this.emit();
    }
  }
}

export const previewAudioController = new PreviewAudioControllerImpl();
