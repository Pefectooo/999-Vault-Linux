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
