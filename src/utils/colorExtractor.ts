import { LRUCache } from './lruCache';
import { registerCache } from './memoryManager';
import type { AdaptivePalette } from '../types';

export const DEFAULT_ADAPTIVE_PALETTE: AdaptivePalette = {
  dominant: '#d97706',
  vibrant: '#f59e0b',
  muted: '#7c5330',
  darkSurface: '#121014',
  glow: 'rgba(245, 158, 11, 0.34)',
  accentText: '#0b0b0e',
};

const paletteCache = new LRUCache<string, AdaptivePalette>({
  maxEntries: 100,
  ttlMs: 30 * 60 * 1000,
});

registerCache({
  name: 'color-palettes',
  size: () => paletteCache.size,
  bytes: () => paletteCache.size * 256,
  prune: (aggressive) => paletteCache.pruneExpired() + (aggressive ? paletteCache.trimToRatio(0.4) : 0),
});

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let u = t;
    if (u < 0) u += 1;
    if (u > 1) u -= 1;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [Math.round(hue2rgb(h + 1 / 3) * 255), Math.round(hue2rgb(h) * 255), Math.round(hue2rgb(h - 1 / 3) * 255)];
}

function getLuminance(r: number, g: number, b: number): number {
  const f = (c: number) => {
    const n = c / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export async function extractPaletteFromImage(src: string): Promise<AdaptivePalette> {
  if (!src) return DEFAULT_ADAPTIVE_PALETTE;
  const cached = paletteCache.get(src);
  if (cached) return cached;

  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = src;
    });

    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return DEFAULT_ADAPTIVE_PALETTE;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    // Release canvas backing memory immediately
    canvas.width = 0;
    canvas.height = 0;

    const buckets = new Map<string, { r: number; g: number; b: number; count: number; satSum: number }>();

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] ?? 255;
      if (a < 180) continue;
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const [, sat, lum] = rgbToHsl(r, g, b);
      if (lum < 0.06 || lum > 0.94) continue;

      const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
      const existing = buckets.get(key);
      if (existing) {
        existing.r += r;
        existing.g += g;
        existing.b += b;
        existing.count += 1;
        existing.satSum += sat;
      } else {
        buckets.set(key, { r, g, b, count: 1, satSum: sat });
      }
    }

    if (buckets.size === 0) {
      paletteCache.set(src, DEFAULT_ADAPTIVE_PALETTE);
      return DEFAULT_ADAPTIVE_PALETTE;
    }

    const entries = Array.from(buckets.values()).map((b) => {
      const avgR = b.r / b.count;
      const avgG = b.g / b.count;
      const avgB = b.b / b.count;
      const avgSat = b.satSum / b.count;
      const [h, s, l] = rgbToHsl(avgR, avgG, avgB);
      return { avgR, avgG, avgB, count: b.count, avgSat, h, s, l };
    });

    entries.sort((a, b) => b.count - a.count);
    const dom = entries[0]!;

    // Prefer vibrant mid-tone swatch for active accent
    const vibSorted = [...entries].sort((a, b) => {
      const scoreA = (a.avgSat * 2.2 + 0.1) * Math.log1p(a.count) * (1 - Math.abs(a.l - 0.54));
      const scoreB = (b.avgSat * 2.2 + 0.1) * Math.log1p(b.count) * (1 - Math.abs(b.l - 0.54));
      return scoreB - scoreA;
    });
    const vibRaw = vibSorted[0] ?? dom;
    const vibSat = Math.max(0.42, Math.min(0.92, vibRaw.s * 1.15));
    const vibLum = Math.max(0.48, Math.min(0.68, vibRaw.l));
    const [vr, vg, vb] = hslToRgb(vibRaw.h, vibSat, vibLum);

    const [mr, mg, mb] = hslToRgb(dom.h, Math.min(0.42, dom.s), 0.34);
    const [sr, sg, sb] = hslToRgb(dom.h, Math.min(0.35, dom.s * 0.7), 0.08);

    const accentText = getLuminance(vr, vg, vb) > 0.45 ? '#0b0c10' : '#f7f8fc';

    const palette: AdaptivePalette = {
      dominant: rgbToHex(dom.avgR, dom.avgG, dom.avgB),
      vibrant: rgbToHex(vr, vg, vb),
      muted: rgbToHex(mr, mg, mb),
      darkSurface: rgbToHex(sr, sg, sb),
      glow: `rgba(${vr}, ${vg}, ${vb}, 0.36)`,
      accentText,
    };

    paletteCache.set(src, palette);
    return palette;
  } catch {
    return DEFAULT_ADAPTIVE_PALETTE;
  }
}
