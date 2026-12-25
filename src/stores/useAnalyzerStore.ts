import { create } from 'zustand';
import { analyzeAudioTrackBpmAndKey, type AudioAnalysisResult } from '../audio/bpmKeyAnalyzer';
import { useLibraryStore } from './useLibraryStore';
import { useUIStore } from './useUIStore';
import type { AudioTrack } from '../types';

interface AnalyzerState {
  running: boolean;
  cancelled: boolean;
  currentTrackId: string | null;
  currentTitle: string;
  completed: number;
  total: number;
  updatedCount: number;
  failedCount: number;

  analyzeTrack: (track: AudioTrack, overwriteExisting?: boolean) => Promise<AudioAnalysisResult | null>;
  analyzeBatch: (tracks: AudioTrack[], options?: { overwriteExisting?: boolean; onlyMissing?: boolean }) => Promise<void>;
  cancelBatch: () => void;
}

export const useAnalyzerStore = create<AnalyzerState>((set, get) => ({
  running: false,
  cancelled: false,
  currentTrackId: null,
  currentTitle: '',
  completed: 0,
  total: 0,
  updatedCount: 0,
  failedCount: 0,

  analyzeTrack: async (track, overwriteExisting = true) => {
    const pushToast = useUIStore.getState().pushToast;
    if (get().running) {
      pushToast('Analyzer busy', 'Wait for the current BPM & Key analysis to finish or cancel it first.', 'info');
      return null;
    }

    set({
      running: true,
      cancelled: false,
      currentTrackId: track.id,
      currentTitle: track.title,
      completed: 0,
      total: 1,
      updatedCount: 0,
      failedCount: 0,
    });

    try {
      const result = await analyzeAudioTrackBpmAndKey(track);
      const patch: Partial<AudioTrack> = { analyzedAt: Date.now() };
      if (result.bpm && (overwriteExisting || !track.bpm)) {
        patch.bpm = result.bpm;
      }
      if (result.musicalKey && (overwriteExisting || !track.musicalKey)) {
        patch.musicalKey = result.musicalKey;
      }

      useLibraryStore.getState().updateTrack(track.id, patch);

      const summaryParts: string[] = [];
      if (patch.bpm ?? result.bpm) summaryParts.push(`${patch.bpm ?? result.bpm} BPM`);
      if (patch.musicalKey ?? result.musicalKey) {
        const k = patch.musicalKey ?? result.musicalKey;
        summaryParts.push(result.camelot ? `${k} (${result.camelot})` : String(k));
      }

      pushToast(
        'Audio analysis complete',
        summaryParts.length > 0
          ? `${track.title} → ${summaryParts.join(' · ')}`
          : `Could not detect clear tempo/key for ${track.title}.`,
        summaryParts.length > 0 ? 'success' : 'info'
      );

      set({ running: false, currentTrackId: null, currentTitle: '', completed: 1, updatedCount: 1 });
      return result;
    } catch (err) {
      pushToast(
        'Audio analysis failed',
        err instanceof Error ? err.message : String(err),
        'error'
      );
      set({ running: false, currentTrackId: null, currentTitle: '', completed: 1, failedCount: 1 });
      return null;
    }
  },

  analyzeBatch: async (tracks, options) => {
    const pushToast = useUIStore.getState().pushToast;
    if (get().running) {
      pushToast('Analyzer already running', 'Wait for the current batch to finish or cancel it.', 'info');
      return;
    }

    const onlyMissing = options?.onlyMissing ?? false;
    const overwriteExisting = options?.overwriteExisting ?? false;

    const queue = onlyMissing
      ? tracks.filter((t) => !t.bpm || !t.musicalKey)
      : tracks;

    if (queue.length === 0) {
      pushToast('Nothing to analyze', 'All selected tracks already have BPM and Musical Key metadata.', 'info');
      return;
    }

    set({
      running: true,
      cancelled: false,
      currentTrackId: queue[0]!.id,
      currentTitle: queue[0]!.title,
      completed: 0,
      total: queue.length,
      updatedCount: 0,
      failedCount: 0,
    });

    let completed = 0;
    let updatedCount = 0;
    let failedCount = 0;

    for (const track of queue) {
      if (get().cancelled) break;
      set({ currentTrackId: track.id, currentTitle: track.title });
      try {
        const result = await analyzeAudioTrackBpmAndKey(track);
        const patch: Partial<AudioTrack> = { analyzedAt: Date.now() };
        let changed = false;
        if (result.bpm && (overwriteExisting || !track.bpm)) {
          patch.bpm = result.bpm;
          changed = true;
        }
        if (result.musicalKey && (overwriteExisting || !track.musicalKey)) {
          patch.musicalKey = result.musicalKey;
          changed = true;
        }
        useLibraryStore.getState().updateTrack(track.id, patch);
        if (changed) updatedCount++;
      } catch {
        failedCount++;
      }
      completed++;
      set({ completed, updatedCount, failedCount });
      // Yield a frame between tracks so UI & playback stay completely smooth
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    const wasCancelled = get().cancelled;
    set({
      running: false,
      cancelled: false,
      currentTrackId: null,
      currentTitle: '',
    });

    pushToast(
      wasCancelled ? 'Analysis cancelled' : 'Batch analysis complete',
      `Updated ${updatedCount} of ${completed} track${completed === 1 ? '' : 's'}${failedCount > 0 ? ` (${failedCount} failed)` : ''}.`,
      updatedCount > 0 ? 'success' : 'info'
    );
  },

  cancelBatch: () => {
    if (get().running) {
      set({ cancelled: true });
    }
  },
}));
