import { describe, expect, it, vi } from 'vitest';
vi.mock('electron', () => ({
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
}));
import { LRUCache } from '../utils/lruCache';
import {
  cleanTrackTitle,
  extractAlternateTitles,
  extractMeaningfulSubtitles,
  extractVersionHint,
  scoreCatalogCandidate,
  scoreTitleMatch,
} from '../utils/fuzzyMatch';
import {
  parseLrc,
  parseJuiceWrldLyrics,
  serializeLrc,
  findActiveLyricState,
  synthesizeWordTimings,
  isCorruptedJuiceWrldCachedLrc,
} from '../utils/lrcParser';
import { PlaySessionTracker } from '../utils/playTracker';
import { computeListeningStreaks, getStreakShieldStatus } from '../utils/statsHelpers';
import { getTrackCoverCandidates, classifyTrackQuality } from '../utils/format';
import { getNormalizedBaseTitle, getVersionDisplayLabel, findTrackVersions } from '../utils/versionGrouping';
import { KARAOKE_PRESETS } from '../constants/karaokePresets';
import { THEME_PRESETS, LAYOUT_PRESETS } from '../constants/themes';
import { computeResponsiveGridMetrics } from '../utils/gridLayout';
import { filterCatalogByDate, filterStrictOnThisDaySongs } from '../api/juicewrldApi';
import {
  ERA_STATIONS,
  MOOD_STATIONS,
  matchTracksForStation,
  resolveCanonicalEra,
} from '../constants/eras';
import { extractTrackVersionTags } from '../utils/trackVersions';
import { applyKaraokeLineDomFrame, resolveKaraokePalette } from '../components/KaraokeLineRenderer';
import type {
  KaraokeConfig,
  KaraokeHighlightEffect,
  KaraokeVisualMode,
  KaraokeWordAnimation,
} from '../types';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { encodeVaultAudioUrl, extractVaultAudioPath } from '../../electron/protocol';
import {
  setStorageRootDir,
  readJsonStore,
  writeJsonStore,
  exportFullBackup,
  restoreFullBackup,
} from '../../electron/storage';
import { KaraokeClock } from '../audio/KaraokeClock';
import {
  countSyllables,
  getWordTimingWeight,
  prepareKaraokeTimeline,
  evaluateKaraokeFrame,
  CriticallyDampedSpring,
  computeCenteredScrollTop,
} from '../utils/karaokeTiming';
import { SilenceTrimStateMachine } from '../audio/silenceTrimmer';
import { pickSmartShuffleIndex } from '../utils/smartShuffle';
import { scanVaultHealth } from '../utils/vaultHealth';
import {
  VAULTLE_ERA_OPTIONS,
  buildFirstLetterWordCountHint,
  buildShareResultText,
  buildUnifiedGamePool,
  evaluateAudioGuess,
  extractCleanLyricExcerpt,
  filterAudioGuessPool,
  filterEraYearPool,
  filterStrictUnsurfacedPool,
  getPreviousDateKey,
  isCorrectSongGuess,
  redactSongTitleFromText,
  scoreEraYearGuess,
  searchGameSongs,
  seededShuffle,
} from '../utils/vaultleEngine';
import { useGamesStore } from '../stores/useGamesStore';
import { encodePcmChannelsToWav } from '../audio/wavExporter';
import {
  parseMusicalKeyToCamelot,
  computeCamelotDistance,
  sortTracksHarmonically,
  evaluateSmartPlaylist,
  scoreAutoMixPair,
  pickBestAutoMixCandidate,
} from '../utils/harmonicMix';
import {
  normalizeExactDate,
  findSameSessionSongs,
  computeVaultCompletion,
  computeCollectorBadges,
} from '../utils/vaultExplorer';
import {
  computeBpmMatchRate,
  semitonesToPlaybackRate,
  evaluateMashupKeyCompatibility,
  clampClipRange,
  formatPreciseTime,
  parsePreciseTime,
} from '../audio/mashupMath';
import { normalizeDeviceLabel, findMatchingDeviceProfile } from '../utils/deviceProfiles';
import {
  inspectBackupBundle,
  mergeBackupBundle,
  isBackupOverdue,
  formatBackupAge,
} from '../utils/vaultBackup';
import {
  DEFAULT_SHORTCUT_BINDINGS,
  formatBindingKeys,
  matchesKeyEvent,
  findBindingConflict,
} from '../stores/useShortcutsStore';
import {
  computeEffectivePreampDb,
  computeEffectivePreampLinear,
  computeLoudnessGainLinear,
  createDeviceSignature,
  createSoftCeilingCurve,
  dbToLinear,
  isEqFlatOrBypassed,
  normalizeSinkId,
  resolveTargetSinkId,
  sanitizeLoudnessGainDb,
  shouldApplySinkSwitch,
} from '../audio/audioPipelineUtils';
import { runRendererMemorySweep } from '../utils/memoryManager';
import {
  computeDailyGoalProgress,
  computeVaultAchievements,
  summarizeVaultAchievements,
} from '../utils/achievements';
import {
  buildAuthoritativeUpNext,
  buildSmartShuffledQueueIds,
  pickAutoRefillTrackIds,
  promoteAutoMixNextInQueue,
  restoreUnshuffledQueueIds,
} from '../utils/queueHelpers';
import {
  computeActivePerkModifiers,
  computeActiveQuests,
  computeEraMasteryList,
  computeLevelFromXp,
  computePeriodComparisons,
  computePersonalRecords,
  computePrestigeMultiplier,
  computeProducerMasteryList,
  computeSeasonalRankInfo,
  computeSessionComboMultiplier,
  computeSpentPerkPoints,
  computeStreakMultiplier,
  computeTotalPerkPoints,
  computeUnifiedXpSummary,
  DAILY_QUEST_POOL_SIZE,
  ERA_MASTERY_MAX_LEVEL,
  getNewlyUnlockedItemsBetweenLevels,
  getPrestigeLevelRequirement,
  MAX_PRESTIGE_LEVEL,
  MAX_VAULT_LEVEL,
  PRODUCER_MASTERY_MAX_LEVEL,
  WEEKLY_QUEST_POOL_SIZE,
  xpRequiredForEraMasteryLevel,
  xpRequiredForLevel,
  xpRequiredForProducerMasteryLevel,
} from '../utils/xpEngine';
import {
  BINGO_LINE_BASE_XP,
  BINGO_TILE_POOL_SIZE,
  evaluateWeeklyVaultBingo,
  selectDailyGrailTrack,
  WEEKLY_BOSS_BASE_XP,
  WEEKLY_BOSS_POOL_SIZE,
} from '../utils/vaultBingoEngine';
import { reorderMixtapeTracks } from '../utils/mixtapeCanvas';
import { buildVaultConstellationGraph } from '../utils/vaultConstellation';
import {
  computeLyricConcordance,
  highlightBarQuerySegments,
  searchAllLyricsHits,
} from '../utils/lyricSearch';
import {
  buildEraClashQuestions,
  buildLyricFillQuestion,
  buildSpeedBlitzDeck,
  computeArenaXpReward,
} from '../utils/vaultArenaEngine';
import {
  createTournamentBracket,
  pickBracketWinner,
  undoLastBracketPick,
} from '../utils/grailBracketEngine';
import {
  buildAchievementsCsv,
  buildTracksStatsCsv,
  buildVaultStatsJsonExport,
  escapeCsvCell,
} from '../utils/statsExport';
import { useXpStore } from '../stores/useXpStore';
import { useStatsStore } from '../stores/useStatsStore';
import { sortPlaylistTracks } from '../utils/playlistSort';
import {
  DEFAULT_SMART_FILTER,
  countActiveSmartFilters,
  extractUniqueMusicalKeys,
  extractUniqueUserTags,
  filterTracksSmart,
  buildSmartPlaylistRulesFromFilter,
  buildBatchTagPatch,
} from '../utils/libraryFilters';
import { detectBpmFromPcm, detectKeyFromPcm } from '../audio/bpmKeyAnalyzer';
import { sanitizeSessionSnapshot } from '../utils/sessionResume';
import {
  AI_DEREVERB_MODEL,
  AVAILABLE_STEM_MODELS,
  DEFAULT_STEM_MODEL,
  WARM_WORKER_JSON_PREFIX,
  buildBeartypeCompatPrelude,
  buildExecutionDiagnostics,
  buildRocmWheelChannels,
  buildSeparatorPerformanceArgs,
  buildWarmWorkerKey,
  buildWarmWorkerScript,
  computeHsaOverrideForGfx,
  computeLoudnessGainDb,
  computeStemTrackHash,
  createJobProgressThrottler,
  decodeKfdGfxTargetVersion,
  formatDiagnosticsLogLine,
  isRocmRuntimeFailure,
  normalizeAudioSeparatorVersion,
  parseEbur128IntegratedLufs,
  parsePythonMajorMinor,
  parseWarmWorkerJsonLine,
  parseWorkerProgressLine,
  resolveSeparatorInferenceConfig,
  resolveValidModelFilename,
  resolveValidPerformanceMode,
  shouldReuseWarmWorker,
} from '../../electron/aiStems';
import { getVocalCleanerParams } from '../audio/vocalCleanerDsp';
import {
  moveQueueItemInArray,
  moveQueueItemToNext,
  shuffleRemainingQueueIds,
} from '../utils/queueHelpers';
import {
  isSessionEditTrack,
  shouldShowKaraokeLyrics,
  parseRawLyricsToDraftLines,
  buildLrcFromTimedLines,
} from '../utils/sessionEdits';
import {
  normalizeLyricSearchText,
  searchLyricsContent,
} from '../utils/lyricSearch';
import {
  formatTrackFileName,
  buildBatchRenamePreview,
} from '../utils/filenameFormatter';
import {
  groupPlaysIntoSessions,
  computeRangeStats,
  computeActivityHeatmap,
  computeVaultDeepStats,
} from '../utils/historyAnalytics';
import { useUndoStore } from '../stores/useUndoStore';
import { usePinsStore } from '../stores/usePinsStore';
import type { AudioTrack, GameSongRecord, TrackerCatalogSong, VerifiedPlayEntry } from '../types';

function makeTrack(overrides: Partial<AudioTrack>): AudioTrack {
  return {
    id: 't1',
    filePath: '/music/test.mp3',
    fileName: 'test.mp3',
    folderPath: '/music',
    title: 'Test Track',
    artist: 'Juice WRLD',
    album: 'Local Vault',
    year: 2018,
    duration: 180,
    codec: 'MP3',
    bitrate: 320,
    sampleRate: 44100,
    channels: 2,
    lossless: false,
    fileSize: 5_000_000,
    mtimeMs: 1,
    embeddedCoverKey: null,
    customCoverKey: null,
    customCoverUrl: null,
    coverCandidates: [],
    lrcPath: null,
    hasSyncedLyrics: false,
    juicewrldId: null,
    juicewrldUrl: null,
    eraCode: null,
    eraName: null,
    projectName: null,
    status: null,
    statusLabel: null,
    altTitles: [],
    producers: [],
    engineers: [],
    recordedDate: null,
    releasedDate: null,
    surfacedDate: null,
    bpm: null,
    musicalKey: null,
    quality: null,
    location: null,
    notes: [],
    snippetCount: 0,
    customSnippets: [],
    autoTaggedAt: null,
    addedAt: 1,
    playCount: 0,
    lastPlayedAt: null,
    ...overrides,
  };
}

describe('LRUCache', () => {
  it('evicts least recently used entry when exceeding maxEntries', () => {
    const evicted: string[] = [];
    const cache = new LRUCache<string, number>({
      maxEntries: 2,
      onEvict: (k) => evicted.push(k),
    });
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1); // refresh 'a'
    cache.set('c', 3); // should evict 'b'
    expect(cache.has('b')).toBe(false);
    expect(cache.has('a')).toBe(true);
    expect(cache.has('c')).toBe(true);
    expect(evicted).toEqual(['b']);
  });

  it('evicts entries when byte budget is exceeded', () => {
    const cache = new LRUCache<string, string>({
      maxEntries: 10,
      maxBytes: 10,
      sizeOf: (v) => v.length,
    });
    cache.set('k1', '123456');
    cache.set('k2', '123456');
    expect(cache.size).toBe(1);
    expect(cache.has('k2')).toBe(true);
  });

  it('expires entries past TTL', () => {
    vi.useFakeTimers();
    const cache = new LRUCache<string, string>({ maxEntries: 5, ttlMs: 100 });
    cache.set('temp', 'val');
    expect(cache.get('temp')).toBe('val');
    vi.advanceTimersByTime(150);
    expect(cache.get('temp')).toBeUndefined();
    vi.useRealTimers();
  });
});

describe('fuzzyMatch', () => {
  it('cleans common Juice WRLD leak filename noise', () => {
    expect(cleanTrackTitle('03 - Juice WRLD - Rental [CDQ] (Prod. Seezyn).flac')).toBe('Rental');
    expect(cleanTrackTitle('Lucid_Dreams_(Master)_v2.mp3')).toBe('Lucid Dreams');
  });

  it('scores exact, alt-title, and duration-aligned matches accurately', () => {
    expect(scoreTitleMatch('Remember Me', 'Lucid Dreams', ['Remember Me'], 239, 239)).toBe(1);
    expect(scoreTitleMatch('Rental', 'Rental', [], 205, 204)).toBe(1);
    expect(scoreTitleMatch('Lucid Dream', 'Lucid Dreams')).toBeGreaterThan(0.85);
    expect(scoreTitleMatch('Autograph', 'Armed and Dangerous')).toBeLessThan(0.5);
  });

  it('extracts version hints from leak filenames and titles', () => {
    expect(extractVersionHint('Rental v2 [CDQ].flac')).toBe('v2');
    expect(extractVersionHint('734 (Session Edit).wav')).toBe('session edit');
    expect(extractVersionHint('Starstruck (OG).mp3')).toBe('og');
    expect(extractVersionHint('Lucid Dreams.flac')).toBeNull();
  });
});

describe('vault-audio:// protocol URL codec', () => {
  it('round-trips Linux paths with spaces, brackets, apostrophes, #, ?, &, and Unicode', () => {
    const weirdPaths = [
      '/home/user/Music/Juice WRLD/Lucid Dreams (Master) [FLAC].flac',
      "/home/user/Music/Nothing's Different </3 #1?v=2&mix=og/Céline — Demo.wav",
      '/home/user/Музыка/999 Vault/track & stem [v3].mp3',
    ];
    for (const p of weirdPaths) {
      const encoded = encodeVaultAudioUrl(p);
      expect(encoded.startsWith('vault-audio://stream?path=')).toBe(true);
      expect(extractVaultAudioPath(encoded)).toBe(p);
    }
  });
});

describe('lrcParser', () => {
  it('parses standard LRC with offset and multi-timestamps', () => {
    const raw = `[ti:Lucid Dreams]
[ar:Juice WRLD]
[offset:250]
[00:00.00]Enviyon on the mix
[00:22.68][00:45.76]I still see your shadows in my room`;

    const parsed = parseLrc(raw, 'sidecar');
    expect(parsed.synced).toBe(true);
    expect(parsed.offsetMs).toBe(250);
    expect(parsed.lines.length).toBe(3);
    expect(parsed.lines[0]?.startMs).toBe(0);
    expect(parsed.lines[1]?.startMs).toBe(22680);
    expect(parsed.lines[2]?.startMs).toBe(45760);

    const active = findActiveLyricState(parsed.lines, 24000);
    expect(active.lineIndex).toBe(1);
    expect(active.lineProgress).toBeGreaterThan(0);
  });

  it('parses word-by-word enhanced LRC and round-trips via serializeLrc', () => {
    const raw = '[00:10.00]<00:10.00>All <00:10.40>girls <00:10.80>are <00:11.10>the <00:11.40>same';
    const parsed = parseLrc(raw, 'juicewrld');
    expect(parsed.wordSynced).toBe(true);
    expect(parsed.lines[0]?.words?.length).toBe(5);
    const active = findActiveLyricState(parsed.lines, 10900);
    expect(active.lineIndex).toBe(0);
    expect(active.wordIndex).toBe(2);

    const serialized = serializeLrc(parsed, { title: 'AGATS' });
    expect(serialized).toContain('<00:10.00>All');
    expect(serialized).toContain('[ti:AGATS]');
  });

  it('parses juicewrld.io JSON lyrics payload cleanly', () => {
    const parsed = parseJuiceWrldLyrics({
      synced: true,
      wordSynced: false,
      lines: [
        { text: 'Line 1', startMs: 1000, endMs: 3000 },
        { text: 'Line 2', startMs: 3000, endMs: 6000 },
      ],
    });
    expect(parsed.synced).toBe(true);
    expect(parsed.lines).toHaveLength(2);
    expect(findActiveLyricState(parsed.lines, 4000).lineIndex).toBe(1);
  });
});

describe('Radio Era & Mood Stations', () => {
  it('defines all 12 chronological Juice WRLD era stations and 8 mood/format stations', () => {
    expect(ERA_STATIONS).toHaveLength(12);
    expect(ERA_STATIONS.map((e) => e.eraCode)).toEqual([
      'WIL', 'JUTE', 'AFF', 'HIH', 'JW999', 'BDM', 'ND', 'GBGR', 'WOD', 'DRFL', 'OUT', 'POST',
    ]);
    expect(MOOD_STATIONS).toHaveLength(8);
  });

  it('matches tracks into era, mood, format, surprise, and custom rule stations', () => {
    const sampleTracks = [
      makeTrack({ id: '1', title: 'Lucid Dreams', eraCode: 'GBGR', status: 'released' }),
      makeTrack({ id: '2', title: 'Rental', eraCode: 'OUT', status: 'leaked', producers: [{ name: 'Seezyn' }] }),
      makeTrack({ id: '3', title: '734 Studio Session', eraCode: 'GBGR', status: 'session' }),
      makeTrack({ id: '4', title: 'Syphilis', eraCode: 'DRFL', status: 'released' }),
    ];

    const gbgr = ERA_STATIONS.find((s) => s.eraCode === 'GBGR')!;
    expect(matchTracksForStation(sampleTracks, gbgr).map((t) => t.id)).toContain('1');

    const hype = MOOD_STATIONS.find((s) => s.id === 'mood-hype')!;
    expect(matchTracksForStation(sampleTracks, hype).map((t) => t.id)).toContain('4');

    const released = MOOD_STATIONS.find((s) => s.name === 'Released Songs Radio')!;
    expect(matchTracksForStation(sampleTracks, released).map((t) => t.id)).toEqual(['1', '4']);

    const surprise = MOOD_STATIONS.find((s) => s.name === 'All-Vault Surprise Mix')!;
    expect(matchTracksForStation(sampleTracks, surprise)).toHaveLength(4);

    const customMatches = matchTracksForStation(sampleTracks, {
      id: 'c1',
      name: 'Seezyn Vault',
      shortName: 'Seezyn',
      kind: 'custom',
      description: '',
      accent: '#f59e0b',
      gradientFrom: '#000',
      gradientTo: '#111',
      icon: 'disc',
      rules: { producers: ['seezyn'] },
    });
    expect(customMatches.map((t) => t.id)).toEqual(['2']);
  });
});

describe('PlaySessionTracker (anti-cheat 70% play counter)', () => {
  it('ignores seeking forward and counts a play strictly after >= 70% genuine listening', () => {
    const tracker = new PlaySessionTracker();
    tracker.startSession('track-1', 100, 0);

    // Play 5 genuine seconds
    for (let s = 1; s <= 5; s++) {
      const r = tracker.onTick(true, s, 100, 1, s * 1000);
      expect(r.justCounted).toBe(false);
    }
    expect(tracker.getAccumulatedSec()).toBeCloseTo(5, 1);

    // Seek forward from 0:05 straight to 2:30 (90s) — MUST NOT add seconds or count!
    tracker.onSeek(90, 5500);
    const afterSeek = tracker.onTick(true, 91, 100, 1, 6500);
    expect(afterSeek.addedSec).toBeCloseTo(1, 1);
    expect(afterSeek.justCounted).toBe(false);
    expect(tracker.isCounted()).toBe(false);

    // Also guard against unannounced jump (without onSeek)
    const sneakyJump = tracker.onTick(true, 180, 100, 1, 7500);
    expect(sneakyJump.addedSec).toBe(0);
    expect(sneakyJump.justCounted).toBe(false);

    // Play genuine remaining time to reach 70s total
    tracker.onSeek(10, 8000);
    let countedTimes = 0;
    for (let i = 1; i <= 70; i++) {
      const r = tracker.onTick(true, 10 + i, 100, 1, 8000 + i * 1000);
      if (r.justCounted) countedTimes++;
    }
    expect(countedTimes).toBe(1);
    expect(tracker.isCounted()).toBe(true);

    // Paused state adds zero seconds
    const pausedTick = tracker.onTick(false, 82, 100, 1, 80000);
    expect(pausedTick.addedSec).toBe(0);

    // Loop resets session so replay can verify a second play
    tracker.resetForLoop(100, 81000);
    expect(tracker.isCounted()).toBe(false);
    expect(tracker.getAccumulatedSec()).toBe(0);
  });

  it('tracks slowed 0.80x playback accurately without discarding ticks', () => {
    const tracker = new PlaySessionTracker();
    tracker.startSession('slowed-1', 100, 0);
    let counted = false;
    for (let sec = 1; sec <= 90; sec++) {
      const r = tracker.onTick(true, sec * 0.8, 100, 0.8, sec * 1000);
      if (r.justCounted) counted = true;
    }
    expect(counted).toBe(true);
    expect(tracker.getAccumulatedSec()).toBeGreaterThanOrEqual(70);
  });
});

describe('Alternate title matching (Auto-Tagger fix)', () => {
  it('extracts alternate titles defensively from multiple API field shapes', () => {
    expect(
      extractAlternateTitles({ altTitles: ['NLMB What I Claim'], alternate_titles: ['What I Claim'] })
    ).toEqual(['NLMB What I Claim', 'What I Claim']);
    expect(extractAlternateTitles({ aka: 'Old Name; Other Name' })).toEqual(['Old Name', 'Other Name']);
  });

  it('matches "NLMB What I Claim.mp3" and "What I Claim.mp3" to Wraith via alt titles', () => {
    const full = scoreTitleMatch('NLMB What I Claim.mp3', 'Wraith', ['NLMB What I Claim']);
    const short = scoreTitleMatch('What I Claim.mp3', 'Wraith', ['NLMB What I Claim']);
    expect(full).toBeGreaterThanOrEqual(0.95);
    expect(short).toBeGreaterThanOrEqual(0.9);
  });
});

describe('Strict On This Day filter', () => {
  const baseSong = (id: string, dates: Partial<TrackerCatalogSong['dates']>): TrackerCatalogSong => ({
    id,
    title: id,
    url: `https://juicewrld.io/songs/${id}`,
    era: 'DRFL',
    status: 'leaked',
    project: null,
    family: null,
    versionLabel: null,
    dates: {
      recorded: dates.recorded ?? null,
      previewed: dates.previewed ?? null,
      released: dates.released ?? null,
      surfaced: dates.surfaced ?? null,
    },
    duration: null,
    cover: null,
    hasAudio: false,
    hasLyrics: false,
  });

  it('keeps ONLY exact MM-DD recorded or released anniversaries from previous years', () => {
    const songs: TrackerCatalogSong[] = [
      baseSong('exact-rec', { recorded: { date: '2018-12-23', text: 'December 23, 2018' } }),
      baseSong('exact-rel', { released: { date: '2019-12-23', text: 'December 23, 2019' } }),
      baseSong('same-year', { recorded: { date: '2026-12-23', text: 'December 23, 2026' } }),
      baseSong('nearby-minus-1', { recorded: { date: '2018-12-22', text: 'December 22, 2018' } }),
      baseSong('nearby-minus-4', { recorded: { date: '2018-12-19', text: 'December 19, 2018' } }),
      baseSong('leaked-only', { surfaced: { date: '2021-12-23', text: 'December 23, 2021' } }),
    ];

    const out = filterStrictOnThisDaySongs(songs, new Date(2026, 11, 23));
    expect(out.map((i) => i.song.id)).toEqual(['exact-rec', 'exact-rel']);
    expect(out.map((i) => i.eventKind)).toEqual(['Recorded', 'Released']);
  });
});

describe('computeListeningStreaks', () => {
  it('computes current and longest consecutive day streaks accurately', () => {
    const res = computeListeningStreaks(
      {
        '2026-12-10': { seconds: 120, plays: 1 },
        '2026-12-11': { seconds: 120, plays: 1 },
        '2026-12-12': { seconds: 120, plays: 1 },
        '2026-12-13': { seconds: 120, plays: 1 },
        '2026-12-21': { seconds: 10, plays: 0 }, // below threshold
        '2026-12-22': { seconds: 60, plays: 0 },
        '2026-12-23': { seconds: 200, plays: 1 },
      },
      new Date(2026, 11, 23)
    );
    expect(res.currentStreak).toBe(2);
    expect(res.longestStreak).toBe(4);
  });
});

describe('synthesizeWordTimings & interpolated line-only LRC', () => {
  it('distributes word durations proportionally by character length across a line-only LRC cue', () => {
    const words = synthesizeWordTimings({
      index: 0,
      text: 'I still extraordinarily love it,',
      startMs: 1000,
      endMs: 5000,
      section: null,
      words: null,
    });
    expect(words).toHaveLength(5);
    expect(words[0]?.startMs).toBe(1000);
    expect(words[4]?.endMs).toBe(5000);
    // Long word ("extraordinarily") must take strictly more time than short word ("I")
    const shortDur = (words[0]?.endMs ?? 0) - (words[0]?.startMs ?? 0);
    const longDur = (words[2]?.endMs ?? 0) - (words[2]?.startMs ?? 0);
    expect(longDur).toBeGreaterThan(shortDur * 3);

    const midState = findActiveLyricState(
      [
        {
          index: 0,
          text: 'I still extraordinarily love it,',
          startMs: 1000,
          endMs: 5000,
          section: null,
          words: null,
        },
      ],
      2800
    );
    expect(midState.lineIndex).toBe(0);
    expect(midState.wordIndex).toBeGreaterThanOrEqual(1);
    expect(midState.wordIndex).toBeLessThanOrEqual(3);
    expect(midState.wordProgress).toBeGreaterThanOrEqual(0);
    expect(midState.wordProgress).toBeLessThanOrEqual(1);
  });
});

describe('filterCatalogByDate', () => {
  const makeSong = (id: string, dates: Partial<TrackerCatalogSong['dates']>): TrackerCatalogSong => ({
    id,
    title: id,
    url: `https://juicewrld.io/songs/${id}`,
    era: 'GBGR',
    status: 'released',
    project: null,
    family: null,
    versionLabel: null,
    dates: {
      recorded: dates.recorded ?? null,
      previewed: dates.previewed ?? null,
      released: dates.released ?? null,
      surfaced: dates.surfaced ?? null,
    },
    duration: null,
    cover: null,
    hasAudio: false,
    hasLyrics: false,
  });

  it('matches ISO dates, ISO year-months, and human-readable date text', () => {
    const songs = [
      makeSong('iso-day', { recorded: { date: '2018-05-21', text: 'May 21, 2018' } }),
      makeSong('iso-month', { recorded: { date: '2018-05-29', text: 'May 29, 2018' } }),
      makeSong('range-text', { recorded: { date: null, text: 'May 21-22, 2018' } }),
      makeSong('rel-day', { released: { date: '2021-05-28', text: 'May 28, 2021' } }),
      makeSong('surf-day', { surfaced: { date: '2021-05-28', text: 'May 28, 2021' } }),
    ];

    expect(filterCatalogByDate(songs, '2018-05-21', 'recordedDate').map((s) => s.id)).toEqual(['iso-day']);
    expect(filterCatalogByDate(songs, '2018-05', 'recordedDate').map((s) => s.id)).toEqual([
      'iso-day',
      'iso-month',
    ]);
    expect(filterCatalogByDate(songs, 'May 21-22, 2018', 'recordedDate').map((s) => s.id)).toEqual([
      'range-text',
    ]);
    expect(filterCatalogByDate(songs, '2021-05-28', 'releaseDate').map((s) => s.id)).toEqual([
      'rel-day',
      'surf-day',
    ]);
  });
});

describe('getTrackCoverCandidates', () => {
  it('orders cover candidates properly and filters custom protocols outside Electron', () => {
    const track = {
      filePath: '/music/Lucid Dreams.flac',
      customCoverKey: 'custom.png',
      customCoverUrl: 'https://cdn.example.com/custom.jpg',
      embeddedCoverKey: 'emb.jpg',
      coverCandidates: [
        { url: 'vault-media://art/old-cached.jpg', source: 'local' },
        { url: 'https://cdn.example.com/alt1.jpg', source: 'juicewrld' },
        { url: 'https://cdn.example.com/custom.jpg', source: 'juicewrld' },
      ],
    };

    const webCandidates = getTrackCoverCandidates(track, false);
    expect(webCandidates).toEqual([
      'https://cdn.example.com/custom.jpg',
      'https://cdn.example.com/alt1.jpg',
    ]);

    const electronCandidates = getTrackCoverCandidates(track, true);
    expect(electronCandidates[0]).toBe('vault-media://art/custom.png');
    expect(electronCandidates[1]).toBe('https://cdn.example.com/custom.jpg');
    expect(electronCandidates[2]).toBe(
      `vault-media://art/emb.jpg?trackPath=${encodeURIComponent('/music/Lucid Dreams.flac')}`
    );
    expect(electronCandidates).toContain('vault-media://art/old-cached.jpg');
    expect(electronCandidates).toContain('https://cdn.example.com/alt1.jpg');
  });

  it('detects Electron runtime via window.vaultApi.isElectron when allowCustomProtocol is omitted', () => {
    vi.stubGlobal('window', { vaultApi: { isElectron: true } });
    try {
      const candidates = getTrackCoverCandidates({
        filePath: '/music/734.flac',
        customCoverKey: 'remote_abc.jpg',
        customCoverUrl: 'https://juicewrld.io/covers/734.jpg',
        embeddedCoverKey: 'emb_734.jpg',
      });
      expect(candidates[0]).toBe('vault-media://art/remote_abc.jpg');
      expect(candidates[1]).toBe('https://juicewrld.io/covers/734.jpg');
      expect(candidates[2]).toBe(`vault-media://art/emb_734.jpg?trackPath=${encodeURIComponent('/music/734.flac')}`);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('preserves remote customCoverUrl in setTrackCover and clears custom fields on embedded', async () => {
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      vaultApi: {
        isElectron: true,
        api: {
          downloadCover: vi.fn(async () => ({
            cacheKey: 'remote_deadbeef.jpg',
            mediaUrl: 'vault-media://art/remote_deadbeef.jpg',
            filePath: '/cache/remote_deadbeef.jpg',
          })),
        },
        storage: {
          read: vi.fn(async () => ({})),
          write: vi.fn(async () => true),
        },
      },
    });
    try {
      vi.resetModules();
      const { useLibraryStore } = await import('../stores/useLibraryStore');
      const track = makeTrack({
        id: 't-cover',
        embeddedCoverKey: 'emb_1.jpg',
        customCoverKey: null,
        customCoverUrl: null,
        coverCandidates: [],
      });
      useLibraryStore.setState({ tracks: [track] });

      await useLibraryStore.getState().setTrackCover('t-cover', {
        id: 'jw-1',
        url: 'https://juicewrld.io/covers/alt.jpg',
        source: 'juicewrld',
      });
      const afterRemote = useLibraryStore.getState().tracks[0]!;
      expect(afterRemote.customCoverKey).toBe('remote_deadbeef.jpg');
      expect(afterRemote.customCoverUrl).toBe('https://juicewrld.io/covers/alt.jpg');

      await useLibraryStore.getState().setTrackCover('t-cover', {
        id: 'emb-1',
        url: 'vault-media://art/emb_1.jpg',
        cacheKey: 'emb_1.jpg',
        source: 'embedded',
      });
      const afterEmbedded = useLibraryStore.getState().tracks[0]!;
      expect(afterEmbedded.customCoverKey).toBeNull();
      expect(afterEmbedded.customCoverUrl).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses invariant 1px border with inset boxShadow for left-accent-bar active card style', async () => {
    const { getActiveCardStyles } = await import('../components/KaraokeLineRenderer');
    const style = getActiveCardStyles(
      { activeCardStyle: 'left-accent-bar', pillBgColor: '#000000', pillOpacity: 0.2, adaptiveColor: false, wordHighlightColor: '#f59e0b' } as never,
      true,
      '#f59e0b',
      'rgba(0,0,0,0.2)'
    );
    expect(style.border).toBe('1px solid transparent');
    expect(style.borderLeft).toBeUndefined();
    expect(style.boxShadow).toBe('inset 3px 0 0 0 #f59e0b');
  });
});

describe('Strict verbatim LRC & JuiceWRLD lyrics line preservation', () => {
  it('preserves exact juicewrld.io raw .lrc verse lines and timestamps 100% verbatim without moving or splitting words', () => {
    const raw = [
      "[02:30.16]I had designer from robbin' card crackers",
      "[02:32.50]Used to lie to them hoes and say I was card crackin'",
      "[02:35.48]'Cause the hoes at my school only fucked on card crackers",
      '[02:38.36]Loso on the block, telling me, "Them niggas faggots"',
      '[02:41.18]Started skipping school daily to go to the bity',
      "[02:43.84]My slatt told me these 'burb niggas envy the city",
      '[02:46.92]They obsessed with the violence, the killings, the villains',
      "[02:50.02]They don't know you could die from the shit that come with it",
      '[02:52.76]I done seen both worlds, so I know I got wisdom',
      '[02:55.60]I did dirty, my brother influenced decisions',
    ].join('\n');

    const parsed = parseLrc(raw, 'juicewrld');
    expect(parsed.synced).toBe(true);
    expect(parsed.wordSynced).toBe(false);
    expect(parsed.lines).toHaveLength(10);
    expect(parsed.lines.map((l) => l.text)).toEqual([
      "I had designer from robbin' card crackers",
      "Used to lie to them hoes and say I was card crackin'",
      "'Cause the hoes at my school only fucked on card crackers",
      'Loso on the block, telling me, "Them niggas faggots"',
      'Started skipping school daily to go to the bity',
      "My slatt told me these 'burb niggas envy the city",
      'They obsessed with the violence, the killings, the villains',
      "They don't know you could die from the shit that come with it",
      'I done seen both worlds, so I know I got wisdom',
      'I did dirty, my brother influenced decisions',
    ]);
    expect(parsed.lines.map((l) => l.startMs)).toEqual([
      150160, 152500, 155480, 158360, 161180, 163840, 166920, 170020, 172760, 175600,
    ]);
  });

  it('splits mid-line embedded timestamps cleanly and preserves exact original casing', () => {
    const raw = '[00:05.00]I still see Your shadows in My Room [00:08.50]Can’t take Back the Love';
    const parsed = parseLrc(raw, 'sidecar');
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0]?.text).toBe('I still see Your shadows in My Room');
    expect(parsed.lines[1]?.text).toBe('Can’t take Back the Love');
    expect(parsed.lines[1]?.startMs).toBe(8500);
  });

  it('treats line.text as immutable in parseJuiceWrldLyrics and ignores corrupted upstream words[]', () => {
    const payload = {
      synced: true,
      wordSynced: true,
      lines: [
        {
          index: 0,
          text: 'Loso on the block, telling me, "Them niggas faggots"',
          startMs: 158360,
          endMs: 161180,
          words: [
            { text: 'Loso', startMs: 158560, endMs: 159000 },
            { text: 'faggots"', startMs: 160900, endMs: 161180 },
          ],
        },
        {
          index: 1,
          text: 'Started skipping school daily to go to the bity',
          startMs: 161180,
          endMs: 163840,
          words: [
            { text: 'faggots"', startMs: 161180, endMs: 161300 },
            { text: 'Started', startMs: 161300, endMs: 161700 },
            { text: 'to', startMs: 163500, endMs: 163840 },
          ],
        },
        {
          index: 2,
          text: "My slatt told me these 'burb niggas envy the city",
          startMs: 163840,
          endMs: 166920,
          words: [
            { text: 'the', startMs: 163840, endMs: 163960 },
            { text: 'bity', startMs: 163960, endMs: 164200 },
            { text: 'My', startMs: 164200, endMs: 164500 },
          ],
        },
      ],
    };

    const parsed = parseJuiceWrldLyrics(payload);
    expect(parsed.wordSynced).toBe(false);
    expect(parsed.lines.map((l) => l.text)).toEqual([
      'Loso on the block, telling me, "Them niggas faggots"',
      'Started skipping school daily to go to the bity',
      "My slatt told me these 'burb niggas envy the city",
    ]);
    expect(parsed.lines.every((l) => l.words === null)).toBe(true);
    expect(parsed.rawLrc).not.toMatch(/<\d{1,3}:\d{2}/);
  });

  it('splits embedded newlines inside parseJuiceWrldLyrics without altering adjacent lines', () => {
    const parsed = parseJuiceWrldLyrics({
      synced: true,
      wordSynced: true,
      lines: [
        {
          text: 'First line text\nSecond line text',
          startMs: 1000,
          endMs: 5000,
        },
        {
          text: 'Third line exact',
          startMs: 5000,
          endMs: 8000,
          words: [
            { text: 'Third', startMs: 5000, endMs: 5500 },
            { text: 'One', startMs: 8000, endMs: 8400 },
          ],
        },
        {
          text: 'One more verse',
          startMs: 8000,
          endMs: 11000,
          words: [
            { text: 'One', startMs: 8000, endMs: 8400 },
            { text: 'more', startMs: 8400, endMs: 9000 },
          ],
        },
      ],
    });
    expect(parsed.lines.map((l) => l.text)).toEqual([
      'First line text',
      'Second line text',
      'Third line exact',
      'One more verse',
    ]);
  });
});

describe('16 Curated Karaoke Presets & 16 Curated UI Themes', () => {
  it('defines 16 unique Karaoke presets with 3-line cinema default and original casing', () => {
    expect(KARAOKE_PRESETS).toHaveLength(16);
    expect(new Set(KARAOKE_PRESETS.map((p) => p.id)).size).toBe(16);
    const apple = KARAOKE_PRESETS.find((p) => p.id === 'apple-fluid');
    expect(apple?.visibleLinesMode).toBe('5-line');
    expect(apple?.textTransform).toBe('none');
    for (const preset of KARAOKE_PRESETS) {
      expect(preset.alignment).toBe('center');
    }
    expect(KARAOKE_PRESETS.map((p) => p.name)).toEqual([
      'Apple Music Fluid',
      'DRFL Ember Fire Glow',
      '999 Liquid Chrome',
      'GB&GR Comic Ink',
      'WOD Toxic Neon',
      'Outsiders Abyssal Mist',
      'Fighting Demons Noir',
      'Neon Pulse',
      'Minimalist Studio',
      'Cinematic Blur',
      'Adaptive Aura',
      'Typewriter Fill',
      'VHS Retro Glow',
      'Gold Record Luxury',
      'Ghost Fade Minimal',
      'Spotify Clean Bold',
    ]);
  });

  it('defines 16 unique UI themes with expected layout overrides', () => {
    expect(THEME_PRESETS).toHaveLength(16);
    expect(new Set(THEME_PRESETS.map((t) => t.id)).size).toBe(16);
    const cyber = THEME_PRESETS.find((t) => t.id === 'cyber-glass-minimal');
    expect(cyber?.tokens.radiusPx).toBe(4);
    const editorial = THEME_PRESETS.find((t) => t.id === 'editorial-gallery');
    expect(editorial?.tokens.fontFamily).toContain('Playfair Display');
    const capsule = THEME_PRESETS.find((t) => t.id === 'floating-capsule-pro');
    expect(capsule?.layoutDefaults?.playerDockStyle).toBe('floating');
  });
});

describe('Smart Local Version Grouping', () => {
  it('normalizes base titles, extracts version labels, and groups related local mixes', () => {
    expect(getNormalizedBaseTitle({ title: '734', fileName: '734.flac' })).toBe('734');
    expect(getNormalizedBaseTitle({ title: '734 (v2)', fileName: '734 (v2).mp3' })).toBe('734');
    expect(getNormalizedBaseTitle({ title: '734 [Session Edit]', fileName: '734 [Session Edit].wav' })).toBe('734');

    const t1 = makeTrack({ id: 'v1', title: '734', fileName: '734.flac', lossless: true, codec: 'FLAC' });
    const t2 = makeTrack({ id: 'v2', title: '734 (v2)', fileName: '734 (v2).mp3', bitrate: 320, codec: 'MP3' });
    const t3 = makeTrack({ id: 'v3', title: '734 [Session Edit]', fileName: '734 [Session Edit].wav', lossless: true, codec: 'WAV' });
    const other = makeTrack({ id: 'other', title: 'Lucid Dreams', fileName: 'Lucid Dreams.flac' });

    const group = findTrackVersions(t1, [t1, t2, t3, other]);
    expect(group.map((t) => t.id)).toEqual(['v1', 'v3', 'v2']);
    expect(getVersionDisplayLabel(t2).toLowerCase()).toContain('v2');
    expect(getVersionDisplayLabel(t3).toLowerCase()).toContain('session');
  });
});

describe('classifyTrackQuality', () => {
  it('classifies lossless, 320k, standard, and low bitrate tracks accurately', () => {
    expect(classifyTrackQuality({ codec: 'FLAC', lossless: true, bitrate: 980 }).tier).toBe('lossless');
    expect(classifyTrackQuality({ codec: 'WAV', lossless: false, bitrate: 1411 }).tier).toBe('lossless');
    expect(classifyTrackQuality({ codec: 'MP3', lossless: false, bitrate: 320 }).tier).toBe('high-320');
    expect(classifyTrackQuality({ codec: 'MP3', lossless: false, bitrate: 256 }).tier).toBe('standard');
    expect(classifyTrackQuality({ codec: 'MP3', lossless: false, bitrate: 128 }).tier).toBe('low');
  });
});

describe('KaraokeClock (interpolated RAF clock)', () => {
  it('interpolates smoothly between raw ticks, applies gentle drift vs hard snap, scales rate, stays monotonic, and applies sync offset', () => {
    const clock = new KaraokeClock();
    clock.anchor(10.0, 1000, 1.0);

    // 100ms elapsed with unchanged raw audio time -> smooth extrapolated forward
    const f1 = clock.computeSmoothTime(10.0, true, 1.0, 1100);
    expect(f1.smoothTimeSec).toBeCloseTo(10.1, 2);
    expect(f1.rateScale).toBeCloseTo(1.0, 3);

    // Slight backward raw report shouldn't cause backward flicker (monotonic guard)
    const f2 = clock.computeSmoothTime(10.05, true, 1.0, 1116);
    expect(f2.smoothTimeSec).toBeGreaterThanOrEqual(f1.smoothTimeSec);

    // Medium drift (>0.08s, <=0.45s) corrects gently instead of snapping harshly
    const fDrift = clock.computeSmoothTime(10.32, true, 1.0, 1132);
    expect(fDrift.smoothTimeSec).toBeGreaterThan(f2.smoothTimeSec);
    expect(fDrift.smoothTimeSec).toBeLessThan(10.32);

    // Hard seek (>0.45s) snaps cleanly
    const fSeek = clock.computeSmoothTime(42.0, true, 1.0, 1150);
    expect(fSeek.smoothTimeSec).toBeCloseTo(42.0, 2);

    // Slowed + Reverb (0.80x) scales rateScale to 1.25 and slows extrapolation
    const fSlow1 = clock.computeSmoothTime(42.0, true, 0.8, 1250);
    expect(fSlow1.rateScale).toBeCloseTo(1.25, 2);
    const fSlow2 = clock.computeSmoothTime(42.0, true, 0.8, 1350);
    expect(fSlow2.smoothTimeSec - fSlow1.smoothTimeSec).toBeCloseTo(0.08, 2);

    // Per-song persistent sync offset
    clock.setTrackSyncOffsetMs(150);
    const fOffset = clock.computeSmoothTime(42.0, false, 1.0, 1400);
    expect(fOffset.smoothTimeSec).toBeCloseTo(42.15, 2);
  });
});

describe('karaokeTiming (Ultra-Precision Karaoke Engine)', () => {
  it('counts English syllables and assigns punctuation & adlib micro-pauses', () => {
    expect(countSyllables('shadows')).toBe(2);
    expect(countSyllables('I')).toBe(1);
    expect(countSyllables('lucid')).toBe(2);
    expect(countSyllables('paradise')).toBeGreaterThanOrEqual(2);

    const comma = getWordTimingWeight('room,');
    expect(comma.punctPauseSec).toBeCloseTo(0.18, 2);
    const dash = getWordTimingWeight('wait—');
    expect(dash.punctPauseSec).toBeCloseTo(0.25, 2);
    const adlib = getWordTimingWeight('(yeah)');
    expect(adlib.isAdlib).toBe(true);
    expect(adlib.punctPauseSec).toBeCloseTo(0.12, 2);
  });

  it('skips 3-dot indicator on short 2s pause and triggers sequential Dot 1->2->3 + 200ms fade-out on 6s break for fast 160 BPM track', () => {
    const lines = [
      { index: 0, text: 'I still see your shadows in my room', startMs: 5000, endMs: 9000 },
      // Short 2s pause after ~1.8s vocal -> silent gap < 4.5s (should NOT trigger break)
      { index: 1, text: 'Cant take back the love that I gave you', startMs: 9000, endMs: 17000 },
      // Long ~6s instrumental break after line 1 vocal ends (~11s -> 17s)
      { index: 2, text: 'To the point where I love and I hate you', startMs: 17500, endMs: 21000 },
    ];
    const timeline = prepareKaraokeTimeline(lines, { bpm: 160, vocalPacingMultiplier: 1.0 });

    // Intro >= 4.0s triggers intro break
    const intro = timeline.breaks.find((b) => b.id === 'intro');
    expect(intro).toBeDefined();
    expect(intro?.endMs).toBe(5000);

    // Line 0 -> Line 1 gap is too short for a mid-song 3-dot indicator
    expect(timeline.breaks.find((b) => b.afterLineIndex === 0)).toBeUndefined();

    // Line 1 -> Line 2 has a >=4.5s instrumental gap and triggers sequential countdown
    const midBreak = timeline.breaks.find((b) => b.afterLineIndex === 1);
    expect(midBreak).toBeDefined();
    const start = midBreak!.startMs;
    const activeSpan = midBreak!.fadeOutMs - start;

    const e1 = evaluateKaraokeFrame(timeline, start + activeSpan * 0.25);
    expect(e1.dot1).toBeGreaterThan(0.5);
    expect(e1.dot2).toBe(0);
    expect(e1.dot3).toBe(0);

    const e2 = evaluateKaraokeFrame(timeline, start + activeSpan * 0.55);
    expect(e2.dot1).toBe(1);
    expect(e2.dot2).toBeGreaterThan(0.5);
    expect(e2.dot3).toBe(0);

    const e3 = evaluateKaraokeFrame(timeline, start + activeSpan * 0.9);
    expect(e3.dot1).toBe(1);
    expect(e3.dot2).toBe(1);
    expect(e3.dot3).toBeGreaterThan(0.5);

    // Final 200ms collapses breakOpacity smoothly toward 0
    const eFade = evaluateKaraokeFrame(timeline, midBreak!.endMs - 50);
    expect(eFade.breakOpacity).toBeLessThan(0.35);

    // Lookahead pre-warm activates during final 250ms before next vocal enters
    const ePre = evaluateKaraokeFrame(timeline, 17500 - 100);
    expect(ePre.prewarmLineIndex).toBe(2);
    expect(ePre.nextLinePrewarm).toBeGreaterThan(0.5);
  });

  it('scales vocal duration with vocalPacingMultiplier and preserves native word timestamps verbatim', () => {
    const lineOnly = [{ index: 0, text: 'All girls are the same they rotting my brain', startMs: 0, endMs: 8000 }];
    const tight = prepareKaraokeTimeline(lineOnly, { bpm: 130, vocalPacingMultiplier: 0.75 });
    const relaxed = prepareKaraokeTimeline(lineOnly, { bpm: 130, vocalPacingMultiplier: 1.35 });
    expect(relaxed.lines[0]!.vocalEndMs).toBeGreaterThan(tight.lines[0]!.vocalEndMs);

    const nativeLine = [
      {
        index: 0,
        text: 'Hello world',
        startMs: 1000,
        endMs: 4000,
        words: [
          { text: 'Hello', startMs: 1000, endMs: 1450 },
          { text: 'world', startMs: 1500, endMs: 2200 },
        ],
      },
    ];
    const nativeTimeline = prepareKaraokeTimeline(nativeLine, { bpm: 150 });
    expect(nativeTimeline.lines[0]!.nativeWordSynced).toBe(true);
    expect(nativeTimeline.lines[0]!.words[0]!.startMs).toBe(1000);
    expect(nativeTimeline.lines[0]!.words[1]!.endMs).toBe(2200);
  });

  it('never rushes melodic chorus lines or spawns mid-chorus 3-dot breaks on fast double-time BPM tracks', () => {
    const chorusLines = [
      { index: 0, text: 'All girls are the same', startMs: 10000, endMs: 15800, section: 'Chorus' },
      { index: 1, text: 'They rotting my brain, love', startMs: 15800, endMs: 22200, section: 'Chorus' },
      { index: 2, text: 'Think I need a change', startMs: 22200, endMs: 28000, section: 'Chorus' },
      { index: 3, text: 'Before I go insane, love', startMs: 28000, endMs: 36500, section: 'Chorus' },
      { index: 4, text: 'Ten minutes she told me it would take ten minutes', startMs: 36500, endMs: 41000, section: 'Chorus' },
    ];
    const timeline = prepareKaraokeTimeline(chorusLines, { bpm: 168, vocalPacingMultiplier: 1.0 });

    // Every chorus line should span naturally across the bar (never racing through in ~1s)
    const line0Dur = timeline.lines[0]!.vocalEndMs - timeline.lines[0]!.startMs;
    expect(line0Dur).toBeGreaterThanOrEqual(4000);

    // Zero mid-chorus 3-dot breaks (only intro before 10s is allowed)
    const midBreaks = timeline.breaks.filter((b) => b.afterLineIndex >= 0);
    expect(midBreaks).toHaveLength(0);
  });

  it('auto-heals pathologically compressed native word-synced lines and blocks false 3-dot breaks', () => {
    const corruptedNative = [
      {
        index: 0,
        text: 'I still see your shadows in my room',
        startMs: 20000,
        endMs: 26000,
        section: 'Chorus',
        // Corrupted forced-alignment: all 8 words crammed into 600ms inside a 6000ms chorus bar!
        words: [
          { text: 'I', startMs: 20000, endMs: 20070 },
          { text: 'still', startMs: 20070, endMs: 20150 },
          { text: 'see', startMs: 20150, endMs: 20220 },
          { text: 'your', startMs: 20220, endMs: 20300 },
          { text: 'shadows', startMs: 20300, endMs: 20420 },
          { text: 'in', startMs: 20420, endMs: 20480 },
          { text: 'my', startMs: 20480, endMs: 20540 },
          { text: 'room', startMs: 20540, endMs: 20600 },
        ],
      },
      {
        index: 1,
        text: 'Cant take back the love that I gave you',
        startMs: 26000,
        endMs: 31500,
        section: 'Chorus',
      },
    ];
    const timeline = prepareKaraokeTimeline(corruptedNative, { bpm: 160 });
    expect(timeline.lines[0]!.nativeWordSynced).toBe(false);
    expect(timeline.lines[0]!.vocalEndMs - timeline.lines[0]!.startMs).toBeGreaterThanOrEqual(4200);
    expect(timeline.breaks.filter((b) => b.afterLineIndex >= 0)).toHaveLength(0);
  });

  it('does not fabricate a 3-dot break when hideAdlibs strips trailing parenthetical adlibs', () => {
    const lines = [
      {
        index: 0,
        text: 'Shadows in my room (oh, yeah, yeah)',
        startMs: 10000,
        endMs: 17000,
        words: [
          { text: 'Shadows', startMs: 10000, endMs: 10600 },
          { text: 'in', startMs: 10600, endMs: 10850 },
          { text: 'my', startMs: 10850, endMs: 11100 },
          { text: 'room', startMs: 11100, endMs: 11600 },
          { text: '(oh,', startMs: 12000, endMs: 13200 },
          { text: 'yeah,', startMs: 13200, endMs: 14500 },
          { text: 'yeah)', startMs: 14500, endMs: 16200 },
        ],
      },
      {
        index: 1,
        text: 'Next bar right after',
        startMs: 17000,
        endMs: 20500,
      },
    ];
    const timeline = prepareKaraokeTimeline(lines, { bpm: 140, hideAdlibs: true });
    expect(timeline.breaks.filter((b) => b.afterLineIndex === 0)).toHaveLength(0);
  });

  it('distributes shared multi-word phrase tags smoothly instead of jumping to the last word', () => {
    const raw = '[00:10.00]<00:10.00>I still see your <00:12.00>shadows <00:13.00>in my room';
    const parsed = parseLrc(raw, 'sidecar');
    const words = parsed.lines[0]!.words!;
    expect(words.map((w) => w.text)).toEqual(['I', 'still', 'see', 'your', 'shadows', 'in', 'my', 'room']);
    // First 4 words share <00:10.00>..12.00 and must have strictly increasing startMs
    expect(words[1]!.startMs).toBeGreaterThan(words[0]!.startMs);
    expect(words[2]!.startMs).toBeGreaterThan(words[1]!.startMs);
    expect(words[3]!.startMs).toBeGreaterThan(words[2]!.startMs);
    expect(words[3]!.endMs).toBe(12000);
  });

  it('caps KaraokeClock runaway extrapolation during buffering stalls', () => {
    const clock = new KaraokeClock();
    clock.anchor(10.0, 1000, 1.0);
    // Simulate 500ms audio stall where rawAudioTime stays stuck at 10.0s
    const stalled = clock.computeSmoothTime(10.0, true, 1.0, 1500);
    expect(stalled.smoothTimeSec).toBeLessThanOrEqual(10.3);
  });
});

describe('CriticallyDampedSpring', () => {
  it('converges smoothly without overshoot and slows down at 0.8x playbackRate', () => {
    const normal = new CriticallyDampedSpring();
    const slowed = new CriticallyDampedSpring();
    normal.snap(0);
    slowed.snap(0);

    let maxPos = 0;
    for (let i = 0; i < 6; i++) {
      normal.step(300, 0.016, 0.14, 1.0);
      slowed.step(300, 0.016, 0.14, 0.8);
    }
    expect(slowed.getPosition()).toBeLessThan(normal.getPosition());

    for (let i = 0; i < 120; i++) {
      const p = normal.step(300, 0.016, 0.14, 1.0);
      if (p > maxPos) maxPos = p;
    }
    expect(maxPos).toBeLessThanOrEqual(300.5);
    expect(normal.getPosition()).toBeCloseTo(300, 0);
  });
});

describe('SilenceTrimStateMachine', () => {
  it('ignores short dips, skips leading dead silence >1.5s, and trims trailing dead silence >1.5s', () => {
    const sm = new SilenceTrimStateMachine();
    // 1.2s of silence is below threshold
    expect(sm.evaluate(-65, 0.5, 180, 1200)).toBe('none');
    // Crossing >1.5s triggers skip-leading
    expect(sm.evaluate(-65, 1.0, 180, 500)).toBe('skip-leading');

    // Loud audio marks heardAudio = true and resets timers
    expect(sm.evaluate(-18, 5, 180, 500)).toBe('none');
    // Mid-song silence does not trigger trailing trim
    expect(sm.evaluate(-70, 60, 180, 2000)).toBe('none');

    // Loud audio again, then near end with >1.5s of <-55 dB triggers trim-trailing
    expect(sm.evaluate(-20, 165, 180, 500)).toBe('none');
    expect(sm.evaluate(-62, 168, 180, 1000)).toBe('none');
    expect(sm.evaluate(-62, 169, 180, 700)).toBe('trim-trailing');
  });
});

describe('pickSmartShuffleIndex', () => {
  it('avoids repeating recent 50 track IDs and same normalized base title, and favors unplayed rare gems', () => {
    const tracks = [
      makeTrack({ id: 'a1', title: '734', fileName: '734.flac', playCount: 0 }),
      makeTrack({ id: 'a2', title: '734 (v2)', fileName: '734 (v2).mp3', playCount: 0 }),
      makeTrack({ id: 'played', title: 'Lucid Dreams', fileName: 'Lucid Dreams.flac', playCount: 25 }),
      makeTrack({ id: 'gem', title: 'K Like a Russian', fileName: 'K Like a Russian.flac', playCount: 0 }),
    ];
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const queueIds = tracks.map((t) => t.id);

    // Even with a2 not in recentTrackIds, its base title '734' matches current track 'a1'
    const pick = pickSmartShuffleIndex({
      queueIds,
      currentIndex: 0,
      recentTrackIds: ['a1'],
      recentBaseTitles: ['734'],
      tracksById: byId,
      favorRareGems: false,
      rng: () => 0.0,
    });
    expect(pick).not.toBe(0);
    expect(pick).not.toBe(1);

    // Rare gems weighting favors unplayed 'gem' (weight 1.0) strongly over heavily played 'played' (weight ~0.024)
    const rarePick = pickSmartShuffleIndex({
      queueIds,
      currentIndex: 0,
      recentTrackIds: ['a1'],
      recentBaseTitles: ['734'],
      tracksById: byId,
      favorRareGems: true,
      rng: () => 0.5,
    });
    expect(queueIds[rarePick]).toBe('gem');
  });
});

describe('scanVaultHealth', () => {
  it('detects exact/near duplicates, untagged/missing-art tracks, and orphaned or empty .LRC entries', () => {
    const tracks = [
      makeTrack({ id: 'd1', title: 'Rental', fileName: 'Rental.flac', fileSize: 1000, duration: 205, juicewrldId: '123', eraCode: 'OUT', customCoverUrl: 'https://example.com/c.jpg' }),
      makeTrack({ id: 'd2', title: 'Rental', fileName: 'Rental Copy.flac', fileSize: 1000, duration: 205.4, juicewrldId: null, eraCode: null }),
      makeTrack({ id: 'u1', title: 'Untagged Leak', fileName: 'Untagged Leak.mp3', fileSize: 5000, duration: 150 }),
    ];
    const report = scanVaultHealth(tracks, [
      { key: 'd1', fileName: 'd1.lrc', sizeBytes: 1200, empty: false },
      { key: 'ghost_deleted_track', fileName: 'ghost_deleted_track.lrc', sizeBytes: 900, empty: false },
      { key: 'u1', fileName: 'u1.lrc', sizeBytes: 0, empty: true },
    ]);

    expect(report.duplicateGroups).toHaveLength(1);
    expect(report.duplicateGroups[0]!.kind).toBe('exact-size');
    expect(report.untaggedTracks.map((u) => u.track.id)).toContain('d2');
    expect(report.untaggedTracks.map((u) => u.track.id)).toContain('u1');
    expect(report.orphanedLyrics.map((l) => l.key)).toContain('ghost_deleted_track');
    expect(report.orphanedLyrics.map((l) => l.key)).toContain('u1');
  });
});

describe('UI Overhaul: Layout Presets, Grid Scaling, Punctuation Merge & playOrToggleTrack', () => {
  it('replaces workspace presets with 6 clean practical styles (none placing lyrics panel on the left)', () => {
    expect(LAYOUT_PRESETS).toHaveLength(6);
    expect(LAYOUT_PRESETS.map((p) => p.id)).toEqual([
      'liquid-glass',
      'clean-dark',
      'midnight-oled',
      'compact-studio',
      'spacious-glass',
      'classic-minimal',
    ]);
    const validThemeIds = new Set(THEME_PRESETS.map((t) => t.id));
    for (const preset of LAYOUT_PRESETS) {
      expect(preset.config.lyricsPanelPosition).not.toBe('left');
      expect(validThemeIds.has(preset.themePresetId)).toBe(true);
      expect(preset.swatch).toHaveLength(3);
    }
  });

  it('computes non-overlapping responsive grid metrics across narrow, standard, and wide viewports and scales', () => {
    for (const width of [380, 860, 1440]) {
      for (const uiScalePct of [85, 100, 115]) {
        const metrics = computeResponsiveGridMetrics(width, {
          paddingPx: 32,
          gapPx: 16,
          cardPaddingPx: 24,
          metaHeightPx: 82,
          rowGapPx: 16,
          minCardWidth: 176,
          maxCols: 6,
          uiScalePct,
        });
        expect(metrics.cols).toBeGreaterThanOrEqual(1);
        expect(metrics.cols).toBeLessThanOrEqual(6);
        expect(metrics.cardWidth).toBeGreaterThan(0);
        expect(metrics.rowHeight).toBeGreaterThan(metrics.cardWidth);
      }
    }
  });

  it('merges standalone punctuation tokens onto the preceding word token with zero floating punctuation', () => {
    const timeline = prepareKaraokeTimeline([
      {
        index: 0,
        startMs: 0,
        endMs: 4000,
        text: 'All this fame , yeah !',
        words: [
          { text: 'All', startMs: 0, endMs: 500 },
          { text: 'this', startMs: 500, endMs: 1000 },
          { text: 'fame', startMs: 1000, endMs: 1600 },
          { text: ',', startMs: 1600, endMs: 1750 },
          { text: 'yeah', startMs: 1800, endMs: 2500 },
          { text: '!', startMs: 2500, endMs: 2700 },
        ],
      },
    ]);
    expect(timeline.lines[0]?.words.map((w) => w.text)).toEqual(['All', 'this', 'fame,', 'yeah!']);
    expect(timeline.lines[0]?.text).toBe('All this fame, yeah!');
  });

  it('playOrToggleTrack toggles pause/resume for the active track without reloading, and plays a new track otherwise', async () => {
    class FakeAudio {
      crossOrigin = '';
      preload = '';
      preservesPitch = true;
      currentTime = 0;
      duration = 180;
      paused = true;
      playbackRate = 1;
      src = '';
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
      pause = vi.fn(() => { this.paused = true; });
      play = vi.fn(async () => { this.paused = false; });
      load = vi.fn();
    }
    vi.stubGlobal('Audio', FakeAudio);
    try {
      const { usePlayerStore } = await import('../stores/usePlayerStore');
      const toggleSpy = vi.spyOn(usePlayerStore.getState(), 'togglePlayPause').mockResolvedValue();
      const playSpy = vi.spyOn(usePlayerStore.getState(), 'playTrack').mockResolvedValue();

      const active = makeTrack({ id: 'track-active', title: 'Wishing Well' });
      const other = makeTrack({ id: 'track-other', title: 'Righteous' });

      usePlayerStore.setState({ currentTrackId: active.id, isPlaying: true, currentTime: 42.5 });
      await usePlayerStore.getState().playOrToggleTrack(active, [active, other]);
      expect(toggleSpy).toHaveBeenCalledTimes(1);
      expect(playSpy).not.toHaveBeenCalled();

      await usePlayerStore.getState().playOrToggleTrack(other, [active, other]);
      expect(playSpy).toHaveBeenCalledTimes(1);
      expect(playSpy).toHaveBeenCalledWith(other, [active, other], null, false);

      toggleSpy.mockRestore();
      playSpy.mockRestore();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('computeCenteredScrollTop', () => {
  it('centers target element inside scroll container regardless of offsetParent or offsetTop', () => {
    const container = {
      scrollTop: 120,
      clientHeight: 600,
      scrollHeight: 2400,
      getBoundingClientRect: () => ({ top: 100, height: 600 }),
    } as unknown as HTMLElement;

    // Simulates a button inside a position:relative row where targetEl.offsetTop === 0
    const targetEl = {
      offsetTop: 0,
      getBoundingClientRect: () => ({ top: 900, height: 80 }),
    } as unknown as HTMLElement;

    // targetCenterInContent = (900 - 100) + 120 + 40 = 960
    // focusOffset = 600 * 0.46 = 276 -> desired = 684
    expect(computeCenteredScrollTop(container, targetEl, 0.46)).toBe(684);

    // Clamps cleanly at 0 and maxScroll (2400 - 600 = 1800)
    const topTarget = {
      offsetTop: 0,
      getBoundingClientRect: () => ({ top: 20, height: 40 }),
    } as unknown as HTMLElement;
    expect(computeCenteredScrollTop(container, topTarget, 0.5)).toBe(0);

    const bottomTarget = {
      offsetTop: 0,
      getBoundingClientRect: () => ({ top: 2500, height: 60 }),
    } as unknown as HTMLElement;
    expect(computeCenteredScrollTop(container, bottomTarget, 0.5)).toBe(1800);
  });
});

describe('999 Vaultle Daily Guessing Games Engine', () => {
  const samplePool: GameSongRecord[] = [
    {
      id: 'lucid-dreams-gbgr',
      catalogId: 'lucid-dreams-gbgr',
      localTrackId: 'loc-1',
      localFilePath: '/music/Lucid Dreams.mp3',
      title: 'Lucid Dreams',
      altTitles: ['Forget Me'],
      status: 'released',
      eraCode: 'GBGR',
      eraName: 'Goodbye & Good Riddance',
      recordedYear: 2017,
      recordedDateText: 'May 2017',
      previewedDateText: null,
      releasedDateText: 'May 4, 2018',
      producers: ['Nick Mira'],
      coverUrl: null,
      durationSec: 239,
      hasAudio: true,
      hasLyrics: true,
      notes: [],
      snippetCount: 1,
      url: 'https://juicewrld.io/song/lucid-dreams-gbgr',
    },
    {
      id: 'rental-drfl',
      catalogId: 'rental-drfl',
      localTrackId: null,
      localFilePath: null,
      title: 'Rental',
      altTitles: ['Cha-Ching'],
      status: 'leaked',
      eraCode: 'DRFL',
      eraName: 'Death Race for Love',
      recordedYear: 2019,
      recordedDateText: 'February 2019',
      previewedDateText: null,
      releasedDateText: null,
      producers: ['Seezyn'],
      coverUrl: null,
      durationSec: 250,
      hasAudio: true,
      hasLyrics: true,
      notes: [],
      snippetCount: 2,
      url: 'https://juicewrld.io/song/rental-drfl',
    },
    {
      id: 'call-me-whenever-gbgr',
      catalogId: 'call-me-whenever-gbgr',
      localTrackId: null,
      localFilePath: null,
      title: 'Call Me Whenever',
      altTitles: ['Call Me', 'Whenever You Want'],
      status: 'unsurfaced',
      eraCode: 'GBGR',
      eraName: 'Goodbye & Good Riddance',
      recordedYear: 2018,
      recordedDateText: 'April 2018',
      previewedDateText: 'May 2018',
      releasedDateText: null,
      producers: ['Nick Mira'],
      coverUrl: null,
      durationSec: 0,
      hasAudio: false,
      hasLyrics: false,
      notes: ['Previewed on IG Live while teasing Call Me Whenever in the car.'],
      snippetCount: 4,
      url: 'https://juicewrld.io/song/call-me-whenever-gbgr',
    },
  ];

  it('produces deterministic daily shuffles per YYYY-MM-DD and mode', () => {
    const a1 = seededShuffle(samplePool, 'vaultle:2026-12-24:audio').map((s) => s.id);
    const a2 = seededShuffle(samplePool, 'vaultle:2026-12-24:audio').map((s) => s.id);
    expect(a1).toEqual(a2);
    expect(getPreviousDateKey('2026-03-01')).toBe('2026-02-28');
  });

  it('strictly filters Mode 4 to unsurfaced grails only and Mode 1/3 pools accurately', () => {
    const grails = filterStrictUnsurfacedPool(samplePool);
    expect(grails.map((s) => s.id)).toEqual(['call-me-whenever-gbgr']);

    expect(filterAudioGuessPool(samplePool, 'released').map((s) => s.id)).toEqual(['lucid-dreams-gbgr']);
    expect(filterAudioGuessPool(samplePool, 'unreleased').map((s) => s.id)).toEqual(['rental-drfl']);
    expect(filterAudioGuessPool(samplePool, 'all').map((s) => s.id)).toEqual(['lucid-dreams-gbgr', 'rental-drfl']);

    expect(VAULTLE_ERA_OPTIONS).toHaveLength(11);
    expect(filterEraYearPool(samplePool).map((s) => s.id)).toEqual(['lucid-dreams-gbgr', 'rental-drfl']);
  });

  it('matches official titles and AKA aliases in autocomplete search and win verification', () => {
    const grail = samplePool[2]!;
    const hits = searchGameSongs('Whenever You Want', samplePool);
    expect(hits[0]?.song.id).toBe('call-me-whenever-gbgr');
    expect(hits[0]?.matchedAlias).toBe('Whenever You Want');

    expect(isCorrectSongGuess('Call Me Whenever', grail)).toBe(true);
    expect(isCorrectSongGuess('Whenever You Want', grail)).toBe(true);
    expect(isCorrectSongGuess('Call Me', grail)).toBe(true);
    expect(isCorrectSongGuess('Rental', grail)).toBe(false);
  });

  it('cleans lyric excerpts by stripping headers, adlibs, and song title spoilers', () => {
    const rawLines = [
      { index: 0, text: '[Chorus]', startMs: 0, endMs: 1000 },
      { index: 1, text: '(Yeah, uh, 999)', startMs: 1000, endMs: 2000 },
      { index: 2, text: 'I still have these lucid dreams where I cant move a thing', startMs: 2000, endMs: 4000 },
      { index: 3, text: 'Thinking of you in my bed, you were my everything', startMs: 4000, endMs: 6000 },
      { index: 4, text: 'Thoughts of a wedding ring, now I am just better off dead', startMs: 6000, endMs: 8000 },
      { index: 5, text: 'I will do it over again, I did not want it to end', startMs: 8000, endMs: 10000 },
      { index: 6, text: 'I watch it blow in the wind, I should have listened to my friends', startMs: 10000, endMs: 12000 },
    ];
    const clean = extractCleanLyricExcerpt(rawLines, 'Lucid Dreams', ['Forget Me'], '2026-12-24');
    expect(clean.length).toBeGreaterThanOrEqual(4);
    expect(clean.some((l) => /\[Chorus\]/i.test(l))).toBe(false);
    expect(clean.some((l) => /lucid dreams/i.test(l))).toBe(false);
    expect(clean.some((l) => /999/.test(l))).toBe(false);
  });

  it('computes Mode 1 directional hints, Mode 3 Era & Year scoring, and Mode 4 redaction/structure hints', () => {
    const fb = evaluateAudioGuess(samplePool[1]!, samplePool[0]!);
    expect(fb.correct).toBe(false);
    expect(fb.eraMatch).toBe('different');
    expect(fb.yearDirection).toBe('earlier'); // target 2017 < guessed 2019

    expect(scoreEraYearGuess('GBGR', 2017, 'GBGR', 2017)).toMatchObject({ tier: 'perfect', points: 100 });
    expect(scoreEraYearGuess('GBGR', 2019, 'GBGR', 2017)).toMatchObject({ tier: 'era-only', points: 50 });
    expect(scoreEraYearGuess('DRFL', 2017, 'GBGR', 2017)).toMatchObject({ tier: 'year-only', points: 50 });
    expect(scoreEraYearGuess('DRFL', 2019, 'GBGR', 2017)).toMatchObject({ tier: 'miss', points: 0 });

    const redacted = redactSongTitleFromText(
      'Previewed on IG Live while teasing Call Me Whenever in the car.',
      'Call Me Whenever',
      ['Call Me']
    );
    expect(redacted).toContain('[REDACTED]');
    expect(redacted).not.toMatch(/Call Me Whenever/i);

    const hint = buildFirstLetterWordCountHint('Call Me Whenever');
    expect(hint).toContain('3 words');
    expect(hint.startsWith('C _ _ _')).toBe(true);
  });

  it('builds spoiler-free share grids and tracks independent per-mode streaks in useGamesStore', () => {
    const share = buildShareResultText({
      mode: 'audio',
      playStyle: 'daily',
      dateKey: '2026-12-24',
      won: true,
      maxAttempts: 5,
      streak: 3,
      guesses: [
        { guessId: 'skip:0', guessTitle: 'Skipped', skipped: true, correct: false },
        { guessId: 'x', guessTitle: 'Wrong', correct: false, eraMatch: 'same', yearDirection: 'earlier' },
        { guessId: 'lucid-dreams-gbgr', guessTitle: 'Lucid Dreams', correct: true },
      ],
    });
    expect(share).toContain('999 Vaultle #2026-12-24 — Audio Guess 3/5');
    expect(share).toContain('⬛🟨🟩⬜⬜');
    expect(share).not.toContain('Lucid Dreams');

    // Merge unified pool with local tracks
    const merged = buildUnifiedGamePool([], [makeTrack({ id: 'loc-99', title: 'Local Unmatched', eraCode: 'DRFL', year: 2019 })]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.localFilePath).toBe('/music/test.mp3');

    // Independent per-mode streaks in store
    useGamesStore.getState().resetModeStats('unsurfaced');
    const st1 = useGamesStore.getState().recordRoundResult({
      mode: 'unsurfaced',
      playStyle: 'daily',
      dateKey: '2026-12-23',
      won: true,
      attemptsUsed: 2,
      maxAttempts: 5,
    });
    expect(st1.currentStreak).toBe(1);
    const st2 = useGamesStore.getState().recordRoundResult({
      mode: 'unsurfaced',
      playStyle: 'daily',
      dateKey: '2026-12-24',
      won: true,
      attemptsUsed: 3,
      maxAttempts: 5,
    });
    expect(st2.currentStreak).toBe(2);
    expect(st2.bestStreak).toBe(2);
    expect(st2.gamesWon).toBe(2);
  });
});

describe('Discord IPC validation, Extended Tracker Credit Filters, and Wrapped Stats Analytics', () => {
  it('validates Discord Application IDs strictly and accepts standard 17-21 digit IDs', async () => {
    const { validateDiscordClientId } = await import('../../electron/discordRpc');
    expect(validateDiscordClientId('1585741509360099452')).toEqual({
      valid: true,
      cleaned: '1585741509360099452',
      error: null,
    });
    expect(validateDiscordClientId('  1320000000000000999  ').valid).toBe(true);
    expect(validateDiscordClientId('').valid).toBe(false);
    expect(validateDiscordClientId('abc123').valid).toBe(false);
    expect(validateDiscordClientId('12345').valid).toBe(false);
  });

  it('filters Tracker entries by studio location, BPM, musical key, project, and previewed date', async () => {
    const { filterTrackerByMetadataAttribute, filterCatalogByDate } = await import('../api/juicewrldApi');
    const localTracks = [
      makeTrack({
        id: 'loc-1',
        juicewrldId: 'song-1',
        title: 'Soda Pop',
        location: 'Chalice Recording Studios, Los Angeles',
        bpm: 144,
        musicalKey: 'F# Minor',
        projectName: 'Outsiders',
        trackType: 'Album Track',
        quality: 'cdq',
      }),
      makeTrack({
        id: 'loc-2',
        juicewrldId: 'song-2',
        title: 'Lucid Dreams',
        location: 'Home Studio, Chicago',
        bpm: 84,
        musicalKey: 'B Minor',
        projectName: 'Goodbye & Good Riddance',
        trackType: 'Released Single',
        quality: 'cdq',
      }),
    ];
    const catalog = [
      {
        id: 'song-1',
        title: 'Soda Pop',
        url: 'https://juicewrld.io/song/song-1',
        status: 'leaked' as const,
        era: 'OUT',
        project: 'Outsiders',
        family: null,
        versionLabel: null,
        dates: {
          recorded: { date: '2018-12-19', text: 'December 19, 2018' },
          previewed: { date: '2021-08-12', text: 'August 12, 2021' },
          released: null,
          surfaced: { date: '2021-10-27', text: 'October 27, 2021' },
        },
        duration: { seconds: 187, text: '3:07' },
        cover: null,
        hasAudio: true,
        hasLyrics: true,
      },
    ];

    expect(filterTrackerByMetadataAttribute(catalog, localTracks, 'location', 'Chalice Recording Studios')).toHaveLength(1);
    expect(filterTrackerByMetadataAttribute(catalog, localTracks, 'bpm', '144')[0]?.id).toBe('song-1');
    expect(filterTrackerByMetadataAttribute(catalog, localTracks, 'key', 'B Minor')[0]?.id).toBe('song-2');
    expect(filterTrackerByMetadataAttribute(catalog, localTracks, 'project', 'Outsiders')[0]?.id).toBe('song-1');
    expect(filterCatalogByDate(catalog, '2021-08-12', 'previewedDate')).toHaveLength(1);
  });

  it('computes activity summary, 24h/weekday clock, listener persona, and sonic vault analytics', async () => {
    const {
      computeActivitySummary,
      computeListeningClock,
      computeListenerPersona,
      computeSonicAndVaultAnalytics,
    } = await import('../utils/statsHelpers');

    const summary = computeActivitySummary({
      '2026-12-20': { seconds: 1800, plays: 6 },
      '2026-12-21': { seconds: 3600, plays: 12 },
      '2026-12-22': { seconds: 10, plays: 0 },
    });
    expect(summary.activeDays).toBe(2);
    expect(summary.peakDay?.dateKey).toBe('2026-12-21');
    expect(summary.avgSecondsPerActiveDay).toBe(2700);

    const lateNightTs = new Date(2026, 11, 21, 23, 30, 0).getTime();
    const clock = computeListeningClock([
      { id: '1', trackId: 't1', title: 'Soda Pop', artist: 'Juice WRLD', eraCode: 'OUT', playedAt: lateNightTs, durationSec: 187 },
      { id: '2', trackId: 't1', title: 'Soda Pop', artist: 'Juice WRLD', eraCode: 'OUT', playedAt: lateNightTs, durationSec: 187 },
      { id: '3', trackId: 't1', title: 'Soda Pop', artist: 'Juice WRLD', eraCode: 'OUT', playedAt: lateNightTs, durationSec: 187 },
      { id: '4', trackId: 't1', title: 'Soda Pop', artist: 'Juice WRLD', eraCode: 'OUT', playedAt: lateNightTs, durationSec: 187 },
      { id: '5', trackId: 't1', title: 'Soda Pop', artist: 'Juice WRLD', eraCode: 'OUT', playedAt: lateNightTs, durationSec: 187 },
    ]);
    expect(clock.peakHour).toBe(23);
    expect(clock.timeBands.lateNight).toBe(100);

    const persona = computeListenerPersona({
      clock,
      statusPlays: { leaked: 5 },
      totalPlays: 5,
      losslessPct: 20,
      avgBpm: 144,
      exploredPct: 10,
    });
    expect(persona.title).toBe('Late-Night 999 Owl');

    const sonic = computeSonicAndVaultAnalytics(
      [
        makeTrack({
          id: 't1',
          title: 'Soda Pop',
          bpm: 144,
          musicalKey: 'F# Minor',
          location: 'Chalice Studios',
          engineers: [{ name: 'Max Lord' }],
          featuredArtists: ['Roddy Ricch'],
          recordedDate: 'December 19, 2018',
          lossless: true,
          isFavorite: true,
          hasSyncedLyrics: true,
          juicewrldId: 'jw-1',
        }),
      ],
      { t1: 4 },
      { t1: 720 }
    );
    expect(sonic.avgBpm).toBe(144);
    expect(sonic.topKeys[0]?.key).toBe('F# Minor');
    expect(sonic.topLocations[0]?.location).toBe('Chalice Studios');
    expect(sonic.topEngineers[0]?.name).toBe('Max Lord');
    expect(sonic.topFeaturedArtists[0]?.name).toBe('Roddy Ricch');
    expect(sonic.yearTimeline[0]?.year).toBe(2018);
    expect(sonic.vaultHealth.losslessPct).toBe(100);
    expect(sonic.vaultHealth.exploredPct).toBe(100);
  });
});

describe('Spotify-style Previous/Next playback history & High-Speed Auto-Tag/Sync', () => {
  it('walks backward arbitrarily far through actual played tracks (even with Shuffle enabled) and steps forward cleanly', async () => {
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      vaultApi: {
        isElectron: false,
        toAudioUrl: (p: string) => `vault-audio://stream?path=${encodeURIComponent(p)}`,
        storage: {
          read: vi.fn(async () => ({})),
          write: vi.fn(async () => true),
        },
        lyrics: {
          loadForTrack: vi.fn(async () => null),
        },
      },
    });
    class FakeAudio {
      crossOrigin = '';
      preload = '';
      preservesPitch = true;
      currentTime = 0;
      duration = 180;
      paused = true;
      playbackRate = 1;
      src = '';
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
      pause = vi.fn(() => { this.paused = true; });
      play = vi.fn(async () => { this.paused = false; });
      load = vi.fn();
    }
    vi.stubGlobal('Audio', FakeAudio);
    vi.resetModules();
    const { audioEngine } = await import('../audio/AudioEngine');
    const { useLibraryStore } = await import('../stores/useLibraryStore');
    const { usePlayerStore } = await import('../stores/usePlayerStore');

    let fakeTime = 0;
    const loadSpy = vi.spyOn(audioEngine, 'loadAndPlay').mockResolvedValue(undefined);
    const seekSpy = vi.spyOn(audioEngine, 'seek').mockImplementation((s) => {
      fakeTime = s;
    });
    const timeSpy = vi.spyOn(audioEngine, 'getPreciseCurrentTime').mockImplementation(() => fakeTime);
    const rateSpy = vi.spyOn(audioEngine, 'getPlaybackRate').mockReturnValue(1);
    const fadeSpy = vi.spyOn(audioEngine, 'setFadeMultiplier').mockImplementation(() => {});
    const transSpy = vi.spyOn(audioEngine, 'getTransitionLengthSec').mockReturnValue(0);

    try {
      const tracks = [
        makeTrack({ id: 't1', title: 'Lucid Dreams', filePath: '/m/1.flac' }),
        makeTrack({ id: 't2', title: 'Rental', filePath: '/m/2.flac' }),
        makeTrack({ id: 't3', title: 'K Like A Russian', filePath: '/m/3.flac' }),
        makeTrack({ id: 't4', title: 'Soda Pop', filePath: '/m/4.flac' }),
        makeTrack({ id: 't5', title: 'Victorious', filePath: '/m/5.flac' }),
      ];
      useLibraryStore.setState({ tracks });
      usePlayerStore.setState({
        currentTrackId: null,
        queueIds: [],
        queueIndex: -1,
        historyIds: [],
        forwardIds: [],
        recentBaseTitles: [],
        currentTime: 0,
        shuffle: true,
        repeat: 'off',
      });

      const player = usePlayerStore.getState();
      await player.playTrack(tracks[0]!, tracks);
      const playedOrder: string[] = [usePlayerStore.getState().currentTrackId!];

      // Advance 4 times under Shuffle mode — records actual random sequence
      for (let i = 0; i < 4; i++) {
        await usePlayerStore.getState().next(false);
        playedOrder.push(usePlayerStore.getState().currentTrackId!);
      }
      expect(playedOrder).toHaveLength(5);

      // If currentTime > 3s, Previous restarts current track without changing track
      fakeTime = 12;
      usePlayerStore.setState({ currentTime: 12 });
      await usePlayerStore.getState().previous();
      expect(usePlayerStore.getState().currentTrackId).toBe(playedOrder[4]);
      expect(seekSpy).toHaveBeenCalledWith(0);

      // Now at 0s, pressing Previous 4 times walks back through the EXACT played sequence
      fakeTime = 0;
      for (let step = 3; step >= 0; step--) {
        await usePlayerStore.getState().previous();
        expect(usePlayerStore.getState().currentTrackId).toBe(playedOrder[step]);
      }

      // Pressing Next steps cleanly forward through the tracks we just backed out of
      await usePlayerStore.getState().next(false);
      expect(usePlayerStore.getState().currentTrackId).toBe(playedOrder[1]);
      await usePlayerStore.getState().next(false);
      expect(usePlayerStore.getState().currentTrackId).toBe(playedOrder[2]);
    } finally {
      loadSpy.mockRestore();
      seekSpy.mockRestore();
      timeSpy.mockRestore();
      rateSpy.mockRestore();
      fadeSpy.mockRestore();
      transSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('matches tracks locally in O(1) via buildCatalogMatchIndex and runs concurrent batches with cancellation', async () => {
    const { buildCatalogMatchIndex, matchTrackInCatalogIndex } = await import('../api/juicewrldApi');
    const { BatchJobController, runConcurrentBatch } = await import('../api/autoTagger');

    const catalog: TrackerCatalogSong[] = [
      {
        id: 'jw-rental',
        title: 'Rental',
        altTitles: ['Cha-Ching'],
        url: 'https://juicewrld.io/songs/jw-rental',
        era: 'OUT',
        status: 'leaked',
        project: null,
        family: null,
        versionLabel: null,
        dates: { recorded: null, previewed: null, released: null, surfaced: null },
        duration: { seconds: 210, text: '3:30' },
        cover: null,
        hasAudio: true,
        hasLyrics: true,
      },
      {
        id: 'jw-wraith',
        title: 'Wraith',
        altTitles: ['NLMB What I Claim'],
        url: 'https://juicewrld.io/songs/jw-wraith',
        era: 'DRFL',
        status: 'leaked',
        project: null,
        family: null,
        versionLabel: null,
        dates: { recorded: null, previewed: null, released: null, surfaced: null },
        duration: { seconds: 195, text: '3:15' },
        cover: null,
        hasAudio: true,
        hasLyrics: true,
      },
    ];

    const index = buildCatalogMatchIndex(catalog);
    const exactMatch = matchTrackInCatalogIndex(
      makeTrack({ id: 'l1', title: '03 - Juice WRLD - Rental [CDQ].flac', duration: 211 }),
      index
    );
    expect(exactMatch?.hit.id).toBe('jw-rental');
    expect(exactMatch?.confidence).toBeGreaterThanOrEqual(0.95);

    const altMatch = matchTrackInCatalogIndex(
      makeTrack({ id: 'l2', title: 'NLMB What I Claim', duration: 195 }),
      index
    );
    expect(altMatch?.hit.id).toBe('jw-wraith');
    expect(altMatch?.confidence).toBeGreaterThanOrEqual(0.9);

    // Verify concurrent worker pool executes all items with bounded concurrency
    const controller = new BatchJobController();
    let active = 0;
    let maxActive = 0;
    const processed: number[] = [];
    await runConcurrentBatch([1, 2, 3, 4, 5, 6, 7, 8], controller, 4, async (item) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 10));
      processed.push(item);
      active--;
    });
    expect(processed.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(maxActive).toBeGreaterThan(1);
    expect(maxActive).toBeLessThanOrEqual(4);
  });

  it('builds modern Discord Listening (type 2) Rich Presence with live playbar timestamps, cover art, clean metadata, and paused state', async () => {
    const { buildDiscordActivity, normalizeDiscordImageUrl } = await import('../../electron/discordRpc');

    expect(normalizeDiscordImageUrl('/covers/soda-pop.jpg')).toBe('https://juicewrld.io/covers/soda-pop.jpg');
    expect(normalizeDiscordImageUrl('vault-media://art/local.jpg')).toBeNull();

    const nowMs = 1_750_000_000_000;
    const playing = buildDiscordActivity(
      {
        enabled: true,
        clientId: '1585741509360099452',
        trackTitle: 'Soda Pop (v2)',
        artist: 'Juice WRLD',
        album: 'Local Vault',
        eraCode: 'OUT',
        eraName: 'Outsiders',
        isPlaying: true,
        positionSeconds: 93,
        durationSeconds: 187,
        slowedReverb: false,
        speed: 1,
        coverUrl: 'https://juicewrld.io/covers/soda-pop.jpg',
        songUrl: 'https://juicewrld.io/song/soda-pop',
        codec: 'FLAC',
        lossless: true,
        statusLabel: 'Leaked',
        recordedYear: 2018,
      },
      nowMs
    );

    expect(playing).not.toBeNull();
    expect(playing?.type).toBe(2);
    expect(playing?.status_display_type).toBe(2);
    expect(playing?.details).toBe('Soda Pop (v2)');
    expect(playing?.state).toBe('Juice WRLD · Outsiders');
    expect(String(playing?.state)).not.toContain('Local Vault');

    const ts = playing?.timestamps as { start: number; end: number };
    expect(ts.end - ts.start).toBe(187);
    expect(ts.start).toBe(Math.floor(nowMs / 1000) - 93);

    const assets = playing?.assets as { large_image: string; large_text: string };
    expect(assets.large_image).toBe('https://juicewrld.io/covers/soda-pop.jpg');
    expect(assets.large_text).toBe('Full Mix · 2018 · Leaked');
    expect(assets.large_text).not.toContain('Outsiders');
    expect(assets.large_text).not.toContain('FLAC');
    expect(assets.large_text).not.toContain('MPEG');

    // Acapella & Instrumental modes update the third line cleanly without repeating era or codec
    const acapella = buildDiscordActivity(
      {
        enabled: true,
        clientId: '1585741509360099452',
        trackTitle: 'Your Mom (v1.1)',
        artist: 'Juice WRLD',
        album: 'Posthumous',
        eraCode: 'POST',
        eraName: 'Posthumous',
        isPlaying: true,
        positionSeconds: 78,
        durationSeconds: 144,
        slowedReverb: false,
        speed: 1,
        coverUrl: 'https://juicewrld.io/covers/your-mom.jpg',
        codec: 'MPEG 1 Layer 3',
        bitrate: 320,
        statusLabel: 'Leaked',
        recordedYear: 2019,
        mixMode: 'acapella',
      },
      nowMs
    );
    expect(acapella?.state).toBe('Juice WRLD · Posthumous');
    expect((acapella?.assets as { large_text: string }).large_text).toBe('Acapella · 2019 · Leaked');

    const instrumental = buildDiscordActivity(
      {
        enabled: true,
        clientId: '1585741509360099452',
        trackTitle: 'Your Mom (v1.1)',
        artist: 'Juice WRLD',
        album: 'Posthumous',
        eraCode: 'POST',
        eraName: 'Posthumous',
        isPlaying: true,
        positionSeconds: 78,
        durationSeconds: 144,
        slowedReverb: false,
        speed: 1,
        coverUrl: 'https://juicewrld.io/covers/your-mom.jpg',
        statusLabel: 'Leaked',
        recordedYear: 2019,
        mixMode: 'instrumental',
      },
      nowMs
    );
    expect((instrumental?.assets as { large_text: string }).large_text).toBe('Instrumental · 2019 · Leaked');

    const buttons = playing?.buttons as Array<{ label: string; url: string }>;
    expect(buttons?.[0]?.url).toBe('https://juicewrld.io/song/soda-pop');

    // Paused state omits timestamps so playbar stops ticking and shows paused time cleanly
    const paused = buildDiscordActivity(
      {
        enabled: true,
        clientId: '1585741509360099452',
        trackTitle: 'COMING OVER',
        artist: 'JuiceTheKidd',
        album: 'Local Vault',
        eraCode: 'JUTE',
        eraName: 'JUICED UP THE EP',
        isPlaying: false,
        positionSeconds: 82,
        durationSeconds: 262,
        slowedReverb: false,
        speed: 1,
        coverUrl: '/covers/jute.jpg',
      },
      nowMs
    );
    expect(paused?.type).toBe(2);
    expect(paused?.timestamps).toBeUndefined();
    expect(paused?.state).toBe('JuiceTheKidd · JUICED UP THE EP · Paused · 1:22 / 4:22');
  });
});

describe('Creative Studio & Cinema Upgrade', () => {
  it('encodes stereo PCM Float32 channels into a valid 16-bit RIFF/WAVE binary with clipping protection', () => {
    const left = new Float32Array([0, 0.5, 1.5, -1.5]);
    const right = new Float32Array([0, -0.5, 1.0, -1.0]);
    const wav = encodePcmChannelsToWav([left, right], 44100);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

    // RIFF header & WAVE format
    expect(String.fromCharCode(wav[0]!, wav[1]!, wav[2]!, wav[3]!)).toBe('RIFF');
    expect(String.fromCharCode(wav[8]!, wav[9]!, wav[10]!, wav[11]!)).toBe('WAVE');
    expect(String.fromCharCode(wav[36]!, wav[37]!, wav[38]!, wav[39]!)).toBe('data');
    expect(view.getUint16(22, true)).toBe(2); // stereo channels
    expect(view.getUint32(24, true)).toBe(44100); // sample rate
    expect(view.getUint16(34, true)).toBe(16); // 16-bit PCM
    expect(wav.byteLength).toBe(44 + 4 * 2 * 2);

    // Clipped samples stay within signed 16-bit bounds
    const clippedPos = view.getInt16(44 + 2 * 4, true);
    const clippedNeg = view.getInt16(44 + 3 * 4, true);
    expect(clippedPos).toBe(32767);
    expect(clippedNeg).toBe(-32768);
  });

  it('parses musical keys to Camelot Wheel codes and orders tracks harmonically by key & BPM', () => {
    const fSharpMin = parseMusicalKeyToCamelot('F# Minor');
    const gbMin = parseMusicalKeyToCamelot('Gb min');
    const aMaj = parseMusicalKeyToCamelot('A Major');
    const cMaj = parseMusicalKeyToCamelot('8B');
    expect(fSharpMin?.code).toBe('11A');
    expect(gbMin?.code).toBe('11A');
    expect(aMaj?.code).toBe('11B');
    expect(cMaj?.code).toBe('8B');
    expect(computeCamelotDistance(fSharpMin!, aMaj!)).toBe(1);
    expect(computeCamelotDistance(fSharpMin!, cMaj!)).toBeGreaterThan(1);

    const t1 = makeTrack({ id: 'h1', title: 'Track 1', musicalKey: 'F# Minor', bpm: 140 });
    const t2 = makeTrack({ id: 'h2', title: 'Track 2', musicalKey: 'C Major', bpm: 95 });
    const t3 = makeTrack({ id: 'h3', title: 'Track 3', musicalKey: 'A Major', bpm: 142 });
    const t4 = makeTrack({ id: 'h4', title: 'Track 4', musicalKey: 'E Major', bpm: 144 });

    const sorted = sortTracksHarmonically([t1, t2, t3, t4], 'h1');
    expect(sorted.tracks[0]!.id).toBe('h1');
    // From 11A (140 BPM), 11B (142 BPM) -> 12B (144 BPM) should precede distant 8B (95 BPM)
    expect(sorted.tracks[1]!.id).toBe('h3');
    expect(sorted.tracks[2]!.id).toBe('h4');
    expect(sorted.smoothTransitions).toBeGreaterThanOrEqual(2);
  });

  it('evaluates live Smart Playlist rules across era, status, producer, BPM, lossless, and favorites', () => {
    const library = [
      makeTrack({
        id: 's1',
        title: 'Rental',
        eraCode: 'OUT',
        status: 'leaked',
        bpm: 152,
        lossless: true,
        isFavorite: true,
        producers: [{ name: 'Seezyn' }],
        year: 2019,
        playCount: 15,
      }),
      makeTrack({
        id: 's2',
        title: 'Lucid Dreams',
        eraCode: 'GBGR',
        status: 'released',
        bpm: 84,
        lossless: true,
        isFavorite: false,
        producers: [{ name: 'Nick Mira' }],
        year: 2018,
        playCount: 40,
      }),
      makeTrack({
        id: 's3',
        title: 'K Like a Russian',
        eraCode: 'OUT',
        status: 'leaked',
        bpm: 148,
        lossless: false,
        isFavorite: true,
        producers: [{ name: 'Nick Mira' }],
        year: 2019,
        playCount: 8,
      }),
    ];

    const leakedHighBpm = evaluateSmartPlaylist(library, {
      statuses: ['leaked'],
      bpmMin: 145,
      sortBy: 'playCount',
      sortDir: 'desc',
    });
    expect(leakedHighBpm.map((t) => t.id)).toEqual(['s1', 's3']);

    const losslessFavorites = evaluateSmartPlaylist(library, {
      losslessOnly: true,
      favoritesOnly: true,
      producers: ['seezyn'],
    });
    expect(losslessFavorites.map((t) => t.id)).toEqual(['s1']);
  });

  it('matches Same-Night Studio sessions and computes real Vault Completion & Collector Badges', () => {
    expect(normalizeExactDate(null, 'December 19, 2018')).toBe('2018-12-19');
    expect(normalizeExactDate('2018-12-19T00:00:00Z', null)).toBe('2018-12-19');
    expect(normalizeExactDate(null, 'February 2018')).toBeNull();

    const localA = makeTrack({
      id: 'loc-a',
      juicewrldId: 'jw-1',
      title: 'Soda Pop',
      eraCode: 'OUT',
      status: 'leaked',
      recordedDate: 'December 19, 2018',
      location: 'Paramount Recording Studios',
      lossless: true,
      producers: [{ name: 'Marshmello' }],
    });
    const localB = makeTrack({
      id: 'loc-b',
      juicewrldId: 'jw-2',
      title: 'Same Night Track',
      eraCode: 'OUT',
      status: 'leaked',
      recordedDate: '2018-12-19',
      location: 'Paramount Recording Studios',
      producers: [{ name: 'Nick Mira' }],
    });
    const localStudio = makeTrack({
      id: 'loc-c',
      juicewrldId: 'jw-3',
      title: 'Same Studio Different Night',
      eraCode: 'DRFL',
      status: 'released',
      recordedDate: 'January 4, 2019',
      location: 'Paramount Recording Studios',
      producers: [{ name: 'Nick Mira' }],
    });

    const catalog: TrackerCatalogSong[] = [
      {
        id: 'jw-1',
        title: 'Soda Pop',
        url: 'https://juicewrld.io/song/soda-pop',
        status: 'leaked',
        era: 'OUT',
        project: null,
        family: null,
        versionLabel: null,
        dates: { recorded: { date: '2018-12-19', text: 'December 19, 2018' }, previewed: null, released: null, surfaced: null },
        duration: null,
        cover: null,
        hasAudio: true,
        hasLyrics: true,
      },
      {
        id: 'jw-2',
        title: 'Same Night Track',
        url: 'https://juicewrld.io/song/same-night',
        status: 'leaked',
        era: 'OUT',
        project: null,
        family: null,
        versionLabel: null,
        dates: { recorded: { date: '2018-12-19', text: 'December 19, 2018' }, previewed: null, released: null, surfaced: null },
        duration: null,
        cover: null,
        hasAudio: true,
        hasLyrics: false,
      },
      {
        id: 'jw-4',
        title: 'Missing Unsurfaced Grail',
        url: 'https://juicewrld.io/song/grail',
        status: 'unsurfaced',
        era: 'OUT',
        project: null,
        family: null,
        versionLabel: null,
        dates: { recorded: { date: '2018-12-19', text: 'December 19, 2018' }, previewed: null, released: null, surfaced: null },
        duration: null,
        cover: null,
        hasAudio: false,
        hasLyrics: false,
      },
    ];

    const session = findSameSessionSongs(
      {
        localTrackId: localA.id,
        juicewrldId: localA.juicewrldId,
        recordedText: localA.recordedDate,
        location: localA.location,
      },
      [localA, localB, localStudio],
      catalog
    );

    expect(session.dateKey).toBe('2018-12-19');
    expect(session.sameNight.map((s) => s.title)).toEqual(['Same Night Track', 'Missing Unsurfaced Grail']);
    expect(session.sameStudio.map((s) => s.title)).toEqual(['Same Studio Different Night']);

    const completion = computeVaultCompletion([localA, localB, localStudio], catalog);
    const outEra = completion.eras.find((e) => e.eraCode === 'OUT');
    expect(outEra?.ownedCount).toBe(2);
    expect(outEra?.totalCount).toBe(3);
    expect(outEra?.obtainablePercent).toBe(100);
    expect(outEra?.missingSongs.map((m) => m.id)).toEqual(['jw-4']);
    expect(completion.producers[0]?.name).toBe('Nick Mira');

    const badges = computeCollectorBadges([localA, localB, localStudio], { totalSeconds: 40000, totalPlays: 20 }, null, completion);
    expect(badges.find((b) => b.id === 'era-completionist')?.unlocked).toBe(true);
    expect(badges.find((b) => b.id === 'vault-veteran')?.unlocked).toBe(true);
    expect(badges.find((b) => b.id === 'vault-archivist')?.unlocked).toBe(false);
  });

  it('computes deterministic AI Stems cache hashes, validates RoFormer allowlist, and parses worker progress lines', () => {
    const h1 = computeStemTrackHash('/music/Juice WRLD - Rental.flac', 32_000_000, 1700000000000, DEFAULT_STEM_MODEL);
    const h2 = computeStemTrackHash('/music/Juice WRLD - Rental.flac', 32_000_000, 1700000000000, DEFAULT_STEM_MODEL);
    const h3 = computeStemTrackHash('/music/Juice WRLD - Rental.flac', 32_000_000, 1700000000000, AVAILABLE_STEM_MODELS[1]!.filename);
    const hFast = computeStemTrackHash('/music/Juice WRLD - Rental.flac', 32_000_000, 1700000000000, DEFAULT_STEM_MODEL, 'fast');
    const hBalanced = computeStemTrackHash('/music/Juice WRLD - Rental.flac', 32_000_000, 1700000000000, DEFAULT_STEM_MODEL, 'balanced');
    const hStudio = computeStemTrackHash('/music/Juice WRLD - Rental.flac', 32_000_000, 1700000000000, DEFAULT_STEM_MODEL, 'studio');
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(20);
    expect(h1).not.toBe(h3);
    expect(new Set([h1, hFast, hBalanced, hStudio]).size).toBe(4);

    expect(resolveValidModelFilename('bs-roformer-viperx-1297')).toBe(DEFAULT_STEM_MODEL);
    expect(resolveValidModelFilename('mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt')).toBe(
      'mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt'
    );
    expect(resolveValidModelFilename('../../etc/passwd')).toBe(DEFAULT_STEM_MODEL);
    expect(resolveValidModelFilename(null)).toBe(DEFAULT_STEM_MODEL);

    expect(parseWorkerProgressLine(' 64%|██████▍   | 32/50 [00:12<00:07]')).toEqual({ pct: 64 });
    expect(parseWorkerProgressLine('INFO: Loading model model_bs_roformer_ep_317_sdr_12.9755.ckpt')).toEqual({
      pct: 12,
      stage: 'Loading RoFormer neural network...',
    });
    expect(parseWorkerProgressLine('Downloading: 42%')).toEqual({
      pct: 42,
      stage: 'Downloading RoFormer model weights...',
    });
    expect(parseWorkerProgressLine('Saving vocals to FLAC...')).toEqual({
      pct: 94,
      stage: 'Encoding isolated stems...',
    });

    expect(normalizeAudioSeparatorVersion('audio-separator 0.49.2\n')).toBe('0.49.2');
    expect(normalizeAudioSeparatorVersion('0.49.2')).toBe('0.49.2');
    expect(normalizeAudioSeparatorVersion('')).toBe('installed');

    const prelude = buildBeartypeCompatPrelude();
    expect(prelude).toContain('sys.version_info >= (3, 14)');
    expect(prelude).toContain('_bt.beartype = _safe_beartype');

    // AMD ROCm KFD gfx decoding & HSA override mapping
    expect(decodeKfdGfxTargetVersion(100302)).toBe('gfx1032');
    expect(decodeKfdGfxTargetVersion(110001)).toBe('gfx1101');
    expect(decodeKfdGfxTargetVersion(120001)).toBe('gfx1201');
    expect(decodeKfdGfxTargetVersion(90010)).toBe('gfx90a');
    expect(decodeKfdGfxTargetVersion(0)).toBeNull();

    expect(computeHsaOverrideForGfx('gfx1031')).toBe('10.3.0');
    expect(computeHsaOverrideForGfx('gfx1032')).toBe('10.3.0');
    expect(computeHsaOverrideForGfx('gfx1101')).toBe('11.0.0');
    expect(computeHsaOverrideForGfx('gfx1102')).toBe('11.0.0');
    expect(computeHsaOverrideForGfx('gfx1030')).toBeNull();
    expect(computeHsaOverrideForGfx('gfx1100')).toBeNull();
    expect(computeHsaOverrideForGfx('gfx1201')).toBeNull();

    expect(parsePythonMajorMinor('Python 3.14.10')).toEqual({ major: 3, minor: 14 });
    expect(parsePythonMajorMinor('3.12.7')).toEqual({ major: 3, minor: 12 });

    expect(isRocmRuntimeFailure(['RuntimeError: HIP error: hipErrorNoBinaryForGpu'], 1, null)).toBe(true);
    expect(isRocmRuntimeFailure(['HSA_STATUS_ERROR_OUT_OF_RESOURCES'], 1, null)).toBe(true);
    expect(isRocmRuntimeFailure([], null, 'SIGSEGV')).toBe(true);
    expect(isRocmRuntimeFailure(['FileNotFoundError: missing.mp3'], 1, null)).toBe(false);

    // RDNA 4 (RX 9060 XT gfx1200 / RX 9070 XT gfx1201) prioritizes ROCm 7.2 wheels first
    const rdna4Channels = buildRocmWheelChannels('gfx1200');
    expect(rdna4Channels[0]?.label).toBe('ROCm 7.2');
    expect(rdna4Channels[0]?.args).toContain('https://download.pytorch.org/whl/rocm7.2');
    expect(rdna4Channels[1]?.label).toBe('ROCm 7.2 Nightly');

    const rdna2Channels = buildRocmWheelChannels('gfx1032');
    expect(rdna2Channels[0]?.label).toBe('ROCm 6.4');
    expect(rdna2Channels[1]?.label).toBe('ROCm 7.2');

    // MDXC speed/quality flags
    expect(resolveValidPerformanceMode('balanced')).toBe('balanced');
    expect(resolveValidPerformanceMode('invalid')).toBe('fast');
    expect(buildSeparatorPerformanceArgs('fast', true, false)).toEqual([
      '--mdxc_batch_size',
      '4',
      '--mdxc_overlap',
      '2',
      '--use_autocast',
    ]);
    expect(buildSeparatorPerformanceArgs('balanced', true, false)).toEqual([
      '--mdxc_batch_size',
      '4',
      '--mdxc_overlap',
      '4',
      '--use_autocast',
    ]);
    expect(buildSeparatorPerformanceArgs('studio', true, false)).toEqual([
      '--mdxc_batch_size',
      '2',
      '--mdxc_overlap',
      '8',
    ]);
    expect(buildSeparatorPerformanceArgs('fast', true, true)).toEqual([
      '--mdxc_batch_size',
      '1',
      '--mdxc_overlap',
      '2',
    ]);
    expect(buildSeparatorPerformanceArgs('fast', false, false)).toEqual([
      '--mdxc_batch_size',
      '1',
      '--mdxc_overlap',
      '2',
    ]);
  });
});

describe('Acapella Vocal Cleaner DSP, AI De-Reverb & Loudness Normalization', () => {
  it('scales Vocal Cleaner DSP parameters monotonically across Light, Studio, and Ultra Dry tiers', () => {
    const light = getVocalCleanerParams('light');
    const studio = getVocalCleanerParams('studio');
    const ultra = getVocalCleanerParams('ultra');

    expect(light.hpfHz).toBeLessThan(studio.hpfHz);
    expect(studio.hpfHz).toBeLessThan(ultra.hpfHz);

    expect(light.bleedNotchDb).toBeGreaterThan(studio.bleedNotchDb);
    expect(studio.bleedNotchDb).toBeGreaterThan(ultra.bleedNotchDb);

    expect(light.deEsserDb).toBeGreaterThan(studio.deEsserDb);
    expect(studio.deEsserDb).toBeGreaterThan(ultra.deEsserDb);

    expect(light.gateThresholdDb).toBeLessThan(studio.gateThresholdDb);
    expect(studio.gateThresholdDb).toBeLessThan(ultra.gateThresholdDb);

    expect(light.gateFloorGain).toBeGreaterThan(studio.gateFloorGain);
    expect(studio.gateFloorGain).toBeGreaterThan(ultra.gateFloorGain);
  });

  it('exports the expected Mel-Band RoFormer AI De-Reverb model checkpoint', () => {
    expect(AI_DEREVERB_MODEL).toBe('dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt');
  });

  it('parses ffmpeg EBU R128 integrated LUFS output and clamps target -14 LUFS gain safely', () => {
    const sampleStderr = [
      '[Parsed_ebur128_0 @ 0x55] t: 180.0    M: -12.1 S: -11.4     I:  -9.8 LUFS       LRA:   5.2 LU',
      '  Summary:',
      '    Integrated loudness:',
      '      I:         -8.6 LUFS',
      '      Threshold: -19.2 LUFS',
    ].join('\n');

    expect(parseEbur128IntegratedLufs(sampleStderr)).toBeCloseTo(-8.6, 2);
    expect(parseEbur128IntegratedLufs('no loudness data here')).toBeNull();

    // Target -14 LUFS: -8.6 LUFS track needs -5.4 dB attenuation
    expect(computeLoudnessGainDb(-8.6)).toBeCloseTo(-5.4, 2);
    // Quiet -20 LUFS track gets +6.0 dB boost
    expect(computeLoudnessGainDb(-20.0)).toBeCloseTo(6.0, 2);
    // Extreme values clamp safely inside [-12, +9] dB
    expect(computeLoudnessGainDb(-40.0)).toBe(9);
    expect(computeLoudnessGainDb(2.0)).toBe(-12);
  });
});

describe('Major Upgrade: Mashup Math, Clip Maker, Smart Filters, Device Profiles & Vault Backup', () => {
  it('matches half-time and double-time BPMs naturally in Mashup Studio', () => {
    // 75 BPM vocal on 150 BPM trap beat should stay 1.0x (not 2.0x chipmunk!)
    expect(computeBpmMatchRate(75, 150)).toBeCloseTo(1.0, 3);
    // 140 BPM vocal on 147 BPM beat -> 1.05x
    expect(computeBpmMatchRate(140, 147)).toBeCloseTo(1.05, 3);
    // Semitones: +12 -> 2.0x, 0 -> 1.0x, -12 -> 0.5x
    expect(semitonesToPlaybackRate(0)).toBeCloseTo(1.0, 5);
    expect(semitonesToPlaybackRate(12)).toBeCloseTo(2.0, 5);
    expect(semitonesToPlaybackRate(-12)).toBeCloseTo(0.5, 5);
  });

  it('evaluates Camelot harmonic key compatibility for Mashup decks', () => {
    expect(evaluateMashupKeyCompatibility('Am', 'A minor').status).toBe('perfect');
    expect(evaluateMashupKeyCompatibility('Am', 'Em').status).toBe('compatible');
    expect(evaluateMashupKeyCompatibility('Am', 'F#m').status).toBe('clash');
    expect(evaluateMashupKeyCompatibility(null, 'Am').status).toBe('unknown');
  });

  it('clamps Clip Maker ranges safely and parses/formats mm:ss.d timestamps', () => {
    expect(clampClipRange(-5, 0.1, 180)).toEqual({ startSec: 0, endSec: 0.5 });
    expect(clampClipRange(179.9, 210, 180)).toEqual({ startSec: 179.5, endSec: 180 });
    expect(clampClipRange(15.24, 45.76, 200)).toEqual({ startSec: 15.2, endSec: 45.8 });
    expect(formatPreciseTime(75.4)).toBe('1:15.4');
    expect(parsePreciseTime('1:15.4')).toBeCloseTo(75.4, 2);
    expect(parsePreciseTime('42.5')).toBeCloseTo(42.5, 2);
    expect(parsePreciseTime('1:99.0')).toBeNull();
  });

  it('matches Per-Device EQ profiles by deviceId first and normalized PipeWire label fallback', () => {
    const profiles = [
      {
        deviceId: 'old-hash-111',
        deviceLabel: 'HyperX Cloud Alpha S Analog Stereo (0951:16ed)',
        presetId: 'bass',
        bandsDb: [3, 2, 0, 0, 0, 0, 0, 1, 2, 2],
        preampDb: -1,
        bassBoostDb: 4,
        replayGainEnabled: true,
        limiterEnabled: true,
        outputVolume: 0.72,
        updatedAt: 1000,
      },
    ];
    expect(normalizeDeviceLabel('HyperX Cloud Alpha S Analog Stereo (0951:16ed)')).toBe(
      'hyperx cloud alpha s analog stereo'
    );
    expect(findMatchingDeviceProfile(profiles, 'old-hash-111', 'Other')?.presetId).toBe('bass');
    // PipeWire rotated deviceId hash across reboot -> matches by normalized label!
    expect(
      findMatchingDeviceProfile(profiles, 'new-hash-999', 'HyperX Cloud Alpha S Analog Stereo (0951:16ED)')
        ?.outputVolume
    ).toBe(0.72);
    expect(findMatchingDeviceProfile(profiles, 'unknown', 'System Default')).toBeNull();
  });

  it('filters library tracks with Smart Filters (BPM, Camelot Key, Quality, Audit Flags) and exports Smart Playlist rules', () => {
    const t1 = makeTrack({
      id: 'sf-1',
      filePath: '/music/a.flac',
      lossless: true,
      codec: 'FLAC',
      bpm: 142,
      musicalKey: 'Am',
      hasSyncedLyrics: true,
      embeddedCoverKey: 'cov1',
      juicewrldId: 'jw1',
      eraCode: 'GBGR',
      cuePoints: [{ slot: 1, timeSec: 12, label: 'Drop', color: '#f97316', createdAt: 1 }],
    });
    const t2 = makeTrack({
      id: 'sf-2',
      filePath: '/music/b.mp3',
      lossless: false,
      codec: 'MP3',
      bitrate: 128,
      bpm: 96,
      musicalKey: 'C#m',
      hasSyncedLyrics: false,
      embeddedCoverKey: null,
      customCoverKey: null,
      customCoverUrl: null,
      juicewrldId: null,
      eraCode: null,
      cuePoints: [],
    });

    const f1 = {
      ...DEFAULT_SMART_FILTER,
      bpmMin: 130,
      bpmMax: 155,
      musicalKey: '8A',
      quality: 'lossless' as const,
      audit: ['has-stems' as const, 'has-cues' as const],
    };
    expect(countActiveSmartFilters(f1)).toBe(5);
    expect(filterTracksSmart([t1, t2], f1, new Set(['/music/a.flac'])).map((t) => t.id)).toEqual(['sf-1']);

    const f2 = {
      ...DEFAULT_SMART_FILTER,
      quality: 'low' as const,
      audit: ['missing-cover' as const, 'missing-lyrics' as const, 'untagged' as const],
    };
    expect(filterTracksSmart([t1, t2], f2).map((t) => t.id)).toEqual(['sf-2']);
    expect(extractUniqueMusicalKeys([t1, t2]).length).toBe(2);

    const rules = buildSmartPlaylistRulesFromFilter(f1, 'GBGR', 'leaked');
    expect(rules.eras).toEqual(['GBGR']);
    expect(rules.statuses).toEqual(['leaked']);
    expect(rules.bpmMin).toBe(130);
    expect(rules.losslessOnly).toBe(true);
  });

  it('inspects and non-destructively merges Vault Backup bundles (favorites, cue points, playlists, device profiles)', () => {
    const localTrack = makeTrack({
      id: 'bk-1',
      filePath: '/music/lucid.flac',
      isFavorite: false,
      playCount: 4,
      cuePoints: [{ slot: 1, timeSec: 10, label: 'Intro', color: '#f97316', createdAt: 1 }],
    });
    const incomingTrack = makeTrack({
      id: 'bk-1',
      filePath: '/music/lucid.flac',
      isFavorite: true,
      playCount: 9,
      cuePoints: [{ slot: 2, timeSec: 45, label: 'Hook', color: '#38bdf8', createdAt: 2 }],
    });
    const incomingBundle = {
      app: '999-vault-linux',
      version: 2,
      exportedAt: 1735000000000,
      stores: {
        library: { folders: ['/music/archive'], tracks: [incomingTrack] },
        playlists: [
          {
            id: 'pl-1',
            name: 'Night Drive',
            description: '',
            coverKey: null,
            coverUrl: null,
            trackIds: ['bk-1', 'bk-2'],
            createdAt: 1,
            updatedAt: 20,
          },
        ],
        settings: {
          eq: {
            deviceProfiles: [
              {
                deviceId: 'dev-hd600',
                deviceLabel: 'Sennheiser HD 600',
                presetId: 'flat',
                bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                preampDb: 0,
                bassBoostDb: 0,
                replayGainEnabled: true,
                limiterEnabled: true,
                updatedAt: 5,
              },
            ],
          },
        },
      },
      lyrics: { 'bk-1': '[00:01.00]Hello' },
    };

    const preview = inspectBackupBundle(incomingBundle);
    expect(preview.valid).toBe(true);
    expect(preview.trackCount).toBe(1);
    expect(preview.favoriteCount).toBe(1);
    expect(preview.cuePointCount).toBe(1);
    expect(preview.playlistCount).toBe(1);
    expect(preview.deviceProfileCount).toBe(1);
    expect(preview.lyricsCount).toBe(1);

    const merged = mergeBackupBundle(
      {
        library: { folders: ['/music'], tracks: [localTrack] },
        playlists: [
          {
            id: 'pl-1',
            name: 'Night Drive',
            description: '',
            coverKey: null,
            coverUrl: null,
            trackIds: ['bk-1'],
            createdAt: 1,
            updatedAt: 10,
          },
        ],
        settings: { eq: { deviceProfiles: [] } },
      },
      preview.bundle!
    );

    const mergedLib = merged.stores.library as { folders: string[]; tracks: typeof localTrack[] };
    expect(mergedLib.folders).toEqual(['/music', '/music/archive']);
    expect(mergedLib.tracks[0]?.isFavorite).toBe(true);
    expect(mergedLib.tracks[0]?.playCount).toBe(9);
    expect(mergedLib.tracks[0]?.cuePoints?.map((c) => c.slot)).toEqual([1, 2]);
    const mergedPlaylists = merged.stores.playlists as Array<{ id: string; trackIds: string[] }>;
    expect(mergedPlaylists[0]?.trackIds).toEqual(['bk-1', 'bk-2']);
    const mergedEq = (merged.stores.settings as { eq: { deviceProfiles: Array<{ deviceId: string }> } }).eq;
    expect(mergedEq.deviceProfiles.map((d) => d.deviceId)).toEqual(['dev-hd600']);
  });
});

describe('Interactive Up Next Queue Helpers', () => {
  it('reorders queue items while keeping queueIndex anchored to the active track', () => {
    const base = ['a', 'b', 'c', 'd', 'e'];

    const movedBefore = moveQueueItemInArray(base, 1, 3, 0);
    expect(movedBefore.queueIds).toEqual(['d', 'a', 'b', 'c', 'e']);
    expect(movedBefore.queueIndex).toBe(2);
    expect(movedBefore.queueIds[movedBefore.queueIndex]).toBe('b');

    const movedAfter = moveQueueItemInArray(base, 1, 0, 3);
    expect(movedAfter.queueIds).toEqual(['b', 'c', 'd', 'a', 'e']);
    expect(movedAfter.queueIndex).toBe(0);
    expect(movedAfter.queueIds[movedAfter.queueIndex]).toBe('b');

    const movedCurrent = moveQueueItemInArray(base, 1, 1, 4);
    expect(movedCurrent.queueIds).toEqual(['a', 'c', 'd', 'e', 'b']);
    expect(movedCurrent.queueIndex).toBe(4);
    expect(movedCurrent.queueIds[movedCurrent.queueIndex]).toBe('b');

    expect(moveQueueItemInArray(base, 1, 2, 2)).toEqual({ queueIds: base, queueIndex: 1 });
    expect(moveQueueItemInArray(base, 1, -1, 2)).toEqual({ queueIds: base, queueIndex: 1 });
  });

  it('promotes any upcoming or past track directly to Play Next right after the current track', () => {
    const base = ['a', 'b', 'c', 'd', 'e'];

    const fromAfter = moveQueueItemToNext(base, 1, 4);
    expect(fromAfter.queueIds).toEqual(['a', 'b', 'e', 'c', 'd']);
    expect(fromAfter.queueIndex).toBe(1);

    const fromBefore = moveQueueItemToNext(base, 2, 0);
    expect(fromBefore.queueIds).toEqual(['b', 'c', 'a', 'd', 'e']);
    expect(fromBefore.queueIndex).toBe(1);
    expect(fromBefore.queueIds[fromBefore.queueIndex]).toBe('c');

    expect(moveQueueItemToNext(base, 1, 1)).toEqual({ queueIds: base, queueIndex: 1 });
  });

  it('shuffles only upcoming tracks while keeping past and currently playing tracks locked in order', () => {
    const base = ['past-1', 'now', 'up-1', 'up-2', 'up-3', 'up-4'];
    const shuffled = shuffleRemainingQueueIds(base, 1, () => 0);

    expect(shuffled.slice(0, 2)).toEqual(['past-1', 'now']);
    expect(shuffled.slice(2).sort()).toEqual(['up-1', 'up-2', 'up-3', 'up-4']);
    expect(shuffled.slice(2)).not.toEqual(['up-1', 'up-2', 'up-3', 'up-4']);

    expect(shuffleRemainingQueueIds(['a', 'b'], 1, () => 0)).toEqual(['a', 'b']);
    expect(shuffleRemainingQueueIds(['a', 'b', 'c'], 1, () => 0)).toEqual(['a', 'b', 'c']);
  });
});

describe('Local BPM & Musical Key Analyzer (DSP)', () => {
  const synthesizeBeatTrain = (bpm: number, durationSec: number, sampleRate: number): Float32Array => {
    const len = Math.floor(durationSec * sampleRate);
    const out = new Float32Array(len);
    const beatPeriod = (60 / bpm) * sampleRate;
    for (let beat = 0; beat * beatPeriod < len; beat++) {
      const start = Math.floor(beat * beatPeriod);
      const decaySamples = Math.floor(sampleRate * 0.08);
      for (let i = 0; i < decaySamples && start + i < len; i++) {
        const env = Math.exp(-i / (sampleRate * 0.018));
        const freq = 140 * Math.exp(-i / (sampleRate * 0.03)) + 52;
        out[start + i] = (out[start + i] ?? 0) + Math.sin((2 * Math.PI * freq * i) / sampleRate) * env;
      }
    }
    return out;
  };

  const synthesizeChord = (freqs: number[], durationSec: number, sampleRate: number): Float32Array => {
    const len = Math.floor(durationSec * sampleRate);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      let s = 0;
      for (const f of freqs) {
        s += Math.sin((2 * Math.PI * f * i) / sampleRate);
        s += 0.35 * Math.sin((2 * Math.PI * f * 2 * i) / sampleRate);
      }
      out[i] = s / (freqs.length * 1.4);
    }
    return out;
  };

  it('detects synthetic 120 BPM and 140 BPM pulse trains within tight tolerance', () => {
    const sr = 11025;
    const res120 = detectBpmFromPcm(synthesizeBeatTrain(120, 14, sr), sr);
    expect(res120?.bpm).not.toBeNull();
    expect(Math.abs((res120?.bpm ?? 0) - 120)).toBeLessThanOrEqual(2);

    const res140 = detectBpmFromPcm(synthesizeBeatTrain(140, 14, sr), sr);
    expect(res140?.bpm).not.toBeNull();
    expect(Math.abs((res140?.bpm ?? 0) - 140)).toBeLessThanOrEqual(2);
  });

  it('detects synthetic C Major and A Minor harmonic chords accurately', () => {
    const sr = 11025;
    // C Major triad (C4, E4, G4, C5)
    const cMaj = detectKeyFromPcm(synthesizeChord([261.63, 329.63, 392.0, 523.25], 6, sr), sr);
    expect(cMaj?.musicalKey).toBe('C');
    expect(cMaj?.camelot).toBe('8B');

    // A Minor triad (A3, C4, E4, A4)
    const aMin = detectKeyFromPcm(synthesizeChord([220.0, 261.63, 329.63, 440.0], 6, sr), sr);
    expect(aMin?.musicalKey).toBe('Am');
    expect(aMin?.camelot).toBe('8A');
  });
});

describe('Batch Tag Editor, Ratings, Custom Tags & Session Resume', () => {
  it('builds opt-in batch tag patches without overwriting unchecked fields and deduplicates tags/producers', () => {
    const base = makeTrack({
      id: 'bt-1',
      title: 'Confide',
      eraCode: 'DRFL',
      eraName: 'Death Race for Love',
      producers: [{ name: 'Seezyn' }],
      rating: 4,
      userTags: ['Grail', 'Late Night'],
    });

    const patch = buildBatchTagPatch(base, {
      producerName: 'Nick Mira',
      addUserTags: ['grail', 'Hype'],
      removeUserTags: ['late night'],
      rating: 5,
    });

    expect(patch.eraCode).toBeUndefined();
    expect(patch.producers?.map((p) => p.name)).toEqual(['Seezyn', 'Nick Mira']);
    expect(patch.userTags).toEqual(['Grail', 'Hype']);
    expect(patch.rating).toBe(5);
  });

  it('filters tracks by minRating, custom userTag, and missing-bpm-key audit flag', () => {
    const tracks = [
      makeTrack({ id: 'rt-1', title: 'Track A', rating: 5, userTags: ['Grail', 'Sad'], bpm: 140, musicalKey: 'A Minor' }),
      makeTrack({ id: 'rt-2', title: 'Track B', rating: 3, userTags: ['Hype'], bpm: null, musicalKey: null }),
      makeTrack({ id: 'rt-3', title: 'Track C', rating: null, userTags: ['Grail'], bpm: 128, musicalKey: null }),
    ];

    expect(extractUniqueUserTags(tracks)).toEqual([
      { tag: 'Grail', count: 2 },
      { tag: 'Hype', count: 1 },
      { tag: 'Sad', count: 1 },
    ]);

    const highRatedGrails = filterTracksSmart(tracks, {
      ...DEFAULT_SMART_FILTER,
      minRating: 4,
      userTag: 'grail',
    });
    expect(highRatedGrails.map((t) => t.id)).toEqual(['rt-1']);

    const missingBpmKey = filterTracksSmart(tracks, {
      ...DEFAULT_SMART_FILTER,
      audit: ['missing-bpm-key'],
    });
    expect(missingBpmKey.map((t) => t.id)).toEqual(['rt-2', 'rt-3']);
  });

  it('merges ratings (max) and custom userTags (case-insensitive union) in backup restore', () => {
    const localTrack = makeTrack({
      id: 'm-1',
      title: 'Rental',
      rating: 4,
      userTags: ['Grail', 'Studio'],
    });
    const backupTrack = makeTrack({
      id: 'm-1',
      title: 'Rental',
      rating: 5,
      userTags: ['grail', 'Drive'],
    });
    const preview = inspectBackupBundle({
      version: 1,
      app: '999-vault-linux',
      exportedAt: Date.now(),
      stores: { library: { folders: [], tracks: [backupTrack] } },
      lyrics: {},
    });
    const merged = mergeBackupBundle(
      { library: { folders: [], tracks: [localTrack] } },
      preview.bundle!
    );
    const mergedTrack = (merged.stores.library as { tracks: typeof localTrack[] }).tracks[0]!;
    expect(mergedTrack.rating).toBe(5);
    expect(mergedTrack.userTags).toHaveLength(3);
    expect(new Set(mergedTrack.userTags)).toEqual(new Set(['Grail', 'Studio', 'Drive']));
  });

  it('sanitizes playback session snapshots against current library track IDs', () => {
    const valid = new Set(['t1', 't2', 't3']);
    const clean = sanitizeSessionSnapshot(
      {
        trackId: 't2',
        positionSeconds: 84.5,
        queueIds: ['t1', 'deleted-track', 't2', 't3'],
        queueIndex: 2,
        shuffle: true,
        repeat: 'all',
        activeStationId: 'gbgr',
        savedAt: 1000,
      },
      valid
    );
    expect(clean).not.toBeNull();
    expect(clean?.trackId).toBe('t2');
    expect(clean?.queueIds).toEqual(['t1', 't2', 't3']);
    expect(clean?.queueIndex).toBe(1);
    expect(clean?.positionSeconds).toBe(84.5);

    const invalid = sanitizeSessionSnapshot(
      { trackId: 'gone', queueIds: ['also-gone'], positionSeconds: 12 },
      valid
    );
    expect(invalid).toBeNull();
  });
});

describe('Studio Session Edit Karaoke Opt-Out & In-App LRC Creator', () => {
  it('detects all studio session edit variants and disables karaoke by default until user opts in', () => {
    const byStatus = makeTrack({ id: 's1', title: '734', status: 'session' });
    const byTitle = makeTrack({ id: 's2', title: '734 (15 Minute Session)', status: 'leaked' });
    const byVersion = makeTrack({ id: 's3', title: 'Rental', versionLabel: 'Session Edit', status: 'leaked' });
    const byFile = makeTrack({ id: 's4', title: 'Quitter', fileName: 'Quitter [Studio Session].flac' });
    const normal = makeTrack({ id: 'n1', title: 'Lucid Dreams', status: 'released' });
    const customSession = makeTrack({
      id: 's5',
      title: '734 (Studio Session)',
      status: 'session',
      customSessionLyrics: true,
    });

    expect(isSessionEditTrack(byStatus)).toBe(true);
    expect(isSessionEditTrack(byTitle)).toBe(true);
    expect(isSessionEditTrack(byVersion)).toBe(true);
    expect(isSessionEditTrack(byFile)).toBe(true);
    expect(isSessionEditTrack(normal)).toBe(false);

    expect(shouldShowKaraokeLyrics(byStatus)).toBe(false);
    expect(shouldShowKaraokeLyrics(byTitle)).toBe(false);
    expect(shouldShowKaraokeLyrics(byVersion)).toBe(false);
    expect(shouldShowKaraokeLyrics(byFile)).toBe(false);
    expect(shouldShowKaraokeLyrics(normal)).toBe(true);
    expect(shouldShowKaraokeLyrics(customSession)).toBe(true);
  });

  it('parses plain text and existing LRC into timed drafts and round-trips via buildLrcFromTimedLines + parseLrc', () => {
    const rawInput = `[ti:734 Session]
[Verse 1]
[00:12.50]Off the percs I'm floating
Next bar without timestamp
[00:18.25]<00:18.25>Enhanced <00:18.80>word line`;

    const keptBrackets = parseRawLyricsToDraftLines(rawInput, false);
    expect(keptBrackets.map((l) => l.text)).toEqual([
      '[Verse 1]',
      "Off the percs I'm floating",
      'Next bar without timestamp',
      'Enhanced word line',
    ]);
    expect(keptBrackets[1]?.startMs).toBe(12500);
    expect(keptBrackets[2]?.startMs).toBeNull();
    expect(keptBrackets[3]?.startMs).toBe(18250);

    const stripped = parseRawLyricsToDraftLines(rawInput, true);
    expect(stripped.map((l) => l.text)).toEqual([
      "Off the percs I'm floating",
      'Next bar without timestamp',
      'Enhanced word line',
    ]);

    const built = buildLrcFromTimedLines(
      [
        { text: 'Second line', startMs: 18250 },
        { text: 'First line', startMs: 12500 },
        { text: 'Untimed scratch', startMs: null },
      ],
      { title: '734 (Session Edit)', artist: 'Juice WRLD' }
    );
    expect(built.synced).toBe(true);
    expect(built.timedCount).toBe(2);
    expect(built.content).toContain('[ti:734 (Session Edit)]');
    expect(built.content).toContain('[00:12.50]First line');
    expect(built.content).toContain('[00:18.25]Second line');

    const reparsed = parseLrc(built.content, 'vault');
    expect(reparsed.synced).toBe(true);
    expect(reparsed.lines.map((l) => l.text)).toEqual(['First line', 'Second line']);
    expect(reparsed.lines[0]?.startMs).toBe(12500);
    expect(reparsed.lines[1]?.startMs).toBe(18250);
  });
});

describe('Lyric Snippet / Verse Search', () => {
  const sampleLrc = `[ti:Lucid Dreams]
[ar:Juice WRLD]
[00:12.00]Enviyon on the mix
[00:22.68]I still see your shadows in my room
[00:26.10]Can't take back the love that I gave you
[00:29.40]It's to the point where I love and I hate you
[00:32.90]And I cannot change you, so I must replace you`;

  it('normalizes punctuation and apostrophes and matches exact phrases with timestamps', () => {
    expect(normalizeLyricSearchText("Can't take back, the LOVE!")).toBe('cant take back the love');

    const exact = searchLyricsContent(sampleLrc, 'shadows in my room');
    expect(exact).not.toBeNull();
    expect(exact?.matchedLine).toBe('I still see your shadows in my room');
    expect(exact?.startMs).toBe(22680);
    expect(exact?.nextLine).toBe("Can't take back the love that I gave you");

    const apostropheFree = searchLyricsContent(sampleLrc, 'cant take back the love');
    expect(apostropheFree).not.toBeNull();
    expect(apostropheFree?.startMs).toBe(26100);
  });

  it('matches verses spanning two consecutive LRC lines and rejects non-matching queries', () => {
    const crossLine = searchLyricsContent(sampleLrc, 'shadows in my room cant take back');
    expect(crossLine).not.toBeNull();
    expect(crossLine?.matchedLine).toContain('I still see your shadows in my room');
    expect(crossLine?.matchedLine).toContain("Can't take back the love that I gave you");
    expect(crossLine?.startMs).toBe(22680);

    expect(searchLyricsContent(sampleLrc, 'completely unrelated lyrics')).toBeNull();
    expect(searchLyricsContent(sampleLrc, 'a')).toBeNull();
  });
});

describe('Batch Filename Formatter', () => {
  it('formats tokens cleanly, strips illegal characters, and removes empty brackets for missing tokens', () => {
    const tagged = makeTrack({
      id: 'fn1',
      fileName: 'raw_leak.flac',
      title: 'Lucid: Dreams? / Demo',
      artist: 'Juice WRLD',
      eraCode: 'GBGR',
      versionLabel: 'OG',
      bpm: 142,
      musicalKey: 'F# Minor',
      lrcPath: '/music/raw_leak.lrc',
    });
    expect(formatTrackFileName(tagged, '[{era}] {title} ({version})')).toBe('[GBGR] Lucid Dreams Demo (OG).flac');

    const missingVersion = makeTrack({
      id: 'fn2',
      fileName: 'rental.mp3',
      title: 'Rental',
      eraCode: 'OUT',
      versionLabel: null,
    });
    expect(formatTrackFileName(missingVersion, '[{era}] {title} ({version})')).toBe('[OUT] Rental.mp3');
  });

  it('detects intra-batch and library target collisions and flags .lrc sidecars', () => {
    const a = makeTrack({
      id: 'c1',
      folderPath: '/vault',
      fileName: 'song_a.mp3',
      title: 'Rental',
      eraCode: 'OUT',
      lrcPath: '/vault/song_a.lrc',
    });
    const b = makeTrack({
      id: 'c2',
      folderPath: '/vault',
      fileName: 'song_b.mp3',
      title: 'Rental',
      eraCode: 'OUT',
    });
    const rows = buildBatchRenamePreview([a, b], '[{era}] {title}', [a, b]);
    expect(rows[0]?.conflict).toBe('duplicate-target');
    expect(rows[1]?.conflict).toBe('duplicate-target');
    expect(rows[0]?.hasSidecarLrc).toBe(true);
    expect(rows[1]?.hasSidecarLrc).toBe(false);
  });
});

describe('Listening History Sessions & Range Stats', () => {
  const baseTime = new Date('2026-12-20T20:00:00Z').getTime();
  const tracks = [
    makeTrack({ id: 't1', title: 'Rental', eraCode: 'OUT', producers: [{ name: 'Seezyn' }] }),
    makeTrack({ id: 't2', title: 'Lucid Dreams', eraCode: 'GBGR', producers: [{ name: 'Nick Mira' }] }),
    makeTrack({ id: 't3', title: '734', eraCode: 'GBGR', producers: [{ name: 'Nick Mira' }] }),
  ];

  const entries: VerifiedPlayEntry[] = [
    { id: 'e1', trackId: 't1', title: 'Rental', artist: 'Juice WRLD', eraCode: 'OUT', producers: ['Seezyn'], playedAt: baseTime - 5 * 60_000, durationSec: 210 },
    { id: 'e2', trackId: 't2', title: 'Lucid Dreams', artist: 'Juice WRLD', eraCode: 'GBGR', producers: ['Nick Mira'], playedAt: baseTime, durationSec: 240 },
    { id: 'e3', trackId: 't3', title: '734', artist: 'Juice WRLD', eraCode: 'GBGR', producers: ['Nick Mira'], playedAt: baseTime - 150 * 60_000, durationSec: 195 },
    { id: 'e4', trackId: 't2', title: 'Lucid Dreams', artist: 'Juice WRLD', eraCode: 'GBGR', producers: ['Nick Mira'], playedAt: baseTime - 20 * 86_400_000, durationSec: 240 },
  ];

  it('groups plays separated by >30 minutes into distinct sessions with chronological replay order', () => {
    const sessions = groupPlaysIntoSessions(entries);
    expect(sessions).toHaveLength(3);
    expect(sessions[0]?.entries).toHaveLength(2);
    expect(sessions[0]?.uniqueTrackIds).toEqual(['t1', 't2']);
    expect(sessions[0]?.totalSeconds).toBe(450);
    expect(sessions[1]?.dominantEra).toBe('GBGR');
  });

  it('scopes stats accurately across 7d, 30d, and all-time ranges', () => {
    const statsSnapshot = {
      totalSeconds: 885,
      totalPlays: 4,
      trackPlays: { t1: 1, t2: 2, t3: 1 },
      trackSeconds: { t1: 210, t2: 480, t3: 195 },
      eraSeconds: { GBGR: 675, OUT: 210 },
      producerPlays: { 'Nick Mira': 3, Seezyn: 1 },
      dailyActivity: {},
      verifiedPlayLog: entries,
    };

    const week = computeRangeStats(statsSnapshot, tracks, '7d', 'plays', new Date(baseTime + 1000));
    expect(week.filteredLog).toHaveLength(3);
    expect(week.totalPlays).toBe(3);
    expect(week.topProducers[0]?.name).toBe('Nick Mira');
    expect(week.topProducers[0]?.plays).toBe(2);

    const month = computeRangeStats(statsSnapshot, tracks, '30d', 'plays', new Date(baseTime + 1000));
    expect(month.filteredLog).toHaveLength(4);
    expect(month.topEras[0]?.era).toBe('GBGR');
    expect(month.topEras[0]?.pct).toBeGreaterThan(70);
  });
});

describe('Undo Store & Sidebar Pins Store', () => {
  it('pushes undo snapshots, executes undoLast / undoById once, and enforces stack limit', () => {
    useUndoStore.getState().clear();
    let restored = 0;
    const id1 = useUndoStore.getState().pushUndo({
      label: 'Test edit 1',
      silentToast: true,
      undo: () => { restored += 1; },
    });
    useUndoStore.getState().pushUndo({
      label: 'Test edit 2',
      silentToast: true,
      undo: () => { restored += 10; },
    });

    expect(useUndoStore.getState().stack).toHaveLength(2);
    expect(useUndoStore.getState().undoLast()).toBe(true);
    expect(restored).toBe(10);
    expect(useUndoStore.getState().undoById(id1)).toBe(true);
    expect(restored).toBe(11);
    expect(useUndoStore.getState().undoById(id1)).toBe(false);
  });

  it('toggles pins, syncs renamed playlist labels, and cleans up deleted playlist pins', () => {
    usePinsStore.setState({ pins: [], hydrated: true });
    const pinned = usePinsStore.getState().togglePin({
      kind: 'playlist',
      targetId: 'pl_1',
      label: 'Late Night Vault',
    });
    expect(pinned).toBe(true);
    expect(usePinsStore.getState().isPinned('playlist', 'pl_1')).toBe(true);

    usePinsStore.getState().syncPlaylistLabel('pl_1', '999 Classics');
    expect(usePinsStore.getState().pins[0]?.label).toBe('999 Classics');

    usePinsStore.getState().removePlaylistPin('pl_1');
    expect(usePinsStore.getState().isPinned('playlist', 'pl_1')).toBe(false);
  });
});

describe('Expanded Per-Song Lyrics Sync Offset (±60s) & Deep Vault Analytics', () => {
  it('supports large per-song lyrics offsets up to ±60,000ms in KaraokeClock', () => {
    const clock = new KaraokeClock();
    clock.setTrackSyncOffsetMs(24500);
    expect(clock.getTrackSyncOffsetMs()).toBe(24500);
    clock.setTrackSyncOffsetMs(-42000);
    expect(clock.getTrackSyncOffsetMs()).toBe(-42000);
    clock.setTrackSyncOffsetMs(95000);
    expect(clock.getTrackSyncOffsetMs()).toBe(60000);
    clock.setTrackSyncOffsetMs(-80000);
    expect(clock.getTrackSyncOffsetMs()).toBe(-60000);
  });

  it('computes 16-week activity heatmap intensity levels and totals accurately', () => {
    const now = new Date(2026, 11, 25); // Dec 25, 2026
    const heat = computeActivityHeatmap(
      {
        '2026-12-25': { seconds: 3600, plays: 12 },
        '2026-12-24': { seconds: 1800, plays: 6 },
        '2026-12-20': { seconds: 300, plays: 1 },
      },
      16,
      now
    );
    expect(heat.activeDays).toBe(3);
    expect(heat.totalSeconds).toBe(5700);
    expect(heat.totalPlays).toBe(19);
    const todayCell = heat.cells.find((c) => c.dateKey === '2026-12-25');
    const midCell = heat.cells.find((c) => c.dateKey === '2026-12-24');
    const lowCell = heat.cells.find((c) => c.dateKey === '2026-12-20');
    expect(todayCell?.level).toBe(4);
    expect(midCell?.level).toBe(3);
    expect(lowCell?.level).toBe(1);
  });

  it('computes deep vault stats (era mastery, ratings, custom tags, formats, runtime buckets, milestones)', () => {
    const now = Date.UTC(2026, 11, 25, 18, 0, 0);
    const vaultTracks: AudioTrack[] = [
      makeTrack({
        id: 'v1',
        title: 'Rental',
        eraCode: 'OUT',
        codec: 'FLAC',
        filePath: '/vault/Rental.flac',
        fileSize: 40_000_000,
        duration: 245,
        rating: 5,
        userTags: ['Grail', 'Late Night'],
        dspProfile: {
          slowedReverb: { enabled: true, speed: 0.82, tapePitchShift: true, wetMix: 0.4, decay: 3.2 },
          savedAt: now,
        },
      }),
      makeTrack({
        id: 'v2',
        title: '734 (Session Edit)',
        eraCode: 'GBGR',
        codec: 'MP3',
        bitrate: 320000,
        filePath: '/vault/734_session.mp3',
        fileSize: 22_000_000,
        duration: 620,
        rating: 4,
        userTags: ['Grail'],
        versionLabel: 'Session Edit',
      }),
      makeTrack({
        id: 'v3',
        title: 'Intro Snippet',
        eraCode: 'GBGR',
        codec: 'MP3',
        bitrate: 192000,
        filePath: '/vault/intro.mp3',
        fileSize: 2_500_000,
        duration: 75,
      }),
    ];

    const log: VerifiedPlayEntry[] = [
      { id: 'l1', trackId: 'v1', title: 'Rental', artist: 'Juice WRLD', eraCode: 'OUT', playedAt: now - 300_000, durationSec: 245 },
      { id: 'l2', trackId: 'v1', title: 'Rental', artist: 'Juice WRLD', eraCode: 'OUT', playedAt: now, durationSec: 245 },
      { id: 'l3', trackId: 'v2', title: '734 (Session Edit)', artist: 'Juice WRLD', eraCode: 'GBGR', playedAt: now - 7_200_000, durationSec: 620 },
    ];

    const deep = computeVaultDeepStats(
      vaultTracks,
      log,
      { v1: 2, v2: 1 },
      { v1: 490, v2: 620 },
      [
        { eraCode: 'GBGR', name: 'Goodbye & Good Riddance' },
        { eraCode: 'OUT', name: 'Outsiders' },
        { eraCode: 'DRFL', name: 'Death Race for Love' },
      ],
      { totalSeconds: 1110, totalPlays: 3, longestStreak: 4 }
    );

    expect(deep.sessions.totalSessions).toBe(2);
    expect(deep.sessions.obsessedTrack?.track.id).toBe('v1');
    expect(deep.sessions.repeatRatePct).toBe(50);

    const gbgr = deep.eraMastery.find((e) => e.eraCode === 'GBGR');
    const out = deep.eraMastery.find((e) => e.eraCode === 'OUT');
    expect(gbgr?.ownedCount).toBe(2);
    expect(gbgr?.playedCount).toBe(1);
    expect(gbgr?.completionPct).toBe(50);
    expect(out?.completionPct).toBe(100);

    expect(deep.ratings.ratedCount).toBe(2);
    expect(deep.ratings.unratedCount).toBe(1);
    expect(deep.ratings.avgRating).toBe(4.5);

    expect(deep.topTags[0]).toEqual({ tag: 'Grail', tracksCount: 2, plays: 3 });
    expect(deep.formats.some((f) => f.id === 'flac' && f.count === 1)).toBe(true);
    expect(deep.formats.some((f) => f.id === 'mp3_320' && f.count === 1)).toBe(true);
    expect(deep.enrichment.dspProfilesCount).toBe(1);
    expect(deep.enrichment.sessionEditsCount).toBe(1);
    expect(deep.milestones).toHaveLength(5);
  });
});

describe('isCorruptedJuiceWrldCachedLrc auto-refresh detector', () => {
  it('never flags clean line-synced .lrc files without inline word tags', () => {
    const cleanRaw = [
      '[02:38.36]Loso on the block, telling me, "Them niggas faggots"',
      '[02:41.18]Started skipping school daily to go to the bity',
      "[02:43.84]My slatt told me these 'burb niggas envy the city",
      "[02:50.02]They don't know you could die from the shit that come with it",
      '[02:52.76]I done seen both worlds, so I know I got wisdom',
      '[02:55.60]I did dirty, my brother influenced decisions',
    ].join('\n');
    expect(isCorruptedJuiceWrldCachedLrc(cleanRaw, null, 'vault')).toBe(false);
    expect(isCorruptedJuiceWrldCachedLrc(cleanRaw, null, 'sidecar')).toBe(false);
  });

  it('flags legacy vault-cached .lrc containing inline <mm:ss.xx> tags for auto-refresh', () => {
    const legacyVault = [
      '[02:38.56]<02:38.56>Loso <02:39.00>on <02:39.20>the <02:39.50>block',
      '[02:41.18]<02:41.18>Started <02:41.60>skipping <02:42.00>school',
    ].join('\n');
    expect(isCorruptedJuiceWrldCachedLrc(legacyVault, null, 'vault')).toBe(true);
    // Clean hand-made enhanced sidecar with no cross-line bleed stays untouched
    expect(isCorruptedJuiceWrldCachedLrc(legacyVault, null, 'sidecar')).toBe(false);
  });

  it('flags sidecar enhanced .lrc exhibiting cross-line duplication or lowercase tail spill', () => {
    const dupBoundary = [
      '[02:38.56]<02:38.56>Loso <02:39.00>on <02:39.50>the <02:40.00>block, <02:40.50>telling <02:40.70>me, <02:40.90>"Them <02:41.00>niggas <02:41.10>faggots"',
      '[02:41.18]<02:41.18>faggots" <02:41.40>Started <02:41.80>skipping <02:42.20>school',
    ].join('\n');
    expect(isCorruptedJuiceWrldCachedLrc(dupBoundary, null, 'sidecar')).toBe(true);

    const twoWordSpill = [
      '[02:41.18]<02:41.18>Started <02:41.60>skipping <02:42.00>school <02:42.40>daily <02:42.80>to <02:43.00>go <02:43.20>to',
      "[02:43.84]<02:43.84>the <02:44.00>bity <02:44.30>My <02:44.60>slatt <02:45.00>told <02:45.40>me <02:45.80>these",
    ].join('\n');
    expect(isCorruptedJuiceWrldCachedLrc(twoWordSpill, null, 'sidecar')).toBe(true);

    const oneWordISpill = [
      '[02:52.76]<02:52.76>I <02:53.00>done <02:53.40>seen <02:53.80>both <02:54.20>worlds, <02:54.60>so <02:54.90>I <02:55.10>know <02:55.30>I <02:55.40>got',
      '[02:55.60]<02:55.60>wisdom <02:55.90>I <02:56.20>did <02:56.50>dirty, <02:57.00>my <02:57.30>brother',
    ].join('\n');
    expect(isCorruptedJuiceWrldCachedLrc(oneWordISpill, null, 'sidecar')).toBe(true);

    const singlePronounSpill = [
      "[00:12.00]<00:12.00>Least <00:12.30>somebody <00:12.70>gon' <00:13.00>take <00:13.20>it, <00:13.50>hate <00:13.80>to <00:14.00>waste",
      '[00:14.15]<00:14.15>it <00:14.40>Wasted, <00:15.00>GTA <00:15.50>love, <00:16.00>bitches <00:16.50>wasted',
    ].join('\n');
    expect(isCorruptedJuiceWrldCachedLrc(singlePronounSpill, null, 'sidecar')).toBe(true);
  });
});

describe('Auto-Mix DJ harmonic scoring & lookahead', () => {
  it('scores harmonic Camelot + BPM pairs higher and picks the smoothest queue candidate', () => {
    const current = makeTrack({ id: 'cur', title: 'Current', bpm: 140, musicalKey: 'A minor' });
    const clash = makeTrack({ id: 'clash', title: 'Clash', bpm: 92, musicalKey: 'F# major' });
    const smooth = makeTrack({ id: 'smooth', title: 'Smooth', bpm: 142, musicalKey: 'E minor' });

    const scoreSmooth = scoreAutoMixPair(current, smooth);
    const scoreClash = scoreAutoMixPair(current, clash);
    expect(scoreSmooth.score).toBeGreaterThan(scoreClash.score);

    const picked = pickBestAutoMixCandidate(current, [
      { track: clash, queueIdx: 1 },
      { track: smooth, queueIdx: 2 },
    ]);
    expect(picked?.track.id).toBe('smooth');
    expect(picked?.pair.score).toBeGreaterThanOrEqual(70);
  });
});

describe('Custom keyboard shortcuts remapper helpers', () => {
  it('formats bindings, matches key events, and detects conflicts accurately', () => {
    expect(formatBindingKeys({ code: 'KeyK', ctrl: true })).toEqual(['Ctrl', 'K']);
    expect(formatBindingKeys({ code: 'Space' })).toEqual(['Space']);

    const ev = { code: 'KeyK', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false } as KeyboardEvent;
    expect(matchesKeyEvent(ev, { code: 'KeyK', ctrl: true })).toBe(true);
    expect(matchesKeyEvent(ev, { code: 'KeyK', ctrl: false })).toBe(false);

    const conflict = findBindingConflict(DEFAULT_SHORTCUT_BINDINGS, 'toggleAutoMix', { code: 'Space' });
    expect(conflict).toBe('playPause');
    expect(findBindingConflict(DEFAULT_SHORTCUT_BINDINGS, 'playPause', { code: 'Space' })).toBeNull();
  });
});

describe('Daily listening goals & 999 Vault achievements', () => {
  it('computes daily goal progress and unlocks verified achievements accurately', () => {
    const now = new Date(2026, 4, 15, 14, 0, 0);
    const dailyActivity: Record<string, { seconds: number; plays: number }> = {
      '2026-05-15': { seconds: 2100, plays: 8 },
      '2026-05-14': { seconds: 1900, plays: 6 },
    };
    const goal = computeDailyGoalProgress(dailyActivity, 30, now);
    expect(goal.todayMin).toBe(35);
    expect(goal.met).toBe(true);
    expect(goal.pct).toBe(100);
    expect(goal.daysMetLast14).toBe(2);

    const tracks = [
      makeTrack({ id: 'a1', title: 'One', codec: 'FLAC', filePath: '/v/1.flac', rating: 5 }),
      makeTrack({ id: 'a2', title: 'Two', codec: 'MP3', filePath: '/v/2.mp3' }),
    ];
    const achievements = computeVaultAchievements(
      {
        totalSeconds: 40_000,
        totalPlays: 120,
        trackPlays: { a1: 120 },
        eraSeconds: { GBGR: 2000, DRFL: 2000, OUT: 2000, WOD: 2000, LND: 2000 },
        producerPlays: { 'Nick Mira': 40, 'DT': 20 },
        statusPlays: { leaked: 110 },
        dailyActivity,
        verifiedPlayLog: [],
      },
      tracks,
      {
        dailyGoalMinutes: 30,
        gameStats: {
          audio: {
            gamesPlayed: 12,
            gamesWon: 10,
            currentStreak: 5,
            bestStreak: 5,
            totalPoints: 2500,
            distribution: [4, 6, 0, 0, 0, 0],
            lastDailyDate: null,
            lastDailyWon: false,
          },
        },
      }
    );
    expect(achievements.length).toBeGreaterThanOrEqual(200);
    expect(new Set(achievements.map((a) => a.id)).size).toBe(achievements.length);
    expect(achievements.filter((a) => a.secret).length).toBeGreaterThanOrEqual(40);
    expect(achievements.find((a) => a.id === 'first-verified-play')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'century-club')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'ten-hours')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'era-archivist')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'vault-explorer')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'unreleased-hunter')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'vaultle-ten-wins')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'vaultle-streak-5')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'secret-vaultle-sniper')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'club-999')?.unlocked).toBe(false);

    const summary = summarizeVaultAchievements(achievements);
    expect(summary.total).toBe(achievements.length);
    expect(summary.byCategory.secret.total).toBeGreaterThanOrEqual(40);
    expect(Object.keys(summary.byCategory)).toHaveLength(13);
    expect(Object.keys(summary.byRarity)).toHaveLength(6);
    expect(summary.unlocked).toBeGreaterThanOrEqual(10);
    expect(summary.earnedPoints).toBeGreaterThan(0);
    expect(summary.maxPoints).toBeGreaterThan(summary.earnedPoints);
    expect(summary.closestLocked.length).toBeLessThanOrEqual(3);
    expect(summary.closestLocked.every((a) => !a.secret)).toBe(true);
  });
});

describe('Per-playlist sort & Auto-Backup reminder helpers', () => {
  it('sorts playlist tracks cleanly across title, bpm, and rating', () => {
    const t1 = makeTrack({ id: 'p1', title: 'Beta', bpm: 150, rating: 3 });
    const t2 = makeTrack({ id: 'p2', title: 'Alpha', bpm: 110, rating: 5 });
    const t3 = makeTrack({ id: 'p3', title: 'Gamma', bpm: 130, rating: 4 });

    expect(sortPlaylistTracks([t1, t2, t3], 'title', 'asc').map((t) => t.id)).toEqual(['p2', 'p1', 'p3']);
    expect(sortPlaylistTracks([t1, t2, t3], 'bpm', 'desc').map((t) => t.id)).toEqual(['p1', 'p3', 'p2']);
    expect(sortPlaylistTracks([t1, t2, t3], 'rating', 'desc').map((t) => t.id)).toEqual(['p2', 'p3', 'p1']);
  });

  it('detects overdue Vault backups and formats backup age cleanly', () => {
    const now = 1_750_000_000_000;
    const tenDaysAgo = now - 10 * 24 * 60 * 60 * 1000;

    expect(isBackupOverdue(null, 14, now)).toBe(true);
    expect(isBackupOverdue(null, 0, now)).toBe(false);
    expect(isBackupOverdue(tenDaysAgo, 7, now)).toBe(true);
    expect(isBackupOverdue(tenDaysAgo, 14, now)).toBe(false);
    expect(formatBackupAge(null, now)).toBe('Never backed up');
    expect(formatBackupAge(now - 3600_000, now)).toBe('Backed up today');
    expect(formatBackupAge(tenDaysAgo, now)).toBe('Backed up 10 days ago');
  });
});

describe('Authoritative Up Next Queue, Materialized Shuffle, Auto-Mix Lookahead & Smart Auto-Refill', () => {
  it('materializes shuffle with current track at index 0 and restores original order cleanly', () => {
    const tracks = [
      makeTrack({ id: 'q1', title: 'Track 1', eraCode: 'GBGR' }),
      makeTrack({ id: 'q2', title: 'Track 2', eraCode: 'DRFL' }),
      makeTrack({ id: 'q3', title: 'Track 3', eraCode: 'OUT' }),
      makeTrack({ id: 'q4', title: 'Track 4', eraCode: 'GBGR' }),
      makeTrack({ id: 'q5', title: 'Track 5', eraCode: 'LND' }),
    ];
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const original = ['q1', 'q2', 'q3', 'q4', 'q5'];

    const shuffled = buildSmartShuffledQueueIds(original, 2, byId);
    expect(shuffled.queueIds[0]).toBe('q3');
    expect(shuffled.queueIndex).toBe(0);
    expect(shuffled.queueIds.length).toBe(5);
    expect(new Set(shuffled.queueIds).size).toBe(5);

    const restored = restoreUnshuffledQueueIds(original, [...shuffled.queueIds, 'q6'], 0, 'q3');
    expect(restored.queueIds.slice(0, 3)).toEqual(['q1', 'q2', 'q3']);
    expect(restored.queueIds[3]).toBe('q6');
    expect(restored.queueIndex).toBe(2);
  });

  it('orders buildAuthoritativeUpNext as forwardIds -> remaining queueIds -> repeat loop', () => {
    const tracks = [
      makeTrack({ id: 't0', title: 'Zero' }),
      makeTrack({ id: 't1', title: 'One' }),
      makeTrack({ id: 't2', title: 'Two' }),
      makeTrack({ id: 't3', title: 'Three' }),
      makeTrack({ id: 'tf', title: 'Forward Resume' }),
    ];
    const byId = new Map(tracks.map((t) => [t.id, t]));

    const upNext = buildAuthoritativeUpNext({
      queueIds: ['t0', 't1', 't2', 't3'],
      queueIndex: 1,
      forwardIds: ['tf'],
      repeat: 'all',
      tracksById: byId,
    });

    expect(upNext.map((i) => `${i.origin}:${i.track.id}`)).toEqual([
      'resume:tf',
      'queued:t2',
      'queued:t3',
      'repeat:t0',
      'repeat:t1',
    ]);
    expect(upNext[0]?.position).toBe(1);
    expect(upNext[0]?.forwardIdx).toBe(0);
  });

  it('promotes the best Auto-Mix harmonic candidate to queueIndex + 1 and smartly refills low queues', () => {
    const cur = makeTrack({ id: 'cur', title: 'Current', bpm: 140, musicalKey: 'A minor', eraCode: 'GBGR' });
    const clash = makeTrack({ id: 'clash', title: 'Clash', bpm: 88, musicalKey: 'F# major', eraCode: 'DRFL' });
    const match = makeTrack({ id: 'match', title: 'Match', bpm: 142, musicalKey: 'E minor', eraCode: 'GBGR' });
    const extra1 = makeTrack({ id: 'ex1', title: 'Extra GBGR', bpm: 138, musicalKey: 'A minor', eraCode: 'GBGR' });
    const extra2 = makeTrack({ id: 'ex2', title: 'Extra Other', bpm: 95, musicalKey: 'C# major', eraCode: 'LND' });
    const all = [cur, clash, match, extra1, extra2];
    const byId = new Map(all.map((t) => [t.id, t]));

    const promoted = promoteAutoMixNextInQueue(['cur', 'clash', 'match'], 0, cur, byId);
    expect(promoted.promotedTrack?.id).toBe('match');
    expect(promoted.queueIds[1]).toBe('match');

    const refillIds = pickAutoRefillTrackIds(all, cur, ['cur', 'clash', 'match'], [], 2, () => 0.5);
    expect(refillIds).toHaveLength(2);
    expect(refillIds[0]).toBe('ex1');
  });
});

describe('Unified XP Engine, Quests, Period Comparisons, Personal Records & useXpStore', () => {
  it('computes monotonic levels 1..999, streak multiplier cap, and multi-source XP breakdown', () => {
    expect(xpRequiredForLevel(1)).toBe(0);
    expect(xpRequiredForLevel(2)).toBe(250);
    expect(xpRequiredForLevel(10)).toBeGreaterThan(xpRequiredForLevel(5));

    const lv1 = computeLevelFromXp(0);
    expect(lv1.level).toBe(1);
    expect(lv1.rankTitle).toBe('Vault Initiate');

    const lvMid = computeLevelFromXp(15_000);
    expect(lvMid.level).toBeGreaterThan(10);
    expect(lvMid.levelProgressPct).toBeGreaterThanOrEqual(0);
    expect(lvMid.levelProgressPct).toBeLessThanOrEqual(100);

    expect(computeStreakMultiplier(0)).toBe(1);
    expect(computeStreakMultiplier(4)).toBe(1.2);
    expect(computeStreakMultiplier(20)).toBe(1.5);

    const summary = computeUnifiedXpSummary({
      stats: {
        totalSeconds: 7200,
        totalPlays: 40,
        dailyActivity: {
          '2026-05-15': { seconds: 2400, plays: 12 },
          '2026-05-14': { seconds: 2400, plays: 12 },
          '2026-05-13': { seconds: 2400, plays: 16 },
        },
      },
      tracks: [makeTrack({ id: 'x1', hasSyncedLyrics: true, rating: 5, lossless: true })],
      playlists: [],
      achievementsEarnedPoints: 300,
      dailyGoalMinutes: 30,
      claimedQuestIds: { q1: { xp: 100, claimedAt: Date.now() } },
      savedQuotesCount: 2,
      now: new Date(2026, 4, 15, 12, 0, 0),
    });

    expect(summary.totalXp).toBeGreaterThan(1000);
    expect(summary.currentStreak).toBe(3);
    expect(summary.streakMultiplier).toBe(1.15);
    expect(summary.sources).toHaveLength(6);
  });

  it('generates deterministic Daily & Weekly quests, Period Comparisons, and Personal Records', () => {
    const now = new Date(2026, 4, 15, 16, 0, 0);
    const ts1 = new Date(2026, 4, 15, 14, 0, 0).getTime();
    const ts2 = new Date(2026, 4, 15, 14, 5, 0).getTime();
    const ts3 = new Date(2026, 4, 15, 14, 10, 0).getTime();

    const verifiedPlayLog = [
      { id: 'v1', trackId: 'tr1', title: 'Rental', artist: 'Juice WRLD', eraCode: 'DRFL', playedAt: ts1, durationSec: 210 },
      { id: 'v2', trackId: 'tr1', title: 'Rental', artist: 'Juice WRLD', eraCode: 'DRFL', playedAt: ts2, durationSec: 210 },
      { id: 'v3', trackId: 'tr2', title: 'Lucid Dreams', artist: 'Juice WRLD', eraCode: 'GBGR', playedAt: ts3, durationSec: 240 },
    ];
    const dailyActivity = {
      '2026-05-15': { seconds: 1800, plays: 3 },
      '2026-05-06': { seconds: 600, plays: 1 },
    };

    const questsA = computeActiveQuests({ verifiedPlayLog, dailyActivity, dailyGoalMinutes: 30, now });
    const questsB = computeActiveQuests({ verifiedPlayLog, dailyActivity, dailyGoalMinutes: 30, now });
    expect(questsA).toHaveLength(6);
    expect(questsA.map((q) => q.id)).toEqual(questsB.map((q) => q.id));
    expect(questsA.filter((q) => q.cadence === 'daily')).toHaveLength(3);
    expect(questsA.filter((q) => q.cadence === 'weekly')).toHaveLength(3);

    const comps = computePeriodComparisons(verifiedPlayLog, dailyActivity, now);
    expect(comps.week.seconds.current).toBe(1800);
    expect(comps.week.seconds.previous).toBe(600);
    expect(comps.week.seconds.deltaPct).toBe(200);
    expect(comps.week.seconds.direction).toBe('up');

    const records = computePersonalRecords({
      verifiedPlayLog,
      dailyActivity,
      eraSeconds: { DRFL: 4200, GBGR: 1800 },
      producerPlays: { 'Nick Mira': 14 },
      totalSeconds: 6000,
    });
    expect(records.longestSession?.plays).toBe(3);
    expect(records.topTrackInSingleDay?.title).toBe('Rental');
    expect(records.topTrackInSingleDay?.plays).toBe(2);
    expect(records.eraLoyalty?.eraCode).toBe('DRFL');
    expect(records.eraLoyalty?.sharePct).toBe(70);
    expect(records.topProducer?.name).toBe('Nick Mira');

    // Verify useXpStore quest claiming, grails cap (5), and quote card saving
    useXpStore.setState({
      claimedQuestIds: {},
      xpLedger: [],
      topGrailIds: [],
      savedQuotes: [],
      dailyGoalRewardedDates: [],
    });
    const fakeCompletedQuest = {
      ...questsA[0]!,
      completed: true,
      claimed: false,
      xpReward: 90,
    };
    expect(useXpStore.getState().claimQuest(fakeCompletedQuest)).toBe(true);
    expect(useXpStore.getState().claimQuest(fakeCompletedQuest)).toBe(false);
    expect(useXpStore.getState().xpLedger[0]?.xp).toBe(90);

    const saved = useXpStore.getState().saveLyricQuote({
      trackId: 'tr1',
      title: 'Rental',
      artist: 'Juice WRLD',
      eraCode: 'DRFL',
      lines: ['Test iconic bar'],
      timestampMs: 42000,
      accentColor: '#f59e0b',
      aspect: 'square',
    });
    expect(saved.lines).toEqual(['Test iconic bar']);
    expect(useXpStore.getState().savedQuotes).toHaveLength(1);
    expect(useXpStore.getState().xpLedger[0]?.source).toBe('quote-card');
  });
});

describe('Major Update v2: Streak Shield, Prestige, Era Mastery, Vault Arena, Grail Brackets & Exports', () => {
  it('bridges single missed day with Weekly Streak Shield and tracks weekly shield availability', () => {
    const now = new Date(2026, 4, 15, 14, 0, 0); // 2026-05-15 (Friday)
    const dailyActivity = {
      '2026-05-15': { seconds: 600, plays: 3 },
      // 2026-05-14 missed
      '2026-05-13': { seconds: 900, plays: 4 },
      '2026-05-12': { seconds: 800, plays: 3 },
    };

    const unshielded = computeListeningStreaks(dailyActivity, now, []);
    expect(unshielded.currentStreak).toBe(1);

    const statusBefore = getStreakShieldStatus(dailyActivity, [], now);
    expect(statusBefore.availableThisWeek).toBe(true);
    expect(statusBefore.yesterdayKey).toBe('2026-05-14');
    expect(statusBefore.yesterdayNeedsShield).toBe(true);

    const shielded = computeListeningStreaks(dailyActivity, now, ['2026-05-14']);
    expect(shielded.currentStreak).toBe(4);
    expect(shielded.longestStreak).toBe(4);

    const statusAfter = getStreakShieldStatus(dailyActivity, ['2026-05-14'], now);
    expect(statusAfter.availableThisWeek).toBe(false);
    expect(statusAfter.usedDateThisWeek).toBe('2026-05-14');
  });

  it('computes Prestige multiplier, Session Combo, Seasonal Rank, 12-Era Mastery & Unlockables', () => {
    expect(computePrestigeMultiplier(0)).toBe(1);
    expect(computePrestigeMultiplier(3)).toBe(1.3);
    expect(computePrestigeMultiplier(10)).toBe(2);

    expect(computeSessionComboMultiplier(1)).toBe(1);
    expect(computeSessionComboMultiplier(3)).toBe(1.1);
    expect(computeSessionComboMultiplier(6)).toBe(1.2);
    expect(computeSessionComboMultiplier(12)).toBe(1.35);

    expect(xpRequiredForEraMasteryLevel(1)).toBe(0);
    expect(xpRequiredForEraMasteryLevel(10)).toBeGreaterThan(xpRequiredForEraMasteryLevel(5));

    const eraMastery = computeEraMasteryList({
      tracks: [
        makeTrack({ id: 'e1', eraCode: 'DRFL', isFavorite: true, rating: 5, hasSyncedLyrics: true }),
        makeTrack({ id: 'e2', eraCode: 'DRFL' }),
      ],
      eraSeconds: { DRFL: 18_000 },
      trackPlays: { e1: 25 },
      topGrailIds: ['e1'],
    });
    expect(eraMastery.length).toBeGreaterThanOrEqual(11);
    const drfl = eraMastery.find((e) => e.eraCode === 'DRFL');
    expect(drfl).toBeDefined();
    expect(drfl!.level).toBeGreaterThan(5);
    expect(drfl!.coveragePct).toBe(50);

    const seasonal = computeSeasonalRankInfo(
      { '2026-05-10': { seconds: 7200, plays: 20 } },
      new Date(2026, 4, 15)
    );
    expect(seasonal.seasonId).toBe('2026-Q2');
    expect(seasonal.seasonXp).toBeGreaterThan(500);
    expect(seasonal.daysRemaining).toBeGreaterThan(0);

    const newUnlocks = getNewlyUnlockedItemsBetweenLevels(4, 12, 0);
    expect(newUnlocks.some((u) => u.id === 'title-crate-digger')).toBe(true);
    expect(newUnlocks.some((u) => u.id === 'frame-cobalt')).toBe(true);
  });

  it('generates valid Vault Arena questions (Lyric Fill, Era Clash, Speed Blitz) and XP rewards', () => {
    const mkSong = (
      id: string,
      title: string,
      eraCode: string,
      eraName: string,
      status: 'released' | 'leaked',
      producer: string,
      recordedYear: number
    ) => ({
      id,
      catalogId: id,
      localTrackId: null,
      localFilePath: null,
      title,
      altTitles: [] as string[],
      status,
      eraCode,
      eraName,
      recordedYear,
      recordedDateText: String(recordedYear),
      previewedDateText: null,
      releasedDateText: null,
      producers: [producer],
      coverUrl: null,
      durationSec: 210,
      hasAudio: false,
      hasLyrics: true,
      notes: [] as string[],
      snippetCount: 0,
      url: null,
    });
    const sampleSongs = [
      mkSong('s1', 'Lucid Dreams', 'GBGR', 'GB&GR', 'released', 'Nick Mira', 2017),
      mkSong('s2', 'Rental', 'DRFL', 'DRFL', 'leaked', 'Seezyn', 2019),
      mkSong('s3', 'Righteous', 'LND', 'LND', 'released', 'Charlton', 2019),
      mkSong('s4', 'Autograph', '999', '999 EP', 'released', 'DT', 2017),
      mkSong('s5', 'Fine China', 'WOD', 'WOD', 'released', 'Wheezy', 2018),
      mkSong('s6', 'Way Too Many', 'OUT', 'Outsiders', 'leaked', 'Max Lord', 2019),
    ];

    const fill = buildLyricFillQuestion({
      song: sampleSongs[0]!,
      lyricLines: ['I still see your shadows inside my bedroom tonight'],
      rng: () => 0.25,
    });
    expect(fill).not.toBeNull();
    expect(fill!.options).toHaveLength(4);
    expect(fill!.options).toContain(fill!.answer);
    expect(fill!.maskedLine).toContain('______');

    const clashes = buildEraClashQuestions(sampleSongs, 4, () => 0.4);
    expect(clashes.length).toBeGreaterThanOrEqual(2);
    expect(clashes[0]!.songA.eraCode).not.toBe(clashes[0]!.songB.eraCode);

    const blitz = buildSpeedBlitzDeck(sampleSongs, 6, () => 0.3);
    expect(blitz.length).toBeGreaterThanOrEqual(4);
    expect(blitz[0]!.options).toHaveLength(4);
    expect(blitz[0]!.options).toContain(blitz[0]!.correctAnswer);

    expect(
      computeArenaXpReward({
        mode: 'speed-blitz',
        correctCount: 12,
        totalQuestions: 14,
        bestCombo: 8,
        score: 900,
        won: true,
      })
    ).toBeGreaterThan(50);
  });

  it('runs a complete 8-track Grail Tournament bracket with Undo and crowns a champion', () => {
    const pool = Array.from({ length: 8 }, (_, i) =>
      makeTrack({ id: `g${i + 1}`, title: `Grail ${i + 1}`, eraCode: 'DRFL' })
    );
    let bracket = createTournamentBracket(pool, 8, 'All Tracks', () => 0.1)!;
    expect(bracket).not.toBeNull();
    expect(bracket.rounds[0]?.matchups).toHaveLength(4);

    // Pick 1 winner then Undo
    const afterFirst = pickBracketWinner(bracket, 'A');
    expect(afterFirst.currentMatchupIndex).toBe(1);
    const undone = undoLastBracketPick(afterFirst);
    expect(undone.currentMatchupIndex).toBe(0);
    expect(undone.rounds[0]?.matchups[0]?.winnerId).toBeNull();

    // Play all 7 matches of an 8-track bracket
    bracket = undone;
    for (let step = 0; step < 7; step++) {
      bracket = pickBracketWinner(bracket, 'A');
    }
    expect(bracket.champion).not.toBeNull();
    expect(bracket.runnerUp).not.toBeNull();
    expect(bracket.champion!.id).not.toBe(bracket.runnerUp!.id);
  });

  it('builds RFC-4180 CSV and JSON stat exports cleanly', () => {
    expect(escapeCsvCell('Hello, "999"')).toBe('"Hello, ""999"""');
    const tracks = [makeTrack({ id: 'ex1', title: 'Lucid, "Dreams"', eraCode: 'GBGR', isFavorite: true })];
    const tracksCsv = buildTracksStatsCsv({
      tracks,
      trackPlays: { ex1: 7 },
      trackSeconds: { ex1: 1400 },
      topGrailIds: ['ex1'],
    });
    expect(tracksCsv.startsWith('\uFEFF')).toBe(true);
    expect(tracksCsv).toContain('"Lucid, ""Dreams"""');

    const achs = computeVaultAchievements(
      { totalSeconds: 1000, totalPlays: 5, trackPlays: { ex1: 5 }, eraSeconds: {}, producerPlays: {}, statusPlays: {}, dailyActivity: {}, verifiedPlayLog: [] },
      tracks
    );
    const achCsv = buildAchievementsCsv(achs);
    expect(achCsv.split('\r\n').length).toBe(achs.length + 1); // header + all achievements

    const summary = summarizeVaultAchievements(achs);
    const xpSummary = computeUnifiedXpSummary({
      stats: { totalSeconds: 1000, totalPlays: 5, dailyActivity: {} },
      tracks,
      playlists: [],
      achievementsEarnedPoints: summary.earnedPoints,
      dailyGoalMinutes: 30,
    });
    const json = buildVaultStatsJsonExport({
      collectorHandle: 'Test999',
      stats: { totalSeconds: 1000, totalPlays: 5, eraSeconds: {}, producerPlays: {}, statusPlays: {}, dailyActivity: {} },
      xpSummary,
      seasonalRank: computeSeasonalRankInfo({}),
      eraMastery: computeEraMasteryList({ tracks, eraSeconds: {}, trackPlays: {} }),
      achievementSummary: summary,
      achievements: achs,
      topGrailTitles: ['Lucid, "Dreams"'],
      savedTournaments: [],
      savedTierLists: [],
    });
    const parsed = JSON.parse(json) as { collectorHandle: string; trophies: { total: number } };
    expect(parsed.collectorHandle).toBe('Test999');
    expect(parsed.trophies.total).toBe(achs.length);
  });

  it('handles useXpStore v2 booster, shield, Arena/Bracket/TierList rewards, 6-pin cap, and silent-baseline notifications', () => {
    useXpStore.setState({
      hydrated: true,
      baselineInitialized: false,
      dailyBoosterLastDateKey: null,
      dailyBoosterExpiresAt: null,
      bonusBoosterXp: 0,
      streakShieldDates: [],
      pinnedAchievementIds: [],
      seenUnlockedAchievementIds: [],
      lastCelebratedLevel: null,
      liveXpToasts: [],
      trophyUnlockToasts: [],
      levelUpBanner: null,
      savedTournaments: [],
      savedTierLists: [],
      prestigeLevel: 0,
      prestigeHistory: [],
      xpLedger: [],
    });

    const today = new Date(2026, 4, 15, 10, 0, 0);
    expect(useXpStore.getState().activateDailyBooster(today)).toBe(true);
    expect(useXpStore.getState().activateDailyBooster(today)).toBe(false);

    const run = useXpStore.getState().recordArenaRun({
      mode: 'speed-blitz',
      won: true,
      score: 650,
      combo: 7,
      correctCount: 9,
      baseXp: 80,
    });
    expect(run.isNewHighScore).toBe(true);
    expect(run.earnedXp).toBeGreaterThanOrEqual(80);

    // 6-slot pinned achievement cap
    for (let i = 1; i <= 6; i++) {
      expect(useXpStore.getState().togglePinnedAchievement(`ach-${i}`)).toBe('pinned');
    }
    expect(useXpStore.getState().togglePinnedAchievement('ach-7')).toBe('full');
    expect(useXpStore.getState().togglePinnedAchievement('ach-1')).toBe('unpinned');

    // Silent baseline on first sync -> live trophy toast & level-up banner on second sync
    const baseAch = computeVaultAchievements(
      { totalSeconds: 1000, totalPlays: 1, trackPlays: {}, eraSeconds: {}, producerPlays: {}, statusPlays: {}, dailyActivity: {}, verifiedPlayLog: [] },
      []
    );
    useXpStore.getState().syncProgressionAndNotify(baseAch, computeLevelFromXp(0));
    expect(useXpStore.getState().baselineInitialized).toBe(true);
    expect(useXpStore.getState().trophyUnlockToasts).toHaveLength(0);
    expect(useXpStore.getState().levelUpBanner).toBeNull();

    const upgradedAch = computeVaultAchievements(
      { totalSeconds: 4000, totalPlays: 12, trackPlays: {}, eraSeconds: {}, producerPlays: {}, statusPlays: {}, dailyActivity: {}, verifiedPlayLog: [] },
      []
    );
    useXpStore.getState().syncProgressionAndNotify(upgradedAch, computeLevelFromXp(1500));
    expect(useXpStore.getState().trophyUnlockToasts.length).toBeGreaterThan(0);
    expect(useXpStore.getState().levelUpBanner).not.toBeNull();
    expect(useXpStore.getState().levelUpBanner?.toLevel).toBeGreaterThan(1);
  });
});

describe('Major Update v3 — Levels 2500, Prestige XX, Collector Perks, Producer Mastery, Weekly Bingo & Bar Finder', () => {
  it('supports continuous Level 1..2500 XP curve and Prestige I..XX scaling up to 3.00x', () => {
    expect(MAX_VAULT_LEVEL).toBe(2500);
    expect(MAX_PRESTIGE_LEVEL).toBe(20);
    expect(computePrestigeMultiplier(20)).toBe(3);
    expect(getPrestigeLevelRequirement(0)).toBe(100);
    expect(getPrestigeLevelRequirement(19)).toBeGreaterThan(1000);
    expect(getPrestigeLevelRequirement(20)).toBeNull();

    // Monotonicity across the Lv 999 -> 1000 -> 2500 boundary
    const xp999 = xpRequiredForLevel(999);
    const xp1000 = xpRequiredForLevel(1000);
    const xp2500 = xpRequiredForLevel(2500);
    expect(xp1000).toBeGreaterThan(xp999);
    expect(xp2500).toBeGreaterThan(xp1000);

    expect(computeLevelFromXp(xp999).level).toBe(999);
    expect(computeLevelFromXp(xp1000).level).toBe(1000);
    expect(computeLevelFromXp(xp2500 + 999_999).level).toBe(2500);
  });

  it('computes Collector Perk Tree point budgets and active passive modifiers', () => {
    expect(computeTotalPerkPoints(50, 2)).toBe(9); // 5 from level + 4 from prestige
    const ranks = {
      'extended-overdrive': 2,
      'reinforced-shield': 2,
      'trophy-gallery': 3,
      'mastery-scholar': 2,
    };
    expect(computeSpentPerkPoints(ranks)).toBe(2 + 4 + 3 + 2);
    const mods = computeActivePerkModifiers(ranks);
    expect(mods.overdriveDurationMin).toBe(50);
    expect(mods.weeklyShieldCharges).toBe(3);
    expect(mods.pinnedTrophySlots).toBe(9);
    expect(mods.masteryXpMult).toBe(1.2);
  });

  it('supports Era Mastery Lv 100 and Producer Mastery Lv 100 progression', () => {
    expect(ERA_MASTERY_MAX_LEVEL).toBe(100);
    expect(PRODUCER_MASTERY_MAX_LEVEL).toBe(100);
    expect(xpRequiredForEraMasteryLevel(100)).toBeGreaterThan(xpRequiredForEraMasteryLevel(50));
    expect(xpRequiredForProducerMasteryLevel(100)).toBeGreaterThan(xpRequiredForProducerMasteryLevel(50));

    const tracks = [
      makeTrack({
        id: 'pm1',
        title: 'Lucid Dreams',
        producers: [{ name: 'Nick Mira' }, { name: 'DT' }],
        isFavorite: true,
        rating: 5,
      }),
      makeTrack({
        id: 'pm2',
        title: 'Robbery',
        producers: [{ name: 'Nick Mira' }],
      }),
    ];
    const list = computeProducerMasteryList({
      tracks,
      trackPlays: { pm1: 30, pm2: 12 },
      trackSeconds: { pm1: 7200, pm2: 2400 },
      producerPlays: { 'Nick Mira': 42, DT: 30 },
      masteryXpMult: 1.2,
    });
    expect(list.length).toBe(2);
    expect(list[0]!.producerName).toBe('Nick Mira');
    expect(list[0]!.level).toBeGreaterThan(3);
    expect(list[0]!.ownedTracks).toBe(2);
    expect(list[0]!.coveragePct).toBe(100);
  });

  it('evaluates deterministic Weekly 5x5 Vault Bingo board and prioritizes unheard Daily Grail tracks', () => {
    const tUnheard = makeTrack({ id: 'g-unheard', title: 'Forgotten Cut', eraCode: 'JW3' });
    const tPlayed = makeTrack({ id: 'g-played', title: 'Top Cut', eraCode: 'DRFL' });

    const picked = selectDailyGrailTrack([tUnheard, tPlayed], { 'g-played': 40 }, '2026-12-27');
    expect(picked?.id).toBe('g-unheard');

    const now = new Date(2026, 11, 27, 15, 0, 0);
    const boardA = evaluateWeeklyVaultBingo({
      tracks: [tUnheard, tPlayed],
      verifiedPlayLog: [],
      dailyActivity: {},
      now,
    });
    const boardB = evaluateWeeklyVaultBingo({
      tracks: [tUnheard, tPlayed],
      verifiedPlayLog: [],
      dailyActivity: {},
      now,
    });
    expect(boardA.tiles).toHaveLength(25);
    expect(boardA.tiles[12]!.isFree).toBe(true);
    expect(boardA.tiles[12]!.completed).toBe(true);
    expect(boardA.lines).toHaveLength(12);
    expect(boardA.tiles.map((t) => t.id)).toEqual(boardB.tiles.map((t) => t.id));
  });

  it('extracts multi-hit Bar Finder results across phrase, all-words, rhyme modes and builds concordance', () => {
    const lrc = [
      '[00:10.00] I still see your shadows in my room',
      '[00:14.50] Cannot take back the love that I gave you',
      '[00:22.00] Dancing with my shadows underneath the moon',
      '[00:26.00] Pouring out my heartbreak in the midnight gloom',
    ].join('\n');

    const phraseHits = searchAllLyricsHits(lrc, 'shadows', 'phrase');
    expect(phraseHits).toHaveLength(2);
    expect(phraseHits[0]!.startMs).toBe(10000);
    expect(phraseHits[1]!.startMs).toBe(22000);

    const allWordHits = searchAllLyricsHits(lrc, 'moon shadows', 'all-words');
    expect(allWordHits).toHaveLength(1);
    expect(allWordHits[0]!.matchedLine).toContain('moon');

    const rhymeHits = searchAllLyricsHits(lrc, 'room', 'rhyme');
    expect(rhymeHits.length).toBeGreaterThanOrEqual(2); // room + gloom

    const concordance = computeLyricConcordance([{ trackId: 't1', rawLrc: lrc }], 10);
    expect(concordance.some((c) => c.word === 'shadows' && c.count === 2)).toBe(true);

    const segs = highlightBarQuerySegments('I still see your shadows in my room', 'shadows', 'phrase');
    expect(segs.some((s) => s.highlight && s.text.toLowerCase() === 'shadows')).toBe(true);
  });
});

describe('Expanded Non-Repeating Quests & Full Stats/Level/Quests Reset', () => {
  it('deals 72 unique Daily Quests across 24 consecutive days and 51 unique Weekly Challenges across 17 consecutive weeks with zero repeats', () => {
    expect(DAILY_QUEST_POOL_SIZE).toBe(72);
    expect(WEEKLY_QUEST_POOL_SIZE).toBe(51);

    // Pick a clean cycle start aligned to epoch day % 24 === 0
    const msPerDay = 86_400_000;
    const baseEpochDay = 20_592; // 20592 % 24 === 0
    const seenDailyTitles = new Set<string>();
    for (let offset = 0; offset < 24; offset++) {
      const dayDate = new Date((baseEpochDay + offset) * msPerDay + 12 * 3600 * 1000);
      const quests = computeActiveQuests({
        verifiedPlayLog: [],
        dailyActivity: {},
        dailyGoalMinutes: 30,
        now: dayDate,
      });
      const daily = quests.filter((q) => q.cadence === 'daily');
      expect(daily).toHaveLength(3);
      for (const q of daily) {
        expect(seenDailyTitles.has(q.title)).toBe(false);
        seenDailyTitles.add(q.title);
      }
    }
    expect(seenDailyTitles.size).toBe(72);

    // 17 consecutive ISO weeks aligned to a 17-week cycle boundary produce 51 unique titles with ZERO repeats
    const startMonday = new Date(2026, 0, 5, 12, 0, 0);
    let cycleStartDate = new Date(startMonday.getTime());
    for (let w = 0; w < 17; w++) {
      const candidate = new Date(startMonday.getTime() + w * 7 * msPerDay);
      const monUtc = Date.UTC(candidate.getFullYear(), candidate.getMonth(), candidate.getDate());
      const isoWeekIndex = Math.floor(monUtc / (7 * msPerDay));
      if (isoWeekIndex % 17 === 0) {
        cycleStartDate = candidate;
        break;
      }
    }

    const seenWeeklyTitles = new Set<string>();
    for (let w = 0; w < 17; w++) {
      const weekDate = new Date(cycleStartDate.getTime() + w * 7 * msPerDay);
      const quests = computeActiveQuests({
        verifiedPlayLog: [],
        dailyActivity: {},
        dailyGoalMinutes: 30,
        now: weekDate,
      });
      const weekly = quests.filter((q) => q.cadence === 'weekly');
      expect(weekly).toHaveLength(3);
      for (const q of weekly) {
        expect(seenWeeklyTitles.has(q.title)).toBe(false);
        seenWeeklyTitles.add(q.title);
      }
    }
    expect(seenWeeklyTitles.size).toBe(51);
  });

  it('resets listening stats, Vault Level (to LVL 1 / 0 XP), Vaultle stats, and completed/claimed quests while preserving saved collections', async () => {
    const now = new Date(2026, 4, 15, 15, 0, 0);
    const localTracks = [
      makeTrack({ id: 'rst-1', title: 'Rental', eraCode: 'DRFL', lossless: true, hasSyncedLyrics: true, isFavorite: true }),
      makeTrack({ id: 'rst-2', title: 'Lucid Dreams', eraCode: 'GBGR', lossless: true }),
    ];

    useStatsStore.setState({
      hydrated: true,
      totalSeconds: 18_000,
      totalPlays: 42,
      trackPlays: { 'rst-1': 30, 'rst-2': 12 },
      trackSeconds: { 'rst-1': 12_000, 'rst-2': 6_000 },
      eraSeconds: { DRFL: 12_000, GBGR: 6_000 },
      producerPlays: { 'Nick Mira': 42 },
      statusPlays: { leaked: 30, released: 12 },
      dailyActivity: { '2026-05-15': { seconds: 3600, plays: 10 } },
      recentTrackIds: ['rst-1', 'rst-2'],
      verifiedPlayLog: [
        { id: 'vp1', trackId: 'rst-1', title: 'Rental', artist: 'Juice WRLD', eraCode: 'DRFL', playedAt: now.getTime() - 10_000, durationSec: 220 },
      ],
    });

    useGamesStore.setState({
      dailyRecords: {
        'audio:2026-05-15': {
          mode: 'audio',
          dateKey: '2026-05-15',
          completedAt: now.getTime(),
          won: true,
          attemptsUsed: 1,
          maxAttempts: 5,
          guesses: [],
          targetSong: {
            id: 's1',
            catalogId: null,
            localTrackId: 'rst-1',
            title: 'Rental',
            altTitles: [],
            eraCode: 'DRFL',
            eraName: 'Death Race For Love',
            status: 'leaked',
            recordedDateText: null,
            previewedDateText: null,
            producers: [],
            coverUrl: null,
          },
          shareText: '999 Vaultle 1/5',
        },
      },
    });

    useXpStore.setState({
      hydrated: true,
      claimedQuestIds: { 'daily:2026-05-15:q1': { xp: 100, claimedAt: now.getTime(), title: 'Daily Rotation' } },
      xpLedger: [{ id: 'x1', timestamp: now.getTime(), source: 'quest', label: 'Daily Quest', xp: 200 }],
      prestigeLevel: 3,
      perkRanks: { 'extended-overdrive': 2 },
      bonusBoosterXp: 500,
      claimedBingoLines: { '2026-W20:row-0': { xp: 250, claimedAt: now.getTime(), label: 'Row 1' } },
      dailyGrailRolls: {
        '2026-05-15': {
          dateKey: '2026-05-15',
          trackId: 'rst-1',
          trackTitle: 'Rental',
          eraCode: 'DRFL',
          rolledAt: now.getTime() - 5000,
          completedAt: now.getTime() - 1000,
          xpAwarded: 180,
        },
      },
      savedQuotes: [
        {
          id: 'quote-keep',
          trackId: 'rst-1',
          title: 'Rental',
          artist: 'Juice WRLD',
          eraCode: 'DRFL',
          lines: ['Preserved quote'],
          timestampMs: 12_000,
          accentColor: '#f59e0b',
          aspect: 'square',
          createdAt: now.getTime() - 20_000,
        },
      ],
      topGrailIds: ['rst-1'],
    });

    // Compute passive baseline XP from remaining local tracks & preserved collections
    const passiveAch = computeVaultAchievements(
      {
        totalSeconds: 0,
        totalPlays: 0,
        trackPlays: {},
        eraSeconds: {},
        producerPlays: {},
        statusPlays: {},
        dailyActivity: {},
        verifiedPlayLog: [],
      },
      localTracks,
      { savedQuotesCount: 1, topGrailIds: ['rst-1'] }
    );
    const passiveSummary = computeUnifiedXpSummary({
      stats: { totalSeconds: 0, totalPlays: 0, dailyActivity: {} },
      tracks: localTracks,
      playlists: [],
      achievementsEarnedPoints: summarizeVaultAchievements(passiveAch).earnedPoints,
      dailyGoalMinutes: 30,
      savedQuotesCount: 1,
    });

    await useStatsStore.getState().resetStats({ passiveBaselineXp: passiveSummary.totalXp });

    // 1. Listening stats cleared
    expect(useStatsStore.getState().totalSeconds).toBe(0);
    expect(useStatsStore.getState().totalPlays).toBe(0);
    expect(useStatsStore.getState().verifiedPlayLog).toHaveLength(0);

    // 2. Games stats cleared
    expect(Object.keys(useGamesStore.getState().dailyRecords)).toHaveLength(0);

    // 3. XP profile & quests cleared, collections preserved
    const xpState = useXpStore.getState();
    expect(Object.keys(xpState.claimedQuestIds)).toHaveLength(0);
    expect(xpState.xpLedger).toHaveLength(0);
    expect(xpState.prestigeLevel).toBe(0);
    expect(Object.keys(xpState.perkRanks)).toHaveLength(0);
    expect(xpState.bonusBoosterXp).toBe(0);
    expect(xpState.xpResetBaseline).toBe(passiveSummary.totalXp);
    expect(xpState.progressionResetAt).not.toBeNull();
    expect(xpState.savedQuotes).toHaveLength(1);
    expect(xpState.topGrailIds).toEqual(['rst-1']);

    // 4. Unified XP drops cleanly to LVL 1 (0 XP)
    const afterSummary = computeUnifiedXpSummary({
      stats: { totalSeconds: 0, totalPlays: 0, dailyActivity: {} },
      tracks: localTracks,
      playlists: [],
      achievementsEarnedPoints: summarizeVaultAchievements(passiveAch).earnedPoints,
      dailyGoalMinutes: 30,
      savedQuotesCount: 1,
      xpResetBaseline: xpState.xpResetBaseline,
    });
    expect(afterSummary.totalXp).toBe(0);
    expect(afterSummary.levelInfo.level).toBe(1);

    // 5. Active quests all reset to 0 progress & unclaimed (even saved quote from earlier today is ignored after progressionResetAt)
    const postResetQuests = computeActiveQuests({
      verifiedPlayLog: [],
      dailyActivity: {},
      dailyGoalMinutes: 30,
      savedQuotes: xpState.savedQuotes,
      claimedQuestIds: xpState.claimedQuestIds,
      dailyGrailRolls: xpState.dailyGrailRolls,
      claimedBingoLines: xpState.claimedBingoLines,
      progressionResetAt: xpState.progressionResetAt,
      now,
    });
    expect(postResetQuests).toHaveLength(6);
    for (const q of postResetQuests) {
      expect(q.progress).toBe(0);
      expect(q.completed).toBe(false);
      expect(q.claimed).toBe(false);
    }
  });
});

describe('54-Tile Vault Bingo Tiers, Weekly Boss Milestone, Tape Deck DnD & Constellation Map', () => {
  it('deals a balanced 5x5 Bingo card (12 Easy, 8 Rare, 4 Grail + Free center) with howTo tooltips, tier-weighted line XP, and rotating Weekly Boss Milestone', () => {
    expect(BINGO_TILE_POOL_SIZE).toBe(54);
    expect(WEEKLY_BOSS_POOL_SIZE).toBe(16);

    const now = new Date(2026, 6, 8, 14, 0, 0);
    const board = evaluateWeeklyVaultBingo({
      tracks: [],
      verifiedPlayLog: [],
      dailyActivity: {},
      dailyRecords: {},
      arenaStats: {},
      savedQuotes: [],
      customMixtapes: [],
      dailyGrailRolls: {},
      barFinderSearches: 0,
      ambientMinutes: 0,
      ambientSessionsStarted: 0,
      claimedBingoLines: {},
      claimedBossWeeks: {},
      bingoBlackoutWeeks: [],
      questBingoXpMult: 1,
      now,
    });

    expect(board.tiles).toHaveLength(25);
    expect(board.tiles[12]!.isFree).toBe(true);

    let easyCount = 0;
    let rareCount = 0;
    let grailCount = 0;
    for (const tile of board.tiles) {
      expect(tile.howTo.trim().length).toBeGreaterThan(15);
      if (tile.isFree) continue;
      if (tile.tier === 'easy') easyCount++;
      else if (tile.tier === 'rare') rareCount++;
      else if (tile.tier === 'grail') grailCount++;
    }
    expect(easyCount).toBe(12);
    expect(rareCount).toBe(8);
    expect(grailCount).toBe(4);

    // Every line has tier-weighted XP >= BINGO_LINE_BASE_XP
    expect(board.lines).toHaveLength(12);
    for (const line of board.lines) {
      expect(line.xpReward).toBeGreaterThanOrEqual(BINGO_LINE_BASE_XP);
      expect(line.xpReward).toBe(
        BINGO_LINE_BASE_XP + line.rareCount * 25 + line.grailCount * 50
      );
    }

    // Weekly Boss Milestone is worth at least 1,050 XP and has 2-3 sub-objectives
    expect(board.bossMilestone.xpReward).toBeGreaterThanOrEqual(WEEKLY_BOSS_BASE_XP);
    expect(board.bossMilestone.objectives.length).toBeGreaterThanOrEqual(2);

    // Claiming Weekly Boss persists in useXpStore and clears on resetXpProfile
    useXpStore.getState().resetXpProfile({ baselinePassiveXp: 0 });
    const claimed = useXpStore.getState().claimWeeklyBoss(
      board.bossMilestone.weekKey,
      board.bossMilestone.title,
      board.bossMilestone.xpReward
    );
    expect(claimed).toBe(true);
    expect(useXpStore.getState().claimedBossWeeks?.[board.bossMilestone.weekKey]?.xp).toBe(
      board.bossMilestone.xpReward
    );

    // Unified XP summary includes Weekly Boss XP
    const withBossXp = computeUnifiedXpSummary({
      stats: { totalSeconds: 0, totalPlays: 0, dailyActivity: {} },
      tracks: [],
      playlists: [],
      achievementsEarnedPoints: 0,
      dailyGoalMinutes: 30,
      claimedBossWeeks: useXpStore.getState().claimedBossWeeks,
    });
    expect(withBossXp.totalXp).toBeGreaterThanOrEqual(board.bossMilestone.xpReward);

    // Full reset clears claimedBossWeeks cleanly
    useXpStore.getState().resetXpProfile({ baselinePassiveXp: 0 });
    expect(Object.keys(useXpStore.getState().claimedBossWeeks ?? {})).toHaveLength(0);
  });

  it('reorders mixtape tracks via drag-and-drop while keeping Side B split boundaries intact', () => {
    const base = ['a', 'b', 'c', 'd', 'e', 'f'];
    // Move within Side A (split at index 3 -> 'd')
    const r1 = reorderMixtapeTracks(base, 3, 0, 2);
    expect(r1.trackIds).toEqual(['b', 'c', 'a', 'd', 'e', 'f']);
    expect(r1.sideBSplitIndex).toBe(3);

    // Drag from Side A (idx 1 = 'b') into Side B (idx 4) -> Side B still starts at 'd' (now idx 2)
    const r2 = reorderMixtapeTracks(base, 3, 1, 4);
    expect(r2.trackIds).toEqual(['a', 'c', 'd', 'e', 'b', 'f']);
    expect(r2.sideBSplitIndex).toBe(2);
    expect(r2.trackIds[r2.sideBSplitIndex!]).toBe('d');

    // Drag from Side B (idx 4 = 'e') into Side A (idx 1) -> Side B shifts to idx 4 ('d')
    const r3 = reorderMixtapeTracks(base, 3, 4, 1);
    expect(r3.trackIds).toEqual(['a', 'e', 'b', 'c', 'd', 'f']);
    expect(r3.sideBSplitIndex).toBe(4);
    expect(r3.trackIds[r3.sideBSplitIndex!]).toBe('d');
  });

  it('builds a deterministic Era & Producer Constellation graph with 12 eras, producer satellites, and status lenses', () => {
    const localTracks = [
      makeTrack({
        id: 'c1',
        title: 'Lucid Dreams',
        eraCode: 'GB&GR',
        status: 'released',
        producers: [{ name: 'Nick Mira' }],
      }),
      makeTrack({
        id: 'c2',
        title: 'Rental',
        eraCode: 'DRFL',
        status: 'leaked',
        producers: [{ name: 'Seezyn' }],
      }),
    ];
    const catalog = [
      {
        id: 'cat-1',
        title: 'Lucid Dreams',
        url: 'https://juicewrld.io/song/1',
        status: 'released' as const,
        era: 'GBGR',
        project: 'GB&GR',
        family: null,
        versionLabel: null,
        dates: { recorded: null, previewed: null, released: null, surfaced: null },
        duration: null,
        cover: null,
        hasAudio: true,
        hasLyrics: true,
      },
      {
        id: 'cat-2',
        title: 'Cavalier',
        url: 'https://juicewrld.io/song/2',
        status: 'unsurfaced' as const,
        era: 'DRFL',
        project: null,
        family: null,
        versionLabel: null,
        dates: { recorded: null, previewed: null, released: null, surfaced: null },
        duration: null,
        cover: null,
        hasAudio: false,
        hasLyrics: false,
      },
    ];
    const completion = computeVaultCompletion(localTracks, catalog);

    const allGraph = buildVaultConstellationGraph({
      completion,
      tracks: localTracks,
      trackPlays: { c1: 5 },
      lens: 'all',
    });
    const eraNodes = allGraph.nodes.filter((n) => n.kind === 'era');
    const prodNodes = allGraph.nodes.filter((n) => n.kind === 'producer');
    expect(eraNodes).toHaveLength(12);
    expect(prodNodes.length).toBeGreaterThanOrEqual(8);
    expect(allGraph.edges.some((e) => e.kind === 'timeline')).toBe(true);
    expect(allGraph.edges.some((e) => e.kind === 'era-producer')).toBe(true);

    // Unheard count for DRFL should be 1 (c2 has 0 plays), GBGR should be 0 (c1 has 5 plays)
    const drflNode = eraNodes.find((n) => n.eraCode === 'DRFL');
    const gbgrNode = eraNodes.find((n) => n.eraCode === 'GBGR');
    expect(drflNode?.unheardCount).toBe(1);
    expect(gbgrNode?.unheardCount).toBe(0);

    // Unsurfaced lens highlights DRFL (1 unsurfaced grail) and dims GBGR (0 unsurfaced)
    const unsurfacedGraph = buildVaultConstellationGraph({
      completion,
      tracks: localTracks,
      trackPlays: { c1: 5 },
      lens: 'unsurfaced',
    });
    expect(unsurfacedGraph.nodes.find((n) => n.eraCode === 'DRFL')?.lensActive).toBe(true);
    expect(unsurfacedGraph.nodes.find((n) => n.eraCode === 'GBGR')?.lensActive).toBe(false);
  });
});

describe('Electron Storage allowlist & Vault Backup B-01 / B-02 safeguards', () => {
  it('accepts xp-profile in readJsonStore/writeJsonStore, rejects unknown keys, and handles older backups lacking xp-profile', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-storage-test-'));
    try {
      setStorageRootDir(tmpDir);

      const sampleProfile = {
        version: 3,
        collectorHandle: 'Vault999',
        claimedQuestIds: { 'daily-spins-1': 1700000000000 },
        bonusBoosterXp: 250,
      };
      await writeJsonStore('xp-profile', sampleProfile);
      const loaded = await readJsonStore<typeof sampleProfile | null>('xp-profile', null);
      expect(loaded).toEqual(sampleProfile);

      // Unknown / legacy top-level keys must be rejected
      await expect(readJsonStore('theme', null)).rejects.toThrow(/Invalid store name/i);
      await expect(readJsonStore('karaoke', null)).rejects.toThrow(/Invalid store name/i);
      await expect(writeJsonStore('unknown-store-key', {})).rejects.toThrow(/Invalid store name/i);

      // Full backup export includes xp-profile
      const exported = await exportFullBackup();
      expect(exported.stores['xp-profile']).toEqual(sampleProfile);

      // Older backup lacking xp-profile restores safely without throwing and falls back cleanly
      const legacyRestore = await restoreFullBackup({
        app: '999-vault-linux',
        version: 1,
        exportedAt: Date.now(),
        stores: {
          settings: { general: { compactMode: true } },
        },
        lyrics: {},
      });
      expect(legacyRestore.ok).toBe(true);
      expect(legacyRestore.storesRestored).toBe(1);
      const afterLegacy = await readJsonStore<Record<string, unknown> | null>('xp-profile', null);
      expect(afterLegacy).toBeNull();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('merges nested settings.theme and settings.karaoke, folds legacy flat top-level keys, and handles missing or present xp-profile', () => {
    // 1. Legacy backup with flat top-level theme & karaoke and NO xp-profile
    const legacyIncoming = {
      app: '999-vault-linux',
      version: 1,
      exportedAt: 1700000000000,
      stores: {
        settings: {
          general: { language: 'en' },
          theme: undefined,
        },
        theme: { presetId: 'gbgr-neon', customAccent: '#ff2a85' },
        karaoke: { fontSize: 34, showRomaji: false },
      },
      lyrics: {},
    };

    const legacyPreview = inspectBackupBundle(legacyIncoming);
    expect(legacyPreview.valid).toBe(true);
    expect(legacyPreview.hasXpProfile).toBe(false);

    const localXp = { version: 3, collectorHandle: 'Local999', claimedQuestIds: { qLocal: 1 } };
    const mergedFromLegacy = mergeBackupBundle(
      {
        settings: {
          general: { compactMode: true },
          audio: { crossfadeSec: 4 },
          eq: { enabled: true, bands: [0, 1, 0], customPresets: [{ id: 'p-local' }], deviceProfiles: [] },
          shortcuts: { playPause: 'Space' },
          vocalCleaner: { enabled: true, level: 'studio' },
          theme: { presetId: 'obsidian-gold' },
          karaoke: { fontSize: 28 },
        },
        'xp-profile': localXp,
      },
      legacyPreview.bundle!
    );

    const mergedSettings = mergedFromLegacy.stores.settings as Record<string, Record<string, unknown>>;
    expect(mergedSettings.theme).toEqual({
      presetId: 'obsidian-gold',
      customAccent: '#ff2a85',
    });
    expect(mergedSettings.karaoke).toEqual({
      fontSize: 28,
      showRomaji: false,
    });
    // Sibling keys inside settings must not be clobbered
    expect(mergedSettings.general).toEqual({ compactMode: true });
    expect(mergedSettings.audio).toEqual({ crossfadeSec: 4 });
    expect(mergedSettings.eq?.enabled).toBe(true);
    expect(mergedSettings.shortcuts).toEqual({ playPause: 'Space' });
    expect(mergedSettings.vocalCleaner).toEqual({ enabled: true, level: 'studio' });
    // Non-allowlisted top-level keys must not leak into merged output
    expect('theme' in mergedFromLegacy.stores).toBe(false);
    expect('karaoke' in mergedFromLegacy.stores).toBe(false);
    // Local xp-profile preserved intact when older backup lacks it
    expect(mergedFromLegacy.stores['xp-profile']).toEqual(localXp);

    // 2. Modern backup with nested settings.theme/karaoke and xp-profile
    const modernIncoming = {
      app: '999-vault-linux',
      version: 1,
      exportedAt: 1700000100000,
      stores: {
        settings: {
          general: { folderWatcherEnabled: true },
          audio: { normalizeLoudness: true },
          eq: { customPresets: [{ id: 'p-backup' }], deviceProfiles: [] },
          shortcuts: { nextTrack: 'ArrowRight' },
          vocalCleaner: { enabled: false, level: 'light' },
          theme: { presetId: 'drfl-crimson', glassBlur: 18 },
          karaoke: { lyricAlign: 'center', glowEnabled: true },
        },
        'xp-profile': {
          version: 3,
          collectorHandle: 'Backup999',
          claimedQuestIds: { qBackup: 2 },
        },
      },
      lyrics: {},
    };

    const modernPreview = inspectBackupBundle(modernIncoming);
    expect(modernPreview.valid).toBe(true);
    expect(modernPreview.hasXpProfile).toBe(true);

    const mergedModern = mergeBackupBundle(
      {
        settings: {
          general: { compactMode: false },
          audio: { crossfadeSec: 6 },
          eq: { enabled: true, customPresets: [{ id: 'p-local' }], deviceProfiles: [] },
          shortcuts: { playPause: 'Space' },
          vocalCleaner: { enabled: true, level: 'ultra' },
          theme: { presetId: 'obsidian-gold' },
          karaoke: { lyricAlign: 'left' },
        },
        'xp-profile': localXp,
      },
      modernPreview.bundle!
    );

    const modernSettings = mergedModern.stores.settings as Record<string, Record<string, unknown>>;
    expect(modernSettings.theme).toEqual({ presetId: 'obsidian-gold', glassBlur: 18 });
    expect(modernSettings.karaoke).toEqual({ lyricAlign: 'left', glowEnabled: true });
    expect(modernSettings.general).toEqual({ compactMode: false });
    expect(modernSettings.audio).toEqual({ crossfadeSec: 6 });
    expect(((modernSettings.eq?.customPresets as Array<{ id: string }>) ?? []).map((p) => p.id).sort()).toEqual([
      'p-backup',
      'p-local',
    ]);
    expect(modernSettings.shortcuts).toEqual({ playPause: 'Space' });
    expect(modernSettings.vocalCleaner).toEqual({ enabled: true, level: 'ultra' });
    expect(mergedModern.stores['xp-profile']).toEqual({
      version: 3,
      collectorHandle: 'Local999',
      claimedQuestIds: { qBackup: 2, qLocal: 1 },
    });
  });
});

describe('Audio Pipeline DSP Bypass, Headroom, Soft Ceiling & Sink Routing (Linux PipeWire Stability)', () => {
  it('sanitizes missing, NaN, Infinity, and extreme ReplayGain tags safely', () => {
    expect(sanitizeLoudnessGainDb(undefined, true)).toBe(0);
    expect(sanitizeLoudnessGainDb(null, true)).toBe(0);
    expect(sanitizeLoudnessGainDb(Number.NaN, true)).toBe(0);
    expect(sanitizeLoudnessGainDb(Number.POSITIVE_INFINITY, true)).toBe(0);
    expect(sanitizeLoudnessGainDb(Number.NEGATIVE_INFINITY, true)).toBe(0);
    expect(sanitizeLoudnessGainDb(24, true)).toBe(6);
    expect(sanitizeLoudnessGainDb(-30, true)).toBe(-12);
    expect(sanitizeLoudnessGainDb(-4.5, true)).toBe(-4.5);
    expect(sanitizeLoudnessGainDb(-4.5, false)).toBe(0);
    expect(computeLoudnessGainLinear(Number.NaN, true)).toBe(1);
    expect(computeLoudnessGainLinear(-6, true)).toBeCloseTo(dbToLinear(-6), 5);
  });

  it('preserves preamp headroom (-5 dB) even when 10-band EQ is bypassed and trims heavy positive EQ boosts', () => {
    const bypassedWithPreamp = {
      enabled: false,
      preampDb: -5,
      bandsDb: [6, 5, 4, 0, 0, 0, 0, 0, 0, 0],
      bassBoostDb: 4,
      limiterEnabled: true,
    };
    expect(isEqFlatOrBypassed(bypassedWithPreamp)).toBe(true);
    expect(computeEffectivePreampDb(bypassedWithPreamp)).toBe(-5);
    expect(computeEffectivePreampLinear(bypassedWithPreamp)).toBeCloseTo(Math.pow(10, -5 / 20), 5);

    const flatEnabled = {
      enabled: true,
      preampDb: -3,
      bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      bassBoostDb: 0,
      limiterEnabled: true,
    };
    expect(isEqFlatOrBypassed(flatEnabled)).toBe(true);
    expect(computeEffectivePreampDb(flatEnabled)).toBe(-3);

    const heavyBoostWithLimiter = {
      enabled: true,
      preampDb: 0,
      bandsDb: [7.5, 7, 4.5, 0, 0, 0, 0, 0, 0, 0],
      bassBoostDb: 5,
      limiterEnabled: true,
    };
    expect(isEqFlatOrBypassed(heavyBoostWithLimiter)).toBe(false);
    // Automatic peak-safety trim pulls preamp down below 0 dB when heavy boosts would clip
    expect(computeEffectivePreampDb(heavyBoostWithLimiter)).toBeLessThan(-3);
  });

  it('builds a zero-makeup-gain, C1-continuous soft-knee ceiling curve strictly bounded below 0 dBFS', () => {
    const curve = createSoftCeilingCurve(4097);
    expect(curve.length).toBe(4097);
    const mid = (curve.length - 1) / 2;
    // Exact zero DC offset
    expect(curve[mid]).toBe(0);

    // Unity gain (zero coloration / zero automatic makeup gain) below -2 dBFS (~0.794)
    const idxHalf = Math.round(((0.5 + 1) / 2) * (curve.length - 1));
    const xHalf = (idxHalf * 2) / (curve.length - 1) - 1;
    expect(curve[idxHalf]).toBeCloseTo(xHalf, 6);

    // Strictly monotonic and bounded below -0.3 dBFS (~0.9661) across entire [-1, 1] domain
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i]!).toBeGreaterThanOrEqual(curve[i - 1]!);
      expect(Math.abs(curve[i]!)).toBeLessThan(0.97);
    }
    expect(curve[curve.length - 1]!).toBeGreaterThan(0.9);
    expect(curve[0]!).toBeLessThan(-0.9);
  });

  it('normalizes, deduplicates, and recovers missing PipeWire output sinks without rebind loops', () => {
    expect(normalizeSinkId('')).toBe('');
    expect(normalizeSinkId('default')).toBe('');
    expect(normalizeSinkId('  alsa_output.pci  ')).toBe('alsa_output.pci');

    // Initial default '' does not trigger a redundant sink switch
    expect(shouldApplySinkSwitch(null, '')).toBe(false);
    expect(shouldApplySinkSwitch(null, 'default')).toBe(false);
    expect(shouldApplySinkSwitch(null, 'usb-dac-1')).toBe(true);
    expect(shouldApplySinkSwitch('usb-dac-1', 'usb-dac-1')).toBe(false);
    expect(shouldApplySinkSwitch('usb-dac-1', 'default')).toBe(true);

    // Missing saved sink falls back cleanly to system default ''
    expect(resolveTargetSinkId('usb-dac-1', ['default', 'usb-dac-1'])).toEqual({
      targetSinkId: 'usb-dac-1',
      fellBackToDefault: false,
    });
    expect(resolveTargetSinkId('usb-dac-1', ['default', 'hdmi-out'])).toEqual({
      targetSinkId: '',
      fellBackToDefault: true,
    });

    // Stable devicechange deduplication signature
    expect(createDeviceSignature('default', 'Headphones (PipeWire)')).toBe(
      createDeviceSignature('', '  headphones (pipewire)  ')
    );
  });

  it('skips stop-the-world V8 gc() during renderer memory sweep when skipGc is true', () => {
    const gcSpy = vi.fn();
    const prevGc = (globalThis as { gc?: () => void }).gc;
    (globalThis as { gc?: () => void }).gc = gcSpy;
    try {
      runRendererMemorySweep(false, true);
      expect(gcSpy).not.toHaveBeenCalled();

      runRendererMemorySweep(false, false);
      expect(gcSpy).toHaveBeenCalledTimes(1);
    } finally {
      (globalThis as { gc?: () => void }).gc = prevGc;
    }
  });
});

describe('AI Stems Warm Worker, Throttling & Diagnostics', () => {
  it('resolves inference configs and warm worker reuse keys deterministically', () => {
    const fastGpu = resolveSeparatorInferenceConfig('fast', true, false);
    expect(fastGpu).toEqual({ batchSize: 4, overlap: 2, segmentSize: 256, autocast: true });

    const safeGpu = resolveSeparatorInferenceConfig('balanced', true, true);
    expect(safeGpu).toEqual({ batchSize: 1, overlap: 4, segmentSize: 256, autocast: false });

    const cpuStudio = resolveSeparatorInferenceConfig('studio', false, false);
    expect(cpuStudio).toEqual({ batchSize: 1, overlap: 4, segmentSize: 256, autocast: false });

    const keyA = buildWarmWorkerKey({
      modelFilename: DEFAULT_STEM_MODEL,
      performanceMode: 'fast',
      useGpu: true,
      conservativeGpu: false,
    });
    const keySame = buildWarmWorkerKey({
      modelFilename: DEFAULT_STEM_MODEL,
      performanceMode: 'fast',
      useGpu: true,
      conservativeGpu: false,
    });
    const keyDifferentMode = buildWarmWorkerKey({
      modelFilename: DEFAULT_STEM_MODEL,
      performanceMode: 'studio',
      useGpu: true,
      conservativeGpu: false,
    });
    const keyCpu = buildWarmWorkerKey({
      modelFilename: DEFAULT_STEM_MODEL,
      performanceMode: 'fast',
      useGpu: false,
      conservativeGpu: false,
    });

    expect(shouldReuseWarmWorker(keyA, keySame, true)).toBe(true);
    expect(shouldReuseWarmWorker(keyA, keySame, false)).toBe(false);
    expect(shouldReuseWarmWorker(keyA, keyDifferentMode, true)).toBe(false);
    expect(shouldReuseWarmWorker(keyA, keyCpu, true)).toBe(false);
    expect(shouldReuseWarmWorker(null, keyA, true)).toBe(false);
  });

  it('builds normalized execution diagnostics and structured single-line logs for GPU and CPU fallback', () => {
    const gpuDiag = buildExecutionDiagnostics({
      device: 'rocm',
      provider: 'ROCm 7.2',
      model: DEFAULT_STEM_MODEL,
      performanceMode: 'fast',
      config: resolveSeparatorInferenceConfig('fast', true, false),
      warmWorkerReused: true,
      elapsedMs: 11240.6,
      modelLoadMs: 0,
      inferenceMs: 10980.2,
      fallbackReason: null,
    });
    expect(gpuDiag.elapsedMs).toBe(11241);
    expect(gpuDiag.modelLoadMs).toBe(0);
    expect(gpuDiag.inferenceMs).toBe(10980);
    expect(gpuDiag.warmWorkerReused).toBe(true);
    expect(gpuDiag.fallbackReason).toBeNull();

    const gpuLog = formatDiagnosticsLogLine('separate', gpuDiag);
    expect(gpuLog).toContain('kind=separate');
    expect(gpuLog).toContain('device=rocm');
    expect(gpuLog).toContain('warm=1');
    expect(gpuLog).toContain('fallback="none"');

    const cpuFallbackDiag = buildExecutionDiagnostics({
      device: 'cpu',
      provider: 'PyTorch CPU',
      model: DEFAULT_STEM_MODEL,
      performanceMode: 'fast',
      config: resolveSeparatorInferenceConfig('fast', false, false),
      warmWorkerReused: false,
      elapsedMs: -5,
      fallbackReason: 'ROCm 6.4 (missing gfx1200 kernels — ROCm 7.2 required)',
    });
    expect(cpuFallbackDiag.elapsedMs).toBe(0);
    expect(cpuFallbackDiag.fallbackReason).toContain('gfx1200');
    const cpuLog = formatDiagnosticsLogLine('dereverb', cpuFallbackDiag);
    expect(cpuLog).toContain('kind=dereverb');
    expect(cpuLog).toContain('device=cpu');
    expect(cpuLog).toContain('gfx1200');
  });

  it('throttles rapid intermediate progress bursts while emitting transitions and terminal states immediately', () => {
    let now = 1000;
    const emitted: Array<{ status: string; pct: number; stage: string }> = [];
    const throttler = createJobProgressThrottler(
      (p) => emitted.push({ status: p.status, pct: p.pct, stage: p.stage }),
      120,
      () => now
    );

    throttler.emit({ trackId: 't1', status: 'loading-model', pct: 4, stage: 'Loading...' });
    now = 1020;
    throttler.emit({ trackId: 't1', status: 'separating', pct: 15, stage: 'Separating...' });
    now = 1050;
    throttler.emit({ trackId: 't1', status: 'separating', pct: 20, stage: 'Separating...' });
    now = 1090;
    throttler.emit({ trackId: 't1', status: 'separating', pct: 32, stage: 'Separating...' });
    expect(emitted).toHaveLength(2);

    now = 1160;
    throttler.emit({ trackId: 't1', status: 'separating', pct: 45, stage: 'Separating...' });
    expect(emitted).toHaveLength(3);
    expect(emitted[2]?.pct).toBe(45);

    now = 1180;
    throttler.emit({ trackId: 't1', status: 'separating', pct: 58, stage: 'Separating...' });
    expect(emitted).toHaveLength(3);
    throttler.flush();
    expect(emitted).toHaveLength(4);
    expect(emitted[3]?.pct).toBe(58);

    now = 1185;
    throttler.emit({ trackId: 't1', status: 'ready', pct: 100, stage: 'Done' });
    expect(emitted).toHaveLength(5);
    expect(emitted[4]?.status).toBe('ready');
  });

  it('parses warm worker framed JSON lines and validates safe stdin-JSON worker script', () => {
    expect(parseWarmWorkerJsonLine('INFO: Loading model...')).toBeNull();
    expect(parseWarmWorkerJsonLine(`${WARM_WORKER_JSON_PREFIX}not-json`)).toBeNull();

    const ready = parseWarmWorkerJsonLine(`${WARM_WORKER_JSON_PREFIX}{"type":"ready"}`);
    expect(ready).toEqual({ type: 'ready' });

    const jobRes = parseWarmWorkerJsonLine(
      `noisy prefix ${WARM_WORKER_JSON_PREFIX}{"type":"job_result","job_id":"j1","ok":true,"warm_reused":true,"model_load_ms":0,"inference_ms":4200}`
    );
    expect(jobRes?.type).toBe('job_result');
    expect(jobRes?.ok).toBe(true);
    expect(jobRes?.warm_reused).toBe(true);
    expect(jobRes?.inference_ms).toBe(4200);

    const script = buildWarmWorkerScript();
    expect(script).toContain('for raw_line in sys.stdin:');
    expect(script).toContain('cmd == "shutdown"');
    expect(script).toContain('torch.cuda.empty_cache()');
    expect(script).toContain('mi.output_dir = output_dir');
    expect(script).not.toContain('shell=True');
  });

  it('hashes non-ASCII and special-character lossless paths safely and deterministically', () => {
    const specialPath = '/music/Juice WRLD — "Rental" (Studio Session #1 & $999) [24-bit 48kHz] ąćęłńóśźż.wav';
    const h1 = computeStemTrackHash(specialPath, 98_765_432, 1_700_000_000_000, DEFAULT_STEM_MODEL, 'fast');
    const h2 = computeStemTrackHash(specialPath, 98_765_432, 1_700_000_000_000, DEFAULT_STEM_MODEL, 'fast');
    const hStudio = computeStemTrackHash(specialPath, 98_765_432, 1_700_000_000_000, DEFAULT_STEM_MODEL, 'studio');
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[a-f0-9]{20}$/);
    expect(h1).not.toBe(hStudio);
  });
});

describe('Era mapping: What Is Love? (WIL 2015) vs JUICED UP THE EP (JUTE 2016)', () => {
  it('maps Lost My Mind (Freestyle) from What Is Love? (February 10, 2015) to WIL even when upstream tags JUTE', () => {
    const resolved = resolveCanonicalEra({
      eraCode: 'JUTE',
      eraName: 'JUICED UP THE EP (JUTE)',
      projectName: 'What Is Love?',
      album: 'What Is Love?',
      artist: 'JuiceTheKidd',
      title: 'Lost My Mind (Freestyle)',
      releasedDate: 'February 10, 2015',
    });
    expect(resolved.eraCode).toBe('WIL');
    expect(resolved.eraName).toBe('What Is Love?');
  });

  it('maps early 2015 JuiceTheKidd tracks by date to WIL without collapsing into JUTE', () => {
    const resolved = resolveCanonicalEra({
      eraCode: 'JUTE',
      artist: 'JuiceTheKidd',
      title: 'Too Smooth',
      releasedDate: '2015-04-12',
    });
    expect(resolved.eraCode).toBe('WIL');
    expect(resolved.eraName).toBe('What Is Love?');
  });

  it('keeps genuine JUICED UP THE EP (2016) tracks mapped to JUTE', () => {
    const resolved = resolveCanonicalEra({
      eraCode: 'JUTE',
      projectName: 'JUICED UP THE EP',
      artist: 'JuiceTheKidd',
      title: 'Runaway Freestyle',
      releasedDate: 'January 31, 2016',
    });
    expect(resolved.eraCode).toBe('JUTE');
    expect(resolved.eraName).toBe('JUICED UP THE EP');
  });

  it('keeps WIL (2015) and JUTE (2016) distinct in the Vault Constellation graph with timeline markers and top producers', () => {
    const makeTrack = (overrides: Partial<AudioTrack>): AudioTrack => ({
      id: 't-1',
      filePath: '/music/test.mp3',
      fileName: 'test.mp3',
      folderPath: '/music',
      title: 'Test',
      artist: 'JuiceTheKidd',
      album: '',
      year: null,
      duration: 180,
      codec: 'mp3',
      bitrate: 320,
      sampleRate: 44100,
      channels: 2,
      lossless: false,
      fileSize: 1_000_000,
      mtimeMs: 1,
      embeddedCoverKey: null,
      customCoverKey: null,
      customCoverUrl: null,
      coverCandidates: [],
      lrcPath: null,
      hasSyncedLyrics: false,
      juicewrldId: null,
      juicewrldUrl: null,
      eraCode: null,
      eraName: null,
      projectName: null,
      status: 'released',
      statusLabel: 'Released',
      altTitles: [],
      producers: [],
      engineers: [],
      recordedDate: null,
      releasedDate: null,
      surfacedDate: null,
      bpm: null,
      musicalKey: null,
      quality: 'CDQ',
      location: null,
      notes: [],
      timestampNotes: [],
      snippetCount: 0,
      customSnippets: [],
      autoTaggedAt: null,
      addedAt: 1,
      playCount: 0,
      lastPlayedAt: null,
      ...overrides,
    });

    const localTracks: AudioTrack[] = [
      makeTrack({
        id: 'wil-1',
        title: 'Lost My Mind (Freestyle)',
        album: 'What Is Love?',
        projectName: 'What Is Love?',
        eraCode: 'JUTE',
        releasedDate: 'February 10, 2015',
        producers: [{ name: 'Nick Mira', slug: 'nick-mira' }],
      }),
      makeTrack({
        id: 'jute-1',
        title: 'JUICED UP',
        album: 'JUICED UP THE EP',
        projectName: 'JUICED UP THE EP',
        eraCode: 'JUTE',
        releasedDate: 'January 31, 2016',
        producers: [{ name: 'Sidepce', slug: 'sidepce' }],
      }),
    ];
    const completion = computeVaultCompletion(localTracks, []);
    const graph = buildVaultConstellationGraph({
      completion,
      tracks: localTracks,
      trackPlays: {},
      lens: 'all',
    });

    const wilStar = graph.nodes.find((n) => n.kind === 'era' && n.eraCode === 'WIL');
    const juteStar = graph.nodes.find((n) => n.kind === 'era' && n.eraCode === 'JUTE');
    expect(wilStar).toBeDefined();
    expect(juteStar).toBeDefined();
    expect(wilStar?.yearTag).toBe('2015');
    expect(juteStar?.yearTag).toBe('2016');
    expect(wilStar?.localCount).toBe(1);
    expect(juteStar?.localCount).toBe(1);
    expect(wilStar?.notableTracks[0]?.title).toBe('Lost My Mind (Freestyle)');
    expect(wilStar?.topProducers[0]?.name).toBe('Nick Mira');
    expect(graph.timelineMarkers.length).toBeGreaterThanOrEqual(5);
  });
});

describe('Tape Deck version & variant badge extraction', () => {
  it('extracts exact decimal versions and variant labels without mutating track titles', () => {
    const v1 = extractTrackVersionTags({ title: '10 Feet', fileName: '10 Feet (v1).mp3' });
    const v11 = extractTrackVersionTags({ title: '10 Feet', fileName: '10 Feet [v1.1].flac' });
    const v12 = extractTrackVersionTags({ title: '10 Feet (v1.2 OG)', fileName: '10_feet_v1.2_og.wav' });
    const v15 = extractTrackVersionTags({ title: '10 Feet', versionLabel: 'v1.5 Demo' });
    const v2 = extractTrackVersionTags({ title: '10 Feet v2', fileName: '10 Feet v2.mp3' });
    const v5 = extractTrackVersionTags({ title: '10 Feet [v5 Alt]', fileName: '10_feet.mp3' });
    const sessionEdit = extractTrackVersionTags({
      title: '10 Feet (Session Edit)',
      fileName: '10 Feet Studio Session.mp3',
      status: 'session',
    });
    const stem = extractTrackVersionTags({
      title: '10 Feet',
      fileName: '10 Feet (Stem Edit).wav',
    });

    expect(v1.map((b) => b.label)).toEqual(['v1']);
    expect(v11.map((b) => b.label)).toEqual(['v1.1']);
    expect(v12.map((b) => b.label)).toEqual(['v1.2', 'OG']);
    expect(v15.map((b) => b.label)).toEqual(['v1.5', 'Demo']);
    expect(v2.map((b) => b.label)).toEqual(['v2']);
    expect(v5.map((b) => b.label)).toEqual(['v5', 'Alt']);
    expect(sessionEdit.map((b) => b.label)).toContain('Session Edit');
    expect(stem.map((b) => b.label)).toEqual(['Stem Edit']);
  });
});

describe('Strict shared Lyrics & API candidate matching (scoreCatalogCandidate)', () => {
  it('extracts meaningful parenthetical subtitles while ignoring noise tags', () => {
    expect(extractMeaningfulSubtitles('Obsessed (Cerebral) [prod. Nick Mira] (CDQ) (v1.2)')).toEqual(['Cerebral']);
    expect(extractMeaningfulSubtitles('Track Name (aka True Title) [320kbps]')).toEqual(['True Title']);
  });

  it('caps wrong-song partial title overlap with large duration mismatch (2:30 vs 5:10) at <= 60% and blocks auto-apply', () => {
    const res = scoreCatalogCandidate(
      {
        title: 'Love You Always',
        durationSec: 150,
        artist: 'Juice WRLD',
      },
      {
        title: 'Love You Always (Starfire) [Full Session]',
        durationSec: 310,
        artist: 'Juice WRLD',
      }
    );
    expect(res.durationGuardStatus).toBe('mismatch');
    expect(res.durationDeltaSec).toBe(160);
    expect(res.confidence).toBeLessThanOrEqual(0.6);
    expect(res.autoApplySafe).toBe(false);
  });

  it('awards high confidence (>= 95%) for exact alias match (Obsessed <-> Cerebral) with matching duration', () => {
    const res = scoreCatalogCandidate(
      {
        title: 'Obsessed',
        durationSec: 185,
        artist: 'Juice WRLD',
      },
      {
        title: 'Cerebral',
        altTitles: ['Obsessed'],
        durationSec: 183,
        artist: 'Juice WRLD',
      }
    );
    expect(res.aliasMatched).toBe(true);
    expect(res.durationGuardStatus).toBe('match');
    expect(res.confidence).toBeGreaterThanOrEqual(0.95);
    expect(res.confidence).toBe(1);
    expect(res.autoApplySafe).toBe(true);
  });

  it('prevents multi-minute session edit from auto-syncing against a standard single even with identical title', () => {
    const res = scoreCatalogCandidate(
      {
        title: 'Rental (Session Edit)',
        fileName: 'Rental (Studio Session).mp3',
        durationSec: 450,
        artist: 'Juice WRLD',
      },
      {
        title: 'Rental',
        durationSec: 175,
        artist: 'Juice WRLD',
      }
    );
    expect(res.durationGuardStatus).toBe('mismatch');
    expect(res.confidence).toBeLessThanOrEqual(0.6);
    expect(res.autoApplySafe).toBe(false);
  });

  it('reserves 100% strictly for exact match + within-tolerance duration (warning band 6-20s stays < 95%)', () => {
    const warn = scoreCatalogCandidate(
      { title: 'Rental', durationSec: 200, artist: 'Juice WRLD' },
      { title: 'Rental', durationSec: 214, artist: 'Juice WRLD' }
    );
    expect(warn.durationGuardStatus).toBe('warn');
    expect(warn.confidence).toBeLessThan(0.95);
    expect(warn.confidence).toBeGreaterThanOrEqual(0.8);
  });
});

describe('Karaoke anti-flicker palette & DOM frame consistency across all modes and effects', () => {
  const baseKaraoke: KaraokeConfig = {
    presetId: 'default',
    highlightEffect: 'neon-glow',
    transitionEffect: 'spring-slide',
    visualMode: 'word',
    motionCurve: 'smooth',
    activeBadge: 'none',
    backgroundStyle: 'blurred-cover',
    wordAnimationStyle: 'color-fill',
    activeCardStyle: 'subtle-glass',
    scrollSpringStiffness: 0.14,
    visibleLinesMode: 'full',
    fontFamily: 'Inter',
    fontWeight: 700,
    textTransform: 'none',
    alignment: 'center',
    fontSizePx: 40,
    lineSpacing: 1.35,
    lineGapPx: 20,
    letterSpacingEm: -0.01,
    maxLineWidthPx: 920,
    maxLineWidthPct: 86,
    activeScale: 1.06,
    activeWordScale: 1.09,
    activePaddingX: 16,
    activeGlowPx: 16,
    dropShadowPx: 10,
    outlineStrokePx: 0,
    pillOpacity: 0.25,
    pillRadiusPx: 16,
    inactiveOpacity: 0.34,
    pastLineOpacity: 0.3,
    upcomingLineOpacity: 0.42,
    inactiveBlurPx: 1.4,
    scrollVignette: true,
    backdropBlurPx: 42,
    bgDimOpacity: 0.55,
    coverBackdropOpacity: 0.35,
    coverGlowIntensity: 0.45,
    verticalFocusPct: 46,
    sidebarFontScale: 1,
    fullscreenCoverSize: 'standard',
    showInstrumentalDots: true,
    autoHideControls: true,
    showHoverTimestamps: true,
    lookaheadPrewarm: true,
    adaptiveColor: true,
    glowIntensity: 0.5,
    blurAmountPx: 1.4,
    activeTextColor: '#fbbf24',
    gradientEndColor: '#ec4899',
    gradientAngleDeg: 90,
    shadowColor: '#000000',
    shadowOffsetY: 4,
    wordHighlightColor: '#f59e0b',
    inactiveTextColor: '#94a3b8',
    pillBgColor: '#111827',
    strokeColor: '#000000',
    showSectionTags: true,
    showTimestamps: false,
    hideAdlibs: false,
    timingOffsetMs: 0,
    vocalPacingMultiplier: 1,
  };

  it('never produces stark white (#ffffff / #fff / #e5e7eb / rgba(255,255,255,...)) fallback tokens across all visual modes, highlight effects, and word animations', () => {
    const modes: KaraokeVisualMode[] = ['verse', 'word', 'pop', 'letter', 'fill', 'spotlight', 'bounce'];
    const effects: KaraokeHighlightEffect[] = [
      'gradient-wipe',
      'neon-glow',
      'scale-pop',
      'bold-lift',
      'underline-sweep',
      'soft-halo',
      'chromatic-shine',
    ];
    const wordAnims: KaraokeWordAnimation[] = [
      'color-fill',
      'scale-pop',
      'glow-lift',
      'underline-sweep',
      'soft-float',
      'bright-pulse',
      'gradient-shift',
    ];
    const forbiddenWhite = /^(#fff(?:fff)?|#e5e7eb|rgba\(\s*255\s*,\s*255\s*,\s*255)/i;

    for (const adaptiveColor of [true, false]) {
      for (const compact of [false, true]) {
        for (const visualMode of modes) {
          for (const highlightEffect of effects) {
            for (const wordAnimationStyle of wordAnims) {
              const palette = resolveKaraokePalette(
                {
                  ...baseKaraoke,
                  adaptiveColor,
                  visualMode,
                  highlightEffect,
                  wordAnimationStyle,
                  inactiveTextColor: adaptiveColor ? '' : '#94a3b8',
                  pillBgColor: adaptiveColor ? 'invalid' : '#111827',
                },
                compact
              );
              for (const token of [
                palette.activeColor,
                palette.wordColor,
                palette.inactiveColor,
                palette.pendingActiveColor,
                palette.endStop,
                palette.leadCharColor,
                palette.pillFill,
              ]) {
                expect(token).not.toMatch(forbiddenWhite);
              }
            }
          }
        }
      }
    }
  });

  it('maintains deterministic monotonic word and character DOM states across rapid timestamp ticks and synchronous snapshot reads', () => {
    const makeMockEl = (attrs: Record<string, string>) => {
      const styleMap = new Map<string, string>();
      const dataset: Record<string, string> = {};
      return {
        attrs,
        dataset,
        style: {
          setProperty: (k: string, v: string) => {
            styleMap.set(k, v);
          },
          getPropertyValue: (k: string) => styleMap.get(k) ?? '',
        },
      };
    };

    const words = [makeMockEl({ 'data-word-idx': '0' }), makeMockEl({ 'data-word-idx': '1' }), makeMockEl({ 'data-word-idx': '2' })];
    const chars = [makeMockEl({ 'data-char-idx': '0' }), makeMockEl({ 'data-char-idx': '1' }), makeMockEl({ 'data-char-idx': '2' }), makeMockEl({ 'data-char-idx': '3' })];
    const lineStyle = new Map<string, string>();
    const mockLine = {
      style: {
        setProperty: (k: string, v: string) => lineStyle.set(k, v),
        getPropertyValue: (k: string) => lineStyle.get(k) ?? '',
      },
      querySelectorAll: (sel: string) => (sel.includes('data-word-idx') ? words : chars),
    } as unknown as HTMLElement;

    const timeline = prepareKaraokeTimeline(
      [
        { index: 0, startMs: 1000, endMs: 3900, text: 'I still see' },
        { index: 1, startMs: 4000, endMs: 7000, text: 'your shadows here' },
      ],
      { bpm: 120 }
    );

    const clock = new KaraokeClock();
    clock.anchor(1.5, 1000, 1);
    const snap = clock.getSnapshotFrame();
    expect(snap.smoothTimeSec).toBeCloseTo(1.5, 2);

    const timestamps = [1100, 1600, 2200, 2900, 3400];
    let prevActiveOrPassedCount = 0;
    for (const ms of timestamps) {
      const frame = evaluateKaraokeFrame(timeline, ms);
      expect(frame.activeLineIndex).toBe(0);
      applyKaraokeLineDomFrame(mockLine, frame, true, 'word', 1);
      const progressed = words.filter((w) => w.dataset.wState === 'passed' || w.dataset.wState === 'active').length;
      expect(progressed).toBeGreaterThanOrEqual(prevActiveOrPassedCount);
      expect(progressed).toBeGreaterThan(0);
      prevActiveOrPassedCount = progressed;
    }

    let prevLitOrLead = 0;
    for (const ms of timestamps) {
      const frame = evaluateKaraokeFrame(timeline, ms);
      applyKaraokeLineDomFrame(mockLine, frame, true, 'letter', 1);
      const litOrLead = chars.filter((c) => c.dataset.cState === 'lit' || c.dataset.cState === 'lead').length;
      expect(litOrLead).toBeGreaterThanOrEqual(prevLitOrLead);
      expect(litOrLead).toBeGreaterThan(0);
      prevLitOrLead = litOrLead;
    }
  });
});

describe('Wave 1: AI Vocal Isolator ZIP Stem Pack Exporter (pure Node STORE + CRC32 + unzip -t)', () => {
  it('creates a valid Unicode-safe atomic .zip, passes unzip -t, preserves SHA-256 bit-for-bit, omits missing optionals, and blocks Zip-Slip/root escapes', async () => {
    const fsp = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const crypto = await import('node:crypto');
    const { execFileSync } = await import('node:child_process');
    const {
      crc32Buffer,
      exportStemZipPack,
      sanitizeZipEntryPath,
      sanitizeZipSegment,
      validateStemFileInRoot,
    } = await import('../../electron/stemZipExporter');

    // Sanity check IEEE CRC-32 standard test vector ("123456789" -> 0xCBF43926)
    expect(crc32Buffer(Buffer.from('123456789', 'ascii'))).toBe(0xcbf43926);

    // Path traversal & illegal filename sanitization guards
    expect(() => sanitizeZipEntryPath('../evil.flac')).toThrow();
    expect(() => sanitizeZipEntryPath('folder/../../evil.flac')).toThrow();
    expect(() => sanitizeZipEntryPath('/etc/passwd')).toThrow();
    expect(() => sanitizeZipEntryPath('a\0b.flac')).toThrow();
    expect(sanitizeZipSegment('Żółć & Gęślą: "Already Dead" / *?<>|')).toBe(
      'Żółć & Gęślą Already Dead'
    );

    const sha256 = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'vault999-zip-test-'));
    try {
      const stemsRoot = path.join(tmpRoot, 'stems');
      const trackDir = path.join(stemsRoot, 'abc123');
      const lyricsDir = path.join(tmpRoot, 'lyrics');
      const outDir = path.join(tmpRoot, 'out');
      const extractDir = path.join(tmpRoot, 'extract');
      await fsp.mkdir(trackDir, { recursive: true });
      await fsp.mkdir(lyricsDir, { recursive: true });
      await fsp.mkdir(outDir, { recursive: true });
      await fsp.mkdir(extractDir, { recursive: true });

      const vocalsBytes = Buffer.from('fLaC-VOCALS-DATA-Żółć-' + 'A'.repeat(2048), 'utf8');
      const instBytes = Buffer.from('fLaC-INSTRUMENTAL-DATA-' + 'B'.repeat(4096), 'utf8');
      const dryBytes = Buffer.from('fLaC-DRY-VOCALS-DATA-' + 'C'.repeat(1024), 'utf8');
      const lrcBytes = Buffer.from('[00:05.00]Żółć & Gęślą — test lyric line\n', 'utf8');

      const vocalsPath = path.join(trackDir, 'vocals.flac');
      const instPath = path.join(trackDir, 'instrumental.flac');
      const dryPath = path.join(trackDir, 'vocals_dry.flac');
      const lrcPath = path.join(lyricsDir, 'track-zip-1.lrc');
      await fsp.writeFile(vocalsPath, vocalsBytes);
      await fsp.writeFile(instPath, instBytes);
      await fsp.writeFile(dryPath, dryBytes);
      await fsp.writeFile(lrcPath, lrcBytes);

      const srcHashesBefore = {
        vocals: sha256(await fsp.readFile(vocalsPath)),
        inst: sha256(await fsp.readFile(instPath)),
        dry: sha256(await fsp.readFile(dryPath)),
        lrc: sha256(await fsp.readFile(lrcPath)),
      };

      const zipPath = path.join(outDir, 'pack-full.zip');
      const res = await exportStemZipPack({
        destZipPath: zipPath,
        stemsCacheRoot: stemsRoot,
        lyricsDir,
        trackId: 'track-zip-1',
        trackTitle: "Żółć & Gęślą — 'Already Dead'",
        trackArtist: 'Juice WRLD',
        eraName: 'Death Race For Love',
        bpm: 138,
        musicalKey: 'C minor',
        performanceMode: 'studio',
        vocalsPath,
        instrumentalPath: instPath,
        dryVocalsPath: dryPath,
      });

      expect(res.fileCount).toBe(5);
      expect(res.includedDryVocals).toBe(true);
      expect(res.includedLyrics).toBe(true);

      // Zero leftover .tmp files
      const outFiles = await fsp.readdir(outDir);
      expect(outFiles.some((f) => f.includes('.tmp'))).toBe(false);

      // Real unzip -t integrity check
      const unzipTestOutput = execFileSync('unzip', ['-t', zipPath], { encoding: 'utf8' });
      expect(unzipTestOutput).toContain('No errors detected');

      // Extract and verify exact SHA-256 bit-for-bit byte equality
      execFileSync('unzip', ['-o', '-q', zipPath, '-d', extractDir]);
      const innerFolders = await fsp.readdir(extractDir);
      expect(innerFolders).toHaveLength(1);
      const packFolder = path.join(extractDir, innerFolders[0]!);
      const extractedFiles = await fsp.readdir(packFolder);
      expect(extractedFiles).toHaveLength(5);

      const vocalsEntry = extractedFiles.find((f) => f.includes(' - Vocals (Studio Max).flac'))!;
      const instEntry = extractedFiles.find((f) => f.includes(' - Instrumental (Studio Max).flac'))!;
      const dryEntry = extractedFiles.find((f) => f.includes(' - Vocals Dry (RoFormer).flac'))!;
      const lrcEntry = extractedFiles.find((f) => f.endsWith(' - Lyrics.lrc'))!;
      const readmeText = await fsp.readFile(path.join(packFolder, 'README.txt'), 'utf8');

      expect(sha256(await fsp.readFile(path.join(packFolder, vocalsEntry)))).toBe(srcHashesBefore.vocals);
      expect(sha256(await fsp.readFile(path.join(packFolder, instEntry)))).toBe(srcHashesBefore.inst);
      expect(sha256(await fsp.readFile(path.join(packFolder, dryEntry)))).toBe(srcHashesBefore.dry);
      expect(sha256(await fsp.readFile(path.join(packFolder, lrcEntry)))).toBe(srcHashesBefore.lrc);
      expect(readmeText).toContain('999 Vault');
      expect(readmeText).toContain('Studio Max');

      // Source files untouched (read-only)
      expect(sha256(await fsp.readFile(vocalsPath))).toBe(srcHashesBefore.vocals);
      expect(sha256(await fsp.readFile(instPath))).toBe(srcHashesBefore.inst);
      expect(sha256(await fsp.readFile(dryPath))).toBe(srcHashesBefore.dry);
      expect(sha256(await fsp.readFile(lrcPath))).toBe(srcHashesBefore.lrc);

      // Missing optional dry vocals and missing .lrc cleanly omitted
      const minimalZip = path.join(outDir, 'pack-minimal.zip');
      const minRes = await exportStemZipPack({
        destZipPath: minimalZip,
        stemsCacheRoot: stemsRoot,
        lyricsDir,
        trackId: 'no-lyrics-track',
        trackTitle: 'Clean Minimal',
        performanceMode: 'fast',
        vocalsPath,
        instrumentalPath: instPath,
        dryVocalsPath: path.join(trackDir, 'vocals_dry_missing.flac'),
      });
      expect(minRes.fileCount).toBe(3); // vocals + inst + README.txt
      expect(minRes.includedDryVocals).toBe(false);
      expect(minRes.includedLyrics).toBe(false);
      expect(execFileSync('unzip', ['-t', minimalZip], { encoding: 'utf8' })).toContain(
        'No errors detected'
      );

      // Missing required vocals fails cleanly with zero leftover .zip / .tmp
      const failZip = path.join(outDir, 'pack-fail.zip');
      await expect(
        exportStemZipPack({
          destZipPath: failZip,
          stemsCacheRoot: stemsRoot,
          lyricsDir,
          trackId: 'track-fail',
          trackTitle: 'Broken',
          vocalsPath: path.join(trackDir, 'does-not-exist.flac'),
          instrumentalPath: instPath,
        })
      ).rejects.toThrow();
      const afterFail = await fsp.readdir(outDir);
      expect(afterFail).not.toContain('pack-fail.zip');
      expect(afterFail.some((f) => f.includes('.tmp'))).toBe(false);

      // Escape outside stems cache root (including symlink) must be rejected
      const outsideFile = path.join(tmpRoot, 'outside-secret.flac');
      await fsp.writeFile(outsideFile, Buffer.from('SECRET'));
      await expect(validateStemFileInRoot(outsideFile, stemsRoot)).rejects.toThrow(
        /outside stems cache root/i
      );
      const symlinkPath = path.join(trackDir, 'escape-link.flac');
      await fsp.symlink(outsideFile, symlinkPath);
      await expect(validateStemFileInRoot(symlinkPath, stemsRoot)).rejects.toThrow(
        /outside stems cache root/i
      );
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('Wave 1: Trophy Room Expansion (206 -> 294), Dynamic Placeholders & Fullscreen Karaoke Layout', () => {
  it('expands catalog to 294 unique achievements, preserves ALL 206 baseline IDs, keeps chains contiguous, and preserves mock unlocked state', async () => {
    const BASELINE_206_IDS = [
      'first-verified-play', 'twenty-five-plays', 'century-club', 'two-fifty-plays', 'five-hundred-plays',
      'club-999', 'vault-immortal', 'five-thousand-plays', 'first-hour', 'ten-hours',
      'fifty-hours', 'hundred-hours', 'two-hundred-hours', 'on-repeat-obsessed', 'grail-devotee',
      'streak-3', 'streak-7', 'streak-14', 'streak-30', 'streak-60',
      'streak-99', 'daily-goal-first', 'daily-goal-7', 'daily-goal-12', 'night-owl',
      'early-bird', 'marathon-day', 'weekend-warrior', 'first-crate', 'vault-starter',
      'curated-vault-200', 'vault-hoarder', 'vault-titan', 'vault-explorer', 'vault-half-sweep',
      'vault-completionist', 'favorite-curated', 'favorite-centurion', 'playlist-builder', 'unreleased-hunter',
      'session-freak', 'era-hopper-3', 'era-archivist', 'era-omni', 'gbgr-loyalist',
      'wod-veteran', 'drfl-racer', 'outsiders-explorer', 'early-roots-999', 'producer-connoisseur',
      'producer-encyclopedia', 'lossless-starter', 'lossless-purist', 'audiophile-vault', 'first-synced-lrc',
      'karaoke-ready', 'lyric-librarian', 'studio-curator', 'five-star-critic', 'tough-critic-50',
      'tag-organizer', 'sonic-mapper', 'quote-card-archivist', 'vaultle-first-win', 'vaultle-ten-wins',
      'vaultle-twenty-five-wins', 'vaultle-fifty-wins', 'vaultle-grinder-25', 'vaultle-streak-5', 'vaultle-streak-10',
      'vaultle-all-modes', 'vaultle-points-5k', 'secret-999-minutes', 'secret-witching-hour', 'secret-single-day-obsession',
      'secret-triple-era-day', 'secret-vaultle-sniper', 'secret-marathon-binge', 'secret-grail-showcase', 'secret-lyric-poet',
      'secret-quest-grinder', 'secret-lossless-karaoke', 'secret-deep-diver', 'secret-six-hour-odyssey', 'arena-first-run',
      'arena-10-runs', 'arena-25-runs', 'arena-60-runs', 'arena-150-runs', 'arena-lyric-fill-5',
      'arena-era-clash-5', 'arena-blitz-500', 'arena-blitz-1500', 'arena-combo-10', 'arena-bracket-1',
      'arena-bracket-3', 'arena-bracket-10', 'arena-bracket-25', 'arena-bracket-50', 'mastery-era-lvl-5',
      'mastery-era-lvl-15', 'mastery-era-lvl-25', 'mastery-era-lvl-40', 'mastery-era-lvl-50', 'mastery-3-eras-10',
      'mastery-6-eras-10', 'mastery-3-eras-25', 'mastery-total-100', 'mastery-prestige-1', 'mastery-prestige-3',
      'mastery-prestige-10', 'social-quotes-1', 'social-quotes-5', 'social-quotes-15', 'social-quotes-30',
      'social-quotes-50', 'social-tierlist-1', 'social-tierlist-5', 'social-pinned-6', 'social-passport-1',
      'social-data-export-1', 'social-overdrive-1', 'social-shield-1', 'secret-arena-trifecta', 'secret-blitz-unbroken',
      'secret-all-games-grandmaster', 'secret-double-sovereign', 'secret-quest-titan', 'secret-five-star-vault', 'secret-producer-encyclopedia',
      'secret-weekend-warrior', 'secret-sunrise-devotion', 'secret-vault-marathon-1000-min', 'secret-bracket-and-tier-master', 'secret-shield-veteran',
      'secret-999-mythic-soul', 'mixtape-first', 'mixtape-3', 'mixtape-8', 'mixtape-15',
      'mixtape-tracks-30', 'mixtape-tracks-100', 'mixtape-cover-1', 'mixtape-cover-5', 'mixtape-cover-15',
      'barfinder-search-1', 'barfinder-search-15', 'barfinder-search-50', 'barfinder-jump-1', 'barfinder-jump-15',
      'barfinder-jump-50', 'ambient-first', 'ambient-30m', 'ambient-180m', 'bingo-line-1',
      'bingo-line-5', 'bingo-line-15', 'bingo-line-40', 'bingo-blackout-1', 'bingo-blackout-3',
      'grail-roll-1', 'grail-roll-5', 'grail-roll-15', 'grail-roll-30', 'grail-roll-60',
      'perk-first', 'perk-5', 'perk-12', 'perk-20', 'perk-maxed',
      'discovery-plays-2500', 'prod-mastery-lv10', 'prod-mastery-lv25', 'prod-mastery-lv50', 'prod-mastery-lv75',
      'prod-mastery-lv100', 'prod-roster-3', 'prod-roster-8', 'prod-roster-5-lv25', 'prod-single-100-plays',
      'era-mastery-lv65', 'era-mastery-lv85', 'era-mastery-lv100', 'level-250', 'level-500',
      'level-1000', 'level-2500', 'prestige-xv', 'prestige-xx', 'secret-tape-and-cover',
      'secret-midnight-ambient-rain', 'secret-bar-concordance-master', 'secret-bingo-and-grail', 'secret-producer-triple-fifty', 'secret-era-triple-75',
      'secret-perk-architect', 'secret-studio-polymath', 'secret-ambient-marathon', 'secret-level-999-club', 'secret-level-1500',
      'secret-prestige-xii', 'secret-1000-hours', 'secret-5000-plays', 'secret-streak-365', 'secret-mixtape-empire',
      'secret-999-eternal-crown',
    ];
    expect(BASELINE_206_IDS).toHaveLength(206);

    const empty = computeVaultAchievements(
      {
        totalSeconds: 0,
        totalPlays: 0,
        trackPlays: {},
        eraSeconds: {},
        producerPlays: {},
        statusPlays: {},
        dailyActivity: {},
        verifiedPlayLog: [],
      },
      []
    );
    const summary = summarizeVaultAchievements(empty);
    expect(empty.length).toBeGreaterThanOrEqual(280);
    expect(empty.length).toBeLessThanOrEqual(300);
    expect(summary.total).toBe(empty.length);
    expect(Number.isNaN(summary.completionPct)).toBe(false);

    // Zero duplicate IDs & all 206 baseline IDs preserved
    const idSet = new Set<string>();
    const validRarities = new Set(['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic']);
    for (const ach of empty) {
      expect(idSet.has(ach.id)).toBe(false);
      idSet.add(ach.id);
      expect(ach.title.trim().length).toBeGreaterThan(0);
      expect(ach.description.trim().length).toBeGreaterThan(0);
      expect(validRarities.has(ach.rarity)).toBe(true);
      expect(ach.points).toBeGreaterThan(0);
    }
    for (const oldId of BASELINE_206_IDS) {
      expect(idSet.has(oldId)).toBe(true);
    }

    // All new Wave 1 chains have contiguous 1..chainTotal steps with zero orphaned links
    const wave1Chains = [
      'chain-stem-packs', 'chain-stems-lab', 'chain-notes', 'chain-covers', 'chain-playlists',
      'chain-active-days', 'chain-unique-tracks', 'chain-boss-weeks', 'chain-quests', 'chain-versions',
    ];
    for (const cid of wave1Chains) {
      const steps = empty.filter((a) => a.chainId === cid);
      expect(steps.length).toBeGreaterThanOrEqual(3);
      const expectedTotal = steps[0]!.chainTotal!;
      expect(steps.length).toBe(expectedTotal);
      expect(steps.map((s) => s.chainStep).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
        Array.from({ length: expectedTotal }, (_, i) => i + 1)
      );
    }

    // Mock populated state with 45+ unlocked achievements & Wave 1 stem ZIP telemetry
    const mockTracks = Array.from({ length: 12 }, (_, idx) =>
      makeTrack({
        id: `wt-${idx}`,
        title: idx < 3 ? `Song ${idx} (v2)` : `Track ${idx}`,
        fileName: idx < 3 ? `Song ${idx} (v2).flac` : `Track ${idx}.flac`,
        eraCode: ['WIL', 'JUTE', 'AFF', 'HIH', 'JW999', 'BDM', 'ND', 'GBGR', 'WOD', 'DRFL', 'OUT', 'POST'][idx],
        lossless: true,
        codec: 'FLAC',
        hasSyncedLyrics: true,
        autoTaggedAt: Date.now(),
        customCoverUrl: 'https://example.com/c.jpg',
        syncOffsetMs: idx === 0 ? 50 : 0,
        bpm: 140,
        musicalKey: 'C minor',
        rating: 5,
        isFavorite: true,
        producers: [{ name: `Prod ${idx}` }],
        timestampNotes: [{ id: `n-${idx}`, timeSec: 12, text: 'note', createdAt: 1 }],
        chapters: idx < 5 ? [{ id: `ch-${idx}`, timeSec: 20, label: 'Verse', createdAt: 1 }] : [],
        cuePoints: idx < 2 ? [{ slot: 1, timeSec: 10, label: 'Intro', color: '#f59e0b', createdAt: 1 }] : [],
        customSnippets:
          idx === 0
            ? [
                {
                  id: 'sn-1',
                  title: 'Hook',
                  url: 'vault-audio://stream?path=sn1',
                  tags: [],
                  tagLabels: [],
                  category: 'custom',
                  kind: 'audio' as const,
                  uploaded: true,
                  localPath: '/v/sn1.wav',
                },
              ]
            : [],
      })
    );
    const mockLog = Array.from({ length: 60 }, (_, i) => ({
      id: `log-${i}`,
      trackId: `wt-${i % 12}`,
      title: `Track ${i % 12}`,
      artist: 'Juice WRLD',
      eraCode: 'DRFL',
      playedAt: new Date(2026, 11, 20 - (i % 15), 2, 0, 0).getTime(),
      durationSec: 180,
      producers: [`Prod ${i % 12}`],
      status: 'leaked' as const,
    }));
    const populated = computeVaultAchievements(
      {
        totalSeconds: 40 * 3600,
        totalPlays: 260,
        trackPlays: Object.fromEntries(mockTracks.map((t) => [t.id, 22])),
        eraSeconds: { GBGR: 8000, WOD: 8000, DRFL: 8000, OUT: 8000, POST: 8000, WIL: 8000 },
        producerPlays: Object.fromEntries(mockTracks.map((_, i) => [`Prod ${i}`, 20])),
        statusPlays: { released: 60, leaked: 200 },
        dailyActivity: Object.fromEntries(
          Array.from({ length: 14 }, (_, d) => [`2026-12-${String(d + 10).padStart(2, '0')}`, { seconds: 3600, plays: 20 }])
        ),
        verifiedPlayLog: mockLog,
      },
      mockTracks,
      {
        playlists: [{ id: 'pl-1', name: 'P1', description: '', coverKey: null, coverUrl: null, trackIds: ['wt-0'], createdAt: 1, updatedAt: 1 }],
        claimedQuestsCount: 12,
        claimedBossWeeksCount: 2,
        stemZipExports: 1,
        cachedStemsCount: 2,
        cachedDryStemsCount: 1,
        customRadiosCount: 1,
        ambientSessionsStarted: 2,
      }
    );
    const unlockedCount = populated.filter((a) => a.unlocked).length;
    expect(unlockedCount).toBeGreaterThanOrEqual(45);
    expect(populated.find((a) => a.id === 'stem-zip-1')?.unlocked).toBe(true);
    expect(populated.find((a) => a.id === 'stems-cached-1')?.unlocked).toBe(true);
    expect(populated.find((a) => a.id === 'stems-dry-1')?.unlocked).toBe(true);
    expect(populated.find((a) => a.id === 'notes-pinned-10')?.unlocked).toBe(true);
    expect(populated.find((a) => a.id === 'custom-radio-1')?.unlocked).toBe(true);

    // Verify existing 45 unlocked IDs survive syncProgressionAndNotify & recordStemZipExport increments
    const existing45 = populated.filter((a) => a.unlocked).slice(0, 45).map((a) => a.id);
    expect(existing45).toHaveLength(45);
    const prevState = useXpStore.getState();
    try {
      useXpStore.setState({
        hydrated: true,
        baselineInitialized: false,
        seenUnlockedAchievementIds: existing45,
        stemZipExports: 0,
      });
      useXpStore.getState().syncProgressionAndNotify(populated, computeLevelFromXp(0));
      const mergedSeen = useXpStore.getState().seenUnlockedAchievementIds;
      for (const id of existing45) {
        expect(mergedSeen).toContain(id);
      }
      useXpStore.getState().recordStemZipExport();
      expect(useXpStore.getState().stemZipExports).toBe(1);
    } finally {
      useXpStore.setState({
        hydrated: prevState.hydrated,
        baselineInitialized: prevState.baselineInitialized,
        seenUnlockedAchievementIds: prevState.seenUnlockedAchievementIds,
        stemZipExports: prevState.stemZipExports,
      });
    }
  });

  it('verifies dynamic Trophy Room placeholder and clean Fullscreen Karaoke layout/S+R removal statically', async () => {
    const fsp = await import('node:fs/promises');
    const path = await import('node:path');
    const root = process.cwd();

    const statsViewSrc = await fsp.readFile(path.join(root, 'src/components/StatsView.tsx'), 'utf8');
    expect(statsViewSrc).not.toContain('Search 136 trophies...');
    expect(statsViewSrc).toContain('`Search ${achievementSummary.total} trophies...`');

    const homeStripSrc = await fsp.readFile(
      path.join(root, 'src/components/HomeCollectorStrip.tsx'),
      'utf8'
    );
    expect(homeStripSrc).not.toContain('206 trophies');
    expect(homeStripSrc).toContain('{totalTrophiesCount} trophies');

    const karaokeSrc = await fsp.readFile(path.join(root, 'src/components/KaraokeViewer.tsx'), 'utf8');
    // Top-right toolbar retains SlowedReverbControl
    expect(karaokeSrc).toContain('<SlowedReverbControl compact popoverAlign="right" popoverPlacement="down" />');
    // Duplicate left-card S+R pill removed & Like/Covers row balanced in 2 columns
    expect(karaokeSrc).not.toContain('<span>S+R {slowedReverb.enabled');
    expect(karaokeSrc).toContain('grid grid-cols-2 gap-2');
    // Style drawer rendered outside the max-w-[1440px] centered wrapper (flush right edge)
    const maxWIdx = karaokeSrc.indexOf('max-w-[1440px]');
    const styleDrawerIdx = karaokeSrc.indexOf('aria-label="Karaoke Style Panel"');
    expect(maxWIdx).toBeGreaterThan(-1);
    expect(styleDrawerIdx).toBeGreaterThan(maxWIdx);
  });
});

describe('Wave 2 — Clean Vocals Studio DSP Overhaul', () => {
  it('runs hysteretic downward expander without chopping quiet ad-libs or chattering around threshold', async () => {
    const {
      getVocalCleanerParams,
      processDownwardExpanderBuffer,
    } = await import('../audio/vocalCleanerDsp');

    const sr = 48_000;
    const params = getVocalCleanerParams('studio');
    // Build synthetic 1.3s clip:
    // [0.0..0.3s] loud vowel (-6 dBFS = 0.5 peak)
    // [0.3..0.65s] quiet ad-lib tail (-38 dBFS = 0.0126 peak)
    // [0.65..1.05s] bleed / near-silence (-72 dBFS = 0.00025 peak)
    // [1.05..1.30s] slight level ripple right around threshold to verify hysteresis anti-chatter
    const total = Math.floor(sr * 1.3);
    const input = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const t = i / sr;
      const carrier = Math.sin(2 * Math.PI * 320 * t);
      if (t < 0.3) {
        input[i] = 0.5 * carrier;
      } else if (t < 0.65) {
        input[i] = 0.0126 * carrier;
      } else if (t < 1.05) {
        input[i] = 0.00025 * carrier;
      } else {
        // Oscillate +/- 1.5 dB around the midpoint of open/close thresholds
        const midDb = (params.gateOpenThresholdDb + params.gateCloseThresholdDb) * 0.5;
        const rippleDb = midDb + 1.5 * Math.sin(2 * Math.PI * 18 * t);
        input[i] = Math.pow(10, rippleDb / 20) * carrier;
      }
    }

    const { output, gains, stateTransitions } = processDownwardExpanderBuffer(input, sr, params);

    // Every sample must be finite
    for (let i = 0; i < output.length; i++) {
      expect(Number.isFinite(output[i]!)).toBe(true);
      expect(Number.isFinite(gains[i]!)).toBe(true);
    }

    // Loud vowel region (settled after attack): gain stays near unity (>= 0.92)
    let loudGainSum = 0;
    const loudStart = Math.floor(sr * 0.05);
    const loudEnd = Math.floor(sr * 0.28);
    for (let i = loudStart; i < loudEnd; i++) loudGainSum += gains[i]!;
    expect(loudGainSum / (loudEnd - loudStart)).toBeGreaterThanOrEqual(0.92);

    // Quiet ad-lib tail: NOT hard-chopped to zero; stays cleanly >= gateFloorGain
    let adlibMinGain = 1;
    const adlibStart = Math.floor(sr * 0.35);
    const adlibEnd = Math.floor(sr * 0.62);
    for (let i = adlibStart; i < adlibEnd; i++) {
      if (gains[i]! < adlibMinGain) adlibMinGain = gains[i]!;
    }
    expect(adlibMinGain).toBeGreaterThanOrEqual(params.gateFloorGain * 0.98);
    expect(adlibMinGain).toBeGreaterThan(0.14);

    // Silence tail (settled after hold + release): attenuated down near floor, never zero/NaN
    let silenceGainSum = 0;
    const silStart = Math.floor(sr * 0.92);
    const silEnd = Math.floor(sr * 1.04);
    for (let i = silStart; i < silEnd; i++) silenceGainSum += gains[i]!;
    const avgSilenceGain = silenceGainSum / (silEnd - silStart);
    expect(avgSilenceGain).toBeLessThan(0.45);
    expect(avgSilenceGain).toBeGreaterThanOrEqual(params.gateFloorGain * 0.95);

    // Hysteresis prevents rapid chatter on threshold ripple
    expect(stateTransitions).toBeLessThanOrEqual(4);
  });

  it('targets 6.5 kHz sibilance dynamically while preserving 1 kHz body and 12 kHz air', async () => {
    const {
      getVocalCleanerParams,
      processSplitBandDeEsserBuffer,
    } = await import('../audio/vocalCleanerDsp');

    const sr = 48_000;
    const params = getVocalCleanerParams('studio');
    const len = Math.floor(sr * 0.25);

    const makeTone = (freqHz: number, amp: number): Float32Array => {
      const buf = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        buf[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sr);
      }
      return buf;
    };

    const measureSettledRmsDb = (buf: Float32Array): number => {
      let sum = 0;
      const start = Math.floor(len * 0.25);
      const count = len - start;
      for (let i = start; i < len; i++) sum += buf[i]! * buf[i]!;
      return 20 * Math.log10(Math.sqrt(sum / count) + 1e-12);
    };

    const sibIn = makeTone(6500, 0.45);
    const vowelIn = makeTone(1000, 0.45);
    const airIn = makeTone(12000, 0.35);

    const sibRes = processSplitBandDeEsserBuffer(sibIn, sr, params);
    const vowelRes = processSplitBandDeEsserBuffer(vowelIn, sr, params);
    const airRes = processSplitBandDeEsserBuffer(airIn, sr, params);

    const sibDeltaDb = measureSettledRmsDb(sibRes.output) - measureSettledRmsDb(sibIn);
    const vowelDeltaDb = measureSettledRmsDb(vowelRes.output) - measureSettledRmsDb(vowelIn);
    const airDeltaDb = measureSettledRmsDb(airRes.output) - measureSettledRmsDb(airIn);

    // 6.5 kHz sibilant receives meaningful dynamic attenuation (> 2 dB)
    expect(sibDeltaDb).toBeLessThan(-2.0);
    expect(sibRes.maxReductionDb).toBeLessThan(-2.5);

    // 1 kHz mid-vocal and 12 kHz air remain largely untouched (< 0.6 dB loss)
    expect(Math.abs(vowelDeltaDb)).toBeLessThan(0.6);
    expect(Math.abs(airDeltaDb)).toBeLessThan(0.6);
  });

  it('enforces bypass purity, vocals_dry compensation, loudness-matched makeup bounds, and Fine-Tune clamping', async () => {
    const {
      getVocalCleanerParams,
      sanitizeVocalCleanerFineTune,
      shouldEngageVocalCleaner,
      isDefaultFineTune,
      DEFAULT_VOCAL_CLEANER_FINE_TUNE,
    } = await import('../audio/vocalCleanerDsp');
    const fsp = await import('node:fs/promises');
    const path = await import('node:path');

    // Bypass purity matrix: strictly off when disabled, A/B bypassed, Full Mix, or Instrumental
    expect(
      shouldEngageVocalCleaner({ enabled: false, abBypass: false, stemsActive: true, vocalLevel: 1, instLevel: 0 })
    ).toBe(false);
    expect(
      shouldEngageVocalCleaner({ enabled: true, abBypass: true, stemsActive: true, vocalLevel: 1, instLevel: 0 })
    ).toBe(false);
    expect(
      shouldEngageVocalCleaner({ enabled: true, abBypass: false, stemsActive: false, vocalLevel: 1, instLevel: 0 })
    ).toBe(false);
    expect(
      shouldEngageVocalCleaner({ enabled: true, abBypass: false, stemsActive: true, vocalLevel: 1, instLevel: 1 })
    ).toBe(false);
    expect(
      shouldEngageVocalCleaner({ enabled: true, abBypass: false, stemsActive: true, vocalLevel: 0, instLevel: 1 })
    ).toBe(false);
    expect(
      shouldEngageVocalCleaner({ enabled: true, abBypass: false, stemsActive: true, vocalLevel: 1, instLevel: 0 })
    ).toBe(true);
    expect(
      shouldEngageVocalCleaner({ enabled: true, abBypass: false, stemsActive: true, vocalLevel: 0.85, instLevel: 0.25 })
    ).toBe(true);

    // Preset loudness-matched makeup bounds & dry-stem automatic compensation
    for (const level of ['light', 'studio', 'ultra'] as const) {
      const normal = getVocalCleanerParams(level, { isDryStem: false });
      const dry = getVocalCleanerParams(level, { isDryStem: true });
      expect(normal.makeupGainDb).toBeGreaterThanOrEqual(-1.2);
      expect(normal.makeupGainDb).toBeLessThanOrEqual(2.2);
      expect(dry.makeupGainDb).toBeGreaterThanOrEqual(-1.2);
      expect(dry.makeupGainDb).toBeLessThanOrEqual(2.2);

      // Dry stem gets gentler HPF, gentler expander floor (+5 dB), softer de-mud and air
      expect(dry.hpfHz).toBeLessThan(normal.hpfHz);
      expect(dry.gateFloorDb).toBeGreaterThan(normal.gateFloorDb);
      expect(dry.bleedNotchDb).toBeGreaterThan(normal.bleedNotchDb);
      expect(dry.airShelfDb).toBeLessThanOrEqual(normal.airShelfDb);
      expect(dry.isDryCompensated).toBe(true);
    }

    // Fine-Tune sanitization clamps NaN/Infinity/out-of-range safely
    expect(isDefaultFineTune(DEFAULT_VOCAL_CLEANER_FINE_TUNE)).toBe(true);
    const sanitized = sanitizeVocalCleanerFineTune({
      bodyPresence: Number.NaN,
      deEss: Number.POSITIVE_INFINITY,
      tightness: -99,
      warmthAir: 42,
    });
    expect(sanitized).toEqual({ bodyPresence: 0, deEss: 0, tightness: -1, warmthAir: 1 });
    expect(isDefaultFineTune(sanitized)).toBe(false);

    const fineTuned = getVocalCleanerParams('studio', {
      fineTune: { bodyPresence: 0.5, deEss: 0.5, tightness: -1, warmthAir: 1 },
    });
    const baseStudio = getVocalCleanerParams('studio');
    expect(fineTuned.hpfHz).toBeLessThan(baseStudio.hpfHz);
    expect(fineTuned.airShelfDb).toBeGreaterThan(baseStudio.airShelfDb);
    expect(fineTuned.deEsserMaxReductionDb).toBeLessThan(baseStudio.deEsserMaxReductionDb);

    // Worklet processor asset exists and registers cleanly without ScriptProcessorNode
    const workletPath = path.join(process.cwd(), 'public/worklets/clean-vocals-processor.js');
    const workletSrc = await fsp.readFile(workletPath, 'utf8');
    expect(workletSrc).toContain("registerProcessor('clean-vocals-processor'");
    expect(workletSrc).not.toContain('ScriptProcessorNode');
  });
});

describe('Wave 2 — Ambient Lab Calibrated Gain, 10 Channels/Presets & Leak-Proof Scheduler', () => {
  it('delivers >= +15 dB calibrated audibility boost over legacy gain staging while enforcing <= -1 dBFS stack ceiling', async () => {
    const {
      ALL_AMBIENT_CHANNEL_IDS,
      AMBIENT_PRESETS,
      computeAmbientEffectiveRms,
      computeAmbientStackOutputPeakLinear,
      computeLegacyAmbientEffectiveGain,
    } = await import('../audio/ambientPresets');

    // Compare default "3 AM Rain Drive" at legacy 48% Master and default 60% Master
    const legacy48 = computeLegacyAmbientEffectiveGain(0.48, 0.68);
    const calibrated48 = computeAmbientEffectiveRms(0.48, 0.68, 1.45, false);
    const calibrated60 = computeAmbientEffectiveRms(0.6, 0.78, 1.45, false);

    const boost48Db = 20 * Math.log10(calibrated48 / legacy48);
    const boost60Db = 20 * Math.log10(calibrated60 / legacy48);
    expect(boost48Db).toBeGreaterThanOrEqual(15);
    expect(boost60Db).toBeGreaterThanOrEqual(20);

    // Worst-case 10-channel full stack (all 10 at 100%, Master 100%, +6 dB Boost ON)
    const allMax = Object.fromEntries(ALL_AMBIENT_CHANNEL_IDS.map((id) => [id, 1])) as Record<
      (typeof ALL_AMBIENT_CHANNEL_IDS)[number],
      number
    >;
    const worstCasePeakLinear = computeAmbientStackOutputPeakLinear(allMax, 1.0, true);
    expect(Number.isFinite(worstCasePeakLinear)).toBe(true);
    // <= -1.0 dBFS (10^(-1/20) ~= 0.89125)
    expect(worstCasePeakLinear).toBeLessThanOrEqual(0.892);
    expect(worstCasePeakLinear).toBeGreaterThan(0.5);

    // Verify all 10 curated presets stay well within safe bounds
    for (const preset of AMBIENT_PRESETS) {
      const peak = computeAmbientStackOutputPeakLinear(preset.volumes, preset.masterVolume, false);
      expect(Number.isFinite(peak)).toBe(true);
      expect(peak).toBeLessThanOrEqual(0.892);
    }
  });

  it('preserves all 6 original channels and 5 original presets while expanding cleanly to 10 channels & 10 presets', async () => {
    const {
      ALL_AMBIENT_CHANNEL_IDS,
      AMBIENT_CHANNEL_META,
      AMBIENT_PRESETS,
      migrateAmbientPersistedState,
      sanitizeCustomAmbientPreset,
    } = await import('../audio/ambientPresets');

    expect(ALL_AMBIENT_CHANNEL_IDS).toHaveLength(10);
    expect(AMBIENT_CHANNEL_META).toHaveLength(10);
    expect(AMBIENT_PRESETS).toHaveLength(10);

    const legacyChannelIds = [
      'midnight-rain',
      'vinyl-crackle',
      'highway-cabin',
      'tape-hiss',
      'fireplace',
      'city-hum',
    ] as const;
    for (const legacyCh of legacyChannelIds) {
      expect(ALL_AMBIENT_CHANNEL_IDS).toContain(legacyCh);
    }

    const legacyPresetIds = [
      'rain-drive',
      'vinyl-booth',
      'late-fireplace',
      'highway-freestyle',
      'deep-focus-rain',
    ] as const;
    const presetIds = AMBIENT_PRESETS.map((p) => p.id);
    for (const legacyPreset of legacyPresetIds) {
      expect(presetIds).toContain(legacyPreset);
    }

    const validSet = new Set<string>(ALL_AMBIENT_CHANNEL_IDS);
    for (const preset of AMBIENT_PRESETS) {
      const keys = Object.keys(preset.volumes);
      expect(keys.length).toBeGreaterThan(0);
      for (const k of keys) {
        expect(validSet.has(k)).toBe(true);
        const v = preset.volumes[k as keyof typeof preset.volumes]!;
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }

    // Custom preset validation
    expect(
      sanitizeCustomAmbientPreset({ name: '   ', volumes: { 'midnight-rain': 0.5 } })
    ).toBeNull();
    expect(
      sanitizeCustomAmbientPreset({ name: 'Silent Mix', volumes: { 'midnight-rain': 0 } })
    ).toBeNull();
    const validCustom = sanitizeCustomAmbientPreset({
      name: '  Late Night Studio Storm  ',
      masterVolume: 0.72,
      activity: Number.NaN,
      space: 1.8,
      volumes: { 'midnight-rain': 0.75, 'distant-thunder': 0.4, 'vinyl-crackle': Number.NaN },
    });
    expect(validCustom).not.toBeNull();
    expect(validCustom!.name).toBe('Late Night Studio Storm');
    expect(validCustom!.activity).toBe(0.65);
    expect(validCustom!.space).toBe(1);
    expect(validCustom!.volumes['midnight-rain']).toBe(0.75);
    expect(validCustom!.volumes['vinyl-crackle']).toBe(0);

    // Legacy 6-channel persisted state migration backfills 4 new channels to 0 and caps custom presets at 24
    const migrated = migrateAmbientPersistedState({
      masterVolume: 0.55,
      activePresetId: 'rain-drive',
      volumes: {
        'midnight-rain': 0.7,
        'highway-cabin': 0.4,
      },
      customPresets: Array.from({ length: 30 }, (_, i) => ({
        name: `Mix ${i}`,
        volumes: { 'midnight-rain': 0.5 },
      })),
    });
    expect(migrated.masterVolume).toBe(0.55);
    expect(migrated.volumes['midnight-rain']).toBe(0.7);
    expect(migrated.volumes['distant-thunder']).toBe(0);
    expect(migrated.volumes['night-waves']).toBe(0);
    expect(migrated.volumes['wind-trees']).toBe(0);
    expect(migrated.volumes['cassette-flutter']).toBe(0);
    expect(migrated.customPresets).toHaveLength(24);
  });

  it('scales procedural event intervals monotonically with Activity and cancels 100% of timers on stop/dispose', async () => {
    const { computeAmbientEventIntervalMs } = await import('../audio/ambientPresets');
    const { AmbientEventScheduler } = await import('../audio/AmbientSoundscapeEngine');

    // Monotonic interval scaling: higher Activity => shorter interval (higher event rate)
    const slowMs = computeAmbientEventIntervalMs(2000, 5000, 0.0, 0.5);
    const midMs = computeAmbientEventIntervalMs(2000, 5000, 0.5, 0.5);
    const fastMs = computeAmbientEventIntervalMs(2000, 5000, 1.0, 0.5);
    expect(slowMs).toBeGreaterThan(midMs);
    expect(midMs).toBeGreaterThan(fastMs);

    vi.useFakeTimers();
    try {
      let rainFires = 0;
      let thunderFires = 0;
      const scheduler = new AmbientEventScheduler(() => true);
      scheduler.setActivity(0.8);
      scheduler.register({
        id: 'midnight-rain',
        baseMinMs: 600,
        baseMaxMs: 1100,
        onFire: () => {
          rainFires += 1;
        },
      });
      scheduler.register({
        id: 'distant-thunder',
        baseMinMs: 1800,
        baseMaxMs: 3200,
        onFire: () => {
          thunderFires += 1;
        },
      });

      scheduler.start();
      expect(scheduler.getPendingTimerCount()).toBe(2);

      vi.advanceTimersByTime(10_000);
      expect(rainFires).toBeGreaterThan(3);
      expect(thunderFires).toBeGreaterThan(1);

      const rainBeforeStop = rainFires;
      const thunderBeforeStop = thunderFires;
      scheduler.stop();
      expect(scheduler.getPendingTimerCount()).toBe(0);

      // Advance 60 seconds after stop -> zero stray timers fire
      vi.advanceTimersByTime(60_000);
      expect(rainFires).toBe(rainBeforeStop);
      expect(thunderFires).toBe(thunderBeforeStop);

      scheduler.start();
      expect(scheduler.getPendingTimerCount()).toBe(2);
      scheduler.dispose();
      expect(scheduler.getPendingTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves 294 Trophy Room achievements and Ambient Lab achievement unlocking', async () => {
    const achievements = computeVaultAchievements(
      {
        totalSeconds: 600,
        totalPlays: 4,
        trackPlays: {},
        eraSeconds: {},
        producerPlays: {},
        statusPlays: {},
        dailyActivity: {},
        verifiedPlayLog: [],
      },
      [],
      {
        ambientSessionsStarted: 1,
        ambientMinutes: 35,
      }
    );
    expect(achievements).toHaveLength(294);
    expect(achievements.find((a) => a.id === 'ambient-first')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'ambient-30m')?.unlocked).toBe(true);
  });
});

describe('Wave 3 — Lyric-Driven Mood Radio Classifier & Disk Cache Scanner', () => {
  it('preserves all 8 MOOD_STATIONS and 12 ERA_STATIONS IDs and routes Barbarian, Barry Bonds, Better Off Alone, and Blood On My Jeans out of Depressed / Dark Place', async () => {
    const {
      extractLyricMoodFeatures,
      evaluateTrackMoods,
      resolveSmartMoodStationEntries,
      normalizeTrackBaseTitleForDedupe,
      sanitizeRadioUserOverrides,
    } = await import('../audio/radioMoodClassifier');

    expect(MOOD_STATIONS.map((s) => s.id)).toEqual([
      'mood-dark',
      'mood-hype',
      'mood-chill',
      'mood-heartbreak',
      'mood-released',
      'mood-unreleased',
      'mood-sessions',
      'mood-surprise',
    ]);
    expect(ERA_STATIONS).toHaveLength(12);

    const darkStation = MOOD_STATIONS.find((s) => s.id === 'mood-dark')!;
    const hypeStation = MOOD_STATIONS.find((s) => s.id === 'mood-hype')!;
    const chillStation = MOOD_STATIONS.find((s) => s.id === 'mood-chill')!;
    const heartbreakStation = MOOD_STATIONS.find((s) => s.id === 'mood-heartbreak')!;

    const darkPlace = makeTrack({
      id: 'w3-dark-place',
      title: 'Dark Place',
      album: 'Unreleased',
      bpm: 78,
      musicalKey: 'Dm',
      filePath: '/music/Dark Place.flac',
    });
    const darkPlaceLrc = [
      '[00:02.00] [Chorus]',
      '[00:04.00] Stuck in a dark place, drowning in pain every lonely night',
      '[00:08.00] Anxiety eating me alive, numb inside, crying in silence',
      '[00:12.00] Trapped in my head with depression and emptiness, no way out',
      '[00:16.00] [Verse 1]',
      '[00:20.00] Overdosing on the sorrow, hopeless and broken down in the dark',
    ].join('\n');

    const barbarian = makeTrack({
      id: 'w3-barbarian',
      title: 'Barbarian',
      album: 'Fighting Demons',
      bpm: 148,
      musicalKey: 'F#m',
      filePath: '/music/Fighting Demons/Barbarian.flac',
    });
    const barbarianLrc = [
      '[00:02.00] [Chorus]',
      '[00:04.00] Pull up in a foreign, big bank, diamonds dancing on my wrist',
      '[00:08.00] Savage mode, run it up, choppa on me, flexing like a king',
      '[00:12.00] Counting racks, iced out, pull up turning up the whole block',
    ].join('\n');

    const barryBonds = makeTrack({
      id: 'w3-barry-bonds',
      title: 'Barry Bonds (v1.3)',
      album: 'Unreleased',
      bpm: 152,
      musicalKey: 'Gm',
      filePath: '/music/Barry Bonds (v1.3).mp3',
    });
    const barryBondsLrc = [
      '[00:02.00] [Chorus]',
      '[00:04.00] Hit it out the park like Barry Bonds, racks on racks',
      '[00:08.00] Kill a beat, count dead presidents, foreign coupe skrrt off',
      '[00:12.00] VVS chains, boss talk, unbeatable flex every time I step in',
    ].join('\n');

    const betterOffAlone = makeTrack({
      id: 'w3-better-off-alone',
      title: 'Better Off Alone (v1.2)',
      album: 'Unreleased',
      bpm: 136,
      musicalKey: 'Am',
      filePath: '/music/Better Off Alone (v1.2).mp3',
    });
    const betterOffAloneLrc = [
      '[00:02.00] [Chorus]',
      '[00:04.00] I am better off alone, moving on, I do not need you back',
      '[00:08.00] Done with your lies, walking away, leveling up on my own',
      '[00:12.00] Heartbreak taught me lessons, better off without you now',
    ].join('\n');

    const bloodOnMyJeans = makeTrack({
      id: 'w3-blood-on-my-jeans',
      title: 'Blood On My Jeans',
      album: 'Legends Never Die',
      bpm: 144,
      musicalKey: 'C',
      filePath: '/music/Legends Never Die/Blood On My Jeans.flac',
    });
    const bloodOnMyJeansLrc = [
      '[00:02.00] [Chorus]',
      '[00:04.00] Blood on my jeans, designer drip, falling in love with your vibe',
      '[00:08.00] Diamonds shine, ride or die romance, flexing with my baby tonight',
      '[00:12.00] Legends never die, pull up fresh in designer denim',
    ].join('\n');

    const midnightDrive = makeTrack({
      id: 'w3-midnight-drive',
      title: 'Starlight Cruise',
      album: 'Unreleased',
      bpm: 98,
      musicalKey: 'Eb',
      filePath: '/music/Starlight Cruise.flac',
    });
    const midnightDriveLrc = [
      '[00:02.00] [Chorus]',
      '[00:04.00] Midnight highway cruising under moonlight and starry skies',
      '[00:08.00] Floating slow in the clouds, peaceful breeze, dreamy late night vibe',
    ].join('\n');

    const lyricFeaturesByTrackId = {
      [darkPlace.id]: extractLyricMoodFeatures(darkPlaceLrc),
      [barbarian.id]: extractLyricMoodFeatures(barbarianLrc),
      [barryBonds.id]: extractLyricMoodFeatures(barryBondsLrc),
      [betterOffAlone.id]: extractLyricMoodFeatures(betterOffAloneLrc),
      [bloodOnMyJeans.id]: extractLyricMoodFeatures(bloodOnMyJeansLrc),
      [midnightDrive.id]: extractLyricMoodFeatures(midnightDriveLrc),
    };

    const allTracks = [darkPlace, barbarian, barryBonds, betterOffAlone, bloodOnMyJeans, midnightDrive];

    // Depressed / Dark Place must include Dark Place and EXCLUDE all 4 previously misclassified tracks!
    const darkEntries = resolveSmartMoodStationEntries(allTracks, darkStation, {
      lyricFeaturesByTrackId,
      sortMode: 'match',
    });
    const darkIds = darkEntries.map((e) => e.track.id);
    expect(darkIds).toContain(darkPlace.id);
    expect(darkIds).not.toContain(barbarian.id);
    expect(darkIds).not.toContain(barryBonds.id);
    expect(darkIds).not.toContain(betterOffAlone.id);
    expect(darkIds).not.toContain(bloodOnMyJeans.id);
    expect(darkEntries[0]?.assessment?.source).toBe('lyrics');
    expect(darkEntries[0]?.assessment?.confidencePct).toBeGreaterThanOrEqual(70);

    // Barbarian & Barry Bonds route cleanly into Hype / Rage
    const hypeEntries = resolveSmartMoodStationEntries(allTracks, hypeStation, {
      lyricFeaturesByTrackId,
      sortMode: 'match',
    });
    const hypeIds = hypeEntries.map((e) => e.track.id);
    expect(hypeIds).toContain(barbarian.id);
    expect(hypeIds).toContain(barryBonds.id);
    expect(hypeIds).not.toContain(darkPlace.id);

    // Better Off Alone routes to Heartbreak, Starlight Cruise routes to Chill / Late Night
    const heartbreakIds = resolveSmartMoodStationEntries(allTracks, heartbreakStation, {
      lyricFeaturesByTrackId,
    }).map((e) => e.track.id);
    expect(heartbreakIds).toContain(betterOffAlone.id);

    const chillIds = resolveSmartMoodStationEntries(allTracks, chillStation, {
      lyricFeaturesByTrackId,
    }).map((e) => e.track.id);
    expect(chillIds).toContain(midnightDrive.id);

    // matchTracksForStation delegates to the smart classifier too (and does not leak Legends Never Die -> dark)
    const darkViaStation = matchTracksForStation(allTracks, darkStation, { lyricFeaturesByTrackId });
    expect(darkViaStation.map((t) => t.id)).toEqual([darkPlace.id]);

    // Metadata-only fallback (no lyrics): Blood On My Jeans on "Legends Never Die" still must NOT match mood-dark!
    const bloodMetaOnly = evaluateTrackMoods(bloodOnMyJeans, null).assessments['mood-dark'];
    expect(bloodMetaOnly.qualified).toBe(false);
    expect(bloodMetaOnly.source).toBe('metadata');

    // Hook/chorus 1.6x weighting & manual hide/pin overrides + version dedupe
    const barryV2 = makeTrack({
      id: 'w3-barry-bonds-v2',
      title: 'Barry Bonds (v2)',
      bpm: 152,
      filePath: '/music/Barry Bonds (v2).mp3',
    });
    expect(normalizeTrackBaseTitleForDedupe('Barry Bonds (v1.3)')).toBe(
      normalizeTrackBaseTitleForDedupe('Barry Bonds (v2)')
    );

    const dedupedHype = resolveSmartMoodStationEntries([...allTracks, barryV2], hypeStation, {
      lyricFeaturesByTrackId: {
        ...lyricFeaturesByTrackId,
        [barryV2.id]: lyricFeaturesByTrackId[barryBonds.id]!,
      },
      dedupeVersions: true,
    });
    expect(dedupedHype.filter((e) => e.track.title.startsWith('Barry Bonds'))).toHaveLength(1);

    const overrides = sanitizeRadioUserOverrides({
      hiddenByStation: { 'mood-dark': [darkPlace.id] },
      pinnedByStation: { 'mood-dark': [midnightDrive.id] },
      sortByStation: { 'mood-dark': 'az' },
      dedupeVersions: true,
    });
    const overriddenDark = resolveSmartMoodStationEntries(allTracks, darkStation, {
      lyricFeaturesByTrackId,
      overrides,
    });
    expect(overriddenDark.map((e) => e.track.id)).toEqual([midnightDrive.id]);
    expect(overriddenDark[0]?.pinned).toBe(true);
  });

  it('scans .lrc files non-blockingly and reuses radio-mood-index.json cache across runs', async () => {
    const { scanRadioMoodLyricIndex } = await import('../../electron/radioMoodScanner');
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-mood-scan-'));
    try {
      const lyricsDir = path.join(tmpRoot, 'lyrics');
      const cachePath = path.join(tmpRoot, 'radio-mood-index.json');
      await fs.mkdir(lyricsDir, { recursive: true });

      const sidecarPath = path.join(tmpRoot, 'track-a.lrc');
      await fs.writeFile(
        sidecarPath,
        '[00:05.00] Stuck in a dark place, crying in silence, anxiety and pain\n',
        'utf8'
      );
      await fs.writeFile(
        path.join(lyricsDir, 'track-b.lrc'),
        '[00:05.00] Pull up in a foreign, big bank, diamonds dancing, flexing racks\n',
        'utf8'
      );

      const tracks = [
        { id: 'track-a', lrcPath: sidecarPath },
        { id: 'track-b', lrcPath: null },
        { id: 'track-c', lrcPath: null },
      ];

      const first = await scanRadioMoodLyricIndex({
        tracks,
        cachePath,
        lyricsDir,
        allowPathFn: () => true,
      });
      expect(first.lyricsFound).toBe(2);
      expect(first.newlyAnalyzed).toBe(2);
      expect(first.reusedFromCache).toBe(0);
      expect(first.featuresByTrackId['track-a']?.despairDensity).toBeGreaterThan(0);
      expect(first.featuresByTrackId['track-b']?.hypeFlexDensity).toBeGreaterThan(0);

      // Second run with unchanged mtimes/sizes reuses 100% from cache
      const second = await scanRadioMoodLyricIndex({
        tracks,
        cachePath,
        lyricsDir,
        allowPathFn: () => true,
      });
      expect(second.lyricsFound).toBe(2);
      expect(second.reusedFromCache).toBe(2);
      expect(second.newlyAnalyzed).toBe(0);

      // Modifying track-a invalidates only track-a
      await fs.writeFile(
        sidecarPath,
        '[00:05.00] Midnight highway cruising under starry moonlight, calm night breeze\n[00:10.00] Floating slow\n',
        'utf8'
      );
      const third = await scanRadioMoodLyricIndex({
        tracks,
        cachePath,
        lyricsDir,
        allowPathFn: () => true,
      });
      expect(third.reusedFromCache).toBe(1);
      expect(third.newlyAnalyzed).toBe(1);
      expect(third.featuresByTrackId['track-a']?.dreamyNocturnalDensity).toBeGreaterThan(0);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('Wave 3 — Clip Maker ASS Karaoke Compiler & Real Headless FFmpeg MP4 Export', () => {
  it('compiles standard & word-synced LRC into valid ASS with start clamping, S+R scaling, safe escaping, Polish UTF-8, and non-white SecondaryColour', async () => {
    const {
      compileClipAssSubtitles,
      cssColorToAssColor,
      escapeAssText,
    } = await import('../audio/clipAssCompiler');
    const { computeClipOutputDurationSec } = await import('../audio/clipRenderer');

    // ASS color conversion (&HAABBGGRR with inverted alpha)
    expect(cssColorToAssColor('#A855F7', 1)).toBe('&H00F755A8');
    expect(cssColorToAssColor('#FF0000', 0.5)).toBe('&H800000FF');

    // Safe escaping neutralizes ASS override tags & \N breaks while preserving Polish UTF-8 diacritics
    const escaped = escapeAssText('{\\an8}Zażółć gęślą jaźń \\N "999"');
    expect(escaped).not.toContain('{');
    expect(escaped).not.toContain('}');
    expect(escaped).not.toContain('\\N');
    expect(escaped).toContain('Zażółć gęślą jaźń');

    // Overlapping start cue [10.0s..14.0s] inside clip [12.0s..20.0s] at Slowed 0.80x -> clamped to 0:00:00.00!
    const enhancedLrc = [
      '[00:10.00]<00:10.00>Before <00:12.50>overlap <00:13.20>zażółć',
      '[00:14.00]<00:14.00>Second <00:15.00>line <00:16.00>{braces}',
      '[00:25.00]Out of range line',
    ].join('\n');

    const slowedDur = computeClipOutputDurationSec(12, 20, {
      enabled: true,
      speed: 0.8,
      tapePitchShift: true,
      wetMix: 0.35,
      decay: 2.8,
    });
    expect(slowedDur).toBeCloseTo(10.0, 3);

    const compiled = compileClipAssSubtitles({
      rawLrc: enhancedLrc,
      startSec: 12,
      endSec: 20,
      playbackRate: 0.8,
      aspect: '9:16',
      animationMode: 'fill',
      stylePreset: 'active',
      activeKaraoke: {
        adaptiveColor: false,
        activeTextColor: '#FFFFFF',
        wordHighlightColor: '#C084FC',
        inactiveTextColor: '#FFFFFF',
      },
      fontFamily: 'DejaVu Sans',
      includeLyrics: true,
      showHeader: true,
      hasCover: true,
      trackTitle: 'Łódź "999" {Live}',
      trackArtist: 'Juice WRLD',
      trackEra: 'DRFL',
      badgeText: 'CLEAN VOCALS · STUDIO',
    });

    expect(compiled.cueCount).toBe(2);
    expect(compiled.wordSynced).toBe(true);
    expect(compiled.outputDurationSec).toBeCloseTo(10.0, 3);
    expect(compiled.assContent).toContain('PlayResX: 1080');
    expect(compiled.assContent).toContain('PlayResY: 1920');
    // Overlapping start line is clamped cleanly to 0:00:00.00 with zero negative timestamps
    expect(compiled.assContent).toContain('Dialogue: 2,0:00:00.00,0:00:02.50,Karaoke');
    // Second line [14s..18.5s -> clamped 20s] scaled by 1/0.8 -> starts at 2.50s
    expect(compiled.assContent).toContain('Dialogue: 2,0:00:02.50,');
    expect(compiled.assContent).not.toMatch(/^Dialogue:\s*\d+,-/m);
    expect(compiled.assContent).not.toMatch(/^Dialogue:\s*\d+,[^,]+,-/m);
    expect(compiled.assContent).toContain('{\\kf');
    expect(compiled.assContent).toContain('zażółć');
    expect(compiled.assContent).toContain('Łódź "999" [Live]');
    expect(compiled.assContent).not.toContain('Out of range line');
    // SecondaryColour must NEVER be harsh pure white (&H00FFFFFF)
    expect(compiled.style.secondaryColor.toUpperCase()).not.toBe('&H00FFFFFF');

    // Aspect 16:9 safe-zone layout differs cleanly from 9:16
    const landscape = compileClipAssSubtitles({
      rawLrc: enhancedLrc,
      startSec: 12,
      endSec: 20,
      aspect: '16:9',
      stylePreset: 'warm-ember',
      fontFamily: 'DejaVu Sans',
      includeLyrics: true,
      showHeader: true,
      trackTitle: 'Test',
      trackArtist: 'Juice WRLD',
    });
    expect(landscape.assContent).toContain('PlayResX: 1920');
    expect(landscape.assContent).toContain('PlayResY: 1080');
    expect(landscape.style.marginV).toBeLessThan(compiled.style.marginV);
  });

  it('exports real MP4 karaoke video (9:16 with cover + Polish ASS, 16:9 no-cover fallback, and clean cancellation) verified by real ffprobe', async () => {
    const { spawnSync } = await import('node:child_process');
    const { compileClipAssSubtitles } = await import('../audio/clipAssCompiler');
    const {
      probeFfmpegCapabilities,
      resolveAvailableFont,
      exportClipKaraokeVideo,
      cancelClipVideoExport,
    } = await import('../../electron/clipVideoExporter');

    const caps = await probeFfmpegCapabilities(true);
    expect(caps.ffmpegAvailable).toBe(true);
    expect(caps.ffprobeAvailable).toBe(true);
    expect(caps.libx264Available).toBe(true);
    expect(caps.assFilterAvailable).toBe(true);
    expect(caps.installedFonts.length).toBeGreaterThan(0);

    const font = resolveAvailableFont('NonExistentFontXYZ', caps.installedFonts);
    expect(font.length).toBeGreaterThan(0);

    // Helper: synthesize 48 kHz stereo sine WAV
    const makeTestWav = (durationSec: number): Uint8Array => {
      const sr = 48000;
      const frames = Math.round(sr * durationSec);
      const left = new Float32Array(frames);
      const right = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        const t = i / sr;
        left[i] = Math.sin(2 * Math.PI * 220 * t) * 0.25;
        right[i] = Math.sin(2 * Math.PI * 330 * t) * 0.25;
      }
      return encodePcmChannelsToWav([left, right], sr);
    };

    const tmpOut = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-mp4-test-'));
    try {
      // Generate a real 64x64 cover PNG using ffmpeg
      const coverPath = path.join(tmpOut, 'cover.png');
      const coverGen = spawnSync('ffmpeg', [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x7C3AED:s=64x64:d=0.1',
        '-frames:v',
        '1',
        coverPath,
      ]);
      expect(coverGen.status).toBe(0);

      // 1) Full 9:16 Karaoke MP4 with cover + spectrum + Polish/special-char ASS
      const assCompiled = compileClipAssSubtitles({
        rawLrc:
          '[00:00.20]<00:00.20>Zażółć <00:00.90>gęślą <00:01.60>jaźń\n[00:02.00]Testing "quotes" & {braces}',
        startSec: 0,
        endSec: 3,
        aspect: '9:16',
        stylePreset: '999-chrome',
        fontFamily: font,
        includeLyrics: true,
        showHeader: true,
        hasCover: true,
        trackTitle: 'Święto "999" {Clip}',
        trackArtist: 'Juice WRLD',
        trackEra: 'LND',
      });

      const out916 = path.join(tmpOut, 'karaoke-916.mp4');
      const res916 = await exportClipKaraokeVideo({
        jobId: 'test-job-916',
        wavBytes: makeTestWav(3.0),
        outputPath: out916,
        durationSec: 3.0,
        aspect: '9:16',
        fps: 30,
        assContent: assCompiled.assContent,
        hasAssEvents: assCompiled.hasEvents,
        hasLyrics: assCompiled.hasLyricsEvents,
        coverImagePath: coverPath,
        showHeader: true,
        showWaveform: true,
        accentHex: '#A855F7',
        preferVaapi: true,
      });

      expect(res916.ok).toBe(true);
      expect(res916.filePath).toBe(out916);
      expect(res916.width).toBe(1080);
      expect(res916.height).toBe(1920);
      expect(res916.encoderUsed).toMatch(/^(libx264|h264_vaapi)$/);

      // Independent ffprobe verification
      const probeRes = spawnSync(
        'ffprobe',
        ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', out916],
        { encoding: 'utf8' }
      );
      expect(probeRes.status).toBe(0);
      const probed = JSON.parse(probeRes.stdout) as {
        format: { duration: string };
        streams: Array<{
          codec_type: string;
          codec_name: string;
          pix_fmt?: string;
          width?: number;
          height?: number;
          sample_rate?: string;
          channels?: number;
        }>;
      };
      const vStream = probed.streams.find((s) => s.codec_type === 'video');
      const aStream = probed.streams.find((s) => s.codec_type === 'audio');
      expect(vStream?.codec_name).toBe('h264');
      expect(vStream?.pix_fmt).toBe('yuv420p');
      expect(vStream?.width).toBe(1080);
      expect(vStream?.height).toBe(1920);
      expect(aStream?.codec_name).toBe('aac');
      expect(aStream?.sample_rate).toBe('48000');
      expect(aStream?.channels).toBe(2);
      expect(Math.abs(Number(probed.format.duration) - 3.0)).toBeLessThanOrEqual(0.25);

      // 2) No-cover + no-lyrics 16:9 dark gradient fallback
      const outFallback = path.join(tmpOut, 'fallback-169.mp4');
      const resFallback = await exportClipKaraokeVideo({
        jobId: 'test-job-fallback',
        wavBytes: makeTestWav(2.0),
        outputPath: outFallback,
        durationSec: 2.0,
        aspect: '16:9',
        fps: 30,
        assContent: null,
        hasAssEvents: false,
        hasLyrics: false,
        coverImagePath: null,
        showHeader: false,
        showWaveform: false,
        preferVaapi: false,
      });
      expect(resFallback.ok).toBe(true);
      expect(resFallback.width).toBe(1920);
      expect(resFallback.height).toBe(1080);

      // 3) Cancellation cleans up .part.mp4 and leaves no final file behind
      const outCancelled = path.join(tmpOut, 'cancelled-clip.mp4');
      const cancelPromise = exportClipKaraokeVideo({
        jobId: 'test-job-cancel',
        wavBytes: makeTestWav(18.0),
        outputPath: outCancelled,
        durationSec: 18.0,
        aspect: '9:16',
        fps: 60,
        assContent: assCompiled.assContent,
        hasAssEvents: true,
        hasLyrics: true,
        coverImagePath: coverPath,
        showHeader: true,
        showWaveform: true,
        preferVaapi: false,
        onProgress: (p) => {
          if (p.pct >= 2) {
            cancelClipVideoExport('test-job-cancel');
          }
        },
      });
      const backupCancel = setTimeout(() => {
        cancelClipVideoExport('test-job-cancel');
      }, 250);
      const resCancel = await cancelPromise;
      clearTimeout(backupCancel);

      expect(resCancel.ok).toBe(false);
      expect(resCancel.cancelled).toBe(true);

      const remainingFiles = await fs.readdir(tmpOut);
      expect(remainingFiles.some((f) => f.includes('.part.mp4'))).toBe(false);
      expect(remainingFiles).not.toContain('cancelled-clip.mp4');
    } finally {
      await fs.rm(tmpOut, { recursive: true, force: true });
    }
  }, 45_000);
});

describe('Wave 3.1 — Fullscreen-Style Karaoke Video Layout, Exact Style Inheritance & Multi-Aspect Visual Verification', () => {
  it('resolves exact adaptive green style with zero orange fallback, accurate BGR ASS conversion, and condensed display font fallback', async () => {
    const {
      cssColorToAssColor,
      resolveKaraokeVideoStyle,
      resolveKaraokeVideoFont,
      isValidHexColor,
    } = await import('../audio/resolveKaraokeVideoStyle');

    // Exact #RRGGBB -> ASS &HAABBGGRR (inverted alpha + BGR byte order)
    expect(cssColorToAssColor('#84CC16', 1)).toBe('&H0016CC84');
    expect(cssColorToAssColor('#84CC16', 0.5)).toBe('&H8016CC84');
    expect(cssColorToAssColor('#84CC16', 0)).toBe('&HFF16CC84');
    expect(isValidHexColor('#84CC16')).toBe(true);
    expect(isValidHexColor('#f97316;rm')).toBe(false);

    // Even if underlying preset stores static orange wordHighlightColor, adaptiveColor=true MUST inherit cover vibrant green!
    const adaptiveGreen = resolveKaraokeVideoStyle({
      preset: 'active',
      activeKaraoke: {
        adaptiveColor: true,
        fontFamily: "'Anton', 'Outfit', sans-serif",
        fontWeight: 800,
        textTransform: 'uppercase',
        alignment: 'center',
        highlightEffect: 'neon-glow',
        glowIntensity: 0.85,
        wordHighlightColor: '#f97316',
        activeTextColor: '#fef08a',
        inactiveTextColor: '#cbd5e1',
      },
      adaptivePalette: {
        vibrant: '#84CC16',
        dominant: '#65A30D',
        glow: 'rgba(132, 204, 22, 0.42)',
      },
      installedFonts: ['DejaVu Sans', 'Liberation Sans Narrow', 'Noto Sans'],
      installedFontFiles: {
        'Liberation Sans Narrow': '/usr/share/fonts/truetype/liberation/LiberationSansNarrow-Bold.ttf',
      },
      lineCount: 3,
    });

    expect(adaptiveGreen.isAdaptive).toBe(true);
    expect(adaptiveGreen.accentHex).toBe('#84CC16');
    expect(adaptiveGreen.activeColorHex).toBe('#84CC16');
    expect(adaptiveGreen.glowColorHex).toBe('#84CC16');
    expect(adaptiveGreen.accentHex.toLowerCase()).not.toBe('#f97316');
    expect(adaptiveGreen.textTransform).toBe('uppercase');
    expect(adaptiveGreen.bold).toBe(true);
    // Condensed display fallback selected over generic sans when Anton isn't installed locally
    expect(adaptiveGreen.fontFamily).toBe('Liberation Sans Narrow');
    expect(adaptiveGreen.fontFilePath).toBe('/usr/share/fonts/truetype/liberation/LiberationSansNarrow-Bold.ttf');
    // Pending unsung color is cohesive tinted neutral — never stark white
    expect(adaptiveGreen.pendingColorHex).not.toBe('#FFFFFF');

    // Exact Anton match when locally installed
    const exactAnton = resolveKaraokeVideoFont(
      "'Anton', 'Outfit', sans-serif",
      ['Anton', 'DejaVu Sans'],
      { Anton: '/usr/share/fonts/Anton-Regular.ttf' }
    );
    expect(exactAnton.resolvedFamily).toBe('Anton');
    expect(exactAnton.isExactMatch).toBe(true);
    expect(exactAnton.fontFilePath).toBe('/usr/share/fonts/Anton-Regular.ttf');
  });

  it('guarantees zero pairwise bounding-box overlap across 16:9, 9:16, and 1:1 for all header/spectrum/cover/lyrics/lineCount combinations', async () => {
    const { computeClipLayoutGeometry, rectsOverlap } = await import('../audio/resolveKaraokeVideoStyle');

    const aspects = ['16:9', '9:16', '1:1'] as const;
    for (const aspect of aspects) {
      for (const showHeader of [true, false]) {
        for (const showSpectrum of [true, false]) {
          for (const hasCover of [true, false]) {
            for (const hasLyrics of [true, false]) {
              for (const lineCount of [3, 5] as const) {
                const geo = computeClipLayoutGeometry({
                  aspect,
                  showHeader,
                  showSpectrum,
                  hasCover,
                  hasLyrics,
                  hasMetadata: aspect === '16:9' && showHeader,
                  lineCount,
                });

                const boxes = [
                  ['coverBox', geo.coverBox],
                  ['headerBox', geo.headerBox],
                  ['spectrumBox', geo.spectrumBox],
                  ['metadataBox', geo.metadataBox],
                  ['lyricsBox', geo.lyricsBox],
                  ['progressBarBox', geo.progressBarBox],
                ].filter((entry): entry is [string, NonNullable<typeof geo.coverBox>] => Boolean(entry[1]));

                // Every box stays cleanly inside frame bounds
                for (const [, box] of boxes) {
                  expect(box.x).toBeGreaterThanOrEqual(0);
                  expect(box.y).toBeGreaterThanOrEqual(0);
                  expect(box.x + box.width).toBeLessThanOrEqual(geo.width);
                  expect(box.y + box.height).toBeLessThanOrEqual(geo.height);
                }

                // Strictly zero pairwise overlap (with >= 4px clean separation)
                for (let i = 0; i < boxes.length; i++) {
                  for (let j = i + 1; j < boxes.length; j++) {
                    expect(
                      rectsOverlap(boxes[i]![1], boxes[j]![1], 4),
                      `Overlap between ${boxes[i]![0]} and ${boxes[j]![0]} in ${aspect} (header=${showHeader}, spec=${showSpectrum}, cover=${hasCover}, lyrics=${hasLyrics}, lines=${lineCount})`
                    ).toBe(false);
                  }
                }
              }
            }
          }
        }
      }
    }
  });

  it('compiles 3-line and 5-line karaoke stacks with glow halo and dynamic anti-overlap wrapping on 60+ char cues', async () => {
    const { compileClipAssSubtitles } = await import('../audio/clipAssCompiler');

    const fiveCueLrc = [
      '[00:00.20]First line sets the mood tonight',
      '[00:01.00]Second line comes right before the big bar',
      '[00:01.80]Living in two different time zones watching all the neon stars align zażółć',
      '[00:03.20]Fourth line follows cleanly underneath',
      '[00:03.90]Fifth line fades out smooth',
    ].join('\n');

    const compiled3 = compileClipAssSubtitles({
      rawLrc: fiveCueLrc,
      startSec: 0,
      endSec: 4.5,
      aspect: '16:9',
      lineCount: 3,
      stylePreset: 'active',
      activeKaraoke: {
        adaptiveColor: true,
        fontFamily: "'Anton', sans-serif",
        textTransform: 'uppercase',
        glowIntensity: 0.85,
      },
      adaptivePalette: { vibrant: '#84CC16' },
      includeLyrics: true,
      showHeader: true,
      showSpectrum: true,
      hasCover: true,
      trackTitle: 'Time Zones',
      trackArtist: 'Juice WRLD',
      metadata: {
        statusLabel: 'Leaked',
        eraCode: 'DRFL',
        eraName: 'Death Race for Love',
        recordedDate: '2019',
        producers: ['Nick Mira', 'DT'],
      },
    });

    expect(compiled3.style.accentHex).toBe('#84CC16');
    expect(compiled3.style.primaryColor).toBe('&H0016CC84');
    // Glow halo layer + Foreground Karaoke layer + Context prev/next + LIVE SPECTRUM + Metadata
    expect(compiled3.assContent).toContain('Style: ActiveGlow,');
    expect(compiled3.assContent).toContain('Dialogue: 1,0:00:01.80,0:00:03.20,ActiveGlow');
    expect(compiled3.assContent).toContain('Dialogue: 2,0:00:01.80,0:00:03.20,Karaoke');
    expect(compiled3.assContent).toContain('LIVE SPECTRUM');
    expect(compiled3.assContent).toContain('PRODUCERS');
    expect(compiled3.assContent).toContain('ZAŻÓŁĆ');
    // Wrapped 60+ char cue dynamically shrinks font size (\fs<smaller>) & wraps with \N
    const activeLongLine = compiled3.assContent
      .split('\n')
      .find((l) => l.startsWith('Dialogue: 2,0:00:01.80,0:00:03.20,Karaoke'));
    expect(activeLongLine).toBeDefined();
    expect(activeLongLine).toContain('\\N');
    expect(activeLongLine).toMatch(/\\fs\d+/);
    expect(compiled3.assContent).not.toContain(',OuterLine,');

    // 5-line mode emits OuterLine slots cleanly for cue 3 (has 2 prev + 2 next!)
    const compiled5 = compileClipAssSubtitles({
      rawLrc: fiveCueLrc,
      startSec: 0,
      endSec: 4.5,
      aspect: '16:9',
      lineCount: 5,
      stylePreset: 'active',
      activeKaraoke: { adaptiveColor: true, textTransform: 'uppercase' },
      adaptivePalette: { vibrant: '#84CC16' },
      includeLyrics: true,
      showHeader: true,
      showSpectrum: true,
      hasCover: true,
      trackTitle: 'Time Zones',
      trackArtist: 'Juice WRLD',
    });
    expect(compiled5.assContent).toContain('Dialogue: 0,0:00:01.80,0:00:03.20,OuterLine');
  });

  it('renders real 16:9, 9:16, and 1:1 MP4s with green #84CC16 adaptive style and verifies real midpoint frame pixels (green active lyrics, zero orange, rounded cover, isolated spectrum, 3 rows)', async () => {
    const { spawnSync } = await import('node:child_process');
    const { compileClipAssSubtitles } = await import('../audio/clipAssCompiler');
    const {
      probeFfmpegCapabilities,
      exportClipKaraokeVideo,
    } = await import('../../electron/clipVideoExporter');

    const caps = await probeFfmpegCapabilities(true);
    expect(caps.ffmpegAvailable).toBe(true);
    expect(caps.ffprobeAvailable).toBe(true);

    // Synthesize 4.0s rich multi-harmonic stereo WAV so showfreqs renders tall visible vertical bars
    const sr = 48000;
    const durationSec = 4.0;
    const frames = Math.round(sr * durationSec);
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      const t = i / sr;
      const sig =
        0.26 * Math.sin(2 * Math.PI * 110 * t) +
        0.22 * Math.sin(2 * Math.PI * 330 * t) +
        0.18 * Math.sin(2 * Math.PI * 880 * t) +
        0.14 * Math.sin(2 * Math.PI * 2200 * t);
      left[i] = sig;
      right[i] = sig;
    }
    const wavBytes = encodePcmChannelsToWav([left, right], sr);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-wave31-visual-'));
    try {
      // Bright green #84CC16 cover art (mirroring Time Zones green cover)
      const greenCoverPath = path.join(tmpDir, 'green_cover.png');
      const genCover = spawnSync('ffmpeg', [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x84CC16:s=256x256:d=0.1',
        '-frames:v',
        '1',
        greenCoverPath,
      ]);
      expect(genCover.status).toBe(0);

      const testLrc = [
        '[00:00.20]Previous lyric bar stays cleanly above center',
        '[00:01.10]<00:01.10>Living <00:01.35>in <00:01.55>different <00:01.85>time <00:02.10>zones <00:02.35>zażółć <00:02.60>gęślą <00:02.85>jaźń',
        '[00:03.10]Upcoming next lyric bar stays cleanly underneath',
      ].join('\n');

      const extractRawMidFrame = (mp4Path: string, w: number, h: number): Buffer => {
        const res = spawnSync(
          'ffmpeg',
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-ss',
            '2.0',
            '-i',
            mp4Path,
            '-frames:v',
            '1',
            '-f',
            'rawvideo',
            '-pix_fmt',
            'rgb24',
            'pipe:1',
          ],
          { maxBuffer: w * h * 3 + 1024 * 64 }
        );
        expect(res.status).toBe(0);
        const buf = res.stdout as Buffer;
        expect(buf.length).toBe(w * h * 3);
        return buf;
      };

      const scanRectStats = (
        rgb: Buffer,
        frameW: number,
        rect: { x: number; y: number; width: number; height: number }
      ) => {
        let greenAccentPx = 0;
        let orangePx = 0;
        let brightTextPx = 0;
        const yEnd = rect.y + rect.height;
        const xEnd = rect.x + rect.width;
        for (let y = rect.y; y < yEnd; y += 2) {
          for (let x = rect.x; x < xEnd; x += 2) {
            const idx = (y * frameW + x) * 3;
            const r = rgb[idx]!;
            const g = rgb[idx + 1]!;
            const b = rgb[idx + 2]!;
            if (g >= 130 && g > b + 45 && g >= r + 15) greenAccentPx += 1;
            if (r >= 210 && g >= 80 && g <= 155 && b <= 55) orangePx += 1;
            if (r + g + b >= 240) brightTextPx += 1;
          }
        }
        return { greenAccentPx, orangePx, brightTextPx };
      };

      for (const aspect of ['16:9', '9:16', '1:1'] as const) {
        const compiled = compileClipAssSubtitles({
          rawLrc: testLrc,
          startSec: 0,
          endSec: durationSec,
          aspect,
          lineCount: 3,
          stylePreset: 'active',
          activeKaraoke: {
            adaptiveColor: true,
            fontFamily: "'Anton', 'Outfit', sans-serif",
            fontWeight: 800,
            textTransform: 'uppercase',
            alignment: 'center',
            highlightEffect: 'neon-glow',
            glowIntensity: 0.85,
            wordHighlightColor: '#f97316',
          },
          adaptivePalette: {
            vibrant: '#84CC16',
            dominant: '#65A30D',
            glow: 'rgba(132, 204, 22, 0.44)',
          },
          installedFonts: caps.installedFonts,
          installedFontFiles: caps.installedFontFiles,
          includeLyrics: true,
          showHeader: true,
          showSpectrum: true,
          hasCover: true,
          trackTitle: 'Time Zones',
          trackArtist: 'Juice WRLD',
          metadata: {
            statusLabel: 'Leaked',
            eraCode: 'DRFL',
            eraName: 'Death Race for Love',
            recordedDate: '2019',
            producers: ['Nick Mira'],
          },
        });

        const outPath = path.join(tmpDir, `wave31-${aspect.replace(':', 'x')}.mp4`);
        const res = await exportClipKaraokeVideo({
          jobId: `wave31-${aspect}`,
          wavBytes,
          outputPath: outPath,
          durationSec,
          aspect,
          fps: 30,
          lineCount: 3,
          assContent: compiled.assContent,
          hasAssEvents: compiled.hasEvents,
          hasLyrics: compiled.hasLyricsEvents,
          hasMetadata: compiled.hasMetadataBlock,
          coverImagePath: greenCoverPath,
          showHeader: true,
          showWaveform: true,
          accentHex: compiled.style.accentHex,
          fontFilePath: compiled.style.resolvedVideoStyle.fontFilePath,
          preferVaapi: false,
        });

        expect(res.ok, res.error).toBe(true);
        const { width, height, coverBox, spectrumBox, lyricsBox, progressBarBox } = compiled.layout;
        expect(res.width).toBe(width);
        expect(res.height).toBe(height);

        const rawRgb = extractRawMidFrame(outPath, width, height);

        // 1. Active lyric center band is GREEN (#84CC16), NEVER orange!
        expect(lyricsBox).not.toBeNull();
        const lb = lyricsBox!;
        const centerBand = {
          x: lb.x,
          y: Math.round(lb.y + lb.height * 0.34),
          width: lb.width,
          height: Math.round(lb.height * 0.32),
        };
        const activeStats = scanRectStats(rawRgb, width, centerBand);
        expect(activeStats.greenAccentPx).toBeGreaterThan(150);
        expect(activeStats.orangePx).toBe(0);

        // 2. Three distinct lyric rows inside lyricsBox (prev above center, active at center, next below center)
        const upperBand = { x: lb.x, y: lb.y, width: lb.width, height: Math.round(lb.height * 0.36) };
        const lowerBand = {
          x: lb.x,
          y: Math.round(lb.y + lb.height * 0.64),
          width: lb.width,
          height: Math.round(lb.height * 0.36),
        };
        expect(scanRectStats(rawRgb, width, upperBand).brightTextPx).toBeGreaterThan(40);
        expect(scanRectStats(rawRgb, width, lowerBand).brightTextPx).toBeGreaterThan(40);

        // 3. LIVE SPECTRUM bars render in green inside spectrumBox
        expect(spectrumBox).not.toBeNull();
        const specStats = scanRectStats(rawRgb, width, spectrumBox!);
        expect(specStats.greenAccentPx).toBeGreaterThan(60);

        // 4. Cover art corners are genuinely rounded (outer corner masked away, center pixel vivid green)
        expect(coverBox).not.toBeNull();
        const cb = coverBox!;
        const cornerIdx = ((cb.y + 1) * width + (cb.x + 1)) * 3;
        const centerIdx = ((cb.y + Math.round(cb.height / 2)) * width + (cb.x + Math.round(cb.width / 2))) * 3;
        expect(rawRgb[centerIdx + 1]!).toBeGreaterThan(175); // vivid green center
        expect(rawRgb[cornerIdx + 1]!).toBeLessThan(120); // rounded dark masked corner!

        // 5. Thin bottom progress bar at midpoint (t=2s/4s): left quarter filled green, right quarter unfilled
        const pbY = progressBarBox.y + Math.floor(progressBarBox.height / 2);
        const pbLeftIdx = (pbY * width + (progressBarBox.x + Math.round(progressBarBox.width * 0.25))) * 3;
        const pbRightIdx = (pbY * width + (progressBarBox.x + Math.round(progressBarBox.width * 0.75))) * 3;
        expect(rawRgb[pbLeftIdx + 1]!).toBeGreaterThan(rawRgb[pbRightIdx + 1]! + 50);
      }

      // Ensure zero leftover .part.mp4 files
      const files = await fs.readdir(tmpDir);
      expect(files.some((f) => f.includes('.part.mp4'))).toBe(false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('Wave 3.2 — Declarative Non-Overlapping Layout, Cover Materialization, True 60fps Fluidity & 7 Animation Modes', () => {
  it('enforces strict sub-box containment (spectrumLabelBox + spectrumBarsBox inside spectrumBox) and 16:9 vertical clearances', async () => {
    const {
      computeClipLayoutGeometry,
      rectsOverlap,
      rectContains,
    } = await import('../audio/karaokeVideoLayout');

    for (const aspect of ['16:9', '9:16', '1:1'] as const) {
      for (const lineCount of [3, 5] as const) {
        const geo = computeClipLayoutGeometry({
          aspect,
          showHeader: true,
          showSpectrum: true,
          hasCover: true,
          hasLyrics: true,
          hasMetadata: aspect === '16:9',
          lineCount,
        });

        expect(geo.spectrumBox).not.toBeNull();
        expect(geo.spectrumLabelBox).not.toBeNull();
        expect(geo.spectrumBarsBox).not.toBeNull();

        // Both spectrumLabelBox and spectrumBarsBox MUST live strictly inside spectrumBox and never overlap each other
        expect(rectContains(geo.spectrumBox!, geo.spectrumLabelBox!)).toBe(true);
        expect(rectContains(geo.spectrumBox!, geo.spectrumBarsBox!)).toBe(true);
        expect(rectsOverlap(geo.spectrumLabelBox!, geo.spectrumBarsBox!, 4)).toBe(false);
        expect(geo.spectrumBarsBox!.y).toBeGreaterThanOrEqual(
          geo.spectrumLabelBox!.y + geo.spectrumLabelBox!.height + 4
        );

        if (aspect === '16:9') {
          expect(geo.coverBox).not.toBeNull();
          expect(geo.headerBox).not.toBeNull();
          expect(geo.metadataBox).not.toBeNull();
          expect(geo.lyricsBox).not.toBeNull();

          const coverToHeaderGap = geo.headerBox!.y - (geo.coverBox!.y + geo.coverBox!.height);
          const headerToSpectrumGap = geo.spectrumBox!.y - (geo.headerBox!.y + geo.headerBox!.height);
          const spectrumToMetaGap = geo.metadataBox!.y - (geo.spectrumBox!.y + geo.spectrumBox!.height);

          expect(coverToHeaderGap).toBeGreaterThanOrEqual(28);
          expect(headerToSpectrumGap).toBeGreaterThanOrEqual(24);
          expect(spectrumToMetaGap).toBeGreaterThanOrEqual(20);
          expect(geo.progressBarBox.y).toBeGreaterThanOrEqual(
            geo.metadataBox!.y + geo.metadataBox!.height + 8
          );
          expect(geo.progressBarBox.y).toBeGreaterThanOrEqual(
            geo.lyricsBox!.y + geo.lyricsBox!.height + 8
          );
        }
      }
    }
  });

  it('guards against DEFAULT_ADAPTIVE_PALETTE amber hijacking and resolves live CSS accent + exact ASS BGR tags', async () => {
    const {
      isDefaultFallbackAdaptivePalette,
      cssColorToAssColor,
      cssColorToAssBgrTag,
      resolveKaraokeVideoStyle,
    } = await import('../audio/resolveKaraokeVideoStyle');

    expect(
      isDefaultFallbackAdaptivePalette({
        dominant: '#d97706',
        vibrant: '#f59e0b',
        glow: 'rgba(245, 158, 11, 0.35)',
      })
    ).toBe(true);
    expect(
      isDefaultFallbackAdaptivePalette({
        dominant: '#65A30D',
        vibrant: '#84CC16',
        glow: 'rgba(132, 204, 22, 0.42)',
      })
    ).toBe(false);

    expect(cssColorToAssColor('#84CC16', 1)).toBe('&H0016CC84');
    expect(cssColorToAssBgrTag('#84CC16')).toBe('&H16CC84&');

    // When adaptivePalette is the amber default fallback but liveCssAccentHex is neon green, neon green wins!
    const resolved = resolveKaraokeVideoStyle({
      preset: 'active',
      activeKaraoke: {
        adaptiveColor: true,
        visualMode: 'pop',
        wordHighlightColor: '#f59e0b',
        textTransform: 'uppercase',
      },
      adaptivePalette: {
        dominant: '#d97706',
        vibrant: '#f59e0b',
      },
      liveCssAccentHex: '#84CC16',
      lineCount: 3,
    });

    expect(resolved.accentHex).toBe('#84CC16');
    expect(resolved.animationMode).toBe('pop');
    expect(resolved.isAdaptive).toBe(true);
  });

  it('materializes cover art from file path, file:// URL, and data:image/png;base64 into guaranteed opaque RGB24 cover.png', async () => {
    const { spawnSync } = await import('node:child_process');
    const { resolveAndMaterializeCoverPng } = await import('../../electron/clipVideoExporter');

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-cover-mat-'));
    try {
      const srcPng = path.join(tmpDir, 'src_green.png');
      const gen = spawnSync('ffmpeg', [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x84CC16:s=128x128:d=0.1',
        '-frames:v',
        '1',
        srcPng,
      ]);
      expect(gen.status).toBe(0);
      const rawBytes = await fs.readFile(srcPng);
      const dataUrl = `data:image/png;base64,${rawBytes.toString('base64')}`;

      const pathDir = path.join(tmpDir, 'from_path');
      const fileUrlDir = path.join(tmpDir, 'from_fileurl');
      const dataUrlDir = path.join(tmpDir, 'from_dataurl');
      const missingDir = path.join(tmpDir, 'from_missing');
      await Promise.all([
        fs.mkdir(pathDir, { recursive: true }),
        fs.mkdir(fileUrlDir, { recursive: true }),
        fs.mkdir(dataUrlDir, { recursive: true }),
        fs.mkdir(missingDir, { recursive: true }),
      ]);

      const fromPath = await resolveAndMaterializeCoverPng({
        tmpDir: pathDir,
        coverImagePath: srcPng,
      });
      expect(fromPath.loaded).toBe(true);
      expect(fromPath.source).toBe('file');
      expect(fromPath.coverPngPath).toBe(path.join(pathDir, 'cover.png'));

      const fromFileUrl = await resolveAndMaterializeCoverPng({
        tmpDir: fileUrlDir,
        coverImagePath: `file://${srcPng}`,
      });
      expect(fromFileUrl.loaded).toBe(true);

      const fromDataUrl = await resolveAndMaterializeCoverPng({
        tmpDir: dataUrlDir,
        coverDataUrl: dataUrl,
      });
      expect(fromDataUrl.loaded).toBe(true);
      expect(fromDataUrl.source).toBe('dataUrl');
      expect(fromDataUrl.warning).toBeUndefined();

      const fromMissing = await resolveAndMaterializeCoverPng({
        tmpDir: missingDir,
        coverImagePath: path.join(tmpDir, 'does_not_exist.png'),
      });
      expect(fromMissing.loaded).toBe(false);
      expect(fromMissing.warning).toBeTruthy();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('compiles zero-truncation 3-line & 5-line stacks and all 7 animation modes with smooth \\move glides and double-time clamping', async () => {
    const { compileClipAssSubtitles } = await import('../audio/clipAssCompiler');
    const { VALID_CLIP_ANIMATION_MODES } = await import('../audio/resolveKaraokeVideoStyle');

    const longLinesLrc = [
      '[00:00.20]Crossing over every single timezone chasing down the midnight horizon',
      '[00:01.00]Driving down the highway with the neon emerald dashboard glowing bright',
      '[00:01.90]<00:01.90>Living <00:02.15>in <00:02.35>two <00:02.55>different <00:02.85>time <00:03.10>zones <00:03.40>watching <00:03.65>constellations',
      '[00:04.00]Never letting static break the melody inside the late night studio',
      '[00:04.80]Hold the rhythm steady til the morning sunlight hits the windshield',
    ].join('\n');

    // 1. Verify ZERO ellipsis truncation on 55+ char lines in BOTH 3-line and 5-line modes
    for (const lineCount of [3, 5] as const) {
      const compiled = compileClipAssSubtitles({
        rawLrc: longLinesLrc,
        startSec: 0,
        endSec: 5.5,
        aspect: '16:9',
        lineCount,
        stylePreset: 'active',
        activeKaraoke: {
          adaptiveColor: true,
          visualMode: 'pop',
          textTransform: 'uppercase',
          glowIntensity: 0.85,
        },
        adaptivePalette: { vibrant: '#84CC16' },
        includeLyrics: true,
        showHeader: true,
        showSpectrum: true,
        hasCover: true,
        trackTitle: 'Time Zones',
        trackArtist: 'Juice WRLD',
        metadata: {
          statusLabel: 'Leaked',
          eraCode: 'DRFL',
          eraName: 'Death Race for Love',
          recordedDate: 'May 2019',
          producers: ['Nick Mira', 'DT'],
        },
      });

      const dialogueLines = compiled.assContent
        .split('\n')
        .filter((l) => l.startsWith('Dialogue:'));
      const lyricDialogues = dialogueLines.filter((l) =>
        /,(Karaoke|ActiveGlow|ContextLine|OuterLine),/.test(l)
      );

      // Zero ellipsis truncation anywhere in lyric lines!
      for (const dl of lyricDialogues) {
        expect(dl).not.toContain('…');
        expect(dl).not.toContain('...');
      }

      // Every cue's final word survives intact (including outer ±2 lines in 5-line mode)
      const joinedLyrics = lyricDialogues.join('\n');
      expect(joinedLyrics).toContain('HORIZON');
      expect(joinedLyrics).toContain('BRIGHT');
      expect(joinedLyrics).toContain('CONSTELLATIONS');
      expect(joinedLyrics).toContain('STUDIO');
      expect(joinedLyrics).toContain('WINDSHIELD');

      // Smooth \move transitions present on slot transitions
      expect(joinedLyrics).toContain('\\move(');
      // LIVE SPECTRUM + ACTIVE badges and readable two-column metadata table present
      expect(compiled.assContent).toContain('LIVE SPECTRUM');
      expect(compiled.assContent).toContain('ACTIVE');
      expect(compiled.assContent).toContain('RECORDED');
      expect(compiled.assContent).toContain('PRODUCERS');
    }

    // 2. Verify all 7 Fullscreen Karaoke animation modes emit distinct mode-faithful ASS tags
    expect(VALID_CLIP_ANIMATION_MODES).toEqual([
      'verse',
      'word',
      'pop',
      'letter',
      'fill',
      'spotlight',
      'bounce',
    ]);

    const modeOutputs = new Map<string, string>();
    for (const mode of VALID_CLIP_ANIMATION_MODES) {
      const compiled = compileClipAssSubtitles({
        rawLrc: longLinesLrc,
        startSec: 0,
        endSec: 5.5,
        aspect: '16:9',
        lineCount: 3,
        animationMode: mode,
        stylePreset: 'active',
        activeKaraoke: { adaptiveColor: true, textTransform: 'uppercase' },
        adaptivePalette: { vibrant: '#84CC16' },
        includeLyrics: true,
        showHeader: false,
        trackTitle: 'Time Zones',
        trackArtist: 'Juice WRLD',
      });

      expect(compiled.style.animationMode).toBe(mode);
      expect(compiled.assContent).toContain('\\move(');
      expect(compiled.assContent).not.toMatch(/Dialogue: \d+,-/);

      const activeCueLine = compiled.assContent
        .split('\n')
        .find((l) => l.startsWith('Dialogue: 2,0:00:01.90,0:00:04.00,Karaoke'));
      expect(activeCueLine, `Missing active cue for mode=${mode}`).toBeDefined();
      modeOutputs.set(mode, activeCueLine!);

      if (mode === 'pop' || mode === 'bounce') {
        expect(activeCueLine).toContain('\\fscx');
        expect(activeCueLine).toContain('\\fscy');
      }
      if (mode === 'fill') {
        expect(activeCueLine).toContain('\\kf');
      }
      if (mode === 'word') {
        expect(activeCueLine).toMatch(/\\1c&H[0-9A-F]{6}&\\t\(/);
      }
      if (mode === 'spotlight') {
        expect(activeCueLine).toContain('\\fscx102\\fscy102');
        const activeGlowLine = compiled.assContent
          .split('\n')
          .find((l) => l.startsWith('Dialogue: 1,0:00:01.90,0:00:04.00,ActiveGlow'));
        expect(activeGlowLine).toContain('\\blur');
      }
      if (mode === 'letter') {
        expect(activeCueLine).toMatch(/\\t\(\d+,\d+,\\1c/);
      }
    }

    // Confirm modes are genuinely distinct (not identical templates)
    expect(modeOutputs.get('pop')).not.toBe(modeOutputs.get('verse'));
    expect(modeOutputs.get('letter')).not.toBe(modeOutputs.get('fill'));
    expect(modeOutputs.get('spotlight')).not.toBe(modeOutputs.get('bounce'));

    // 3. Rapid double-time cues clamp moveDurMs <= 35% of cue duration with zero negative timestamps
    const rapidLrc = [
      '[00:00.10]Fast bar one',
      '[00:00.32]Fast bar two',
      '[00:00.54]Fast bar three',
      '[00:00.76]Fast bar four',
    ].join('\n');
    const rapidCompiled = compileClipAssSubtitles({
      rawLrc: rapidLrc,
      startSec: 0,
      endSec: 0.98,
      aspect: '16:9',
      lineCount: 3,
      animationMode: 'pop',
      stylePreset: 'active',
      adaptivePalette: { vibrant: '#84CC16' },
      includeLyrics: true,
      showHeader: false,
      trackTitle: 'Time Zones',
      trackArtist: 'Juice WRLD',
    });
    const moveMatches = [...rapidCompiled.assContent.matchAll(/\\move\([^,]+,[^,]+,[^,]+,[^,]+,(\d+),(\d+)\)/g)];
    expect(moveMatches.length).toBeGreaterThan(0);
    for (const m of moveMatches) {
      const t1 = Number(m[1]);
      const t2 = Number(m[2]);
      expect(t1).toBeGreaterThanOrEqual(0);
      expect(t2 - t1).toBeLessThanOrEqual(85); // <= 35% of 220ms (clamped cleanly)
    }
  });

  it('renders true 60fps CFR 16:9 MP4 (data-URL green cover, 3 lines, Pop mode) with zero frozen consecutive frames across transition window + clean midpoint pixels + 9:16 sanity render', async () => {
    const { spawnSync } = await import('node:child_process');
    const { compileClipAssSubtitles } = await import('../audio/clipAssCompiler');
    const {
      probeFfmpegCapabilities,
      exportClipKaraokeVideo,
    } = await import('../../electron/clipVideoExporter');

    const caps = await probeFfmpegCapabilities(true);
    expect(caps.ffmpegAvailable).toBe(true);
    expect(caps.ffprobeAvailable).toBe(true);

    // Synthesize 4.0s rich dynamic multi-harmonic stereo WAV (varying amplitude/frequency so spectrum moves every 16.67ms frame!)
    const sr = 48000;
    const durationSec = 4.0;
    const frames = Math.round(sr * durationSec);
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      const t = i / sr;
      const pulse = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.7 * t);
      const sweepHz = 220 + 680 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 2.1 * t));
      const sig =
        pulse *
        (0.28 * Math.sin(2 * Math.PI * 96 * t) +
          0.22 * Math.sin(2 * Math.PI * sweepHz * t) +
          0.18 * Math.sin(2 * Math.PI * 1420 * t) +
          0.14 * Math.sin(2 * Math.PI * 3100 * t));
      left[i] = sig;
      right[i] = sig * (0.85 + 0.15 * Math.cos(2 * Math.PI * 4.3 * t));
    }
    const wavBytes = encodePcmChannelsToWav([left, right], sr);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-wave32-60fps-'));
    try {
      // Generate bright neon green #84CC16 cover PNG and pass as data:image/png;base64,... for 16:9
      const greenCoverPath = path.join(tmpDir, 'time_zones_green.png');
      const genCover = spawnSync('ffmpeg', [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x84CC16:s=256x256:d=0.1',
        '-frames:v',
        '1',
        greenCoverPath,
      ]);
      expect(genCover.status).toBe(0);
      const coverDataUrl = `data:image/png;base64,${(await fs.readFile(greenCoverPath)).toString('base64')}`;

      // Cue switch at t=1.90s right inside our 10-frame smoothness window (frames 114..123 = 1.90s..2.05s)
      const testLrc = [
        '[00:00.20]Previous bar glides upward smoothly without clipping any words',
        '[00:01.90]<00:01.90>Living <00:02.08>in <00:02.22>two <00:02.38>different <00:02.60>time <00:02.82>zones <00:03.02>tonight',
        '[00:03.25]Upcoming bar stays crystal clear underneath the glowing line',
      ].join('\n');

      const compiled169 = compileClipAssSubtitles({
        rawLrc: testLrc,
        startSec: 0,
        endSec: durationSec,
        aspect: '16:9',
        lineCount: 3,
        animationMode: 'pop',
        stylePreset: 'active',
        activeKaraoke: {
          adaptiveColor: true,
          visualMode: 'pop',
          fontFamily: "'Anton', 'Outfit', sans-serif",
          fontWeight: 800,
          textTransform: 'uppercase',
          alignment: 'center',
          highlightEffect: 'neon-glow',
          glowIntensity: 0.85,
          wordHighlightColor: '#f59e0b',
        },
        adaptivePalette: {
          vibrant: '#84CC16',
          dominant: '#65A30D',
          glow: 'rgba(132, 204, 22, 0.44)',
        },
        installedFonts: caps.installedFonts,
        installedFontFiles: caps.installedFontFiles,
        includeLyrics: true,
        showHeader: true,
        showSpectrum: true,
        hasCover: true,
        trackTitle: 'Time Zones',
        trackArtist: 'Juice WRLD',
        metadata: {
          statusLabel: 'Leaked',
          eraCode: 'DRFL',
          eraName: 'Death Race for Love',
          recordedDate: 'May 2019',
          producers: ['Nick Mira', 'DT'],
        },
      });

      const out169 = path.join(tmpDir, 'wave32-16x9-60fps.mp4');
      const res169 = await exportClipKaraokeVideo({
        jobId: 'wave32-169-60fps',
        wavBytes,
        outputPath: out169,
        durationSec,
        aspect: '16:9',
        fps: 60,
        lineCount: 3,
        animationMode: 'pop',
        assContent: compiled169.assContent,
        hasAssEvents: compiled169.hasEvents,
        hasLyrics: compiled169.hasLyricsEvents,
        hasMetadata: compiled169.hasMetadataBlock,
        coverImagePath: null,
        coverDataUrl,
        showHeader: true,
        showWaveform: true,
        accentHex: compiled169.style.accentHex,
        fontFilePath: compiled169.style.resolvedVideoStyle.fontFilePath,
        preferVaapi: false,
        animatedBackdrop: false,
      });

      expect(res169.ok, res169.error).toBe(true);
      expect(res169.coverLoaded).toBe(true);
      expect(res169.warnings ?? []).toHaveLength(0);
      expect(res169.width).toBe(1920);
      expect(res169.height).toBe(1080);

      // 1. Strict 60fps CFR ffprobe audit (with -count_frames)
      const probeRes = spawnSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-count_frames',
          '-print_format',
          'json',
          '-show_format',
          '-show_streams',
          out169,
        ],
        { encoding: 'utf8' }
      );
      expect(probeRes.status).toBe(0);
      const probed = JSON.parse(probeRes.stdout) as {
        format: { duration: string };
        streams: Array<{
          codec_type: string;
          codec_name: string;
          pix_fmt?: string;
          width?: number;
          height?: number;
          r_frame_rate?: string;
          avg_frame_rate?: string;
          nb_read_frames?: string;
          sample_rate?: string;
          channels?: number;
        }>;
      };
      const vStream = probed.streams.find((s) => s.codec_type === 'video');
      const aStream = probed.streams.find((s) => s.codec_type === 'audio');
      expect(vStream?.codec_name).toBe('h264');
      expect(vStream?.pix_fmt).toBe('yuv420p');
      expect(vStream?.width).toBe(1920);
      expect(vStream?.height).toBe(1080);
      expect(vStream?.r_frame_rate).toBe('60/1');
      expect(vStream?.avg_frame_rate).toBe('60/1');
      const totalFrames = Number(vStream?.nb_read_frames ?? '0');
      expect(totalFrames).toBeGreaterThanOrEqual(237);
      expect(totalFrames).toBeLessThanOrEqual(243);
      expect(aStream?.codec_name).toBe('aac');
      expect(aStream?.sample_rate).toBe('48000');
      expect(aStream?.channels).toBe(2);

      // 2. True-60fps 10-consecutive-frame motion audit across transition window (frames 114..123 = t=1.90s..2.05s)
      const frameW = 1920;
      const frameH = 1080;
      const frameBytes = frameW * frameH * 3;
      const raw10 = spawnSync(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          out169,
          '-vf',
          'select=between(n\\,114\\,123)',
          '-fps_mode',
          'passthrough',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          'pipe:1',
        ],
        { maxBuffer: frameBytes * 11 }
      );
      expect(raw10.status).toBe(0);
      const framesBuf = raw10.stdout as Buffer;
      expect(framesBuf.length).toBe(frameBytes * 10);

      const {
        coverBox,
        headerBox,
        spectrumBarsBox,
        lyricsBox,
        progressBarBox,
      } = compiled169.layout;
      expect(coverBox).not.toBeNull();
      expect(headerBox).not.toBeNull();
      expect(spectrumBarsBox).not.toBeNull();
      expect(lyricsBox).not.toBeNull();

      const computeRectDelta = (
        bufA: Buffer,
        offsetA: number,
        bufB: Buffer,
        offsetB: number,
        rect: { x: number; y: number; width: number; height: number },
        stride = 2
      ): number => {
        let sumDiff = 0;
        let samples = 0;
        const yEnd = rect.y + rect.height;
        const xEnd = rect.x + rect.width;
        for (let y = rect.y; y < yEnd; y += stride) {
          for (let x = rect.x; x < xEnd; x += stride) {
            const p = (y * frameW + x) * 3;
            sumDiff +=
              Math.abs(bufA[offsetA + p]! - bufB[offsetB + p]!) +
              Math.abs(bufA[offsetA + p + 1]! - bufB[offsetB + p + 1]!) +
              Math.abs(bufA[offsetA + p + 2]! - bufB[offsetB + p + 2]!);
            samples += 3;
          }
        }
        return samples > 0 ? sumDiff / samples : 0;
      };

      const fullPairDeltas: number[] = [];
      const specPairDeltas: number[] = [];
      const lyricsPairDeltas: number[] = [];
      for (let i = 0; i < 9; i++) {
        const offA = i * frameBytes;
        const offB = (i + 1) * frameBytes;
        const specDelta = computeRectDelta(framesBuf, offA, framesBuf, offB, spectrumBarsBox!, 1);
        const lyrDelta = computeRectDelta(framesBuf, offA, framesBuf, offB, lyricsBox!, 2);
        const pbDelta = computeRectDelta(framesBuf, offA, framesBuf, offB, progressBarBox, 1);
        specPairDeltas.push(specDelta);
        lyricsPairDeltas.push(lyrDelta);
        fullPairDeltas.push(specDelta + lyrDelta + pbDelta);
      }

      // EVERY single one of the 9 consecutive 60fps frame pairs must have real motion (zero 2-3-2-3 duplicate pauses!)
      for (let i = 0; i < 9; i++) {
        expect(
          fullPairDeltas[i]!,
          `Frozen duplicate frame pair detected at transition step ${i} (spec=${specPairDeltas[i]?.toFixed(3)}, lyr=${lyricsPairDeltas[i]?.toFixed(3)})`
        ).toBeGreaterThan(0.05);
      }
      // Spectrum bars and lyric \move glide both animate smoothly across consecutive 60fps frames
      expect(specPairDeltas.filter((d) => d > 0.05).length).toBeGreaterThanOrEqual(8);
      expect(lyricsPairDeltas.filter((d) => d > 0.05).length).toBeGreaterThanOrEqual(7);

      // 3. Settled frame at t=2.40s (after the 240ms \move glide completes cleanly) for full-layout pixel audit
      const settledRaw = spawnSync(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-ss',
          '2.40',
          '-i',
          out169,
          '-frames:v',
          '1',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          'pipe:1',
        ],
        { maxBuffer: frameBytes + 65536 }
      );
      expect(settledRaw.status).toBe(0);
      const settledBuf = settledRaw.stdout as Buffer;
      expect(settledBuf.length).toBe(frameBytes);

      const scanRect = (rect: { x: number; y: number; width: number; height: number }) => {
        let greenPx = 0;
        let orangePx = 0;
        let brightPx = 0;
        for (let y = rect.y; y < rect.y + rect.height; y += 2) {
          for (let x = rect.x; x < rect.x + rect.width; x += 2) {
            const p = (y * frameW + x) * 3;
            const r = settledBuf[p]!;
            const g = settledBuf[p + 1]!;
            const b = settledBuf[p + 2]!;
            if (g >= 120 && g > b + 40 && g >= r + 10) greenPx += 1;
            if (r >= 210 && g >= 80 && g <= 155 && b <= 55) orangePx += 1;
            if (r + g + b >= 240) brightPx += 1;
          }
        }
        return { greenPx, orangePx, brightPx };
      };

      // (a) Cover card interior is VIVID GREEN (NOT empty black!), and outer rounded corner is cleanly masked
      const cb = coverBox!;
      const coverCenterP =
        ((cb.y + Math.round(cb.height / 2)) * frameW + (cb.x + Math.round(cb.width / 2))) * 3;
      const coverCornerP = ((cb.y + 1) * frameW + (cb.x + 1)) * 3;
      expect(settledBuf[coverCenterP + 1]!).toBeGreaterThan(175); // bright green cover art rendered!
      expect(settledBuf[coverCornerP + 1]!).toBeLessThan(125); // rounded corner masked away

      // (b) Blurred cover backdrop outside both columns is dark-tinted green (NOT flat #000000 black!)
      const bgSampleP = (24 * frameW + 24) * 3;
      const bgR = settledBuf[bgSampleP]!;
      const bgG = settledBuf[bgSampleP + 1]!;
      const bgB = settledBuf[bgSampleP + 2]!;
      expect(bgG).toBeGreaterThan(18);
      expect(bgG).toBeGreaterThan(bgB + 10);
      expect(bgR).toBeLessThan(bgG);

      // (c) Header title area ('Time Zones') has white text and ZERO green spectrum bars cutting across it
      const titleBand = {
        x: headerBox!.x,
        y: headerBox!.y,
        width: headerBox!.width,
        height: 46,
      };
      const titleStats = scanRect(titleBand);
      expect(titleStats.brightPx).toBeGreaterThan(40);
      expect(titleStats.greenPx).toBe(0);
      expect(titleStats.orangePx).toBe(0);

      // (d) spectrumBarsBox strictly inside spectrumBox below LIVE SPECTRUM has bright green bars & zero orange
      const specStats = scanRect(spectrumBarsBox!);
      expect(specStats.greenPx).toBeGreaterThan(60);
      expect(specStats.orangePx).toBe(0);

      // (e) Active lyric center band is green with zero orange, and all 3 rows visible in lyricsBox
      const lb = lyricsBox!;
      const activeBand = {
        x: lb.x,
        y: Math.round(lb.y + lb.height * 0.34),
        width: lb.width,
        height: Math.round(lb.height * 0.32),
      };
      const activeStats = scanRect(activeBand);
      expect(activeStats.greenPx).toBeGreaterThan(120);
      expect(activeStats.orangePx).toBe(0);
      const upperBand = { x: lb.x, y: lb.y, width: lb.width, height: Math.round(lb.height * 0.38) };
      const lowerBand = {
        x: lb.x,
        y: Math.round(lb.y + lb.height * 0.62),
        width: lb.width,
        height: Math.round(lb.height * 0.38),
      };
      expect(scanRect(upperBand).brightPx).toBeGreaterThan(30);
      expect(scanRect(lowerBand).brightPx).toBeGreaterThan(30);

      // (f) Progress bar filled green on left half, unfilled on right half
      const pbY = progressBarBox.y + Math.floor(progressBarBox.height / 2);
      const pbLeftP = (pbY * frameW + (progressBarBox.x + Math.round(progressBarBox.width * 0.25))) * 3;
      const pbRightP = (pbY * frameW + (progressBarBox.x + Math.round(progressBarBox.width * 0.75))) * 3;
      expect(settledBuf[pbLeftP + 1]!).toBeGreaterThan(settledBuf[pbRightP + 1]! + 50);

      // 4. Quick 9:16 sanity render with local file cover path
      const compiled916 = compileClipAssSubtitles({
        rawLrc: testLrc,
        startSec: 0,
        endSec: 2.0,
        aspect: '9:16',
        lineCount: 3,
        animationMode: 'bounce',
        stylePreset: 'active',
        activeKaraoke: { adaptiveColor: true, textTransform: 'uppercase' },
        adaptivePalette: { vibrant: '#84CC16' },
        installedFonts: caps.installedFonts,
        installedFontFiles: caps.installedFontFiles,
        includeLyrics: true,
        showHeader: true,
        showSpectrum: true,
        hasCover: true,
        trackTitle: 'Time Zones',
        trackArtist: 'Juice WRLD',
      });
      const out916 = path.join(tmpDir, 'wave32-9x16-sanity.mp4');
      const res916 = await exportClipKaraokeVideo({
        jobId: 'wave32-916-sanity',
        wavBytes: encodePcmChannelsToWav(
          [left.subarray(0, Math.round(sr * 2.0)), right.subarray(0, Math.round(sr * 2.0))],
          sr
        ),
        outputPath: out916,
        durationSec: 2.0,
        aspect: '9:16',
        fps: 30,
        lineCount: 3,
        animationMode: 'bounce',
        assContent: compiled916.assContent,
        hasAssEvents: compiled916.hasEvents,
        hasLyrics: compiled916.hasLyricsEvents,
        coverImagePath: greenCoverPath,
        showHeader: true,
        showWaveform: true,
        accentHex: compiled916.style.accentHex,
        fontFilePath: compiled916.style.resolvedVideoStyle.fontFilePath,
        preferVaapi: false,
      });
      expect(res916.ok, res916.error).toBe(true);
      expect(res916.coverLoaded).toBe(true);
      expect(res916.width).toBe(1080);
      expect(res916.height).toBe(1920);

      // Confirm zero leftover .part.mp4 files
      const files = await fs.readdir(tmpDir);
      expect(files.some((f) => f.includes('.part.mp4'))).toBe(false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 90_000);
});




