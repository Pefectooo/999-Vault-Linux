import React, { useRef, useState } from 'react';
import { X, Download, Sparkles } from 'lucide-react';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { formatMinutes, getEffectiveCoverUrl } from '../utils/format';
import type { AudioTrack } from '../types';

interface WrappedCardModalProps {
  open: boolean;
  onClose: () => void;
  totalSeconds: number;
  verifiedPlays: number;
  uniqueTracks: number;
  currentStreak: number;
  longestStreak: number;
  topTrack: AudioTrack | null;
  topTrackPlays: number;
  topEraName: string;
  topProducerName: string;
  personaTitle?: string;
  peakDayLabel?: string | null;
  vaultCoveragePct?: number;
  avgBpm?: number | null;
  topKey?: string | null;
  topLocation?: string | null;
}

export const WrappedCardModal: React.FC<WrappedCardModalProps> = ({
  open,
  onClose,
  totalSeconds,
  verifiedPlays,
  uniqueTracks,
  currentStreak,
  longestStreak,
  topTrack,
  topTrackPlays,
  topEraName,
  topProducerName,
  personaTitle = '999 Vault Curator',
  peakDayLabel = null,
  vaultCoveragePct = 0,
  avgBpm = null,
  topKey = null,
  topLocation = null,
}) => {
  const palette = useThemeStore((s) => s.adaptivePalette);
  const pushToast = useUIStore((s) => s.pushToast);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [exporting, setExporting] = useState(false);

  if (!open) return null;

  const year = new Date().getFullYear();
  const sonicSummary =
    avgBpm && topKey ? `${avgBpm} BPM · ${topKey}` : avgBpm ? `${avgBpm} BPM` : topKey || '—';

  const handleDownload = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setExporting(true);
    try {
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
      bg.addColorStop(0, '#07080d');
      bg.addColorStop(0.5, palette.darkSurface || '#17111a');
      bg.addColorStop(1, '#07080c');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1080, 1350);

      // Ambient orbs
      const g1 = ctx.createRadialGradient(240, 260, 40, 240, 260, 620);
      g1.addColorStop(0, `${palette.vibrant}66`);
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, 1080, 1350);

      const g2 = ctx.createRadialGradient(840, 1040, 40, 840, 1040, 560);
      g2.addColorStop(0, `${palette.dominant || palette.vibrant}44`);
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, 1080, 1350);

      // Outer glass frame
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(64, 64, 952, 1222, 48);
      ctx.stroke();

      // Header
      ctx.fillStyle = palette.vibrant;
      ctx.font = '700 24px "JetBrains Mono", monospace';
      ctx.fillText(`999 VAULT WRAPPED · ${year}`, 120, 142);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 56px "Outfit", sans-serif';
      ctx.fillText(personaTitle, 120, 214, 840);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = '500 24px "Inter", sans-serif';
      ctx.fillText(
        `Anti-cheat verified (70%+ playback) · ${vaultCoveragePct}% vault explored`,
        120,
        258,
        840
      );

      // Top Track Cover Card
      const coverUrl = topTrack ? getEffectiveCoverUrl(topTrack) : null;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.roundRect(120, 304, 840, 204, 28);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (coverUrl) {
        try {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise<void>((res, rej) => {
            img.onload = () => res();
            img.onerror = () => rej();
            img.src = coverUrl;
          });
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(152, 336, 140, 140, 20);
          ctx.clip();
          ctx.drawImage(img, 152, 336, 140, 140);
          ctx.restore();
        } catch {
          // ignore tainted/missing cover
        }
      }

      const textX = coverUrl ? 328 : 160;
      ctx.fillStyle = palette.vibrant;
      ctx.font = '700 20px "JetBrains Mono", monospace';
      ctx.fillText('TOP TRACK', textX, 376);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 40px "Outfit", sans-serif';
      ctx.fillText(topTrack?.title ?? 'Start Listening', textX, 426, 580);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '500 23px "Inter", sans-serif';
      ctx.fillText(
        topTrack ? `${topTrack.artist} · ${topTrackPlays} verified play${topTrackPlays === 1 ? '' : 's'}` : 'No verified plays yet',
        textX,
        466,
        580
      );

      // 2x2 KPI Grid
      const kpis: Array<[string, string]> = [
        ['LISTENING TIME', formatMinutes(totalSeconds)],
        ['VERIFIED PLAYS', verifiedPlays.toLocaleString()],
        ['UNIQUE TRACKS', uniqueTracks.toLocaleString()],
        ['DAILY STREAK', `${currentStreak}d (Best ${longestStreak}d)`],
      ];

      kpis.forEach(([label, value], idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = 120 + col * 432;
        const y = 544 + row * 168;
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.beginPath();
        ctx.roundRect(x, y, 408, 144, 24);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.52)';
        ctx.font = '600 19px "JetBrains Mono", monospace';
        ctx.fillText(label, x + 30, y + 48);
        ctx.fillStyle = idx === 0 ? palette.vibrant : '#ffffff';
        ctx.font = '800 44px "Outfit", sans-serif';
        ctx.fillText(value, x + 30, y + 110, 348);
      });

      // Highlights Rows
      const highlights: Array<[string, string]> = [
        ['TOP ERA', topEraName || '—'],
        ['TOP PRODUCER', topProducerName || '—'],
        ['SONIC DNA', sonicSummary],
        [topLocation ? 'TOP STUDIO' : 'PEAK DAY', topLocation || peakDayLabel || '—'],
      ];
      highlights.forEach(([label, val], idx) => {
        const y = 894 + idx * 78;
        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        ctx.beginPath();
        ctx.roundRect(120, y, 840, 64, 18);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '600 18px "JetBrains Mono", monospace';
        ctx.fillText(label, 152, y + 39);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 26px "Outfit", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(val, 928, y + 42, 540);
        ctx.textAlign = 'left';
      });

      // Footer
      ctx.fillStyle = 'rgba(255,255,255,0.38)';
      ctx.font = '500 21px "JetBrains Mono", monospace';
      ctx.fillText('999 Vault · Native Linux Local Audio Player', 120, 1244);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `999-vault-wrapped-${year}.png`;
      a.click();
      pushToast('Wrapped card exported', `Saved 999-vault-wrapped-${year}.png`, 'success');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="animate-pop-in w-full max-w-md rounded-3xl border border-white/12 bg-[#0d1017]/95 backdrop-blur-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <span className="text-sm font-bold text-white flex items-center gap-2">
            <Sparkles size={15} style={{ color: 'var(--accent)' }} /> Shareable Wrapped Card
          </span>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-white/70 hover:text-white">
            <X size={16} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* HTML Preview */}
          <div
            className="rounded-2xl border border-white/10 p-5 space-y-3.5"
            style={{
              background: `radial-gradient(circle at 20% 15%, var(--accent-glow) 0%, rgba(12,14,22,0.96) 72%)`,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-mono uppercase tracking-[0.2em]" style={{ color: 'var(--accent)' }}>
                999 Vault Wrapped · {year}
              </div>
              <span className="text-[10px] font-mono text-white/60">{vaultCoveragePct}% explored</span>
            </div>
            <div>
              <div className="text-lg font-extrabold text-white leading-tight">{personaTitle}</div>
              <div className="text-2xl font-extrabold text-white mt-1 tabular-nums">{formatMinutes(totalSeconds)}</div>
              <div className="text-[11px] text-white/60 tabular-nums">
                {verifiedPlays} verified plays · {uniqueTracks} unique tracks · {currentStreak}d streak
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-white/[0.06]">
                <div className="text-[9.5px] font-mono text-white/45">TOP TRACK</div>
                <div className="font-bold text-white truncate mt-0.5">{topTrack?.title ?? '—'}</div>
              </div>
              <div className="p-3 rounded-xl bg-white/[0.06]">
                <div className="text-[9.5px] font-mono text-white/45">TOP ERA</div>
                <div className="font-bold text-white truncate mt-0.5">{topEraName || '—'}</div>
              </div>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="px-3 py-2 rounded-xl bg-white/[0.04] flex items-center justify-between">
                <span className="text-[9.5px] font-mono text-white/45">TOP PRODUCER</span>
                <span className="font-semibold text-white truncate ml-2">{topProducerName || '—'}</span>
              </div>
              <div className="px-3 py-2 rounded-xl bg-white/[0.04] flex items-center justify-between">
                <span className="text-[9.5px] font-mono text-white/45">SONIC DNA</span>
                <span className="font-semibold font-mono text-white truncate ml-2">{sonicSummary}</span>
              </div>
              {(topLocation || peakDayLabel) && (
                <div className="px-3 py-2 rounded-xl bg-white/[0.04] flex items-center justify-between">
                  <span className="text-[9.5px] font-mono text-white/45">{topLocation ? 'TOP STUDIO' : 'PEAK DAY'}</span>
                  <span className="font-semibold text-white truncate ml-2">{topLocation || peakDayLabel}</span>
                </div>
              )}
            </div>
          </div>

          <canvas ref={canvasRef} className="hidden" />

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleDownload()}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-bold transition hover:brightness-110 disabled:opacity-50"
            style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
          >
            <Download size={15} />
            <span>{exporting ? 'Rendering PNG...' : 'Download 1080×1350 Wrapped PNG'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
