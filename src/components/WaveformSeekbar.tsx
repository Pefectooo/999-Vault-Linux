import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus } from 'lucide-react';
import { vaultApi } from '../utils/vaultBridge';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { formatDuration } from '../utils/format';

const BAR_COUNT = 96;
const QUICK_CHAPTER_CHIPS = ['Beat Switch', 'Best Verse', 'Hook 2', 'Freestyle'] as const;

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
  const cycleAbLoop = usePlayerStore((s) => s.cycleAbLoop);
  const clearAbLoop = usePlayerStore((s) => s.clearAbLoop);
  const seek = usePlayerStore((s) => s.seek);
  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const addChapter = useLibraryStore((s) => s.addChapter);
  const scrubberStyle = useThemeStore((s) => s.layout.scrubberStyle);
  const pushHudToast = useUIStore((s) => s.pushHudToast);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bookmarkRef = useRef<HTMLDivElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [hoveredChapterId, setHoveredChapterId] = useState<string | null>(null);
  const [chapterOpen, setChapterOpen] = useState(false);
  const [chapterLabel, setChapterLabel] = useState('');

  useEffect(() => {
    if (!chapterOpen) return;
    const onDown = (e: MouseEvent) => {
      if (bookmarkRef.current && !bookmarkRef.current.contains(e.target as Node)) {
        setChapterOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [chapterOpen]);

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
  const slim = variant === 'slim';

  const handleSeek = (clientX: number) => {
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
    pushHudToast('Chapter Marked', `${clean} · ${formatDuration(currentTime)}`, 'success');
    setChapterLabel('');
    setChapterOpen(false);
  };

  return (
    <div className="flex items-center justify-center gap-2 w-full min-w-0">
      {/* Left symmetric tool slot: A–B Loop */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          const res = cycleAbLoop();
          if (res.phase === 'A' && res.a !== null) {
            pushHudToast('A–B Loop: A Set', `${res.a.toFixed(1)}s`, 'info');
          } else if (res.phase === 'B' && res.a !== null && res.b !== null) {
            pushHudToast('A–B Loop ON', `${res.a.toFixed(1)}s → ${res.b.toFixed(1)}s`, 'success');
          } else {
            pushHudToast('A–B Loop OFF', undefined, 'info');
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          clearAbLoop();
          pushHudToast('A–B Loop OFF', undefined, 'info');
        }}
        className={`hidden sm:inline-flex items-center justify-center w-8 h-5 rounded-md text-[9px] font-mono font-bold border transition shrink-0 ${
          loopA !== null
            ? 'border-[var(--accent)] bg-white/[0.12] text-white'
            : 'border-white/[0.08] bg-white/[0.03] text-[var(--text-muted)] hover:text-white hover:border-white/20'
        }`}
        style={loopA !== null ? { color: 'var(--accent)' } : undefined}
        title="A–B Verse Looper (Hotkey B • Click: A → B → Off • Right-click: Clear)"
      >
        {loopA !== null && loopB !== null ? 'A⇄B' : loopA !== null ? 'A…' : 'A-B'}
      </button>

      <span className="text-[10.5px] font-mono text-[var(--text-muted)] w-9 text-right tabular-nums shrink-0">
        {formatDuration(currentTime)}
      </span>

      <div
        ref={containerRef}
        role="slider"
        aria-label="Audio scrubber"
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
        }}
        className={`relative flex-1 flex items-center cursor-pointer group select-none ${
          slim ? 'h-[16px]' : 'h-[20px]'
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
        {loopAPct !== null && (
          <span
            className="pointer-events-none absolute -top-3 -translate-x-1/2 px-1 rounded text-[8px] font-bold font-mono bg-[var(--accent)] text-black z-10"
            style={{ left: `${loopAPct}%` }}
          >
            A
          </span>
        )}
        {loopBPct !== null && (
          <span
            className="pointer-events-none absolute -top-3 -translate-x-1/2 px-1 rounded text-[8px] font-bold font-mono bg-[var(--accent)] text-black z-10"
            style={{ left: `${loopBPct}%` }}
          >
            B
          </span>
        )}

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
          <div className="flex items-center gap-[1.5px] w-full h-full">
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
                  pushHudToast('Chapter', `${ch.label} · ${formatDuration(ch.timeSec)}`, 'info');
                }}
                onMouseEnter={() => setHoveredChapterId(ch.id)}
                onMouseLeave={() => setHoveredChapterId(null)}
                className="absolute top-0 bottom-0 w-2 -translate-x-1/2 z-10 flex items-center justify-center group/tick"
                style={{ left: `${pct}%` }}
                aria-label={`Jump to chapter ${ch.label} at ${formatDuration(ch.timeSec)}`}
              >
                <span
                  className={`block w-[2px] rounded-full transition-all ${
                    isHovered ? 'h-full scale-x-150' : 'h-[80%]'
                  }`}
                  style={{
                    backgroundColor: '#fef08a',
                    boxShadow: isHovered ? '0 0 10px #fde047, 0 0 4px #fff' : '0 0 6px rgba(253,224,71,0.75)',
                  }}
                />
                {isHovered && (
                  <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-md bg-black/92 border border-amber-300/35 text-[10px] text-amber-200 font-medium shadow-lg">
                    {ch.label} · {formatDuration(ch.timeSec)}
                  </span>
                )}
              </button>
            );
          })}

        {hoverRatio !== null && !hoveredChapterId && duration > 0 && (
          <div
            className="pointer-events-none absolute -top-7 px-1.5 py-0.5 rounded-md bg-black/85 border border-white/12 text-[10px] font-mono text-white -translate-x-1/2 backdrop-blur-md"
            style={{ left: `${hoverRatio * 100}%` }}
          >
            {formatDuration(hoverRatio * duration)}
          </div>
        )}
      </div>

      <span className="text-[10.5px] font-mono text-[var(--text-muted)] w-9 text-left tabular-nums shrink-0">
        {formatDuration(duration)}
      </span>

      {/* Right symmetric tool slot: Chapter Bookmark Popover */}
      <div ref={bookmarkRef} className="relative hidden sm:flex items-center justify-center w-8 shrink-0">
        <button
          type="button"
          disabled={!track}
          onClick={(e) => {
            e.stopPropagation();
            setChapterOpen((v) => !v);
          }}
          className={`inline-flex items-center justify-center w-7 h-5 rounded-md border transition disabled:opacity-35 ${
            chapterOpen || chapters.length > 0
              ? 'border-amber-300/35 bg-amber-300/10 text-amber-200'
              : 'border-white/[0.08] bg-white/[0.03] text-[var(--text-muted)] hover:text-white hover:border-white/20'
          }`}
          title="Drop a chapter bookmark at current time"
          aria-label="Add chapter bookmark"
        >
          <BookmarkPlus size={11} />
        </button>

        {chapterOpen && track && (
          <div
            className="animate-pop-in absolute bottom-8 right-0 w-64 p-3 rounded-2xl border border-white/14 bg-[#10131c]/96 backdrop-blur-2xl shadow-2xl z-50 space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-bold text-white/60">
              <span>Bookmark Chapter</span>
              <span className="font-mono text-amber-200">{formatDuration(currentTime)}</span>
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
                placeholder="Custom label..."
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/12 text-[11px] text-white placeholder:text-white/35 outline-none focus:border-amber-300/60"
              />
              <button
                type="submit"
                disabled={!chapterLabel.trim()}
                className="px-2.5 py-1.5 rounded-lg bg-amber-300 text-black text-[10.5px] font-bold disabled:opacity-35"
              >
                Save
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
