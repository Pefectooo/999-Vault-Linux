import React from 'react';
import { Loader2, Pause, Play, RotateCcw, Sparkles, Volume2 } from 'lucide-react';
import type { GameAudioStateSnapshot } from '../../audio/GameAudioController';
import type { GameAudioSourceKind } from '../../types';

interface AudioClipDeckProps {
  audioState: GameAudioStateSnapshot;
  unlockedSeconds: number | null;
  stops: Array<{ label: string; seconds: number | null; unlocked: boolean; current: boolean }>;
  variant?: 'standard' | 'grail' | 'era-year';
  roundOver?: boolean;
  onPlay: () => void;
  onStop: () => void;
  onReloadClip?: () => void;
}

function sourceLabel(kind: GameAudioSourceKind): string {
  if (kind === 'juicewrld-stream') return 'juicewrld.io stream';
  if (kind === 'local-vault') return 'Local Vault fallback';
  if (kind === 'local-snippet') return 'Local Snippets Vault';
  return 'Loading audio';
}

export const AudioClipDeck: React.FC<AudioClipDeckProps> = ({
  audioState,
  unlockedSeconds,
  stops,
  variant = 'standard',
  roundOver = false,
  onPlay,
  onStop,
  onReloadClip,
}) => {
  const effectiveDuration =
    unlockedSeconds === null
      ? Math.max(0.5, audioState.duration - audioState.clipStart)
      : Math.min(unlockedSeconds, Math.max(0.5, audioState.duration - audioState.clipStart || unlockedSeconds));

  const progress =
    audioState.playing && audioState.segmentDuration > 0
      ? Math.min(1, audioState.elapsed / audioState.segmentDuration)
      : audioState.elapsed > 0 && !audioState.playing && audioState.segmentDuration > 0
        ? Math.min(1, audioState.elapsed / audioState.segmentDuration)
        : 0;

  const ringRadius = 46;
  const circumference = 2 * Math.PI * ringRadius;
  const dashOffset = circumference * (1 - progress);
  const reactiveScale = audioState.playing ? 1 + audioState.level * 0.14 : 1;

  const isGrail = variant === 'grail';
  const ringAccent = isGrail ? '#f59e0b' : 'var(--accent)';

  const unlockedLabel =
    unlockedSeconds === null
      ? audioState.duration > 0
        ? `Full Snippet (${Math.round(Math.max(1, audioState.duration - audioState.clipStart))}s)`
        : 'Full Snippet'
      : `${unlockedSeconds}s unlocked`;

  return (
    <div className="vault-glass rounded-2xl border border-white/[0.08] p-6 flex flex-col items-center gap-5">
      {/* Subtle Grail Badge (Mode 4) or Quiet Clip Metadata */}
      <div className="w-full flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-[var(--text-secondary)]">
          {isGrail ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-amber-300">
              <Sparkles size={13} className="text-amber-400" />
              <span>Unsurfaced Grail</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] font-medium">
              <Volume2 size={14} style={{ color: ringAccent }} />
              <span>{variant === 'era-year' ? '5-Second Blind Clip' : 'Audio Clip'}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11.5px] font-mono tabular-nums text-[var(--text-muted)]">
          <span>{unlockedLabel}</span>
          {audioState.ready && (
            <>
              <span aria-hidden="true">·</span>
              <span>{sourceLabel(audioState.sourceKind)}</span>
            </>
          )}
        </div>
      </div>

      {/* Circular Play/Replay Button with SVG Progress Ring & Reactive Aura */}
      <div className="relative flex items-center justify-center my-1">
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full transition-transform duration-150 pointer-events-none"
          style={{
            transform: `scale(${reactiveScale})`,
            background: `radial-gradient(circle, color-mix(in srgb, ${ringAccent} 24%, transparent) 0%, transparent 70%)`,
            opacity: audioState.playing ? 0.95 : 0.35,
          }}
        />

        <svg className="w-28 h-28 -rotate-90" viewBox="0 0 108 108" aria-hidden="true">
          <circle
            cx="54"
            cy="54"
            r={ringRadius}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="4.5"
          />
          <circle
            cx="54"
            cy="54"
            r={ringRadius}
            fill="none"
            stroke={ringAccent}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: audioState.playing ? 'none' : 'stroke-dashoffset 180ms ease-out' }}
          />
        </svg>

        <button
          type="button"
          disabled={audioState.loading || !audioState.ready}
          onClick={() => (audioState.playing ? onStop() : onPlay())}
          aria-label={audioState.playing ? 'Stop clip' : 'Play clip'}
          className="absolute w-[76px] h-[76px] rounded-full flex items-center justify-center shadow-[0_10px_30px_rgba(0,0,0,0.5)] transition-transform duration-150 hover:scale-[1.04] active:scale-[0.96] disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            background: isGrail
              ? 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)'
              : 'var(--accent)',
            color: '#0a0b0f',
          }}
        >
          {audioState.loading ? (
            <Loader2 size={26} className="animate-spin" />
          ) : audioState.playing ? (
            <Pause size={26} fill="currentColor" />
          ) : (
            <Play size={28} fill="currentColor" className="ml-1" />
          )}
        </button>
      </div>

      {/* Minimalist Live Audio-Reactive Waveform Bars */}
      <div
        className="w-full max-w-md h-10 flex items-end justify-center gap-[4px] px-2"
        aria-hidden="true"
      >
        {audioState.bars.map((val, idx) => {
          const heightPct = audioState.playing ? Math.max(14, Math.round(val * 100)) : 14;
          return (
            <span
              key={idx}
              className="flex-1 rounded-full transition-transform duration-75"
              style={{
                height: `${heightPct}%`,
                background: audioState.playing
                  ? ringAccent
                  : 'rgba(255,255,255,0.16)',
                opacity: audioState.playing ? 0.55 + val * 0.45 : 0.6,
              }}
            />
          );
        })}
      </div>

      {/* Progressive Duration Stops Bar (Modes 1 & 4) */}
      {stops.length > 1 && (
        <div className="w-full max-w-lg space-y-2">
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }}>
            {stops.map((st) => (
              <div key={st.label} className="space-y-1">
                <div
                  className="h-1.5 rounded-full transition-colors duration-200"
                  style={{
                    background: st.current
                      ? ringAccent
                      : st.unlocked
                        ? `color-mix(in srgb, ${ringAccent} 55%, rgba(255,255,255,0.2))`
                        : 'rgba(255,255,255,0.09)',
                  }}
                />
                <div
                  className={`text-center text-[10.5px] font-mono tabular-nums ${
                    st.current
                      ? 'text-white font-semibold'
                      : st.unlocked
                        ? 'text-[var(--text-secondary)]'
                        : 'text-[var(--text-muted)]'
                  }`}
                >
                  {st.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Time Readout / Error State */}
      {audioState.error ? (
        <div className="flex items-center gap-3 text-xs text-rose-300">
          <span>{audioState.error}</span>
          {onReloadClip && (
            <button
              type="button"
              onClick={onReloadClip}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-white transition"
            >
              <RotateCcw size={12} />
              <span>Retry</span>
            </button>
          )}
        </div>
      ) : (
        <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
          {audioState.loading
            ? 'Buffering audio clip...'
            : audioState.playing
              ? `${audioState.elapsed.toFixed(1)}s / ${effectiveDuration.toFixed(1)}s`
              : roundOver
                ? `Click Play to replay ${unlockedSeconds === null ? 'full snippet' : `${effectiveDuration.toFixed(1)}s preview`}`
                : 'Press Play to hear the clip'}
        </div>
      )}
    </div>
  );
};
