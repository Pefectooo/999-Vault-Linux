import React from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  Heart,
  Info,
  Maximize2,
  ListMusic,
  Sliders,
  SlidersHorizontal,
  Disc3,
  PictureInPicture2,
} from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useEqStore } from '../stores/useEqStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { vaultApi } from '../utils/vaultBridge';
import { getEraAccent } from '../constants/eras';
import { TrackCover } from './TrackCover';
import { WaveformSeekbar } from './WaveformSeekbar';
import { SlowedReverbControl } from './SlowedReverbControl';
import { VocalIsolatorControl } from './VocalIsolatorControl';
import { SleepTimerControl } from './SleepTimerControl';
import { VersionSwitcher } from './VersionSwitcher';
import { getPlayerDockAppearance } from '../utils/dockStyles';

export const PlayerBar: React.FC = () => {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const snippetPreviewActive = usePlayerStore((s) => s.snippetPreviewActive);
  const studioFx = usePlayerStore((s) => s.studioFx);
  const eqEnabled = useEqStore((s) => s.enabled && (s.presetId !== 'flat' || s.concertHallReverb > 0));
  const playerDockStyle = useThemeStore((s) => s.layout.playerDockStyle);

  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const karaokeOpen = useUIStore((s) => s.karaokeOpen);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const cinemaOpen = useUIStore((s) => s.cinemaOpen);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);
  const setStudioFxOpen = useUIStore((s) => s.setStudioFxOpen);
  const queueOpen = useUIStore((s) => s.queueOpen);
  const setQueueOpen = useUIStore((s) => s.setQueueOpen);
  const setEqModalOpen = useUIStore((s) => s.setEqModalOpen);
  const setMiniPlayerOpen = useUIStore((s) => s.setMiniPlayerOpen);
  const pushToast = useUIStore((s) => s.pushToast);
  const pushHudToast = useUIStore((s) => s.pushHudToast);

  const studioFxActive =
    studioFx.spatial8DEnabled ||
    studioFx.nightcoreEnabled ||
    studioFx.lofiEnabled;

  const eraAccent = getEraAccent(track?.eraCode);
  const dock = getPlayerDockAppearance(playerDockStyle, false);
  const ultraSlim = dock.isUltraSlim;
  const edgePct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;

  const handleToggleMini = async () => {
    const opened = await vaultApi.mini.toggle();
    if (opened) {
      setMiniPlayerOpen(true);
    } else if (!vaultApi.isElectron) {
      pushToast('Mini-player', 'Floating always-on-top mini-player is active in the Linux desktop Electron app.', 'info');
    } else {
      setMiniPlayerOpen(false);
    }
  };

  return (
    <div className={`shrink-0 z-20 ${dock.outerClassName}`}>
      <footer
        className={`theme-surface grid grid-cols-[minmax(0,1fr)_minmax(280px,1.55fr)_minmax(0,1fr)] items-center gap-4 select-none ${dock.dockClassName}`}
        style={dock.dockStyle}
      >
        {dock.isEdgeProgress && (
          <div className="pointer-events-none absolute -top-[1px] inset-x-0 h-[2.5px] bg-white/[0.06] overflow-hidden">
            <div
              className="h-full"
              style={{
                width: `${edgePct}%`,
                background: 'linear-gradient(90deg, var(--accent), var(--accent-secondary))',
                boxShadow: '0 0 10px var(--accent-glow)',
              }}
            />
          </div>
        )}

      {/* Left Zone: Cover, tightly grouped title/artist + Heart/Info + Versions switcher */}
      <div className="flex items-center gap-2.5 min-w-0 justify-self-start w-full">
        <button
          type="button"
          onClick={() => track && openCoverPicker(track.id)}
          className={`relative rounded-xl overflow-hidden bg-white/[0.05] border border-white/[0.08] shrink-0 group transition ${
            ultraSlim ? 'w-10 h-10' : 'w-12 h-12'
          }`}
          style={{ boxShadow: '0 8px 20px -10px rgba(0,0,0,0.72)' }}
          title={track ? 'Change Cover Art (Alternate Covers)' : 'No track loaded'}
        >
          <TrackCover
            track={track}
            iconSize={18}
            className="w-full h-full object-cover transition duration-300 group-hover:scale-105"
          />
        </button>

        <div className="min-w-0 max-w-full">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate leading-tight">
              {track ? track.title : 'Ready to play'}
            </span>
            {track?.eraCode && !ultraSlim && (
              <span
                className="shrink-0 px-1.5 py-[1px] rounded-md text-[9px] font-bold tracking-wide"
                style={{ background: `${eraAccent}22`, color: eraAccent }}
              >
                {track.eraCode}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
            <span className="text-[11.5px] text-[var(--text-secondary)] truncate leading-tight">
              {snippetPreviewActive
                ? 'Paused for snippet preview...'
                : track
                  ? `${track.artist}${track.projectName ? ` · ${track.projectName}` : ''}`
                  : 'Add a Linux folder to listen'}
            </span>
            {!ultraSlim && <VersionSwitcher track={track} placement="up" align="left" />}
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0 ml-0.5">
          <button
            type="button"
            disabled={!track}
            onClick={() => track && toggleFavorite(track.id)}
            className={`p-1.5 rounded-lg hover:bg-white/[0.08] disabled:opacity-30 transition ${
              track?.isFavorite ? 'text-rose-400' : 'text-[var(--text-muted)] hover:text-rose-300'
            }`}
            title={track?.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
          >
            <Heart size={14} fill={track?.isFavorite ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            disabled={!track}
            onClick={() => track && openSongInfo(track.id)}
            className="hidden sm:flex p-1.5 rounded-lg hover:bg-white/[0.08] text-[var(--text-muted)] hover:text-white disabled:opacity-30 transition"
            title="Song Info, Notes & Snippets (I)"
          >
            <Info size={14} />
          </button>
        </div>
      </div>

      {/* Center Zone (40%): Refined transport + slim precision scrubber */}
      <div className="flex flex-col items-center justify-center gap-1 min-w-0 w-full max-w-[540px] mx-auto">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={() => {
              toggleShuffle();
              const nextShuffle = usePlayerStore.getState().shuffle;
              pushHudToast(nextShuffle ? 'Smart Shuffle ON' : 'Smart Shuffle OFF', nextShuffle ? '50-track anti-repeat' : undefined, nextShuffle ? 'success' : 'info');
            }}
            className="p-1 rounded-lg hover:bg-white/[0.07] transition"
            style={{ color: shuffle ? 'var(--accent)' : 'var(--text-muted)' }}
            title="Smart Shuffle (50-track anti-repeat)"
          >
            <Shuffle size={13.5} />
          </button>

          <button
            type="button"
            onClick={() => void previous()}
            className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.07] transition"
            title="Previous"
          >
            <SkipBack size={16} fill="currentColor" />
          </button>

          <button
            type="button"
            onClick={() => void togglePlayPause()}
            className={`rounded-full flex items-center justify-center transition duration-150 hover:scale-105 active:scale-95 bg-white text-[#0a0b0f] ${
              ultraSlim ? 'w-8 h-8' : 'w-9 h-9'
            }`}
            style={{
              boxShadow: '0 4px 18px -2px rgba(255,255,255,0.22), 0 0 14px -4px var(--accent-glow)',
            }}
            title="Play / Pause (Space)"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" className="ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void next()}
            className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.07] transition"
            title="Next"
          >
            <SkipForward size={16} fill="currentColor" />
          </button>

          <button
            type="button"
            onClick={() => {
              cycleRepeat();
              const nextRepeat = usePlayerStore.getState().repeat;
              const label = nextRepeat === 'one' ? 'Repeat One' : nextRepeat === 'all' ? 'Repeat All' : 'Repeat Off';
              pushHudToast(label, undefined, nextRepeat === 'off' ? 'info' : 'success');
            }}
            className="p-1 rounded-lg hover:bg-white/[0.07] transition"
            style={{ color: repeat !== 'off' ? 'var(--accent)' : 'var(--text-muted)' }}
            title={`Repeat: ${repeat}`}
          >
            {repeat === 'one' ? <Repeat1 size={13.5} /> : <Repeat size={13.5} />}
          </button>
        </div>

        <WaveformSeekbar variant={ultraSlim ? 'slim' : 'default'} />
      </div>

      {/* Right Zone (30%): AI Vocals, S+R pill, Sleep Timer, FX Lab, EQ, Queue, Mini-Player, Fullscreen, Volume */}
      <div className="flex items-center justify-end gap-1 min-w-0">
        <VocalIsolatorControl compact popoverPlacement="up" popoverAlign="right" />
        <SlowedReverbControl compact popoverAlign="right" />
        <SleepTimerControl popoverAlign="right" />

        <button
          type="button"
          onClick={() => setStudioFxOpen(true)}
          className="p-1.5 rounded-lg hover:bg-white/[0.08] transition shrink-0"
          style={{ color: studioFxActive ? 'var(--accent)' : 'var(--text-muted)' }}
          title="Studio FX Lab (8D, Lo-Fi, Nightcore, AI Vocals & WAV Export)"
        >
          <SlidersHorizontal size={14.5} />
        </button>

        <button
          type="button"
          onClick={() => setEqModalOpen(true)}
          className="p-1.5 rounded-lg hover:bg-white/[0.08] transition shrink-0"
          style={{ color: eqEnabled ? 'var(--accent)' : 'var(--text-muted)' }}
          title="10-Band Equalizer & DSP"
        >
          <Sliders size={14.5} />
        </button>

        <button
          type="button"
          onClick={() => setQueueOpen(!queueOpen)}
          className="p-1.5 rounded-lg hover:bg-white/[0.08] transition shrink-0"
          style={{ color: queueOpen ? 'var(--accent)' : 'var(--text-muted)' }}
          title="Playback Queue"
        >
          <ListMusic size={14.5} />
        </button>

        <button
          type="button"
          onClick={() => setCinemaOpen(!cinemaOpen)}
          className="p-1.5 rounded-lg hover:bg-white/[0.08] transition shrink-0"
          style={{ color: cinemaOpen ? 'var(--accent)' : 'var(--text-muted)' }}
          title="Cinema Visualizer Fullscreen (V)"
        >
          <Disc3 size={14.5} />
        </button>

        <button
          type="button"
          onClick={() => void handleToggleMini()}
          className="hidden sm:flex p-1.5 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08] transition shrink-0"
          title="Pop-out Mini-Player"
        >
          <PictureInPicture2 size={14.5} />
        </button>

        <button
          type="button"
          onClick={() => setKaraokeOpen(!karaokeOpen)}
          className="p-1.5 rounded-lg hover:bg-white/[0.08] transition shrink-0"
          style={{ color: karaokeOpen ? 'var(--accent)' : 'var(--text-muted)' }}
          title="Fullscreen Karaoke Mode (F / L)"
        >
          <Maximize2 size={14} />
        </button>

        <div className="hidden lg:flex items-center gap-1.5 ml-1 pl-1.5 border-l border-white/[0.07] shrink-0">
          <button
            type="button"
            onClick={toggleMute}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-white transition"
            title="Mute (M)"
          >
            {muted || volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(e) => setVolume(parseFloat(e.target.value))}
            className="vault-slider w-16 xl:w-20"
            aria-label="Volume"
          />
        </div>
      </div>
      </footer>
    </div>
  );
};
