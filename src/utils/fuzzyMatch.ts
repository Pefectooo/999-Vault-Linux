export function cleanTrackTitle(input: string): string {
  return input
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/^\d{1,3}\s*[-._)]\s*/, '')
    .replace(/^(juice\s*wrld|juicethekidd|jw)\s*[-–—]\s*/i, '')
    .replace(/\s*[\[(](cdq|hq|lq|og|flac|wav|mp3|m4a|320|master|unmastered|leak|leaked|snippet|prod\.?[^)\]]*|v\d+(?:\.\d+)?|final|session)[\])]\s*/gi, ' ')
    .replace(/\s+(feat\.?|ft\.?|with)\s+[^([\]]+/gi, ' ')
    .replace(/_/g, ' ')
    .replace(/\s+v\d+(?:\.\d+)?$/i, '')
    .replace(/[^\p{L}\p{N}\s'&]+/gu, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function extractVersionHint(input: string): string | null {
  const s = input.toLowerCase();
  const vMatch = /\b(v\d+(?:\.\d+)?)\b/.exec(s);
  if (vMatch?.[1]) return vMatch[1];
  if (/\bsession\s*edit\b/.test(s)) return 'session edit';
  if (/\bstem\s*edit\b/.test(s)) return 'stem edit';
  if (/\bremix\b/.test(s)) return 'remix';
  if (/\bacoustic\b/.test(s)) return 'acoustic';
  if (/\bdemo\b/.test(s)) return 'demo';
  if (/\bog\b/.test(s)) return 'og';
  return null;
}

export function normalizeText(input: string): string {
  return cleanTrackTitle(input)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        (curr[j - 1] ?? 0) + 1,
        (prev[j] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost
      );
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j] ?? 0;
  }
  return prev[b.length] ?? 0;
}

export function tokenJaccard(a: string, b: string): number {
  const setA = new Set(a.split(' ').filter((w) => w.length > 0));
  const setB = new Set(b.split(' ').filter((w) => w.length > 0));
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function extractAlternateTitles(record: unknown): string[] {
  if (!record || typeof record !== 'object') return [];
  const obj = record as Record<string, unknown>;
  const fields = [obj.altTitles, obj.alternate_titles, obj.aka, obj.other_names];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of fields) {
    if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'string') {
          const trimmed = item.trim();
          const key = trimmed.toLowerCase();
          if (trimmed && !seen.has(key)) {
            seen.add(key);
            out.push(trimmed);
          }
        }
      }
    } else if (typeof val === 'string') {
      for (const part of val.split(/[;,|\n]+|\s+\/\s+/)) {
        const trimmed = part.trim();
        const key = trimmed.toLowerCase();
        if (trimmed && !seen.has(key)) {
          seen.add(key);
          out.push(trimmed);
        }
      }
    }
  }
  return out;
}

const NOISE_PAREN_PATTERN =
  /^(?:prod\.?\b.*|feat\.?\b.*|ft\.?\b.*|with\b.*|cdq|hq|lq|og(?:\s*(?:file|mix|version))?|flac|wav|mp3|m4a|320(?:kbps)?|256(?:kbps)?|128(?:kbps)?|master(?:ed)?|unmastered|remaster(?:ed)?|leak(?:ed)?|snippet|final|session(?:\s*edit)?|studio\s*session|stem(?:\s*edit)?|stems?|v\d+(?:\.\d+)?|ver(?:sion)?\.?\s*\d+(?:\.\d+)?|demo|alt(?:ernate)?|official\s*(?:audio|video|music\s*video|lyric\s*video)?|audio|lyric\s*video|explicit|clean|bonus(?:\s*track)?|intro|outro|unmixed|extended|instrumental|acapella|open\s*verse)$/i;

/**
 * Extracts meaningful parenthetical or bracketed alternate titles / subtitles
 * (e.g. `Obsessed (Cerebral)` -> `['Cerebral']`, `Track (aka Real Name)` -> `['Real Name']`)
 * while filtering out production/bitrate/version noise tags.
 */
export function extractMeaningfulSubtitles(input: string): string[] {
  if (!input) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /[\[(]([^)\]]{2,64})[\])]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    const raw = (m[1] ?? '').trim();
    if (!raw || NOISE_PAREN_PATTERN.test(raw)) continue;
    const stripped = raw.replace(/^(?:aka|fka|also\s+known\s+as)\s*[:\-–—]?\s*/i, '').trim();
    if (!stripped || NOISE_PAREN_PATTERN.test(stripped)) continue;
    const norm = normalizeText(stripped);
    if (norm.length >= 2 && !seen.has(norm)) {
      seen.add(norm);
      out.push(stripped);
    }
  }
  return out;
}

function stripParentheticals(input: string): string {
  return input.replace(/\s*[\[(][^)\]]*[\])]\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export interface CatalogMatchQuery {
  title: string;
  fileName?: string | null;
  altTitles?: string[];
  durationSec?: number | null;
  artist?: string | null;
  eraCode?: string | null;
}

export interface CatalogMatchCandidate {
  title: string;
  altTitles?: string[];
  durationSec?: number | null;
  artist?: string | null;
  eraCode?: string | null;
  versionLabel?: string | null;
}

export type DurationGuardStatus = 'match' | 'warn' | 'mismatch' | 'unknown';

export interface CatalogMatchScore {
  confidence: number;
  titleScore: number;
  aliasMatched: boolean;
  matchedQueryForm: string;
  matchedCandidateForm: string;
  durationDeltaSec: number | null;
  durationRatio: number | null;
  durationGuardStatus: DurationGuardStatus;
  autoApplySafe: boolean;
  reason: string;
}

function formatDeltaCompact(sec: number): string {
  const rounded = Math.round(sec);
  if (rounded < 60) return `${rounded}s`;
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function normalizeArtistTokens(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !['feat', 'ft', 'and', 'with', 'the'].includes(w));
}

function areArtistsConsistent(a?: string | null, b?: string | null): boolean {
  const tokA = normalizeArtistTokens(a);
  const tokB = normalizeArtistTokens(b);
  if (tokA.length === 0 || tokB.length === 0) return true;
  const isJuice = (toks: string[]) =>
    toks.some((t) => t === 'juice' || t === 'wrld' || t === 'juicethekidd' || t === 'jw');
  if (isJuice(tokA) && isJuice(tokB)) return true;
  const setB = new Set(tokB);
  return tokA.some((t) => setB.has(t));
}

interface TitleForm {
  raw: string;
  norm: string;
  isPrimary: boolean;
}

function collectTitleForms(
  primaryTitle: string,
  extraTitles: string[] = [],
  fileName?: string | null
): TitleForm[] {
  const forms: TitleForm[] = [];
  const seen = new Set<string>();

  const pushForm = (raw: string, isPrimary: boolean) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const norm = normalizeText(trimmed);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    forms.push({ raw: trimmed, norm, isPrimary });
  };

  pushForm(primaryTitle, true);
  const basePrimary = stripParentheticals(primaryTitle);
  if (basePrimary && basePrimary !== primaryTitle) {
    pushForm(basePrimary, true);
  }
  for (const sub of extractMeaningfulSubtitles(primaryTitle)) {
    pushForm(sub, false);
  }

  if (fileName) {
    pushForm(fileName, true);
    const baseFile = stripParentheticals(fileName);
    if (baseFile && baseFile !== fileName) {
      pushForm(baseFile, true);
    }
    for (const sub of extractMeaningfulSubtitles(fileName)) {
      pushForm(sub, false);
    }
  }

  for (const alt of extraTitles) {
    pushForm(alt, false);
    const baseAlt = stripParentheticals(alt);
    if (baseAlt && baseAlt !== alt) {
      pushForm(baseAlt, false);
    }
    for (const sub of extractMeaningfulSubtitles(alt)) {
      pushForm(sub, false);
    }
  }

  return forms;
}

function scorePairSimilarity(normQ: string, normC: string): { score: number; exact: boolean } {
  if (normQ === normC) return { score: 1.0, exact: true };

  const qTokens = normQ.split(' ').filter(Boolean);
  const cTokens = normC.split(' ').filter(Boolean);
  const maxLen = Math.max(normQ.length, normC.length);
  const lev = maxLen === 0 ? 0 : 1 - levenshtein(normQ, normC) / maxLen;
  const jac = tokenJaccard(normQ, normC);

  const shorterLen = Math.min(normQ.length, normC.length);
  const lenRatio = maxLen === 0 ? 0 : shorterLen / maxLen;
  const hasMeaningfulContains =
    (normC.includes(normQ) || normQ.includes(normC)) &&
    (lenRatio >= 0.55 || (Math.min(qTokens.length, cTokens.length) >= 2 && lenRatio >= 0.4));
  const containsBonus = hasMeaningfulContains ? 0.14 : 0;

  let combined = Math.min(0.95, lev * 0.68 + jac * 0.32 + containsBonus);

  // Full multi-token subset boost (e.g., "What I Claim" inside "NLMB What I Claim")
  if (qTokens.length >= 2) {
    const cTokenSet = new Set(cTokens);
    const allQInC = qTokens.every((t) => cTokenSet.has(t));
    if (allQInC && qTokens.length / Math.max(1, cTokens.length) >= 0.5) {
      combined = Math.max(combined, 0.9);
    }
  }

  return { score: Math.round(combined * 1000) / 1000, exact: false };
}

/**
 * Shared candidate-scoring helper used across juicewrld.io catalog matching,
 * Auto-Tagger, Song Info, and Lyrics Sync Modal.
 *
 * Enforces:
 * - Primary title + alias (`altTitles`/`aka`) + meaningful parenthetical subtitle matching.
 * - Strict duration guard:
 *   - `<= 5s`: match bonus (required for 100% confidence)
 *   - `6–20s` (and `<= 15%` ratio): warning penalty, capped below 95%
 *   - `> 20s` OR `> 15%` ratio: strong penalty, hard-capped `<= 0.60`, `autoApplySafe = false`
 */
export function scoreCatalogCandidate(
  query: CatalogMatchQuery,
  candidate: CatalogMatchCandidate
): CatalogMatchScore {
  const qForms = collectTitleForms(query.title, query.altTitles ?? [], query.fileName);
  const cForms = collectTitleForms(candidate.title, candidate.altTitles ?? []);

  if (qForms.length === 0 || cForms.length === 0) {
    return {
      confidence: 0,
      titleScore: 0,
      aliasMatched: false,
      matchedQueryForm: query.title,
      matchedCandidateForm: candidate.title,
      durationDeltaSec: null,
      durationRatio: null,
      durationGuardStatus: 'unknown',
      autoApplySafe: false,
      reason: 'Empty title or candidate',
    };
  }

  let bestTitleScore = 0;
  let bestExact = false;
  let bestAliasMatched = false;
  let bestQForm = qForms[0]!;
  let bestCForm = cForms[0]!;

  for (const qf of qForms) {
    for (const cf of cForms) {
      const { score, exact } = scorePairSimilarity(qf.norm, cf.norm);
      const isAlias = !qf.isPrimary || !cf.isPrimary;
      const better =
        score > bestTitleScore ||
        (score === bestTitleScore && exact && !bestExact) ||
        (score === bestTitleScore && exact === bestExact && !isAlias && bestAliasMatched);
      if (better) {
        bestTitleScore = score;
        bestExact = exact;
        bestAliasMatched = isAlias;
        bestQForm = qf;
        bestCForm = cf;
      }
    }
  }

  const artistConsistent = areArtistsConsistent(query.artist, candidate.artist);
  const qEra = (query.eraCode ?? '').trim().toUpperCase();
  const cEra = (candidate.eraCode ?? '').trim().toUpperCase();
  const eraConsistent = !qEra || !cEra || qEra === cEra;

  let confidence = bestTitleScore;

  // Mild version-hint tie-break (never overrides duration guard)
  const qVersionHint = extractVersionHint(`${query.title} ${query.fileName ?? ''}`);
  if (qVersionHint) {
    const cVersionText = `${candidate.title} ${candidate.versionLabel ?? ''}`.toLowerCase();
    if (cVersionText.includes(qVersionHint)) {
      confidence = Math.min(0.99, confidence + 0.03);
    }
  }

  if (!artistConsistent) {
    confidence = Math.max(0, confidence - 0.1);
  }
  if (!eraConsistent) {
    confidence = Math.max(0, confidence - 0.03);
  }

  const qDur = typeof query.durationSec === 'number' && query.durationSec > 10 ? query.durationSec : null;
  const cDur =
    typeof candidate.durationSec === 'number' && candidate.durationSec > 10
      ? candidate.durationSec
      : null;

  let durationDeltaSec: number | null = null;
  let durationRatio: number | null = null;
  let durationGuardStatus: DurationGuardStatus = 'unknown';

  if (qDur !== null && cDur !== null) {
    durationDeltaSec = Math.round(Math.abs(qDur - cDur) * 10) / 10;
    durationRatio = Math.round((durationDeltaSec / Math.max(qDur, cDur)) * 1000) / 1000;

    if (durationDeltaSec <= 5) {
      durationGuardStatus = 'match';
      if (bestExact && artistConsistent && eraConsistent) {
        confidence = 1.0;
      } else {
        confidence = Math.min(0.94, confidence + 0.04);
      }
    } else if (durationDeltaSec <= 20 && durationRatio <= 0.15) {
      durationGuardStatus = 'warn';
      confidence = Math.min(0.91, Math.max(0, confidence - 0.08));
    } else {
      durationGuardStatus = 'mismatch';
      const cap = bestExact ? 0.6 : 0.55;
      confidence = Math.min(cap, Math.max(0, confidence - 0.38));
    }
  } else {
    // Without verified duration on both sides, reserve 100% strictly for duration-verified exact matches.
    if (bestExact && artistConsistent && eraConsistent) {
      confidence = Math.min(0.95, confidence);
    } else {
      confidence = Math.min(0.92, confidence);
    }
  }

  confidence = Math.round(confidence * 1000) / 1000;

  const autoApplySafe =
    durationGuardStatus !== 'mismatch' &&
    artistConsistent &&
    confidence >= 0.72 &&
    bestTitleScore >= 0.78 &&
    (durationGuardStatus !== 'warn' || bestTitleScore >= 0.9);

  const reasonParts: string[] = [];
  if (bestExact) {
    reasonParts.push(bestAliasMatched ? 'Exact alias match' : 'Exact title match');
  } else if (bestTitleScore >= 0.85) {
    reasonParts.push(bestAliasMatched ? 'Close alias match' : 'Close title match');
  } else {
    reasonParts.push(`Title similarity ${Math.round(bestTitleScore * 100)}%`);
  }

  if (durationGuardStatus === 'match' && durationDeltaSec !== null) {
    reasonParts.push(`duration Δ${formatDeltaCompact(durationDeltaSec)}`);
  } else if (durationGuardStatus === 'warn' && durationDeltaSec !== null) {
    reasonParts.push(`duration warning Δ${formatDeltaCompact(durationDeltaSec)}`);
  } else if (durationGuardStatus === 'mismatch' && durationDeltaSec !== null) {
    const pct = Math.round((durationRatio ?? 0) * 100);
    reasonParts.push(`duration mismatch Δ${formatDeltaCompact(durationDeltaSec)} (${pct}%)`);
  }

  if (!artistConsistent) {
    reasonParts.push('artist mismatch');
  }

  return {
    confidence,
    titleScore: bestTitleScore,
    aliasMatched: bestAliasMatched,
    matchedQueryForm: bestQForm.raw,
    matchedCandidateForm: bestCForm.raw,
    durationDeltaSec,
    durationRatio,
    durationGuardStatus,
    autoApplySafe,
    reason: reasonParts.join(' · '),
  };
}

export function scoreTitleMatch(
  queryTitle: string,
  candidateTitle: string,
  altTitles: string[] = [],
  queryDurationSec?: number | null,
  candidateDurationSec?: number | null
): number {
  return scoreCatalogCandidate(
    {
      title: queryTitle,
      durationSec: queryDurationSec,
    },
    {
      title: candidateTitle,
      altTitles,
      durationSec: candidateDurationSec,
    }
  ).confidence;
}

export function buildSearchQueryFromTrack(title: string, fileName: string): string {
  const cleanedTitle = cleanTrackTitle(title);
  if (cleanedTitle.length >= 2) return cleanedTitle;
  return cleanTrackTitle(fileName);
}

export function fuzzySubsequenceScore(query: string, target: string): number {
  const q = query.trim().toLowerCase();
  const t = target.toLowerCase();
  if (!q) return 0;
  if (t.includes(q)) {
    return t.startsWith(q) ? 100 : 80 - Math.min(20, t.indexOf(q) * 0.5);
  }
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      streak++;
      score += 4 + streak * 2;
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? Math.min(70, score) : 0;
}
