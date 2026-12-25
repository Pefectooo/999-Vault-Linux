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
  EyeOff,
  Eye,
  Gauge,
  Trophy,
  Shuffle,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { findTrackVersions, getVersionDisplayLabel } from '../utils/versionGrouping';
import { formatBytes, formatDuration, formatSampleRate } from '../utils/format';
import { loadWaveformPeaks } from '../utils/waveformPeaks';
import { vaultApi } from '../utils/vaultBridge';
import { TrackCover } from './TrackCover';
import { StarRating } from './StarRating';
import type { AudioTrack } from '../types';

type ActiveDeck = 'A' | 'B';
type BlindSlot = 'X' | 'Y';

interface DualAudioRig {
  ctx: AudioContext;
  audioA: HTMLAudioElement;
  audioB: HTMLAudioElement;
  gainA: GainNode;
  gainB: GainNode;
  master: GainNode;
}

function computeLufsTrim(trackA: AudioTrack | null, trackB: AudioTrack | null): { gainA: number; gainB: number; dbA: number; dbB: number; available: boolean } {
  const lufsA = typeof trackA?.loudnessLufs === 'number' ? trackA.loudnessLufs : null;
  const lufsB = typeof trackB?.loudnessLufs === 'number' ? trackB.loudnessLufs : null;
  if (lufsA !== null && lufsB !== null) {
    // Match the louder track down to the quieter track to prevent digital clipping
    const target = Math.min(lufsA, lufsB);
    const dbA = Math.max(-12, Math.min(6, target - lufsA));
    const dbB = Math.max(-12, Math.min(6, target - lufsB));
    return {
      gainA: Math.pow(10, dbA / 20),
      gainB: Math.pow(10, dbB / 20),
      dbA,
      dbB,
      available: true,
    };
  }
  const gA = typeof trackA?.loudnessGainDb === 'number' ? Math.max(-12, Math.min(6, trackA.loudnessGainDb)) : 0;
  const gB = typeof trackB?.loudnessGainDb === 'number' ? Math.max(-12, Math.min(6, trackB.loudnessGainDb)) : 0;
  if (gA !== 0 || gB !== 0) {
    return {
      gainA: Math.pow(10, gA / 20),
      gainB: Math.pow(10, gB / 20),
      dbA: gA,
      dbB: gB,
      available: true,
    };
  }
  return { gainA: 1, gainB: 1, dbA: 0, dbB: 0, available: false };
}

export const AbComparatorModal: React.FC = () => {
  const abCompareTrackIds = useUIStore((s) => s.abCompareTrackIds);
  const closeAbCompare = useUIStore((s) => s.closeAbCompare);
  const pushToast = useUIStore((s) => s.pushToast);
  const tracks = useLibraryStore((s) => s.tracks);
  const setTrackRating = useLibraryStore((s) => s.setTrackRating);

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

  // Synced Waveform Peaks
  const [peaksA, setPeaksA] = useState<number[]>([]);
  const [peaksB, setPeaksB] = useState<number[]>([]);
  const waveWrapRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Loudness Match & Blind Test Mode
  const [lufsMatch, setLufsMatch] = useState(false);
  const [blindMode, setBlindMode] = useState(false);
  const [blindSwapped, setBlindSwapped] = useState(false);
  const [blindVote, setBlindVote] = useState<BlindSlot | null>(null);
  const [blindRevealed, setBlindRevealed] = useState(false);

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
    setBlindMode(false);
    setBlindVote(null);
    setBlindRevealed(false);
    setError(null);
  }, [abCompareTrackIds, tracks]);

  const trackA = useMemo(() => tracks.find((t) => t.id === deckAId) ?? null, [tracks, deckAId]);
  const trackB = useMemo(() => tracks.find((t) => t.id === deckBId) ?? null, [tracks, deckBId]);
  const lufsTrim = useMemo(() => computeLufsTrim(trackA, trackB), [trackA, trackB]);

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

  // Load waveform peaks for both decks
  useEffect(() => {
    let cancelled = false;
    if (!isOpen || !trackA) {
      setPeaksA([]);
      return;
    }
    void loadWaveformPeaks(trackA.id, { track: trackA, bars: 220 }).then((p) => {
      if (!cancelled) setPeaksA(p);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, trackA?.id, trackA?.filePath]);

  useEffect(() => {
    let cancelled = false;
    if (!isOpen || !trackB) {
      setPeaksB([]);
      return;
    }
    void loadWaveformPeaks(trackB.id, { track: trackB, bars: 220 }).then((p) => {
      if (!cancelled) setPeaksB(p);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, trackB?.id, trackB?.filePath]);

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

  useEffect(() => {
    if (!isOpen || !trackA || !trackB) return;
    const rig = ensureRig();
    rig.audioA.pause();
    rig.audioB.pause();
    setIsPlaying(false);
    setCurrentTime(0);
    setError(null);

    rig.audioA.src = vaultApi.toAudioUrl(trackA.filePath);
    rig.audioB.src = vaultApi.toAudioUrl(trackB.filePath);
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

  // Smooth equal-power 25ms crossfade when switching A <-> B or toggling LUFS Match
  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    const now = rig.ctx.currentTime;
    const fadeSec = 0.025;
    const targetA = activeDeck === 'A' ? (lufsMatch ? lufsTrim.gainA : 1) : 0;
    const targetB = activeDeck === 'B' ? (lufsMatch ? lufsTrim.gainB : 1) : 0;
    rig.gainA.gain.cancelScheduledValues(now);
    rig.gainB.gain.cancelScheduledValues(now);
    rig.gainA.gain.setValueAtTime(rig.gainA.gain.value, now);
    rig.gainB.gain.setValueAtTime(rig.gainB.gain.value, now);
    rig.gainA.gain.linearRampToValueAtTime(targetA, now + fadeSec);
    rig.gainB.gain.linearRampToValueAtTime(targetB, now + fadeSec);
  }, [activeDeck, lufsMatch, lufsTrim.gainA, lufsTrim.gainB]);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    rig.master.gain.setTargetAtTime(volume, rig.ctx.currentTime, 0.02);
  }, [volume]);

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

  const masterDur = Math.max(durationA, durationB, 1);

  // Render synchronized dual waveform canvas (respects blindSwapped ordering when in Blind Test mode!)
  useEffect(() => {
    if (!isOpen) return;
    const canvas = waveCanvasRef.current;
    const wrap = waveWrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(240, Math.floor(rect.width));
      const height = 92;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const midY = height / 2;

      // Loop overlay
      if (loopA !== null && loopB !== null && loopB > loopA) {
        const x1 = (loopA / masterDur) * width;
        const x2 = (loopB / masterDur) * width;
        ctx.fillStyle = 'rgba(245,158,11,0.16)';
        ctx.fillRect(x1, 0, Math.max(2, x2 - x1), height);
        ctx.fillStyle = 'rgba(245,158,11,0.85)';
        ctx.fillRect(x1, 0, 1.5, height);
        ctx.fillRect(x2, 0, 1.5, height);
      }

      // Lane divider
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, midY - 0.5, width, 1);

      const topIsA = !(blindMode && blindSwapped);
      const topPeaks = topIsA ? peaksA : peaksB;
      const botPeaks = topIsA ? peaksB : peaksA;
      const topActive = (topIsA && activeDeck === 'A') || (!topIsA && activeDeck === 'B');
      const botActive = !topActive;
      const headX = Math.max(0, Math.min(width, (currentTime / masterDur) * width));
      const bShiftPx = -(offsetMs / 1000 / masterDur) * width;

      const drawLane = (peaks: number[], laneCenter: number, isActive: boolean, shiftPx: number) => {
        if (peaks.length === 0) return;
        const barW = Math.max(1.5, width / peaks.length - 1);
        const maxH = midY * 0.4;
        for (let i = 0; i < peaks.length; i++) {
          const x = shiftPx + (i / peaks.length) * width;
          if (x < -barW || x > width) continue;
          const amp = Math.max(0.08, peaks[i] ?? 0.1);
          const h = amp * maxH;
          const played = x <= headX;
          if (isActive) {
            ctx.fillStyle = played ? 'rgba(245,158,11,0.95)' : 'rgba(245,158,11,0.42)';
          } else {
            ctx.fillStyle = played ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.15)';
          }
          ctx.fillRect(x, laneCenter - h, barW, h * 2);
        }
      };

      drawLane(topPeaks, midY / 2, topActive, topIsA ? 0 : bShiftPx);
      drawLane(botPeaks, midY + midY / 2, botActive, topIsA ? bShiftPx : 0);

      // Playhead bar
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(headX - 0.75, 0, 1.5, height);

      ctx.restore();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [isOpen, peaksA, peaksB, currentTime, masterDur, offsetMs, activeDeck, loopA, loopB, blindMode, blindSwapped]);

  const handleTogglePlay = async () => {
    const rig = rigRef.current;
    if (!rig || !trackA || !trackB) return;

    if (isPlaying) {
      rig.audioA.pause();
      rig.audioB.pause();
      setIsPlaying(false);
      return;
    }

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

  const startBlindTest = () => {
    const swapped = Math.random() < 0.5;
    setBlindSwapped(swapped);
    setBlindMode(true);
    setBlindVote(null);
    setBlindRevealed(false);
    setPickerSide(null);
    setActiveDeck(swapped ? 'B' : 'A');
  };

  const exitBlindTest = () => {
    setBlindMode(false);
    setBlindVote(null);
    setBlindRevealed(false);
  };

  if (!isOpen) return null;

  const qualityScore = (t: AudioTrack | null): number => {
    if (!t) return 0;
    return (t.lossless ? 10000 : 0) + (t.bitrate ?? 0) + ((t.sampleRate ?? 0) / 1000);
  };
  const qA = qualityScore(trackA);
  const qB = qualityScore(trackB);

  const deckForSlot = (slot: BlindSlot): ActiveDeck => {
    if (slot === 'X') return blindSwapped ? 'B' : 'A';
    return blindSwapped ? 'A' : 'B';
  };
  const activeBlindSlot: BlindSlot = activeDeck === deckForSlot('X') ? 'X' : 'Y';
  const votedTrack =
    blindVote === null
      ? null
      : deckForSlot(blindVote) === 'A'
        ? trackA
        : trackB;

  const cards = blindMode && !blindRevealed
    ? ([
        { key: 'X', label: 'X', deck: deckForSlot('X'), track: deckForSlot('X') === 'A' ? trackA : trackB, dur: deckForSlot('X') === 'A' ? durationA : durationB, higherQuality: false, masked: true },
        { key: 'Y', label: 'Y', deck: deckForSlot('Y'), track: deckForSlot('Y') === 'A' ? trackA : trackB, dur: deckForSlot('Y') === 'A' ? durationA : durationB, higherQuality: false, masked: true },
      ] as const)
    : ([
        { key: 'A', label: blindMode ? (blindSwapped ? 'Y · A' : 'X · A') : 'A', deck: 'A' as const, track: trackA, dur: durationA, higherQuality: qA > qB, masked: false },
        { key: 'B', label: blindMode ? (blindSwapped ? 'X · B' : 'Y · B') : 'B', deck: 'B' as const, track: trackB, dur: durationB, higherQuality: qB > qA, masked: false },
      ] as const);

  return (
    <div
      className="fixed inset-0 z-[72] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeAbCompare();
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0e0f14] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent)]/15 text-[var(--accent)]">
              <GitCompareArrows className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">A/B Version Comparator</h2>
              <p className="text-xs text-white/50">
                Click-free 25ms crossfade · Synced waveforms · Press <span className="font-mono text-white/75">Tab</span> to flip
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* LUFS Loudness Match Toggle */}
            <button
              type="button"
              onClick={() => setLufsMatch((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition ${
                lufsMatch
                  ? 'border-[var(--accent)]/60 bg-[var(--accent)]/18 text-white'
                  : 'border-white/[0.1] bg-white/[0.04] text-white/70 hover:text-white'
              }`}
              title={
                lufsTrim.available
                  ? `Match loudness (A ${lufsTrim.dbA >= 0 ? '+' : ''}${lufsTrim.dbA.toFixed(1)} dB · B ${lufsTrim.dbB >= 0 ? '+' : ''}${lufsTrim.dbB.toFixed(1)} dB)`
                  : 'Loudness matching uses measured LUFS/ReplayGain metadata when available'
              }
            >
              <Gauge className="h-3.5 w-3.5" style={lufsMatch ? { color: 'var(--accent)' } : undefined} />
              <span>LUFS Match</span>
            </button>

            {/* Blind Test Mode Toggle */}
            <button
              type="button"
              onClick={() => (blindMode ? exitBlindTest() : startBlindTest())}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition ${
                blindMode
                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                  : 'border-white/[0.1] bg-white/[0.04] text-white/70 hover:text-white'
              }`}
              title="Randomize Mix X & Mix Y and hide titles/codecs for an unbiased ear test"
            >
              {blindMode ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span>{blindMode ? 'Exit Blind Test' : 'Blind Test'}</span>
            </button>

            <button
              onClick={closeAbCompare}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
              title="Close Comparator"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Dual Deck Selector Cards (or Masked Blind Test X/Y Cards) */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {cards.map((card) => {
              const isSelected = activeDeck === card.deck;
              const isVotedWinner = blindMode && blindVote === (card.deck === deckForSlot('X') ? 'X' : 'Y');
              return (
                <div
                  key={card.key}
                  onClick={() => setActiveDeck(card.deck)}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                    isSelected
                      ? 'border-[var(--accent)]/70 bg-[var(--accent)]/[0.09]'
                      : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20'
                  }`}
                >
                  {card.masked ? (
                    <div className="flex items-center justify-between gap-3 py-2">
                      <div className="flex items-center gap-3.5">
                        <div
                          className={`flex h-12 w-12 items-center justify-center rounded-xl text-lg font-bold font-mono ${
                            isSelected ? 'bg-[var(--accent)] text-black' : 'bg-white/[0.08] text-white'
                          }`}
                        >
                          {card.label}
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-white">Mix {card.label} (Hidden)</div>
                          <div className="text-xs text-white/50 mt-0.5">
                            {isSelected ? 'Audible now · Listen closely' : 'Muted · Click or press Tab'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setBlindVote(card.label as BlindSlot);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                          blindVote === card.label
                            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                            : 'border-white/[0.12] bg-white/[0.06] text-white/80 hover:bg-white/[0.12]'
                        }`}
                      >
                        {blindVote === card.label ? 'Picked ✓' : `Pick ${card.label}`}
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-white/10">
                            <TrackCover track={card.track} iconSize={18} className="h-full w-full" />
                            <div
                              className={`absolute left-1 top-1 flex px-1.5 h-5 items-center justify-center rounded text-[10px] font-bold font-mono ${
                                isSelected ? 'bg-[var(--accent)] text-black' : 'bg-black/75 text-white/80'
                              }`}
                            >
                              {card.label}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold text-white">
                                {card.track?.title ?? 'Select Track'}
                              </span>
                              {blindRevealed && isVotedWinner && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300 shrink-0">
                                  <Trophy className="h-3 w-3" /> Your Pick
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-white/55">
                              {card.track
                                ? `${getVersionDisplayLabel(card.track)} · ${card.track.artist}`
                                : 'No track selected'}
                            </p>
                            <p className="mt-1 font-mono text-[11px] text-white/45 tabular-nums">
                              {card.track
                                ? [
                                    card.track.lossless
                                      ? `${card.track.codec} Lossless`
                                      : card.track.bitrate
                                        ? `${card.track.codec} ${card.track.bitrate}k`
                                        : card.track.codec,
                                    formatSampleRate(card.track.sampleRate),
                                    formatDuration(card.dur),
                                  ].join(' · ')
                                : '—'}
                            </p>
                          </div>
                        </div>

                        {!blindMode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPickerSide(card.deck);
                              setPickerQuery('');
                            }}
                            className="shrink-0 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-white/75 transition-colors hover:bg-white/[0.1] hover:text-white"
                          >
                            Change
                          </button>
                        )}
                      </div>

                      {card.track && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px] text-white/50 tabular-nums">
                          <span>
                            {[
                              card.track.bpm ? `${card.track.bpm} BPM` : null,
                              card.track.musicalKey ?? null,
                              formatBytes(card.track.fileSize),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          <span className={card.higherQuality ? 'font-medium text-emerald-400' : 'text-white/40'}>
                            {isSelected ? 'AUDIBLE NOW' : card.higherQuality ? 'Higher Spec' : 'Muted Deck'}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* Blind Test Action Banner */}
          {blindMode && (
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.07] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              {!blindRevealed ? (
                <>
                  <div className="text-xs text-amber-100/90">
                    {blindVote
                      ? `You picked Mix ${blindVote}. Ready to reveal the actual track & audio spec?`
                      : 'Flip between Mix X and Mix Y using Tab, then pick the version that sounds best.'}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={startBlindTest}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      Re-Shuffle
                    </button>
                    <button
                      type="button"
                      onClick={() => setBlindRevealed(true)}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-black transition"
                      style={{ background: 'var(--accent)' }}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Reveal Identities
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-white">
                    <Trophy className="h-4 w-4 text-amber-300 shrink-0" />
                    <span>
                      {votedTrack
                        ? `Your blind pick (Mix ${blindVote}) was "${votedTrack.title}" (${getVersionDisplayLabel(votedTrack)} · ${votedTrack.codec})`
                        : 'Blind test revealed! Compare the actual track specs above.'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {votedTrack && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-white/60">Rate winner:</span>
                        <StarRating
                          value={votedTrack.rating ?? null}
                          size={14}
                          onChange={(r) => {
                            setTrackRating(votedTrack.id, r);
                            pushToast('Rated Winner', `${votedTrack.title} · ${r ?? 0}★`, 'success');
                          }}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={startBlindTest}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.1] hover:bg-white/[0.16] text-xs font-semibold text-white transition"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      New Blind Round
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Primary A/B Switcher + Synced Dual Waveform Timeline */}
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-xs text-white/55 tabular-nums">
                <span>
                  {blindMode && !blindRevealed ? 'X' : 'A'}: {formatDuration(currentTime)}
                </span>
                <span className="text-white/40">
                  {blindMode && !blindRevealed ? 'Y' : 'B'}: {formatDuration(Math.max(0, currentTime + offsetMs / 1000))}
                  {offsetMs !== 0 ? ` (${offsetMs > 0 ? '+' : ''}${offsetMs} ms)` : ''}
                </span>
                <span>{formatDuration(masterDur)}</span>
              </div>

              <div
                ref={waveWrapRef}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  handleSeek(ratio * masterDur);
                }}
                className="relative h-[92px] cursor-pointer overflow-hidden rounded-xl border border-white/[0.08] bg-black/40"
                title="Click anywhere on synced waveforms to seek both decks simultaneously"
              >
                <canvas ref={waveCanvasRef} className="block h-full w-full" />
                <span className="pointer-events-none absolute left-2 top-1 text-[9.5px] font-mono uppercase text-white/50">
                  {blindMode && !blindRevealed ? 'Mix X' : 'Deck A'}
                </span>
                <span className="pointer-events-none absolute bottom-1 left-2 text-[9.5px] font-mono uppercase text-white/50">
                  {blindMode && !blindRevealed ? 'Mix Y' : 'Deck B'}
                </span>
              </div>
            </div>

            {/* Transport + Giant Instant A/B or X/Y Flip */}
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

              {/* Instant A <-> B (or X <-> Y) Switcher */}
              <div className="flex items-center gap-2">
                <div className="flex rounded-xl border border-white/[0.1] bg-black/40 p-1">
                  {blindMode && !blindRevealed ? (
                    <>
                      <button
                        onClick={() => setActiveDeck(deckForSlot('X'))}
                        className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors ${
                          activeBlindSlot === 'X' ? 'bg-[var(--accent)] text-black' : 'text-white/65 hover:text-white'
                        }`}
                      >
                        Listen X
                      </button>
                      <button
                        onClick={() => setActiveDeck(deckForSlot('Y'))}
                        className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors ${
                          activeBlindSlot === 'Y' ? 'bg-[var(--accent)] text-black' : 'text-white/65 hover:text-white'
                        }`}
                      >
                        Listen Y
                      </button>
                    </>
                  ) : (
                    <>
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
                    </>
                  )}
                </div>
                <button
                  onClick={() => setActiveDeck((d) => (d === 'A' ? 'B' : 'A'))}
                  className="flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.06] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-white/[0.12]"
                  title="Flip Deck (Tab)"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>Flip</span>
                </button>
              </div>
            </div>

            {/* Deck B Intro Sync Offset Slider */}
            <div className="border-t border-white/[0.06] pt-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-white/70">Sync Offset</span>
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

            {/* Volume & LUFS Status Row */}
            <div className="flex items-center justify-between border-t border-white/[0.06] pt-3">
              <span className="text-xs text-white/45 font-mono tabular-nums">
                {lufsMatch
                  ? lufsTrim.available
                    ? `LUFS Match ON · A ${lufsTrim.dbA >= 0 ? '+' : ''}${lufsTrim.dbA.toFixed(1)} dB · B ${lufsTrim.dbB >= 0 ? '+' : ''}${lufsTrim.dbB.toFixed(1)} dB`
                    : 'LUFS Match ON · Unity (no LUFS metadata on one or both tracks)'
                  : siblingVersions.length > 1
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
          {pickerSide && !blindMode && (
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
