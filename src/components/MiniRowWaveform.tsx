import React, { useMemo, useState } from 'react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { formatDuration } from '../utils/format';
import type { AudioTrack } from '../types';

interface MiniRowWaveformProps {
  track: AudioTrack;
  isCurrent: boolean;
  onSeekPlay: (targetSeconds: number) => void;
}

const BAR_COUNT = 22;

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildMiniBars(trackId: string, bpm: number | null, cachedPeaks: number[] | undefined): number[] {
  if (cachedPeaks && cachedPeaks.length >= 8) {
    const out: number[] = [];
    const step = cachedPeaks.length / BAR_COUNT;
    for (let i = 0; i < BAR_COUNT; i++) {
      const start = Math.floor(i * step);
      const end = Math.max(start + 1, Math.floor((i + 1) * step));
      let peak = 0;
      for (let j = start; j < end && j < cachedPeaks.length; j++) {
        if (cachedPeaks[j]! > peak) peak = cachedPeaks[j]!;
      }
      out.push(Math.max(0.18, Math.min(1, peak)));
    }
    return out;
  }

  // Deterministic energy-shaped envelope seeded from trackId + bpm (zero decode overhead)
  let seed = hashString(`${trackId}:${bpm ?? 140}`);
  const out: number[] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const rand = (seed % 1000) / 1000;
    const pos = i / (BAR_COUNT - 1);
    // Natural intro -> chorus -> bridge -> outro curve
    const env = Math.sin(pos * Math.PI) * 0.55 + 0.35 + Math.sin(pos * Math.PI * 3.5) * 0.12;
    const height = Math.max(0.2, Math.min(1, env * (0.62 + rand * 0.45)));
    out.push(height);
  }
  return out;
}

export const MiniRowWaveform: React.FC<MiniRowWaveformProps> = ({
  track,
  isCurrent,
  onSeekPlay,
}) => {
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  const bars = useMemo(() => {
    const cached = usePlayerStore.getState().getCachedWaveform(track.id);
    return buildMiniBars(track.id, track.bpm, cached);
  }, [track.id, track.bpm]);

  const duration = Math.max(1, track.duration || 0);
  const hoverSeconds = hoverRatio !== null ? Math.round(hoverRatio * duration) : null;

  const computeRatio = (e: React.MouseEvent<HTMLDivElement>): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  };

  return (
    <div
      role="slider"
      aria-label={`Seek preview for ${track.title}`}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={hoverSeconds ?? 0}
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        const ratio = computeRatio(e);
        onSeekPlay(ratio * duration);
      }}
      onMouseMove={(e) => setHoverRatio(computeRatio(e))}
      onMouseLeave={() => setHoverRatio(null)}
      title={
        hoverSeconds !== null
          ? `Click to jump to ${formatDuration(hoverSeconds)}`
          : 'Click waveform to play from timestamp'
      }
      className="relative flex items-center gap-[2px] h-6 w-full cursor-pointer select-none px-0.5"
    >
      {bars.map((amp, i) => {
        const barPos = (i + 0.5) / bars.length;
        const active = hoverRatio !== null && barPos <= hoverRatio;
        return (
          <span
            key={i}
            className="flex-1 rounded-full transition-colors duration-75"
            style={{
              height: `${Math.round(amp * 100)}%`,
              background: active
                ? 'var(--accent)'
                : isCurrent
                  ? 'color-mix(in srgb, var(--accent) 60%, rgba(255,255,255,0.35))'
                  : 'rgba(255,255,255,0.28)',
            }}
          />
        );
      })}
      {hoverSeconds !== null && (
        <span
          className="pointer-events-none absolute -top-5 -translate-x-1/2 px-1.5 py-[1px] rounded bg-[#0b0d14]/95 border border-white/15 text-[9.5px] font-mono text-white shadow-md tabular-nums whitespace-nowrap z-20"
          style={{ left: `${Math.max(16, Math.min(84, (hoverRatio ?? 0) * 100))}%` }}
        >
          {formatDuration(hoverSeconds)}
        </span>
      )}
    </div>
  );
};
