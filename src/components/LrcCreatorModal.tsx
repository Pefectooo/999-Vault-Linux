import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Upload,
  Download,
  Check,
  Wand2,
  Clock,
  Trash2,
  ChevronRight,
  Undo2,
  FileText,
  Sparkles,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { audioEngine } from '../audio/AudioEngine';
import { vaultApi } from '../utils/vaultBridge';
import { parseLrc } from '../utils/lrcParser';
import {
  buildLrcFromTimedLines,
  formatLrcTimestamp,
  isSessionEditTrack,
  parseRawLyricsToDraftLines,
  type TimedDraftLine,
} from '../utils/sessionEdits';
import { formatDuration } from '../utils/format';
import { TrackCover } from './TrackCover';

type CreatorStep = 'text' | 'sync';

export const LrcCreatorModal: React.FC = () => {
  const trackId = useUIStore((s) => s.lrcCreatorTrackId);
  const close = () => useUIStore.getState().openLrcCreator(null);
  const pushToast = useUIStore((s) => s.pushToast);

  const track = useLibraryStore((s) => (trackId ? s.tracks.find((t) => t.id === trackId) : undefined));
  const updateTrack = useLibraryStore((s) => s.updateTrack);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const duration = usePlayerStore((s) => s.duration);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const seek = usePlayerStore((s) => s.seek);
  const setCurrentLyrics = usePlayerStore((s) => s.setCurrentLyrics);

  const [step, setStep] = useState<CreatorStep>('text');
  const [rawText, setRawText] = useState('');
  const [lines, setLines] = useState<TimedDraftLine[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [liveTimeMs, setLiveTimeMs] = useState(0);
  const [saveSidecar, setSaveSidecar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [historyStack, setHistoryStack] = useState<Array<{ index: number; prevMs: number | null }>>([]);

  const activeRowRef = useRef<HTMLDivElement | null>(null);
  const isThisTrackLoaded = Boolean(track && currentTrackId === track.id);
  const isSessionEdit = isSessionEditTrack(track);

  // Hydrate existing lyrics if the track already has an .LRC file when opening
  useEffect(() => {
    if (!trackId || !track) return;
    setStep('text');
    setRawText('');
    setLines([]);
    setActiveIndex(0);
    setHistoryStack([]);
    setSaving(false);

    let cancelled = false;
    void vaultApi.lyrics.read(track.id, track.lrcPath).then((res) => {
      if (cancelled || !res?.content) return;
      setRawText(res.content);
      const parsed = parseRawLyricsToDraftLines(res.content);
      if (parsed.length > 0) {
        setLines(parsed);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [trackId]);

  // Smooth 30fps live clock poll while in Step 2 (Tap-to-Sync)
  useEffect(() => {
    if (!trackId || step !== 'sync') return;
    let rafId = 0;
    const tick = () => {
      if (usePlayerStore.getState().currentTrackId === trackId) {
        setLiveTimeMs(Math.max(0, Math.round(audioEngine.getPreciseCurrentTime() * 1000)));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [trackId, step]);

  // Auto-scroll active line into view during tap-to-sync
  useEffect(() => {
    if (step !== 'sync') return;
    activeRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeIndex, step]);

  const ensureTrackPlayback = async (playIfPaused = true) => {
    if (!track) return;
    if (usePlayerStore.getState().currentTrackId !== track.id) {
      await playTrack(track);
      return;
    }
    if (playIfPaused && !usePlayerStore.getState().isPlaying) {
      await togglePlayPause();
    }
  };

  const handleStampLine = (targetIdx = activeIndex) => {
    if (targetIdx < 0 || targetIdx >= lines.length) return;
    const nowMs = isThisTrackLoaded ? Math.max(0, Math.round(audioEngine.getPreciseCurrentTime() * 1000)) : liveTimeMs;
    const prevMs = lines[targetIdx]?.startMs ?? null;
    setHistoryStack((prev) => [...prev.slice(-60), { index: targetIdx, prevMs }]);
    setLines((prev) =>
      prev.map((item, idx) => (idx === targetIdx ? { ...item, startMs: nowMs } : item))
    );
    if (targetIdx + 1 < lines.length) {
      setActiveIndex(targetIdx + 1);
    }
  };

  const handleUndoStamp = () => {
    const last = historyStack[historyStack.length - 1];
    if (!last) return;
    setHistoryStack((prev) => prev.slice(0, -1));
    setLines((prev) =>
      prev.map((item, idx) => (idx === last.index ? { ...item, startMs: last.prevMs } : item))
    );
    setActiveIndex(last.index);
  };

  // Global shortcuts inside modal (Esc to close; Space to stamp in Step 2 unless typing in input)
  useEffect(() => {
    if (!trackId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (step !== 'sync') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        handleStampLine();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleUndoStamp();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => Math.min(lines.length - 1, idx + 1));
      } else if (e.key === 'ArrowLeft' && isThisTrackLoaded) {
        e.preventDefault();
        seek(Math.max(0, audioEngine.getPreciseCurrentTime() - 3));
      } else if (e.key === 'ArrowRight' && isThisTrackLoaded) {
        e.preventDefault();
        seek(Math.min(duration || 9999, audioEngine.getPreciseCurrentTime() + 3));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, step, activeIndex, lines, historyStack, isThisTrackLoaded, duration]);

  const draftPreviewLines = useMemo(() => parseRawLyricsToDraftLines(rawText), [rawText]);
  const timedCount = useMemo(
    () => lines.filter((l) => l.startMs !== null && Number.isFinite(l.startMs)).length,
    [lines]
  );

  if (!trackId || !track) return null;

  const handleLoadLocalFile = async () => {
    const picked = await vaultApi.dialogs.pickLrcFile();
    if (!picked?.content) return;
    setRawText(picked.content);
    const parsed = parseRawLyricsToDraftLines(picked.content);
    setLines(parsed);
    setActiveIndex(0);
    pushToast('Loaded file', `${parsed.length} lines ready`, 'success');
  };

  const handleGoToSync = () => {
    const parsed = parseRawLyricsToDraftLines(rawText);
    if (parsed.length === 0) {
      pushToast('Paste lyrics first', 'Add at least one line of lyrics text.', 'warning');
      return;
    }
    // Preserve any timestamps the user already tapped if line texts match
    if (lines.length > 0) {
      const merged = parsed.map((p, idx) => {
        if (p.startMs !== null) return p;
        const existing = lines[idx];
        if (existing && existing.text.trim() === p.text.trim() && existing.startMs !== null) {
          return { ...p, startMs: existing.startMs };
        }
        return p;
      });
      setLines(merged);
    } else {
      setLines(parsed);
    }
    setActiveIndex(0);
    setStep('sync');
  };

  const handleNudgeLine = (idx: number, deltaMs: number) => {
    setLines((prev) =>
      prev.map((item, i) => {
        if (i !== idx || item.startMs === null) return item;
        return { ...item, startMs: Math.max(0, item.startMs + deltaMs) };
      })
    );
  };

  const handleClearLineTime = (idx: number) => {
    setLines((prev) => prev.map((item, i) => (i === idx ? { ...item, startMs: null } : item)));
  };

  const handleUpdateLineText = (idx: number, nextText: string) => {
    setLines((prev) => prev.map((item, i) => (i === idx ? { ...item, text: nextText } : item)));
  };

  const handleDeleteLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
    setActiveIndex((cur) => Math.max(0, Math.min(cur, lines.length - 2)));
  };

  const handleExportLrc = async () => {
    const sourceLines = step === 'text' ? draftPreviewLines : lines;
    if (sourceLines.length === 0) {
      pushToast('No lines to export', 'Paste lyrics text first.', 'warning');
      return;
    }
    const built = buildLrcFromTimedLines(sourceLines, {
      title: track.title,
      artist: track.artist,
      album: track.album,
    });
    const out = await vaultApi.dialogs.saveLrcFile(track.title, built.content);
    if (out) {
      pushToast('Exported .LRC', out, 'success');
    }
  };

  const handleSaveToTrack = async (allowUnsynced = false) => {
    const sourceLines = step === 'text' ? draftPreviewLines : lines;
    if (sourceLines.length === 0) {
      pushToast('No lyrics to save', 'Paste at least one line of lyrics text.', 'warning');
      return;
    }
    const built = buildLrcFromTimedLines(sourceLines, {
      title: track.title,
      artist: track.artist,
      album: track.album,
    });
    if (!built.synced && !allowUnsynced) {
      pushToast(
        'No timestamps stamped yet',
        'Press Spacebar while the track plays to stamp lines, or save as plain text.',
        'warning'
      );
      return;
    }

    setSaving(true);
    try {
      const sidecarTarget =
        saveSidecar && vaultApi.isElectron && track.filePath
          ? track.filePath.replace(/\.[^/.]+$/, '.lrc')
          : null;
      const savedPath = await vaultApi.lyrics.write(track.id, built.content, sidecarTarget);
      const parsed = parseLrc(built.content, sidecarTarget ? 'sidecar' : 'imported');
      updateTrack(track.id, {
        hasSyncedLyrics: parsed.synced,
        customSessionLyrics: isSessionEdit ? true : track.customSessionLyrics,
        ...(sidecarTarget ? { lrcPath: savedPath } : {}),
      });
      if (usePlayerStore.getState().currentTrackId === track.id) {
        setCurrentLyrics(parsed);
      }
      pushToast(
        'Custom .LRC Saved',
        built.synced
          ? `${built.timedCount} synced lines enabled for "${track.title}"`
          : `${sourceLines.length} lines saved for "${track.title}"`,
        'success'
      );
      close();
    } catch (err) {
      pushToast(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save custom .LRC file.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const trackDurationSec = isThisTrackLoaded && duration > 0 ? duration : track.duration || 0;
  const liveTimeSec = liveTimeMs / 1000;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="vault-popover w-full max-w-4xl max-h-[88vh] rounded-2xl flex flex-col overflow-hidden border border-white/12 shadow-2xl">
        {/* Header */}
        <div className="shrink-0 px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <TrackCover track={track} className="w-11 h-11 rounded-xl shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white truncate">
                  .LRC Lyrics Creator
                </h2>
                {isSessionEdit && (
                  <span className="text-[11px] font-medium text-amber-300/90 whitespace-nowrap">
                    · Studio Session Edit
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                {track.title} · {track.artist}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setStep('text')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                  step === 'text' ? 'bg-white text-black' : 'text-white/65 hover:text-white'
                }`}
              >
                1. Paste Text
              </button>
              <button
                type="button"
                onClick={handleGoToSync}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                  step === 'sync' ? 'bg-white text-black' : 'text-white/65 hover:text-white'
                }`}
              >
                2. Tap-to-Sync
              </button>
            </div>

            <button
              type="button"
              onClick={close}
              className="p-2 rounded-xl hover:bg-white/[0.08] text-white/60 hover:text-white transition"
              title="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* STEP 1: PASTE PLAIN TEXT */}
        {step === 'text' && (
          <div className="flex-1 min-h-0 flex flex-col p-6 gap-4 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Paste plain lyrics below (one line per lyric bar) or load an existing <span className="font-mono text-white/90">.lrc</span> file, then tap <span className="font-mono text-white/90">Spacebar</span> while listening to create synced timestamps.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleLoadLocalFile()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-white transition whitespace-nowrap"
                >
                  <Upload size={13} />
                  <span>Load .LRC File</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cleaned = parseRawLyricsToDraftLines(rawText, true)
                      .map((l) => l.text)
                      .join('\n');
                    setRawText(cleaned);
                  }}
                  disabled={!rawText.trim()}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs text-white/75 disabled:opacity-35 transition whitespace-nowrap"
                >
                  Strip [Section] Tags
                </button>
              </div>
            </div>

            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Paste your lyrics here, one line per bar...\n\nExample:\nI still see your shadows in my room\nCan't take back the love that I gave you\nIt's to the point where I love and I hate you`}
              className="flex-1 min-h-[280px] w-full rounded-xl bg-black/35 border border-white/10 focus:border-[var(--accent)] px-4 py-3.5 text-sm text-white placeholder:text-white/30 outline-none resize-none leading-relaxed font-sans"
              spellCheck={false}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-4 text-xs text-[var(--text-muted)] font-mono tabular-nums">
                <span>{draftPreviewLines.length} lines detected</span>
                {draftPreviewLines.some((l) => l.startMs !== null) && (
                  <span className="text-emerald-300">
                    {draftPreviewLines.filter((l) => l.startMs !== null).length} existing timestamps preserved
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={draftPreviewLines.length === 0 || saving}
                  onClick={() => void handleSaveToTrack(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-white disabled:opacity-35 transition whitespace-nowrap"
                >
                  <FileText size={13.5} />
                  <span>Save Without Timestamps</span>
                </button>
                <button
                  type="button"
                  disabled={draftPreviewLines.length === 0}
                  onClick={handleGoToSync}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold text-[#090a0d] disabled:opacity-35 transition whitespace-nowrap"
                  style={{ background: 'var(--accent)' }}
                >
                  <Wand2 size={13.5} />
                  <span>Continue to Tap-to-Sync</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: LIVE TAP-TO-SYNC STUDIO */}
        {step === 'sync' && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Live Transport & Stamp Bar */}
            <div className="shrink-0 px-6 py-4 bg-white/[0.03] border-b border-white/[0.08] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void ensureTrackPlayback(false).then(() => seek(Math.max(0, audioEngine.getPreciseCurrentTime() - 3)))}
                    className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white/80 transition"
                    title="Rewind 3 seconds (Left Arrow)"
                  >
                    <RotateCcw size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isThisTrackLoaded) {
                        void playTrack(track);
                      } else {
                        void togglePlayPause();
                      }
                    }}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-[#090a0d] transition shrink-0"
                    style={{ background: 'var(--accent)' }}
                    title={isThisTrackLoaded && isPlaying ? 'Pause' : 'Play track'}
                  >
                    {isThisTrackLoaded && isPlaying ? (
                      <Pause size={17} fill="currentColor" />
                    ) : (
                      <Play size={17} fill="currentColor" className="ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void ensureTrackPlayback(false).then(() => seek(Math.min(trackDurationSec || 9999, audioEngine.getPreciseCurrentTime() + 3)))}
                    className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white/80 transition"
                    title="Forward 3 seconds (Right Arrow)"
                  >
                    <RotateCw size={15} />
                  </button>

                  <div className="ml-2 font-mono text-sm font-semibold text-white tabular-nums">
                    [{formatLrcTimestamp(liveTimeMs)}]
                  </div>
                  <span className="text-xs font-mono text-white/40 tabular-nums">
                    / {formatDuration(trackDurationSec)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleUndoStamp}
                    disabled={historyStack.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-white/80 disabled:opacity-35 transition whitespace-nowrap"
                    title="Undo last timestamp (Backspace)"
                  >
                    <Undo2 size={13.5} />
                    <span>Undo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isThisTrackLoaded) {
                        void ensureTrackPlayback(true);
                      }
                      handleStampLine();
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-[#090a0d] transition whitespace-nowrap shadow-lg"
                    style={{ background: 'var(--accent)' }}
                  >
                    <Clock size={14} />
                    <span>Stamp Line #{activeIndex + 1} (Space)</span>
                  </button>
                </div>
              </div>

              {/* Scrubber */}
              <input
                type="range"
                min={0}
                max={Math.max(1, trackDurationSec)}
                step={0.05}
                value={Math.min(trackDurationSec || 1, liveTimeSec)}
                onChange={(e) => {
                  const nextSec = Number(e.target.value);
                  setLiveTimeMs(Math.round(nextSec * 1000));
                  if (isThisTrackLoaded) {
                    seek(nextSec);
                  } else {
                    void playTrack(track).then(() => seek(nextSec));
                  }
                }}
                className="w-full accent-[var(--accent)] h-1.5 rounded-full cursor-pointer"
              />
            </div>

            {/* Timed Lines List */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-1.5">
              {lines.map((line, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <div
                    key={line.id}
                    ref={isActive ? activeRowRef : null}
                    onClick={() => setActiveIndex(idx)}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border transition cursor-pointer ${
                      isActive
                        ? 'bg-white/[0.09] border-[var(--accent)]/60'
                        : 'bg-white/[0.02] hover:bg-white/[0.05] border-white/[0.06]'
                    }`}
                  >
                    <span className="w-6 text-right font-mono text-[11px] text-white/35 tabular-nums shrink-0">
                      {idx + 1}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (line.startMs !== null) {
                          if (!isThisTrackLoaded) {
                            void playTrack(track).then(() => seek(line.startMs! / 1000));
                          } else {
                            seek(line.startMs / 1000);
                          }
                        } else {
                          handleStampLine(idx);
                        }
                      }}
                      className={`px-2 py-1 rounded-lg font-mono text-[11px] tabular-nums shrink-0 transition ${
                        line.startMs !== null
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 hover:bg-emerald-500/25'
                          : 'bg-white/[0.05] text-white/40 border border-white/10 hover:text-white'
                      }`}
                      title={line.startMs !== null ? 'Click to seek to this line' : 'Click to stamp current time'}
                    >
                      {line.startMs !== null ? `[${formatLrcTimestamp(line.startMs)}]` : '--:--.--'}
                    </button>

                    <input
                      type="text"
                      value={line.text}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveIndex(idx);
                      }}
                      onChange={(e) => handleUpdateLineText(idx, e.target.value)}
                      className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-white outline-none"
                    />

                    <div className="flex items-center gap-1 shrink-0">
                      {line.startMs !== null && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleNudgeLine(idx, -100);
                            }}
                            className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.12] font-mono text-[10px] text-white/70 tabular-nums"
                            title="-0.1s"
                          >
                            -0.1s
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleNudgeLine(idx, 100);
                            }}
                            className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.12] font-mono text-[10px] text-white/70 tabular-nums"
                            title="+0.1s"
                          >
                            +0.1s
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleClearLineTime(idx);
                            }}
                            className="p-1 rounded hover:bg-white/[0.1] text-white/45 hover:text-amber-300"
                            title="Clear timestamp"
                          >
                            <RotateCcw size={11.5} />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteLine(idx);
                        }}
                        className="p-1 rounded hover:bg-white/[0.1] text-white/35 hover:text-rose-300"
                        title="Remove line"
                      >
                        <Trash2 size={11.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Actions */}
            <div className="shrink-0 px-6 py-3.5 border-t border-white/[0.08] bg-black/25 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <span className="text-xs font-mono text-white/70 tabular-nums">
                  {timedCount} / {lines.length} lines timed
                </span>
                {vaultApi.isElectron && (
                  <label className="inline-flex items-center gap-2 text-xs text-white/65 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={saveSidecar}
                      onChange={(e) => setSaveSidecar(e.target.checked)}
                      className="rounded accent-[var(--accent)]"
                    />
                    <span>Also save .lrc next to audio file</span>
                  </label>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportLrc()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-white transition whitespace-nowrap"
                >
                  <Download size={13.5} />
                  <span>Export .LRC</span>
                </button>
                <button
                  type="button"
                  disabled={saving || lines.length === 0}
                  onClick={() => void handleSaveToTrack(timedCount === 0)}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold text-[#090a0d] disabled:opacity-40 transition whitespace-nowrap"
                  style={{ background: 'var(--accent)' }}
                >
                  {timedCount > 0 ? <Check size={14} /> : <Sparkles size={14} />}
                  <span>
                    {saving
                      ? 'Saving...'
                      : timedCount > 0
                        ? 'Save & Enable Karaoke'
                        : 'Save Lyrics'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
