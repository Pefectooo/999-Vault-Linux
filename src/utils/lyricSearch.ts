export interface LocalLyricSearchHit {
  trackId: string;
  matchedLine: string;
  prevLine: string | null;
  nextLine: string | null;
  startMs: number | null;
  source: 'sidecar' | 'vault';
  matchCount: number;
  score: number;
}

export interface RemoteLyricSearchHit {
  id: string;
  title: string;
  url: string;
  status: string;
  era: string | null;
  project: string | null;
  versionLabel: string | null;
  cover: string | null;
  hasLyrics: boolean;
  durationSeconds: number | null;
  matchLineNumber: number | null;
  matchTimeSec: number | null;
  matchedLine?: string | null;
}

interface ParsedSearchLine {
  text: string;
  norm: string;
  startMs: number | null;
}

const META_TAG_RE = /^\[(ti|ar|al|au|by|re|ve|length|offset):.*\]$/i;
const LEADING_TS_RE = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/;
const ALL_LEADING_TS_RE = /^(\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/;
const INLINE_WORD_TS_RE = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;

export function normalizeLyricSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLrcLinesForSearch(rawLrc: string): ParsedSearchLine[] {
  const rawLines = rawLrc.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const out: ParsedSearchLine[] = [];

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed || META_TAG_RE.test(trimmed)) continue;

    let startMs: number | null = null;
    const tsMatch = trimmed.match(LEADING_TS_RE);
    if (tsMatch) {
      const mins = Number(tsMatch[1] ?? 0);
      const secs = Number(tsMatch[2] ?? 0);
      const fracRaw = tsMatch[3] ?? '0';
      const fracMs =
        fracRaw.length === 1
          ? Number(fracRaw) * 100
          : fracRaw.length === 2
            ? Number(fracRaw) * 10
            : Number(fracRaw.slice(0, 3));
      startMs = Math.max(0, mins * 60_000 + secs * 1000 + fracMs);
    }

    const cleanText = trimmed
      .replace(ALL_LEADING_TS_RE, '')
      .replace(INLINE_WORD_TS_RE, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanText) continue;
    const norm = normalizeLyricSearchText(cleanText);
    if (!norm) continue;
    out.push({ text: cleanText, norm, startMs });
  }

  return out;
}

/**
 * Searches a raw `.lrc` (or plain lyrics) string for a lyric snippet / verse fragment.
 * Matches exact normalized phrases first, then all-words-in-line, then adjacent 2-line bars.
 */
export function searchLyricsContent(
  rawLrc: string,
  query: string
): {
  matchedLine: string;
  prevLine: string | null;
  nextLine: string | null;
  startMs: number | null;
  matchCount: number;
  score: number;
} | null {
  const normQuery = normalizeLyricSearchText(query);
  if (normQuery.length < 2) return null;

  const queryWords = normQuery.split(' ').filter((w) => w.length > 0);
  if (queryWords.length === 0) return null;

  const lines = parseLrcLinesForSearch(rawLrc);
  if (lines.length === 0) return null;

  let bestIdx = -1;
  let bestScore = 0;
  let matchCount = 0;
  let combinedTwoLines = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    let score = 0;

    if (line.norm === normQuery) {
      score = 120;
    } else if (line.norm.includes(normQuery)) {
      // Exact contiguous phrase match inside this line
      score = 96 + Math.min(18, Math.round((normQuery.length / Math.max(1, line.norm.length)) * 18));
    } else if (queryWords.length >= 2 && queryWords.every((w) => line.norm.includes(w))) {
      // All words appear in the same line
      score = 78;
    } else if (queryWords.length >= 2 && i + 1 < lines.length) {
      // Check across two consecutive lines (when a verse wraps across two LRC bars)
      const pairNorm = `${line.norm} ${lines[i + 1]!.norm}`;
      if (pairNorm.includes(normQuery)) {
        score = 84;
        if (score > bestScore) {
          combinedTwoLines = true;
        }
      }
    }

    if (score > 0) {
      matchCount++;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
        combinedTwoLines = score === 84;
      }
    }
  }

  if (bestIdx < 0) return null;
  const bestLine = lines[bestIdx]!;
  const matchedLine =
    combinedTwoLines && lines[bestIdx + 1]
      ? `${bestLine.text} / ${lines[bestIdx + 1]!.text}`
      : bestLine.text;

  return {
    matchedLine,
    prevLine: bestIdx > 0 ? lines[bestIdx - 1]!.text : null,
    nextLine:
      combinedTwoLines && bestIdx + 2 < lines.length
        ? lines[bestIdx + 2]!.text
        : !combinedTwoLines && bestIdx + 1 < lines.length
          ? lines[bestIdx + 1]!.text
          : null,
    startMs: bestLine.startMs,
    matchCount,
    score: bestScore + Math.min(10, matchCount),
  };
}

export type BarFinderMode = 'phrase' | 'all-words' | 'rhyme';

export interface BarFinderLineHit {
  lineIndex: number;
  matchedLine: string;
  prevLine: string | null;
  nextLine: string | null;
  startMs: number | null;
  score: number;
}

export interface LyricConcordanceWord {
  word: string;
  count: number;
  trackCount: number;
}

const CONCORDANCE_STOPWORDS = new Set([
  'the', 'and', 'you', 'for', 'that', 'with', 'this', 'have', 'from', 'your', 'just', 'like',
  'what', 'when', 'they', 'them', 'been', 'will', 'were', 'then', 'than', 'into', 'dont',
  'cant', 'wont', 'aint', 'yeah', 'ooh', 'uh', 'huh', 'nah', 'yuh', 'aye', 'hey', 'whoa',
  'about', 'there', 'their', 'here', 'where', 'know', 'want', 'need', 'make', 'take', 'come',
  'back', 'down', 'over', 'out', 'all', 'but', 'not', 'are', 'was', 'his', 'her', 'she', 'him',
  'our', 'its', 'got', 'get', 'let', 'see', 'say', 'said', 'too', 'way', 'one', 'two', 'now',
  'how', 'who', 'why', 'can', 'had', 'has', 'did', 'off', 'put', 'still', 'some', 'more',
  'gonna', 'wanna', 'gotta', 'cause', 'cuz', 'imma', 'thats', 'youre', 'theyre', 'dont',
  'cant', 'ill', 'ive', 'youve', 'shes', 'hes', 'its', 'bitch', 'shit', 'fuck', 'fucking',
]);

function extractEndingWord(normLine: string): string {
  const tokens = normLine.split(' ').filter((w) => w.length > 0);
  if (tokens.length === 0) return '';
  return tokens[tokens.length - 1]!;
}

function getRhymeTail(word: string): string {
  const clean = normalizeLyricSearchText(word).replace(/\s+/g, '');
  if (clean.length <= 2) return clean;
  // Find the last vowel cluster to approximate spoken rhyme ending
  const match = clean.match(/[aeiouy]+[bcdfghjklmnpqrstvwxz]*$/);
  if (match && match[0]!.length >= 2) {
    return match[0]!;
  }
  return clean.slice(-Math.min(3, clean.length));
}

/**
 * Multi-hit Bar Finder search: returns every matching bar in a track's `.lrc` content
 * supporting exact phrase, all-words-in-bar, and rhyme-ending modes.
 */
export function searchAllLyricsHits(
  rawLrc: string,
  query: string,
  mode: BarFinderMode = 'phrase',
  maxPerTrack = 12
): BarFinderLineHit[] {
  const normQuery = normalizeLyricSearchText(query);
  if (normQuery.length < 2) return [];

  const queryWords = normQuery.split(' ').filter((w) => w.length > 0);
  if (queryWords.length === 0) return [];

  const lines = parseLrcLinesForSearch(rawLrc);
  if (lines.length === 0) return [];

  const rhymeTargetWord = queryWords[queryWords.length - 1]!;
  const rhymeTail = getRhymeTail(rhymeTargetWord);
  const hits: BarFinderLineHit[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    let score = 0;

    if (mode === 'phrase') {
      if (line.norm === normQuery) {
        score = 120;
      } else if (line.norm.includes(normQuery)) {
        score = 96 + Math.min(18, Math.round((normQuery.length / Math.max(1, line.norm.length)) * 18));
      } else if (queryWords.length >= 2 && i + 1 < lines.length) {
        const pairNorm = `${line.norm} ${lines[i + 1]!.norm}`;
        if (pairNorm.includes(normQuery)) {
          score = 84;
        }
      }
    } else if (mode === 'all-words') {
      if (queryWords.every((w) => line.norm.includes(w))) {
        score = line.norm.includes(normQuery) ? 105 : 88;
      }
    } else if (mode === 'rhyme') {
      const endWord = extractEndingWord(line.norm);
      if (endWord && endWord.length >= 2) {
        const endTail = getRhymeTail(endWord);
        if (endWord === rhymeTargetWord) {
          score = 110;
        } else if (endWord.endsWith(rhymeTargetWord) && rhymeTargetWord.length >= 2) {
          score = 98;
        } else if (rhymeTail.length >= 2 && endTail === rhymeTail) {
          score = 86;
        }
      }
    }

    if (score > 0) {
      hits.push({
        lineIndex: i,
        matchedLine: line.text,
        prevLine: i > 0 ? lines[i - 1]!.text : null,
        nextLine: i + 1 < lines.length ? lines[i + 1]!.text : null,
        startMs: line.startMs,
        score,
      });
      if (hits.length >= maxPerTrack) break;
    }
  }

  return hits;
}

/**
 * Computes recurring motif / vocabulary frequency across indexed Vault `.lrc` entries.
 */
export function computeLyricConcordance(
  entries: Array<{ trackId: string; rawLrc: string }>,
  topN = 28
): LyricConcordanceWord[] {
  const counts = new Map<string, { count: number; tracks: Set<string> }>();

  for (const entry of entries) {
    const lines = parseLrcLinesForSearch(entry.rawLrc);
    for (const line of lines) {
      const words = line.norm.split(' ');
      for (const w of words) {
        if (w.length < 3 && w !== '999') continue;
        if (CONCORDANCE_STOPWORDS.has(w)) continue;
        if (/^\d+$/.test(w) && w !== '999') continue;
        let bucket = counts.get(w);
        if (!bucket) {
          bucket = { count: 0, tracks: new Set<string>() };
          counts.set(w, bucket);
        }
        bucket.count += 1;
        bucket.tracks.add(entry.trackId);
      }
    }
  }

  return Array.from(counts.entries())
    .map(([word, data]) => ({
      word,
      count: data.count,
      trackCount: data.tracks.size,
    }))
    .filter((item) => item.count >= 2)
    .sort((a, b) => {
      if (b.trackCount !== a.trackCount) return b.trackCount - a.trackCount;
      return b.count - a.count;
    })
    .slice(0, topN);
}

/**
 * Splits a bar string into plain and highlighted segments for safe React rendering.
 */
export function highlightBarQuerySegments(
  line: string,
  query: string,
  mode: BarFinderMode
): Array<{ text: string; highlight: boolean }> {
  const trimmed = query.trim();
  if (!trimmed || !line) return [{ text: line, highlight: false }];

  if (mode === 'rhyme') {
    const match = line.match(/^(.*?)([A-Za-z0-9'’]+[^A-Za-z0-9]*)$/);
    if (!match) return [{ text: line, highlight: false }];
    const out: Array<{ text: string; highlight: boolean }> = [];
    if (match[1]) out.push({ text: match[1], highlight: false });
    if (match[2]) out.push({ text: match[2], highlight: true });
    return out;
  }

  const terms =
    mode === 'phrase'
      ? [trimmed]
      : trimmed
          .split(/\s+/)
          .filter((w) => w.length >= 2)
          .sort((a, b) => b.length - a.length);

  if (terms.length === 0) return [{ text: line, highlight: false }];
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = line.split(re);
  return parts
    .filter((p) => p.length > 0)
    .map((part) => ({
      text: part,
      highlight: terms.some((t) => part.toLowerCase() === t.toLowerCase()),
    }));
}

