/**
 * Pure TypeScript comparison engine for Dual-Engine AI Word-Sync:
 * `mms_300m` vs `whisper_v3_hybrid` (Whisper large-v3 + wav2vec2-large).
 *
 * Strictly zero I/O, zero mutation, zero fake probability conversion between
 * Whisper DTW probabilities and CTC softmax probabilities.
 */

import {
  isAlignedLineSource,
  resolveAlignmentAudioSource,
  type AlignedLine,
  type AlignmentAudioSource,
  type AlignmentStage,
  type LyricSyncCacheEntry,
} from './lyricSyncTypes';

export type ComparisonLineCategory =
  | 'both_aligned'
  | 'mms_fallback_only'
  | 'hybrid_fallback_only'
  | 'both_fallback'
  | 'text_mismatch';

export interface ComparisonLineDiff {
  lineIndex: number;
  text: string;
  lrcStartMs: number;
  textMatches: boolean;
  mms: {
    present: boolean;
    startMs: number;
    endMs: number;
    source: AlignedLine['source'] | 'missing';
    stage: AlignmentStage | 'missing';
    confidence: number;
  };
  hybrid: {
    present: boolean;
    startMs: number;
    endMs: number;
    source: AlignedLine['source'] | 'missing';
    stage: AlignmentStage | 'missing';
    confidence: number;
  };
  startDeltaMs: number | null;
  endDeltaMs: number | null;
  absStartDeltaMs: number | null;
  category: ComparisonLineCategory;
}

export interface DualEngineComparisonSummary {
  isApplesToOrangesAudioSource: boolean;
  mmsAudioSource: AlignmentAudioSource;
  hybridAudioSource: AlignmentAudioSource;
  hasLrcMismatch: boolean;
  comparedLineCount: number;
  medianAbsStartDeltaMs: number;
  p90AbsStartDeltaMs: number;
  linesOver250ms: number;
  linesOver500ms: number;
  mmsFallbackCount: number;
  hybridFallbackCount: number;
  hybridWhisperOnlyCount: number;
  hybridCtcRefinedCount: number;
  onlyMmsFallbackCount: number;
  onlyHybridFallbackCount: number;
  textMismatchCount: number;
  hybridPipelineVersion?: string;
  hybridDspProfile?: string;
  hybridCompressedLinesCount?: number;
  hybridCrushedWordsCount?: number;
  hybridPass2RescuedCount?: number;
  hybridTailExtendedCount?: number;
  hybridMedianTailExtMs?: number;
  hybridOnsetSnappedCount?: number;
  hybridMedianOnsetSnapMs?: number;
  unexpectedFullMixWarning: boolean;
  lines: ComparisonLineDiff[];
}

function getLineDisplayText(line?: AlignedLine): string {
  if (!line || !Array.isArray(line.words) || line.words.length === 0) return '';
  return line.words
    .filter((w) => !w.isPunctuation)
    .map((w) => w.text)
    .join(' ')
    .trim();
}

function normalizeForCompare(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1))));
  return Math.round(sorted[idx]!);
}

export function computeLrcFingerprint(lines: ReadonlyArray<{ text: string; startMs: number }>): string {
  const payload = lines
    .map((l, i) => `${i}:${Math.round(l.startMs)}:${normalizeForCompare(l.text)}`)
    .join('|');
  // Fast deterministic FNV-1a 32-bit hex tag for edit mismatch checks
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${lines.length}-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function compareEngineAlignments(
  mmsEntry: LyricSyncCacheEntry,
  hybridEntry: LyricSyncCacheEntry
): DualEngineComparisonSummary {
  const mmsAudioSource = resolveAlignmentAudioSource(mmsEntry);
  const hybridAudioSource = resolveAlignmentAudioSource(hybridEntry);
  const isApplesToOrangesAudioSource =
    mmsAudioSource !== hybridAudioSource;

  const mmsMap = new Map<number, AlignedLine>();
  const hybMap = new Map<number, AlignedLine>();
  for (const ln of mmsEntry.lines) mmsMap.set(ln.lineIndex, ln);
  for (const ln of hybridEntry.lines) hybMap.set(ln.lineIndex, ln);

  const allIndices = Array.from(new Set([...mmsMap.keys(), ...hybMap.keys()])).sort((a, b) => a - b);

  let mmsFallbackCount = 0;
  let hybridFallbackCount = 0;
  let hybridWhisperOnlyCount = 0;
  let hybridCtcRefinedCount = 0;
  let onlyMmsFallbackCount = 0;
  let onlyHybridFallbackCount = 0;
  let textMismatchCount = 0;
  const absStartDeltas: number[] = [];
  let linesOver250ms = 0;
  let linesOver500ms = 0;

  const diffs: ComparisonLineDiff[] = [];

  for (const idx of allIndices) {
    const m = mmsMap.get(idx);
    const h = hybMap.get(idx);
    if (m?.source === 'skipped_nonvocal' && h?.source === 'skipped_nonvocal') continue;
    if (m?.source === 'skipped_nonvocal' && !h) continue;
    if (h?.source === 'skipped_nonvocal' && !m) continue;

    const mText = getLineDisplayText(m);
    const hText = getLineDisplayText(h);
    const textMatches =
      Boolean(m && h) &&
      (mText === '' && hText === '' ? true : normalizeForCompare(mText) === normalizeForCompare(hText));

    const mAligned = isAlignedLineSource(m?.source);
    const hAligned = isAlignedLineSource(h?.source);
    const mFb = m?.source === 'fallback_linear';
    const hFb = h?.source === 'fallback_linear';

    if (mFb) mmsFallbackCount += 1;
    if (hFb) hybridFallbackCount += 1;
    if (h?.alignmentStage === 'whisper_dtw' || h?.source === 'aligned_whisper') {
      hybridWhisperOnlyCount += 1;
    } else if (
      h?.alignmentStage === 'whisper_ctc_refined' ||
      h?.alignmentStage === 'ctc_refined' ||
      h?.alignmentStage === 'ctc_expanded_retry' ||
      h?.alignmentStage === 'ctc_core_only' ||
      h?.alignmentStage === 'pass2_rescued'
    ) {
      hybridCtcRefinedCount += 1;
    }

    let category: ComparisonLineCategory = 'both_aligned';
    if (!textMatches) {
      category = 'text_mismatch';
      textMismatchCount += 1;
    } else if (mFb && !hFb && hAligned) {
      category = 'mms_fallback_only';
      onlyMmsFallbackCount += 1;
    } else if (!mFb && mAligned && hFb) {
      category = 'hybrid_fallback_only';
      onlyHybridFallbackCount += 1;
    } else if (mFb && hFb) {
      category = 'both_fallback';
    }

    let startDeltaMs: number | null = null;
    let endDeltaMs: number | null = null;
    let absStartDeltaMs: number | null = null;
    if (m && h && textMatches && mAligned && hAligned) {
      startDeltaMs = Math.round(h.startMs - m.startMs);
      endDeltaMs = Math.round(h.endMs - m.endMs);
      absStartDeltaMs = Math.abs(startDeltaMs);
      absStartDeltas.push(absStartDeltaMs);
      if (absStartDeltaMs > 250) linesOver250ms += 1;
      if (absStartDeltaMs > 500) linesOver500ms += 1;
    }

    diffs.push({
      lineIndex: idx,
      text: hText || mText || `Line ${idx + 1}`,
      lrcStartMs: Math.round(h?.lrcStartMs ?? m?.lrcStartMs ?? 0),
      textMatches,
      mms: m
        ? {
            present: true,
            startMs: Math.round(m.startMs),
            endMs: Math.round(m.endMs),
            source: m.source,
            stage: m.alignmentStage ?? (m.source === 'fallback_linear' ? 'fallback_linear' : 'ctc_mms'),
            confidence: m.source === 'fallback_linear' ? 0 : m.confidence,
          }
        : {
            present: false,
            startMs: 0,
            endMs: 0,
            source: 'missing',
            stage: 'missing',
            confidence: 0,
          },
      hybrid: h
        ? {
            present: true,
            startMs: Math.round(h.startMs),
            endMs: Math.round(h.endMs),
            source: h.source,
            stage:
              h.alignmentStage ??
              (h.source === 'aligned_whisper'
                ? 'whisper_dtw'
                : h.source === 'fallback_linear'
                  ? 'fallback_linear'
                  : 'whisper_ctc_refined'),
            confidence: h.source === 'fallback_linear' ? 0 : h.confidence,
          }
        : {
            present: false,
            startMs: 0,
            endMs: 0,
            source: 'missing',
            stage: 'missing',
            confidence: 0,
          },
      startDeltaMs,
      endDeltaMs,
      absStartDeltaMs,
      category,
    });
  }

  absStartDeltas.sort((a, b) => a - b);
  const fingerprintMismatch =
    Boolean(mmsEntry.lrcFingerprint && hybridEntry.lrcFingerprint) &&
    mmsEntry.lrcFingerprint !== hybridEntry.lrcFingerprint;
  const hasLrcMismatch =
    textMismatchCount > 0 ||
    fingerprintMismatch ||
    mmsEntry.lines.length !== hybridEntry.lines.length;

  return {
    isApplesToOrangesAudioSource,
    mmsAudioSource,
    hybridAudioSource,
    hasLrcMismatch,
    comparedLineCount: absStartDeltas.length,
    medianAbsStartDeltaMs: quantile(absStartDeltas, 0.5),
    p90AbsStartDeltaMs: quantile(absStartDeltas, 0.9),
    linesOver250ms,
    linesOver500ms,
    mmsFallbackCount,
    hybridFallbackCount,
    hybridWhisperOnlyCount,
    hybridCtcRefinedCount,
    onlyMmsFallbackCount,
    onlyHybridFallbackCount,
    textMismatchCount,
    hybridPipelineVersion: hybridEntry.pipelineVersion,
    hybridDspProfile: hybridEntry.dspProfile,
    hybridCompressedLinesCount: hybridEntry.compressedLinesCount,
    hybridCrushedWordsCount: hybridEntry.crushedWordsCount,
    hybridPass2RescuedCount: hybridEntry.pass2RescuedCount,
    hybridTailExtendedCount: hybridEntry.tailExtendedCount,
    hybridMedianTailExtMs: hybridEntry.medianTailExtMs,
    hybridOnsetSnappedCount: hybridEntry.onsetSnappedCount,
    hybridMedianOnsetSnapMs: hybridEntry.medianOnsetSnapMs,
    unexpectedFullMixWarning: hybridAudioSource === 'full_mix',
    lines: diffs,
  };
}
