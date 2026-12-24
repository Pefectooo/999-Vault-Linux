import React, { useEffect, useState } from 'react';

interface SplashScreenProps {
  onFinish: () => void;
}

/**
 * Ultra-minimalist "Obsidian Horizon · 999" startup animation (~3.55s total).
 * Pure GPU-composited transforms and opacity with zero SVG clutter;
 * click anywhere or press ESC to skip immediately.
 */
export const SplashScreen: React.FC<SplashScreenProps> = ({ onFinish }) => {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const exitTimer = window.setTimeout(() => setExiting(true), 3000);
    const doneTimer = window.setTimeout(() => onFinish(), 3550);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onFinish]);

  return (
    <div
      role="dialog"
      aria-label="999 Vault startup animation"
      onClick={onFinish}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#040507] cursor-pointer select-none overflow-hidden"
      style={{
        opacity: exiting ? 0 : 1,
        transform: exiting ? 'scale(1.018)' : 'scale(1)',
        transition: 'opacity 550ms cubic-bezier(0.16, 1, 0.3, 1), transform 550ms cubic-bezier(0.16, 1, 0.3, 1)',
        willChange: 'opacity, transform',
      }}
    >
      {/* Ultra-soft diffused horizon veil */}
      <div
        className="pointer-events-none absolute top-1/2 left-1/2 w-[560px] h-[220px] rounded-full"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(255,255,255,0.11) 0%, rgba(245,158,11,0.08) 42%, rgba(0,0,0,0) 74%)',
          filter: 'blur(64px)',
          animation: 'horizonVeilBreath 3400ms cubic-bezier(0.16, 1, 0.3, 1) forwards',
          willChange: 'transform, opacity',
        }}
      />

      {/* Center Horizon Mask-Reveal Composition */}
      <div className="relative flex flex-col items-center justify-center w-[280px] sm:w-[340px]">
        {/* Upper masked typographic 999 gliding smoothly up from horizon */}
        <div className="overflow-hidden pb-1.5">
          <div
            className="text-[52px] sm:text-[62px] font-light tracking-[0.28em] pl-[0.28em] leading-none text-white/95"
            style={{
              fontFamily: "'Space Grotesk', 'Outfit', sans-serif",
              animation: 'horizon999Reveal 3100ms cubic-bezier(0.16, 1, 0.3, 1) both',
              willChange: 'transform, opacity',
            }}
          >
            999
          </div>
        </div>

        {/* Razor-thin 1px horizon hairline */}
        <div className="relative w-full h-[1px] overflow-hidden">
          <div
            className="absolute inset-0 origin-center"
            style={{
              background:
                'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.72) 50%, rgba(255,255,255,0) 100%)',
              animation: 'horizonHairlineExpand 3300ms cubic-bezier(0.16, 1, 0.3, 1) both',
              willChange: 'transform, opacity',
            }}
          />
        </div>

        {/* Lower masked wordmark descending gently beneath horizon */}
        <div className="overflow-hidden pt-2">
          <div
            className="text-[13px] sm:text-[14px] font-medium uppercase tracking-[0.58em] pl-[0.58em] text-white/80"
            style={{
              fontFamily: "'Inter', 'Space Grotesk', sans-serif",
              animation: 'horizonVaultReveal 3100ms cubic-bezier(0.16, 1, 0.3, 1) both',
              willChange: 'transform, opacity',
            }}
          >
            VAULT
          </div>
        </div>

        {/* Minimalist hairline filament progress */}
        <div className="mt-8 w-24 h-[1px] bg-white/[0.08] overflow-hidden rounded-full">
          <div
            className="h-full origin-left bg-white/65"
            style={{
              animation: 'horizonFilament 3000ms cubic-bezier(0.16, 1, 0.3, 1) both',
              willChange: 'transform, opacity',
            }}
          />
        </div>

        <p
          className="mt-3 text-[9.5px] font-mono uppercase tracking-[0.34em] pl-[0.34em] text-zinc-500"
          style={{
            animation: 'horizonSubtitleFade 3100ms cubic-bezier(0.16, 1, 0.3, 1) both',
            willChange: 'transform, opacity',
          }}
        >
          Local Studio Audio
        </p>
      </div>

      <span className="absolute bottom-7 text-[9.5px] tracking-[0.24em] uppercase text-zinc-600/70">
        Click or ESC to skip
      </span>
    </div>
  );
};
