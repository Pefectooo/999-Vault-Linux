/**
 * Single-source-of-truth TypeScript post-processor for AI Word-Sync (MMS-300M CTC).
 *
 * Python emits ONLY raw Viterbi character/word spans + 10ms `rmsDb[]` window samples.
 * ALL monotonicity repair, punctuation attachment, adaptive RMS onset/tail trim,
 * ad-lib isolation, singing-calibrated fallback guards, timing offsets, rigid Retime
 * shifts, and zero-jitter window merges live here.
 */

import { isNonVocalOrSectionLine, tokenizeLinePreservingAll } from './lyricAlignNormalize.js';
import type {
  AlignedLine,
  AlignedLineSource,
  AlignedLineWarning,
  AlignedWord,
  AlignmentStage,
  LineWarningFlag,
  LyricAudioSource,
} from './lyricSyncTypes.js';

export interface RawPythonWordSpan {
  wordIndex: number;
  text?: string;
  startMs: number;
  endMs: number;
  confidence: number | null;
  whisperProb?: number | null;
  rawStartMs?: number;
  rawEndMs?: number;
  tailExtendedMs?: number;
  onsetSnappedMs?: number;
  isAdlib?: boolean;
  source?: string;
}

export interface RawPythonLineResult {
  lineIndex: number;
  startMs: number;
  endMs: number;
  words: RawPythonWordSpan[];
  overflow?: boolean;
  alignmentStage?: AlignmentStage;
  lineSource?: AlignedLineSource;
  confidence?: number | null;
  whisperProb?: number | null;
  repairReason?: string;
  dspRefined?: boolean;
  dspProfile?: 'raw_vocals' | 'full_mix' | 'unknown';
}

export interface RawWindowPayload {
  lines: RawPythonLineResult[];
  rmsDb?: number[];
  rmsStartMs?: number;
  rmsHopMs?: number;
  audioSource?: LyricAudioSource;
  pipelineVersion?: string;
  dspProfile?: 'raw_vocals' | 'full_mix' | 'unknown';
}

export interface BaseLyricLineInput {
  index: number;
  text: string;
  startMs: number;
  endMs: number;
}

const MIN_WORD_MS = 60;
const MERGE_MICRO_GAP_MS = 75;
const LOW_CONFIDENCE_THRESHOLD = 0.14;
const ANCHOR_DRIFT_LIMIT_MS = 1200;
const COMPRESSED_WORD_THRESHOLD_MS = 65;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return -60;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[idx]!;
}

function estimateWordSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 1;
  if (clean.length <= 3) return 1;
  const stripped = clean.replace(/(?:[^laeiouy]es|[^td]ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = stripped.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

/**
 * Generates clean syllable-weighted linear fallback timing strictly within
 * `[startMs, fallbackEndMs]` while keeping punctuation-only tokens zero-gap.
 */
export function buildLinearFallbackWords(
  text: string,
  startMs: number,
  fallbackEndMs: number
): AlignedWord[] {
  const tokens = tokenizeLinePreservingAll(text);
  if (tokens.length === 0) return [];

  const safeStart = Math.max(0, Math.round(startMs));
  const safeEnd = Math.max(safeStart + 240, Math.round(fallbackEndMs));
  const totalSpan = safeEnd - safeStart;

  const weights = tokens.map((tok) => {
    if (tok.isPunctuation) return 0;
    const syl = estimateWordSyllables(tok.text);
    const punctPause = /[,;:.!?…—–]$/.test(tok.text) ? 0.45 : 0;
    return syl + punctPause;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  const out: AlignedWord[] = [];
  let cursor = safeStart;
  let lastNonPunctEnd = safeStart;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.isPunctuation) {
      out.push({
        text: tok.text,
        startMs: lastNonPunctEnd,
        endMs: lastNonPunctEnd,
        confidence: 1,
        ...(tok.isAdlib ? { isAdlib: true } : {}),
        isPunctuation: true,
      });
      continue;
    }
    const share = (weights[i] ?? 1) / totalWeight;
    const dur = Math.max(MIN_WORD_MS, Math.round(totalSpan * share));
    const wStart = cursor;
    const wEnd = Math.min(safeEnd, Math.max(wStart + 20, wStart + dur));
    out.push({
      text: tok.text,
      startMs: wStart,
      endMs: wEnd,
      confidence: 0,
      ...(tok.isAdlib ? { isAdlib: true } : {}),
    });
    cursor = wEnd;
    lastNonPunctEnd = wEnd;
  }

  // Backfill any leading punctuation-only tokens to match first spoken word start
  const firstSpoken = out.find((w) => !w.isPunctuation);
  if (firstSpoken) {
    for (let i = 0; i < out.length; i++) {
      if (!out[i]!.isPunctuation) break;
      out[i]!.startMs = firstSpoken.startMs;
      out[i]!.endMs = firstSpoken.startMs;
    }
  }

  return out;
}

// Plot twist of Wave 6: we almost asked Python to add RMS trimming until
// we actually read this file and realized it was already wrestling p20
// noise floors, reverb tails, and runaway words like a goddamn champ.
// Moral of the story: read the codebase before duplicating shit.
//
// Adaptive p20 noise floor — clever enough to catch dead air before the
// vocalist opens their mouth, assuming nobody cranked the floor threshold
// so high it started chewing soft 's', 'f', and 'h' consonants for lunch.
function getAdaptiveRmsFloorDb(rmsDb: number[]): { floorDb: number; peakDb: number } {
  let peakDb = -96;
  for (const v of rmsDb) {
    if (Number.isFinite(v) && v > peakDb) peakDb = v;
  }
  const p20 = percentile(rmsDb.filter(Number.isFinite), 0.2);
  const floorDb = Math.max(peakDb - 38, Math.min(peakDb - 8, p20 + 10));
  return { floorDb, peakDb };
}

function sampleDbAtMs(
  rmsDb: number[],
  rmsStartMs: number,
  rmsHopMs: number,
  timeMs: number
): number | null {
  const idx = Math.round((timeMs - rmsStartMs) / rmsHopMs);
  if (idx < 0 || idx >= rmsDb.length) return null;
  const val = rmsDb[idx];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function findLastMainWordIndex(words: AlignedWord[]): number {
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i]!;
    if (!w.isPunctuation && !w.isAdlib) return i;
  }
  // Fallback: if entire line is parenthetical adlib, treat non-punctuation as main
  for (let i = words.length - 1; i >= 0; i--) {
    if (!words[i]!.isPunctuation) return i;
  }
  return -1;
}

function findFirstMainWordIndex(words: AlignedWord[]): number {
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (!w.isPunctuation && !w.isAdlib) return i;
  }
  for (let i = 0; i < words.length; i++) {
    if (!words[i]!.isPunctuation) return i;
  }
  return -1;
}

export function postprocessAlignedWindow(
  windowPayload: RawWindowPayload,
  baseLinesByIndex: Map<number, BaseLyricLineInput>,
  nextLineStartByIndex: Map<number, number | null>,
  trackDurationMs: number
): AlignedLine[] {
  const rmsDb = Array.isArray(windowPayload.rmsDb) ? windowPayload.rmsDb : null;
  const rmsStartMs = typeof windowPayload.rmsStartMs === 'number' ? windowPayload.rmsStartMs : 0;
  const rmsHopMs = typeof windowPayload.rmsHopMs === 'number' && windowPayload.rmsHopMs > 0 ? windowPayload.rmsHopMs : 10;
  const rmsStats = rmsDb && rmsDb.length >= 4 ? getAdaptiveRmsFloorDb(rmsDb) : null;

  const out: AlignedLine[] = [];

  for (const rawLine of windowPayload.lines) {
    const base = baseLinesByIndex.get(rawLine.lineIndex);
    if (!base) continue;

    const nextStartRaw = nextLineStartByIndex.get(rawLine.lineIndex) ?? null;
    const isLongGapOrEof =
      nextStartRaw === null || nextStartRaw - base.startMs > 8000;
    const hardLimitMs =
      nextStartRaw !== null && nextStartRaw > base.startMs
        ? Math.min(trackDurationMs, Math.max(base.startMs + 250, nextStartRaw))
        : Math.max(base.startMs + 250, trackDurationMs);

    if (isNonVocalOrSectionLine(base.text)) {
      out.push({
        lineIndex: base.index,
        lrcStartMs: Math.round(base.startMs),
        startMs: Math.round(base.startMs),
        endMs: Math.round(Math.min(hardLimitMs, Math.max(base.startMs, base.endMs))),
        speechEndMs: Math.round(base.startMs),
        confidence: 1,
        source: 'skipped_nonvocal',
        words: [],
      });
      continue;
    }

    const tokens = tokenizeLinePreservingAll(base.text);
    const nonPunctTokens = tokens.filter((t) => !t.isPunctuation);
    const mainWordCount = Math.max(1, nonPunctTokens.filter((t) => !t.isAdlib).length);
    const fallbackEndMs = isLongGapOrEof
      ? Math.min(hardLimitMs, base.startMs + Math.min(5500, Math.max(1200, mainWordCount * 560)))
      : Math.min(hardLimitMs, Math.max(base.startMs + 420, base.endMs - 80));

    if (rawLine.overflow) {
      const fbWords = buildLinearFallbackWords(base.text, base.startMs, fallbackEndMs);
      out.push({
        lineIndex: base.index,
        lrcStartMs: Math.round(base.startMs),
        startMs: Math.round(base.startMs),
        endMs: Math.round(Math.max(base.startMs + 240, fallbackEndMs)),
        speechEndMs: Math.round(fallbackEndMs),
        confidence: 0,
        source: 'fallback_linear',
        words: fbWords,
        warning: 'token_overflow',
      });
      continue;
    }

    // Build exact 1:1 AlignedWord array from raw spans indexed by wordIndex
    const rawByIdx = new Map<number, RawPythonWordSpan>();
    for (const rw of rawLine.words ?? []) {
      if (typeof rw.wordIndex === 'number') {
        rawByIdx.set(rw.wordIndex, rw);
      }
    }

    const words: AlignedWord[] = tokens.map((tok, i) => {
      if (tok.isPunctuation) {
        return {
          text: tok.text,
          startMs: Math.round(base.startMs),
          endMs: Math.round(base.startMs),
          confidence: 1,
          ...(tok.isAdlib ? { isAdlib: true } : {}),
          isPunctuation: true,
        };
      }
      const rw = rawByIdx.get(i);
      const rawStart = rw && Number.isFinite(rw.startMs) ? rw.startMs : base.startMs;
      const rawEnd = rw && Number.isFinite(rw.endMs) ? rw.endMs : rawStart + MIN_WORD_MS;
      const rawConfVal = rw && typeof rw.confidence === 'number' && Number.isFinite(rw.confidence)
        ? clamp(rw.confidence, 0, 1)
        : 0;
      return {
        text: tok.text,
        startMs: Math.max(0, Math.round(rawStart)),
        endMs: Math.max(0, Math.round(rawEnd)),
        confidence: Math.round(rawConfVal * 1000) / 1000,
        ...(tok.isAdlib || rw?.isAdlib ? { isAdlib: true } : {}),
        ...(typeof rw?.rawStartMs === 'number' ? { rawStartMs: Math.round(rw.rawStartMs) } : {}),
        ...(typeof rw?.rawEndMs === 'number' ? { rawEndMs: Math.round(rw.rawEndMs) } : {}),
        ...(typeof rw?.tailExtendedMs === 'number' && rw.tailExtendedMs > 0
          ? { tailExtendedMs: Math.round(rw.tailExtendedMs) }
          : {}),
        ...(typeof rw?.onsetSnappedMs === 'number' && rw.onsetSnappedMs > 0
          ? { onsetSnappedMs: Math.round(rw.onsetSnappedMs) }
          : {}),
        ...(rw?.source ? { source: rw.source } : {}),
      };
    });

    // Enforce strict monotonicity, minWordMs=60 (or scaled down on tight spans), no overlap
    const nonPunctIndices = words
      .map((w, idx) => (w.isPunctuation ? -1 : idx))
      .filter((idx) => idx >= 0);

    if (nonPunctIndices.length === 0) {
      out.push({
        lineIndex: base.index,
        lrcStartMs: Math.round(base.startMs),
        startMs: Math.round(base.startMs),
        endMs: Math.round(base.startMs),
        speechEndMs: Math.round(base.startMs),
        confidence: 1,
        source: 'skipped_nonvocal',
        words: [],
      });
      continue;
    }

    // Track raw durations BEFORE clamping so compressed_words detects genuine collapse
    const rawCompressedCount = nonPunctIndices.filter((idx) => {
      const rw = rawByIdx.get(idx);
      if (!rw) return true;
      return rw.endMs - rw.startMs < COMPRESSED_WORD_THRESHOLD_MS;
    }).length;
    const mainNonPunctIndices = nonPunctIndices.filter((idx) => !words[idx]!.isAdlib);
    const evalIndices = mainNonPunctIndices.length > 0 ? mainNonPunctIndices : nonPunctIndices;
    const rawMainCompressedCount = evalIndices.filter((idx) => {
      const rw = rawByIdx.get(idx);
      if (!rw) return true;
      return rw.endMs - rw.startMs < COMPRESSED_WORD_THRESHOLD_MS;
    }).length;

    const firstMainIdx = findFirstMainWordIndex(words);
    const lastMainIdx = findLastMainWordIndex(words);
    const lineRawSpan = Math.max(
      nonPunctIndices.length * 25,
      (words[nonPunctIndices[nonPunctIndices.length - 1]!]!.endMs - words[nonPunctIndices[0]!]!.startMs)
    );
    const effectiveMinWordMs = Math.min(
      MIN_WORD_MS,
      Math.max(25, Math.floor(lineRawSpan / Math.max(1, nonPunctIndices.length)))
    );

    let cursorMs = 0;
    for (let k = 0; k < nonPunctIndices.length; k++) {
      const w = words[nonPunctIndices[k]!]!;
      let ws = Math.max(cursorMs, w.startMs);
      ws = Math.min(ws, hardLimitMs - effectiveMinWordMs);
      ws = Math.max(cursorMs, ws);
      let we = Math.max(ws + effectiveMinWordMs, w.endMs);
      if (we > hardLimitMs) {
        we = hardLimitMs;
        if (we < ws) ws = we;
      }
      w.startMs = Math.round(ws);
      w.endMs = Math.round(we);
      cursorMs = w.endMs;
    }

    // Merge micro-gaps < 75ms for silky Fill mode while preserving real vocal pauses >= 250ms
    for (let k = 0; k < nonPunctIndices.length - 1; k++) {
      const cur = words[nonPunctIndices[k]!]!;
      const nxt = words[nonPunctIndices[k + 1]!]!;
      const gap = nxt.startMs - cur.endMs;
      if (gap > 0 && gap < MERGE_MICRO_GAP_MS) {
        cur.endMs = nxt.startMs;
      }
    }

    // Adaptive 10ms RMS onset guard & tail trim (applied strictly to main non-adlib speech).
    // Wave 9 Python DSP already refined raw_vocals / full_mix boundaries; skip legacy TS
    // onset/tail trims so we never chop extended vocal tails or undo snap-back.
    const isWave9DspRefined = Boolean(
      rawLine.dspRefined || windowPayload.pipelineVersion === 'wave9'
    );
    let speechEndMs = lastMainIdx >= 0 ? words[lastMainIdx]!.endMs : words[nonPunctIndices[nonPunctIndices.length - 1]!]!.endMs;

    // No RMS envelope available (legacy cache or skipped window)? Fall back
    // gracefully instead of throwing `Cannot read properties of undefined`
    // and ruining everybody's afternoon.
    if (!isWave9DspRefined && rmsDb && rmsStats && firstMainIdx >= 0 && lastMainIdx >= 0) {
      const { floorDb } = rmsStats;
      const firstW = words[firstMainIdx]!;
      const lastW = words[lastMainIdx]!;

      // Onset guard: advance startMs if >= 180ms (18 hops) of dead silence precedes vocal energy
      let silentHops = 0;
      let onsetVoicedMs: number | null = null;
      for (let t = firstW.startMs; t <= firstW.endMs - MIN_WORD_MS; t += rmsHopMs) {
        const db = sampleDbAtMs(rmsDb, rmsStartMs, rmsHopMs, t);
        if (db === null) break;
        if (db < floorDb) {
          silentHops++;
        } else {
          if (silentHops >= 18) {
            onsetVoicedMs = t;
          }
          break;
        }
      }
      if (onsetVoicedMs !== null && onsetVoicedMs > firstW.startMs && onsetVoicedMs <= firstW.endMs - MIN_WORD_MS) {
        firstW.startMs = Math.round(onsetVoicedMs);
      }

      // Raw-vocal pre-roll guard: when the first word of a line starts > 380ms
      // BEFORE `lrcStartMs` and stretches right across `lrcStartMs`, it has
      // likely latched onto trailing silence/breath from the previous bar
      // (observed: `Posted` grabbing 28429-29210 over lrcStartMs 29020).
      // Trim conservatively toward `lrcStartMs - 120ms` without touching raw confidence.
      const isRawVocalInput =
        windowPayload.audioSource === 'vocals_dry' || windowPayload.audioSource === 'vocals';
      if (
        isRawVocalInput &&
        firstW.startMs < base.startMs - 380 &&
        firstW.endMs > base.startMs - 100
      ) {
        const clampedStart = Math.min(
          firstW.endMs - MIN_WORD_MS,
          Math.max(firstW.startMs, Math.round(base.startMs - 120))
        );
        if (clampedStart > firstW.startMs) {
          firstW.startMs = clampedStart;
        }
      }

      // Tail trim: scan [lastMainWord.endMs - 400, lastMainWord.endMs + 250] in 10ms hops
      // Trimming reverb tails off word endings so a cavernous studio hall plugin
      // doesn't convince the UI that the line is still being sung three beats later.
      const scanStart = Math.max(lastW.startMs + MIN_WORD_MS, lastW.endMs - 400);
      const scanEnd = Math.min(hardLimitMs, lastW.endMs + 250);
      let lastVoicedMs: number | null = null;
      let trailingSilentHops = 0;
      let foundSustainedSilence = false;

      for (let t = scanStart; t <= scanEnd; t += rmsHopMs) {
        const db = sampleDbAtMs(rmsDb, rmsStartMs, rmsHopMs, t);
        if (db === null) break;
        if (db >= floorDb) {
          lastVoicedMs = t;
          trailingSilentHops = 0;
          foundSustainedSilence = false;
        } else {
          trailingSilentHops++;
          if (trailingSilentHops >= 9) {
            foundSustainedSilence = true;
          }
        }
      }

      if (foundSustainedSilence && lastVoicedMs !== null) {
        const trimmedEnd = clamp(lastVoicedMs + 40, lastW.startMs + MIN_WORD_MS, hardLimitMs);
        speechEndMs = Math.round(trimmedEnd);
        if (lastW.endMs > speechEndMs) {
          lastW.endMs = speechEndMs;
        }
      }
    }

    // Runaway cap on long gaps (> 8s) or EOF
    // CTC sees one sustained synth pad behind a breath and decides the rapper
    // just unlocked infinite lung capacity. Thank Christ for runaway capping.
    if (isLongGapOrEof) {
      const runawayCapMs = Math.round(
        Math.min(hardLimitMs, base.startMs + Math.max(2400, mainWordCount * 650))
      );
      if (speechEndMs > runawayCapMs && (!rmsStats || (sampleDbAtMs(rmsDb!, rmsStartMs, rmsHopMs, runawayCapMs) ?? -96) < rmsStats.floorDb)) {
        speechEndMs = runawayCapMs;
        if (lastMainIdx >= 0 && words[lastMainIdx]!.endMs > speechEndMs) {
          words[lastMainIdx]!.endMs = Math.max(words[lastMainIdx]!.startMs + MIN_WORD_MS, speechEndMs);
        }
      }
    }

    // Zero-gap attach punctuation-only tokens AFTER timing repair
    let prevSpokenEnd = words[nonPunctIndices[0]!]!.startMs;
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      if (w.isPunctuation) {
        w.startMs = prevSpokenEnd;
        w.endMs = prevSpokenEnd;
      } else {
        prevSpokenEnd = w.endMs;
      }
    }

    const alignedStartMs = words[firstMainIdx >= 0 ? firstMainIdx : nonPunctIndices[0]!]!.startMs;
    const meanMainConf =
      evalIndices.reduce((acc, idx) => acc + words[idx]!.confidence, 0) / Math.max(1, evalIndices.length);
    const roundedConf = Math.round(meanMainConf * 1000) / 1000;

    // Ad-lib tail check (ad-libs NEVER alter speechEndMs or line confidence!)
    let hasAdlibTail = false;
    for (let i = lastMainIdx + 1; i < words.length; i++) {
      const w = words[i]!;
      if (w.isAdlib && !w.isPunctuation && w.endMs - speechEndMs > 350) {
        hasAdlibTail = true;
      }
    }

    // Singing-calibrated single-line fallback checks
    const anchorDriftMs = Math.abs(alignedStartMs - base.startMs);
    const compressedRatio =
      evalIndices.length >= 3 ? rawMainCompressedCount / evalIndices.length : rawCompressedCount / Math.max(1, nonPunctIndices.length);
    let fallbackWarning: AlignedLineWarning | null = null;

    const isWhisperDtwFallback = rawLine.lineSource === 'aligned_whisper';
    const isPythonEnergyFallback =
      rawLine.alignmentStage === 'energy_syllable_fallback' ||
      rawLine.alignmentStage === 'fallback_linear' ||
      rawLine.lineSource === 'fallback_linear';

    if (isPythonEnergyFallback) {
      out.push({
        lineIndex: base.index,
        lrcStartMs: Math.round(base.startMs),
        startMs: Math.round(words[nonPunctIndices[0]!]!.startMs),
        endMs: Math.round(Math.max(base.startMs + 240, words[nonPunctIndices[nonPunctIndices.length - 1]!]!.endMs)),
        speechEndMs: Math.round(Math.max(base.startMs + 240, words[nonPunctIndices[nonPunctIndices.length - 1]!]!.endMs)),
        confidence: 0,
        source: 'fallback_linear',
        alignmentStage: rawLine.alignmentStage ?? 'energy_syllable_fallback',
        ...(rawLine.repairReason ? { repairReason: rawLine.repairReason } : {}),
        ...(rawLine.dspRefined ? { dspRefined: true } : {}),
        ...(rawLine.dspProfile ? { dspProfile: rawLine.dspProfile } : {}),
        words: words.map((w) => ({ ...w, confidence: 0 })),
      });
      continue;
    }

    if (!isWave9DspRefined) {
      if (!isWhisperDtwFallback && meanMainConf < LOW_CONFIDENCE_THRESHOLD) {
        fallbackWarning = 'low_confidence';
      } else if (anchorDriftMs > ANCHOR_DRIFT_LIMIT_MS) {
        fallbackWarning = 'anchor_drift';
      } else if (!isWhisperDtwFallback && evalIndices.length >= 3 && compressedRatio > 0.5) {
        fallbackWarning = 'compressed_words';
      }
    }

    if (fallbackWarning) {
      const fbWords = buildLinearFallbackWords(base.text, base.startMs, fallbackEndMs);
      out.push({
        lineIndex: base.index,
        lrcStartMs: Math.round(base.startMs),
        startMs: Math.round(base.startMs),
        endMs: Math.round(Math.max(base.startMs + 240, fallbackEndMs)),
        speechEndMs: Math.round(fallbackEndMs),
        // Wave 9 confidence-leak fix: NEVER copy Stage-1 Whisper/CTC probability onto fallback_linear lines
        confidence: 0,
        source: 'fallback_linear',
        alignmentStage: 'fallback_linear',
        words: fbWords,
        warning: fallbackWarning,
      });
      continue;
    }

    const lastAnyEnd = words[nonPunctIndices[nonPunctIndices.length - 1]!]!.endMs;
    const preservedSource =
      rawLine.lineSource === 'aligned_whisper' ? 'aligned_whisper' : 'aligned';
    const stageTag = rawLine.alignmentStage;
    const finalEndMs = Math.max(speechEndMs, lastAnyEnd);
    const outWords = words.map((w, idx) => {
      const rw = rawByIdx.get(idx);
      return typeof rw?.whisperProb === 'number'
        ? { ...w, whisperProb: rw.whisperProb }
        : w;
    });
    const warningFlags = computeLineWarningFlags(alignedStartMs, finalEndMs, outWords);

    out.push({
      lineIndex: base.index,
      lrcStartMs: Math.round(base.startMs),
      startMs: alignedStartMs,
      endMs: finalEndMs,
      speechEndMs: Math.max(alignedStartMs, speechEndMs),
      confidence: roundedConf,
      source: preservedSource,
      ...(stageTag ? { alignmentStage: stageTag } : {}),
      ...(rawLine.repairReason ? { repairReason: rawLine.repairReason } : {}),
      ...(rawLine.dspRefined ? { dspRefined: true } : {}),
      ...(rawLine.dspProfile ? { dspProfile: rawLine.dspProfile } : {}),
      words: outWords,
      ...(hasAdlibTail ? { warning: 'adlib_tail' as const } : {}),
      ...(warningFlags.length > 0 ? { warningFlags } : {}),
    });
  }

  return out;
}

export function computeLineWarningFlags(
  startMs: number,
  endMs: number,
  words: ReadonlyArray<{ startMs: number; endMs: number; isPunctuation?: boolean }>
): LineWarningFlag[] {
  const flags: LineWarningFlag[] = [];
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs - startMs > 8000) {
    flags.push('stretched_line');
  }
  const spoken = words.filter((w) => !w.isPunctuation && Number.isFinite(w.startMs) && Number.isFinite(w.endMs));
  for (let i = 1; i < spoken.length; i++) {
    const gap = spoken[i]!.startMs - spoken[i - 1]!.endMs;
    if (gap > 1500) {
      flags.push('large_word_gap');
      break;
    }
  }
  return flags;
}

export interface ResolveActiveWordTimingOptions {
  globalOffsetMs?: number;
  wordLeadMs?: number;
  retimeDeltaMs?: number;
  clipStartSourceMs?: number;
  playbackRate?: number;
  isWallClock?: boolean;
}

/**
 * Single timing coordinate resolver for BOTH live source-clock views and MP4 wall-clock export.
 *
 * - Negative `wordLeadMs` (default `-30`) shifts word highlight **earlier** (`startMs + wordLeadMs`).
 * - When `isWallClock` is `false`/omitted (KaraokeViewer / Live Lyrics), NEVER divides by `playbackRate`.
 * - When `isWallClock` is `true` (Clip Maker MP4), subtracts `clipStartSourceMs` and divides by
 *   `playbackRate` **once**, clamping cleanly `>= 0`.
 */
export function resolveActiveWordTiming(
  line: AlignedLine,
  opts: ResolveActiveWordTimingOptions = {}
): {
  startMs: number;
  endMs: number;
  speechEndMs: number;
  words: AlignedWord[];
} {
  const globalOffsetMs = opts.globalOffsetMs ?? 0;
  const wordLeadMs = opts.wordLeadMs ?? 0;
  const retimeDeltaMs = opts.retimeDeltaMs ?? 0;
  const clipStartSourceMs = opts.isWallClock ? (opts.clipStartSourceMs ?? 0) : 0;
  const rate = opts.isWallClock
    ? Math.max(0.25, Math.min(2.0, Number.isFinite(opts.playbackRate) ? (opts.playbackRate as number) : 1.0))
    : 1.0;

  const anchorShift = globalOffsetMs + retimeDeltaMs;
  const wordShift = globalOffsetMs + wordLeadMs + retimeDeltaMs;

  const mapTime = (sourceMs: number, shift: number): number => {
    const shifted = sourceMs + shift - clipStartSourceMs;
    const scaled = opts.isWallClock ? shifted / rate : shifted;
    return Math.max(0, Math.round(scaled));
  };

  const mappedWords: AlignedWord[] = line.words.map((w) => {
    const startMs = mapTime(w.startMs, wordShift);
    const endMs = Math.max(startMs, mapTime(w.endMs, wordShift));
    return {
      ...w,
      startMs,
      endMs,
    };
  });

  const startMs = mapTime(line.startMs, anchorShift);
  const speechEndMs = Math.max(startMs, mapTime(line.speechEndMs, wordShift));
  const endMs = Math.max(speechEndMs, mapTime(line.endMs, anchorShift));

  return {
    startMs,
    endMs,
    speechEndMs,
    words: mappedWords,
  };
}

/**
 * Rigidly translates an `AlignedLine` and all child `words[]` by `deltaMs`
 * so `Edit / Retime` timestamp nudges preserve exact AI word spacing & base `lrcHash`.
 */
export function shiftAlignedLineRigid(line: AlignedLine, deltaMs: number): AlignedLine {
  const delta = Math.round(deltaMs);
  if (delta === 0) return line;
  return {
    ...line,
    lrcStartMs: Math.max(0, line.lrcStartMs + delta),
    startMs: Math.max(0, line.startMs + delta),
    endMs: Math.max(0, line.endMs + delta),
    speechEndMs: Math.max(0, line.speechEndMs + delta),
    words: line.words.map((w) => ({
      ...w,
      startMs: Math.max(0, w.startMs + delta),
      endMs: Math.max(0, w.endMs + delta),
    })),
  };
}

/**
 * Strict single-owner window merge keyed by unique `lineIndex`, sorted ascending.
 */
export function mergeAlignedWindowsSingleOwner(
  existingByIndex: Map<number, AlignedLine>,
  incomingLines: ReadonlyArray<AlignedLine>
): AlignedLine[] {
  for (const line of incomingLines) {
    existingByIndex.set(line.lineIndex, line);
  }
  return Array.from(existingByIndex.values()).sort((a, b) => a.lineIndex - b.lineIndex);
}

/**
 * Zero-jitter mid-playback merge: only updates future lines strictly beyond
 * `currentTimeMs + safetyMarginMs` (default `500ms`) so active/past lines never jump mid-vocal.
 */
export function mergeAlignedWindowsZeroJitter(
  currentLines: ReadonlyArray<AlignedLine>,
  incomingLines: ReadonlyArray<AlignedLine>,
  currentTimeMs: number,
  safetyMarginMs = 500
): AlignedLine[] {
  const cutoffMs = currentTimeMs + Math.max(0, safetyMarginMs);
  const byIdx = new Map<number, AlignedLine>();
  for (const line of currentLines) {
    byIdx.set(line.lineIndex, line);
  }
  for (const inc of incomingLines) {
    const existing = byIdx.get(inc.lineIndex);
    if (!existing) {
      if (inc.startMs > cutoffMs) {
        byIdx.set(inc.lineIndex, inc);
      }
      continue;
    }
    if (existing.startMs > cutoffMs && inc.startMs > cutoffMs) {
      byIdx.set(inc.lineIndex, inc);
    }
  }
  return Array.from(byIdx.values()).sort((a, b) => a.lineIndex - b.lineIndex);
}
