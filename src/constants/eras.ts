import type { AudioTrack, RadioStation } from '../types';

export const ERA_STATIONS: RadioStation[] = [
  {
    id: 'era-wil',
    name: 'What Is Love? / Early JuicetheKidd',
    shortName: 'WIL / Early',
    kind: 'era',
    eraCode: 'WIL',
    dateSpan: '2015',
    description: '2015 SoundCloud beginnings — raw early recordings under JuiceTheKidd.',
    accent: '#94a3b8',
    gradientFrom: '#1e293b',
    gradientTo: '#0f172a',
    icon: 'disc',
    rules: {
      eras: ['WIL'],
      keywords: ['what is love', 'juicethekidd', 'juice the kidd', 'early', 'soundcloud'],
      titleHints: ['what is love', 'turkey burgers', 'forever', 'lost my mind', 'too smooth'],
      minYear: 2014,
      maxYear: 2015,
    },
  },
  {
    id: 'era-jute',
    name: 'JUICED UP THE EP (JUTE)',
    shortName: 'JUTE',
    kind: 'era',
    eraCode: 'JUTE',
    dateSpan: '2015 – Jan 2016',
    description: 'Independent breakout tape defining Juice’s early cadence and hunger.',
    accent: '#f59e0b',
    gradientFrom: '#78350f',
    gradientTo: '#1c1917',
    icon: 'flame',
    rules: {
      eras: ['JUTE'],
      keywords: ['jute', 'juiced up the ep', 'juiced up'],
      titleHints: ['i swear', 'pretty boy', 'too smooth', 'runnaway freestyle', 'woah', 'make it there'],
    },
  },
  {
    id: 'era-aff',
    name: 'affliction (AFF)',
    shortName: 'AFF',
    kind: 'era',
    eraCode: 'AFF',
    dateSpan: '2016 – Feb 2017',
    description: 'Shifting toward darker melodies, punk hooks, and tighter engineering.',
    accent: '#e11d48',
    gradientFrom: '#881337',
    gradientTo: '#18181b',
    icon: 'heart-crack',
    rules: {
      eras: ['AFF'],
      keywords: ['affliction', 'twilight zone', 'aff'],
      titleHints: ['rockstar girl', 'golden x get away', 'playing games', 'fall back', 'telepathy'],
    },
  },
  {
    id: 'era-hih',
    name: 'Heartbroken In Hollywood 9 9 9 (HIH 999)',
    shortName: 'HIH 999',
    kind: 'era',
    eraCode: 'HIH',
    dateSpan: 'Feb – Apr 2017',
    description: 'Emo-trap foundations and early collaborations shaping the 999 identity.',
    accent: '#ec4899',
    gradientFrom: '#831843',
    gradientTo: '#111827',
    icon: 'sparkles',
    rules: {
      eras: ['HIH', 'HIH999'],
      keywords: ['heartbroken in hollywood', 'hih 999', 'hih999', 'hih'],
      titleHints: ['hollywood dreams', 'fall back', 'until its over', 'paranoid'],
    },
  },
  {
    id: 'era-jw999',
    name: 'JuiceWRLD 9 9 9 (JW 999)',
    shortName: 'JW 999',
    kind: 'era',
    eraCode: 'JW999',
    dateSpan: 'Apr – Jun 2017',
    description: 'The iconic SoundCloud EP that sparked the global 999 movement.',
    accent: '#38bdf8',
    gradientFrom: '#0c4a6e',
    gradientTo: '#0f172a',
    icon: 'zap',
    rules: {
      eras: ['JW999'],
      keywords: ['juicewrld 9 9 9', 'jw999', 'jw 999', '999 ep'],
      titleHints: ['moonlight', 'autograph', 'sticks and stones', 'eye contact', 'let me know', 'rainbow', 'two cups', 'lost her'],
    },
  },
  {
    id: 'era-bdm',
    name: 'BINGEDRINKINGMUSIC (BDM)',
    shortName: 'BDM',
    kind: 'era',
    eraCode: 'BDM',
    dateSpan: 'Jun – Oct 2017',
    description: 'Late-night sessions blending woozy hooks with confessional verses.',
    accent: '#a78bfa',
    gradientFrom: '#3b0764',
    gradientTo: '#09090b',
    icon: 'moon',
    rules: {
      eras: ['BDM'],
      keywords: ['bingedrinkingmusic', 'binge drinking music', 'bdm'],
      titleHints: ['my fault', 'californication', 'paranoid', 'you dont love me', 'slasher'],
    },
  },
  {
    id: 'era-nd',
    name: "NOTHING'S DIFFERENT </3 (ND </3)",
    shortName: 'ND </3',
    kind: 'era',
    eraCode: 'ND',
    dateSpan: 'Oct – Dec 2017',
    description: 'Bridge between SoundCloud cult hero and debut album icon.',
    accent: '#fb7185',
    gradientFrom: '#4c0519',
    gradientTo: '#0c0a09',
    icon: 'heart-off',
    rules: {
      eras: ['ND'],
      keywords: ["nothing's different", 'nothings different', 'nd </3'],
      titleHints: ['all girls are the same', 'my x was poison', 'on my mind', 'hit the road'],
    },
  },
  {
    id: 'era-gbgr',
    name: 'Goodbye & Good Riddance (GB&GR)',
    shortName: 'GB&GR',
    kind: 'era',
    eraCode: 'GBGR',
    dateSpan: 'Dec 2017 – May 2018',
    description: 'Classic heartbreak anthems and timeless Chicago studio sessions.',
    accent: '#60a5fa',
    gradientFrom: '#1e3a8a',
    gradientTo: '#090b10',
    icon: 'cloud-rain',
    rules: {
      eras: ['GBGR'],
      keywords: ['goodbye & good riddance', 'goodbye and good riddance', 'gb&gr', 'gbgr'],
      titleHints: [
        'lucid dreams', 'all girls are the same', 'lean wit me', 'wasted', 'black & white',
        'scared of love', 'candles', 'end of the road', 'ill be fine', 'armed and dangerous', 'used to',
      ],
    },
  },
  {
    id: 'era-wod',
    name: 'WRLD ON DRUGS (WOD)',
    shortName: 'WOD',
    kind: 'era',
    eraCode: 'WOD',
    dateSpan: 'May – Oct 2018',
    description: 'Includes Too Soon.. EP & Future collab sessions — heavy trap energy.',
    accent: '#10b981',
    gradientFrom: '#064e3b',
    gradientTo: '#090c0b',
    icon: 'pill',
    rules: {
      eras: ['WOD'],
      keywords: ['wrld on drugs', 'too soon', 'wod', 'future'],
      titleHints: ['fine china', 'jet lag', 'astronauts', 'shorty', 'hard work pays off', 'legends', 'rich and blind', 'realer n realer'],
    },
  },
  {
    id: 'era-drfl',
    name: 'Death Race For Love (DRFL)',
    shortName: 'DRFL',
    kind: 'era',
    eraCode: 'DRFL',
    dateSpan: 'Oct 2018 – Mar 2019',
    description: 'High-octane versatility spanning rock-rap, freestyles, and ballads.',
    accent: '#ef4444',
    gradientFrom: '#7f1d1d',
    gradientTo: '#0a0a0c',
    icon: 'gauge',
    rules: {
      eras: ['DRFL'],
      keywords: ['death race for love', 'drfl'],
      titleHints: [
        'robbery', 'empty', 'maze', 'fast', 'hear me calling', 'flaws and sins', 'feeling',
        'syphilis', 'who shot cupid', 'bees knees', 'make believe', 'bandit',
      ],
    },
  },
  {
    id: 'era-out',
    name: 'Outsiders (OUT)',
    shortName: 'OUT',
    kind: 'era',
    eraCode: 'OUT',
    dateSpan: 'Mar – Dec 2019',
    description: 'Peak creative era — dark, ambitious, experimental vault masterpieces.',
    accent: '#f97316',
    gradientFrom: '#7c2d12',
    gradientTo: '#09090b',
    icon: 'compass',
    rules: {
      eras: ['OUT'],
      keywords: ['outsiders', 'out era'],
      titleHints: [
        'righteous', 'burn', 'way too many', 'sometimes', 'already dead', 'go hard', 'k like a russian',
        'high tide', 'rental', 'good time', 'party by myself', 'pills in the regal', 'biscotti',
      ],
    },
  },
  {
    id: 'era-post',
    name: 'Posthumous (POST)',
    shortName: 'POST',
    kind: 'era',
    eraCode: 'POST',
    dateSpan: 'Dec 2019 – Present',
    description: 'Legends Never Die, Fighting Demons, The Pre-Party & The Party Never Ends.',
    accent: '#eab308',
    gradientFrom: '#713f12',
    gradientTo: '#0b0a09',
    icon: 'crown',
    rules: {
      eras: ['POST'],
      keywords: [
        'posthumous', 'legends never die', 'fighting demons', 'the pre-party', 'pre-party',
        'the party never ends', 'tpne', 'lnd', 'fd',
      ],
      titleHints: [
        'wishing well', 'conversations', 'come & go', 'stay high', 'blood on my jeans',
        'hate the other side', 'man of the year', 'already dead', 'cigarettes', 'wandered to la', 'misfit',
      ],
    },
  },
];

export const MOOD_STATIONS: RadioStation[] = [
  {
    id: 'mood-dark',
    name: 'Depressed / Dark Place',
    shortName: 'Dark Place',
    kind: 'mood',
    description: 'Raw late-night vulnerability, haunting chords, and heavy confessions.',
    accent: '#64748b',
    gradientFrom: '#1e293b',
    gradientTo: '#020617',
    icon: 'cloud-lightning',
    rules: {
      keywords: ['dark', 'alone', 'sad', 'pain', 'die', 'dead', 'numb', 'grave', 'empty', 'demons', 'depressed', 'cry', 'sorrow', 'burn', 'already dead'],
    },
  },
  {
    id: 'mood-hype',
    name: 'Hype / Rage',
    shortName: 'Hype / Rage',
    kind: 'mood',
    description: 'Distorted 808s, aggressive punchlines, and nonstop freestyle energy.',
    accent: '#f43f5e',
    gradientFrom: '#881337',
    gradientTo: '#0a0a0c',
    icon: 'flame',
    rules: {
      keywords: ['rage', 'nuketown', 'syphilis', 'armed', 'spanglish', 'k like a russian', 'carry it', 'purple moncler', 'challenger', 'iron on me', 'soda pop', 'bandit', 'hype', 'dirty'],
    },
  },
  {
    id: 'mood-chill',
    name: 'Chill / Late Night Drive',
    shortName: 'Late Night',
    kind: 'mood',
    description: 'Dreamy pads, cruising melodies, and reverb-ready midnight vibes.',
    accent: '#2dd4bf',
    gradientFrom: '#115e59',
    gradientTo: '#040d0f',
    icon: 'car',
    rules: {
      keywords: ['night', 'drive', 'moonlight', 'stars', 'high tide', 'righteous', 'fast', 'california', 'breeze', 'heaven', 'dream', 'chill', 'starstruck', 'adore'],
    },
  },
  {
    id: 'mood-heartbreak',
    name: 'Heartbreak & Emo',
    shortName: 'Heartbreak',
    kind: 'mood',
    description: 'Guitar riffs, broken promises, and quintessential emo-rap classics.',
    accent: '#fb7185',
    gradientFrom: '#9f1239',
    gradientTo: '#0c080b',
    icon: 'heart-crack',
    rules: {
      keywords: ['heart', 'love', 'hate', 'girl', 'girls', 'bye', 'hurt', 'break', 'ex', 'poison', 'lucid', 'robbery', 'candles', 'flaws', 'miss', 'tears'],
    },
  },
  {
    id: 'mood-released',
    name: 'Released Songs Radio',
    shortName: 'Released',
    kind: 'mood',
    description: 'Official released singles, albums, and SoundCloud classics in your vault.',
    accent: '#22c55e',
    gradientFrom: '#14532d',
    gradientTo: '#070c09',
    icon: 'disc',
    rules: {
      statuses: ['released'],
    },
  },
  {
    id: 'mood-unreleased',
    name: 'Unreleased Vault Radio',
    shortName: 'Unreleased Vault',
    kind: 'mood',
    description: 'Community-treasured leaks, vaulted snippets, and legendary deep cuts.',
    accent: '#a855f7',
    gradientFrom: '#581c87',
    gradientTo: '#0c0812',
    icon: 'gem',
    rules: {
      statuses: ['leaked', 'unsurfaced'],
      keywords: ['grail', 'unreleased', 'leak', 'cdq', 'rental', 'biscotti', 'quitter', 'call me whenever', 'aquafina', 'never switch', 'extra', 'morning again', 'toxic humans'],
    },
  },
  {
    id: 'mood-sessions',
    name: 'Session Edits & Stem Mixes',
    shortName: 'Sessions & Stems',
    kind: 'mood',
    description: 'Uncut booth takes, extended studio sessions, stem edits, and freestyles.',
    accent: '#38bdf8',
    gradientFrom: '#075985',
    gradientTo: '#080c12',
    icon: 'mic',
    rules: {
      statuses: ['session'],
      sessionOnly: true,
      keywords: ['session', 'studio', 'freestyle', 'og', 'v1', 'v2', 'take', 'unmixed', 'extended', 'demo', 'stem'],
    },
  },
  {
    id: 'mood-surprise',
    name: 'All-Vault Surprise Mix',
    shortName: 'Surprise Mix',
    kind: 'mood',
    description: 'Shuffled radio pulling across every single local track in your vault.',
    accent: '#fbbf24',
    gradientFrom: '#78350f',
    gradientTo: '#0b0a08',
    icon: 'sparkles',
    rules: {
      includeAll: true,
    },
  },
];

export const ALL_PREDEFINED_STATIONS: RadioStation[] = [...ERA_STATIONS, ...MOOD_STATIONS];

export function matchTracksForStation(tracks: AudioTrack[], station: RadioStation): AudioTrack[] {
  const { rules } = station;
  if (rules.includeAll) {
    return [...tracks].sort((a, b) => a.title.localeCompare(b.title));
  }
  const seedSet = new Set(rules.seedTrackIds ?? []);
  const eraSet = new Set((rules.eras ?? []).map((e) => e.toUpperCase()));
  const statusSet = new Set(rules.statuses ?? []);
  const producerNeedles = (rules.producers ?? []).map((p) => p.toLowerCase().trim()).filter(Boolean);
  const keywordNeedles = [...(rules.keywords ?? []), ...(rules.titleHints ?? [])]
    .map((k) => k.toLowerCase().trim())
    .filter(Boolean);

  const scored: Array<{ track: AudioTrack; score: number }> = [];

  for (const track of tracks) {
    let score = 0;

    if (seedSet.has(track.id)) score += 100;

    if (eraSet.size > 0 && track.eraCode) {
      const code = track.eraCode.toUpperCase();
      if (eraSet.has(code) || (code === 'HIH999' && eraSet.has('HIH')) || (code === 'HIH' && eraSet.has('HIH999'))) {
        score += 50;
      }
    }

    if (statusSet.size > 0 && track.status && statusSet.has(track.status)) {
      score += 35;
    }

    if (producerNeedles.length > 0 && track.producers.length > 0) {
      const prodNames = track.producers.map((p) => p.name.toLowerCase());
      if (producerNeedles.some((needle) => prodNames.some((n) => n.includes(needle)))) {
        score += 40;
      }
    }

    if (station.kind === 'era' && track.year && rules.minYear && rules.maxYear) {
      if (track.year >= rules.minYear && track.year <= rules.maxYear) {
        score += 18;
      }
    }

    if (keywordNeedles.length > 0) {
      const haystack = `${track.title} ${track.album} ${track.fileName} ${track.folderPath} ${track.eraName ?? ''} ${track.projectName ?? ''} ${track.altTitles.join(' ')} ${track.notes.join(' ')}`.toLowerCase();
      let kwHits = 0;
      for (const kw of keywordNeedles) {
        if (haystack.includes(kw)) {
          kwHits++;
          if (kwHits >= 3) break;
        }
      }
      if (kwHits > 0) score += kwHits * 15;
    }

    // For mood "Unreleased Grails" also catch tracks whose status isn't tagged released when folder hints leak/unreleased
    if (score > 0) {
      scored.push({ track, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.track.title.localeCompare(b.track.title));
  return scored.map((s) => s.track);
}

export function getEraAccent(eraCode: string | null | undefined): string {
  if (!eraCode) return '#94a3b8';
  const upper = eraCode.toUpperCase();
  const match = ERA_STATIONS.find(
    (s) => s.eraCode === upper || (s.rules.eras ?? []).some((e) => e.toUpperCase() === upper)
  );
  return match?.accent ?? '#f59e0b';
}
