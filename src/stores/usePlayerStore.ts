import { create } from 'zustand';
import { audioEngine, EQ_PRESETS } from '../audio/AudioEngine';
import { karaokeClock } from '../audio/KaraokeClock';
import { vaultApi } from '../utils/vaultBridge';
import { isCorruptedJuiceWrldCachedLrc, parseLrc } from '../utils/lrcParser';
import { shouldShowKaraokeLyrics } from '../utils/sessionEdits';
import { LRUCache } from '../utils/lruCache';
import { registerCache, scheduleIdleGc } from '../utils/memoryManager';
import {
  buildSmartShuffledQueueIds,
  moveQueueItemInArray,
  moveQueueItemToNext,
  pickAutoRefillTrackIds,
  promoteAutoMixNextInQueue,
  restoreUnshuffledQueueIds,
  shuffleRemainingQueueIds,
} from '../utils/queueHelpers';
import { getNormalizedBaseTitle } from '../utils/versionGrouping';
import { useLibraryStore } from './useLibraryStore';
import { useStatsStore } from './useStatsStore';
import { useEqStore } from './useEqStore';
import { useStemsStore } from './useStemsStore';
import { useUIStore } from './useUIStore';
import { useAmbientStore } from './useAmbientStore';
import { scoreAutoMixPair } from '../utils/harmonicMix';
import { fetchJuiceWrldLyrics, matchLocalTrackToJuiceWrld } from '../api/juicewrldApi';
import { PlaySessionTracker } from '../utils/playTracker';
import { sanitizeSessionSnapshot } from '../utils/sessionResume';
import type {
  AudioTrack,
  AutoMixTransitionInfo,
  EqualizerConfig,
  ParsedLyrics,
  PlaybackSessionSnapshot,
  SleepTimerMode,
  SlowedReverbConfig,
  StudioFxConfig,
  TrackDspProfile,
} from '../types';

export type RepeatMode = 'off' | 'all' | 'one';

const waveformMemCache = new LRUCache<string, number[]>({
  maxEntries: 60,
  ttlMs: 30 * 60 * 1000,
});

registerCache({
  name: 'waveform-peaks',
  size: () => waveformMemCache.size,
  bytes: () => waveformMemCache.size * 640,
  prune: (aggressive) => waveformMemCache.pruneExpired() + (aggressive ? waveformMemCache.trimToRatio(0.3) : 0),
});

interface PlayerState {
  currentTrackId: string | null;
  queueIds: string[];
  originalQueueIds: string[];
  queueIndex: number;
  historyIds: string[];
  forwardIds: string[];
  recentBaseTitles: string[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  smartShuffleRareGems: boolean;
  autoQueueRefill: boolean;
  repeat: RepeatMode;
  loopA: number | null;
  loopB: number | null;
  sleepTimerMode: SleepTimerMode;
  sleepTimerEndsAt: number | null;
  sleepTimerRemainingSec: number;
  sleepTimerFadeSec: 5 | 10 | 20 | 30;
  stopAfterCurrentTrack: boolean;
  activeTrackDspId: string | null;
  crossfadeSeconds: number;
  gaplessEnabled: boolean;
  autoMixEnabled: boolean;
  autoMixCrossfadeSec: number;
  autoMixTempoSync: boolean;
  autoMixLastTransition: AutoMixTransitionInfo | null;
  activeStationId: string | null;
  eqConfig: EqualizerConfig;
  slowedReverb: SlowedReverbConfig;
  studioFx: StudioFxConfig;
  currentLyrics: ParsedLyrics | null;
  lyricsLoading: boolean;
  waveformPeaks: number[] | null;
  snippetPreviewActive: boolean;
  wasPlayingBeforeSnippet: boolean;
  error: string | null;

  initEngine: (onIdleSweep: (aggressive: boolean) => void) => void;
  playTrack: (track: AudioTrack, queue?: AudioTrack[], stationId?: string | null, useCrossfade?: boolean) => Promise<void>;
  playOrToggleTrack: (track: AudioTrack, queue?: AudioTrack[], stationId?: string | null, useCrossfade?: boolean) => Promise<void>;
  playQueueAtIndex: (index: number, useCrossfade?: boolean) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  pause: () => void;
  play: () => Promise<void>;
  stop: () => void;
  next: (fromAutoEnd?: boolean) => Promise<void>;
  previous: () => Promise<void>;
  seek: (seconds: number) => void;
  cycleAbLoop: () => { phase: 'A' | 'B' | 'cleared'; a: number | null; b: number | null };
  setLoopPoints: (a: number | null, b: number | null) => void;
  clearAbLoop: () => void;
  setSleepTimer: (mode: 'off' | 'end-of-track' | 'end-of-queue' | number) => void;
  extendSleepTimer: (extraMinutes: number) => void;
  setSleepTimerFadeSec: (sec: 5 | 10 | 20 | 30) => void;
  setStopAfterCurrentTrack: (enabled: boolean) => void;
  toggleStopAfterCurrentTrack: () => boolean;
  saveCurrentDspToTrack: (trackId: string) => TrackDspProfile | null;
  clearTrackDspProfile: (trackId: string) => void;
  playNextInQueue: (trackId: string) => void;
  addToQueue: (trackId: string) => void;
  removeFromQueue: (index: number) => void;
  moveQueueItem: (from: number, to: number) => void;
  moveToPlayNext: (from: number) => void;
  shuffleRemainingQueue: () => void;
  clearQueue: () => void;
  setQueueOrder: (nextQueueIds: string[]) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setRepeat: (mode: RepeatMode) => void;
  setShuffle: (shuffle: boolean) => void;
  setSmartShuffleRareGems: (enabled: boolean) => void;
  setAutoQueueRefill: (enabled: boolean) => void;
  toggleAutoQueueRefill: () => boolean;
  playForwardAtIndex: (forwardIdx: number) => Promise<void>;
  removeFromForwardStack: (forwardIdx: number) => void;
  setCrossfadeSeconds: (sec: number) => void;
  setGaplessEnabled: (enabled: boolean) => void;
  setAutoMixEnabled: (enabled: boolean) => void;
  toggleAutoMix: () => boolean;
  setAutoMixCrossfadeSec: (sec: number) => void;
  setAutoMixTempoSync: (enabled: boolean) => void;
  setEqConfig: (patch: Partial<EqualizerConfig>) => void;
  applyEqPreset: (presetId: string) => void;
  setSlowedReverb: (patch: Partial<SlowedReverbConfig>) => void;
  toggleSlowedReverb: () => void;
  setStudioFx: (patch: Partial<StudioFxConfig>) => void;
  resetStudioFx: () => void;
  setCurrentLyrics: (lyrics: ParsedLyrics | null) => void;
  loadLyricsForTrack: (track: AudioTrack, fetchRemoteIfMissing?: boolean) => Promise<void>;
  setWaveformPeaks: (trackId: string, peaks: number[]) => void;
  getCachedWaveform: (trackId: string) => number[] | undefined;
  pauseForSnippet: () => void;
  resumeAfterSnippet: () => void;
  persistAudioPrefs: () => Promise<void>;
  hydrateAudioPrefs: () => Promise<void>;
  persistPlaybackSession: () => Promise<void>;
  restorePlaybackSession: (autoPlay?: boolean) => Promise<boolean>;
}

const playTracker = new PlaySessionTracker();
let activeTickInterval: number | null = null;
let abLoopGuardInterval: number | null = null;
let sleepTimerInterval: number | null = null;
let lastSessionSaveAt = 0;

interface GlobalDspBaseline {
  slowedReverb: SlowedReverbConfig;
  studioFx: StudioFxConfig;
  eqPresetId: string;
}

let globalDspBaseline: GlobalDspBaseline | null = null;

function clearActiveTickInterval(): void {
  if (activeTickInterval !== null) {
    window.clearInterval(activeTickInterval);
    activeTickInterval = null;
  }
}

function clearAbLoopGuard(): void {
  if (abLoopGuardInterval !== null) {
    window.clearInterval(abLoopGuardInterval);
    abLoopGuardInterval = null;
  }
}

function clearSleepTimerInterval(): void {
  if (sleepTimerInterval !== null) {
    window.clearInterval(sleepTimerInterval);
    sleepTimerInterval = null;
  }
}

export const usePlayerStore = create<PlayerState>((set, get) => {
  const processPlayTick = (): void => {
    const state = get();
    if (!state.isPlaying || !state.currentTrackId) return;
    const track = useLibraryStore.getState().getTrackById(state.currentTrackId);
    if (!track) return;
    const res = playTracker.onTick(
      true,
      audioEngine.getPreciseCurrentTime(),
      state.duration || track.duration || 0,
      audioEngine.getPlaybackRate(),
      Date.now()
    );
    if (res.addedSec > 0) {
      useStatsStore.getState().recordListeningTick(res.addedSec, track.id, track.eraCode);
    }
    if (res.justCounted) {
      useLibraryStore.getState().incrementPlayCount(track.id);
      useStatsStore.getState().recordVerifiedPlay(track);
    }
  };

  const checkAbLoopBoundary = (): void => {
    const { loopA, loopB, isPlaying } = get();
    if (!isPlaying || loopA === null || loopB === null || loopB <= loopA) return;
    const t = audioEngine.getPreciseCurrentTime();
    if (t >= loopB) {
      playTracker.onSeek(loopA, Date.now());
      audioEngine.seek(loopA);
    }
  };

  const applyTrackDspIfSaved = (track: AudioTrack | null | undefined): void => {
    const state = get();
    const profile = track?.dspProfile ?? null;

    if (profile && track) {
      if (!globalDspBaseline) {
        globalDspBaseline = {
          slowedReverb: { ...state.slowedReverb },
          studioFx: { ...state.studioFx },
          eqPresetId: useEqStore.getState().presetId,
        };
      }
      const nextSr = profile.slowedReverb ? { ...state.slowedReverb, ...profile.slowedReverb } : state.slowedReverb;
      const nextFx = profile.studioFx ? { ...state.studioFx, ...profile.studioFx } : state.studioFx;
      audioEngine.setSlowedReverb(nextSr);
      audioEngine.setStudioFx(nextFx);
      set({ slowedReverb: nextSr, studioFx: nextFx, activeTrackDspId: track.id });

      if (profile.eqPresetId) {
        useEqStore.getState().applyPreset(profile.eqPresetId);
      }
      if (profile.vocalCleaner) {
        useStemsStore.getState().setVocalCleaner({
          enabled: profile.vocalCleaner.enabled,
          level: profile.vocalCleaner.level,
          useAiDereverb: profile.vocalCleaner.useAiDereverb,
          ...(profile.vocalCleaner.fineTune ? { fineTune: profile.vocalCleaner.fineTune } : {}),
        });
      }
      return;
    }

    if (globalDspBaseline) {
      const base = globalDspBaseline;
      globalDspBaseline = null;
      audioEngine.setSlowedReverb(base.slowedReverb);
      audioEngine.setStudioFx(base.studioFx);
      set({ slowedReverb: base.slowedReverb, studioFx: base.studioFx, activeTrackDspId: null });
      if (base.eqPresetId) {
        useEqStore.getState().applyPreset(base.eqPresetId);
      }
    } else if (state.activeTrackDspId !== null) {
      set({ activeTrackDspId: null });
    }
  };

  return {
  currentTrackId: null,
  queueIds: [],
  originalQueueIds: [],
  queueIndex: -1,
  historyIds: [],
  forwardIds: [],
  recentBaseTitles: [],
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 0.85,
  muted: false,
  shuffle: false,
  smartShuffleRareGems: false,
  autoQueueRefill: true,
  repeat: 'off',
  loopA: null,
  loopB: null,
  sleepTimerMode: 'off',
  sleepTimerEndsAt: null,
  sleepTimerRemainingSec: 0,
  sleepTimerFadeSec: 10,
  stopAfterCurrentTrack: false,
  activeTrackDspId: null,
  crossfadeSeconds: 0,
  gaplessEnabled: true,
  autoMixEnabled: false,
  autoMixCrossfadeSec: 7,
  autoMixTempoSync: false,
  autoMixLastTransition: null,
  activeStationId: null,
  eqConfig: {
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
  },
  slowedReverb: {
    enabled: false,
    speed: 0.8,
    tapePitchShift: true,
    wetMix: 0.42,
    decay: 3.2,
  },
  studioFx: {
    spatial8DEnabled: false,
    spatial8DSpeed: 0.14,
    spatial8DDepth: 0.82,
    nightcoreEnabled: false,
    nightcoreSpeed: 1.2,
    nightcorePitchShift: true,
    lofiEnabled: false,
    lofiWarmth: 0.55,
    lofiCrackle: 0.18,
  },
  currentLyrics: null,
  lyricsLoading: false,
  waveformPeaks: null,
  snippetPreviewActive: false,
  wasPlayingBeforeSnippet: false,
  error: null,

  initEngine: (onIdleSweep) => {
    karaokeClock.bindProvider(
      () => ({
        currentTime: audioEngine.getPreciseCurrentTime(),
        isPlaying: !audioEngine.isPaused(),
        playbackRate: audioEngine.getPlaybackRate(),
      }),
      (cb) => audioEngine.onClockEvent(cb)
    );
    audioEngine.setCallbacks({
      onTimeUpdate: (currentTime, duration) => {
        set({ currentTime, duration: duration || get().duration });
        if (get().isPlaying) {
          checkAbLoopBoundary();
          processPlayTick();
          const now = Date.now();
          if (now - lastSessionSaveAt >= 5000) {
            lastSessionSaveAt = now;
            void get().persistPlaybackSession();
          }
        }
      },
      onPlayStateChange: (isPlaying) => {
        playTracker.onPlayStateChange(isPlaying, audioEngine.getPreciseCurrentTime(), Date.now());
        if (isPlaying) {
          if (activeTickInterval === null) {
            activeTickInterval = window.setInterval(processPlayTick, 1000);
          }
          if (abLoopGuardInterval === null) {
            abLoopGuardInterval = window.setInterval(checkAbLoopBoundary, 100);
          }
        } else {
          clearActiveTickInterval();
          clearAbLoopGuard();
          lastSessionSaveAt = Date.now();
          void get().persistPlaybackSession();
        }
        set({ isPlaying });
        useAmbientStore.getState().syncWithMusicPlaying(isPlaying);
        scheduleIdleGc(isPlaying, onIdleSweep);
      },
      onTransitionStart: () => {
        const s = get();
        if (s.sleepTimerMode === 'end-of-track' || s.stopAfterCurrentTrack) return;
        const { queueIds, queueIndex, forwardIds, repeat, autoQueueRefill } = s;
        if (s.sleepTimerMode === 'end-of-queue' && forwardIds.length === 0 && queueIndex + 1 >= queueIds.length) {
          return;
        }
        if (
          forwardIds.length > 0 ||
          queueIndex + 1 < queueIds.length ||
          repeat === 'all' ||
          autoQueueRefill
        ) {
          void get().next(true);
        }
      },
      onEnded: () => {
        const s = get();
        const atQueueEnd = s.forwardIds.length === 0 && s.queueIndex + 1 >= s.queueIds.length;
        if (
          s.sleepTimerMode === 'end-of-track' ||
          (s.sleepTimerMode === 'end-of-queue' && atQueueEnd) ||
          s.stopAfterCurrentTrack
        ) {
          clearSleepTimerInterval();
          audioEngine.pause();
          audioEngine.setFadeMultiplier(1);
          useAmbientStore.getState().stopForSleepTimer();
          set({
            sleepTimerMode: 'off',
            sleepTimerEndsAt: null,
            sleepTimerRemainingSec: 0,
            stopAfterCurrentTrack: false,
            isPlaying: false,
          });
          return;
        }
        void get().next(true);
      },
      onError: (msg) => {
        clearActiveTickInterval();
        clearAbLoopGuard();
        set({ error: msg, isPlaying: false });
      },
    });
  },

  hydrateAudioPrefs: async () => {
    const saved = await vaultApi.storage.read<{
      audio?: {
        volume?: number;
        crossfadeSeconds?: number;
        gaplessEnabled?: boolean;
        autoMixEnabled?: boolean;
        autoMixCrossfadeSec?: number;
        autoMixTempoSync?: boolean;
        smartShuffleRareGems?: boolean;
        autoQueueRefill?: boolean;
        sleepTimerFadeSec?: 5 | 10 | 20 | 30;
        slowedReverb?: SlowedReverbConfig;
        studioFx?: Partial<StudioFxConfig>;
      };
    }>('settings', {});
    const a = saved.audio;
    if (!a) return;
    const volume = typeof a.volume === 'number' ? a.volume : 0.85;
    const crossfadeSeconds = typeof a.crossfadeSeconds === 'number' ? a.crossfadeSeconds : 0;
    const gaplessEnabled = typeof a.gaplessEnabled === 'boolean' ? a.gaplessEnabled : true;
    const autoMixEnabled = Boolean(a.autoMixEnabled);
    const autoMixCrossfadeSec =
      typeof a.autoMixCrossfadeSec === 'number'
        ? Math.max(4, Math.min(12, Math.round(a.autoMixCrossfadeSec)))
        : 7;
    const autoMixTempoSync = Boolean(a.autoMixTempoSync);
    const smartShuffleRareGems = Boolean(a.smartShuffleRareGems);
    const autoQueueRefill = typeof a.autoQueueRefill === 'boolean' ? a.autoQueueRefill : true;
    const sleepTimerFadeSec: 5 | 10 | 20 | 30 =
      a.sleepTimerFadeSec === 5 ||
      a.sleepTimerFadeSec === 10 ||
      a.sleepTimerFadeSec === 20 ||
      a.sleepTimerFadeSec === 30
        ? a.sleepTimerFadeSec
        : 10;
    const slowedReverb = a.slowedReverb ?? get().slowedReverb;
    const studioFx: StudioFxConfig = { ...get().studioFx, ...(a.studioFx ?? {}) };

    audioEngine.setVolume(volume);
    audioEngine.setSlowedReverb(slowedReverb);
    audioEngine.setStudioFx(studioFx);
    if (autoMixEnabled) {
      audioEngine.setCrossfadeSeconds(autoMixCrossfadeSec);
    }

    set({
      volume,
      crossfadeSeconds,
      gaplessEnabled,
      autoMixEnabled,
      autoMixCrossfadeSec,
      autoMixTempoSync,
      smartShuffleRareGems,
      autoQueueRefill,
      sleepTimerFadeSec,
      slowedReverb,
      studioFx,
    });
  },

  persistAudioPrefs: async () => {
    const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
    const {
      volume,
      crossfadeSeconds,
      gaplessEnabled,
      autoMixEnabled,
      autoMixCrossfadeSec,
      autoMixTempoSync,
      smartShuffleRareGems,
      autoQueueRefill,
      sleepTimerFadeSec,
      slowedReverb,
      studioFx,
    } = get();
    await vaultApi.storage.write('settings', {
      ...prev,
      audio: {
        volume,
        crossfadeSeconds,
        gaplessEnabled,
        autoMixEnabled,
        autoMixCrossfadeSec,
        autoMixTempoSync,
        smartShuffleRareGems,
        autoQueueRefill,
        sleepTimerFadeSec,
        slowedReverb,
        studioFx,
      },
    });
  },

  persistPlaybackSession: async () => {
    const s = get();
    if (!s.currentTrackId) return;
    const precisePos = audioEngine.hasLoadedAudio()
      ? audioEngine.getPreciseCurrentTime()
      : s.currentTime;
    const snapshot: PlaybackSessionSnapshot = {
      trackId: s.currentTrackId,
      positionSeconds: Math.max(0, Number.isFinite(precisePos) ? precisePos : 0),
      queueIds: s.queueIds.slice(0, 2000),
      queueIndex: s.queueIndex,
      shuffle: s.shuffle,
      repeat: s.repeat,
      activeStationId: s.activeStationId,
      savedAt: Date.now(),
    };
    await vaultApi.storage.write('session', snapshot).catch(() => {});
  },

  restorePlaybackSession: async (autoPlay = false) => {
    const allTracks = useLibraryStore.getState().tracks;
    if (allTracks.length === 0) return false;
    const raw = await vaultApi.storage.read<PlaybackSessionSnapshot | null>('session', null).catch(() => null);
    const validIds = new Set(allTracks.map((t) => t.id));
    const snap = sanitizeSessionSnapshot(raw, validIds);
    if (!snap || !snap.trackId) return false;

    const track = useLibraryStore.getState().getTrackById(snap.trackId);
    if (!track) return false;

    const clampedPos =
      track.duration && track.duration > 1
        ? Math.min(snap.positionSeconds, Math.max(0, track.duration - 1))
        : snap.positionSeconds;

    karaokeClock.setTrackSyncOffsetMs(track.syncOffsetMs ?? 0);
    karaokeClock.anchor(clampedPos, performance.now(), audioEngine.getPlaybackRate());
    audioEngine.setFadeMultiplier(1);
    audioEngine.setTrackLoudnessGainDb(typeof track.loudnessGainDb === 'number' ? track.loudnessGainDb : 0);

    set({
      currentTrackId: track.id,
      queueIds: snap.queueIds,
      queueIndex: snap.queueIndex,
      shuffle: snap.shuffle,
      repeat: snap.repeat,
      activeStationId: snap.activeStationId,
      currentTime: clampedPos,
      duration: track.duration || 0,
      isPlaying: false,
      waveformPeaks: waveformMemCache.get(track.id) ?? null,
      error: null,
    });

    const url = vaultApi.toAudioUrl(track.filePath);
    if (autoPlay) {
      playTracker.startSession(track.id, track.duration || 0, Date.now());
      await audioEngine.loadAndPlay(url, clampedPos, false);
    } else {
      await audioEngine.loadPaused(url, clampedPos);
    }
    void get().loadLyricsForTrack(track, false);
    return true;
  },

  playTrack: async (track, queue, stationId = null, useCrossfade = false) => {
    const state = get();
    const allTracks = useLibraryStore.getState().tracks;
    const tracksById = new Map(allTracks.map((t) => [t.id, t]));
    let nextQueueIds = state.queueIds;
    let nextOriginalQueueIds = state.originalQueueIds;
    let nextIndex = state.queueIndex;

    if (queue && queue.length > 0) {
      const rawIds = queue.map((t) => t.id);
      const rawIdx = Math.max(0, rawIds.indexOf(track.id));
      nextOriginalQueueIds = rawIds;
      if (state.shuffle && rawIds.length > 1) {
        const shuffled = buildSmartShuffledQueueIds(rawIds, rawIdx, tracksById, {
          favorRareGems: state.smartShuffleRareGems,
        });
        nextQueueIds = shuffled.queueIds;
        nextIndex = shuffled.queueIndex;
      } else {
        nextQueueIds = rawIds;
        nextIndex = rawIdx;
      }
    } else {
      const anchoredHere = state.queueIds[state.queueIndex] === track.id;
      if (anchoredHere) {
        nextIndex = state.queueIndex;
      } else {
        const existingIdx = state.queueIds.indexOf(track.id);
        if (existingIdx >= 0) {
          nextIndex = existingIdx;
        } else {
          nextQueueIds = [track.id, ...state.queueIds];
          nextOriginalQueueIds =
            state.originalQueueIds.length > 0 ? [track.id, ...state.originalQueueIds] : nextQueueIds;
          nextIndex = 0;
        }
      }
    }

    // Proactively align slot #1 if Auto-Mix DJ is enabled so Up Next always shows the real next track
    if (state.autoMixEnabled && nextQueueIds.length > 1) {
      const promoted = promoteAutoMixNextInQueue(nextQueueIds, nextIndex, track, tracksById);
      nextQueueIds = promoted.queueIds;
    }

    // Proactively backfill upcoming queue if Auto-Refill is enabled and queue is near its end
    if (
      state.autoQueueRefill &&
      state.repeat === 'off' &&
      nextQueueIds.length - (nextIndex + 1) < 2 &&
      allTracks.length > nextQueueIds.length
    ) {
      const extraIds = pickAutoRefillTrackIds(
        allTracks,
        track,
        nextQueueIds,
        state.historyIds,
        10
      );
      if (extraIds.length > 0) {
        nextQueueIds = [...nextQueueIds, ...extraIds];
        if (!state.shuffle && nextOriginalQueueIds.length > 0) {
          nextOriginalQueueIds = [...nextOriginalQueueIds, ...extraIds];
        }
      }
    }

    const historyIds =
      state.currentTrackId && state.currentTrackId !== track.id
        ? [state.currentTrackId, ...state.historyIds].slice(0, 500)
        : state.historyIds;
    const prevTrack = state.currentTrackId ? useLibraryStore.getState().getTrackById(state.currentTrackId) : undefined;
    const prevBase = prevTrack ? getNormalizedBaseTitle(prevTrack) : '';
    const recentBaseTitles =
      prevBase && state.currentTrackId !== track.id
        ? [prevBase, ...state.recentBaseTitles.filter((b) => b !== prevBase)].slice(0, 50)
        : state.recentBaseTitles;

    karaokeClock.setTrackSyncOffsetMs(track.syncOffsetMs ?? 0);
    karaokeClock.anchor(0, performance.now(), audioEngine.getPlaybackRate());

    set({
      currentTrackId: track.id,
      queueIds: nextQueueIds,
      originalQueueIds: nextOriginalQueueIds,
      queueIndex: nextIndex,
      historyIds,
      forwardIds: [],
      recentBaseTitles,
      currentTime: 0,
      duration: track.duration || 0,
      loopA: null,
      loopB: null,
      activeStationId: stationId !== undefined ? stationId : state.activeStationId,
      waveformPeaks: waveformMemCache.get(track.id) ?? null,
      snippetPreviewActive: false,
      wasPlayingBeforeSnippet: false,
      error: null,
    });

    playTracker.startSession(track.id, track.duration || 0, Date.now());
    useStatsStore.getState().recordTrackOpened(track.id);
    useStemsStore.getState().deactivateStemsForTrackChange(track.id);
    applyTrackDspIfSaved(track);
    audioEngine.setFadeMultiplier(1);
    audioEngine.setTrackLoudnessGainDb(typeof track.loudnessGainDb === 'number' ? track.loudnessGainDb : 0);

    const url = vaultApi.toAudioUrl(track.filePath);
    const hasTransition = useCrossfade || (audioEngine.getTransitionLengthSec() > 0 && state.isPlaying);
    await audioEngine.loadAndPlay(url, 0, hasTransition);
    void get().loadLyricsForTrack(track, false);
    lastSessionSaveAt = Date.now();
    void get().persistPlaybackSession();

    // Background EBU R128 loudness measurement & caching (target -14 LUFS)
    if (vaultApi.isElectron && track.loudnessLufs == null && track.filePath) {
      const targetId = track.id;
      void vaultApi.audio
        .measureLoudness(track.filePath)
        .then((res) => {
          if (res.lufs === null) return;
          useLibraryStore.getState().updateTrack(targetId, {
            loudnessLufs: res.lufs,
            loudnessGainDb: res.gainDb,
          });
          if (get().currentTrackId === targetId) {
            audioEngine.setTrackLoudnessGainDb(res.gainDb);
          }
        })
        .catch(() => {});
    }
  },

  playOrToggleTrack: async (track, queue, stationId = null, useCrossfade = false) => {
    const state = get();
    if (state.currentTrackId === track.id) {
      await get().togglePlayPause();
      return;
    }
    await get().playTrack(track, queue, stationId, useCrossfade);
  },

  playQueueAtIndex: async (index, useCrossfade = false) => {
    const { queueIds } = get();
    const id = queueIds[index];
    if (!id) return;
    const track = useLibraryStore.getState().getTrackById(id);
    if (!track) return;
    set({ queueIndex: index });
    await get().playTrack(track, undefined, undefined, useCrossfade);
  },

  togglePlayPause: async () => {
    const { currentTrackId, isPlaying, queueIds, currentTime } = get();
    if (!currentTrackId) {
      const firstId = queueIds[0] ?? useLibraryStore.getState().tracks[0]?.id;
      const first = useLibraryStore.getState().getTrackById(firstId ?? null);
      if (first) await get().playTrack(first, useLibraryStore.getState().tracks);
      return;
    }
    if (isPlaying) {
      audioEngine.pause();
      return;
    }
    audioEngine.setFadeMultiplier(1);
    if (audioEngine.hasLoadedAudio()) {
      await audioEngine.play();
      return;
    }
    const track = useLibraryStore.getState().getTrackById(currentTrackId);
    if (track) {
      await audioEngine.loadAndPlay(vaultApi.toAudioUrl(track.filePath), Math.max(0, currentTime), false);
    }
  },

  pause: () => audioEngine.pause(),
  play: async () => {
    const { currentTrackId, currentTime } = get();
    if (!currentTrackId) return;
    audioEngine.setFadeMultiplier(1);
    if (audioEngine.hasLoadedAudio()) {
      await audioEngine.play();
      return;
    }
    const track = useLibraryStore.getState().getTrackById(currentTrackId);
    if (track) {
      await audioEngine.loadAndPlay(vaultApi.toAudioUrl(track.filePath), Math.max(0, currentTime), false);
    }
  },
  stop: () => {
    clearActiveTickInterval();
    clearAbLoopGuard();
    playTracker.onPlayStateChange(false, 0, Date.now());
    audioEngine.setFadeMultiplier(1);
    audioEngine.stop();
    set({ isPlaying: false, currentTime: 0, loopA: null, loopB: null });
  },

  next: async (fromAutoEnd = false) => {
    const {
      queueIds,
      originalQueueIds,
      queueIndex,
      repeat,
      shuffle,
      smartShuffleRareGems,
      autoQueueRefill,
      autoMixEnabled,
      autoMixCrossfadeSec,
      currentTrackId,
      historyIds,
      forwardIds,
      recentBaseTitles,
    } = get();

    if (fromAutoEnd && repeat === 'one' && currentTrackId) {
      playTracker.resetForLoop(get().duration, Date.now());
      karaokeClock.anchor(0, performance.now(), audioEngine.getPlaybackRate());
      audioEngine.seek(0);
      await audioEngine.play();
      return;
    }

    const allTracks = useLibraryStore.getState().tracks;
    const tracksById = new Map(allTracks.map((t) => [t.id, t]));
    const currentTrackObj = currentTrackId ? tracksById.get(currentTrackId) : undefined;

    // 1. Spotify-style forward stack: if the user pressed Previous earlier, Next steps forward cleanly first
    let nextForwardIds = forwardIds;
    let track: AudioTrack | undefined;
    let targetIndex = queueIndex;
    let updatedQueueIds = queueIds;
    let updatedOriginalQueueIds = originalQueueIds;

    if (forwardIds.length > 0) {
      for (let i = 0; i < forwardIds.length; i++) {
        const candidateId = forwardIds[i];
        const candidate = candidateId ? tracksById.get(candidateId) : undefined;
        if (candidate) {
          track = candidate;
          nextForwardIds = forwardIds.slice(i + 1);
          const qIdx = queueIds.indexOf(candidate.id);
          if (qIdx >= 0) targetIndex = qIdx;
          break;
        }
      }
      if (!track) nextForwardIds = [];
    }

    // 2. Otherwise advance strictly along the authoritative materialized queue order (queueIndex + 1)
    if (!track) {
      if (updatedQueueIds.length === 0) {
        if (autoQueueRefill && allTracks.length > 0) {
          const refilled = pickAutoRefillTrackIds(allTracks, currentTrackObj, [], historyIds, 10);
          if (refilled.length === 0) return;
          updatedQueueIds = refilled;
          targetIndex = 0;
        } else {
          return;
        }
      } else {
        targetIndex = queueIndex + 1;
        if (targetIndex >= updatedQueueIds.length) {
          if (repeat === 'all') {
            if (shuffle && updatedQueueIds.length > 1) {
              const reshuffled = buildSmartShuffledQueueIds(updatedQueueIds, queueIndex, tracksById, {
                favorRareGems: smartShuffleRareGems,
              });
              // Move anchor to tail so slot 0 is a fresh track rather than repeating the exact track that just finished
              const freshOrder =
                reshuffled.queueIds.length > 1
                  ? [...reshuffled.queueIds.slice(1), reshuffled.queueIds[0]!]
                  : reshuffled.queueIds;
              updatedQueueIds = freshOrder;
            }
            targetIndex = 0;
          } else if (autoQueueRefill && allTracks.length > 0) {
            const extraIds = pickAutoRefillTrackIds(
              allTracks,
              currentTrackObj,
              updatedQueueIds,
              historyIds,
              10
            );
            if (extraIds.length > 0) {
              updatedQueueIds = [...updatedQueueIds, ...extraIds];
              if (!shuffle && updatedOriginalQueueIds.length > 0) {
                updatedOriginalQueueIds = [...updatedOriginalQueueIds, ...extraIds];
              }
              targetIndex = queueIndex + 1;
            } else if (!fromAutoEnd) {
              targetIndex = 0;
            } else {
              set({ isPlaying: false });
              return;
            }
          } else if (!fromAutoEnd) {
            targetIndex = 0;
          } else {
            set({ isPlaying: false });
            return;
          }
        }
      }

      const nextId = updatedQueueIds[targetIndex];
      track = tracksById.get(nextId ?? '');
      if (!track) return;
    }

    // 3. Build transition metadata if Auto-Mix DJ is enabled
    let transitionInfo: AutoMixTransitionInfo | null = null;
    if (autoMixEnabled && currentTrackObj && currentTrackObj.id !== track.id) {
      const pair = scoreAutoMixPair(currentTrackObj, track);
      transitionInfo = {
        fromTrackId: currentTrackObj.id,
        toTrackId: track.id,
        toTitle: track.title,
        fromKey: currentTrackObj.musicalKey ?? null,
        toKey: track.musicalKey ?? null,
        fromCamelot: pair.fromCamelot,
        toCamelot: pair.toCamelot,
        fromBpm: currentTrackObj.bpm ?? null,
        toBpm: track.bpm ?? null,
        compatibilityScore: pair.score,
        compatibilityLabel: pair.label,
        tempoRatio: pair.tempoRatio,
        triggeredAt: Date.now(),
      };
    }

    // 4. Proactively prepare the NEXT track after `track` so Up Next #1 is ALWAYS accurate
    if (autoQueueRefill && repeat === 'off' && updatedQueueIds.length - (targetIndex + 1) < 2 && allTracks.length > 1) {
      const extraIds = pickAutoRefillTrackIds(
        allTracks,
        track,
        updatedQueueIds,
        currentTrackId ? [currentTrackId, ...historyIds] : historyIds,
        10
      );
      if (extraIds.length > 0) {
        updatedQueueIds = [...updatedQueueIds, ...extraIds];
        if (!shuffle && updatedOriginalQueueIds.length > 0) {
          updatedOriginalQueueIds = [...updatedOriginalQueueIds, ...extraIds];
        }
      }
    }

    if (autoMixEnabled && nextForwardIds.length === 0 && updatedQueueIds.length > targetIndex + 2) {
      const promoted = promoteAutoMixNextInQueue(updatedQueueIds, targetIndex, track, tracksById);
      updatedQueueIds = promoted.queueIds;
    }

    const prevId = get().currentTrackId;
    const prevTrack = prevId ? tracksById.get(prevId) : undefined;
    const prevBase = prevTrack ? getNormalizedBaseTitle(prevTrack) : '';

    karaokeClock.setTrackSyncOffsetMs(track.syncOffsetMs ?? 0);
    karaokeClock.anchor(0, performance.now(), audioEngine.getPlaybackRate());

    set({
      queueIds: updatedQueueIds,
      originalQueueIds: updatedOriginalQueueIds,
      queueIndex: targetIndex,
      historyIds: prevId && prevId !== track.id ? [prevId, ...historyIds].slice(0, 500) : historyIds,
      forwardIds: nextForwardIds,
      recentBaseTitles: prevBase ? [prevBase, ...recentBaseTitles.filter((b) => b !== prevBase)].slice(0, 50) : recentBaseTitles,
      currentTrackId: track.id,
      currentTime: 0,
      duration: track.duration || 0,
      loopA: null,
      loopB: null,
      autoMixLastTransition: transitionInfo ?? get().autoMixLastTransition,
      waveformPeaks: waveformMemCache.get(track.id) ?? null,
    });
    playTracker.startSession(track.id, track.duration || 0, Date.now());
    useStatsStore.getState().recordTrackOpened(track.id);
    useStemsStore.getState().deactivateStemsForTrackChange(track.id);
    applyTrackDspIfSaved(track);
    audioEngine.setFadeMultiplier(1);
    if (autoMixEnabled) {
      audioEngine.setCrossfadeSeconds(autoMixCrossfadeSec);
      if (transitionInfo) {
        const keyPair =
          transitionInfo.fromCamelot && transitionInfo.toCamelot
            ? `${transitionInfo.fromCamelot} → ${transitionInfo.toCamelot}`
            : transitionInfo.compatibilityLabel;
        const bpmTag = transitionInfo.toBpm ? ` · ${transitionInfo.toBpm} BPM` : '';
        useUIStore.getState().pushHudToast('Auto-Mix DJ', `${keyPair}${bpmTag}`, 'info');
      }
    }
    await audioEngine.loadAndPlay(
      vaultApi.toAudioUrl(track.filePath),
      0,
      autoMixEnabled || audioEngine.getTransitionLengthSec() > 0
    );
    void get().loadLyricsForTrack(track, false);
  },

  previous: async () => {
    const { currentTime, currentTrackId, queueIndex, queueIds, historyIds, forwardIds } = get();
    const preciseTime = Math.max(currentTime, audioEngine.getPreciseCurrentTime());
    if (preciseTime > 3) {
      playTracker.onSeek(0, Date.now());
      karaokeClock.anchor(0, performance.now(), audioEngine.getPlaybackRate());
      audioEngine.seek(0);
      set({ currentTime: 0 });
      return;
    }

    const library = useLibraryStore.getState();

    // Spotify-style back stack: ALWAYS walk backward through actual playback history first
    for (let i = 0; i < historyIds.length; i++) {
      const prevId = historyIds[i];
      if (!prevId) continue;
      const track = library.getTrackById(prevId);
      if (!track) continue;

      const remainingHistory = historyIds.slice(i + 1);
      const nextForward =
        currentTrackId && currentTrackId !== track.id
          ? [currentTrackId, ...forwardIds].slice(0, 500)
          : forwardIds;
      const qIdx = queueIds.indexOf(track.id);

      karaokeClock.setTrackSyncOffsetMs(track.syncOffsetMs ?? 0);
      karaokeClock.anchor(0, performance.now(), audioEngine.getPlaybackRate());

      set({
        currentTrackId: track.id,
        queueIndex: qIdx >= 0 ? qIdx : queueIndex,
        historyIds: remainingHistory,
        forwardIds: nextForward,
        currentTime: 0,
        duration: track.duration || 0,
        loopA: null,
        loopB: null,
        waveformPeaks: waveformMemCache.get(track.id) ?? null,
        snippetPreviewActive: false,
        wasPlayingBeforeSnippet: false,
        error: null,
      });

      playTracker.startSession(track.id, track.duration || 0, Date.now());
      useStatsStore.getState().recordTrackOpened(track.id);
      useStemsStore.getState().deactivateStemsForTrackChange(track.id);
      applyTrackDspIfSaved(track);
      audioEngine.setFadeMultiplier(1);
      await audioEngine.loadAndPlay(
        vaultApi.toAudioUrl(track.filePath),
        0,
        audioEngine.getTransitionLengthSec() > 0
      );
      void get().loadLyricsForTrack(track, false);
      return;
    }

    // Fallback when history stack is empty (start of session): step back in queue
    // Push current track onto forwardIds (not historyIds) so repeated Previous keeps walking backward cleanly.
    const fallbackIdx =
      queueIndex > 0 ? queueIndex - 1 : queueIds.length > 0 ? queueIds.length - 1 : -1;
    if (fallbackIdx >= 0) {
      const fallbackId = queueIds[fallbackIdx];
      const fallbackTrack = fallbackId ? library.getTrackById(fallbackId) : undefined;
      if (fallbackTrack) {
        const nextForward =
          currentTrackId && currentTrackId !== fallbackTrack.id
            ? [currentTrackId, ...forwardIds].slice(0, 500)
            : forwardIds;
        karaokeClock.setTrackSyncOffsetMs(fallbackTrack.syncOffsetMs ?? 0);
        karaokeClock.anchor(0, performance.now(), audioEngine.getPlaybackRate());
        set({
          currentTrackId: fallbackTrack.id,
          queueIndex: fallbackIdx,
          historyIds: [],
          forwardIds: nextForward,
          currentTime: 0,
          duration: fallbackTrack.duration || 0,
          loopA: null,
          loopB: null,
          waveformPeaks: waveformMemCache.get(fallbackTrack.id) ?? null,
          snippetPreviewActive: false,
          wasPlayingBeforeSnippet: false,
          error: null,
        });
        playTracker.startSession(fallbackTrack.id, fallbackTrack.duration || 0, Date.now());
        useStatsStore.getState().recordTrackOpened(fallbackTrack.id);
        audioEngine.setFadeMultiplier(1);
        await audioEngine.loadAndPlay(
          vaultApi.toAudioUrl(fallbackTrack.filePath),
          0,
          audioEngine.getTransitionLengthSec() > 0
        );
        void get().loadLyricsForTrack(fallbackTrack, false);
      }
    }
  },

  seek: (seconds) => {
    playTracker.onSeek(seconds, Date.now());
    karaokeClock.anchor(seconds, performance.now(), audioEngine.getPlaybackRate());
    audioEngine.seek(seconds);
    set({ currentTime: seconds });
  },

  cycleAbLoop: () => {
    const { loopA, loopB, duration } = get();
    const nowSec = audioEngine.getPreciseCurrentTime();
    if (loopA === null) {
      const a = Math.max(0, nowSec);
      set({ loopA: a, loopB: null });
      return { phase: 'A', a, b: null };
    }
    if (loopB === null) {
      const maxDur = duration > 0 ? duration : nowSec + 5;
      const b = Math.min(maxDur, Math.max(loopA + 0.5, nowSec));
      if (b <= loopA + 0.35) {
        set({ loopA: null, loopB: null });
        return { phase: 'cleared', a: null, b: null };
      }
      set({ loopB: b });
      return { phase: 'B', a: loopA, b };
    }
    set({ loopA: null, loopB: null });
    return { phase: 'cleared', a: null, b: null };
  },

  setLoopPoints: (a, b) => {
    if (a !== null && b !== null && b <= a) {
      set({ loopA: b, loopB: a });
      return;
    }
    set({ loopA: a, loopB: b });
  },

  clearAbLoop: () => set({ loopA: null, loopB: null }),

  setSleepTimer: (mode) => {
    clearSleepTimerInterval();
    if (mode === 'off') {
      audioEngine.setFadeMultiplier(1);
      useAmbientStore.getState().setSleepFadeMultiplier(1);
      set({ sleepTimerMode: 'off', sleepTimerEndsAt: null, sleepTimerRemainingSec: 0 });
      return;
    }
    if (mode === 'end-of-track' || mode === 'end-of-queue') {
      audioEngine.setFadeMultiplier(1);
      useAmbientStore.getState().setSleepFadeMultiplier(1);
      set({ sleepTimerMode: mode, sleepTimerEndsAt: null, sleepTimerRemainingSec: 0 });
      return;
    }

    const totalMs = Math.max(1000, Math.round(mode * 60_000));
    const endsAt = Date.now() + totalMs;
    set({
      sleepTimerMode: 'minutes',
      sleepTimerEndsAt: endsAt,
      sleepTimerRemainingSec: Math.ceil(totalMs / 1000),
    });

    sleepTimerInterval = window.setInterval(() => {
      const currentEndsAt = get().sleepTimerEndsAt;
      if (!currentEndsAt) {
        clearSleepTimerInterval();
        return;
      }
      const remainingSec = (currentEndsAt - Date.now()) / 1000;
      if (remainingSec <= 0) {
        clearSleepTimerInterval();
        audioEngine.pause();
        audioEngine.setFadeMultiplier(1);
        useAmbientStore.getState().stopForSleepTimer();
        set({
          sleepTimerMode: 'off',
          sleepTimerEndsAt: null,
          sleepTimerRemainingSec: 0,
          isPlaying: false,
        });
        return;
      }
      const fadeWindowSec = Math.max(5, get().sleepTimerFadeSec || 10);
      if (remainingSec <= fadeWindowSec) {
        const ratio = Math.max(0, remainingSec / fadeWindowSec);
        audioEngine.setFadeMultiplier(ratio);
        useAmbientStore.getState().setSleepFadeMultiplier(ratio);
      } else {
        audioEngine.setFadeMultiplier(1);
        useAmbientStore.getState().setSleepFadeMultiplier(1);
      }
      set({ sleepTimerRemainingSec: Math.ceil(remainingSec) });
    }, 250);
  },

  extendSleepTimer: (extraMinutes) => {
    const s = get();
    if (s.sleepTimerMode !== 'minutes' || !s.sleepTimerEndsAt) return;
    const addMs = Math.max(60_000, Math.round(extraMinutes * 60_000));
    const nextEndsAt = s.sleepTimerEndsAt + addMs;
    audioEngine.setFadeMultiplier(1);
    useAmbientStore.getState().setSleepFadeMultiplier(1);
    set({
      sleepTimerEndsAt: nextEndsAt,
      sleepTimerRemainingSec: Math.max(1, Math.ceil((nextEndsAt - Date.now()) / 1000)),
    });
  },

  setSleepTimerFadeSec: (sec) => {
    set({ sleepTimerFadeSec: sec });
    void get().persistAudioPrefs();
  },

  setStopAfterCurrentTrack: (enabled) => {
    set({ stopAfterCurrentTrack: enabled });
  },

  toggleStopAfterCurrentTrack: () => {
    const next = !get().stopAfterCurrentTrack;
    set({ stopAfterCurrentTrack: next });
    return next;
  },

  saveCurrentDspToTrack: (trackId) => {
    const track = useLibraryStore.getState().getTrackById(trackId);
    if (!track) return null;
    const s = get();
    const eqPresetId = useEqStore.getState().presetId;
    const vocalCleaner = useStemsStore.getState().vocalCleaner;
    const profile: TrackDspProfile = {
      slowedReverb: { ...s.slowedReverb },
      studioFx: { ...s.studioFx },
      eqPresetId,
      vocalCleaner: { ...vocalCleaner },
      savedAt: Date.now(),
    };
    useLibraryStore.getState().updateTrack(trackId, { dspProfile: profile });
    if (s.currentTrackId === trackId) {
      if (!globalDspBaseline) {
        globalDspBaseline = {
          slowedReverb: {
            enabled: false,
            speed: 0.8,
            tapePitchShift: true,
            wetMix: 0.42,
            decay: 3.2,
          },
          studioFx: {
            spatial8DEnabled: false,
            spatial8DSpeed: 0.14,
            spatial8DDepth: 0.82,
            nightcoreEnabled: false,
            nightcoreSpeed: 1.2,
            nightcorePitchShift: true,
            lofiEnabled: false,
            lofiWarmth: 0.55,
            lofiCrackle: 0.18,
          },
          eqPresetId: 'flat',
        };
      }
      set({ activeTrackDspId: trackId });
    }
    return profile;
  },

  clearTrackDspProfile: (trackId) => {
    useLibraryStore.getState().updateTrack(trackId, { dspProfile: null });
    if (get().currentTrackId === trackId) {
      applyTrackDspIfSaved(null);
    }
  },

  playNextInQueue: (trackId) => {
    set((state) => {
      const next = [...state.queueIds];
      const insertAt = Math.max(0, state.queueIndex + 1);
      next.splice(insertAt, 0, trackId);
      return { queueIds: next, forwardIds: [] };
    });
  },

  addToQueue: (trackId) => {
    set((state) => ({ queueIds: [...state.queueIds, trackId] }));
  },

  removeFromQueue: (index) => {
    set((state) => {
      const next = [...state.queueIds];
      next.splice(index, 1);
      let nextIdx = state.queueIndex;
      if (index < nextIdx) nextIdx--;
      else if (index === nextIdx) nextIdx = Math.min(nextIdx, next.length - 1);
      return { queueIds: next, queueIndex: nextIdx };
    });
  },

  moveQueueItem: (from, to) => {
    set((state) => moveQueueItemInArray(state.queueIds, state.queueIndex, from, to));
  },

  moveToPlayNext: (from) => {
    set((state) => ({
      ...moveQueueItemToNext(state.queueIds, state.queueIndex, from),
      forwardIds: [],
    }));
  },

  shuffleRemainingQueue: () => {
    set((state) => ({
      queueIds: shuffleRemainingQueueIds(state.queueIds, state.queueIndex),
      forwardIds: [],
    }));
  },

  clearQueue: () => {
    const current = get().currentTrackId;
    set({
      queueIds: current ? [current] : [],
      originalQueueIds: current ? [current] : [],
      queueIndex: current ? 0 : -1,
      forwardIds: [],
    });
  },

  setQueueOrder: (nextQueueIds) => {
    const current = get().currentTrackId;
    const nextIdx = current ? Math.max(0, nextQueueIds.indexOf(current)) : 0;
    set({ queueIds: nextQueueIds, queueIndex: nextQueueIds.length > 0 ? nextIdx : -1, forwardIds: [] });
  },

  playForwardAtIndex: async (forwardIdx) => {
    const { forwardIds } = get();
    const id = forwardIds[forwardIdx];
    if (!id) return;
    const track = useLibraryStore.getState().getTrackById(id);
    if (!track) return;
    const remainingForward = forwardIds.slice(forwardIdx + 1);
    await get().playTrack(track);
    if (remainingForward.length > 0) {
      set({ forwardIds: remainingForward });
    }
  },

  removeFromForwardStack: (forwardIdx) => {
    set((state) => ({
      forwardIds: state.forwardIds.filter((_, idx) => idx !== forwardIdx),
    }));
  },

  setVolume: (vol) => {
    const clamped = Math.max(0, Math.min(1, vol));
    audioEngine.setVolume(clamped);
    audioEngine.setMuted(false);
    set({ volume: clamped, muted: false });
    void get().persistAudioPrefs();
  },

  toggleMute: () => {
    const nextMuted = !get().muted;
    audioEngine.setMuted(nextMuted);
    set({ muted: nextMuted });
  },

  toggleShuffle: () => {
    get().setShuffle(!get().shuffle);
  },

  setShuffle: (shuffle) => {
    const state = get();
    if (state.shuffle === shuffle) return;
    const tracksById = new Map(useLibraryStore.getState().tracks.map((t) => [t.id, t]));
    const currentTrack = state.currentTrackId ? tracksById.get(state.currentTrackId) : undefined;

    if (shuffle) {
      const savedOriginal = state.originalQueueIds.length > 0 ? state.originalQueueIds : [...state.queueIds];
      const shuffled = buildSmartShuffledQueueIds(state.queueIds, state.queueIndex, tracksById, {
        favorRareGems: state.smartShuffleRareGems,
      });
      let finalQueue = shuffled.queueIds;
      if (state.autoMixEnabled && currentTrack && finalQueue.length > 2) {
        finalQueue = promoteAutoMixNextInQueue(finalQueue, shuffled.queueIndex, currentTrack, tracksById).queueIds;
      }
      set({
        shuffle: true,
        originalQueueIds: savedOriginal,
        queueIds: finalQueue,
        queueIndex: shuffled.queueIndex,
        forwardIds: [],
      });
    } else {
      const restored = restoreUnshuffledQueueIds(
        state.originalQueueIds,
        state.queueIds,
        state.queueIndex,
        state.currentTrackId
      );
      let finalQueue = restored.queueIds;
      if (state.autoMixEnabled && currentTrack && finalQueue.length > restored.queueIndex + 2) {
        finalQueue = promoteAutoMixNextInQueue(finalQueue, restored.queueIndex, currentTrack, tracksById).queueIds;
      }
      set({
        shuffle: false,
        originalQueueIds: [],
        queueIds: finalQueue,
        queueIndex: restored.queueIndex,
      });
    }
  },

  setSmartShuffleRareGems: (smartShuffleRareGems) => {
    set({ smartShuffleRareGems });
    void get().persistAudioPrefs();
  },

  setAutoQueueRefill: (enabled) => {
    const state = get();
    let nextQueueIds = state.queueIds;
    if (enabled && state.repeat === 'off' && state.currentTrackId) {
      const allTracks = useLibraryStore.getState().tracks;
      const currentTrack = allTracks.find((t) => t.id === state.currentTrackId);
      if (nextQueueIds.length - (state.queueIndex + 1) < 2 && allTracks.length > nextQueueIds.length) {
        const extra = pickAutoRefillTrackIds(allTracks, currentTrack, nextQueueIds, state.historyIds, 10);
        if (extra.length > 0) {
          nextQueueIds = [...nextQueueIds, ...extra];
        }
      }
    }
    set({ autoQueueRefill: enabled, queueIds: nextQueueIds });
    void get().persistAudioPrefs();
  },

  toggleAutoQueueRefill: () => {
    const next = !get().autoQueueRefill;
    get().setAutoQueueRefill(next);
    return next;
  },

  setRepeat: (repeat) => set({ repeat }),
  cycleRepeat: () => {
    const order: RepeatMode[] = ['off', 'all', 'one'];
    const idx = order.indexOf(get().repeat);
    set({ repeat: order[(idx + 1) % order.length] ?? 'off' });
  },

  setCrossfadeSeconds: (sec) => {
    const clamped = Math.max(0, Math.min(12, sec));
    audioEngine.setCrossfadeSeconds(clamped);
    set({ crossfadeSeconds: clamped });
    void get().persistAudioPrefs();
  },

  setGaplessEnabled: (gaplessEnabled) => {
    set({ gaplessEnabled });
    void get().persistAudioPrefs();
  },

  setAutoMixEnabled: (enabled) => {
    const state = get();
    audioEngine.setCrossfadeSeconds(enabled ? state.autoMixCrossfadeSec : state.crossfadeSeconds);
    let nextQueueIds = state.queueIds;
    if (enabled && state.currentTrackId && state.queueIds.length > state.queueIndex + 2) {
      const tracksById = new Map(useLibraryStore.getState().tracks.map((t) => [t.id, t]));
      const cur = tracksById.get(state.currentTrackId);
      nextQueueIds = promoteAutoMixNextInQueue(state.queueIds, state.queueIndex, cur, tracksById).queueIds;
    }
    set({ autoMixEnabled: enabled, queueIds: nextQueueIds });
    void get().persistAudioPrefs();
  },

  toggleAutoMix: () => {
    const next = !get().autoMixEnabled;
    get().setAutoMixEnabled(next);
    return next;
  },

  setAutoMixCrossfadeSec: (sec) => {
    const clamped = Math.max(4, Math.min(12, Math.round(sec)));
    if (get().autoMixEnabled) {
      audioEngine.setCrossfadeSeconds(clamped);
    }
    set({ autoMixCrossfadeSec: clamped });
    void get().persistAudioPrefs();
  },

  setAutoMixTempoSync: (enabled) => {
    set({ autoMixTempoSync: enabled });
    void get().persistAudioPrefs();
  },

  setEqConfig: (patch) => {
    const next = { ...get().eqConfig, ...patch };
    audioEngine.setEqConfig(next);
    set({ eqConfig: next });
    void get().persistAudioPrefs();
  },

  applyEqPreset: (presetId) => {
    const preset = EQ_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    get().setEqConfig({
      presetId: preset.id,
      bandsDb: [...preset.bands],
      bassBoostDb: preset.bassBoost ?? 0,
      preampDb: preset.preamp ?? 0,
      enabled: true,
    });
  },

  setSlowedReverb: (patch) => {
    const next = { ...get().slowedReverb, ...patch };
    const nextFx =
      next.enabled && get().studioFx.nightcoreEnabled
        ? { ...get().studioFx, nightcoreEnabled: false }
        : get().studioFx;
    audioEngine.setSlowedReverb(next);
    if (nextFx !== get().studioFx) {
      audioEngine.setStudioFx(nextFx);
    }
    set({ slowedReverb: next, studioFx: nextFx });
    void get().persistAudioPrefs();
  },

  toggleSlowedReverb: () => {
    get().setSlowedReverb({ enabled: !get().slowedReverb.enabled });
  },

  setStudioFx: (patch) => {
    const nextFx = { ...get().studioFx, ...patch };
    const nextSr =
      nextFx.nightcoreEnabled && get().slowedReverb.enabled
        ? { ...get().slowedReverb, enabled: false }
        : get().slowedReverb;
    if (nextSr !== get().slowedReverb) {
      audioEngine.setSlowedReverb(nextSr);
    }
    audioEngine.setStudioFx(nextFx);
    set({ studioFx: nextFx, slowedReverb: nextSr });
    void get().persistAudioPrefs();
  },

  resetStudioFx: () => {
    const cleanFx: StudioFxConfig = {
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
    const cleanSr = { ...get().slowedReverb, enabled: false };
    audioEngine.setSlowedReverb(cleanSr);
    audioEngine.setStudioFx(cleanFx);
    set({ studioFx: cleanFx, slowedReverb: cleanSr });
    void get().persistAudioPrefs();
  },

  setCurrentLyrics: (currentLyrics) => set({ currentLyrics }),

  loadLyricsForTrack: async (track, fetchRemoteIfMissing = false) => {
    if (!shouldShowKaraokeLyrics(track)) {
      if (get().currentTrackId === track.id) {
        set({ currentLyrics: null, lyricsLoading: false });
      }
      return;
    }
    set({ lyricsLoading: true, currentLyrics: null });
    try {
      const local = await vaultApi.lyrics.read(track.id, track.lrcPath);
      const parsedLocal = local?.content ? parseLrc(local.content, local.source) : null;
      const needsAutoHeal =
        Boolean(local?.content && parsedLocal) &&
        isCorruptedJuiceWrldCachedLrc(local!.content, parsedLocal, local!.source);

      if (parsedLocal && !needsAutoHeal) {
        if (get().currentTrackId === track.id) {
          set({ currentLyrics: parsedLocal, lyricsLoading: false });
        }
        return;
      }

      if (needsAutoHeal || fetchRemoteIfMissing || track.juicewrldId) {
        let songId = track.juicewrldId;
        if (!songId && (fetchRemoteIfMissing || needsAutoHeal)) {
          const match = await matchLocalTrackToJuiceWrld(track).catch(() => null);
          songId = match?.detail.id ?? null;
        }
        if (songId) {
          const remote = await fetchJuiceWrldLyrics(songId).catch(() => null);
          if (remote && remote.lines.length > 0) {
            if (remote.rawLrc) {
              const sidecarTarget =
                needsAutoHeal && local?.source === 'sidecar' && track.lrcPath
                  ? track.lrcPath
                  : null;
              await vaultApi.lyrics.write(track.id, remote.rawLrc, sidecarTarget);
              useLibraryStore.getState().updateTrack(track.id, {
                hasSyncedLyrics: remote.synced,
                ...(track.juicewrldId ? {} : { juicewrldId: songId }),
              });
            }
            if (get().currentTrackId === track.id) {
              set({ currentLyrics: remote, lyricsLoading: false });
            }
            return;
          }
        }
      }

      // Offline or unmatched fallback: keep existing local lyrics safely
      if (parsedLocal && get().currentTrackId === track.id) {
        set({ currentLyrics: parsedLocal, lyricsLoading: false });
        return;
      }
    } catch {
      // swallow gracefully
    }
    if (get().currentTrackId === track.id) {
      set({ lyricsLoading: false });
    }
  },

  setWaveformPeaks: (trackId, peaks) => {
    waveformMemCache.set(trackId, peaks);
    if (get().currentTrackId === trackId) {
      set({ waveformPeaks: peaks });
    }
  },

  getCachedWaveform: (trackId) => waveformMemCache.get(trackId),

  pauseForSnippet: () => {
    const wasPlaying = get().isPlaying;
    set({ snippetPreviewActive: true, wasPlayingBeforeSnippet: wasPlaying });
    if (wasPlaying) audioEngine.pause();
  },

  resumeAfterSnippet: () => {
    const shouldResume = get().wasPlayingBeforeSnippet;
    set({ snippetPreviewActive: false, wasPlayingBeforeSnippet: false });
    if (shouldResume && get().currentTrackId) {
      void audioEngine.play();
    }
  },
  };
});
