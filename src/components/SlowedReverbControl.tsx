import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, ChevronDown, Waves, RotateCcw, Trash2 } from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useUIStore } from '../stores/useUIStore';

interface SlowedReverbControlProps {
  compact?: boolean;
  popoverAlign?: 'left' | 'right' | 'center';
  popoverPlacement?: 'up' | 'down';
}

export const SlowedReverbControl: React.FC<SlowedReverbControlProps> = ({
  compact = false,
  popoverAlign = 'right',
  popoverPlacement = 'up',
}) => {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const slowedReverb = usePlayerStore((s) => s.slowedReverb);
  const toggleSlowedReverb = usePlayerStore((s) => s.toggleSlowedReverb);
  const setSlowedReverb = usePlayerStore((s) => s.setSlowedReverb);
  const saveCurrentDspToTrack = usePlayerStore((s) => s.saveCurrentDspToTrack);
  const clearTrackDspProfile = usePlayerStore((s) => s.clearTrackDspProfile);
  const currentTrack = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const pushHudToast = useUIStore((s) => s.pushHudToast);
  const pushToast = useUIStore((s) => s.pushToast);
  const hasSavedTrackDsp = Boolean(currentTrack?.dspProfile);

  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const handleToggle = () => {
    const nextEnabled = !slowedReverb.enabled;
    toggleSlowedReverb();
    pushHudToast(
      nextEnabled ? `Slowed + Reverb: ${slowedReverb.speed.toFixed(2)}x ON` : 'Slowed + Reverb OFF',
      nextEnabled ? `Reverb ${Math.round(slowedReverb.wetMix * 100)}%` : 'Normal 1.00x',
      'info'
    );
  };

  const alignClass =
    popoverAlign === 'left'
      ? 'left-0'
      : popoverAlign === 'center'
        ? 'left-1/2 -translate-x-1/2'
        : 'right-0';
  const placementClass = popoverPlacement === 'down' ? 'top-full mt-2.5' : 'bottom-full mb-3';

  return (
    <div ref={wrapRef} className="relative inline-flex items-center shrink-0">
      <div
        className={`inline-flex items-center h-8 rounded-lg border overflow-hidden transition ${
          slowedReverb.enabled
            ? 'border-[var(--accent)]/60 shadow-lg'
            : 'border-[var(--border-subtle)] bg-white/[0.05]'
        }`}
        style={
          slowedReverb.enabled
            ? {
                background: 'linear-gradient(135deg, rgba(245,158,11,0.22), rgba(225,29,72,0.16))',
                boxShadow: '0 0 18px var(--accent-glow)',
              }
            : undefined
        }
      >
        <button
          type="button"
          onClick={handleToggle}
          className={`h-full inline-flex items-center justify-center gap-1.5 leading-none ${
            compact ? 'px-2.5 text-[11px]' : 'px-3 text-xs'
          } font-semibold transition hover:bg-white/[0.08] whitespace-nowrap`}
          style={{ color: slowedReverb.enabled ? 'var(--accent)' : 'var(--text-secondary)' }}
          title="Toggle Slowed + Reverb Mode"
        >
          <Waves size={14} className="shrink-0" />
          <span className="leading-none tabular-nums">
            {slowedReverb.enabled ? `${slowedReverb.speed.toFixed(2)}x` : compact ? 'S+R' : 'Slowed'}
          </span>
          {hasSavedTrackDsp && (
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: 'var(--accent)' }}
              title="Custom DSP saved for this track"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="h-full w-6 inline-flex items-center justify-center border-l border-white/10 hover:bg-white/[0.1] text-[var(--text-muted)] hover:text-white transition"
          title="Slowed + Reverb DSP Settings"
          aria-label="Configure Slowed + Reverb"
        >
          <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && (
        <div
          className={`animate-pop-in absolute ${placementClass} ${alignClass} w-80 p-5 rounded-2xl border border-white/12 bg-[#11131a]/95 backdrop-blur-2xl shadow-2xl z-50 space-y-4`}
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Waves size={15} style={{ color: 'var(--accent)' }} />
                <span>Slowed + Reverb DSP</span>
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">Real-time tape speed &amp; convolution hall</p>
            </div>
            <button
              type="button"
              onClick={() =>
                setSlowedReverb({ enabled: true, speed: 0.8, tapePitchShift: true, wetMix: 0.42, decay: 3.2 })
              }
              className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
              title="Reset to 0.80x preset"
            >
              <RotateCcw size={13} />
            </button>
          </div>

          {/* Toggle switch */}
          <div className="flex items-center justify-between py-2 px-3 rounded-xl bg-white/[0.04]">
            <span className="text-xs text-[var(--text-primary)] font-medium">Enable Slowed + Reverb</span>
            <button
              type="button"
              onClick={toggleSlowedReverb}
              className={`w-10 h-5 rounded-full relative transition ${
                slowedReverb.enabled ? '' : 'bg-white/15'
              }`}
              style={slowedReverb.enabled ? { background: 'var(--accent)' } : undefined}
            >
              <span
                className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                  slowedReverb.enabled ? 'left-[22px]' : 'left-0.5'
                }`}
              />
            </button>
          </div>

          {/* Speed Slider */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-[var(--text-secondary)]">Playback Speed</span>
              <span className="font-mono text-white">{slowedReverb.speed.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.25}
              step={0.01}
              value={slowedReverb.speed}
              onChange={(e) => setSlowedReverb({ speed: parseFloat(e.target.value) })}
              className="vault-slider w-full"
            />
            <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)] mt-1">
              <span>0.50x</span>
              <button type="button" onClick={() => setSlowedReverb({ speed: 0.8 })} className="hover:text-white">
                0.80x
              </button>
              <button type="button" onClick={() => setSlowedReverb({ speed: 1.0 })} className="hover:text-white">
                1.00x
              </button>
              <span>1.25x</span>
            </div>
          </div>

          {/* Tape Pitch Shift */}
          <div className="flex items-center justify-between py-2 px-3 rounded-xl bg-white/[0.04]">
            <div>
              <div className="text-xs font-medium text-white">Tape Pitch Shift</div>
              <div className="text-[10.5px] text-[var(--text-muted)]">
                {slowedReverb.tapePitchShift ? 'Authentic pitched-down vinyl feel' : 'Pitch-preserved slowdown'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSlowedReverb({ tapePitchShift: !slowedReverb.tapePitchShift })}
              className={`w-10 h-5 rounded-full relative transition ${
                slowedReverb.tapePitchShift ? '' : 'bg-white/15'
              }`}
              style={slowedReverb.tapePitchShift ? { background: 'var(--accent)' } : undefined}
            >
              <span
                className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                  slowedReverb.tapePitchShift ? 'left-[22px]' : 'left-0.5'
                }`}
              />
            </button>
          </div>

          {/* Reverb Wet/Dry */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-[var(--text-secondary)]">Reverb Wet / Dry</span>
              <span className="font-mono text-white">{Math.round(slowedReverb.wetMix * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={slowedReverb.wetMix}
              onChange={(e) => setSlowedReverb({ wetMix: parseFloat(e.target.value) })}
              className="vault-slider w-full"
            />
          </div>

          {/* Room Size / Decay */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-[var(--text-secondary)]">Room Size / Decay</span>
              <span className="font-mono text-white">{slowedReverb.decay.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={8}
              step={0.1}
              value={slowedReverb.decay}
              onChange={(e) => setSlowedReverb({ decay: parseFloat(e.target.value) })}
              className="vault-slider w-full"
            />
          </div>

          {/* Per-Track Remembered DSP */}
          {currentTrack && (
            <div className="pt-2 border-t border-white/[0.08] flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  saveCurrentDspToTrack(currentTrack.id);
                  pushToast(
                    'Saved DSP for Track',
                    `${currentTrack.title} will auto-restore these FX & speed settings.`,
                    'success'
                  );
                }}
                className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-semibold text-white transition"
              >
                <Bookmark size={12.5} style={hasSavedTrackDsp ? { color: 'var(--accent)' } : undefined} />
                <span>{hasSavedTrackDsp ? 'Update Track DSP' : 'Remember DSP for Track'}</span>
              </button>
              {hasSavedTrackDsp && (
                <button
                  type="button"
                  onClick={() => {
                    clearTrackDspProfile(currentTrack.id);
                    pushToast('Cleared Saved Track DSP', currentTrack.title, 'info');
                  }}
                  className="p-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 transition"
                  title="Forget saved DSP for this track"
                  aria-label="Clear saved track DSP"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
