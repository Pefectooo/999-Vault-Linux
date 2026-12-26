import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Download, Edit3, Layout, Shield, X } from 'lucide-react';
import { useXpStore } from '../stores/useXpStore';
import { useUIStore } from '../stores/useUIStore';
import { getEffectiveCoverUrl } from '../utils/format';
import { ACHIEVEMENT_RARITY_META, type AchievementSummary } from '../utils/achievements';
import {
  PRESTIGE_ROMAN,
  VAULT_UNLOCKABLE_FRAMES,
  VAULT_UNLOCKABLE_TITLES,
  type EraMasteryInfo,
  type SeasonalRankInfo,
  type UnifiedXpSummary,
} from '../utils/xpEngine';
import type { AudioTrack, VaultAchievement } from '../types';

type PassportThemeId = 'obsidian-999' | 'gold-foil' | 'crimson-abyss' | 'aurora-vault';
type PassportAspect = 'portrait' | 'landscape';

interface PassportTheme {
  id: PassportThemeId;
  label: string;
  bg1: string;
  bg2: string;
  accent: string;
  secondary: string;
  surface: string;
}

const PASSPORT_THEMES: PassportTheme[] = [
  {
    id: 'obsidian-999',
    label: 'Obsidian 999',
    bg1: '#08090f',
    bg2: '#151226',
    accent: '#a855f7',
    secondary: '#38bdf8',
    surface: 'rgba(255,255,255,0.055)',
  },
  {
    id: 'gold-foil',
    label: 'Gold Foil',
    bg1: '#090807',
    bg2: '#1e160a',
    accent: '#f5b942',
    secondary: '#fb923c',
    surface: 'rgba(255,236,179,0.06)',
  },
  {
    id: 'crimson-abyss',
    label: 'Crimson Abyss',
    bg1: '#0c0609',
    bg2: '#260b16',
    accent: '#f43f5e',
    secondary: '#fb7185',
    surface: 'rgba(255,180,196,0.055)',
  },
  {
    id: 'aurora-vault',
    label: 'Aurora Vault',
    bg1: '#060c0e',
    bg2: '#0d2229',
    accent: '#34d399',
    secondary: '#38bdf8',
    surface: 'rgba(180,255,230,0.055)',
  },
];

interface CollectorPassportModalProps {
  open: boolean;
  onClose: () => void;
  xpSummary: UnifiedXpSummary;
  seasonalRank: SeasonalRankInfo;
  achievementSummary: AchievementSummary;
  achievements: VaultAchievement[];
  eraMastery: EraMasteryInfo[];
  topGrails: AudioTrack[];
  verifiedHours: number;
  verifiedPlays: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function loadImgSafe(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export const CollectorPassportModal: React.FC<CollectorPassportModalProps> = ({
  open,
  onClose,
  xpSummary,
  seasonalRank,
  achievementSummary,
  achievements,
  eraMastery,
  topGrails,
  verifiedHours,
  verifiedPlays,
}) => {
  const collectorHandle = useXpStore((s) => s.collectorHandle);
  const setCollectorHandle = useXpStore((s) => s.setCollectorHandle);
  const equippedTitleId = useXpStore((s) => s.equippedTitleId);
  const equippedFrameId = useXpStore((s) => s.equippedFrameId);
  const pinnedAchievementIds = useXpStore((s) => s.pinnedAchievementIds);
  const recordPassportExport = useXpStore((s) => s.recordPassportExport);
  const pushToast = useUIStore((s) => s.pushToast);

  const [themeId, setThemeId] = useState<PassportThemeId>('obsidian-999');
  const [aspect, setAspect] = useState<PassportAspect>('portrait');
  const [draftHandle, setDraftHandle] = useState(collectorHandle);
  const [rendering, setRendering] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (open) setDraftHandle(collectorHandle);
  }, [open, collectorHandle]);

  const theme = useMemo(
    () => PASSPORT_THEMES.find((t) => t.id === themeId) ?? PASSPORT_THEMES[0]!,
    [themeId]
  );

  const equippedTitle = useMemo(
    () =>
      VAULT_UNLOCKABLE_TITLES.find((t) => t.id === equippedTitleId)?.name ??
      xpSummary.levelInfo.rankTitle,
    [equippedTitleId, xpSummary.levelInfo.rankTitle]
  );

  const equippedFrame = useMemo(
    () => VAULT_UNLOCKABLE_FRAMES.find((f) => f.id === equippedFrameId) ?? VAULT_UNLOCKABLE_FRAMES[0]!,
    [equippedFrameId]
  );

  const pinnedBadges = useMemo(() => {
    const map = new Map(achievements.map((a) => [a.id, a]));
    const explicit = pinnedAchievementIds
      .map((id) => map.get(id))
      .filter((a): a is VaultAchievement => Boolean(a && a.unlocked));
    if (explicit.length > 0) return explicit.slice(0, 6);
    // Fallback to highest-rarity unlocked trophies if user hasn't pinned yet
    return achievements
      .filter((a) => a.unlocked)
      .sort((a, b) => b.points - a.points)
      .slice(0, 6);
  }, [achievements, pinnedAchievementIds]);

  const topEra = useMemo(() => {
    return [...eraMastery].sort((a, b) => b.eraXp - a.eraXp)[0] ?? null;
  }, [eraMastery]);

  const renderPassportCanvas = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setRendering(true);

    const W = aspect === 'portrait' ? 1200 : 1600;
    const H = aspect === 'portrait' ? 1600 : 900;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setRendering(false);
      return;
    }

    // Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, theme.bg1);
    bgGrad.addColorStop(0.55, theme.bg2);
    bgGrad.addColorStop(1, theme.bg1);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle radial ambient glow
    const rad = ctx.createRadialGradient(W * 0.82, H * 0.14, 20, W * 0.82, H * 0.14, W * 0.65);
    rad.addColorStop(0, `${theme.accent}33`);
    rad.addColorStop(0.5, `${theme.secondary}12`);
    rad.addColorStop(1, 'transparent');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, W, H);

    // Outer Collector Frame border
    const pad = 42;
    drawRoundedRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 32);
    ctx.strokeStyle = equippedFrame.previewColor.startsWith('#')
      ? `${equippedFrame.previewColor}aa`
      : `${theme.accent}66`;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner hairline
    drawRoundedRect(ctx, pad + 12, pad + 12, W - (pad + 12) * 2, H - (pad + 12) * 2, 24);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const innerX = pad + 44;
    const innerW = W - innerX * 2;

    // Header Row: Brand & Passport Stamp
    ctx.fillStyle = theme.accent;
    ctx.font = '700 18px monospace';
    ctx.fillText('999 VAULT · COLLECTOR PASSPORT', innerX, pad + 72);

    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '600 15px monospace';
    const stampText = `${seasonalRank.seasonLabel.toUpperCase()} · ISSUED ${new Date().toLocaleDateString('en-US')}`;
    const stampW = ctx.measureText(stampText).width;
    ctx.fillText(stampText, innerX + innerW - stampW, pad + 72);

    // Collector Identity Block
    const handleText = (draftHandle.trim() || '999 Collector').slice(0, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 54px system-ui, -apple-system, sans-serif';
    ctx.fillText(handleText, innerX, pad + 144);

    const subtitleParts = [
      equippedTitle,
      xpSummary.prestigeLevel > 0 ? `Ascension ${PRESTIGE_ROMAN[xpSummary.prestigeLevel]}` : null,
      achievementSummary.trophyDivision,
    ].filter(Boolean);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitleParts.join('  ·  '), innerX, pad + 184);

    // Level & XP Progress Panel
    const lvlY = pad + 218;
    const lvlH = 128;
    drawRoundedRect(ctx, innerX, lvlY, innerW, lvlH, 20);
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = theme.accent;
    ctx.font = '800 44px monospace';
    ctx.fillText(`LVL ${xpSummary.levelInfo.level}`, innerX + 28, lvlY + 62);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(xpSummary.levelInfo.rankTitle, innerX + 245, lvlY + 56);

    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '600 16px monospace';
    const xpText = `${xpSummary.totalXp.toLocaleString()} TOTAL XP · ${xpSummary.levelInfo.levelProgressPct}% TO LVL ${Math.min(999, xpSummary.levelInfo.level + 1)}`;
    ctx.fillText(xpText, innerX + 245, lvlY + 84);

    // Progress Bar
    const barX = innerX + 28;
    const barY = lvlY + 98;
    const barW = innerW - 56;
    drawRoundedRect(ctx, barX, barY, barW, 10, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fill();
    const fillW = Math.max(12, Math.round((barW * xpSummary.levelInfo.levelProgressPct) / 100));
    drawRoundedRect(ctx, barX, barY, fillW, 10, 5);
    const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    barGrad.addColorStop(0, theme.accent);
    barGrad.addColorStop(1, theme.secondary);
    ctx.fillStyle = barGrad;
    ctx.fill();

    // 4-Column KPI Metrics Strip
    const kpiY = lvlY + lvlH + 22;
    const kpiGap = 16;
    const kpiW = (innerW - kpiGap * 3) / 4;
    const kpiH = 98;
    const kpis = [
      { label: 'VERIFIED HOURS', val: `${verifiedHours.toFixed(1)}h`, sub: `${verifiedPlays.toLocaleString()} plays` },
      { label: 'TROPHY SCORE', val: achievementSummary.earnedPoints.toLocaleString(), sub: `${achievementSummary.unlocked}/${achievementSummary.total} unlocked` },
      { label: 'LISTENING STREAK', val: `${xpSummary.currentStreak}d`, sub: `Best ${xpSummary.longestStreak}d · ${xpSummary.streakMultiplier.toFixed(2)}x` },
      {
        label: 'TOP ERA MASTERY',
        val: topEra ? `${topEra.eraCode} LV ${topEra.level}` : '—',
        sub: topEra ? topEra.emblemTitle : 'No era data',
      },
    ];

    kpis.forEach((k, idx) => {
      const kx = innerX + idx * (kpiW + kpiGap);
      drawRoundedRect(ctx, kx, kpiY, kpiW, kpiH, 16);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = '700 12px monospace';
      ctx.fillText(k.label, kx + 18, kpiY + 28);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 26px monospace';
      ctx.fillText(k.val, kx + 18, kpiY + 60);

      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = '500 13px system-ui, -apple-system, sans-serif';
      ctx.fillText(k.sub, kx + 18, kpiY + 82);
    });

    // Load cover images for Top 5 Grails safely
    const grailCovers = await Promise.all(
      topGrails.slice(0, 5).map(async (tr) => {
        const url = getEffectiveCoverUrl(tr);
        if (!url) return null;
        return loadImgSafe(url);
      })
    );

    if (aspect === 'portrait') {
      // Portrait Layout: Top 5 Grails section + 6 Pinned Trophies section stacked cleanly
      const grailsY = kpiY + kpiH + 34;
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px system-ui, -apple-system, sans-serif';
      ctx.fillText('TOP 5 GRAILS SHOWCASE', innerX, grailsY);

      const listY = grailsY + 20;
      const rowH = 82;
      for (let i = 0; i < 5; i++) {
        const ry = listY + i * (rowH + 10);
        const tr = topGrails[i];
        drawRoundedRect(ctx, innerX, ry, innerW, rowH, 14);
        ctx.fillStyle = theme.surface;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.stroke();

        ctx.fillStyle = theme.accent;
        ctx.font = '800 20px monospace';
        ctx.fillText(`0${i + 1}`, innerX + 20, ry + 48);

        const img = grailCovers[i];
        if (img) {
          ctx.save();
          drawRoundedRect(ctx, innerX + 64, ry + 13, 56, 56, 10);
          ctx.clip();
          ctx.drawImage(img, innerX + 64, ry + 13, 56, 56);
          ctx.restore();
        } else {
          drawRoundedRect(ctx, innerX + 64, ry + 13, 56, 56, 10);
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fill();
        }

        ctx.fillStyle = tr ? '#ffffff' : 'rgba(255,255,255,0.35)';
        ctx.font = '700 20px system-ui, -apple-system, sans-serif';
        ctx.fillText(tr ? tr.title.slice(0, 46) : 'Unassigned Grail Slot', innerX + 138, ry + 38);

        ctx.fillStyle = 'rgba(255,255,255,0.58)';
        ctx.font = '500 15px system-ui, -apple-system, sans-serif';
        ctx.fillText(
          tr ? `${tr.artist}${tr.eraCode ? ` · ${tr.eraCode}` : ''}` : 'Pin in Stats Hub',
          innerX + 138,
          ry + 62
        );
      }

      // Pinned 6 Trophy Showcase
      const badgeSecY = listY + 5 * (rowH + 10) + 38;
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px system-ui, -apple-system, sans-serif';
      ctx.fillText('PINNED TROPHY SHOWCASE', innerX, badgeSecY);

      const badgeGridY = badgeSecY + 20;
      const bGap = 14;
      const bW = (innerW - bGap * 2) / 3;
      const bH = 104;
      for (let i = 0; i < 6; i++) {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const bx = innerX + col * (bW + bGap);
        const by = badgeGridY + row * (bH + bGap);
        const ach = pinnedBadges[i];
        const rMeta = ach ? ACHIEVEMENT_RARITY_META[ach.rarity] : null;

        drawRoundedRect(ctx, bx, by, bW, bH, 14);
        ctx.fillStyle = theme.surface;
        ctx.fill();
        ctx.strokeStyle = rMeta ? `${rMeta.color}66` : 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = rMeta ? rMeta.color : 'rgba(255,255,255,0.3)';
        ctx.font = '700 12px monospace';
        ctx.fillText(
          ach && rMeta ? `${rMeta.label.toUpperCase()} · +${ach.points} XP` : 'EMPTY SLOT',
          bx + 16,
          by + 28
        );

        ctx.fillStyle = ach ? '#ffffff' : 'rgba(255,255,255,0.3)';
        ctx.font = '700 16px system-ui, -apple-system, sans-serif';
        ctx.fillText(ach ? ach.title.slice(0, 26) : 'Pin Trophy in Stats', bx + 16, by + 58);

        if (ach) {
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.font = '500 12px system-ui, -apple-system, sans-serif';
          ctx.fillText(ach.category.toUpperCase(), bx + 16, by + 84);
        }
      }
    } else {
      // Landscape 1600x900: 2 columns side-by-side (Top 5 Grails left, 6 Pinned Badges right)
      const splitY = kpiY + kpiH + 28;
      const colGap = 28;
      const colW = (innerW - colGap) / 2;

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 18px system-ui, -apple-system, sans-serif';
      ctx.fillText('TOP 5 GRAILS', innerX, splitY);
      ctx.fillText('PINNED TROPHIES', innerX + colW + colGap, splitY);

      const startY = splitY + 16;
      const rH = 58;
      for (let i = 0; i < 5; i++) {
        const ry = startY + i * (rH + 8);
        const tr = topGrails[i];
        drawRoundedRect(ctx, innerX, ry, colW, rH, 12);
        ctx.fillStyle = theme.surface;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.stroke();

        ctx.fillStyle = theme.accent;
        ctx.font = '800 16px monospace';
        ctx.fillText(`0${i + 1}`, innerX + 16, ry + 35);

        const img = grailCovers[i];
        if (img) {
          ctx.save();
          drawRoundedRect(ctx, innerX + 50, ry + 9, 40, 40, 8);
          ctx.clip();
          ctx.drawImage(img, innerX + 50, ry + 9, 40, 40);
          ctx.restore();
        }
        ctx.fillStyle = tr ? '#ffffff' : 'rgba(255,255,255,0.35)';
        ctx.font = '700 16px system-ui, -apple-system, sans-serif';
        ctx.fillText(tr ? tr.title.slice(0, 34) : 'Unassigned Slot', innerX + 104, ry + 28);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.font = '500 12px system-ui, -apple-system, sans-serif';
        ctx.fillText(
          tr ? `${tr.artist}${tr.eraCode ? ` · ${tr.eraCode}` : ''}` : 'Pin in Stats',
          innerX + 104,
          ry + 46
        );
      }

      const rightX = innerX + colW + colGap;
      const bGap = 12;
      const bW = (colW - bGap) / 2;
      const bH = 98;
      for (let i = 0; i < 6; i++) {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const bx = rightX + col * (bW + bGap);
        const by = startY + row * (bH + bGap);
        const ach = pinnedBadges[i];
        const rMeta = ach ? ACHIEVEMENT_RARITY_META[ach.rarity] : null;
        drawRoundedRect(ctx, bx, by, bW, bH, 12);
        ctx.fillStyle = theme.surface;
        ctx.fill();
        ctx.strokeStyle = rMeta ? `${rMeta.color}66` : 'rgba(255,255,255,0.08)';
        ctx.stroke();

        ctx.fillStyle = rMeta ? rMeta.color : 'rgba(255,255,255,0.35)';
        ctx.font = '700 11px monospace';
        ctx.fillText(ach && rMeta ? `${rMeta.label.toUpperCase()} · +${ach.points}` : 'EMPTY', bx + 14, by + 26);

        ctx.fillStyle = ach ? '#ffffff' : 'rgba(255,255,255,0.35)';
        ctx.font = '700 15px system-ui, -apple-system, sans-serif';
        ctx.fillText(ach ? ach.title.slice(0, 24) : 'Pin in Trophy Room', bx + 14, by + 54);
        if (ach) {
          ctx.fillStyle = 'rgba(255,255,255,0.5)';
          ctx.font = '500 11px monospace';
          ctx.fillText(ach.category.toUpperCase(), bx + 14, by + 78);
        }
      }
    }

    // Footer Signature
    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.font = '600 13px monospace';
    ctx.fillText(
      `999 VAULT ARCHIVE · ANTI-CHEAT VERIFIED · ${seasonalRank.tierTitle.toUpperCase()}`,
      innerX,
      H - pad - 28
    );

    setRendering(false);
  }, [
    aspect,
    theme,
    equippedFrame,
    seasonalRank,
    draftHandle,
    equippedTitle,
    xpSummary,
    achievementSummary,
    verifiedHours,
    verifiedPlays,
    topEra,
    topGrails,
    pinnedBadges,
  ]);

  useEffect(() => {
    if (!open) return;
    void renderPassportCanvas();
  }, [open, renderPassportCanvas]);

  if (!open) return null;

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setCollectorHandle(draftHandle);
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `999-collector-passport-${aspect}.png`;
    a.click();
    recordPassportExport();
    pushToast('Collector Passport Exported', 'High-DPI PNG card saved.', 'success');
  };

  return (
    <div
      className="fixed inset-0 z-[92] bg-black/75 backdrop-blur-xl flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[92vh] rounded-2xl border border-white/[0.12] bg-[#0b0d14] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Shield size={18} style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-base font-bold text-white">999 Collector Passport</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Customize and export your high-DPI collector card with Level, Prestige, Grails, and Pinned Trophies.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white/75 hover:text-white transition"
            aria-label="Close passport modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Controls Column */}
          <div className="lg:col-span-4 space-y-5">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Edit3 size={12} />
                <span>Collector Handle</span>
              </label>
              <input
                type="text"
                value={draftHandle}
                onChange={(e) => setDraftHandle(e.target.value.slice(0, 28))}
                onBlur={() => setCollectorHandle(draftHandle)}
                className="w-full px-3.5 py-2 rounded-xl bg-white/[0.06] border border-white/[0.12] text-sm text-white outline-none focus:border-[var(--accent)]"
                placeholder="999 Collector"
              />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Layout size={12} />
                <span>Card Aspect</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['portrait', 'Portrait 3:4'],
                    ['landscape', 'Landscape 16:9'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAspect(id)}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                      aspect === id
                        ? 'bg-white/[0.14] border-white/30 text-white'
                        : 'bg-white/[0.04] border-white/[0.08] text-[var(--text-secondary)] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Award size={12} />
                <span>Passport Theme</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {PASSPORT_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setThemeId(t.id)}
                    className={`p-2.5 rounded-xl border text-left transition flex items-center gap-2 ${
                      themeId === t.id
                        ? 'bg-white/[0.12] border-white/30 text-white'
                        : 'bg-white/[0.04] border-white/[0.08] text-[var(--text-secondary)] hover:text-white'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0"
                      style={{ background: t.accent }}
                    />
                    <span className="text-xs font-semibold truncate">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.08] space-y-2 text-xs text-[var(--text-muted)]">
              <div>
                Equipped Title: <span className="text-white font-semibold">{equippedTitle}</span>
              </div>
              <div>
                Equipped Frame: <span className="text-white font-semibold">{equippedFrame.name}</span>
              </div>
              <div>
                Pinned Badges: <span className="text-white font-mono">{pinnedBadges.length} / 6</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={rendering}
              className="w-full py-3 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition hover:brightness-110 disabled:opacity-50"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              <Download size={16} />
              <span>Export High-DPI PNG</span>
            </button>
          </div>

          {/* Live Canvas Preview */}
          <div className="lg:col-span-8 flex items-center justify-center rounded-2xl bg-black/40 border border-white/[0.06] p-4 min-h-[360px]">
            <canvas
              ref={canvasRef}
              className="max-w-full max-h-[65vh] rounded-xl shadow-2xl object-contain"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
