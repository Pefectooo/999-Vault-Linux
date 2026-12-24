import { ERA_STATIONS } from '../constants/eras';
import { extractAlternateTitles, normalizeText } from './fuzzyMatch';
import { getEffectiveCoverUrl } from './format';
import type {
  AudioPoolFilter,
  AudioTrack,
  EraYearResult,
  GameGuessFeedback,
  GameModeId,
  GameSongRecord,
  JuiceWrldSongDetail,
  LyricLine,
  TrackerCatalogSong,
  TrackStatus,
} from '../types';

/** Progressive clip durations for Mode 1 (Audio Guess) */
export const AUDIO_GUESS_DURATIONS = [0.5, 1, 2, 4, 8, 15] as const;
export const AUDIO_GUESS_MAX_ATTEMPTS = 5;

/** Progressive snippet durations for Mode 4 (Unsurfaced Snippets — null means Full Snippet) */
export const UNSURFACED_CLIP_DURATIONS: Array<number | null> = [2, 4, 7, 12, null];
export const UNSURFACED_MAX_ATTEMPTS = 5;

export const LYRIC_GUESS_MAX_ATTEMPTS = 5;
export const ERA_YEAR_CLIP_DURATION = 5;

/** Exact 11 Era Tag pills for Mode 3 (Era & Year Challenge) */
export interface VaultleEraOption {
  code: string;
  label: string;
  fullName: string;
  accent: string;
}

const MODE3_ERA_CODES = [
  'JUTE',
  'AFF',
  'HIH',
  'JW999',
  'BDM',
  'ND',
  'GBGR',
  'WOD',
  'DRFL',
  'OUT',
  'POST',
] as const;

export const VAULTLE_ERA_OPTIONS: VaultleEraOption[] = MODE3_ERA_CODES.map((code) => {
  const st = ERA_STATIONS.find((e) => e.eraCode?.toUpperCase() === code);
  const labelMap: Record<string, string> = {
    JUTE: 'JUTE',
    AFF: 'AFF',
    HIH: 'HIH 999',
    JW999: 'JW 999',
    BDM: 'BDM',
    ND: 'ND </3',
    GBGR: 'GB&GR',
    WOD: 'WOD',
    DRFL: 'DRFL',
    OUT: 'OUT',
    POST: 'POST',
  };
  return {
    code,
    label: labelMap[code] ?? st?.shortName ?? code,
    fullName: st?.name ?? code,
    accent: st?.accent ?? '#a855f7',
  };
});

export const VAULTLE_ERA_CODE_SET = new Set<string>(MODE3_ERA_CODES);
export const VAULTLE_YEARS = [2015, 2016, 2017, 2018, 2019] as const;

/** Local calendar date key YYYY-MM-DD for Daily Challenge seeding */
export function getTodayDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Previous calendar day YYYY-MM-DD relative to a given YYYY-MM-DD key */
export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return '';
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return getTodayDateKey(dt);
}

/** Deterministic FNV-1a 32-bit string hash */
export function hashSeed(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic Mulberry32 PRNG */
export function createSeededRng(seedStr: string): () => number {
  let a = hashSeed(seedStr) || 0x999999;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministically shuffle a copy of an array using a seed string */
export function seededShuffle<T>(items: readonly T[], seedStr: string): T[] {
  const arr = [...items];
  const rng = createSeededRng(seedStr);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

export function extractYearFromDateText(
  isoOrText?: string | null
): number | null {
  if (!isoOrText) return null;
  const match = /\b(201[4-9]|202[0-9])\b/.exec(isoOrText);
  if (!match) return null;
  const y = parseInt(match[1]!, 10);
  return Number.isNaN(y) ? null : y;
}

export function inferEraCodeFromLabel(raw?: string | null): string | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (VAULTLE_ERA_CODE_SET.has(upper) || upper === 'WIL') return upper;
  const cleaned = upper.replace(/[^A-Z0-9]/g, '');
  if (cleaned === 'HIH999' || cleaned === 'HEARTBREAKINHOLLYWOOD') return 'HIH';
  if (cleaned === 'JW999' || cleaned === 'JUICEWRLD999') return 'JW999';
  if (cleaned === 'GBGR' || cleaned === 'GOODBYEANDGOODRIDDANCE') return 'GBGR';
  if (cleaned === 'DRFL' || cleaned === 'DEATHRACEFORLOVE') return 'DRFL';
  if (cleaned === 'WOD' || cleaned === 'WRLDONDRUGS') return 'WOD';
  if (cleaned === 'OUT' || cleaned === 'OUTSIDERS' || cleaned === 'THEOUTSIDERS') return 'OUT';
  if (cleaned === 'POST' || cleaned === 'POSTHUMOUS') return 'POST';
  if (cleaned === 'BDM' || cleaned === 'BINGEDRINKINGMUSIC') return 'BDM';
  if (cleaned === 'ND' || cleaned === 'NOTHINGSDIFFERENT') return 'ND';
  if (cleaned === 'AFF' || cleaned === 'AFFLICTION') return 'AFF';
  if (cleaned === 'JUTE' || cleaned === 'JUICEDUPTHEEP') return 'JUTE';
  return null;
}

/**
 * Merge juicewrld.io catalog songs + user's local library into a unified deduplicated pool
 * for game selection, local fallback lookup, and fast autocomplete with AKA aliases.
 */
export function buildUnifiedGamePool(
  catalogSongs: TrackerCatalogSong[],
  localTracks: AudioTrack[]
): GameSongRecord[] {
  const localByJwId = new Map<string, AudioTrack>();
  const localByNormTitle = new Map<string, AudioTrack>();

  for (const t of localTracks) {
    if (t.juicewrldId && !localByJwId.has(t.juicewrldId)) {
      localByJwId.set(t.juicewrldId, t);
    }
    const norm = normalizeText(t.title);
    if (norm && !localByNormTitle.has(norm)) {
      localByNormTitle.set(norm, t);
    }
  }

  const records: GameSongRecord[] = [];
  const usedLocalIds = new Set<string>();
  const seenCatalogIds = new Set<string>();

  for (const song of catalogSongs) {
    if (!song.id || seenCatalogIds.has(song.id)) continue;
    seenCatalogIds.add(song.id);

    const local =
      localByJwId.get(song.id) ?? localByNormTitle.get(normalizeText(song.title));
    if (local) usedLocalIds.add(local.id);

    const alts = Array.from(
      new Set([
        ...extractAlternateTitles(song),
        ...(local?.altTitles ?? []),
      ].filter((a) => normalizeText(a) !== normalizeText(song.title)))
    );

    const recYear =
      extractYearFromDateText(song.dates?.recorded?.date) ??
      extractYearFromDateText(song.dates?.recorded?.text) ??
      extractYearFromDateText(local?.recordedDate) ??
      extractYearFromDateText(song.dates?.released?.date) ??
      extractYearFromDateText(song.dates?.previewed?.date) ??
      (local?.year && local.year >= 2015 && local.year <= 2026 ? local.year : null);

    const eraCode = inferEraCodeFromLabel(song.era ?? local?.eraCode);
    const eraInfo = ERA_STATIONS.find((e) => e.eraCode?.toUpperCase() === eraCode);

    records.push({
      id: song.id,
      catalogId: song.id,
      localTrackId: local?.id ?? null,
      localFilePath: local?.filePath ?? null,
      title: song.title,
      altTitles: alts,
      status: song.status,
      eraCode,
      eraName: eraInfo?.name ?? local?.eraName ?? song.era ?? null,
      recordedYear: recYear,
      recordedDateText: song.dates?.recorded?.text ?? local?.recordedDate ?? null,
      previewedDateText: song.dates?.previewed?.text ?? local?.previewedDate ?? null,
      releasedDateText: song.dates?.released?.text ?? local?.releasedDate ?? null,
      producers: (local?.producers ?? []).map((p) => p.name).filter(Boolean),
      coverUrl: song.cover ?? (local ? getEffectiveCoverUrl(local) : null),
      durationSec: song.duration?.seconds ?? local?.duration ?? 0,
      hasAudio: Boolean(song.hasAudio || local?.filePath),
      hasLyrics: Boolean(song.hasLyrics || local?.hasSyncedLyrics || local?.lrcPath),
      notes: local?.notes ? [...local.notes] : [],
      snippetCount: local?.snippetCount ?? 0,
      url: song.url ?? null,
    });
  }

  // Add unmatched local tracks so users with offline local libraries can always play!
  for (const t of localTracks) {
    if (usedLocalIds.has(t.id)) continue;
    const eraCode = inferEraCodeFromLabel(t.eraCode ?? t.eraName);
    const eraInfo = ERA_STATIONS.find((e) => e.eraCode?.toUpperCase() === eraCode);
    const recYear =
      extractYearFromDateText(t.recordedDate) ??
      extractYearFromDateText(t.releasedDate) ??
      (t.year && t.year >= 2015 && t.year <= 2026 ? t.year : null);

    records.push({
      id: `local:${t.id}`,
      catalogId: t.juicewrldId ?? null,
      localTrackId: t.id,
      localFilePath: t.filePath,
      title: t.title,
      altTitles: t.altTitles ?? [],
      status: (t.status as TrackStatus) ?? 'leaked',
      eraCode,
      eraName: eraInfo?.name ?? t.eraName ?? null,
      recordedYear: recYear,
      recordedDateText: t.recordedDate ?? null,
      previewedDateText: t.previewedDate ?? null,
      releasedDateText: t.releasedDate ?? null,
      producers: (t.producers ?? []).map((p) => p.name).filter(Boolean),
      coverUrl: getEffectiveCoverUrl(t),
      durationSec: t.duration || 0,
      hasAudio: true,
      hasLyrics: Boolean(t.hasSyncedLyrics || t.lrcPath),
      notes: t.notes ? [...t.notes] : [],
      snippetCount: (t.customSnippets?.length ?? 0) + (t.snippetCount ?? 0),
      url: null,
    });
  }

  return records;
}

/** Merge live `JuiceWrldSongDetail` metadata into a `GameSongRecord` */
export function enrichGameSongWithDetail(
  song: GameSongRecord,
  detail: JuiceWrldSongDetail | null
): GameSongRecord {
  if (!detail) return song;
  const alts = Array.from(
    new Set([
      ...song.altTitles,
      ...extractAlternateTitles(detail),
    ].filter((a) => normalizeText(a) !== normalizeText(detail.title || song.title)))
  );
  const producers =
    detail.credits?.producers?.map((p) => p.name).filter(Boolean) ?? song.producers;
  const recYear =
    extractYearFromDateText(detail.dates?.recorded?.date) ??
    extractYearFromDateText(detail.dates?.recorded?.text) ??
    song.recordedYear;
  const eraCode = inferEraCodeFromLabel(detail.era) ?? song.eraCode;
  return {
    ...song,
    title: detail.title || song.title,
    altTitles: alts,
    status: detail.status ?? song.status,
    eraCode,
    eraName: detail.eraName ?? song.eraName,
    recordedYear: recYear,
    recordedDateText: detail.dates?.recorded?.text ?? song.recordedDateText,
    previewedDateText: detail.dates?.previewed?.text ?? song.previewedDateText,
    releasedDateText: detail.dates?.released?.text ?? song.releasedDateText,
    producers: producers.length > 0 ? producers : song.producers,
    coverUrl: detail.cover ?? song.coverUrl,
    durationSec: detail.duration?.seconds ?? song.durationSec,
    hasAudio: Boolean(detail.hasAudio || song.localFilePath),
    hasLyrics: Boolean(detail.hasLyrics || song.hasLyrics),
    notes: detail.notes && detail.notes.length > 0 ? detail.notes : song.notes,
    snippetCount: Math.max(song.snippetCount, detail.snippets ?? 0),
    url: detail.url ?? song.url,
  };
}

/** Filter pool for Mode 1 (Audio Guess) */
export function filterAudioGuessPool(
  pool: GameSongRecord[],
  filter: AudioPoolFilter
): GameSongRecord[] {
  return pool.filter((s) => {
    if (!s.hasAudio && !s.localFilePath) return false;
    // Exclude unsurfaced & raw studio sessions from Mode 1 (full tracks only)
    if (s.status === 'unsurfaced' || s.status === 'session') return false;
    if (filter === 'released') return s.status === 'released';
    if (filter === 'unreleased') return s.status === 'leaked';
    return s.status === 'released' || s.status === 'leaked';
  });
}

/** Filter pool for Mode 2 (Lyric Guess) */
export function filterLyricGuessPool(pool: GameSongRecord[]): GameSongRecord[] {
  return pool.filter(
    (s) => s.hasLyrics && s.status !== 'session'
  );
}

/** Filter pool for Mode 3 (Era & Year Challenge: valid Era in 11 pills + Year 2015–2019 + playable audio) */
export function filterEraYearPool(pool: GameSongRecord[]): GameSongRecord[] {
  return pool.filter((s) => {
    if (!s.hasAudio && !s.localFilePath) return false;
    if (s.status === 'unsurfaced' || s.status === 'session') return false;
    if (!s.eraCode || !VAULTLE_ERA_CODE_SET.has(s.eraCode)) return false;
    if (!s.recordedYear || s.recordedYear < 2015 || s.recordedYear > 2019) return false;
    return true;
  });
}

/**
 * STRICT Pool Filter for Mode 4 (Unsurfaced Snippets — Grails Only):
 * Strictly requires `status === 'unsurfaced'` (strictly excluding Released, Leaked, and Session tracks).
 */
export function filterStrictUnsurfacedPool(pool: GameSongRecord[]): GameSongRecord[] {
  return pool.filter((s) => s.status === 'unsurfaced');
}

/**
 * CRITICAL Smart AKA Win Matcher:
 * Submitting ANY valid official title OR any AKA alias of the target song counts as a win.
 */
export function isCorrectSongGuess(
  guessed: Pick<GameSongRecord, 'id' | 'catalogId' | 'title' | 'altTitles'> | string,
  target: Pick<GameSongRecord, 'id' | 'catalogId' | 'title' | 'altTitles'>
): boolean {
  const targetNorms = new Set<string>();
  const addTarget = (val?: string | null) => {
    const n = normalizeText(val ?? '');
    if (n.length >= 2) targetNorms.add(n);
  };
  addTarget(target.title);
  for (const a of target.altTitles) addTarget(a);

  if (typeof guessed === 'string') {
    const gNorm = normalizeText(guessed);
    return gNorm.length >= 2 && targetNorms.has(gNorm);
  }

  if (guessed.id === target.id) return true;
  if (guessed.catalogId && target.catalogId && guessed.catalogId === target.catalogId) return true;

  const guessNorms = [guessed.title, ...guessed.altTitles]
    .map((v) => normalizeText(v))
    .filter((v) => v.length >= 2);

  return guessNorms.some((g) => targetNorms.has(g));
}

export interface SongSearchSuggestion {
  song: GameSongRecord;
  matchedAlias: string | null;
  score: number;
}

/** Fast autocomplete matching official titles + all AKA aliases */
export function searchGameSongs(
  query: string,
  pool: GameSongRecord[],
  limit = 10
): SongSearchSuggestion[] {
  const q = normalizeText(query);
  if (q.length < 1) return [];

  const qTokens = q.split(' ').filter(Boolean);
  const results: SongSearchSuggestion[] = [];

  for (const song of pool) {
    const titleNorm = normalizeText(song.title);
    let bestScore = 0;
    let matchedAlias: string | null = null;

    if (titleNorm === q) {
      bestScore = 100;
    } else if (titleNorm.startsWith(q)) {
      bestScore = 90;
    } else if (titleNorm.includes(q)) {
      bestScore = 76;
    } else if (qTokens.length > 1 && qTokens.every((tok) => titleNorm.includes(tok))) {
      bestScore = 68;
    }

    for (const alt of song.altTitles) {
      const altNorm = normalizeText(alt);
      if (!altNorm) continue;
      let sc = 0;
      if (altNorm === q) sc = 96;
      else if (altNorm.startsWith(q)) sc = 86;
      else if (altNorm.includes(q)) sc = 72;
      else if (qTokens.length > 1 && qTokens.every((tok) => altNorm.includes(tok))) sc = 64;
      if (sc > bestScore) {
        bestScore = sc;
        matchedAlias = alt;
      }
    }

    if (bestScore > 0) {
      // Slight tie-breaker boost for tracks with cover/local ownership
      const tieBonus = song.localTrackId ? 0.5 : 0;
      results.push({ song, matchedAlias, score: bestScore + tieBonus });
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.song.title.localeCompare(b.song.title))
    .slice(0, limit);
}

/** Directional hint evaluator for Mode 1 (Audio Guess) */
export function evaluateAudioGuess(
  guessed: GameSongRecord,
  target: GameSongRecord,
  matchedAlias?: string | null
): GameGuessFeedback {
  const correct = isCorrectSongGuess(guessed, target);
  const eraMatch: 'same' | 'different' | 'unknown' =
    guessed.eraCode && target.eraCode
      ? guessed.eraCode === target.eraCode
        ? 'same'
        : 'different'
      : 'unknown';

  let yearDirection: 'exact' | 'earlier' | 'later' | 'unknown' = 'unknown';
  if (guessed.recordedYear && target.recordedYear) {
    if (guessed.recordedYear === target.recordedYear) yearDirection = 'exact';
    else if (target.recordedYear < guessed.recordedYear) yearDirection = 'earlier';
    else yearDirection = 'later';
  }

  return {
    guessId: guessed.id,
    guessTitle: guessed.title,
    matchedAlias: matchedAlias ?? null,
    correct,
    eraMatch,
    guessedEra: guessed.eraCode,
    yearDirection,
    guessedYear: guessed.recordedYear,
  };
}

/** Mode 3 Era & Year scoring */
export function scoreEraYearGuess(
  pickedEra: string,
  pickedYear: number,
  targetEra: string,
  targetYear: number
): EraYearResult {
  const eraOk = pickedEra.toUpperCase() === targetEra.toUpperCase();
  const yearOk = pickedYear === targetYear;
  if (eraOk && yearOk) {
    return { pickedEra, pickedYear, targetEra, targetYear, tier: 'perfect', points: 100 };
  }
  if (eraOk) {
    return { pickedEra, pickedYear, targetEra, targetYear, tier: 'era-only', points: 50 };
  }
  if (yearOk) {
    return { pickedEra, pickedYear, targetEra, targetYear, tier: 'year-only', points: 50 };
  }
  return { pickedEra, pickedYear, targetEra, targetYear, tier: 'miss', points: 0 };
}

const SECTION_HEADER_RE =
  /^(\[.*\]|\((?:intro|outro|chorus|hook|verse|bridge|pre-chorus|post-chorus|refrain|interlude|skit|instrumental)[^)]*\)|(?:intro|outro|chorus|hook|verse\s*\d*|bridge|pre-chorus|refrain)\s*:?)$/i;

const ADLIB_ONLY_WORDS = new Set([
  'uh', 'uhh', 'uh-huh', 'yeah', 'yea', 'yuh', 'ayy', 'aye', 'ay', 'oh', 'ooh', 'ooo',
  'woah', 'whoa', 'skrrt', 'skrt', 'brrt', 'grrah', 'haha', 'hahaha', 'ha', 'nah', 'no',
  'hey', 'yo', 'mmm', 'hmm', 'la', 'na', 'da', '999', 'let', 'lets', 'go', 'okay', 'ok',
  'what', 'huh', 'woo', 'whew', 'bitch', 'man', 'yee', 'yah',
]);

function isAdlibOnlyLine(line: string): boolean {
  const stripped = line.replace(/\([^)]*\)/g, ' ').trim();
  const effective = stripped.length > 0 ? stripped : line.replace(/[()]/g, '').trim();
  const words = normalizeText(effective).split(' ').filter(Boolean);
  if (words.length < 3) return true;
  const nonAdlibs = words.filter((w) => !ADLIB_ONLY_WORDS.has(w) && w.length >= 2);
  return nonAdlibs.length < 2;
}

function lineContainsTitle(
  line: string,
  songTitle: string,
  altTitles: string[]
): boolean {
  const normLine = normalizeText(line);
  if (!normLine) return true;
  const paddedLine = ` ${normLine} `;

  const titleCandidates = [songTitle, ...altTitles]
    .map((t) => normalizeText(t.replace(/\([^)]*\)/g, ' ')))
    .filter((t) => t.length >= 4);

  for (const t of titleCandidates) {
    if (paddedLine.includes(` ${t} `) || normLine === t) {
      return true;
    }
  }
  return false;
}

/**
 * Extract a clean 6-line lyric window for Mode 2 (Lyric Guess),
 * filtering out section headers like [Chorus], adlib-only lines, and lines containing the song title.
 */
export function extractCleanLyricExcerpt(
  lines: LyricLine[],
  songTitle: string,
  altTitles: string[],
  seedStr: string
): string[] {
  const cleanLines: string[] = [];

  for (const l of lines) {
    const raw = (l.text ?? '').trim();
    if (!raw || raw.length < 14) continue;
    if (SECTION_HEADER_RE.test(raw)) continue;
    if (/^(produced by|written by|mixed by|engineered by|lyrics? by)/i.test(raw)) continue;
    if (/^[♪♫•.\-\s]+$/.test(raw)) continue;
    if (isAdlibOnlyLine(raw)) continue;
    if (lineContainsTitle(raw, songTitle, altTitles)) continue;

    // Avoid consecutive duplicate chorus repeats
    if (cleanLines.length > 0 && normalizeText(cleanLines[cleanLines.length - 1]!) === normalizeText(raw)) {
      continue;
    }
    cleanLines.push(raw);
  }

  if (cleanLines.length < 3) return cleanLines;

  const windowSize = Math.min(6, cleanLines.length);
  const maxStart = Math.max(0, cleanLines.length - windowSize);
  const rng = createSeededRng(`lyric:${seedStr}`);
  // Prefer lines slightly past the intro when possible
  const start = maxStart > 0 ? Math.floor(rng() * (maxStart + 1)) : 0;
  return cleanLines.slice(start, start + windowSize);
}

/** Redact official title & AKA aliases from snippet context/notes (Mode 4 Attempt 4 hint) */
export function redactSongTitleFromText(
  text: string,
  title: string,
  altTitles: string[]
): string {
  if (!text) return '';
  let out = text;
  const targets = [title, ...altTitles]
    .map((t) => t.replace(/\([^)]*\)/g, '').trim())
    .filter((t) => t.length >= 3)
    .sort((a, b) => b.length - a.length);

  for (const t of targets) {
    const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '[REDACTED]');
  }
  return out.trim();
}

/** First-letter & word-count hint for Mode 4 Attempt 5 */
export function buildFirstLetterWordCountHint(title: string): string {
  const core = title.replace(/\([^)]*\)/g, '').trim() || title.trim();
  const words = core.split(/\s+/).filter(Boolean);
  const masked = words
    .map((w) => {
      const first = w[0] ?? '';
      const restLen = Math.max(0, w.length - 1);
      return `${first.toUpperCase()}${restLen > 0 ? ' ' + '_ '.repeat(Math.min(restLen, 8)).trim() : ''}`;
    })
    .join('   ');
  const wordLabel = words.length === 1 ? '1 word' : `${words.length} words`;
  return `${masked}  ·  ${wordLabel}`;
}

/** Build spoiler-free Share Result grid for clipboard */
export function buildShareResultText(params: {
  mode: GameModeId;
  playStyle: 'daily' | 'endless';
  dateKey: string;
  won: boolean;
  guesses: GameGuessFeedback[];
  maxAttempts: number;
  eraYearResult?: EraYearResult | null;
  streak?: number;
}): string {
  const modeLabels: Record<GameModeId, string> = {
    audio: 'Audio Guess',
    lyrics: 'Lyric Guess',
    'era-year': 'Era & Year',
    unsurfaced: 'Unsurfaced Grail',
  };

  const tag = params.playStyle === 'daily' ? `#${params.dateKey}` : 'Endless';
  const header = `999 Vaultle ${tag} — ${modeLabels[params.mode]}`;

  if (params.mode === 'era-year' && params.eraYearResult) {
    const r = params.eraYearResult;
    const eraBox = r.pickedEra.toUpperCase() === r.targetEra.toUpperCase() ? '🟩' : '🟥';
    const yrBox = r.pickedYear === r.targetYear ? '🟩' : '🟥';
    const tierLabel =
      r.tier === 'perfect'
        ? 'PERFECT 100/100'
        : r.tier === 'era-only'
          ? 'Era Match · 50/100'
          : r.tier === 'year-only'
            ? 'Year Match · 50/100'
            : '0/100';
    const streakLine = params.streak && params.streak > 1 ? `\n🔥 Streak: ${params.streak}` : '';
    return `${header}\nEra ${eraBox} · Year ${yrBox} (${tierLabel})${streakLine}\n999 Vault`;
  }

  const cells: string[] = [];
  for (let i = 0; i < params.maxAttempts; i++) {
    const g = params.guesses[i];
    if (!g) {
      cells.push('⬜');
    } else if (g.correct) {
      cells.push('🟩');
    } else if (g.skipped) {
      cells.push('⬛');
    } else if (g.eraMatch === 'same' || g.yearDirection === 'exact') {
      cells.push('🟨');
    } else {
      cells.push('🟥');
    }
  }

  const scoreStr = params.won ? `${params.guesses.length}/${params.maxAttempts}` : `X/${params.maxAttempts}`;
  const streakLine = params.streak && params.streak > 1 ? `\n🔥 Streak: ${params.streak}` : '';
  return `${header} ${scoreStr}\n${cells.join('')}${streakLine}\n999 Vault`;
}
