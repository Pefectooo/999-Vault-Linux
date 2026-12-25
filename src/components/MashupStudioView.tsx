import React, { useEffect, useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStemsStore } from '../stores/useStemsStore';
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
  { id: 'light', label: 'Lekki' },
  { id: 'studio', label: 'Studio' },
  { id: 'ultra', label: 'Ultra Dry' },
];

export const MashupStudioView: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const mainIsPlaying = usePlayerStore((s) => s.isPlaying);
  const pauseMainPlayer = usePlayerStore((s) => s.togglePlayPause);
  const stemsStatus = useStemsStore((s) => s.status);
  const refreshCacheEntries = useStemsStore((s) => s.refreshCacheEntries);
  const mashupSeed = useUIStore((s) => s.mashupSeed);
  const pushToast = useUIStore((s) => s.pushToast);

  const engineRef = useRef<MashupEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new MashupEngine();
  }

  const [vocalTrackId, setVocalTrackId] = useState<string>(
    () => mashupSeed.vocalTrackId ?? currentTrackId ?? tracks[0]?.id ?? ''
  );
  const [instTrackId, setInstTrackId] = useState<string>(
    () => mashupSeed.instTrackId ?? tracks[1]?.id ?? tracks[0]?.id ?? ''
  );

  const [vocalSearch, setVocalSearch] = useState('');
  const [instSearch, setInstSearch] = useState('');

  const [vocalInfo, setVocalInfo] = useState<LoadedDeckInfo>({
    trackId: '',
    sourceLabel: 'Nie załadowano',
    usedStem: false,
    loading: false,
    error: null,
  });
  const [instInfo, setInstInfo] = useState<LoadedDeckInfo>({
    trackId: '',
    sourceLabel: 'Nie załadowano',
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
      setInfo({ trackId: '', sourceLabel: 'Nie załadowano', usedStem: false, loading: false, error: null });
      return;
    }

    setInfo({ trackId: track.id, sourceLabel: 'Wczytywanie...', usedStem: false, loading: true, error: null });
    try {
      const cached = await vaultApi.stems.checkCached(
        track.filePath,
        track.fileSize,
        track.mtimeMs,
        stemsStatus?.selectedModel
      );

      let audioUrl = vaultApi.toAudioUrl(track.filePath);
      let sourceLabel = 'Pełny plik (brak stemu AI w cache)';
      let usedStem = false;

      if (deck === 'vocal') {
        if (cached.cached && cached.dryVocalsPath) {
          audioUrl = vaultApi.toAudioUrl(cached.dryVocalsPath);
          sourceLabel = 'AI Stem · Czysty Wokal (De-Reverb)';
          usedStem = true;
        } else if (cached.cached && cached.vocalsPath) {
          audioUrl = vaultApi.toAudioUrl(cached.vocalsPath);
          sourceLabel = `AI Stem · Wokal (${cached.performanceMode ?? 'cache'})`;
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
        sourceLabel: 'Błąd wczytywania',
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
        'Brak danych BPM',
        'Oba utwory muszą mieć zapisane BPM (możesz je też wyregulować ręcznie suwakiem).',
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
      'BPM zsynchronizowane',
      `Wokal (${vocalTrack.bpm} BPM) dopasowany do bitu (${instTrack.bpm} BPM) → ${(baseRate * 100).toFixed(1)}%`,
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
        pushToast('AI Stems gotowe', `Załadowano wyizolowany stem dla: ${target.title}`, 'success');
      } else if (res.error) {
        pushToast('Błąd AI Stems', res.error, 'error');
      }
    } finally {
      setSeparatingDeck(null);
    }
  };

  const handleExportMashup = async () => {
    const eng = engineRef.current;
    if (!eng) return;
    setExportState({ busy: true, pct: 5, stage: 'Start renderowania...' });
    try {
      const wav = await eng.renderMashupToWav((pct, stage) =>
        setExportState({ busy: true, pct, stage })
      );
      const nameA = vocalTrack?.title ?? 'Vocal';
      const nameB = instTrack?.title ?? 'Beat';
      const defaultName = `${nameA} x ${nameB} (Mashup)`;
      const savedPath = await vaultApi.dialogs.saveAudioFile(defaultName, wav, exportFormat);
      if (savedPath) {
        pushToast('Mashup wyeksportowany', savedPath, 'success');
      }
    } catch (err) {
      pushToast('Błąd eksportu Mashup', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setExportState({ busy: false, pct: 0, stage: '' });
    }
  };

  const filteredVocalTracks = useMemo(() => {
    const q = vocalSearch.trim().toLowerCase();
    if (!q) return tracks.slice(0, 120);
    return tracks
      .filter((t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q))
      .slice(0, 120);
  }, [tracks, vocalSearch]);

  const filteredInstTracks = useMemo(() => {
    const q = instSearch.trim().toLowerCase();
    if (!q) return tracks.slice(0, 120);
    return tracks
      .filter((t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q))
      .slice(0, 120);
  }, [tracks, instSearch]);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Mashup Studio</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Miksuj wokal z jednego utworu z bitem z innego — z synchronizacją BPM, wyrównaniem w milisekundach i eksportem FLAC / MP3 / WAV.
          </p>
        </div>

        {/* Harmonic Compatibility Readout */}
        <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-white/[0.09] bg-white/[0.03] text-xs">
          {keyCompat.status === 'perfect' || keyCompat.status === 'compatible' ? (
            <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
          ) : keyCompat.status === 'clash' ? (
            <AlertTriangle size={15} className="text-amber-400 shrink-0" />
          ) : (
            <Sparkles size={15} className="text-white/45 shrink-0" />
          )}
          <div className="leading-tight">
            <div className="font-semibold text-white">{keyCompat.label}</div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
              Wokal: {vocalTrack?.musicalKey ?? '—'} {keyCompat.camelotA ? `(${keyCompat.camelotA})` : ''} · Bit:{' '}
              {instTrack?.musicalKey ?? '—'} {keyCompat.camelotB ? `(${keyCompat.camelotB})` : ''}
            </div>
          </div>
        </div>
      </div>

      {/* Dual Deck Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* DECK A: VOCALS */}
        <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-fuchsia-500/20 border border-fuchsia-400/30 flex items-center justify-center text-fuchsia-300 shrink-0">
                <Mic2 size={16} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-fuchsia-300">
                  Deck A · Wokal (Acapella)
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">{vocalInfo.sourceLabel}</div>
              </div>
            </div>

            {vocalTrack && !vocalInfo.usedStem && (
              <button
                type="button"
                disabled={separatingDeck !== null}
                onClick={() => void handleQuickSeparate('vocal')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-fuchsia-500/20 hover:bg-fuchsia-500/30 border border-fuchsia-400/35 text-fuchsia-200 transition whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                {separatingDeck === 'vocal' ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />}
                Wyizoluj Wokal AI
              </button>
            )}
          </div>

          {/* Track Picker A */}
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/[0.06] border border-white/[0.08] shrink-0">
              <TrackCover track={vocalTrack} iconSize={18} className="w-full h-full object-cover" />
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <input
                type="text"
                value={vocalSearch}
                onChange={(e) => setVocalSearch(e.target.value)}
                placeholder="Filtruj listę utworów..."
                className="w-full px-2.5 py-1 rounded-lg bg-black/30 border border-white/[0.08] text-xs text-white placeholder:text-white/35 outline-none focus:border-fuchsia-400/60"
              />
              <select
                value={vocalTrackId}
                onChange={(e) => {
                  setBpmAutoMatched(false);
                  setVocalTrackId(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0d1018] border border-white/[0.1] text-xs text-white outline-none focus:border-fuchsia-400/60"
              >
                {filteredVocalTracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} — {t.artist} {t.bpm ? `(${t.bpm} BPM)` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {vocalInfo.error && (
            <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-400/25 rounded-lg px-3 py-2">
              {vocalInfo.error}
            </div>
          )}

          {/* Deck A Controls */}
          <div className="space-y-3 pt-1 border-t border-white/[0.07]">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--text-secondary)]">Głośność wokalu</span>
              <div className="flex items-center gap-2 flex-1 max-w-[240px]">
                <button
                  type="button"
                  onClick={() =>
                    setParams((p) => ({ ...p, vocalDeck: { ...p.vocalDeck, muted: !p.vocalDeck.muted } }))
                  }
                  className="p-1 rounded hover:bg-white/[0.08] text-white/70 hover:text-white"
                >
                  {params.vocalDeck.muted ? <VolumeX size={14} className="text-rose-400" /> : <Volume2 size={14} />}
                </button>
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
                  className="vault-slider flex-1"
                />
                <span className="text-[11px] font-mono tabular-nums w-10 text-right text-white/75">
                  {Math.round(params.vocalDeck.gain * 100)}%
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--text-secondary)]">
                Tempo / Rate {vocalTrack?.bpm ? `(${Math.round(vocalTrack.bpm * params.vocalDeck.rate)} BPM)` : ''}
              </span>
              <div className="flex items-center gap-2 flex-1 max-w-[240px]">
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
                  className="vault-slider flex-1"
                />
                <span className="text-[11px] font-mono tabular-nums w-12 text-right text-white/75">
                  {(params.vocalDeck.rate * 100).toFixed(1)}%
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--text-secondary)]">Transpozycja (Pitch)</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPitchShift('vocal', vocalSemitones - 1)}
                  className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-xs font-mono text-white"
                >
                  -1 st
                </button>
                <span className="w-14 text-center text-xs font-mono tabular-nums text-white">
                  {vocalSemitones > 0 ? `+${vocalSemitones}` : vocalSemitones} st
                </span>
                <button
                  type="button"
                  onClick={() => applyPitchShift('vocal', vocalSemitones + 1)}
                  className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-xs font-mono text-white"
                >
                  +1 st
                </button>
              </div>
            </div>

            {/* Vocal Cleaner Toggle & Levels */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() =>
                  setParams((p) => ({
                    ...p,
                    vocalCleaner: { ...p.vocalCleaner, enabled: !p.vocalCleaner.enabled },
                  }))
                }
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  params.vocalCleaner.enabled
                    ? 'border-fuchsia-400/50 bg-fuchsia-500/20 text-fuchsia-200'
                    : 'border-white/[0.09] bg-white/[0.03] text-white/55 hover:text-white'
                }`}
              >
                <Sparkles size={12} />
                Oczyszczanie wokalu: {params.vocalCleaner.enabled ? 'WŁ.' : 'WYŁ.'}
              </button>

              {params.vocalCleaner.enabled && (
                <div className="flex items-center gap-1">
                  {CLEANER_LEVELS.map((lvl) => (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() =>
                        setParams((p) => ({
                          ...p,
                          vocalCleaner: { ...p.vocalCleaner, level: lvl.id },
                        }))
                      }
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                        params.vocalCleaner.level === lvl.id
                          ? 'bg-white text-black font-semibold'
                          : 'bg-white/[0.06] text-white/65 hover:text-white'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* DECK B: INSTRUMENTAL */}
        <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                <Music size={16} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Deck B · Bit (Instrumental)
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">{instInfo.sourceLabel}</div>
              </div>
            </div>

            {instTrack && !instInfo.usedStem && (
              <button
                type="button"
                disabled={separatingDeck !== null}
                onClick={() => void handleQuickSeparate('inst')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-200 transition whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                {separatingDeck === 'inst' ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />}
                Wyizoluj Bit AI
              </button>
            )}
          </div>

          {/* Track Picker B */}
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/[0.06] border border-white/[0.08] shrink-0">
              <TrackCover track={instTrack} iconSize={18} className="w-full h-full object-cover" />
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <input
                type="text"
                value={instSearch}
                onChange={(e) => setInstSearch(e.target.value)}
                placeholder="Filtruj listę bitów..."
                className="w-full px-2.5 py-1 rounded-lg bg-black/30 border border-white/[0.08] text-xs text-white placeholder:text-white/35 outline-none focus:border-sky-400/60"
              />
              <select
                value={instTrackId}
                onChange={(e) => {
                  setBpmAutoMatched(false);
                  setInstTrackId(e.target.value);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0d1018] border border-white/[0.1] text-xs text-white outline-none focus:border-sky-400/60"
              >
                {filteredInstTracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} — {t.artist} {t.bpm ? `(${t.bpm} BPM)` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {instInfo.error && (
            <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-400/25 rounded-lg px-3 py-2">
              {instInfo.error}
            </div>
          )}

          {/* Deck B Controls */}
          <div className="space-y-3 pt-1 border-t border-white/[0.07]">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--text-secondary)]">Głośność bitu</span>
              <div className="flex items-center gap-2 flex-1 max-w-[240px]">
                <button
                  type="button"
                  onClick={() =>
                    setParams((p) => ({ ...p, instDeck: { ...p.instDeck, muted: !p.instDeck.muted } }))
                  }
                  className="p-1 rounded hover:bg-white/[0.08] text-white/70 hover:text-white"
                >
                  {params.instDeck.muted ? <VolumeX size={14} className="text-rose-400" /> : <Volume2 size={14} />}
                </button>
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
                  className="vault-slider flex-1"
                />
                <span className="text-[11px] font-mono tabular-nums w-10 text-right text-white/75">
                  {Math.round(params.instDeck.gain * 100)}%
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--text-secondary)]">
                Tempo / Rate {instTrack?.bpm ? `(${Math.round(instTrack.bpm * params.instDeck.rate)} BPM)` : ''}
              </span>
              <div className="flex items-center gap-2 flex-1 max-w-[240px]">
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
                  className="vault-slider flex-1"
                />
                <span className="text-[11px] font-mono tabular-nums w-12 text-right text-white/75">
                  {(params.instDeck.rate * 100).toFixed(1)}%
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--text-secondary)]">Transpozycja (Pitch)</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPitchShift('inst', instSemitones - 1)}
                  className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-xs font-mono text-white"
                >
                  -1 st
                </button>
                <span className="w-14 text-center text-xs font-mono tabular-nums text-white">
                  {instSemitones > 0 ? `+${instSemitones}` : instSemitones} st
                </span>
                <button
                  type="button"
                  onClick={() => applyPitchShift('inst', instSemitones + 1)}
                  className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-xs font-mono text-white"
                >
                  +1 st
                </button>
              </div>
            </div>

            {/* Instrumental Filter (High-Cut to make room for vocals) */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
              <span className="text-xs text-[var(--text-secondary)]">Low-Pass bitu (miejsce na wokal)</span>
              <div className="flex items-center gap-2 flex-1 max-w-[240px]">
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
                  className="vault-slider flex-1"
                />
                <span className="text-[11px] font-mono tabular-nums w-14 text-right text-white/75">
                  {(params.instDeck.lowpassHz / 1000).toFixed(1)} kHz
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Center Sync & Master Transport Panel */}
      <section className="rounded-2xl border border-white/[0.09] bg-white/[0.03] p-5 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-center">
          {/* Beat-Grid Millisecond Offset Nudger */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)] font-medium">Przesunięcie wokalu (Offset)</span>
              <span className="font-mono tabular-nums text-white font-semibold">
                {params.vocalOffsetMs > 0 ? `+${params.vocalOffsetMs}` : params.vocalOffsetMs} ms
              </span>
            </div>
            <div className="flex items-center gap-1">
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
                  className="flex-1 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-mono text-white transition"
                >
                  {delta === 0 ? '0 ms' : delta > 0 ? `+${delta}` : `${delta}`}
                </button>
              ))}
            </div>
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

          {/* Center Transport + Auto-BPM */}
          <div className="flex flex-col items-center gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleAutoMatchBpm}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-semibold text-white transition whitespace-nowrap"
              >
                <RefreshCw size={13} />
                Auto-Sync BPM
              </button>

              <button
                type="button"
                disabled={vocalInfo.loading || instInfo.loading || (!vocalTrack && !instTrack)}
                onClick={() => void handleTogglePlay()}
                className="w-11 h-11 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition disabled:opacity-40"
                aria-label={isPlaying ? 'Pauza' : 'Odtwórz Mashup'}
              >
                {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={handleStop}
                className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white flex items-center justify-center transition"
                aria-label="Stop"
              >
                <Square size={14} fill="currentColor" />
              </button>
            </div>

            <div className="w-full flex items-center gap-2">
              <span className="text-[11px] font-mono tabular-nums text-white/60 w-10 text-right">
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
              <span className="text-[11px] font-mono tabular-nums text-white/60 w-10">
                {formatDuration(duration)}
              </span>
            </div>
          </div>

          {/* Master Crossfader & Export */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-fuchsia-300 font-semibold">Wokal</span>
              <span className="text-[11px] text-white/50 flex items-center gap-1">
                <ArrowLeftRight size={11} /> Crossfader
              </span>
              <span className="text-sky-300 font-semibold">Bit</span>
            </div>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.02}
              value={params.crossfader}
              onChange={(e) => setParams((p) => ({ ...p, crossfader: parseFloat(e.target.value) }))}
              className="vault-slider w-full"
            />
            <div className="flex items-center gap-2 pt-1">
              <select
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as AudioExportFormat)}
                className="px-2.5 py-2 rounded-xl bg-[#0d1018] border border-white/[0.12] text-xs font-semibold text-white outline-none"
              >
                <option value="flac">FLAC (Lossless)</option>
                <option value="mp3">MP3 (320 kbps)</option>
                <option value="wav">WAV (16-bit)</option>
              </select>
              <button
                type="button"
                disabled={exportState.busy || (!vocalTrack && !instTrack)}
                onClick={() => void handleExportMashup()}
                className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap disabled:opacity-45"
                style={{ background: 'var(--accent)', color: '#0a0b0f' }}
              >
                {exportState.busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                {exportState.busy ? `${exportState.pct}% · ${exportState.stage}` : 'Eksportuj Mashup'}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
