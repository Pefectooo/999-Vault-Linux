import { LRUCache } from './lruCache';
import { registerCache } from './memoryManager';
import { extractAdaptivePaletteFromPixels, FALLBACK_ADAPTIVE_PALETTE } from './paletteQuantizer';
import type { AdaptivePalette } from '../types';

export const DEFAULT_ADAPTIVE_PALETTE: AdaptivePalette = FALLBACK_ADAPTIVE_PALETTE;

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

    const palette = extractAdaptivePaletteFromPixels(data, size, size, false);
    paletteCache.set(src, palette);
    return palette;
  } catch {
    return DEFAULT_ADAPTIVE_PALETTE;
  }
}
