import React, { useEffect, useRef, useState } from 'react';
import { Moon, Square, X } from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';

const PRESET_MINUTES = [15, 30, 45, 60] as const;
const FADE_OPTIONS = [5, 10, 20, 30] as const;

function formatTimerShort(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

interface SleepTimerControlProps {
  popoverAlign?: 'left' | 'right';
}

export const SleepTimerControl: React.FC<SleepTimerControlProps> = ({ popoverAlign = 'right' }) => {
  const mode = usePlayerStore((s) => s.sleepTimerMode);
  const remainingSec = usePlayerStore((s) => s.sleepTimerRemainingSec);
  const fadeSec = usePlayerStore((s) => s.sleepTimerFadeSec);
  const stopAfterCurrentTrack = usePlayerStore((s) => s.stopAfterCurrentTrack);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);
  const setSleepTimerFadeSec = usePlayerStore((s) => s.setSleepTimerFadeSec);
  const toggleStopAfterCurrentTrack = usePlayerStore((s) => s.toggleStopAfterCurrentTrack);
  const pushToast = useUIStore((s) => s.pushToast);

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const active = mode !== 'off' || stopAfterCurrentTrack;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1 rounded-lg transition ${
          active
            ? 'px-2 py-1 bg-white/[0.12] border border-white/15 text-[10.5px] font-mono tabular-nums'
            : 'p-1.5 text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08]'
        }`}
        style={active ? { color: 'var(--accent)' } : undefined}
        title={
          stopAfterCurrentTrack
            ? 'Stop After Current Track armed'
            : `Sleep Timer (${fadeSec}s smooth fade-out)`
        }
      >
        <Moon size={13.5} fill={active ? 'currentColor' : 'none'} />
        {mode === 'minutes' && <span>{formatTimerShort(remainingSec)}</span>}
        {mode === 'end-of-track' && <span>End</span>}
        {mode === 'off' && stopAfterCurrentTrack && <span>Stop</span>}
      </button>

      {open && (
        <div
          className={`animate-pop-in absolute bottom-10 ${
            popoverAlign === 'left' ? 'left-0' : 'right-0'
          } w-60 p-3 rounded-2xl border border-white/14 bg-[#10131c]/96 backdrop-blur-2xl shadow-2xl z-50 space-y-2.5`}
        >
          <div className="flex items-center justify-between px-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-white/60">
              Sleep &amp; Stop Timer
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[var(--text-muted)] hover:text-white"
              aria-label="Close sleep timer"
            >
              <X size={12} />
            </button>
          </div>

          {/* Stop After Current Track toggle */}
          <button
            type="button"
            onClick={() => {
              const nextArmed = !stopAfterCurrentTrack;
              toggleStopAfterCurrentTrack();
              pushToast(
                nextArmed ? 'Stop After Current Track' : 'Stop After Track Cleared',
                nextArmed ? 'Playback will stop cleanly when this track finishes.' : undefined,
                'info'
              );
            }}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition ${
              stopAfterCurrentTrack
                ? 'text-[#0a0b0f]'
                : 'bg-white/[0.06] hover:bg-white/[0.12] text-white'
            }`}
            style={stopAfterCurrentTrack ? { background: 'var(--accent)' } : undefined}
          >
            <span className="flex items-center gap-2">
              <Square size={12} fill="currentColor" />
              <span>Stop After Current Track</span>
            </span>
            <span className="text-[10px] font-mono uppercase">
              {stopAfterCurrentTrack ? 'ON' : 'OFF'}
            </span>
          </button>

          <div className="h-px bg-white/[0.08]" />

          {/* Countdown presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Countdown
              </span>
              <span className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                {fadeSec}s fade-out
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {PRESET_MINUTES.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    setSleepTimer(mins);
                    setOpen(false);
                    pushToast(
                      'Sleep Timer Started',
                      `Pausing after ${mins} min with ${fadeSec}s smooth fade-out`,
                      'info'
                    );
                  }}
                  className="px-2 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] text-xs font-mono text-white transition tabular-nums"
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          {/* Fade-out duration selector */}
          <div className="space-y-1">
            <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Fade-Out Duration
            </div>
            <div className="grid grid-cols-4 gap-1">
              {FADE_OPTIONS.map((sec) => {
                const selected = fadeSec === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setSleepTimerFadeSec(sec)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-mono tabular-nums transition ${
                      selected
                        ? 'bg-white text-[#0a0b0f] font-bold'
                        : 'bg-white/[0.05] hover:bg-white/[0.12] text-[var(--text-secondary)] hover:text-white'
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>
          </div>

          {mode !== 'off' && (
            <button
              type="button"
              onClick={() => {
                setSleepTimer('off');
                setOpen(false);
                pushToast('Sleep Timer Cancelled', undefined, 'info');
              }}
              className="w-full px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-300 text-left transition"
            >
              Cancel Sleep Timer
            </button>
          )}
        </div>
      )}
    </div>
  );
};
