import React, { useState } from 'react';
import { X, RotateCcw, Download, Sliders, Radio, Zap, Disc3, Waves, Scissors, Bookmark, Trash2 } from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useEqStore } from '../stores/useEqStore';
import { useStemsStore, formatVocalCleanerLevelLabel } from '../stores/useStemsStore';
import { renderTrackMixToWav } from '../audio/wavExporter';
import { vaultApi } from '../utils/vaultBridge';
import { VocalIsolatorControl } from './VocalIsolatorControl';
import type { AudioExportFormat } from '../types';

interface FxQuickPreset {
  id: string;
  label: string;
  subtitle: string;
  apply: () => void;
}

export const StudioFxModal: React.FC = () => {
  const open = useUIStore((s) => s.studioFxOpen);
  const close = () => useUIStore.getState().setStudioFxOpen(false);
  const pushToast = useUIStore((s) => s.pushToast);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const slowedReverb = usePlayerStore((s) => s.slowedReverb);
  const studioFx = usePlayerStore((s) => s.studioFx);
  const setSlowedReverb = usePlayerStore((s) => s.setSlowedReverb);
  const setStudioFx = usePlayerStore((s) => s.setStudioFx);
  const resetStudioFx = usePlayerStore((s) => s.resetStudioFx);
  const saveCurrentDspToTrack = usePlayerStore((s) => s.saveCurrentDspToTrack);
  const clearTrackDspProfile = usePlayerStore((s) => s.clearTrackDspProfile);
  const eq = useEqStore();

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));

  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportStage, setExportStage] = useState('');
  const [exportFormat, setExportFormat] = useState<AudioExportFormat>('flac');
  const [exportSource, setExportSource] = useState<'mix' | 'clean-vocal' | 'instrumental'>('mix');

  const stemsActive = useStemsStore((s) => s.stemsActive);
  const activeTrackId = useStemsStore((s) => s.activeTrackId);
  const activePerformanceMode = useStemsStore((s) => s.activePerformanceMode);
  const readyByTrackId = useStemsStore((s) => s.readyByTrackId);
  const variantsByTrackId = useStemsStore((s) => s.variantsByTrackId);
  const stemsMode = useStemsStore((s) => s.mode);
  const stemsVocalLevel = useStemsStore((s) => s.vocalLevel);
  const stemsInstLevel = useStemsStore((s) => s.instLevel);
  const vocalCleaner = useStemsStore((s) => s.vocalCleaner);

  if (!open) return null;

  const trackStemEntry = track
    ? (stemsActive && activeTrackId === track.id && activePerformanceMode
        ? variantsByTrackId[track.id]?.[activePerformanceMode]
        : undefined) ?? readyByTrackId[track.id]
    : undefined;
  const hasCachedStems = Boolean(trackStemEntry);

  const activeCount = [
    slowedReverb.enabled,
    studioFx.nightcoreEnabled,
    studioFx.spatial8DEnabled,
    studioFx.lofiEnabled,
    stemsActive && (stemsMode !== 'full' || stemsVocalLevel < 0.99 || vocalCleaner.enabled),
  ].filter(Boolean).length;

  const presets: FxQuickPreset[] = [
    {
      id: 'clean',
      label: 'Studio Clean',
      subtitle: 'Bypass all FX',
      apply: () => resetStudioFx(),
    },
    {
      id: 'slowed-reverb',
      label: 'Slowed + Reverb',
      subtitle: '0.80x · Hall 42%',
      apply: () => {
        resetStudioFx();
        setSlowedReverb({ enabled: true, speed: 0.8, tapePitchShift: true, wetMix: 0.42, decay: 3.4 });
      },
    },
    {
      id: 'nightcore',
      label: 'Nightcore 999',
      subtitle: '1.22x · Tape Pitch',
      apply: () => {
        resetStudioFx();
        setStudioFx({ nightcoreEnabled: true, nightcoreSpeed: 1.22, nightcorePitchShift: true });
      },
    },
    {
      id: '8d-arena',
      label: '8D Spatial Orbit',
      subtitle: '360° Pan · Subtle Hall',
      apply: () => {
        resetStudioFx();
        setStudioFx({ spatial8DEnabled: true, spatial8DSpeed: 0.14, spatial8DDepth: 0.86 });
      },
    },
    {
      id: 'vinyl-lofi',
      label: 'Late-Night Vinyl',
      subtitle: 'Warm Tape · Crackle',
      apply: () => {
        resetStudioFx();
        setStudioFx({ lofiEnabled: true, lofiWarmth: 0.6, lofiCrackle: 0.22 });
      },
    },
  ];

  const handleExportAudio = async () => {
    if (!track || exporting) return;
    setExporting(true);
    setExportPct(5);
    setExportStage('Preparing mix...');
    try {
      const fxTags: string[] = [];
      if (exportSource === 'clean-vocal') {
        fxTags.push(`Clean Acapella ${formatVocalCleanerLevelLabel(vocalCleaner.level)}`);
        if (vocalCleaner.useAiDereverb && trackStemEntry?.hasDryVocals) fxTags.push('AI Dry');
      } else if (exportSource === 'instrumental') {
        fxTags.push('Instrumental');
      } else {
        if (stemsActive && activeTrackId === track.id && stemsMode === 'acapella') {
          fxTags.push(vocalCleaner.enabled ? `Acapella Clean` : 'Acapella');
        } else if (stemsActive && activeTrackId === track.id && stemsMode === 'instrumental') {
          fxTags.push('Instrumental');
        }
        if (slowedReverb.enabled) fxTags.push(`Slowed ${Math.round(slowedReverb.speed * 100)}%`);
        if (studioFx.nightcoreEnabled) fxTags.push(`Nightcore ${Math.round(studioFx.nightcoreSpeed * 100)}%`);
        if (studioFx.spatial8DEnabled) fxTags.push('8D');
        if (studioFx.lofiEnabled) fxTags.push('LoFi');
      }
      const suffix = fxTags.length > 0 ? ` (${fxTags.join(' + ')})` : ' (Studio Mix)';

      const effectiveVocalsUrl = trackStemEntry
        ? vocalCleaner.useAiDereverb && trackStemEntry.dryVocalsUrl
          ? trackStemEntry.dryVocalsUrl
          : trackStemEntry.vocalsUrl
        : null;

      const useStemsForExport =
        Boolean(trackStemEntry) &&
        (exportSource === 'clean-vocal' ||
          exportSource === 'instrumental' ||
          (stemsActive && activeTrackId === track.id));

      const exportVocalLevel =
        exportSource === 'clean-vocal'
          ? 1.0
          : exportSource === 'instrumental'
            ? 0.0
            : stemsActive && activeTrackId === track.id
              ? stemsVocalLevel
              : 1.0;

      const exportInstLevel =
        exportSource === 'clean-vocal'
          ? 0.0
          : exportSource === 'instrumental'
            ? 1.0
            : stemsActive && activeTrackId === track.id
              ? stemsInstLevel
              : 1.0;

      const effectiveCleaner =
        exportSource === 'clean-vocal'
          ? { ...vocalCleaner, enabled: true }
          : vocalCleaner;

      const wavBytes = await renderTrackMixToWav({
        audioUrl: vaultApi.toAudioUrl(track.filePath),
        stemVocalsUrl: useStemsForExport ? effectiveVocalsUrl : null,
        stemInstUrl: useStemsForExport ? trackStemEntry?.instrumentalUrl ?? null : null,
        vocalLevel: exportVocalLevel,
        instLevel: exportInstLevel,
        vocalCleaner: useStemsForExport ? effectiveCleaner : null,
        bypassMasterFx: exportSource === 'clean-vocal',
        eqConfig: {
          enabled: eq.enabled,
          presetId: eq.presetId,
          preampDb: eq.preampDb,
          bandsDb: eq.bandsDb,
          bassBoostDb: eq.bassBoostDb,
          stereoPan: eq.stereoPan,
          concertHallReverb: eq.concertHallReverb,
          replayGainEnabled: eq.replayGainEnabled,
          limiterEnabled: eq.limiterEnabled,
          transitionStyle: eq.transitionStyle,
          transitionLengthSec: eq.transitionLengthSec,
        },
        slowedReverb,
        studioFx,
        onProgress: (pct, stage) => {
          setExportPct(pct);
          setExportStage(stage);
        },
      });

      const savedPath = await vaultApi.dialogs.saveAudioFile(
        `${track.title}${suffix}`,
        wavBytes,
        exportFormat
      );
      if (savedPath) {
        pushToast(`Exported (${exportFormat.toUpperCase()})`, savedPath, 'success');
      }
    } catch (err) {
      pushToast(
        'Export failed',
        err instanceof Error ? err.message : 'Unable to decode audio for offline export.',
        'error'
      );
    } finally {
      setExporting(false);
      setExportPct(0);
      setExportStage('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[82] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting) close();
      }}
    >
      <div className="animate-pop-in w-full max-w-4xl max-h-[90vh] flex flex-col vault-modal overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-white tracking-tight">Studio FX Lab &amp; Audio Exporter</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
              {activeCount > 0 ? `${activeCount} active processor${activeCount > 1 ? 's' : ''}` : 'All processors bypassed'}
              {' · '}
              {track ? `${track.title} · ${track.codec}` : 'Select a track to preview or export'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {track && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    saveCurrentDspToTrack(track.id);
                    pushToast(
                      'Saved DSP for Track',
                      `${track.title} will auto-restore these FX, EQ & speed settings.`,
                      'success'
                    );
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-xs font-medium text-white transition whitespace-nowrap"
                >
                  <Bookmark size={13} style={track.dspProfile ? { color: 'var(--accent)' } : undefined} />
                  <span>{track.dspProfile ? 'Update Track DSP' : 'Remember for Track'}</span>
                </button>
                {track.dspProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      clearTrackDspProfile(track.id);
                      pushToast('Cleared Saved Track DSP', track.title, 'info');
                    }}
                    className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 transition"
                    title="Clear saved DSP profile for this track"
                    aria-label="Clear saved track DSP"
                  >
                    <Trash2 size={13.5} />
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={resetStudioFx}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-xs font-medium text-white/80 transition whitespace-nowrap"
            >
              <RotateCcw size={13} />
              <span>Reset FX</span>
            </button>
            <button
              type="button"
              onClick={close}
              disabled={exporting}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.08] transition"
              title="Close Studio FX Lab"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-6">
          {/* Quick Presets */}
          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2.5">One-Click Studio Presets</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={p.apply}
                  className="text-left px-3.5 py-2.5 rounded-xl bg-white/[0.035] hover:bg-white/[0.075] border border-white/[0.07] transition"
                >
                  <div className="text-xs font-semibold text-white">{p.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">{p.subtitle}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="h-px bg-white/[0.07]" />

          {/* 4 Realtime DSP Modules */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* 1. 8D Spatial Orbit */}
            <div className="rounded-xl p-4 bg-white/[0.025] border border-white/[0.07] space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Radio size={15} style={{ color: studioFx.spatial8DEnabled ? 'var(--accent)' : 'var(--text-muted)' }} />
                  <div>
                    <div className="text-sm font-semibold text-white">8D Spatial Orbit</div>
                    <div className="text-[11px] text-[var(--text-muted)]">Smooth 360° binaural panner + room depth</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStudioFx({ spatial8DEnabled: !studioFx.spatial8DEnabled })}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                    studioFx.spatial8DEnabled ? 'text-[#0a0b0f]' : 'bg-white/[0.08] text-white/70 hover:text-white'
                  }`}
                  style={studioFx.spatial8DEnabled ? { background: 'var(--accent)' } : undefined}
                >
                  {studioFx.spatial8DEnabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="space-y-2.5">
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)] mb-1 tabular-nums">
                    <span>Orbit Speed</span>
                    <span className="font-mono text-white">{studioFx.spatial8DSpeed.toFixed(2)} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={0.5}
                    step={0.01}
                    value={studioFx.spatial8DSpeed}
                    onChange={(e) => setStudioFx({ spatial8DSpeed: Number(e.target.value), spatial8DEnabled: true })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)] mb-1 tabular-nums">
                    <span>Orbit Width</span>
                    <span className="font-mono text-white">{Math.round(studioFx.spatial8DDepth * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.02}
                    value={studioFx.spatial8DDepth}
                    onChange={(e) => setStudioFx({ spatial8DDepth: Number(e.target.value), spatial8DEnabled: true })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>

            {/* 2. Nightcore / Sped-Up */}
            <div className="rounded-xl p-4 bg-white/[0.025] border border-white/[0.07] space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Zap size={15} style={{ color: studioFx.nightcoreEnabled ? 'var(--accent)' : 'var(--text-muted)' }} />
                  <div>
                    <div className="text-sm font-semibold text-white">Nightcore / Sped-Up</div>
                    <div className="text-[11px] text-[var(--text-muted)]">High-energy speed boost with tape pitch</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStudioFx({ nightcoreEnabled: !studioFx.nightcoreEnabled })}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                    studioFx.nightcoreEnabled ? 'text-[#0a0b0f]' : 'bg-white/[0.08] text-white/70 hover:text-white'
                  }`}
                  style={studioFx.nightcoreEnabled ? { background: 'var(--accent)' } : undefined}
                >
                  {studioFx.nightcoreEnabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="space-y-2.5">
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)] mb-1 tabular-nums">
                    <span>Playback Rate</span>
                    <span className="font-mono text-white">{studioFx.nightcoreSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={1.05}
                    max={1.35}
                    step={0.01}
                    value={studioFx.nightcoreSpeed}
                    onChange={(e) => setStudioFx({ nightcoreSpeed: Number(e.target.value), nightcoreEnabled: true })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
                <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer pt-0.5">
                  <span>Tape Pitch Rise (authentic Nightcore)</span>
                  <input
                    type="checkbox"
                    checked={studioFx.nightcorePitchShift}
                    onChange={(e) => setStudioFx({ nightcorePitchShift: e.target.checked })}
                    className="accent-[var(--accent)]"
                  />
                </label>
              </div>
            </div>

            {/* 3. Vinyl / Cassette Lo-Fi */}
            <div className="rounded-xl p-4 bg-white/[0.025] border border-white/[0.07] space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Disc3 size={15} style={{ color: studioFx.lofiEnabled ? 'var(--accent)' : 'var(--text-muted)' }} />
                  <div>
                    <div className="text-sm font-semibold text-white">Vinyl / Cassette Lo-Fi</div>
                    <div className="text-[11px] text-[var(--text-muted)]">Analog tape saturation &amp; vinyl crackle</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStudioFx({ lofiEnabled: !studioFx.lofiEnabled })}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                    studioFx.lofiEnabled ? 'text-[#0a0b0f]' : 'bg-white/[0.08] text-white/70 hover:text-white'
                  }`}
                  style={studioFx.lofiEnabled ? { background: 'var(--accent)' } : undefined}
                >
                  {studioFx.lofiEnabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="space-y-2.5">
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)] mb-1 tabular-nums">
                    <span>Tape Warmth &amp; Roll-Off</span>
                    <span className="font-mono text-white">{Math.round(studioFx.lofiWarmth * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.02}
                    value={studioFx.lofiWarmth}
                    onChange={(e) => setStudioFx({ lofiWarmth: Number(e.target.value), lofiEnabled: true })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)] mb-1 tabular-nums">
                    <span>Vinyl Crackle &amp; Hiss</span>
                    <span className="font-mono text-white">{Math.round((studioFx.lofiCrackle / 0.45) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.45}
                    step={0.01}
                    value={studioFx.lofiCrackle}
                    onChange={(e) => setStudioFx({ lofiCrackle: Number(e.target.value), lofiEnabled: true })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>

            {/* 4. AI Vocal Isolator (Mel-Band / BS-RoFormer) */}
            <VocalIsolatorControl variant="inline" />
          </div>

          {/* Slowed + Reverb inline quick strip */}
          <div className="rounded-xl p-4 bg-white/[0.025] border border-white/[0.07] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Waves size={15} style={{ color: slowedReverb.enabled ? 'var(--accent)' : 'var(--text-muted)' }} />
              <div>
                <div className="text-sm font-semibold text-white">Slowed + Reverb Engine</div>
                <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {slowedReverb.enabled
                    ? `${slowedReverb.speed.toFixed(2)}x speed · ${Math.round(slowedReverb.wetMix * 100)}% reverb · ${slowedReverb.decay.toFixed(1)}s tail`
                    : 'Off · Included automatically when exporting WAV mix'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => useUIStore.getState().setEqModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-xs font-medium text-white/80 transition"
              >
                <Sliders size={13} />
                <span>Open 10-Band EQ</span>
              </button>
              <button
                type="button"
                onClick={() => setSlowedReverb({ enabled: !slowedReverb.enabled })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  slowedReverb.enabled ? 'text-[#0a0b0f]' : 'bg-white/[0.08] text-white/75 hover:text-white'
                }`}
                style={slowedReverb.enabled ? { background: 'var(--accent)' } : undefined}
              >
                {slowedReverb.enabled ? 'Slowed On' : 'Enable Slowed'}
              </button>
            </div>
          </div>
        </div>

        {/* Footer: Offline WAV / FLAC Mix & Clean Vocal Exporter */}
        <div className="px-6 py-4 border-t border-white/[0.08] bg-white/[0.02] space-y-3">
          {exporting ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-white/85 tabular-nums">
                <span>{exportStage}</span>
                <span className="font-mono">{exportPct}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full transition-all duration-200"
                  style={{ width: `${exportPct}%`, background: 'var(--accent)' }}
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Source selector */}
              <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                {(
                  [
                    { id: 'mix', label: 'Active Mix', needsStems: false },
                    { id: 'clean-vocal', label: 'Clean Vocals', needsStems: true },
                    { id: 'instrumental', label: 'Instrumental', needsStems: true },
                  ] as const
                ).map((src) => {
                  const disabled = src.needsStems && !hasCachedStems;
                  const active = exportSource === src.id;
                  return (
                    <button
                      key={src.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => setExportSource(src.id)}
                      title={
                        disabled
                          ? 'Isolate this track in AI Vocal Isolator above first'
                          : src.id === 'clean-vocal'
                            ? 'Exports sterile vocals with Vocal Cleaner DSP (+ AI De-Reverb if enabled)'
                            : undefined
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition whitespace-nowrap disabled:opacity-35 ${
                        active ? 'bg-white/[0.15] text-white' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {src.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                {track && (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      const st = usePlayerStore.getState();
                      useUIStore.getState().openClipMaker(track.id, st.loopA, st.loopB);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-xs font-semibold text-white transition whitespace-nowrap"
                  >
                    <Scissors size={13} />
                    <span>Clip Maker</span>
                  </button>
                )}

                {/* Format selector: FLAC / MP3 / WAV */}
                <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                  {(['flac', 'mp3', 'wav'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setExportFormat(fmt)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold uppercase transition ${
                        exportFormat === fmt ? 'bg-white/[0.15] text-white' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={!track || exporting || (exportSource !== 'mix' && !hasCachedStems)}
                  onClick={() => void handleExportAudio()}
                  className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-[#0a0b0f] disabled:opacity-40 transition whitespace-nowrap shrink-0"
                  style={{ background: 'var(--accent)' }}
                >
                  <Download size={14} />
                  <span>
                    Export {exportFormat.toUpperCase()}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
