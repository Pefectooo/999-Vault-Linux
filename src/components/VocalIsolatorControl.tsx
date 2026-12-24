import React, { useEffect, useRef, useState } from 'react';
import { Mic2, MicOff, Music2, Download, Loader2, Settings, X, Sparkles } from 'lucide-react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useUIStore } from '../stores/useUIStore';
import type { StemPlaybackMode } from '../types';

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
  const activeTrackId = useStemsStore((s) => s.activeTrackId);
  const stemsActive = useStemsStore((s) => s.stemsActive);
  const mode = useStemsStore((s) => s.mode);
  const vocalLevel = useStemsStore((s) => s.vocalLevel);

  const checkTrackCached = useStemsStore((s) => s.checkTrackCached);
  const separateAndActivateTrack = useStemsStore((s) => s.separateAndActivateTrack);
  const cancelSeparation = useStemsStore((s) => s.cancelSeparation);
  const activateCachedForTrack = useStemsStore((s) => s.activateCachedForTrack);
  const setMode = useStemsStore((s) => s.setMode);
  const setVocalLevel = useStemsStore((s) => s.setVocalLevel);
  const exportTrackStem = useStemsStore((s) => s.exportTrackStem);

  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const setStudioFxOpen = useUIStore((s) => s.setStudioFxOpen);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const job = track ? jobsByTrackId[track.id] : undefined;
  const cachedEntry = track ? readyByTrackId[track.id] : undefined;
  const isCurrentActive = Boolean(track && stemsActive && activeTrackId === track.id);
  const isRunning = Boolean(
    job && (job.status === 'queued' || job.status === 'loading-model' || job.status === 'separating' || job.status === 'saving')
  );
  const isModifiedMix = isCurrentActive && (mode !== 'full' || vocalLevel < 0.99);

  // Check disk cache whenever active track changes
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

  const handleModeSelect = async (nextMode: StemPlaybackMode) => {
    if (!track) return;
    if (!isCurrentActive) {
      if (cachedEntry) {
        await activateCachedForTrack(track.id, cachedEntry, nextMode);
      } else {
        await separateAndActivateTrack(track, nextMode);
      }
      return;
    }
    setMode(nextMode);
  };

  const handleSliderChange = async (value: number) => {
    if (!track) return;
    if (!isCurrentActive && cachedEntry) {
      await activateCachedForTrack(track.id, cachedEntry, 'custom', value);
      return;
    }
    setVocalLevel(value);
  };

  const activeModelMeta = status?.availableModels.find((m) => m.filename === status.selectedModel);
  const vocalPct = Math.round(vocalLevel * 100);

  const renderPanelContent = () => {
    if (!track) {
      return (
        <div className="text-xs text-[var(--text-muted)] py-2">
          Odtwórz lokalny utwór, aby uruchomić AI Vocal Isolator (BS-RoFormer / Mel-Band RoFormer).
        </div>
      );
    }

    if (!status?.installed && !cachedEntry) {
      return (
        <div className="space-y-3">
          <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Lokalny silnik <span className="text-white font-medium">BS-RoFormer / Mel-Band RoFormer</span> nie jest jeszcze zainstalowany. Instalacja jednym kliknięciem utworzy izolowane środowisko Python venv.
          </div>
          <button
            type="button"
            onClick={handleOpenSettings}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#0a0b0f] transition whitespace-nowrap"
            style={{ background: 'var(--accent)' }}
          >
            <Settings size={13.5} />
            <span>Otwórz Settings → AI Stems</span>
          </button>
        </div>
      );
    }

    if (isRunning && job) {
      return (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 text-white font-medium truncate">
              <Loader2 size={13} className="animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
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
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>Muzyka gra dalej — przełączy się płynnie po zakończeniu.</span>
            <button
              type="button"
              onClick={() => void cancelSeparation(track.id)}
              className="text-rose-300 hover:text-rose-200 font-medium shrink-0"
            >
              Anuluj
            </button>
          </div>
        </div>
      );
    }

    if (!cachedEntry && !isCurrentActive) {
      return (
        <div className="space-y-3">
          <div className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
            Rozdziel utwór na 2 zsynchronizowane ścieżki (<span className="text-white">Wokal</span> +{' '}
            <span className="text-white">Instrumental</span>) lokalnie w tle. Wynik zostanie zapisany w cache na przyszłość.
          </div>
          <button
            type="button"
            onClick={() => void separateAndActivateTrack(track, 'instrumental')}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#0a0b0f] transition whitespace-nowrap"
            style={{ background: 'var(--accent)' }}
          >
            <Sparkles size={13.5} />
            <span>Isolate Vocals (AI RoFormer)</span>
          </button>
          <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
            <span className="truncate">{activeModelMeta?.name ?? 'BS-RoFormer'}</span>
            <button
              type="button"
              onClick={handleOpenSettings}
              className="text-white/65 hover:text-white transition shrink-0"
            >
              Ustawienia
            </button>
          </div>
        </div>
      );
    }

    // Stems are ready (either cached on disk or already live in dual-stem engine)
    return (
      <div className="space-y-3.5">
        {/* 3-Way Segmented Mode Selector */}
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
              <span>Głośność wokalu</span>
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

        {/* Quick Export Isolated Stems */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.07]">
          <button
            type="button"
            onClick={() => void exportTrackStem(track, 'vocals')}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] text-[11px] font-medium text-white/80 hover:text-white transition whitespace-nowrap"
          >
            <Download size={11.5} />
            <span>Wokal</span>
          </button>
          <button
            type="button"
            onClick={() => void exportTrackStem(track, 'instrumental')}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] text-[11px] font-medium text-white/80 hover:text-white transition whitespace-nowrap"
          >
            <Music2 size={11.5} />
            <span>Instrumental</span>
          </button>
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
                  ? mode === 'acapella'
                    ? 'Acapella · Wokal 100%'
                    : mode === 'instrumental'
                      ? 'Instrumental · Wokal 0%'
                      : `Zsynchronizowane 2 ścieżki · Wokal ${vocalPct}%`
                  : cachedEntry
                    ? 'Stemy gotowe w cache · BS / Mel-Band RoFormer'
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
        ? 'Vox'
        : isCurrentActive && vocalLevel < 0.99
          ? `${vocalPct}%`
          : null;

  const placementClass =
    popoverPlacement === 'up' ? 'bottom-full mb-2.5' : 'top-full mt-2.5';
  const alignClass = popoverAlign === 'right' ? 'right-0' : 'left-0';

  return (
    <div ref={rootRef} className="relative shrink-0">
      {isRunning && job ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="relative overflow-hidden flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-white/15 bg-white/[0.07] hover:bg-white/[0.12] text-[11px] font-medium text-white transition whitespace-nowrap"
          title={`AI Vocal Isolator: ${job.stage} (${job.pct}%)`}
        >
          <span
            className="pointer-events-none absolute inset-y-0 left-0 opacity-25 transition-all duration-300"
            style={{ width: `${Math.max(5, job.pct)}%`, background: 'var(--accent)' }}
          />
          <Loader2 size={12} className="relative animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="relative font-mono tabular-nums">
            {compact ? `${job.pct}%` : `Separating Vocals... ${job.pct}%`}
          </span>
        </button>
      ) : (
        <button
          type="button"
          disabled={!track}
          onClick={() => setOpen((v) => !v)}
          className={`flex items-center gap-1.5 rounded-xl transition disabled:opacity-35 whitespace-nowrap ${
            compact || modeShortLabel
              ? 'px-2.5 py-1.5 border text-xs'
              : 'p-1.5 hover:bg-white/[0.08]'
          } ${
            isModifiedMix
              ? 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-white'
              : compact
                ? 'bg-white/[0.07] hover:bg-white/[0.13] border-white/10 text-white'
                : 'border-transparent'
          }`}
          style={!compact && !isModifiedMix ? { color: cachedEntry ? 'var(--accent)' : 'var(--text-muted)' } : undefined}
          title="AI Vocal Isolator (BS-RoFormer / Mel-Band RoFormer)"
        >
          {isCurrentActive && vocalPct === 0 ? <MicOff size={14} /> : <Mic2 size={14} />}
          {(compact || modeShortLabel) && (
            <span className="text-[11px] font-semibold tabular-nums">
              {modeShortLabel ?? 'Vocals'}
            </span>
          )}
        </button>
      )}

      {open && (
        <div
          className={`animate-pop-in absolute ${placementClass} ${alignClass} z-[88] w-[296px] rounded-2xl border border-white/14 bg-[#0f111a]/96 backdrop-blur-2xl shadow-2xl p-4 space-y-3`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white tracking-tight">AI Vocal Isolator</div>
              <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                {activeModelMeta?.architecture ?? 'RoFormer'} · 2-Stem Sync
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
