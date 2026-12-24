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
        dockClassName: `mx-auto w-full ${fullscreen ? 'max-w-[1180px]' : ''} h-[74px] px-4 rounded-2xl border border-white/[0.11] shadow-[0_20px_54px_-14px_rgba(0,0,0,0.86)]`,
        dockStyle: {
          background: fullscreen ? 'rgba(11, 13, 19, 0.72)' : 'rgba(11, 13, 18, 0.74)',
          backdropFilter: 'blur(28px) saturate(1.4)',
          WebkitBackdropFilter: 'blur(28px) saturate(1.4)',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };

    case 'pill-island':
      return {
        outerClassName: fullscreen ? 'px-4 pb-3.5 pt-1' : 'px-4 pb-3',
        dockClassName: `mx-auto w-full ${fullscreen ? 'max-w-[1040px]' : 'max-w-[1220px]'} h-[68px] px-6 rounded-full border border-white/[0.14] shadow-[0_22px_60px_-14px_rgba(0,0,0,0.88)]`,
        dockStyle: {
          background: fullscreen ? 'rgba(10, 12, 18, 0.74)' : 'rgba(10, 12, 18, 0.78)',
          backdropFilter: 'blur(30px) saturate(1.45)',
          WebkitBackdropFilter: 'blur(30px) saturate(1.45)',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };

    case 'ultra-slim':
      return {
        outerClassName: '',
        dockClassName: 'w-full h-[60px] px-4 border-t border-white/[0.08]',
        dockStyle: {
          background: fullscreen ? 'rgba(8, 9, 13, 0.76)' : 'rgba(9, 10, 14, 0.72)',
          backdropFilter: 'blur(24px) saturate(1.3)',
          WebkitBackdropFilter: 'blur(24px) saturate(1.3)',
        },
        isUltraSlim: true,
        isEdgeProgress: false,
      };

    case 'adaptive-glow':
      return {
        outerClassName: '',
        dockClassName: 'w-full h-[78px] px-5 border-t border-[var(--accent)]/35 shadow-[0_-12px_40px_-18px_var(--accent-glow)]',
        dockStyle: {
          background:
            'linear-gradient(180deg, color-mix(in srgb, var(--accent) 16%, rgba(10,12,18,0.82)) 0%, rgba(8,9,13,0.92) 100%)',
          backdropFilter: 'blur(28px) saturate(1.45)',
          WebkitBackdropFilter: 'blur(28px) saturate(1.45)',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };

    case 'edge-progress':
      return {
        outerClassName: '',
        dockClassName: 'relative w-full h-[74px] px-5 border-t border-white/[0.07]',
        dockStyle: {
          background: fullscreen ? 'rgba(9, 10, 14, 0.8)' : 'rgba(9, 10, 14, 0.76)',
          backdropFilter: 'blur(26px) saturate(1.35)',
          WebkitBackdropFilter: 'blur(26px) saturate(1.35)',
        },
        isUltraSlim: false,
        isEdgeProgress: true,
      };

    case 'minimal-matte':
      return {
        outerClassName: '',
        dockClassName: 'w-full h-[74px] px-5 border-t border-white/[0.08]',
        dockStyle: {
          background: '#0a0b0f',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };

    case 'docked':
    default:
      return {
        outerClassName: '',
        dockClassName: 'w-full h-[78px] px-5 border-t border-white/[0.08]',
        dockStyle: {
          background: fullscreen ? 'rgba(9, 10, 14, 0.68)' : 'rgba(9, 10, 14, 0.7)',
          backdropFilter: 'blur(28px) saturate(1.38)',
          WebkitBackdropFilter: 'blur(28px) saturate(1.38)',
        },
        isUltraSlim: false,
        isEdgeProgress: false,
      };
  }
}
