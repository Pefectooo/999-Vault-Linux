import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { useThemeStore } from '../stores/useThemeStore';

export type KaraokeLiveCanvasStyle =
  | 'audio-waveform'
  | 'floating-particles'
  | 'bass-pulse-rings';

interface KaraokeCanvasBackgroundProps {
  style: KaraokeLiveCanvasStyle;
  accentHex: string;
  secondaryHex: string;
  intensity?: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  hueMix: number;
  phase: number;
}

interface PulseRing {
  radius: number;
  maxRadius: number;
  alpha: number;
  lineWidth: number;
  colorIndex: number;
}

function parseHexRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return fallback;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const KaraokeCanvasBackground: React.FC<KaraokeCanvasBackgroundProps> = ({
  style,
  accentHex,
  secondaryHex,
  intensity = 0.85,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animSpeed = useThemeStore((s) => s.layout.animationSpeed);
  const propsRef = useRef({ style, accentHex, secondaryHex, intensity, animSpeed });
  propsRef.current = { style, accentHex, secondaryHex, intensity, animSpeed };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.max(480, Math.floor(window.innerWidth * dpr));
      canvas.height = Math.max(300, Math.floor(window.innerHeight * dpr));
    };
    resize();
    window.addEventListener('resize', resize);

    // Pre-seed particles
    const particles: Particle[] = Array.from({ length: 68 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 41 + 17) % 100) / 100,
      vx: (((i * 29) % 100) / 100 - 0.5) * 0.022,
      vy: -0.008 - ((i * 19) % 100) / 3800,
      size: 1.4 + ((i * 13) % 5) * 0.85,
      alpha: 0.22 + ((i * 31) % 60) / 100,
      hueMix: (i % 3) / 2,
      phase: i * 0.65,
    }));

    // Pre-seed bass pulse rings
    const rings: PulseRing[] = [
      { radius: 0.12, maxRadius: 0.72, alpha: 0.45, lineWidth: 2.4, colorIndex: 0 },
      { radius: 0.34, maxRadius: 0.78, alpha: 0.28, lineWidth: 1.8, colorIndex: 1 },
      { radius: 0.56, maxRadius: 0.84, alpha: 0.14, lineWidth: 1.3, colorIndex: 0 },
    ];

    let rafId = 0;
    let lastNow = performance.now();
    let t = 0;
    let smoothBass = 0;
    let smoothMid = 0;
    let smoothHigh = 0;
    let prevBass = 0;
    let lastRingSpawn = 0;

    const draw = (now: number) => {
      const { style: mode, accentHex: c1Hex, secondaryHex: c2Hex, intensity: gain, animSpeed: speedMode } =
        propsRef.current;
      const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;

      const speedMult =
        speedMode === 'off' ? 0 : speedMode === 'fast' ? 1.35 : speedMode === 'cinematic' ? 0.65 : 1;
      t += dt * speedMult;

      const bands = audioEngine.getAudioBands();
      smoothBass += (bands.bass - smoothBass) * 0.18;
      smoothMid += (bands.mid - smoothMid) * 0.15;
      smoothHigh += (bands.high - smoothHigh) * 0.16;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const [r1, g1, b1] = parseHexRgb(c1Hex, [245, 158, 11]);
      const [r2, g2, b2] = parseHexRgb(c2Hex, [251, 113, 133]);
      const energyBoost = Math.max(0.25, Math.min(1.4, gain));

      if (mode === 'audio-waveform') {
        const layers = 4;
        for (let l = 0; l < layers; l++) {
          const frac = l / (layers - 1);
          const rr = Math.round(r1 + (r2 - r1) * frac);
          const gg = Math.round(g1 + (g2 - g1) * frac);
          const bb = Math.round(b1 + (b2 - b1) * frac);
          const baseY = h * (0.44 + (l - 1.5) * 0.085);
          const amp =
            h * (0.045 + smoothBass * 0.11 * energyBoost + (l % 2 === 0 ? smoothMid : smoothHigh) * 0.065);
          const freq = 1.6 + l * 0.55;
          const phase = t * (1.15 + l * 0.34) + l * 1.4;

          ctx.beginPath();
          const steps = 42;
          for (let i = 0; i <= steps; i++) {
            const xNorm = i / steps;
            const x = xNorm * w;
            const env = Math.sin(xNorm * Math.PI);
            const wave =
              Math.sin(xNorm * Math.PI * 2 * freq + phase) * 0.62 +
              Math.cos(xNorm * Math.PI * 3.4 * freq - phase * 0.72) * 0.38;
            const y = baseY + wave * amp * env;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }

          ctx.strokeStyle = `rgba(${rr}, ${gg}, ${bb}, ${(0.22 + (1 - frac) * 0.22 + smoothBass * 0.22).toFixed(3)})`;
          ctx.lineWidth = (2.6 - l * 0.4) * (1 + smoothBass * 0.6);
          ctx.shadowColor = `rgba(${rr}, ${gg}, ${bb}, 0.55)`;
          ctx.shadowBlur = 18;
          ctx.stroke();

          // Soft fill ribbon beneath each wave
          ctx.lineTo(w, h);
          ctx.lineTo(0, h);
          ctx.closePath();
          const fillGrad = ctx.createLinearGradient(0, baseY - amp, 0, h);
          fillGrad.addColorStop(0, `rgba(${rr}, ${gg}, ${bb}, ${(0.12 + smoothBass * 0.1).toFixed(3)})`);
          fillGrad.addColorStop(0.65, `rgba(${rr}, ${gg}, ${bb}, 0.025)`);
          fillGrad.addColorStop(1, `rgba(${rr}, ${gg}, ${bb}, 0)`);
          ctx.shadowBlur = 0;
          ctx.fillStyle = fillGrad;
          ctx.fill();
        }
      } else if (mode === 'floating-particles') {
        const minDim = Math.min(w, h);
        // Subtle ambient center haze
        const haze = ctx.createRadialGradient(w * 0.5, h * 0.48, 0, w * 0.5, h * 0.48, minDim * 0.65);
        haze.addColorStop(0, `rgba(${r1}, ${g1}, ${b1}, ${(0.14 + smoothBass * 0.14).toFixed(3)})`);
        haze.addColorStop(0.55, `rgba(${r2}, ${g2}, ${b2}, ${(0.06 + smoothMid * 0.08).toFixed(3)})`);
        haze.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = haze;
        ctx.fillRect(0, 0, w, h);

        const speedBoost = (1 + smoothBass * 2.4 * energyBoost) * speedMult;
        ctx.globalCompositeOperation = 'screen';

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i]!;
          p.phase += dt * (1.2 + smoothHigh * 2) * speedMult;
          p.x += (p.vx + Math.sin(p.phase) * 0.008) * dt * speedBoost;
          p.y += p.vy * dt * speedBoost;
          if (p.y < -0.05) {
            p.y = 1.05;
            p.x = ((p.x + 0.37) % 1 + 1) % 1;
          }
          if (p.x < -0.04) p.x = 1.04;
          if (p.x > 1.04) p.x = -0.04;

          const px = p.x * w;
          const py = p.y * h;
          const rr = Math.round(r1 + (r2 - r1) * p.hueMix);
          const gg = Math.round(g1 + (g2 - g1) * p.hueMix);
          const bb = Math.round(b1 + (b2 - b1) * p.hueMix);
          const radius = p.size * (1 + smoothBass * 0.9 * energyBoost + Math.sin(p.phase) * 0.18);
          const alpha = Math.min(0.9, p.alpha * (0.65 + smoothMid * 0.75));

          const grad = ctx.createRadialGradient(px, py, 0, px, py, radius * 3.8);
          grad.addColorStop(0, `rgba(${rr}, ${gg}, ${bb}, ${alpha.toFixed(3)})`);
          grad.addColorStop(0.35, `rgba(${rr}, ${gg}, ${bb}, ${(alpha * 0.45).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${rr}, ${gg}, ${bb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, radius * 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      } else if (mode === 'bass-pulse-rings') {
        const cx = w * 0.28;
        const cy = h * 0.46;
        const maxDim = Math.max(w, h);

        // Spawn shockwave on bass transient or steady heartbeat
        const bassDelta = smoothBass - prevBass;
        if (
          speedMult > 0 &&
          ((bassDelta > 0.032 && now - lastRingSpawn > 280) || now - lastRingSpawn > 1450)
        ) {
          lastRingSpawn = now;
          rings.push({
            radius: 0.07,
            maxRadius: 0.78 + smoothBass * 0.18,
            alpha: Math.min(0.68, 0.28 + smoothBass * 0.55 * energyBoost),
            lineWidth: 2 + smoothBass * 3.2,
            colorIndex: rings.length % 2,
          });
          if (rings.length > 10) rings.shift();
        }
        prevBass = smoothBass;

        // Core bass aura
        const coreR = maxDim * (0.14 + smoothBass * 0.14 * energyBoost);
        const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
        core.addColorStop(0, `rgba(${r1}, ${g1}, ${b1}, ${(0.24 + smoothBass * 0.28).toFixed(3)})`);
        core.addColorStop(0.55, `rgba(${r2}, ${g2}, ${b2}, ${(0.08 + smoothMid * 0.12).toFixed(3)})`);
        core.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fill();

        // Expanding rings
        for (let i = rings.length - 1; i >= 0; i--) {
          const ring = rings[i]!;
          ring.radius += dt * (0.19 + smoothBass * 0.24) * speedMult;
          const life = Math.max(0, 1 - ring.radius / ring.maxRadius);
          if (life <= 0.01) {
            rings.splice(i, 1);
            continue;
          }
          const isPrimary = ring.colorIndex === 0;
          const rr = isPrimary ? r1 : r2;
          const gg = isPrimary ? g1 : g2;
          const bb = isPrimary ? b1 : b2;
          const curR = ring.radius * maxDim;

          ctx.beginPath();
          ctx.arc(cx, cy, curR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${rr}, ${gg}, ${bb}, ${(ring.alpha * life).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.8, ring.lineWidth * (0.45 + life * 0.7));
          ctx.shadowColor = `rgba(${rr}, ${gg}, ${bb}, 0.55)`;
          ctx.shadowBlur = 16;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }
      }

      if (speedMult > 0) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [style, animSpeed]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full"
    />
  );
};
