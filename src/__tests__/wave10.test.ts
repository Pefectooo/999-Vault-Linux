import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  PIPELINE_VERSION_WAVE9,
  resolveKaraokeSyncDisplayStatus,
  type LyricSyncCacheEntry,
} from '../audio/lyricSyncTypes';
import { computeLineWarningFlags } from '../audio/lyricSyncPostprocess';
import { LyricSyncService, writeCacheEntryAtomic } from '../../electron/lyricSyncService';
import {
  compareTrackerDateField,
  compareTrackerLeakDate,
  formatTrackerReleaseOrLeakLabel,
  parseTrackerDateEntry,
} from '../utils/trackerDateSort';
import {
  findPlaylistDuplicates,
  selectDuplicateIndicesToRemove,
} from '../utils/playlistDedup';
import type { AudioTrack, TrackerCatalogSong } from '../types';

function makeTrack(overrides: Partial<AudioTrack> & { id: string }): AudioTrack {
  return {
    title: overrides.title ?? overrides.id,
    artist: overrides.artist ?? 'Juice WRLD',
    album: 'Vault',
    duration: 180,
    filePath: `/music/${overrides.id}.mp3`,
    fileName: `${overrides.id}.mp3`,
    fileSize: 5_000_000,
    codec: 'mp3',
    bitrate: 320,
    sampleRate: 44100,
    hasCover: false,
    coverUrl: null,
    hasLyrics: true,
    addedAt: 0,
    playCount: 0,
    liked: false,
    ...overrides,
  } as unknown as AudioTrack;
}

describe('Wave 10 — Provenance Consistency, Dynamic Labels & Stretched Warnings', () => {
  it('keeps provenanceSummary totals internally consistent and reports perEngine breakdowns', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w10-prov-'));
    try {
      const baseLine = {
        lineIndex: 0,
        lrcStartMs: 1000,
        startMs: 1000,
        endMs: 2500,
        speechEndMs: 2400,
        confidence: 0.7,
        source: 'aligned' as const,
        words: [{ text: 'yeah', startMs: 1000, endMs: 1500, confidence: 0.7 }],
      };

      const makeEntry = (
        trackId: string,
        engine: 'mms_300m' | 'whisper_v3_hybrid',
        audioSource: 'vocals_dry' | 'bandpass_mix',
        pipelineVersion?: string
      ): LyricSyncCacheEntry => ({
        version: 1,
        trackId,
        lrcHash: 'aaaabbbbcccc',
        alignmentEngine: engine,
        modelId: engine === 'whisper_v3_hybrid' ? 'whisper-v3-hybrid' : 'mms-300m-1130-forced-aligner',
        mode: 'balanced',
        audioSource,
        alignmentAudioSource: audioSource === 'vocals_dry' ? 'raw_vocals' : 'full_mix',
        ...(pipelineVersion ? { pipelineVersion } : {}),
        createdAt: 1000,
        durationMs: 3000,
        lines: [baseLine],
        avgConfidence: 0.7,
        alignedLineCount: 1,
        fallbackLineCount: 0,
        skippedLineCount: 0,
      });

      await writeCacheEntryAtomic(tmp, makeEntry('t1', 'mms_300m', 'bandpass_mix'));
      await writeCacheEntryAtomic(tmp, makeEntry('t2', 'whisper_v3_hybrid', 'vocals_dry', PIPELINE_VERSION_WAVE9));
      await writeCacheEntryAtomic(tmp, makeEntry('t3', 'whisper_v3_hybrid', 'bandpass_mix'));

      const svc = new LyricSyncService();
      const summary = await svc.getProvenanceSummary({
        pathsOverride: {
          configDir: tmp,
          venvDir: path.join(tmp, 'venv'),
          venvPython: path.join(tmp, 'venv/bin/python'),
          modelsDir: path.join(tmp, 'models'),
          cacheDir: tmp,
          manifestPath: path.join(tmp, 'manifest.json'),
          aiStemsVenvDir: path.join(tmp, 'stems'),
        },
      });

      // No 68-vs-76 mismatch: raw + fullMix + unknown === totalCached
      expect(summary.totalCached).toBe(3);
      expect(summary.rawVocalsCount + summary.fullMixCount + summary.unknownCount).toBe(
        summary.totalCached
      );
      expect(summary.perEngine?.mms_300m.totalCached).toBe(1);
      expect(summary.perEngine?.mms_300m.fullMixCount).toBe(1);
      expect(summary.perEngine?.whisper_v3_hybrid.totalCached).toBe(2);
      expect(summary.perEngine?.whisper_v3_hybrid.wave9UpToDateCount).toBe(1);
      expect(summary.perEngine?.whisper_v3_hybrid.wave9OutdatedCount).toBe(1);
      expect(summary.perEngine?.whisper_v3_hybrid.outdatedWave9Ids).toEqual(['t3']);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('displays dynamic HYB Wave 9 / Pre-W9 labels while preserving MMS contracts', () => {
    const hybW9 = resolveKaraokeSyncDisplayStatus({
      trackId: 't_hyb',
      effectiveSyncMode: 'ai',
      hasLyrics: true,
      hasSyncedLyrics: true,
      hasNativeWordSync: false,
      engineReady: true,
      aiActive: true,
      aiFromCache: true,
      cacheEntry: {
        alignmentEngine: 'whisper_v3_hybrid',
        modelId: 'whisper-v3-hybrid',
        mode: 'balanced',
        audioSource: 'vocals_dry',
        alignmentAudioSource: 'raw_vocals',
        pipelineVersion: PIPELINE_VERSION_WAVE9,
        avgConfidence: 0.75,
      },
    });
    expect(hybW9.pillLabel).toBe('AI · HYB · RAW');
    expect(hybW9.headerDetail).toContain('Whisper v3 Hybrid');
    expect(hybW9.headerDetail).toContain('Wave 9');

    const hybOld = resolveKaraokeSyncDisplayStatus({
      trackId: 't_hyb_old',
      effectiveSyncMode: 'ai',
      hasLyrics: true,
      hasSyncedLyrics: true,
      hasNativeWordSync: false,
      engineReady: true,
      aiActive: true,
      aiFromCache: true,
      cacheEntry: {
        alignmentEngine: 'whisper_v3_hybrid',
        modelId: 'whisper-v3-hybrid',
        mode: 'balanced',
        audioSource: 'bandpass_mix',
        alignmentAudioSource: 'full_mix',
        avgConfidence: 0.55,
      },
    });
    expect(hybOld.pillLabel).toBe('AI · HYB · Mix');
    expect(hybOld.headerDetail).toContain('Pre-W9');
  });

  it('flags stretched lines (>8000ms) and large intra-line word gaps (>1500ms) non-destructively', () => {
    const flags = computeLineWarningFlags(1000, 23820, [
      { startMs: 1000, endMs: 1400 },
      { startMs: 3900, endMs: 4400 },
    ]);
    expect(flags).toContain('stretched_line');
    expect(flags).toContain('large_word_gap');

    const clean = computeLineWarningFlags(1000, 3400, [
      { startMs: 1000, endMs: 1400 },
      { startMs: 1500, endMs: 2100 },
    ]);
    expect(clean).toEqual([]);
  });
});

describe('Wave 10 — Tracker Leak Date Parser & Sorting', () => {
  const makeSong = (
    id: string,
    status: TrackerCatalogSong['status'],
    dates: Partial<TrackerCatalogSong['dates']>
  ): TrackerCatalogSong =>
    ({
      id,
      title: id,
      status,
      dates: {
        recorded: dates.recorded ?? null,
        surfaced: dates.surfaced ?? null,
        released: dates.released ?? null,
      },
    }) as unknown as TrackerCatalogSong;

  it('parses ISO, human ranges, fuzzy seasons, and year-only dates cleanly', () => {
    expect(parseTrackerDateEntry({ date: '2024-03-14' })?.iso).toBe('2024-03-14');
    expect(parseTrackerDateEntry({ text: 'January 19-20, 2019' })?.iso).toBe('2019-01-19');
    expect(parseTrackerDateEntry({ text: 'Late 2015' })?.iso).toBe('2015-11-01');
    expect(parseTrackerDateEntry({ text: '2018' })?.iso).toBe('2018-01-01');
    expect(parseTrackerDateEntry({ text: '' })).toBeNull();
  });

  it('ranks dated leaks ahead of unknown leaks and released tracks in newest/oldest-leaked sorts', () => {
    const songs = [
      makeSong('Released2017', 'released', { released: { date: '2017-06-01', text: 'June 2017' } }),
      makeSong('LeakUnknown', 'leaked', {}),
      makeSong('Leak2022', 'leaked', { surfaced: { date: null, text: 'March 5, 2022' } }),
      makeSong('Leak2025', 'leaked', { surfaced: { date: '2025-01-10', text: 'Jan 10, 2025' } }),
    ];

    const newest = [...songs].sort((a, b) => compareTrackerLeakDate(a, b, 'newest')).map((s) => s.id);
    expect(newest).toEqual(['Leak2025', 'Leak2022', 'LeakUnknown', 'Released2017']);

    const oldest = [...songs].sort((a, b) => compareTrackerLeakDate(a, b, 'oldest')).map((s) => s.id);
    expect(oldest).toEqual(['Leak2022', 'Leak2025', 'LeakUnknown', 'Released2017']);

    expect(formatTrackerReleaseOrLeakLabel(songs[1]!)).toBe('Unknown');
    expect(formatTrackerReleaseOrLeakLabel(songs[2]!)).toBe('March 5, 2022');

    // Missing dates sort LAST in both newest and oldest recorded sorts
    const rec = [
      makeSong('NoRec', 'leaked', {}),
      makeSong('Rec2019', 'leaked', { recorded: { date: '2019-05-01', text: 'May 2019' } }),
    ];
    expect([...rec].sort((a, b) => compareTrackerDateField(a, b, 'recorded', 'newest'))[0]!.id).toBe('Rec2019');
    expect([...rec].sort((a, b) => compareTrackerDateField(a, b, 'recorded', 'oldest'))[0]!.id).toBe('Rec2019');
  });
});

describe('Wave 10 — Playlist Duplicate Detector', () => {
  it('separates exact duplicates, preserves distinct versions, and keeps highest quality', () => {
    const tMp3 = makeTrack({
      id: 'a',
      title: 'Lucid Dreams',
      filePath: '/music/lucid.mp3',
      codec: 'mp3',
      bitrate: 320,
    });
    const tFlac = makeTrack({
      id: 'b',
      title: 'Lucid Dreams',
      filePath: '/music/lucid.flac',
      codec: 'flac',
      bitrate: 1000,
    });
    const tSession = makeTrack({
      id: 'c',
      title: 'Lucid Dreams [Session Edit]',
      filePath: '/music/lucid-session.flac',
      codec: 'flac',
    });
    const tStem = makeTrack({
      id: 'd',
      title: 'Lucid Dreams (Stem)',
      filePath: '/music/lucid-stem.wav',
      codec: 'wav',
    });
    const tV2 = makeTrack({
      id: 'e',
      title: 'Lucid Dreams (v2)',
      filePath: '/music/lucid-v2.flac',
      codec: 'flac',
    });

    const tracksById = new Map<string, AudioTrack>([
      ['a', tMp3],
      ['b', tFlac],
      ['c', tSession],
      ['d', tStem],
      ['e', tV2],
    ]);

    const report = findPlaylistDuplicates(['a', 'a', 'b', 'c', 'd', 'e'], tracksById);
    expect(report.exactRemoveCount).toBe(1);
    expect(report.exactGroups.length).toBe(1);
    // Potential match only groups 'a' and 'b' (same version tag); [Session Edit], (Stem), (v2) remain distinct!
    expect(report.potentialGroups.length).toBe(1);
    expect(report.potentialGroups[0]!.entries.map((e) => e.trackId)).toEqual(['a', 'b']);

    // Keep Highest Quality removes MP3 ('a') and keeps FLAC ('b')
    const toRemove = selectDuplicateIndicesToRemove(report.potentialGroups, 'highest-quality');
    expect(Array.from(toRemove)).toEqual([0]);
  });
});
