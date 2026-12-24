import React, { useEffect, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, Maximize2, Waves, Disc3 } from 'lucide-react';
import { vaultApi } from '../utils/vaultBridge';
import { formatDuration } from '../utils/format';
import type { MiniPlayerState } from '../types';

export const MiniPlayer: React.FC = () => {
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
    slowedReverb: false,
    speed: 0.8,
    accent: '#f59e0b',
  });

  useEffect(() => {
    return vaultApi.mini.onState((raw) => {
      if (raw && typeof raw === 'object') {
        setState(raw as MiniPlayerState);
      }
    });
  }, []);

  const progress = state.duration > 0 ? Math.min(100, (state.currentTime / state.duration) * 100) : 0;

  return (
    <div
      className="app-drag w-screen h-screen bg-[#0c0d13] text-white flex flex-col justify-between p-3.5 overflow-hidden select-none border border-white/10"
      style={{
        backgroundImage: state.coverUrl
          ? `linear-gradient(135deg, rgba(10,11,16,0.88), rgba(10,11,16,0.96)), url(${state.coverUrl})`
          : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-14 h-14 rounded-xl overflow-hidden bg-white/[0.08] shrink-0 flex items-center justify-center border border-white/10">
          {state.coverUrl ? (
            <img src={state.coverUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            <Disc3 size={24} className="text-zinc-500" />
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
          <div
            className="text-[11px] truncate mt-1 font-medium"
            style={{ color: state.activeLyric ? state.accent : 'rgba(255,255,255,0.35)' }}
          >
            {state.activeLyric || '♪ 999 Vault Mini-Player'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void vaultApi.mini.restoreMain()}
          className="app-no-drag p-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-zinc-300 hover:text-white shrink-0"
          title="Restore main window"
        >
          <Maximize2 size={13} />
        </button>
      </div>

      {/* Controls */}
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
          <div className="h-full rounded-full transition-all duration-100" style={{ width: `${progress}%`, background: state.accent }} />
        </div>

        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
            {formatDuration(state.currentTime)} / {formatDuration(state.duration)}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => vaultApi.mini.sendCommand({ type: 'prev' })}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white"
            >
              <SkipBack size={14} fill="currentColor" />
            </button>
            <button
              type="button"
              onClick={() => vaultApi.mini.sendCommand({ type: 'playPause' })}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#0a0b0e]"
              style={{ background: state.accent }}
            >
              {state.isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" className="ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => vaultApi.mini.sendCommand({ type: 'next' })}
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white"
            >
              <SkipForward size={14} fill="currentColor" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => vaultApi.mini.sendCommand({ type: 'toggleSlowed' })}
            className={`px-2 py-1 rounded-lg text-[10px] font-semibold flex items-center gap-1 border transition ${
              state.slowedReverb ? 'border-white/30 text-white' : 'border-transparent text-zinc-400 hover:text-white'
            }`}
            style={state.slowedReverb ? { background: `${state.accent}33`, color: state.accent } : undefined}
            title="Toggle Slowed + Reverb"
          >
            <Waves size={11} />
            <span>{state.slowedReverb ? `${state.speed.toFixed(2)}x` : 'S+R'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
