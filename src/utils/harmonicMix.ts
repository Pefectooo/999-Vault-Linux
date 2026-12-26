import type { AudioTrack, SmartPlaylistRules } from '../types';

export interface CamelotKey {
  code: string; // e.g. '11A', '8B'
  number: number; // 1..12
  letter: 'A' | 'B'; // A = minor, B = major
  label: string; // Normalized musical name e.g. 'F# Minor'
}

interface CamelotEntry {
  number: number;
  letter: 'A' | 'B';
  label: string;
}

// Pitch class (0=C, 1=C#/Db, ..., 11=B) -> Camelot wheel mapping
const MINOR_CAMELOT_BY_PC: Record<number, CamelotEntry> = {
  8: { number: 1, letter: 'A', label: 'Ab Minor' },
  3: { number: 2, letter: 'A', label: 'Eb Minor' },
  10: { number: 3, letter: 'A', label: 'Bb Minor' },
  5: { number: 4, letter: 'A', label: 'F Minor' },
  0: { number: 5, letter: 'A', label: 'C Minor' },
  7: { number: 6, letter: 'A', label: 'G Minor' },
  2: { number: 7, letter: 'A', label: 'D Minor' },
  9: { number: 8, letter: 'A', label: 'A Minor' },
  4: { number: 9, letter: 'A', label: 'E Minor' },
  11: { number: 10, letter: 'A', label: 'B Minor' },
  6: { number: 11, letter: 'A', label: 'F# Minor' },
  1: { number: 12, letter: 'A', label: 'Db Minor' },
};

const MAJOR_CAMELOT_BY_PC: Record<number, CamelotEntry> = {
  11: { number: 1, letter: 'B', label: 'B Major' },
  6: { number: 2, letter: 'B', label: 'F# Major' },
  1: { number: 3, letter: 'B', label: 'Db Major' },
  8: { number: 4, letter: 'B', label: 'Ab Major' },
  3: { number: 5, letter: 'B', label: 'Eb Major' },
  10: { number: 6, letter: 'B', label: 'Bb Major' },
  5: { number: 7, letter: 'B', label: 'F Major' },
  0: { number: 8, letter: 'B', label: 'C Major' },
  7: { number: 9, letter: 'B', label: 'G Major' },
  2: { number: 10, letter: 'B', label: 'D Major' },
  9: { number: 11, letter: 'B', label: 'A Major' },
  4: { number: 12, letter: 'B', label: 'E Major' },
};

const CAMELOT_LABEL_LOOKUP = new Map<string, string>();
for (const entry of [...Object.values(MINOR_CAMELOT_BY_PC), ...Object.values(MAJOR_CAMELOT_BY_PC)]) {
  CAMELOT_LABEL_LOOKUP.set(`${entry.number}${entry.letter}`, entry.label);
}

const NOTE_TO_PC: Record<string, number> = {
  c: 0,
  'b#': 0,
  'c#': 1,
  db: 1,
  d: 2,
  'd#': 3,
  eb: 3,
  e: 4,
  fb: 4,
  f: 5,
  'e#': 5,
  'f#': 6,
  gb: 6,
  g: 7,
  'g#': 8,
  ab: 8,
  a: 9,
  'a#': 10,
  bb: 10,
  b: 11,
  cb: 11,
};

/**
 * Parses common musical key notations ("F# Minor", "Gb min", "Am", "C Major", "11A", "8B")
 * into a deterministic Camelot Wheel coordinate.
 */
export function parseMusicalKeyToCamelot(rawKey: string | null | undefined): CamelotKey | null {
  if (!rawKey) return null;
  const cleaned = rawKey
    .trim()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/\s+/g, ' ');
  if (!cleaned) return null;

  // Direct Camelot notation (e.g. "11A", "8B", "04a")
  const camelotMatch = cleaned.match(/^0?([1-9]|1[0-2])\s*([ab])$/i);
  if (camelotMatch) {
    const num = Number(camelotMatch[1]);
    const letter = camelotMatch[2]!.toUpperCase() as 'A' | 'B';
    const code = `${num}${letter}`;
    return {
      code,
      number: num,
      letter,
      label: CAMELOT_LABEL_LOOKUP.get(code) ?? code,
    };
  }

  // Standard musical notation: note + optional accidental + optional quality
  const noteMatch = cleaned.match(/^([a-g])\s*(#|b)?\s*(minor|min|m|major|maj|M)?\b/i);
  if (!noteMatch) return null;

  const root = `${noteMatch[1]!.toLowerCase()}${(noteMatch[2] ?? '').toLowerCase()}`;
  const pc = NOTE_TO_PC[root];
  if (pc === undefined) return null;

  const qualityRaw = noteMatch[3] ?? '';
  const isMinor =
    qualityRaw === 'm' ||
    qualityRaw.toLowerCase() === 'min' ||
    qualityRaw.toLowerCase() === 'minor';

  const entry = isMinor ? MINOR_CAMELOT_BY_PC[pc] : MAJOR_CAMELOT_BY_PC[pc];
  if (!entry) return null;

  return {
    code: `${entry.number}${entry.letter}`,
    number: entry.number,
    letter: entry.letter,
    label: entry.label,
  };
}

/**
 * Computes Camelot Wheel harmonic distance between two parsed keys.
 * 0 = identical key
 * 1 = perfect harmonic transition (±1 on wheel or relative major/minor A<->B)
 * 2 = energy boost (+2 steps) or diagonal step
 */
export function computeCamelotDistance(a: CamelotKey, b: CamelotKey): number {
  const rawDiff = Math.abs(a.number - b.number);
  const wheelSteps = Math.min(rawDiff, 12 - rawDiff);
  if (wheelSteps === 0 && a.letter === b.letter) return 0;
  if (wheelSteps === 0 && a.letter !== b.letter) return 1;
  if (wheelSteps === 1 && a.letter === b.letter) return 1;
  return wheelSteps + (a.letter === b.letter ? 0 : 1);
}

/**
 * Computes BPM proximity supporting natural half-time / double-time DJ transitions (e.g. 75 <-> 150 BPM).
 */
export function computeEffectiveBpmDelta(bpmA: number | null | undefined, bpmB: number | null | undefined): number {
  if (!bpmA || !bpmB || bpmA <= 0 || bpmB <= 0) return 14; // neutral fallback when BPM missing
  const direct = Math.abs(bpmA - bpmB);
  const half = Math.abs(bpmA - bpmB * 0.5);
  const dbl = Math.abs(bpmA - bpmB * 2);
  return Math.min(direct, half + 2, dbl + 2);
}

export interface HarmonicSortResult {
  tracks: AudioTrack[];
  smoothTransitions: number;
  totalTransitions: number;
  keyedCount: number;
}

/**
 * Orders a list of tracks for DJ-grade harmonic & BPM flow using greedy nearest-neighbor traversal
 * over the Camelot Wheel + tempo delta.
 */
export function sortTracksHarmonically(
  tracks: AudioTrack[],
  seedTrackId?: string | null
): HarmonicSortResult {
  if (tracks.length <= 1) {
    const keyedCount = tracks.filter((t) => parseMusicalKeyToCamelot(t.musicalKey) !== null).length;
    return { tracks: [...tracks], smoothTransitions: 0, totalTransitions: 0, keyedCount };
  }

  const keyById = new Map<string, CamelotKey | null>();
  let keyedCount = 0;
  for (const t of tracks) {
    const parsed = parseMusicalKeyToCamelot(t.musicalKey);
    keyById.set(t.id, parsed);
    if (parsed) keyedCount++;
  }

  const remaining = [...tracks];

  // Pick seed: explicit seedTrackId if present, else lowest-BPM keyed track for a natural rising DJ set
  let startIdx = seedTrackId ? remaining.findIndex((t) => t.id === seedTrackId) : -1;
  if (startIdx < 0) {
    let bestScore = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const t = remaining[i]!;
      const hasKey = keyById.get(t.id) !== null;
      const bpm = t.bpm && t.bpm > 0 ? t.bpm : 130;
      const score = (hasKey ? 0 : 1000) + bpm;
      if (score < bestScore) {
        bestScore = score;
        startIdx = i;
      }
    }
  }
  if (startIdx < 0) startIdx = 0;

  const ordered: AudioTrack[] = [remaining.splice(startIdx, 1)[0]!];
  let smoothTransitions = 0;

  while (remaining.length > 0) {
    const prev = ordered[ordered.length - 1]!;
    const prevKey = keyById.get(prev.id) ?? null;

    let bestIdx = 0;
    let bestCost = Infinity;
    let bestIsSmooth = false;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i]!;
      const candKey = keyById.get(cand.id) ?? null;
      const bpmDelta = computeEffectiveBpmDelta(prev.bpm, cand.bpm);

      let keyCost = 18; // mild penalty if either track lacks key metadata
      let keySmooth = false;
      if (prevKey && candKey) {
        const dist = computeCamelotDistance(prevKey, candKey);
        keyCost = dist * 16;
        keySmooth = dist <= 1;
      }

      // Slight preference for smooth upward tempo energy rather than jarring drops
      const gentleUpwardBias =
        prev.bpm && cand.bpm && cand.bpm >= prev.bpm && cand.bpm - prev.bpm <= 10 ? -2.5 : 0;

      const cost = keyCost + bpmDelta * 0.9 + gentleUpwardBias;
      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = i;
        bestIsSmooth =
          (prevKey && candKey ? keySmooth && bpmDelta <= 12 : bpmDelta <= 8);
      }
    }

    if (bestIsSmooth) smoothTransitions++;
    ordered.push(remaining.splice(bestIdx, 1)[0]!);
  }

  return {
    tracks: ordered,
    smoothTransitions,
    totalTransitions: Math.max(0, ordered.length - 1),
    keyedCount,
  };
}

export interface AutoMixPairScore {
  score: number;
  camelotDistance: number | null;
  fromCamelot: string | null;
  toCamelot: string | null;
  bpmDelta: number;
  tempoRatio: number;
  label: string;
}

export interface AutoMixCandidateChoice {
  track: AudioTrack;
  queueIdx: number;
  pair: AutoMixPairScore;
}

/**
 * Evaluates how smoothly a DJ crossfade transitions from `fromTrack` into `toTrack`
 * using Camelot Wheel harmonic distance and effective BPM proximity (including half/double time).
 */
export function scoreAutoMixPair(
  fromTrack: Pick<AudioTrack, 'musicalKey' | 'bpm' | 'eraCode'>,
  toTrack: Pick<AudioTrack, 'musicalKey' | 'bpm' | 'eraCode'>
): AutoMixPairScore {
  const fromCam = parseMusicalKeyToCamelot(fromTrack.musicalKey);
  const toCam = parseMusicalKeyToCamelot(toTrack.musicalKey);
  const bpmDelta = computeEffectiveBpmDelta(fromTrack.bpm, toTrack.bpm);

  let camelotDistance: number | null = null;
  let keyScore = 30;
  if (fromCam && toCam) {
    camelotDistance = computeCamelotDistance(fromCam, toCam);
    if (camelotDistance === 0) keyScore = 60;
    else if (camelotDistance === 1) keyScore = 54;
    else if (camelotDistance === 2) keyScore = 38;
    else keyScore = Math.max(8, 32 - camelotDistance * 5);
  }

  // BPM proximity score (0..40)
  const bpmScore = Math.max(0, 40 - Math.min(40, bpmDelta * 1.45));
  const eraBonus = fromTrack.eraCode && toTrack.eraCode && fromTrack.eraCode === toTrack.eraCode ? 4 : 0;
  const score = Math.max(0, Math.min(100, Math.round(keyScore + bpmScore + eraBonus)));

  // Gentle tempo sync ratio within ±8% (accounting for half/double time)
  let tempoRatio = 1;
  if (fromTrack.bpm && toTrack.bpm && fromTrack.bpm > 0 && toTrack.bpm > 0) {
    const candidates = [
      fromTrack.bpm / toTrack.bpm,
      fromTrack.bpm / (toTrack.bpm * 0.5),
      fromTrack.bpm / (toTrack.bpm * 2),
    ];
    let closest = 1;
    let bestErr = Infinity;
    for (const r of candidates) {
      const err = Math.abs(r - 1);
      if (err < bestErr) {
        bestErr = err;
        closest = r;
      }
    }
    if (bestErr <= 0.08) {
      tempoRatio = Math.round(closest * 1000) / 1000;
    }
  }

  let label = 'Smooth Blend';
  if (camelotDistance === 0 && bpmDelta <= 6) label = 'Exact Key + BPM';
  else if (camelotDistance === 0) label = 'Exact Key Match';
  else if (camelotDistance === 1 && bpmDelta <= 10) label = 'Harmonic Lock';
  else if (camelotDistance === 1) label = 'Harmonic Match';
  else if (camelotDistance === 2 && bpmDelta <= 8) label = 'Energy Lift';
  else if (bpmDelta <= 5) label = 'BPM Match';

  return {
    score,
    camelotDistance,
    fromCamelot: fromCam?.code ?? null,
    toCamelot: toCam?.code ?? null,
    bpmDelta,
    tempoRatio,
    label,
  };
}

/**
 * Picks the highest-compatibility upcoming track for Auto-Mix DJ mode.
 * Gives a small proximity bonus to tracks near the top of the queue so natural order wins ties.
 */
export function pickBestAutoMixCandidate(
  currentTrack: AudioTrack,
  upcoming: Array<{ track: AudioTrack; queueIdx: number }>
): AutoMixCandidateChoice | null {
  if (upcoming.length === 0) return null;
  let best: AutoMixCandidateChoice | null = null;
  let bestAdjusted = -Infinity;

  // Inspect up to 40 upcoming tracks for instant O(1) latency even on huge queues
  const window = upcoming.slice(0, 40);
  for (let i = 0; i < window.length; i++) {
    const entry = window[i]!;
    if (entry.track.id === currentTrack.id) continue;
    const pair = scoreAutoMixPair(currentTrack, entry.track);
    // Small bias toward immediate next track so near-ties keep natural flow
    const orderBonus = i === 0 ? 5 : Math.max(0, 2 - i * 0.12);
    const adjusted = pair.score + orderBonus;
    if (adjusted > bestAdjusted) {
      bestAdjusted = adjusted;
      best = {
        track: entry.track,
        queueIdx: entry.queueIdx,
        pair,
      };
    }
  }

  return best ?? {
    track: window[0]!.track,
    queueIdx: window[0]!.queueIdx,
    pair: scoreAutoMixPair(currentTrack, window[0]!.track),
  };
}

function extractTrackYear(track: AudioTrack): number | null {
  if (track.year && track.year >= 2010 && track.year <= 2035) return track.year;
  const fromDate = track.recordedDate?.match(/\b(20\d{2})\b/)?.[1];
  if (fromDate) return Number(fromDate);
  const fromRelease = track.releasedDate?.match(/\b(20\d{2})\b/)?.[1];
  if (fromRelease) return Number(fromRelease);
  return null;
}

/**
 * Evaluates a live Smart Playlist rule set against the user's local library.
 */
export function evaluateSmartPlaylist(tracks: AudioTrack[], rules: SmartPlaylistRules): AudioTrack[] {
  const eraSet = new Set((rules.eras ?? []).map((e) => e.toUpperCase()));
  const statusSet = new Set(rules.statuses ?? []);
  const producerNeedles = (rules.producers ?? []).map((p) => p.trim().toLowerCase()).filter(Boolean);
  const targetCamelot = rules.musicalKey ? parseMusicalKeyToCamelot(rules.musicalKey) : null;
  const rawKeyNeedle = rules.musicalKey?.trim().toLowerCase() || '';

  let filtered = tracks.filter((t) => {
    if (eraSet.size > 0) {
      const code = (t.eraCode ?? '').toUpperCase();
      const matchedEra =
        eraSet.has(code) ||
        (code === 'HIH999' && eraSet.has('HIH')) ||
        (code === 'HIH' && eraSet.has('HIH999'));
      if (!matchedEra) return false;
    }

    if (statusSet.size > 0) {
      if (!t.status || !statusSet.has(t.status)) return false;
    }

    if (producerNeedles.length > 0) {
      const prods = t.producers.map((p) => p.name.toLowerCase());
      const hit = producerNeedles.some((needle) => prods.some((p) => p.includes(needle)));
      if (!hit) return false;
    }

    if (typeof rules.bpmMin === 'number' && Number.isFinite(rules.bpmMin)) {
      if (!t.bpm || t.bpm < rules.bpmMin) return false;
    }
    if (typeof rules.bpmMax === 'number' && Number.isFinite(rules.bpmMax)) {
      if (!t.bpm || t.bpm > rules.bpmMax) return false;
    }

    if (rawKeyNeedle) {
      const trackCam = parseMusicalKeyToCamelot(t.musicalKey);
      if (targetCamelot && trackCam) {
        if (trackCam.code !== targetCamelot.code) return false;
      } else if (!(t.musicalKey ?? '').toLowerCase().includes(rawKeyNeedle)) {
        return false;
      }
    }

    if (typeof rules.yearMin === 'number' || typeof rules.yearMax === 'number') {
      const yr = extractTrackYear(t);
      if (!yr) return false;
      if (typeof rules.yearMin === 'number' && yr < rules.yearMin) return false;
      if (typeof rules.yearMax === 'number' && yr > rules.yearMax) return false;
    }

    if (rules.losslessOnly && !t.lossless) return false;
    if (rules.favoritesOnly && !t.isFavorite) return false;
    if (rules.hasLyricsOnly && !t.hasSyncedLyrics) return false;

    if (typeof rules.minPlays === 'number' && rules.minPlays > 0) {
      if ((t.playCount ?? 0) < rules.minPlays) return false;
    }

    if (typeof rules.minRating === 'number' && rules.minRating > 0) {
      if ((t.rating ?? 0) < rules.minRating) return false;
    }

    if (Array.isArray(rules.userTags) && rules.userTags.length > 0) {
      const wanted = rules.userTags.map((x) => x.trim().toLowerCase()).filter(Boolean);
      const trackTags = (t.userTags ?? []).map((x) => x.toLowerCase());
      if (wanted.length > 0 && !wanted.some((w) => trackTags.includes(w))) return false;
    }

    return true;
  });

  const sortBy = rules.sortBy ?? 'title';
  const dir = rules.sortDir === 'desc' ? -1 : 1;

  if (sortBy === 'harmonic') {
    filtered = sortTracksHarmonically(filtered).tracks;
  } else {
    filtered = [...filtered].sort((a, b) => {
      if (sortBy === 'bpm') return ((a.bpm ?? 0) - (b.bpm ?? 0)) * dir;
      if (sortBy === 'playCount') return ((a.playCount ?? 0) - (b.playCount ?? 0)) * dir;
      if (sortBy === 'rating') return ((a.rating ?? 0) - (b.rating ?? 0)) * dir;
      if (sortBy === 'addedAt') return ((a.addedAt ?? 0) - (b.addedAt ?? 0)) * dir;
      if (sortBy === 'recordedDate') {
        return (a.recordedDate ?? String(a.year ?? '')).localeCompare(b.recordedDate ?? String(b.year ?? '')) * dir;
      }
      return a.title.localeCompare(b.title) * dir;
    });
  }

  if (typeof rules.limit === 'number' && rules.limit > 0) {
    return filtered.slice(0, rules.limit);
  }
  return filtered;
}

export interface SmartPlaylistPreset {
  id: string;
  name: string;
  description: string;
  rules: SmartPlaylistRules;
}

export const SMART_PLAYLIST_PRESETS: SmartPlaylistPreset[] = [
  {
    id: '2018-unreleased',
    name: '2018 Unreleased Gems',
    description: 'Peak GB&GR / WOD / early DRFL leaks recorded in 2018.',
    rules: {
      statuses: ['leaked'],
      yearMin: 2018,
      yearMax: 2018,
      sortBy: 'harmonic',
    },
  },
  {
    id: 'high-bpm-hype',
    name: 'High-BPM Hype (145+)',
    description: 'Fast rage & freestyle energy sorted harmonically for seamless DJ playback.',
    rules: {
      bpmMin: 145,
      sortBy: 'harmonic',
    },
  },
  {
    id: 'lossless-vault',
    name: 'Lossless Audiophile Vault',
    description: 'Every FLAC / WAV / ALAC studio master in your local library.',
    rules: {
      losslessOnly: true,
      sortBy: 'title',
      sortDir: 'asc',
    },
  },
  {
    id: 'most-replayed',
    name: 'Most Replayed Heavy Rotation',
    description: 'Your top 50 most-played tracks across all eras.',
    rules: {
      minPlays: 1,
      sortBy: 'playCount',
      sortDir: 'desc',
      limit: 50,
    },
  },
  {
    id: 'karaoke-ready-leaks',
    name: 'Synced Lyrics Unreleased',
    description: 'Leaked vault tracks with time-synced .LRC lyrics ready for Cinema & Karaoke.',
    rules: {
      statuses: ['leaked'],
      hasLyricsOnly: true,
      sortBy: 'harmonic',
    },
  },
];
