import type React from 'react';
import type { AppLayoutConfig } from '../types';

export type PlayerDockStyleId = AppLayoutConfig['playerDockStyle'];
export type ScrubberStyleId = AppLayoutConfig['scrubberStyle'];

export const PLAYER_DOCK_OPTIONS: Array<{ id: PlayerDockStyleId; label: string; desc: string }> = [
  { id: 'docked', label: 'Full-Width Docked', desc: 'Balanced frosted glass edge-to-edge bar' },
  { id: 'floating', label: 'Floating Capsule', desc: 'Elevated rounded glass card hovering at bottom' },
  { id: 'pill-island', label: 'Pill Island', desc: 'Centered full-radius floating island dock' },
  { id: 'ultra-slim', label: 'Ultra-Slim (60px)', desc: 'Compact low-profile transport strip' },
  { id: 'adaptive-glow', label: 'Adaptive Glow Glass', desc: 'Cover-tinted glass with luminous top sheen' },
  { id: 'edge-progress', label: 'Edge Progress Bar', desc: 'Clean studio bar with top-edge hairline progress' },
  { id: 'minimal-matte', label: 'Minimal Matte Obsidian', desc: 'Zero-blur pure dark studio console' },
];

export const SCRUBBER_OPTIONS: Array<{ id: ScrubberStyleId; label: string }> = [
  { id: 'line', label: 'Minimal Hairline' },
  { id: 'pill', label: 'Smooth Pill' },
  { id: 'waveform', label: 'Slim Waveform Bars' },
  { id: 'neon', label: 'Neon Glow Line' },
  { id: 'segmented', label: 'Segmented LED' },
  { id: 'ribbon', label: 'Liquid Ribbon' },
  { id: 'dots', label: 'Timeline Dots' },
];

export function getPlayerDockAppearance(
  dockStyle: PlayerDockStyleId,
  fullscreen = false
): {
  outerClassName: string;
  dockClassName: string;
  dockStyle: React.CSSProperties;
  isUltraSlim: boolean;
  isEdgeProgress: boolean;
} {
  switch (dockStyle) {
    case 'floating':
      return {
        outerClassName: fullscreen ? 'px-4 pb-3 pt-1' : 'px-3.5 pb-2.5',
        dockClassName: `mx-auto w-full ${fullscreen ? 'max-w-[1180px]' : ''} h-[74px] px-4 border shadow-[0_20px_54px_-14px_rgba(0,0,0,0.78)]`,
        dockStyle: {
          borderRadius: 'var(--radius-modal, 16px)',
          borderColor: 'color-mix(in srgb, var(--text-primary) 11%, var(--border-subtle))',
          background: fullscreen
            ? 'color-mix(in srgb, var(--bg-elevated) 78%, transparent)'
            : 'color-mix(in srgb, var(--bg-elevated) 82%, transparent)',
          backdropFilter: 'blur(calc(var(--glass-blur, 24px) + 4px)) saturate(1.38)',
          WebkitBackdropFilter: 'blur(calc(var(--glass-blur, 24px) + 4px)) saturate(1.38)',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };

    case 'pill-island':
      return {
        outerClassName: fullscreen ? 'px-4 pb-3.5 pt-1' : 'px-4 pb-3',
        dockClassName: `mx-auto w-full ${fullscreen ? 'max-w-[1040px]' : 'max-w-[1220px]'} h-[68px] px-6 rounded-full border shadow-[0_22px_60px_-14px_rgba(0,0,0,0.82)]`,
        dockStyle: {
          borderColor: 'color-mix(in srgb, var(--text-primary) 13%, var(--border-subtle))',
          background: fullscreen
            ? 'color-mix(in srgb, var(--bg-elevated) 80%, transparent)'
            : 'color-mix(in srgb, var(--bg-elevated) 84%, transparent)',
          backdropFilter: 'blur(calc(var(--glass-blur, 24px) + 6px)) saturate(1.42)',
          WebkitBackdropFilter: 'blur(calc(var(--glass-blur, 24px) + 6px)) saturate(1.42)',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };

    case 'ultra-slim':
      return {
        outerClassName: '',
        dockClassName: 'w-full h-[60px] px-4 border-t',
        dockStyle: {
          borderColor: 'var(--border-subtle)',
          background: fullscreen
            ? 'color-mix(in srgb, var(--bg-elevated) 82%, transparent)'
            : 'color-mix(in srgb, var(--bg-elevated) 78%, transparent)',
          backdropFilter: 'blur(var(--glass-blur, 24px)) saturate(1.3)',
          WebkitBackdropFilter: 'blur(var(--glass-blur, 24px)) saturate(1.3)',
        },
        isUltraSlim: true,
        isEdgeProgress: false,
      };

    case 'adaptive-glow':
      return {
        outerClassName: '',
        dockClassName:
          'w-full h-[78px] px-5 border-t shadow-[0_-12px_40px_-18px_var(--accent-glow)]',
        dockStyle: {
          borderColor: 'color-mix(in srgb, var(--accent) 34%, var(--border-subtle))',
          background:
            'linear-gradient(180deg, color-mix(in srgb, var(--accent) 14%, color-mix(in srgb, var(--bg-elevated) 86%, transparent)) 0%, color-mix(in srgb, var(--bg-base) 92%, transparent) 100%)',
          backdropFilter: 'blur(calc(var(--glass-blur, 24px) + 4px)) saturate(1.4)',
          WebkitBackdropFilter: 'blur(calc(var(--glass-blur, 24px) + 4px)) saturate(1.4)',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };

    case 'edge-progress':
      return {
        outerClassName: '',
        dockClassName: 'relative w-full h-[74px] px-5 border-t',
        dockStyle: {
          borderColor: 'var(--border-subtle)',
          background: fullscreen
            ? 'color-mix(in srgb, var(--bg-elevated) 84%, transparent)'
            : 'color-mix(in srgb, var(--bg-elevated) 82%, transparent)',
          backdropFilter: 'blur(var(--glass-blur, 24px)) saturate(1.34)',
          WebkitBackdropFilter: 'blur(var(--glass-blur, 24px)) saturate(1.34)',
        },
        isUltraSlim: false,
        isEdgeProgress: true,
      };

    case 'minimal-matte':
      return {
        outerClassName: '',
        dockClassName: 'w-full h-[74px] px-5 border-t',
        dockStyle: {
          borderColor: 'var(--border-subtle)',
          background: 'var(--bg-elevated)',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };

    case 'docked':
    default:
      return {
        outerClassName: '',
        dockClassName: 'w-full h-[78px] px-5 border-t',
        dockStyle: {
          borderColor: 'var(--border-subtle)',
          background: fullscreen
            ? 'color-mix(in srgb, var(--bg-elevated) 76%, transparent)'
            : 'color-mix(in srgb, var(--bg-elevated) 78%, transparent)',
          backdropFilter: 'blur(calc(var(--glass-blur, 24px) + 4px)) saturate(1.35)',
          WebkitBackdropFilter: 'blur(calc(var(--glass-blur, 24px) + 4px)) saturate(1.35)',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };
  }
}
