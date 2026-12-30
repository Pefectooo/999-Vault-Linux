import { parseLrc, synthesizeWordTimings } from '../utils/lrcParser';
import { computeBaseLrcHash, type LyricSyncCacheEntry } from './lyricSyncTypes';
import { resolveActiveWordTiming } from './lyricSyncPostprocess';
import {
  computeClipLayoutGeometry,
  getClipVideoDimensions,
  type ClipLayoutGeometry,
  type ClipVideoDimensions,
} from './karaokeVideoLayout';
import {
  buildGlowAssColor,
  buildInactiveAssColor,
  buildPendingAssColor,
  cssColorToAssBgrTag,
  cssColorToAssColor,
  resolveKaraokeVideoStyle,
  type InstalledFontEntry,
  type ResolvedKaraokeVideoStyle,
} from './resolveKaraokeVideoStyle';
import type {
  AdaptivePalette,
  ClipVideoAnimationMode,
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
  primaryBgr: string;
  secondaryColor: string;
  pendingBgr: string;
  glowColor: string;
  glowIntensity: number;
  inactiveColor: string;
  inactiveBgr: string;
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
  animationMode: ClipVideoAnimationMode;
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
  wordLeadMs?: number;
  retimeDeltasMs?: Record<number, number> | null;
  aiWordSync?: LyricSyncCacheEntry | null;
  aspect: ClipVideoAspect;
  lineCount?: ClipVideoLineCount;
  animationMode?: ClipVideoAnimationMode | 'match' | null;
  stylePreset: ClipVideoStylePreset;
  activeKaraoke?: Partial<KaraokeConfig> | null;
  adaptivePalette?: Partial<AdaptivePalette> | null;
  coverAccentHex?: string | null;
  liveCssAccentHex?: string | null;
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
  animationMode: ClipVideoAnimationMode;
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

export interface WrapBalancedOptions {
  maxWidthPx?: number;
  maxChars?: number;
  fontSize?: number;
  fontName?: string;
  bold?: boolean;
  transform?: 'none' | 'uppercase' | 'lowercase';
  letterSpacing?: number;
}

const WEAK_LINE_END_WORDS = new Set([
  'a', 'an', 'the', 'my', 'your', 'our', 'his', 'her', 'its', 'their',
  'like', 'in', 'on', 'at', 'of', 'to', 'for', 'with', 'from', 'by',
  'and', 'but', 'or', 'nor', 'so', 'yet', 'than', 'that', 'this',
  "i'm", "it's", "we're", "you're", "don't", "ain't", "gon'", 'be', 'is', 'was',
]);

function estimateCharFactor(ch: string, isCondensed: boolean, isMono: boolean): number {
  if (isMono) return 0.62;
  if (ch === ' ') return isCondensed ? 0.23 : 0.28;
  if (/[ilI1!|.,:;'"`()[\]]/.test(ch)) return isCondensed ? 0.24 : 0.29;
  if (/[mwMWQGOD]/.test(ch)) return isCondensed ? 0.56 : 0.78;
  if (/[A-Z]/.test(ch)) return isCondensed ? 0.45 : 0.64;
  return isCondensed ? 0.41 : 0.53;
}

function estimateTextWidthPx(
  text: string,
  fontSize: number,
  fontName: string,
  bold: boolean,
  letterSpacing: number
): number {
  const lower = (fontName || '').toLowerCase();
  const isCondensed = /anton|narrow|condensed|oswald|bebas/.test(lower);
  const isMono = /mono|courier|consolas|code/.test(lower);
  const boldMult = bold ? 1.05 : 1.0;
  let w = 0;
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    w += estimateCharFactor(chars[i]!, isCondensed, isMono) * fontSize * boldMult;
    if (i < chars.length - 1 && letterSpacing) w += letterSpacing;
  }
  return w;
}

function countOpenAdlibDepth(tokens: string[]): number {
  let depth = 0;
  for (const tok of tokens) {
    for (const ch of tok) {
      if (ch === '(' || ch === '[') depth += 1;
      else if ((ch === ')' || ch === ']') && depth > 0) depth -= 1;
    }
  }
  return depth;
}

/**
 * Calibrated DP balanced line wrapper eliminating 1-word orphans, 2-word stubs,
 * weak trailing connectors, and broken ad-lib pairs — ZERO substring truncation.
 */
export function wrapBalanced(tokens: string[], opts: WrapBalancedOptions = {}): string[][] {
  const cleanTokens = tokens.map((t) => t.trim()).filter(Boolean);
  if (cleanTokens.length === 0) return [];
  if (cleanTokens.length === 1) return [cleanTokens];

  const fontSize = opts.fontSize ?? 58;
  const fontName = opts.fontName ?? 'Liberation Sans Narrow';
  const bold = opts.bold ?? true;
  const letterSpacing = opts.letterSpacing ?? 0;
  const transform = opts.transform ?? 'none';

  const maxChars = opts.maxChars ?? 36;
  const fallbackWidthPx = Math.max(
    240,
    estimateTextWidthPx('H'.repeat(maxChars), fontSize, fontName, bold, letterSpacing)
  );
  const maxWidthPx = Math.max(180, opts.maxWidthPx ?? fallbackWidthPx);

  const measureRange = (start: number, end: number): number => {
    const raw = cleanTokens.slice(start, end).join(' ');
    const display = applyTextTransform(raw, transform);
    return estimateTextWidthPx(display, fontSize, fontName, bold, letterSpacing);
  };

  const n = cleanTokens.length;
  const totalW = measureRange(0, n);
  if (totalW <= maxWidthPx) {
    return [cleanTokens];
  }

  // Try balanced partitions with 2..4 rows, picking the lowest-cost natural split
  const minRows = Math.max(2, Math.ceil(totalW / maxWidthPx));
  const maxRows = Math.min(n, Math.max(minRows + 1, 4));
  let bestRows: string[][] | null = null;
  let bestCost = Number.POSITIVE_INFINITY;

  const evaluateRows = (indices: number[]): void => {
    const rowCount = indices.length - 1;
    const widths: number[] = [];
    for (let r = 0; r < rowCount; r++) {
      widths.push(measureRange(indices[r]!, indices[r + 1]!));
    }
    const maxObservedW = Math.max(...widths);
    // Reject overflowing multi-word rows unless nothing else fits
    const overflowPenalty = widths.reduce((acc, rw, r) => {
      const wordsInRow = indices[r + 1]! - indices[r]!;
      if (wordsInRow > 1 && rw > maxWidthPx) {
        return acc + 18000 + (rw - maxWidthPx) * 40;
      }
      return acc;
    }, 0);

    const meanW = widths.reduce((a, b) => a + b, 0) / rowCount;
    let cost = overflowPenalty + rowCount * 1500 + (maxObservedW > maxWidthPx * 1.08 ? 8000 : 0);

    for (let r = 0; r < rowCount; r++) {
      const a = indices[r]!;
      const b = indices[r + 1]!;
      const rowToks = cleanTokens.slice(a, b);
      const rowText = rowToks.join(' ');
      const rw = widths[r]!;
      const diffRatio = (rw - meanW) / Math.max(1, maxWidthPx);
      cost += diffRatio * diffRatio * 2200;

      if (r < rowCount - 1) {
        const lastTok = rowToks[rowToks.length - 1] ?? '';
        const bareLast = lastTok.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
        if (WEAK_LINE_END_WORDS.has(bareLast)) {
          cost += 1400;
        }
        if (/[,;:!?—–…]$|\.\.\.$/.test(lastTok)) {
          cost -= 950;
        }
        if (countOpenAdlibDepth(rowToks) > 0) {
          cost += 2200;
        }
      } else {
        // Last row orphan / stub guards
        if (rowToks.length === 1) {
          cost += 5200;
        } else if (rowToks.length === 2 && (rowText.length <= 11 || rw < maxWidthPx * 0.36)) {
          cost += 3200;
        }
      }
    }

    if (cost < bestCost) {
      bestCost = cost;
      bestRows = [];
      for (let r = 0; r < rowCount; r++) {
        bestRows.push(cleanTokens.slice(indices[r]!, indices[r + 1]!));
      }
    }
  };

  if (n <= 24) {
    // Fast exact DP over (rowIdx, endTokenIdx) for crisp optimal breaks on all typical bars
    for (let targetRows = minRows; targetRows <= maxRows; targetRows++) {
      const dp: Array<Array<{ cost: number; prev: number } | null>> = Array.from(
        { length: targetRows + 1 },
        () => Array(n + 1).fill(null)
      );
      dp[0]![0] = { cost: 0, prev: -1 };
      const idealW = totalW / targetRows;

      for (let r = 1; r <= targetRows; r++) {
        for (let j = r; j <= n - (targetRows - r); j++) {
          for (let i = r - 1; i < j; i++) {
            const prevState = dp[r - 1]![i];
            if (!prevState) continue;
            const rw = measureRange(i, j);
            const rowToks = cleanTokens.slice(i, j);
            const wordsInRow = j - i;
            let stepCost = prevState.cost;
            if (wordsInRow > 1 && rw > maxWidthPx) {
              stepCost += 18000 + (rw - maxWidthPx) * 40;
            }
            const diffRatio = (rw - idealW) / Math.max(1, maxWidthPx);
            stepCost += diffRatio * diffRatio * 2200;
            if (r < targetRows) {
              const lastTok = rowToks[rowToks.length - 1] ?? '';
              const bareLast = lastTok.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
              if (WEAK_LINE_END_WORDS.has(bareLast)) stepCost += 1400;
              if (/[,;:!?—–…]$|\.\.\.$/.test(lastTok)) stepCost -= 950;
              if (countOpenAdlibDepth(rowToks) > 0) stepCost += 2200;
            } else {
              const rowText = rowToks.join(' ');
              if (rowToks.length === 1) stepCost += 5200;
              else if (rowToks.length === 2 && (rowText.length <= 11 || rw < maxWidthPx * 0.36)) {
                stepCost += 3200;
              }
            }
            const existing = dp[r]![j];
            if (!existing || stepCost < existing.cost) {
              dp[r]![j] = { cost: stepCost, prev: i };
            }
          }
        }
      }

      const finalState = dp[targetRows]![n];
      if (!finalState) continue;
      const breaks: number[] = [n];
      let cur = n;
      for (let r = targetRows; r >= 1; r--) {
        cur = dp[r]![cur]!.prev;
        breaks.unshift(cur);
      }
      evaluateRows(breaks);
    }
  }

  if (bestRows) return bestRows;

  // Greedy fallback for extraordinarily long lines (> 24 tokens)
  const out: string[][] = [];
  let row: string[] = [];
  for (const tok of cleanTokens) {
    const cand = [...row, tok];
    const candW = estimateTextWidthPx(applyTextTransform(cand.join(' '), transform), fontSize, fontName, bold, letterSpacing);
    if (row.length > 0 && candW > maxWidthPx) {
      out.push(row);
      row = [tok];
    } else {
      row = cand;
    }
  }
  if (row.length > 0) out.push(row);
  return out;
}

export function wrapLyricLine(
  text: string,
  maxChars: number,
  styleOpts?: Omit<WrapBalancedOptions, 'maxChars'>
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [clean];
  return wrapBalanced(words, { maxChars, ...styleOpts }).map((r) => r.join(' '));
}

function truncateHeaderText(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(4, maxChars - 1)).trimEnd()}…`;
}

export function resolveClipKaraokeStyle(options: {
  preset: ClipVideoStylePreset;
  aspect: ClipVideoAspect;
  lineCount?: ClipVideoLineCount;
  animationMode?: ClipVideoAnimationMode | 'match' | null;
  activeKaraoke?: Partial<KaraokeConfig> | null;
  adaptivePalette?: Partial<AdaptivePalette> | null;
  coverAccentHex?: string | null;
  liveCssAccentHex?: string | null;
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
    liveCssAccentHex: options.liveCssAccentHex,
    themeAccentHex: options.themeAccentHex,
    installedFonts: options.installedFonts,
    installedFontFiles: options.installedFontFiles,
    lineCount,
    animationModeOverride: options.animationMode,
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
    primaryBgr: cssColorToAssBgrTag(resolved.activeColorHex, '#A855F7'),
    secondaryColor: buildPendingAssColor(resolved.inactiveColorHex, resolved.activeColorHex),
    pendingBgr: cssColorToAssBgrTag(resolved.pendingColorHex, '#C4CDD9'),
    glowColor: buildGlowAssColor(resolved.glowColorHex, resolved.glowIntensity),
    glowIntensity: resolved.glowIntensity,
    inactiveColor: buildInactiveAssColor(resolved.inactiveColorHex, 0.48),
    inactiveBgr: cssColorToAssBgrTag(resolved.inactiveColorHex, '#CBD5E1'),
    outerInactiveColor: buildInactiveAssColor(resolved.inactiveColorHex, 0.26),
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
    animationMode: resolved.animationMode,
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
  speechEndSec?: number;
  aiAligned?: boolean;
  text: string;
  words: ClipCueWord[];
}

function partitionWordsIntoRows(
  words: Array<ClipCueWord & { display: string }>,
  maxChars: number,
  wrapOpts?: Omit<WrapBalancedOptions, 'maxChars'>
): Array<Array<ClipCueWord & { display: string }>> {
  if (words.length <= 1) return words.length === 1 ? [words] : [];
  const rowTexts = wrapBalanced(
    words.map((w) => w.display),
    { maxChars, ...wrapOpts }
  );
  const rows: Array<Array<ClipCueWord & { display: string }>> = [];
  let cursor = 0;
  for (const r of rowTexts) {
    const slice = words.slice(cursor, cursor + r.length);
    if (slice.length > 0) rows.push(slice);
    cursor += r.length;
  }
  if (cursor < words.length) {
    if (rows.length > 0) rows[rows.length - 1]!.push(...words.slice(cursor));
    else rows.push(words.slice(cursor));
  }
  return rows;
}

/**
 * Compiles the active cue text according to the active Fullscreen Karaoke animation mode
 * (`verse`, `word`, `pop`, `letter`, `fill`, `spotlight`, `bounce`).
 * All word/char transition timings are strictly clamped >= 0ms and capped for 60fps libass fluidity.
 */
function buildActiveModePayload(params: {
  mode: ClipVideoAnimationMode;
  words: ClipCueWord[];
  cueStartSec: number;
  cueEndSec: number;
  cueVisualEndSec: number;
  moveDurMs: number;
  maxChars: number;
  wrapOpts?: Omit<WrapBalancedOptions, 'maxChars'>;
  transform: 'none' | 'uppercase' | 'lowercase';
  primaryBgr: string;
  pendingBgr: string;
}): {
  activeText: string;
  plainWrappedText: string;
  rowCount: number;
  entryTags: string;
  glowEntryTags: string;
} {
  const {
    mode,
    words,
    cueStartSec,
    cueEndSec,
    cueVisualEndSec,
    moveDurMs,
    maxChars,
    wrapOpts,
    transform,
    primaryBgr,
    pendingBgr,
  } = params;

  const transformed = words
    .map((w) => ({
      ...w,
      display: escapeAssText(applyTextTransform(w.text, transform)),
    }))
    .filter((w) => w.display.length > 0);

  if (transformed.length === 0) {
    return { activeText: '', plainWrappedText: '', rowCount: 0, entryTags: '', glowEntryTags: '' };
  }

  const rows = partitionWordsIntoRows(transformed, maxChars, { ...wrapOpts, transform: 'none' });
  const plainRows = rows.map((r) => r.map((w) => w.display).join(' '));
  const plainWrappedText = plainRows.join('\\N');
  const cueDurMs = Math.max(80, Math.round((cueEndSec - cueStartSec) * 1000));
  const visDurMs = Math.max(cueDurMs, Math.round((cueVisualEndSec - cueStartSec) * 1000));

  // Mode 1: FILL — smooth continuous horizontal \kf liquid wipe
  if (mode === 'fill') {
    let cursorSec = cueStartSec;
    const renderedRows = rows.map((r) => {
      const parts: string[] = [];
      for (let i = 0; i < r.length; i++) {
        const w = r[i]!;
        const wStart = Math.max(cueStartSec, Math.min(cueEndSec, w.startSec));
        const wEnd = Math.max(wStart, Math.min(cueEndSec, w.endSec));
        const gapCs = Math.round((wStart - cursorSec) * 100);
        if (gapCs >= 4) parts.push(`{\\k${gapCs}}`);
        const durCs = Math.max(1, Math.round((wEnd - wStart) * 100));
        const space = i < r.length - 1 ? ' ' : '';
        parts.push(`{\\kf${durCs}}${w.display}${space}`);
        cursorSec = Math.max(cursorSec, wEnd);
      }
      return parts.join('');
    });
    const entryTags = `\\fscx96\\fscy96\\t(0,${moveDurMs},\\fscx100\\fscy100)`;
    return {
      activeText: renderedRows.join('\\N'),
      plainWrappedText,
      rowCount: rows.length,
      entryTags,
      glowEntryTags: entryTags,
    };
  }

  // Mode 2: VERSE — calm, cinematic whole-line luminous crossfade + gentle glow bloom
  if (mode === 'verse') {
    const rampMs = Math.max(80, Math.min(moveDurMs, Math.round(visDurMs * 0.35)));
    const entryTags = `\\1c${pendingBgr}\\fscx95\\fscy95\\t(0,${rampMs},\\1c${primaryBgr}\\fscx100\\fscy100)`;
    const glowEntryTags = `\\fscx95\\fscy95\\t(0,${rampMs},\\fscx102\\fscy102)`;
    return {
      activeText: plainWrappedText,
      plainWrappedText,
      rowCount: rows.length,
      entryTags,
      glowEntryTags,
    };
  }

  // Mode 3: LETTER — smooth progressive character-by-character cascade (capped cleanly for 60fps performance)
  if (mode === 'letter') {
    const totalChars = plainRows.reduce((acc, r) => acc + Array.from(r).length, 0);
    // Safety cap for unusually huge cues (>140 chars): fall back to smooth \kf sweep so libass stays 60fps fast
    if (totalChars > 140) {
      const totalCs = Math.max(10, Math.round(cueDurMs / 10));
      const entryTags = `\\fscx96\\fscy96\\t(0,${moveDurMs},\\fscx100\\fscy100)`;
      return {
        activeText: `{\\kf${totalCs}}${plainWrappedText}`,
        plainWrappedText,
        rowCount: rows.length,
        entryTags,
        glowEntryTags: entryTags,
      };
    }

    const chunkSize = totalChars > 76 ? 2 : 1;
    let charIdx = 0;
    const totalVisible = Math.max(1, totalChars);
    const renderedRows = plainRows.map((rowStr) => {
      const chars = Array.from(rowStr);
      const parts: string[] = [];
      for (let i = 0; i < chars.length; i += chunkSize) {
        const chunk = chars.slice(i, i + chunkSize).join('');
        const tStart = Math.max(0, Math.round((charIdx / totalVisible) * cueDurMs));
        const tEnd = Math.max(tStart + 35, Math.min(visDurMs, tStart + 85));
        if (chunk.trim().length === 0) {
          parts.push(chunk);
        } else {
          parts.push(`{\\1c${pendingBgr}\\t(${tStart},${tEnd},\\1c${primaryBgr})}${chunk}`);
        }
        charIdx += chunk.length;
      }
      return parts.join('');
    });
    const entryTags = `\\fscx96\\fscy96\\t(0,${moveDurMs},\\fscx100\\fscy100)`;
    return {
      activeText: renderedRows.join('\\N'),
      plainWrappedText,
      rowCount: rows.length,
      entryTags,
      glowEntryTags: entryTags,
    };
  }

  // Modes 4–7: POP, WORD, SPOTLIGHT, BOUNCE — word-synced progressive activation + distinct motion signature
  const renderedWordRows = rows.map((r) => {
    const parts: string[] = [];
    for (let i = 0; i < r.length; i++) {
      const w = r[i]!;
      const ws = Math.max(0, Math.round((w.startSec - cueStartSec) * 1000));
      const weRaw = Math.max(ws + 45, Math.round((w.endSec - cueStartSec) * 1000));
      const rampEnd = Math.min(visDurMs, ws + Math.min(95, Math.max(45, weRaw - ws)));
      const space = i < r.length - 1 ? ' ' : '';

      if (mode === 'word') {
        const popPeak = Math.min(visDurMs, ws + 85);
        const popSettle = Math.min(visDurMs, popPeak + 95);
        parts.push(
          `{\\1c${pendingBgr}\\t(${ws},${popPeak},\\1c${primaryBgr}\\fscx105\\fscy105)\\t(${popPeak},${popSettle},\\fscx100\\fscy100)}${w.display}${space}`
        );
      } else if (mode === 'bounce') {
        const bUp = Math.min(visDurMs, ws + 75);
        const bSettle = Math.min(visDurMs, bUp + 95);
        parts.push(
          `{\\1c${pendingBgr}\\t(${ws},${bUp},\\1c${primaryBgr}\\fscx104\\fscy108)\\t(${bUp},${bSettle},\\fscx100\\fscy100)}${w.display}${space}`
        );
      } else {
        // 'pop' & 'spotlight': crisp clean pending -> active neon accent illumination per word
        parts.push(`{\\1c${pendingBgr}\\t(${ws},${rampEnd},\\1c${primaryBgr})}${w.display}${space}`);
      }
    }
    return parts.join('');
  });

  if (mode === 'pop') {
    const p1 = Math.max(45, Math.min(110, Math.round(moveDurMs * 0.5)));
    const p2 = Math.max(p1 + 45, Math.min(220, moveDurMs));
    const entryTags = `\\fscx92\\fscy92\\t(0,${p1},\\fscx106\\fscy106)\\t(${p1},${p2},\\fscx100\\fscy100)`;
    const glowEntryTags = `\\fscx92\\fscy92\\t(0,${p1},\\fscx108\\fscy108)\\t(${p1},${p2},\\fscx100\\fscy100)`;
    return {
      activeText: renderedWordRows.join('\\N'),
      plainWrappedText,
      rowCount: rows.length,
      entryTags,
      glowEntryTags,
    };
  }

  if (mode === 'bounce') {
    const b1 = Math.max(45, Math.min(95, Math.round(moveDurMs * 0.42)));
    const b2 = Math.max(b1 + 45, Math.min(175, Math.round(moveDurMs * 0.78)));
    const b3 = Math.max(b2 + 35, Math.min(240, moveDurMs));
    const entryTags = `\\fscx95\\fscy104\\t(0,${b1},\\fscx106\\fscy94)\\t(${b1},${b2},\\fscx98\\fscy104)\\t(${b2},${b3},\\fscx100\\fscy100)`;
    const glowEntryTags = `\\fscx95\\fscy104\\t(0,${b1},\\fscx106\\fscy95)\\t(${b1},${b3},\\fscx100\\fscy100)`;
    return {
      activeText: renderedWordRows.join('\\N'),
      plainWrappedText,
      rowCount: rows.length,
      entryTags,
      glowEntryTags,
    };
  }

  if (mode === 'spotlight') {
    const entryTags = `\\fscx95\\fscy95\\t(0,${moveDurMs},\\fscx102\\fscy102)`;
    const glowEntryTags = `\\fscx95\\fscy95\\t(0,${moveDurMs},\\fscx104\\fscy104)`;
    return {
      activeText: renderedWordRows.join('\\N'),
      plainWrappedText,
      rowCount: rows.length,
      entryTags,
      glowEntryTags,
    };
  }

  // 'word'
  const entryTags = `\\fscx96\\fscy96\\t(0,${moveDurMs},\\fscx100\\fscy100)`;
  return {
    activeText: renderedWordRows.join('\\N'),
    plainWrappedText,
    rowCount: rows.length,
    entryTags,
    glowEntryTags: entryTags,
  };
}

/**
 * Wraps context / outer dimmed lines with ZERO substring/ellipsis truncation!
 * Long lines wrap cleanly and gently scale down (`fontScale`) so every word remains 100% intact.
 */
function formatContextCueTextNoTruncate(
  text: string,
  maxChars: number,
  transform: 'none' | 'uppercase' | 'lowercase',
  wrapOpts?: Omit<WrapBalancedOptions, 'maxChars'>
): { text: string; rows: number; fontScale: number } {
  const clean = escapeAssText(applyTextTransform(text, transform));
  if (!clean) return { text: '', rows: 0, fontScale: 1 };
  const wrapped = wrapLyricLine(clean, maxChars, { ...wrapOpts, transform: 'none' });
  const rows = wrapped.length;
  const fontScale = rows >= 3 ? 0.86 : rows === 2 ? 0.92 : 1.0;
  return {
    text: wrapped.join('\\N'),
    rows,
    fontScale,
  };
}

function buildMetadataRows(
  metadata: ClipTrackMetadata | null | undefined,
  fallbackEra?: string | null
): Array<{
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
    rows.push({ label: 'PRODUCERS', value: prodList.slice(0, 4).join(', ') });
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
  const timingOffsetMs = (options.timingOffsetMs ?? 0) || 0;
  const timingOffsetSec = timingOffsetMs / 1000;
  const wordLeadMs = (options.wordLeadMs ?? 0) || 0;
  const retimeDeltasMs = options.retimeDeltasMs ?? null;
  const lineCount: ClipVideoLineCount = options.lineCount === 5 ? 5 : 3;

  const rawClipDurSec = endSec - startSec;
  const outputDurationSec = rawClipDurSec / playbackRate;

  // Slice lyric cues first so we know accurately whether lyrics exist inside [startSec, endSec]
  const slicedCues: SlicedLyricCue[] = [];
  let wordSynced = false;

  if (options.includeLyrics && options.rawLrc && options.rawLrc.trim().length > 0) {
    const parsed = parseLrc(options.rawLrc, 'sidecar');
    wordSynced = parsed.wordSynced;
    const lrcOffsetMs = parsed.offsetMs || 0;
    const lrcOffsetSec = lrcOffsetMs / 1000;

    // Validate AI Word-Sync cache match by base text-only lrcHash (or lineIndex fallback if empty hash)
    const baseLrcHash = parsed.lines.length > 0 ? computeBaseLrcHash(parsed.lines) : null;
    const aiCacheValid =
      Boolean(options.aiWordSync) &&
      Array.isArray(options.aiWordSync!.lines) &&
      options.aiWordSync!.lines.length > 0 &&
      (!options.aiWordSync!.lrcHash || !baseLrcHash || options.aiWordSync!.lrcHash === baseLrcHash);
    const aiByLineIdx = new Map(
      aiCacheValid ? options.aiWordSync!.lines.map((ln) => [ln.lineIndex, ln]) : []
    );

    if (parsed.synced && parsed.lines.length > 0) {
      for (let lineIdx = 0; lineIdx < parsed.lines.length; lineIdx++) {
        const line = parsed.lines[lineIdx]!;
        const cleanText = line.text.trim();
        if (!cleanText) continue;

        const aiLine = aiByLineIdx.get(lineIdx);
        const retimeDeltaMs = retimeDeltasMs?.[lineIdx] ?? 0;

        if (aiLine && aiLine.source !== 'skipped_nonvocal' && aiLine.words.length > 0) {
          const mapped = resolveActiveWordTiming(aiLine, {
            globalOffsetMs: lrcOffsetMs + timingOffsetMs,
            wordLeadMs,
            retimeDeltaMs,
            clipStartSourceMs: startSec * 1000,
            playbackRate,
            isWallClock: true,
          });
          // Source bounds check before clipping to avoid dropping lines or overflowing duration
          const rawAbsStartSec = (aiLine.startMs + lrcOffsetMs + timingOffsetMs + retimeDeltaMs) / 1000;
          const rawAbsEndSec = Math.max(
            rawAbsStartSec + 0.25,
            (aiLine.endMs + lrcOffsetMs + timingOffsetMs + retimeDeltaMs) / 1000
          );
          if (rawAbsEndSec <= startSec + 0.03 || rawAbsStartSec >= endSec - 0.03) continue;

          const clippedStart = Math.max(0, Math.min(outputDurationSec, mapped.startMs / 1000));
          const clippedEnd = Math.max(
            clippedStart,
            Math.min(outputDurationSec, (rawAbsEndSec - startSec) / playbackRate)
          );
          if (clippedEnd - clippedStart < 0.08) continue;

          const clippedSpeechEnd = Math.max(
            clippedStart,
            Math.min(clippedEnd, mapped.speechEndMs / 1000)
          );

          const mappedWords: ClipCueWord[] = mapped.words.map((w) => {
            const ws = Math.max(0, Math.min(clippedEnd, w.startMs / 1000));
            const we = Math.max(ws, Math.min(clippedEnd, w.endMs / 1000));
            return { text: w.text, startSec: ws, endSec: we };
          });

          wordSynced = true;
          slicedCues.push({
            startSec: clippedStart,
            endSec: clippedEnd,
            speechEndSec: clippedSpeechEnd,
            aiAligned: true,
            text: cleanText,
            words: mappedWords,
          });
          continue;
        }

        const absStartSec = line.startMs / 1000 + lrcOffsetSec + timingOffsetSec + retimeDeltaMs / 1000;
        const absEndSec = Math.max(
          absStartSec + 0.25,
          line.endMs / 1000 + lrcOffsetSec + timingOffsetSec + retimeDeltaMs / 1000
        );

        if (absEndSec <= startSec + 0.03 || absStartSec >= endSec - 0.03) continue;

        const clippedStart = Math.max(0, (absStartSec - startSec) / playbackRate);
        const clippedEnd = Math.min(outputDurationSec, (absEndSec - startSec) / playbackRate);
        if (clippedEnd - clippedStart < 0.08) continue;

        const rawWords: LyricWord[] =
          line.words && line.words.length > 0 ? line.words : synthesizeWordTimings(line, false);

        const mappedWords: ClipCueWord[] = rawWords.map((w) => {
          const wAbsStart = w.startMs / 1000 + lrcOffsetSec + timingOffsetSec + retimeDeltaMs / 1000;
          const wAbsEnd = Math.max(
            wAbsStart + 0.04,
            w.endMs / 1000 + lrcOffsetSec + timingOffsetSec + retimeDeltaMs / 1000
          );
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
    animationMode: options.animationMode,
    activeKaraoke: options.activeKaraoke,
    adaptivePalette: options.adaptivePalette,
    coverAccentHex: options.coverAccentHex,
    liveCssAccentHex: options.liveCssAccentHex,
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
  const headerSubColor = cssColorToAssColor('#CBD5E1', 0.8);
  const headerBadgeColor = cssColorToAssColor(style.accentHex, 0.96, '#A855F7');
  const metaLabelColor = cssColorToAssColor('#94A3B8', 0.74);
  const metaValueColor = cssColorToAssColor('#F1F5F9', 0.92);
  const spectrumLabelColor = cssColorToAssColor('#CBD5E1', 0.68);
  const spectrumActiveColor = cssColorToAssColor(style.accentHex, 0.88, '#A855F7');
  const headerOutline = cssColorToAssColor('#08090F', 0.84);
  const headerShadow = cssColorToAssColor('#000000', 0.52);

  const adjacentFontSize = Math.round(
    layout.baseAdjacentFontSize * (style.fontSize / Math.max(1, layout.baseActiveFontSize))
  );
  const outerFontSize = Math.round(
    layout.baseOuterFontSize * (style.fontSize / Math.max(1, layout.baseActiveFontSize))
  );

  const headerTitleSize =
    options.aspect === '16:9' ? (hasLyricsEvents ? 36 : 48) : options.aspect === '9:16' ? 40 : 34;
  const headerSubSize =
    options.aspect === '16:9' ? (hasLyricsEvents ? 20 : 28) : options.aspect === '9:16' ? 24 : 21;
  const headerBadgeSize =
    options.aspect === '16:9' ? 16 : options.aspect === '9:16' ? 18 : 16;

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
    `Style: MetaLabel,${uiFontName},16,${metaLabelColor},${metaLabelColor},${headerOutline},${transparentBack},-1,0,0,0,100,100,1.2,0,1,1.0,0.0,7,48,48,36,1`,
    `Style: MetaValue,${uiFontName},20,${metaValueColor},${metaValueColor},${headerOutline},${headerShadow},0,0,0,0,100,100,0.2,0,1,1.2,1.0,7,48,48,36,1`,
    `Style: SpectrumLabel,${uiFontName},14,${spectrumLabelColor},${spectrumLabelColor},${headerOutline},${transparentBack},-1,0,0,0,100,100,1.6,0,1,1.0,0.0,7,32,32,24,1`,
    `Style: SpectrumActive,${uiFontName},13,${spectrumActiveColor},${spectrumActiveColor},${headerOutline},${transparentBack},-1,0,0,0,100,100,1.4,0,1,1.0,0.0,9,32,32,24,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  let eventCount = 0;
  const fullStartTs = formatAssTimestamp(0);
  const fullEndTs = formatAssTimestamp(outputDurationSec);

  // 1. Clean non-clickable Track Header strictly inside layout.headerBox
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
    const subRaw =
      albumPart && albumPart.toLowerCase() !== (options.trackTitle || '').toLowerCase()
        ? `${artistPart}  •  ${albumPart}`
        : artistPart;
    const subText = truncateHeaderText(subRaw, Math.round(layout.headerTitleMaxChars * 1.65));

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
    const titleBlockH =
      titleLines.length > 1 ? Math.round(headerTitleSize * 2.15) : Math.round(headerTitleSize * 1.18);
    const subY = Math.min(hb.y + hb.height - 46, titleY + titleBlockH + 6);
    const badgeY = Math.min(hb.y + hb.height - 22, subY + Math.round(headerSubSize * 1.4) + 8);

    assLines.push(
      `Dialogue: 3,${fullStartTs},${fullEndTs},HeaderTitle,,0,0,0,,{\\q2${anTag}\\pos(${anchorX},${titleY})\\fad(160,200)}${cleanTitle}`
    );
    assLines.push(
      `Dialogue: 3,${fullStartTs},${fullEndTs},HeaderSub,,0,0,0,,{\\q2${anTag}\\pos(${anchorX},${subY})\\fad(200,200)}${subText}`
    );
    eventCount += 2;

    if (badgeLine) {
      assLines.push(
        `Dialogue: 3,${fullStartTs},${fullEndTs},HeaderBadge,,0,0,0,,{\\q2${anTag}\\pos(${anchorX},${badgeY})\\fad(220,200)}${badgeLine}`
      );
      eventCount += 1;
    }
  }

  // 2. Pinned "LIVE SPECTRUM" + "ACTIVE" header strictly inside layout.spectrumLabelBox (above spectrumBarsBox)
  if (showSpectrum && layout.spectrumLabelBox) {
    const sl = layout.spectrumLabelBox;
    assLines.push(
      `Dialogue: 3,${fullStartTs},${fullEndTs},SpectrumLabel,,0,0,0,,{\\q2\\an7\\pos(${sl.x},${sl.y + 2})\\fad(180,200)}LIVE SPECTRUM`
    );
    assLines.push(
      `Dialogue: 3,${fullStartTs},${fullEndTs},SpectrumActive,,0,0,0,,{\\q2\\an9\\pos(${sl.x + sl.width},${sl.y + 2})\\fad(180,200)}ACTIVE`
    );
    eventCount += 2;
  }

  // 3. Readable Two-Column Metadata Block on 16:9 (16px muted labels, 20px crisp values, zero truncation)
  if (hasMetadataBlock && layout.metadataBox && metadataRows.length > 0) {
    const mb = layout.metadataBox;
    const isCentered = layout.headerAlign === 'center';
    const rowStep = Math.min(58, Math.floor(mb.height / Math.max(1, metadataRows.length)));

    if (isCentered) {
      const anchorX = Math.round(mb.x + mb.width / 2);
      metadataRows.forEach((row, idx) => {
        const y = mb.y + idx * rowStep;
        const valWrapped = wrapLyricLine(escapeAssText(row.value), 44).slice(0, 2).join('\\N');
        assLines.push(
          `Dialogue: 3,${fullStartTs},${fullEndTs},MetaLabel,,0,0,0,,{\\q2\\an8\\pos(${anchorX},${y})\\fad(200,200)}${escapeAssText(row.label)}`
        );
        assLines.push(
          `Dialogue: 3,${fullStartTs},${fullEndTs},MetaValue,,0,0,0,,{\\q2\\an8\\pos(${anchorX},${y + 20})\\fad(200,200)}${valWrapped}`
        );
        eventCount += 2;
      });
    } else {
      const labelX = mb.x;
      const valueX = mb.x + 132;
      metadataRows.forEach((row, idx) => {
        const y = mb.y + idx * rowStep;
        const valLines = wrapLyricLine(escapeAssText(row.value), 26).slice(0, 2);
        assLines.push(
          `Dialogue: 3,${fullStartTs},${fullEndTs},MetaLabel,,0,0,0,,{\\q2\\an7\\pos(${labelX},${y + 3})\\fad(200,200)}${escapeAssText(row.label)}`
        );
        assLines.push(
          `Dialogue: 3,${fullStartTs},${fullEndTs},MetaValue,,0,0,0,,{\\q2\\an7\\pos(${valueX},${y})\\fad(200,200)}${valLines.join('\\N')}`
        );
        eventCount += 2;
      });
    }
  }

  // 4. Multi-Line Karaoke Stack (3 Lines default, or 5 Lines) with smooth \move gliding & mode parity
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
    const boxTopSafe = lb.y + 32;
    const boxBottomSafe = lb.y + lb.height - 32;

    // Calibrated width-aware wrap metrics aligned with exact lyricsBox geometry & resolved font
    const activeWrapOpts: Omit<WrapBalancedOptions, 'maxChars'> = {
      maxWidthPx: Math.max(260, lb.width - 72),
      fontSize: style.fontSize,
      fontName: style.fontName,
      bold: style.bold,
      letterSpacing: style.letterSpacing,
    };
    const ctxWrapOpts: Omit<WrapBalancedOptions, 'maxChars'> = {
      maxWidthPx: Math.max(260, lb.width - 64),
      fontSize: adjacentFontSize,
      fontName: style.fontName,
      bold: false,
      letterSpacing: style.letterSpacing * 0.55,
    };
    const outerWrapOpts: Omit<WrapBalancedOptions, 'maxChars'> = {
      maxWidthPx: Math.max(260, lb.width - 48),
      fontSize: outerFontSize,
      fontName: style.fontName,
      bold: false,
      letterSpacing: style.letterSpacing * 0.4,
    };

    const ctxMaxChars = Math.max(22, Math.round(style.maxCharsPerLine * 1.18));
    const outerMaxChars = Math.max(26, Math.round(style.maxCharsPerLine * 1.32));
    const isSpotlight = style.animationMode === 'spotlight';
    const ctxModeTag = isSpotlight ? '\\blur2.5\\alpha&H98&' : '';
    const outerModeTag = isSpotlight ? '\\blur3.2\\alpha&HC4&' : '';

    // Subtle instrumental intro before first cue
    const firstCue = slicedCues[0]!;
    if (firstCue.startSec >= 0.45) {
      const introStart = formatAssTimestamp(0);
      const introEnd = formatAssTimestamp(firstCue.startSec);
      const dotColorTag = `\\1c${style.primaryBgr}`;
      assLines.push(
        `Dialogue: 2,${introStart},${introEnd},ContextLine,,0,0,0,,{\\q2${alignTag}\\pos(${anchorX},${centerY})${dotColorTag}\\alpha&H58&\\fad(120,160)}•   •   •`
      );
      const firstPreview = formatContextCueTextNoTruncate(
        firstCue.text,
        ctxMaxChars,
        style.textTransform,
        ctxWrapOpts
      );
      if (firstPreview.text) {
        const previewY = Math.min(boxBottomSafe, centerY + Math.round(style.fontSize * 1.65));
        const previewFs = Math.max(22, Math.round(adjacentFontSize * firstPreview.fontScale));
        assLines.push(
          `Dialogue: 0,${introStart},${introEnd},ContextLine,,0,0,0,,{\\q2${alignTag}\\pos(${anchorX},${previewY})\\fs${previewFs}${ctxModeTag}\\fad(140,120)}${firstPreview.text}`
        );
      }
      eventCount += 2;
    }

    // Track previous cue's computed vertical slots so every transition glides smoothly via \move!
    let lastPrevY = Math.max(boxTopSafe + 24, centerY - 132);
    let lastNextY = Math.min(boxBottomSafe - 24, centerY + 132);
    let lastPrevFarY = Math.max(boxTopSafe + 18, lastPrevY - 96);
    let lastNextFarY = Math.min(boxBottomSafe - 18, lastNextY + 96);

    for (let i = 0; i < slicedCues.length; i++) {
      const cue = slicedCues[i]!;
      const nextCue = slicedCues[i + 1] ?? null;
      const prevCue = i > 0 ? slicedCues[i - 1]! : null;
      const prevFarCue = lineCount === 5 && i > 1 ? slicedCues[i - 2]! : null;
      const nextFarCue = lineCount === 5 && i + 2 < slicedCues.length ? slicedCues[i + 2]! : null;
      const outgoingCue =
        lineCount === 5
          ? i > 2
            ? slicedCues[i - 3]!
            : null
          : i > 1
            ? slicedCues[i - 2]!
            : null;

      const gapToNext = nextCue ? nextCue.startSec - cue.endSec : 0;
      const visualEndSec = nextCue && gapToNext > 0 && gapToNext < 1.4 ? nextCue.startSec : cue.endSec;
      const cueVisualDurMs = Math.max(100, Math.round((visualEndSec - cue.startSec) * 1000));

      // Clamp transition glide duration <= 35% of short double-time cues (never overlaps next switch!)
      const moveDurMs = Math.max(55, Math.min(240, Math.round(cueVisualDurMs * 0.32)));

      const startTs = formatAssTimestamp(cue.startSec);
      const endTs = formatAssTimestamp(visualEndSec);

      const activePayload = buildActiveModePayload({
        mode: style.animationMode,
        words: cue.words,
        cueStartSec: cue.startSec,
        cueEndSec: cue.endSec,
        cueVisualEndSec: visualEndSec,
        moveDurMs,
        maxChars: style.maxCharsPerLine,
        wrapOpts: activeWrapOpts,
        transform: style.textTransform,
        primaryBgr: style.primaryBgr,
        pendingBgr: style.pendingBgr,
      });
      if (!activePayload.activeText) continue;

      // Dynamic anti-overlap font shrink & vertical slot offsets for multi-row cues
      const shrinkFactor =
        activePayload.rowCount >= 3 ? 0.82 : activePayload.rowCount === 2 ? 0.88 : 1.0;
      const effActiveSize = Math.max(30, Math.round(style.fontSize * shrinkFactor));
      const activeLineHeightPx = Math.round(effActiveSize * 1.18);
      const activeBlockHalfH = Math.round((activeLineHeightPx * activePayload.rowCount) / 2);

      const prevFmt = prevCue
        ? formatContextCueTextNoTruncate(prevCue.text, ctxMaxChars, style.textTransform, ctxWrapOpts)
        : null;
      const nextFmt = nextCue
        ? formatContextCueTextNoTruncate(nextCue.text, ctxMaxChars, style.textTransform, ctxWrapOpts)
        : null;

      const prevFontSize = Math.max(
        22,
        Math.round(adjacentFontSize * (prevFmt?.fontScale ?? 1) * (activePayload.rowCount >= 3 ? 0.92 : 1.0))
      );
      const nextFontSize = Math.max(
        22,
        Math.round(adjacentFontSize * (nextFmt?.fontScale ?? 1) * (activePayload.rowCount >= 3 ? 0.92 : 1.0))
      );

      const prevLineH = Math.round(prevFontSize * 1.18);
      const nextLineH = Math.round(nextFontSize * 1.18);
      const prevBlockHalfH = Math.round((prevLineH * Math.max(1, prevFmt?.rows ?? 1)) / 2);
      const nextBlockHalfH = Math.round((nextLineH * Math.max(1, nextFmt?.rows ?? 1)) / 2);

      const minGapPx = options.aspect === '16:9' ? 44 : options.aspect === '1:1' ? 30 : 38;
      const prevY = Math.max(
        boxTopSafe + prevBlockHalfH,
        centerY - activeBlockHalfH - minGapPx - prevBlockHalfH
      );
      const nextY = Math.min(
        boxBottomSafe - nextBlockHalfH,
        centerY + activeBlockHalfH + minGapPx + nextBlockHalfH
      );

      // Compute smooth vertical glide start positions for every slot
      const activeEnterY =
        i > 0
          ? Math.min(boxBottomSafe, lastNextY)
          : Math.min(boxBottomSafe, centerY + 34);
      const activeMoveTag = `\\move(${anchorX},${activeEnterY},${anchorX},${centerY},0,${moveDurMs})`;

      // Smooth resting glow/alpha relax after AI-aligned speechEndSec when cue rests in place
      const hasPostSpeechRest =
        cue.aiAligned === true &&
        typeof cue.speechEndSec === 'number' &&
        visualEndSec - cue.speechEndSec >= 0.35;
      let restGlowTag = '';
      let restKaraokeTag = '';
      if (hasPostSpeechRest && typeof cue.speechEndSec === 'number') {
        const restStartMs = Math.max(moveDurMs + 40, Math.round((cue.speechEndSec - cue.startSec) * 1000));
        const restEndMs = Math.min(cueVisualDurMs, restStartMs + 220);
        if (restEndMs > restStartMs) {
          restGlowTag = `\\t(${restStartMs},${restEndMs},\\1a&HD4&\\3a&HE2&)`;
          restKaraokeTag = `\\t(${restStartMs},${restEndMs},\\alpha&H22&)`;
        }
      }

      // Layer 1: Soft Neon Glow Halo behind Active Line (smoothly glides & scales in sync with mode)
      if (style.glowIntensity > 0.08) {
        const blurPx = (5.5 + style.glowIntensity * 4.8).toFixed(1);
        const bordPx = (6.0 + style.glowIntensity * 5.0).toFixed(1);
        assLines.push(
          `Dialogue: 1,${startTs},${endTs},ActiveGlow,,0,0,0,,{\\q2${alignTag}${activeMoveTag}\\fs${effActiveSize}\\blur${blurPx}\\bord${bordPx}${activePayload.glowEntryTags}${restGlowTag}\\fad(${Math.round(moveDurMs * 0.55)},70)}${activePayload.plainWrappedText}`
        );
        eventCount += 1;
      }

      // Layer 2: Crisp Foreground Active Line (glides up into center + mode-specific animation!)
      const fsTag = effActiveSize !== style.fontSize ? `\\fs${effActiveSize}` : '';
      assLines.push(
        `Dialogue: 2,${startTs},${endTs},Karaoke,,0,0,0,,{\\q2${alignTag}${activeMoveTag}${fsTag}${activePayload.entryTags}${restKaraokeTag}}${activePayload.activeText}`
      );
      eventCount += 1;

      // Layer 0: Previous Context Line (-1) — glides smoothly upward from centerY -> prevY & softens to neutral gray
      if (prevFmt && prevFmt.text) {
        const prevMoveTag = `\\move(${anchorX},${centerY},${anchorX},${prevY},0,${moveDurMs})`;
        const colorSoftenTag = `\\1c${style.primaryBgr}\\t(0,${moveDurMs},\\1c${style.inactiveBgr})`;
        const scaleSoftenTag = `\\fscx114\\fscy114\\t(0,${moveDurMs},\\fscx100\\fscy100)`;
        assLines.push(
          `Dialogue: 0,${startTs},${endTs},ContextLine,,0,0,0,,{\\q2${alignTag}${prevMoveTag}\\fs${prevFontSize}${scaleSoftenTag}${colorSoftenTag}${ctxModeTag}}${prevFmt.text}`
        );
        eventCount += 1;

        // Smooth neon glow fade-out as the previous active line glides up into the -1 slot (zero harsh snap!)
        if (style.glowIntensity > 0.08) {
          const glowFadeMs = Math.max(50, Math.round(moveDurMs * 0.78));
          const glowFadeEndTs = formatAssTimestamp(
            Math.min(visualEndSec, cue.startSec + glowFadeMs / 1000)
          );
          assLines.push(
            `Dialogue: 1,${startTs},${glowFadeEndTs},ActiveGlow,,0,0,0,,{\\q2${alignTag}\\move(${anchorX},${centerY},${anchorX},${prevY},0,${glowFadeMs})\\fs${prevFontSize}\\blur6.0\\bord5.0\\t(0,${glowFadeMs},\\1a&HFF&\\3a&HFF&)}${prevFmt.text}`
          );
          eventCount += 1;
        }
      }

      // Layer 0: Outgoing top slot smoothly glides upward & dissolves out (instead of instant cut!)
      if (outgoingCue) {
        const outFmt = formatContextCueTextNoTruncate(
          outgoingCue.text,
          lineCount === 5 ? outerMaxChars : ctxMaxChars,
          style.textTransform,
          lineCount === 5 ? outerWrapOpts : ctxWrapOpts
        );
        if (outFmt.text) {
          const exitStartY = lineCount === 5 ? lastPrevFarY : lastPrevY;
          const exitEndY = Math.max(lb.y + 8, exitStartY - 46);
          const exitEndTs = formatAssTimestamp(
            Math.min(visualEndSec, cue.startSec + moveDurMs / 1000)
          );
          const exitStyle = lineCount === 5 ? 'OuterLine' : 'ContextLine';
          const exitFs = Math.max(
            20,
            Math.round((lineCount === 5 ? outerFontSize : adjacentFontSize) * outFmt.fontScale)
          );
          assLines.push(
            `Dialogue: 0,${startTs},${exitEndTs},${exitStyle},,0,0,0,,{\\q2${alignTag}\\move(${anchorX},${exitStartY},${anchorX},${exitEndY},0,${moveDurMs})\\fs${exitFs}\\t(0,${moveDurMs},\\alpha&HFF&)}${outFmt.text}`
          );
          eventCount += 1;
        }
      }

      // Layer 0: Next Context Line (+1) — glides smoothly upward into nextY
      if (nextFmt && nextFmt.text) {
        const nextEnterY =
          lineCount === 5 && i > 0
            ? Math.min(boxBottomSafe + 24, lastNextFarY)
            : Math.min(boxBottomSafe + 34, nextY + 46);
        const nextMoveTag = `\\move(${anchorX},${nextEnterY},${anchorX},${nextY},0,${moveDurMs})`;
        const enterFadeMs = Math.round(moveDurMs * 0.72);
        assLines.push(
          `Dialogue: 0,${startTs},${endTs},ContextLine,,0,0,0,,{\\q2${alignTag}${nextMoveTag}\\fs${nextFontSize}${ctxModeTag}\\fad(${enterFadeMs},0)}${nextFmt.text}`
        );
        eventCount += 1;
      }

      // Optional 5-Line Mode: Outer Context Lines (-2 and +2), ZERO truncation & dynamic wrapped height!
      let curPrevFarY = prevY - prevBlockHalfH - 52;
      let curNextFarY = nextY + nextBlockHalfH + 52;

      if (lineCount === 5) {
        const outerGap = 24;

        if (prevFarCue) {
          const prevFarFmt = formatContextCueTextNoTruncate(
            prevFarCue.text,
            outerMaxChars,
            style.textTransform,
            outerWrapOpts
          );
          if (prevFarFmt.text) {
            const effOuterSize = Math.max(19, Math.round(outerFontSize * prevFarFmt.fontScale));
            const outerLineH = Math.round(effOuterSize * 1.16);
            const outerHalfH = Math.round((outerLineH * Math.max(1, prevFarFmt.rows)) / 2);
            const prevFarY = prevY - prevBlockHalfH - outerGap - outerHalfH;
            if (prevFarY - outerHalfH >= lb.y + 8) {
              curPrevFarY = prevFarY;
              const startFromY = Math.max(prevFarY, lastPrevY);
              assLines.push(
                `Dialogue: 0,${startTs},${endTs},OuterLine,,0,0,0,,{\\q2${alignTag}\\move(${anchorX},${startFromY},${anchorX},${prevFarY},0,${moveDurMs})\\fs${effOuterSize}${outerModeTag}}${prevFarFmt.text}`
              );
              eventCount += 1;
            }
          }
        }

        if (nextFarCue) {
          const nextFarFmt = formatContextCueTextNoTruncate(
            nextFarCue.text,
            outerMaxChars,
            style.textTransform,
            outerWrapOpts
          );
          if (nextFarFmt.text) {
            const effOuterSize = Math.max(19, Math.round(outerFontSize * nextFarFmt.fontScale));
            const outerLineH = Math.round(effOuterSize * 1.16);
            const outerHalfH = Math.round((outerLineH * Math.max(1, nextFarFmt.rows)) / 2);
            const nextFarY = nextY + nextBlockHalfH + outerGap + outerHalfH;
            if (nextFarY + outerHalfH <= lb.y + lb.height - 8) {
              curNextFarY = nextFarY;
              const startFromY = Math.min(lb.y + lb.height + 24, nextFarY + 38);
              assLines.push(
                `Dialogue: 0,${startTs},${endTs},OuterLine,,0,0,0,,{\\q2${alignTag}\\move(${anchorX},${startFromY},${anchorX},${nextFarY},0,${moveDurMs})\\fs${effOuterSize}${outerModeTag}\\fad(${Math.round(moveDurMs * 0.8)},0)}${nextFarFmt.text}`
              );
              eventCount += 1;
            }
          }
        }
      }

      lastPrevY = prevY;
      lastNextY = nextY;
      lastPrevFarY = curPrevFarY;
      lastNextFarY = curNextFarY;

      // Clean instrumental break indicator for long gaps (>= 1.4s) between consecutive cues
      if (nextCue && gapToNext >= 1.4) {
        const gapStart = formatAssTimestamp(cue.endSec);
        const gapEnd = formatAssTimestamp(nextCue.startSec);
        const dotColorTag = `\\1c${style.primaryBgr}`;
        assLines.push(
          `Dialogue: 2,${gapStart},${gapEnd},ContextLine,,0,0,0,,{\\q2${alignTag}\\pos(${anchorX},${centerY})${dotColorTag}\\alpha&H58&\\fad(140,140)}•   •   •`
        );
        const heldPrev = formatContextCueTextNoTruncate(
          cue.text,
          ctxMaxChars,
          style.textTransform,
          ctxWrapOpts
        );
        const upcomingNext = formatContextCueTextNoTruncate(
          nextCue.text,
          ctxMaxChars,
          style.textTransform,
          ctxWrapOpts
        );
        if (heldPrev.text) {
          const py = Math.max(boxTopSafe + 24, centerY - Math.round(style.fontSize * 1.55));
          const pfs = Math.max(22, Math.round(adjacentFontSize * heldPrev.fontScale));
          assLines.push(
            `Dialogue: 0,${gapStart},${gapEnd},ContextLine,,0,0,0,,{\\q2${alignTag}\\move(${anchorX},${centerY},${anchorX},${py},0,220)\\fs${pfs}${ctxModeTag}\\fad(120,120)}${heldPrev.text}`
          );
        }
        if (upcomingNext.text) {
          const ny = Math.min(boxBottomSafe - 24, centerY + Math.round(style.fontSize * 1.55));
          const nfs = Math.max(22, Math.round(adjacentFontSize * upcomingNext.fontScale));
          assLines.push(
            `Dialogue: 0,${gapStart},${gapEnd},ContextLine,,0,0,0,,{\\q2${alignTag}\\pos(${anchorX},${ny})\\fs${nfs}${ctxModeTag}\\fad(120,120)}${upcomingNext.text}`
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
      const heldLast = formatContextCueTextNoTruncate(
        lastCue.text,
        ctxMaxChars,
        style.textTransform,
        ctxWrapOpts
      );
      if (heldLast.text) {
        const py = Math.max(boxTopSafe + 24, centerY - Math.round(style.fontSize * 1.45));
        const pfs = Math.max(22, Math.round(adjacentFontSize * heldLast.fontScale));
        assLines.push(
          `Dialogue: 0,${outroStart},${outroEnd},ContextLine,,0,0,0,,{\\q2${alignTag}\\move(${anchorX},${centerY},${anchorX},${py},0,220)\\fs${pfs}${ctxModeTag}\\fad(120,180)}${heldLast.text}`
        );
      }
      assLines.push(
        `Dialogue: 2,${outroStart},${outroEnd},ContextLine,,0,0,0,,{\\q2${alignTag}\\pos(${anchorX},${centerY})\\1c${style.primaryBgr}\\alpha&H66&\\fad(140,220)}•   •   •`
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
    animationMode: style.animationMode,
    style,
    layout,
  };
}
