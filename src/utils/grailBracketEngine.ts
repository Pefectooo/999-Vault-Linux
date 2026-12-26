import type { AudioTrack, TierRankId } from '../types';

export interface BracketMatchup {
  id: string;
  trackA: AudioTrack;
  trackB: AudioTrack;
  winnerId: string | null;
}

export interface BracketRound {
  roundIndex: number;
  label: string;
  matchups: BracketMatchup[];
}

export interface GrailTournamentState {
  bracketSize: 8 | 16 | 32;
  poolLabel: string;
  rounds: BracketRound[];
  currentRoundIndex: number;
  currentMatchupIndex: number;
  champion: AudioTrack | null;
  runnerUp: AudioTrack | null;
  historyStack: Array<{
    rounds: BracketRound[];
    currentRoundIndex: number;
    currentMatchupIndex: number;
  }>;
}

export const TIER_ORDER: TierRankId[] = ['S+', 'S', 'A', 'B', 'C', 'D'];

export const DEFAULT_TIER_LABELS: Record<TierRankId, string> = {
  'S+': 'Grail S+',
  S: 'S Tier',
  A: 'A Tier',
  B: 'B Tier',
  C: 'C Tier',
  D: 'D Tier',
};

export const TIER_COLORS: Record<TierRankId, { bg: string; text: string; border: string }> = {
  'S+': { bg: '#f43f5e26', text: '#fb7185', border: '#f43f5e66' },
  S: { bg: '#f59e0b26', text: '#fbbf24', border: '#f59e0b66' },
  A: { bg: '#a855f726', text: '#c084fc', border: '#a855f766' },
  B: { bg: '#38bdf826', text: '#7dd3fc', border: '#38bdf866' },
  C: { bg: '#34d39926', text: '#6ee7b7', border: '#34d39966' },
  D: { bg: '#94a3b826', text: '#cbd5e1', border: '#94a3b855' },
};

export function getBracketRoundLabel(matchupCount: number): string {
  if (matchupCount === 1) return 'Grand Final';
  if (matchupCount === 2) return 'Semifinals';
  if (matchupCount === 4) return 'Quarterfinals';
  if (matchupCount === 8) return 'Round of 16';
  return `Round of ${matchupCount * 2}`;
}

export function createTournamentBracket(
  poolTracks: AudioTrack[],
  bracketSize: 8 | 16 | 32,
  poolLabel: string,
  rng: () => number = Math.random
): GrailTournamentState | null {
  if (poolTracks.length < bracketSize) return null;

  const shuffled = [...poolTracks];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = shuffled[i]!;
    shuffled[i] = shuffled[j]!;
    shuffled[j] = tmp;
  }

  const seeded = shuffled.slice(0, bracketSize);
  const matchups: BracketMatchup[] = [];
  for (let i = 0; i < seeded.length; i += 2) {
    matchups.push({
      id: `r0_m${i / 2}`,
      trackA: seeded[i]!,
      trackB: seeded[i + 1]!,
      winnerId: null,
    });
  }

  return {
    bracketSize,
    poolLabel,
    rounds: [
      {
        roundIndex: 0,
        label: getBracketRoundLabel(matchups.length),
        matchups,
      },
    ],
    currentRoundIndex: 0,
    currentMatchupIndex: 0,
    champion: null,
    runnerUp: null,
    historyStack: [],
  };
}

function cloneRounds(rounds: BracketRound[]): BracketRound[] {
  return rounds.map((r) => ({
    ...r,
    matchups: r.matchups.map((m) => ({ ...m })),
  }));
}

export function pickBracketWinner(
  state: GrailTournamentState,
  side: 'A' | 'B'
): GrailTournamentState {
  if (state.champion) return state;

  const snapshot = {
    rounds: cloneRounds(state.rounds),
    currentRoundIndex: state.currentRoundIndex,
    currentMatchupIndex: state.currentMatchupIndex,
  };

  const nextRounds = cloneRounds(state.rounds);
  const round = nextRounds[state.currentRoundIndex];
  if (!round) return state;
  const match = round.matchups[state.currentMatchupIndex];
  if (!match) return state;

  const winner = side === 'A' ? match.trackA : match.trackB;
  const loser = side === 'A' ? match.trackB : match.trackA;
  match.winnerId = winner.id;

  // Still more matchups in current round
  if (state.currentMatchupIndex + 1 < round.matchups.length) {
    return {
      ...state,
      rounds: nextRounds,
      currentMatchupIndex: state.currentMatchupIndex + 1,
      historyStack: [...state.historyStack.slice(-30), snapshot],
    };
  }

  // Final match completed
  if (round.matchups.length === 1) {
    return {
      ...state,
      rounds: nextRounds,
      champion: winner,
      runnerUp: loser,
      historyStack: [...state.historyStack.slice(-30), snapshot],
    };
  }

  // Build next round from current round winners
  const winners: AudioTrack[] = round.matchups.map((m) =>
    m.winnerId === m.trackA.id ? m.trackA : m.trackB
  );
  const nextMatchups: BracketMatchup[] = [];
  for (let i = 0; i < winners.length; i += 2) {
    nextMatchups.push({
      id: `r${state.currentRoundIndex + 1}_m${i / 2}`,
      trackA: winners[i]!,
      trackB: winners[i + 1]!,
      winnerId: null,
    });
  }

  nextRounds.push({
    roundIndex: state.currentRoundIndex + 1,
    label: getBracketRoundLabel(nextMatchups.length),
    matchups: nextMatchups,
  });

  return {
    ...state,
    rounds: nextRounds,
    currentRoundIndex: state.currentRoundIndex + 1,
    currentMatchupIndex: 0,
    historyStack: [...state.historyStack.slice(-30), snapshot],
  };
}

export function undoLastBracketPick(state: GrailTournamentState): GrailTournamentState {
  if (state.historyStack.length === 0) return state;
  const prev = state.historyStack[state.historyStack.length - 1]!;
  return {
    ...state,
    rounds: prev.rounds,
    currentRoundIndex: prev.currentRoundIndex,
    currentMatchupIndex: prev.currentMatchupIndex,
    champion: null,
    runnerUp: null,
    historyStack: state.historyStack.slice(0, -1),
  };
}
