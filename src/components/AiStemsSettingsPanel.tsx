import React, { useEffect } from 'react';
import {
  Cpu,
  Download,
  HardDrive,
  Trash2,
  Check,
  Loader2,
  RefreshCw,
  Mic2,
  AlertTriangle,
  Zap,
} from 'lucide-react';
import { useStemsStore } from '../stores/useStemsStore';
import { formatBytes } from '../utils/format';
import type { StemPerformanceMode } from '../types';

const CACHE_LIMIT_OPTIONS = [
  { gb: 2, label: '2 GB' },
  { gb: 5, label: '5 GB (Domyślny)' },
  { gb: 10, label: '10 GB' },
  { gb: 20, label: '20 GB' },
  { gb: 0, label: 'Bez limitu' },
];

const PERFORMANCE_MODE_OPTIONS: Array<{
  mode: StemPerformanceMode;
  label: string;
  badge: string;
  desc: string;
}> = [
  {
    mode: 'fast',
    label: 'Szybki',
    badge: 'FP16 · Overlap 2 · Batch 4',
    desc: 'Do ~10× szybciej na GPU (kilkanaście sekund na utwór) z niemal identyczną jakością BS-RoFormer.',
  },
  {
    mode: 'balanced',
    label: 'Zbalansowany',
    badge: 'FP16 · Overlap 4 · Batch 4',
    desc: 'Złoty środek — gładsze przejścia w gęstych miksach, nadal bardzo szybko na GPU.',
  },
  {
    mode: 'studio',
    label: 'Studio Max',
    badge: 'FP32 · Overlap 8 · Batch 2',
    desc: 'Maksymalna precyzja (pełne 8 przejść bez kwantyzacji), wolniejsze przetwarzanie.',
  },
];

export const AiStemsSettingsPanel: React.FC = () => {
  const status = useStemsStore((s) => s.status);
  const loadingStatus = useStemsStore((s) => s.loadingStatus);
  const setupProgress = useStemsStore((s) => s.setupProgress);
  const refreshStatus = useStemsStore((s) => s.refreshStatus);
  const installEngine = useStemsStore((s) => s.installEngine);
  const downloadModel = useStemsStore((s) => s.downloadModel);
  const setSelectedModel = useStemsStore((s) => s.setSelectedModel);
  const setCacheLimitGb = useStemsStore((s) => s.setCacheLimitGb);
  const setPerformanceMode = useStemsStore((s) => s.setPerformanceMode);
  const clearCache = useStemsStore((s) => s.clearCache);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const busy = setupProgress.active || Boolean(status?.installing) || Boolean(status?.downloadingModel);
  const cacheLimitBytes = (status?.cacheLimitGb ?? 5) * 1024 * 1024 * 1024;
  const cacheUsedPct =
    cacheLimitBytes > 0 && status
      ? Math.min(100, Math.round((status.cacheBytes / cacheLimitBytes) * 100))
      : 0;

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">
            AI Vocal Isolator (Mel-Band / BS-RoFormer)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
            Lokalna separacja utworu na 2 zsynchronizowane ścieżki (Wokal + Instrumental) w izolowanym środowisku Python venv pod Linuxem — bez chmury i bez ręcznej konfiguracji.
          </p>
        </div>
        <button
          type="button"
          disabled={loadingStatus || busy}
          onClick={() => void refreshStatus()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-xs font-medium text-white/80 transition disabled:opacity-40 whitespace-nowrap"
        >
          <RefreshCw size={13} className={loadingStatus ? 'animate-spin' : ''} />
          <span>Odśwież status</span>
        </button>
      </div>

      {/* Engine Status & One-Click Installer */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: status?.installed ? 'color-mix(in srgb, var(--accent) 18%, transparent)' : 'rgba(255,255,255,0.06)',
                color: status?.installed ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              <Mic2 size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">
                {status?.installed ? 'Silnik audio-separator gotowy' : 'Silnik AI nie jest jeszcze zainstalowany'}
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                {status?.installed
                  ? `audio-separator ${status.audioSeparatorVersion ?? ''} · Python ${status.pythonVersion ?? '3'}`
                  : 'Automatycznie utworzy izolowany venv w ~/.config/999-vault-linux/venv'}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void installEngine()}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-[#0a0b0f] disabled:opacity-45 transition whitespace-nowrap shrink-0"
            style={{ background: 'var(--accent)' }}
          >
            {busy && setupProgress.kind === 'install' ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Download size={14} />
            )}
            <span>{status?.installed ? 'Zaktualizuj / Napraw silnik AI' : 'Zainstaluj silnik AI'}</span>
          </button>
        </div>

        {/* Live Setup / Model Download Progress Bar */}
        {setupProgress.active && (
          <div className="rounded-xl p-4 bg-black/35 border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="flex items-center gap-2 font-semibold text-white min-w-0">
                <Loader2 size={13.5} className="animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
                <span className="truncate">{setupProgress.step}</span>
              </span>
              <span className="font-mono font-semibold text-white tabular-nums shrink-0">
                {setupProgress.pct}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(3, setupProgress.pct)}%`,
                  background: 'linear-gradient(90deg, var(--accent), var(--accent-secondary))',
                }}
              />
            </div>
            {setupProgress.detail && (
              <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                {setupProgress.detail}
              </div>
            )}
          </div>
        )}

        {setupProgress.error && !setupProgress.active && (
          <div className="rounded-xl p-3.5 bg-rose-500/10 border border-rose-500/25 flex items-start gap-2.5 text-xs text-rose-200">
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-400" />
            <div className="min-w-0 break-words">{setupProgress.error}</div>
          </div>
        )}

        {/* Hardware & Paths Info Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 text-xs">
          <div className="rounded-xl p-3 bg-white/[0.025] border border-white/[0.06]">
            <div className="text-[11px] text-[var(--text-muted)] flex items-center justify-between gap-1.5">
              <span className="flex items-center gap-1.5">
                <Cpu size={12} />
                <span>Akceleracja sprzętowa</span>
              </span>
              {status?.installed && (
                <span
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md"
                  style={
                    status.gpuActive
                      ? {
                          background: 'color-mix(in srgb, var(--accent) 18%, transparent)',
                          color: 'var(--accent)',
                        }
                      : {
                          background: 'rgba(255,255,255,0.06)',
                          color: 'var(--text-muted)',
                        }
                  }
                >
                  {status.gpuActive ? 'GPU Aktywne' : 'CPU'}
                </span>
              )}
            </div>
            <div className="text-white font-medium mt-1 truncate">
              {status?.gpuBackend === 'cuda'
                ? status.gpuActive
                  ? 'NVIDIA CUDA GPU'
                  : 'NVIDIA GPU (Tryb CPU)'
                : status?.gpuBackend === 'rocm'
                  ? status.gpuActive
                    ? 'AMD ROCm GPU'
                    : 'AMD GPU (Tryb CPU)'
                  : 'Wielowątkowe CPU'}
            </div>
            <div
              className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate"
              title={[status?.gpuName, status?.gpuRuntimeLabel].filter(Boolean).join(' · ')}
            >
              {status?.gpuBackend === 'rocm' && status.installed && !status.gpuActive
                ? status.amdGfxTarget?.startsWith('gfx12')
                  ? 'Kliknij „Zaktualizuj / Napraw silnik AI”, aby włączyć RDNA 4 (ROCm 7.2)'
                  : 'Kliknij „Zaktualizuj / Napraw silnik AI”, aby włączyć AMD ROCm GPU'
                : [status?.gpuName, status?.gpuRuntimeLabel].filter(Boolean).join(' · ') || 'Wykrywanie sprzętu...'}
            </div>
          </div>

          <div className="rounded-xl p-3 bg-white/[0.025] border border-white/[0.06]">
            <div className="text-[11px] text-[var(--text-muted)]">Izolowane środowisko venv</div>
            <div className="text-white font-mono text-[11px] mt-1 truncate" title={status?.venvDir}>
              {status?.venvDir ?? '~/.config/999-vault-linux/venv'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              FFmpeg: {status?.ffmpegFound ? 'Wykryty' : 'Zalecany (sudo pacman/apt install ffmpeg)'}
            </div>
          </div>

          <div className="rounded-xl p-3 bg-white/[0.025] border border-white/[0.06]">
            <div className="text-[11px] text-[var(--text-muted)]">Katalog wag modeli</div>
            <div className="text-white font-mono text-[11px] mt-1 truncate" title={status?.modelsDir}>
              {status?.modelsDir ?? '~/.config/999-vault-linux/models'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
              Pobrane modele: {status?.downloadedModels.length ?? 0} / {status?.availableModels.length ?? 3}
            </div>
          </div>
        </div>
      </div>

      {/* GPU / CPU Speed & Quality Preset */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-3.5">
        <div className="flex items-center gap-2.5">
          <Zap size={16} style={{ color: 'var(--accent)' }} className="shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-white">Tryb szybkości separacji</h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Kontroluje precyzję FP16/FP32, rozmiar wsadu (batch) oraz nakładanie okien (overlap) podczas separacji.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {PERFORMANCE_MODE_OPTIONS.map((opt) => {
            const active = (status?.performanceMode ?? 'fast') === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => void setPerformanceMode(opt.mode)}
                className={`text-left rounded-xl p-3.5 border transition ${
                  active
                    ? 'border-[var(--accent)]/60 bg-[var(--accent)]/[0.08]'
                    : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.045]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{opt.label}</span>
                  {active && <Check size={13} style={{ color: 'var(--accent)' }} className="shrink-0" />}
                </div>
                <div className="text-[10.5px] font-mono text-[var(--accent)]/90 mt-1">{opt.badge}</div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* RoFormer Models Selection & Download */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Modele separacji (BS-RoFormer / Mel-Band RoFormer)</h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Wagi pobierają się automatycznie przy pierwszym użyciu lub ręcznie przyciskiem poniżej.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !status?.installed}
            onClick={() => void downloadModel(status?.selectedModel)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white disabled:opacity-40 transition whitespace-nowrap"
          >
            {busy && setupProgress.kind === 'model' ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Download size={13} />
            )}
            <span>Pobierz wybrany model</span>
          </button>
        </div>

        <div className="space-y-2.5">
          {(status?.availableModels ?? []).map((model) => {
            const isSelected = status?.selectedModel === model.filename;
            const isDownloaded = status?.downloadedModels.includes(model.filename) ?? false;
            return (
              <div
                key={model.id}
                onClick={() => void setSelectedModel(model.filename)}
                className={`cursor-pointer rounded-xl p-4 border transition flex flex-wrap items-center justify-between gap-4 ${
                  isSelected
                    ? 'border-[var(--accent)]/60 bg-[var(--accent)]/[0.07]'
                    : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.045]'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-white">{model.name}</span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="text-[var(--text-secondary)]">{model.architecture}</span>
                    <span className="text-[var(--text-muted)]">·</span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                      ~{model.approxSizeMB} MB
                    </span>
                    {model.recommended && (
                      <span className="text-[11px] font-medium" style={{ color: 'var(--accent)' }}>
                        · Zalecany
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">{model.description}</div>
                  <div className="text-[10.5px] font-mono text-[var(--text-muted)] truncate">
                    {model.filename}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isDownloaded ? (
                    <span className="flex items-center gap-1 text-xs font-medium text-emerald-400">
                      <Check size={13.5} />
                      <span>Pobrany</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || !status?.installed}
                      onClick={(e) => {
                        e.stopPropagation();
                        void downloadModel(model.filename);
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white disabled:opacity-40 transition whitespace-nowrap"
                    >
                      <Download size={12.5} />
                      <span>Pobierz model</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Local Stems Disk Cache Management */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <HardDrive size={17} className="text-[var(--text-muted)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Lokalny Cache Stemów (LRU)</div>
              <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                {status?.cacheDir ?? '~/.cache/999-vault/stems'}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={!status || status.cacheBytes === 0}
            onClick={() => void clearCache()}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/25 text-xs font-semibold text-rose-200 disabled:opacity-35 transition whitespace-nowrap"
          >
            <Trash2 size={13} />
            <span>Wyczyść cache</span>
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] tabular-nums">
            <span>
              Zapisane utwory: <strong className="text-white">{status?.cacheCount ?? 0}</strong>
            </span>
            <span className="font-mono text-white">
              {formatBytes(status?.cacheBytes ?? 0)}
              {status && status.cacheLimitGb > 0 ? ` / ${status.cacheLimitGb} GB` : ' / Bez limitu'}
            </span>
          </div>
          {status && status.cacheLimitGb > 0 && (
            <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${cacheUsedPct}%`, background: 'var(--accent)' }}
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-[var(--text-secondary)]">
            Limit rozmiaru cache (najstarsze utwory usuwane automatycznie po przekroczeniu):
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            {CACHE_LIMIT_OPTIONS.map((opt) => {
              const active = (status?.cacheLimitGb ?? 5) === opt.gb;
              return (
                <button
                  key={opt.gb}
                  type="button"
                  onClick={() => void setCacheLimitGb(opt.gb)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition whitespace-nowrap ${
                    active ? 'text-[#0a0b0f] font-semibold' : 'text-white/70 hover:text-white'
                  }`}
                  style={active ? { background: 'var(--accent)' } : undefined}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
