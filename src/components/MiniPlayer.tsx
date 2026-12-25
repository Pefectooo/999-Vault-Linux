import React, { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Maximize2,
  Waves,
  Disc3,
  Star,
  Mic2,
  AlignLeft,
  Square,
} from 'lucide-react';
import { vaultApi } from '../utils/vaultBridge';
import { formatDuration } from '../utils/format';
import type { MiniPlayerState } from '../types';

export const MiniPlayer: React.FC = () => {
  const [showLyrics, setShowLyrics] = useState(true);
  const [state, setState] = useState<MiniPlayerState>({
    trackId: null,
    title: '999 Vault',
    artist: 'Ready to play',
    eraCode: null,
    coverUrl: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    activeLyric: '',
    nextLyric: '',
    slowedReverb: false,
    speed: 0.8,
    accent: '#f59e0b',
    rating: null,
    stemsMode: 'full',
    stemsActive: false,
    stemsAvailable: false,
    stopAfterTrack: false,
  });

  useEffect(() => {
    return vaultApi.mini.onState((raw) => {
      if (raw && typeof raw === 'object') {
        setState(raw as MiniPlayerState);
      }
    });
  }, []);

  const progress = state.duration > 0 ? Math.min(100, (state.currentTime / state.duration) * 100) : 0;

  const stemsLabel = !state.stemsActive
    ? state.stemsAvailable
      ? 'Mix'
      : 'Stems'
    : state.stemsMode === 'acapella'
      ? 'Vocals'
      : state.stemsMode === 'instrumental'
        ? 'Beat'
        : state.stemsMode === 'custom'
          ? 'Custom'
          : 'Mix';

  return (
    <div
      className="app-drag w-screen h-screen bg-[#0c0d13] text-white flex flex-col justify-between p-3.5 overflow-hidden select-none border border-white/10 gap-2"
      style={{
        backgroundImage: state.coverUrl
          ? `linear-gradient(135deg, rgba(10,11,16,0.9), rgba(10,11,16,0.97)), url(${state.coverUrl})`
          : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      {/* Top Track Header + Rating */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-13 h-13 rounded-xl overflow-hidden bg-white/[0.08] shrink-0 flex items-center justify-center border border-white/10">
          {state.coverUrl ? (
            <img src={state.coverUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            <Disc3 size={22} className="text-zinc-500" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-bold truncate">{state.title}</span>
            {state.eraCode && (
              <span
                className="text-[9px] font-bold px-1.5 py-[1px] rounded shrink-0"
                style={{ background: `${state.accent}33`, color: state.accent }}
              >
                {state.eraCode}
              </span>
            )}
          </div>
          <div className="text-[11px] text-zinc-400 truncate">{state.artist}</div>

          {/* Compact 5-Star Rating Row */}
          {state.trackId && (
            <div className="app-no-drag flex items-center gap-0.5 mt-1">
              {[1, 2, 3, 4, 5].map((star) => {
                const active = (state.rating ?? 0) >= star;
                return (
                  <button
                    key={star}
                    type="button"
                    onClick={() => vaultApi.mini.sendCommand({ type: 'setRating', value: star })}
                    className="p-0.5 transition hover:scale-110"
                    title={`Rate ${star} star${star === 1 ? '' : 's'}`}
                  >
                    <Star
                      size={11}
                      fill={active ? state.accent : 'none'}
                      style={{ color: active ? state.accent : 'rgba(255,255,255,0.28)' }}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="app-no-drag flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowLyrics((v) => !v)}
            className={`p-1.5 rounded-lg transition ${
              showLyrics ? 'bg-white/[0.14] text-white' : 'bg-white/[0.06] text-zinc-400 hover:text-white'
            }`}
            title={showLyrics ? 'Hide live lyrics' : 'Show live lyrics'}
          >
            <AlignLeft size={12} />
          </button>
          <button
            type="button"
            onClick={() => void vaultApi.mini.restoreMain()}
            className="p-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-zinc-300 hover:text-white"
            title="Restore main window"
          >
            <Maximize2 size={12} />
          </button>
        </div>
      </div>

      {/* Live Lyrics Strip */}
      {showLyrics && (
        <div className="rounded-lg bg-white/[0.04] border border-white/[0.07] px-2.5 py-1.5 min-h-[38px] flex flex-col justify-center">
          <div
            className="text-[11px] font-semibold truncate leading-tight"
            style={{ color: state.activeLyric ? state.accent : 'rgba(255,255,255,0.4)' }}
          >
            {state.activeLyric || '♪ No synced lyrics for current timestamp'}
          </div>
          {state.nextLyric && (
            <div className="text-[10px] text-zinc-400/80 truncate leading-tight mt-0.5">
              {state.nextLyric}
            </div>
          )}
        </div>
      )}

      {/* Scrubber & Controls */}
      <div className="app-no-drag space-y-2">
        <div
          className="h-1.5 rounded-full bg-white/15 cursor-pointer overflow-hidden"
          onClick={(e) => {
            if (state.duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            vaultApi.mini.sendCommand({ type: 'seek', value: ratio * state.duration });
          }}
        >
          <div
            className="h-full rounded-full transition-all duration-100"
            style={{ width: `${progress}%`, background: state.accent }}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono text-zinc-400 tabular-nums shrink-0">
            {formatDuration(state.currentTime)} / {formatDuration(state.duration)}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => vaultApi.mini.sendCommand({ type: 'prev' })}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white"
              title="Previous"
            >
              <SkipBack size={13} fill="currentColor" />
            </button>
            <button
              type="button"
              onClick={() => vaultApi.mini.sendCommand({ type: 'playPause' })}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#0a0b0e]"
              style={{ background: state.accent }}
              title={state.isPlaying ? 'Pause' : 'Play'}
            >
              {state.isPlaying ? (
                <Pause size={13} fill="currentColor" />
              ) : (
                <Play size={13} fill="currentColor" className="ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => vaultApi.mini.sendCommand({ type: 'next' })}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white"
              title="Next"
            >
              <SkipForward size={13} fill="currentColor" />
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => vaultApi.mini.sendCommand({ type: 'cycleStemsMode' })}
              disabled={!state.trackId}
              className={`px-1.5 py-1 rounded-lg text-[9.5px] font-semibold flex items-center gap-1 border transition disabled:opacity-40 ${
                state.stemsActive && state.stemsMode !== 'full'
                  ? 'border-white/30 text-white'
                  : 'border-transparent text-zinc-400 hover:text-white hover:bg-white/[0.06]'
              }`}
              style={
                state.stemsActive && state.stemsMode !== 'full'
                  ? { background: `${state.accent}33`, color: state.accent }
                  : undefined
              }
              title="Cycle AI Stems: Mix / Vocals / Beat"
            >
              <Mic2 size={10} />
              <span>{stemsLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => vaultApi.mini.sendCommand({ type: 'toggleStopAfter' })}
              className={`p-1 rounded-lg border transition ${
                state.stopAfterTrack
                  ? 'border-amber-400/50 bg-amber-500/20 text-amber-300'
                  : 'border-transparent text-zinc-400 hover:text-white hover:bg-white/[0.06]'
              }`}
              title={state.stopAfterTrack ? 'Cancel Stop After Current Track' : 'Stop After Current Track'}
            >
              <Square size={10} />
            </button>

            <button
              type="button"
              onClick={() => vaultApi.mini.sendCommand({ type: 'toggleSlowed' })}
              className={`px-1.5 py-1 rounded-lg text-[9.5px] font-semibold flex items-center gap-1 border transition ${
                state.slowedReverb
                  ? 'border-white/30 text-white'
                  : 'border-transparent text-zinc-400 hover:text-white hover:bg-white/[0.06]'
              }`}
              style={state.slowedReverb ? { background: `${state.accent}33`, color: state.accent } : undefined}
              title="Toggle Slowed + Reverb"
            >
              <Waves size={10} />
              <span>{state.slowedReverb ? `${state.speed.toFixed(2)}x` : 'S+R'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
