import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  ExternalLink,
  GripHorizontal,
  Heart,
  Maximize2,
  Moon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Waves,
  X,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useAmbientStore } from '../stores/useAmbientStore';
import { TrackCover } from './TrackCover';
import { formatDuration } from '../utils/format';
import { getEraAccent } from '../constants/eras';
import { vaultApi } from '../utils/vaultBridge';

function formatShortCountdown(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export const FloatingMiniPlayerOverlay: React.FC = () => {
  const open = useUIStore((s) => s.floatingMiniPlayerOpen);
  const setOpen = useUIStore((s) => s.setFloatingMiniPlayerOpen);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const setMiniPlayerOpen = useUIStore((s) => s.setMiniPlayerOpen);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const currentLyrics = usePlayerStore((s) => s.currentLyrics);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const sleepTimerRemainingSec = usePlayerStore((s) => s.sleepTimerRemainingSec);
  const stopAfterCurrentTrack = usePlayerStore((s) => s.stopAfterCurrentTrack);

  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const seek = usePlayerStore((s) => s.seek);
  const toggleStopAfterCurrentTrack = usePlayerStore((s) => s.toggleStopAfterCurrentTrack);

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const ambientEnabled = useAmbientStore((s) => s.enabled);
  const toggleAmbient = useAmbientStore((s) => s.toggleEnabled);

  const [showLyrics, setShowLyrics] = useState(true);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 24 };
    return {
      x: Math.max(16, window.innerWidth - 372),
      y: Math.max(72, window.innerHeight - 310),
    };
  });

  const dragRef = useRef<{
    dragging: boolean;
    offsetX: number;
    offsetY: number;
  }>({ dragging: false, offsetX: 0, offsetY: 0 });

  useEffect(() => {
    if (!open) return;
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current.dragging) return;
      const maxX = Math.max(12, window.innerWidth - 360);
      const maxY = Math.max(12, window.innerHeight - 190);
      setPos({
        x: Math.max(12, Math.min(maxX, e.clientX - dragRef.current.offsetX)),
        y: Math.max(12, Math.min(maxY, e.clientY - dragRef.current.offsetY)),
      });
    };
    const onUp = () => {
      dragRef.current.dragging = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [open]);

  const { activeLine, nextLine } = useMemo(() => {
    if (!currentLyrics || !currentLyrics.synced || currentLyrics.lines.length === 0) {
      return { activeLine: '', nextLine: '' };
    }
    const offsetMs = (track?.syncOffsetMs ?? 0) + (currentLyrics.offsetMs ?? 0);
    const ms = currentTime * 1000 + offsetMs;
    const lines = currentLyrics.lines;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]!.startMs <= ms) {
        idx = i;
      } else {
        break;
      }
    }
    if (idx < 0) {
      return { activeLine: '', nextLine: lines[0]?.text ?? '' };
    }
    return {
      activeLine: lines[idx]?.text ?? '',
      nextLine: lines[idx + 1]?.text ?? '',
    };
  }, [currentLyrics, currentTime, track?.syncOffsetMs]);

  if (!open) return null;

  const eraAccent = getEraAccent(track?.eraCode);
  const pct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;

  return (
    <div
      className="fixed z-[82] w-[348px] rounded-2xl border border-white/14 bg-[#0d1018]/94 backdrop-blur-2xl shadow-2xl select-none overflow-hidden"
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
      }}
    >
      {/* Drag Header */}
      <div
        onPointerDown={(e) => {
          dragRef.current = {
            dragging: true,
            offsetX: e.clientX - pos.x,
            offsetY: e.clientY - pos.y,
          };
        }}
        className="flex items-center justify-between px-3 py-2 border-b border-white/[0.08] bg-white/[0.025] cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/75">
          <GripHorizontal size={13} className="text-[var(--text-muted)]" />
          <span>Compact Mini-Player</span>
          {sleepTimerMode === 'minutes' && (
            <span className="font-mono tabular-nums text-[10px] text-amber-300">
              · {formatShortCountdown(sleepTimerRemainingSec)}
            </span>
          )}
          {stopAfterCurrentTrack && (
            <span className="font-mono text-[10px] text-amber-300">· Stop After</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowLyrics((v) => !v)}
            className={`p-1 rounded-lg transition ${
              showLyrics
                ? 'bg-white/[0.12] text-white'
                : 'text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08]'
            }`}
            title={showLyrics ? 'Hide live karaoke strip' : 'Show live karaoke strip'}
          >
            <AlignLeft size={12} />
          </button>
          <button
            type="button"
            onClick={() => setKaraokeOpen(true)}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08] transition"
            title="Open Fullscreen Karaoke"
          >
            <Maximize2 size={12} />
          </button>
          {vaultApi.isElectron && (
            <button
              type="button"
              onClick={() => {
                void vaultApi.mini.toggle().then((opened) => {
                  if (opened) {
                    setMiniPlayerOpen(true);
                    setOpen(false);
                  }
                });
              }}
              className="p-1 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08] transition"
              title="Pop out native desktop mini-window"
            >
              <ExternalLink size={12} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08] transition"
            aria-label="Close floating mini-player"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="p-3.5 space-y-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/[0.06] border border-white/[0.09] shrink-0">
            <TrackCover track={track} iconSize={18} className="w-full h-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-bold text-white truncate">
                {track?.title ?? 'No Track Playing'}
              </span>
              {track?.eraCode && (
                <span className="text-[10px] font-mono font-bold shrink-0" style={{ color: eraAccent }}>
                  · {track.eraCode}
                </span>
              )}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] truncate">
              {track?.artist ?? 'Pick a song from your 999 Vault'}
            </div>
          </div>
          <button
            type="button"
            disabled={!track}
            onClick={() => track && toggleFavorite(track.id)}
            className={`p-1.5 rounded-lg transition shrink-0 disabled:opacity-35 ${
              track?.isFavorite
                ? 'text-rose-400 bg-rose-500/15'
                : 'text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08]'
            }`}
            title={track?.isFavorite ? 'Remove favorite' : 'Favorite track'}
          >
            <Heart size={14} fill={track?.isFavorite ? 'currentColor' : 'none'} />
          </button>
        </div>

        {/* Live Karaoke Strip */}
        {showLyrics && (
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] px-3 py-2 min-h-[46px] flex flex-col justify-center">
            <div
              className="text-xs font-semibold truncate leading-snug"
              style={{ color: activeLine ? eraAccent : 'rgba(255,255,255,0.45)' }}
            >
              {activeLine || (currentLyrics?.synced ? 'Instrumental / Intro...' : 'No synced .LRC for this track')}
            </div>
            {nextLine && (
              <div className="text-[10.5px] text-[var(--text-muted)] truncate mt-0.5 leading-snug">
                {nextLine}
              </div>
            )}
          </div>
        )}

        {/* Interactive Scrubber */}
        <div className="space-y-1.5">
          <div
            onClick={(e) => {
              if (duration <= 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              seek(ratio * duration);
            }}
            className="h-1.5 rounded-full bg-white/[0.12] cursor-pointer overflow-hidden"
          >
            <div
              className="h-full rounded-full transition-all duration-100"
              style={{ width: `${pct}%`, background: eraAccent }}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-mono tabular-nums text-[var(--text-muted)]">
              {formatDuration(currentTime)} / {formatDuration(duration)}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void previous()}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] transition"
                aria-label="Previous track"
              >
                <SkipBack size={14} fill="currentColor" />
              </button>
              <button
                type="button"
                onClick={() => void togglePlayPause()}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#0a0b0f] transition hover:brightness-110"
                style={{ background: eraAccent }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause size={13} fill="currentColor" />
                ) : (
                  <Play size={13} fill="currentColor" className="ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void next()}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] transition"
                aria-label="Next track"
              >
                <SkipForward size={14} fill="currentColor" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleAmbient}
                className={`p-1.5 rounded-lg transition ${
                  ambientEnabled
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08]'
                }`}
                title={ambientEnabled ? 'Disable Ambient Soundscape' : 'Enable Ambient Soundscape'}
              >
                <Waves size={12.5} />
              </button>
              <button
                type="button"
                onClick={() => toggleStopAfterCurrentTrack()}
                className={`p-1.5 rounded-lg transition ${
                  stopAfterCurrentTrack
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08]'
                }`}
                title={stopAfterCurrentTrack ? 'Cancel Stop After Track' : 'Stop After Current Track'}
              >
                {sleepTimerMode !== 'off' ? <Moon size={12.5} /> : <Square size={11.5} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
