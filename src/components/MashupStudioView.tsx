import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Play,
  Pause,
  Square,
  Download,
  Mic2,
  Music,
  Sparkles,
  RefreshCw,
  Volume2,
  VolumeX,
  Wand2,
  ArrowLeftRight,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  Search,
  X,
  Check,
  Activity,
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useAnalyzerStore } from '../stores/useAnalyzerStore';
import { useUIStore } from '../stores/useUIStore';
import { vaultApi } from '../utils/vaultBridge';
import { formatDuration } from '../utils/format';
import { TrackCover } from './TrackCover';
import { DEFAULT_MASHUP_PARAMS, MashupEngine, type MashupMixParams } from '../audio/MashupEngine';
import {
  computeBpmMatchRate,
  evaluateMashupKeyCompatibility,
  semitonesToPlaybackRate,
} from '../audio/mashupMath';
import type { AudioExportFormat, AudioTrack, VocalCleanerLevel } from '../types';

interface LoadedDeckInfo {
  trackId: string;
  sourceLabel: string;
  usedStem: boolean;
  loading: boolean;
  error: string | null;
}

const CLEANER_LEVELS: Array<{ id: VocalCleanerLevel; label: string }> = [
  { id: 'light', label: 'Light' },
  { id: 'studio', label: 'Studio' },
  { id: 'ultra', label: 'Ultra Dry' },
];

function trackMatchesTokens(track: AudioTrack, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const haystack = [
    track.title,
    track.artist,
    track.album,
    track.eraName ?? '',
    track.eraCode ?? '',
    track.fileName,
    ...(track.producers ?? []),
  ]
    .join(' ')
    .toLowerCase();
  for (const token of tokens) {
    if (!haystack.includes(token)) return false;
  }
  return true;
}

interface MashupTrackPickerProps {
  tracks: AudioTrack[];
  selectedTrack: AudioTrack | null;
  selectedId: string;
  cachedStemIds: Set<string>;
  cachedStemPaths: Set<string>;
  placeholder: string;
  accentClass: string;
  onSelect: (trackId: string) => void;
}

const MashupTrackPicker: React.FC<MashupTrackPickerProps> = ({
  tracks,
  selectedTrack,
  selectedId,
  cachedStemIds,
  cachedStemPaths,
  placeholder,
  accentClass,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [stemsOnly, setStemsOnly] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const hasStem = (t: AudioTrack) => cachedStemIds.has(t.id) || cachedStemPaths.has(t.filePath);

  const filtered = useMemo(() => {
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return tracks.filter((t) => {
      if (stemsOnly && !hasStem(t)) return false;
      return trackMatchesTokens(t, tokens);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks, query, stemsOnly, cachedStemIds, cachedStemPaths]);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 52,
    overscan: 8,
  });

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Focus search input and scroll selected track into view when opening
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      const idx = filtered.findIndex((tr) => tr.id === selectedId);
      if (idx >= 0) {
        setHighlightedIdx(idx);
        virtualizer.scrollToIndex(idx, { align: 'center' });
      } else {
        setHighlightedIdx(0);
      }
    }, 15);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    setHighlightedIdx(0);
    if (open && listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [query, stemsOnly, open]);

  const commitSelection = (trackId: string) => {
    onSelect(trackId);
    setOpen(false);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(filtered.length - 1, highlightedIdx + 1);
      setHighlightedIdx(next);
      virtualizer.scrollToIndex(next, { align: 'auto' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = Math.max(0, highlightedIdx - 1);
      setHighlightedIdx(prev);
      virtualizer.scrollToIndex(prev, { align: 'auto' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[highlightedIdx];
      if (target) commitSelection(target.id);
    }
  };

  const stemCount = useMemo(
    () => tracks.reduce((acc, t) => acc + (hasStem(t) ? 1 : 0), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tracks, cachedStemIds, cachedStemPaths]
  );

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`w-full h-[60px] px-3 rounded-xl vault-input flex items-center gap-3 text-left transition hover:border-[var(--border-strong)] ${
          open ? 'border-[var(--accent)]' : ''
        }`}
      >
        <div className="w-10 h-10 rounded-lg overflow-hidden bg-white/[0.06] border border-[var(--border-subtle)] shrink-0">
          <TrackCover track={selectedTrack} iconSize={16} className="w-full h-full object-cover" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
            {selectedTrack ? selectedTrack.title : placeholder}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] truncate flex items-center gap-1.5 mt-0.5">
            <span className="truncate">{selectedTrack ? selectedTrack.artist : `${tracks.length} tracks available`}</span>
            {selectedTrack?.bpm ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums shrink-0">{selectedTrack.bpm} BPM</span>
              </>
            ) : null}
            {selectedTrack?.musicalKey ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono shrink-0">{selectedTrack.musicalKey}</span>
              </>
            ) : null}
          </div>
        </div>
        <ChevronDown
          size={15}
          className={`text-[var(--text-muted)] shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 rounded-xl vault-popover overflow-hidden flex flex-col">
          {/* Search & filter header */}
          <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-2">
            <div className="relative">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={`Search all ${tracks.length.toLocaleString()} tracks by title, artist, era...`}
                className="w-full pl-8 pr-7 py-1.5 rounded-lg vault-input text-xs outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[var(--text-muted)] font-mono tabular-nums">
                {filtered.length.toLocaleString()} of {tracks.length.toLocaleString()} tracks
              </span>
              {stemCount > 0 && (
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.04] border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={() => setStemsOnly(false)}
                    className={`px-2 py-0.5 rounded-md font-medium transition ${
                      !stemsOnly
                        ? 'bg-white text-black font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setStemsOnly(true)}
                    className={`px-2 py-0.5 rounded-md font-medium transition whitespace-nowrap ${
                      stemsOnly
                        ? 'bg-white text-black font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    AI Stems ({stemCount})
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Virtualized full-library list */}
          {filtered.length === 0 ? (
            <div className="py-8 px-4 text-center text-xs text-[var(--text-muted)]">
              No tracks match &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            <div ref={listRef} className="max-h-72 overflow-y-auto overscroll-contain">
              <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
                {virtualizer.getVirtualItems().map((vItem) => {
                  const t = filtered[vItem.index];
                  if (!t) return null;
                  const isSelected = t.id === selectedId;
                  const isHighlighted = vItem.index === highlightedIdx;
                  const trackHasStem = hasStem(t);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onMouseEnter={() => setHighlightedIdx(vItem.index)}
                      onClick={() => commitSelection(t.id)}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${vItem.size}px`,
                        transform: `translateY(${vItem.start}px)`,
                      }}
                      className={`px-3 flex items-center gap-2.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-white/[0.11]'
                          : isHighlighted
                            ? 'bg-white/[0.06]'
                            : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-md overflow-hidden bg-white/[0.06] border border-[var(--border-subtle)] shrink-0">
                        <TrackCover track={t} iconSize={13} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">{t.title}</div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate flex items-center gap-1.5">
                          <span className="truncate">{t.artist}</span>
                          {t.bpm ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums shrink-0">{t.bpm} BPM</span>
                            </>
                          ) : null}
                          {t.musicalKey ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono shrink-0">{t.musicalKey}</span>
                            </>
                          ) : null}
                          {trackHasStem ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={`font-semibold shrink-0 ${accentClass}`}>AI Stem</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                      {isSelected && <Check size={14} className={`${accentClass} shrink-0`} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const MashupStudioView: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const mainIsPlaying = usePlayerStore((s) => s.isPlaying);
  const pauseMainPlayer = usePlayerStore((s) => s.togglePlayPause);
  const stemsStatus = useStemsStore((s) => s.status);
  const cacheEntries = useStemsStore((s) => s.cacheEntries);
  const readyByTrackId = useStemsStore((s) => s.readyByTrackId);
  const refreshCacheEntries = useStemsStore((s) => s.refreshCacheEntries);
  const mashupSeed = useUIStore((s) => s.mashupSeed);
  const pushToast = useUIStore((s) => s.pushToast);

  const engineRef = useRef<MashupEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new MashupEngine();
  }

  const sortedTracks = useMemo(
    () =>
      [...tracks].sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' })
      ),
    [tracks]
  );

  const cachedStemIds = useMemo(() => new Set(Object.keys(readyByTrackId)), [readyByTrackId]);
  const cachedStemPaths = useMemo(() => {
    const set = new Set<string>();
    for (const entry of cacheEntries) {
      if (entry.sourceFilePath) set.add(entry.sourceFilePath);
    }
    return set;
  }, [cacheEntries]);

  useEffect(() => {
    if (cacheEntries.length === 0) {
      void refreshCacheEntries();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [vocalTrackId, setVocalTrackId] = useState<string>(
    () => mashupSeed.vocalTrackId ?? currentTrackId ?? sortedTracks[0]?.id ?? ''
  );
  const [instTrackId, setInstTrackId] = useState<string>(
    () => mashupSeed.instTrackId ?? sortedTracks[1]?.id ?? sortedTracks[0]?.id ?? ''
  );

  const [vocalInfo, setVocalInfo] = useState<LoadedDeckInfo>({
    trackId: '',
    sourceLabel: 'Not loaded',
    usedStem: false,
    loading: false,
    error: null,
  });
  const [instInfo, setInstInfo] = useState<LoadedDeckInfo>({
    trackId: '',
    sourceLabel: 'Not loaded',
    usedStem: false,
    loading: false,
    error: null,
  });

  const [params, setParams] = useState<MashupMixParams>(() => structuredClone(DEFAULT_MASHUP_PARAMS));
  const [vocalSemitones, setVocalSemitones] = useState(0);
  const [instSemitones, setInstSemitones] = useState(0);
  const [bpmAutoMatched, setBpmAutoMatched] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [duration, setDuration] = useState(0);
  const [exportFormat, setExportFormat] = useState<AudioExportFormat>('flac');
  const [exportState, setExportState] = useState<{ busy: boolean; pct: number; stage: string }>({
    busy: false,
    pct: 0,
    stage: '',
  });
  const [separatingDeck, setSeparatingDeck] = useState<'vocal' | 'inst' | null>(null);

  // Sync external seed (e.g. from ContextMenu)
  useEffect(() => {
    if (mashupSeed.vocalTrackId) setVocalTrackId(mashupSeed.vocalTrackId);
    if (mashupSeed.instTrackId) setInstTrackId(mashupSeed.instTrackId);
  }, [mashupSeed.vocalTrackId, mashupSeed.instTrackId]);

  // Populate defaults if library hydrates after mount
  useEffect(() => {
    if (sortedTracks.length === 0) return;
    if (!vocalTrackId) {
      setVocalTrackId(currentTrackId ?? sortedTracks[0]!.id);
    }
    if (!instTrackId) {
      setInstTrackId(sortedTracks[1]?.id ?? sortedTracks[0]!.id);
    }
  }, [sortedTracks, vocalTrackId, instTrackId, currentTrackId]);

  // Cleanup engine on unmount
  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
    };
  }, []);

  // Poll playhead while playing
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    const tick = () => {
      const eng = engineRef.current;
      if (eng) {
        const cur = eng.getCurrentTime();
        const dur = eng.getDuration();
        setPlayhead(cur);
        setDuration(dur);
        if (dur > 0 && cur >= dur - 0.04) {
          eng.stop();
          setIsPlaying(false);
          setPlayhead(0);
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  const vocalTrack = useMemo(
    () => tracks.find((t) => t.id === vocalTrackId) ?? null,
    [tracks, vocalTrackId]
  );
  const instTrack = useMemo(
    () => tracks.find((t) => t.id === instTrackId) ?? null,
    [tracks, instTrackId]
  );

  const keyCompat = useMemo(
    () => evaluateMashupKeyCompatibility(vocalTrack?.musicalKey, instTrack?.musicalKey),
    [vocalTrack?.musicalKey, instTrack?.musicalKey]
  );

  const loadDeck = async (deck: 'vocal' | 'inst', track: AudioTrack | null) => {
    const setInfo = deck === 'vocal' ? setVocalInfo : setInstInfo;
    const eng = engineRef.current;
    if (!eng) return;

    if (!track) {
      eng.clearDeck(deck);
      setInfo({ trackId: '', sourceLabel: 'Not loaded', usedStem: false, loading: false, error: null });
      return;
    }

    setInfo({ trackId: track.id, sourceLabel: 'Loading...', usedStem: false, loading: true, error: null });
    try {
      const cached = await vaultApi.stems.checkCached(
        track.filePath,
        track.fileSize,
        track.mtimeMs,
        stemsStatus?.selectedModel
      );

      let audioUrl = vaultApi.toAudioUrl(track.filePath);
      let sourceLabel = 'Full track (no cached AI stem)';
      let usedStem = false;

      if (deck === 'vocal') {
        if (cached.cached && cached.dryVocalsPath) {
          audioUrl = vaultApi.toAudioUrl(cached.dryVocalsPath);
          sourceLabel = 'AI Stem · Dry Vocals (De-Reverb)';
          usedStem = true;
        } else if (cached.cached && cached.vocalsPath) {
          audioUrl = vaultApi.toAudioUrl(cached.vocalsPath);
          sourceLabel = `AI Stem · Vocals (${cached.performanceMode ?? 'cache'})`;
          usedStem = true;
        }
      } else if (cached.cached && cached.instrumentalPath) {
        audioUrl = vaultApi.toAudioUrl(cached.instrumentalPath);
        sourceLabel = `AI Stem · Instrumental (${cached.performanceMode ?? 'cache'})`;
        usedStem = true;
      }

      await eng.loadDeckBuffer(deck, audioUrl);
      setDuration(eng.getDuration());
      setInfo({ trackId: track.id, sourceLabel, usedStem, loading: false, error: null });
    } catch (err) {
      setInfo({
        trackId: track.id,
        sourceLabel: 'Load failed',
        usedStem: false,
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  useEffect(() => {
    void loadDeck('vocal', vocalTrack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vocalTrack?.id]);

  useEffect(() => {
    void loadDeck('inst', instTrack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instTrack?.id]);

  // Push live params to MashupEngine
  useEffect(() => {
    engineRef.current?.updateParams(params);
    setDuration(engineRef.current?.getDuration() ?? 0);
  }, [params]);

  const handleTogglePlay = async () => {
    const eng = engineRef.current;
    if (!eng) return;
    if (isPlaying) {
      eng.pause();
      setIsPlaying(false);
    } else {
      if (mainIsPlaying) {
        await pauseMainPlayer();
      }
      await eng.play();
      setIsPlaying(true);
    }
  };

  const handleStop = () => {
    engineRef.current?.stop();
    setIsPlaying(false);
    setPlayhead(0);
  };

  const handleAutoMatchBpm = () => {
    if (!vocalTrack?.bpm || !instTrack?.bpm) {
      pushToast(
        'Missing BPM data',
        'Both tracks need BPM metadata (or adjust tempo manually with the slider).',
        'info'
      );
      return;
    }
    const baseRate = computeBpmMatchRate(vocalTrack.bpm, instTrack.bpm);
    const pitchMul = semitonesToPlaybackRate(vocalSemitones);
    setBpmAutoMatched(true);
    setParams((p) => ({
      ...p,
      vocalDeck: {
        ...p.vocalDeck,
        rate: Math.max(0.6, Math.min(1.5, Math.round(baseRate * pitchMul * 1000) / 1000)),
      },
    }));
    pushToast(
      'BPM synced',
      `Vocals (${vocalTrack.bpm} BPM) matched to beat (${instTrack.bpm} BPM) → ${(baseRate * 100).toFixed(1)}%`,
      'success'
    );
  };

  const applyPitchShift = (deck: 'vocal' | 'inst', semitones: number) => {
    const clamped = Math.max(-6, Math.min(6, semitones));
    if (deck === 'vocal') {
      setVocalSemitones(clamped);
      const bpmRate = bpmAutoMatched ? computeBpmMatchRate(vocalTrack?.bpm, instTrack?.bpm) : 1.0;
      const rate = Math.max(0.6, Math.min(1.5, Math.round(bpmRate * semitonesToPlaybackRate(clamped) * 1000) / 1000));
      setParams((p) => ({ ...p, vocalDeck: { ...p.vocalDeck, rate } }));
    } else {
      setInstSemitones(clamped);
      const rate = Math.max(0.6, Math.min(1.5, Math.round(semitonesToPlaybackRate(clamped) * 1000) / 1000));
      setParams((p) => ({ ...p, instDeck: { ...p.instDeck, rate } }));
    }
  };

  const handleQuickSeparate = async (deck: 'vocal' | 'inst') => {
    const target = deck === 'vocal' ? vocalTrack : instTrack;
    if (!target) return;
    setSeparatingDeck(deck);
    try {
      const res = await vaultApi.stems.separate({
        trackId: target.id,
        filePath: target.filePath,
        fileSize: target.fileSize,
        mtimeMs: target.mtimeMs,
        modelFilename: stemsStatus?.selectedModel,
        performanceMode: stemsStatus?.performanceMode,
        trackTitle: target.title,
        trackArtist: target.artist,
      });
      if (res.status === 'ready') {
        void refreshCacheEntries();
        await loadDeck(deck, target);
        pushToast('AI Stems ready', `Loaded isolated stem for: ${target.title}`, 'success');
      } else if (res.error) {
        pushToast('AI Stems error', res.error, 'error');
      }
    } finally {
      setSeparatingDeck(null);
    }
  };

  const handleExportMashup = async () => {
    const eng = engineRef.current;
    if (!eng) return;
    setExportState({ busy: true, pct: 5, stage: 'Starting render...' });
    try {
      const wav = await eng.renderMashupToWav((pct, stage) =>
        setExportState({ busy: true, pct, stage })
      );
      const nameA = vocalTrack?.title ?? 'Vocal';
      const nameB = instTrack?.title ?? 'Beat';
      const defaultName = `${nameA} x ${nameB} (Mashup)`;
      const savedPath = await vaultApi.dialogs.saveAudioFile(defaultName, wav, exportFormat);
      if (savedPath) {
        pushToast('Mashup exported', savedPath, 'success');
      }
    } catch (err) {
      pushToast('Mashup export failed', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setExportState({ busy: false, pct: 0, stage: '' });
    }
  };

  const controlRowClass = 'grid grid-cols-[minmax(136px,168px)_1fr_56px] items-center gap-3 min-h-[32px]';

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5 pb-24">
      {/* Header Row — Title left, Harmonic Compatibility flush right */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Mashup Studio</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Mix vocals from one track with the beat from another — with BPM sync, millisecond offset nudge, and lossless export.
          </p>
        </div>

        <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl vault-panel text-xs shrink-0 self-start lg:self-auto">
          {keyCompat.status === 'perfect' || keyCompat.status === 'compatible' ? (
            <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
          ) : keyCompat.status === 'clash' ? (
            <AlertTriangle size={15} className="text-amber-400 shrink-0" />
          ) : (
            <Sparkles size={15} className="text-[var(--text-muted)] shrink-0" />
          )}
          <div className="leading-tight">
            <div className="font-semibold text-[var(--text-primary)]">{keyCompat.label}</div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums whitespace-nowrap mt-0.5">
              Vocals: {vocalTrack?.musicalKey ?? '—'}
              {keyCompat.camelotA ? ` (${keyCompat.camelotA})` : ''} · Beat: {instTrack?.musicalKey ?? '—'}
              {keyCompat.camelotB ? ` (${keyCompat.camelotB})` : ''}
            </div>
          </div>
          {((vocalTrack && (!vocalTrack.bpm || !vocalTrack.musicalKey)) ||
            (instTrack && (!instTrack.bpm || !instTrack.musicalKey))) && (
            <button
              type="button"
              onClick={() => {
                const toAnalyze = [vocalTrack, instTrack].filter(
                  (t): t is AudioTrack => Boolean(t && (!t.bpm || !t.musicalKey))
                );
                if (toAnalyze.length > 0) {
                  void useAnalyzerStore.getState().analyzeBatch(toAnalyze, { onlyMissing: true });
                }
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] transition whitespace-nowrap shrink-0"
              title="Analyze missing BPM and Musical Key locally for loaded decks"
            >
              <Activity size={12} style={{ color: 'var(--accent)' }} />
              <span>Analyze</span>
            </button>
          )}
        </div>
      </div>

      {/* Dual Deck Grid — Identical vertical geometry and aligned control columns */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        {/* DECK A: VOCALS */}
        <section className="rounded-2xl vault-panel p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3 min-h-[40px]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-fuchsia-500/18 border border-fuchsia-400/30 flex items-center justify-center text-fuchsia-300 shrink-0">
                <Mic2 size={16} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-fuchsia-300">
                  Deck A · Vocals (Acapella)
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">{vocalInfo.sourceLabel}</div>
              </div>
            </div>

            {vocalTrack && !vocalInfo.usedStem ? (
              <button
                type="button"
                disabled={separatingDeck !== null}
                onClick={() => void handleQuickSeparate('vocal')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-fuchsia-500/18 hover:bg-fuchsia-500/28 border border-fuchsia-400/35 text-fuchsia-200 transition whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                {separatingDeck === 'vocal' ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />}
                Isolate Vocals AI
              </button>
            ) : vocalInfo.usedStem ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-fuchsia-300/90 whitespace-nowrap shrink-0">
                <CheckCircle2 size={13} />
                AI Stem Ready
              </span>
            ) : null}
          </div>

          <MashupTrackPicker
            tracks={sortedTracks}
            selectedTrack={vocalTrack}
            selectedId={vocalTrackId}
            cachedStemIds={cachedStemIds}
            cachedStemPaths={cachedStemPaths}
            placeholder="Select vocal track..."
            accentClass="text-fuchsia-300"
            onSelect={(id) => {
              setBpmAutoMatched(false);
              setVocalTrackId(id);
            }}
          />

          {vocalInfo.error && (
            <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-400/25 rounded-lg px-3 py-2">
              {vocalInfo.error}
            </div>
          )}

          {/* Deck A Aligned Controls */}
          <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
            <div className={controlRowClass}>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-xs text-[var(--text-secondary)] truncate">Vocal Volume</span>
                <button
                  type="button"
                  onClick={() =>
                    setParams((p) => ({ ...p, vocalDeck: { ...p.vocalDeck, muted: !p.vocalDeck.muted } }))
                  }
                  className="p-1 rounded hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
                  aria-label={params.vocalDeck.muted ? 'Unmute vocals' : 'Mute vocals'}
                >
                  {params.vocalDeck.muted ? <VolumeX size={14} className="text-rose-400" /> : <Volume2 size={14} />}
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={1.4}
                step={0.02}
                value={params.vocalDeck.gain}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    vocalDeck: { ...p.vocalDeck, gain: parseFloat(e.target.value) },
                  }))
                }
                className="vault-slider w-full"
              />
              <span className="text-[11px] font-mono tabular-nums text-right text-[var(--text-secondary)]">
                {Math.round(params.vocalDeck.gain * 100)}%
              </span>
            </div>

            <div className={controlRowClass}>
              <span className="text-xs text-[var(--text-secondary)] truncate">
                Tempo / Rate
                {vocalTrack?.bpm ? (
                  <span className="text-[var(--text-muted)] font-mono tabular-nums ml-1.5">
                    {Math.round(vocalTrack.bpm * params.vocalDeck.rate)} BPM
                  </span>
                ) : null}
              </span>
              <input
                type="range"
                min={0.7}
                max={1.35}
                step={0.005}
                value={params.vocalDeck.rate}
                onChange={(e) => {
                  setBpmAutoMatched(false);
                  setParams((p) => ({
                    ...p,
                    vocalDeck: { ...p.vocalDeck, rate: parseFloat(e.target.value) },
                  }));
                }}
                className="vault-slider w-full"
              />
              <span className="text-[11px] font-mono tabular-nums text-right text-[var(--text-secondary)]">
                {(params.vocalDeck.rate * 100).toFixed(1)}%
              </span>
            </div>

            <div className={controlRowClass}>
              <span className="text-xs text-[var(--text-secondary)] truncate">Pitch Shift</span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPitchShift('vocal', vocalSemitones - 1)}
                  className="py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] transition"
                >
                  -1 st
                </button>
                <button
                  type="button"
                  onClick={() => applyPitchShift('vocal', 0)}
                  title="Reset pitch to 0 semitones"
                  className="py-1 rounded-md bg-white/[0.03] hover:bg-white/[0.08] border border-[var(--border-subtle)] text-xs font-mono tabular-nums text-[var(--text-primary)] transition"
                >
                  {vocalSemitones > 0 ? `+${vocalSemitones}` : vocalSemitones} st
                </button>
                <button
                  type="button"
                  onClick={() => applyPitchShift('vocal', vocalSemitones + 1)}
                  className="py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] transition"
                >
                  +1 st
                </button>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-right text-[var(--text-muted)]">
                {vocalSemitones === 0 ? 'Orig' : `${vocalSemitones > 0 ? '+' : ''}${vocalSemitones} st`}
              </span>
            </div>
          </div>

          {/* Deck A Bottom Row — Aligned with Deck B Low-Pass */}
          <div className="mt-auto pt-3.5 border-t border-[var(--border-subtle)] min-h-[44px] flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() =>
                setParams((p) => ({
                  ...p,
                  vocalCleaner: { ...p.vocalCleaner, enabled: !p.vocalCleaner.enabled },
                }))
              }
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                params.vocalCleaner.enabled
                  ? 'border-fuchsia-400/50 bg-fuchsia-500/18 text-fuchsia-200'
                  : 'border-[var(--border-subtle)] bg-white/[0.03] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Sparkles size={12} />
              Vocal Cleaner: {params.vocalCleaner.enabled ? 'ON' : 'OFF'}
            </button>

            <div
              className={`flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.04] border border-[var(--border-subtle)] transition-opacity ${
                params.vocalCleaner.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'
              }`}
            >
              {CLEANER_LEVELS.map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  disabled={!params.vocalCleaner.enabled}
                  onClick={() =>
                    setParams((p) => ({
                      ...p,
                      vocalCleaner: { ...p.vocalCleaner, level: lvl.id },
                    }))
                  }
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition whitespace-nowrap ${
                    params.vocalCleaner.level === lvl.id
                      ? 'bg-white text-black font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* DECK B: INSTRUMENTAL */}
        <section className="rounded-2xl vault-panel p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3 min-h-[40px]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-sky-500/18 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                <Music size={16} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Deck B · Beat (Instrumental)
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">{instInfo.sourceLabel}</div>
              </div>
            </div>

            {instTrack && !instInfo.usedStem ? (
              <button
                type="button"
                disabled={separatingDeck !== null}
                onClick={() => void handleQuickSeparate('inst')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-sky-500/18 hover:bg-sky-500/28 border border-sky-400/35 text-sky-200 transition whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                {separatingDeck === 'inst' ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />}
                Isolate Beat AI
              </button>
            ) : instInfo.usedStem ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300/90 whitespace-nowrap shrink-0">
                <CheckCircle2 size={13} />
                AI Stem Ready
              </span>
            ) : null}
          </div>

          <MashupTrackPicker
            tracks={sortedTracks}
            selectedTrack={instTrack}
            selectedId={instTrackId}
            cachedStemIds={cachedStemIds}
            cachedStemPaths={cachedStemPaths}
            placeholder="Select instrumental / beat track..."
            accentClass="text-sky-300"
            onSelect={(id) => {
              setBpmAutoMatched(false);
              setInstTrackId(id);
            }}
          />

          {instInfo.error && (
            <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-400/25 rounded-lg px-3 py-2">
              {instInfo.error}
            </div>
          )}

          {/* Deck B Aligned Controls */}
          <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
            <div className={controlRowClass}>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-xs text-[var(--text-secondary)] truncate">Beat Volume</span>
                <button
                  type="button"
                  onClick={() =>
                    setParams((p) => ({ ...p, instDeck: { ...p.instDeck, muted: !p.instDeck.muted } }))
                  }
                  className="p-1 rounded hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
                  aria-label={params.instDeck.muted ? 'Unmute beat' : 'Mute beat'}
                >
                  {params.instDeck.muted ? <VolumeX size={14} className="text-rose-400" /> : <Volume2 size={14} />}
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={1.4}
                step={0.02}
                value={params.instDeck.gain}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    instDeck: { ...p.instDeck, gain: parseFloat(e.target.value) },
                  }))
                }
                className="vault-slider w-full"
              />
              <span className="text-[11px] font-mono tabular-nums text-right text-[var(--text-secondary)]">
                {Math.round(params.instDeck.gain * 100)}%
              </span>
            </div>

            <div className={controlRowClass}>
              <span className="text-xs text-[var(--text-secondary)] truncate">
                Tempo / Rate
                {instTrack?.bpm ? (
                  <span className="text-[var(--text-muted)] font-mono tabular-nums ml-1.5">
                    {Math.round(instTrack.bpm * params.instDeck.rate)} BPM
                  </span>
                ) : null}
              </span>
              <input
                type="range"
                min={0.7}
                max={1.35}
                step={0.005}
                value={params.instDeck.rate}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    instDeck: { ...p.instDeck, rate: parseFloat(e.target.value) },
                  }))
                }
                className="vault-slider w-full"
              />
              <span className="text-[11px] font-mono tabular-nums text-right text-[var(--text-secondary)]">
                {(params.instDeck.rate * 100).toFixed(1)}%
              </span>
            </div>

            <div className={controlRowClass}>
              <span className="text-xs text-[var(--text-secondary)] truncate">Pitch Shift</span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPitchShift('inst', instSemitones - 1)}
                  className="py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] transition"
                >
                  -1 st
                </button>
                <button
                  type="button"
                  onClick={() => applyPitchShift('inst', 0)}
                  title="Reset pitch to 0 semitones"
                  className="py-1 rounded-md bg-white/[0.03] hover:bg-white/[0.08] border border-[var(--border-subtle)] text-xs font-mono tabular-nums text-[var(--text-primary)] transition"
                >
                  {instSemitones > 0 ? `+${instSemitones}` : instSemitones} st
                </button>
                <button
                  type="button"
                  onClick={() => applyPitchShift('inst', instSemitones + 1)}
                  className="py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] transition"
                >
                  +1 st
                </button>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-right text-[var(--text-muted)]">
                {instSemitones === 0 ? 'Orig' : `${instSemitones > 0 ? '+' : ''}${instSemitones} st`}
              </span>
            </div>
          </div>

          {/* Deck B Bottom Row — Beat Low-Pass aligned cleanly on the same grid */}
          <div className="mt-auto pt-3.5 border-t border-[var(--border-subtle)] min-h-[44px] flex items-center">
            <div className={`w-full ${controlRowClass}`}>
              <span className="text-xs text-[var(--text-secondary)] truncate" title="High-cut filter to carve vocal space">
                Beat Low-Pass
              </span>
              <input
                type="range"
                min={2500}
                max={20000}
                step={250}
                value={params.instDeck.lowpassHz}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    instDeck: { ...p.instDeck, lowpassHz: parseFloat(e.target.value) },
                  }))
                }
                className="vault-slider w-full"
              />
              <span className="text-[11px] font-mono tabular-nums text-right text-[var(--text-secondary)]">
                {(params.instDeck.lowpassHz / 1000).toFixed(1)} kHz
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Master Sync, Transport & Export Console — 3 strictly aligned columns */}
      <section className="rounded-2xl vault-panel p-5">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-0 lg:divide-x lg:divide-[var(--border-subtle)] items-stretch">
          {/* Column 1: Vocal Offset */}
          <div className="flex flex-col justify-between gap-3 lg:pr-6">
            <div className="h-5 flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)] font-medium">Vocal Offset</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)] font-semibold">
                {params.vocalOffsetMs > 0 ? `+${params.vocalOffsetMs}` : params.vocalOffsetMs} ms
              </span>
            </div>

            <div className="h-10 flex items-center gap-1.5">
              {[-50, -10, 0, 10, 50].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() =>
                    setParams((p) => ({
                      ...p,
                      vocalOffsetMs:
                        delta === 0 ? 0 : Math.max(-5000, Math.min(5000, p.vocalOffsetMs + delta)),
                    }))
                  }
                  className="flex-1 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-primary)] transition whitespace-nowrap"
                >
                  {delta === 0 ? '0 ms' : delta > 0 ? `+${delta}` : `${delta}`}
                </button>
              ))}
            </div>

            <div className="h-9 flex items-center">
              <input
                type="range"
                min={-3000}
                max={3000}
                step={10}
                value={params.vocalOffsetMs}
                onChange={(e) => setParams((p) => ({ ...p, vocalOffsetMs: parseInt(e.target.value, 10) }))}
                className="vault-slider w-full"
              />
            </div>
          </div>

          {/* Column 2: Master Transport & Scrubber */}
          <div className="flex flex-col justify-between gap-3 lg:px-6">
            <div className="h-5 flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)] font-medium">Master Transport</span>
              <span className="font-mono tabular-nums text-[var(--text-muted)] text-[11px]">
                {formatDuration(playhead)} / {formatDuration(duration)}
              </span>
            </div>

            <div className="h-10 flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleAutoMatchBpm}
                className="h-9 flex items-center gap-1.5 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] transition whitespace-nowrap"
              >
                <RefreshCw size={13} />
                Auto-Sync BPM
              </button>

              <button
                type="button"
                disabled={vocalInfo.loading || instInfo.loading || (!vocalTrack && !instTrack)}
                onClick={() => void handleTogglePlay()}
                className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition disabled:opacity-40 shrink-0"
                aria-label={isPlaying ? 'Pause' : 'Play Mashup'}
              >
                {isPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={handleStop}
                className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-center transition shrink-0"
                aria-label="Stop"
              >
                <Square size={13} fill="currentColor" />
              </button>
            </div>

            <div className="h-9 flex items-center gap-2.5">
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] w-9 text-right shrink-0">
                {formatDuration(playhead)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, duration)}
                step={0.1}
                value={Math.min(playhead, duration || 1)}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setPlayhead(val);
                  engineRef.current?.seek(val);
                }}
                className="vault-slider flex-1"
              />
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] w-9 shrink-0">
                {formatDuration(duration)}
              </span>
            </div>
          </div>

          {/* Column 3: Crossfader & Export */}
          <div className="flex flex-col justify-between gap-3 lg:pl-6">
            <div className="h-5 flex items-center justify-between text-xs">
              <span className="text-fuchsia-300 font-semibold">Vocals</span>
              <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                <ArrowLeftRight size={11} /> Crossfader
              </span>
              <span className="text-sky-300 font-semibold">Beat</span>
            </div>

            <div className="h-10 flex items-center">
              <input
                type="range"
                min={-1}
                max={1}
                step={0.02}
                value={params.crossfader}
                onChange={(e) => setParams((p) => ({ ...p, crossfader: parseFloat(e.target.value) }))}
                className="vault-slider w-full"
              />
            </div>

            <div className="h-9 flex items-center gap-2">
              <select
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as AudioExportFormat)}
                className="h-9 px-2.5 vault-input text-xs font-semibold shrink-0"
              >
                <option value="flac">FLAC (Lossless)</option>
                <option value="mp3">MP3 (320 kbps)</option>
                <option value="wav">WAV (16-bit)</option>
              </select>
              <button
                type="button"
                disabled={exportState.busy || (!vocalTrack && !instTrack)}
                onClick={() => void handleExportMashup()}
                className="h-9 flex-1 flex items-center justify-center gap-1.5 px-4 rounded-xl text-xs font-bold transition whitespace-nowrap disabled:opacity-45"
                style={{ background: 'var(--accent)', color: '#0a0b0f' }}
              >
                {exportState.busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                {exportState.busy ? `${exportState.pct}% · ${exportState.stage}` : 'Export Mashup'}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
