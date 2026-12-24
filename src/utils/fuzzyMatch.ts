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

export function scoreTitleMatch(
  queryTitle: string,
  candidateTitle: string,
  altTitles: string[] = [],
  queryDurationSec?: number | null,
  candidateDurationSec?: number | null
): number {
  const normQ = normalizeText(queryTitle);
  if (!normQ) return 0;

  const qTokens = normQ.split(' ').filter(Boolean);
  const allCandidates = [candidateTitle, ...altTitles].map(normalizeText).filter(Boolean);
  let best = 0;

  for (const normC of allCandidates) {
    if (normQ === normC) {
      best = 1.0;
      break;
    }
    const maxLen = Math.max(normQ.length, normC.length);
    const lev = maxLen === 0 ? 0 : 1 - levenshtein(normQ, normC) / maxLen;
    const jac = tokenJaccard(normQ, normC);
    const containsBonus = normC.includes(normQ) || normQ.includes(normC) ? 0.14 : 0;
    let combined = Math.min(0.99, lev * 0.7 + jac * 0.3 + containsBonus);

    // Full-token-subset boost (e.g., "What I Claim" inside "NLMB What I Claim")
    if (qTokens.length >= 2) {
      const cTokenSet = new Set(normC.split(' ').filter(Boolean));
      const allQInC = qTokens.every((t) => cTokenSet.has(t));
      if (allQInC) combined = Math.max(combined, 0.9);
    }

    if (combined > best) best = combined;
  }

  // Slight tie-break boost when durations match closely
  if (queryDurationSec && candidateDurationSec && queryDurationSec > 10 && candidateDurationSec > 10) {
    const diff = Math.abs(queryDurationSec - candidateDurationSec);
    if (diff <= 3) best = Math.min(1, best + 0.06);
    else if (diff <= 8) best = Math.min(1, best + 0.02);
    else if (diff > 90 && best < 0.92) best = Math.max(0, best - 0.1);
  }

  return Math.round(best * 1000) / 1000;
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
