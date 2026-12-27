import React, { useEffect, useRef, useState } from 'react';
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
  Scissors,
  MoreHorizontal,
  Square,
  CloudRain,
} from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useEqStore } from '../stores/useEqStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { useAmbientStore } from '../stores/useAmbientStore';
import { getEraAccent } from '../constants/eras';
import { TrackCover } from './TrackCover';
import { WaveformSeekbar } from './WaveformSeekbar';
import { SlowedReverbControl } from './SlowedReverbControl';
import { VocalIsolatorControl } from './VocalIsolatorControl';
import { SleepTimerControl } from './SleepTimerControl';
import { VersionSwitcher } from './VersionSwitcher';
import { VaultTooltip } from './VaultTooltip';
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
  const stopAfterCurrentTrack = usePlayerStore((s) => s.stopAfterCurrentTrack);
  const toggleStopAfterCurrentTrack = usePlayerStore((s) => s.toggleStopAfterCurrentTrack);
  const autoMixEnabled = usePlayerStore((s) => s.autoMixEnabled);
  const autoMixCrossfadeSec = usePlayerStore((s) => s.autoMixCrossfadeSec);
  const toggleAutoMix = usePlayerStore((s) => s.toggleAutoMix);
  const setAutoMixCrossfadeSec = usePlayerStore((s) => s.setAutoMixCrossfadeSec);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const openClipMaker = useUIStore((s) => s.openClipMaker);
  const karaokeOpen = useUIStore((s) => s.karaokeOpen);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const cinemaOpen = useUIStore((s) => s.cinemaOpen);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);
  const setStudioFxOpen = useUIStore((s) => s.setStudioFxOpen);
  const queueOpen = useUIStore((s) => s.queueOpen);
  const setQueueOpen = useUIStore((s) => s.setQueueOpen);
  const setEqModalOpen = useUIStore((s) => s.setEqModalOpen);
  const floatingMiniPlayerOpen = useUIStore((s) => s.floatingMiniPlayerOpen);
  const toggleFloatingMiniPlayer = useUIStore((s) => s.toggleFloatingMiniPlayer);
  const pushHudToast = useUIStore((s) => s.pushHudToast);

  const ambientActive = useAmbientStore((s) => s.enabled);
  const setAmbientModalOpen = useAmbientStore((s) => s.setModalOpen);

  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!toolsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [toolsOpen]);

  const studioFxActive =
    studioFx.spatial8DEnabled ||
    studioFx.nightcoreEnabled ||
    studioFx.lofiEnabled;
  const overflowToolsActive =
    studioFxActive ||
    eqEnabled ||
    cinemaOpen ||
    stopAfterCurrentTrack ||
    autoMixEnabled ||
    ambientActive ||
    sleepTimerMode !== 'off';

  const eraAccent = getEraAccent(track?.eraCode);
  const dock = getPlayerDockAppearance(playerDockStyle, false);
  const ultraSlim = dock.isUltraSlim;
  const edgePct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;

  const handleToggleMini = () => {
    setToolsOpen(false);
    toggleFloatingMiniPlayer();
  };

  return (
    <div className={`shrink-0 z-20 ${dock.outerClassName}`}>
      <footer
        className={`theme-surface grid grid-cols-[minmax(170px,1fr)_minmax(260px,1.45fr)_minmax(220px,1fr)] items-center gap-3 select-none ${dock.dockClassName}`}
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

        {/* Left Zone: Cover, title/artist, Heart & Song Info grouped tightly on the left */}
        <div className="flex items-center gap-2.5 min-w-0 justify-self-start max-w-full">
          <VaultTooltip label={track ? 'Change Cover Art' : 'No track loaded'}>
            <button
              type="button"
              onClick={() => track && openCoverPicker(track.id)}
              className={`relative rounded-xl overflow-hidden bg-white/[0.05] border border-white/[0.08] shrink-0 group transition ${
                ultraSlim ? 'w-10 h-10' : 'w-12 h-12'
              }`}
              style={{ boxShadow: '0 8px 20px -10px rgba(0,0,0,0.72)' }}
              aria-label="Change Cover Art"
            >
              <TrackCover
                track={track}
                iconSize={18}
                className="w-full h-full object-cover transition duration-300 group-hover:scale-105"
              />
            </button>
          </VaultTooltip>

          <div className="min-w-0 max-w-[180px] lg:max-w-[220px] xl:max-w-[260px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate leading-tight">
                {track ? track.title : 'Ready to Play'}
              </span>
              {track?.eraCode && !ultraSlim && (
                <span
                  className="shrink-0 text-[10px] font-bold font-mono tracking-wide"
                  style={{ color: eraAccent }}
                >
                  · {track.eraCode}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
              <span className="text-[11.5px] text-[var(--text-secondary)] truncate leading-tight">
                {snippetPreviewActive
                  ? 'Paused for snippet preview...'
                  : track
                    ? `${track.artist}${track.projectName ? ` · ${track.projectName}` : ''}`
                    : 'Add a local music folder'}
              </span>
              {!ultraSlim && <VersionSwitcher track={track} placement="up" align="left" />}
            </div>
          </div>

          <div className="flex items-center gap-0.5 ml-1 shrink-0">
            <VaultTooltip label={track?.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}>
              <button
                type="button"
                disabled={!track}
                onClick={() => track && toggleFavorite(track.id)}
                className={`h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-white/[0.08] disabled:opacity-30 transition ${
                  track?.isFavorite ? 'text-rose-400' : 'text-[var(--text-muted)] hover:text-rose-300'
                }`}
                aria-label={track?.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
              >
                <Heart size={15} fill={track?.isFavorite ? 'currentColor' : 'none'} />
              </button>
            </VaultTooltip>

            <VaultTooltip label="Track Info, Notes & Snippets" shortcut="I">
              <button
                type="button"
                disabled={!track}
                onClick={() => track && openSongInfo(track.id)}
                className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/[0.08] text-[var(--text-muted)] hover:text-white disabled:opacity-30 transition"
                aria-label="Track Info"
              >
                <Info size={15} />
              </button>
            </VaultTooltip>
          </div>
        </div>

        {/* Center Zone: Transport + Interactive Waveform Seekbar */}
        <div className="flex flex-col items-center justify-center gap-1 min-w-0 w-full max-w-[540px] mx-auto">
          <div className="flex items-center gap-3">
            <VaultTooltip label={shuffle ? 'Smart Shuffle: ON' : 'Smart Shuffle (anti-repeat)'} shortcut="S">
              <button
                type="button"
                onClick={() => {
                  toggleShuffle();
                  const nextShuffle = usePlayerStore.getState().shuffle;
                  pushHudToast(nextShuffle ? 'Smart Shuffle ON' : 'Smart Shuffle OFF', nextShuffle ? '50-track anti-repeat' : undefined, nextShuffle ? 'success' : 'info');
                }}
                className="p-1 rounded-lg hover:bg-white/[0.07] transition"
                style={{ color: shuffle ? 'var(--accent)' : 'var(--text-muted)' }}
                aria-label="Smart Shuffle"
              >
                <Shuffle size={13.5} />
              </button>
            </VaultTooltip>

            <VaultTooltip label="Previous Track" shortcut="Shift+←">
              <button
                type="button"
                onClick={() => void previous()}
                className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.07] transition"
                aria-label="Previous Track"
              >
                <SkipBack size={16} fill="currentColor" />
              </button>
            </VaultTooltip>

            <VaultTooltip label={isPlaying ? 'Pause' : 'Play'} shortcut="Space">
              <button
                type="button"
                onClick={() => void togglePlayPause()}
                className={`rounded-full flex items-center justify-center transition duration-150 hover:scale-105 active:scale-95 bg-white text-[#0a0b0f] ${
                  ultraSlim ? 'w-8 h-8' : 'w-9 h-9'
                }`}
                style={{
                  boxShadow: '0 4px 18px -2px rgba(255,255,255,0.22), 0 0 14px -4px var(--accent-glow)',
                }}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause size={15} fill="currentColor" />
                ) : (
                  <Play size={15} fill="currentColor" className="ml-0.5" />
                )}
              </button>
            </VaultTooltip>

            <VaultTooltip label="Next Track" shortcut="Shift+→">
              <button
                type="button"
                onClick={() => void next()}
                className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.07] transition"
                aria-label="Next Track"
              >
                <SkipForward size={16} fill="currentColor" />
              </button>
            </VaultTooltip>

            <VaultTooltip label={`Repeat: ${repeat === 'one' ? 'One' : repeat === 'all' ? 'All' : 'Off'}`} shortcut="R">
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
                aria-label="Repeat"
              >
                {repeat === 'one' ? <Repeat1 size={13.5} /> : <Repeat size={13.5} />}
              </button>
            </VaultTooltip>
          </div>

          <WaveformSeekbar variant={ultraSlim ? 'slim' : 'default'} />
        </div>

        {/* Right Zone: Uniform h-8 alignment — Vocals, S+R, 3-dots Studio Menu, Mini-Player, Queue, Volume, Fullscreen */}
        <div className="flex items-center justify-end gap-1.5 min-w-0 justify-self-end">
          {stopAfterCurrentTrack && (
            <VaultTooltip label="Stop After Current Track armed — click to cancel">
              <button
                type="button"
                onClick={() => {
                  toggleStopAfterCurrentTrack();
                  pushHudToast('Stop After Track Cleared', undefined, 'info');
                }}
                className="h-8 inline-flex items-center justify-center gap-1 px-2 rounded-lg bg-amber-500/18 border border-amber-400/35 text-[10.5px] font-semibold leading-none text-amber-200 hover:bg-amber-500/28 transition shrink-0"
              >
                <Square size={10} fill="currentColor" />
                <span className="hidden xl:inline">Stop After</span>
              </button>
            </VaultTooltip>
          )}

          <VocalIsolatorControl compact popoverPlacement="up" popoverAlign="right" />
          <SlowedReverbControl compact popoverAlign="right" />

          {/* Always-available 3-dots Studio Tools overflow menu */}
          <div className="relative inline-flex items-center shrink-0" ref={toolsRef}>
            <VaultTooltip label="More Studio Tools (Sleep Timer, Clip, FX, EQ, Visualizer)">
              <button
                type="button"
                onClick={() => setToolsOpen((v) => !v)}
                className={`relative h-8 w-8 inline-flex items-center justify-center rounded-lg transition ${
                  toolsOpen
                    ? 'bg-white/[0.12] text-white'
                    : 'text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08]'
                }`}
                style={overflowToolsActive ? { color: 'var(--accent)' } : undefined}
                aria-label="More Studio Tools"
              >
                <MoreHorizontal size={15} />
                {overflowToolsActive && (
                  <span
                    className="pointer-events-none absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                    style={{ background: 'var(--accent)' }}
                  />
                )}
              </button>
            </VaultTooltip>

            {toolsOpen && (
              <div className="vault-popover absolute right-0 bottom-full mb-2.5 w-64 p-2 z-50 space-y-1 animate-pop-in">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/45">
                  Studio Tools
                </div>
                <button
                  type="button"
                  disabled={!track}
                  onClick={() => {
                    setToolsOpen(false);
                    if (track) openClipMaker(track.id);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-white/85 hover:bg-white/[0.08] disabled:opacity-35 transition"
                >
                  <span className="flex items-center gap-2">
                    <Scissors size={14} /> Cut Audio Clip
                  </span>
                  <kbd className="text-[10px] font-mono text-white/45">C</kbd>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setAmbientModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-white/85 hover:bg-white/[0.08] transition"
                >
                  <span className="flex items-center gap-2">
                    <CloudRain size={14} style={ambientActive ? { color: 'var(--accent)' } : undefined} />
                    Ambient Soundscape Lab
                  </span>
                  {ambientActive && <span className="text-[10px] text-emerald-400 font-semibold">ON</span>}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setStudioFxOpen(true);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-white/85 hover:bg-white/[0.08] transition"
                >
                  <span className="flex items-center gap-2">
                    <SlidersHorizontal size={14} style={studioFxActive ? { color: 'var(--accent)' } : undefined} />
                    Studio FX Lab
                  </span>
                  {studioFxActive ? (
                    <span className="text-[10px] text-emerald-400 font-semibold">ON</span>
                  ) : (
                    <kbd className="text-[10px] font-mono text-white/45">X</kbd>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setEqModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-white/85 hover:bg-white/[0.08] transition"
                >
                  <span className="flex items-center gap-2">
                    <Sliders size={14} style={eqEnabled ? { color: 'var(--accent)' } : undefined} />
                    10-Band Equalizer
                  </span>
                  {eqEnabled && <span className="text-[10px] text-emerald-400 font-semibold">ON</span>}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setCinemaOpen(!cinemaOpen);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-white/85 hover:bg-white/[0.08] transition"
                >
                  <span className="flex items-center gap-2">
                    <Disc3 size={14} style={cinemaOpen ? { color: 'var(--accent)' } : undefined} />
                    Cinema Visualizer
                  </span>
                  <kbd className="text-[10px] font-mono text-white/45">V</kbd>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextArmed = !stopAfterCurrentTrack;
                    toggleStopAfterCurrentTrack();
                    setToolsOpen(false);
                    pushHudToast(
                      nextArmed ? 'Stop After Current Track' : 'Stop After Track Cleared',
                      undefined,
                      'info'
                    );
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-white/85 hover:bg-white/[0.08] transition"
                >
                  <span className="flex items-center gap-2">
                    <Square size={13} style={stopAfterCurrentTrack ? { color: 'var(--accent)' } : undefined} />
                    Stop After Current Track
                  </span>
                  {stopAfterCurrentTrack && <span className="text-[10px] text-amber-300 font-semibold">ON</span>}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextOn = toggleAutoMix();
                    pushHudToast(
                      nextOn ? 'Auto-Mix DJ Enabled' : 'Auto-Mix DJ Off',
                      nextOn ? `${autoMixCrossfadeSec}s harmonic crossfade` : undefined,
                      'info'
                    );
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-white/85 hover:bg-white/[0.08] transition"
                >
                  <span className="flex items-center gap-2">
                    <Disc3 size={13} style={autoMixEnabled ? { color: 'var(--accent)' } : undefined} />
                    Auto-Mix DJ
                  </span>
                  {autoMixEnabled ? (
                    <span className="text-[10px] text-emerald-400 font-semibold font-mono tabular-nums">
                      {autoMixCrossfadeSec}s ON
                    </span>
                  ) : (
                    <span className="text-[10px] text-white/40">OFF</span>
                  )}
                </button>
                {autoMixEnabled && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] text-white/65">
                      <span>DJ Crossfade</span>
                      <span className="font-mono tabular-nums text-white">{autoMixCrossfadeSec}s</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={12}
                      step={1}
                      value={autoMixCrossfadeSec}
                      onChange={(e) => setAutoMixCrossfadeSec(parseInt(e.target.value, 10))}
                      className="vault-slider w-full"
                    />
                  </div>
                )}
                <div className="pt-1 border-t border-white/[0.08] flex items-center justify-between px-2.5 py-1.5">
                  <span className="text-[11px] text-white/60">Sleep Timer</span>
                  <SleepTimerControl popoverAlign="right" />
                </div>
              </div>
            )}
          </div>

          <span className="h-4 w-px bg-white/10 mx-0.5 shrink-0" aria-hidden="true" />

          <VaultTooltip label="Ambient Soundscape Lab">
            <button
              type="button"
              onClick={() => setAmbientModalOpen(true)}
              className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/[0.08] transition shrink-0"
              style={{ color: ambientActive ? 'var(--accent)' : 'var(--text-muted)' }}
              aria-label="Ambient Soundscape Lab"
            >
              <CloudRain size={15} />
            </button>
          </VaultTooltip>

          <VaultTooltip label="Floating Compact Mini-Player">
            <button
              type="button"
              onClick={handleToggleMini}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-white/[0.08] transition shrink-0"
              style={{ color: floatingMiniPlayerOpen ? 'var(--accent)' : 'var(--text-muted)' }}
              aria-label="Floating Compact Mini-Player"
            >
              <PictureInPicture2 size={15} />
            </button>
          </VaultTooltip>

          <VaultTooltip label="Playback Queue" shortcut="Q">
            <button
              type="button"
              onClick={() => setQueueOpen(!queueOpen)}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-white/[0.08] transition shrink-0"
              style={{ color: queueOpen ? 'var(--accent)' : 'var(--text-muted)' }}
              aria-label="Playback Queue"
            >
              <ListMusic size={15} />
            </button>
          </VaultTooltip>

          <span className="hidden md:inline-block h-4 w-px bg-white/10 mx-0.5 shrink-0" aria-hidden="true" />

          {/* Volume Slider */}
          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <VaultTooltip label={muted ? 'Unmute' : 'Mute'} shortcut="M">
              <button
                type="button"
                onClick={toggleMute}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08] transition"
                aria-label={muted ? 'Unmute' : 'Mute'}
              >
                {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
            </VaultTooltip>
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

          {/* Fullscreen Karaoke positioned to the right of the Volume Slider */}
          <VaultTooltip label="Fullscreen Karaoke Mode" shortcut="F">
            <button
              type="button"
              onClick={() => setKaraokeOpen(!karaokeOpen)}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-white/[0.08] transition shrink-0"
              style={{ color: karaokeOpen ? 'var(--accent)' : 'var(--text-muted)' }}
              aria-label="Fullscreen Karaoke"
            >
              <Maximize2 size={15} />
            </button>
          </VaultTooltip>
        </div>
      </footer>
    </div>
  );
};
