import {
  computeClipLayoutGeometry,
  getClipVideoDimensions,
  rectContains,
  rectsOverlap,
  type ClipLayoutGeometry,
  type ClipVideoDimensions,
  type LayoutRect,
} from './karaokeVideoLayout.js';
import { resolveBaseClipAnimationMode } from '../constants/karaokeEffectsRegistry.js';
import type {
  AdaptivePalette,
  ClipVideoAnimationMode,
  ClipVideoLineCount,
  ClipVideoStylePreset,
  KaraokeConfig,
} from '../types';

export {
  computeClipLayoutGeometry,
  getClipVideoDimensions,
  rectContains,
  rectsOverlap,
  type ClipLayoutGeometry,
  type ClipVideoDimensions,
  type LayoutRect,
};

export const VALID_CLIP_ANIMATION_MODES: readonly ClipVideoAnimationMode[] = [
  'verse',
  'word',
  'pop',
  'letter',
  'fill',
  'spotlight',
  'bounce',
] as const;

export function isValidClipAnimationMode(value: unknown): value is ClipVideoAnimationMode {
  return (
    typeof value === 'string' &&
    (VALID_CLIP_ANIMATION_MODES as readonly string[]).includes(value)
  );
}

export function formatClipAnimationModeLabel(mode: ClipVideoAnimationMode): string {
  switch (mode) {
    case 'verse':
      return 'Verse';
    case 'word':
      return 'Word';
    case 'pop':
      return 'Pop';
    case 'letter':
      return 'Letter';
    case 'fill':
      return 'Fill';
    case 'spotlight':
      return 'Spotlight';
    case 'bounce':
      return 'Bounce';
    default:
      return mode;
  }
}

export interface InstalledFontEntry {
  family: string;
  filePath?: string;
}

export interface ResolvedKaraokeFont {
  requestedFamily: string;
  resolvedFamily: string;
  fontFilePath: string | null;
  isExactMatch: boolean;
  isCondensedFallback: boolean;
}

export interface ResolvedKaraokeVideoStyle {
  preset: ClipVideoStylePreset;
  presetLabel: string;
  isAdaptive: boolean;
  /** Inherited Fullscreen Karaoke animation mode (or explicit per-export override). */
  animationMode: ClipVideoAnimationMode;
  animationModeLabel: string;
  /** Single unified accent color driving active highlight/glow, LIVE SPECTRUM bars, thin progress bar & subtle badge accent. */
  accentHex: string;
  activeColorHex: string;
  glowColorHex: string;
  glowIntensity: number;
  /** Cohesive tinted neutral for unsung words on the active line (never muddy brown, never stark #FFFFFF). */
  pendingColorHex: string;
  /** Clean neutral muted color for adjacent/outer context lines. */
  inactiveColorHex: string;
  outlineColorHex: string;
  shadowColorHex: string;
  fontFamily: string;
  requestedFontFamily: string;
  fontFilePath: string | null;
  isExactFontMatch: boolean;
  fontWeight: number;
  bold: boolean;
  textTransform: 'none' | 'uppercase' | 'lowercase';
  alignment: 'left' | 'center' | 'right';
  letterSpacingEm: number;
  lineHeight: number;
  outlinePx: number;
  shadowPx: number;
  lineCount: ClipVideoLineCount;
}

export interface ResolveKaraokeVideoStyleOptions {
  preset: ClipVideoStylePreset;
  activeKaraoke?: Partial<KaraokeConfig> | null;
  adaptivePalette?: Partial<AdaptivePalette> | null;
  coverAccentHex?: string | null;
  liveCssAccentHex?: string | null;
  themeAccentHex?: string | null;
  installedFonts?: Array<string | InstalledFontEntry>;
  installedFontFiles?: Record<string, string> | null;
  lineCount?: ClipVideoLineCount;
  animationModeOverride?: ClipVideoAnimationMode | 'match' | null;
}

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hex2(n: number): string {
  return clampByte(n).toString(16).toUpperCase().padStart(2, '0');
}

export function isValidHexColor(hex: string | undefined | null): boolean {
  if (!hex || typeof hex !== 'string') return false;
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

/**
 * Detects the static amber fallback palette from `colorExtractor.ts` (`DEFAULT_ADAPTIVE_PALETTE`)
 * so failed/CORS-blocked extractions do not silently override a real live Fullscreen accent.
 */
export function isDefaultFallbackAdaptivePalette(
  palette: Partial<AdaptivePalette> | null | undefined
): boolean {
  if (!palette) return true;
  const dom = (palette.dominant ?? '').trim().toLowerCase();
  const vib = (palette.vibrant ?? '').trim().toLowerCase();
  const mut = (palette.muted ?? '').trim().toLowerCase();
  return dom === '#d97706' && vib === '#f59e0b' && (mut === '#7c5330' || mut === '');
}

export function parseCssColorRgba(
  input: string | undefined | null
): { r: number; g: number; b: number; a: number } | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      const a = hex.length === 4 ? parseInt(hex[3]! + hex[3]!, 16) / 255 : 1;
      if ([r, g, b].every(Number.isFinite)) return { r, g, b, a };
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b].every(Number.isFinite)) return { r, g, b, a };
    }
    return null;
  }

  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(trimmed);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    const a = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1;
    if ([r, g, b, a].every(Number.isFinite)) {
      return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a: Math.max(0, Math.min(1, a)) };
    }
  }
  return null;
}

export function sanitizeHexColor(input: string | undefined | null, fallback = '#A855F7'): string {
  const parsed = parseCssColorRgba(input);
  if (!parsed) {
    const fb = parseCssColorRgba(fallback) ?? { r: 168, g: 85, b: 247, a: 1 };
    return `#${hex2(fb.r)}${hex2(fb.g)}${hex2(fb.b)}`;
  }
  return `#${hex2(parsed.r)}${hex2(parsed.g)}${hex2(parsed.b)}`;
}

/**
 * Converts a CSS color (#RGB, #RRGGBB, #RRGGBBAA, rgb(), rgba()) to ASS `&HAABBGGRR`.
 * ASS alpha is inverted (`00` = opaque, `FF` = transparent) and channel order is BGR.
 * Example: `#84CC16` (alpha 1) -> `&H0016CC84`.
 */
export function cssColorToAssColor(
  cssColor: string | undefined | null,
  alphaOverride?: number,
  fallbackHex = '#D8D4F2'
): string {
  const parsed =
    parseCssColorRgba(cssColor) ?? parseCssColorRgba(fallbackHex) ?? { r: 216, g: 212, b: 242, a: 1 };
  const alpha =
    typeof alphaOverride === 'number' && Number.isFinite(alphaOverride)
      ? Math.max(0, Math.min(1, alphaOverride))
      : parsed.a;
  const assAlpha = Math.round((1 - alpha) * 255);
  return `&H${hex2(assAlpha)}${hex2(parsed.b)}${hex2(parsed.g)}${hex2(parsed.r)}`;
}

/**
 * Converts a CSS color into ASS inline color tag form `&HBBGGRR&` (used for `\1c`, `\3c`).
 * Example: `#84CC16` -> `&H16CC84&`.
 */
export function cssColorToAssBgrTag(cssColor: string | undefined | null, fallbackHex = '#D8D4F2'): string {
  const parsed =
    parseCssColorRgba(cssColor) ?? parseCssColorRgba(fallbackHex) ?? { r: 216, g: 212, b: 242, a: 1 };
  return `&H${hex2(parsed.b)}${hex2(parsed.g)}${hex2(parsed.r)}&`;
}

export function blendHexColors(hexA: string, hexB: string, weightB: number): string {
  const a = parseCssColorRgba(hexA) ?? { r: 203, g: 213, b: 225, a: 1 };
  const b = parseCssColorRgba(hexB) ?? { r: 168, g: 85, b: 247, a: 1 };
  const w = Math.max(0, Math.min(1, Number.isFinite(weightB) ? weightB : 0.5));
  const r = Math.round(a.r * (1 - w) + b.r * w);
  const g = Math.round(a.g * (1 - w) + b.g * w);
  const bl = Math.round(a.b * (1 - w) + b.b * w);
  return `#${hex2(r)}${hex2(g)}${hex2(bl)}`;
}

/**
 * Ensures an active accent color has high legibility on a dark blurred backdrop without
 * altering already vibrant colors (e.g., `#84CC16`, `#22C55E`, `#C084FC`, `#38BDF8`).
 */
export function ensureReadableAccentHex(hex: string): string {
  const parsed = parseCssColorRgba(hex);
  if (!parsed) return '#A855F7';
  const luma = 0.2126 * parsed.r + 0.7152 * parsed.g + 0.0722 * parsed.b;
  if (luma >= 96) {
    return `#${hex2(parsed.r)}${hex2(parsed.g)}${hex2(parsed.b)}`;
  }
  const boost = Math.min(0.45, (104 - luma) / 160);
  return blendHexColors(`#${hex2(parsed.r)}${hex2(parsed.g)}${hex2(parsed.b)}`, '#F8FAFC', boost);
}

/**
 * Mirrors Fullscreen Karaoke's `color-mix(in srgb, inactiveColor 72%, activeColor 28%)`
 * so unsung characters on the active line look crisp and cohesive (never muddy brown,
 * never stark `#FFFFFF` flash).
 */
export function buildPendingColorHex(inactiveHex: string | undefined, activeHex: string): string {
  const parsedInactive = parseCssColorRgba(inactiveHex);
  const isNearWhite = Boolean(
    parsedInactive && parsedInactive.r >= 242 && parsedInactive.g >= 242 && parsedInactive.b >= 242
  );
  const isTooDark = Boolean(
    parsedInactive && parsedInactive.r + parsedInactive.g + parsedInactive.b < 310
  );

  const cleanBase =
    !parsedInactive || isNearWhite || isTooDark
      ? '#BAC4D4'
      : `#${hex2(Math.min(220, parsedInactive.r))}${hex2(Math.min(224, parsedInactive.g))}${hex2(Math.min(232, parsedInactive.b))}`;

  return blendHexColors(cleanBase, activeHex, 0.28);
}

export function buildPendingAssColor(inactiveHex: string | undefined, activeHex: string): string {
  const pendingHex = buildPendingColorHex(inactiveHex, activeHex);
  return cssColorToAssColor(pendingHex, 0.86, '#C4CDD9');
}

export function buildInactiveAssColor(inactiveHex: string | undefined, alpha = 0.48): string {
  const parsed = parseCssColorRgba(inactiveHex);
  const isTooDark = Boolean(parsed && parsed.r + parsed.g + parsed.b < 360);
  const baseHex = !parsed || isTooDark ? '#CBD5E1' : sanitizeHexColor(inactiveHex, '#CBD5E1');
  return cssColorToAssColor(baseHex, alpha, '#CBD5E1');
}

export function buildGlowAssColor(glowHex: string, glowIntensity = 0.72): string {
  const clamped = Math.max(0.15, Math.min(1, Number.isFinite(glowIntensity) ? glowIntensity : 0.72));
  const alpha = 0.24 + clamped * 0.28; // 0.28..0.52 soft luminous neon halo
  return cssColorToAssColor(glowHex, alpha, '#A855F7');
}

const CONDENSED_DISPLAY_PATTERN = /\b(anton|oswald|bebas|impact|condensed|narrow|league gothic|teko|barlow condensed)\b/i;
const MONO_FONT_PATTERN = /\b(jetbrains mono|fira code|mono|consolas|courier)\b/i;
const SERIF_FONT_PATTERN = /\b(playfair|newsreader|georgia|serif|garamond|merriweather)\b/i;

const CONDENSED_FALLBACK_ORDER = [
  'Anton',
  'Impact',
  'Oswald',
  'Bebas Neue',
  'Liberation Sans Narrow',
  'DejaVu Sans Condensed',
  'Roboto Condensed',
  'Barlow Condensed',
  'Noto Sans Display',
  'Noto Sans',
  'DejaVu Sans',
  'Liberation Sans',
];

const MONO_FALLBACK_ORDER = [
  'JetBrains Mono',
  'DejaVu Sans Mono',
  'Liberation Mono',
  'Noto Sans Mono',
  'Ubuntu Mono',
];

const SERIF_FALLBACK_ORDER = [
  'Playfair Display',
  'Newsreader',
  'Liberation Serif',
  'DejaVu Serif',
  'Noto Serif',
];

const SANS_FALLBACK_ORDER = [
  'Inter',
  'Outfit',
  'Plus Jakarta Sans',
  'Space Grotesk',
  'Noto Sans',
  'DejaVu Sans',
  'Liberation Sans',
  'Ubuntu',
  'Cantarell',
  'Roboto',
  'FreeSans',
];

function extractFontCandidates(fontStack: string | undefined | null): string[] {
  if (!fontStack || typeof fontStack !== 'string') return [];
  return fontStack
    .split(',')
    .map((part) => part.replace(/^['"]+|['"]+$/g, '').trim())
    .filter((part) => part.length > 0 && !/^(sans-serif|serif|monospace|system-ui|-apple-system)$/i.test(part));
}

export function resolveKaraokeVideoFont(
  preferredStack: string | undefined | null,
  installedFonts?: Array<string | InstalledFontEntry>,
  installedFontFiles?: Record<string, string> | null
): ResolvedKaraokeFont {
  const candidates = extractFontCandidates(preferredStack);
  const requestedFamily = candidates[0] ?? 'Inter';

  const byLower = new Map<string, { family: string; filePath: string | null }>();
  for (const item of installedFonts ?? []) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!byLower.has(key)) {
        const mappedPath = installedFontFiles?.[clean] ?? installedFontFiles?.[key] ?? null;
        byLower.set(key, { family: clean, filePath: mappedPath });
      }
    } else if (item && typeof item.family === 'string' && item.family.trim()) {
      const clean = item.family.trim();
      const key = clean.toLowerCase();
      const mappedPath = item.filePath ?? installedFontFiles?.[clean] ?? installedFontFiles?.[key] ?? null;
      if (!byLower.has(key) || (mappedPath && !byLower.get(key)?.filePath)) {
        byLower.set(key, { family: clean, filePath: mappedPath });
      }
    }
  }

  if (installedFontFiles) {
    for (const [fam, fp] of Object.entries(installedFontFiles)) {
      const clean = fam.trim();
      if (!clean || !fp) continue;
      const key = clean.toLowerCase();
      if (!byLower.has(key)) {
        byLower.set(key, { family: clean, filePath: fp });
      }
    }
  }

  // 1. Exact match on any preferred family in the CSS font-family stack
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]!;
    const hit = byLower.get(cand.toLowerCase());
    if (hit) {
      return {
        requestedFamily,
        resolvedFamily: hit.family,
        fontFilePath: hit.filePath,
        isExactMatch: i === 0,
        isCondensedFallback: false,
      };
    }
  }

  // 2. Style-aware fallback preserving condensed display / mono / serif character
  const wantsCondensed = CONDENSED_DISPLAY_PATTERN.test(preferredStack ?? '');
  const wantsMono = !wantsCondensed && MONO_FONT_PATTERN.test(preferredStack ?? '');
  const wantsSerif = !wantsCondensed && !wantsMono && SERIF_FONT_PATTERN.test(preferredStack ?? '');

  const fallbackOrder = wantsCondensed
    ? CONDENSED_FALLBACK_ORDER
    : wantsMono
      ? MONO_FALLBACK_ORDER
      : wantsSerif
        ? SERIF_FALLBACK_ORDER
        : SANS_FALLBACK_ORDER;

  for (const fb of fallbackOrder) {
    const hit = byLower.get(fb.toLowerCase());
    if (hit) {
      return {
        requestedFamily,
        resolvedFamily: hit.family,
        fontFilePath: hit.filePath,
        isExactMatch: false,
        isCondensedFallback: wantsCondensed && CONDENSED_DISPLAY_PATTERN.test(hit.family),
      };
    }
  }

  if (byLower.size === 0 && requestedFamily) {
    return {
      requestedFamily,
      resolvedFamily: requestedFamily,
      fontFilePath: null,
      isExactMatch: true,
      isCondensedFallback: false,
    };
  }

  const firstInstalled = byLower.values().next().value as { family: string; filePath: string | null } | undefined;
  return {
    requestedFamily,
    resolvedFamily: firstInstalled?.family ?? 'DejaVu Sans',
    fontFilePath: firstInstalled?.filePath ?? null,
    isExactMatch: false,
    isCondensedFallback: false,
  };
}

function resolveAnimationMode(
  override: ClipVideoAnimationMode | 'match' | null | undefined,
  activeKaraoke: Partial<KaraokeConfig> | null | undefined,
  fallback: ClipVideoAnimationMode
): ClipVideoAnimationMode {
  if (override && override !== 'match' && isValidClipAnimationMode(override)) {
    return override;
  }
  if (activeKaraoke?.visualMode) {
    return resolveBaseClipAnimationMode(activeKaraoke.visualMode);
  }
  return fallback;
}

/**
 * Single Source of Truth style resolver shared across ClipMakerModal, clipAssCompiler,
 * and electron/clipVideoExporter.
 *
 * CRITICAL: Zero hardcoded orange/amber fallback in `'active'` mode!
 * When Fullscreen Karaoke has `adaptiveColor` enabled, the active lyric color, glow halo,
 * cover aura, LIVE SPECTRUM bars, badges, and progress bar all inherit the track's live
 * extracted cover-art accent (`coverAccentHex` / `adaptivePalette.vibrant` / `liveCssAccentHex`).
 */
export function resolveKaraokeVideoStyle(options: ResolveKaraokeVideoStyleOptions): ResolvedKaraokeVideoStyle {
  const {
    preset,
    activeKaraoke,
    adaptivePalette,
    coverAccentHex,
    liveCssAccentHex,
    themeAccentHex,
    installedFonts,
    installedFontFiles,
    lineCount = 3,
    animationModeOverride,
  } = options;

  const safeLineCount: ClipVideoLineCount = lineCount === 5 ? 5 : 3;

  if (preset === 'clean-minimal') {
    const font = resolveKaraokeVideoFont("'Inter', 'Noto Sans', sans-serif", installedFonts, installedFontFiles);
    const activeColorHex = '#F1F5F9';
    const accentHex = '#38BDF8';
    const animationMode = resolveAnimationMode(animationModeOverride, activeKaraoke, 'verse');
    return {
      preset,
      presetLabel: 'Clean Minimal',
      isAdaptive: false,
      animationMode,
      animationModeLabel: formatClipAnimationModeLabel(animationMode),
      accentHex,
      activeColorHex,
      glowColorHex: '#38BDF8',
      glowIntensity: 0.34,
      pendingColorHex: buildPendingColorHex('#94A3B8', activeColorHex),
      inactiveColorHex: '#94A3B8',
      outlineColorHex: '#090B12',
      shadowColorHex: '#000000',
      fontFamily: font.resolvedFamily,
      requestedFontFamily: font.requestedFamily,
      fontFilePath: font.fontFilePath,
      isExactFontMatch: font.isExactMatch,
      fontWeight: 700,
      bold: true,
      textTransform: 'none',
      alignment: 'center',
      letterSpacingEm: 0.005,
      lineHeight: 1.24,
      outlinePx: 2.2,
      shadowPx: 2.0,
      lineCount: safeLineCount,
    };
  }

  if (preset === 'warm-ember') {
    const font = resolveKaraokeVideoFont("'Anton', 'Outfit', sans-serif", installedFonts, installedFontFiles);
    const activeColorHex = '#F6C177';
    const accentHex = '#F59E0B';
    const animationMode = resolveAnimationMode(animationModeOverride, activeKaraoke, 'pop');
    return {
      preset,
      presetLabel: 'Warm Ember',
      isAdaptive: false,
      animationMode,
      animationModeLabel: formatClipAnimationModeLabel(animationMode),
      accentHex,
      activeColorHex,
      glowColorHex: '#F59E0B',
      glowIntensity: 0.72,
      pendingColorHex: buildPendingColorHex('#C6B3A0', activeColorHex),
      inactiveColorHex: '#B8A89A',
      outlineColorHex: '#160E09',
      shadowColorHex: '#000000',
      fontFamily: font.resolvedFamily,
      requestedFontFamily: font.requestedFamily,
      fontFilePath: font.fontFilePath,
      isExactFontMatch: font.isExactMatch,
      fontWeight: 800,
      bold: true,
      textTransform: 'uppercase',
      alignment: 'center',
      letterSpacingEm: 0.025,
      lineHeight: 1.18,
      outlinePx: 2.6,
      shadowPx: 2.4,
      lineCount: safeLineCount,
    };
  }

  if (preset === '999-chrome') {
    const font = resolveKaraokeVideoFont("'Plus Jakarta Sans', 'Inter', sans-serif", installedFonts, installedFontFiles);
    const activeColorHex = '#C084FC';
    const accentHex = '#A855F7';
    const animationMode = resolveAnimationMode(animationModeOverride, activeKaraoke, 'word');
    return {
      preset,
      presetLabel: '999 Chrome',
      isAdaptive: false,
      animationMode,
      animationModeLabel: formatClipAnimationModeLabel(animationMode),
      accentHex,
      activeColorHex,
      glowColorHex: '#A855F7',
      glowIntensity: 0.68,
      pendingColorHex: buildPendingColorHex('#A9A0C6', activeColorHex),
      inactiveColorHex: '#A8A2C4',
      outlineColorHex: '#0D0818',
      shadowColorHex: '#000000',
      fontFamily: font.resolvedFamily,
      requestedFontFamily: font.requestedFamily,
      fontFilePath: font.fontFilePath,
      isExactFontMatch: font.isExactMatch,
      fontWeight: 800,
      bold: true,
      textTransform: 'none',
      alignment: 'center',
      letterSpacingEm: 0.01,
      lineHeight: 1.22,
      outlinePx: 2.6,
      shadowPx: 2.4,
      lineCount: safeLineCount,
    };
  }

  // 'active' — exact inheritance of live Fullscreen Karaoke configuration
  const isAdaptive = activeKaraoke?.adaptiveColor !== false;
  const paletteIsFallbackAmber = isDefaultFallbackAdaptivePalette(adaptivePalette);

  const safeLiveCssAccent =
    liveCssAccentHex && parseCssColorRgba(liveCssAccentHex) ? sanitizeHexColor(liveCssAccentHex) : null;

  const paletteAccent =
    !paletteIsFallbackAmber && adaptivePalette?.vibrant && parseCssColorRgba(adaptivePalette.vibrant)
      ? sanitizeHexColor(adaptivePalette.vibrant)
      : !paletteIsFallbackAmber && adaptivePalette?.dominant && parseCssColorRgba(adaptivePalette.dominant)
        ? sanitizeHexColor(adaptivePalette.dominant)
        : null;

  const resolvedCoverAccent =
    (coverAccentHex && parseCssColorRgba(coverAccentHex) ? sanitizeHexColor(coverAccentHex) : null) ??
    paletteAccent ??
    safeLiveCssAccent ??
    (adaptivePalette?.vibrant && parseCssColorRgba(adaptivePalette.vibrant)
      ? sanitizeHexColor(adaptivePalette.vibrant)
      : null) ??
    (adaptivePalette?.dominant && parseCssColorRgba(adaptivePalette.dominant)
      ? sanitizeHexColor(adaptivePalette.dominant)
      : null);

  const safeThemeAccent =
    themeAccentHex && parseCssColorRgba(themeAccentHex) ? sanitizeHexColor(themeAccentHex) : null;

  let rawActiveHex: string;
  if (isAdaptive) {
    rawActiveHex = resolvedCoverAccent ?? safeThemeAccent ?? '#A855F7';
  } else {
    rawActiveHex =
      (activeKaraoke?.wordHighlightColor && parseCssColorRgba(activeKaraoke.wordHighlightColor)
        ? sanitizeHexColor(activeKaraoke.wordHighlightColor)
        : null) ??
      (activeKaraoke?.activeTextColor && parseCssColorRgba(activeKaraoke.activeTextColor)
        ? sanitizeHexColor(activeKaraoke.activeTextColor)
        : null) ??
      resolvedCoverAccent ??
      safeThemeAccent ??
      '#E2E8F0';
  }

  const activeColorHex = ensureReadableAccentHex(rawActiveHex);
  const accentHex = activeColorHex;

  const glowColorHex =
    isAdaptive && !paletteIsFallbackAmber && adaptivePalette?.glow && parseCssColorRgba(adaptivePalette.glow)
      ? ensureReadableAccentHex(sanitizeHexColor(adaptivePalette.glow, activeColorHex))
      : activeColorHex;

  const rawGlowIntensity =
    typeof activeKaraoke?.glowIntensity === 'number' && Number.isFinite(activeKaraoke.glowIntensity)
      ? Math.max(0, Math.min(1, activeKaraoke.glowIntensity))
      : typeof activeKaraoke?.activeGlowPx === 'number' && activeKaraoke.activeGlowPx > 0
        ? Math.min(1, activeKaraoke.activeGlowPx / 28)
        : 0.65;

  const glowIntensity =
    activeKaraoke?.highlightEffect === 'neon-glow' || activeKaraoke?.highlightEffect === 'soft-halo'
      ? Math.max(0.58, rawGlowIntensity)
      : rawGlowIntensity;

  const inactiveColorHex =
    activeKaraoke?.inactiveTextColor && parseCssColorRgba(activeKaraoke.inactiveTextColor)
      ? sanitizeHexColor(activeKaraoke.inactiveTextColor, '#CBD5E1')
      : '#CBD5E1';

  const pendingColorHex = buildPendingColorHex(inactiveColorHex, activeColorHex);

  const font = resolveKaraokeVideoFont(activeKaraoke?.fontFamily, installedFonts, installedFontFiles);
  const fontWeight =
    typeof activeKaraoke?.fontWeight === 'number' && Number.isFinite(activeKaraoke.fontWeight)
      ? activeKaraoke.fontWeight
      : 700;

  const textTransform: 'none' | 'uppercase' | 'lowercase' =
    activeKaraoke?.textTransform === 'uppercase' || activeKaraoke?.textTransform === 'lowercase'
      ? activeKaraoke.textTransform
      : 'none';

  const alignment: 'left' | 'center' | 'right' =
    activeKaraoke?.alignment === 'left' || activeKaraoke?.alignment === 'right'
      ? activeKaraoke.alignment
      : 'center';

  const letterSpacingEm =
    typeof activeKaraoke?.letterSpacingEm === 'number' && Number.isFinite(activeKaraoke.letterSpacingEm)
      ? Math.max(-0.04, Math.min(0.14, activeKaraoke.letterSpacingEm))
      : 0.01;

  const lineHeight =
    typeof activeKaraoke?.lineSpacing === 'number' && Number.isFinite(activeKaraoke.lineSpacing)
      ? Math.max(1.12, Math.min(1.5, activeKaraoke.lineSpacing))
      : 1.24;

  const outlinePx =
    typeof activeKaraoke?.outlineStrokePx === 'number' &&
    Number.isFinite(activeKaraoke.outlineStrokePx) &&
    activeKaraoke.outlineStrokePx > 0
      ? Math.max(1.5, Math.min(4.5, activeKaraoke.outlineStrokePx))
      : 2.2;

  const shadowPx =
    typeof activeKaraoke?.dropShadowPx === 'number' && Number.isFinite(activeKaraoke.dropShadowPx)
      ? Math.max(1.4, Math.min(4.0, activeKaraoke.dropShadowPx / 4.5 || 2.0))
      : 2.0;

  const animationMode = resolveAnimationMode(animationModeOverride, activeKaraoke, 'word');

  return {
    preset: 'active',
    presetLabel: 'Active Fullscreen',
    isAdaptive,
    animationMode,
    animationModeLabel: formatClipAnimationModeLabel(animationMode),
    accentHex,
    activeColorHex,
    glowColorHex,
    glowIntensity,
    pendingColorHex,
    inactiveColorHex,
    outlineColorHex: sanitizeHexColor(activeKaraoke?.strokeColor, '#0A0B12'),
    shadowColorHex: sanitizeHexColor(activeKaraoke?.shadowColor, '#000000'),
    fontFamily: font.resolvedFamily,
    requestedFontFamily: font.requestedFamily,
    fontFilePath: font.fontFilePath,
    isExactFontMatch: font.isExactMatch,
    fontWeight,
    bold: fontWeight >= 600,
    textTransform,
    alignment,
    letterSpacingEm,
    lineHeight,
    outlinePx,
    shadowPx,
    lineCount: safeLineCount,
  };
}
