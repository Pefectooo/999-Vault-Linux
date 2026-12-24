import React, { useEffect, useRef, useState } from 'react';
import { Moon, X } from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';

const PRESET_MINUTES = [15, 30, 45, 60] as const;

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
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);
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

  const active = mode !== 'off';

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1 rounded-lg transition ${
          active
            ? 'px-2 py-1 bg-white/[0.12] border border-white/15 text-[10.5px] font-mono'
            : 'p-1.5 text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08]'
        }`}
        style={active ? { color: 'var(--accent)' } : undefined}
        title="Smart Sleep Timer (with 10s smooth fade-out)"
      >
        <Moon size={13.5} fill={active ? 'currentColor' : 'none'} />
        {mode === 'minutes' && <span>{formatTimerShort(remainingSec)}</span>}
        {mode === 'end-of-track' && <span>End</span>}
      </button>

      {open && (
        <div
          className={`animate-pop-in absolute bottom-10 ${
            popoverAlign === 'left' ? 'left-0' : 'right-0'
          } w-52 p-2.5 rounded-2xl border border-white/14 bg-[#10131c]/96 backdrop-blur-2xl shadow-2xl z-50 space-y-1.5`}
        >
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-white/60">
              Sleep Timer
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[var(--text-muted)] hover:text-white"
            >
              <X size={12} />
            </button>
          </div>
          <p className="px-2 text-[10px] text-[var(--text-muted)] leading-snug">
            Includes smooth 10-second linear volume fade-out before pausing.
          </p>

          <div className="grid grid-cols-2 gap-1 pt-1">
            {PRESET_MINUTES.map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => {
                  setSleepTimer(mins);
                  setOpen(false);
                  pushToast('Sleep Timer started', `Pausing after ${mins} min with 10s fade-out`, 'info');
                }}
                className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] text-xs font-mono text-white transition"
              >
                {mins}m
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setSleepTimer('end-of-track');
              setOpen(false);
              pushToast('Sleep Timer armed', 'Playback will pause at end of current track', 'info');
            }}
            className={`w-full px-3 py-1.5 rounded-xl text-xs font-medium text-left transition ${
              mode === 'end-of-track'
                ? 'bg-[var(--accent)] text-black'
                : 'bg-white/[0.05] hover:bg-white/[0.12] text-white'
            }`}
          >
            End of Current Track
          </button>

          {active && (
            <button
              type="button"
              onClick={() => {
                setSleepTimer('off');
                setOpen(false);
                pushToast('Sleep Timer cancelled', undefined, 'info');
              }}
              className="w-full px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-300 text-left transition"
            >
              Cancel Timer
            </button>
          )}
        </div>
      )}
    </div>
  );
};
