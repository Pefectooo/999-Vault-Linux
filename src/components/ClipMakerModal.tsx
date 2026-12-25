import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Scissors,
  Play,
  Pause,
  Download,
  BookmarkPlus,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStemsStore } from '../stores/useStemsStore';
import { vaultApi } from '../utils/vaultBridge';
import { makeId } from '../utils/format';
import { clampClipRange, formatPreciseTime, parsePreciseTime } from '../audio/mashupMath';
import { extractWaveformPeaksFromBuffer, renderClipToWav } from '../audio/clipRenderer';
import type { AudioExportFormat, CachedStemsResult } from '../types';

type ClipSourceKind = 'full' | 'vocals' | 'instrumental';

export const ClipMakerModal: React.FC = () => {
  const clipMaker = useUIStore((s) => s.clipMakerModal);
  const closeClipMaker = useUIStore((s) => s.closeClipMaker);
  const pushToast = useUIStore((s) => s.pushToast);

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === clipMaker.trackId) ?? null);
  const addCustomSnippet = useLibraryStore((s) => s.addCustomSnippet);

  const loopA = usePlayerStore((s) => s.loopA);
  const loopB = usePlayerStore((s) => s.loopB);
  const mainPlaying = usePlayerStore((s) => s.isPlaying);
  const toggleMainPlay = usePlayerStore((s) => s.togglePlayPause);
  const vocalCleaner = useStemsStore((s) => s.vocalCleaner);
  const selectedModel = useStemsStore((s) => s.status?.selectedModel);

  const [sourceKind, setSourceKind] = useState<ClipSourceKind>('full');
  const [cachedStems, setCachedStems] = useState<CachedStemsResult | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [decoding, setDecoding] = useState(false);

  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(30);
  const [startInput, setStartInput] = useState('0:00.0');
  const [endInput, setEndInput] = useState('0:30.0');
  const [fadeInSec, setFadeInSec] = useState(0.2);
  const [fadeOutSec, setFadeOutSec] = useState(0.4);
  const [applyCleaner, setApplyCleaner] = useState(true);
  const [exportFormat, setExportFormat] = useState<AudioExportFormat>('flac');
  const [clipTitle, setClipTitle] = useState('');

  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewPos, setPreviewPos] = useState(0);
  const [exportState, setExportState] = useState<{ busy: boolean; pct: number; stage: string }>({
    busy: false,
    pct: 0,
    stage: '',
  });

  const waveRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<'start' | 'end' | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const totalDur = Math.max(1, track?.duration || 1);

  // Initialize range & check cached stems on open
  useEffect(() => {
    if (!clipMaker.open || !track) return;
    setSourceKind('full');
    setClipTitle(`${track.title} (Clip)`);
    const initStart = clipMaker.initialStartSec ?? 0;
    const initEnd = clipMaker.initialEndSec ?? Math.min(totalDur, initStart + 30);
    const clamped = clampClipRange(initStart, initEnd, totalDur);
    setStartSec(clamped.startSec);
    setEndSec(clamped.endSec);
    setStartInput(formatPreciseTime(clamped.startSec));
    setEndInput(formatPreciseTime(clamped.endSec));
    setPreviewPos(clamped.startSec);

    void vaultApi.stems
      .checkCached(track.filePath, track.fileSize, track.mtimeMs, selectedModel)
      .then((res) => setCachedStems(res))
      .catch(() => setCachedStems(null));
  }, [clipMaker.open, clipMaker.trackId, clipMaker.initialStartSec, clipMaker.initialEndSec, track, totalDur, selectedModel]);

  const activeAudioUrl = useMemo(() => {
    if (!track) return '';
    if (sourceKind === 'vocals' && cachedStems?.cached) {
      const p = cachedStems.dryVocalsPath ?? cachedStems.vocalsPath;
      if (p) return vaultApi.toAudioUrl(p);
    }
    if (sourceKind === 'instrumental' && cachedStems?.cached && cachedStems.instrumentalPath) {
      return vaultApi.toAudioUrl(cachedStems.instrumentalPath);
    }
    return vaultApi.toAudioUrl(track.filePath);
  }, [track, sourceKind, cachedStems]);

  // Decode audio peaks for crisp zoomed waveform
  useEffect(() => {
    if (!clipMaker.open || !activeAudioUrl) return;
    let cancelled = false;
    setDecoding(true);
    void (async () => {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      try {
        const res = await fetch(activeAudioUrl);
        if (!res.ok || cancelled) return;
        const buf = await ctx.decodeAudioData((await res.arrayBuffer()).slice(0));
        if (!cancelled) {
          setPeaks(extractWaveformPeaksFromBuffer(buf, 128));
        }
      } catch {
        if (!cancelled) {
          setPeaks(Array.from({ length: 128 }, (_, i) => 0.25 + Math.abs(Math.sin(i * 0.27)) * 0.65));
        }
      } finally {
        await ctx.close().catch(() => {});
        if (!cancelled) setDecoding(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clipMaker.open, activeAudioUrl]);

  // Stop preview when modal closes or source switches
  const stopPreview = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setPreviewPlaying(false);
  };

  useEffect(() => {
    if (!clipMaker.open) stopPreview();
    return () => stopPreview();
  }, [clipMaker.open, activeAudioUrl]);

  // Loop guard for preview playback
  useEffect(() => {
    if (!previewPlaying) return;
    const id = window.setInterval(() => {
      const a = audioRef.current;
      if (!a) return;
      if (a.currentTime >= endSec || a.currentTime < startSec - 0.15) {
        a.currentTime = startSec;
      }
      setPreviewPos(a.currentTime);
    }, 50);
    return () => window.clearInterval(id);
  }, [previewPlaying, startSec, endSec]);

  // Pointer drag for Start / End handles
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current || !waveRef.current) return;
      const rect = waveRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const t = ratio * totalDur;
      if (dragRef.current === 'start') {
        const next = clampClipRange(t, endSec, totalDur);
        setStartSec(next.startSec);
        setStartInput(formatPreciseTime(next.startSec));
      } else {
        const next = clampClipRange(startSec, t, totalDur);
        setEndSec(next.endSec);
        setEndInput(formatPreciseTime(next.endSec));
      }
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [startSec, endSec, totalDur]);

  if (!clipMaker.open || !track) return null;

  const startPct = (startSec / totalDur) * 100;
  const endPct = (endSec / totalDur) * 100;
  const previewPct = (previewPos / totalDur) * 100;
  const clipLength = Math.max(0.5, endSec - startSec);

  const applyPresetLength = (lenSec: number) => {
    const clamped = clampClipRange(startSec, Math.min(totalDur, startSec + lenSec), totalDur);
    setStartSec(clamped.startSec);
    setEndSec(clamped.endSec);
    setStartInput(formatPreciseTime(clamped.startSec));
    setEndInput(formatPreciseTime(clamped.endSec));
  };

  const togglePreview = async () => {
    if (previewPlaying) {
      stopPreview();
      return;
    }
    if (mainPlaying) {
      await toggleMainPlay();
    }
    const audio = new Audio(activeAudioUrl);
    audio.currentTime = startSec;
    audioRef.current = audio;
    try {
      await audio.play();
      setPreviewPlaying(true);
    } catch {
      pushToast('Błąd podglądu', 'Nie można odtworzyć podglądu wybranego fragmentu.', 'error');
    }
  };

  const handleExport = async () => {
    stopPreview();
    setExportState({ busy: true, pct: 5, stage: 'Start...' });
    try {
      const wav = await renderClipToWav({
        audioUrl: activeAudioUrl,
        startSec,
        endSec,
        fadeInSec,
        fadeOutSec,
        vocalCleaner: sourceKind === 'vocals' && applyCleaner ? { ...vocalCleaner, enabled: true } : null,
        onProgress: (pct, stage) => setExportState({ busy: true, pct, stage }),
      });
      const safeName = clipTitle.trim() || `${track.title} (${formatPreciseTime(startSec)}-${formatPreciseTime(endSec)})`;
      const saved = await vaultApi.dialogs.saveAudioFile(safeName, wav, exportFormat);
      if (saved) {
        pushToast('Wyeksportowano fragment audio', saved, 'success');
      }
    } catch (err) {
      pushToast('Błąd eksportu fragmentu', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setExportState({ busy: false, pct: 0, stage: '' });
    }
  };

  const handleSaveAsSnippet = async () => {
    stopPreview();
    setExportState({ busy: true, pct: 5, stage: 'Renderowanie snippetu...' });
    try {
      const wav = await renderClipToWav({
        audioUrl: activeAudioUrl,
        startSec,
        endSec,
        fadeInSec,
        fadeOutSec,
        vocalCleaner: sourceKind === 'vocals' && applyCleaner ? { ...vocalCleaner, enabled: true } : null,
        onProgress: (pct, stage) => setExportState({ busy: true, pct, stage }),
      });
      const safeName = clipTitle.trim() || `${track.title} Snippet`;
      const savedPath = await vaultApi.dialogs.saveAudioFile(safeName, wav, 'flac');
      if (savedPath) {
        const mediaUrl = vaultApi.isElectron ? await vaultApi.library.allowExtraAudio(savedPath) : savedPath;
        addCustomSnippet(track.id, {
          id: makeId('snip'),
          title: safeName,
          url: mediaUrl,
          localPath: savedPath,
          tags: ['clip', 'snippet'],
          tagLabels: ['Clip Maker'],
          category: 'Local Clip',
          kind: 'audio',
          uploaded: true,
          dateText: new Date().toISOString().slice(0, 10),
        });
        pushToast('Zapisano jako Snippet', `${safeName} dodano do Snippets Vault`, 'success');
      }
    } catch (err) {
      pushToast('Błąd zapisu snippetu', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setExportState({ busy: false, pct: 0, stage: '' });
    }
  };

  const hasVocalStem = Boolean(cachedStems?.cached && (cachedStems.dryVocalsPath || cachedStems.vocalsPath));
  const hasInstStem = Boolean(cachedStems?.cached && cachedStems.instrumentalPath);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/72 backdrop-blur-md p-4"
      onClick={() => closeClipMaker()}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-white/[0.12] bg-[#0b0e16]/96 p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-[var(--accent)] shrink-0">
              <Scissors size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">Clip Maker · Wytnij fragment audio</h2>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {track.title} · {track.artist} · {formatPreciseTime(totalDur)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => closeClipMaker()}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition"
            aria-label="Zamknij Clip Maker"
          >
            <X size={18} />
          </button>
        </div>

        {/* Source selector + Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setSourceKind('full')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                sourceKind === 'full' ? 'bg-white text-black' : 'text-white/65 hover:text-white'
              }`}
            >
              Pełny Miks
            </button>
            <button
              type="button"
              disabled={!hasVocalStem}
              onClick={() => setSourceKind('vocals')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition disabled:opacity-35 ${
                sourceKind === 'vocals' ? 'bg-fuchsia-400 text-black' : 'text-white/65 hover:text-white'
              }`}
              title={hasVocalStem ? 'Użyj wyizolowanego wokalu AI z cache' : 'Najpierw wyizoluj wokal w AI Stems'}
            >
              Czysty Wokal
            </button>
            <button
              type="button"
              disabled={!hasInstStem}
              onClick={() => setSourceKind('instrumental')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition disabled:opacity-35 ${
                sourceKind === 'instrumental' ? 'bg-sky-400 text-black' : 'text-white/65 hover:text-white'
              }`}
              title={hasInstStem ? 'Użyj wyizolowanego instrumentalu AI z cache' : 'Najpierw wyizoluj bit w AI Stems'}
            >
              Instrumental
            </button>
          </div>

          <div className="flex items-center gap-1">
            {[15, 30, 60].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => applyPresetLength(sec)}
                className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-mono text-white/80 transition"
              >
                {sec}s
              </button>
            ))}
            {loopA !== null && loopB !== null && (
              <button
                type="button"
                onClick={() => {
                  const clamped = clampClipRange(loopA, loopB, totalDur);
                  setStartSec(clamped.startSec);
                  setEndSec(clamped.endSec);
                  setStartInput(formatPreciseTime(clamped.startSec));
                  setEndInput(formatPreciseTime(clamped.endSec));
                }}
                className="px-2.5 py-1 rounded-lg bg-[var(--accent)]/20 border border-[var(--accent)]/45 text-xs font-semibold text-[var(--accent)] transition"
              >
                Z pętli A–B
              </button>
            )}
          </div>
        </div>

        {/* Interactive Waveform with Draggable Start & End Handles */}
        <div className="space-y-2">
          <div
            ref={waveRef}
            className="relative h-28 w-full rounded-xl border border-white/[0.09] bg-black/45 overflow-hidden select-none px-1 flex items-center gap-[2px]"
          >
            {decoding ? (
              <div className="w-full flex items-center justify-center gap-2 text-xs text-white/60">
                <Loader2 size={15} className="animate-spin" /> Analiza fali dźwiękowej...
              </div>
            ) : (
              peaks.map((p, idx) => {
                const ratio = (idx / Math.max(1, peaks.length - 1)) * 100;
                const inside = ratio >= startPct && ratio <= endPct;
                return (
                  <span
                    key={idx}
                    className="flex-1 rounded-full transition-colors"
                    style={{
                      height: `${Math.max(14, Math.round(p * 88))}%`,
                      backgroundColor: inside ? 'var(--accent)' : 'rgba(255,255,255,0.16)',
                    }}
                  />
                );
              })
            )}

            {/* Selected range highlight */}
            <div
              className="pointer-events-none absolute inset-y-0 border-x-2 border-[var(--accent)]"
              style={{
                left: `${startPct}%`,
                width: `${Math.max(0.5, endPct - startPct)}%`,
                background: 'color-mix(in srgb, var(--accent) 16%, transparent)',
              }}
            />

            {/* Preview playhead */}
            {previewPlaying && (
              <div
                className="pointer-events-none absolute inset-y-0 w-[2px] bg-white shadow-[0_0_8px_#fff] z-20"
                style={{ left: `${previewPct}%` }}
              />
            )}

            {/* Draggable Start Handle */}
            <div
              onPointerDown={() => {
                dragRef.current = 'start';
              }}
              className="absolute inset-y-0 w-4 -translate-x-1/2 z-30 cursor-ew-resize flex items-start justify-center"
              style={{ left: `${startPct}%` }}
            >
              <span className="mt-1 px-1.5 py-0.5 rounded bg-[var(--accent)] text-black font-mono text-[9px] font-bold shadow">
                START
              </span>
            </div>

            {/* Draggable End Handle */}
            <div
              onPointerDown={() => {
                dragRef.current = 'end';
              }}
              className="absolute inset-y-0 w-4 -translate-x-1/2 z-30 cursor-ew-resize flex items-end justify-center"
              style={{ left: `${endPct}%` }}
            >
              <span className="mb-1 px-1.5 py-0.5 rounded bg-[var(--accent)] text-black font-mono text-[9px] font-bold shadow">
                END
              </span>
            </div>
          </div>

          {/* Exact Start / End Inputs & Duration */}
          <div className="grid grid-cols-3 gap-3 items-center">
            <div>
              <label className="block text-[10.5px] uppercase tracking-wider text-white/50 mb-1">Początek</label>
              <input
                type="text"
                value={startInput}
                onChange={(e) => setStartInput(e.target.value)}
                onBlur={() => {
                  const parsed = parsePreciseTime(startInput);
                  const next = clampClipRange(parsed ?? startSec, endSec, totalDur);
                  setStartSec(next.startSec);
                  setStartInput(formatPreciseTime(next.startSec));
                }}
                className="w-full px-3 py-1.5 rounded-lg bg-black/40 border border-white/[0.1] font-mono text-xs text-white tabular-nums outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="text-center">
              <div className="text-[10.5px] uppercase tracking-wider text-white/50 mb-1">Długość klipu</div>
              <div className="text-sm font-mono font-bold text-white tabular-nums">
                {formatPreciseTime(clipLength)}
              </div>
            </div>

            <div>
              <label className="block text-[10.5px] uppercase tracking-wider text-white/50 mb-1">Koniec</label>
              <input
                type="text"
                value={endInput}
                onChange={(e) => setEndInput(e.target.value)}
                onBlur={() => {
                  const parsed = parsePreciseTime(endInput);
                  const next = clampClipRange(startSec, parsed ?? endSec, totalDur);
                  setEndSec(next.endSec);
                  setEndInput(formatPreciseTime(next.endSec));
                }}
                className="w-full px-3 py-1.5 rounded-lg bg-black/40 border border-white/[0.1] font-mono text-xs text-white tabular-nums outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>
        </div>

        {/* Fade-In / Fade-Out & Title */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.08]">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Fade-In (płynne wejście)</span>
              <span className="font-mono tabular-nums text-white">{fadeInSec.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={3}
              step={0.1}
              value={fadeInSec}
              onChange={(e) => setFadeInSec(parseFloat(e.target.value))}
              className="vault-slider w-full"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Fade-Out (płynne wyciszenie)</span>
              <span className="font-mono tabular-nums text-white">{fadeOutSec.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={3}
              step={0.1}
              value={fadeOutSec}
              onChange={(e) => setFadeOutSec(parseFloat(e.target.value))}
              className="vault-slider w-full"
            />
          </div>
        </div>

        {sourceKind === 'vocals' && (
          <label className="flex items-center gap-2 text-xs text-fuchsia-200 cursor-pointer">
            <input
              type="checkbox"
              checked={applyCleaner}
              onChange={(e) => setApplyCleaner(e.target.checked)}
              className="accent-fuchsia-400"
            />
            <Sparkles size={13} />
            Zastosuj oczyszczanie wokalu DSP (HPF + De-Esser + Limiter)
          </label>
        )}

        {/* Filename + Action Bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/[0.08]">
          <input
            type="text"
            value={clipTitle}
            onChange={(e) => setClipTitle(e.target.value)}
            placeholder="Nazwa pliku wyjściowego..."
            className="flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-black/40 border border-white/[0.1] text-xs text-white outline-none focus:border-[var(--accent)]"
          />

          <select
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value as AudioExportFormat)}
            className="px-3 py-2 rounded-xl bg-[#0d1018] border border-white/[0.12] text-xs font-semibold text-white outline-none"
          >
            <option value="flac">FLAC (Lossless)</option>
            <option value="mp3">MP3 (320 kbps)</option>
            <option value="wav">WAV (16-bit)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void togglePreview()}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white transition whitespace-nowrap"
          >
            {previewPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
            {previewPlaying ? 'Zatrzymaj podgląd' : 'Odsłuchaj w pętli'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportState.busy}
              onClick={() => void handleSaveAsSnippet()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-xs font-semibold text-white transition whitespace-nowrap disabled:opacity-45"
            >
              <BookmarkPlus size={14} />
              Zapisz jako Snippet
            </button>

            <button
              type="button"
              disabled={exportState.busy}
              onClick={() => void handleExport()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap disabled:opacity-45"
              style={{ background: 'var(--accent)', color: '#0a0b0f' }}
            >
              {exportState.busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              {exportState.busy
                ? `${exportState.pct}% · ${exportState.stage}`
                : `Eksportuj ${exportFormat.toUpperCase()}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
