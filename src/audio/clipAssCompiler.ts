import { parseLrc, synthesizeWordTimings } from '../utils/lrcParser';
import type {
  ClipVideoAspect,
  ClipVideoStylePreset,
  KaraokeConfig,
  LyricWord,
} from '../types';

export interface ClipVideoDimensions {
  width: number;
  height: number;
}

export interface ResolvedAssKaraokeStyle {
  fontName: string;
  bold: boolean;
  fontSize: number;
  primaryColor: string;
  secondaryColor: string;
  outlineColor: string;
  backColor: string;
  outlinePx: number;
  shadowPx: number;
  alignment: 1 | 2 | 3 | 5 | 8;
  marginL: number;
  marginR: number;
  marginV: number;
  textTransform: 'none' | 'uppercase' | 'lowercase';
  letterSpacing: number;
  maxCharsPerLine: number;
  accentHex: string;
}

export interface CompileClipAssOptions {
  rawLrc?: string | null;
  startSec: number;
  endSec: number;
  playbackRate?: number;
  timingOffsetMs?: number;
  aspect: ClipVideoAspect;
  stylePreset: ClipVideoStylePreset;
  activeKaraoke?: Partial<KaraokeConfig> | null;
  fontFamily: string;
  themeAccentHex?: string;
  includeLyrics: boolean;
  showHeader: boolean;
  hasCover?: boolean;
  trackTitle: string;
  trackArtist: string;
  trackEra?: string | null;
  badgeText?: string | null;
}

export interface CompiledClipAssResult {
  assContent: string;
  cueCount: number;
  wordSynced: boolean;
  outputDurationSec: number;
  hasEvents: boolean;
  style: ResolvedAssKaraokeStyle;
}

export function getClipVideoDimensions(aspect: ClipVideoAspect): ClipVideoDimensions {
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  if (aspect === '16:9') return { width: 1920, height: 1080 };
  return { width: 1080, height: 1920 };
}

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hex2(n: number): string {
  return clampByte(n).toString(16).toUpperCase().padStart(2, '0');
}

function parseCssColorRgba(input: string | undefined | null): { r: number; g: number; b: number; a: number } | null {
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
      return { r, g, b, a: Math.max(0, Math.min(1, a)) };
    }
  }
  return null;
}

/**
 * Converts a CSS color (#RGB, #RRGGBB, #RRGGBBAA, rgb(), rgba()) to ASS `&HAABBGGRR`.
 * Note: ASS alpha is inverted (00 = opaque, FF = fully transparent).
 */
export function cssColorToAssColor(
  cssColor: string | undefined | null,
  alphaOverride?: number,
  fallbackHex = '#D8D4F2'
): string {
  const parsed = parseCssColorRgba(cssColor) ?? parseCssColorRgba(fallbackHex) ?? { r: 216, g: 212, b: 242, a: 1 };
  const alpha = typeof alphaOverride === 'number' && Number.isFinite(alphaOverride)
    ? Math.max(0, Math.min(1, alphaOverride))
    : parsed.a;
  const assAlpha = Math.round((1 - alpha) * 255);
  return `&H${hex2(assAlpha)}${hex2(parsed.b)}${hex2(parsed.g)}${hex2(parsed.r)}`;
}

/**
 * Derives a cohesive, non-white unsung (SecondaryColour) color from a primary/inactive color.
 * Ensures lyrics never fall back to jarring pure #FFFFFF before being swept by \kf.
 */
function buildCohesiveSecondaryAssColor(
  inactiveCandidate: string | undefined,
  primaryCandidate: string | undefined,
  fallbackHex: string
): string {
  const parsedInactive = parseCssColorRgba(inactiveCandidate);
  const parsedPrimary = parseCssColorRgba(primaryCandidate);

  // If inactive is near-pure white (e.g. #ffffff), tint it cleanly toward the primary accent & soften it
  const isNearWhite = (c: { r: number; g: number; b: number } | null) =>
    Boolean(c && c.r >= 242 && c.g >= 242 && c.b >= 242);

  let base = parsedInactive;
  if (!base || isNearWhite(base)) {
    if (parsedPrimary && !isNearWhite(parsedPrimary)) {
      base = {
        r: Math.round(parsedPrimary.r * 0.62 + 128 * 0.38),
        g: Math.round(parsedPrimary.g * 0.62 + 124 * 0.38),
        b: Math.round(parsedPrimary.b * 0.62 + 148 * 0.38),
        a: 0.72,
      };
    } else {
      base = parseCssColorRgba(fallbackHex) ?? { r: 148, g: 142, b: 174, a: 0.72 };
    }
  } else {
    // Gently desaturate/soften while keeping chromatic cohesion
    base = {
      r: Math.min(220, Math.round(base.r * 0.92)),
      g: Math.min(220, Math.round(base.g * 0.92)),
      b: Math.min(225, Math.round(base.b * 0.94)),
      a: 0.72,
    };
  }

  const assAlpha = Math.round((1 - Math.max(0.45, Math.min(0.82, base.a))) * 255);
  return `&H${hex2(assAlpha)}${hex2(base.b)}${hex2(base.g)}${hex2(base.r)}`;
}

/**
 * Neutralizes ASS override delimiters (`{`, `}`) and control escapes (`\N`, `\n`, `\h`)
 * so arbitrary track titles, quotes, or lyrics can never corrupt libass rendering.
 */
export function escapeAssText(text: string): string {
  return String(text ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\\/g, '\\\u2060')
    .replace(/\{/g, '[')
    .replace(/\}/g, ']')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function formatAssTimestamp(seconds: number): string {
  const safeSec = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalCs = Math.round(safeSec * 100);
  const cs = totalCs % 100;
  const totalS = Math.floor(totalCs / 100);
  const s = totalS % 60;
  const totalM = Math.floor(totalS / 60);
  const m = totalM % 60;
  const h = Math.floor(totalM / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function applyTextTransform(
  text: string,
  transform: 'none' | 'uppercase' | 'lowercase'
): string {
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  return text;
}

export function wrapLyricLine(text: string, maxChars: number): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function normalizeHex6(color: string | undefined | null, fallback = '#A855F7'): string {
  const parsed = parseCssColorRgba(color);
  if (!parsed) return fallback;
  return `#${hex2(parsed.r)}${hex2(parsed.g)}${hex2(parsed.b)}`;
}

export function resolveClipKaraokeStyle(options: {
  preset: ClipVideoStylePreset;
  aspect: ClipVideoAspect;
  activeKaraoke?: Partial<KaraokeConfig> | null;
  fontFamily: string;
  themeAccentHex?: string;
}): ResolvedAssKaraokeStyle {
  const { preset, aspect, activeKaraoke, fontFamily, themeAccentHex } = options;

  // Aspect-tuned typography & safe-zone positioning
  const layout =
    aspect === '9:16'
      ? { fontSize: 60, marginL: 84, marginR: 84, marginV: 420, maxCharsPerLine: 25 }
      : aspect === '1:1'
        ? { fontSize: 52, marginL: 78, marginR: 78, marginV: 190, maxCharsPerLine: 30 }
        : { fontSize: 58, marginL: 160, marginR: 160, marginV: 145, maxCharsPerLine: 44 };

  const safeFont = fontFamily.trim() || 'DejaVu Sans';
  const fallbackAccent = normalizeHex6(themeAccentHex, '#A855F7');

  if (preset === 'clean-minimal') {
    return {
      fontName: safeFont,
      bold: true,
      fontSize: layout.fontSize,
      primaryColor: cssColorToAssColor('#F3F4F8', 1),
      secondaryColor: buildCohesiveSecondaryAssColor('#98A0B8', '#C8D0E4', '#98A0B8'),
      outlineColor: cssColorToAssColor('#0D0F16', 0.88),
      backColor: cssColorToAssColor('#05060A', 0.62),
      outlinePx: 2.5,
      shadowPx: 2.5,
      alignment: 2,
      marginL: layout.marginL,
      marginR: layout.marginR,
      marginV: layout.marginV,
      textTransform: 'none',
      letterSpacing: 0.4,
      maxCharsPerLine: layout.maxCharsPerLine,
      accentHex: '#E2E8F0',
    };
  }

  if (preset === 'warm-ember') {
    return {
      fontName: safeFont,
      bold: true,
      fontSize: layout.fontSize,
      primaryColor: cssColorToAssColor('#F6C177', 1),
      secondaryColor: buildCohesiveSecondaryAssColor('#A68A72', '#E0A358', '#A68A72'),
      outlineColor: cssColorToAssColor('#1A110C', 0.9),
      backColor: cssColorToAssColor('#0B0705', 0.66),
      outlinePx: 2.8,
      shadowPx: 3,
      alignment: 2,
      marginL: layout.marginL,
      marginR: layout.marginR,
      marginV: layout.marginV,
      textTransform: 'none',
      letterSpacing: 0.5,
      maxCharsPerLine: layout.maxCharsPerLine,
      accentHex: '#F59E0B',
    };
  }

  if (preset === '999-chrome') {
    return {
      fontName: safeFont,
      bold: true,
      fontSize: layout.fontSize,
      primaryColor: cssColorToAssColor('#C084FC', 1),
      secondaryColor: buildCohesiveSecondaryAssColor('#847AA6', '#A855F7', '#847AA6'),
      outlineColor: cssColorToAssColor('#110A1E', 0.92),
      backColor: cssColorToAssColor('#07040F', 0.68),
      outlinePx: 3,
      shadowPx: 3,
      alignment: 2,
      marginL: layout.marginL,
      marginR: layout.marginR,
      marginV: layout.marginV,
      textTransform: 'none',
      letterSpacing: 0.6,
      maxCharsPerLine: layout.maxCharsPerLine,
      accentHex: '#A855F7',
    };
  }

  // 'active': inherit Fullscreen Karaoke configuration cleanly
  const primaryHex =
    activeKaraoke?.wordHighlightColor ||
    activeKaraoke?.activeTextColor ||
    fallbackAccent;
  const inactiveHex = activeKaraoke?.inactiveTextColor;
  const strokeHex = activeKaraoke?.strokeColor || '#0D0B14';
  const shadowHex = activeKaraoke?.shadowColor || '#000000';
  const outlinePx =
    typeof activeKaraoke?.outlineStrokePx === 'number' && Number.isFinite(activeKaraoke.outlineStrokePx)
      ? Math.max(1.5, Math.min(5, activeKaraoke.outlineStrokePx || 2.6))
      : 2.6;
  const shadowPx =
    typeof activeKaraoke?.dropShadowPx === 'number' && Number.isFinite(activeKaraoke.dropShadowPx)
      ? Math.max(1.5, Math.min(5, activeKaraoke.dropShadowPx / 4 || 2.5))
      : 2.5;
  const alignment: 1 | 2 | 3 =
    activeKaraoke?.alignment === 'left'
      ? 1
      : activeKaraoke?.alignment === 'right'
        ? 3
        : 2;
  const textTransform: 'none' | 'uppercase' | 'lowercase' =
    activeKaraoke?.textTransform === 'uppercase' || activeKaraoke?.textTransform === 'lowercase'
      ? activeKaraoke.textTransform
      : 'none';
  const bold = (activeKaraoke?.fontWeight ?? 700) >= 600;
  const scaleFactor =
    typeof activeKaraoke?.fontSizePx === 'number' && Number.isFinite(activeKaraoke.fontSizePx)
      ? Math.max(0.84, Math.min(1.16, activeKaraoke.fontSizePx / 38))
      : 1;

  return {
    fontName: safeFont,
    bold,
    fontSize: Math.round(layout.fontSize * scaleFactor),
    primaryColor: cssColorToAssColor(primaryHex, 1, fallbackAccent),
    secondaryColor: buildCohesiveSecondaryAssColor(inactiveHex, primaryHex, '#958DB5'),
    outlineColor: cssColorToAssColor(strokeHex, 0.9, '#0D0B14'),
    backColor: cssColorToAssColor(shadowHex, 0.65, '#000000'),
    outlinePx,
    shadowPx,
    alignment,
    marginL: layout.marginL,
    marginR: layout.marginR,
    marginV: layout.marginV,
    textTransform,
    letterSpacing: Math.max(0, Math.min(3, (activeKaraoke?.letterSpacingEm ?? 0.01) * 28)),
    maxCharsPerLine: layout.maxCharsPerLine,
    accentHex: normalizeHex6(primaryHex, fallbackAccent),
  };
}

interface ClipCueWord {
  text: string;
  startSec: number;
  endSec: number;
}

interface SlicedLyricCue {
  startSec: number;
  endSec: number;
  text: string;
  words: ClipCueWord[];
}

function buildWrappedKaraokePayload(
  words: ClipCueWord[],
  cueStartSec: number,
  cueEndSec: number,
  maxChars: number,
  transform: 'none' | 'uppercase' | 'lowercase'
): string {
  const transformed = words
    .map((w) => ({
      ...w,
      display: escapeAssText(applyTextTransform(w.text, transform)),
    }))
    .filter((w) => w.display.length > 0);

  if (transformed.length === 0) return '';

  // Partition words into balanced wrapped lines using maxChars
  const rows: Array<typeof transformed> = [];
  let row: typeof transformed = [];
  let rowChars = 0;

  for (const w of transformed) {
    const added = row.length === 0 ? w.display.length : rowChars + 1 + w.display.length;
    if (row.length > 0 && added > maxChars) {
      rows.push(row);
      row = [w];
      rowChars = w.display.length;
    } else {
      row.push(w);
      rowChars = added;
    }
  }
  if (row.length > 0) rows.push(row);

  let cursorSec = cueStartSec;
  const renderedRows = rows.map((r) => {
    const parts: string[] = [];
    for (let i = 0; i < r.length; i++) {
      const w = r[i]!;
      const wStart = Math.max(cueStartSec, Math.min(cueEndSec, w.startSec));
      const wEnd = Math.max(wStart, Math.min(cueEndSec, w.endSec));

      // Preserve any brief pause before this word via silent \k gap if > 40ms
      const gapCs = Math.round((wStart - cursorSec) * 100);
      if (gapCs >= 4) {
        parts.push(`{\\k${gapCs}}`);
      }

      const durCs = Math.max(1, Math.round((wEnd - wStart) * 100));
      const space = i < r.length - 1 ? ' ' : '';
      parts.push(`{\\kf${durCs}}${w.display}${space}`);
      cursorSec = Math.max(cursorSec, wEnd);
    }
    return parts.join('');
  });

  return renderedRows.join('\\N');
}

export function compileClipAssSubtitles(options: CompileClipAssOptions): CompiledClipAssResult {
  const { width, height } = getClipVideoDimensions(options.aspect);
  const startSec = Math.max(0, Number.isFinite(options.startSec) ? options.startSec : 0);
  const endSec = Math.max(startSec + 0.5, Number.isFinite(options.endSec) ? options.endSec : startSec + 15);
  const playbackRate =
    typeof options.playbackRate === 'number' && Number.isFinite(options.playbackRate)
      ? Math.max(0.5, Math.min(2.0, options.playbackRate))
      : 1.0;
  const timingOffsetSec = ((options.timingOffsetMs ?? 0) || 0) / 1000;

  const rawClipDurSec = endSec - startSec;
  const outputDurationSec = rawClipDurSec / playbackRate;

  const style = resolveClipKaraokeStyle({
    preset: options.stylePreset,
    aspect: options.aspect,
    activeKaraoke: options.activeKaraoke,
    fontFamily: options.fontFamily,
    themeAccentHex: options.themeAccentHex,
  });

  const slicedCues: SlicedLyricCue[] = [];
  let wordSynced = false;

  if (options.includeLyrics && options.rawLrc && options.rawLrc.trim().length > 0) {
    const parsed = parseLrc(options.rawLrc, 'sidecar');
    wordSynced = parsed.wordSynced;
    const lrcOffsetSec = (parsed.offsetMs || 0) / 1000;

    if (parsed.synced && parsed.lines.length > 0) {
      for (const line of parsed.lines) {
        const cleanText = line.text.trim();
        if (!cleanText) continue;

        const absStartSec = line.startMs / 1000 + lrcOffsetSec + timingOffsetSec;
        const absEndSec = Math.max(absStartSec + 0.25, line.endMs / 1000 + lrcOffsetSec + timingOffsetSec);

        // Skip lines completely outside [startSec, endSec]
        if (absEndSec <= startSec + 0.03 || absStartSec >= endSec - 0.03) continue;

        // Clamp overlapping boundaries into [0, outputDurationSec] — NEVER negative timestamps
        const clippedStart = Math.max(0, (absStartSec - startSec) / playbackRate);
        const clippedEnd = Math.min(outputDurationSec, (absEndSec - startSec) / playbackRate);
        if (clippedEnd - clippedStart < 0.08) continue;

        const rawWords: LyricWord[] =
          line.words && line.words.length > 0 ? line.words : synthesizeWordTimings(line, false);

        const mappedWords: ClipCueWord[] = rawWords.map((w) => {
          const wAbsStart = w.startMs / 1000 + lrcOffsetSec + timingOffsetSec;
          const wAbsEnd = Math.max(wAbsStart + 0.04, w.endMs / 1000 + lrcOffsetSec + timingOffsetSec);
          const relStart = Math.max(clippedStart, Math.min(clippedEnd, (wAbsStart - startSec) / playbackRate));
          const relEnd = Math.max(relStart, Math.min(clippedEnd, (wAbsEnd - startSec) / playbackRate));
          return {
            text: w.text,
            startSec: relStart,
            endSec: relEnd,
          };
        });

        slicedCues.push({
          startSec: clippedStart,
          endSec: clippedEnd,
          text: cleanText,
          words: mappedWords,
        });
      }
    }
  }

  // Header positioning sits cleanly below the optional cover card in the top safe zone
  const headerLayout =
    options.aspect === '9:16'
      ? {
          titleSize: 48,
          subSize: 30,
          badgeSize: 22,
          titleY: options.hasCover ? 595 : 265,
          subY: options.hasCover ? 652 : 322,
          badgeY: options.hasCover ? 702 : 370,
          titleMaxChars: 28,
        }
      : options.aspect === '1:1'
        ? {
            titleSize: 42,
            subSize: 26,
            badgeSize: 20,
            titleY: options.hasCover ? 345 : 132,
            subY: options.hasCover ? 394 : 180,
            badgeY: options.hasCover ? 436 : 222,
            titleMaxChars: 34,
          }
        : {
            titleSize: 46,
            subSize: 28,
            badgeSize: 20,
            titleY: options.hasCover ? 360 : 126,
            subY: options.hasCover ? 412 : 176,
            badgeY: options.hasCover ? 454 : 218,
            titleMaxChars: 48,
          };

  const boldFlag = style.bold ? -1 : 0;
  const headerSubColor = cssColorToAssColor('#CBD5E1', 0.88);
  const headerBadgeColor = cssColorToAssColor(style.accentHex, 0.96, '#C084FC');
  const headerOutline = cssColorToAssColor('#090A10', 0.86);
  const headerShadow = cssColorToAssColor('#000000', 0.58);
  const headerTitleColor = cssColorToAssColor('#F8FAFC', 0.98);

  const assLines: string[] = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Karaoke,${style.fontName},${style.fontSize},${style.primaryColor},${style.secondaryColor},${style.outlineColor},${style.backColor},${boldFlag},0,0,0,100,100,${style.letterSpacing.toFixed(2)},0,1,${style.outlinePx.toFixed(1)},${style.shadowPx.toFixed(1)},${style.alignment},${style.marginL},${style.marginR},${style.marginV},1`,
    `Style: NextCue,${style.fontName},${Math.round(style.fontSize * 0.64)},${style.secondaryColor},${style.secondaryColor},${style.outlineColor},${style.backColor},0,0,0,0,100,100,${(style.letterSpacing * 0.5).toFixed(2)},0,1,${Math.max(1.2, style.outlinePx * 0.7).toFixed(1)},${Math.max(1, style.shadowPx * 0.6).toFixed(1)},${style.alignment},${style.marginL},${style.marginR},${Math.max(48, style.marginV - Math.round(style.fontSize * 1.42))},1`,
    `Style: HeaderTitle,${style.fontName},${headerLayout.titleSize},${headerTitleColor},${headerTitleColor},${headerOutline},${headerShadow},-1,0,0,0,100,100,0.4,0,1,2.2,2.2,8,72,72,48,1`,
    `Style: HeaderSub,${style.fontName},${headerLayout.subSize},${headerSubColor},${headerSubColor},${headerOutline},${headerShadow},0,0,0,0,100,100,0.3,0,1,1.8,1.8,8,72,72,48,1`,
    `Style: HeaderBadge,${style.fontName},${headerLayout.badgeSize},${headerBadgeColor},${headerBadgeColor},${headerOutline},${headerShadow},-1,0,0,0,100,100,1.4,0,1,1.6,1.4,8,72,72,48,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  let eventCount = 0;

  if (options.showHeader) {
    const startTs = formatAssTimestamp(0);
    const endTs = formatAssTimestamp(outputDurationSec);
    const centerX = Math.round(width / 2);
    const cleanTitle = wrapLyricLine(escapeAssText(options.trackTitle || 'Untitled Track'), headerLayout.titleMaxChars)
      .slice(0, 2)
      .join('\\N');
    const artistPart = escapeAssText(options.trackArtist || 'Juice WRLD');
    const eraPart = options.trackEra ? escapeAssText(options.trackEra) : '';
    const subText = eraPart ? `${artistPart}  •  ${eraPart}` : artistPart;

    assLines.push(
      `Dialogue: 2,${startTs},${endTs},HeaderTitle,,0,0,0,,{\\an8\\pos(${centerX},${headerLayout.titleY})\\fad(180,220)}${cleanTitle}`
    );
    assLines.push(
      `Dialogue: 2,${startTs},${endTs},HeaderSub,,0,0,0,,{\\an8\\pos(${centerX},${headerLayout.subY})\\fad(220,220)}${subText}`
    );
    eventCount += 2;

    if (options.badgeText && options.badgeText.trim()) {
      const cleanBadge = escapeAssText(options.badgeText.trim().toUpperCase());
      assLines.push(
        `Dialogue: 2,${startTs},${endTs},HeaderBadge,,0,0,0,,{\\an8\\pos(${centerX},${headerLayout.badgeY})\\fad(240,220)}${cleanBadge}`
      );
      eventCount += 1;
    }
  }

  for (let i = 0; i < slicedCues.length; i++) {
    const cue = slicedCues[i]!;
    const startTs = formatAssTimestamp(cue.startSec);
    const endTs = formatAssTimestamp(cue.endSec);

    const payload = buildWrappedKaraokePayload(
      cue.words,
      cue.startSec,
      cue.endSec,
      style.maxCharsPerLine,
      style.textTransform
    );
    if (!payload) continue;

    assLines.push(
      `Dialogue: 1,${startTs},${endTs},Karaoke,,0,0,0,,{\\fad(100,120)}${payload}`
    );
    eventCount += 1;

    // Subtle upcoming line preview underneath when space permits
    const nextCue = slicedCues[i + 1];
    if (nextCue && nextCue.text.trim()) {
      const nextPreview = wrapLyricLine(
        escapeAssText(applyTextTransform(nextCue.text, style.textTransform)),
        Math.round(style.maxCharsPerLine * 1.15)
      )[0];
      if (nextPreview) {
        assLines.push(
          `Dialogue: 0,${startTs},${endTs},NextCue,,0,0,0,,{\\alpha&H66&\\fad(120,120)}${nextPreview}`
        );
        eventCount += 1;
      }
    }
  }

  return {
    assContent: `${assLines.join('\n')}\n`,
    cueCount: slicedCues.length,
    wordSynced,
    outputDurationSec,
    hasEvents: eventCount > 0,
    style,
  };
}
