import React from 'react';
import type { KaraokeFrameEvaluation } from '../utils/karaokeTiming';

interface InstrumentalDotsProps {
  compact?: boolean;
  align?: 'left' | 'center' | 'right';
}

/**
 * Spotify / Apple Music style 3-dot instrumental break countdown indicator.
 * Driven purely via CSS custom properties (`--dot-1`, `--dot-2`, `--dot-3`, `--dot-opacity`, `--dot-bass`)
 * mutated imperatively inside the KaraokeClock RAF loop — zero React re-renders.
 */
export const InstrumentalDots = React.forwardRef<HTMLDivElement, InstrumentalDotsProps>(
  ({ compact = false, align = 'center' }, ref) => {
    const dotSize = compact ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5';
    const gap = compact ? 'gap-2.5' : 'gap-3.5';
    const justify =
      align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-start';

    return (
      <div
        ref={ref}
        aria-label="Instrumental countdown"
        className={`karaoke-dots-bar flex items-center ${justify} ${gap} ${
          compact ? 'px-2.5 py-2' : 'px-4 py-3'
        }`}
      >
        <span className={`karaoke-dot ${dotSize}`} data-dot="1" style={{ '--dot-fill': 'var(--dot-1, 0)' } as React.CSSProperties}>
          <span className="karaoke-dot-fill" />
        </span>
        <span className={`karaoke-dot ${dotSize}`} data-dot="2" style={{ '--dot-fill': 'var(--dot-2, 0)' } as React.CSSProperties}>
          <span className="karaoke-dot-fill" />
        </span>
        <span className={`karaoke-dot ${dotSize}`} data-dot="3" style={{ '--dot-fill': 'var(--dot-3, 0)' } as React.CSSProperties}>
          <span className="karaoke-dot-fill" />
        </span>
      </div>
    );
  }
);

InstrumentalDots.displayName = 'InstrumentalDots';

export function applyInstrumentalDotsFrame(
  el: HTMLDivElement | null | undefined,
  evalFrame: KaraokeFrameEvaluation,
  bassEnergy: number,
  isTargetBreak: boolean
): void {
  if (!el) return;
  if (!isTargetBreak) {
    el.style.setProperty('--dot-opacity', '0');
    el.style.setProperty('--dot-bass', '0');
    el.style.setProperty('--dot-1', '0');
    el.style.setProperty('--dot-2', '0');
    el.style.setProperty('--dot-3', '0');
    return;
  }
  el.style.setProperty('--dot-opacity', evalFrame.breakOpacity.toFixed(3));
  el.style.setProperty('--dot-bass', Math.max(0, Math.min(1, bassEnergy)).toFixed(3));
  el.style.setProperty('--dot-1', evalFrame.dot1.toFixed(3));
  el.style.setProperty('--dot-2', evalFrame.dot2.toFixed(3));
  el.style.setProperty('--dot-3', evalFrame.dot3.toFixed(3));
}
