import { parseLrc, synthesizeWordTimings } from '../utils/lrcParser';
import {
  buildGlowAssColor,
  buildInactiveAssColor,
  buildPendingAssColor,
  computeClipLayoutGeometry,
  cssColorToAssColor,
  getClipVideoDimensions,
  resolveKaraokeVideoStyle,
  type ClipLayoutGeometry,
  type ClipVideoDimensions,
  type InstalledFontEntry,
  type ResolvedKaraokeVideoStyle,
} from './resolveKaraokeVideoStyle';
import type {
  AdaptivePalette,
  ClipVideoAspect,
  ClipVideoLineCount,
  ClipVideoStylePreset,
  KaraokeConfig,
  LyricWord,
} from '../types';

export {
  cssColorToAssColor,
  getClipVideoDimensions,
  type ClipLayoutGeometry,
  type ClipVideoDimensions,
  type ResolvedKaraokeVideoStyle,
};

export interface ResolvedAssKaraokeStyle {
  fontName: string;
  bold: boolean;
  fontSize: number;
  primaryColor: string;
  secondaryColor: string;
  glowColor: string;
  glowIntensity: number;
  inactiveColor: string;
  outerInactiveColor: string;
  outlineColor: string;
  backColor: string;
  outlinePx: number;
  shadowPx: number;
  alignment: 4 | 5 | 6;
  marginL: number;
  marginR: number;
  marginV: number;
  textTransform: 'none' | 'uppercase' | 'lowercase';
  letterSpacing: number;
  maxCharsPerLine: number;
  accentHex: string;
  resolvedVideoStyle: ResolvedKaraokeVideoStyle;
}

export interface ClipTrackMetadata {
  statusLabel?: string | null;
  album?: string | null;
  eraCode?: string | null;
  eraName?: string | null;
  recordedDate?: string | null;
  producers?: string[] | null;
}

export interface CompileClipAssOptions {
  rawLrc?: string | null;
  startSec: number;
  endSec: number;
  playbackRate?: number;
  timingOffsetMs?: number;
  aspect: ClipVideoAspect;
  lineCount?: ClipVideoLineCount;
  stylePreset: ClipVideoStylePreset;
  activeKaraoke?: Partial<KaraokeConfig> | null;
  adaptivePalette?: Partial<AdaptivePalette> | null;
  coverAccentHex?: string | null;
  fontFamily?: string;
  installedFonts?: Array<string | InstalledFontEntry>;
  installedFontFiles?: Record<string, string> | null;
  themeAccentHex?: string;
  includeLyrics: boolean;
  showHeader: boolean;
  showSpectrum?: boolean;
  hasCover?: boolean;
  trackTitle: string;
  trackArtist: string;
  trackEra?: string | null;
  badgeText?: string | null;
  metadata?: ClipTrackMetadata | null;
}

export interface CompiledClipAssResult {
  assContent: string;
  cueCount: number;
  wordSynced: boolean;
  outputDurationSec: number;
  hasEvents: boolean;
  hasLyricsEvents: boolean;
  hasMetadataBlock: boolean;
  style: ResolvedAssKaraokeStyle;
  layout: ClipLayoutGeometry;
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
  const safeMax = Math.max(8, maxChars);
  if (clean.length <= safeMax) return [clean];

  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= safeMax) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function truncateEllipsis(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(4, maxChars - 1)).trimEnd()}…`;
}

export function resolveClipKaraokeStyle(options: {
  preset: ClipVideoStylePreset;
  aspect: ClipVideoAspect;
  lineCount?: ClipVideoLineCount;
  activeKaraoke?: Partial<KaraokeConfig> | null;
  adaptivePalette?: Partial<AdaptivePalette> | null;
  coverAccentHex?: string | null;
  fontFamily?: string;
  installedFonts?: Array<string | InstalledFontEntry>;
  installedFontFiles?: Record<string, string> | null;
  themeAccentHex?: string;
  showHeader?: boolean;
  showSpectrum?: boolean;
  hasCover?: boolean;
  hasLyrics?: boolean;
}): ResolvedAssKaraokeStyle {
  const lineCount: ClipVideoLineCount = options.lineCount === 5 ? 5 : 3;
  const resolved = resolveKaraokeVideoStyle({
    preset: options.preset,
    activeKaraoke: options.activeKaraoke,
    adaptivePalette: options.adaptivePalette,
    coverAccentHex: options.coverAccentHex,
    themeAccentHex: options.themeAccentHex,
    installedFonts: options.installedFonts,
    installedFontFiles: options.installedFontFiles,
    lineCount,
  });

  const fontName =
    options.fontFamily && options.fontFamily.trim() && !options.installedFonts?.length
      ? options.fontFamily.trim()
      : resolved.fontFamily;

  const layout = computeClipLayoutGeometry({
    aspect: options.aspect,
    showHeader: options.showHeader ?? true,
    showSpectrum: options.showSpectrum ?? true,
    hasCover: options.hasCover ?? true,
    hasLyrics: options.hasLyrics ?? true,
    lineCount,
  });

  const scaleFactor =
    options.preset === 'active' &&
    typeof options.activeKaraoke?.fontSizePx === 'number' &&
    Number.isFinite(options.activeKaraoke.fontSizePx)
      ? Math.max(0.88, Math.min(1.12, options.activeKaraoke.fontSizePx / 38))
      : 1;

  const fontSize = Math.round(layout.baseActiveFontSize * scaleFactor);
  const alignment: 4 | 5 | 6 =
    resolved.alignment === 'left' ? 4 : resolved.alignment === 'right' ? 6 : 5;

  const lyricsBox = layout.lyricsBox ?? {
    x: 90,
    y: Math.round(layout.height * 0.25),
    width: layout.width - 180,
    height: Math.round(layout.height * 0.55),
  };

  return {
    fontName,
    bold: resolved.bold,
    fontSize,
    primaryColor: cssColorToAssColor(resolved.activeColorHex, 1, '#A855F7'),
    secondaryColor: buildPendingAssColor(resolved.inactiveColorHex, resolved.activeColorHex),
    glowColor: buildGlowAssColor(resolved.glowColorHex, resolved.glowIntensity),
    glowIntensity: resolved.glowIntensity,
    inactiveColor: buildInactiveAssColor(resolved.inactiveColorHex, 0.46),
    outerInactiveColor: buildInactiveAssColor(resolved.inactiveColorHex, 0.24),
    outlineColor: cssColorToAssColor(resolved.outlineColorHex, 0.9, '#0A0B12'),
    backColor: cssColorToAssColor(resolved.shadowColorHex, 0.58, '#000000'),
    outlinePx: resolved.outlinePx,
    shadowPx: resolved.shadowPx,
    alignment,
    marginL: lyricsBox.x,
    marginR: Math.max(24, layout.width - (lyricsBox.x + lyricsBox.width)),
    marginV: Math.max(48, layout.height - (lyricsBox.y + lyricsBox.height)),
    textTransform: resolved.textTransform,
    letterSpacing: Math.max(-0.5, Math.min(2.8, resolved.letterSpacingEm * 26)),
    maxCharsPerLine: layout.lyricsMaxCharsPerLine,
    accentHex: resolved.accentHex,
    resolvedVideoStyle: {
      ...resolved,
      fontFamily: fontName,
    },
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

function partitionWordsIntoRows(
  words: Array<ClipCueWord & { display: string }>,
  maxChars: number
): Array<Array<ClipCueWord & { display: string }>> {
  const safeMax = Math.max(10, maxChars);
  const rows: Array<Array<ClipCueWord & { display: string }>> = [];
  let row: Array<ClipCueWord & { display: string }> = [];
  let rowChars = 0;

  for (const w of words) {
    const added = row.length === 0 ? w.display.length : rowChars + 1 + w.display.length;
    if (row.length > 0 && added > safeMax) {
      rows.push(row);
      row = [w];
      rowChars = w.display.length;
    } else {
      row.push(w);
      rowChars = added;
    }
  }
  if (row.length > 0) rows.push(row);

  // Rebalance 2-line wraps slightly so the second line isn't a lone 1-word orphan
  if (rows.length === 2 && rows[0]!.length >= 3 && rows[1]!.length === 1) {
    const moved = rows[0]!.pop()!;
    const candidateLen = moved.display.length + 1 + rows[1]![0]!.display.length;
    if (candidateLen <= safeMax) {
      rows[1]!.unshift(moved);
    } else {
      rows[0]!.push(moved);
    }
  }

  return rows;
}

function buildWrappedKaraokePayload(
  words: ClipCueWord[],
  cueStartSec: number,
  cueEndSec: number,
  maxChars: number,
  transform: 'none' | 'uppercase' | 'lowercase'
): { karaokeText: string; plainWrappedText: string; rowCount: number } {
  const transformed = words
    .map((w) => ({
      ...w,
      display: escapeAssText(applyTextTransform(w.text, transform)),
    }))
    .filter((w) => w.display.length > 0);

  if (transformed.length === 0) {
    return { karaokeText: '', plainWrappedText: '', rowCount: 0 };
  }

  const rows = partitionWordsIntoRows(transformed, maxChars);

  let cursorSec = cueStartSec;
  const renderedRows = rows.map((r) => {
    const parts: string[] = [];
    for (let i = 0; i < r.length; i++) {
      const w = r[i]!;
      const wStart = Math.max(cueStartSec, Math.min(cueEndSec, w.startSec));
      const wEnd = Math.max(wStart, Math.min(cueEndSec, w.endSec));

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

  const plainRows = rows.map((r) => r.map((w) => w.display).join(' '));
  return {
    karaokeText: renderedRows.join('\\N'),
    plainWrappedText: plainRows.join('\\N'),
    rowCount: rows.length,
  };
}

function formatContextCueText(
  text: string,
  maxChars: number,
  transform: 'none' | 'uppercase' | 'lowercase',
  maxRows = 2
): { text: string; rows: number } {
  const clean = escapeAssText(applyTextTransform(text, transform));
  if (!clean) return { text: '', rows: 0 };
  const wrapped = wrapLyricLine(clean, maxChars);
  if (wrapped.length <= maxRows) {
    return { text: wrapped.join('\\N'), rows: wrapped.length };
  }
  const clipped = wrapped.slice(0, maxRows);
  clipped[maxRows - 1] = truncateEllipsis(clipped[maxRows - 1]!, Math.max(8, maxChars - 1));
  return { text: clipped.join('\\N'), rows: maxRows };
}

function buildMetadataRows(metadata: ClipTrackMetadata | null | undefined, fallbackEra?: string | null): Array<{
  label: string;
  value: string;
}> {
  const rows: Array<{ label: string; value: string }> = [];
  const eraDisplay = metadata?.eraName || metadata?.eraCode || fallbackEra || null;
  if (eraDisplay && eraDisplay.trim()) {
    rows.push({ label: 'ERA', value: eraDisplay.trim() });
  }
  if (metadata?.recordedDate && metadata.recordedDate.trim()) {
    rows.push({ label: 'RECORDED', value: metadata.recordedDate.trim() });
  }
  const prodList = (metadata?.producers ?? []).map((p) => p.trim()).filter(Boolean);
  if (prodList.length > 0) {
    rows.push({ label: 'PRODUCERS', value: prodList.slice(0, 3).join(', ') });
  }
  return rows;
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
  const lineCount: ClipVideoLineCount = options.lineCount === 5 ? 5 : 3;

  const rawClipDurSec = endSec - startSec;
  const outputDurationSec = rawClipDurSec / playbackRate;

  // Slice lyric cues first so we know accurately whether lyrics exist inside [startSec, endSec]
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

        if (absEndSec <= startSec + 0.03 || absStartSec >= endSec - 0.03) continue;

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

  const hasLyricsEvents = slicedCues.length > 0;
  const metadataRows = buildMetadataRows(options.metadata, options.trackEra);
  const hasMetadataBlock = Boolean(options.aspect === '16:9' && options.showHeader && metadataRows.length > 0);
  const showSpectrum = options.showSpectrum ?? true;

  const layout = computeClipLayoutGeometry({
    aspect: options.aspect,
    showHeader: options.showHeader,
    showSpectrum,
    hasCover: Boolean(options.hasCover),
    hasLyrics: hasLyricsEvents,
    hasMetadata: hasMetadataBlock,
    lineCount,
  });

  const style = resolveClipKaraokeStyle({
    preset: options.stylePreset,
    aspect: options.aspect,
    lineCount,
    activeKaraoke: options.activeKaraoke,
    adaptivePalette: options.adaptivePalette,
    coverAccentHex: options.coverAccentHex,
    fontFamily: options.fontFamily,
    installedFonts: options.installedFonts,
    installedFontFiles: options.installedFontFiles,
    themeAccentHex: options.themeAccentHex,
    showHeader: options.showHeader,
    showSpectrum,
    hasCover: Boolean(options.hasCover),
    hasLyrics: hasLyricsEvents,
  });

  const boldFlag = style.bold ? -1 : 0;
  const uiFontName = style.fontName;
  const headerTitleColor = cssColorToAssColor('#F8FAFC', 0.98);
  const headerSubColor = cssColorToAssColor('#CBD5E1', 0.78);
  const headerBadgeColor = cssColorToAssColor(style.accentHex, 0.96, '#A855F7');
  const metaLabelColor = cssColorToAssColor('#94A3B8', 0.68);
  const metaValueColor = cssColorToAssColor('#E2E8F0', 0.88);
  const spectrumLabelColor = cssColorToAssColor('#CBD5E1', 0.56);
  const headerOutline = cssColorToAssColor('#08090F', 0.84);
  const headerShadow = cssColorToAssColor('#000000', 0.52);

  const adjacentFontSize = Math.round(
    layout.baseAdjacentFontSize * (style.fontSize / Math.max(1, layout.baseActiveFontSize))
  );
  const outerFontSize = Math.round(
    layout.baseOuterFontSize * (style.fontSize / Math.max(1, layout.baseActiveFontSize))
  );

  const headerTitleSize =
    options.aspect === '16:9' ? (hasLyricsEvents ? 38 : 48) : options.aspect === '9:16' ? 40 : 34;
  const headerSubSize =
    options.aspect === '16:9' ? (hasLyricsEvents ? 22 : 28) : options.aspect === '9:16' ? 24 : 21;
  const headerBadgeSize =
    options.aspect === '16:9' ? 17 : options.aspect === '9:16' ? 18 : 16;

  // Glow style has matching font & spacing but translucent accent color + zero hard shadow
  const glowPrimary = style.glowColor;
  const glowOutline = style.glowColor;
  const transparentBack = '&HFF000000';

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
    `Style: ActiveGlow,${style.fontName},${style.fontSize},${glowPrimary},${glowPrimary},${glowOutline},${transparentBack},${boldFlag},0,0,0,100,100,${style.letterSpacing.toFixed(2)},0,1,8.0,0.0,${style.alignment},${style.marginL},${style.marginR},${style.marginV},1`,
    `Style: Karaoke,${style.fontName},${style.fontSize},${style.primaryColor},${style.secondaryColor},${style.outlineColor},${style.backColor},${boldFlag},0,0,0,100,100,${style.letterSpacing.toFixed(2)},0,1,${style.outlinePx.toFixed(1)},${style.shadowPx.toFixed(1)},${style.alignment},${style.marginL},${style.marginR},${style.marginV},1`,
    `Style: ContextLine,${style.fontName},${adjacentFontSize},${style.inactiveColor},${style.inactiveColor},${style.outlineColor},${style.backColor},0,0,0,0,100,100,${(style.letterSpacing * 0.55).toFixed(2)},0,1,${Math.max(1.2, style.outlinePx * 0.65).toFixed(1)},${Math.max(1.0, style.shadowPx * 0.55).toFixed(1)},${style.alignment},${style.marginL},${style.marginR},${style.marginV},1`,
    `Style: OuterLine,${style.fontName},${outerFontSize},${style.outerInactiveColor},${style.outerInactiveColor},${style.outlineColor},${transparentBack},0,0,0,0,100,100,${(style.letterSpacing * 0.4).toFixed(2)},0,1,1.0,0.0,${style.alignment},${style.marginL},${style.marginR},${style.marginV},1`,
    `Style: HeaderTitle,${uiFontName},${headerTitleSize},${headerTitleColor},${headerTitleColor},${headerOutline},${headerShadow},-1,0,0,0,100,100,0.3,0,1,1.8,1.8,7,48,48,36,1`,
    `Style: HeaderSub,${uiFontName},${headerSubSize},${headerSubColor},${headerSubColor},${headerOutline},${headerShadow},0,0,0,0,100,100,0.2,0,1,1.4,1.2,7,48,48,36,1`,
    `Style: HeaderBadge,${uiFontName},${headerBadgeSize},${headerBadgeColor},${headerBadgeColor},${headerOutline},${headerShadow},-1,0,0,0,100,100,1.2,0,1,1.4,1.0,7,48,48,36,1`,
    `Style: MetaLabel,${uiFontName},15,${metaLabelColor},${metaLabelColor},${headerOutline},${transparentBack},-1,0,0,0,100,100,1.2,0,1,1.0,0.0,7,48,48,36,1`,
    `Style: MetaValue,${uiFontName},19,${metaValueColor},${metaValueColor},${headerOutline},${headerShadow},0,0,0,0,100,100,0.2,0,1,1.2,1.0,7,48,48,36,1`,
    `Style: SpectrumLabel,${uiFontName},14,${spectrumLabelColor},${spectrumLabelColor},${headerOutline},${transparentBack},-1,0,0,0,100,100,1.6,0,1,1.0,0.0,7,32,32,24,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  let eventCount = 0;
  const fullStartTs = formatAssTimestamp(0);
  const fullEndTs = formatAssTimestamp(outputDurationSec);

  // 1. Clean non-clickable Track Header (Title, Artist • Album, compact badges) strictly inside headerBox
  if (options.showHeader && layout.headerBox) {
    const hb = layout.headerBox;
    const isLeft = layout.headerAlign === 'left';
    const anTag = isLeft ? '\\an7' : '\\an8';
    const anchorX = isLeft ? hb.x : Math.round(hb.x + hb.width / 2);

    const titleLines = wrapLyricLine(
      escapeAssText(options.trackTitle || 'Untitled Track'),
      layout.headerTitleMaxChars
    ).slice(0, 2);
    const cleanTitle = titleLines.join('\\N');

    const artistPart = escapeAssText(options.trackArtist || 'Juice WRLD');
    const albumPart = options.metadata?.album ? escapeAssText(options.metadata.album) : '';
    const subRaw = albumPart && albumPart.toLowerCase() !== (options.trackTitle || '').toLowerCase()
      ? `${artistPart}  •  ${albumPart}`
      : artistPart;
    const subText = truncateEllipsis(subRaw, Math.round(layout.headerTitleMaxChars * 1.45));

    const badgeTokens: string[] = [];
    if (options.metadata?.statusLabel) badgeTokens.push(options.metadata.statusLabel.trim().toUpperCase());
    if (options.metadata?.eraCode) badgeTokens.push(options.metadata.eraCode.trim().toUpperCase());
    else if (options.trackEra) badgeTokens.push(options.trackEra.trim().toUpperCase());
    if (options.badgeText && options.badgeText.trim()) {
      badgeTokens.push(options.badgeText.trim().toUpperCase());
    }
    const dedupBadges = Array.from(new Set(badgeTokens.filter(Boolean)));
    const badgeLine = dedupBadges.length > 0 ? escapeAssText(dedupBadges.join('   •   ')) : '';

    const titleY = hb.y + 4;
    const titleBlockH = titleLines.length > 1 ? Math.round(headerTitleSize * 2.15) : Math.round(headerTitleSize * 1.18);
    const subY = Math.min(hb.y + hb.height - 46, titleY + titleBlockH + 4);
    const badgeY = Math.min(hb.y + hb.height - 20, subY + Math.round(headerSubSize * 1.38) + 4);

    assLines.push(
      `Dialogue: 3,${fullStartTs},${fullEndTs},HeaderTitle,,0,0,0,,{${anTag}\\pos(${anchorX},${titleY})\\fad(160,200)}${cleanTitle}`
    );
    assLines.push(
      `Dialogue: 3,${fullStartTs},${fullEndTs},HeaderSub,,0,0,0,,{${anTag}\\pos(${anchorX},${subY})\\fad(200,200)}${subText}`
    );
    eventCount += 2;

    if (badgeLine) {
      assLines.push(
        `Dialogue: 3,${fullStartTs},${fullEndTs},HeaderBadge,,0,0,0,,{${anTag}\\pos(${anchorX},${badgeY})\\fad(220,200)}${badgeLine}`
      );
      eventCount += 1;
    }
  }

  // 2. Subtle "LIVE SPECTRUM" label inside spectrumBox (only when card height fits a header cleanly)
  if (showSpectrum && layout.spectrumBox && layout.spectrumBox.height >= 88) {
    const sb = layout.spectrumBox;
    const labelX = sb.x + 18;
    const labelY = sb.y + 11;
    assLines.push(
      `Dialogue: 3,${fullStartTs},${fullEndTs},SpectrumLabel,,0,0,0,,{\\an7\\pos(${labelX},${labelY})\\fad(180,200)}LIVE SPECTRUM`
    );
    eventCount += 1;
  }

  // 3. Compact Left-Column Metadata Block on 16:9 (omits missing fields cleanly)
  if (hasMetadataBlock && layout.metadataBox && metadataRows.length > 0) {
    const mb = layout.metadataBox;
    const isCentered = layout.headerAlign === 'center';
    const anTag = isCentered ? '\\an8' : '\\an7';
    const anchorX = isCentered ? Math.round(mb.x + mb.width / 2) : mb.x;
    const rowStep = Math.min(60, Math.floor(mb.height / Math.max(1, metadataRows.length)));

    metadataRows.forEach((row, idx) => {
      const y = mb.y + idx * rowStep;
      const valY = y + 20;
      const cleanVal = escapeAssText(truncateEllipsis(row.value, isCentered ? 44 : 34));
      assLines.push(
        `Dialogue: 3,${fullStartTs},${fullEndTs},MetaLabel,,0,0,0,,{${anTag}\\pos(${anchorX},${y})\\fad(200,200)}${escapeAssText(row.label)}`
      );
      assLines.push(
        `Dialogue: 3,${fullStartTs},${fullEndTs},MetaValue,,0,0,0,,{${anTag}\\pos(${anchorX},${valY})\\fad(200,200)}${cleanVal}`
      );
      eventCount += 2;
    });
  }

  // 4. Multi-Line Karaoke Stack (3 Lines default, or 5 Lines) strictly bounded inside lyricsBox
  if (hasLyricsEvents && layout.lyricsBox) {
    const lb = layout.lyricsBox;
    const alignTag = style.alignment === 4 ? '\\an4' : style.alignment === 6 ? '\\an6' : '\\an5';
    const anchorX =
      style.alignment === 4
        ? lb.x + 18
        : style.alignment === 6
          ? lb.x + lb.width - 18
          : Math.round(lb.x + lb.width / 2);
    const centerY = Math.round(lb.y + lb.height * 0.5);
    const boxTopSafe = lb.y + 34;
    const boxBottomSafe = lb.y + lb.height - 34;
    const ctxMaxChars = Math.round(style.maxCharsPerLine * 1.12);
    const outerMaxChars = Math.round(style.maxCharsPerLine * 1.24);

    // Subtle instrumental intro before first cue
    const firstCue = slicedCues[0]!;
    if (firstCue.startSec >= 0.45) {
      const introStart = formatAssTimestamp(0);
      const introEnd = formatAssTimestamp(firstCue.startSec);
      const dotColorTag = `\\1c${style.primaryColor}`;
      assLines.push(
        `Dialogue: 2,${introStart},${introEnd},ContextLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${centerY})${dotColorTag}\\alpha&H58&\\fad(120,160)}•   •   •`
      );
      const firstPreview = formatContextCueText(firstCue.text, ctxMaxChars, style.textTransform, 2);
      if (firstPreview.text) {
        const previewY = Math.min(boxBottomSafe, centerY + Math.round(style.fontSize * 1.55));
        assLines.push(
          `Dialogue: 0,${introStart},${introEnd},ContextLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${previewY})\\fad(140,120)}${firstPreview.text}`
        );
      }
      eventCount += 2;
    }

    for (let i = 0; i < slicedCues.length; i++) {
      const cue = slicedCues[i]!;
      const nextCue = slicedCues[i + 1] ?? null;
      const prevCue = i > 0 ? slicedCues[i - 1]! : null;
      const prevFarCue = lineCount === 5 && i > 1 ? slicedCues[i - 2]! : null;
      const nextFarCue = lineCount === 5 && i + 2 < slicedCues.length ? slicedCues[i + 2]! : null;

      // Bridge tiny inter-cue gaps (< 1.4s) smoothly so lines don't flash black between bars
      const gapToNext = nextCue ? nextCue.startSec - cue.endSec : 0;
      const visualEndSec =
        nextCue && gapToNext > 0 && gapToNext < 1.4 ? nextCue.startSec : cue.endSec;

      const startTs = formatAssTimestamp(cue.startSec);
      const endTs = formatAssTimestamp(visualEndSec);

      const wrapped = buildWrappedKaraokePayload(
        cue.words,
        cue.startSec,
        cue.endSec,
        style.maxCharsPerLine,
        style.textTransform
      );
      if (!wrapped.karaokeText) continue;

      // Dynamic anti-overlap font shrink & vertical slot offsets for 2-line and 3+-line wrapped active cues
      const shrinkFactor =
        wrapped.rowCount >= 3 ? 0.82 : wrapped.rowCount === 2 ? 0.88 : 1.0;
      const effActiveSize = Math.max(30, Math.round(style.fontSize * shrinkFactor));
      const activeLineHeightPx = Math.round(effActiveSize * 1.18);
      const activeBlockHalfH = Math.round((activeLineHeightPx * wrapped.rowCount) / 2);

      const effCtxSize = Math.max(22, Math.round(adjacentFontSize * (wrapped.rowCount >= 3 ? 0.92 : 1.0)));
      const ctxLineHeightPx = Math.round(effCtxSize * 1.18);
      const minGapPx = options.aspect === '1:1' ? 30 : 38;

      const prevFmt = prevCue ? formatContextCueText(prevCue.text, ctxMaxChars, style.textTransform, 2) : null;
      const nextFmt = nextCue ? formatContextCueText(nextCue.text, ctxMaxChars, style.textTransform, 2) : null;

      const prevBlockHalfH = Math.round((ctxLineHeightPx * Math.max(1, prevFmt?.rows ?? 1)) / 2);
      const nextBlockHalfH = Math.round((ctxLineHeightPx * Math.max(1, nextFmt?.rows ?? 1)) / 2);

      const prevY = Math.max(boxTopSafe + prevBlockHalfH, centerY - activeBlockHalfH - minGapPx - prevBlockHalfH);
      const nextY = Math.min(boxBottomSafe - nextBlockHalfH, centerY + activeBlockHalfH + minGapPx + nextBlockHalfH);

      // Layer 1: Soft Neon Glow Halo behind Active Line (matched to live active/glow color)
      if (style.glowIntensity > 0.08) {
        const blurPx = (5.5 + style.glowIntensity * 4.5).toFixed(1);
        const bordPx = (6 + style.glowIntensity * 5).toFixed(1);
        assLines.push(
          `Dialogue: 1,${startTs},${endTs},ActiveGlow,,0,0,0,,{${alignTag}\\pos(${anchorX},${centerY})\\fs${effActiveSize}\\blur${blurPx}\\bord${bordPx}\\fad(90,110)}${wrapped.plainWrappedText}`
        );
        eventCount += 1;
      }

      // Layer 2: Crisp Foreground Active Karaoke Sweep
      const fsTag = effActiveSize !== style.fontSize ? `\\fs${effActiveSize}` : '';
      assLines.push(
        `Dialogue: 2,${startTs},${endTs},Karaoke,,0,0,0,,{${alignTag}\\pos(${anchorX},${centerY})${fsTag}\\fad(90,110)}${wrapped.karaokeText}`
      );
      eventCount += 1;

      // Layer 0: Previous Context Line (-1)
      if (prevFmt && prevFmt.text) {
        const ctxFsTag = effCtxSize !== adjacentFontSize ? `\\fs${effCtxSize}` : '';
        assLines.push(
          `Dialogue: 0,${startTs},${endTs},ContextLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${prevY})${ctxFsTag}\\fad(95,105)}${prevFmt.text}`
        );
        eventCount += 1;
      }

      // Layer 0: Next Context Line (+1)
      if (nextFmt && nextFmt.text) {
        const ctxFsTag = effCtxSize !== adjacentFontSize ? `\\fs${effCtxSize}` : '';
        assLines.push(
          `Dialogue: 0,${startTs},${endTs},ContextLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${nextY})${ctxFsTag}\\fad(95,105)}${nextFmt.text}`
        );
        eventCount += 1;
      }

      // Optional 5-Line Mode: Outer Context Lines (-2 and +2), rendered ONLY when safely inside lyricsBox without touching -1/+1
      if (lineCount === 5) {
        const outerHalfH = Math.round(outerFontSize * 0.65);
        const outerGap = 28;

        if (prevFarCue) {
          const prevFarY = prevY - prevBlockHalfH - outerGap - outerHalfH;
          if (prevFarY - outerHalfH >= lb.y + 14) {
            const prevFarFmt = formatContextCueText(prevFarCue.text, outerMaxChars, style.textTransform, 1);
            if (prevFarFmt.text) {
              assLines.push(
                `Dialogue: 0,${startTs},${endTs},OuterLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${prevFarY})\\fad(100,110)}${prevFarFmt.text}`
              );
              eventCount += 1;
            }
          }
        }

        if (nextFarCue) {
          const nextFarY = nextY + nextBlockHalfH + outerGap + outerHalfH;
          if (nextFarY + outerHalfH <= lb.y + lb.height - 14) {
            const nextFarFmt = formatContextCueText(nextFarCue.text, outerMaxChars, style.textTransform, 1);
            if (nextFarFmt.text) {
              assLines.push(
                `Dialogue: 0,${startTs},${endTs},OuterLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${nextFarY})\\fad(100,110)}${nextFarFmt.text}`
              );
              eventCount += 1;
            }
          }
        }
      }

      // Clean instrumental break indicator for long gaps (>= 1.4s) between consecutive cues
      if (nextCue && gapToNext >= 1.4) {
        const gapStart = formatAssTimestamp(cue.endSec);
        const gapEnd = formatAssTimestamp(nextCue.startSec);
        const dotColorTag = `\\1c${style.primaryColor}`;
        assLines.push(
          `Dialogue: 2,${gapStart},${gapEnd},ContextLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${centerY})${dotColorTag}\\alpha&H58&\\fad(140,140)}•   •   •`
        );
        const heldPrev = formatContextCueText(cue.text, ctxMaxChars, style.textTransform, 1);
        const upcomingNext = formatContextCueText(nextCue.text, ctxMaxChars, style.textTransform, 1);
        if (heldPrev.text) {
          const py = Math.max(boxTopSafe, centerY - Math.round(style.fontSize * 1.45));
          assLines.push(
            `Dialogue: 0,${gapStart},${gapEnd},ContextLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${py})\\fad(120,120)}${heldPrev.text}`
          );
        }
        if (upcomingNext.text) {
          const ny = Math.min(boxBottomSafe, centerY + Math.round(style.fontSize * 1.45));
          assLines.push(
            `Dialogue: 0,${gapStart},${gapEnd},ContextLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${ny})\\fad(120,120)}${upcomingNext.text}`
          );
        }
        eventCount += 3;
      }
    }

    // Subtle outro state after final cue
    const lastCue = slicedCues[slicedCues.length - 1]!;
    if (outputDurationSec - lastCue.endSec >= 0.6) {
      const outroStart = formatAssTimestamp(lastCue.endSec);
      const outroEnd = formatAssTimestamp(outputDurationSec);
      const heldLast = formatContextCueText(lastCue.text, ctxMaxChars, style.textTransform, 2);
      if (heldLast.text) {
        const py = Math.max(boxTopSafe, centerY - Math.round(style.fontSize * 1.35));
        assLines.push(
          `Dialogue: 0,${outroStart},${outroEnd},ContextLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${py})\\fad(120,180)}${heldLast.text}`
        );
      }
      assLines.push(
        `Dialogue: 2,${outroStart},${outroEnd},ContextLine,,0,0,0,,{${alignTag}\\pos(${anchorX},${centerY})\\1c${style.primaryColor}\\alpha&H66&\\fad(140,220)}•   •   •`
      );
      eventCount += 2;
    }
  }

  return {
    assContent: `${assLines.join('\n')}\n`,
    cueCount: slicedCues.length,
    wordSynced,
    outputDurationSec,
    hasEvents: eventCount > 0,
    hasLyricsEvents,
    hasMetadataBlock,
    style,
    layout,
  };
}
