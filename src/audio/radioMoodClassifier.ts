import type {
  AudioTrack,
  LyricMoodFeatureVector,
  MoodStationId,
  RadioStation,
  RadioUserOverrides,
  TrackMoodAssessment,
} from '../types';

export const MOOD_CLASSIFIER_VERSION = 1;

export const SMART_MOOD_STATION_IDS: readonly MoodStationId[] = [
  'mood-dark',
  'mood-hype',
  'mood-chill',
  'mood-heartbreak',
] as const;

export function isSmartMoodStationId(id: string): id is MoodStationId {
  return (
    id === 'mood-dark' ||
    id === 'mood-hype' ||
    id === 'mood-chill' ||
    id === 'mood-heartbreak'
  );
}

interface WeightedPhrase {
  phrase: string;
  weight: number;
  regex: RegExp;
  label: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compilePhrases(entries: Array<[string, number, string?]>): WeightedPhrase[] {
  return entries.map(([phrase, weight, label]) => {
    const normalized = phrase.toLowerCase().trim();
    const parts = normalized.split(/\s+/).map(escapeRegExp);
    const pattern = `\\b${parts.join('\\s+')}\\b`;
    return {
      phrase: normalized,
      weight,
      regex: new RegExp(pattern, 'gi'),
      label: label ?? phrase,
    };
  });
}

// ---------------------------------------------------------------------------
// Curated Phrase & Token Lexicons (Word-Boundary Matched — NEVER Substrings!)
// Multi-word contextual phrases carry 2.4x–4x higher weight than single words.
// ---------------------------------------------------------------------------

/** Deep vulnerability, existential despair, numbness, grief */
const DESPAIR_PHRASES = compilePhrases([
  ['want to die', 4.4],
  ['wanna die', 4.4],
  ['end my life', 4.6],
  ['take my life', 4.4],
  ['dark place', 4.2],
  ['already dead', 4.0],
  ['numb to the pain', 4.2],
  ['cannot feel anything', 4.0, "can't feel anything"],
  ['cant feel anything', 4.0, "can't feel anything"],
  ['empty inside', 4.0],
  ['drowning in', 3.4],
  ['crying in the', 3.4],
  ['nobody cares', 3.5],
  ['demons winning', 3.8],
  ['demons in my head', 3.8],
  ['fighting my demons', 3.5],
  ['demons talking', 3.4],
  ['feel so lost', 3.6],
  ['lost my mind', 2.8],
  ['all alone in', 3.6],
  ['so alone', 3.2],
  ['cry alone', 3.6],
  ['scared to be alone', 3.6],
  ['die alone', 3.8],
  ['hurt so bad', 3.2],
  ['too much pain', 3.5],
  ['drown my sorrows', 3.8],
  ['wishing well', 3.2],
  ['six feet under', 3.5],
  ['dig my grave', 3.8],
  ['in my grave', 3.2],
  ['hate myself', 4.0],
  ['depressed', 3.2],
  ['depression', 3.4],
  ['anxiety', 2.6],
  ['suicidal', 4.2],
  ['hopeless', 3.2],
  ['miserable', 2.8],
  ['sorrow', 2.8],
  ['suffocating', 3.0],
  ['drowning', 2.2],
  ['numb', 2.4],
  ['empty', 1.8],
  ['darkness', 2.2],
  ['nightmares', 2.3],
  ['demons', 1.3],
  ['crying', 1.8],
  ['tears', 1.4],
  ['pain', 1.2],
  ['lonely', 2.1],
  ['grave', 1.5],
  ['overdose', 3.4],
  ['bury me', 3.4],
  ['goodbye world', 4.0],
  ['lost soul', 3.2],
]);

/** Braggadocio, aggressive battle/gun punchlines, sports metaphors, flex */
const HYPE_FLEX_PHRASES = compilePhrases([
  ['kill a beat', 3.8],
  ['kill the beat', 3.8],
  ['murder the track', 3.8],
  ['dead presidents', 3.6],
  ['body bag', 3.4],
  ['barry bonds', 4.0],
  ['home run', 3.2],
  ['homerun', 3.2],
  ['out the park', 2.8],
  ['ice on my wrist', 3.2],
  ['ice on my neck', 3.0],
  ['vvs diamonds', 3.2],
  ['armed and dangerous', 3.6],
  ['iron on me', 3.4],
  ['run up on me', 3.2],
  ['smoke his ass', 3.4],
  ['spin the block', 3.4],
  ['pull up with', 2.6],
  ['big racks', 3.0],
  ['count it up', 2.6],
  ['fuck your bitch', 2.8],
  ['bad bitch', 2.0],
  ['barbarian', 3.8],
  ['savage', 2.6],
  ['choppa', 2.8],
  ['draco', 2.8],
  ['glock', 2.4],
  ['shooters', 2.6],
  ['beam', 1.8],
  ['opps', 2.8],
  ['opp', 2.5],
  ['slide', 1.6],
  ['freestyle', 2.6],
  ['punchline', 2.6],
  ['punchlines', 2.6],
  ['bars', 1.8],
  ['goat', 2.4],
  ['mvp', 2.6],
  ['racks', 2.2],
  ['rack', 1.6],
  ['foreign', 2.0],
  ['lambo', 2.4],
  ['lamborghini', 2.4],
  ['maybach', 2.4],
  ['ferrari', 2.2],
  ['vvs', 2.6],
  ['bussin', 2.6],
  ['flex', 2.2],
  ['flexing', 2.4],
  ['flexin', 2.4],
  ['rich', 1.6],
  ['gucci', 1.8],
  ['louis v', 2.0],
  ['designer', 1.9],
  ['drip', 2.0],
  ['dripping', 2.0],
  ['rockstar', 1.6],
  ['rage', 2.8],
  ['moshpit', 3.2],
  ['nuketown', 3.6],
  ['syphilis', 3.6],
  ['bandit', 2.4],
  ['spanglish', 3.2],
  ['moncler', 2.4],
  ['challenger', 2.6],
  ['ak47', 2.8],
  ['extendo', 2.6],
  ['clip', 1.5],
  ['ammo', 2.2],
  ['trigger', 1.8],
  ['shoot', 1.5],
  ['gang', 1.6],
  ['turnt', 2.6],
  ['lit', 1.8],
  ['money', 1.2],
  ['cash', 1.4],
  ['bankroll', 2.4],
  ['diamonds', 1.8],
  ['wrist', 1.5],
  ['chain', 1.4],
]);

/** Defiant breakup / independence / moving-on confidence (counter-signal to despair!) */
const INDEPENDENCE_FLEX_PHRASES = compilePhrases([
  ['better off alone', 4.8],
  ['better off without you', 4.5],
  ['dont need you', 3.8, "don't need you"],
  ['do not need you', 3.8, "don't need you"],
  ['move on without', 3.6],
  ['moved on', 2.8],
  ['fuck your love', 3.6],
  ['on my own now', 3.4],
  ['doing better without', 3.6],
  ['i am fine on my own', 3.6],
  ['im fine on my own', 3.6],
  ['upgrade', 2.4],
  ['never going back', 3.0],
  ['over you now', 3.2],
  ['leave you in the past', 3.2],
  ['good riddance', 2.6],
  ['count my blessings', 2.4],
]);

/** Heartbreak, toxic love, missing an ex, trust issues, emo-rap confessions */
const HEARTBREAK_PHRASES = compilePhrases([
  ['all girls are the same', 4.4],
  ['break my heart', 4.0],
  ['broke my heart', 4.0],
  ['broken heart', 3.8],
  ['heartbroken', 3.8],
  ['heartbreak', 3.8],
  ['lucid dreams', 4.0],
  ['miss you so', 3.5],
  ['still miss you', 3.5],
  ['i miss you', 3.0],
  ['say goodbye', 3.0],
  ['you lied to me', 3.4],
  ['lied to me', 3.0],
  ['cheated on me', 3.4],
  ['toxic love', 3.6],
  ['trust issues', 3.4],
  ['cant trust', 2.8, "can't trust"],
  ['scared of love', 3.8],
  ['fell out of love', 3.4],
  ['you left me', 3.4],
  ['left me broken', 3.8],
  ['my ex', 2.6],
  ['ex girl', 2.8],
  ['she told me', 2.2],
  ['told me she love me', 3.4],
  ['she broke', 2.8],
  ['playing games', 2.6],
  ['poison', 2.0],
  ['betrayed', 2.6],
  ['jealous', 2.0],
  ['heartache', 3.4],
  ['crying over you', 3.6],
  ['robbery', 2.4],
  ['flaws and sins', 2.4],
  ['goodbye', 1.8],
  ['heart', 1.2],
  ['love', 0.9],
  ['hate you', 2.4],
  ['miss her', 3.0],
  ['lost her', 3.2],
  ['without her', 2.8],
]);

/** Melodic romance / devotion / flex-love (e.g. Blood On My Jeans, Fine China, Hear Me Calling) */
const ROMANCE_DRIP_PHRASES = compilePhrases([
  ['blood on my jeans', 4.6],
  ['i love you', 2.6],
  ['love you forever', 3.4],
  ['baby girl', 2.6],
  ['hold you close', 3.2],
  ['fall in love', 2.8],
  ['in love with you', 3.2],
  ['adore you', 3.4],
  ['starstruck', 3.2],
  ['my queen', 2.8],
  ['princess', 2.2],
  ['romance', 2.8],
  ['romantic', 2.8],
  ['ride or die', 3.0],
  ['forever with you', 3.2],
  ['kiss your', 2.4],
  ['pretty', 1.6],
  ['flawless', 2.2],
  ['sweetheart', 2.6],
  ['fine china', 3.2],
  ['hear me calling', 3.0],
  ['come and go', 2.4],
]);

/** Atmospheric, late-night driving, floating, chill, nocturnal imagery */
const DREAMY_NOCTURNAL_PHRASES = compilePhrases([
  ['late night', 3.4],
  ['midnight', 3.2],
  ['moonlight', 3.4],
  ['starlight', 3.4],
  ['high tide', 3.6],
  ['open road', 3.2],
  ['down the highway', 3.6],
  ['highway', 2.6],
  ['cruising', 3.0],
  ['cruisin', 3.0],
  ['driving fast', 2.8],
  ['drive slow', 3.0],
  ['floating', 2.8],
  ['in the clouds', 3.2],
  ['on cloud nine', 3.2],
  ['stars in the sky', 3.4],
  ['counting stars', 3.2],
  ['stars', 2.0],
  ['moon', 2.0],
  ['skyline', 2.8],
  ['sunset', 2.8],
  ['sunrise', 2.6],
  ['breeze', 2.6],
  ['ocean', 2.4],
  ['waves', 2.2],
  ['dreaming', 2.6],
  ['dream', 2.0],
  ['heaven', 2.2],
  ['paradise', 2.8],
  ['chill', 2.6],
  ['vibe', 2.0],
  ['vibing', 2.6],
  ['slow motion', 2.8],
  ['california', 2.4],
  ['la nights', 3.2],
  ['city lights', 3.2],
  ['neon lights', 3.0],
  ['outer space', 3.0],
  ['galaxy', 2.6],
  ['peaceful', 2.8],
  ['calm', 2.2],
  ['righteous', 2.6],
  ['fast', 1.4],
  ['night', 1.4],
  ['drive', 1.8],
]);

/** Substance references — contextual modifier (pairs with despair OR flex depending on surrounding signals) */
const SUBSTANCE_PHRASES = compilePhrases([
  ['percocet', 2.0],
  ['percs', 1.8],
  ['xanax', 2.0],
  ['xans', 1.8],
  ['codeine', 1.8],
  ['lean', 1.4],
  ['pills', 1.6],
  ['oxy', 1.8],
  ['wock', 1.8],
  ['cup', 0.8],
  ['drugs', 1.5],
]);

/** Context-neutralizing phrases whose words should NOT count as raw despair triggers */
const DESPAIR_SUPPRESSOR_PATTERNS: RegExp[] = [
  /\bbetter\s+off\s+alone\b/gi,
  /\bdead\s+presidents\b/gi,
  /\bkill(?:ed|ing|s)?\s+(?:the|a|this|every)\s+(?:beat|track|verse|booth|mic)\b/gi,
  /\bblood\s+on\s+my\s+jeans\b/gi,
  /\bride\s+or\s+die\b/gi,
  /\bdie\s+lit\b/gi,
  /\blive\s+fast\s+die\s+young\b/gi,
  /\bfighting\s+demons\b/gi,
  /\blegends\s+never\s+die\b/gi,
];

/** Curated title-only hints (metadata fallback — strict word boundaries, NO album/project substrings!) */
const TITLE_HINTS: Record<MoodStationId, WeightedPhrase[]> = {
  'mood-dark': compilePhrases([
    ['dark place', 4.5],
    ['already dead', 4.5],
    ['empty', 3.4],
    ['wishing well', 3.6],
    ['denial', 3.8],
    ['numb', 3.4],
    ['burn', 2.8],
    ['sometimes', 2.8],
    ['righteous', 2.0],
    ['my fault', 2.6],
    ['end of the road', 3.0],
    ['lean wit me', 2.8],
    ['rich and blind', 2.8],
    ['party by myself', 3.6],
    ['pills in the regal', 3.4],
    ['pain heal', 3.4],
    ['inner peace', 2.4],
    ['dark thoughts', 4.0],
    ['all alone', 3.6],
    ['numb the pain', 4.0],
    ['sad', 3.0],
    ['sorrow', 3.4],
    ['grave', 2.6],
    ['depressed', 4.0],
  ]),
  'mood-hype': compilePhrases([
    ['barbarian', 4.5],
    ['barry bonds', 4.5],
    ['nuketown', 4.5],
    ['syphilis', 4.5],
    ['armed and dangerous', 4.5],
    ['spanglish', 4.2],
    ['k like a russian', 4.5],
    ['carry it', 4.0],
    ['purple moncler', 4.0],
    ['challenger', 4.0],
    ['iron on me', 4.2],
    ['soda pop', 3.4],
    ['bandit', 3.8],
    ['biscotti', 3.6],
    ['freestyle', 3.4],
    ['rage', 3.8],
    ['telepathy', 3.6],
    ['out my way', 3.8],
    ['big', 2.2],
    ['1400', 3.2],
    ['matt hardy', 3.8],
    ['knuck if you buck', 4.2],
    ['rental', 3.0],
    ['go hard', 3.2],
  ]),
  'mood-chill': compilePhrases([
    ['moonlight', 4.2],
    ['high tide', 4.2],
    ['starstruck', 4.0],
    ['fast', 3.4],
    ['righteous', 3.2],
    ['late night', 4.0],
    ['midnight', 3.8],
    ['california', 3.2],
    ['californication', 3.4],
    ['breeze', 3.6],
    ['heaven', 3.0],
    ['dream', 2.8],
    ['adore you', 3.8],
    ['good time', 3.4],
    ['up up and away', 4.0],
    ['stay high', 3.2],
    ['hide', 3.0],
    ['cigarette', 2.6],
    ['cigarettes', 2.6],
    ['blood on my jeans', 3.4],
    ['flaws and sins', 2.8],
  ]),
  'mood-heartbreak': compilePhrases([
    ['all girls are the same', 4.8],
    ['lucid dreams', 4.8],
    ['robbery', 4.4],
    ['scared of love', 4.4],
    ['candles', 4.0],
    ['my x was poison', 4.5],
    ['you dont love me', 4.4, "you don't love me"],
    ['better off alone', 3.6],
    ['who shot cupid', 4.0],
    ['flaws and sins', 3.6],
    ['used to', 3.4],
    ['long gone', 4.0],
    ['hurt me', 3.8],
    ['im still', 3.6, "i'm still"],
    ['make believe', 3.4],
    ['hear me calling', 3.0],
    ['goodbye', 3.2],
    ['heartbreak', 4.2],
    ['heartbroken', 4.2],
    ['love letter', 3.6],
    ['lost her', 3.8],
    ['playing games', 3.4],
  ]),
};

/**
 * Strips LRC timestamps, enhanced `<mm:ss.xx>` tags, and metadata headers
 * (`[ti:]`, `[ar:]`, `[offset:]`, `[Verse 1]`, etc.), returning normalized lowercase lines.
 */
export function stripLrcToCleanLines(rawLrc: string): string[] {
  if (!rawLrc || typeof rawLrc !== 'string') return [];
  const rawLines = rawLrc.split(/\r?\n/);
  const out: string[] = [];

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Skip LRC metadata headers
    if (/^\[(ti|ar|al|by|au|re|ve|length|tool|id|offset):/i.test(trimmed)) continue;
    // Strip leading/inline [mm:ss.xx] and <mm:ss.xx> tags
    let text = trimmed
      .replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, ' ')
      .replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, ' ');
    // Strip section headers like [Chorus], [Verse 1], (Intro)
    text = text.replace(/^\[(chorus|verse|hook|intro|outro|bridge|pre-chorus|refrain)[^\]]*\]$/i, '');
    text = text
      .replace(/[\u2018\u2019\u2032`]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/'/g, '')
      .replace(/[^a-z0-9\s-]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

    if (text.length > 0) {
      out.push(text);
    }
  }
  return out;
}

function scoreBucketOnLines(
  lines: Array<{ text: string; weight: number }>,
  lexicon: WeightedPhrase[]
): { score: number; topMatches: Array<{ label: string; contribution: number }> } {
  let total = 0;
  const hitMap = new Map<string, number>();

  for (const line of lines) {
    for (const item of lexicon) {
      item.regex.lastIndex = 0;
      let count = 0;
      while (item.regex.exec(line.text) !== null) {
        count += 1;
        if (count >= 4) break;
      }
      if (count > 0) {
        // Diminishing returns per line so one ad-lib repetition doesn't explode score
        const lineContrib = item.weight * (1 + (count - 1) * 0.45) * line.weight;
        total += lineContrib;
        hitMap.set(item.label, (hitMap.get(item.label) ?? 0) + lineContrib);
      }
    }
  }

  const topMatches = Array.from(hitMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, contribution]) => ({ label, contribution: Math.round(contribution * 100) / 100 }));

  return { score: total, topMatches };
}

/**
 * Extracts a compact, deterministic numeric mood feature vector from raw `.lrc` lyrics.
 * Zero division guarded; safe on empty, short, or malformed lyric text.
 */
export function extractLyricMoodFeatures(rawLrc: string): LyricMoodFeatureVector {
  const cleanLines = stripLrcToCleanLines(rawLrc);
  if (cleanLines.length === 0) {
    return {
      tokenCount: 0,
      hookLineCount: 0,
      despairDensity: 0,
      hypeFlexDensity: 0,
      independenceDensity: 0,
      heartbreakDensity: 0,
      romanceDripDensity: 0,
      dreamyNocturnalDensity: 0,
      substanceDensity: 0,
      topDespair: [],
      topHypeFlex: [],
      topIndependence: [],
      topHeartbreak: [],
      topRomanceDrip: [],
      topDreamy: [],
      hasHookBoost: false,
    };
  }

  // Detect repeated hook/chorus lines (>= 2 occurrences, >= 3 words) and weight them 1.6x
  const lineFreq = new Map<string, number>();
  let totalTokens = 0;
  for (const l of cleanLines) {
    const words = l.split(' ').filter(Boolean);
    totalTokens += words.length;
    if (words.length >= 3) {
      lineFreq.set(l, (lineFreq.get(l) ?? 0) + 1);
    }
  }

  let hookLineCount = 0;
  let weightedTokenCount = 0;
  const weightedLines: Array<{ text: string; weight: number }> = [];
  const despairSanitizedLines: Array<{ text: string; weight: number }> = [];

  for (const l of cleanLines) {
    const isHook = (lineFreq.get(l) ?? 0) >= 2;
    const w = isHook ? 1.6 : 1.0;
    if (isHook) hookLineCount += 1;
    const tokLen = l.split(' ').filter(Boolean).length;
    weightedTokenCount += tokLen * w;
    weightedLines.push({ text: l, weight: w });

    // Strip known context-neutralizing idioms before counting despair signals
    let despairText = l;
    for (const sup of DESPAIR_SUPPRESSOR_PATTERNS) {
      sup.lastIndex = 0;
      despairText = despairText.replace(sup, ' ');
    }
    despairSanitizedLines.push({ text: despairText, weight: w });
  }

  // Laplace-smoothed normalization per 100 weighted tokens (prevents tiny 15-word snippets dominating)
  const normFactor = 100 / Math.max(48, weightedTokenCount);

  const despair = scoreBucketOnLines(despairSanitizedLines, DESPAIR_PHRASES);
  const hypeFlex = scoreBucketOnLines(weightedLines, HYPE_FLEX_PHRASES);
  const independence = scoreBucketOnLines(weightedLines, INDEPENDENCE_FLEX_PHRASES);
  const heartbreak = scoreBucketOnLines(weightedLines, HEARTBREAK_PHRASES);
  const romanceDrip = scoreBucketOnLines(weightedLines, ROMANCE_DRIP_PHRASES);
  const dreamy = scoreBucketOnLines(weightedLines, DREAMY_NOCTURNAL_PHRASES);
  const substance = scoreBucketOnLines(weightedLines, SUBSTANCE_PHRASES);

  const r2 = (n: number) => Math.round(n * normFactor * 100) / 100;

  return {
    tokenCount: totalTokens,
    hookLineCount,
    despairDensity: r2(despair.score),
    hypeFlexDensity: r2(hypeFlex.score),
    independenceDensity: r2(independence.score),
    heartbreakDensity: r2(heartbreak.score),
    romanceDripDensity: r2(romanceDrip.score),
    dreamyNocturnalDensity: r2(dreamy.score),
    substanceDensity: r2(substance.score),
    topDespair: despair.topMatches.map((m) => m.label),
    topHypeFlex: hypeFlex.topMatches.map((m) => m.label),
    topIndependence: independence.topMatches.map((m) => m.label),
    topHeartbreak: heartbreak.topMatches.map((m) => m.label),
    topRomanceDrip: romanceDrip.topMatches.map((m) => m.label),
    topDreamy: dreamy.topMatches.map((m) => m.label),
    hasHookBoost: hookLineCount >= 2,
  };
}

function normalizeTitleForHints(track: AudioTrack): string {
  const joined = [track.title, ...(track.altTitles ?? [])].filter(Boolean).join(' ');
  return joined
    .replace(/[\u2018\u2019\u2032`]/g, "'")
    .replace(/'/g, '')
    .replace(/[^a-z0-9\s-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function scoreTitleHints(
  titleText: string,
  stationId: MoodStationId
): { score: number; matched: string[] } {
  if (!titleText) return { score: 0, matched: [] };
  let score = 0;
  const matched: string[] = [];
  for (const item of TITLE_HINTS[stationId]) {
    item.regex.lastIndex = 0;
    if (item.regex.test(titleText)) {
      score += item.weight;
      matched.push(item.label);
    }
  }
  return { score: Math.min(9, score), matched };
}

function isMinorKey(key: string | null | undefined): boolean {
  if (!key) return false;
  return /\bminor\b|(?:\b[a-g][#b]?m\b)/i.test(key);
}

function isMajorKey(key: string | null | undefined): boolean {
  if (!key) return false;
  return /\bmajor\b|\bmaj\b/i.test(key);
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export interface TrackAllMoodScores {
  assessments: Record<MoodStationId, TrackMoodAssessment>;
  bestStationId: MoodStationId | null;
}

/**
 * Evaluates a single track across all 4 smart mood stations (`mood-dark`, `mood-hype`,
 * `mood-chill`, `mood-heartbreak`) using weighted lyric densities + counter-mood vetoes +
 * bounded secondary metadata signals (BPM, key, curated title hints — NEVER album/era substrings).
 */
export function evaluateTrackMoods(
  track: AudioTrack,
  lyricFeatures?: LyricMoodFeatureVector | null
): TrackAllMoodScores {
  const hasLyrics = Boolean(lyricFeatures && lyricFeatures.tokenCount >= 18);
  const f: LyricMoodFeatureVector = lyricFeatures ?? {
    tokenCount: 0,
    hookLineCount: 0,
    despairDensity: 0,
    hypeFlexDensity: 0,
    independenceDensity: 0,
    heartbreakDensity: 0,
    romanceDripDensity: 0,
    dreamyNocturnalDensity: 0,
    substanceDensity: 0,
    topDespair: [],
    topHypeFlex: [],
    topIndependence: [],
    topHeartbreak: [],
    topRomanceDrip: [],
    topDreamy: [],
    hasHookBoost: false,
  };

  const titleText = normalizeTitleForHints(track);
  const titleDark = scoreTitleHints(titleText, 'mood-dark');
  const titleHype = scoreTitleHints(titleText, 'mood-hype');
  const titleChill = scoreTitleHints(titleText, 'mood-chill');
  const titleHeartbreak = scoreTitleHints(titleText, 'mood-heartbreak');

  const bpm = typeof track.bpm === 'number' && Number.isFinite(track.bpm) && track.bpm > 40 ? track.bpm : null;
  const minor = isMinorKey(track.musicalKey);
  const major = isMajorKey(track.musicalKey);

  // Subtle title-level counter-signals (so "Better Off Alone" / "Blood On My Jeans" / "Barbarian"
  // / "Barry Bonds" are understood even before their .lrc file is read!)
  const titleIsIndependence = /\bbetter\s+off\s+alone\b|\bgood\s+riddance\b/i.test(titleText);
  const titleIsRomanceDrip = /\bblood\s+on\s+my\s+jeans\b|\bfine\s+china\b|\badore\s+you\b|\bstarstruck\b/i.test(titleText);
  const titleIsHypeBrag = titleHype.score >= 3.2;

  // Compute raw station scores on a 0..100 scale
  const rawScores: Record<MoodStationId, number> = {
    'mood-dark': 0,
    'mood-hype': 0,
    'mood-chill': 0,
    'mood-heartbreak': 0,
  };

  const reasonsMap: Record<MoodStationId, string[]> = {
    'mood-dark': [],
    'mood-hype': [],
    'mood-chill': [],
    'mood-heartbreak': [],
  };

  const matchedMap: Record<MoodStationId, string[]> = {
    'mood-dark': [],
    'mood-hype': [],
    'mood-chill': [],
    'mood-heartbreak': [],
  };

  const vetoMap: Record<MoodStationId, string | null> = {
    'mood-dark': null,
    'mood-hype': null,
    'mood-chill': null,
    'mood-heartbreak': null,
  };

  // --- 1. DEPRESSED / DARK PLACE (`mood-dark`) ---
  {
    let lyricScore = 0;
    let metaScore = 0;

    if (hasLyrics) {
      // Substance references only reinforce dark mood when real despair lyrics are present
      const contextualSubstance =
        f.despairDensity >= 3.0 && f.hypeFlexDensity < f.despairDensity * 1.1
          ? Math.min(8, f.substanceDensity * 1.1)
          : 0;

      const positive = Math.min(82, f.despairDensity * 6.8 + contextualSubstance);
      // Explicit counter-mood negative weights: hype/flex, defiant independence, upbeat romance
      const hypePenalty = f.hypeFlexDensity * 5.2;
      const indepPenalty = f.independenceDensity * 7.5;
      const romancePenalty = f.romanceDripDensity * 4.4;
      const chillPenalty = Math.max(0, f.dreamyNocturnalDensity - f.despairDensity) * 1.4;
      // Heartbreak songs stay in Heartbreak unless despair clearly dominates
      const heartbreakOverlapPenalty =
        f.heartbreakDensity > f.despairDensity * 1.15
          ? (f.heartbreakDensity - f.despairDensity) * 2.4
          : 0;

      lyricScore = positive - hypePenalty - indepPenalty - romancePenalty - chillPenalty - heartbreakOverlapPenalty;

      // Secondary metadata tie-breaker (capped <= 22 pts so lyrics always lead)
      metaScore += Math.min(14, titleDark.score * 3.0);
      if (minor) metaScore += 5;
      if (major && f.despairDensity < 7) metaScore -= 4;
      if (bpm !== null && bpm <= 112) metaScore += 4;
      // Never veto solely on high BPM (Juice writes sad tracks at 140-170 BPM double-time!),
      // only nudge slightly down if high BPM coincides with high flex density
      if (bpm !== null && bpm >= 138 && f.hypeFlexDensity >= 3.5) metaScore -= 6;
      if (titleIsIndependence) metaScore -= 18;
      if (titleIsRomanceDrip) metaScore -= 18;
      if (titleIsHypeBrag) metaScore -= 16;

      if (f.topDespair.length > 0) {
        matchedMap['mood-dark'] = f.topDespair.slice(0, 3);
        reasonsMap['mood-dark'].push(
          `Matched: ${f.topDespair.slice(0, 3).map((p) => `"${p}"`).join(', ')}`
        );
      }
      if (f.hasHookBoost && f.despairDensity >= 4) reasonsMap['mood-dark'].push('Hook boost');
      if (f.hypeFlexDensity <= 2.2) reasonsMap['mood-dark'].push('Low flex');
      if (minor) reasonsMap['mood-dark'].push('Minor key');
    } else {
      // Metadata-only fallback: strict curated title hints only (no album/era substrings!)
      metaScore = titleDark.score * 15.5;
      if (minor && titleDark.score > 0) metaScore += 6;
      if (bpm !== null && bpm <= 110 && titleDark.score > 0) metaScore += 5;
      if (titleIsIndependence) metaScore -= 40;
      if (titleIsRomanceDrip) metaScore -= 40;
      if (titleIsHypeBrag) metaScore -= 35;

      if (titleDark.matched.length > 0) {
        matchedMap['mood-dark'] = titleDark.matched.slice(0, 3);
        reasonsMap['mood-dark'].push(`Title: "${titleDark.matched[0]}"`);
      }
      if (minor) reasonsMap['mood-dark'].push('Minor key');
      reasonsMap['mood-dark'].push('Metadata-only');
    }

    rawScores['mood-dark'] = clamp(lyricScore + metaScore, 0, 100);
  }

  // --- 2. HYPE / RAGE (`mood-hype`) ---
  {
    let lyricScore = 0;
    let metaScore = 0;

    if (hasLyrics) {
      const positive = Math.min(84, f.hypeFlexDensity * 5.8 + f.independenceDensity * 1.4);
      const despairPenalty = f.despairDensity * 3.8;
      const romancePenalty = f.romanceDripDensity * 3.0;
      const chillPenalty = f.dreamyNocturnalDensity * 2.2;
      lyricScore = positive - despairPenalty - romancePenalty - chillPenalty;

      metaScore += Math.min(18, titleHype.score * 3.6);
      if (bpm !== null && bpm >= 132) metaScore += 6;
      if (bpm !== null && bpm <= 95 && f.hypeFlexDensity < 5) metaScore -= 6;

      if (f.topHypeFlex.length > 0) {
        matchedMap['mood-hype'] = f.topHypeFlex.slice(0, 3);
        reasonsMap['mood-hype'].push(
          `Matched: ${f.topHypeFlex.slice(0, 3).map((p) => `"${p}"`).join(', ')}`
        );
      }
      if (f.hasHookBoost && f.hypeFlexDensity >= 4) reasonsMap['mood-hype'].push('Hook boost');
      if (bpm !== null && bpm >= 132) reasonsMap['mood-hype'].push(`${Math.round(bpm)} BPM`);
    } else {
      metaScore = titleHype.score * 15.5;
      if (bpm !== null && bpm >= 135 && titleHype.score > 0) metaScore += 7;
      if (titleHype.matched.length > 0) {
        matchedMap['mood-hype'] = titleHype.matched.slice(0, 3);
        reasonsMap['mood-hype'].push(`Title: "${titleHype.matched[0]}"`);
      }
      if (bpm !== null && bpm >= 135) reasonsMap['mood-hype'].push(`${Math.round(bpm)} BPM`);
      reasonsMap['mood-hype'].push('Metadata-only');
    }

    rawScores['mood-hype'] = clamp(lyricScore + metaScore, 0, 100);
  }

  // --- 3. CHILL / LATE NIGHT DRIVE (`mood-chill`) ---
  {
    let lyricScore = 0;
    let metaScore = 0;

    if (hasLyrics) {
      const positive = Math.min(82, f.dreamyNocturnalDensity * 6.4 + f.romanceDripDensity * 3.6);
      const hypePenalty = f.hypeFlexDensity * 3.6;
      const despairPenalty = f.despairDensity * 3.2;
      lyricScore = positive - hypePenalty - despairPenalty;

      metaScore += Math.min(18, titleChill.score * 3.6);
      if (titleIsRomanceDrip) metaScore += 10;
      if (bpm !== null && bpm >= 82 && bpm <= 136) metaScore += 5;
      if (major) metaScore += 4;

      const combined = [...f.topDreamy, ...f.topRomanceDrip].slice(0, 3);
      if (combined.length > 0) {
        matchedMap['mood-chill'] = combined;
        reasonsMap['mood-chill'].push(
          `Matched: ${combined.map((p) => `"${p}"`).join(', ')}`
        );
      }
      if (f.hasHookBoost && f.dreamyNocturnalDensity >= 3) reasonsMap['mood-chill'].push('Hook boost');
      if (bpm !== null && bpm >= 82 && bpm <= 136) reasonsMap['mood-chill'].push('Smooth tempo');
    } else {
      metaScore = titleChill.score * 15.5 + (titleIsRomanceDrip ? 12 : 0);
      if (bpm !== null && bpm >= 82 && bpm <= 136 && (titleChill.score > 0 || titleIsRomanceDrip)) {
        metaScore += 6;
      }
      if (titleChill.matched.length > 0) {
        matchedMap['mood-chill'] = titleChill.matched.slice(0, 3);
        reasonsMap['mood-chill'].push(`Title: "${titleChill.matched[0]}"`);
      }
      reasonsMap['mood-chill'].push('Metadata-only');
    }

    rawScores['mood-chill'] = clamp(lyricScore + metaScore, 0, 100);
  }

  // --- 4. HEARTBREAK & EMO (`mood-heartbreak`) ---
  {
    let lyricScore = 0;
    let metaScore = 0;

    if (hasLyrics) {
      // Independence/breakup flex belongs naturally here (breakup narrative) alongside heartbreak!
      const positive = Math.min(
        84,
        f.heartbreakDensity * 6.2 + f.independenceDensity * 4.4 + f.romanceDripDensity * 1.4
      );
      const hypePenalty = f.hypeFlexDensity * 3.4;
      // Pure existential despair with negligible relationship anchors belongs in Dark Place, not Heartbreak
      const pureDespairPenalty =
        f.despairDensity > (f.heartbreakDensity + f.independenceDensity) * 1.6
          ? (f.despairDensity - f.heartbreakDensity) * 2.2
          : 0;
      lyricScore = positive - hypePenalty - pureDespairPenalty;

      metaScore += Math.min(18, titleHeartbreak.score * 3.6);
      if (titleIsIndependence) metaScore += 14;
      if (minor) metaScore += 4;

      const combined = [...f.topHeartbreak, ...f.topIndependence].slice(0, 3);
      if (combined.length > 0) {
        matchedMap['mood-heartbreak'] = combined;
        reasonsMap['mood-heartbreak'].push(
          `Matched: ${combined.map((p) => `"${p}"`).join(', ')}`
        );
      }
      if (f.hasHookBoost && (f.heartbreakDensity >= 3 || f.independenceDensity >= 3)) {
        reasonsMap['mood-heartbreak'].push('Hook boost');
      }
      if (minor) reasonsMap['mood-heartbreak'].push('Minor key');
    } else {
      metaScore = titleHeartbreak.score * 15.5 + (titleIsIndependence ? 16 : 0);
      if (minor && (titleHeartbreak.score > 0 || titleIsIndependence)) metaScore += 5;
      if (titleHeartbreak.matched.length > 0) {
        matchedMap['mood-heartbreak'] = titleHeartbreak.matched.slice(0, 3);
        reasonsMap['mood-heartbreak'].push(`Title: "${titleHeartbreak.matched[0]}"`);
      }
      reasonsMap['mood-heartbreak'].push('Metadata-only');
    }

    rawScores['mood-heartbreak'] = clamp(lyricScore + metaScore, 0, 100);
  }

  // --- Qualification & Winner-Margin Guards ---
  const totalEmotionalEnergy =
    f.despairDensity +
    f.hypeFlexDensity +
    f.independenceDensity +
    f.heartbreakDensity +
    f.romanceDripDensity +
    f.dreamyNocturnalDensity +
    0.001;

  const vulnerableShare = f.despairDensity / totalEmotionalEnergy;
  const hypeFlexRatio = (f.hypeFlexDensity + f.independenceDensity) / (f.despairDensity + 0.5);

  const sortedIds = [...SMART_MOOD_STATION_IDS].sort((a, b) => rawScores[b] - rawScores[a]);
  const topId = sortedIds[0]!;
  const secondId = sortedIds[1]!;

  const assessments = {} as Record<MoodStationId, TrackMoodAssessment>;

  for (const stationId of SMART_MOOD_STATION_IDS) {
    const score = Math.round(rawScores[stationId]);
    const bestOther = Math.max(
      ...SMART_MOOD_STATION_IDS.filter((id) => id !== stationId).map((id) => rawScores[id])
    );
    const runnerUpGap = Math.round(rawScores[stationId] - bestOther);

    let qualified = false;
    let vetoedBy: string | null = null;

    if (stationId === 'mood-dark') {
      const minThreshold = hasLyrics ? 38 : 54;
      if (titleIsIndependence || (hasLyrics && f.independenceDensity >= 3.2 && f.independenceDensity >= f.despairDensity * 0.7)) {
        vetoedBy = 'Defiant independence hook';
      } else if (titleIsRomanceDrip && (!hasLyrics || f.romanceDripDensity >= f.despairDensity * 0.8)) {
        vetoedBy = 'Melodic love/drip theme';
      } else if (hasLyrics && hypeFlexRatio > 0.55) {
        vetoedBy = 'High flex/braggadocio density';
      } else if (hasLyrics && vulnerableShare < 0.34) {
        vetoedBy = 'Other vibe dominates lyrics';
      } else if (rawScores['mood-hype'] >= rawScores['mood-dark'] - 4) {
        vetoedBy = 'Outranked by Hype / Rage';
      } else if (rawScores['mood-heartbreak'] > rawScores['mood-dark'] + 8) {
        vetoedBy = 'Stronger Heartbreak fit';
      } else if (score >= minThreshold) {
        qualified = true;
      }
    } else if (stationId === 'mood-hype') {
      const minThreshold = hasLyrics ? 34 : 48;
      if (hasLyrics && f.despairDensity > f.hypeFlexDensity * 1.15) {
        vetoedBy = 'Vulnerable despair lyrics dominate';
      } else if (score >= minThreshold && rawScores['mood-hype'] >= rawScores['mood-dark'] + 4) {
        qualified = true;
      }
    } else if (stationId === 'mood-chill') {
      const minThreshold = hasLyrics ? 32 : 46;
      if (hasLyrics && f.hypeFlexDensity > (f.dreamyNocturnalDensity + f.romanceDripDensity) * 1.15) {
        vetoedBy = 'Aggressive flex density';
      } else if (score >= minThreshold && rawScores['mood-chill'] >= rawScores['mood-hype'] - 2) {
        qualified = true;
      }
    } else if (stationId === 'mood-heartbreak') {
      const minThreshold = hasLyrics ? 32 : 46;
      if (hasLyrics && f.hypeFlexDensity > (f.heartbreakDensity + f.independenceDensity) * 1.25) {
        vetoedBy = 'Hype / flex dominates';
      } else if (score >= minThreshold) {
        qualified = true;
      }
    }

    vetoMap[stationId] = vetoedBy;
    assessments[stationId] = {
      stationId,
      score,
      confidencePct: clamp(Math.round(score), 0, 99),
      source: hasLyrics ? 'lyrics' : 'metadata',
      qualified,
      reasons: reasonsMap[stationId].slice(0, 3),
      matchedPhrases: matchedMap[stationId],
      vetoedBy,
      runnerUpGap,
    };
  }

  const bestQualified =
    assessments[topId].qualified
      ? topId
      : assessments[secondId].qualified
        ? secondId
        : SMART_MOOD_STATION_IDS.find((id) => assessments[id].qualified) ?? null;

  return {
    assessments,
    bestStationId: bestQualified,
  };
}

/**
 * Normalizes track title for version-variant deduplication (e.g. "Bad Energy",
 * "Bad Energy (v1.2)", "Bad Energy [Session Edit]" -> "bad energy").
 */
export function normalizeTrackBaseTitleForDedupe(title: string): string {
  return (title || '')
    .toLowerCase()
    .replace(/\s*[\(\[]\s*(?:v\d+(?:\.\d+)?|version\s*\d+|og|alt|demo|stem(?:\s*edit)?|session(?:\s*edit)?|studio\s*session|extended|unmixed|remaster(?:ed)?|clean|explicit|hq|cdq|snippet|leak)\b[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+-\s+(?:v\d+(?:\.\d+)?|og|alt|demo|session\s*edit|studio\s*session|stem\s*edit)$/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreTrackQualityForDedupe(track: AudioTrack, matchScore: number): number {
  let q = matchScore * 2;
  if (track.lossless) q += 18;
  if (track.hasSyncedLyrics || track.lrcPath) q += 12;
  if (track.status === 'released') q += 10;
  if (track.isFavorite) q += 8;
  if ((track.playCount ?? 0) > 0) q += Math.min(15, (track.playCount ?? 0) * 2);
  if (track.bitrate && track.bitrate > 256) q += 4;
  // Prefer cleaner canonical title (fewer parenthetical tags)
  if (!/[\(\[]/.test(track.title)) q += 5;
  return q;
}

export interface ResolvedMoodTrackEntry {
  track: AudioTrack;
  assessment: TrackMoodAssessment | null;
  pinned: boolean;
}

export interface ResolveSmartMoodOptions {
  lyricFeaturesByTrackId?: Record<string, LyricMoodFeatureVector>;
  overrides?: RadioUserOverrides | null;
  sortMode?: 'match' | 'az';
  dedupeVersions?: boolean;
}

/**
 * Resolves tracks for one of the 4 lyric-driven smart mood stations with manual
 * hide/pin overrides, confidence sorting (`match` vs `az`), and optional version dedupe.
 */
export function resolveSmartMoodStationEntries(
  tracks: AudioTrack[],
  station: RadioStation,
  options: ResolveSmartMoodOptions = {}
): ResolvedMoodTrackEntry[] {
  if (!isSmartMoodStationId(station.id)) {
    return [];
  }

  const stationId = station.id;
  const featureMap = options.lyricFeaturesByTrackId ?? {};
  const hiddenSet = new Set(options.overrides?.hiddenByStation?.[stationId] ?? []);
  const pinnedSet = new Set(options.overrides?.pinnedByStation?.[stationId] ?? []);
  const sortMode = options.sortMode ?? 'match';
  const dedupeVersions = options.dedupeVersions !== false;

  const entries: ResolvedMoodTrackEntry[] = [];

  for (const track of tracks) {
    if (hiddenSet.has(track.id)) continue;
    const isPinned = pinnedSet.has(track.id);
    const { assessments } = evaluateTrackMoods(track, featureMap[track.id] ?? null);
    const assessment = assessments[stationId];

    if (isPinned || assessment.qualified) {
      entries.push({
        track,
        assessment: isPinned
          ? {
              ...assessment,
              qualified: true,
              reasons: ['Pinned by you', ...assessment.reasons.filter((r) => r !== 'Metadata-only')].slice(0, 3),
            }
          : assessment,
        pinned: isPinned,
      });
    }
  }

  // Deduplicate alternate versions of the same song so "Bad Energy" isn't played back-to-back
  let finalEntries = entries;
  if (dedupeVersions && entries.length > 1) {
    const bestByBase = new Map<string, ResolvedMoodTrackEntry>();
    for (const entry of entries) {
      const base = normalizeTrackBaseTitleForDedupe(entry.track.title) || entry.track.id;
      const existing = bestByBase.get(base);
      if (!existing) {
        bestByBase.set(base, entry);
      } else {
        const curRank =
          (entry.pinned ? 10_000 : 0) +
          scoreTrackQualityForDedupe(entry.track, entry.assessment?.score ?? 0);
        const prevRank =
          (existing.pinned ? 10_000 : 0) +
          scoreTrackQualityForDedupe(existing.track, existing.assessment?.score ?? 0);
        if (curRank > prevRank) {
          bestByBase.set(base, entry);
        }
      }
    }
    finalEntries = Array.from(bestByBase.values());
  }

  finalEntries.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (sortMode === 'az') {
      return a.track.title.localeCompare(b.track.title);
    }
    // Best Match: lyrics-verified slightly prioritized on tie, then descending score
    const scoreA = a.assessment?.score ?? 0;
    const scoreB = b.assessment?.score ?? 0;
    if (scoreB !== scoreA) return scoreB - scoreA;
    const srcA = a.assessment?.source === 'lyrics' ? 1 : 0;
    const srcB = b.assessment?.source === 'lyrics' ? 1 : 0;
    if (srcB !== srcA) return srcB - srcA;
    return a.track.title.localeCompare(b.track.title);
  });

  return finalEntries;
}

export function sanitizeRadioUserOverrides(raw: unknown): RadioUserOverrides {
  const cleanMap = (obj: unknown): Record<string, string[]> => {
    const out: Record<string, string[]> = {};
    if (!obj || typeof obj !== 'object') return out;
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (typeof k !== 'string' || !Array.isArray(v)) continue;
      const ids = Array.from(
        new Set(v.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
      ).slice(0, 5000);
      if (ids.length > 0) out[k] = ids;
    }
    return out;
  };

  const cleanSort = (obj: unknown): Record<string, 'match' | 'az'> => {
    const out: Record<string, 'match' | 'az'> = {};
    if (!obj || typeof obj !== 'object') return out;
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v === 'match' || v === 'az') out[k] = v;
    }
    return out;
  };

  if (!raw || typeof raw !== 'object') {
    return {
      hiddenByStation: {},
      pinnedByStation: {},
      dedupeVersions: true,
      sortByStation: {},
    };
  }
  const r = raw as Record<string, unknown>;
  return {
    hiddenByStation: cleanMap(r.hiddenByStation),
    pinnedByStation: cleanMap(r.pinnedByStation),
    dedupeVersions: r.dedupeVersions !== false,
    sortByStation: cleanSort(r.sortByStation),
  };
}
