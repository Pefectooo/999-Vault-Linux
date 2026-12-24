import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { useThemeStore } from '../stores/useThemeStore';

interface Orb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseRadius: number;
  phase: number;
  band: 'bass' | 'mid' | 'high';
}

export const AudioReactiveBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animatedBg = useThemeStore((s) => s.animatedBg);
  const adaptivePalette = useThemeStore((s) => s.adaptivePalette);

  const configRef = useRef(animatedBg);
  const paletteRef = useRef(adaptivePalette);
  configRef.current = animatedBg;
  paletteRef.current = adaptivePalette;

  useEffect(() => {
    if (!animatedBg.enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const orbs: Orb[] = [
      { x: 0.22, y: 0.28, vx: 0.018, vy: 0.012, baseRadius: 0.34, phase: 0, band: 'bass' },
      { x: 0.78, y: 0.24, vx: -0.014, vy: 0.019, baseRadius: 0.3, phase: 1.7, band: 'mid' },
      { x: 0.52, y: 0.76, vx: 0.013, vy: -0.016, baseRadius: 0.36, phase: 3.1, band: 'bass' },
      { x: 0.18, y: 0.74, vx: 0.016, vy: -0.011, baseRadius: 0.26, phase: 4.4, band: 'high' },
      { x: 0.82, y: 0.68, vx: -0.015, vy: -0.013, baseRadius: 0.28, phase: 5.5, band: 'mid' },
    ];

    const resize = () => {
      // Render at half logical resolution for silky 120–240 FPS blurred fills with tiny GPU cost
      canvas.width = Math.max(320, Math.floor(window.innerWidth * 0.5));
      canvas.height = Math.max(200, Math.floor(window.innerHeight * 0.5));
    };
    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    let lastTime = performance.now();
    let smoothBass = 0;
    let smoothMid = 0;
    let smoothHigh = 0;

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const cfg = configRef.current;
      const pal = paletteRef.current;

      const bands = audioEngine.getAudioBands();
      smoothBass += (bands.bass - smoothBass) * 0.14;
      smoothMid += (bands.mid - smoothMid) * 0.12;
      smoothHigh += (bands.high - smoothHigh) * 0.15;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const colors: [string, string, string] =
        cfg.colorSource === 'adaptive'
          ? [pal.vibrant, pal.dominant, pal.muted]
          : cfg.customColors;

      const speedFactor = 0.2 + cfg.speed * 1.4;
      const react = cfg.reactivity;
      const minDim = Math.min(w, h);

      ctx.globalCompositeOperation = 'screen';

      orbs.forEach((orb, idx) => {
        orb.phase += dt * speedFactor * (0.4 + idx * 0.08);
        orb.x += (orb.vx + Math.sin(orb.phase) * 0.015) * dt * speedFactor;
        orb.y += (orb.vy + Math.cos(orb.phase * 0.85) * 0.014) * dt * speedFactor;

        if (orb.x < 0.06 || orb.x > 0.94) orb.vx *= -1;
        if (orb.y < 0.06 || orb.y > 0.94) orb.vy *= -1;
        orb.x = Math.max(0.05, Math.min(0.95, orb.x));
        orb.y = Math.max(0.05, Math.min(0.95, orb.y));

        const bandVal = orb.band === 'bass' ? smoothBass : orb.band === 'mid' ? smoothMid : smoothHigh;
        const pulse = 1 + bandVal * react * 0.55 + Math.sin(orb.phase * 1.3) * 0.06;
        const radius = orb.baseRadius * minDim * pulse;
        const cx = orb.x * w;
        const cy = orb.y * h;
        const hex = colors[idx % 3] ?? colors[0];

        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        grad.addColorStop(0, `${hex}cc`);
        grad.addColorStop(0.5, `${hex}55`);
        grad.addColorStop(1, `${hex}00`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      });

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [animatedBg.enabled]);

  if (!animatedBg.enabled) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      style={{ opacity: animatedBg.opacity }}
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        className="w-full h-full scale-125"
        style={{
          filter: `blur(${animatedBg.blurPx}px)`,
          transform: 'translate3d(0,0,0) scale(1.22)',
          willChange: 'transform',
        }}
      />
    </div>
  );
};
