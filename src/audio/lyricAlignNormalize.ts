/**
 * Pure TypeScript text normalizer for CTC forced alignment (MMS-300M / wav2vec2).
 *
 * Guarantees strict 1:1 display token preservation:
 * `prepareLineForAlignment(...).tokens.length === text.trim().split(/\s+/).length`
 * (when line is non-empty). Punctuation-only tokens stay attached with `isPunctuation: true`
 * and skip CTC alignment.
 */

const SECTION_HEADER_REGEX =
  /^\[\s*(?:verse|chorus|pre[- ]?chorus|post[- ]?chorus|bridge|outro|intro|hook|refrain|interlude|break|instrumental|solo|skit|spoken|tag|beat|drop|part|prod\.?|produced)[^\]]*\]$/i;
const MULTIPLIER_ONLY_REGEX = /^\(\s*[x×]?\s*\d+\s*[x×]?\s*\)$/i;
const MUSIC_OR_EMPTY_REGEX = /^[\s♪♫♩♬🎵🎶•·….\-—–_~*"'`“”‘’,;:!?()[\]{}|/\\]+$/u;

export const DEFAULT_MMS_VOCAB_CHARS = new Set<string>(
  "abcdefghijklmnopqrstuvwxyz'".split('')
);

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];

const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

export const INITIALISM_MAP: Record<string, string[]> = {
  ap: ['a', 'p'],
  og: ['o', 'g'],
  vip: ['v', 'i', 'p'],
  la: ['l', 'a'],
  ny: ['n', 'y'],
  tv: ['t', 'v'],
  suv: ['s', 'u', 'v'],
  mvp: ['m', 'v', 'p'],
  rip: ['r', 'i', 'p'],
  ptsd: ['p', 't', 's', 'd'],
  bmw: ['b', 'm', 'w'],
  amg: ['a', 'm', 'g'],
  dm: ['d', 'm'],
  id: ['i', 'd'],
  ok: ['o', 'k'],
  nlmb: ['n', 'l', 'm', 'b'],
  gbgr: ['g', 'b', 'g', 'r'],
  drfl: ['d', 'r', 'f', 'l'],
};

const KEEP_WHOLE_UPPERCASE = new Set(['goat', 'nasa', 'yolo', 'mula', 'swat', 'lean', 'perc', 'percs']);

export const CONTRACTION_MAP: Record<string, string[]> = {
  "y'know": ['ya', 'know'],
  yknow: ['ya', 'know'],
  "gon'": ['gon'],
  gon: ['gon'],
  gonna: ['gonna'],
  imma: ['imma'],
  "i'ma": ['imma'],
  "ain't": ["ain't"],
  "'til": ['til'],
  "'cause": ['cause'],
  "'burb": ['burb'],
  "'burbs": ['burbs'],
  "'em": ['em'],
  "'bout": ['bout'],
  "'round": ['round'],
  "poppin'": ['poppin'],
  "chefin'": ['chefin'],
  "sippin'": ['sippin'],
  "thinkin'": ['thinkin'],
  "walkin'": ['walkin'],
  "runnin'": ['runnin'],
  "crossin'": ['crossin'],
  "droppin'": ['droppin'],
  "trippin'": ['trippin'],
  "flexin'": ['flexin'],
  "smokin'": ['smokin'],
  "ballin'": ['ballin'],
  "chillin'": ['chillin'],
  "ridin'": ['ridin'],
  "nothin'": ['nothin'],
  "somethin'": ['somethin'],
  "fuckin'": ['fuckin'],
  tryna: ['tryna'],
  outta: ['outta'],
  fucked: ['fucked'],
};

export interface PreservedToken {
  text: string;
  isAdlib: boolean;
  isPunctuation: boolean;
}

export interface NormalizedAlignmentToken {
  index: number;
  originalText: string;
  normalizedWords: string[];
  ctcText: string;
  isAdlib: boolean;
  isPunctuation: boolean;
}

export interface PreparedAlignmentLine {
  lineIndex: number;
  lrcStartMs: number;
  lrcEndMs: number;
  text: string;
  skipped: boolean;
  tokens: NormalizedAlignmentToken[];
}

export function isNonVocalOrSectionLine(text: string): boolean {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return true;
  if (SECTION_HEADER_REGEX.test(trimmed)) return true;
  if (MULTIPLIER_ONLY_REGEX.test(trimmed)) return true;
  if (MUSIC_OR_EMPTY_REGEX.test(trimmed)) return true;
  return false;
}

export function isPunctuationOnlyToken(token: string): boolean {
  const trimmed = String(token ?? '').trim();
  if (!trimmed) return true;
  const alnum = trimmed.replace(/[^\p{L}\p{N}]+/gu, '');
  return alnum.length === 0;
}

/**
 * Splits a line on whitespace preserving EVERY token 1:1 while tracking multi-token
 * parenthetical/bracketed ad-lib depth: e.g. `(Uh)`, `(Yeah, yeah)`, `[Skrrt]`.
 */
export function tokenizeLinePreservingAll(text: string): PreservedToken[] {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return [];
  const rawTokens = trimmed.split(/\s+/);
  const out: PreservedToken[] = [];
  let parenDepth = 0;
  let bracketDepth = 0;

  for (const raw of rawTokens) {
    let opens = 0;
    let closes = 0;
    for (const ch of raw) {
      if (ch === '(') opens++;
      else if (ch === ')') closes++;
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    }
    const startsInAdlib = parenDepth > 0 || bracketDepth > 0 || raw.startsWith('(') || raw.startsWith('[');
    const endsInsideOnly =
      (opens > closes && raw.startsWith('(')) ||
      (raw.startsWith('[') && !raw.includes(']'));
    const hasBothWrappers =
      (/^\([^)]*\)[,.;:!?—–…"']*$/.test(raw)) || (/^\[[^\]]*\][,.;:!?—–…"']*$/.test(raw));
    const isAdlib = hasBothWrappers || startsInAdlib || endsInsideOnly;

    parenDepth = Math.max(0, parenDepth + opens - closes);

    out.push({
      text: raw,
      isAdlib,
      isPunctuation: isPunctuationOnlyToken(raw),
    });
  }

  return out;
}

export function expandNumberToWords(rawDigits: string): string[] {
  const digits = rawDigits.replace(/\D/g, '');
  if (!digits) return [];

  // Iconic area/zip/brand codes spoken digit-by-digit ("oh" for 0)
  if (digits === '90210') return ['nine', 'oh', 'two', 'one', 'oh'];
  if (digits === '999') return ['nine', 'nine', 'nine'];
  if (digits.length >= 4) {
    return digits.split('').map((d) => (d === '0' ? 'oh' : (ONES[Number(d)] ?? '')));
  }

  const n = Number(digits);
  if (!Number.isFinite(n)) return [];
  if (digits.length === 3 && digits.startsWith('0')) {
    return digits.split('').map((d) => (d === '0' ? 'oh' : (ONES[Number(d)] ?? '')));
  }
  if (n < 20) return [ONES[n]!];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const r = n % 10;
    return r === 0 ? [TENS[t]!] : [TENS[t]!, ONES[r]!];
  }
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (rem === 0) return [ONES[h]!, 'hundred'];
  return [ONES[h]!, 'hundred', ...expandNumberToWords(String(rem))];
}

function stripDiacriticsAscii(s: string): string {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

function filterToVocab(word: string, vocabSet: Set<string>): string {
  let out = '';
  for (const ch of word.toLowerCase()) {
    if (vocabSet.has(ch)) out += ch;
  }
  // Drop lone apostrophes after filtering
  return out.replace(/^'+|'+$/g, '');
}

/**
 * Normalizes a single lyric display token into one or more CTC-ready lowercase word strings
 * filtered strictly against the active model's `vocab.json` character set.
 */
export function normalizeTokenForAlignment(
  rawToken: string,
  vocabSet: Set<string> = DEFAULT_MMS_VOCAB_CHARS
): string[] {
  if (isPunctuationOnlyToken(rawToken)) return [];

  // Normalize smart quotes/dashes and peel outer wrapping punctuation/quotes/brackets
  let core = stripDiacriticsAscii(rawToken)
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/^["()[\]{}.,;:!?—–\-/\\]+/, '')
    .replace(/["()[\]{}.,;:!?—–\-/\\]+$/, '')
    .trim();

  if (!core) return [];

  // Keep original casing clue for initialism expansion (e.g. "AP", "OG", "VIP", "GOAT")
  const alphaOnly = core.replace(/[^A-Za-z]/g, '');
  const lower = core.toLowerCase();

  // Check exact contraction/slang dictionary first (keeps Y'know?, gon', 'til, 'cause, 'burb)
  if (CONTRACTION_MAP[lower]) {
    return CONTRACTION_MAP[lower]!
      .map((w) => filterToVocab(w, vocabSet))
      .filter(Boolean);
  }

  // Handle pure digits (e.g. 90210, 6, 999)
  if (/^\d+$/.test(core)) {
    return expandNumberToWords(core)
      .map((w) => filterToVocab(w, vocabSet))
      .filter(Boolean);
  }

  // Handle known initialisms (only when written uppercase/matching map and NOT whole-word like GOAT)
  const lowerAlpha = alphaOnly.toLowerCase();
  if (
    INITIALISM_MAP[lowerAlpha] &&
    !KEEP_WHOLE_UPPERCASE.has(lowerAlpha) &&
    (alphaOnly === alphaOnly.toUpperCase() || lowerAlpha === 'ap' || lowerAlpha === 'nlmb')
  ) {
    // Wait: avoid falsely expanding lowercase word "ok"/"la" only if plain prose? Keep known music initialisms when uppercase or exact.
    if (alphaOnly === alphaOnly.toUpperCase() || lowerAlpha === 'nlmb') {
      return INITIALISM_MAP[lowerAlpha]!
        .map((w) => filterToVocab(w, vocabSet))
        .filter(Boolean);
    }
  }

  // Split internal dashes/slashes (e.g. "twenty-four" -> ["twenty", "four"])
  const subParts = lower.split(/[-–—/]+/).filter(Boolean);
  const words: string[] = [];

  for (const part of subParts) {
    if (CONTRACTION_MAP[part]) {
      for (const w of CONTRACTION_MAP[part]!) {
        const cleaned = filterToVocab(w, vocabSet);
        if (cleaned) words.push(cleaned);
      }
      continue;
    }

    if (/^\d+$/.test(part)) {
      for (const w of expandNumberToWords(part)) {
        const cleaned = filterToVocab(w, vocabSet);
        if (cleaned) words.push(cleaned);
      }
      continue;
    }

    // Handle alphanumeric mixed tokens like "30s" or "9mm"
    const mixed = part.match(/[a-z']+|\d+/g) ?? [part];
    for (const seg of mixed) {
      if (/^\d+$/.test(seg)) {
        for (const w of expandNumberToWords(seg)) {
          const cleaned = filterToVocab(w, vocabSet);
          if (cleaned) words.push(cleaned);
        }
        continue;
      }
      // Generic leading/trailing apostrophe rule (e.g. "crossin'" -> "crossin", "'til" -> "til")
      let expanded = seg;
      if (expanded.endsWith("in'")) expanded = expanded.slice(0, -1);
      expanded = expanded.replace(/^'+|'+$/g, '');
      if (CONTRACTION_MAP[expanded]) {
        for (const w of CONTRACTION_MAP[expanded]!) {
          const cleaned = filterToVocab(w, vocabSet);
          if (cleaned) words.push(cleaned);
        }
      } else {
        const cleaned = filterToVocab(expanded, vocabSet);
        if (cleaned) words.push(cleaned);
      }
    }
  }

  return words;
}

export function prepareLineForAlignment(
  lineIndex: number,
  text: string,
  lrcStartMs: number,
  lrcEndMs: number,
  vocabSet: Set<string> = DEFAULT_MMS_VOCAB_CHARS
): PreparedAlignmentLine {
  const trimmed = String(text ?? '').trim();
  const preserved = tokenizeLinePreservingAll(trimmed);
  const skipped = isNonVocalOrSectionLine(trimmed) || preserved.every((t) => t.isPunctuation);

  const tokens: NormalizedAlignmentToken[] = preserved.map((tok, index) => {
    const normalizedWords = tok.isPunctuation ? [] : normalizeTokenForAlignment(tok.text, vocabSet);
    return {
      index,
      originalText: tok.text,
      normalizedWords,
      ctcText: normalizedWords.join(' '),
      isAdlib: tok.isAdlib,
      isPunctuation: tok.isPunctuation || normalizedWords.length === 0,
    };
  });

  return {
    lineIndex,
    lrcStartMs: Math.max(0, Math.round(lrcStartMs)),
    lrcEndMs: Math.max(Math.round(lrcStartMs) + 100, Math.round(lrcEndMs)),
    text: trimmed,
    skipped,
    tokens,
  };
}

export function buildVocabSetFromJson(vocabJson: Record<string, number> | null | undefined): Set<string> {
  if (!vocabJson || typeof vocabJson !== 'object') {
    return new Set(DEFAULT_MMS_VOCAB_CHARS);
  }
  const chars = new Set<string>();
  for (const key of Object.keys(vocabJson)) {
    if (key.length === 1 && key !== '|' && key !== '*') {
      chars.add(key.toLowerCase());
    }
  }
  return chars.size > 0 ? chars : new Set(DEFAULT_MMS_VOCAB_CHARS);
}
