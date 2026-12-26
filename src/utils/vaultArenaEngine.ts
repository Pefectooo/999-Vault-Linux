import { ERA_STATIONS } from '../constants/eras';
import type { GameSongRecord, VaultArenaModeId } from '../types';

export const ERA_CHRONOLOGY_ORDER: Record<string, number> = {
  JUTE: 1,
  JWD: 2,
  JW999: 3,
  '999': 4,
  GBGR: 5,
  WOD: 6,
  DRFL: 7,
  OUT: 8,
  LND: 9,
  FD: 10,
  TPNE: 11,
  POST: 12,
};

const ERA_NAME_BY_CODE = new Map<string, string>(
  ERA_STATIONS.flatMap((e) => (e.eraCode ? [[e.eraCode, e.name] as const] : []))
);

const STOPWORDS = new Set([
  'about', 'after', 'again', 'against', 'almost', 'alone', 'already', 'always',
  'around', 'because', 'before', 'being', 'between', 'cannot', 'could', 'doing',
  'during', 'every', 'first', 'found', 'going', 'gonna', 'gotta', 'great',
  'having', 'heard', 'heart', 'house', 'inside', 'just', 'know', 'leave',
  'little', 'maybe', 'might', 'money', 'never', 'night', 'nothing', 'other',
  'people', 'place', 'really', 'right', 'should', 'since', 'something', 'still',
  'taking', 'tell', 'their', 'there', 'these', 'thing', 'things', 'think',
  'those', 'through', 'today', 'under', 'until', 'wanna', 'watch', 'where',
  'which', 'while', 'whole', 'whose', 'without', 'world', 'would', 'wrong',
  'yeah', 'your', 'yourself', 'that', 'this', 'with', 'from', 'they', 'them',
  'then', 'than', 'what', 'when', 'were', 'been', 'have', 'will', 'into',
  'over', 'back', 'down', 'more', 'some', 'like', 'just', 'only', 'even',
]);

const FALLBACK_LYRIC_DISTRACTORS = [
  'shadows', 'demons', 'lucid', 'heaven', 'broken', 'forever', 'midnight',
  'whiskey', 'dreams', 'falling', 'voodoo', 'abyss', 'memories', 'roaming',
  'silence', 'poison', 'chasing', 'flames', 'velvet', 'phantom', 'gravity',
  'echoes', 'promise', 'lonely', 'static', 'crying', 'drifting', 'golden',
];

function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export interface LyricFillQuestion {
  songId: string;
  songTitle: string;
  eraCode: string | null;
  contextLineBefore: string | null;
  maskedLine: string;
  fullLine: string;
  answer: string;
  options: string[];
}

export function buildLyricFillQuestion(params: {
  song: GameSongRecord;
  lyricLines: string[];
  extraPoolWords?: string[];
  rng?: () => number;
}): LyricFillQuestion | null {
  const { song, lyricLines, extraPoolWords = [], rng = Math.random } = params;
  const cleanLines = lyricLines
    .map((l) => l.trim())
    .filter((l) => l.length >= 16 && !/^\[.*\]$/.test(l));

  if (cleanLines.length === 0) return null;

  const candidates = shuffleArray(
    cleanLines.map((line, index) => ({ line, index })),
    rng
  );

  for (const { line, index } of candidates) {
    const tokens = line.match(/[A-Za-z][A-Za-z']{3,}/g) ?? [];
    const eligible = tokens.filter((tok) => {
      const lower = tok.toLowerCase().replace(/'/g, '');
      return lower.length >= 4 && lower.length <= 12 && !STOPWORDS.has(lower);
    });
    if (eligible.length === 0) continue;

    const chosen = eligible[Math.floor(rng() * eligible.length)]!;
    const escaped = chosen.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const maskedLine = line.replace(new RegExp(`\\b${escaped}\\b`), '______');
    if (maskedLine === line) continue;

    const answerLower = chosen.toLowerCase();
    const distractorCandidates = shuffleArray(
      Array.from(
        new Set(
          [...extraPoolWords, ...FALLBACK_LYRIC_DISTRACTORS]
            .map((w) => w.trim().replace(/[^A-Za-z']/g, ''))
            .filter(
              (w) =>
                w.length >= 4 &&
                w.length <= 12 &&
                w.toLowerCase() !== answerLower &&
                !STOPWORDS.has(w.toLowerCase())
            )
        )
      ),
      rng
    );

    const distractors = distractorCandidates.slice(0, 3);
    if (distractors.length < 3) continue;

    // Match capitalization style of answer for fair choices
    const isCapitalized = /^[A-Z]/.test(chosen);
    const normalizeCase = (w: string) =>
      isCapitalized
        ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
        : w.toLowerCase();

    const answerFormatted = normalizeCase(chosen);
    const options = shuffleArray(
      [answerFormatted, ...distractors.map(normalizeCase)],
      rng
    );

    return {
      songId: song.id,
      songTitle: song.title,
      eraCode: song.eraCode,
      contextLineBefore: index > 0 ? cleanLines[index - 1] ?? null : null,
      maskedLine,
      fullLine: line,
      answer: answerFormatted,
      options,
    };
  }

  return null;
}

export interface EraClashQuestion {
  id: string;
  prompt: string;
  kind: 'earlier' | 'match-era';
  targetEraCode?: string;
  songA: GameSongRecord;
  songB: GameSongRecord;
  correctSide: 'A' | 'B';
  explanation: string;
}

export function buildEraClashQuestions(
  pool: GameSongRecord[],
  count = 7,
  rng: () => number = Math.random
): EraClashQuestion[] {
  const tagged = pool.filter(
    (s) => Boolean(s.eraCode && ERA_CHRONOLOGY_ORDER[s.eraCode] !== undefined)
  );
  if (tagged.length < 2) return [];

  const shuffled = shuffleArray(tagged, rng);
  const questions: EraClashQuestion[] = [];
  const usedPairs = new Set<string>();

  for (let i = 0; i < shuffled.length && questions.length < count; i++) {
    const a = shuffled[i]!;
    const rankA = ERA_CHRONOLOGY_ORDER[a.eraCode!]!;

    // Find a partner from a strictly different era
    const partner = shuffled.find((b) => {
      if (b.id === a.id || !b.eraCode) return false;
      const rankB = ERA_CHRONOLOGY_ORDER[b.eraCode];
      if (!rankB || rankB === rankA) return false;
      const pairKey = [a.id, b.id].sort().join('::');
      return !usedPairs.has(pairKey);
    });
    if (!partner) continue;

    usedPairs.add([a.id, partner.id].sort().join('::'));
    const rankB = ERA_CHRONOLOGY_ORDER[partner.eraCode!]!;
    const useEarlier = questions.length % 2 === 0;

    if (useEarlier) {
      const correctSide: 'A' | 'B' = rankA < rankB ? 'A' : 'B';
      const winner = correctSide === 'A' ? a : partner;
      const other = correctSide === 'A' ? partner : a;
      questions.push({
        id: `clash_${questions.length}_${a.id}`,
        kind: 'earlier',
        prompt: 'Which track comes from an EARLIER Juice WRLD era?',
        songA: a,
        songB: partner,
        correctSide,
        explanation: `${winner.title} (${winner.eraCode}) preceded ${other.title} (${other.eraCode}).`,
      });
    } else {
      const targetIsA = rng() < 0.5;
      const target = targetIsA ? a : partner;
      const targetEraName = ERA_NAME_BY_CODE.get(target.eraCode!) ?? target.eraCode!;
      questions.push({
        id: `clash_${questions.length}_${a.id}`,
        kind: 'match-era',
        targetEraCode: target.eraCode!,
        prompt: `Which track belongs to the ${targetEraName} (${target.eraCode}) era?`,
        songA: a,
        songB: partner,
        correctSide: targetIsA ? 'A' : 'B',
        explanation: `${target.title} is from ${target.eraCode}; ${
          targetIsA ? partner.title : a.title
        } is from ${targetIsA ? partner.eraCode : a.eraCode}.`,
      });
    }
  }

  return questions;
}

export interface SpeedBlitzQuestion {
  id: string;
  categoryLabel: string;
  prompt: string;
  subjectTitle: string;
  subjectSubtitle: string;
  options: string[];
  correctAnswer: string;
}

export function buildSpeedBlitzDeck(
  pool: GameSongRecord[],
  count = 40,
  rng: () => number = Math.random
): SpeedBlitzQuestion[] {
  const usable = shuffleArray(pool, rng);
  const deck: SpeedBlitzQuestion[] = [];
  const allEraCodes = Array.from(
    new Set(pool.map((s) => s.eraCode).filter((c): c is string => Boolean(c && ERA_NAME_BY_CODE.has(c))))
  );
  const allProducers = Array.from(
    new Set(pool.flatMap((s) => s.producers).filter((p) => p && p.length >= 2))
  );
  const allYears = ['2015', '2016', '2017', '2018', '2019'];

  for (const song of usable) {
    if (deck.length >= count) break;

    const kindRoll = deck.length % 3;

    // Type 1: Era identification
    if (
      kindRoll === 0 &&
      song.eraCode &&
      ERA_NAME_BY_CODE.has(song.eraCode) &&
      allEraCodes.length >= 4
    ) {
      const correct = song.eraCode;
      const distractors = shuffleArray(
        allEraCodes.filter((c) => c !== correct),
        rng
      ).slice(0, 3);
      deck.push({
        id: `blitz_era_${deck.length}_${song.id}`,
        categoryLabel: 'Era Blitz',
        prompt: 'Identify the Juice WRLD era for this track:',
        subjectTitle: song.title,
        subjectSubtitle: song.producers[0] ? `Prod. ${song.producers[0]}` : song.status.toUpperCase(),
        options: shuffleArray([correct, ...distractors], rng),
        correctAnswer: correct,
      });
      continue;
    }

    // Type 2: Producer match
    if (kindRoll === 1 && song.producers.length > 0 && allProducers.length >= 4) {
      const correct = song.producers[0]!;
      const distractors = shuffleArray(
        allProducers.filter((p) => p.toLowerCase() !== correct.toLowerCase()),
        rng
      ).slice(0, 3);
      if (distractors.length === 3) {
        deck.push({
          id: `blitz_prod_${deck.length}_${song.id}`,
          categoryLabel: 'Producer Blitz',
          prompt: 'Who produced this Vault track?',
          subjectTitle: song.title,
          subjectSubtitle: song.eraCode ? `Era: ${song.eraCode}` : 'Vault Track',
          options: shuffleArray([correct, ...distractors], rng),
          correctAnswer: correct,
        });
        continue;
      }
    }

    // Type 3: Recording Year or Status
    if (song.recordedYear && song.recordedYear >= 2015 && song.recordedYear <= 2019) {
      const correct = String(song.recordedYear);
      const distractors = shuffleArray(
        allYears.filter((y) => y !== correct),
        rng
      ).slice(0, 3);
      deck.push({
        id: `blitz_yr_${deck.length}_${song.id}`,
        categoryLabel: 'Timeline Blitz',
        prompt: 'What year was this track recorded?',
        subjectTitle: song.title,
        subjectSubtitle: song.eraCode ? `Era: ${song.eraCode}` : song.status.toUpperCase(),
        options: shuffleArray([correct, ...distractors], rng),
        correctAnswer: correct,
      });
      continue;
    }

    if (song.eraCode && allEraCodes.length >= 4) {
      const correct = song.eraCode;
      const distractors = shuffleArray(
        allEraCodes.filter((c) => c !== correct),
        rng
      ).slice(0, 3);
      deck.push({
        id: `blitz_fb_${deck.length}_${song.id}`,
        categoryLabel: 'Era Blitz',
        prompt: 'Match this track to its Juice WRLD era:',
        subjectTitle: song.title,
        subjectSubtitle: song.status.toUpperCase(),
        options: shuffleArray([correct, ...distractors], rng),
        correctAnswer: correct,
      });
    }
  }

  return deck;
}

export function computeArenaXpReward(params: {
  mode: VaultArenaModeId;
  correctCount: number;
  totalQuestions: number;
  bestCombo: number;
  score: number;
  won: boolean;
}): number {
  const { mode, correctCount, bestCombo, score, won } = params;
  if (mode === 'speed-blitz') {
    return Math.min(260, 25 + Math.floor(score / 18) + bestCombo * 4);
  }
  return Math.min(220, 20 + correctCount * 16 + (won ? 35 : 0) + bestCombo * 5);
}
