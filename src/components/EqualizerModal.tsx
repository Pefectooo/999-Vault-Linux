import React, { useState } from 'react';
import { X, RotateCcw, Sliders, Plus, Trash2, Waves } from 'lucide-react';
import { EQ_FREQUENCIES, EQ_PRESETS, TRANSITION_STYLES } from '../audio/AudioEngine';
import { useEqStore } from '../stores/useEqStore';
import { useUIStore } from '../stores/useUIStore';

function formatFreq(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
}

export const EqualizerModal: React.FC = () => {
  const open = useUIStore((s) => s.eqModalOpen);
  const close = () => useUIStore.getState().setEqModalOpen(false);
  const pushToast = useUIStore((s) => s.pushToast);

  const eq = useEqStore();
  const [presetName, setPresetName] = useState('');

  if (!open) return null;

  const width = 580;
  const height = 92;
  const pts = eq.bandsDb.map((db, i) => {
    const x = 18 + (i / (EQ_FREQUENCIES.length - 1)) * (width - 36);
    const y = height / 2 - (db / 12) * (height * 0.4);
    return `${x},${y}`;
  });
  const polyline = pts.join(' ');
  const areaPath = `M 18,${height} L ${pts.join(' L ')} L ${width - 18},${height} Z`;

  const handleSaveCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim()) return;
    const saved = eq.saveCustomPreset(presetName.trim());
    setPresetName('');
    pushToast('EQ Preset Saved', saved.name, 'success');
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="animate-pop-in w-full max-w-4xl max-h-[90vh] flex flex-col vault-panel bg-[#0f1118] border border-white/12 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-3">
            <Sliders size={18} style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-lg font-bold text-white">10-Band Equalizer &amp; DSP Studio</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Preamp → 10-Band EQ → ReplayGain / Limiter → Concert Hall Reverb → Stereo Balance Pan → Analyser
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => eq.setConfig({ enabled: !eq.enabled })}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                eq.enabled ? 'text-[#0a0b0e]' : 'bg-white/10 text-white/60'
              }`}
              style={eq.enabled ? { background: 'var(--accent)' } : undefined}
            >
              {eq.enabled ? 'EQ Active' : 'Bypassed'}
            </button>
            <button
              type="button"
              onClick={eq.resetFlat}
              className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)] hover:text-white"
              title="Reset Flat"
            >
              <RotateCcw size={15} />
            </button>
            <button type="button" onClick={close} className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)]">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Built-in + Custom Presets */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {EQ_PRESETS.map((p) => {
                const active = eq.presetId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => eq.applyPreset(p.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      active ? 'text-[#0a0b0e]' : 'bg-white/[0.04] border-white/10 text-[var(--text-secondary)] hover:text-white'
                    }`}
                    style={active ? { background: 'var(--accent)', borderColor: 'var(--accent)' } : undefined}
                  >
                    {p.name}
                  </button>
                );
              })}
              {eq.customPresets.map((p) => {
                const active = eq.presetId === p.id;
                return (
                  <div key={p.id} className="inline-flex items-center rounded-xl overflow-hidden border border-white/15">
                    <button
                      type="button"
                      onClick={() => eq.applyPreset(p.id)}
                      className={`px-2.5 py-1.5 text-xs font-semibold ${active ? 'text-black' : 'bg-white/[0.06] text-white'}`}
                      style={active ? { background: 'var(--accent)' } : undefined}
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => eq.deleteCustomPreset(p.id)}
                      className="px-1.5 py-1.5 bg-white/[0.04] hover:bg-rose-500/25 text-[var(--text-muted)] hover:text-rose-300"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleSaveCustom} className="flex items-center gap-1.5">
              <input
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Save preset..."
                className="w-32 px-2.5 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                className="p-1.5 rounded-lg bg-white/[0.1] hover:bg-white/[0.18] text-white"
                title="Save custom EQ preset"
              >
                <Plus size={14} />
              </button>
            </form>
          </div>

          {/* Live Curve */}
          <div className="rounded-2xl bg-black/40 border border-white/[0.07] p-3">
            <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[88px] overflow-visible">
              <line x1={18} y1={height / 2} x2={width - 18} y2={height / 2} stroke="rgba(255,255,255,0.12)" strokeDasharray="4 4" />
              <defs>
                <linearGradient id="eqFillUpgrade" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <path d={areaPath} fill="url(#eqFillUpgrade)" />
              <polyline points={polyline} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>

          {/* 10 Vertical Sliders + Preamp */}
          <div className="grid grid-cols-11 gap-1.5 items-end">
            <div className="flex flex-col items-center gap-2 border-r border-white/10 pr-1.5">
              <span className="text-[10px] font-mono text-[var(--accent)] tabular-nums">
                {eq.preampDb > 0 ? `+${eq.preampDb.toFixed(1)}` : eq.preampDb.toFixed(1)}
              </span>
              <div className="h-32 flex items-center justify-center">
                <input
                  type="range" min={-12} max={6} step={0.5} value={eq.preampDb}
                  onChange={(e) => eq.setConfig({ preampDb: parseFloat(e.target.value) })}
                  className="vault-slider w-28 -rotate-90 origin-center"
                  aria-label="Preamp gain"
                />
              </div>
              <span className="text-[10px] font-mono text-[var(--accent)] font-semibold">Pre</span>
            </div>

            {EQ_FREQUENCIES.map((freq, idx) => {
              const db = eq.bandsDb[idx] ?? 0;
              return (
                <div key={freq} className="flex flex-col items-center gap-2">
                  <span className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
                    {db > 0 ? `+${db.toFixed(1)}` : db.toFixed(1)}
                  </span>
                  <div className="h-32 flex items-center justify-center">
                    <input
                      type="range" min={-12} max={12} step={0.5} value={db}
                      onChange={(e) => eq.setBand(idx, parseFloat(e.target.value))}
                      className="vault-slider w-28 -rotate-90 origin-center"
                      aria-label={`${freq} Hz gain`}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">{formatFreq(freq)}</span>
                </div>
              );
            })}
          </div>

          {/* DSP Controls: Reverb, Stereo Pan, ReplayGain */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[var(--border-subtle)]">
            <div className="p-4 rounded-xl bg-white/[0.04] space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)] font-medium">Concert Hall Reverb</span>
                <span className="font-mono text-white">{Math.round(eq.concertHallReverb * 100)}%</span>
              </div>
              <input
                type="range" min={0} max={1} step={0.01} value={eq.concertHallReverb}
                onChange={(e) => eq.setConfig({ concertHallReverb: parseFloat(e.target.value) })}
                className="vault-slider w-full"
              />
            </div>

            <div className="p-4 rounded-xl bg-white/[0.04] space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)] font-medium">Stereo Balance Pan</span>
                <span className="font-mono text-white">
                  {Math.abs(eq.stereoPan) < 0.04 ? 'Center' : eq.stereoPan < 0 ? `${Math.round(-eq.stereoPan * 100)}% L` : `${Math.round(eq.stereoPan * 100)}% R`}
                </span>
              </div>
              <input
                type="range" min={-1} max={1} step={0.02} value={eq.stereoPan}
                onChange={(e) => eq.setConfig({ stereoPan: parseFloat(e.target.value) })}
                className="vault-slider w-full"
              />
              <div className="flex justify-between text-[9.5px] font-mono text-[var(--text-muted)]">
                <span>Left</span>
                <button type="button" onClick={() => eq.setConfig({ stereoPan: 0 })} className="hover:text-white">Center</button>
                <span>Right</span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white/[0.04] flex flex-col justify-between gap-2">
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span className="text-white font-medium">ReplayGain Normalize</span>
                <input
                  type="checkbox"
                  checked={eq.replayGainEnabled}
                  onChange={(e) => eq.setConfig({ replayGainEnabled: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
              </label>
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span className="text-[var(--text-secondary)]">Soft Limiter Protection</span>
                <input
                  type="checkbox"
                  checked={eq.limiterEnabled}
                  onChange={(e) => eq.setConfig({ limiterEnabled: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
              </label>
            </div>
          </div>

          {/* Track-to-Track Transition Engine (All 6 Styles) */}
          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Waves size={15} style={{ color: 'var(--accent)' }} />
                  <span>Track-to-Track Transition Engine</span>
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">Choose how tracks blend or drop into the next song.</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-[var(--text-secondary)]">Transition Length</span>
                <input
                  type="range" min={0} max={12} step={1} value={eq.transitionLengthSec}
                  onChange={(e) => eq.setConfig({ transitionLengthSec: parseInt(e.target.value, 10) })}
                  className="vault-slider w-28"
                />
                <span className="text-xs font-mono text-white w-7 text-right">{eq.transitionLengthSec}s</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {TRANSITION_STYLES.map((st) => {
                const active = eq.transitionStyle === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => eq.setConfig({ transitionStyle: st.id })}
                    className={`p-3 rounded-xl border text-left transition ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-white'
                        : 'border-white/10 bg-white/[0.03] text-[var(--text-secondary)] hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="text-xs font-bold text-white">{st.name}</div>
                    <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">{st.description}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
