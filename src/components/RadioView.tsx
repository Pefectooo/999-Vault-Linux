import React, { useMemo, useRef } from 'react';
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
} from 'lucide-react';
import { ERA_STATIONS, MOOD_STATIONS } from '../constants/eras';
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
  const selectStation = useRadioStore((s) => s.selectStation);
  const deleteCustomStation = useRadioStore((s) => s.deleteCustomStation);
  const resolveStationTracks = useRadioStore((s) => s.resolveStationTracks);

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

  const allStations = useMemo(
    () => [...ERA_STATIONS, ...MOOD_STATIONS, ...customStations],
    [customStations]
  );

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of allStations) {
      map.set(s.id, resolveStationTracks(s, tracks).length);
    }
    return map;
  }, [allStations, tracks, resolveStationTracks]);

  const selectedStation = allStations.find((s) => s.id === selectedStationId) ?? ERA_STATIONS[7]!;
  const matchedTracks = useMemo(
    () => resolveStationTracks(selectedStation, tracks),
    [selectedStation, tracks, resolveStationTracks]
  );

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: matchedTracks.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 56,
    overscan: 8,
  });

  const handleTune = (station: RadioStation, shufflePlay = false) => {
    if (!shufflePlay && activeStationId === station.id && currentTrackId) {
      void togglePlayPause();
      return;
    }
    const queue = resolveStationTracks(station, tracks);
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
            Auto-populated from your local library across all 12 chronological Juice WRLD eras, 8 mood &amp; format stations, and custom rule stations.
          </p>
        </div>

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
        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)] mb-3.5">
          Mood &amp; Format Stations (8)
        </h2>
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
          <div>
            <div className="text-[11px] font-mono uppercase tracking-[0.18em]" style={{ color: selectedStation.accent }}>
              {selectedStation.kind === 'era'
                ? `Era Station · ${selectedStation.dateSpan}`
                : selectedStation.kind === 'custom'
                  ? 'Custom Rule Station'
                  : 'Mood & Vibe Station'}
            </div>
            <h3 className="text-xl font-bold text-white mt-0.5">{selectedStation.name}</h3>
            <p className="text-xs text-white/75 mt-1">{selectedStation.description}</p>
          </div>
          <div className="flex items-center gap-2.5">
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

        {matchedTracks.length === 0 ? (
          <div className="py-10 px-6 text-center text-sm text-[var(--text-muted)]">
            No local tracks matched <strong className="text-[var(--text-secondary)]">{selectedStation.name}</strong> yet.
            Add local folders or run <strong className="text-[var(--text-secondary)]">Auto-Tag Entire Library</strong> in Settings to classify tracks automatically.
          </div>
        ) : (
          <div ref={scrollRef} className="max-h-[380px] overflow-y-auto px-2 py-2">
            <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
              {virtualizer.getVirtualItems().map((row) => {
                const track = matchedTracks[row.index];
                if (!track) return null;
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
                  >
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
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
