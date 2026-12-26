import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  Copy,
  Sparkles,
  Upload,
  Check,
  ImageOff,
  Type,
  Palette,
  Quote,
  Image as ImageIcon,
  BookmarkPlus,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useXpStore } from '../stores/useXpStore';
import { fetchJuiceWrldCovers, matchLocalTrackToJuiceWrld } from '../api/juicewrldApi';
import { FONT_OPTIONS } from '../constants/themes';
import { getEffectiveCoverUrl } from '../utils/format';
import type { AlternateCover } from '../types';

type AspectKey = '1:1' | '4:5' | '9:16' | '16:9';
type BgMode = 'adaptive-gradient' | 'blurred-cover' | 'solid' | 'custom-gradient' | 'liquid-glass';
type ShadowMode = 'none' | 'soft' | 'dramatic';
type StudioTab = 'lyrics' | 'cover' | 'type' | 'style';

const ASPECT_DIMS: Record<AspectKey, { w: number; h: number; label: string }> = {
  '1:1': { w: 1080, h: 1080, label: '1:1 Square' },
  '4:5': { w: 1080, h: 1350, label: '4:5 IG Post' },
  '9:16': { w: 1080, h: 1920, label: '9:16 Story' },
  '16:9': { w: 1920, h: 1080, label: '16:9 Wide' },
};

const STUDIO_FONTS = [
  { id: 'outfit', label: 'Outfit', value: '"Outfit", sans-serif' },
  { id: 'anton', label: 'Anton', value: '"Anton", sans-serif' },
  { id: 'inter', label: 'Inter', value: '"Inter", sans-serif' },
  { id: 'jakarta', label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", sans-serif' },
  { id: 'grotesk', label: 'Space Grotesk', value: '"Space Grotesk", sans-serif' },
  { id: 'playfair', label: 'Playfair Editorial', value: '"Playfair Display", Georgia, serif' },
  { id: 'mono', label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
];
void FONT_OPTIONS;

async function loadImageSafe(url: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej();
      img.src = url;
    });
    return img;
  } catch {
    return null;
  }
}

export const LyricCardModal: React.FC = () => {
  const open = useUIStore((s) => s.lyricCardModalOpen);
  const close = () => useUIStore.getState().setLyricCardModalOpen(false);
  const pushToast = useUIStore((s) => s.pushToast);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const currentLyrics = usePlayerStore((s) => s.currentLyrics);
  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const palette = useThemeStore((s) => s.adaptivePalette);

  const [studioTab, setStudioTab] = useState<StudioTab>('lyrics');
  const [selectedIndices, setSelectedIndices] = useState<number[]>([0, 1]);
  const [useCustomQuote, setUseCustomQuote] = useState(false);
  const [customQuoteText, setCustomQuoteText] = useState('I still see your shadows in my room\nCan’t take back the love that I gave you');

  const [altCovers, setAltCovers] = useState<AlternateCover[]>([]);
  const [chosenCoverUrl, setChosenCoverUrl] = useState<string | null>(null);
  const [hideCover, setHideCover] = useState(false);
  const [uploadedCoverUrl, setUploadedCoverUrl] = useState<string | null>(null);
  const [loadingCovers, setLoadingCovers] = useState(false);

  // Typography
  const [fontFamily, setFontFamily] = useState(STUDIO_FONTS[0]!.value);
  const [fontSize, setFontSize] = useState(54);
  const [fontWeight, setFontWeight] = useState(700);
  const [lineHeight, setLineHeight] = useState(1.28);
  const [letterSpacing, setLetterSpacing] = useState(-0.01);
  const [textTransform, setTextTransform] = useState<'none' | 'uppercase'>('none');
  const [alignment, setAlignment] = useState<'left' | 'center' | 'right'>('left');

  // Background & Style
  const [bgMode, setBgMode] = useState<BgMode>('adaptive-gradient');
  const [bgBlur, setBgBlur] = useState(28);
  const [bgDim, setBgDim] = useState(0.55);
  const [solidColor, setSolidColor] = useState('#0d0f16');
  const [gradStart, setGradStart] = useState('#181124');
  const [gradEnd, setGradEnd] = useState('#07080d');
  const [aspect, setAspect] = useState<AspectKey>('1:1');
  const [cardRadius, setCardRadius] = useState(44);
  const [cardPadding, setCardPadding] = useState(96);
  const [shadowDepth, setShadowDepth] = useState<ShadowMode>('soft');
  const [textColor, setTextColor] = useState('#ffffff');
  const [accentColor, setAccentColor] = useState('#f59e0b');
  const [showWatermark, setShowWatermark] = useState(true);
  const [showEraBadge, setShowEraBadge] = useState(true);
  const [showTrackFooter, setShowTrackFooter] = useState(true);
  const [exportScale, setExportScale] = useState<2 | 3>(2);
  const [copied, setCopied] = useState(false);
  const [savedQuoteFlash, setSavedQuoteFlash] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedCoverImgRef = useRef<{ url: string; img: HTMLImageElement | null }>({ url: '', img: null });

  const defaultCoverUrl = track ? getEffectiveCoverUrl(track) : null;

  useEffect(() => {
    if (!open) return;
    setAccentColor(palette.vibrant || '#f59e0b');
    setChosenCoverUrl(defaultCoverUrl);
    setUseCustomQuote(!currentLyrics || currentLyrics.lines.length === 0);
  }, [open, palette.vibrant, defaultCoverUrl, currentLyrics]);

  useEffect(() => {
    if (!open || !track) {
      setAltCovers([]);
      return;
    }
    let active = true;
    setLoadingCovers(true);
    void (async () => {
      try {
        let songId = track.juicewrldId;
        let mainCover: string | null = null;
        if (!songId) {
          const match = await matchLocalTrackToJuiceWrld(track);
          songId = match?.detail.id ?? null;
          mainCover = match?.detail.cover ?? null;
        }
        const remote = songId ? await fetchJuiceWrldCovers(songId) : [];
        if (!active) return;
        const list: AlternateCover[] = [];
        const seen = new Set<string>();
        const push = (c: AlternateCover) => {
          if (!c.url || seen.has(c.url)) return;
          seen.add(c.url);
          list.push(c);
        };
        if (defaultCoverUrl) {
          push({ id: 'current', url: defaultCoverUrl, credit: 'Current Cover', official: true, source: 'local' });
        }
        if (mainCover && songId) {
          push({ id: `main-${songId}`, songId, url: mainCover, credit: 'Official Art', official: true, source: 'juicewrld' });
        }
        for (const r of remote) push(r);
        setAltCovers(list);
      } finally {
        if (active) setLoadingCovers(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, track, defaultCoverUrl]);

  useEffect(() => {
    return () => {
      if (uploadedCoverUrl) URL.revokeObjectURL(uploadedCoverUrl);
    };
  }, [uploadedCoverUrl]);

  const quoteLines = useMemo(() => {
    if (useCustomQuote) {
      return customQuoteText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    }
    if (!currentLyrics || currentLyrics.lines.length === 0) return [];
    return [...selectedIndices]
      .sort((a, b) => a - b)
      .map((i) => currentLyrics.lines[i]?.text)
      .filter((t): t is string => Boolean(t));
  }, [useCustomQuote, customQuoteText, currentLyrics, selectedIndices]);

  const effectiveCoverUrl = hideCover ? null : uploadedCoverUrl || chosenCoverUrl || defaultCoverUrl;

  const drawCard = useCallback(
    async (canvas: HTMLCanvasElement, scaleMultiplier: number) => {
      const dims = ASPECT_DIMS[aspect];
      const baseW = dims.w;
      const baseH = dims.h;
      canvas.width = Math.round(baseW * (scaleMultiplier / 2));
      canvas.height = Math.round(baseH * (scaleMultiplier / 2));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(scaleMultiplier / 2, scaleMultiplier / 2);

      let coverImg: HTMLImageElement | null = null;
      if (effectiveCoverUrl) {
        if (loadedCoverImgRef.current.url === effectiveCoverUrl) {
          coverImg = loadedCoverImgRef.current.img;
        } else {
          coverImg = await loadImageSafe(effectiveCoverUrl);
          loadedCoverImgRef.current = { url: effectiveCoverUrl, img: coverImg };
        }
      }

      // Background modes
      if (bgMode === 'solid') {
        ctx.fillStyle = solidColor;
        ctx.fillRect(0, 0, baseW, baseH);
      } else if (bgMode === 'custom-gradient') {
        const grad = ctx.createLinearGradient(0, 0, baseW, baseH);
        grad.addColorStop(0, gradStart);
        grad.addColorStop(1, gradEnd);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, baseW, baseH);
      } else if (bgMode === 'blurred-cover' && coverImg) {
        ctx.save();
        ctx.filter = `blur(${bgBlur}px) saturate(1.25)`;
        const ratio = Math.max(baseW / coverImg.width, baseH / coverImg.height) * 1.15;
        const dw = coverImg.width * ratio;
        const dh = coverImg.height * ratio;
        ctx.drawImage(coverImg, (baseW - dw) / 2, (baseH - dh) / 2, dw, dh);
        ctx.restore();
        ctx.fillStyle = `rgba(6, 7, 11, ${bgDim})`;
        ctx.fillRect(0, 0, baseW, baseH);
      } else {
        // adaptive-gradient or liquid-glass backdrop
        const grad = ctx.createLinearGradient(0, 0, baseW, baseH);
        grad.addColorStop(0, '#0a0b10');
        grad.addColorStop(0.55, palette.darkSurface || '#15121d');
        grad.addColorStop(1, '#07080d');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, baseW, baseH);

        const orb1 = ctx.createRadialGradient(baseW * 0.22, baseH * 0.18, 40, baseW * 0.22, baseH * 0.18, baseW * 0.65);
        orb1.addColorStop(0, `${accentColor}66`);
        orb1.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = orb1;
        ctx.fillRect(0, 0, baseW, baseH);

        const orb2 = ctx.createRadialGradient(baseW * 0.82, baseH * 0.82, 40, baseW * 0.82, baseH * 0.82, baseW * 0.55);
        orb2.addColorStop(0, `${palette.dominant || accentColor}40`);
        orb2.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = orb2;
        ctx.fillRect(0, 0, baseW, baseH);
      }

      // Inner framed card (Liquid Glass or subtle frame)
      const framePad = Math.max(36, Math.round(cardPadding * 0.62));
      const innerX = framePad;
      const innerY = framePad;
      const innerW = baseW - framePad * 2;
      const innerH = baseH - framePad * 2;

      ctx.save();
      if (shadowDepth !== 'none') {
        ctx.shadowColor = shadowDepth === 'dramatic' ? 'rgba(0,0,0,0.85)' : 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = shadowDepth === 'dramatic' ? 68 : 30;
        ctx.shadowOffsetY = shadowDepth === 'dramatic' ? 28 : 12;
      }
      if (bgMode === 'liquid-glass') {
        const g = ctx.createLinearGradient(innerX, innerY, innerX + innerW, innerY + innerH);
        g.addColorStop(0, 'rgba(255,255,255,0.12)');
        g.addColorStop(1, 'rgba(12,14,20,0.58)');
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
      }
      ctx.beginPath();
      ctx.roundRect(innerX, innerY, innerW, innerH, cardRadius);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = bgMode === 'liquid-glass' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(innerX, innerY, innerW, innerH, cardRadius);
      ctx.stroke();

      const contentPadX = innerX + Math.round(cardPadding * 0.72);
      const contentTop = innerY + Math.round(cardPadding * 0.72);
      const contentBottom = innerY + innerH - Math.round(cardPadding * 0.72);
      const contentW = innerW - Math.round(cardPadding * 1.44);

      // Header: Cover + Track Title/Artist + Era Badge
      let textStartY = contentTop + 30;
      if (showTrackFooter) {
        const artSize = coverImg ? 116 : 0;
        if (coverImg) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(contentPadX, contentTop, artSize, artSize, 20);
          ctx.clip();
          ctx.drawImage(coverImg, contentPadX, contentTop, artSize, artSize);
          ctx.restore();
        }

        const metaX = coverImg ? contentPadX + artSize + 28 : contentPadX;
        const metaMaxW = contentW - (coverImg ? artSize + 28 : 0);
        ctx.textAlign = 'left';
        ctx.fillStyle = textColor;
        ctx.font = `700 36px "Outfit", "Inter", sans-serif`;
        ctx.fillText(track?.title ?? '999 Vault Quote', metaX, contentTop + 50, metaMaxW);

        ctx.fillStyle = accentColor;
        ctx.font = `500 25px "Inter", sans-serif`;
        ctx.fillText(track?.artist ?? 'Juice WRLD', metaX, contentTop + 88, metaMaxW);

        if (showEraBadge && track?.eraCode) {
          ctx.font = '700 20px "JetBrains Mono", monospace';
          const badgeTxt = track.eraCode.toUpperCase();
          const bw = ctx.measureText(badgeTxt).width + 26;
          const bx = contentPadX + contentW - bw;
          const by = contentTop + 10;
          ctx.fillStyle = `${accentColor}30`;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, 38, 19);
          ctx.fill();
          ctx.fillStyle = accentColor;
          ctx.fillText(badgeTxt, bx + 13, by + 26);
        }

        textStartY = contentTop + (coverImg ? artSize + 64 : 138);
      }

      // Quote Body
      const rawLines = quoteLines.length > 0 ? quoteLines : ['I still see your shadows in my room...'];
      const displayLines = rawLines.map((l) => (textTransform === 'uppercase' ? l.toUpperCase() : l));
      ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
      ctx.fillStyle = textColor;
      ctx.textAlign = alignment;

      // Apply manual letter spacing via canvas API when supported
      const canvasCtx = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
      if ('letterSpacing' in canvasCtx) {
        canvasCtx.letterSpacing = `${(letterSpacing * fontSize).toFixed(1)}px`;
      }

      const wrapped: string[] = [];
      for (const rawLine of displayLines) {
        const words = rawLine.split(' ');
        let cur = '';
        for (const w of words) {
          const test = cur ? `${cur} ${w}` : w;
          if (ctx.measureText(test).width > contentW && cur) {
            wrapped.push(cur);
            cur = w;
          } else {
            cur = test;
          }
        }
        if (cur) wrapped.push(cur);
      }

      const linePx = Math.round(fontSize * lineHeight);
      const totalTextH = wrapped.length * linePx;
      const availableH = Math.max(120, contentBottom - 68 - textStartY);
      let y = textStartY + Math.max(0, (availableH - totalTextH) / 2) + fontSize * 0.8;
      const anchorX =
        alignment === 'center'
          ? contentPadX + contentW / 2
          : alignment === 'right'
            ? contentPadX + contentW
            : contentPadX;

      for (const line of wrapped) {
        if (y > contentBottom - 60) break;
        ctx.fillText(line, anchorX, y, contentW);
        y += linePx;
      }

      if ('letterSpacing' in canvasCtx) {
        canvasCtx.letterSpacing = '0px';
      }

      // Watermark Footer
      if (showWatermark) {
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = '600 22px "JetBrains Mono", monospace';
        ctx.fillText('999 VAULT', contentPadX, contentBottom);

        ctx.textAlign = 'right';
        ctx.fillStyle = accentColor;
        ctx.fillText('999', contentPadX + contentW, contentBottom);
      }

      ctx.restore();
    },
    [
      aspect,
      effectiveCoverUrl,
      bgMode,
      bgBlur,
      bgDim,
      solidColor,
      gradStart,
      gradEnd,
      palette.darkSurface,
      palette.dominant,
      accentColor,
      cardRadius,
      cardPadding,
      shadowDepth,
      showTrackFooter,
      showEraBadge,
      showWatermark,
      textColor,
      track,
      quoteLines,
      textTransform,
      fontWeight,
      fontSize,
      fontFamily,
      lineHeight,
      letterSpacing,
      alignment,
    ]
  );

  // Live preview render whenever any studio option changes
  useEffect(() => {
    if (!open || !previewCanvasRef.current) return;
    const timer = window.setTimeout(() => {
      if (previewCanvasRef.current) {
        void drawCard(previewCanvasRef.current, 1);
      }
    }, 24);
    return () => window.clearTimeout(timer);
  }, [open, drawCard]);

  if (!open) return null;

  const toggleLine = (idx: number) => {
    setUseCustomQuote(false);
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) return prev.filter((x) => x !== idx);
      if (prev.length >= 6) return [...prev.slice(1), idx];
      return [...prev, idx];
    });
  };

  const handleUploadLocal = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (uploadedCoverUrl) URL.revokeObjectURL(uploadedCoverUrl);
    const url = URL.createObjectURL(file);
    setUploadedCoverUrl(url);
    setHideCover(false);
    e.target.value = '';
  };

  const handleExportPng = async () => {
    const exportCanvas = document.createElement('canvas');
    await drawCard(exportCanvas, exportScale * 2);
    const url = exportCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(track?.title ?? 'lyric-quote').replace(/[^a-z0-9-_]+/gi, '_')}_${exportCanvas.width}x${exportCanvas.height}.png`;
    a.click();
    pushToast('Exported High-Res PNG', `${aspect} @ ${exportScale}x Retina`, 'success');
  };

  const handleCopyClipboard = async () => {
    try {
      const exportCanvas = document.createElement('canvas');
      await drawCard(exportCanvas, exportScale * 2);
      const blob = await new Promise<Blob | null>((res) => exportCanvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('No blob');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      pushToast('Copied to clipboard', 'Lyric Quote Card ready to paste', 'success');
    } catch {
      pushToast('Copy failed', 'Clipboard image write is not permitted — use Export PNG instead.', 'warning');
    }
  };

  const handleSaveToVaultQuotes = () => {
    if (quoteLines.length === 0) {
      pushToast('Select at least one line', 'Pick lyrics or enter a custom verse first.', 'warning');
      return;
    }
    const sortedIndices = [...selectedIndices].sort((a, b) => a - b);
    const firstLineIdx = sortedIndices[0];
    const timestampMs =
      !useCustomQuote &&
      currentLyrics &&
      typeof firstLineIdx === 'number' &&
      currentLyrics.lines[firstLineIdx]
        ? currentLyrics.lines[firstLineIdx]!.startMs
        : null;
    const savedAspect: 'square' | 'story' | 'wide' =
      aspect === '16:9' ? 'wide' : aspect === '1:1' ? 'square' : 'story';

    useXpStore.getState().saveLyricQuote({
      trackId: track?.id ?? '',
      title: track?.title ?? 'Untitled Vault Track',
      artist: track?.artist ?? 'Juice WRLD',
      eraCode: track?.eraCode ?? null,
      lines: quoteLines.slice(0, 6),
      timestampMs,
      accentColor,
      aspect: savedAspect,
    });
    setSavedQuoteFlash(true);
    window.setTimeout(() => setSavedQuoteFlash(false), 1800);
    pushToast('Saved to Vault Quotes (+10 XP)', quoteLines[0] ?? track?.title ?? 'Verse archived', 'success');
  };

  const dims = ASPECT_DIMS[aspect];

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/78 backdrop-blur-md p-4">
      <div className="animate-pop-in w-full max-w-6xl h-[90vh] flex flex-col vault-modal shadow-2xl overflow-hidden rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2.5">
            <Sparkles size={18} style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Lyric Quote Card Studio</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Live high-resolution canvas preview with alternate covers &amp; Retina PNG export.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            className="p-2 rounded-xl hover:bg-white/10 text-[var(--text-muted)] hover:text-white transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body: Live Canvas Preview Left | Tabbed Studio Controls Right */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_400px] overflow-hidden">
          {/* Left: Live Preview & Export Bar */}
          <div className="flex flex-col items-center justify-between p-6 bg-black/35 border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] min-h-0 overflow-hidden">
            <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden p-2">
              <canvas
                ref={previewCanvasRef}
                className="max-w-full max-h-full rounded-xl shadow-2xl border border-white/10"
                style={{ aspectRatio: `${dims.w} / ${dims.h}` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-4 shrink-0">
              <div className="inline-flex items-center p-1 rounded-full bg-white/[0.06] border border-white/10">
                {([2, 3] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setExportScale(sc)}
                    className={`px-3 py-1 rounded-full text-[11px] font-mono font-semibold transition ${
                      exportScale === sc ? 'bg-white text-black' : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {sc}x
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleSaveToVaultQuotes}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 text-xs font-semibold text-white transition"
              >
                {savedQuoteFlash ? <Check size={14} className="text-emerald-400" /> : <BookmarkPlus size={14} style={{ color: 'var(--accent)' }} />}
                <span>{savedQuoteFlash ? 'Saved (+10 XP)' : 'Save Quote (+10 XP)'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyClipboard()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 text-xs font-semibold text-white transition"
              >
                {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                <span>{copied ? 'Copied' : 'Copy Image'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleExportPng()}
                className="flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-bold transition hover:brightness-110"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <Download size={14} />
                <span>Export {exportScale}x PNG</span>
              </button>
            </div>
          </div>

          {/* Right: Studio Tabs */}
          <div className="flex flex-col min-h-0 overflow-hidden">
            <div className="grid grid-cols-4 gap-1 p-2.5 border-b border-[var(--border-subtle)] shrink-0">
              {(
                [
                  ['lyrics', 'Lyrics', <Quote key="q" size={12} />],
                  ['cover', 'Cover', <ImageIcon key="i" size={12} />],
                  ['type', 'Type', <Type key="t" size={12} />],
                  ['style', 'Style', <Palette key="p" size={12} />],
                ] as const
              ).map(([id, label, icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStudioTab(id)}
                  className={`flex items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-semibold transition ${
                    studioTab === id
                      ? 'bg-white text-black'
                      : 'bg-white/[0.04] text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              {studioTab === 'lyrics' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">Quote Source</span>
                    <div className="inline-flex p-0.5 rounded-lg bg-white/[0.06] border border-white/10">
                      <button
                        type="button"
                        onClick={() => setUseCustomQuote(false)}
                        className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold ${!useCustomQuote ? 'bg-white text-black' : 'text-white/60'}`}
                      >
                        From Lyrics
                      </button>
                      <button
                        type="button"
                        onClick={() => setUseCustomQuote(true)}
                        className={`px-2.5 py-1 rounded-md text-[10.5px] font-semibold ${useCustomQuote ? 'bg-white text-black' : 'text-white/60'}`}
                      >
                        Custom Text
                      </button>
                    </div>
                  </div>

                  {useCustomQuote ? (
                    <textarea
                      value={customQuoteText}
                      onChange={(e) => setCustomQuoteText(e.target.value)}
                      rows={6}
                      placeholder="Enter your quote lines..."
                      className="w-full p-3 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white leading-relaxed outline-none focus:border-[var(--accent)]"
                    />
                  ) : !currentLyrics || currentLyrics.lines.length === 0 ? (
                    <div className="p-4 rounded-xl bg-white/[0.03] border border-dashed border-white/12 text-xs text-[var(--text-muted)]">
                      No synced lyrics loaded. Switch to <strong>Custom Text</strong> above or sync lyrics first.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Select 1–6 lines ({selectedIndices.length}/6 selected)
                      </div>
                      {currentLyrics.lines.map((line, idx) => {
                        const selected = selectedIndices.includes(idx);
                        return (
                          <button
                            key={`${line.index}-${idx}`}
                            type="button"
                            onClick={() => toggleLine(idx)}
                            className={`w-full text-left px-3 py-2 rounded-xl text-xs border transition ${
                              selected
                                ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-white font-semibold'
                                : 'border-white/[0.06] bg-white/[0.03] text-[var(--text-secondary)] hover:text-white'
                            }`}
                          >
                            {line.text || '♪'}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {studioTab === 'cover' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white transition"
                    >
                      <Upload size={13} /> Upload Image
                    </button>
                    <button
                      type="button"
                      onClick={() => setHideCover((v) => !v)}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                        hideCover ? 'bg-white text-black border-white' : 'bg-white/[0.05] border-white/10 text-white/80'
                      }`}
                    >
                      <ImageOff size={13} /> {hideCover ? 'Hidden' : 'Hide'}
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadLocal}
                      className="hidden"
                    />
                  </div>

                  <div className="text-[11px] text-[var(--text-muted)]">
                    {loadingCovers
                      ? 'Fetching alternate covers from juicewrld.io...'
                      : `Available Covers (${altCovers.length})`}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {altCovers.map((c) => {
                      const active = !hideCover && !uploadedCoverUrl && chosenCoverUrl === c.url;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setUploadedCoverUrl(null);
                            setHideCover(false);
                            setChosenCoverUrl(c.url);
                          }}
                          className={`relative aspect-square rounded-xl overflow-hidden border transition ${
                            active ? 'ring-2 ring-[var(--accent)] border-[var(--accent)]' : 'border-white/10 hover:border-white/30'
                          }`}
                          title={c.credit || 'Alternate Cover'}
                        >
                          <img src={c.url} alt="" className="w-full h-full object-cover" />
                          {c.official && (
                            <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-[8px] font-bold text-white uppercase">
                              Official
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {studioTab === 'type' && (
                <div className="space-y-3.5 text-xs">
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Font Family</label>
                    <select
                      value={fontFamily}
                      onChange={(e) => setFontFamily(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl vault-input text-xs"
                    >
                      {STUDIO_FONTS.map((f) => (
                        <option key={f.id} value={f.value}>{f.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Weight</label>
                      <select
                        value={fontWeight}
                        onChange={(e) => setFontWeight(parseInt(e.target.value, 10))}
                        className="w-full px-3 py-2 rounded-xl vault-input text-xs"
                      >
                        {[400, 500, 600, 700, 800, 900].map((w) => (
                          <option key={w} value={w}>{w}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Transform</label>
                      <select
                        value={textTransform}
                        onChange={(e) => setTextTransform(e.target.value as 'none' | 'uppercase')}
                        className="w-full px-3 py-2 rounded-xl vault-input text-xs"
                      >
                        <option value="none">Normal</option>
                        <option value="uppercase">UPPERCASE</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Alignment</label>
                    <div className="flex gap-1 p-1 rounded-xl bg-white/[0.04] border border-[var(--border-subtle)]">
                      {(['left', 'center', 'right'] as const).map((al) => (
                        <button
                          key={al}
                          type="button"
                          onClick={() => setAlignment(al)}
                          className={`flex-1 py-1.5 rounded-lg text-[11px] capitalize font-semibold ${
                            alignment === al ? 'bg-white text-black' : 'text-white/60'
                          }`}
                        >
                          {al}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between mb-1"><span>Font Size</span><span className="font-mono">{fontSize}px</span></div>
                    <input type="range" min={30} max={92} value={fontSize} onChange={(e) => setFontSize(parseInt(e.target.value, 10))} className="vault-slider w-full" />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1"><span>Line Height</span><span className="font-mono">{lineHeight.toFixed(2)}</span></div>
                    <input type="range" min={1.0} max={1.8} step={0.04} value={lineHeight} onChange={(e) => setLineHeight(parseFloat(e.target.value))} className="vault-slider w-full" />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1"><span>Letter Spacing</span><span className="font-mono">{letterSpacing.toFixed(3)}em</span></div>
                    <input type="range" min={-0.05} max={0.14} step={0.005} value={letterSpacing} onChange={(e) => setLetterSpacing(parseFloat(e.target.value))} className="vault-slider w-full" />
                  </div>
                </div>
              )}

              {studioTab === 'style' && (
                <div className="space-y-3.5 text-xs">
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Aspect Ratio</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(Object.keys(ASPECT_DIMS) as AspectKey[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setAspect(key)}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition ${
                            aspect === key
                              ? 'bg-white text-black border-white'
                              : 'bg-white/[0.04] border-white/10 text-white/75'
                          }`}
                        >
                          {ASPECT_DIMS[key].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Background Mode</label>
                    <select
                      value={bgMode}
                      onChange={(e) => setBgMode(e.target.value as BgMode)}
                      className="w-full px-3 py-2 rounded-xl vault-input text-xs"
                    >
                      <option value="adaptive-gradient">Adaptive Cover Gradient</option>
                      <option value="blurred-cover">Blurred Cover Art</option>
                      <option value="liquid-glass">Liquid Glass Card</option>
                      <option value="custom-gradient">Custom 2-Color Gradient</option>
                      <option value="solid">Solid Color</option>
                    </select>
                  </div>

                  {bgMode === 'blurred-cover' && (
                    <div className="space-y-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                      <div>
                        <div className="flex justify-between mb-1"><span>Cover Blur</span><span className="font-mono">{bgBlur}px</span></div>
                        <input type="range" min={0} max={80} value={bgBlur} onChange={(e) => setBgBlur(parseInt(e.target.value, 10))} className="vault-slider w-full" />
                      </div>
                      <div>
                        <div className="flex justify-between mb-1"><span>Dark Dim</span><span className="font-mono">{Math.round(bgDim * 100)}%</span></div>
                        <input type="range" min={0.15} max={0.9} step={0.02} value={bgDim} onChange={(e) => setBgDim(parseFloat(e.target.value))} className="vault-slider w-full" />
                      </div>
                    </div>
                  )}

                  {bgMode === 'solid' && (
                    <label className="p-2.5 rounded-xl bg-white/[0.04] flex items-center justify-between cursor-pointer">
                      <span>Solid Background</span>
                      <input type="color" value={solidColor} onChange={(e) => setSolidColor(e.target.value)} className="w-7 h-7 bg-transparent border-0" />
                    </label>
                  )}

                  {bgMode === 'custom-gradient' && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="p-2 rounded-xl bg-white/[0.04] flex items-center justify-between cursor-pointer">
                        <span>Start</span>
                        <input type="color" value={gradStart} onChange={(e) => setGradStart(e.target.value)} className="w-6 h-6 bg-transparent border-0" />
                      </label>
                      <label className="p-2 rounded-xl bg-white/[0.04] flex items-center justify-between cursor-pointer">
                        <span>End</span>
                        <input type="color" value={gradEnd} onChange={(e) => setGradEnd(e.target.value)} className="w-6 h-6 bg-transparent border-0" />
                      </label>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <label className="p-2 rounded-xl bg-white/[0.04] flex items-center justify-between cursor-pointer">
                      <span>Text</span>
                      <input type="color" value={textColor} onChange={(e) => setTextColor(e.target.value)} className="w-6 h-6 bg-transparent border-0" />
                    </label>
                    <label className="p-2 rounded-xl bg-white/[0.04] flex items-center justify-between cursor-pointer">
                      <span>Accent</span>
                      <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="w-6 h-6 bg-transparent border-0" />
                    </label>
                  </div>

                  <div>
                    <div className="flex justify-between mb-1"><span>Card Radius</span><span className="font-mono">{cardRadius}px</span></div>
                    <input type="range" min={0} max={80} value={cardRadius} onChange={(e) => setCardRadius(parseInt(e.target.value, 10))} className="vault-slider w-full" />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1"><span>Padding</span><span className="font-mono">{cardPadding}px</span></div>
                    <input type="range" min={48} max={150} value={cardPadding} onChange={(e) => setCardPadding(parseInt(e.target.value, 10))} className="vault-slider w-full" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Shadow Depth</label>
                    <select
                      value={shadowDepth}
                      onChange={(e) => setShadowDepth(e.target.value as ShadowMode)}
                      className="w-full px-3 py-2 rounded-xl vault-input text-xs"
                    >
                      <option value="none">None</option>
                      <option value="soft">Soft</option>
                      <option value="dramatic">Dramatic</option>
                    </select>
                  </div>

                  <div className="space-y-2 pt-1">
                    {(
                      [
                        ['showTrackFooter', showTrackFooter, setShowTrackFooter, 'Track Title & Artist Header'],
                        ['showEraBadge', showEraBadge, setShowEraBadge, 'Era Badge'],
                        ['showWatermark', showWatermark, setShowWatermark, 'Subtle "999 VAULT" Watermark'],
                      ] as const
                    ).map(([k, val, setter, label]) => (
                      <label key={k} className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={val}
                          onChange={(e) => setter(e.target.checked)}
                          className="accent-[var(--accent)]"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
