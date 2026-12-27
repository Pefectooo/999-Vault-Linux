import type { AudioTrack, CustomMixtape, MixtapeCoverTemplate } from '../types';
import { getEffectiveCoverUrl } from './format';

export const MIXTAPE_TEMPLATES: Array<{
  id: MixtapeCoverTemplate;
  name: string;
  description: string;
}> = [
  {
    id: 'obsidian-vinyl',
    name: 'Obsidian Vinyl',
    description: 'Pressing sleeve with recessed dark vinyl disc and studio label.',
  },
  {
    id: 'editorial-999',
    name: 'Editorial 999',
    description: 'High-contrast archival typography with framed center artwork.',
  },
  {
    id: 'collage-grid',
    name: 'Collage Grid',
    description: 'Crisp 2x2 track cover mosaic with catalog typography band.',
  },
  {
    id: 'gradient-grain',
    name: 'Gradient Grain',
    description: 'Atmospheric dual-tone ambient wash with analog film stipple.',
  },
  {
    id: 'cassette-jcard',
    name: 'Cassette J-Card',
    description: 'Analog tape deck shell with reels, fold lines, and catalog stamp.',
  },
];

export const MIXTAPE_ACCENT_PRESETS: Array<{ name: string; primary: string; secondary: string }> = [
  { name: 'Violet 999', primary: '#8b5cf6', secondary: '#ec4899' },
  { name: 'GB&GR Cobalt', primary: '#3b82f6', secondary: '#6366f1' },
  { name: 'DRFL Crimson', primary: '#ef4444', secondary: '#f97316' },
  { name: 'LND Emerald', primary: '#10b981', secondary: '#06b6d4' },
  { name: 'WOD Amber', primary: '#f59e0b', secondary: '#ef4444' },
  { name: 'Obsidian Gold', primary: '#eab308', secondary: '#a855f7' },
  { name: 'Arctic Cyan', primary: '#22d3ee', secondary: '#3b82f6' },
  { name: 'Silver Mono', primary: '#e4e4e7', secondary: '#71717a' },
];

function formatDurationMMSS(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function formatTotalRuntime(tracks: AudioTrack[]): string {
  const totalSec = tracks.reduce((acc, t) => acc + Math.max(0, t.duration || 0), 0);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 4500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function resolveTrackCoverUrls(mixtape: CustomMixtape, tracks: AudioTrack[]): string[] {
  const urls: string[] = [];
  if (mixtape.customCoverDataUrl) {
    urls.push(mixtape.customCoverDataUrl);
  }
  const seen = new Set<string>(urls);
  for (const t of tracks) {
    const url = getEffectiveCoverUrl(t);
    if (url && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
    if (urls.length >= 4) break;
  }
  return urls;
}

function drawCoverImageCropped(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const imgRatio = img.width / Math.max(1, img.height);
  const boxRatio = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawGrainOverlay(ctx: CanvasRenderingContext2D, width: number, height: number, alpha = 0.045) {
  ctx.save();
  ctx.fillStyle = `rgba(255,255,255,${alpha})`;
  let seed = 9991337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const dots = Math.floor((width * height) / 140);
  for (let i = 0; i < dots; i++) {
    const x = Math.floor(rand() * width);
    const y = Math.floor(rand() * height);
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.restore();
}

function drawAdvisoryBadge(ctx: CanvasRenderingContext2D, x: number, y: number, scale = 1) {
  const w = 172 * scale;
  const h = 104 * scale;
  ctx.save();
  ctx.fillStyle = '#09090b';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#f4f4f5';
  ctx.lineWidth = 4 * scale;
  ctx.strokeRect(x + 2 * scale, y + 2 * scale, w - 4 * scale, h - 4 * scale);

  ctx.fillStyle = '#f4f4f5';
  ctx.fillRect(x + 8 * scale, y + 36 * scale, w - 16 * scale, 34 * scale);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4f4f5';
  ctx.font = `800 ${17 * scale}px Inter, system-ui, sans-serif`;
  ctx.fillText('PARENTAL', x + w / 2, y + 21 * scale);

  ctx.fillStyle = '#09090b';
  ctx.font = `900 ${24 * scale}px Inter, system-ui, sans-serif`;
  ctx.fillText('ADVISORY', x + w / 2, y + 54 * scale);

  ctx.fillStyle = '#f4f4f5';
  ctx.font = `700 ${14 * scale}px Inter, system-ui, sans-serif`;
  ctx.fillText('EXPLICIT ARCHIVE', x + w / 2, y + 86 * scale);
  ctx.restore();
}

function drawFallbackTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  primary: string,
  secondary: string,
  glyph: string
) {
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, `${primary}44`);
  grad.addColorStop(1, `${secondary}22`);
  ctx.fillStyle = '#111115';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.font = `800 ${Math.round(Math.min(w, h) * 0.28)}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, x + w / 2, y + h / 2);
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 2
): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return y;
  const lines: string[] = [];
  let current = words[0]!;
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i]!;
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        current = rest;
        break;
      }
    }
  }
  lines.push(current);

  const clamped = lines.slice(0, maxLines);
  clamped.forEach((line, idx) => {
    let out = line;
    while (ctx.measureText(out).width > maxWidth && out.length > 3) {
      out = `${out.slice(0, -2)}…`;
    }
    ctx.fillText(out, x, y + idx * lineHeight);
  });
  return y + clamped.length * lineHeight;
}

/**
 * Renders a 1200x1200 high-resolution PNG Data URL for the selected mixtape cover template.
 */
export async function renderMixtapeCoverDataUrl(
  mixtape: CustomMixtape,
  tracks: AudioTrack[],
  size = 1200
): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const s = size / 1200;
  const primary = mixtape.accentColor || '#8b5cf6';
  const secondary = mixtape.secondaryColor || '#ec4899';
  const title = (mixtape.title || 'UNTITLED 999 TAPE').trim();
  const subtitle = (mixtape.subtitle || 'CURATED ARCHIVE EDITION').trim();
  const eraTag = (mixtape.eraTag || '999 VAULT').trim().toUpperCase();
  const yearLabel = (mixtape.yearLabel || '2026').trim();

  const coverUrls = resolveTrackCoverUrls(mixtape, tracks);
  const loadedImages = (await Promise.all(coverUrls.map(loadImageSafe))).filter(
    (img): img is HTMLImageElement => img !== null
  );
  const leadImage = loadedImages[0] ?? null;

  // Base obsidian canvas
  ctx.fillStyle = '#09090d';
  ctx.fillRect(0, 0, size, size);

  if (mixtape.template === 'obsidian-vinyl') {
    // Deep studio vignette
    const bgGrad = ctx.createRadialGradient(
      size * 0.65,
      size * 0.45,
      60 * s,
      size * 0.5,
      size * 0.5,
      size * 0.85
    );
    bgGrad.addColorStop(0, `${primary}36`);
    bgGrad.addColorStop(0.55, '#101018');
    bgGrad.addColorStop(1, '#060609');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // Vinyl disc protruding on right
    const discX = 760 * s;
    const discY = 520 * s;
    const discR = 355 * s;
    ctx.save();
    ctx.beginPath();
    ctx.arc(discX, discY, discR, 0, Math.PI * 2);
    ctx.fillStyle = '#0c0c10';
    ctx.fill();
    ctx.lineWidth = 4 * s;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();

    // Grooves
    for (let r = 165; r <= 338; r += 11) {
      ctx.beginPath();
      ctx.arc(discX, discY, r * s, 0, Math.PI * 2);
      ctx.strokeStyle = r % 33 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.035)';
      ctx.lineWidth = 1.4 * s;
      ctx.stroke();
    }

    // Center vinyl label
    const labelGrad = ctx.createLinearGradient(
      discX - 130 * s,
      discY - 130 * s,
      discX + 130 * s,
      discY + 130 * s
    );
    labelGrad.addColorStop(0, primary);
    labelGrad.addColorStop(1, secondary);
    ctx.beginPath();
    ctx.arc(discX, discY, 128 * s, 0, Math.PI * 2);
    ctx.fillStyle = labelGrad;
    ctx.fill();

    ctx.fillStyle = '#09090d';
    ctx.beginPath();
    ctx.arc(discX, discY, 20 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Left recessed sleeve artwork
    const sleeveX = 88 * s;
    const sleeveY = 165 * s;
    const sleeveW = 660 * s;
    const sleeveH = 660 * s;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 45 * s;
    ctx.shadowOffsetX = 18 * s;
    drawRoundedRect(ctx, sleeveX, sleeveY, sleeveW, sleeveH, 24 * s);
    ctx.fillStyle = '#14141d';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, sleeveX, sleeveY, sleeveW, sleeveH, 24 * s);
    ctx.clip();
    if (leadImage) {
      drawCoverImageCropped(ctx, leadImage, sleeveX, sleeveY, sleeveW, sleeveH);
      const shade = ctx.createLinearGradient(0, sleeveY + sleeveH * 0.5, 0, sleeveY + sleeveH);
      shade.addColorStop(0, 'rgba(9,9,13,0)');
      shade.addColorStop(1, 'rgba(9,9,13,0.72)');
      ctx.fillStyle = shade;
      ctx.fillRect(sleeveX, sleeveY, sleeveW, sleeveH);
    } else {
      drawFallbackTile(ctx, sleeveX, sleeveY, sleeveW, sleeveH, primary, secondary, '999');
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2 * s;
    drawRoundedRect(ctx, sleeveX, sleeveY, sleeveW, sleeveH, 24 * s);
    ctx.stroke();

    // Header catalog line
    ctx.fillStyle = primary;
    ctx.font = `700 ${24 * s}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`999 VAULT // ${eraTag}`, 88 * s, 82 * s);

    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.textAlign = 'right';
    ctx.fillText(`${tracks.length} TRACKS • ${formatTotalRuntime(tracks)} • ${yearLabel}`, 1112 * s, 82 * s);

    // Bottom title block
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${68 * s}px Inter, system-ui, sans-serif`;
    drawWrappedText(ctx, title.toUpperCase(), 88 * s, 888 * s, 800 * s, 76 * s, 2);

    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.font = `500 ${28 * s}px Inter, system-ui, sans-serif`;
    ctx.fillText(subtitle, 88 * s, 1054 * s);

    // Accent hairline
    ctx.fillStyle = primary;
    ctx.fillRect(88 * s, 1110 * s, 160 * s, 5 * s);
  } else if (mixtape.template === 'editorial-999') {
    ctx.fillStyle = '#0a0a0e';
    ctx.fillRect(0, 0, size, size);

    // Subtle geometric hairline frame
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2 * s;
    ctx.strokeRect(56 * s, 56 * s, size - 112 * s, size - 112 * s);

    // Top metadata band
    ctx.fillStyle = 'rgba(255,255,255,0.58)';
    ctx.font = `700 ${22 * s}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`ARCHIVE CAT. 999-${yearLabel}`, 92 * s, 86 * s);
    ctx.textAlign = 'right';
    ctx.fillStyle = primary;
    ctx.fillText(`${eraTag} EDITION`, 1108 * s, 86 * s);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(56 * s, 134 * s);
    ctx.lineTo(1144 * s, 134 * s);
    ctx.stroke();

    // Monumental display headline
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 ${86 * s}px Inter, system-ui, sans-serif`;
    drawWrappedText(ctx, title.toUpperCase(), 92 * s, 168 * s, 1016 * s, 92 * s, 2);

    // Centered art window
    const boxX = 92 * s;
    const boxY = 392 * s;
    const boxW = 1016 * s;
    const boxH = 580 * s;
    ctx.save();
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 16 * s);
    ctx.clip();
    if (leadImage) {
      drawCoverImageCropped(ctx, leadImage, boxX, boxY, boxW, boxH);
    } else {
      drawFallbackTile(ctx, boxX, boxY, boxW, boxH, primary, secondary, '999');
    }
    const overlay = ctx.createLinearGradient(0, boxY, 0, boxY + boxH);
    overlay.addColorStop(0, `${primary}18`);
    overlay.addColorStop(1, 'rgba(10,10,14,0.45)');
    ctx.fillStyle = overlay;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.restore();

    ctx.strokeStyle = `${primary}aa`;
    ctx.lineWidth = 3 * s;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 16 * s);
    ctx.stroke();

    // Footer row
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = `600 ${28 * s}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(subtitle, 92 * s, 1014 * s);

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = `600 ${22 * s}px "JetBrains Mono", monospace`;
    ctx.fillText(
      `${tracks.length} TRACKS  •  ${formatTotalRuntime(tracks)}  •  MASTERED FOR 999 VAULT`,
      92 * s,
      1064 * s
    );
  } else if (mixtape.template === 'collage-grid') {
    const pad = 64 * s;
    const gap = 18 * s;
    const gridW = size - pad * 2;
    const tileW = (gridW - gap) / 2;
    const tileH = 420 * s;

    for (let i = 0; i < 4; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = pad + col * (tileW + gap);
      const y = pad + row * (tileH + gap);
      const img = loadedImages[i] ?? loadedImages[0] ?? null;

      ctx.save();
      drawRoundedRect(ctx, x, y, tileW, tileH, 18 * s);
      ctx.clip();
      if (img) {
        drawCoverImageCropped(ctx, img, x, y, tileW, tileH);
      } else {
        drawFallbackTile(ctx, x, y, tileW, tileH, primary, secondary, `0${i + 1}`);
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2 * s;
      drawRoundedRect(ctx, x, y, tileW, tileH, 18 * s);
      ctx.stroke();
    }

    // Bottom dark info plinth
    const bandY = pad + tileH * 2 + gap + 34 * s;
    ctx.fillStyle = primary;
    ctx.fillRect(pad, bandY, 8 * s, 170 * s);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = primary;
    ctx.font = `700 ${22 * s}px "JetBrains Mono", monospace`;
    ctx.fillText(`${eraTag} • ${tracks.length} TRACKS • ${yearLabel}`, pad + 32 * s, bandY + 4 * s);

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${62 * s}px Inter, system-ui, sans-serif`;
    drawWrappedText(ctx, title.toUpperCase(), pad + 32 * s, bandY + 42 * s, 790 * s, 68 * s, 2);

    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.font = `500 ${26 * s}px Inter, system-ui, sans-serif`;
    ctx.fillText(subtitle, pad + 32 * s, bandY + 148 * s);
  } else if (mixtape.template === 'gradient-grain') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#09090d');
    grad.addColorStop(0.35, `${primary}99`);
    grad.addColorStop(0.75, `${secondary}88`);
    grad.addColorStop(1, '#09090d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const halo = ctx.createRadialGradient(
      size / 2,
      size * 0.44,
      60 * s,
      size / 2,
      size * 0.44,
      540 * s
    );
    halo.addColorStop(0, 'rgba(255,255,255,0.18)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, size, size);

    // Centered circular cover medallion
    const cx = size / 2;
    const cy = 470 * s;
    const rad = 280 * s;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.clip();
    if (leadImage) {
      drawCoverImageCropped(ctx, leadImage, cx - rad, cy - rad, rad * 2, rad * 2);
    } else {
      drawFallbackTile(ctx, cx - rad, cy - rad, rad * 2, rad * 2, primary, secondary, '999');
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 4 * s;
    ctx.beginPath();
    ctx.arc(cx, cy, rad + 12 * s, 0, Math.PI * 2);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.font = `700 ${24 * s}px "JetBrains Mono", monospace`;
    ctx.fillText(`999 VAULT // ${eraTag} // ${yearLabel}`, cx, 88 * s);

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${74 * s}px Inter, system-ui, sans-serif`;
    drawWrappedText(ctx, title.toUpperCase(), cx, 820 * s, 1020 * s, 82 * s, 2);

    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = `500 ${28 * s}px Inter, system-ui, sans-serif`;
    ctx.fillText(`${subtitle} • ${tracks.length} Tracks (${formatTotalRuntime(tracks)})`, cx, 1018 * s);
  } else {
    // cassette-jcard
    ctx.fillStyle = '#0c0c11';
    ctx.fillRect(0, 0, size, size);

    // Outer cassette J-Card border
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 3 * s;
    drawRoundedRect(ctx, 56 * s, 56 * s, size - 112 * s, size - 112 * s, 28 * s);
    ctx.stroke();

    // Top stripe banner
    const stripeGrad = ctx.createLinearGradient(56 * s, 56 * s, size - 56 * s, 56 * s);
    stripeGrad.addColorStop(0, primary);
    stripeGrad.addColorStop(1, secondary);
    ctx.fillStyle = stripeGrad;
    ctx.fillRect(58 * s, 58 * s, size - 116 * s, 32 * s);

    // Header label
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#f4f4f5';
    ctx.font = `800 ${26 * s}px "JetBrains Mono", monospace`;
    ctx.fillText(`C-90 HIGH BIAS // ${eraTag}`, 98 * s, 126 * s);
    ctx.textAlign = 'right';
    ctx.fillStyle = primary;
    ctx.fillText(`SIDE A / B  •  ${yearLabel}`, 1102 * s, 126 * s);

    // Cassette shell body
    const shellX = 110 * s;
    const shellY = 210 * s;
    const shellW = 980 * s;
    const shellH = 560 * s;
    ctx.fillStyle = '#15151e';
    drawRoundedRect(ctx, shellX, shellY, shellW, shellH, 32 * s);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 3 * s;
    ctx.stroke();

    // Label sticker inside shell
    const lblX = shellX + 54 * s;
    const lblY = shellY + 46 * s;
    const lblW = shellW - 108 * s;
    const lblH = 340 * s;
    ctx.save();
    drawRoundedRect(ctx, lblX, lblY, lblW, lblH, 18 * s);
    ctx.clip();
    if (leadImage) {
      drawCoverImageCropped(ctx, leadImage, lblX, lblY, lblW, lblH);
      ctx.fillStyle = 'rgba(9,9,13,0.62)';
      ctx.fillRect(lblX, lblY, lblW, lblH);
    } else {
      ctx.fillStyle = '#1e1e2c';
      ctx.fillRect(lblX, lblY, lblW, lblH);
    }
    ctx.restore();

    // Tape window & twin reels
    const winX = shellX + 210 * s;
    const winY = shellY + 140 * s;
    const winW = 560 * s;
    const winH = 165 * s;
    ctx.fillStyle = '#09090d';
    drawRoundedRect(ctx, winX, winY, winW, winH, 82 * s);
    ctx.fill();
    ctx.strokeStyle = primary;
    ctx.lineWidth = 3 * s;
    ctx.stroke();

    for (const rx of [winX + 125 * s, winX + winW - 125 * s]) {
      const ry = winY + winH / 2;
      ctx.beginPath();
      ctx.arc(rx, ry, 54 * s, 0, Math.PI * 2);
      ctx.fillStyle = '#f4f4f5';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(rx, ry, 26 * s, 0, Math.PI * 2);
      ctx.fillStyle = '#09090d';
      ctx.fill();
      // Spokes
      ctx.strokeStyle = primary;
      ctx.lineWidth = 5 * s;
      for (let a = 0; a < 6; a++) {
        const ang = (a * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(rx + Math.cos(ang) * 26 * s, ry + Math.sin(ang) * 26 * s);
        ctx.lineTo(rx + Math.cos(ang) * 44 * s, ry + Math.sin(ang) * 44 * s);
        ctx.stroke();
      }
    }

    // Center tape meter
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = `700 ${20 * s}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('999', winX + winW / 2, winY + winH / 2);

    // Bottom screw trapezoid
    ctx.fillStyle = '#0d0d13';
    ctx.beginPath();
    ctx.moveTo(shellX + 190 * s, shellY + shellH);
    ctx.lineTo(shellX + 245 * s, shellY + shellH - 96 * s);
    ctx.lineTo(shellX + shellW - 245 * s, shellY + shellH - 96 * s);
    ctx.lineTo(shellX + shellW - 190 * s, shellY + shellH);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.stroke();

    // Title section underneath shell
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${66 * s}px Inter, system-ui, sans-serif`;
    drawWrappedText(ctx, title.toUpperCase(), 110 * s, 834 * s, 760 * s, 74 * s, 2);

    ctx.fillStyle = 'rgba(255,255,255,0.64)';
    ctx.font = `500 ${28 * s}px Inter, system-ui, sans-serif`;
    ctx.fillText(`${subtitle}  •  ${tracks.length} Tracks (${formatTotalRuntime(tracks)})`, 110 * s, 1002 * s);
  }

  // Optional Parental Advisory badge (bottom-right)
  if (mixtape.parentalAdvisory) {
    drawAdvisoryBadge(ctx, size - 252 * s, size - 182 * s, s);
  }

  // Subtle film grain finish
  drawGrainOverlay(ctx, size, size, mixtape.template === 'gradient-grain' ? 0.065 : 0.032);

  return canvas.toDataURL('image/png');
}

/**
 * Renders a 1200x1600 Side A / Side B Tracklist Poster PNG.
 */
export async function renderMixtapeTracklistPosterDataUrl(
  mixtape: CustomMixtape,
  tracks: AudioTrack[]
): Promise<string> {
  const width = 1200;
  const height = 1600;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const primary = mixtape.accentColor || '#8b5cf6';
  const secondary = mixtape.secondaryColor || '#ec4899';
  const title = (mixtape.title || 'UNTITLED 999 TAPE').trim();
  const subtitle = (mixtape.subtitle || 'CURATED ARCHIVE EDITION').trim();
  const eraTag = (mixtape.eraTag || '999 VAULT').trim().toUpperCase();
  const yearLabel = (mixtape.yearLabel || '2026').trim();

  // Background
  ctx.fillStyle = '#09090d';
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(260, 220, 40, 260, 220, 760);
  glow.addColorStop(0, `${primary}2e`);
  glow.addColorStop(0.6, `${secondary}10`);
  glow.addColorStop(1, 'rgba(9,9,13,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer poster frame
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, width - 96, height - 96);

  // Embedded mini cover generated from the cover renderer
  const miniCoverDataUrl = await renderMixtapeCoverDataUrl(mixtape, tracks, 400);
  const miniImg = await loadImageSafe(miniCoverDataUrl);
  if (miniImg) {
    ctx.save();
    drawRoundedRect(ctx, 88, 92, 260, 260, 18);
    ctx.clip();
    ctx.drawImage(miniImg, 88, 92, 260, 260);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 88, 92, 260, 260, 18);
    ctx.stroke();
  }

  // Header metadata right of cover
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = primary;
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(`999 TAPE DECK // ${eraTag} // ${yearLabel}`, 386, 102);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 58px Inter, system-ui, sans-serif';
  drawWrappedText(ctx, title.toUpperCase(), 386, 146, 720, 64, 2);

  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.font = '500 24px Inter, system-ui, sans-serif';
  ctx.fillText(subtitle, 386, 286);

  ctx.fillStyle = 'rgba(255,255,255,0.48)';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText(`${tracks.length} TRACKS  •  TOTAL RUNTIME ${formatTotalRuntime(tracks)}`, 386, 326);

  // Divider
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.moveTo(88, 392);
  ctx.lineTo(1112, 392);
  ctx.stroke();

  const splitIdx =
    mixtape.sideBSplitIndex !== null &&
    mixtape.sideBSplitIndex > 0 &&
    mixtape.sideBSplitIndex < tracks.length
      ? mixtape.sideBSplitIndex
      : null;

  const sideA = splitIdx !== null ? tracks.slice(0, splitIdx) : tracks;
  const sideB = splitIdx !== null ? tracks.slice(splitIdx) : [];

  const renderTrackColumn = (
    list: AudioTrack[],
    startNum: number,
    heading: string,
    x: number,
    y: number,
    colW: number,
    maxRows: number
  ) => {
    ctx.fillStyle = primary;
    ctx.font = '800 20px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(heading, x, y);

    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.textAlign = 'right';
    ctx.fillText(`${list.length} TRACKS • ${formatTotalRuntime(list)}`, x + colW, y);

    ctx.strokeStyle = `${primary}66`;
    ctx.beginPath();
    ctx.moveTo(x, y + 32);
    ctx.lineTo(x + colW, y + 32);
    ctx.stroke();

    let rowY = y + 54;
    const rowStep = 50;
    const visible = list.slice(0, maxRows);
    visible.forEach((track, i) => {
      const idxLabel = String(startNum + i).padStart(2, '0');
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.font = '700 20px "JetBrains Mono", monospace';
      ctx.fillText(idxLabel, x, rowY);

      let trackLabel = track.title || 'Untitled Track';
      ctx.font = '600 22px Inter, system-ui, sans-serif';
      const maxTitleW = colW - 140;
      while (ctx.measureText(trackLabel).width > maxTitleW && trackLabel.length > 4) {
        trackLabel = `${trackLabel.slice(0, -2)}…`;
      }
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(trackLabel, x + 44, rowY - 1);

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255,255,255,0.48)';
      ctx.font = '600 19px "JetBrains Mono", monospace';
      ctx.fillText(formatDurationMMSS(track.duration), x + colW, rowY);

      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.moveTo(x, rowY + 34);
      ctx.lineTo(x + colW, rowY + 34);
      ctx.stroke();

      rowY += rowStep;
    });

    if (list.length > maxRows) {
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText(`+ ${list.length - maxRows} MORE TRACKS ON ARCHIVE TAPE`, x, rowY + 4);
    }
  };

  if (sideB.length > 0) {
    renderTrackColumn(sideA, 1, 'SIDE A', 88, 430, 488, 19);
    renderTrackColumn(sideB, sideA.length + 1, 'SIDE B', 624, 430, 488, 19);
  } else if (tracks.length > 18) {
    const mid = Math.ceil(tracks.length / 2);
    renderTrackColumn(tracks.slice(0, mid), 1, 'TRACKLIST // PART I', 88, 430, 488, 19);
    renderTrackColumn(tracks.slice(mid), mid + 1, 'TRACKLIST // PART II', 624, 430, 488, 19);
  } else {
    renderTrackColumn(tracks, 1, 'FULL TRACKLIST', 88, 430, 1024, 19);
  }

  // Footer bar
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.moveTo(88, 1468);
  ctx.lineTo(1112, 1468);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '700 19px "JetBrains Mono", monospace';
  ctx.fillText('999 VAULT ARCHIVE PRESSING', 88, 1496);

  ctx.textAlign = 'right';
  ctx.fillStyle = primary;
  ctx.fillText(`CAT #999-${mixtape.id.slice(-6).toUpperCase()}`, 1112, 1496);

  drawGrainOverlay(ctx, width, height, 0.025);
  return canvas.toDataURL('image/png');
}

export function downloadDataUrlPng(dataUrl: string, fileName: string): void {
  if (!dataUrl) return;
  const safeName = fileName.replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '') || '999-mixtape';
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = safeName.toLowerCase().endsWith('.png') ? safeName : `${safeName}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Pure helper for drag-and-drop or button reordering of mixtape tracks while
 * keeping the Side B split divider aligned with the same boundary track.
 */
export function reorderMixtapeTracks(
  trackIds: string[],
  sideBSplitIndex: number | null,
  fromIdx: number,
  toIdx: number
): { trackIds: string[]; sideBSplitIndex: number | null } {
  const len = trackIds.length;
  if (
    len === 0 ||
    fromIdx === toIdx ||
    fromIdx < 0 ||
    fromIdx >= len ||
    toIdx < 0 ||
    toIdx >= len
  ) {
    return { trackIds: [...trackIds], sideBSplitIndex };
  }

  const next = [...trackIds];
  const [moved] = next.splice(fromIdx, 1);
  if (moved === undefined) {
    return { trackIds: [...trackIds], sideBSplitIndex };
  }
  next.splice(toIdx, 0, moved);

  let nextSplit = sideBSplitIndex;
  if (nextSplit !== null) {
    if (nextSplit <= 0 || nextSplit >= len) {
      nextSplit = null;
    } else if (fromIdx < nextSplit && toIdx >= nextSplit) {
      nextSplit -= 1;
    } else if (fromIdx >= nextSplit && toIdx < nextSplit) {
      nextSplit += 1;
    }
    if (nextSplit !== null && (nextSplit <= 0 || nextSplit >= next.length)) {
      nextSplit = null;
    }
  }

  return { trackIds: next, sideBSplitIndex: nextSplit };
}

