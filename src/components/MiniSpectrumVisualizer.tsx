import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { useThemeStore } from '../stores/useThemeStore';

interface MiniSpectrumVisualizerProps {
  bars?: number;
  height?: number;
  active?: boolean;
  className?: string;
}

export const MiniSpectrumVisualizer: React.FC<MiniSpectrumVisualizerProps> = ({
  bars = 28,
  height = 38,
  active = true,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothedRef = useRef<Float32Array>(new Float32Array(bars));
  const accent = useThemeStore((s) => s.getEffectiveTokens().accent);
  const accentSecondary = useThemeStore((s) => s.getEffectiveTokens().accentSecondary);

  useEffect(() => {
    smoothedRef.current = new Float32Array(bars);
  }, [bars]);

  useEffect(() => {
    let rafId = 0;

    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = canvas.clientWidth || 260;
        const h = canvas.clientHeight || height;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const raw = active ? audioEngine.getSpectrumBars(bars) : null;
          const smooth = smoothedRef.current;
          const gap = 3;
          const barW = Math.max(2, (w - gap * (bars - 1)) / bars);

          const grad = ctx.createLinearGradient(0, h, w, 0);
          grad.addColorStop(0, accent || '#f59e0b');
          grad.addColorStop(1, accentSecondary || '#fb7185');
          ctx.fillStyle = grad;

          for (let i = 0; i < bars; i++) {
            const target = active ? (raw?.[i] ?? 0.04) : 0.04;
            const prev = smooth[i] ?? 0.04;
            const next = prev + (target - prev) * (target > prev ? 0.36 : 0.18);
            smooth[i] = next;

            const barH = active ? Math.max(3, Math.round(next * (h - 4))) : 3;
            const x = i * (barW + gap);
            const y = h - barH;
            const r = Math.min(barW / 2, barH / 2, 3);

            ctx.globalAlpha = active ? 0.28 + next * 0.7 : 0.18;
            ctx.beginPath();
            ctx.roundRect(x, y, barW, barH, r);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
      if (active) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [bars, height, active, accent, accentSecondary]);

  return (
    <canvas
      ref={canvasRef}
      style={{ height }}
      className={`w-full block ${className}`}
      aria-label="Live audio frequency spectrum"
    />
  );
};
