import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  FastForward,
  Flame,
  Gamepad2,
  Headphones,
  Infinity as InfinityIcon,
  Loader2,
  Quote,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  fetchAllCatalogSongsCached,
  fetchJuiceWrldLyrics,
  fetchJuiceWrldSnippets,
  getJuiceWrldSongDetail,
  resolveJuiceWrldSnippetAudioUrl,
  resolveJuiceWrldTrackAudioUrls,
} from '../api/juicewrldApi';
import { gameAudioController, type GameAudioStateSnapshot } from '../audio/GameAudioController';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useGamesStore } from '../stores/useGamesStore';
import { useUIStore } from '../stores/useUIStore';
import { vaultApi } from '../utils/vaultBridge';
import { parseLrc } from '../utils/lrcParser';
import { getEraAccent } from '../constants/eras';
import {
  AUDIO_GUESS_DURATIONS,
  AUDIO_GUESS_MAX_ATTEMPTS,
  ERA_YEAR_CLIP_DURATION,
  LYRIC_GUESS_MAX_ATTEMPTS,
  UNSURFACED_CLIP_DURATIONS,
  UNSURFACED_MAX_ATTEMPTS,
  VAULTLE_ERA_OPTIONS,
  VAULTLE_YEARS,
  buildFirstLetterWordCountHint,
  buildShareResultText,
  buildUnifiedGamePool,
  createSeededRng,
  enrichGameSongWithDetail,
  evaluateAudioGuess,
  extractCleanLyricExcerpt,
  filterAudioGuessPool,
  filterEraYearPool,
  filterLyricGuessPool,
  filterStrictUnsurfacedPool,
  getTodayDateKey,
  isCorrectSongGuess,
  redactSongTitleFromText,
  scoreEraYearGuess,
  seededShuffle,
} from '../utils/vaultleEngine';
import { AudioClipDeck } from './games/AudioClipDeck';
import { SongAutocomplete } from './games/SongAutocomplete';
import { GameRevealCard, type RevealSongSummary } from './games/GameRevealCard';
import { GameStatsModal } from './games/GameStatsPanel';
import { VaultArenaPanel } from './games/VaultArenaPanel';
import { VaultBingoPanel } from './VaultBingoPanel';
import type {
  AudioPoolFilter,
  AudioTrack,
  DailyGameRecord,
  EraYearResult,
  GameGuessFeedback,
  GameModeId,
  GamePlayStyle,
  GameSongRecord,
  TrackerCatalogSong,
  TrackSnippet,
} from '../types';

const MODE_TABS: Array<{
  id: GameModeId;
  label: string;
  shortDesc: string;
  icon: React.ReactNode;
}> = [
  { id: 'audio', label: 'Audio Guess', shortDesc: 'Heardle-style progressive clips', icon: <Headphones size={15} /> },
  { id: 'lyrics', label: 'Lyric Guess', shortDesc: 'Progressive lyric excerpt & hints', icon: <Quote size={15} /> },
  { id: 'era-year', label: 'Era & Year', shortDesc: '5s blind clip · Era & Year match', icon: <Clock size={15} /> },
  { id: 'unsurfaced', label: 'Unsurfaced Grails', shortDesc: 'Verified unsurfaced snippets only', icon: <Sparkles size={15} /> },
];

function toRevealSummary(song: GameSongRecord, snippetTitle?: string | null): RevealSongSummary {
  return {
    id: song.id,
    catalogId: song.catalogId,
    localTrackId: song.localTrackId,
    title: song.title,
    altTitles: song.altTitles,
    eraCode: song.eraCode,
    eraName: song.eraName,
    status: song.status,
    recordedDateText: song.recordedDateText,
    previewedDateText: song.previewedDateText,
    producers: song.producers,
    coverUrl: song.coverUrl,
    snippetTitle: snippetTitle ?? null,
  };
}

export const GamesView: React.FC = () => {
  const localTracks = useLibraryStore((s) => s.tracks);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
  const openSnippetsWithQuery = useUIStore((s) => s.openSnippetsWithQuery);
  const pushToast = useUIStore((s) => s.pushToast);

  const statsByMode = useGamesStore((s) => s.stats);
  const dailyRecords = useGamesStore((s) => s.dailyRecords);
  const recordRoundResult = useGamesStore((s) => s.recordRoundResult);

  const dateKey = useMemo(() => getTodayDateKey(), []);

  const [gameHubTab, setGameHubTab] = useState<'vaultle' | 'arena' | 'bingo'>('vaultle');
  const [mode, setMode] = useState<GameModeId>('audio');
  const [playStyle, setPlayStyle] = useState<GamePlayStyle>('daily');
  const [audioPoolFilter, setAudioPoolFilter] = useState<AudioPoolFilter>('all');
  const [statsOpen, setStatsOpen] = useState(false);

  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogSongs, setCatalogSongs] = useState<TrackerCatalogSong[]>([]);
  const [roundLoading, setRoundLoading] = useState(false);
  const [roundError, setRoundError] = useState<string | null>(null);
  const [roundNonce, setRoundNonce] = useState(0);

  // Active round state
  const [targetSong, setTargetSong] = useState<GameSongRecord | null>(null);
  const [lyricLines, setLyricLines] = useState<string[]>([]);
  const [activeSnippet, setActiveSnippet] = useState<TrackSnippet | null>(null);
  const [guesses, setGuesses] = useState<GameGuessFeedback[]>([]);
  const [finished, setFinished] = useState(false);
  const [won, setWon] = useState(false);
  const [savedDailyRecord, setSavedDailyRecord] = useState<DailyGameRecord | null>(null);

  // Mode 3 (Era & Year) selections
  const [pickedEra, setPickedEra] = useState<string | null>(null);
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const [eraYearResult, setEraYearResult] = useState<EraYearResult | null>(null);

  // Live audio snapshot from isolated GameAudioController
  const [audioState, setAudioState] = useState<GameAudioStateSnapshot>(() =>
    gameAudioController.getSnapshot()
  );

  const roundTokenRef = useRef(0);

  // Subscribe to isolated game audio controller & strictly clean up on unmount (NEVER resume main player)
  useEffect(() => {
    const unsub = gameAudioController.subscribe(setAudioState);
    return () => {
      unsub();
      gameAudioController.dispose();
    };
  }, []);

  // Load full juicewrld.io catalog (24h cached)
  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    void fetchAllCatalogSongsCached()
      .then((songs) => {
        if (active) setCatalogSongs(songs);
      })
      .catch(() => {
        if (active) setCatalogSongs([]);
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const unifiedPool = useMemo(
    () => buildUnifiedGamePool(catalogSongs, localTracks),
    [catalogSongs, localTracks]
  );

  const localTrackLookup = useMemo(() => {
    const byId = new Map<string, AudioTrack>();
    const byCatalog = new Map<string, AudioTrack>();
    for (const t of localTracks) {
      byId.set(t.id, t);
      if (t.juicewrldId && !byCatalog.has(t.juicewrldId)) {
        byCatalog.set(t.juicewrldId, t);
      }
    }
    return { byId, byCatalog };
  }, [localTracks]);

  const resolveLocalTrack = useCallback(
    (localTrackId: string | null, catalogId: string | null): AudioTrack | null => {
      if (localTrackId && localTrackLookup.byId.has(localTrackId)) {
        return localTrackLookup.byId.get(localTrackId) ?? null;
      }
      if (catalogId && localTrackLookup.byCatalog.has(catalogId)) {
        return localTrackLookup.byCatalog.get(catalogId) ?? null;
      }
      return null;
    },
    [localTrackLookup]
  );

  // Autocomplete search pool (for Mode 4 restrict to unsurfaced + any local tracks so grail AKAs surface instantly)
  const searchPool = useMemo(() => {
    if (mode === 'unsurfaced') {
      return filterStrictUnsurfacedPool(unifiedPool);
    }
    return unifiedPool;
  }, [mode, unifiedPool]);

  const maxAttempts =
    mode === 'audio'
      ? AUDIO_GUESS_MAX_ATTEMPTS
      : mode === 'lyrics'
        ? LYRIC_GUESS_MAX_ATTEMPTS
        : mode === 'unsurfaced'
          ? UNSURFACED_MAX_ATTEMPTS
          : 1;

  // Determine unlocked clip duration for audio modes
  const unlockedSeconds: number | null = useMemo(() => {
    if (mode === 'audio') {
      if (finished) return AUDIO_GUESS_DURATIONS[5]; // 15s full preview on reveal
      return AUDIO_GUESS_DURATIONS[Math.min(guesses.length, AUDIO_GUESS_MAX_ATTEMPTS - 1)] ?? 0.5;
    }
    if (mode === 'era-year') {
      return ERA_YEAR_CLIP_DURATION;
    }
    if (mode === 'unsurfaced') {
      if (finished) return null; // Full snippet on reveal
      return UNSURFACED_CLIP_DURATIONS[Math.min(guesses.length, UNSURFACED_MAX_ATTEMPTS - 1)] ?? null;
    }
    return null;
  }, [mode, finished, guesses.length]);

  // Round loader for all 4 modes
  const startRound = useCallback(async () => {
    const token = ++roundTokenRef.current;
    gameAudioController.dispose();

    setRoundError(null);
    setTargetSong(null);
    setLyricLines([]);
    setActiveSnippet(null);
    setGuesses([]);
    setFinished(false);
    setWon(false);
    setPickedEra(null);
    setPickedYear(null);
    setEraYearResult(null);
    setSavedDailyRecord(null);

    if (catalogLoading) return;

    // Check if today's Daily Challenge for this mode was already completed
    const existingDaily =
      playStyle === 'daily' ? dailyRecords[`${dateKey}:${mode}`] ?? null : null;
    if (existingDaily) {
      setSavedDailyRecord(existingDaily);
      setGuesses(existingDaily.guesses);
      setWon(existingDaily.won);
      setFinished(true);
      setEraYearResult(existingDaily.eraYearResult ?? null);
      setRoundLoading(false);
      return;
    }

    setRoundLoading(true);
    const seedStr =
      playStyle === 'daily'
        ? `vaultle:${dateKey}:${mode}`
        : `vaultle:endless:${mode}:${audioPoolFilter}:${Date.now()}:${roundNonce}:${Math.random()}`;
    const offsetRng = createSeededRng(`offset:${seedStr}`);

    try {
      if (mode === 'audio' || mode === 'era-year') {
        const candidates =
          mode === 'audio'
            ? filterAudioGuessPool(unifiedPool, playStyle === 'daily' ? 'all' : audioPoolFilter)
            : filterEraYearPool(unifiedPool);

        if (candidates.length === 0) {
          if (token === roundTokenRef.current) {
            setRoundError(
              mode === 'era-year'
                ? 'No playable tracks with Era & 2015–2019 recording metadata were found. Connect to juicewrld.io or scan local folders.'
                : 'No playable tracks matched this pool filter. Try switching to All Vault or scanning local music.'
            );
            setRoundLoading(false);
          }
          return;
        }

        const ordered = seededShuffle(candidates, seedStr);
        const maxTry = Math.min(18, ordered.length);

        for (let i = 0; i < maxTry; i++) {
          if (token !== roundTokenRef.current) return;
          const cand = ordered[i]!;
          const primaryUrls = cand.catalogId
            ? await resolveJuiceWrldTrackAudioUrls(cand.catalogId).catch(() => [])
            : [];
          const fallbackUrl = cand.localFilePath ? vaultApi.toAudioUrl(cand.localFilePath) : null;
          if (primaryUrls.length === 0 && !fallbackUrl) continue;

          const loadRes = await gameAudioController.load({
            primaryUrls,
            fallbackUrl,
            fallbackKind: 'local-vault',
            clipMode: 'full-track',
            offsetSeedRatio: offsetRng(),
            maxSegmentSec: mode === 'audio' ? 15 : 5,
            timeoutMs: 3000,
          });
          if (token !== roundTokenRef.current) return;
          if (!loadRes.ok) continue;

          const detail = cand.catalogId
            ? await getJuiceWrldSongDetail(cand.catalogId).catch(() => null)
            : null;
          if (token !== roundTokenRef.current) return;

          const enriched = enrichGameSongWithDetail(cand, detail);
          setTargetSong(enriched);
          setRoundLoading(false);
          return;
        }

        if (token === roundTokenRef.current) {
          setRoundError(
            'Could not stream audio from juicewrld.io or match a local audio file right now. Check connection or scan local tracks.'
          );
          setRoundLoading(false);
        }
        return;
      }

      if (mode === 'lyrics') {
        const candidates = filterLyricGuessPool(unifiedPool);
        if (candidates.length === 0) {
          if (token === roundTokenRef.current) {
            setRoundError('No songs with lyrics available. Connect to juicewrld.io or add local .lrc files.');
            setRoundLoading(false);
          }
          return;
        }

        const ordered = seededShuffle(candidates, seedStr);
        const maxTry = Math.min(20, ordered.length);

        for (let i = 0; i < maxTry; i++) {
          if (token !== roundTokenRef.current) return;
          const cand = ordered[i]!;
          let parsedLines = null;

          // Try local synced .lrc first if owned locally
          const localTrack = resolveLocalTrack(cand.localTrackId, cand.catalogId);
          if (localTrack) {
            const localLrc = await vaultApi.lyrics
              .read(localTrack.id, localTrack.lrcPath ?? null)
              .catch(() => null);
            if (localLrc?.content) {
              const p = parseLrc(localLrc.content, localLrc.source);
              if (p.lines.length >= 4) parsedLines = p.lines;
            }
          }

          if (!parsedLines && cand.catalogId) {
            const remote = await fetchJuiceWrldLyrics(cand.catalogId).catch(() => null);
            if (remote && remote.lines.length >= 4) parsedLines = remote.lines;
          }

          if (token !== roundTokenRef.current) return;
          if (!parsedLines) continue;

          const detail = cand.catalogId
            ? await getJuiceWrldSongDetail(cand.catalogId).catch(() => null)
            : null;
          if (token !== roundTokenRef.current) return;

          const enriched = enrichGameSongWithDetail(cand, detail);
          const cleanExcerpt = extractCleanLyricExcerpt(
            parsedLines,
            enriched.title,
            enriched.altTitles,
            `${seedStr}:${enriched.id}`
          );
          if (cleanExcerpt.length < 3) continue;

          setTargetSong(enriched);
          setLyricLines(cleanExcerpt);
          setRoundLoading(false);
          return;
        }

        if (token === roundTokenRef.current) {
          setRoundError('Could not load a clean lyric excerpt right now. Click Retry to roll another track.');
          setRoundLoading(false);
        }
        return;
      }

      if (mode === 'unsurfaced') {
        const unsurfacedOnly = filterStrictUnsurfacedPool(unifiedPool);
        if (unsurfacedOnly.length === 0) {
          if (token === roundTokenRef.current) {
            setRoundError('No unsurfaced grails found in catalog. Make sure juicewrld.io is reachable.');
            setRoundLoading(false);
          }
          return;
        }

        const ordered = seededShuffle(unsurfacedOnly, seedStr);
        const maxTry = Math.min(30, ordered.length);

        for (let i = 0; i < maxTry; i++) {
          if (token !== roundTokenRef.current) return;
          const cand = ordered[i]!;
          // Strict guard: NEVER allow released or leaked tracks into Mode 4
          if (cand.status !== 'unsurfaced') continue;

          const remoteSnippets = cand.catalogId
            ? await fetchJuiceWrldSnippets(cand.catalogId).catch(() => [])
            : [];
          if (token !== roundTokenRef.current) return;

          // Optional fallback to local Snippets Vault files attached to matched track
          const localTrack = resolveLocalTrack(cand.localTrackId, cand.catalogId);
          const localSnips = localTrack?.customSnippets ?? [];

          // Prefer audio snippets first, then video clips (MP4/WebM audio plays cleanly)
          const sortedSnips = [...remoteSnippets].sort((a, b) => {
            if (a.kind === 'audio' && b.kind !== 'audio') return -1;
            if (a.kind !== 'audio' && b.kind === 'audio') return 1;
            return 0;
          });

          let loadedSnippet: TrackSnippet | null = null;
          for (const snip of sortedSnips.slice(0, 4)) {
            if (token !== roundTokenRef.current) return;
            const mediaUrl = await resolveJuiceWrldSnippetAudioUrl(snip).catch(() => null);
            if (!mediaUrl) continue;
            const loadRes = await gameAudioController.load({
              primaryUrls: [mediaUrl],
              fallbackUrl: null,
              clipMode: 'snippet',
              offsetSeedRatio: 0,
              maxSegmentSec: 12,
              timeoutMs: 3000,
            });
            if (token !== roundTokenRef.current) return;
            if (loadRes.ok) {
              loadedSnippet = snip;
              break;
            }
          }

          // Optional local Snippets Vault fallback if remote snippet was unavailable
          if (!loadedSnippet && localSnips.length > 0) {
            for (const ls of localSnips) {
              const localUrl = ls.localPath
                ? await vaultApi.library.allowExtraAudio(ls.localPath).catch(() => null)
                : ls.url;
              if (!localUrl) continue;
              const loadRes = await gameAudioController.load({
                primaryUrls: [],
                fallbackUrl: localUrl,
                fallbackKind: 'local-snippet',
                clipMode: 'snippet',
                offsetSeedRatio: 0,
                maxSegmentSec: 12,
                timeoutMs: 3000,
              });
              if (token !== roundTokenRef.current) return;
              if (loadRes.ok) {
                loadedSnippet = ls;
                break;
              }
            }
          }

          if (!loadedSnippet) continue;

          const detail = cand.catalogId
            ? await getJuiceWrldSongDetail(cand.catalogId).catch(() => null)
            : null;
          if (token !== roundTokenRef.current) return;

          const enriched = enrichGameSongWithDetail(cand, detail);
          setTargetSong(enriched);
          setActiveSnippet(loadedSnippet);
          setRoundLoading(false);
          return;
        }

        if (token === roundTokenRef.current) {
          setRoundError(
            'Could not find a verified playable unsurfaced snippet right now. Click Retry to re-roll.'
          );
          setRoundLoading(false);
        }
      }
    } catch (err) {
      if (token === roundTokenRef.current) {
        setRoundError(err instanceof Error ? err.message : 'Failed to prepare game round.');
        setRoundLoading(false);
      }
    }
  }, [
    catalogLoading,
    playStyle,
    dailyRecords,
    dateKey,
    mode,
    audioPoolFilter,
    roundNonce,
    unifiedPool,
    resolveLocalTrack,
  ]);

  useEffect(() => {
    void startRound();
  }, [startRound]);

  // Complete a round and persist stats to vault-db.json
  const finalizeRound = useCallback(
    (params: {
      didWin: boolean;
      finalGuesses: GameGuessFeedback[];
      eraResult?: EraYearResult | null;
      song: GameSongRecord;
    }) => {
      setFinished(true);
      setWon(params.didWin);

      const currentModeStats = statsByMode[mode];
      const projectedStreak =
        playStyle === 'daily'
          ? params.didWin
            ? currentModeStats.currentStreak + 1
            : 0
          : currentModeStats.currentStreak;

      const shareText = buildShareResultText({
        mode,
        playStyle,
        dateKey,
        won: params.didWin,
        guesses: params.finalGuesses,
        maxAttempts,
        eraYearResult: params.eraResult ?? null,
        streak: projectedStreak,
      });

      const dailyRec: DailyGameRecord | undefined =
        playStyle === 'daily'
          ? {
              dateKey,
              mode,
              completedAt: Date.now(),
              won: params.didWin,
              attemptsUsed: params.finalGuesses.length || 1,
              maxAttempts,
              guesses: params.finalGuesses,
              eraYearResult: params.eraResult ?? null,
              targetSong: toRevealSummary(params.song, activeSnippet?.title ?? null),
              shareText,
            }
          : undefined;

      recordRoundResult({
        mode,
        playStyle,
        dateKey,
        won: params.didWin,
        attemptsUsed: params.finalGuesses.length || 1,
        maxAttempts,
        points: params.eraResult?.points ?? 0,
        eraYearTier: params.eraResult?.tier,
        dailyRecord: dailyRec,
      });

      if (dailyRec) setSavedDailyRecord(dailyRec);
    },
    [statsByMode, mode, playStyle, dateKey, maxAttempts, activeSnippet, recordRoundResult]
  );

  // Submit a song guess (Modes 1, 2, 4)
  const handleGuessSong = (guessedSong: GameSongRecord, matchedAlias: string | null) => {
    if (!targetSong || finished) return;

    const feedback =
      mode === 'audio'
        ? evaluateAudioGuess(guessedSong, targetSong, matchedAlias)
        : {
            guessId: guessedSong.id,
            guessTitle: guessedSong.title,
            matchedAlias,
            correct: isCorrectSongGuess(guessedSong, targetSong),
          };

    const nextGuesses = [...guesses, feedback];
    setGuesses(nextGuesses);

    if (feedback.correct) {
      gameAudioController.stopPlaybackOnly();
      finalizeRound({ didWin: true, finalGuesses: nextGuesses, song: targetSong });
    } else if (nextGuesses.length >= maxAttempts) {
      gameAudioController.stopPlaybackOnly();
      finalizeRound({ didWin: false, finalGuesses: nextGuesses, song: targetSong });
    }
  };

  // Free-text AKA guess fallback (especially useful for Mode 4 grail AKAs)
  const handleFreeTextGuess = (rawText: string) => {
    if (!targetSong || finished) return;
    const correct = isCorrectSongGuess(rawText, targetSong);
    const feedback: GameGuessFeedback = {
      guessId: `free:${Date.now()}`,
      guessTitle: rawText,
      correct,
    };
    const nextGuesses = [...guesses, feedback];
    setGuesses(nextGuesses);

    if (correct) {
      gameAudioController.stopPlaybackOnly();
      finalizeRound({ didWin: true, finalGuesses: nextGuesses, song: targetSong });
    } else if (nextGuesses.length >= maxAttempts) {
      gameAudioController.stopPlaybackOnly();
      finalizeRound({ didWin: false, finalGuesses: nextGuesses, song: targetSong });
    }
  };

  // Skip / Reveal More action (Modes 1, 2, 4)
  const handleSkipOrReveal = () => {
    if (!targetSong || finished) return;
    const feedback: GameGuessFeedback = {
      guessId: `skip:${guesses.length}`,
      guessTitle: mode === 'lyrics' ? 'Revealed next line & hint' : 'Skipped for longer clip',
      skipped: true,
      correct: false,
    };
    const nextGuesses = [...guesses, feedback];
    setGuesses(nextGuesses);

    if (nextGuesses.length >= maxAttempts) {
      gameAudioController.stopPlaybackOnly();
      finalizeRound({ didWin: false, finalGuesses: nextGuesses, song: targetSong });
    }
  };

  // Mode 3 Era & Year submit
  const handleSubmitEraYear = () => {
    if (!targetSong || finished || !pickedEra || !pickedYear) return;
    const targetEra = targetSong.eraCode ?? 'GBGR';
    const targetYear = targetSong.recordedYear ?? 2018;
    const result = scoreEraYearGuess(pickedEra, pickedYear, targetEra, targetYear);
    setEraYearResult(result);
    gameAudioController.stopPlaybackOnly();
    finalizeRound({
      didWin: result.tier === 'perfect',
      finalGuesses: [],
      eraResult: result,
      song: targetSong,
    });
  };

  const excludedGuessIds = useMemo(
    () => new Set(guesses.map((g) => g.guessId)),
    [guesses]
  );

  // Build progressive timeline stops for AudioClipDeck
  const clipStops = useMemo(() => {
    if (mode === 'audio') {
      const activeIdx = finished
        ? AUDIO_GUESS_DURATIONS.length - 1
        : Math.min(guesses.length, AUDIO_GUESS_MAX_ATTEMPTS - 1);
      return AUDIO_GUESS_DURATIONS.map((sec, idx) => ({
        label: `${sec}s`,
        seconds: sec,
        unlocked: idx <= activeIdx,
        current: idx === activeIdx,
      }));
    }
    if (mode === 'unsurfaced') {
      const activeIdx = finished
        ? UNSURFACED_CLIP_DURATIONS.length - 1
        : Math.min(guesses.length, UNSURFACED_MAX_ATTEMPTS - 1);
      return UNSURFACED_CLIP_DURATIONS.map((sec, idx) => ({
        label: sec === null ? 'Full' : `${sec}s`,
        seconds: sec,
        unlocked: idx <= activeIdx,
        current: idx === activeIdx,
      }));
    }
    return [];
  }, [mode, finished, guesses.length]);

  const activeStats = statsByMode[mode];
  const winRate =
    activeStats.gamesPlayed > 0
      ? Math.round((activeStats.gamesWon / activeStats.gamesPlayed) * 100)
      : 0;

  const revealSongSummary: RevealSongSummary | null = savedDailyRecord
    ? savedDailyRecord.targetSong
    : targetSong
      ? toRevealSummary(targetSong, activeSnippet?.title ?? null)
      : null;

  const revealLocalTrack = revealSongSummary
    ? resolveLocalTrack(revealSongSummary.localTrackId, revealSongSummary.catalogId)
    : null;

  const currentShareText = useMemo(() => {
    if (savedDailyRecord?.shareText) return savedDailyRecord.shareText;
    return buildShareResultText({
      mode,
      playStyle,
      dateKey,
      won,
      guesses,
      maxAttempts,
      eraYearResult,
      streak: activeStats.currentStreak,
    });
  }, [savedDailyRecord, mode, playStyle, dateKey, won, guesses, maxAttempts, eraYearResult, activeStats.currentStreak]);

  const handleCopyShare = () => {
    void navigator.clipboard?.writeText(currentShareText).catch(() => {});
    pushToast('Result copied', 'Spoiler-free grid copied to clipboard', 'success');
  };

  const handleOpenInTracker = () => {
    if (!revealSongSummary) return;
    gameAudioController.dispose();
    if (revealLocalTrack) {
      openSongInfo(revealLocalTrack.id);
    } else if (revealSongSummary.catalogId) {
      openCatalogSongInfo(revealSongSummary.catalogId);
    }
  };

  const handleOpenInSnippetsVault = () => {
    if (!revealSongSummary) return;
    gameAudioController.dispose();
    openSnippetsWithQuery(revealSongSummary.title);
  };

  const handlePlayLocalSong = (track: AudioTrack) => {
    gameAudioController.dispose();
    void playTrack(track);
  };

  // Mode 4 Attempt 4 redacted context helper
  const grailContextHint = useMemo(() => {
    if (!targetSong || mode !== 'unsurfaced') return '';
    const pieces: string[] = [];
    if (activeSnippet?.category) pieces.push(activeSnippet.category);
    if (activeSnippet?.tagLabels?.length) pieces.push(activeSnippet.tagLabels.join(', '));
    if (activeSnippet?.title) {
      const redactedTitle = redactSongTitleFromText(
        activeSnippet.title,
        targetSong.title,
        targetSong.altTitles
      );
      if (redactedTitle) pieces.push(redactedTitle);
    }
    if (targetSong.notes[0]) {
      const redactedNote = redactSongTitleFromText(
        targetSong.notes[0],
        targetSong.title,
        targetSong.altTitles
      );
      if (redactedNote) pieces.push(redactedNote);
    }
    return pieces.filter(Boolean).slice(0, 2).join(' · ') || 'Vaulted preview snippet';
  }, [targetSong, mode, activeSnippet]);

  // Next skip label for Mode 1 & Mode 4
  const skipButtonLabel = useMemo(() => {
    if (mode === 'lyrics') {
      return guesses.length >= maxAttempts - 1 ? 'Give Up' : 'Reveal More (+1 Line)';
    }
    if (mode === 'audio') {
      const nextSec = AUDIO_GUESS_DURATIONS[guesses.length + 1];
      return guesses.length >= maxAttempts - 1
        ? 'Give Up'
        : `Skip (+${nextSec ? `${nextSec}s` : 'more'})`;
    }
    if (mode === 'unsurfaced') {
      const nextSec = UNSURFACED_CLIP_DURATIONS[guesses.length + 1];
      return guesses.length >= maxAttempts - 1
        ? 'Give Up'
        : `Skip (${nextSec === null ? 'Full Snippet' : `+${nextSec}s`})`;
    }
    return 'Skip';
  }, [mode, guesses.length, maxAttempts]);

  return (
    <div className="h-full overflow-y-auto px-5 md:px-8 py-6">
      <div className="max-w-4xl mx-auto space-y-6 pb-10">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Gamepad2 size={24} style={{ color: 'var(--accent)' }} />
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
                {gameHubTab === 'vaultle'
                  ? '999 Vaultle'
                  : gameHubTab === 'arena'
                    ? '999 Vault Arena'
                    : 'Vault Bingo & Daily Grail'}
              </h1>
            </div>
            <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1">
              {gameHubTab === 'vaultle'
                ? 'Daily guessing challenges & endless practice powered by juicewrld.io and your local vault.'
                : gameHubTab === 'arena'
                  ? 'Fast-paced XP mini-games: Lyric Fill, Era Clash & 60s Speed Blitz.'
                  : 'Weekly 5×5 listening bingo lines & your daily unheard Grail Roll for bonus XP.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Hub Switcher: 999 Vaultle | Vault Arena | Weekly Bingo */}
            <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.05] border border-white/[0.09]">
              <button
                type="button"
                onClick={() => setGameHubTab('vaultle')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  gameHubTab === 'vaultle'
                    ? 'bg-white/[0.14] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                999 Vaultle
              </button>
              <button
                type="button"
                onClick={() => {
                  gameAudioController.stopPlaybackOnly();
                  setGameHubTab('arena');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  gameHubTab === 'arena'
                    ? 'bg-white/[0.14] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                Vault Arena (3 Modes)
              </button>
              <button
                type="button"
                onClick={() => {
                  gameAudioController.stopPlaybackOnly();
                  setGameHubTab('bingo');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  gameHubTab === 'bingo'
                    ? 'bg-white/[0.14] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                Bingo &amp; Grail
              </button>
            </div>

            {gameHubTab === 'vaultle' && (
              <>
                {/* Daily vs Endless Toggle */}
                <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.05] border border-white/[0.09]">
                  <button
                    type="button"
                    onClick={() => setPlayStyle('daily')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                      playStyle === 'daily'
                        ? 'bg-white/[0.14] text-white shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-white'
                    }`}
                  >
                    <Calendar size={13} />
                    <span>Daily ({dateKey})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlayStyle('endless')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                      playStyle === 'endless'
                        ? 'bg-white/[0.14] text-white shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-white'
                    }`}
                  >
                    <InfinityIcon size={13} />
                    <span>Endless</span>
                  </button>
                </div>

                {/* Compact Mode Stats Button */}
                <button
                  type="button"
                  onClick={() => setStatsOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.09] text-xs font-semibold text-white flex items-center gap-2 whitespace-nowrap shrink-0 transition"
                >
                  <Flame size={14} className="text-amber-400" />
                  <span className="font-mono tabular-nums">{activeStats.currentStreak}</span>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">{winRate}%</span>
                  <BarChart3 size={14} style={{ color: 'var(--accent)' }} />
                </button>
              </>
            )}
          </div>
        </div>

        {gameHubTab === 'bingo' ? (
          <VaultBingoPanel onSwitchTab={setGameHubTab} />
        ) : gameHubTab === 'arena' ? (
          <VaultArenaPanel
            unifiedPool={unifiedPool}
            localTracks={localTracks}
            catalogLoading={catalogLoading}
          />
        ) : (
        <>

        {/* 4-Tab Segmented Mode Switcher */}
        <div
          role="tablist"
          aria-label="999 Vaultle game modes"
          className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-white/[0.04] border border-white/[0.08]"
        >
          {MODE_TABS.map((tab) => {
            const active = mode === tab.id;
            const dailyDone = Boolean(dailyRecords[`${dateKey}:${tab.id}`]);
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setMode(tab.id)}
                className={`px-3.5 py-2.5 rounded-xl text-left transition flex items-center justify-between gap-2 ${
                  active
                    ? 'bg-white/[0.12] text-white shadow-[0_4px_16px_rgba(0,0,0,0.3)]'
                    : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span style={active ? { color: tab.id === 'unsurfaced' ? '#fbbf24' : 'var(--accent)' } : undefined}>
                    {tab.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{tab.label}</div>
                    <div className="text-[10.5px] text-[var(--text-muted)] truncate hidden sm:block">
                      {tab.shortDesc}
                    </div>
                  </div>
                </div>
                {dailyDone && (
                  <Check
                    size={14}
                    className="text-emerald-400 shrink-0"
                    aria-label="Daily completed"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Mode 1 Endless Pool Filter Bar */}
        {mode === 'audio' && playStyle === 'endless' && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-[var(--text-muted)] mr-1">Pool:</span>
              {(
                [
                  ['all', 'All Vault'],
                  ['released', 'Released Only'],
                  ['unreleased', 'Unreleased / Leaks'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setAudioPoolFilter(id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                    audioPoolFilter === id
                      ? 'bg-white/[0.14] text-white border border-white/[0.18]'
                      : 'bg-white/[0.04] text-[var(--text-secondary)] hover:text-white border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setRoundNonce((n) => n + 1)}
              disabled={roundLoading}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-white flex items-center gap-1.5 transition"
            >
              <RefreshCw size={13} className={roundLoading ? 'animate-spin' : ''} />
              <span>Re-roll Track</span>
            </button>
          </div>
        )}

        {/* Loading State */}
        {(catalogLoading || roundLoading) && (
          <div className="vault-glass rounded-2xl border border-white/[0.08] py-16 px-6 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 size={28} className="animate-spin" style={{ color: 'var(--accent)' }} />
            <div className="text-sm font-semibold text-white">
              {catalogLoading
                ? 'Loading juicewrld.io catalog & local vault...'
                : mode === 'unsurfaced'
                  ? 'Verifying playable unsurfaced grail snippet...'
                  : mode === 'lyrics'
                    ? 'Extracting clean lyric excerpt...'
                    : 'Preparing audio clip & smart timestamp...'}
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Main playback automatically pauses when a game clip plays.
            </div>
          </div>
        )}

        {/* Error State */}
        {!catalogLoading && !roundLoading && roundError && (
          <div className="vault-glass rounded-2xl border border-rose-500/25 py-12 px-6 flex flex-col items-center justify-center gap-4 text-center">
            <XCircle size={28} className="text-rose-400" />
            <div className="space-y-1 max-w-md">
              <div className="text-sm font-semibold text-white">Could not load round</div>
              <p className="text-xs text-[var(--text-secondary)]">{roundError}</p>
            </div>
            <button
              type="button"
              onClick={() => setRoundNonce((n) => n + 1)}
              className="px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 bg-white/[0.1] hover:bg-white/[0.16] text-white transition"
            >
              <RefreshCw size={13} />
              <span>Try Another Track</span>
            </button>
          </div>
        )}

        {/* Active Arena (Audio / Lyrics / Era & Year / Unsurfaced) */}
        {!catalogLoading && !roundLoading && !roundError && (targetSong || savedDailyRecord) && (
          <div className="space-y-5">
            {/* Audio Deck for Modes 1, 3, and 4 (when audio loaded for current session) */}
            {(mode === 'audio' || mode === 'era-year' || mode === 'unsurfaced') && targetSong && (
              <AudioClipDeck
                audioState={audioState}
                unlockedSeconds={unlockedSeconds}
                stops={clipStops}
                variant={mode === 'unsurfaced' ? 'grail' : mode === 'era-year' ? 'era-year' : 'standard'}
                roundOver={finished}
                onPlay={() => void gameAudioController.playSegment(unlockedSeconds)}
                onStop={() => gameAudioController.stopPlaybackOnly()}
                onReloadClip={() => setRoundNonce((n) => n + 1)}
              />
            )}

            {/* Mode 2: Lyric Guess Arena */}
            {mode === 'lyrics' && targetSong && (
              <div className="vault-glass rounded-2xl border border-white/[0.08] p-6 space-y-5">
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                  <span className="font-medium text-[var(--text-secondary)]">Lyric Excerpt</span>
                  <span className="font-mono tabular-nums">
                    {Math.min(lyricLines.length, 2 + guesses.length)} / {lyricLines.length} lines visible
                  </span>
                </div>

                <div className="space-y-2.5 py-2">
                  {lyricLines.map((line, idx) => {
                    const visible = finished || idx < 2 + guesses.length;
                    if (!visible) return null;
                    return (
                      <p
                        key={idx}
                        className="text-lg md:text-xl font-semibold tracking-tight text-white/95 leading-relaxed animate-pop-in"
                      >
                        &ldquo;{line}&rdquo;
                      </p>
                    );
                  })}
                </div>

                {/* Progressive Lyric Hints (Attempt 2: Era, Attempt 3: Year, Attempt 4: Producer) */}
                {(guesses.length >= 1 || finished) && (
                  <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                    {(guesses.length >= 1 || finished) && (
                      <div>
                        <span className="text-[var(--text-muted)]">Era: </span>
                        <span
                          className="font-mono font-semibold"
                          style={{ color: getEraAccent(targetSong.eraCode) }}
                        >
                          {targetSong.eraCode ?? 'Unknown'}
                          {targetSong.eraName ? ` (${targetSong.eraName})` : ''}
                        </span>
                      </div>
                    )}
                    {(guesses.length >= 2 || finished) && (
                      <div>
                        <span className="text-[var(--text-muted)]">Recording Year: </span>
                        <span className="font-mono tabular-nums font-semibold text-white">
                          {targetSong.recordedYear ?? 'Unknown'}
                        </span>
                      </div>
                    )}
                    {(guesses.length >= 3 || finished) && (
                      <div>
                        <span className="text-[var(--text-muted)]">Producer: </span>
                        <span className="font-semibold text-white">
                          {targetSong.producers.length > 0 ? targetSong.producers.join(', ') : 'Unknown'}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Mode 4: Progressive Grail Hints Panel */}
            {mode === 'unsurfaced' && targetSong && (guesses.length >= 1 || finished) && (
              <div className="vault-glass rounded-2xl border border-amber-400/20 p-5 space-y-3">
                <div className="text-xs font-semibold text-amber-300">
                  Unlocked Grail Clues
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {(guesses.length >= 1 || finished) && (
                    <div className="space-y-0.5">
                      <div className="text-[var(--text-muted)]">Hint 1 · Era</div>
                      <div
                        className="font-mono font-semibold text-sm"
                        style={{ color: getEraAccent(targetSong.eraCode) }}
                      >
                        {targetSong.eraCode ?? 'Unknown'}
                        {targetSong.eraName ? ` (${targetSong.eraName})` : ''}
                      </div>
                    </div>
                  )}
                  {(guesses.length >= 2 || finished) && (
                    <div className="space-y-0.5">
                      <div className="text-[var(--text-muted)]">
                        {targetSong.recordedDateText ? 'Hint 2 · Recorded' : 'Hint 2 · Previewed'}
                      </div>
                      <div className="font-mono tabular-nums font-semibold text-sm text-white">
                        {targetSong.recordedDateText ??
                          targetSong.previewedDateText ??
                          (targetSong.recordedYear ? String(targetSong.recordedYear) : 'Unknown Date')}
                      </div>
                    </div>
                  )}
                  {(guesses.length >= 3 || finished) && (
                    <div className="space-y-0.5 sm:col-span-2">
                      <div className="text-[var(--text-muted)]">Hint 3 · Producer &amp; Snippet Context</div>
                      <div className="text-sm text-white/90">
                        <span className="font-semibold">
                          Prod. {targetSong.producers.length > 0 ? targetSong.producers.join(', ') : 'Unknown'}
                        </span>
                        {grailContextHint && (
                          <span className="text-[var(--text-secondary)]"> · {grailContextHint}</span>
                        )}
                      </div>
                    </div>
                  )}
                  {(guesses.length >= 4 || finished) && (
                    <div className="space-y-0.5 sm:col-span-2">
                      <div className="text-[var(--text-muted)]">Hint 4 · Title Structure (Full Snippet Unlocked)</div>
                      <div className="font-mono tracking-wider font-semibold text-sm text-amber-200">
                        {buildFirstLetterWordCountHint(targetSong.title)}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Mode 3: Era & Year Selection Controls */}
            {mode === 'era-year' && !finished && targetSong && (
              <div className="vault-glass rounded-2xl border border-white/[0.08] p-6 space-y-6">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">1. Select Era</span>
                    <span className="text-[var(--text-muted)]">
                      {pickedEra
                        ? VAULTLE_ERA_OPTIONS.find((e) => e.code === pickedEra)?.fullName
                        : 'Choose one era'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
                    {VAULTLE_ERA_OPTIONS.map((era) => {
                      const active = pickedEra === era.code;
                      return (
                        <button
                          key={era.code}
                          type="button"
                          title={era.fullName}
                          onClick={() => setPickedEra(era.code)}
                          className={`h-10 px-2.5 rounded-xl text-xs font-bold font-mono whitespace-nowrap border transition ${
                            active
                              ? 'ring-2 ring-white/50 scale-[1.02]'
                              : 'hover:brightness-125'
                          }`}
                          style={{
                            background: active ? `${era.accent}3d` : `${era.accent}16`,
                            color: active ? '#ffffff' : era.accent,
                            borderColor: active ? era.accent : `${era.accent}35`,
                          }}
                        >
                          {era.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">2. Pick Recording Year</span>
                    <span className="text-[var(--text-muted)]">2015 – 2019</span>
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {VAULTLE_YEARS.map((yr) => {
                      const active = pickedYear === yr;
                      return (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => setPickedYear(yr)}
                          className={`h-11 rounded-xl text-sm font-bold font-mono tabular-nums border transition ${
                            active
                              ? 'text-[#0a0b0e] border-transparent'
                              : 'bg-white/[0.05] border-white/[0.1] text-white/80 hover:bg-white/[0.1] hover:text-white'
                          }`}
                          style={active ? { background: 'var(--accent)' } : undefined}
                        >
                          {yr}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={!pickedEra || !pickedYear}
                    onClick={handleSubmitEraYear}
                    className="h-11 px-6 rounded-xl text-sm font-semibold whitespace-nowrap transition active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    Lock In Era &amp; Year
                  </button>
                </div>
              </div>
            )}

            {/* Modes 1, 2, 4: Guess Input + Skip + Attempt History */}
            {mode !== 'era-year' && (
              <div className="space-y-4">
                {!finished && targetSong && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <div className="flex-1 min-w-0">
                      <SongAutocomplete
                        pool={searchPool}
                        excludedIds={excludedGuessIds}
                        disabled={finished}
                        placeholder={
                          mode === 'unsurfaced'
                            ? 'Search unsurfaced grail title or AKA...'
                            : 'Search song title or AKA alias...'
                        }
                        onSubmitSong={handleGuessSong}
                        onSubmitFreeText={handleFreeTextGuess}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleSkipOrReveal}
                      className="h-11 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-[var(--text-secondary)] hover:text-white flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
                    >
                      <FastForward size={14} />
                      <span>{skipButtonLabel}</span>
                    </button>
                  </div>
                )}

                {/* Attempt Slots (1..5) */}
                <div className="space-y-2">
                  {Array.from({ length: maxAttempts }, (_, idx) => {
                    const g = guesses[idx];
                    if (!g) {
                      return (
                        <div
                          key={idx}
                          className="h-11 px-4 rounded-xl bg-white/[0.025] border border-white/[0.06] flex items-center justify-between text-xs text-[var(--text-muted)]"
                        >
                          <span className="font-mono tabular-nums">Attempt {idx + 1}</span>
                          {idx === guesses.length && !finished && (
                            <span className="text-[11px] text-[var(--text-secondary)]">Current turn</span>
                          )}
                        </div>
                      );
                    }

                    const statusColor = g.correct
                      ? '#10b981'
                      : g.skipped
                        ? 'rgba(255,255,255,0.35)'
                        : '#f43f5e';

                    return (
                      <div
                        key={idx}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs animate-pop-in"
                        style={{
                          background: g.correct
                            ? 'rgba(16,185,129,0.12)'
                            : g.skipped
                              ? 'rgba(255,255,255,0.035)'
                              : 'rgba(244,63,94,0.08)',
                          borderColor: g.correct
                            ? 'rgba(16,185,129,0.35)'
                            : g.skipped
                              ? 'rgba(255,255,255,0.08)'
                              : 'rgba(244,63,94,0.25)',
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {g.correct ? (
                            <CheckCircle2 size={15} style={{ color: statusColor }} className="shrink-0" />
                          ) : g.skipped ? (
                            <FastForward size={14} className="text-[var(--text-muted)] shrink-0" />
                          ) : (
                            <XCircle size={15} style={{ color: statusColor }} className="shrink-0" />
                          )}
                          <span
                            className={`font-semibold truncate ${
                              g.skipped ? 'text-[var(--text-muted)] italic' : 'text-white'
                            }`}
                          >
                            {g.guessTitle}
                            {g.matchedAlias ? ` (AKA ${g.matchedAlias})` : ''}
                          </span>
                        </div>

                        {/* Mode 1 Directional Feedback (Era & Year) */}
                        {mode === 'audio' && !g.skipped && !g.correct && (
                          <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] shrink-0">
                            {g.eraMatch && g.eraMatch !== 'unknown' && (
                              <span
                                className={
                                  g.eraMatch === 'same' ? 'text-emerald-400 font-semibold' : 'text-rose-300'
                                }
                              >
                                {g.eraMatch === 'same'
                                  ? `Same Era (${g.guessedEra})`
                                  : `Wrong Era (${g.guessedEra})`}
                              </span>
                            )}
                            {g.yearDirection && g.yearDirection !== 'unknown' && (
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  g.yearDirection === 'exact' ? 'text-emerald-400 font-semibold' : 'text-amber-300'
                                }`}
                              >
                                {g.yearDirection === 'earlier' && <ArrowDown size={12} />}
                                {g.yearDirection === 'later' && <ArrowUp size={12} />}
                                <span>
                                  {g.yearDirection === 'exact'
                                    ? `Exact Year (${g.guessedYear})`
                                    : g.yearDirection === 'earlier'
                                      ? `Earlier than ${g.guessedYear}`
                                      : `Later than ${g.guessedYear}`}
                                </span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* End-of-Round Reveal Card */}
            {finished && revealSongSummary && (
              <GameRevealCard
                mode={mode}
                playStyle={playStyle}
                won={won}
                attemptsUsed={savedDailyRecord?.attemptsUsed ?? (guesses.length || 1)}
                maxAttempts={maxAttempts}
                eraYearResult={eraYearResult}
                song={revealSongSummary}
                localTrack={revealLocalTrack}
                shareText={currentShareText}
                onShare={handleCopyShare}
                onPlayLocalSong={handlePlayLocalSong}
                onOpenInTracker={handleOpenInTracker}
                onOpenInSnippetsVault={handleOpenInSnippetsVault}
                onNextRound={() => setRoundNonce((n) => n + 1)}
                onSwitchToEndless={() => setPlayStyle('endless')}
              />
            )}
          </div>
        )}
        </>
        )}
      </div>

      <GameStatsModal
        open={statsOpen}
        initialMode={mode}
        onClose={() => setStatsOpen(false)}
      />
    </div>
  );
};
