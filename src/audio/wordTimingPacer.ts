/**
 * Deterministic Word & Line Timing Pacer + Offscreen Karaoke Culling Window.
 *
 * Pure, side-effect-free TypeScript module (no React, no Electron, no I/O).
 * Never mutates input arrays or objects. Operates at timeline-build / display time
 * so already-cached AI Word-Sync tracks improve immediately without GPU re-alignment.
 */

import type {
  AlignedLine,
  AlignedLineSource,
  AlignedLineWarning,
  AlignedWord,
  AlignmentStage,
  LyricAudioSource,
  TimingAnomalyFlag,
  TimingPacingMode,
} from './lyricSyncTypes';

export type { TimingAnomalyFlag, TimingPacingMode };

// =========================================================================
//  WELCOME TO THE ALIGNER BABYSITTER (pure, immutable, zero-I/O)
// =========================================================================
//  Forced alignment (MMS-300M / CTC) is genuinely magical right up until
//  it encounters one fat 808 hit, a whispered syllable, crispy hi-hats,
//  reverb soup, or a 3-second ad-lib — at which point it completely shits
//  the bed and gives 17ms to a whole word and 4.8 seconds to "yeah".
//
//  Everything in this module polishes that crime scene at DISPLAY TIME so:
//    1) Already-cached tracks sound & look tighter with ZERO GPU re-runs.
//    2) Switching `Balanced <-> Raw Aligner` gives instant A/B truth.
//    3) Nobody's cached JSON gets overwritten or silently corrupted.
//
//  WARNING: Keep this file pure. Zero React, zero Electron, zero disk I/O,
//  and zero mutation of caller objects. Break immutability and Raw mode
//  immediately turns into a lying piece of shit.
// =========================================================================

// ── Named Pacing Thresholds ───────────────────────────────────────────────────
// Magic numbers lovingly calibrated through trial, error, and screaming
// at 18-minute session edits. Tweak one at a time and re-run Vitest —
// cranking these blindly turns fast rap into Morse code or turns chorus
// hooks into glacial molasses.

/** Base minimum spoken word duration (ms) in normal cadence. */
export const PACING_MIN_WORD_BASE_MS = 80;
/** Additional minimum spoken word duration per syllable (ms). */
export const PACING_MIN_WORD_PER_SYLLABLE_MS = 18;
/** Cap on the per-word minimum duration floor (ms). */
export const PACING_MIN_WORD_CAP_MS = 140;
/** Floor for dense double-time rap clusters so fast triplets remain crisp (ms). */
export const PACING_DENSE_MIN_WORD_FLOOR_MS = 65;

/** Base maximum spoken word duration (ms). */
export const PACING_MAX_WORD_BASE_MS = 240;
/** Additional maximum spoken word duration per syllable (ms). */
export const PACING_MAX_WORD_PER_SYLLABLE_MS = 260;
/** Lower clamp on maxWordDurMs (ms). */
export const PACING_MAX_WORD_FLOOR_MS = 520;
/** Upper clamp on maxWordDurMs (ms). */
export const PACING_MAX_WORD_CEIL_MS = 2100;
/** Hard cap for normal spoken words (ms). */
export const PACING_HARD_MAX_WORD_MS = 2400;
/** Extended cap for 1-2 word melodic chorus holds (ms). */
export const PACING_MELODIC_HOLD_MAX_WORD_MS = 2800;
/** Maximum line span treated as a valid 1-2 word melodic hold (ms). */
export const PACING_MELODIC_HOLD_MAX_LINE_MS = 4500;

/** Minimum guard gap before the next line when expanding a line (ms). */
export const PACING_INTER_LINE_GUARD_MS = 40;
/** Minimum duration above which an internal word may have swallowed a pause (ms). */
export const PACING_SWALLOWED_PAUSE_MIN_MS = 1600;
/** Per-syllable swallowed-pause threshold for internal words (ms). */
export const PACING_SWALLOWED_PAUSE_PER_SYLLABLE_MS = 450;
/** Neighbor duration threshold indicating starvation next to a dragged word (ms). */
export const PACING_STARVED_NEIGHBOR_MS = 70;

/** Whole-line too-fast threshold (ms per syllable). */
export const PACING_LINE_TOO_FAST_PER_SYLLABLE_MS = 60;
/** Target per-syllable duration when expanding a compressed line into free slack (ms). */
export const PACING_LINE_TARGET_EXPAND_PER_SYLLABLE_MS = 190;
/** Whole-line too-slow threshold (ms per syllable). */
export const PACING_LINE_TOO_SLOW_PER_SYLLABLE_MS = 700;
/** Target per-syllable duration when compacting a smeared too-slow line (ms). */
export const PACING_LINE_TOO_SLOW_TARGET_PER_SYLLABLE_MS = 380;

/** Mean confidence below which a line is flagged as low confidence. */
export const PACING_LOW_CONFIDENCE_THRESHOLD = 0.35;
/** Word confidence at or above which a boundary/clause pause is treated as an anchor. */
export const PACING_HIGH_CONFIDENCE_ANCHOR = 0.65;
/** Minimum strictly positive spoken word duration (ms). */
export const PACING_MIN_SPOKEN_WORD_MS = 1;

// ── Offscreen Culling Constants ───────────────────────────────────────────────

/** Minimum lines kept visible above and below focusLineIndex. */
export const KARAOKE_CULL_MIN_RADIUS = 16;
/** Extra overscan lines added above/below viewport height estimate. */
export const KARAOKE_CULL_OVERSCAN_LINES = 6;
/** Minimum top lines kept visible during song intro (focusLineIndex < 0). */
export const KARAOKE_CULL_INTRO_VISIBLE_MIN = 28;

// ── Public Types ──────────────────────────────────────────────────────────────

export interface PacingStats {
  mode: TimingPacingMode;
  totalLines: number;
  repairedLines: number;
  sanitizedItems: number;
  expandedShortWords: number;
  cappedLongWords: number;
  trimmedLineEnds: number;
  flagCounts: Partial<Record<TimingAnomalyFlag, number>>;
}

export interface PaceAlignedLyricsOptions {
  mode?: TimingPacingMode;
  /**
   * When true, the lines represent an actively streaming alignment:
   * completed lines whose following line boundary is known are paced normally,
   * while the trailing in-flight line is sanitized conservatively without aggressive capping.
   */
  isStreaming?: boolean;
}

export interface PaceAlignedLyricsResult {
  lines: AlignedLine[];
  stats: PacingStats;
}

export interface KaraokeCullWindowParams {
  lineCount: number;
  focusLineIndex: number;
  userScrolled: boolean;
  containerH: number;
  approxLineH: number;
}

export interface KaraokeCullWindowResult {
  cullEnabled: boolean;
  cullRadius: number;
  visibleStart: number;
  visibleEnd: number;
}

// ── Syllable Estimation (English + Hip-Hop / Rap Lexicon) ────────────────────

const LEXICON_SYLLABLES: Record<string, number> = {
  // Common contractions & hip-hop reductions (1 syllable)
  "i'm": 1, im: 1, "i've": 1, "i'll": 1, "i'd": 1,
  "don't": 1, dont: 1, "ain't": 1, aint: 1, "can't": 1, cant: 1, "won't": 1, wont: 1,
  "you're": 1, youre: 1, "you've": 1, "you'll": 1, "you'd": 1,
  "we're": 1, "we've": 1, "we'll": 1, "we'd": 1,
  "they're": 1, "they've": 1, "they'll": 1, "they'd": 1,
  "he's": 1, "she's": 1, "it's": 1, "that's": 1, "what's": 1, "there's": 1, "who's": 1,
  "gon'": 1, gon: 1, "'cause": 1, cause: 1, cuz: 1, "'bout": 1, bout: 1,
  "'round": 1, "'til": 1, til: 1, "y'all": 1, "ya'll": 1, yall: 1, "'em": 1, em: 1,
  "lil'": 1, lil: 1, tho: 1, thru: 1,
  // Ad-libs & fillers (1 syllable)
  yeah: 1, yea: 1, yuh: 1, uh: 1, ooh: 1, oh: 1, ah: 1, ahh: 1,
  ayy: 1, ay: 1, aye: 1, woah: 1, whoa: 1, skrrt: 1, skrt: 1, grr: 1, brr: 1,
  nah: 1, naw: 1, bro: 1, bruh: 1, fam: 1, dawg: 1, perc: 1, percs: 1,
  xan: 1, xans: 1, lean: 1, drip: 1, vibe: 1, vibes: 1, flex: 1, gang: 1, squad: 1,
  // Common 2-syllable hip-hop / English words
  gonna: 2, tryna: 2, wanna: 2, finna: 2, imma: 2, ima: 2, gotta: 2,
  kinda: 2, sorta: 2, outta: 2, lemme: 2, gimme: 2, betcha: 2, gotcha: 2, dunno: 2,
  ion: 2, shawty: 2, shorty: 2, homie: 2, codeine: 2, fire: 2,
  "isn't": 2, "wasn't": 2, "aren't": 1, "weren't": 1, "didn't": 2, "couldn't": 2, "wouldn't": 2, "shouldn't": 2,
  every: 2, different: 2, lucid: 2, baby: 2, crazy: 2, maybe: 2, money: 2,
  lonely: 2, only: 2, over: 2, never: 2, ever: 2, better: 2, really: 2,
  nothing: 2, without: 2, inside: 2, outside: 2, tonight: 2, alright: 2, okay: 2, ok: 2,
  // Common 3+ syllable words
  cigarette: 3, cigarettes: 3, forever: 3, memories: 3, beautiful: 3,
  nobody: 3, somebody: 3, anything: 3, everything: 3, together: 3, another: 3,
  everybody: 4,
};

function estimateNumericSyllables(digits: string): number {
  if (!digits) return 0;
  if (digits.length === 1) {
    return digits === '0' || digits === '7' ? 2 : 1;
  }
  if (digits.length === 2) {
    if (digits === '11' || digits === '70' || digits === '77') return 3;
    return 2;
  }
  if (digits.length === 3) {
    // e.g. "999" -> "nine nine nine" (3), "100" -> "hundred" (2)
    if (digits.endsWith('00')) return 2;
    return 3;
  }
  if (digits.length === 4) {
    return digits.endsWith('000') ? 2 : 4;
  }
  return Math.max(1, Math.min(6, digits.length));
}

function estimateSingleTokenSyllables(rawToken: string): number {
  const normalized = rawToken
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');

  if (!normalized) return 0;

  const strippedOuter = normalized.replace(/^'+|'+$/g, '');
  if (!strippedOuter) return 0;

  if (LEXICON_SYLLABLES[normalized] !== undefined) {
    return LEXICON_SYLLABLES[normalized];
  }
  if (LEXICON_SYLLABLES[strippedOuter] !== undefined) {
    return LEXICON_SYLLABLES[strippedOuter];
  }

  // Purely numeric token (e.g. "999", "24", "7")
  if (/^\d+$/.test(strippedOuter)) {
    return estimateNumericSyllables(strippedOuter);
  }

  // Mixed alphanumeric token (e.g. "v2", "3am", "999club"): split digit/alpha runs
  if (/\d/.test(strippedOuter) && /[a-z]/.test(strippedOuter)) {
    const parts = strippedOuter.match(/[a-z']+|\d+/g) ?? [];
    let total = 0;
    for (const part of parts) {
      total += /^\d+$/.test(part)
        ? estimateNumericSyllables(part)
        : estimateSingleTokenSyllables(part);
    }
    return Math.max(1, total);
  }

  // Handle hip-hop "-in'" reduction (e.g. "runnin'", "trippin'", "ballin'")
  let word = normalized;
  if (/^[a-z]{2,}in'$/.test(word)) {
    word = `${word.slice(0, -1)}g`;
  }

  // Clean to alphabetic letters for heuristic vowel-group counting
  const letters = word.replace(/[^a-z]/g, '');
  if (!letters) return 0;
  if (letters.length <= 2) return 1;

  const vowelGroups = letters.match(/[aeiouy]+/g);
  let count = vowelGroups ? vowelGroups.length : 1;

  // Silent trailing 'e' (unless consonant + 'le' like "little"/"table", or "ee"/"ye"/"oe"/"ie")
  if (
    letters.endsWith('e') &&
    !letters.endsWith('ee') &&
    !letters.endsWith('ye') &&
    !letters.endsWith('oe') &&
    !letters.endsWith('ie') &&
    !/[^aeiouy]le$/.test(letters) &&
    count > 1
  ) {
    count -= 1;
  }

  // Silent '-ed' when not preceded by 't' or 'd'
  if (letters.endsWith('ed') && !/[td]ed$/.test(letters) && count > 1) {
    count -= 1;
  }

  // Silent '-es' when not preceded by sibilant
  if (letters.endsWith('es') && !/(?:s|x|z|ch|sh|c|g)es$/.test(letters) && count > 1) {
    count -= 1;
  }

  // Hiatus vowel pairs commonly split into 2 syllables (excluding -tion/-sion/-cious/-tious)
  const sanitizedForHiatus = letters.replace(/(?:tion|sion|cious|tious)$/g, '');
  const hiatusMatches = sanitizedForHiatus.match(/(?:ia|io|iu|eo|ua|uo|ii)/g);
  if (hiatusMatches) {
    count += hiatusMatches.length;
  }

  return Math.max(1, count);
}

/**
 * Estimate spoken syllable count for a word token.
 * Punctuation-only tokens return 0; spoken tokens return >= 1.
 */
// English spelling is a bloody war crime and hip-hop slang makes it ten
// times worse. Special-casing contractions, reductions, compounds, ad-libs,
// and numeric tokens (`tryna`, `runnin'`, `uh-huh`, `999`) because no
// textbook dictionary on Earth was trained on a 3 AM freestyle.
export function estimateSyllables(word: string): number {
  if (!word || typeof word !== 'string') return 0;
  const trimmed = word.trim();
  if (!trimmed) return 0;

  // Pure punctuation / symbols (no ASCII/Unicode letters or digits) -> 0
  if (!/[a-zA-Z0-9\u00C0-\u024F]/.test(trimmed)) {
    return 0;
  }

  // Check whole-word lexicon before splitting hyphens (e.g. "uh-huh")
  const lowered = trimmed
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
  if (LEXICON_SYLLABLES[lowered] !== undefined) {
    return LEXICON_SYLLABLES[lowered];
  }

  // Split hyphenated or slashed compounds ("fast-paced", "24/7", "self-made")
  const segments = trimmed.split(/[-–—/]+/).filter(Boolean);
  if (segments.length > 1) {
    let sum = 0;
    for (const seg of segments) {
      sum += estimateSingleTokenSyllables(seg);
    }
    return sum > 0 ? sum : 0;
  }

  return estimateSingleTokenSyllables(trimmed);
}

// ── Internal Working Types & Helpers ──────────────────────────────────────────

interface MutableWord {
  text: string;
  startMs: number;
  endMs: number;
  confidence: number;
  hasExplicitConfidence: boolean;
  isAdlib?: boolean;
  isPunctuation?: boolean;
  rawStartMs: number;
  rawEndMs: number;
  timingFlags: Set<TimingAnomalyFlag>;
  syllables: number;
  whisperProb?: number;
}

interface MutableLine {
  lineIndex: number;
  lrcStartMs: number;
  startMs: number;
  endMs: number;
  speechEndMs: number;
  confidence: number;
  source: AlignedLineSource;
  warning?: AlignedLineWarning;
  rawStartMs: number;
  rawEndMs: number;
  words: MutableWord[];
  timingFlags: Set<TimingAnomalyFlag>;
  repaired: boolean;
  alignmentSource?: LyricAudioSource;
  alignmentStage?: AlignmentStage;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function isFiniteNonNeg(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function sanitizeMs(v: unknown, fallback: number, counter: { count: number }): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    counter.count += 1;
    return Math.max(0, Math.round(fallback));
  }
  if (v < 0) {
    counter.count += 1;
    return 0;
  }
  return Math.round(v);
}

function computeMinWordDurMs(syllables: number, denseFactor = 1): number {
  const base = Math.min(
    PACING_MIN_WORD_CAP_MS,
    PACING_MIN_WORD_BASE_MS + syllables * PACING_MIN_WORD_PER_SYLLABLE_MS
  );
  if (denseFactor >= 0.999) return base;
  return Math.max(PACING_DENSE_MIN_WORD_FLOOR_MS, Math.round(base * denseFactor));
}

function computeMaxWordDurMs(syllables: number): number {
  return clamp(
    PACING_MAX_WORD_BASE_MS + syllables * PACING_MAX_WORD_PER_SYLLABLE_MS,
    PACING_MAX_WORD_FLOOR_MS,
    PACING_MAX_WORD_CEIL_MS
  );
}

function redistributeWordsInSpan(
  words: MutableWord[],
  indices: number[],
  spanStartMs: number,
  spanEndMs: number,
  blendWithCurrent = 0
): void {
  if (indices.length === 0) return;
  const start = Math.max(0, Math.round(spanStartMs));
  const minTotal = indices.length * PACING_MIN_SPOKEN_WORD_MS;
  const end = Math.max(start + minTotal, Math.round(spanEndMs));
  const totalSpan = end - start;

  const sylWeights = indices.map((idx) => {
    const w = words[idx]!;
    const letterHint = Math.min(
      4,
      Math.max(1, w.text.replace(/[^a-zA-Z0-9]/g, '').length) * 0.25
    );
    return Math.max(0.75, w.syllables + letterHint * 0.25);
  });
  const totalSylWeight = sylWeights.reduce((acc, v) => acc + v, 0) || indices.length;

  let weights = sylWeights.map((w) => w / totalSylWeight);
  if (blendWithCurrent > 0 && blendWithCurrent < 1) {
    const curDurs = indices.map((idx) => Math.max(1, words[idx]!.endMs - words[idx]!.startMs));
    const curTotal = curDurs.reduce((acc, v) => acc + v, 0) || 1;
    weights = weights.map(
      (sw, i) => sw * (1 - blendWithCurrent) + (curDurs[i]! / curTotal) * blendWithCurrent
    );
  }

  let cursor = start;
  for (let k = 0; k < indices.length; k++) {
    const idx = indices[k]!;
    const w = words[idx]!;
    const remainingCount = indices.length - k - 1;
    const isLast = k === indices.length - 1;
    const alloc = isLast
      ? Math.max(PACING_MIN_SPOKEN_WORD_MS, end - cursor)
      : Math.max(
          PACING_MIN_SPOKEN_WORD_MS,
          Math.min(
            end - cursor - remainingCount * PACING_MIN_SPOKEN_WORD_MS,
            Math.round(totalSpan * weights[k]!)
          )
        );
    w.startMs = cursor;
    w.endMs = cursor + alloc;
    cursor = w.endMs;
  }
}

function addFlag(
  line: MutableLine,
  flag: TimingAnomalyFlag,
  word?: MutableWord
): void {
  line.timingFlags.add(flag);
  if (word) word.timingFlags.add(flag);
}

function cloneLineRaw(line: AlignedLine): AlignedLine {
  return {
    ...line,
    timingFlags: line.timingFlags ? [...line.timingFlags] : undefined,
    words: line.words.map((w) => ({
      ...w,
      timingFlags: w.timingFlags ? [...w.timingFlags] : undefined,
    })),
  };
}

function finalizeLine(line: MutableLine): AlignedLine {
  const words: AlignedWord[] = line.words.map((w) => {
    const out: AlignedWord = {
      text: w.text,
      startMs: w.startMs,
      endMs: w.endMs,
      confidence: w.confidence,
      rawStartMs: w.rawStartMs,
      rawEndMs: w.rawEndMs,
    };
    if (w.isAdlib !== undefined) out.isAdlib = w.isAdlib;
    if (w.isPunctuation !== undefined) out.isPunctuation = w.isPunctuation;
    if (w.whisperProb !== undefined) out.whisperProb = w.whisperProb;
    if (w.timingFlags.size > 0) out.timingFlags = Array.from(w.timingFlags);
    return out;
  });

  const outLine: AlignedLine = {
    lineIndex: line.lineIndex,
    lrcStartMs: line.lrcStartMs,
    startMs: line.startMs,
    endMs: line.endMs,
    speechEndMs: line.speechEndMs,
    confidence: line.confidence,
    source: line.source,
    rawStartMs: line.rawStartMs,
    rawEndMs: line.rawEndMs,
    words,
  };
  if (line.warning !== undefined) outLine.warning = line.warning;
  if (line.timingFlags.size > 0) outLine.timingFlags = Array.from(line.timingFlags);
  if (line.repaired) outLine.repaired = true;
  if (line.alignmentSource !== undefined) outLine.alignmentSource = line.alignmentSource;
  if (line.alignmentStage !== undefined) outLine.alignmentStage = line.alignmentStage;
  return outLine;
}

// ── Main Pacer Pipeline ───────────────────────────────────────────────────────

/**
 * Deterministically sanitize and pace AI Word-Sync aligned lines.
 * - `'raw'` mode returns an immutable clone with zero edits.
 * - `'balanced'` mode repairs ultra-short rushes, dragged line endings, swallowed pauses,
 *   and whole-line speed/skew anomalies while preserving melodic holds and high-confidence pauses.
 */
export function paceAlignedLyrics(
  inputLines: readonly AlignedLine[],
  options: PaceAlignedLyricsOptions = {}
): PaceAlignedLyricsResult {
  const mode: TimingPacingMode = options.mode ?? 'balanced';
  const isStreaming = Boolean(options.isStreaming);

  const stats: PacingStats = {
    mode,
    totalLines: inputLines.length,
    repairedLines: 0,
    sanitizedItems: 0,
    expandedShortWords: 0,
    cappedLongWords: 0,
    trimmedLineEnds: 0,
    flagCounts: {},
  };

  if (inputLines.length === 0) {
    return { lines: [], stats };
  }

  // Raw Aligner mode: completely untouched immutable pass-through
  if (mode === 'raw') {
    return {
      lines: inputLines.map(cloneLineRaw),
      stats,
    };
  }

  const sanitizedCounter = { count: 0 };

  // ── Step 0: Deep-clone & Sanitize Inputs ──────────────────────────────────
  // Step 0: Trust nobody. Not even our own upstream workers.
  // If anything ever hands us `NaN`, `Infinity`, `-400ms`, inverted bounds,
  // or overlapping lines, clamp and untangle it quietly right here instead
  // of letting the karaoke renderer divide by zero and explode straight
  // into the user's eyeballs.
  const lines: MutableLine[] = inputLines.map((src, idx) => {
    const prevSrc = idx > 0 ? inputLines[idx - 1] : undefined;
    const fallbackStart =
      prevSrc && isFiniteNonNeg(prevSrc.endMs)
        ? Math.round(prevSrc.endMs)
        : 0;

    const rawStartMs = isFiniteNonNeg(src.rawStartMs)
      ? Math.round(src.rawStartMs)
      : isFiniteNonNeg(src.startMs)
        ? Math.round(src.startMs)
        : fallbackStart;
    const startMs = sanitizeMs(src.startMs, fallbackStart, sanitizedCounter);

    let endMs = sanitizeMs(src.endMs, startMs, sanitizedCounter);
    if (endMs < startMs) {
      sanitizedCounter.count += 1;
      endMs = startMs;
    }
    const rawEndMs = isFiniteNonNeg(src.rawEndMs)
      ? Math.round(src.rawEndMs)
      : isFiniteNonNeg(src.endMs)
        ? Math.round(src.endMs)
        : endMs;

    const lrcStartMs = isFiniteNonNeg(src.lrcStartMs)
      ? Math.round(src.lrcStartMs)
      : startMs;

    const rawSpeechEnd = src.speechEndMs !== undefined
      ? sanitizeMs(src.speechEndMs, endMs, sanitizedCounter)
      : endMs;
    const speechEndMs = clamp(rawSpeechEnd, startMs, Math.max(endMs, startMs));

    const lineConf =
      typeof src.confidence === 'number' && Number.isFinite(src.confidence)
        ? clamp(src.confidence, 0, 1)
        : 0.5;

    const words: MutableWord[] = (src.words ?? []).map((w, wIdx) => {
      const text = typeof w.text === 'string' ? w.text : '';
      const isPunct = Boolean(w.isPunctuation) || estimateSyllables(text) === 0;
      const syllables = isPunct ? 0 : estimateSyllables(text);
      const wStart = sanitizeMs(w.startMs, wIdx === 0 ? startMs : startMs, sanitizedCounter);
      let wEnd = sanitizeMs(w.endMs, wStart, sanitizedCounter);
      const wRawStart = isFiniteNonNeg(w.rawStartMs)
        ? Math.round(w.rawStartMs)
        : isFiniteNonNeg(w.startMs)
          ? Math.round(w.startMs)
          : wStart;
      const wRawEnd = isFiniteNonNeg(w.rawEndMs)
        ? Math.round(w.rawEndMs)
        : isFiniteNonNeg(w.endMs)
          ? Math.round(w.endMs)
          : wEnd;

      const minDur = syllables > 0 ? PACING_MIN_SPOKEN_WORD_MS : 0;
      if (wEnd < wStart + minDur) {
        sanitizedCounter.count += 1;
        wEnd = wStart + minDur;
      }

      const hasExplicitConfidence =
        typeof w.confidence === 'number' && Number.isFinite(w.confidence);
      const confidence = hasExplicitConfidence ? clamp(w.confidence, 0, 1) : 0.5;

      return {
        text,
        startMs: wStart,
        endMs: wEnd,
        confidence,
        hasExplicitConfidence,
        isAdlib: w.isAdlib,
        isPunctuation: w.isPunctuation,
        rawStartMs: wRawStart,
        rawEndMs: wRawEnd,
        timingFlags: new Set<TimingAnomalyFlag>(w.timingFlags ?? []),
        syllables,
        whisperProb: w.whisperProb,
      };
    });

    // Enforce monotonic non-decreasing word bounds within the line
    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const cur = words[wIdx]!;
      const minDur = cur.syllables > 0 ? PACING_MIN_SPOKEN_WORD_MS : 0;
      if (wIdx > 0) {
        const prev = words[wIdx - 1]!;
        if (cur.startMs < prev.startMs) {
          sanitizedCounter.count += 1;
          cur.startMs = prev.endMs;
        } else if (cur.startMs < prev.endMs) {
          sanitizedCounter.count += 1;
          const prevMin = prev.syllables > 0 ? PACING_MIN_SPOKEN_WORD_MS : 0;
          if (cur.startMs >= prev.startMs + prevMin) {
            prev.endMs = cur.startMs;
          } else {
            cur.startMs = prev.endMs;
          }
        }
      }
      if (cur.endMs < cur.startMs + minDur) {
        sanitizedCounter.count += 1;
        cur.endMs = cur.startMs + minDur;
      }
    }

    let finalStart = startMs;
    let finalEnd = endMs;
    if (words.length > 0) {
      const firstW = words[0]!;
      if (firstW.startMs < finalStart) {
        sanitizedCounter.count += 1;
        finalStart = firstW.startMs;
      }
      const lastWEnd = words[words.length - 1]!.endMs;
      if (lastWEnd > finalEnd) {
        sanitizedCounter.count += 1;
        finalEnd = lastWEnd;
      }
    }

    return {
      lineIndex: typeof src.lineIndex === 'number' && Number.isFinite(src.lineIndex) ? src.lineIndex : idx,
      lrcStartMs,
      startMs: finalStart,
      endMs: finalEnd,
      speechEndMs: clamp(speechEndMs, finalStart, finalEnd),
      confidence: lineConf,
      source: src.source ?? 'aligned',
      warning: src.warning,
      rawStartMs,
      rawEndMs,
      words,
      timingFlags: new Set<TimingAnomalyFlag>(src.timingFlags ?? []),
      repaired: Boolean(src.repaired),
      alignmentSource: src.alignmentSource,
      alignmentStage: src.alignmentStage,
    };
  });

  // Clamp overlapping consecutive lines so prev.endMs <= next.startMs
  for (let i = 0; i < lines.length - 1; i++) {
    const cur = lines[i]!;
    const nxt = lines[i + 1]!;
    if (nxt.startMs < cur.startMs) {
      sanitizedCounter.count += 1;
      nxt.startMs = cur.startMs;
    }
    if (cur.endMs > nxt.startMs) {
      sanitizedCounter.count += 1;
      const limit = Math.max(cur.startMs, nxt.startMs);
      cur.endMs = limit;
      if (cur.speechEndMs > limit) {
        cur.speechEndMs = limit;
      }
      // Clamp any overflowing words in cur cleanly inside [cur.startMs, limit]
      if (cur.words.length > 0 && cur.words[cur.words.length - 1]!.endMs > limit) {
        const spokenIdx = cur.words
          .map((w, wi) => (w.syllables > 0 ? wi : -1))
          .filter((wi) => wi >= 0);
        if (spokenIdx.length > 0 && limit - cur.startMs >= spokenIdx.length) {
          for (let wi = cur.words.length - 1; wi >= 0; wi--) {
            const w = cur.words[wi]!;
            const minDur = w.syllables > 0 ? PACING_MIN_SPOKEN_WORD_MS : 0;
            if (w.endMs > limit) w.endMs = limit;
            if (w.startMs > w.endMs - minDur) {
              w.startMs = Math.max(cur.startMs, w.endMs - minDur);
            }
          }
          for (let wi = 0; wi < cur.words.length; wi++) {
            const w = cur.words[wi]!;
            const minDur = w.syllables > 0 ? PACING_MIN_SPOKEN_WORD_MS : 0;
            if (wi > 0 && w.startMs < cur.words[wi - 1]!.endMs) {
              w.startMs = cur.words[wi - 1]!.endMs;
            }
            if (w.endMs < w.startMs + minDur) {
              w.endMs = w.startMs + minDur;
            }
          }
          if (cur.words[cur.words.length - 1]!.endMs > limit) {
            redistributeWordsInSpan(cur.words, spokenIdx, cur.startMs, limit);
          }
        }
      }
    }
  }

  stats.sanitizedItems = sanitizedCounter.count;

  // ── Step 2: Per-Line Anomaly Detection & Word Pacing ──────────────────────
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    // Skip non-vocal lines and trailing in-flight streaming line (kept conservative/uncapped)
    if (line.source === 'skipped_nonvocal') continue;
    if (isStreaming && i === lines.length - 1) continue;

    const spokenIndices: number[] = [];
    for (let wi = 0; wi < line.words.length; wi++) {
      if (line.words[wi]!.syllables > 0) spokenIndices.push(wi);
    }
    if (spokenIndices.length === 0) continue;

    const hasNext = i < lines.length - 1;
    const nextLineStart = hasNext ? lines[i + 1]!.startMs : Infinity;
    const maxAllowedLineEnd = Number.isFinite(nextLineStart)
      ? nextLineStart - line.startMs >= PACING_INTER_LINE_GUARD_MS + 40
        ? nextLineStart - PACING_INTER_LINE_GUARD_MS
        : nextLineStart
      : Infinity;

    const firstSpokenIdx = spokenIndices[0]!;
    const lastSpokenIdx = spokenIndices[spokenIndices.length - 1]!;
    const totalSyllables = spokenIndices.reduce((acc, wi) => acc + line.words[wi]!.syllables, 0);
    const firstSpoken = line.words[firstSpokenIdx]!;
    const lastSpoken = line.words[lastSpokenIdx]!;
    const lineSpokenSpan = Math.max(1, lastSpoken.endMs - firstSpoken.startMs);

    const explicitConfs = spokenIndices
      .filter((wi) => line.words[wi]!.hasExplicitConfidence)
      .map((wi) => line.words[wi]!.confidence);
    const hasExplicitConfs = explicitConfs.length > 0;
    const meanConf = hasExplicitConfs
      ? explicitConfs.reduce((a, b) => a + b, 0) / explicitConfs.length
      : line.confidence;

    // =========================================================================
    //  HANDS OFF THE MELODIC HOOKS!
    // =========================================================================
    //  A genuine 2-second sung note on a 1–2 word chorus line is NOT a bug.
    //  Do NOT chop it down to 400ms just to satisfy your tidy spreadsheet,
    //  or I swear to God I'm reverting the entire commit out of spite.
    // =========================================================================
    const isMelodicHold =
      spokenIndices.length <= 2 &&
      totalSyllables <= 5 &&
      lineSpokenSpan <= PACING_MELODIC_HOLD_MAX_LINE_MS;

    // ── 2A. Whole-line confidence flag ──
    if ((hasExplicitConfs || line.confidence < PACING_LOW_CONFIDENCE_THRESHOLD) && meanConf < PACING_LOW_CONFIDENCE_THRESHOLD) {
      addFlag(line, 'line_low_confidence');
    }

    let wholeLineRepaired = false;

    // ── 2B. Detect uniform fallback distribution ──
    // Every single word in a 6-word line has the exact same duration within
    // +-2ms? Yeah, bollocks. No human mouth works like a Swiss metronome.
    // That's a linear fallback wearing a fake mustache. Flag it loudly.
    if (spokenIndices.length >= 4) {
      const durs = spokenIndices.map((wi) => Math.max(1, line.words[wi]!.endMs - line.words[wi]!.startMs));
      const meanDur = durs.reduce((a, b) => a + b, 0) / durs.length;
      const maxDev = Math.max(...durs.map((d) => Math.abs(d - meanDur) / Math.max(1, meanDur)));
      let totalGap = 0;
      for (let k = 1; k < spokenIndices.length; k++) {
        totalGap += Math.max(
          0,
          line.words[spokenIndices[k]!]!.startMs - line.words[spokenIndices[k - 1]!]!.endMs
        );
      }
      const syls = spokenIndices.map((wi) => line.words[wi]!.syllables);
      const sylVaries = Math.max(...syls) > Math.min(...syls);
      const uniformConf =
        !hasExplicitConfs ||
        meanConf <= 0.5 ||
        Math.max(...explicitConfs) - Math.min(...explicitConfs) < 0.02;

      const charRatios = spokenIndices.map((wi) => {
        const wItem = line.words[wi]!;
        const chars = Math.max(1, wItem.text.replace(/[^a-zA-Z0-9]/g, '').length);
        return Math.max(1, wItem.endMs - wItem.startMs) / chars;
      });
      const meanCharRatio = charRatios.reduce((a, b) => a + b, 0) / charRatios.length;
      const maxCharDev = Math.max(
        ...charRatios.map((r) => Math.abs(r - meanCharRatio) / Math.max(0.01, meanCharRatio))
      );

      const isUniformEqual = maxDev <= 0.04 && sylVaries && totalGap <= 15 && uniformConf;
      const isUniformChar =
        (line.source === 'fallback_linear' || meanConf <= 0.5) &&
        maxCharDev <= 0.04 &&
        totalGap <= 15 &&
        uniformConf;

      if (isUniformEqual || isUniformChar || line.source === 'fallback_linear') {
        addFlag(line, 'line_uniform_fallback');
        const isSaneSpan =
          lineSpokenSpan >= totalSyllables * PACING_LINE_TOO_FAST_PER_SYLLABLE_MS &&
          lineSpokenSpan <= totalSyllables * PACING_LINE_TOO_SLOW_PER_SYLLABLE_MS;
        if (isSaneSpan && isUniformEqual) {
          redistributeWordsInSpan(
            line.words,
            spokenIndices,
            firstSpoken.startMs,
            lastSpoken.endMs,
            0.35
          );
          line.repaired = true;
        }
      }
    }

    // ── 2C. Detect whole-line TOO SLOW (smeared across long instrumental gap) ──
    // Whole line stretched across 10 seconds like melted cheese on a bad pizza.
    // Cap `effectiveEnd` to something biologically plausible for human lungs,
    // redistribute words cleanly inside that speech span, and dump the rest
    // into `resting`. Exception: 1–2 word sustained hooks (see rule above!).
    if (!isMelodicHold && spokenIndices.length >= 3) {
      const slowThreshold = Math.max(2600, totalSyllables * PACING_LINE_TOO_SLOW_PER_SYLLABLE_MS);
      const maxWordDur = Math.max(
        ...spokenIndices.map((wi) => line.words[wi]!.endMs - line.words[wi]!.startMs)
      );
      let sumInterGaps = 0;
      for (let k = 1; k < spokenIndices.length; k++) {
        sumInterGaps += Math.max(
          0,
          line.words[spokenIndices[k]!]!.startMs - line.words[spokenIndices[k - 1]!]!.endMs
        );
      }

      // Preserve genuine high-confidence multi-phrase lines unless a single word is absurdly dragged
      const hasHighConfPauseOnly =
        hasExplicitConfs && meanConf >= 0.78 && maxWordDur <= PACING_HARD_MAX_WORD_MS;

      if (lineSpokenSpan > slowThreshold && !hasHighConfPauseOnly) {
        addFlag(line, 'line_too_slow');
        const targetSpan = clamp(
          Math.round(totalSyllables * PACING_LINE_TOO_SLOW_TARGET_PER_SYLLABLE_MS),
          spokenIndices.length * 160,
          Math.min(lineSpokenSpan, Math.round(totalSyllables * 500 + 500))
        );
        const effectiveEnd = Math.min(firstSpoken.startMs + targetSpan, maxAllowedLineEnd);
        if (effectiveEnd < lastSpoken.endMs - 80) {
          redistributeWordsInSpan(line.words, spokenIndices, firstSpoken.startMs, effectiveEnd);
          line.speechEndMs = effectiveEnd;
          line.endMs = effectiveEnd;
          line.repaired = true;
          wholeLineRepaired = true;
          addFlag(line, 'trimmed_line_end', line.words[lastSpokenIdx]!);
          stats.trimmedLineEnds += 1;
        }
      } else if (lineSpokenSpan > slowThreshold && sumInterGaps > lineSpokenSpan * 0.55) {
        addFlag(line, 'line_too_slow');
      }
    }

    // ── 2D. Detect whole-line TOO FAST (crushed unnaturally fast) ──
    // Either the artist turned into an auctioneer on espresso OR the aligner
    // squashed 8 words into 300ms. If empty slack actually exists before the
    // next line, expand politely with a guard buffer. If there's NO slack,
    // keep boundaries strictly non-overlapping and slap a `line_too_fast` flag
    // on it instead of vandalizing the next verse.
    if (!wholeLineRepaired && spokenIndices.length >= 3) {
      const fastThreshold = Math.max(220, totalSyllables * PACING_LINE_TOO_FAST_PER_SYLLABLE_MS);
      if (lineSpokenSpan < fastThreshold) {
        addFlag(line, 'line_too_fast');
        const targetSpan = Math.max(
          spokenIndices.length * 115,
          Math.round(totalSyllables * PACING_LINE_TARGET_EXPAND_PER_SYLLABLE_MS)
        );
        const desiredEnd = Math.min(maxAllowedLineEnd, firstSpoken.startMs + targetSpan);
        if (desiredEnd > lastSpoken.endMs + 40) {
          redistributeWordsInSpan(line.words, spokenIndices, firstSpoken.startMs, desiredEnd);
          line.endMs = Math.max(line.endMs, desiredEnd);
          line.speechEndMs = desiredEnd;
          line.repaired = true;
          wholeLineRepaired = true;
          stats.expandedShortWords += spokenIndices.length;
        }
      }
    }

    // ── 2E. Detect whole-line SKEWED WORDS (one word eats >= 58%, >= 2 words starved) ──
    // One greedy word hoarding 80% of the bar while five others starve at
    // 30ms each — late-stage capitalism, except for timestamps.
    // Redistribute by syllable weight, UNLESS real confidence metadata says
    // a mid-line breath/clause pause is actually legit — then respect the pause.
    if (!wholeLineRepaired && spokenIndices.length >= 4) {
      const curFirst = line.words[firstSpokenIdx]!;
      const curLast = line.words[lastSpokenIdx]!;
      const curSpan = Math.max(1, curLast.endMs - curFirst.startMs);
      let maxDur = 0;
      let maxPos = 0;
      let starvedCount = 0;
      for (let k = 0; k < spokenIndices.length; k++) {
        const w = line.words[spokenIndices[k]!]!;
        const d = w.endMs - w.startMs;
        if (d > maxDur) {
          maxDur = d;
          maxPos = k;
        }
        if (d < 85) starvedCount += 1;
      }

      if (maxDur / curSpan >= 0.58 && starvedCount >= 2) {
        addFlag(line, 'line_skewed_words');

        // Partition into phrase segments separated by high-confidence internal clause pauses (>= 220ms)
        const segments: number[][] = [];
        let seg: number[] = [firstSpokenIdx];
        for (let k = 1; k < spokenIndices.length; k++) {
          const curIdx = spokenIndices[k]!;
          const prevW = line.words[spokenIndices[k - 1]!]!;
          const curW = line.words[curIdx]!;
          const gap = curW.startMs - prevW.endMs;
          const highConfFlanks =
            prevW.hasExplicitConfidence &&
            curW.hasExplicitConfidence &&
            prevW.confidence >= PACING_HIGH_CONFIDENCE_ANCHOR &&
            curW.confidence >= PACING_HIGH_CONFIDENCE_ANCHOR;
          if (gap >= 220 && highConfFlanks) {
            segments.push(seg);
            seg = [curIdx];
          } else {
            seg.push(curIdx);
          }
        }
        segments.push(seg);

        const domWordIdx = spokenIndices[maxPos]!;
        const targetSeg = segments.find((s) => s.includes(domWordIdx)) ?? spokenIndices;
        if (targetSeg.length >= 2) {
          const segFirstIdx = targetSeg[0]!;
          const segLastIdx = targetSeg[targetSeg.length - 1]!;
          const segStart = line.words[segFirstIdx]!.startMs;
          let segEnd = line.words[segLastIdx]!.endMs;
          const segSyllables = targetSeg.reduce((acc, wi) => acc + line.words[wi]!.syllables, 0);
          const reasonableSegMax = Math.max(1200, segSyllables * 420);
          const isLastSegment = segLastIdx === lastSpokenIdx;
          if (isLastSegment && segEnd - segStart > reasonableSegMax) {
            segEnd = segStart + reasonableSegMax;
            line.speechEndMs = segEnd;
            line.endMs = segEnd;
            stats.trimmedLineEnds += 1;
            addFlag(line, 'trimmed_line_end', line.words[segLastIdx]!);
          }
          redistributeWordsInSpan(line.words, targetSeg, segStart, segEnd);
          line.repaired = true;
          stats.expandedShortWords += starvedCount;
          stats.cappedLongWords += 1;
        }
      }
    }

    // ── 2F. Single-Word Rush Repair (ultra-short words) ──
    // Anti-flashbang logic: stop 20ms words from detonating across the screen
    // in literally two frames at 120Hz.
    // Borrow unused slack from the adjacent gap FIRST, then cautiously skim
    // from over-long neighbors inside the SAME line. NEVER shove `nextLine`
    // late — pushing line drift downhill causes a rolling car crash by verse 2.
    {
      const curFirst = line.words[firstSpokenIdx]!;
      const curLast = line.words[lastSpokenIdx]!;
      const curSpan = Math.max(1, curLast.endMs - curFirst.startMs);
      const sylPerSec = totalSyllables / Math.max(0.1, curSpan / 1000);
      const avgWordMs = curSpan / spokenIndices.length;
      // Scale minimum down gently inside dense double-time rap clusters
      const denseFactor =
        sylPerSec > 7.5 || avgWordMs < 130 ? clamp(avgWordMs / 130, 0.55, 0.9) : 1;

      for (let k = 0; k < spokenIndices.length; k++) {
        const wi = spokenIndices[k]!;
        const w = line.words[wi]!;
        const minDur = computeMinWordDurMs(w.syllables, denseFactor);
        let dur = w.endMs - w.startMs;
        if (dur >= minDur) continue;

        let needed = minDur - dur;
        const origDur = dur;

        // 1) Borrow from trailing empty gap first
        const nextLimit =
          k < spokenIndices.length - 1
            ? line.words[spokenIndices[k + 1]!]!.startMs
            : maxAllowedLineEnd;
        const trailingGap = Math.max(0, nextLimit - w.endMs);
        if (trailingGap > 0) {
          const take = Math.min(needed, trailingGap);
          w.endMs += take;
          needed -= take;
        }

        // 2) Borrow from leading empty gap next (never before line.startMs)
        if (needed > 0) {
          const prevLimit =
            k > 0 ? line.words[spokenIndices[k - 1]!]!.endMs : line.startMs;
          const leadingGap = Math.max(0, w.startMs - prevLimit);
          if (leadingGap > 0) {
            const take = Math.min(needed, leadingGap);
            w.startMs -= take;
            needed -= take;
          }
        }

        // 3) Borrow cautiously from over-long same-line neighbor
        if (needed > 0 && k < spokenIndices.length - 1) {
          const nextW = line.words[spokenIndices[k + 1]!]!;
          const nextMin = computeMinWordDurMs(nextW.syllables, denseFactor);
          const nextDur = nextW.endMs - nextW.startMs;
          const highConfThresh = nextW.confidence >= 0.85 ? 450 : 220;
          const surplus = nextDur - Math.max(highConfThresh, Math.round(nextMin * 1.35));
          if (surplus > 10) {
            const take = Math.min(needed, surplus);
            w.endMs += take;
            nextW.startMs += take;
            needed -= take;
          }
        }

        if (needed > 0 && k > 0) {
          const prevW = line.words[spokenIndices[k - 1]!]!;
          const prevMin = computeMinWordDurMs(prevW.syllables, denseFactor);
          const prevDur = prevW.endMs - prevW.startMs;
          const highConfThresh = prevW.confidence >= 0.85 ? 450 : 220;
          const surplus = prevDur - Math.max(highConfThresh, Math.round(prevMin * 1.35));
          if (surplus > 10) {
            const take = Math.min(needed, surplus);
            prevW.endMs -= take;
            w.startMs -= take;
            needed -= take;
          }
        }

        dur = w.endMs - w.startMs;
        if (dur - origDur >= 10) {
          line.repaired = true;
          stats.expandedShortWords += 1;
        }
        if (dur < minDur - 5) {
          // Sometimes the rapper really IS spitting 10 syllables a second and the
          // aligner isn't even lying. When the cluster budget is genuinely maxed out,
          // scale proportionally inside the box, flag `compressed_word`, and shut up.
          addFlag(line, 'compressed_word', w);
        }
      }
    }

    // ── 2G. Single-Word & Line-Ending Drag Repair ──
    for (let k = 0; k < spokenIndices.length; k++) {
      const wi = spokenIndices[k]!;
      const w = line.words[wi]!;
      const dur = w.endMs - w.startMs;
      const isLastSpoken = k === spokenIndices.length - 1;
      const maxWordDur = computeMaxWordDurMs(w.syllables);
      const hardCap = isMelodicHold
        ? PACING_MELODIC_HOLD_MAX_WORD_MS
        : PACING_HARD_MAX_WORD_MS;

      if (isLastSpoken) {
        // No, mate, nobody held a single one-syllable word for 5.2 seconds across
        // an empty beat drop while waiting for the drums to come back.
        // Cap the greedy bastard cleanly and let the trailing silence sit in calm,
        // dignified `resting` state instead of crawling at 3% per second.
        const endCap = isMelodicHold
          ? PACING_MELODIC_HOLD_MAX_WORD_MS
          : Math.min(hardCap, maxWordDur);
        if (dur > endCap) {
          w.endMs = Math.round(w.startMs + endCap);
          addFlag(line, 'trimmed_line_end', w);
          addFlag(line, 'capped_word', w);
          line.speechEndMs = w.endMs;
          line.endMs = w.endMs;
          line.repaired = true;
          stats.trimmedLineEnds += 1;
          stats.cappedLongWords += 1;
        }
      } else {
        // When one word swallows 2 seconds while its neighbor gets crushed to
        // 35ms, the aligner almost certainly tripped over a breath or beat hit.
        // Cap the hog and share scraps across contiguous starved neighbors ONLY —
        // never smear a whole unrelated clause just to make durations look pretty.
        const swallowedThresh = Math.max(
          PACING_SWALLOWED_PAUSE_MIN_MS,
          w.syllables * PACING_SWALLOWED_PAUSE_PER_SYLLABLE_MS
        );
        const prevW = k > 0 ? line.words[spokenIndices[k - 1]!]! : null;
        const nextW = line.words[spokenIndices[k + 1]!]!;
        const prevDur = prevW ? prevW.endMs - prevW.startMs : Infinity;
        const nextDur = nextW.endMs - nextW.startMs;
        const neighborStarved =
          prevDur < PACING_STARVED_NEIGHBOR_MS || nextDur < PACING_STARVED_NEIGHBOR_MS;

        const shouldCap =
          dur > hardCap ||
          (dur > swallowedThresh && (neighborStarved || w.confidence < 0.72)) ||
          (dur > maxWordDur && w.confidence < 0.65);

        if (shouldCap) {
          const targetCap = Math.min(hardCap, maxWordDur);
          w.endMs = Math.round(w.startMs + targetCap);
          addFlag(line, 'capped_word', w);
          line.repaired = true;
          stats.cappedLongWords += 1;

          // If the immediately following word was starved, let it reclaim healthy start room
          const nextCurDur = nextW.endMs - nextW.startMs;
          const nextMin = computeMinWordDurMs(nextW.syllables);
          if (nextCurDur < nextMin) {
            const freedGap = Math.max(0, nextW.startMs - w.endMs);
            const reclaim = Math.min(nextMin - nextCurDur, freedGap);
            if (reclaim > 0) {
              nextW.startMs -= reclaim;
              stats.expandedShortWords += 1;
            }
          }
        }
      }
    }

    // ── 2H. Re-attach punctuation-only tokens & finalize line boundaries ──
    for (let wi = 0; wi < line.words.length; wi++) {
      const w = line.words[wi]!;
      if (w.syllables > 0) continue;
      const prev = wi > 0 ? line.words[wi - 1]! : null;
      const next = wi < line.words.length - 1 ? line.words[wi + 1]! : null;
      if (prev) {
        w.startMs = prev.endMs;
        w.endMs = next ? Math.min(prev.endMs, next.startMs) : prev.endMs;
      } else if (next) {
        w.startMs = next.startMs;
        w.endMs = next.startMs;
      } else {
        w.startMs = line.startMs;
        w.endMs = line.startMs;
      }
    }

    const updatedFirst = line.words[firstSpokenIdx]!;
    const updatedLast = line.words[lastSpokenIdx]!;
    if (updatedFirst.startMs < line.startMs) {
      line.startMs = updatedFirst.startMs;
    }
    if (line.timingFlags.has('trimmed_line_end') || line.timingFlags.has('line_too_slow')) {
      line.speechEndMs = updatedLast.endMs;
      line.endMs = updatedLast.endMs;
    } else {
      if (updatedLast.endMs > line.endMs) {
        line.endMs = updatedLast.endMs;
      }
      line.speechEndMs = clamp(
        Math.min(line.speechEndMs, updatedLast.endMs),
        updatedFirst.startMs,
        line.endMs
      );
      if (line.speechEndMs < updatedLast.endMs) {
        line.speechEndMs = updatedLast.endMs;
      }
    }
  }

  // Final pass: guarantee strict cross-line non-overlap and tally stats
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (i < lines.length - 1 && line.endMs > lines[i + 1]!.startMs) {
      const cap = Math.max(line.startMs, lines[i + 1]!.startMs);
      line.endMs = cap;
      if (line.speechEndMs > cap) {
        line.speechEndMs = cap;
      }
    }
    if (line.repaired) stats.repairedLines += 1;
    for (const f of line.timingFlags) {
      stats.flagCounts[f] = (stats.flagCounts[f] ?? 0) + 1;
    }
  }

  return {
    lines: lines.map(finalizeLine),
    stats,
  };
}

/**
 * Format a compact tooltip string summarizing timing pacing stats & active line diagnostics.
 */
export function formatPacingTooltip(
  stats: PacingStats | null | undefined,
  activeLineFlags?: readonly TimingAnomalyFlag[]
): string {
  if (!stats) return '';
  const parts: string[] = [];
  if (stats.mode === 'raw') {
    parts.push('Timing pacing: Raw Aligner');
  } else {
    const details: string[] = [];
    if (stats.expandedShortWords > 0) details.push(`${stats.expandedShortWords} short fixed`);
    if (stats.trimmedLineEnds > 0) details.push(`${stats.trimmedLineEnds} ends trimmed`);
    if (stats.cappedLongWords > stats.trimmedLineEnds) {
      details.push(`${stats.cappedLongWords - stats.trimmedLineEnds} capped`);
    }
    if (stats.repairedLines > 0) details.push(`${stats.repairedLines} lines repaired`);
    parts.push(
      details.length > 0
        ? `Timing pacing: Balanced (${details.join(', ')})`
        : 'Timing pacing: Balanced (clean)'
    );
  }
  if (activeLineFlags && activeLineFlags.length > 0) {
    parts.push(`Active line: ${activeLineFlags.join(', ')}`);
  }
  return parts.join(' • ');
}

// ── Offscreen Karaoke Line & Break Culling Helpers ────────────────────────────

/**
 * Compute geometry-preserving offscreen culling window for Fullscreen Karaoke.
 * Never culls while userScrolled === true.
 */
// Pure helpers extracted here so Vitest can torture-test our math without
// spinning up Electron, jsdom, or three haunted Wayland windows.
// Keep culling conservative — over-culling by 1 line causes flicker,
// under-culling by 4 extra lines costs basically sweet fuck-all.
export function computeKaraokeCullWindow(
  params: KaraokeCullWindowParams
): KaraokeCullWindowResult {
  const { lineCount, focusLineIndex, userScrolled, containerH, approxLineH } = params;
  if (lineCount <= 0) {
    return {
      cullEnabled: false,
      cullRadius: KARAOKE_CULL_MIN_RADIUS,
      visibleStart: 0,
      visibleEnd: -1,
    };
  }

  const safeLineH = Math.max(
    24,
    Number.isFinite(approxLineH) && approxLineH > 0 ? approxLineH : 44
  );
  const dynamicRadius =
    Number.isFinite(containerH) && containerH > 0
      ? Math.ceil(containerH / safeLineH) + KARAOKE_CULL_OVERSCAN_LINES
      : KARAOKE_CULL_MIN_RADIUS;
  const cullRadius = Math.max(KARAOKE_CULL_MIN_RADIUS, dynamicRadius);

  if (userScrolled) {
    return {
      cullEnabled: false,
      cullRadius,
      visibleStart: 0,
      visibleEnd: lineCount - 1,
    };
  }

  // Intro (before line 0): keep top lines visible and cull only lines far below fold
  if (focusLineIndex < 0) {
    const introVisibleCount = Math.max(KARAOKE_CULL_INTRO_VISIBLE_MIN, cullRadius * 2);
    return {
      cullEnabled: lineCount > introVisibleCount,
      cullRadius,
      visibleStart: 0,
      visibleEnd: Math.min(lineCount - 1, introVisibleCount - 1),
    };
  }

  const clampedFocus = clamp(focusLineIndex, 0, lineCount - 1);
  const visibleStart = Math.max(0, clampedFocus - cullRadius);
  const visibleEnd = Math.min(lineCount - 1, clampedFocus + cullRadius);
  return {
    cullEnabled: visibleStart > 0 || visibleEnd < lineCount - 1,
    cullRadius,
    visibleStart,
    visibleEnd,
  };
}

export function isKaraokeLineCulled(
  lineIndex: number,
  window: KaraokeCullWindowResult
): boolean {
  if (!window.cullEnabled) return false;
  return lineIndex < window.visibleStart || lineIndex > window.visibleEnd;
}

export function isKaraokeBreakCulled(
  afterLineIndex: number,
  breakId: string,
  activeBreakId: string | null | undefined,
  userScrolled: boolean,
  window: KaraokeCullWindowResult
): boolean {
  if (userScrolled || !window.cullEnabled) return false;
  if (activeBreakId && breakId === activeBreakId) return false;
  if (afterLineIndex < 0) {
    return window.visibleStart > 0;
  }
  return afterLineIndex < window.visibleStart - 1 || afterLineIndex > window.visibleEnd;
}

// ── Track Identity Helpers (Avoid Same-Track Scroll-Y Hard Reset) ────────────

export function buildKaraokeTrackIdentity(
  trackId: string | null | undefined,
  baseLrcHash: string | null | undefined,
  hasLines: boolean
): string {
  return `${trackId ?? ''}|${baseLrcHash ?? ''}|${hasLines ? '1' : '0'}`;
}

export function shouldResetKaraokeScrollTrack(
  prevIdentity: string,
  nextIdentity: string
): boolean {
  return prevIdentity !== nextIdentity;
}
