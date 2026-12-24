import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Play,
  Pause,
  ArrowLeftRight,
  Repeat,
  RotateCcw,
  Search,
  Check,
  Volume2,
  GitCompareArrows,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { findTrackVersions, getVersionDisplayLabel } from '../utils/versionGrouping';
import { formatBytes, formatDuration, formatSampleRate } from '../utils/format';
import { vaultApi } from '../utils/vaultBridge';
import { TrackCover } from './TrackCover';
import type { AudioTrack } from '../types';

type ActiveDeck = 'A' | 'B';

interface DualAudioRig {
  ctx: AudioContext;
  audioA: HTMLAudioElement;
  audioB: HTMLAudioElement;
  gainA: GainNode;
  gainB: GainNode;
  master: GainNode;
}

export const AbComparatorModal: React.FC = () => {
  const abCompareTrackIds = useUIStore((s) => s.abCompareTrackIds);
  const closeAbCompare = useUIStore((s) => s.closeAbCompare);
  const tracks = useLibraryStore((s) => s.tracks);

  const [deckAId, setDeckAId] = useState<string>('');
  const [deckBId, setDeckBId] = useState<string>('');
  const [activeDeck, setActiveDeck] = useState<ActiveDeck>('A');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [durationA, setDurationA] = useState(0);
  const [durationB, setDurationB] = useState(0);
  const [offsetMs, setOffsetMs] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [pickerSide, setPickerSide] = useState<ActiveDeck | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const rigRef = useRef<DualAudioRig | null>(null);
  const activeDeckRef = useRef<ActiveDeck>('A');
  const offsetMsRef = useRef<number>(0);
  const loopARef = useRef<number | null>(null);
  const loopBRef = useRef<number | null>(null);

  activeDeckRef.current = activeDeck;
  offsetMsRef.current = offsetMs;
  loopARef.current = loopA;
  loopBRef.current = loopB;

  const isOpen = abCompareTrackIds !== null;

  // Populate initial Deck A & Deck B when modal opens
  useEffect(() => {
    if (!abCompareTrackIds) return;
    const [initA, initB] = abCompareTrackIds;
    const trackA = tracks.find((t) => t.id === initA) ?? tracks[0] ?? null;
    if (!trackA) return;

    let resolvedB = initB ? tracks.find((t) => t.id === initB) ?? null : null;
    if (!resolvedB) {
      const siblings = findTrackVersions(trackA, tracks).filter((v) => v.id !== trackA.id);
      resolvedB = siblings[0] ?? tracks.find((t) => t.id !== trackA.id) ?? trackA;
    }

    setDeckAId(trackA.id);
    setDeckBId(resolvedB?.id ?? trackA.id);
    setActiveDeck('A');
    setIsPlaying(false);
    setCurrentTime(0);
    setOffsetMs(0);
    setLoopA(null);
    setLoopB(null);
    setPickerSide(null);
    setPickerQuery('');
    setError(null);
  }, [abCompareTrackIds, tracks]);

  const trackA = useMemo(() => tracks.find((t) => t.id === deckAId) ?? null, [tracks, deckAId]);
  const trackB = useMemo(() => tracks.find((t) => t.id === deckBId) ?? null, [tracks, deckBId]);

  const siblingVersions = useMemo(() => {
    if (!trackA) return [];
    return findTrackVersions(trackA, tracks);
  }, [trackA, tracks]);

  const pickerResults = useMemo(() => {
    if (!pickerSide) return [];
    const q = pickerQuery.trim().toLowerCase();
    const list = q
      ? tracks.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            (t.eraCode ?? '').toLowerCase().includes(q) ||
            t.fileName.toLowerCase().includes(q)
        )
      : [...siblingVersions, ...tracks.filter((t) => !siblingVersions.some((v) => v.id === t.id))];
    return list.slice(0, 40);
  }, [pickerSide, pickerQuery, tracks, siblingVersions]);

  const teardownRig = () => {
    const rig = rigRef.current;
    if (!rig) return;
    try {
      rig.audioA.pause();
      rig.audioB.pause();
      rig.audioA.removeAttribute('src');
      rig.audioB.removeAttribute('src');
      rig.audioA.load();
      rig.audioB.load();
    } catch {
      // ignore cleanup errors
    }
    void rig.ctx.close().catch(() => {});
    rigRef.current = null;
  };

  // Tear down audio when modal closes or unmounts
  useEffect(() => {
    if (!isOpen) {
      teardownRig();
      setIsPlaying(false);
    }
    return () => {
      teardownRig();
    };
  }, [isOpen]);

  const ensureRig = (): DualAudioRig => {
    if (rigRef.current) return rigRef.current;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const audioA = new Audio();
    const audioB = new Audio();
    audioA.crossOrigin = 'anonymous';
    audioB.crossOrigin = 'anonymous';
    audioA.preload = 'auto';
    audioB.preload = 'auto';

    const srcA = ctx.createMediaElementSource(audioA);
    const srcB = ctx.createMediaElementSource(audioB);
    const gainA = ctx.createGain();
    const gainB = ctx.createGain();
    const master = ctx.createGain();

    gainA.gain.value = activeDeckRef.current === 'A' ? 1 : 0;
    gainB.gain.value = activeDeckRef.current === 'B' ? 1 : 0;
    master.gain.value = volume;

    srcA.connect(gainA);
    srcB.connect(gainB);
    gainA.connect(master);
    gainB.connect(master);
    master.connect(ctx.destination);

    const rig: DualAudioRig = { ctx, audioA, audioB, gainA, gainB, master };
    rigRef.current = rig;
    return rig;
  };

  // Load tracks into Deck A and Deck B whenever selection changes
  useEffect(() => {
    if (!isOpen || !trackA || !trackB) return;
    const rig = ensureRig();
    rig.audioA.pause();
    rig.audioB.pause();
    setIsPlaying(false);
    setCurrentTime(0);
    setError(null);

    const urlA = vaultApi.toAudioUrl(trackA.filePath);
    const urlB = vaultApi.toAudioUrl(trackB.filePath);
    rig.audioA.src = urlA;
    rig.audioB.src = urlB;
    rig.audioA.load();
    rig.audioB.load();

    setDurationA(trackA.duration || 0);
    setDurationB(trackB.duration || 0);

    const onMetaA = () => {
      if (Number.isFinite(rig.audioA.duration)) setDurationA(rig.audioA.duration);
    };
    const onMetaB = () => {
      if (Number.isFinite(rig.audioB.duration)) setDurationB(rig.audioB.duration);
    };
    const onEndedA = () => {
      if (activeDeckRef.current === 'A') {
        rig.audioA.pause();
        rig.audioB.pause();
        setIsPlaying(false);
      }
    };

    rig.audioA.addEventListener('loadedmetadata', onMetaA);
    rig.audioB.addEventListener('loadedmetadata', onMetaB);
    rig.audioA.addEventListener('ended', onEndedA);

    return () => {
      rig.audioA.removeEventListener('loadedmetadata', onMetaA);
      rig.audioB.removeEventListener('loadedmetadata', onMetaB);
      rig.audioA.removeEventListener('ended', onEndedA);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, trackA?.id, trackB?.id]);

  // Smooth equal-power 25ms crossfade when switching A <-> B
  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    const now = rig.ctx.currentTime;
    const fadeSec = 0.025;
    rig.gainA.gain.cancelScheduledValues(now);
    rig.gainB.gain.cancelScheduledValues(now);
    rig.gainA.gain.setValueAtTime(rig.gainA.gain.value, now);
    rig.gainB.gain.setValueAtTime(rig.gainB.gain.value, now);
    rig.gainA.gain.linearRampToValueAtTime(activeDeck === 'A' ? 1 : 0, now + fadeSec);
    rig.gainB.gain.linearRampToValueAtTime(activeDeck === 'B' ? 1 : 0, now + fadeSec);
  }, [activeDeck]);

  // Volume update
  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    rig.master.gain.setTargetAtTime(volume, rig.ctx.currentTime, 0.02);
  }, [volume]);

  // Apply offset change immediately to Deck B
  const syncDeckBToA = (targetSecA: number, msOffset: number) => {
    const rig = rigRef.current;
    if (!rig) return;
    const maxB = Number.isFinite(rig.audioB.duration) && rig.audioB.duration > 0 ? rig.audioB.duration : durationB || 9999;
    const targetB = Math.max(0, Math.min(maxB - 0.05, targetSecA + msOffset / 1000));
    if (Math.abs(rig.audioB.currentTime - targetB) > 0.03) {
      try {
        rig.audioB.currentTime = targetB;
      } catch {
        // ignore seek before ready
      }
    }
  };

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    syncDeckBToA(rig.audioA.currentTime || currentTime, offsetMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offsetMs]);

  // Drift guard & playhead ticker + A-B loop enforcement
  useEffect(() => {
    if (!isOpen || !isPlaying) return;
    const id = window.setInterval(() => {
      const rig = rigRef.current;
      if (!rig) return;
      const tA = rig.audioA.currentTime || 0;
      const la = loopARef.current;
      const lb = loopBRef.current;

      if (la !== null && lb !== null && lb > la && tA >= lb) {
        rig.audioA.currentTime = la;
        syncDeckBToA(la, offsetMsRef.current);
        setCurrentTime(la);
        return;
      }

      // Gentle drift re-sync if Deck B drifts > 45ms from Deck A + offset
      const expectedB = Math.max(0, tA + offsetMsRef.current / 1000);
      const maxB = Number.isFinite(rig.audioB.duration) && rig.audioB.duration > 0 ? rig.audioB.duration : 9999;
      if (expectedB < maxB - 0.1 && Math.abs((rig.audioB.currentTime || 0) - expectedB) > 0.045) {
        try {
          rig.audioB.currentTime = expectedB;
        } catch {
          // ignore
        }
      }
      setCurrentTime(tA);
    }, 50);

    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying]);

  // Hotkeys inside modal: Tab toggles A/B, Space toggles play/pause, Esc closes
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') setPickerSide(null);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        setActiveDeck((d) => (d === 'A' ? 'B' : 'A'));
      } else if (e.key === ' ') {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeAbCompare();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPlaying, trackA?.id, trackB?.id]);

  const handleTogglePlay = async () => {
    const rig = rigRef.current;
    if (!rig || !trackA || !trackB) return;

    if (isPlaying) {
      rig.audioA.pause();
      rig.audioB.pause();
      setIsPlaying(false);
      return;
    }

    // CRITICAL AUDIO RULE: pause main music player whenever A/B Comparator plays
    usePlayerStore.getState().pause();

    try {
      if (rig.ctx.state === 'suspended') {
        await rig.ctx.resume();
      }
      syncDeckBToA(rig.audioA.currentTime || 0, offsetMsRef.current);
      await Promise.all([rig.audioA.play(), rig.audioB.play()]);
      setIsPlaying(true);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start synchronized playback');
      setIsPlaying(false);
    }
  };

  const handleSeek = (sec: number) => {
    const rig = rigRef.current;
    if (!rig) return;
    const maxDur = Math.max(durationA, 1);
    const clamped = Math.max(0, Math.min(maxDur - 0.05, sec));
    try {
      rig.audioA.currentTime = clamped;
    } catch {
      // ignore
    }
    syncDeckBToA(clamped, offsetMsRef.current);
    setCurrentTime(clamped);
  };

  const handleCycleLoop = () => {
    if (loopA === null) {
      setLoopA(currentTime);
      setLoopB(null);
    } else if (loopB === null) {
      const targetB = Math.max(loopA + 1, currentTime);
      setLoopB(targetB);
    } else {
      setLoopA(null);
      setLoopB(null);
    }
  };

  const handleSelectTrack = (t: AudioTrack) => {
    if (pickerSide === 'A') setDeckAId(t.id);
    else if (pickerSide === 'B') setDeckBId(t.id);
    setPickerSide(null);
    setPickerQuery('');
  };

  if (!isOpen) return null;

  const masterDur = Math.max(durationA, durationB, 1);
  const progressPct = Math.min(100, Math.max(0, (currentTime / masterDur) * 100));
  const loopAPct = loopA !== null ? Math.min(100, (loopA / masterDur) * 100) : null;
  const loopBPct = loopB !== null ? Math.min(100, (loopB / masterDur) * 100) : null;

  const qualityScore = (t: AudioTrack | null): number => {
    if (!t) return 0;
    return (t.lossless ? 10000 : 0) + (t.bitrate ?? 0) + ((t.sampleRate ?? 0) / 1000);
  };
  const qA = qualityScore(trackA);
  const qB = qualityScore(trackB);

  return (
    <div
      className="fixed inset-0 z-[72] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeAbCompare();
      }}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0e0f14] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent)]/15 text-[var(--accent)]">
              <GitCompareArrows className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">A/B Version Comparator</h2>
              <p className="text-xs text-white/50">
                Click-free 25ms crossfade at the exact millisecond · Press <span className="font-mono text-white/75">Tab</span> to flip A ↔ B
              </p>
            </div>
          </div>
          <button
            onClick={closeAbCompare}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
            title="Close Comparator"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Dual Deck Selector Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {(
              [
                { side: 'A' as const, track: trackA, duration: durationA, higherQuality: qA > qB },
                { side: 'B' as const, track: trackB, duration: durationB, higherQuality: qB > qA },
              ] as const
            ).map(({ side, track: deckTrack, duration: deckDur, higherQuality }) => {
              const isSelected = activeDeck === side;
              return (
                <div
                  key={side}
                  onClick={() => setActiveDeck(side)}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                    isSelected
                      ? 'border-[var(--accent)]/70 bg-[var(--accent)]/[0.09]'
                      : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-white/10">
                        <TrackCover track={deckTrack} iconSize={18} className="h-full w-full" />
                        <div
                          className={`absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold ${
                            isSelected ? 'bg-[var(--accent)] text-black' : 'bg-black/75 text-white/80'
                          }`}
                        >
                          {side}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-white">
                            {deckTrack?.title ?? 'Select Track'}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-white/55">
                          {deckTrack
                            ? `${getVersionDisplayLabel(deckTrack)} · ${deckTrack.artist}`
                            : 'No track selected'}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-white/45 tabular-nums">
                          {deckTrack
                            ? [
                                deckTrack.lossless
                                  ? `${deckTrack.codec} Lossless`
                                  : deckTrack.bitrate
                                  ? `${deckTrack.codec} ${deckTrack.bitrate}k`
                                  : deckTrack.codec,
                                formatSampleRate(deckTrack.sampleRate),
                                formatDuration(deckDur),
                              ].join(' · ')
                            : '—'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPickerSide(side);
                        setPickerQuery('');
                      }}
                      className="shrink-0 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-white/75 transition-colors hover:bg-white/[0.1] hover:text-white"
                    >
                      Change
                    </button>
                  </div>

                  {/* Compact Audio Spec Row */}
                  {deckTrack && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px] text-white/50 tabular-nums">
                      <span>
                        {[
                          deckTrack.bpm ? `${deckTrack.bpm} BPM` : null,
                          deckTrack.musicalKey ?? null,
                          formatBytes(deckTrack.fileSize),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      <span className={higherQuality ? 'font-medium text-emerald-400' : 'text-white/40'}>
                        {isSelected ? 'AUDIBLE NOW' : higherQuality ? 'Higher Spec' : 'Muted Deck'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Primary A/B Switcher + Transport Bar */}
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-4">
            {/* Synchronized Timeline Scrubber */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-xs text-white/55 tabular-nums">
                <span>A: {formatDuration(currentTime)}</span>
                <span className="text-white/40">
                  B: {formatDuration(Math.max(0, currentTime + offsetMs / 1000))}
                  {offsetMs !== 0 ? ` (${offsetMs > 0 ? '+' : ''}${offsetMs} ms)` : ''}
                </span>
                <span>{formatDuration(masterDur)}</span>
              </div>

              <div
                className="relative flex h-7 cursor-pointer items-center rounded-lg bg-white/[0.04] px-1"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  handleSeek(ratio * masterDur);
                }}
              >
                {/* Loop range highlight */}
                {loopAPct !== null && loopBPct !== null && (
                  <div
                    className="pointer-events-none absolute inset-y-1 rounded bg-[var(--accent)]/25 border-x border-[var(--accent)]"
                    style={{ left: `${loopAPct}%`, width: `${Math.max(1, loopBPct - loopAPct)}%` }}
                  />
                )}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }}
                  />
                </div>
                <div
                  className="pointer-events-none absolute h-4 w-1 -translate-x-1/2 rounded-full bg-white shadow"
                  style={{ left: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Transport + Giant Instant A/B Flip */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void handleTogglePlay()}
                  className="flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black transition-transform hover:scale-[1.02] active:scale-[0.98]"
                >
                  {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
                  <span>{isPlaying ? 'Pause Sync' : 'Play Synced'}</span>
                </button>

                <button
                  onClick={() => handleSeek(0)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] text-white/75 transition-colors hover:bg-white/[0.1] hover:text-white"
                  title="Restart from 0:00"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>

                <button
                  onClick={handleCycleLoop}
                  className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                    loopA !== null
                      ? 'border-[var(--accent)]/60 bg-[var(--accent)]/20 text-white'
                      : 'border-white/[0.1] bg-white/[0.04] text-white/70 hover:text-white'
                  }`}
                  title="Set A-B comparison loop"
                >
                  <Repeat className="h-3.5 w-3.5" />
                  <span>
                    {loopA === null
                      ? 'Loop A-B'
                      : loopB === null
                      ? `A ${formatDuration(loopA)} · Set B`
                      : `${formatDuration(loopA)}–${formatDuration(loopB)}`}
                  </span>
                </button>
              </div>

              {/* Instant A <-> B Switcher */}
              <div className="flex items-center gap-2">
                <div className="flex rounded-xl border border-white/[0.1] bg-black/40 p-1">
                  <button
                    onClick={() => setActiveDeck('A')}
                    className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors ${
                      activeDeck === 'A' ? 'bg-[var(--accent)] text-black' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    Listen A
                  </button>
                  <button
                    onClick={() => setActiveDeck('B')}
                    className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors ${
                      activeDeck === 'B' ? 'bg-[var(--accent)] text-black' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    Listen B
                  </button>
                </div>
                <button
                  onClick={() => setActiveDeck((d) => (d === 'A' ? 'B' : 'A'))}
                  className="flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.06] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-white/[0.12]"
                  title="Flip A/B (Tab)"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>Flip</span>
                </button>
              </div>
            </div>

            {/* Deck B Intro Sync Offset Slider */}
            <div className="border-t border-white/[0.06] pt-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-white/70">Deck B Sync Offset</span>
                <span className="font-mono text-xs text-[var(--accent)] tabular-nums">
                  {offsetMs > 0 ? `+${offsetMs} ms` : `${offsetMs} ms`}
                </span>
              </div>
              <div className="flex flex-1 items-center gap-2 sm:max-w-md">
                <input
                  type="range"
                  min={-5000}
                  max={5000}
                  step={10}
                  value={offsetMs}
                  onChange={(e) => setOffsetMs(Number(e.target.value))}
                  className="flex-1 accent-[var(--accent)]"
                />
              </div>
              <div className="flex items-center gap-1 font-mono text-[11px]">
                {[-100, -10, 0, 10, 100].map((delta) => (
                  <button
                    key={delta}
                    onClick={() =>
                      setOffsetMs((prev) =>
                        delta === 0 ? 0 : Math.max(-5000, Math.min(5000, prev + delta))
                      )
                    }
                    className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-white/70 transition-colors hover:bg-white/[0.1] hover:text-white"
                  >
                    {delta === 0 ? '0' : delta > 0 ? `+${delta}` : delta}
                  </button>
                ))}
              </div>
            </div>

            {/* Volume Row */}
            <div className="flex items-center justify-between border-t border-white/[0.06] pt-3">
              <span className="text-xs text-white/45">
                {siblingVersions.length > 1
                  ? `${siblingVersions.length} detected local versions for this track`
                  : 'Compare any two tracks in your vault side-by-side'}
              </span>
              <div className="flex items-center gap-2">
                <Volume2 className="h-3.5 w-3.5 text-white/55" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="w-24 accent-[var(--accent)]"
                  aria-label="Comparator volume"
                />
              </div>
            </div>

            {error && <p className="text-xs text-rose-400">{error}</p>}
          </div>

          {/* Inline Track Picker Drawer */}
          {pickerSide && (
            <div className="rounded-xl border border-white/[0.12] bg-black/50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-white/70">
                  Choose Track for Deck {pickerSide}
                </span>
                <button
                  onClick={() => setPickerSide(null)}
                  className="text-xs text-white/50 hover:text-white"
                >
                  Cancel
                </button>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/40" />
                <input
                  type="text"
                  autoFocus
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Search by title, version, era, or filename..."
                  className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] py-2 pl-9 pr-3 text-xs text-white placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
              <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
                {pickerResults.map((item) => {
                  const chosen =
                    (pickerSide === 'A' && item.id === deckAId) ||
                    (pickerSide === 'B' && item.id === deckBId);
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleSelectTrack(item)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                        chosen
                          ? 'bg-[var(--accent)]/20 text-white'
                          : 'text-white/80 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate font-medium text-white">{item.title}</p>
                        <p className="truncate text-[11px] text-white/50">
                          {[getVersionDisplayLabel(item), item.eraCode, formatDuration(item.duration)]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                      {chosen && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                    </button>
                  );
                })}
                {pickerResults.length === 0 && (
                  <p className="py-4 text-center text-xs text-white/40">No matching tracks found.</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
