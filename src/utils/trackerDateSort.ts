import type { TrackerCatalogSong } from '../types';

export interface ParsedTrackerDate {
  /** Sortable YYYY-MM-DD key (never null when valid). */
  iso: string;
  precision: 'day' | 'month' | 'year';
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function pad2(n: number): string {
  return String(Math.max(1, Math.min(31, Math.floor(n)))).padStart(2, '0');
}

/**
 * Pure parser normalizing genuine `juicewrld.io` date fields into a deterministic
 * sortable YYYY-MM-DD key. Returns `null` when missing/unparseable so callers can
 * push unknown dates strictly last in both ascending and descending sorts.
 */
export function parseTrackerDateEntry(
  entry?: { date?: string | null; text?: string | null } | null
): ParsedTrackerDate | null {
  if (!entry) return null;
  const candidates = [entry.date, entry.text].filter(
    (s): s is string => typeof s === 'string' && s.trim().length > 0
  );

  for (const raw of candidates) {
    const clean = raw.trim();
    // 1. ISO date: YYYY-MM-DD or YYYY-MM-DDTHH...
    const isoMatch = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (isoMatch) {
      const y = isoMatch[1]!;
      const m = Number(isoMatch[2]);
      const d = Number(isoMatch[3]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return { iso: `${y}-${pad2(m)}-${pad2(d)}`, precision: 'day' };
      }
    }

    // 2. ISO month: YYYY-MM
    const isoMonthMatch = clean.match(/^(\d{4})-(\d{1,2})$/);
    if (isoMonthMatch) {
      const m = Number(isoMonthMatch[2]);
      if (m >= 1 && m <= 12) {
        return { iso: `${isoMonthMatch[1]!}-${pad2(m)}-01`, precision: 'month' };
      }
    }

    // 3. Human date or range: "January 19-20, 2019", "Jan 5, 2020", "March 2018"
    const humanMatch = clean.match(
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?\s*(?:(\d{1,2})(?:\s*[-–/]\s*\d{1,2})?(?:st|nd|rd|th)?,?\s*)?(\d{4})\b/i
    );
    if (humanMatch) {
      const mName = humanMatch[1]!.toLowerCase();
      const m = MONTH_INDEX[mName];
      const y = humanMatch[3]!;
      if (m) {
        if (humanMatch[2]) {
          const d = Number(humanMatch[2]);
          if (d >= 1 && d <= 31) {
            return { iso: `${y}-${pad2(m)}-${pad2(d)}`, precision: 'day' };
          }
        }
        return { iso: `${y}-${pad2(m)}-01`, precision: 'month' };
      }
    }

    // 4. Fuzzy seasonal/year labels: "Late 2015", "Early 2018", "Mid 2019", "2019"
    const fuzzyMatch = clean.match(/\b(early|mid|late)?\s*(\d{4})\b/i);
    if (fuzzyMatch) {
      const qual = (fuzzyMatch[1] || '').toLowerCase();
      const y = fuzzyMatch[2]!;
      if (qual === 'early') return { iso: `${y}-02-01`, precision: 'month' };
      if (qual === 'mid') return { iso: `${y}-06-15`, precision: 'month' };
      if (qual === 'late') return { iso: `${y}-11-01`, precision: 'month' };
      return { iso: `${y}-01-01`, precision: 'year' };
    }
  }

  return null;
}

/**
 * Ranks songs for `newest-leaked` / `oldest-leaked`:
 * - Tier 0: Leaked tracks with a valid `dates.surfaced` leak date
 * - Tier 1: Leaked tracks with unknown/missing leak date
 * - Tier 2: Released / Unsurfaced tracks (never mixed ahead of leaks!)
 */
export function compareTrackerLeakDate(
  a: TrackerCatalogSong,
  b: TrackerCatalogSong,
  direction: 'newest' | 'oldest'
): number {
  const aParsed = parseTrackerDateEntry(a.dates?.surfaced);
  const bParsed = parseTrackerDateEntry(b.dates?.surfaced);

  const tierOf = (s: TrackerCatalogSong, parsed: ParsedTrackerDate | null): number => {
    const isLeaked = s.status === 'leaked';
    if (isLeaked && parsed) return 0;
    if (isLeaked) return 1;
    return 2;
  };

  const ta = tierOf(a, aParsed);
  const tb = tierOf(b, bParsed);
  if (ta !== tb) return ta - tb;

  if (ta === 0 && aParsed && bParsed) {
    const cmp =
      direction === 'newest'
        ? bParsed.iso.localeCompare(aParsed.iso)
        : aParsed.iso.localeCompare(bParsed.iso);
    if (cmp !== 0) return cmp;
  }

  return a.title.localeCompare(b.title);
}

/**
 * Compares any general Tracker date column (`recorded` / `released`) putting
 * missing/unknown dates deterministically LAST in both directions.
 */
export function compareTrackerDateField(
  a: TrackerCatalogSong,
  b: TrackerCatalogSong,
  field: 'recorded' | 'released',
  direction: 'newest' | 'oldest'
): number {
  const aParsed = parseTrackerDateEntry(a.dates?.[field]);
  const bParsed = parseTrackerDateEntry(b.dates?.[field]);
  if (aParsed && !bParsed) return -1;
  if (!aParsed && bParsed) return 1;
  if (aParsed && bParsed) {
    const cmp =
      direction === 'newest'
        ? bParsed.iso.localeCompare(aParsed.iso)
        : aParsed.iso.localeCompare(bParsed.iso);
    if (cmp !== 0) return cmp;
  }
  return a.title.localeCompare(b.title);
}

export function formatTrackerReleaseOrLeakLabel(song: TrackerCatalogSong): string {
  if (song.status === 'leaked') {
    return song.dates?.surfaced?.text || song.dates?.surfaced?.date || 'Unknown';
  }
  if (song.status === 'released') {
    return song.dates?.released?.text || song.dates?.released?.date || '—';
  }
  return song.dates?.released?.text || song.dates?.surfaced?.text || '—';
}
