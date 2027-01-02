import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLyricSyncCacheFilename,
  isEntryWave9,
  isFallbackStage,
  PIPELINE_VERSION_WAVE9,
  sanitizeAiWordSyncSettings,
  type LyricSyncCacheEntry,
} from '../audio/lyricSyncTypes';
import { postprocessAlignedWindow } from '../audio/lyricSyncPostprocess';
import { compareEngineAlignments } from '../audio/lyricSyncCompare';
import { evaluateKaraokeFrame, prepareKaraokeTimeline } from '../utils/karaokeTiming';
import { parseLrc } from '../utils/lrcParser';
import {
  LyricSyncService,
  readCacheEntry,
  writeCacheEntryAtomic,
} from '../../electron/lyricSyncService';
import type { WordSyncPaths } from '../../electron/lyricSyncInstaller';
import { useLyricSyncStore } from '../stores/useLyricSyncStore';
import { vaultApi } from '../utils/vaultBridge';

const tempDirs: string[] = [];

async function makeTempPaths(): Promise<WordSyncPaths> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-wave9-'));
  tempDirs.push(root);
  const paths: WordSyncPaths = {
    configDir: root,
    venvDir: path.join(root, 'venv'),
    venvPython: path.join(root, 'venv', 'bin', 'python'),
    modelsDir: path.join(root, 'models'),
    cacheDir: path.join(root, 'cache'),
    manifestPath: path.join(root, 'manifest.json'),
    aiStemsVenvDir: path.join(root, 'ai-stems-venv'),
  };
  await fs.mkdir(paths.cacheDir, { recursive: true });
  return paths;
}

function makeCacheEntry(
  trackId: string,
  lrcHash: string,
  engineId: 'mms_300m' | 'whisper_v3_hybrid',
  overrides: Partial<LyricSyncCacheEntry> = {}
): LyricSyncCacheEntry {
  return {
    version: 1,
    trackId,
    lrcHash,
    modelId: engineId === 'whisper_v3_hybrid' ? 'whisper-large-v3+wav2vec2-large' : 'mms-300m',
    mode: 'balanced',
    audioSource: 'vocals_dry',
    alignmentAudioSource: 'raw_vocals',
    alignmentEngine: engineId,
    createdAt: Date.now(),
    durationMs: 180000,
    avgConfidence: 0.85,
    alignedLineCount: 2,
    fallbackLineCount: 0,
    skippedLineCount: 0,
    lines: [
      {
        lineIndex: 0,
        lrcStartMs: 1000,
        startMs: 1000,
        endMs: 3000,
        rawStartMs: 1000,
        rawEndMs: 3000,
        speechEndMs: 3000,
        confidence: 0.85,
        source: 'aligned',
        alignmentStage: engineId === 'whisper_v3_hybrid' ? 'whisper_ctc_refined' : 'ctc_mms',
        words: [
          {
            text: 'I',
            startMs: 1000,
            endMs: 1400,
            confidence: 0.85,
          },
          {
            text: 'run',
            startMs: 1400,
            endMs: 3000,
            confidence: 0.85,
          },
        ],
      },
    ],
    ...overrides,
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('Wave 9: Confidence-leak fix & DSP span preservation', () => {
  it('never leaks Stage-1 probability onto fallback_linear or energy_syllable_fallback lines', () => {
    const baseMap = new Map([
      [
        0,
        {
          index: 0,
          startMs: 1000,
          endMs: 3200,
          text: 'hello world',
        },
      ],
    ]);
    const processed = postprocessAlignedWindow(
      {
        rmsStartMs: 0,
        rmsHopMs: 10,
        pipelineVersion: PIPELINE_VERSION_WAVE9,
        lines: [
          {
            lineIndex: 0,
            startMs: 1000,
            endMs: 3000,
            confidence: 0.77,
            alignmentStage: 'fallback_linear',
            lineSource: 'fallback_linear',
            words: [
              { wordIndex: 0, text: 'hello', startMs: 1000, endMs: 1800, confidence: 0.77 },
              { wordIndex: 1, text: 'world', startMs: 1800, endMs: 3000, confidence: 0.77 },
            ],
          },
        ],
      },
      baseMap,
      new Map([[0, 3200]]),
      10000
    );

    expect(processed).toHaveLength(1);
    expect(processed[0]!.confidence).toBe(0);
    expect(isFallbackStage(processed[0]!.alignmentStage)).toBe(true);
  });

  it('preserves Wave 9 DSP-refined tail extensions without double trimming', () => {
    const baseMap = new Map([
      [
        0,
        {
          index: 0,
          startMs: 1000,
          endMs: 4000,
          text: 'hold on',
        },
      ],
    ]);
    const processed = postprocessAlignedWindow(
      {
        rmsStartMs: 0,
        rmsHopMs: 10,
        pipelineVersion: PIPELINE_VERSION_WAVE9,
        // Energy dips well before endMs — legacy TS trimmer would chop it back.
        rmsDb: Array.from({ length: 800 }, (_, i) => (i >= 100 && i <= 180 ? -12 : -55)),
        lines: [
          {
            lineIndex: 0,
            startMs: 920,
            endMs: 3150,
            confidence: 0.9,
            alignmentStage: 'whisper_ctc_refined',
            dspRefined: true,
            words: [
              { wordIndex: 0, text: 'hold', startMs: 920, endMs: 1800, confidence: 0.9 },
              { wordIndex: 1, text: 'on', startMs: 1800, endMs: 3150, confidence: 0.9 },
            ],
          },
        ],
      },
      baseMap,
      new Map([[0, 4000]]),
      10000
    );

    expect(processed[0]!.startMs).toBe(920);
    expect(processed[0]!.endMs).toBe(3150);
  });
});

describe('Wave 9: Comparison summary, settings clamp & inter-line rest hold', () => {
  it('computes Wave 9 metrics, unexpectedFullMixWarning, and zeros fallback confidence', () => {
    const mms = makeCacheEntry('t1', 'abc123', 'mms_300m');
    const hyb = makeCacheEntry('t1', 'abc123', 'whisper_v3_hybrid', {
      audioSource: 'bandpass_mix',
      alignmentAudioSource: 'full_mix',
      pipelineVersion: 'wave9',
      dspProfile: 'full_mix',
      compressedLinesCount: 1,
      crushedWordsCount: 2,
      pass2RescuedCount: 3,
      tailExtendedCount: 5,
      medianTailExtMs: 180,
      onsetSnappedCount: 4,
      medianOnsetSnapMs: 65,
      lines: [
        {
          ...mms.lines[0]!,
          alignmentStage: 'energy_syllable_fallback',
          source: 'fallback_linear',
          confidence: 0.88,
        },
      ],
    });

    const summary = compareEngineAlignments(mms, hyb);
    expect(summary.hybridPipelineVersion).toBe('wave9');
    expect(summary.hybridDspProfile).toBe('full_mix');
    expect(summary.hybridPass2RescuedCount).toBe(3);
    expect(summary.hybridMedianTailExtMs).toBe(180);
    expect(summary.unexpectedFullMixWarning).toBe(true);
    expect(summary.lines[0]!.hybrid.confidence).toBe(0);
    expect(isEntryWave9(hyb)).toBe(true);
    expect(isEntryWave9(mms)).toBe(false);
  });

  it('widens wordLeadMs clamp to [-500, +500]', () => {
    expect(sanitizeAiWordSyncSettings({ wordLeadMs: -999 }).wordLeadMs).toBe(-500);
    expect(sanitizeAiWordSyncSettings({ wordLeadMs: -320 }).wordLeadMs).toBe(-320);
    expect(sanitizeAiWordSyncSettings({ wordLeadMs: 410 }).wordLeadMs).toBe(410);
    expect(sanitizeAiWordSyncSettings({ wordLeadMs: 999 }).wordLeadMs).toBe(500);
  });

  it('holds resting active line across brief <=280ms inter-line gap', () => {
    const parsed = parseLrc('[00:01.00]First line\n[00:03.22]Second line');
    const timeline = prepareKaraokeTimeline(parsed.lines);
    // Line 0 rawEndMs is at 3000ms (220ms before line 1 start at 3220ms)
    timeline.lines[0]!.aiAligned = true;
    timeline.lines[0]!.rawEndMs = 3000;
    timeline.lines[0]!.vocalEndMs = 3000;
    const frame = evaluateKaraokeFrame(timeline, 3150);
    expect(frame.activeLineIndex).toBe(0);
    expect(frame.isRestingAfterSpeech).toBe(true);
  });
});

describe('Wave 9: Safe atomic cache writes & scope-isolated deleteWordSyncCache', () => {
  it('supports legacy cache reads and rejects empty atomic writes without corrupting existing file', async () => {
    const paths = await makeTempPaths();
    const legacy = makeCacheEntry('track_leg', 'h111', 'whisper_v3_hybrid');
    const file = await writeCacheEntryAtomic(paths.cacheDir, legacy);
    const loaded = await readCacheEntry(paths.cacheDir, 'track_leg', 'h111', 'whisper_v3_hybrid');
    expect(loaded?.trackId).toBe('track_leg');
    expect(isEntryWave9(loaded!)).toBe(false);

    // Attempt empty write -> must throw and leave existing file untouched
    await expect(
      writeCacheEntryAtomic(paths.cacheDir, { ...legacy, lines: [] })
    ).rejects.toThrow(/empty/i);
    const stillThere = JSON.parse(await fs.readFile(file, 'utf8')) as LyricSyncCacheEntry;
    expect(stillThere.lines).toHaveLength(1);
  });

  it('deletes strictly by scope, removes orphaned .prev.json, ignores ENOENT, and blocks traversal', async () => {
    const paths = await makeTempPaths();
    const service = new LyricSyncService();

    const mms = makeCacheEntry('trk1', 'hashA', 'mms_300m');
    const hyb = makeCacheEntry('trk1', 'hashA', 'whisper_v3_hybrid', { pipelineVersion: 'wave9' });
    await writeCacheEntryAtomic(paths.cacheDir, mms);
    await writeCacheEntryAtomic(paths.cacheDir, hyb);
    // Write an orphaned .prev.json for hybrid
    const hybFile = buildLyricSyncCacheFilename('trk1', 'hashA', 'whisper_v3_hybrid');
    const hybPrev = path.join(paths.cacheDir, hybFile.replace(/\.json$/i, '.prev.json'));
    await fs.writeFile(hybPrev, JSON.stringify(hyb), 'utf8');

    // Hybrid-only delete leaves MMS intact
    const delHyb = await service.deleteWordSyncCache('trk1', 'hybrid', paths);
    expect(delHyb.ok).toBe(true);
    expect(delHyb.deleted.length).toBeGreaterThanOrEqual(2);
    const mmsStill = await readCacheEntry(paths.cacheDir, 'trk1', 'hashA', 'mms_300m');
    const hybGone = await readCacheEntry(paths.cacheDir, 'trk1', 'hashA', 'whisper_v3_hybrid');
    expect(mmsStill).not.toBeNull();
    expect(hybGone).toBeNull();

    // Idempotent ENOENT delete succeeds cleanly
    const again = await service.deleteWordSyncCache('trk1', 'hybrid', paths);
    expect(again.ok).toBe(true);
    expect(again.deleted).toEqual([]);

    // Path traversal rejection
    const traversal = await service.deleteWordSyncCache('../evil', 'all', paths);
    expect(traversal.ok).toBe(false);

    // Delete remaining MMS via 'all'
    const delAll = await service.deleteWordSyncCache('trk1', 'all', paths);
    expect(delAll.ok).toBe(true);
    expect(await readCacheEntry(paths.cacheDir, 'trk1', 'hashA', 'mms_300m')).toBeNull();
  });

  it('drops cache immediately in useLyricSyncStore on deleteWordSyncCache', async () => {
    const mms = makeCacheEntry('store_t1', 'h99', 'mms_300m');
    const hyb = makeCacheEntry('store_t1', 'h99', 'whisper_v3_hybrid', { pipelineVersion: 'wave9' });

    useLyricSyncStore.setState({
      entriesByTrackEngine: { store_t1: { mms_300m: mms, whisper_v3_hybrid: hyb } },
      cacheByTrack: { store_t1: hyb },
      preferredEngineByTrack: { store_t1: 'whisper_v3_hybrid' },
    });

    vi.spyOn(vaultApi.lyricsSync, 'deleteWordSyncCache').mockResolvedValue({
      ok: true,
      deleted: ['mock.whisper_v3_hybrid.json'],
    });

    const res = await useLyricSyncStore.getState().deleteWordSyncCache('store_t1', 'hybrid');
    expect(res.ok).toBe(true);
    const st = useLyricSyncStore.getState();
    expect(st.entriesByTrackEngine['store_t1']?.whisper_v3_hybrid).toBeUndefined();
    expect(st.entriesByTrackEngine['store_t1']?.mms_300m).toBeDefined();
    // Falls back cleanly to sibling MMS entry
    expect(st.cacheByTrack['store_t1']?.alignmentEngine).toBe('mms_300m');
  });
});
