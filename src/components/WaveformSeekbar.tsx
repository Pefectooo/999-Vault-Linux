import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Flag, Scissors, Trash2 } from 'lucide-react';
import { vaultApi } from '../utils/vaultBridge';
import { usePlayerStore } from '../stores/usePlayerStore';
import { CUE_SLOT_COLORS, useLibraryStore } from '../stores/useLibraryStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { formatDuration } from '../utils/format';
import { VaultTooltip } from './VaultTooltip';

const BAR_COUNT = 96;
const QUICK_CHAPTER_CHIPS = ['Beat Switch', 'Best Verse', 'Hook 2', 'Freestyle'] as const;
const CUE_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

function generatePlaceholderBars(seed: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    const r = ((h >>> 0) % 1000) / 1000;
    const envelope = Math.sin((i / BAR_COUNT) * Math.PI) * 0.42 + 0.58;
    bars.push(Math.max(0.18, Math.min(0.95, (0.28 + r * 0.62) * envelope)));
  }
  return bars;
}

interface WaveformSeekbarProps {
  variant?: 'default' | 'slim';
}

export const WaveformSeekbar: React.FC<WaveformSeekbarProps> = ({ variant = 'default' }) => {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const waveformPeaks = usePlayerStore((s) => s.waveformPeaks);
  const setWaveformPeaks = usePlayerStore((s) => s.setWaveformPeaks);
  const getCachedWaveform = usePlayerStore((s) => s.getCachedWaveform);
  const loopA = usePlayerStore((s) => s.loopA);
  const loopB = usePlayerStore((s) => s.loopB);
  const setLoopPoints = usePlayerStore((s) => s.setLoopPoints);
  const cycleAbLoop = usePlayerStore((s) => s.cycleAbLoop);
  const clearAbLoop = usePlayerStore((s) => s.clearAbLoop);
  const seek = usePlayerStore((s) => s.seek);

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const addChapter = useLibraryStore((s) => s.addChapter);
  const setCuePoint = useLibraryStore((s) => s.setCuePoint);
  const deleteCuePoint = useLibraryStore((s) => s.deleteCuePoint);
  const clearCuePoints = useLibraryStore((s) => s.clearCuePoints);

  const scrubberStyle = useThemeStore((s) => s.layout.scrubberStyle);
  const pushHudToast = useUIStore((s) => s.pushHudToast);
  const openClipMaker = useUIStore((s) => s.openClipMaker);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const draggingHandleRef = useRef<'A' | 'B' | null>(null);

  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [hoveredChapterId, setHoveredChapterId] = useState<string | null>(null);
  const [hoveredCueSlot, setHoveredCueSlot] = useState<number | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<'A' | 'B' | null>(null);
  const [markerPopoverTab, setMarkerPopoverTab] = useState<'cues' | 'chapters' | null>(null);
  const [chapterLabel, setChapterLabel] = useState('');

  useEffect(() => {
    if (!markerPopoverTab) return;
    const onDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setMarkerPopoverTab(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [markerPopoverTab]);

  // Pointer drag handler for draggable A / B loop handles
  useEffect(() => {
    if (!draggingHandle) return;
    const onMove = (e: PointerEvent) => {
      const el = containerRef.current;
      if (!el || duration <= 0) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const t = Math.round(ratio * duration * 10) / 10;
      const state = usePlayerStore.getState();
      if (draggingHandleRef.current === 'A') {
        const curB = state.loopB;
        const maxA = curB !== null ? Math.max(0, curB - 0.5) : duration;
        setLoopPoints(Math.min(t, maxA), curB);
      } else if (draggingHandleRef.current === 'B') {
        const curA = state.loopA ?? 0;
        const minB = Math.min(duration, curA + 0.5);
        setLoopPoints(curA, Math.max(t, minB));
      }
    };
    const onUp = () => {
      draggingHandleRef.current = null;
      setDraggingHandle(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingHandle, duration, setLoopPoints]);

  useEffect(() => {
    if (scrubberStyle !== 'waveform') return;
    try {
      workerRef.current = new Worker(new URL('../workers/waveformWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      workerRef.current = null;
    }
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [scrubberStyle]);

  useEffect(() => {
    if (!track || scrubberStyle !== 'waveform') return;
    if (getCachedWaveform(track.id)) return;

    let cancelled = false;
    void (async () => {
      const sample = await vaultApi.waveform.sample(track.id, track.filePath, track.mtimeMs);
      if (cancelled) return;

      if (sample.kind === 'pcm-peaks' && sample.peaks && sample.peaks.length > 0) {
        setWaveformPeaks(track.id, sample.peaks);
        return;
      }

      if (sample.kind === 'audio-bytes' && sample.bytes && workerRef.current) {
        const rawCopy = sample.bytes.buffer.slice(
          sample.bytes.byteOffset,
          sample.bytes.byteOffset + sample.bytes.byteLength
        ) as ArrayBuffer;

        const worker = workerRef.current;
        const onMsg = (ev: MessageEvent<{ id: string; peaks: Float32Array }>) => {
          if (ev.data.id !== track.id) return;
          worker.removeEventListener('message', onMsg);
          if (cancelled) return;
          const arr = Array.from(ev.data.peaks);
          setWaveformPeaks(track.id, arr);
          void vaultApi.waveform.savePeaks(track.id, track.mtimeMs, arr);
        };
        worker.addEventListener('message', onMsg);
        worker.postMessage({ id: track.id, barCount: BAR_COUNT, rawBytes: rawCopy }, [rawCopy]);
        return;
      }

      setWaveformPeaks(track.id, generatePlaceholderBars(track.id));
    })();

    return () => {
      cancelled = true;
    };
  }, [track, scrubberStyle, getCachedWaveform, setWaveformPeaks]);

  const bars =
    waveformPeaks && waveformPeaks.length > 0
      ? waveformPeaks
      : track
        ? generatePlaceholderBars(track.id)
        : new Array<number>(BAR_COUNT).fill(0.18);

  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
  const loopAPct = duration > 0 && loopA !== null ? Math.max(0, Math.min(100, (loopA / duration) * 100)) : null;
  const loopBPct = duration > 0 && loopB !== null ? Math.max(0, Math.min(100, (loopB / duration) * 100)) : null;
  const chapters = track?.chapters ?? [];
  const cuePoints = track?.cuePoints ?? [];
  const slim = variant === 'slim';

  const handleSeek = (clientX: number) => {
    if (draggingHandleRef.current) return;
    const el = containerRef.current;
    if (!el || duration <= 0) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seek(ratio * duration);
  };

  const dropChapter = (label: string) => {
    const clean = label.trim();
    if (!track || !clean) return;
    addChapter(track.id, currentTime, clean);
    pushHudToast('Rozdział zapisany', `${clean} · ${formatDuration(currentTime)}`, 'success');
    setChapterLabel('');
    setMarkerPopoverTab(null);
  };

  const hoveredCue = hoveredCueSlot !== null ? cuePoints.find((c) => c.slot === hoveredCueSlot) : null;

  return (
    <div className="flex items-center justify-center gap-1.5 w-full min-w-0">
      {/* Left tool slot: A–B Loop + 1-click Cut A–B when active */}
      <div className="hidden sm:flex items-center gap-1 shrink-0">
        <VaultTooltip
          label="Pętla A–B (klik: A → B → Wył., PPM: wyczyść, przeciągnij uchwyty A/B)"
          shortcut="B"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const res = cycleAbLoop();
              if (res.phase === 'A' && res.a !== null) {
                pushHudToast('Pętla A–B: Ustawiono A', `${res.a.toFixed(1)}s`, 'info');
              } else if (res.phase === 'B' && res.a !== null && res.b !== null) {
                pushHudToast('Pętla A–B WŁ.', `${res.a.toFixed(1)}s → ${res.b.toFixed(1)}s`, 'success');
              } else {
                pushHudToast('Pętla A–B WYŁ.', undefined, 'info');
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              clearAbLoop();
              pushHudToast('Pętla A–B WYŁ.', undefined, 'info');
            }}
            className={`inline-flex items-center justify-center w-8 h-5 rounded-md text-[9px] font-mono font-bold border transition shrink-0 ${
              loopA !== null
                ? 'border-[var(--accent)] bg-white/[0.12] text-white'
                : 'border-white/[0.08] bg-white/[0.03] text-[var(--text-muted)] hover:text-white hover:border-white/20'
            }`}
            style={loopA !== null ? { color: 'var(--accent)' } : undefined}
            aria-label="Pętla A–B"
          >
            {loopA !== null && loopB !== null ? 'A⇄B' : loopA !== null ? 'A…' : 'A-B'}
          </button>
        </VaultTooltip>

        {track && loopA !== null && loopB !== null && (
          <VaultTooltip label="Wytnij pętlę A–B w Clip Maker" shortcut="C">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openClipMaker(track.id, loopA, loopB);
              }}
              className="inline-flex items-center justify-center w-5 h-5 rounded-md border border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)] hover:bg-[var(--accent)] hover:text-black transition shrink-0"
              aria-label="Wytnij pętlę A–B"
            >
              <Scissors size={10} />
            </button>
          </VaultTooltip>
        )}
      </div>

      <span className="text-[10.5px] font-mono text-[var(--text-muted)] w-9 text-right tabular-nums shrink-0">
        {formatDuration(currentTime)}
      </span>

      {/* Interactive Waveform + Collision-Safe Vertical Lanes */}
      <div
        ref={containerRef}
        role="slider"
        aria-label="Oś czasu utworu"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        tabIndex={0}
        onClick={(e) => handleSeek(e.clientX)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setHoverRatio(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
        }}
        onMouseLeave={() => {
          setHoverRatio(null);
          setHoveredChapterId(null);
          setHoveredCueSlot(null);
        }}
        className={`relative flex-1 flex items-center cursor-pointer group select-none ${
          slim ? 'h-[18px]' : 'h-[24px]'
        }`}
      >
        {/* A–B Loop Highlight Band */}
        {loopAPct !== null && loopBPct !== null && loopBPct > loopAPct && (
          <div
            className="pointer-events-none absolute top-0 bottom-0 rounded-sm border-x border-[var(--accent)]"
            style={{
              left: `${loopAPct}%`,
              width: `${loopBPct - loopAPct}%`,
              background: 'color-mix(in srgb, var(--accent) 22%, transparent)',
            }}
          />
        )}

        {/* Draggable A Handle */}
        {loopAPct !== null && (
          <div
            role="slider"
            aria-label="Punkt A pętli"
            aria-valuenow={Math.round(loopA ?? 0)}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              draggingHandleRef.current = 'A';
              setDraggingHandle('A');
            }}
            className={`absolute top-0 bottom-0 w-3 -translate-x-1/2 z-20 cursor-ew-resize flex items-start justify-center group/handleA`}
            style={{ left: `${loopAPct}%` }}
            title={`Przeciągnij punkt A (${formatDuration(loopA)})`}
          >
            <span className="w-[2px] h-full bg-[var(--accent)] shadow-[0_0_6px_var(--accent)]" />
            <span
              className={`absolute -top-2.5 px-1 rounded text-[8px] font-bold font-mono bg-[var(--accent)] text-black leading-tight transition-transform ${
                draggingHandle === 'A' ? 'scale-115' : 'group-hover/handleA:scale-110'
              }`}
            >
              A
            </span>
          </div>
        )}

        {/* Draggable B Handle */}
        {loopBPct !== null && (
          <div
            role="slider"
            aria-label="Punkt B pętli"
            aria-valuenow={Math.round(loopB ?? 0)}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              draggingHandleRef.current = 'B';
              setDraggingHandle('B');
            }}
            className="absolute top-0 bottom-0 w-3 -translate-x-1/2 z-20 cursor-ew-resize flex items-start justify-center group/handleB"
            style={{ left: `${loopBPct}%` }}
            title={`Przeciągnij punkt B (${formatDuration(loopB)})`}
          >
            <span className="w-[2px] h-full bg-[var(--accent)] shadow-[0_0_6px_var(--accent)]" />
            <span
              className={`absolute -top-2.5 px-1 rounded text-[8px] font-bold font-mono bg-[var(--accent)] text-black leading-tight transition-transform ${
                draggingHandle === 'B' ? 'scale-115' : 'group-hover/handleB:scale-110'
              }`}
            >
              B
            </span>
          </div>
        )}

        {/* Scrubber Track / Waveform Bars */}
        {scrubberStyle === 'line' ? (
          <div className="w-full h-[3px] group-hover:h-[5px] rounded-full bg-white/[0.14] relative transition-all duration-150">
            <div
              className="h-full rounded-full"
              style={{ width: `${progress * 100}%`, background: 'var(--accent)' }}
            />
            <span
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow-md opacity-0 group-hover:opacity-100 transition-opacity duration-150"
              style={{ left: `${progress * 100}%` }}
            />
          </div>
        ) : scrubberStyle === 'pill' ? (
          <div className="w-full h-[5px] group-hover:h-[6px] rounded-full bg-white/[0.12] relative overflow-visible transition-all duration-150">
            <div
              className="h-full rounded-full"
              style={{
                width: `${progress * 100}%`,
                background: 'linear-gradient(90deg, color-mix(in srgb, var(--accent) 88%, #fff), var(--accent))',
              }}
            />
            <span
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow-lg opacity-0 group-hover:opacity-100 scale-75 group-hover:scale-100 transition-all duration-150"
              style={{ left: `${progress * 100}%` }}
            />
          </div>
        ) : scrubberStyle === 'neon' ? (
          <div className="w-full h-[4px] group-hover:h-[5px] rounded-full bg-white/[0.12] relative transition-all duration-150">
            <div
              className="h-full rounded-full"
              style={{
                width: `${progress * 100}%`,
                background: 'linear-gradient(90deg, var(--accent), var(--accent-secondary))',
                boxShadow: '0 0 14px var(--accent-glow), 0 0 5px var(--accent)',
              }}
            />
            <span
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white opacity-0 group-hover:opacity-100 transition-opacity duration-150"
              style={{ left: `${progress * 100}%`, boxShadow: '0 0 12px var(--accent), 0 0 4px #fff' }}
            />
          </div>
        ) : scrubberStyle === 'segmented' ? (
          <div className="flex items-center gap-[2px] w-full h-[10px]">
            {Array.from({ length: 40 }, (_, idx) => {
              const segRatio = idx / 39;
              const played = segRatio <= progress;
              const hovered = hoverRatio !== null && segRatio <= hoverRatio;
              return (
                <span
                  key={idx}
                  className="flex-1 h-[5px] group-hover:h-[7px] rounded-[2px] transition-all duration-100"
                  style={{
                    backgroundColor: played
                      ? 'var(--accent)'
                      : hovered
                        ? 'rgba(255,255,255,0.38)'
                        : 'rgba(255,255,255,0.13)',
                    boxShadow: played ? '0 0 6px var(--accent-glow)' : undefined,
                  }}
                />
              );
            })}
          </div>
        ) : scrubberStyle === 'ribbon' ? (
          <div className="w-full h-[6px] group-hover:h-[8px] rounded-full bg-white/[0.08] border border-white/[0.07] relative overflow-visible transition-all duration-150">
            <div
              className="h-full rounded-full transition-none"
              style={{
                width: `${progress * 100}%`,
                background: 'linear-gradient(90deg, color-mix(in srgb, var(--accent) 45%, transparent) 0%, var(--accent) 70%, #ffffff 100%)',
                boxShadow: '0 0 16px -1px var(--accent-glow)',
              }}
            />
            <span
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 group-hover:w-3.5 group-hover:h-3.5 rounded-full bg-white transition-all duration-150"
              style={{
                left: `${progress * 100}%`,
                boxShadow: '0 0 14px var(--accent), 0 0 6px #ffffff',
              }}
            />
          </div>
        ) : scrubberStyle === 'dots' ? (
          <div className="relative flex items-center justify-between w-full h-[14px]">
            {Array.from({ length: 36 }, (_, idx) => {
              const dotRatio = idx / 35;
              const played = dotRatio <= progress;
              const hovered = hoverRatio !== null && dotRatio <= hoverRatio;
              return (
                <span
                  key={idx}
                  className="rounded-full transition-all duration-100 shrink-0"
                  style={{
                    width: played ? '4px' : '3px',
                    height: played ? '4px' : '3px',
                    backgroundColor: played
                      ? 'var(--accent)'
                      : hovered
                        ? 'rgba(255,255,255,0.48)'
                        : 'rgba(255,255,255,0.18)',
                    boxShadow: played ? '0 0 6px var(--accent-glow)' : undefined,
                  }}
                />
              );
            })}
            <span
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow-md"
              style={{
                left: `${progress * 100}%`,
                boxShadow: '0 0 10px var(--accent), 0 0 4px #fff',
              }}
            />
          </div>
        ) : (
          <div className="flex items-center gap-[1.5px] w-full h-full py-[2px]">
            {bars.map((peak, idx) => {
              const barRatio = idx / bars.length;
              const played = barRatio <= progress;
              const hovered = hoverRatio !== null && barRatio <= hoverRatio;
              const heightPct = Math.max(20, Math.min(96, peak * 96));
              return (
                <span
                  key={idx}
                  className="flex-1 rounded-full transition-colors duration-100"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: played
                      ? 'var(--accent)'
                      : hovered
                        ? 'rgba(255,255,255,0.42)'
                        : 'rgba(255,255,255,0.16)',
                  }}
                />
              );
            })}
          </div>
        )}

        {/* Glowing Studio Chapter Tick Markers */}
        {duration > 0 &&
          chapters.map((ch) => {
            const pct = Math.max(0, Math.min(100, (ch.timeSec / duration) * 100));
            const isHovered = hoveredChapterId === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  seek(ch.timeSec);
                  pushHudToast('Rozdział', `${ch.label} · ${formatDuration(ch.timeSec)}`, 'info');
                }}
                onMouseEnter={() => setHoveredChapterId(ch.id)}
                onMouseLeave={() => setHoveredChapterId(null)}
                className="absolute top-0 bottom-0 w-2 -translate-x-1/2 z-10 flex items-center justify-center"
                style={{ left: `${pct}%` }}
                aria-label={`Skocz do rozdziału ${ch.label}`}
              >
                <span
                  className={`block w-[2px] rounded-full transition-all ${
                    isHovered ? 'h-full scale-x-150' : 'h-[75%]'
                  }`}
                  style={{
                    backgroundColor: '#fef08a',
                    boxShadow: isHovered ? '0 0 10px #fde047, 0 0 4px #fff' : '0 0 6px rgba(253,224,71,0.75)',
                  }}
                />
              </button>
            );
          })}

        {/* Bottom Cue Point Pins (8 Color-Coded DJ Hot Cues — zero overlap with top hover lane) */}
        {duration > 0 &&
          cuePoints.map((cue) => {
            const pct = Math.max(0, Math.min(100, (cue.timeSec / duration) * 100));
            const isHovered = hoveredCueSlot === cue.slot;
            return (
              <button
                key={cue.slot}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  seek(cue.timeSec);
                  pushHudToast(`Cue ${cue.slot}`, `${cue.label} · ${formatDuration(cue.timeSec)}`, 'info');
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (track && cue.slot >= 1 && cue.slot <= 8) {
                    deleteCuePoint(track.id, cue.slot as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8);
                    pushHudToast(`Usunięto Cue ${cue.slot}`, undefined, 'info');
                  }
                }}
                onMouseEnter={() => setHoveredCueSlot(cue.slot)}
                onMouseLeave={() => setHoveredCueSlot(null)}
                className="absolute -bottom-1.5 -translate-x-1/2 z-20 flex flex-col items-center group/cue"
                style={{ left: `${pct}%` }}
                aria-label={`Skocz do Cue ${cue.slot} (${formatDuration(cue.timeSec)})`}
              >
                <span
                  className={`w-2 h-2 rounded-full border border-black/80 transition-transform ${
                    isHovered ? 'scale-135' : 'group-hover/cue:scale-125'
                  }`}
                  style={{
                    backgroundColor: cue.color || CUE_SLOT_COLORS[cue.slot as keyof typeof CUE_SLOT_COLORS] || '#f97316',
                    boxShadow: `0 0 6px ${cue.color || CUE_SLOT_COLORS[cue.slot as keyof typeof CUE_SLOT_COLORS] || '#f97316'}`,
                  }}
                />
              </button>
            );
          })}

        {/* Unified Collision-Free Top Tooltip Lane (-top-9) */}
        {hoveredCue && duration > 0 ? (
          <div
            className="pointer-events-none absolute -top-9 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-md bg-[#0b0d14]/95 border border-white/15 text-[10px] font-medium text-white shadow-xl z-30 flex items-center gap-1.5"
            style={{ left: `${Math.max(8, Math.min(92, (hoveredCue.timeSec / duration) * 100))}%` }}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: hoveredCue.color || CUE_SLOT_COLORS[hoveredCue.slot as keyof typeof CUE_SLOT_COLORS] || '#f97316' }}
            />
            <span className="font-mono font-bold">#{hoveredCue.slot}</span>
            <span>{hoveredCue.label}</span>
            <span className="font-mono text-white/60">{formatDuration(hoveredCue.timeSec)}</span>
          </div>
        ) : hoveredChapterId && duration > 0 ? (
          (() => {
            const ch = chapters.find((c) => c.id === hoveredChapterId);
            if (!ch) return null;
            return (
              <div
                className="pointer-events-none absolute -top-9 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-md bg-black/92 border border-amber-300/35 text-[10px] text-amber-200 font-medium shadow-xl z-30"
                style={{ left: `${Math.max(8, Math.min(92, (ch.timeSec / duration) * 100))}%` }}
              >
                {ch.label} · {formatDuration(ch.timeSec)}
              </div>
            );
          })()
        ) : draggingHandle && duration > 0 ? (
          <div
            className="pointer-events-none absolute -top-9 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-md bg-[#0b0d14]/95 border border-[var(--accent)]/50 text-[10px] font-mono text-white shadow-xl z-30"
            style={{
              left: `${Math.max(
                8,
                Math.min(
                  92,
                  (((draggingHandle === 'A' ? loopA : loopB) ?? 0) / duration) * 100
                )
              )}%`,
            }}
          >
            {draggingHandle}: {formatDuration(draggingHandle === 'A' ? loopA : loopB)}
          </div>
        ) : hoverRatio !== null && duration > 0 ? (
          <div
            className="pointer-events-none absolute -top-9 px-1.5 py-0.5 rounded-md bg-black/88 border border-white/12 text-[10px] font-mono text-white -translate-x-1/2 backdrop-blur-md z-30 tabular-nums"
            style={{ left: `${Math.max(6, Math.min(94, hoverRatio * 100))}%` }}
          >
            {formatDuration(hoverRatio * duration)}
          </div>
        ) : null}
      </div>

      <span className="text-[10.5px] font-mono text-[var(--text-muted)] w-9 text-left tabular-nums shrink-0">
        {formatDuration(duration)}
      </span>

      {/* Right tool slot: Hot Cues (1–8) & Chapters Popover */}
      <div ref={popoverRef} className="relative hidden sm:flex items-center gap-1 shrink-0">
        <VaultTooltip label={`Punkty Cue (1–8: skok · Shift+1–8: ustaw)`}>
          <button
            type="button"
            disabled={!track}
            onClick={(e) => {
              e.stopPropagation();
              setMarkerPopoverTab((v) => (v === 'cues' ? null : 'cues'));
            }}
            className={`inline-flex items-center justify-center w-7 h-5 rounded-md border transition disabled:opacity-35 ${
              markerPopoverTab === 'cues' || cuePoints.length > 0
                ? 'border-[var(--accent)]/45 bg-[var(--accent)]/12 text-[var(--accent)]'
                : 'border-white/[0.08] bg-white/[0.03] text-[var(--text-muted)] hover:text-white hover:border-white/20'
            }`}
            aria-label="Punkty Cue"
          >
            <Flag size={10.5} />
          </button>
        </VaultTooltip>

        <VaultTooltip label="Dodaj zakładkę rozdziału w bieżącym miejscu">
          <button
            type="button"
            disabled={!track}
            onClick={(e) => {
              e.stopPropagation();
              setMarkerPopoverTab((v) => (v === 'chapters' ? null : 'chapters'));
            }}
            className={`inline-flex items-center justify-center w-7 h-5 rounded-md border transition disabled:opacity-35 ${
              markerPopoverTab === 'chapters' || chapters.length > 0
                ? 'border-amber-300/35 bg-amber-300/10 text-amber-200'
                : 'border-white/[0.08] bg-white/[0.03] text-[var(--text-muted)] hover:text-white hover:border-white/20'
            }`}
            aria-label="Zakładki rozdziałów"
          >
            <BookmarkPlus size={11} />
          </button>
        </VaultTooltip>

        {markerPopoverTab === 'cues' && track && (
          <div
            className="animate-pop-in absolute bottom-8 right-0 w-72 p-3 rounded-2xl border border-white/14 bg-[#0d1018]/96 backdrop-blur-2xl shadow-2xl z-50 space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-bold text-white/65">
                Hot Cues (1–8)
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-white/50 tabular-nums">
                  {formatDuration(currentTime)}
                </span>
                {cuePoints.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearCuePoints(track.id);
                      pushHudToast('Wyczyszczono punkty Cue', undefined, 'info');
                    }}
                    className="text-[10px] text-rose-400 hover:text-rose-300 transition"
                  >
                    Wyczyść
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {CUE_SLOTS.map((slot) => {
                const existing = cuePoints.find((c) => c.slot === slot);
                const color = existing?.color || CUE_SLOT_COLORS[slot];
                return (
                  <div key={slot} className="relative group/pad">
                    <button
                      type="button"
                      onClick={() => {
                        if (existing) {
                          seek(existing.timeSec);
                          pushHudToast(`Cue ${slot}`, formatDuration(existing.timeSec), 'info');
                        } else {
                          setCuePoint(track.id, slot, currentTime);
                          pushHudToast(`Zapisano Cue ${slot}`, formatDuration(currentTime), 'success');
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (existing) {
                          deleteCuePoint(track.id, slot);
                          pushHudToast(`Usunięto Cue ${slot}`, undefined, 'info');
                        } else {
                          setCuePoint(track.id, slot, currentTime);
                        }
                      }}
                      className="w-full flex flex-col items-center justify-center py-2 px-1 rounded-xl border text-center transition"
                      style={
                        existing
                          ? {
                              background: `${color}22`,
                              borderColor: `${color}80`,
                              color: '#ffffff',
                            }
                          : {
                              background: 'rgba(255,255,255,0.03)',
                              borderColor: 'rgba(255,255,255,0.09)',
                              color: 'rgba(255,255,255,0.55)',
                            }
                      }
                    >
                      <span className="text-[11px] font-bold font-mono" style={existing ? { color } : undefined}>
                        {slot}
                      </span>
                      <span className="text-[9.5px] font-mono tabular-nums text-white/75 mt-0.5">
                        {existing ? formatDuration(existing.timeSec) : '+ Ustaw'}
                      </span>
                    </button>
                    {existing && (
                      <button
                        type="button"
                        onClick={() => deleteCuePoint(track.id, slot)}
                        className="opacity-0 group-hover/pad:opacity-100 absolute -top-1 -right-1 w-4 h-4 rounded-full bg-black/90 border border-white/20 flex items-center justify-center text-rose-400 hover:text-rose-300 transition"
                        aria-label={`Usuń Cue ${slot}`}
                      >
                        <Trash2 size={9} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="text-[10px] text-white/45 leading-snug">
              Kliknij pusty pad aby zapisać bieżący czas · <kbd className="font-mono text-white/70">1–8</kbd> skok ·{' '}
              <kbd className="font-mono text-white/70">Shift+1–8</kbd> nadpisz
            </div>
          </div>
        )}

        {markerPopoverTab === 'chapters' && track && (
          <div
            className="animate-pop-in absolute bottom-8 right-0 w-64 p-3 rounded-2xl border border-white/14 bg-[#0d1018]/96 backdrop-blur-2xl shadow-2xl z-50 space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-bold text-white/60">
              <span>Zakładka rozdziału</span>
              <span className="font-mono text-amber-200 tabular-nums">{formatDuration(currentTime)}</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_CHAPTER_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => dropChapter(chip)}
                  className="px-2 py-1 rounded-lg bg-white/[0.07] hover:bg-amber-300/20 border border-white/[0.08] hover:border-amber-300/40 text-[10.5px] font-medium text-white transition"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                dropChapter(chapterLabel);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={chapterLabel}
                onChange={(e) => setChapterLabel(e.target.value)}
                placeholder="Własna nazwa..."
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/12 text-[11px] text-white placeholder:text-white/35 outline-none focus:border-amber-300/60"
              />
              <button
                type="submit"
                disabled={!chapterLabel.trim()}
                className="px-2.5 py-1.5 rounded-lg bg-amber-300 text-black text-[10.5px] font-bold disabled:opacity-35"
              >
                Zapisz
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
