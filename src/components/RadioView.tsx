import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Radio,
  Play,
  Pause,
  Shuffle,
  Plus,
  Edit3,
  Trash2,
  Disc3,
  Flame,
  HeartCrack,
  Sparkles,
  Zap,
  Moon,
  HeartOff,
  CloudRain,
  Pill,
  Gauge,
  Compass,
  Crown,
  CloudLightning,
  Car,
  Mic,
  Gem,
  EyeOff,
  Info,
  Loader2,
  RotateCcw,
  Layers,
  ArrowDownWideNarrow,
  ArrowDownAZ,
  RefreshCw,
} from 'lucide-react';
import { ERA_STATIONS, MOOD_STATIONS } from '../constants/eras';
import { isSmartMoodStationId } from '../audio/radioMoodClassifier';
import { useRadioStore } from '../stores/useRadioStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';
import { TrackRow } from './TrackRow';
import type { RadioStation } from '../types';

function renderStationIcon(name: string, size = 18) {
  switch (name) {
    case 'flame': return <Flame size={size} />;
    case 'heart-crack': return <HeartCrack size={size} />;
    case 'sparkles': return <Sparkles size={size} />;
    case 'zap': return <Zap size={size} />;
    case 'moon': return <Moon size={size} />;
    case 'heart-off': return <HeartOff size={size} />;
    case 'cloud-rain': return <CloudRain size={size} />;
    case 'pill': return <Pill size={size} />;
    case 'gauge': return <Gauge size={size} />;
    case 'compass': return <Compass size={size} />;
    case 'crown': return <Crown size={size} />;
    case 'cloud-lightning': return <CloudLightning size={size} />;
    case 'car': return <Car size={size} />;
    case 'mic': return <Mic size={size} />;
    case 'gem': return <Gem size={size} />;
    default: return <Disc3 size={size} />;
  }
}

export const RadioView: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const customStations = useRadioStore((s) => s.customStations);
  const selectedStationId = useRadioStore((s) => s.selectedStationId);
  const overrides = useRadioStore((s) => s.overrides);
  const moodFeaturesByTrackId = useRadioStore((s) => s.moodFeaturesByTrackId);
  const moodScanProgress = useRadioStore((s) => s.moodScanProgress);
  const selectStation = useRadioStore((s) => s.selectStation);
  const deleteCustomStation = useRadioStore((s) => s.deleteCustomStation);
  const scanMoodIndex = useRadioStore((s) => s.scanMoodIndex);
  const setStationSortMode = useRadioStore((s) => s.setStationSortMode);
  const setDedupeVersions = useRadioStore((s) => s.setDedupeVersions);
  const hideTrackInStation = useRadioStore((s) => s.hideTrackInStation);
  const unhideTrackInStation = useRadioStore((s) => s.unhideTrackInStation);
  const resetStationOverrides = useRadioStore((s) => s.resetStationOverrides);
  const resolveStationEntries = useRadioStore((s) => s.resolveStationEntries);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const activeStationId = usePlayerStore((s) => s.activeStationId);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const setShuffle = usePlayerStore((s) => s.setShuffle);

  const openCustomRadioModal = useUIStore((s) => s.openCustomRadioModal);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const pushToast = useUIStore((s) => s.pushToast);

  const [expandedReasonTrackId, setExpandedReasonTrackId] = useState<string | null>(null);
  const [lastHiddenUndo, setLastHiddenUndo] = useState<{ stationId: string; trackId: string; title: string } | null>(
    null
  );

  // Kick off non-blocking background lyric mood analysis whenever Radio opens or library changes
  useEffect(() => {
    if (tracks.length === 0) return;
    void scanMoodIndex(tracks);
  }, [tracks, scanMoodIndex]);

  useEffect(() => {
    setExpandedReasonTrackId(null);
  }, [selectedStationId]);

  const allStations = useMemo(
    () => [...ERA_STATIONS, ...MOOD_STATIONS, ...customStations],
    [customStations]
  );

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of allStations) {
      map.set(s.id, resolveStationEntries(s, tracks).length);
    }
    return map;
  }, [allStations, tracks, overrides, moodFeaturesByTrackId, resolveStationEntries]);

  const selectedStation = allStations.find((s) => s.id === selectedStationId) ?? ERA_STATIONS[7]!;
  const isSmartMoodSelected = isSmartMoodStationId(selectedStation.id);
  const selectedSortMode = overrides.sortByStation?.[selectedStation.id] ?? 'match';
  const dedupeVersions = overrides.dedupeVersions !== false;
  const hiddenCount = overrides.hiddenByStation[selectedStation.id]?.length ?? 0;

  const matchedEntries = useMemo(
    () => resolveStationEntries(selectedStation, tracks),
    [selectedStation, tracks, overrides, moodFeaturesByTrackId, resolveStationEntries]
  );

  const matchedTracks = useMemo(
    () => matchedEntries.map((e) => e.track),
    [matchedEntries]
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: matchedEntries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 56,
    overscan: 8,
  });

  const handleTune = (station: RadioStation, shufflePlay = false) => {
    if (!shufflePlay && activeStationId === station.id && currentTrackId) {
      void togglePlayPause();
      return;
    }
    const queue = resolveStationEntries(station, tracks).map((e) => e.track);
    selectStation(station.id);
    if (queue.length === 0) {
      pushToast('No local matches yet', `Auto-tag tracks or add local music for ${station.shortName}`, 'warning');
      return;
    }
    const startTrack = shufflePlay ? queue[Math.floor(Math.random() * queue.length)]! : queue[0]!;
    setShuffle(shufflePlay);
    void playTrack(startTrack, queue, station.id);
    pushToast(`Tuned to ${station.shortName}`, `${queue.length} matched local tracks`, 'success');
  };

  const handleHideTrack = (station: RadioStation, trackId: string, title: string) => {
    hideTrackInStation(station.id, trackId);
    setLastHiddenUndo({ stationId: station.id, trackId, title });
    pushToast(`Hidden from ${station.shortName}`, `"${title}" won't play on this station.`, 'info');
  };

  const renderCard = (station: RadioStation, idx?: number) => {
    const count = counts.get(station.id) ?? 0;
    const isSelected = selectedStation.id === station.id;
    const isTuned = activeStationId === station.id;

    return (
      <div
        key={station.id}
        role="button"
        tabIndex={0}
        onClick={() => selectStation(station.id)}
        onDoubleClick={() => handleTune(station, false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') selectStation(station.id);
        }}
        className={`group relative overflow-hidden rounded-2xl p-4 border text-left cursor-pointer transition-all hover:-translate-y-0.5 ${
          isSelected ? 'ring-2' : 'hover:border-white/20'
        }`}
        style={{
          background: station.coverUrl
            ? `linear-gradient(160deg, rgba(0,0,0,0.55), rgba(8,9,12,0.92)), url(${station.coverUrl}) center/cover`
            : `linear-gradient(140deg, ${station.gradientFrom}, ${station.gradientTo})`,
          borderColor: isSelected ? `${station.accent}aa` : 'rgba(255,255,255,0.08)',
          boxShadow: isSelected ? `0 10px 30px -10px ${station.accent}66` : undefined,
        }}
      >
        <div className="flex items-start justify-between gap-2 mb-3">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: `${station.accent}26`, color: station.accent }}
          >
            {renderStationIcon(station.icon, 18)}
          </div>
          <div className="flex items-center gap-1.5">
            {idx !== undefined && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/35 text-white/60">
                {String(idx + 1).padStart(2, '0')}
              </span>
            )}
            {isTuned && (
              <span
                className="text-[9px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full"
                style={{ background: station.accent, color: '#090a0d' }}
              >
                LIVE
              </span>
            )}
            {station.custom && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openCustomRadioModal(station);
                  }}
                  className="p-1 rounded-md bg-black/40 text-white/70 hover:text-white opacity-0 group-hover:opacity-100 transition"
                  title="Edit custom station"
                >
                  <Edit3 size={12} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteCustomStation(station.id);
                  }}
                  className="p-1 rounded-md bg-black/40 text-white/70 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition"
                  title="Delete custom station"
                >
                  <Trash2 size={12} />
                </button>
              </>
            )}
          </div>
        </div>

        <div className="font-semibold text-sm text-white leading-snug line-clamp-1">
          {station.shortName}
        </div>
        {station.dateSpan && (
          <div className="text-[11px] font-mono text-white/60 mt-0.5">{station.dateSpan}</div>
        )}
        <div className="text-[11.5px] text-white/65 mt-1.5 line-clamp-2 min-h-[30px]">
          {station.description}
        </div>

        <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-white/10">
          <span className="text-[11px] font-mono text-white/70">
            {count} local {count === 1 ? 'track' : 'tracks'}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleTune(station, false);
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center transition hover:scale-105"
            style={{ background: station.accent, color: '#090a0d' }}
            title={isTuned && isPlaying ? `Pause ${station.shortName}` : `Tune to ${station.shortName}`}
          >
            {isTuned && isPlaying ? (
              <Pause size={13} fill="currentColor" />
            ) : (
              <Play size={13} fill="currentColor" className="ml-0.5" />
            )}
          </button>
        </div>
      </div>
    );
  };

  const indexedLyricCount = Object.keys(moodFeaturesByTrackId).length;
  const isScanning = moodScanProgress?.phase === 'scanning';

  return (
    <div className="h-full overflow-y-auto px-7 pt-6 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-3">
            <Radio size={26} style={{ color: 'var(--accent)' }} />
            <span>Radio Stations</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Lyric-analyzed mood stations, all 12 chronological Juice WRLD eras, format stations, and custom rules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isScanning ? (
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/[0.06] border border-white/[0.1] text-xs text-[var(--text-secondary)] font-mono tabular-nums">
              <Loader2 size={13} className="animate-spin text-[var(--accent)]" />
              <span>
                Analyzing lyrics: {moodScanProgress.scanned.toLocaleString()} /{' '}
                {moodScanProgress.total.toLocaleString()}…
              </span>
            </div>
          ) : (
            indexedLyricCount > 0 && (
              <button
                type="button"
                onClick={() => void scanMoodIndex(tracks, true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-[var(--text-secondary)] hover:text-white transition"
                title="Re-scan local .lrc lyric files for Mood Radio"
              >
                <RefreshCw size={12} />
                <span>{indexedLyricCount.toLocaleString()} lyrics indexed</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => openCustomRadioModal(null)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition hover:brightness-110"
            style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Plus size={15} />
            <span>New Custom Station</span>
          </button>
        </div>
      </div>

      {/* Section 1: ALL 12 Chronological Era Stations */}
      <section className="mb-8">
        <div className="flex items-center justify-between mb-3.5">
          <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
            Chronological Era Timeline (12 Eras)
          </h2>
          <span className="text-xs font-mono text-[var(--text-muted)]">2015 → Present</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {ERA_STATIONS.map((station, idx) => renderCard(station, idx))}
        </div>
      </section>

      {/* Section 2: Mood & Format Stations */}
      <section className="mb-8">
        <div className="flex items-center justify-between mb-3.5">
          <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
            Mood &amp; Format Stations (8)
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            Phrase-aware lyric + vibe classifier with counter-mood veto
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {MOOD_STATIONS.map((station) => renderCard(station))}
        </div>
      </section>

      {/* Section 3: Custom Stations */}
      {customStations.length > 0 && (
        <section className="mb-8">
          <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)] mb-3.5">
            Custom Stations
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {customStations.map((station) => renderCard(station))}
          </div>
        </section>
      )}

      {/* Selected Station Preview */}
      <section className="vault-glass rounded-[var(--radius-ui)] border overflow-hidden">
        <div
          className="px-6 py-5 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)]"
          style={{
            background: `linear-gradient(120deg, ${selectedStation.gradientFrom}cc, rgba(12,13,18,0.85))`,
          }}
        >
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-mono uppercase tracking-[0.18em]" style={{ color: selectedStation.accent }}>
              {selectedStation.kind === 'era'
                ? `Era Station · ${selectedStation.dateSpan}`
                : selectedStation.kind === 'custom'
                  ? 'Custom Rule Station'
                  : isSmartMoodSelected
                    ? 'Lyric-Driven Mood Station'
                    : 'Format & Vault Station'}
            </div>
            <h3 className="text-xl font-bold text-white mt-0.5">{selectedStation.name}</h3>
            <p className="text-xs text-white/75 mt-1">{selectedStation.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleTune(selectedStation, false)}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110"
              style={{ background: selectedStation.accent, color: '#090a0d' }}
            >
              {activeStationId === selectedStation.id && isPlaying ? (
                <>
                  <Pause size={14} fill="currentColor" />
                  <span>Pause ({matchedTracks.length})</span>
                </>
              ) : (
                <>
                  <Play size={14} fill="currentColor" />
                  <span>Tune In ({matchedTracks.length})</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleTune(selectedStation, true)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition"
            >
              <Shuffle size={14} />
              <span>Shuffle Radio</span>
            </button>
          </div>
        </div>

        {/* Smart Mood Controls Bar (Sort, Dedupe, Hidden Overrides Reset) */}
        {isSmartMoodSelected && (
          <div className="px-5 py-2.5 border-b border-white/[0.07] bg-white/[0.02] flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setStationSortMode(selectedStation.id, 'match')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                    selectedSortMode === 'match'
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[var(--text-muted)] hover:text-white'
                  }`}
                >
                  <ArrowDownWideNarrow size={12} />
                  <span>Best Match</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStationSortMode(selectedStation.id, 'az')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                    selectedSortMode === 'az'
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[var(--text-muted)] hover:text-white'
                  }`}
                >
                  <ArrowDownAZ size={12} />
                  <span>A–Z</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setDedupeVersions(!dedupeVersions)}
                aria-pressed={dedupeVersions}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition ${
                  dedupeVersions
                    ? 'bg-white/[0.09] border-white/[0.18] text-white'
                    : 'bg-white/[0.03] border-white/[0.08] text-[var(--text-muted)] hover:text-white'
                }`}
                title="Avoid queuing alternate versions of the same track back-to-back"
              >
                <Layers size={12} />
                <span>Dedupe versions</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {lastHiddenUndo && lastHiddenUndo.stationId === selectedStation.id && (
                <button
                  type="button"
                  onClick={() => {
                    unhideTrackInStation(lastHiddenUndo.stationId, lastHiddenUndo.trackId);
                    setLastHiddenUndo(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 transition"
                >
                  <RotateCcw size={11} />
                  <span>Undo hide "{lastHiddenUndo.title}"</span>
                </button>
              )}

              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    resetStationOverrides(selectedStation.id);
                    setLastHiddenUndo(null);
                    pushToast('Station overrides reset', `Restored ${hiddenCount} hidden track(s).`, 'success');
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] text-[var(--text-secondary)] hover:text-white transition"
                >
                  <RotateCcw size={11} />
                  <span>{hiddenCount} hidden · Reset</span>
                </button>
              )}
            </div>
          </div>
        )}

        {matchedEntries.length === 0 ? (
          <div className="py-10 px-6 text-center text-sm text-[var(--text-muted)]">
            No local tracks matched <strong className="text-[var(--text-secondary)]">{selectedStation.name}</strong> yet.
            Add local folders or sync lyrics in Settings so the mood classifier can analyze your vault.
          </div>
        ) : (
          <div ref={scrollRef} className="max-h-[420px] overflow-y-auto px-2 py-2">
            <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
              {virtualizer.getVirtualItems().map((row) => {
                const entry = matchedEntries[row.index];
                if (!entry) return null;
                const { track, assessment, pinned } = entry;
                const showReason = expandedReasonTrackId === track.id;
                const reasonSummary =
                  assessment && assessment.reasons.length > 0
                    ? assessment.reasons.join(' · ')
                    : 'Matched via track metadata';

                return (
                  <div
                    key={track.id}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${row.size}px`,
                      transform: `translate3d(0, ${row.start}px, 0)`,
                    }}
                    className="flex items-center gap-1.5 pr-1 group/radiorow"
                  >
                    <div className="flex-1 min-w-0">
                      <TrackRow
                        track={track}
                        index={row.index}
                        compact
                        isCurrent={currentTrackId === track.id}
                        isPlaying={isPlaying}
                        onPlay={() => void playOrToggleTrack(track, matchedTracks, selectedStation.id)}
                        onInfo={() => openSongInfo(track.id)}
                        onCoverPicker={() => openCoverPicker(track.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openContextMenu({ track, x: e.clientX, y: e.clientY });
                        }}
                      />
                    </div>

                    {isSmartMoodSelected && assessment && (
                      <div className="relative flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedReasonTrackId(showReason ? null : track.id);
                          }}
                          title={reasonSummary}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-mono tabular-nums transition whitespace-nowrap ${
                            pinned
                              ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                              : assessment.source === 'lyrics'
                                ? 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200 hover:bg-emerald-500/20'
                                : 'bg-white/[0.05] border-white/[0.1] text-[var(--text-muted)] hover:text-white'
                          }`}
                        >
                          <Info size={10} />
                          <span>
                            {pinned
                              ? 'Pinned'
                              : `${assessment.confidencePct}% · ${assessment.source === 'lyrics' ? 'Lyrics' : 'Meta'}`}
                          </span>
                        </button>

                        {showReason && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 bottom-full mb-1.5 z-40 w-72 px-3 py-2 rounded-xl bg-[#0d1018] border border-white/15 shadow-2xl text-[11px] text-white/90 leading-snug"
                          >
                            <div className="font-semibold text-white mb-0.5">
                              Why "{selectedStation.shortName}" ({assessment.confidencePct}%)
                            </div>
                            <div className="text-[var(--text-secondary)]">{reasonSummary}</div>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleHideTrack(selectedStation, track.id, track.title);
                          }}
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.07] hover:border-rose-400/35 text-[var(--text-muted)] hover:text-rose-200 transition opacity-70 group-hover/radiorow:opacity-100"
                          title={`Not this vibe — hide from ${selectedStation.shortName}`}
                          aria-label={`Hide ${track.title} from ${selectedStation.shortName}`}
                        >
                          <EyeOff size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
