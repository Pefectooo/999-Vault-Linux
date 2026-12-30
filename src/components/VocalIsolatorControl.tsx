import React, { useEffect, useRef, useState } from 'react';
import {
  Mic2,
  MicOff,
  Music2,
  Download,
  Loader2,
  Settings,
  X,
  Sparkles,
  Check,
  Plus,
  Wand2,
  Archive,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import {
  useStemsStore,
  formatPerformanceModeLabel,
  formatVocalCleanerLevelLabel,
} from '../stores/useStemsStore';
import { useUIStore } from '../stores/useUIStore';
import {
  isDefaultFineTune,
  sanitizeVocalCleanerFineTune,
} from '../audio/vocalCleanerDsp';
import type {
  StemPerformanceMode,
  StemPlaybackMode,
  VocalCleanerFineTune,
  VocalCleanerLevel,
} from '../types';

const QUALITY_MODES: Array<{ id: StemPerformanceMode; shortLabel: string; hint: string }> = [
  { id: 'fast', shortLabel: 'Fast', hint: 'FP16 · Overlap 2 (fastest)' },
  { id: 'balanced', shortLabel: 'Balanced', hint: 'FP16 · Overlap 4 (balanced)' },
  { id: 'studio', shortLabel: 'Studio Max', hint: 'FP32 · Overlap 8 (highest fidelity)' },
];

const CLEANER_TIERS: Array<{ id: VocalCleanerLevel; label: string; hint: string }> = [
  {
    id: 'light',
    label: 'Light',
    hint: '70 Hz HPF, gentle de-mud, -8 dB soft expander, light split-band de-esser & opto leveler',
  },
  {
    id: 'studio',
    label: 'Studio',
    hint: '90 Hz 24 dB/oct HPF, de-mud carve, smooth -16 dB expander, dynamic de-esser, silky air & leveler',
  },
  {
    id: 'ultra',
    label: 'Ultra Dry',
    hint: '115 Hz 24 dB/oct HPF, tight -24 dB expander, strong split-band de-esser & studio ceiling',
  },
];

const FINE_TUNE_SLIDERS: Array<{
  key: keyof VocalCleanerFineTune;
  label: string;
  leftHint: string;
  rightHint: string;
}> = [
  { key: 'tightness', label: 'Tightness (Noise / Bleed)', leftHint: 'Open', rightHint: 'Tight' },
  { key: 'deEss', label: 'De-Ess (5.2–8.5 kHz)', leftHint: 'Soft', rightHint: 'Crisp' },
  { key: 'warmthAir', label: 'Warmth ↔ Air', leftHint: 'Warm', rightHint: 'Airy' },
  { key: 'bodyPresence', label: 'Body ↔ Presence', leftHint: 'Body', rightHint: 'Present' },
];

interface VocalIsolatorControlProps {
  variant?: 'popover' | 'inline';
  compact?: boolean;
  popoverPlacement?: 'up' | 'down';
  popoverAlign?: 'left' | 'right';
}

export const VocalIsolatorControl: React.FC<VocalIsolatorControlProps> = ({
  variant = 'popover',
  compact = false,
  popoverPlacement = 'up',
  popoverAlign = 'right',
}) => {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const track = useLibraryStore((s) => (currentTrackId ? s.tracks.find((t) => t.id === currentTrackId) : undefined));

  const status = useStemsStore((s) => s.status);
  const jobsByTrackId = useStemsStore((s) => s.jobsByTrackId);
  const readyByTrackId = useStemsStore((s) => s.readyByTrackId);
  const variantsByTrackId = useStemsStore((s) => s.variantsByTrackId);
  const activeTrackId = useStemsStore((s) => s.activeTrackId);
  const activePerformanceMode = useStemsStore((s) => s.activePerformanceMode);
  const stemsActive = useStemsStore((s) => s.stemsActive);
  const mode = useStemsStore((s) => s.mode);
  const vocalLevel = useStemsStore((s) => s.vocalLevel);
  const vocalCleaner = useStemsStore((s) => s.vocalCleaner);

  const checkTrackCached = useStemsStore((s) => s.checkTrackCached);
  const separateAndActivateTrack = useStemsStore((s) => s.separateAndActivateTrack);
  const switchOrGenerateQuality = useStemsStore((s) => s.switchOrGenerateQuality);
  const cancelSeparation = useStemsStore((s) => s.cancelSeparation);
  const activateCachedForTrack = useStemsStore((s) => s.activateCachedForTrack);
  const setMode = useStemsStore((s) => s.setMode);
  const setVocalLevel = useStemsStore((s) => s.setVocalLevel);
  const setVocalCleaner = useStemsStore((s) => s.setVocalCleaner);
  const setVocalCleanerFineTune = useStemsStore((s) => s.setVocalCleanerFineTune);
  const resetVocalCleanerFineTune = useStemsStore((s) => s.resetVocalCleanerFineTune);
  const setVocalCleanerAbBypass = useStemsStore((s) => s.setVocalCleanerAbBypass);
  const dereverbTrack = useStemsStore((s) => s.dereverbTrack);
  const exportTrackStem = useStemsStore((s) => s.exportTrackStem);
  const exportingZipTrackId = useStemsStore((s) => s.exportingZipTrackId);
  const exportTrackStemZip = useStemsStore((s) => s.exportTrackStemZip);

  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const setStudioFxOpen = useUIStore((s) => s.setStudioFxOpen);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);

  const [open, setOpen] = useState(false);
  const [fineTuneOpen, setFineTuneOpen] = useState(false);
  const [abBypassHeld, setAbBypassHeld] = useState(false);
  const [selectedInitialPerf, setSelectedInitialPerf] = useState<StemPerformanceMode>(
    status?.performanceMode ?? 'fast'
  );
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Release Hold A/B bypass safely if popover closes, window blurs, or component unmounts
  useEffect(() => {
    if (!abBypassHeld) return;
    const release = () => {
      setAbBypassHeld(false);
      setVocalCleanerAbBypass(false);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('blur', release);
      setVocalCleanerAbBypass(false);
    };
  }, [abBypassHeld, setVocalCleanerAbBypass]);

  useEffect(() => {
    if (status?.performanceMode) {
      setSelectedInitialPerf(status.performanceMode);
    }
  }, [status?.performanceMode, track?.id]);

  const job = track ? jobsByTrackId[track.id] : undefined;
  const cachedEntry = track ? readyByTrackId[track.id] : undefined;
  const trackVariants = track ? variantsByTrackId[track.id] ?? {} : {};
  const isCurrentActive = Boolean(track && stemsActive && activeTrackId === track.id);
  const currentPerfMode: StemPerformanceMode | null = isCurrentActive
    ? activePerformanceMode ?? cachedEntry?.performanceMode ?? null
    : cachedEntry?.performanceMode ?? null;
  const activeEntry = (currentPerfMode ? trackVariants[currentPerfMode] : undefined) ?? cachedEntry;
  const hasDryVocals = Boolean(activeEntry?.hasDryVocals && activeEntry?.dryVocalsUrl);
  const isRunning = Boolean(
    job && (job.status === 'queued' || job.status === 'loading-model' || job.status === 'separating' || job.status === 'saving')
  );
  const isDereverbRunning = isRunning && job?.jobKind === 'dereverb';
  const isModifiedMix =
    isCurrentActive && (mode !== 'full' || vocalLevel < 0.99 || vocalCleaner.enabled || (vocalCleaner.useAiDereverb && hasDryVocals));

  // Check disk cache (including all cached quality modes & dry vocals) whenever active track changes
  useEffect(() => {
    if (track) {
      void checkTrackCached(track);
    }
  }, [track?.id, track?.mtimeMs, status?.selectedModel, checkTrackCached]);

  // Close popover on outside click / Escape
  useEffect(() => {
    if (!open || variant !== 'popover') return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, variant]);

  const handleOpenSettings = () => {
    setOpen(false);
    setStudioFxOpen(false);
    setKaraokeOpen(false);
    setCinemaOpen(false);
    setSettingsTab('ai-stems');
  };

  const activatingRef = useRef(false);

  const handleModeSelect = async (nextMode: StemPlaybackMode) => {
    if (!track) return;
    if (!isCurrentActive) {
      if (cachedEntry) {
        await activateCachedForTrack(track.id, cachedEntry, nextMode);
      } else {
        await separateAndActivateTrack(track, nextMode, selectedInitialPerf);
      }
      return;
    }
    setMode(nextMode);
  };

  const handleSliderChange = (value: number) => {
    if (!track) return;
    if (!isCurrentActive && cachedEntry) {
      setVocalLevel(value);
      if (!activatingRef.current) {
        activatingRef.current = true;
        void activateCachedForTrack(track.id, cachedEntry, 'custom', value).finally(() => {
          activatingRef.current = false;
        });
      }
      return;
    }
    setVocalLevel(value);
  };

  const handleToggleCleaner = async () => {
    const nextEnabled = !vocalCleaner.enabled;
    await setVocalCleaner({ enabled: nextEnabled });
    if (nextEnabled && track && !isCurrentActive && cachedEntry) {
      await activateCachedForTrack(track.id, cachedEntry, 'acapella');
    }
  };

  const handleSelectCleanerLevel = async (level: VocalCleanerLevel) => {
    await setVocalCleaner({ enabled: true, level });
    if (track && !isCurrentActive && cachedEntry) {
      await activateCachedForTrack(track.id, cachedEntry, 'acapella');
    }
  };

  const handleAiDereverbClick = async () => {
    if (!track) return;
    if (hasDryVocals) {
      const nextUseDry = !vocalCleaner.useAiDereverb;
      await setVocalCleaner({ useAiDereverb: nextUseDry });
      if (!isCurrentActive && activeEntry) {
        await activateCachedForTrack(track.id, activeEntry, 'acapella');
      }
      return;
    }
    await dereverbTrack(track, currentPerfMode ?? undefined);
  };

  const activeModelMeta = status?.availableModels.find((m) => m.filename === status.selectedModel);
  const vocalPct = Math.round(vocalLevel * 100);

  const renderProgressBlock = () => {
    if (!isRunning || !job || !track) return null;
    return (
      <div className="rounded-xl p-2.5 bg-white/[0.04] border border-white/[0.08] space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-1.5 text-white font-medium truncate">
            <Loader2 size={12.5} className="animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
            <span className="truncate">{job.stage || 'Separating Vocals...'}</span>
          </span>
          <span className="font-mono text-white tabular-nums shrink-0">{job.pct}%</span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${Math.max(4, job.pct)}%`,
              background: 'linear-gradient(90deg, var(--accent), var(--accent-secondary))',
            }}
          />
        </div>
        {job.diagnostics?.device === 'cpu' && job.diagnostics.fallbackReason && (
          <div
            className="text-[10.5px] text-amber-300/90 leading-snug truncate"
            title={job.diagnostics.fallbackReason}
          >
            CPU fallback: {job.diagnostics.fallbackReason}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-muted)]">
          <span className="truncate">Switches seamlessly once complete.</span>
          <button
            type="button"
            onClick={() => void cancelSeparation(track.id)}
            className="text-rose-300 hover:text-rose-200 font-medium shrink-0"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  };

  const renderPanelContent = () => {
    if (!track) {
      return (
        <div className="text-xs text-[var(--text-muted)] py-2">
          Play a local track to launch AI Vocal Isolator (BS-RoFormer / Mel-Band RoFormer).
        </div>
      );
    }

    if (!status?.installed && !cachedEntry) {
      return (
        <div className="space-y-3">
          <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
            The local <span className="text-white font-medium">BS-RoFormer / Mel-Band RoFormer</span> engine is not installed yet. One-click setup creates an isolated Python venv.
          </div>
          <button
            type="button"
            onClick={handleOpenSettings}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#0a0b0f] transition whitespace-nowrap"
            style={{ background: 'var(--accent)' }}
          >
            <Settings size={13.5} />
            <span>Open Settings → AI Stems</span>
          </button>
        </div>
      );
    }

    if (!cachedEntry && !isCurrentActive) {
      if (isRunning && job) {
        return renderProgressBlock();
      }
      return (
        <div className="space-y-3">
          <div className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
            Split this track into 2 synchronized stems (<span className="text-white">Vocals</span> +{' '}
            <span className="text-white">Instrumental</span>). You can keep separate cached versions across quality modes.
          </div>

          {/* Initial Quality Picker */}
          <div className="space-y-1">
            <div className="text-[10.5px] text-[var(--text-muted)]">Separation Quality Mode</div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
              {QUALITY_MODES.map((q) => {
                const picked = selectedInitialPerf === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    title={q.hint}
                    onClick={() => setSelectedInitialPerf(q.id)}
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold transition whitespace-nowrap ${
                      picked
                        ? 'bg-white/[0.14] text-white'
                        : 'text-white/60 hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    {q.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void separateAndActivateTrack(track, 'instrumental', selectedInitialPerf)}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#0a0b0f] transition whitespace-nowrap"
            style={{ background: 'var(--accent)' }}
          >
            <Sparkles size={13.5} />
            <span>Isolate Vocals ({formatPerformanceModeLabel(selectedInitialPerf)})</span>
          </button>
          <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
            <span className="truncate">{activeModelMeta?.name ?? 'BS-RoFormer'}</span>
            <button
              type="button"
              onClick={handleOpenSettings}
              className="text-white/65 hover:text-white transition shrink-0"
            >
              Settings
            </button>
          </div>
        </div>
      );
    }

    // Stems are ready (interactive even while another quality mode or AI De-Reverb renders in the background)
    return (
      <div className="space-y-3.5">
        {/* 3-Way Segmented Mix Mode Selector */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.07]">
          {(
            [
              { id: 'full', label: 'Full Mix' },
              { id: 'acapella', label: 'Acapella' },
              { id: 'instrumental', label: 'Instrumental' },
            ] as const
          ).map((item) => {
            const selected = isCurrentActive ? mode === item.id : item.id === 'full';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void handleModeSelect(item.id)}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold transition whitespace-nowrap ${
                  selected
                    ? 'text-[#0a0b0f] shadow-sm'
                    : 'text-white/70 hover:text-white hover:bg-white/[0.06]'
                }`}
                style={selected ? { background: 'var(--accent)' } : undefined}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Apple Music Sing Style Vocal Volume Slider (0–100%) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
            <span className="flex items-center gap-1.5">
              {vocalPct === 0 ? <MicOff size={12} /> : <Mic2 size={12} />}
              <span>Vocal Volume</span>
            </span>
            <span className="font-mono font-semibold text-white">{vocalPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={isCurrentActive ? vocalLevel : 1}
            onChange={(e) => void handleSliderChange(parseFloat(e.target.value))}
            className="vault-slider w-full"
            aria-label="Vocal volume"
          />
        </div>

        {/* Hybrid Acapella Vocal Cleaner (Instant DSP + Optional AI De-Reverb) */}
        <div className="space-y-2 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                <Wand2
                  size={12}
                  style={{ color: vocalCleaner.enabled && !abBypassHeld ? 'var(--accent)' : 'var(--text-muted)' }}
                />
                <span>Clean Vocals</span>
                {vocalCleaner.enabled && hasDryVocals && vocalCleaner.useAiDereverb && (
                  <span
                    className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[9.5px] font-medium text-emerald-300 leading-none"
                    title="Auto-relaxed expander & air lift for AI De-Reverb (vocals_dry.flac)"
                  >
                    Dry-tuned
                  </span>
                )}
              </div>
              <div className="text-[10px] text-[var(--text-muted)] truncate">
                {isCurrentActive && (mode === 'full' || mode === 'instrumental')
                  ? 'Bypassed in Full Mix / Instrumental'
                  : 'HPF · De-Mud · Expander · Dynamic De-Ess'}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {vocalCleaner.enabled && (
                <button
                  type="button"
                  onPointerDown={() => {
                    setAbBypassHeld(true);
                    setVocalCleanerAbBypass(true);
                  }}
                  onPointerUp={() => {
                    setAbBypassHeld(false);
                    setVocalCleanerAbBypass(false);
                  }}
                  onPointerLeave={() => {
                    if (abBypassHeld) {
                      setAbBypassHeld(false);
                      setVocalCleanerAbBypass(false);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setAbBypassHeld(true);
                      setVocalCleanerAbBypass(true);
                    }
                  }}
                  onKeyUp={() => {
                    setAbBypassHeld(false);
                    setVocalCleanerAbBypass(false);
                  }}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition select-none whitespace-nowrap ${
                    abBypassHeld
                      ? 'bg-amber-400/20 border-amber-400/50 text-amber-200'
                      : 'bg-white/[0.05] border-white/[0.09] text-white/75 hover:text-white hover:bg-white/[0.11]'
                  }`}
                  title="Hold to temporarily bypass Clean Vocals DSP and compare raw vs processed at matched loudness"
                >
                  {abBypassHeld ? 'RAW' : 'Hold A/B'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleToggleCleaner()}
                className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold transition whitespace-nowrap ${
                  vocalCleaner.enabled
                    ? 'text-[#0a0b0f]'
                    : 'bg-white/[0.07] text-white/70 hover:text-white hover:bg-white/[0.12]'
                }`}
                style={vocalCleaner.enabled ? { background: 'var(--accent)' } : undefined}
                title="Toggle studio Clean Vocals DSP (applied only to isolated vocals)"
              >
                {vocalCleaner.enabled ? 'On' : 'Off'}
              </button>
            </div>
          </div>

          {/* 3 Cleanliness Tiers */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            {CLEANER_TIERS.map((tier) => {
              const selected = vocalCleaner.enabled && vocalCleaner.level === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  title={tier.hint}
                  onClick={() => void handleSelectCleanerLevel(tier.id)}
                  className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold transition whitespace-nowrap ${
                    selected
                      ? 'bg-white/[0.15] text-white'
                      : 'text-white/60 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  {tier.label}
                </button>
              );
            })}
          </div>

          {/* Expandable Fine Tune Accordion (collapsed by default) */}
          {(() => {
            const ft = sanitizeVocalCleanerFineTune(vocalCleaner.fineTune);
            const hasCustomFt = !isDefaultFineTune(ft);
            return (
              <div className="rounded-lg border border-white/[0.07] bg-white/[0.025] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setFineTuneOpen((v) => !v)}
                  aria-expanded={fineTuneOpen}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-[10.5px] font-medium text-white/75 hover:text-white hover:bg-white/[0.04] transition"
                >
                  <span className="flex items-center gap-1.5">
                    <span>Fine Tune</span>
                    {hasCustomFt && (
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ background: 'var(--accent)' }}
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <ChevronDown
                    size={12}
                    className={`transition-transform duration-150 ${fineTuneOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {fineTuneOpen && (
                  <div className="px-2.5 pb-2.5 pt-1 space-y-2 border-t border-white/[0.06]">
                    {FINE_TUNE_SLIDERS.map((s) => {
                      const val = ft[s.key];
                      const pct = Math.round(val * 100);
                      return (
                        <div key={s.key} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="text-white/80">{s.label}</span>
                            <span className="font-mono tabular-nums text-[var(--text-muted)]">
                              {pct > 0 ? `+${pct}%` : `${pct}%`}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-1}
                            max={1}
                            step={0.05}
                            value={val}
                            onChange={(e) =>
                              void setVocalCleanerFineTune({ [s.key]: parseFloat(e.target.value) })
                            }
                            aria-label={s.label}
                            className="vault-slider w-full"
                          />
                          <div className="flex items-center justify-between text-[9px] text-white/40">
                            <span>{s.leftHint}</span>
                            <span>{s.rightHint}</span>
                          </div>
                        </div>
                      );
                    })}

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                      <span className="text-[9.5px] text-[var(--text-muted)] truncate">
                        Live playback DSP · raw stem files unchanged
                      </span>
                      <button
                        type="button"
                        disabled={!hasCustomFt}
                        onClick={() => void resetVocalCleanerFineTune()}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 transition shrink-0"
                      >
                        <RotateCcw size={10} />
                        <span>Reset</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Optional Local AI De-Reverb (Mel-Band RoFormer) */}
          <button
            type="button"
            disabled={isRunning && !hasDryVocals}
            onClick={() => void handleAiDereverbClick()}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[10.5px] font-medium transition disabled:opacity-45 ${
              hasDryVocals && vocalCleaner.useAiDereverb
                ? 'border-[var(--accent)]/45 bg-[var(--accent)]/12 text-white'
                : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] text-white/75 hover:text-white'
            }`}
            title={
              hasDryVocals
                ? 'Switch instantly between raw vocals and AI De-Reverb dry vocals'
                : 'Run local AI De-Reverb (Mel-Band RoFormer) to remove studio reverb from vocals'
            }
          >
            <span className="flex items-center gap-1.5 truncate">
              {isDereverbRunning ? (
                <Loader2 size={11} className="animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
              ) : hasDryVocals ? (
                <Check
                  size={11}
                  className="shrink-0"
                  style={{ color: vocalCleaner.useAiDereverb ? 'var(--accent)' : '#34d399' }}
                />
              ) : (
                <Sparkles size={11} className="shrink-0 text-white/60" />
              )}
              <span className="truncate">
                {hasDryVocals ? 'AI De-Reverb (Dry)' : 'Remove Reverb (AI De-Reverb)'}
              </span>
            </span>
            <span className="font-mono text-[10px] text-white/65 shrink-0">
              {hasDryVocals ? (vocalCleaner.useAiDereverb ? 'ON' : 'OFF') : 'RoFormer'}
            </span>
          </button>
        </div>

        {/* Per-Song Multi-Mode Quality Switcher / Upgrade (Fast / Balanced / Studio Max) */}
        <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
            <span>Track Quality Variant</span>
            <span className="text-white/60">
              {Object.keys(trackVariants).length > 1
                ? `${Object.keys(trackVariants).length} cached`
                : 'Click to add higher'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            {QUALITY_MODES.map((q) => {
              const hasCached = Boolean(trackVariants[q.id]);
              const isLoaded = currentPerfMode === q.id;
              const isJobTarget = isRunning && job?.jobKind !== 'dereverb' && job?.performanceMode === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  disabled={isRunning && !hasCached}
                  onClick={() => void switchOrGenerateQuality(track, q.id)}
                  title={
                    isLoaded
                      ? `Active variant: ${q.shortLabel} (${q.hint})`
                      : hasCached
                        ? `Switch instantly from cache to ${q.shortLabel}`
                        : `Generate an additional ${q.shortLabel} variant (${q.hint}) — current version stays cached`
                  }
                  className={`flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg text-[10.5px] font-semibold transition whitespace-nowrap disabled:opacity-45 ${
                    isLoaded
                      ? 'bg-white/[0.14] text-white border border-white/15'
                      : hasCached
                        ? 'text-white/85 hover:text-white hover:bg-white/[0.07]'
                        : 'text-white/50 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  {isJobTarget ? (
                    <Loader2 size={10} className="animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
                  ) : hasCached ? (
                    <Check
                      size={10}
                      className="shrink-0"
                      style={{ color: isLoaded ? 'var(--accent)' : '#34d399' }}
                    />
                  ) : (
                    <Plus size={10} className="shrink-0 opacity-70" />
                  )}
                  <span className="truncate">{q.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Background Upgrade / De-Reverb Progress */}
        {isRunning && renderProgressBlock()}

        {/* Quick Export Isolated Stems */}
        <div className="space-y-1.5 pt-1.5 border-t border-white/[0.07]">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!activeEntry}
              onClick={() => void exportTrackStem(track, 'vocals', { applyVocalCleaner: vocalCleaner.enabled, format: 'flac' })}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] text-[11px] font-medium text-white/80 hover:text-white transition whitespace-nowrap disabled:opacity-45"
              title={
                vocalCleaner.enabled
                  ? `Export cleaned vocals (${formatVocalCleanerLevelLabel(vocalCleaner.level)}) to FLAC/WAV`
                  : 'Export isolated vocals'
              }
            >
              <Download size={11.5} />
              <span>{vocalCleaner.enabled ? 'Vocals (Clean)' : 'Vocals'}</span>
            </button>
            <button
              type="button"
              disabled={!activeEntry}
              onClick={() => void exportTrackStem(track, 'instrumental')}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] text-[11px] font-medium text-white/80 hover:text-white transition whitespace-nowrap disabled:opacity-45"
            >
              <Music2 size={11.5} />
              <span>Instrumental</span>
            </button>
          </div>
          {(() => {
            const isPacking = exportingZipTrackId === track.id;
            const hasLrc = Boolean(track.lrcPath || track.hasSyncedLyrics);
            const contentsSummary = `Vocals + Inst${hasDryVocals ? ' + Dry' : ''}${hasLrc ? ' + .lrc' : ''}`;
            return (
              <button
                type="button"
                disabled={!activeEntry || isPacking}
                onClick={() => void exportTrackStemZip(track, currentPerfMode ?? undefined)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.1] text-[11px] font-medium text-white/85 hover:text-white transition disabled:opacity-45 whitespace-nowrap"
                title={
                  !activeEntry
                    ? 'Separate track stems first to export a ZIP pack'
                    : `Export lossless .zip pack (${contentsSummary} + README.txt)`
                }
                aria-label="Export stems ZIP pack"
              >
                <span className="flex items-center gap-1.5 shrink-0">
                  {isPacking ? (
                    <Loader2 size={11.5} className="animate-spin" style={{ color: 'var(--accent)' }} />
                  ) : (
                    <Archive size={11.5} style={{ color: 'var(--accent)' }} />
                  )}
                  <span>{isPacking ? 'Packing…' : 'ZIP Pack'}</span>
                </span>
                <span className="text-[10px] text-[var(--text-muted)] truncate font-mono">
                  {contentsSummary}
                </span>
              </button>
            );
          })()}
        </div>
      </div>
    );
  };

  // Inline card mode (used inside Studio FX Lab)
  if (variant === 'inline') {
    return (
      <div className="rounded-xl p-4 bg-white/[0.025] border border-white/[0.07] space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Mic2
              size={15}
              style={{ color: isModifiedMix || isRunning ? 'var(--accent)' : 'var(--text-muted)' }}
            />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate">AI Vocal Isolator</div>
              <div className="text-[11px] text-[var(--text-muted)] truncate">
                {isCurrentActive
                  ? `${formatPerformanceModeLabel(currentPerfMode)} · ${
                      mode === 'acapella'
                        ? `Acapella${vocalCleaner.enabled ? ` · Clean ${formatVocalCleanerLevelLabel(vocalCleaner.level)}` : ''}`
                        : mode === 'instrumental'
                          ? 'Instrumental 0%'
                          : `Vocals ${vocalPct}%`
                    }`
                  : cachedEntry
                    ? `Cached (${formatPerformanceModeLabel(currentPerfMode)})`
                    : 'Mel-Band RoFormer / BS-RoFormer (2 Stems)'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleOpenSettings}
            className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-white/65 hover:text-white transition shrink-0"
            title="AI Stems Settings"
          >
            <Settings size={13} />
          </button>
        </div>
        {renderPanelContent()}
      </div>
    );
  }

  // Popover trigger button (PlayerBar & Fullscreen Karaoke)
  const modeShortLabel =
    isCurrentActive && mode === 'instrumental'
      ? 'Inst'
      : isCurrentActive && mode === 'acapella'
        ? vocalCleaner.enabled
          ? 'Vox+'
          : 'Vox'
        : isCurrentActive && vocalLevel < 0.99
          ? `${vocalPct}%`
          : null;

  const placementClass =
    popoverPlacement === 'up' ? 'bottom-full mb-2.5' : 'top-full mt-2.5';
  const alignClass = popoverAlign === 'right' ? 'right-0' : 'left-0';

  return (
    <div ref={rootRef} className="relative inline-flex items-center shrink-0">
      {isRunning && job ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="relative overflow-hidden h-8 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg border border-white/15 bg-white/[0.07] hover:bg-white/[0.12] text-[11px] font-semibold leading-none text-white transition whitespace-nowrap"
          title={`AI Vocal Isolator: ${job.stage} (${job.pct}%)`}
        >
          <span
            className="pointer-events-none absolute inset-y-0 left-0 opacity-25 transition-all duration-300"
            style={{ width: `${Math.max(5, job.pct)}%`, background: 'var(--accent)' }}
          />
          <Loader2 size={13} className="relative animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="relative font-mono tabular-nums">
            {compact ? `${job.pct}%` : `${job.stage.replace(/\.\.\.$/, '')} ${job.pct}%`}
          </span>
        </button>
      ) : (
        <button
          type="button"
          disabled={!track}
          onClick={() => setOpen((v) => !v)}
          className={`h-8 inline-flex items-center justify-center gap-1.5 rounded-lg transition disabled:opacity-35 whitespace-nowrap leading-none ${
            compact || modeShortLabel
              ? 'px-2.5 border text-[11px] font-semibold'
              : 'w-8 border border-transparent hover:bg-white/[0.08]'
          } ${
            isModifiedMix
              ? 'border-[var(--accent)]/55 bg-[var(--accent)]/15 text-white'
              : compact
                ? 'bg-white/[0.05] hover:bg-white/[0.11] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
                : 'border-transparent'
          }`}
          style={!compact && !isModifiedMix ? { color: cachedEntry ? 'var(--accent)' : 'var(--text-muted)' } : undefined}
          title="AI Vocal Isolator (BS-RoFormer / Mel-Band RoFormer)"
        >
          {isCurrentActive && vocalPct === 0 ? (
            <MicOff size={14} className="shrink-0" />
          ) : (
            <Mic2 size={14} className="shrink-0" />
          )}
          {(compact || modeShortLabel) && (
            <span className="text-[11px] font-semibold leading-none tabular-nums">
              {modeShortLabel ?? 'Vocals'}
            </span>
          )}
        </button>
      )}

      {open && (
        <div
          className={`animate-pop-in absolute ${placementClass} ${alignClass} z-[88] w-[316px] vault-popover p-4 space-y-3`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white tracking-tight">AI Vocal Isolator</div>
              <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                {activeModelMeta?.architecture ?? 'RoFormer'} ·{' '}
                {currentPerfMode ? formatPerformanceModeLabel(currentPerfMode) : '2-Stem Sync'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.08] transition"
            >
              <X size={13} />
            </button>
          </div>
          {renderPanelContent()}
        </div>
      )}
    </div>
  );
};
