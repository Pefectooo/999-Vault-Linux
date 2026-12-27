import React, { useEffect } from 'react';
import {
  CloudRain,
  Disc3,
  Flame,
  Power,
  Radio,
  Volume2,
  VolumeX,
  Waves,
  X,
  Car,
  Building2,
} from 'lucide-react';
import {
  AMBIENT_CHANNEL_META,
  AMBIENT_PRESETS,
  useAmbientStore,
} from '../stores/useAmbientStore';
import { useXpStore } from '../stores/useXpStore';
import type { AmbientChannelId } from '../types';

const CHANNEL_ICONS: Record<AmbientChannelId, React.ReactNode> = {
  'midnight-rain': <CloudRain size={15} />,
  'vinyl-crackle': <Disc3 size={15} />,
  'highway-cabin': <Car size={15} />,
  'tape-hiss': <Radio size={15} />,
  fireplace: <Flame size={15} />,
  'city-hum': <Building2 size={15} />,
};

export const AmbientLabModal: React.FC = () => {
  const open = useAmbientStore((s) => s.modalOpen);
  const setModalOpen = useAmbientStore((s) => s.setModalOpen);
  const enabled = useAmbientStore((s) => s.enabled);
  const toggleEnabled = useAmbientStore((s) => s.toggleEnabled);
  const masterVolume = useAmbientStore((s) => s.masterVolume);
  const setMasterVolume = useAmbientStore((s) => s.setMasterVolume);
  const activePresetId = useAmbientStore((s) => s.activePresetId);
  const autoPauseWithMusic = useAmbientStore((s) => s.autoPauseWithMusic);
  const setAutoPauseWithMusic = useAmbientStore((s) => s.setAutoPauseWithMusic);
  const layers = useAmbientStore((s) => s.layers);
  const setChannelVolume = useAmbientStore((s) => s.setChannelVolume);
  const toggleChannelMute = useAmbientStore((s) => s.toggleChannelMute);
  const applyPreset = useAmbientStore((s) => s.applyPreset);

  const ambientMinutes = useXpStore((s) => Math.floor(s.ambientMinutes));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setModalOpen]);

  if (!open) return null;

  const activeLayerCount = Object.values(layers).filter((l) => !l.muted && l.volume > 0.01).length;

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/72 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => setModalOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-white/12 bg-[#0d1018]/96 backdrop-blur-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Waves size={16} style={{ color: 'var(--accent)' }} />
              <h2 className="text-base font-bold text-white tracking-tight">
                Ambient Soundscape Lab
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Real-time procedural Web Audio textures layered smoothly underneath your music · {ambientMinutes} min logged
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleEnabled}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition whitespace-nowrap ${
                enabled
                  ? 'text-[#0a0b0f]'
                  : 'bg-white/[0.08] hover:bg-white/[0.14] text-white'
              }`}
              style={enabled ? { background: 'var(--accent)' } : undefined}
            >
              <Power size={13} />
              <span>{enabled ? 'Active' : 'Turn On'}</span>
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[var(--text-secondary)] hover:text-white transition"
              aria-label="Close Ambient Lab"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 max-h-[78vh] overflow-y-auto">
          {/* Curated Presets */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80">Curated Soundscape Presets</span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                {activeLayerCount} / 6 active layers
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {AMBIENT_PRESETS.map((preset) => {
                const selected = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className={`text-left px-3 py-2.5 rounded-xl border transition ${
                      selected
                        ? 'bg-white/[0.1] border-white/25 text-white'
                        : 'bg-white/[0.03] border-white/[0.07] text-[var(--text-secondary)] hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <div
                      className="text-xs font-semibold truncate"
                      style={selected ? { color: preset.accent } : undefined}
                    >
                      {preset.name}
                    </div>
                    <div className="text-[10.5px] text-[var(--text-muted)] line-clamp-2 mt-1 leading-snug">
                      {preset.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Master & Sync Bar */}
          <section className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 rounded-xl bg-white/[0.035] border border-white/[0.08]">
            <div className="flex items-center gap-3 flex-1 min-w-[220px]">
              <Volume2 size={15} className="text-[var(--text-secondary)] shrink-0" />
              <div className="flex-1">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-semibold text-white">Master Ambient Output</span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                    {Math.round(masterVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(masterVolume * 100)}
                  onChange={(e) => setMasterVolume(Number(e.target.value) / 100)}
                  className="w-full accent-[var(--accent)] cursor-pointer"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoPauseWithMusic}
                onChange={(e) => setAutoPauseWithMusic(e.target.checked)}
                className="rounded accent-[var(--accent)]"
              />
              <span>Auto-pause when music pauses</span>
            </label>
          </section>

          {/* 6 Independent Procedural Channels */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80">Atmospheric Channels</span>
              <span className="text-[11px] text-[var(--text-muted)]">
                Synced with Sleep Timer smooth fade-out
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {AMBIENT_CHANNEL_META.map((meta) => {
                const layer = layers[meta.id];
                const pct = Math.round((layer?.volume ?? 0) * 100);
                const muted = Boolean(layer?.muted);
                return (
                  <div
                    key={meta.id}
                    className="px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span style={{ color: pct > 0 && !muted ? meta.accent : 'rgba(255,255,255,0.4)' }}>
                          {CHANNEL_ICONS[meta.id]}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{meta.label}</div>
                          <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                            {meta.subtitle}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] w-8 text-right">
                          {muted ? 'OFF' : `${pct}%`}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleChannelMute(meta.id)}
                          className={`p-1.5 rounded-lg transition ${
                            muted
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-white/[0.06] hover:bg-white/[0.12] text-[var(--text-secondary)] hover:text-white'
                          }`}
                          title={muted ? `Unmute ${meta.label}` : `Mute ${meta.label}`}
                        >
                          {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                        </button>
                      </div>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={pct}
                      onChange={(e) => setChannelVolume(meta.id, Number(e.target.value) / 100)}
                      className="w-full cursor-pointer"
                      style={{ accentColor: meta.accent }}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
