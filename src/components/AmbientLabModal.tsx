import React, { useEffect, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Building2,
  Car,
  CassetteTape,
  CloudLightning,
  CloudRain,
  Disc3,
  Flame,
  Headphones,
  Power,
  Radio,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { ambientSoundscapeEngine } from '../audio/AmbientSoundscapeEngine';
import { createZeroAmbientVolumes } from '../audio/ambientPresets';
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
  'distant-thunder': <CloudLightning size={15} />,
  'night-waves': <Waves size={15} />,
  'wind-trees': <Wind size={15} />,
  'cassette-flutter': <CassetteTape size={15} />,
};

function formatPanLabel(pan: number): string {
  if (Math.abs(pan) < 0.05) return 'C';
  const pct = Math.round(Math.abs(pan) * 100);
  return pan < 0 ? `L ${pct}` : `R ${pct}`;
}

export const AmbientLabModal: React.FC = () => {
  const open = useAmbientStore((s) => s.modalOpen);
  const setModalOpen = useAmbientStore((s) => s.setModalOpen);
  const enabled = useAmbientStore((s) => s.enabled);
  const toggleEnabled = useAmbientStore((s) => s.toggleEnabled);
  const masterVolume = useAmbientStore((s) => s.masterVolume);
  const setMasterVolume = useAmbientStore((s) => s.setMasterVolume);
  const loudnessBoost = useAmbientStore((s) => s.loudnessBoost);
  const setLoudnessBoost = useAmbientStore((s) => s.setLoudnessBoost);
  const activity = useAmbientStore((s) => s.activity);
  const setActivity = useAmbientStore((s) => s.setActivity);
  const space = useAmbientStore((s) => s.space);
  const setSpace = useAmbientStore((s) => s.setSpace);
  const mixPocket = useAmbientStore((s) => s.mixPocket);
  const setMixPocket = useAmbientStore((s) => s.setMixPocket);
  const activePresetId = useAmbientStore((s) => s.activePresetId);
  const autoPauseWithMusic = useAmbientStore((s) => s.autoPauseWithMusic);
  const setPlayWhilePaused = useAmbientStore((s) => s.setPlayWhilePaused);
  const layers = useAmbientStore((s) => s.layers);
  const customPresets = useAmbientStore((s) => s.customPresets);
  const setChannelVolume = useAmbientStore((s) => s.setChannelVolume);
  const toggleChannelMute = useAmbientStore((s) => s.toggleChannelMute);
  const toggleChannelSolo = useAmbientStore((s) => s.toggleChannelSolo);
  const applyPreset = useAmbientStore((s) => s.applyPreset);
  const saveCustomPreset = useAmbientStore((s) => s.saveCustomPreset);
  const deleteCustomPreset = useAmbientStore((s) => s.deleteCustomPreset);
  const triggerThunderCrack = useAmbientStore((s) => s.triggerThunderCrack);

  const ambientMinutes = useXpStore((s) => Math.floor(s.ambientMinutes));

  const [rmsLevel, setRmsLevel] = useState(0);
  const [pulses, setPulses] = useState<Record<AmbientChannelId, number>>(() =>
    createZeroAmbientVolumes()
  );
  const [presetNameInput, setPresetNameInput] = useState('');
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setModalOpen]);

  useEffect(() => {
    if (!open || !enabled) {
      setRmsLevel(0);
      setPulses(createZeroAmbientVolumes());
      return;
    }
    const id = window.setInterval(() => {
      setRmsLevel(ambientSoundscapeEngine.getMasterRmsLevel());
      setPulses(ambientSoundscapeEngine.getChannelPulses());
    }, 75);
    return () => window.clearInterval(id);
  }, [open, enabled]);

  useEffect(() => {
    if (!saveFeedback) return;
    const id = window.setTimeout(() => setSaveFeedback(null), 2200);
    return () => window.clearTimeout(id);
  }, [saveFeedback]);

  if (!open) return null;

  const anySolo = Object.values(layers).some((l) => Boolean(l.solo));
  const activeLayerCount = Object.values(layers).filter(
    (l) => !l.muted && l.volume > 0.01 && (!anySolo || Boolean(l.solo))
  ).length;
  const playWhilePaused = !autoPauseWithMusic;

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetNameInput.trim();
    if (!trimmed) {
      setSaveFeedback('Enter a name first.');
      return;
    }
    const saved = saveCustomPreset(trimmed);
    if (!saved) {
      setSaveFeedback('Raise at least one channel above 0% (max 24 presets).');
      return;
    }
    setPresetNameInput('');
    setSaveFeedback(`Saved "${saved.name}"`);
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/72 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => setModalOpen(false)}
    >
      <div
        className="w-full max-w-4xl rounded-2xl border border-white/12 bg-[#0d1018]/96 backdrop-blur-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <Waves size={16} style={{ color: 'var(--accent)' }} />
              <h2 className="text-base font-bold text-white tracking-tight">
                Ambient Soundscape Lab
              </h2>
              <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] text-[10.5px] font-mono tabular-nums text-[var(--text-secondary)]">
                {activeLayerCount} / {AMBIENT_CHANNEL_META.length} active
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Calibrated stereo procedural soundscapes with evolving weather, tape & studio events ·{' '}
              {ambientMinutes} min logged
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleEnabled}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition whitespace-nowrap ${
                enabled
                  ? 'text-[#0a0b0f] shadow-[0_0_18px_rgba(245,158,11,0.35)]'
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

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Curated & Custom Presets */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white/85">
                Soundscape Presets ({AMBIENT_PRESETS.length} Curated
                {customPresets.length > 0 ? ` · ${customPresets.length} Custom` : ''})
              </span>

              <form onSubmit={handleSavePreset} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  maxLength={36}
                  placeholder="Save current mix as..."
                  className="w-44 sm:w-52 px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/[0.1] text-xs text-white placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]/60"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-xs font-medium text-white transition whitespace-nowrap"
                >
                  <BookmarkPlus size={12} />
                  <span>Save</span>
                </button>
              </form>
            </div>

            {saveFeedback && (
              <div className="text-[11px] text-amber-300 font-medium">{saveFeedback}</div>
            )}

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
                    <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                      {preset.tags}
                    </div>
                    <div className="text-[10.5px] text-white/55 line-clamp-2 mt-1 leading-snug">
                      {preset.description}
                    </div>
                  </button>
                );
              })}

              {customPresets.map((preset) => {
                const selected = activePresetId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className={`relative group rounded-xl border transition ${
                      selected
                        ? 'bg-amber-500/12 border-amber-400/45 text-white'
                        : 'bg-white/[0.03] border-white/[0.08] text-[var(--text-secondary)] hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => applyPreset(preset.id)}
                      className="w-full h-full text-left px-3 py-2.5 pr-7"
                    >
                      <div className="text-xs font-semibold truncate text-amber-200">
                        {preset.name}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                        Custom mix · {Math.round(preset.masterVolume * 100)}%
                      </div>
                      <div className="text-[10px] text-white/50 mt-1">
                        Act {Math.round(preset.activity * 100)}% · Spc{' '}
                        {Math.round(preset.space * 100)}%
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteCustomPreset(preset.id);
                      }}
                      className="absolute top-2 right-2 p-1 rounded-md text-white/40 hover:text-rose-300 hover:bg-rose-500/15 transition"
                      title={`Delete "${preset.name}"`}
                      aria-label={`Delete custom preset ${preset.name}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Macro Rack: Master Level + Boost + Bus Meter + Activity + Space + Toggles */}
          <section className="rounded-xl bg-white/[0.035] border border-white/[0.08] p-4 space-y-3.5">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              {/* Master Output & Boost */}
              <div className="md:col-span-6 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                    <Volume2 size={14} className="text-[var(--accent)]" />
                    Master Bed Level
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setLoudnessBoost(!loudnessBoost)}
                      aria-pressed={loudnessBoost}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border transition ${
                        loudnessBoost
                          ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                          : 'bg-white/[0.05] border-white/[0.1] text-[var(--text-muted)] hover:text-white'
                      }`}
                      title="Add +6 dB bus boost (protected by soft ceiling limiter at -1 dBFS)"
                    >
                      +6 dB Boost
                    </button>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)] w-9 text-right">
                      {Math.round(masterVolume * 100)}%
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(masterVolume * 100)}
                  onChange={(e) => setMasterVolume(Number(e.target.value) / 100)}
                  aria-label="Master Bed Level"
                  className="w-full h-1.5 accent-[var(--accent)] cursor-pointer"
                />
                {/* Live Stereo Bus RMS Meter */}
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] shrink-0">
                    Bus RMS
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-black/45 border border-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-[width] duration-75"
                      style={{
                        width: `${enabled ? Math.min(100, Math.max(3, Math.round(rmsLevel * 100))) : 0}%`,
                        background:
                          rmsLevel > 0.84
                            ? 'linear-gradient(90deg, #34d399 0%, #f59e0b 68%, #fb7185 100%)'
                            : 'linear-gradient(90deg, #34d399 0%, #f59e0b 100%)',
                      }}
                    />
                  </div>
                  <span className="text-[10px] font-mono tabular-nums text-[var(--text-muted)] w-8 text-right">
                    {enabled ? `${Math.round(rmsLevel * 100)}%` : '0%'}
                  </span>
                </div>
              </div>

              {/* Activity & Space Macro Sliders */}
              <div className="md:col-span-6 grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-white/90">
                      <Activity size={13} className="text-sky-300" />
                      Activity
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[var(--text-secondary)]">
                      {Math.round(activity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(activity * 100)}
                    onChange={(e) => setActivity(Number(e.target.value) / 100)}
                    aria-label="Activity and Motion"
                    className="w-full h-1.5 accent-sky-400 cursor-pointer"
                  />
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Drops, snaps, thunder & motion
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-white/90">
                      <Sparkles size={13} className="text-violet-300" />
                      Space
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[var(--text-secondary)]">
                      {Math.round(space * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(space * 100)}
                    onChange={(e) => setSpace(Number(e.target.value) / 100)}
                    aria-label="Stereo Width and Space"
                    className="w-full h-1.5 accent-violet-400 cursor-pointer"
                  />
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Stereo width & acoustic room air
                  </div>
                </div>
              </div>
            </div>

            {/* Secondary Toggles Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-white/[0.06]">
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={playWhilePaused}
                    onChange={(e) => setPlayWhilePaused(e.target.checked)}
                    className="rounded accent-[var(--accent)]"
                  />
                  <Headphones size={13} className="text-emerald-300" />
                  <span>Play while music is paused</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={mixPocket}
                    onChange={(e) => setMixPocket(e.target.checked)}
                    className="rounded accent-[var(--accent)]"
                  />
                  <span>Mix Pocket (carve 1.4 kHz for vocals)</span>
                </label>
              </div>

              <span className="text-[10.5px] text-[var(--text-muted)]">
                Soft limiter active · Peak ceiling -1 dBFS
              </span>
            </div>
          </section>

          {/* 10 Independent Procedural Stereo Channels */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/85">
                {AMBIENT_CHANNEL_META.length} Atmospheric Stereo Channels
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                Synced with Sleep Timer smooth fade-out · {anySolo ? 'Solo mode active' : 'All buses open'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {AMBIENT_CHANNEL_META.map((meta) => {
                const layer = layers[meta.id];
                const pct = Math.round((layer?.volume ?? 0) * 100);
                const muted = Boolean(layer?.muted);
                const solo = Boolean(layer?.solo);
                const suppressedBySolo = anySolo && !solo;
                const isAudible = enabled && !muted && !suppressedBySolo && pct > 0;
                const pulse = isAudible ? Math.max(0, Math.min(1, pulses[meta.id] ?? 0)) : 0;

                return (
                  <div
                    key={meta.id}
                    className={`px-4 py-3 rounded-xl border space-y-2.5 transition ${
                      suppressedBySolo || muted
                        ? 'bg-white/[0.018] border-white/[0.05] opacity-65'
                        : solo
                          ? 'bg-amber-500/[0.07] border-amber-400/35'
                          : 'bg-white/[0.03] border-white/[0.07]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          style={{
                            color:
                              pct > 0 && !muted && !suppressedBySolo
                                ? meta.accent
                                : 'rgba(255,255,255,0.4)',
                          }}
                        >
                          {CHANNEL_ICONS[meta.id]}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-white truncate">
                              {meta.label}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[9.5px] font-mono text-[var(--text-muted)] shrink-0">
                              {formatPanLabel(meta.defaultPan)}
                            </span>
                            {/* Live procedural event pulse indicator */}
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0 transition-opacity duration-150"
                              style={{
                                backgroundColor: meta.accent,
                                opacity: isAudible ? 0.2 + pulse * 0.8 : 0.12,
                                boxShadow:
                                  pulse > 0.35 ? `0 0 8px ${meta.accent}` : 'none',
                              }}
                              title="Live procedural event pulse"
                            />
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                            {meta.subtitle}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {meta.id === 'distant-thunder' && (
                          <button
                            type="button"
                            onClick={triggerThunderCrack}
                            className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/35 text-[10px] font-semibold text-violet-200 transition"
                            title="Audition a distant thunder roll right now"
                          >
                            <Zap size={10} />
                            <span>Crack</span>
                          </button>
                        )}

                        <span className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] w-8 text-right">
                          {muted ? 'OFF' : `${pct}%`}
                        </span>

                        <button
                          type="button"
                          onClick={() => toggleChannelSolo(meta.id)}
                          aria-pressed={solo}
                          className={`w-6 h-6 rounded-lg text-[10px] font-bold transition ${
                            solo
                              ? 'bg-amber-400 text-[#0a0b0f]'
                              : 'bg-white/[0.06] hover:bg-white/[0.12] text-[var(--text-secondary)] hover:text-white'
                          }`}
                          title={solo ? `Unsolo ${meta.label}` : `Solo ${meta.label}`}
                        >
                          S
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleChannelMute(meta.id)}
                          aria-pressed={muted}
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

                    <div className="space-y-1">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={pct}
                        onChange={(e) => setChannelVolume(meta.id, Number(e.target.value) / 100)}
                        aria-label={`${meta.label} Volume`}
                        className="w-full cursor-pointer"
                        style={{ accentColor: meta.accent }}
                      />
                      {/* Micro event activity pulse bar */}
                      <div className="h-0.5 w-full rounded-full bg-white/[0.05] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-[width] duration-100"
                          style={{
                            width: `${isAudible ? Math.round(Math.max(4, pulse * 100)) : 0}%`,
                            backgroundColor: meta.accent,
                            opacity: 0.75,
                          }}
                        />
                      </div>
                    </div>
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
