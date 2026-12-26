import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  Loader2,
  Play,
  Quote,
  RefreshCw,
  Swords,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import { fetchJuiceWrldLyrics } from '../../api/juicewrldApi';
import { useXpStore } from '../../stores/useXpStore';
import { vaultApi } from '../../utils/vaultBridge';
import { parseLrc } from '../../utils/lrcParser';
import { getEraAccent } from '../../constants/eras';
import {
  buildEraClashQuestions,
  buildLyricFillQuestion,
  buildSpeedBlitzDeck,
  computeArenaXpReward,
  type EraClashQuestion,
  type LyricFillQuestion,
  type SpeedBlitzQuestion,
} from '../../utils/vaultArenaEngine';
import type { AudioTrack, GameSongRecord, VaultArenaModeId } from '../../types';

type ArenaPhase = 'TITLE_MENU' | 'LOADING' | 'PLAYING' | 'GAME_OVER';

interface VaultArenaPanelProps {
  unifiedPool: GameSongRecord[];
  localTracks: AudioTrack[];
  catalogLoading: boolean;
}

const ARENA_MODES: Array<{
  id: VaultArenaModeId;
  title: string;
  subtitle: string;
  rules: string;
  icon: React.ReactNode;
  accent: string;
}> = [
  {
    id: 'lyric-fill',
    title: 'Lyric Fill',
    subtitle: '5-round missing bar challenge',
    rules: 'Read a real Juice WRLD verse with one key word masked out and pick the exact missing bar. Chain streaks for combo XP.',
    icon: <Quote size={16} />,
    accent: '#a78bfa',
  },
  {
    id: 'era-clash',
    title: 'Era Clash',
    subtitle: '7-round timeline face-off',
    rules: 'Compare two Vault tracks head-to-head and pick which came from an earlier era or belongs to the target chapter.',
    icon: <Swords size={16} />,
    accent: '#38bdf8',
  },
  {
    id: 'speed-blitz',
    title: 'Speed Blitz',
    subtitle: '60-second arcade rush',
    rules: 'Answer rapid-fire Era, Producer, and Year prompts before the 60s clock hits zero. Consecutive hits ramp your score multiplier up to 3.0x.',
    icon: <Zap size={16} />,
    accent: '#f5b942',
  },
];

function playArenaSfx(kind: 'hit' | 'miss' | 'finish', muted: boolean): void {
  if (muted) return;
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tones =
      kind === 'hit'
        ? [523.25, 783.99]
        : kind === 'miss'
          ? [240, 190]
          : [440, 554.37, 659.25, 880];
    tones.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'miss' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.065);
      gain.gain.setValueAtTime(0.0001, now + i * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.04, now + i * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.065 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.065);
      osc.stop(now + i * 0.065 + 0.2);
    });
    window.setTimeout(() => void ctx.close().catch(() => {}), 700);
  } catch {
    // Ignore autoplay blocks
  }
}

export const VaultArenaPanel: React.FC<VaultArenaPanelProps> = ({
  unifiedPool,
  localTracks,
  catalogLoading,
}) => {
  const arenaStats = useXpStore((s) => s.arenaStats);
  const recordArenaRun = useXpStore((s) => s.recordArenaRun);

  const [mode, setMode] = useState<VaultArenaModeId>('lyric-fill');
  const [phase, setPhase] = useState<ArenaPhase>('TITLE_MENU');
  const [sfxMuted, setSfxMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active run metrics
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    picked: string;
    answer: string;
    detail?: string;
  } | null>(null);
  const [lastRunReward, setLastRunReward] = useState<{
    earnedXp: number;
    isNewHighScore: boolean;
    won: boolean;
  } | null>(null);

  // Mode-specific decks
  const [lyricQuestions, setLyricQuestions] = useState<LyricFillQuestion[]>([]);
  const [clashQuestions, setClashQuestions] = useState<EraClashQuestion[]>([]);
  const [blitzDeck, setBlitzDeck] = useState<SpeedBlitzQuestion[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [blitzSecondsLeft, setBlitzSecondsLeft] = useState(60);

  const finishedRef = useRef(false);
  const activeModeMeta = useMemo(
    () => ARENA_MODES.find((m) => m.id === mode) ?? ARENA_MODES[0]!,
    [mode]
  );
  const activeModeStats = arenaStats[mode];

  const localTrackMap = useMemo(() => {
    const map = new Map<string, AudioTrack>();
    for (const t of localTracks) map.set(t.id, t);
    return map;
  }, [localTracks]);

  const finishRun = useCallback(
    (finalScore: number, finalCorrect: number, finalTotal: number, finalBestCombo: number) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      const won =
        mode === 'speed-blitz'
          ? finalCorrect >= 8 || finalScore >= 400
          : finalTotal > 0 && finalCorrect >= Math.ceil(finalTotal * 0.6);
      const baseXp = computeArenaXpReward({
        mode,
        correctCount: finalCorrect,
        totalQuestions: Math.max(1, finalTotal),
        bestCombo: finalBestCombo,
        score: finalScore,
        won,
      });
      const res = recordArenaRun({
        mode,
        won,
        score: finalScore,
        combo: finalBestCombo,
        correctCount: finalCorrect,
        baseXp,
      });
      setLastRunReward({ ...res, won });
      setPhase('GAME_OVER');
      playArenaSfx('finish', sfxMuted);
    },
    [mode, recordArenaRun, sfxMuted]
  );

  // 60-second countdown timer for Speed Blitz
  useEffect(() => {
    if (phase !== 'PLAYING' || mode !== 'speed-blitz') return;
    if (blitzSecondsLeft <= 0) {
      finishRun(score, correctCount, Math.max(1, answeredCount), bestCombo);
      return;
    }
    const timer = window.setTimeout(() => {
      setBlitzSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [phase, mode, blitzSecondsLeft, finishRun, score, correctCount, answeredCount, bestCombo]);

  const startModeRun = useCallback(async () => {
    finishedRef.current = false;
    setErrorMsg(null);
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setQuestionIndex(0);
    setFeedback(null);
    setLastRunReward(null);

    if (mode === 'era-clash') {
      const qs = buildEraClashQuestions(unifiedPool, 7);
      if (qs.length < 3) {
        setErrorMsg('Need at least 4 tracks across multiple eras in your Vault or catalog to play Era Clash.');
        setPhase('TITLE_MENU');
        return;
      }
      setClashQuestions(qs);
      setPhase('PLAYING');
      return;
    }

    if (mode === 'speed-blitz') {
      const deck = buildSpeedBlitzDeck(unifiedPool, 45);
      if (deck.length < 5) {
        setErrorMsg('Not enough era/producer metadata loaded yet. Scan local folders or wait for catalog sync.');
        setPhase('TITLE_MENU');
        return;
      }
      setBlitzDeck(deck);
      setBlitzSecondsLeft(60);
      setPhase('PLAYING');
      return;
    }

    // Lyric Fill: load 5 clean lyric excerpts from local .lrc first, then juicewrld.io
    setPhase('LOADING');
    const lyricCandidates = [...unifiedPool]
      .filter((s) => s.hasLyrics || Boolean(s.localTrackId))
      .sort(() => Math.random() - 0.5)
      .slice(0, 24);

    const built: LyricFillQuestion[] = [];
    const collectedWords: string[] = [];

    for (const cand of lyricCandidates) {
      if (built.length >= 5) break;
      let lines: string[] = [];
      const local = cand.localTrackId ? localTrackMap.get(cand.localTrackId) : null;
      if (local) {
        const lrc = await vaultApi.lyrics.read(local.id, local.lrcPath ?? null).catch(() => null);
        if (lrc?.content) {
          lines = parseLrc(lrc.content, lrc.source).lines.map((l) => l.text);
        }
      }
      if (lines.length < 3 && cand.catalogId) {
        const remote = await fetchJuiceWrldLyrics(cand.catalogId).catch(() => null);
        if (remote && remote.lines.length >= 3) {
          lines = remote.lines.map((l) => l.text);
        }
      }
      if (lines.length < 3) continue;

      for (const l of lines.slice(0, 12)) {
        const words = l.match(/[A-Za-z]{4,10}/g);
        if (words) collectedWords.push(...words);
      }

      const q = buildLyricFillQuestion({
        song: cand,
        lyricLines: lines,
        extraPoolWords: collectedWords,
      });
      if (q) built.push(q);
    }

    if (built.length < 3) {
      setErrorMsg('Could not load enough synced lyrics for Lyric Fill. Sync `.lrc` lyrics or check juicewrld.io connectivity.');
      setPhase('TITLE_MENU');
      return;
    }
    setLyricQuestions(built);
    setPhase('PLAYING');
  }, [mode, unifiedPool, localTrackMap]);

  const handleAdvanceRound = useCallback(() => {
    setFeedback(null);
    const total =
      mode === 'lyric-fill'
        ? lyricQuestions.length
        : mode === 'era-clash'
          ? clashQuestions.length
          : blitzDeck.length;

    if (questionIndex + 1 >= total) {
      finishRun(score, correctCount, total, bestCombo);
    } else {
      setQuestionIndex((i) => i + 1);
    }
  }, [mode, lyricQuestions.length, clashQuestions.length, blitzDeck.length, questionIndex, finishRun, score, correctCount, bestCombo]);

  const submitAnswer = useCallback(
    (picked: string) => {
      if (phase !== 'PLAYING' || feedback) return;

      let isCorrect = false;
      let answer = '';
      let detail = '';

      if (mode === 'lyric-fill') {
        const q = lyricQuestions[questionIndex];
        if (!q) return;
        answer = q.answer;
        isCorrect = picked.toLowerCase() === q.answer.toLowerCase();
        detail = `"${q.fullLine}" — ${q.songTitle}`;
      } else if (mode === 'era-clash') {
        const q = clashQuestions[questionIndex];
        if (!q) return;
        answer = q.correctSide;
        isCorrect = picked === q.correctSide;
        detail = q.explanation;
      } else {
        const q = blitzDeck[questionIndex];
        if (!q) return;
        answer = q.correctAnswer;
        isCorrect = picked === q.correctAnswer;
        detail = `${q.subjectTitle} · ${q.correctAnswer}`;
      }

      const nextCombo = isCorrect ? combo + 1 : 0;
      const nextBestCombo = Math.max(bestCombo, nextCombo);
      const mult = Math.min(3, 1 + Math.floor(nextCombo / 3) * 0.5);
      const pts = isCorrect ? Math.round((mode === 'speed-blitz' ? 80 : 120) * mult) : 0;
      const nextScore = score + pts;
      const nextCorrect = correctCount + (isCorrect ? 1 : 0);
      const nextAnswered = answeredCount + 1;

      setScore(nextScore);
      setCombo(nextCombo);
      setBestCombo(nextBestCombo);
      setCorrectCount(nextCorrect);
      setAnsweredCount(nextAnswered);
      playArenaSfx(isCorrect ? 'hit' : 'miss', sfxMuted);

      if (mode === 'speed-blitz') {
        // Fast auto-advance in Blitz (380ms)
        setFeedback({ correct: isCorrect, picked, answer, detail });
        window.setTimeout(() => {
          setFeedback(null);
          if (questionIndex + 1 >= blitzDeck.length) {
            finishRun(nextScore, nextCorrect, nextAnswered, nextBestCombo);
          } else {
            setQuestionIndex((i) => i + 1);
          }
        }, 380);
      } else {
        setFeedback({ correct: isCorrect, picked, answer, detail });
      }
    },
    [
      phase,
      feedback,
      mode,
      lyricQuestions,
      clashQuestions,
      blitzDeck,
      questionIndex,
      combo,
      bestCombo,
      score,
      correctCount,
      answeredCount,
      sfxMuted,
      finishRun,
    ]
  );

  // Keyboard shortcuts during active play (1-4 for answers, Enter to advance)
  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (feedback && e.key === 'Enter' && mode !== 'speed-blitz') {
        e.preventDefault();
        handleAdvanceRound();
        return;
      }
      if (feedback) return;
      if (mode === 'era-clash') {
        if (e.key === '1' || e.key.toLowerCase() === 'a') submitAnswer('A');
        if (e.key === '2' || e.key.toLowerCase() === 'b') submitAnswer('B');
        return;
      }
      const idx = ['1', '2', '3', '4'].indexOf(e.key);
      if (idx >= 0) {
        const opts =
          mode === 'lyric-fill'
            ? lyricQuestions[questionIndex]?.options
            : blitzDeck[questionIndex]?.options;
        const choice = opts?.[idx];
        if (choice) submitAnswer(choice);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, feedback, mode, lyricQuestions, blitzDeck, questionIndex, submitAnswer, handleAdvanceRound]);

  const currentLyricQ = mode === 'lyric-fill' ? lyricQuestions[questionIndex] : null;
  const currentClashQ = mode === 'era-clash' ? clashQuestions[questionIndex] : null;
  const currentBlitzQ = mode === 'speed-blitz' ? blitzDeck[questionIndex] : null;

  const totalSteps =
    mode === 'lyric-fill'
      ? lyricQuestions.length
      : mode === 'era-clash'
        ? clashQuestions.length
        : blitzDeck.length;

  return (
    <div className="space-y-6">
      {/* 3-Mode Arena Switcher */}
      <div
        role="tablist"
        aria-label="Vault Arena mini-games"
        className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1.5 rounded-2xl bg-white/[0.04] border border-white/[0.08]"
      >
        {ARENA_MODES.map((tab) => {
          const active = mode === tab.id;
          const st = arenaStats[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setMode(tab.id);
                setPhase('TITLE_MENU');
                setFeedback(null);
                setErrorMsg(null);
              }}
              className={`px-3.5 py-2.5 rounded-xl text-left transition flex items-center justify-between gap-2 ${
                active
                  ? 'bg-white/[0.12] text-white shadow-[0_4px_16px_rgba(0,0,0,0.3)]'
                  : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span style={active ? { color: tab.accent } : undefined}>{tab.icon}</span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{tab.title}</div>
                  <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                    {tab.subtitle}
                  </div>
                </div>
              </div>
              <span className="text-[10.5px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                PB {st.highScore}
              </span>
            </button>
          );
        })}
      </div>

      {/* TITLE MENU */}
      {phase === 'TITLE_MENU' && (
        <div className="vault-glass rounded-2xl border border-white/[0.08] p-6 md:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-xl">
              <div className="flex items-center gap-2.5">
                <span style={{ color: activeModeMeta.accent }}>{activeModeMeta.icon}</span>
                <h2 className="text-xl font-bold text-white tracking-tight">
                  {activeModeMeta.title}
                </h2>
              </div>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {activeModeMeta.rules}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSfxMuted((m) => !m)}
              className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-[var(--text-secondary)] hover:text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              {sfxMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              <span>{sfxMuted ? 'SFX Muted' : 'SFX On'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-white/[0.07]">
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">High Score</div>
              <div className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
                {activeModeStats.highScore.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Runs Completed</div>
              <div className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
                {activeModeStats.gamesPlayed}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Best Combo</div>
              <div className="text-lg font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                {activeModeStats.bestCombo}x
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Total XP Earned</div>
              <div
                className="text-lg font-bold font-mono tabular-nums mt-0.5"
                style={{ color: activeModeMeta.accent }}
              >
                {activeModeStats.totalXpEarned.toLocaleString()} XP
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="text-xs text-[var(--text-muted)]">
              Keyboard: Keys <span className="font-mono text-white/80">1–4</span> to answer ·{' '}
              <span className="font-mono text-white/80">Enter</span> for next round
            </div>
            <button
              type="button"
              disabled={catalogLoading}
              onClick={() => void startModeRun()}
              className="px-6 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition hover:brightness-110 disabled:opacity-50 whitespace-nowrap shrink-0"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              <Play size={15} fill="currentColor" />
              <span>Start {activeModeMeta.title}</span>
            </button>
          </div>
        </div>
      )}

      {/* LOADING STATE */}
      {phase === 'LOADING' && (
        <div className="vault-glass rounded-2xl border border-white/[0.08] py-16 px-6 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 size={28} className="animate-spin" style={{ color: activeModeMeta.accent }} />
          <div className="text-sm font-semibold text-white">
            Building {activeModeMeta.title} deck from your Vault &amp; catalog...
          </div>
        </div>
      )}

      {/* ACTIVE PLAY VIEW */}
      {phase === 'PLAYING' && (
        <div className="space-y-4">
          {/* Unobtrusive Top Arena HUD */}
          <div className="vault-glass rounded-xl border border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                <Trophy size={13} style={{ color: activeModeMeta.accent }} />
                <span className="text-[var(--text-muted)]">Score</span>
                <span className="font-mono tabular-nums font-bold text-white">
                  {score.toLocaleString()}
                </span>
              </div>
              <span aria-hidden="true" className="text-white/15">·</span>
              <div className="flex items-center gap-1.5">
                <Flame size={13} className="text-amber-400" />
                <span className="text-[var(--text-muted)]">Combo</span>
                <span className="font-mono tabular-nums font-bold text-amber-300">{combo}x</span>
              </div>
              <span aria-hidden="true" className="text-white/15">·</span>
              <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                {mode === 'speed-blitz'
                  ? `${correctCount} hits`
                  : `Round ${questionIndex + 1} / ${totalSteps}`}
              </span>
            </div>

            <div className="flex items-center gap-3">
              {mode === 'speed-blitz' && (
                <div
                  className={`flex items-center gap-1.5 font-mono tabular-nums font-bold ${
                    blitzSecondsLeft <= 10 ? 'text-rose-400' : 'text-amber-300'
                  }`}
                >
                  <Timer size={14} />
                  <span>{blitzSecondsLeft}s</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => setSfxMuted((m) => !m)}
                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-white/70 hover:text-white transition"
                aria-label={sfxMuted ? 'Unmute sound effects' : 'Mute sound effects'}
              >
                {sfxMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              </button>
              <button
                type="button"
                onClick={() => setPhase('TITLE_MENU')}
                className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-white/80 hover:text-white text-[11px] font-medium transition"
              >
                Quit
              </button>
            </div>
          </div>

          {/* Mode A: Lyric Fill */}
          {mode === 'lyric-fill' && currentLyricQ && (
            <div className="vault-glass rounded-2xl border border-white/[0.08] p-6 space-y-6">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Fill in the missing word</span>
                <span className="font-medium text-white/75">
                  {currentLyricQ.songTitle}
                  {currentLyricQ.eraCode ? ` · ${currentLyricQ.eraCode}` : ''}
                </span>
              </div>

              <div className="py-4 space-y-2 text-center">
                {currentLyricQ.contextLineBefore && (
                  <p className="text-sm text-[var(--text-muted)] italic">
                    &ldquo;{currentLyricQ.contextLineBefore}&rdquo;
                  </p>
                )}
                <p className="text-xl md:text-2xl font-bold text-white leading-relaxed tracking-tight">
                  &ldquo;{currentLyricQ.maskedLine}&rdquo;
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {currentLyricQ.options.map((opt, idx) => {
                  const isCorrectOpt = opt.toLowerCase() === currentLyricQ.answer.toLowerCase();
                  const isPicked = feedback?.picked === opt;
                  let btnClass =
                    'bg-white/[0.05] hover:bg-white/[0.11] border-white/[0.1] text-white';
                  if (feedback) {
                    if (isCorrectOpt) {
                      btnClass = 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200';
                    } else if (isPicked) {
                      btnClass = 'bg-rose-500/20 border-rose-400/60 text-rose-200';
                    } else {
                      btnClass = 'bg-white/[0.02] border-white/[0.06] text-white/40';
                    }
                  }
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={Boolean(feedback)}
                      onClick={() => submitAnswer(opt)}
                      className={`px-4 py-3.5 rounded-xl border text-left font-semibold text-sm flex items-center justify-between transition ${btnClass}`}
                    >
                      <span>{opt}</span>
                      <span className="text-[11px] font-mono text-white/40">{idx + 1}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Mode B: Era Clash */}
          {mode === 'era-clash' && currentClashQ && (
            <div className="vault-glass rounded-2xl border border-white/[0.08] p-6 space-y-6">
              <div className="text-center space-y-1">
                <div className="text-xs text-[var(--text-muted)]">Head-to-Head Era Face-Off</div>
                <h3 className="text-lg md:text-xl font-bold text-white">{currentClashQ.prompt}</h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(['A', 'B'] as const).map((side) => {
                  const song = side === 'A' ? currentClashQ.songA : currentClashQ.songB;
                  const isCorrectSide = currentClashQ.correctSide === side;
                  const isPicked = feedback?.picked === side;
                  let cardClass =
                    'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.1]';
                  if (feedback) {
                    if (isCorrectSide) {
                      cardClass = 'bg-emerald-500/18 border-emerald-400/60';
                    } else if (isPicked) {
                      cardClass = 'bg-rose-500/18 border-rose-400/60';
                    } else {
                      cardClass = 'bg-white/[0.02] border-white/[0.06] opacity-60';
                    }
                  }
                  return (
                    <button
                      key={side}
                      type="button"
                      disabled={Boolean(feedback)}
                      onClick={() => submitAnswer(side)}
                      className={`rounded-2xl border p-5 text-left transition flex flex-col justify-between gap-4 min-h-[140px] ${cardClass}`}
                    >
                      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                        <span className="font-mono font-bold text-white/60">Option {side}</span>
                        {feedback && song.eraCode && (
                          <span
                            className="font-mono font-bold"
                            style={{ color: getEraAccent(song.eraCode) }}
                          >
                            {song.eraCode}
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="text-lg font-bold text-white leading-snug">{song.title}</div>
                        <div className="text-xs text-[var(--text-secondary)] mt-1">
                          {song.producers.length > 0
                            ? `Prod. ${song.producers.slice(0, 2).join(', ')}`
                            : song.status.toUpperCase()}
                        </div>
                      </div>
                      {feedback && (
                        <div className="text-xs text-white/75 pt-2 border-t border-white/[0.08]">
                          {song.eraName ?? song.eraCode ?? 'Unknown Era'}
                          {song.recordedYear ? ` · ${song.recordedYear}` : ''}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Mode C: Speed Blitz */}
          {mode === 'speed-blitz' && currentBlitzQ && (
            <div className="vault-glass rounded-2xl border border-white/[0.08] p-6 space-y-5">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span className="font-semibold text-amber-300">{currentBlitzQ.categoryLabel}</span>
                <span>{currentBlitzQ.prompt}</span>
              </div>

              <div className="py-3 text-center space-y-1">
                <div className="text-2xl font-bold text-white tracking-tight">
                  {currentBlitzQ.subjectTitle}
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  {currentBlitzQ.subjectSubtitle}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {currentBlitzQ.options.map((opt, idx) => {
                  const isCorrectOpt = opt === currentBlitzQ.correctAnswer;
                  const isPicked = feedback?.picked === opt;
                  let btnClass =
                    'bg-white/[0.05] hover:bg-white/[0.11] border-white/[0.1] text-white';
                  if (feedback) {
                    if (isCorrectOpt) {
                      btnClass = 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200';
                    } else if (isPicked) {
                      btnClass = 'bg-rose-500/20 border-rose-400/60 text-rose-200';
                    }
                  }
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={Boolean(feedback)}
                      onClick={() => submitAnswer(opt)}
                      className={`px-4 py-3.5 rounded-xl border text-left font-semibold text-sm flex items-center justify-between transition ${btnClass}`}
                    >
                      <span className="truncate">{opt}</span>
                      <span className="text-[11px] font-mono text-white/40 ml-2">{idx + 1}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Round Feedback Bar (for non-Blitz turn-based modes) */}
          {feedback && mode !== 'speed-blitz' && (
            <div
              className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                feedback.correct
                  ? 'border-emerald-400/35 bg-emerald-500/10'
                  : 'border-rose-400/35 bg-rose-500/10'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {feedback.correct ? (
                  <CheckCircle2 size={17} className="text-emerald-400 shrink-0" />
                ) : (
                  <XCircle size={17} className="text-rose-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">
                    {feedback.correct ? 'Correct Answer!' : `Missed · Correct: ${feedback.answer}`}
                  </div>
                  {feedback.detail && (
                    <div className="text-[11px] text-white/75 truncate">{feedback.detail}</div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleAdvanceRound}
                className="px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition hover:brightness-110"
                style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
              >
                {questionIndex + 1 >= totalSteps ? 'Finish Run' : 'Next Round →'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* GAME OVER SUMMARY */}
      {phase === 'GAME_OVER' && lastRunReward && (
        <div className="vault-glass rounded-2xl border border-white/[0.09] p-6 md:p-8 space-y-6 text-center">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[var(--text-muted)]">
              {activeModeMeta.title} · Run Complete
            </div>
            <h2 className="text-2xl font-bold text-white tracking-tight">
              {lastRunReward.won ? 'Arena Victory!' : 'Run Complete'}
            </h2>
            {lastRunReward.isNewHighScore && (
              <div className="text-xs font-semibold text-amber-300">
                New Personal Best Score Set!
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-white/[0.08]">
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Final Score</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white mt-0.5">
                {score.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Accuracy</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-300 mt-0.5">
                {answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Best Combo</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                {bestCombo}x
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">XP Awarded</div>
              <div
                className="text-2xl font-bold font-mono tabular-nums mt-0.5"
                style={{ color: activeModeMeta.accent }}
              >
                +{lastRunReward.earnedXp} XP
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void startModeRun()}
              className="px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition hover:brightness-110 whitespace-nowrap"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              <RefreshCw size={14} />
              <span>Play Again</span>
            </button>
            <button
              type="button"
              onClick={() => setPhase('TITLE_MENU')}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/[0.07] hover:bg-white/[0.12] text-white transition whitespace-nowrap"
            >
              Back to Arena Menu
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
