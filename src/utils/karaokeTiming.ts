import type { AlignedLine, LyricLine, LyricWord } from '../types';
import { resolveActiveWordTiming } from '../audio/lyricSyncPostprocess';

export interface InstrumentalBreak {
  id: string;
  afterLineIndex: number; // -1 for intro break before line 0
  startMs: number;
  endMs: number;
  fadeOutMs: number; // endMs - 220ms
}

export interface PreparedKaraokeLine {
  index: number;
  text: string;
  startMs: number;
  rawEndMs: number;
  vocalEndMs: number;
  /** Unstripped vocal end timestamp (pre-hideAdlibs) used for instrumental break protection. */
  originalVocalEndMs: number;
  /** True end of main vocal speech from AI Word-Sync (source-track time). */
  speechEndMs?: number;
  /** True when aligned by Wave 4 AI Word-Sync. */
  aiAligned?: boolean;
  section?: string | null;
  nativeWordSynced: boolean;
  words: LyricWord[];
}

export interface PreparedKaraokeTimeline {
  lines: PreparedKaraokeLine[];
  breaks: InstrumentalBreak[];
}

export interface KaraokeFrameEvaluation {
  activeLineIndex: number;
  lineProgress: number; // curved [0..1]
  rawLineProgress: number; // linear [0..1]
  wordIndex: number;
  wordProgress: number; // curved [0..1]
  activeBreakId: string | null;
  activeBreakAfterLine: number | null;
  breakOpacity: number; // [0..1] with smooth fade-in and collapse fade-out
  dot1: number; // [0..1]
  dot2: number; // [0..1]
  dot3: number; // [0..1]
  nextLinePrewarm: number; // [0..1] during final 250ms before nextLine.startMs
  prewarmLineIndex: number;
  /** True when an AI-aligned active line has finished singing (`speechEndMs`) and rests cleanly until next line. */
  isRestingAfterSpeech: boolean;
  /** True when playhead is inside an inter-word gap after the active word's endMs and before the next word's startMs. */
  inInterWordGap: boolean;
}

export interface WordTimingWeight {
  syllables: number;
  punctPauseSec: number;
  isAdlib: boolean;
}

const BREATHING_TAIL_BUFFER_MS = 600;
const CHORUS_SECTION_REGEX = /\b(chorus|hook|refrain|pre-?chorus|post-?chorus)\b/i;
const INSTRUMENTAL_MARKER_REGEX = /^(?:[♪♫♩♬🎵🎶\s•·….\-—–_~*]+|\[(?:instrumental|music|interlude|break|beat|solo|guitar solo|piano|outro|intro)\])$/i;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function stripParentheticalAdlibs(text: string): string {
  return text.replace(/\s*\([^)]*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}

function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) * 0.5;
}

function normalizeSection(section?: string | null): string {
  return (section ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isSameChorusSection(a?: string | null, b?: string | null): boolean {
  const na = normalizeSection(a);
  const nb = normalizeSection(b);
  if (!na || !nb) return false;
  return na === nb && CHORUS_SECTION_REGEX.test(na);
}

/**
 * Fast English syllable counting heuristic tuned for rap/melodic vocals.
 * Always returns >= 1 for any non-empty word token.
 */
export function countSyllables(rawWord: string): number {
  const w = rawWord.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 1;
  if (w.length <= 3) return 1;

  // Strip common silent endings carefully (preserve consonant + -le like "bubble")
  let cleaned = w;
  if (/(?:[^laeiouy]es|[^td]ed)$/.test(cleaned)) {
    cleaned = cleaned.replace(/(?:es|ed)$/, '');
  } else if (/[^laeiouy]e$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -1);
  }

  // Leading y acts as consonant
  cleaned = cleaned.replace(/^y/, '');

  const clusters = cleaned.match(/[aeiouy]{1,2}/g);
  let count = clusters ? clusters.length : 1;

  // Vowel hiatus pairs that typically split into two sung syllables
  const hiatus = cleaned.match(/(?:ia|io|eo|ua)/g);
  if (hiatus) count += hiatus.length;

  return Math.max(1, count);
}

/**
 * Punctuation micro-pause & adlib weight per token:
 * - Comma `,`: +0.18s
 * - Dash / ellipsis `—`, `–`, `--`, `...`, `…`: +0.25s
 * - Parenthetical adlib `(yeah)`: +0.12s
 * - Sentence-ending punctuation `.`, `!`, `?`: +0.14s
 */
export function getWordTimingWeight(token: string): WordTimingWeight {
  const trimmed = token.trim();
  const isAdlib = /^\([^)]+\)[,.;:!?—–…]*$/.test(trimmed) || trimmed.includes('(') || trimmed.includes(')');
  let punctPauseSec = 0;

  if (isAdlib) punctPauseSec += 0.12;
  if (/,\s*$/.test(trimmed)) punctPauseSec += 0.18;
  if (/(?:—|–|--|\.\.\.|…)\s*$/.test(trimmed)) {
    punctPauseSec += 0.25;
  } else if (/[.!?]\s*$/.test(trimmed)) {
    punctPauseSec += 0.14;
  }

  return {
    syllables: countSyllables(trimmed),
    punctPauseSec,
    isAdlib,
  };
}

/**
 * BPM-aware syllables-per-second prior calibrated for melodic rap/hip-hop & ballads.
 * Accounts for double-time trap BPMs (140–185 BPM) where vocals are often sung in half-time
 * so melodic choruses never race ahead.
 */
export function getSyllablesPerSecond(bpm?: number | null): number {
  if (!bpm || !Number.isFinite(bpm) || bpm <= 0) return 3.35;
  const b = clamp(bpm, 60, 210);
  if (b <= 100) return 2.7;
  if (b <= 130) return 2.7 + ((b - 100) / 30) * 0.7;
  if (b <= 165) return 3.4 + ((b - 130) / 35) * 0.6;
  return clamp(4.0 + ((b - 165) / 45) * 0.35, 2.7, 4.35);
}

/**
 * Subtle easeOutCubic musical blend so word fills enter responsively and settle naturally.
 */
export function applyMusicalCurve(t: number): number {
  const x = clamp(t, 0, 1);
  const easeOutCubic = 1 - Math.pow(1 - x, 3);
  return x * 0.78 + easeOutCubic * 0.22;
}

function tokenizeLineText(rawText: string, hideAdlibs: boolean): { baseText: string; tokens: string[] } {
  const baseText = (hideAdlibs ? stripParentheticalAdlibs(rawText) || rawText : rawText)
    .replace(/\s+([,.;:!?…)\]])(?!\d)/g, '$1')
    .trim();
  const rawTokens = baseText.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  for (const tok of rawTokens) {
    if (tokens.length > 0 && /^[,.;:!?…—–)\]]+$/.test(tok)) {
      tokens[tokens.length - 1] = `${tokens[tokens.length - 1]}${tok}`;
    } else {
      tokens.push(tok);
    }
  }
  return { baseText, tokens };
}

function distributeTokensBySyllables(
  tokens: string[],
  startMs: number,
  vocalEndMs: number,
  sylPerSec: number
): LyricWord[] {
  if (tokens.length === 0) return [];
  const weights = tokens.map((tok, wi) => {
    const wt = getWordTimingWeight(tok);
    const baseSec = wt.syllables / sylPerSec + wt.punctPauseSec;
    // Slight natural hold on final word of a bar (vowel release / phrase tail)
    const tailHold = wi === tokens.length - 1 ? Math.min(0.42, 0.16 + wt.syllables * 0.08) : 0;
    return Math.max(0.1, baseSec + tailHold);
  });

  const effectiveVocalMs = Math.max(200, vocalEndMs - startMs);
  const totalWeight = weights.reduce((acc, s) => acc + s, 0) || tokens.length;
  let cursorMs = startMs;

  return tokens.map((text, wi) => {
    const share = (weights[wi] ?? 1) / totalWeight;
    const minWordMs = Math.min(45, effectiveVocalMs / Math.max(1, tokens.length));
    const wordDur =
      wi === tokens.length - 1
        ? Math.max(minWordMs, vocalEndMs - cursorMs)
        : Math.max(minWordMs, effectiveVocalMs * share);
    const wStart = cursorMs;
    const wEnd =
      wi === tokens.length - 1
        ? Math.max(wStart + minWordMs, vocalEndMs)
        : Math.min(vocalEndMs, wStart + wordDur);
    cursorMs = wEnd;
    return { text, startMs: wStart, endMs: wEnd };
  });
}

function getLocalMedianGapMs(allGapsMs: number[], index: number, fallbackMs: number): number {
  const neighbors: number[] = [];
  for (let offset = -4; offset <= 4; offset++) {
    if (offset === 0) continue;
    const j = index + offset;
    if (j < 0 || j >= allGapsMs.length) continue;
    const g = allGapsMs[j]!;
    if (g >= 800 && g <= 10500) {
      neighbors.push(g);
    }
  }
  return medianOf(neighbors) ?? fallbackMs;
}

export function prepareKaraokeTimeline(
  lines: LyricLine[],
  options: {
    bpm?: number | null;
    vocalPacingMultiplier?: number;
    hideAdlibs?: boolean;
  } = {}
): PreparedKaraokeTimeline {
  if (!lines || lines.length === 0) {
    return { lines: [], breaks: [] };
  }

  const bpmSylPerSec = getSyllablesPerSecond(options.bpm);
  const pacing = clamp(options.vocalPacingMultiplier ?? 1.0, 0.75, 1.35);
  const hideAdlibs = Boolean(options.hideAdlibs);

  // Measure the song's own rhythmic cadence from line timestamps so melodic ballads
  // and brisk rap tracks both pace naturally without racing ahead.
  const allRawGapsMs: number[] = [];
  const normalGapsMs: number[] = [];
  const observedRates: number[] = [];

  for (let i = 0; i < lines.length - 1; i++) {
    const cur = lines[i]!;
    const nxt = lines[i + 1]!;
    const gap = Math.max(0, nxt.startMs - cur.startMs);
    allRawGapsMs.push(gap);
    if (gap >= 800 && gap <= 10500) {
      normalGapsMs.push(gap);
    }
    if (gap >= 1200 && gap <= 8000 && !INSTRUMENTAL_MARKER_REGEX.test(cur.text.trim())) {
      const { tokens } = tokenizeLineText(cur.text, false);
      const syls = tokens.reduce((acc, t) => acc + countSyllables(t), 0);
      if (syls >= 2) {
        observedRates.push(syls / (gap / 1000));
      }
    }
  }

  const songMedianGapMs = medianOf(normalGapsMs) ?? 3600;
  const observedSylMedian = observedRates.length >= 3 ? medianOf(observedRates) : null;
  const effectiveSylPerSec =
    observedSylMedian !== null
      ? clamp(bpmSylPerSec * 0.45 + clamp(observedSylMedian, 1.8, 4.4) * 0.55, 2.0, 4.4)
      : bpmSylPerSec;

  const pacingNorm = (pacing - 0.75) / 0.6; // [0..1]
  const normalFloorRatio = 0.68 + pacingNorm * 0.2; // 0.68 (tight) -> 0.76 (natural) -> 0.88 (relaxed)
  const normalCapRatio = 0.86 + pacingNorm * 0.1; // 0.86 -> 0.90 -> 0.96

  const preparedLines: PreparedKaraokeLine[] = lines.map((line, idx) => {
    const nextLine = lines[idx + 1];
    const rawEndMs =
      nextLine && nextLine.startMs > line.startMs
        ? nextLine.startMs
        : Math.max(line.endMs, line.startMs + 1200);
    const rawGapMs = Math.max(250, rawEndMs - line.startMs);
    const rawGapSec = rawGapMs / 1000;
    const isLastLine = idx === lines.length - 1;
    const localMedianGapMs = getLocalMedianGapMs(allRawGapsMs, idx, songMedianGapMs);
    const sameChorus = Boolean(nextLine && isSameChorusSection(line.section, nextLine.section));

    // 1. Native word-level timestamps with corruption / pathological-rush auto-healing
    if (line.words && line.words.length > 0) {
      // Preserve pre-adlib vocal end timestamp so hideAdlibs never fabricates phantom breaks
      const rawMaxWordEnd = line.words.reduce(
        (maxEnd, w) => Math.max(maxEnd, Math.min(w.endMs, rawEndMs)),
        line.startMs + 250
      );

      let cleaned = line.words
        .map((w) => ({
          text: hideAdlibs ? stripParentheticalAdlibs(w.text) : w.text.trim(),
          startMs: Math.max(line.startMs, Math.min(w.startMs, rawEndMs)),
          endMs: Math.max(line.startMs, Math.min(w.endMs, rawEndMs)),
        }))
        .filter((w) => w.text.length > 0);
      if (cleaned.length === 0) {
        cleaned = line.words
          .map((w) => ({
            text: w.text.trim(),
            startMs: Math.max(line.startMs, Math.min(w.startMs, rawEndMs)),
            endMs: Math.max(line.startMs, Math.min(w.endMs, rawEndMs)),
          }))
          .filter((w) => w.text.length > 0);
      }

      const merged: LyricWord[] = [];
      for (const w of cleaned) {
        if (merged.length > 0 && /^[,.;:!?…—–)\]]+$/.test(w.text)) {
          const prev = merged[merged.length - 1]!;
          prev.text = `${prev.text}${w.text}`;
          prev.endMs = Math.max(prev.endMs, w.endMs);
        } else {
          merged.push({ ...w });
        }
      }

      // Enforce monotonic ordering without mutating valid timestamps
      for (let wi = 0; wi < merged.length; wi++) {
        const w = merged[wi]!;
        if (wi > 0) {
          const prev = merged[wi - 1]!;
          if (w.startMs < prev.startMs) {
            w.startMs = prev.endMs;
          }
        }
        if (w.endMs < w.startMs) {
          w.endMs = Math.min(rawEndMs, w.startMs + 80);
        }
      }

      const firstStart = merged[0]?.startMs ?? line.startMs;
      const lastWordEnd = merged[merged.length - 1]?.endMs ?? rawEndMs;
      const wordSpanSec = Math.max(0.05, (lastWordEnd - firstStart) / 1000);
      const totalSyllables = merged.reduce((acc, w) => acc + countSyllables(w.text), 0);

      // Detect corrupted / overly compressed forced-alignment word timings (e.g. an entire
      // chorus line crammed into 0.7s inside a 6s bar, which races visually & triggers fake 3 dots)
      let collapsedCount = 0;
      for (let wi = 0; wi < merged.length; wi++) {
        const w = merged[wi]!;
        const prev = wi > 0 ? merged[wi - 1]! : null;
        if (w.endMs - w.startMs <= 45 || (prev && Math.abs(w.startMs - prev.startMs) <= 5)) {
          collapsedCount++;
        }
      }

      const isDegenerate = merged.length >= 3 && collapsedCount >= Math.ceil(merged.length * 0.5);
      const isImplausiblyFast =
        merged.length >= 3 &&
        totalSyllables >= 4 &&
        totalSyllables / wordSpanSec > 7.5 &&
        rawGapSec >= 2.8 &&
        wordSpanSec < rawGapSec * 0.42;

      const displayText = (hideAdlibs ? stripParentheticalAdlibs(line.text) || line.text : line.text).replace(
        /\s+([,.;:!?…)\]])(?!\d)/g,
        '$1'
      );

      if (isDegenerate || isImplausiblyFast) {
        // Auto-heal compressed/corrupted word timestamps so this line flows smoothly
        const tokens = merged.map((w) => w.text);
        const estWeights = tokens.map((tok, wi) => {
          const wt = getWordTimingWeight(tok);
          const tailHold = wi === tokens.length - 1 ? Math.min(0.4, 0.15 + wt.syllables * 0.08) : 0;
          return Math.max(0.1, wt.syllables / effectiveSylPerSec + wt.punctPauseSec + tailHold);
        });
        const estSec = estWeights.reduce((a, b) => a + b, 0) * pacing;
        const potentialInterlude =
          !isLastLine &&
          !sameChorus &&
          rawGapSec >= 7.5 &&
          rawGapSec - estSec >= 4.6 &&
          rawGapSec >= (localMedianGapMs / 1000) * 1.8;

        const healedSec = potentialInterlude
          ? clamp(estSec, Math.min(rawGapSec * 0.9, 1.0), rawGapSec * 0.9)
          : clamp(estSec, rawGapSec * normalFloorRatio, rawGapSec * normalCapRatio);
        const healedEndMs = line.startMs + healedSec * 1000;
        const healedWords = distributeTokensBySyllables(tokens, line.startMs, healedEndMs, effectiveSylPerSec);

        return {
          index: idx,
          text: displayText,
          startMs: line.startMs,
          rawEndMs,
          vocalEndMs: healedEndMs,
          originalVocalEndMs: Math.max(healedEndMs, rawMaxWordEnd),
          section: line.section ?? null,
          nativeWordSynced: false,
          words: healedWords,
        };
      }

      const vocalEndMs = Math.max(line.startMs + 250, Math.min(rawEndMs, lastWordEnd));

      return {
        index: idx,
        text: displayText,
        startMs: line.startMs,
        rawEndMs,
        vocalEndMs,
        originalVocalEndMs: Math.max(vocalEndMs, rawMaxWordEnd),
        section: line.section ?? null,
        nativeWordSynced: true,
        words: merged,
      };
    }

    // 2. Smart cadence-calibrated pacing for line-level .LRC files
    const { baseText, tokens } = tokenizeLineText(line.text, hideAdlibs);
    if (tokens.length === 0 || INSTRUMENTAL_MARKER_REGEX.test(baseText)) {
      return {
        index: idx,
        text: baseText,
        startMs: line.startMs,
        rawEndMs,
        vocalEndMs: Math.min(rawEndMs, line.startMs + 400),
        originalVocalEndMs: Math.min(rawEndMs, line.startMs + 400),
        section: line.section ?? null,
        nativeWordSynced: false,
        words: [],
      };
    }

    const weights = tokens.map((tok, wi) => {
      const wt = getWordTimingWeight(tok);
      const baseSec = wt.syllables / effectiveSylPerSec + wt.punctPauseSec;
      const tailHold = wi === tokens.length - 1 ? Math.min(0.42, 0.16 + wt.syllables * 0.08) : 0;
      return Math.max(0.11, baseSec + tailHold);
    });
    const estimatedVocalSec = weights.reduce((acc, s) => acc + s, 0) * pacing;

    // Determine whether this gap could plausibly contain a genuine instrumental break.
    // Normal verse/chorus bars (including held melodic hooks up to ~7.5s) are NEVER rushed
    // and NEVER cut short into fake silent gaps!
    const interludeMinRawSec = sameChorus ? 10.5 : 7.5;
    const interludeMinSilenceSec = sameChorus ? 8.0 : 4.8;
    const interludeCadenceMult = sameChorus ? 2.2 : 1.8;

    const isGenuineInterludeGap =
      !isLastLine &&
      rawGapSec >= interludeMinRawSec &&
      rawGapSec - estimatedVocalSec >= interludeMinSilenceSec &&
      rawGapSec >= (localMedianGapMs / 1000) * interludeCadenceMult;

    let effectiveVocalSec: number;
    if (rawGapSec < 0.7) {
      effectiveVocalSec = rawGapSec * 0.94;
    } else if (isGenuineInterludeGap) {
      // Genuine instrumental break follows: pace the sung words naturally without stretching
      // across the entire instrumental solo, but never rush implausibly fast either.
      const totalSyls = tokens.reduce((acc, tok) => acc + countSyllables(tok), 0);
      const minRealisticSec = Math.max(0.95, totalSyls / 4.6 + 0.2);
      effectiveVocalSec = clamp(
        Math.max(estimatedVocalSec, minRealisticSec),
        0.95,
        rawGapSec * 0.9
      );
    } else {
      // Normal sung verse/chorus line: span smoothly across the bar so held notes and
      // melodic phrasing glide naturally instead of racing ahead and freezing early.
      const flooredSec = Math.max(estimatedVocalSec, rawGapSec * normalFloorRatio);
      effectiveVocalSec = Math.min(rawGapSec * normalCapRatio, Math.max(0.7, flooredSec));
    }

    const vocalEndMs = line.startMs + effectiveVocalSec * 1000;
    const words = distributeTokensBySyllables(tokens, line.startMs, vocalEndMs, effectiveSylPerSec);

    return {
      index: idx,
      text: baseText,
      startMs: line.startMs,
      rawEndMs,
      vocalEndMs,
      originalVocalEndMs: vocalEndMs,
      section: line.section ?? null,
      nativeWordSynced: false,
      words,
    };
  });

  // 3. Multi-layer protected detection of genuine long instrumental breaks (3-dot countdown)
  const breaks: InstrumentalBreak[] = [];
  const first = preparedLines[0];
  if (first && first.startMs >= 4000) {
    breaks.push({
      id: 'intro',
      afterLineIndex: -1,
      startMs: 0,
      endMs: first.startMs,
      fadeOutMs: Math.max(0, first.startMs - 220),
    });
  }

  for (let i = 0; i < preparedLines.length - 1; i++) {
    const cur = preparedLines[i]!;
    const nxt = preparedLines[i + 1]!;

    // Use unstripped vocal end so hiding adlibs never creates a phantom silent gap
    const anchorEndMs = Math.max(cur.vocalEndMs, cur.originalVocalEndMs);
    const rawLineGapMs = nxt.startMs - cur.startMs;
    const rawSilentGapMs = nxt.startMs - anchorEndMs;
    const sameChorus = isSameChorusSection(cur.section, nxt.section);
    const localMedianGapMs = getLocalMedianGapMs(allRawGapsMs, i, songMedianGapMs);

    // Multi-layer protection thresholds:
    // - Same chorus/hook section: strictly protected unless an extraordinary >=10.5s break
    // - Line-synced LRC: requires >=7.5s total line gap, >=5.0s post-vocal silence, and >=1.8x local cadence
    // - Native word-synced: requires >=6.2s total line gap, >=5.0s post-vocal silence, and >=1.65x local cadence
    const minSilentMs = sameChorus ? 8500 : 5000;
    const minRawGapMs = sameChorus ? 10500 : cur.nativeWordSynced ? 6200 : 7500;
    const cadenceMult = sameChorus ? 2.2 : cur.nativeWordSynced ? 1.65 : 1.8;

    const passesCadenceGuard = localMedianGapMs <= 0 || rawLineGapMs >= localMedianGapMs * cadenceMult;

    if (rawSilentGapMs >= minSilentMs && rawLineGapMs >= minRawGapMs && passesCadenceGuard) {
      // Wait for natural vocal release/reverb tail before fading in the 3 dots
      const breakStartMs = anchorEndMs + BREATHING_TAIL_BUFFER_MS;
      const netBreakSpanMs = nxt.startMs - breakStartMs;
      if (netBreakSpanMs >= 4000) {
        breaks.push({
          id: `gap-${i}`,
          afterLineIndex: i,
          startMs: breakStartMs,
          endMs: nxt.startMs,
          fadeOutMs: Math.max(breakStartMs + 200, nxt.startMs - 220),
        });
      }
    }
  }

  return { lines: preparedLines, breaks };
}

// =========================================================================
//  THE CLOCK'S TRUTH ENGINE
// =========================================================================
//  Given media time in milliseconds, tell the renderer EXACTLY which line,
//  which word, and how far along the wipe should be — cleanly, smoothly,
//  and without flickering backwards when the pacer trims a dead gap.
// =========================================================================
export function evaluateKaraokeFrame(
  timeline: PreparedKaraokeTimeline,
  currentTimeMs: number
): KaraokeFrameEvaluation {
  const { lines, breaks } = timeline;
  const n = lines.length;
  if (n === 0) {
    return {
      activeLineIndex: -1,
      lineProgress: 0,
      rawLineProgress: 0,
      wordIndex: -1,
      wordProgress: 0,
      activeBreakId: null,
      activeBreakAfterLine: null,
      breakOpacity: 0,
      dot1: 0,
      dot2: 0,
      dot3: 0,
      nextLinePrewarm: 0,
      prewarmLineIndex: -1,
      isRestingAfterSpeech: false,
      inInterWordGap: false,
    };
  }

  // Check active instrumental break first (covers intro & verified mid-song silent gaps)
  let activeBreak: InstrumentalBreak | null = null;
  for (let bi = 0; bi < breaks.length; bi++) {
    const br = breaks[bi]!;
    if (currentTimeMs >= br.startMs && currentTimeMs < br.endMs) {
      activeBreak = br;
      break;
    }
  }

  let dot1 = 0;
  let dot2 = 0;
  let dot3 = 0;
  let breakOpacity = 0;
  if (activeBreak) {
    const activeSpan = Math.max(200, activeBreak.fadeOutMs - activeBreak.startMs);
    const p = clamp((currentTimeMs - activeBreak.startMs) / activeSpan, 0, 1);
    dot1 = clamp(p / (1 / 3), 0, 1);
    dot2 = clamp((p - 1 / 3) / (1 / 3), 0, 1);
    dot3 = clamp((p - 2 / 3) / (1 / 3), 0, 1);

    const fadeIn = clamp((currentTimeMs - activeBreak.startMs) / 300, 0, 1);
    const fadeOutSpan = Math.max(120, activeBreak.endMs - activeBreak.fadeOutMs);
    const fadeOut =
      currentTimeMs >= activeBreak.fadeOutMs
        ? clamp((activeBreak.endMs - currentTimeMs) / fadeOutSpan, 0, 1)
        : 1;
    breakOpacity = Math.min(fadeIn, fadeOut);
  }

  // Before first lyric line
  const first = lines[0]!;
  if (currentTimeMs < first.startMs) {
    const timeToFirst = first.startMs - currentTimeMs;
    const prewarm = timeToFirst >= 0 && timeToFirst <= 250 ? clamp(1 - timeToFirst / 250, 0, 1) : 0;
    return {
      activeLineIndex: -1,
      lineProgress: 0,
      rawLineProgress: 0,
      wordIndex: -1,
      wordProgress: 0,
      activeBreakId: activeBreak?.id ?? null,
      activeBreakAfterLine: activeBreak?.afterLineIndex ?? null,
      breakOpacity,
      dot1,
      dot2,
      dot3,
      nextLinePrewarm: prewarm,
      prewarmLineIndex: prewarm > 0 ? 0 : -1,
      isRestingAfterSpeech: false,
      inInterWordGap: false,
    };
  }

  // O(log N) binary search for active line
  let lo = 0;
  let hi = n - 1;
  let activeIdx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid]!.startMs <= currentTimeMs) {
      activeIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const line = lines[activeIdx]!;
  const vocalDur = Math.max(200, line.vocalEndMs - line.startMs);
  let rawLineProgress = clamp((currentTimeMs - line.startMs) / vocalDur, 0, 1);

  let wordIndex = -1;
  let wordProgress = 0;
  let inInterWordGap = false;
  if (line.words.length > 0) {
    for (let wi = 0; wi < line.words.length; wi++) {
      const w = line.words[wi]!;
      if (currentTimeMs >= w.startMs) {
        wordIndex = wi;
        const rawDur = w.endMs - w.startMs;
        const rawWp = rawDur <= 0 ? 1 : clamp((currentTimeMs - w.startMs) / rawDur, 0, 1);
        wordProgress = line.nativeWordSynced ? rawWp : applyMusicalCurve(rawWp);
      } else {
        break;
      }
    }
    if (wordIndex === -1) {
      wordIndex = 0;
      wordProgress = 0;
    } else {
      const activeWord = line.words[wordIndex]!;
      // CRITICAL: When tail trimming creates a brief pause between word N and
      // word N+1, HOLD word N at 100% (`passed`) until word N+1 actually starts.
      // Snapping back to 0 during a 120ms breath looks like the app briefly
      // forgot its own damn lyrics.
      if (
        wordIndex < line.words.length - 1 &&
        currentTimeMs > activeWord.endMs &&
        currentTimeMs < line.words[wordIndex + 1]!.startMs
      ) {
        inInterWordGap = true;
        wordProgress = 1;
      }
      // Compute character-weighted line progress anchored directly to exact word timings
      // so Fill & Letter modes stay locked to actual sung words (even across mid-line pauses)
      let totalChars = 0;
      let passedChars = 0;
      let activeWordChars = 1;
      for (let wi = 0; wi < line.words.length; wi++) {
        const len = Math.max(1, line.words[wi]!.text.length) + (wi < line.words.length - 1 ? 1 : 0);
        totalChars += len;
        if (wi < wordIndex) passedChars += len;
        else if (wi === wordIndex) activeWordChars = len;
      }
      // Clamp `lineProgress` tightly to [0, 1] because negative widths and 104%
      // clip-paths are a brilliant way to discover exciting new Blink bugs.
      if (totalChars > 0) {
        rawLineProgress = clamp((passedChars + activeWordChars * wordProgress) / totalChars, 0, 1);
      }
    }
  }

  // Speech is finished; the instrumental is just vibing before the next bar.
  // Flip `isRestingAfterSpeech = true` and sit still cleanly instead of
  // stretching the wipe bar at 4% speed like an awkward loading spinner.
  const nextLineStartMs = lines[activeIdx + 1]?.startMs;
  const inBriefPostLineGap =
    typeof nextLineStartMs === 'number' &&
    currentTimeMs >= line.rawEndMs &&
    currentTimeMs < nextLineStartMs &&
    nextLineStartMs - line.rawEndMs <= 280;
  const isRestingAfterSpeech = Boolean(
    line.aiAligned &&
      !activeBreak &&
      ((typeof line.speechEndMs === 'number' &&
        currentTimeMs > line.speechEndMs &&
        currentTimeMs < line.rawEndMs) ||
        inBriefPostLineGap)
  );

  // Ensure line progress & last word progress finish cleanly at 1.0 when resting after speechEndMs
  if (isRestingAfterSpeech) {
    rawLineProgress = 1;
    if (line.words.length > 0 && wordIndex === line.words.length - 1) {
      wordProgress = 1;
    }
  }

  const lineProgress = line.nativeWordSynced ? rawLineProgress : applyMusicalCurve(rawLineProgress);

  // Lookahead pre-warm next line during final 250ms before it begins
  const nextLine = lines[activeIdx + 1];
  let nextLinePrewarm = 0;
  let prewarmLineIndex = -1;
  if (nextLine) {
    const msUntilNext = nextLine.startMs - currentTimeMs;
    if (msUntilNext >= 0 && msUntilNext <= 250) {
      nextLinePrewarm = clamp(1 - msUntilNext / 250, 0, 1);
      prewarmLineIndex = activeIdx + 1;
    }
  }

  return {
    activeLineIndex: activeIdx,
    lineProgress,
    rawLineProgress,
    wordIndex,
    wordProgress,
    activeBreakId: activeBreak?.id ?? null,
    activeBreakAfterLine: activeBreak?.afterLineIndex ?? null,
    breakOpacity,
    dot1,
    dot2,
    dot3,
    nextLinePrewarm,
    prewarmLineIndex,
    isRestingAfterSpeech,
    inInterWordGap,
  };
}

/**
 * Overlays Wave 4 AI Word-Sync aligned lines onto a prepared karaoke timeline in
 * 1.0x source-track time (NO playbackRate division). Short post-speech gaps keep
 * the active line resting cleanly instead of triggering false 3-dot breaks.
 */
export function applyAiWordSyncToTimeline(
  baseTimeline: PreparedKaraokeTimeline,
  alignedLines: ReadonlyArray<AlignedLine>,
  options: {
    wordLeadMs?: number;
    retimeDeltasMs?: Record<number, number> | null;
    hideAdlibs?: boolean;
  } = {}
): PreparedKaraokeTimeline {
  if (!baseTimeline.lines.length || !alignedLines.length) return baseTimeline;
  const byIdx = new Map<number, AlignedLine>();
  for (const ln of alignedLines) {
    byIdx.set(ln.lineIndex, ln);
  }
  const wordLeadMs = options.wordLeadMs ?? 0;
  const deltas = options.retimeDeltasMs ?? null;
  const hideAdlibs = Boolean(options.hideAdlibs);

  const nextLines: PreparedKaraokeLine[] = baseTimeline.lines.map((baseLine) => {
    const al = byIdx.get(baseLine.index);
    if (!al || al.source === 'skipped_nonvocal' || al.words.length === 0) {
      return baseLine;
    }
    const retimeDeltaMs = deltas?.[baseLine.index] ?? 0;
    const mapped = resolveActiveWordTiming(al, {
      globalOffsetMs: 0,
      wordLeadMs,
      retimeDeltaMs,
      isWallClock: false,
    });
    const visibleWords: LyricWord[] = mapped.words
      .filter((w) => !hideAdlibs || !w.isAdlib)
      .map((w) => ({
        text: w.text,
        startMs: w.startMs,
        endMs: w.endMs,
      }));
    const finalWords = visibleWords.length > 0 ? visibleWords : mapped.words.map((w) => ({
      text: w.text,
      startMs: w.startMs,
      endMs: w.endMs,
    }));
    const startMs = Math.min(mapped.startMs, finalWords[0]?.startMs ?? mapped.startMs);
    const vocalEndMs = Math.max(startMs + 40, mapped.speechEndMs);
    const rawEndMs = Math.max(baseLine.rawEndMs, mapped.endMs, vocalEndMs);

    return {
      ...baseLine,
      startMs,
      rawEndMs,
      vocalEndMs,
      originalVocalEndMs: Math.max(vocalEndMs, mapped.endMs),
      speechEndMs: mapped.speechEndMs,
      aiAligned: true,
      nativeWordSynced: true,
      words: finalWords,
    };
  });

  // Ensure monotonic rawEndMs and keep short resting pauses (e.g. 1.84s/1.94s) free of 3-dot breaks
  for (let i = 0; i < nextLines.length - 1; i++) {
    const cur = nextLines[i]!;
    const nxt = nextLines[i + 1]!;
    if (nxt.startMs > cur.startMs) {
      cur.rawEndMs = nxt.startMs;
    }
  }

  const nextBreaks: InstrumentalBreak[] = [];
  const first = nextLines[0];
  if (first && first.startMs >= 4000) {
    nextBreaks.push({
      id: 'intro',
      afterLineIndex: -1,
      startMs: 0,
      endMs: first.startMs,
      fadeOutMs: Math.max(0, first.startMs - 220),
    });
  }
  for (let i = 0; i < nextLines.length - 1; i++) {
    const cur = nextLines[i]!;
    const nxt = nextLines[i + 1]!;
    const anchorEndMs = Math.max(cur.vocalEndMs, cur.originalVocalEndMs);
    const rawGapMs = nxt.startMs - cur.startMs;
    const silentMs = nxt.startMs - anchorEndMs;
    const sameChorus = isSameChorusSection(cur.section, nxt.section);
    const minSilentMs = sameChorus ? 8500 : 5000;
    const minRawGapMs = sameChorus ? 10500 : 6200;
    if (silentMs >= minSilentMs && rawGapMs >= minRawGapMs) {
      const breakStartMs = anchorEndMs + BREATHING_TAIL_BUFFER_MS;
      if (nxt.startMs - breakStartMs >= 4000) {
        nextBreaks.push({
          id: `gap-${i}`,
          afterLineIndex: i,
          startMs: breakStartMs,
          endMs: nxt.startMs,
          fadeOutMs: Math.max(breakStartMs + 200, nxt.startMs - 220),
        });
      }
    }
  }

  return { lines: nextLines, breaks: nextBreaks };
}

/**
 * Critically-damped spring scroll interpolator (zero overshoot, playbackRate-aware).
 */
export class CriticallyDampedSpring {
  private position = 0;
  private velocity = 0;
  private initialized = false;

  public snap(value: number): void {
    this.position = value;
    this.velocity = 0;
    this.initialized = true;
  }

  public reset(): void {
    this.position = 0;
    this.velocity = 0;
    this.initialized = false;
  }

  public getPosition(): number {
    return this.position;
  }

  public step(
    target: number,
    dtSec: number,
    stiffnessNorm = 0.14,
    playbackRate = 1.0
  ): number {
    if (!this.initialized) {
      this.snap(target);
      return target;
    }

    const clampedDt = Math.max(0.001, Math.min(0.05, dtSec));
    // Keep all math in media-time ms; playback speed (0.8x / 1.25x / etc.)
    // scales wall-clock display automatically through `rateScale`. Do NOT
    // multiply raw timestamps by playbackRate unless you love total anarchy.
    const rateScaledDt = clampedDt * Math.max(0.5, Math.min(1.3, playbackRate));
    // Map stiffness UI slider [0.06..0.28] to natural angular frequency omega
    const norm = clamp((stiffnessNorm - 0.06) / 0.22, 0, 1);
    const omega = 6.2 + norm * 11.5;

    const disp = this.position - target;
    const exp = Math.exp(-omega * rateScaledDt);
    const temp = (this.velocity + omega * disp) * rateScaledDt;
    this.velocity = (this.velocity - omega * temp) * exp;
    this.position = target + (disp + temp) * exp;

    if (Math.abs(target - this.position) < 0.35 && Math.abs(this.velocity) < 1) {
      this.position = target;
      this.velocity = 0;
    }
    return this.position;
  }
}

/**
 * Computes the target scrollTop to place targetEl's vertical center at focusRatio
 * inside container. Uses getBoundingClientRect so it is immune to position:relative
 * offsetParent nesting.
 */
export function computeCenteredScrollTop(
  container: HTMLElement,
  targetEl: HTMLElement,
  focusRatio: number
): number {
  const containerRect = container.getBoundingClientRect();
  const targetRect = targetEl.getBoundingClientRect();
  const targetCenterInContent =
    targetRect.top - containerRect.top + container.scrollTop + targetRect.height * 0.5;
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
  return clamp(targetCenterInContent - container.clientHeight * focusRatio, 0, maxScroll);
}
