import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  AudioWaveform,
  CassetteTape,
  AlignLeft,
  Maximize2,
  Minimize2,
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Subtitles,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { karaokeClock } from '../audio/KaraokeClock';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useUIStore } from '../stores/useUIStore';
import { getEraAccent } from '../constants/eras';
import { formatDuration, getEffectiveCoverUrl } from '../utils/format';
import { evaluateKaraokeFrame, prepareKaraokeTimeline } from '../utils/karaokeTiming';
import { shouldShowKaraokeLyrics } from '../utils/sessionEdits';
import { TrackCover } from './TrackCover';
import { VaultTooltip } from './VaultTooltip';
import type { CinemaSceneId } from '../types';

const SCENES: Array<{ id: CinemaSceneId; label: string; keyHint: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'vinyl', label: 'Vinyl', keyHint: '1', icon: Disc3 },
  { id: 'cassette', label: 'Cassette', keyHint: '2', icon: CassetteTape },
  { id: 'spectrum', label: 'Spectrum', keyHint: '3', icon: AudioWaveform },
  { id: 'lyrics', label: 'Stage', keyHint: '4', icon: AlignLeft },
];

interface Particle {
  angle: number;
  dist: number;
  speed: number;
  size: number;
  alpha: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function getCssColor(varName: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return val || fallback;
}

export const CinemaVisualizer: React.FC = () => {
  const cinemaOpen = useUIStore((s) => s.cinemaOpen);
  const cinemaScene = useUIStore((s) => s.cinemaScene);
  const cinemaShowLyrics = useUIStore((s) => s.cinemaShowLyrics);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);
  const setCinemaScene = useUIStore((s) => s.setCinemaScene);
  const setCinemaShowLyrics = useUIStore((s) => s.setCinemaShowLyrics);
  const setStudioFxOpen = useUIStore((s) => s.setStudioFxOpen);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const currentLyrics = usePlayerStore((s) => s.currentLyrics);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const seek = usePlayerStore((s) => s.seek);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const slowedReverb = usePlayerStore((s) => s.slowedReverb);
  const studioFx = usePlayerStore((s) => s.studioFx);

  const track = useLibraryStore((s) => (currentTrackId ? s.getTrackById(currentTrackId) : undefined));
  const coverUrl = useMemo(() => (track ? getEffectiveCoverUrl(track) : null), [track]);
  const eraAccent = useMemo(() => getEraAccent(track?.eraCode), [track?.eraCode]);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coverImgRef = useRef<HTMLImageElement | null>(null);
  const coverLoadedUrlRef = useRef<string | null>(null);

  const [hudVisible, setHudVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeLyricIdx, setActiveLyricIdx] = useState(-1);
  const [activeLineProgress, setActiveLineProgress] = useState(0);

  const hudTimerRef = useRef<number | null>(null);

  const hasAnyFx =
    slowedReverb.enabled ||
    studioFx.spatial8DEnabled ||
    studioFx.nightcoreEnabled ||
    studioFx.lofiEnabled;

  // Prepare synced lyrics timeline for Stage & subtitle bar
  const timeline = useMemo(() => {
    if (!track || !shouldShowKaraokeLyrics(track)) return null;
    if (!currentLyrics?.synced || currentLyrics.lines.length === 0) return null;
    return prepareKaraokeTimeline(currentLyrics.lines, { bpm: track?.bpm ?? null });
  }, [currentLyrics, track]);

  // Preload cover image onto HTMLImageElement for crisp Canvas 2D drawing
  useEffect(() => {
    if (!cinemaOpen) return;
    if (!coverUrl) {
      coverImgRef.current = null;
      coverLoadedUrlRef.current = null;
      return;
    }
    if (coverLoadedUrlRef.current === coverUrl && coverImgRef.current) return;

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) {
        coverImgRef.current = img;
        coverLoadedUrlRef.current = coverUrl;
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        coverImgRef.current = null;
        coverLoadedUrlRef.current = null;
      }
    };
    img.src = coverUrl;

    return () => {
      cancelled = true;
    };
  }, [cinemaOpen, coverUrl]);

  // Track native fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-hide HUD after 3.5s mouse idle while playing
  useEffect(() => {
    if (!cinemaOpen) return;

    const wakeHud = () => {
      setHudVisible(true);
      if (hudTimerRef.current !== null) {
        window.clearTimeout(hudTimerRef.current);
      }
      if (isPlaying) {
        hudTimerRef.current = window.setTimeout(() => {
          setHudVisible(false);
        }, 3500);
      }
    };

    wakeHud();
    window.addEventListener('mousemove', wakeHud);
    window.addEventListener('mousedown', wakeHud);
    window.addEventListener('keydown', wakeHud);

    return () => {
      window.removeEventListener('mousemove', wakeHud);
      window.removeEventListener('mousedown', wakeHud);
      window.removeEventListener('keydown', wakeHud);
      if (hudTimerRef.current !== null) {
        window.clearTimeout(hudTimerRef.current);
        hudTimerRef.current = null;
      }
    };
  }, [cinemaOpen, isPlaying]);

  // Cinema keyboard shortcuts (1-4 scenes, F fullscreen, L lyrics, Esc close)
  useEffect(() => {
    if (!cinemaOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'Escape') {
        const ui = useUIStore.getState();
        if (ui.eqModalOpen) {
          e.preventDefault();
          ui.setEqModalOpen(false);
          return;
        }
        if (ui.studioFxOpen) {
          e.preventDefault();
          ui.setStudioFxOpen(false);
          return;
        }
        e.preventDefault();
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        }
        setCinemaOpen(false);
      } else if (e.key === '1') {
        setCinemaScene('vinyl');
      } else if (e.key === '2') {
        setCinemaScene('cassette');
      } else if (e.key === '3') {
        setCinemaScene('spectrum');
      } else if (e.key === '4') {
        setCinemaScene('lyrics');
      } else if (e.key.toLowerCase() === 'l') {
        setCinemaShowLyrics(!useUIStore.getState().cinemaShowLyrics);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else {
          void document.documentElement.requestFullscreen?.().catch(() => {});
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cinemaOpen, setCinemaOpen, setCinemaScene, setCinemaShowLyrics]);

  // Sync lyric index smoothly via shared KaraokeClock when lyrics exist
  useEffect(() => {
    if (!cinemaOpen || !timeline) {
      setActiveLyricIdx(-1);
      setActiveLineProgress(0);
      return;
    }

    let lastIdx = -99;
    let lastProgBucket = -1;

    return karaokeClock.subscribe((clockFrame) => {
      const timeMs = clockFrame.smoothTimeSec * 1000;
      const frame = evaluateKaraokeFrame(timeline, timeMs);
      const progBucket = Math.round(frame.lineProgress * 40);
      if (frame.activeLineIndex !== lastIdx || progBucket !== lastProgBucket) {
        lastIdx = frame.activeLineIndex;
        lastProgBucket = progBucket;
        setActiveLyricIdx(frame.activeLineIndex);
        setActiveLineProgress(frame.lineProgress);
      }
    });
  }, [cinemaOpen, timeline]);

  // Main 60fps High-DPI Canvas 2D Visualizer Loop
  useEffect(() => {
    if (!cinemaOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    let lastTs = performance.now();

    // Persistent physics state across frames
    let vinylAngle = 0;
    let vinylVelocity = 0;
    let tonearmAngle = 0; // 0 = parked, 1 = engaged
    let tapeAngle = 0;
    let vuSmoothL = 0;
    let vuSmoothR = 0;
    let vuPeakL = 0;
    let vuPeakR = 0;
    let bassSmooth = 0;

    const barCount = 72;
    const smoothBars = new Float32Array(barCount);
    const peakCaps = new Float32Array(barCount);

    const particles: Particle[] = Array.from({ length: 46 }, () => ({
      angle: Math.random() * Math.PI * 2,
      dist: 0.16 + Math.random() * 0.42,
      speed: 0.015 + Math.random() * 0.045,
      size: 1.1 + Math.random() * 2.1,
      alpha: 0.15 + Math.random() * 0.45,
    }));

    let width = 0;
    let height = 0;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();
    window.addEventListener('resize', resize);

    const drawVinylScene = (
      cx: number,
      cy: number,
      minDim: number,
      dt: number,
      playing: boolean,
      rate: number,
      progress: number,
      bars: number[],
      accent: string,
      accent2: string
    ) => {
      // Physics: 33 1/3 RPM = 3.4906 rad/s scaled by playbackRate
      const targetVel = playing ? 3.4906 * rate : 0;
      const accel = playing ? 4.2 : 2.6;
      vinylVelocity += (targetVel - vinylVelocity) * Math.min(1, dt * accel);
      if (!prefersReducedMotion) {
        vinylAngle = (vinylAngle + vinylVelocity * dt) % (Math.PI * 2);
      }
      const targetArm = playing ? 1 : 0;
      tonearmAngle += (targetArm - tonearmAngle) * Math.min(1, dt * 5.2);

      const radius = Math.min(minDim * 0.31, 275);
      const discX = cx - radius * 0.07;
      const discY = cy - minDim * 0.025;

      // Reactive outer halo ring around platter
      const ringBars = 64;
      ctx.save();
      ctx.translate(discX, discY);
      for (let i = 0; i < ringBars; i++) {
        const val = smoothBars[i % barCount] ?? 0;
        const a = (i / ringBars) * Math.PI * 2 - Math.PI / 2;
        const inner = radius + 16;
        const outer = inner + 4 + val * 32;
        ctx.strokeStyle = i % 2 === 0 ? accent : accent2;
        ctx.globalAlpha = 0.14 + val * 0.48;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
        ctx.stroke();
      }
      ctx.restore();

      // Platter drop shadow & brushed metallic rim
      ctx.save();
      ctx.translate(discX, discY);
      const shadowGrad = ctx.createRadialGradient(0, 14, radius * 0.72, 0, 14, radius * 1.18);
      shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.75)');
      shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = shadowGrad;
      ctx.beginPath();
      ctx.arc(0, 14, radius * 1.18, 0, Math.PI * 2);
      ctx.fill();

      // Machined aluminum platter edge
      ctx.fillStyle = '#1d1f26';
      ctx.beginPath();
      ctx.arc(0, 0, radius + 7, 0, Math.PI * 2);
      ctx.fill();

      // Strobe dots around platter rim
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      const dotCount = 60;
      for (let i = 0; i < dotCount; i++) {
        const a = (i / dotCount) * Math.PI * 2 + vinylAngle * 0.5;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (radius + 3.5), Math.sin(a) * (radius + 3.5), 1.1, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rotating vinyl body
      ctx.save();
      ctx.rotate(vinylAngle);

      const vinylGrad = ctx.createRadialGradient(0, 0, radius * 0.3, 0, 0, radius);
      vinylGrad.addColorStop(0, '#131317');
      vinylGrad.addColorStop(0.65, '#0b0b0e');
      vinylGrad.addColorStop(0.95, '#16161b');
      vinylGrad.addColorStop(1, '#09090b');
      ctx.fillStyle = vinylGrad;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();

      // Micro-grooves
      ctx.lineWidth = 0.85;
      for (let r = radius * 0.39; r < radius * 0.96; r += 4.2) {
        ctx.strokeStyle = r % 12 < 4 ? 'rgba(255,255,255,0.055)' : 'rgba(255,255,255,0.024)';
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Center record label with cover art
      const labelR = radius * 0.35;
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, labelR, 0, Math.PI * 2);
      ctx.clip();

      const img = coverImgRef.current;
      if (img && img.complete && img.naturalWidth > 0) {
        const aspect = img.naturalWidth / img.naturalHeight;
        let dw = labelR * 2;
        let dh = labelR * 2;
        if (aspect > 1) dw = dh * aspect;
        else dh = dw / aspect;
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      } else {
        const lg = ctx.createLinearGradient(-labelR, -labelR, labelR, labelR);
        lg.addColorStop(0, accent);
        lg.addColorStop(1, '#18181b');
        ctx.fillStyle = lg;
        ctx.fillRect(-labelR, -labelR, labelR * 2, labelR * 2);
      }
      ctx.restore();

      // Accent ring around label
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, labelR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Center spindle hole + chrome pin
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d4d4d8';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore(); // end vinyl rotation

      // Stationary realistic anisotropic specular sheen cones over vinyl
      const sheenAngles = [-Math.PI * 0.28, Math.PI * 0.72];
      for (const sa of sheenAngles) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius * 0.98, sa - 0.24, sa + 0.24);
        ctx.closePath();
        const sg = ctx.createRadialGradient(0, 0, radius * 0.36, 0, 0, radius);
        sg.addColorStop(0, 'rgba(255,255,255,0.0)');
        sg.addColorStop(0.55, 'rgba(255,255,255,0.075)');
        sg.addColorStop(1, 'rgba(255,255,255,0.0)');
        ctx.fillStyle = sg;
        ctx.fill();
        ctx.restore();
      }
      ctx.restore(); // end disc center translate

      // Articulated Tonearm Assembly (top-right of platter)
      const pivotX = discX + radius * 1.16;
      const pivotY = discY - radius * 0.66;
      const armLen = radius * 1.32;
      // Parked angle vs tracking across record outer->inner groove based on song progress
      const parkedRad = Math.PI * 0.56;
      const engagedRad = Math.PI * (0.69 + progress * 0.14);
      const currentArmRad = parkedRad + (engagedRad - parkedRad) * tonearmAngle;

      ctx.save();
      ctx.translate(pivotX, pivotY);

      // Gimbal housing
      ctx.fillStyle = '#18181f';
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#27272f';
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(currentArmRad);

      // Counterweight
      ctx.fillStyle = '#3f3f46';
      drawRoundedRect(ctx, -38, -9, 24, 18, 4);
      ctx.fill();

      // Tonearm tube with subtle metallic gradient
      const tubeGrad = ctx.createLinearGradient(0, -4, 0, 4);
      tubeGrad.addColorStop(0, '#e4e4e7');
      tubeGrad.addColorStop(0.5, '#71717a');
      tubeGrad.addColorStop(1, '#d4d4d8');
      ctx.strokeStyle = tubeGrad;
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.quadraticCurveTo(armLen * 0.56, 12, armLen * 0.88, -6);
      ctx.stroke();

      // Headshell & cartridge with accent stylus LED
      ctx.save();
      ctx.translate(armLen * 0.88, -6);
      ctx.rotate(-0.24);
      ctx.fillStyle = '#18181b';
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.2;
      drawRoundedRect(ctx, -4, -9, 34, 18, 4);
      ctx.fill();
      ctx.stroke();

      // Stylus glow indicator when active
      ctx.fillStyle = playing ? accent : '#52525b';
      ctx.beginPath();
      ctx.arc(22, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
      void bars;
    };

    const drawCassetteScene = (
      cx: number,
      cy: number,
      minDim: number,
      dt: number,
      playing: boolean,
      rate: number,
      progress: number,
      accent: string,
      accent2: string
    ) => {
      if (playing && !prefersReducedMotion) {
        tapeAngle = (tapeAngle + dt * 3.1 * rate) % (Math.PI * 2);
      }
      const levels = audioEngine.getStereoLevels();
      const targetL = playing ? levels.left : 0;
      const targetR = playing ? levels.right : 0;
      vuSmoothL += (targetL - vuSmoothL) * Math.min(1, dt * (targetL > vuSmoothL ? 18 : 7));
      vuSmoothR += (targetR - vuSmoothR) * Math.min(1, dt * (targetR > vuSmoothR ? 18 : 7));
      vuPeakL = Math.max(vuSmoothL, vuPeakL - dt * 0.42);
      vuPeakR = Math.max(vuSmoothR, vuPeakR - dt * 0.42);

      const deckW = Math.min(width * 0.74, 650);
      const deckH = deckW * 0.62;
      const x0 = cx - deckW / 2;
      const y0 = cy - deckH * 0.58;

      ctx.save();
      // Subtle glow behind cassette shell
      const glow = ctx.createRadialGradient(cx, cy - deckH * 0.1, deckW * 0.1, cx, cy - deckH * 0.1, deckW * 0.68);
      glow.addColorStop(0, `${accent}26`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(cx - deckW, cy - deckH, deckW * 2, deckH * 2);

      // Cassette body
      const shellGrad = ctx.createLinearGradient(x0, y0, x0, y0 + deckH);
      shellGrad.addColorStop(0, '#1e1f26');
      shellGrad.addColorStop(0.5, '#14151a');
      shellGrad.addColorStop(1, '#0e0f13');
      ctx.fillStyle = shellGrad;
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, x0, y0, deckW, deckH, 22);
      ctx.fill();
      ctx.stroke();

      // Corner screws
      const screwPad = 20;
      const screws = [
        [x0 + screwPad, y0 + screwPad],
        [x0 + deckW - screwPad, y0 + screwPad],
        [x0 + screwPad, y0 + deckH - screwPad],
        [x0 + deckW - screwPad, y0 + deckH - screwPad],
      ];
      for (const [sx, sy] of screws) {
        ctx.fillStyle = '#2c2e38';
        ctx.beginPath();
        ctx.arc(sx!, sy!, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx! - 3.5, sy! - 1.5);
        ctx.lineTo(sx! + 3.5, sy! + 1.5);
        ctx.stroke();
      }

      // Label plate
      const labelX = x0 + deckW * 0.08;
      const labelY = y0 + deckH * 0.1;
      const labelW = deckW * 0.84;
      const labelH = deckH * 0.6;
      const labelGrad = ctx.createLinearGradient(labelX, labelY, labelX + labelW, labelY + labelH);
      labelGrad.addColorStop(0, '#191a22');
      labelGrad.addColorStop(1, '#111218');
      ctx.fillStyle = labelGrad;
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      drawRoundedRect(ctx, labelX, labelY, labelW, labelH, 12);
      ctx.fill();
      ctx.stroke();

      // Accent top stripe on label
      ctx.fillStyle = accent;
      drawRoundedRect(ctx, labelX, labelY, labelW, 6, 3);
      ctx.fill();

      // Label typography
      const trackTitle = track?.title ?? '999 VAULT DECK';
      const trackSub = [track?.artist ?? 'Juice WRLD', track?.eraCode ?? 'VAULT', 'TYPE IV METAL']
        .filter(Boolean)
        .join(' · ');

      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = `600 ${Math.round(Math.max(14, deckW * 0.028))}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(trackTitle.slice(0, 42), labelX + 18, labelY + 28);

      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = `500 ${Math.round(Math.max(10, deckW * 0.017))}px ui-monospace, SFMono-Regular, monospace`;
      ctx.fillText(trackSub.toUpperCase(), labelX + 18, labelY + 50);

      // Transparent tape window
      const winW = labelW * 0.72;
      const winH = labelH * 0.48;
      const winX = cx - winW / 2;
      const winY = labelY + labelH * 0.38;
      ctx.fillStyle = '#07080b';
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1.2;
      drawRoundedRect(ctx, winX, winY, winW, winH, 10);
      ctx.fill();
      ctx.stroke();

      // Dual Spools (left supply shrinks with progress, right take-up grows)
      const leftReelX = winX + winW * 0.24;
      const rightReelX = winX + winW * 0.76;
      const reelY = winY + winH * 0.5;
      const hubR = Math.min(winH * 0.25, 24);
      const maxTapeR = winH * 0.44;
      const leftTapeR = hubR + (maxTapeR - hubR) * (1 - progress * 0.78);
      const rightTapeR = hubR + (maxTapeR - hubR) * (0.22 + progress * 0.78);

      const drawReel = (rx: number, ry: number, tapeR: number, angleOffset: number) => {
        ctx.save();
        ctx.translate(rx, ry);
        // Wound magnetic tape roll
        ctx.fillStyle = '#221c19';
        ctx.beginPath();
        ctx.arc(0, 0, tapeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, tapeR * 0.85, 0, Math.PI * 2);
        ctx.stroke();

        // Spoked hub
        ctx.rotate(tapeAngle + angleOffset);
        ctx.fillStyle = '#e4e4e7';
        ctx.beginPath();
        ctx.arc(0, 0, hubR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#09090b';
        ctx.beginPath();
        ctx.arc(0, 0, hubR * 0.56, 0, Math.PI * 2);
        ctx.fill();

        // 6 gear teeth
        ctx.fillStyle = '#e4e4e7';
        for (let t = 0; t < 6; t++) {
          const a = (t / 6) * Math.PI * 2;
          ctx.save();
          ctx.rotate(a);
          ctx.fillRect(hubR * 0.34, -2.2, hubR * 0.34, 4.4);
          ctx.restore();
        }
        ctx.restore();
      };

      drawReel(leftReelX, reelY, leftTapeR, 0);
      drawReel(rightReelX, reelY, rightTapeR, 0.9);

      // Center progress scale bar inside tape window
      const midW = winW * 0.24;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      drawRoundedRect(ctx, cx - midW / 2, reelY - 3, midW, 6, 3);
      ctx.fill();
      ctx.fillStyle = accent;
      drawRoundedRect(ctx, cx - midW / 2, reelY - 3, midW * Math.max(0.03, progress), 6, 3);
      ctx.fill();

      // Trapezoid magnetic head bridge at bottom of cassette
      const bridgeW = deckW * 0.54;
      const bridgeH = deckH * 0.16;
      const bx = cx - bridgeW / 2;
      const by = y0 + deckH - bridgeH;
      ctx.fillStyle = '#181920';
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(bx + 20, by);
      ctx.lineTo(bx + bridgeW - 20, by);
      ctx.lineTo(bx + bridgeW, by + bridgeH);
      ctx.lineTo(bx, by + bridgeH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Dual Analog Stereo L/R VU Meters beneath the cassette
      const vuGap = 20;
      const vuW = (deckW - vuGap) / 2;
      const vuH = Math.min(110, minDim * 0.14);
      const vuY = y0 + deckH + 22;

      const drawVuMeter = (mx: number, label: string, level: number, peak: number) => {
        ctx.save();
        ctx.fillStyle = '#0d0e13';
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1.2;
        drawRoundedRect(ctx, mx, vuY, vuW, vuH, 12);
        ctx.fill();
        ctx.stroke();

        // Warm dial illumination
        const dialGlow = ctx.createRadialGradient(mx + vuW / 2, vuY + vuH, 8, mx + vuW / 2, vuY + vuH * 0.5, vuW * 0.65);
        dialGlow.addColorStop(0, `${accent}26`);
        dialGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = dialGlow;
        drawRoundedRect(ctx, mx + 2, vuY + 2, vuW - 4, vuH - 4, 10);
        ctx.fill();

        const pivotX = mx + vuW / 2;
        const pivotY = vuY + vuH * 1.08;
        const arcR = vuH * 0.82;
        const startA = -Math.PI * 0.78;
        const endA = -Math.PI * 0.22;

        // Tick marks
        for (let i = 0; i <= 14; i++) {
          const t = i / 14;
          const a = startA + (endA - startA) * t;
          const isHot = t >= 0.74;
          ctx.strokeStyle = isHot ? '#f43f5e' : 'rgba(255,255,255,0.45)';
          ctx.lineWidth = i % 2 === 0 ? 2 : 1;
          ctx.beginPath();
          ctx.moveTo(pivotX + Math.cos(a) * (arcR - 8), pivotY + Math.sin(a) * (arcR - 8));
          ctx.lineTo(pivotX + Math.cos(a) * arcR, pivotY + Math.sin(a) * arcR);
          ctx.stroke();
        }

        // Peak marker dot
        const peakA = startA + (endA - startA) * Math.min(1, peak);
        ctx.fillStyle = peak > 0.74 ? '#f43f5e' : accent2;
        ctx.beginPath();
        ctx.arc(pivotX + Math.cos(peakA) * (arcR + 5), pivotY + Math.sin(peakA) * (arcR + 5), 2.8, 0, Math.PI * 2);
        ctx.fill();

        // Physical needle
        const needleA = startA + (endA - startA) * Math.min(1, level);
        ctx.strokeStyle = level > 0.78 ? '#fb7185' : '#f4f4f5';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pivotX, pivotY);
        ctx.lineTo(pivotX + Math.cos(needleA) * (arcR - 2), pivotY + Math.sin(needleA) * (arcR - 2));
        ctx.stroke();

        // Channel label
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`CH ${label} · VU`, mx + 12, vuY + 16);

        // Peak LED indicator
        ctx.fillStyle = level > 0.82 ? '#f43f5e' : 'rgba(255,255,255,0.14)';
        ctx.beginPath();
        ctx.arc(mx + vuW - 14, vuY + 15, 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      };

      drawVuMeter(x0, 'L', vuSmoothL, vuPeakL);
      drawVuMeter(x0 + vuW + vuGap, 'R', vuSmoothR, vuPeakR);

      ctx.restore();
    };

    const drawSpectrumScene = (
      cx: number,
      cy: number,
      minDim: number,
      dt: number,
      playing: boolean,
      accent: string,
      accent2: string
    ) => {
      const centerY = cy - minDim * 0.04;
      const baseR = Math.min(minDim * 0.175, 150) * (1 + bassSmooth * 0.075);

      // Ambient drifting particles pushed by bass
      if (!prefersReducedMotion) {
        for (const p of particles) {
          p.dist += p.speed * dt * (playing ? 1 + bassSmooth * 2.4 : 0.25);
          if (p.dist > 0.62) {
            p.dist = 0.16;
            p.angle = Math.random() * Math.PI * 2;
          }
          const px = cx + Math.cos(p.angle) * (minDim * p.dist);
          const py = centerY + Math.sin(p.angle) * (minDim * p.dist);
          ctx.fillStyle = accent;
          ctx.globalAlpha = p.alpha * (1 - p.dist / 0.65);
          ctx.beginPath();
          ctx.arc(px, py, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // 360-degree radial FFT halo with peak caps
      ctx.save();
      ctx.translate(cx, centerY);
      const maxBarH = Math.min(minDim * 0.18, 155);
      for (let i = 0; i < barCount; i++) {
        const val = smoothBars[i] ?? 0;
        const peak = peakCaps[i] ?? val;
        const a = (i / barCount) * Math.PI * 2 - Math.PI / 2;
        const r0 = baseR + 12;
        const r1 = r0 + 6 + val * maxBarH;
        const rp = r0 + 8 + peak * maxBarH;

        const grad = ctx.createLinearGradient(
          Math.cos(a) * r0,
          Math.sin(a) * r0,
          Math.cos(a) * r1,
          Math.sin(a) * r1
        );
        grad.addColorStop(0, accent);
        grad.addColorStop(1, accent2);
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(2.6, (2 * Math.PI * r0) / barCount - 3);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.stroke();

        // Crisp peak hold dot
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * rp, Math.sin(a) * rp, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Circular cover art medallion in the center
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, baseR, 0, Math.PI * 2);
      ctx.clip();
      const img = coverImgRef.current;
      if (img && img.complete && img.naturalWidth > 0) {
        const aspect = img.naturalWidth / img.naturalHeight;
        let dw = baseR * 2;
        let dh = baseR * 2;
        if (aspect > 1) dw = dh * aspect;
        else dh = dw / aspect;
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      } else {
        const cg = ctx.createLinearGradient(-baseR, -baseR, baseR, baseR);
        cg.addColorStop(0, accent);
        cg.addColorStop(1, '#111116');
        ctx.fillStyle = cg;
        ctx.fillRect(-baseR, -baseR, baseR * 2, baseR * 2);
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, baseR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Stereo oscilloscope ribbon across lower stage
      const wave = audioEngine.getTimeDomainWave(128);
      const waveY = height * 0.78;
      const waveW = Math.min(width * 0.76, 980);
      const startX = cx - waveW / 2;
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < wave.length; i++) {
        const x = startX + (i / (wave.length - 1)) * waveW;
        const y = waveY + (wave[i] ?? 0) * 58;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    const drawLyricsAmbientHorizon = (accent: string, accent2: string) => {
      const horizonY = height - 120;
      const count = 56;
      const spanW = Math.min(width * 0.86, 1200);
      const startX = (width - spanW) / 2;
      const step = spanW / count;
      ctx.save();
      for (let i = 0; i < count; i++) {
        const val = smoothBars[i % barCount] ?? 0;
        const h = 4 + val * 58;
        const x = startX + i * step;
        const grad = ctx.createLinearGradient(x, horizonY - h, x, horizonY);
        grad.addColorStop(0, accent);
        grad.addColorStop(1, `${accent2}15`);
        ctx.fillStyle = grad;
        ctx.globalAlpha = 0.28 + val * 0.36;
        drawRoundedRect(ctx, x, horizonY - h, Math.max(3, step - 6), h, 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const playing = !audioEngine.isPaused();
      const rate = audioEngine.getPlaybackRate();
      const dur = audioEngine.getDuration() || usePlayerStore.getState().duration || 1;
      const cur = audioEngine.getPreciseCurrentTime();
      const progress = Math.max(0, Math.min(1, cur / Math.max(1, dur)));
      const bands = audioEngine.getAudioBands();
      bassSmooth += (bands.bass - bassSmooth) * Math.min(1, dt * 12);

      const bars = audioEngine.getSpectrumBars(barCount);
      for (let i = 0; i < barCount; i++) {
        const target = playing ? (bars[i] ?? 0) : 0.04;
        smoothBars[i] = (smoothBars[i] ?? 0) + (target - (smoothBars[i] ?? 0)) * Math.min(1, dt * 16);
        peakCaps[i] = Math.max(smoothBars[i]!, (peakCaps[i] ?? 0) - dt * 0.55);
      }

      const accent = getCssColor('--accent', eraAccent || '#a855f7');
      const accent2 = getCssColor('--accent-secondary', '#38bdf8');
      const activeScene = useUIStore.getState().cinemaScene;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Subtle atmospheric radial spotlight reacting to bass energy
      const cx = width / 2;
      const cy = height / 2;
      const minDim = Math.min(width, height);
      const auraR = Math.max(width, height) * (0.48 + bassSmooth * 0.08);
      const bgAura = ctx.createRadialGradient(cx, cy * 0.88, 20, cx, cy * 0.88, auraR);
      bgAura.addColorStop(0, `${accent}29`);
      bgAura.addColorStop(0.45, `${accent2}12`);
      bgAura.addColorStop(1, 'rgba(5, 5, 9, 0)');
      ctx.fillStyle = bgAura;
      ctx.fillRect(0, 0, width, height);

      if (activeScene === 'vinyl') {
        drawVinylScene(cx, cy, minDim, dt, playing, rate, progress, bars, accent, accent2);
      } else if (activeScene === 'cassette') {
        drawCassetteScene(cx, cy, minDim, dt, playing, rate, progress, accent, accent2);
      } else if (activeScene === 'spectrum') {
        drawSpectrumScene(cx, cy, minDim, dt, playing, accent, accent2);
      } else {
        drawLyricsAmbientHorizon(accent, accent2);
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [cinemaOpen, eraAccent, track]);

  if (!cinemaOpen) return null;

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const activeLine = timeline && activeLyricIdx >= 0 ? timeline.lines[activeLyricIdx] : null;
  const prevLine = timeline && activeLyricIdx > 0 ? timeline.lines[activeLyricIdx - 1] : null;
  const nextLine = timeline && activeLyricIdx >= 0 ? timeline.lines[activeLyricIdx + 1] : null;
  const nextLine2 = timeline && activeLyricIdx >= 0 ? timeline.lines[activeLyricIdx + 2] : null;

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  const handleClose = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    setCinemaOpen(false);
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[75] overflow-hidden select-none"
      style={{ cursor: hudVisible ? 'default' : 'none', background: 'var(--bg-base)' }}
    >
      {/* Blurred album cover cinema backdrop */}
      {coverUrl && (
        <div
          className="absolute inset-0 scale-110 opacity-30 blur-[80px] transition-opacity duration-700 pointer-events-none"
          style={{
            backgroundImage: `url(${coverUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, color-mix(in srgb, var(--bg-base) 70%, transparent) 0%, color-mix(in srgb, var(--bg-base) 44%, transparent) 48%, color-mix(in srgb, var(--bg-base) 86%, transparent) 100%)',
        }}
      />
      <div className="vault-dither-overlay absolute inset-0 pointer-events-none" />

      {/* 60fps Canvas 2D Stage */}
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none" />

      {/* Stage Scene (Scene 4: Ambient Cover + Live Synced Lyrics) */}
      {cinemaScene === 'lyrics' && (
        <div className="relative z-10 flex h-full w-full items-center justify-center px-10 pb-28 pt-24">
          <div className="grid w-full max-w-6xl grid-cols-1 items-center gap-12 lg:grid-cols-[360px_1fr]">
            <div className="flex flex-col items-center lg:items-start">
              <div className="relative h-72 w-72 overflow-hidden rounded-2xl border border-white/[0.12] shadow-2xl sm:h-80 sm:w-80">
                <TrackCover track={track} iconSize={48} className="h-full w-full" />
              </div>
              <div className="mt-6 text-center lg:text-left">
                <h2 className="text-2xl font-bold tracking-tight text-white">
                  {track?.title ?? 'No Track Playing'}
                </h2>
                <p className="mt-1.5 text-sm text-white/65">
                  {[track?.artist ?? 'Juice WRLD', track?.eraName ?? track?.eraCode, track?.recordedDate ?? track?.year]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {track && (track.bpm || track.musicalKey || track.codec) && (
                  <p className="mt-2 font-mono text-xs uppercase tracking-wider text-white/40 tabular-nums">
                    {[
                      track.bpm ? `${track.bpm} BPM` : null,
                      track.musicalKey ?? null,
                      track.lossless ? `${track.codec} Lossless` : track.bitrate ? `${track.codec} ${track.bitrate}k` : track.codec,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <div className="flex min-h-[260px] flex-col justify-center gap-6 px-2 lg:px-6">
              {timeline && timeline.lines.length > 0 ? (
                <>
                  <p className="min-h-[2rem] text-xl font-medium text-white/30 transition-all duration-300 sm:text-2xl">
                    {prevLine?.text ?? ''}
                  </p>
                  <div className="relative">
                    <p
                      className="text-3xl font-bold leading-tight tracking-tight text-white transition-all duration-200 sm:text-4xl lg:text-[42px]"
                      style={{
                        textShadow: '0 4px 32px rgba(0,0,0,0.65)',
                      }}
                    >
                      {activeLine?.text ?? timeline.lines[0]?.text ?? ''}
                    </p>
                    <div className="mt-3 h-1 w-48 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full transition-transform duration-75"
                        style={{
                          width: '100%',
                          transformOrigin: 'left',
                          transform: `scaleX(${Math.max(0.02, activeLineProgress)})`,
                          backgroundColor: 'var(--accent)',
                        }}
                      />
                    </div>
                  </div>
                  <p className="min-h-[2rem] text-xl font-medium text-white/45 transition-all duration-300 sm:text-2xl">
                    {nextLine?.text ?? ''}
                  </p>
                  <p className="min-h-[1.75rem] text-lg font-medium text-white/25 transition-all duration-300 sm:text-xl">
                    {nextLine2?.text ?? ''}
                  </p>
                </>
              ) : (
                <div className="space-y-2 text-center lg:text-left">
                  <p className="text-2xl font-semibold text-white/80">
                    {currentLyrics?.plain ? 'Unsynced lyrics available' : 'Instrumental / No synced lyrics'}
                  </p>
                  <p className="text-sm text-white/45">
                    Press 1, 2, or 3 to switch between Vinyl Turntable, Cassette Deck, and 60fps Spectrum.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Subtle Cinema Subtitle Overlay in Vinyl / Cassette / Spectrum scenes */}
      {cinemaScene !== 'lyrics' && cinemaShowLyrics && activeLine && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-10 flex justify-center px-6 transition-all duration-500 ${
            hudVisible ? 'bottom-36' : 'bottom-12'
          }`}
        >
          <div className="max-w-3xl rounded-xl border border-white/[0.08] bg-black/55 px-6 py-2.5 text-center backdrop-blur-md">
            <p className="text-lg font-semibold tracking-tight text-white/95 sm:text-xl">{activeLine.text}</p>
          </div>
        </div>
      )}

      {/* Top Cinema HUD */}
      <div
        className={`absolute inset-x-0 top-0 z-20 flex items-center justify-between px-6 py-5 transition-opacity duration-500 ${
          hudVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold uppercase tracking-[0.2em] text-white/55">
            Cinema Visualizer
          </span>
          {track?.eraCode && (
            <span className="text-xs font-medium text-white/40">
              · {track.eraName ?? track.eraCode}
            </span>
          )}
        </div>

        {/* 4-Scene Segmented Switcher */}
        <div className="vault-popover flex items-center gap-1 p-1">
          {SCENES.map((scene) => {
            const Icon = scene.icon;
            const active = cinemaScene === scene.id;
            return (
              <button
                key={scene.id}
                onClick={() => setCinemaScene(scene.id)}
                className={`flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-white text-black'
                    : 'text-white/70 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{scene.label}</span>
                <span className={`font-mono text-[10px] ${active ? 'text-black/50' : 'text-white/35'}`}>
                  {scene.keyHint}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right Utility Controls */}
        <div className="flex items-center gap-2">
          <VaultTooltip label="Toggle synced lyrics overlay" shortcut="L" placement="bottom">
            <button
              onClick={() => setCinemaShowLyrics(!cinemaShowLyrics)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition-colors whitespace-nowrap ${
                cinemaShowLyrics
                  ? 'border-white/20 bg-white/12 text-white'
                  : 'border-white/[0.08] bg-black/45 text-white/55 hover:text-white'
              }`}
            >
              <Subtitles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Lyrics</span>
            </button>
          </VaultTooltip>

          <VaultTooltip label="Open Studio FX Lab" shortcut="X" placement="bottom">
            <button
              onClick={() => setStudioFxOpen(true)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition-colors whitespace-nowrap ${
                hasAnyFx
                  ? 'border-[var(--accent)]/50 bg-[var(--accent)]/20 text-white'
                  : 'border-white/[0.08] bg-black/45 text-white/70 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">FX Lab</span>
            </button>
          </VaultTooltip>

          <VaultTooltip label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'} shortcut="F" placement="bottom">
            <button
              onClick={toggleFullscreen}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-black/45 text-white/75 backdrop-blur-md transition-colors hover:bg-white/10 hover:text-white"
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          </VaultTooltip>

          <VaultTooltip label="Close Cinema Visualizer" shortcut="Esc" placement="bottom">
            <button
              onClick={handleClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-black/45 text-white/75 backdrop-blur-md transition-colors hover:bg-white/10 hover:text-white"
              aria-label="Close Cinema Visualizer"
            >
              <X className="h-4 w-4" />
            </button>
          </VaultTooltip>
        </div>
      </div>

      {/* Bottom Transport Dock */}
      <div
        className={`absolute inset-x-0 bottom-0 z-20 px-6 pb-6 pt-10 transition-opacity duration-500 ${
          hudVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="vault-popover mx-auto max-w-4xl px-5 py-3.5">
          {/* Interactive Seekbar */}
          <div className="mb-3 flex items-center gap-3">
            <span className="w-10 text-right font-mono text-[11px] text-white/55 tabular-nums">
              {formatDuration(currentTime)}
            </span>
            <div
              className="group relative flex h-4 flex-1 cursor-pointer items-center"
              onClick={(e) => {
                if (!duration) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                seek(ratio * duration);
              }}
            >
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }}
                />
              </div>
              <div
                className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover:opacity-100"
                style={{ left: `${progressPct}%` }}
              />
            </div>
            <span className="w-10 font-mono text-[11px] text-white/55 tabular-nums">
              {formatDuration(duration)}
            </span>
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
            {/* Track Identity */}
            <div className="flex min-w-0 items-center gap-3">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-white/10">
                <TrackCover track={track} iconSize={16} className="h-full w-full" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {track?.title ?? 'No Track Loaded'}
                </p>
                <p className="truncate text-xs text-white/55">
                  {[track?.artist ?? 'Juice WRLD', track?.eraCode, track?.bpm ? `${track.bpm} BPM` : null]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>

            {/* Playback Transport */}
            <div className="flex items-center gap-3">
              <VaultTooltip label="Previous Track" shortcut="Shift+←">
                <button
                  onClick={() => void previous()}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Previous Track"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
              </VaultTooltip>
              <VaultTooltip label={isPlaying ? 'Pause' : 'Play'} shortcut="Space">
                <button
                  onClick={() => void togglePlayPause()}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black transition-transform hover:scale-105 active:scale-95"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
                </button>
              </VaultTooltip>
              <VaultTooltip label="Next Track" shortcut="Shift+→">
                <button
                  onClick={() => void next()}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Next Track"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </VaultTooltip>
            </div>

            {/* Volume & Hotkey Hint */}
            <div className="flex items-center justify-end gap-2.5">
              <VaultTooltip label={muted ? 'Unmute' : 'Mute'} shortcut="M">
                <button
                  onClick={toggleMute}
                  className="text-white/65 transition-colors hover:text-white"
                  aria-label={muted ? 'Unmute' : 'Mute'}
                >
                  {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              </VaultTooltip>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-24 accent-[var(--accent)]"
                aria-label="Volume"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
