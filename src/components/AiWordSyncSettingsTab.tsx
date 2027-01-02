import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  HardDrive,
  ListMusic,
  Loader2,
  PauseCircle,
  RefreshCw,
  Square,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import { useLyricSyncStore } from '../stores/useLyricSyncStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useUIStore } from '../stores/useUIStore';
import { formatBytes } from '../utils/format';
import {
  formatAlignmentEngineLabel,
  formatAlignmentSourceShortTag,
  formatGpuOwnerLabel,
  isEntryWave9,
  resolveAlignmentAudioSource,
  type AlignmentEngineId,
  type DeleteWordSyncCacheScope,
  type HybridLanguagePref,
  type LyricSyncMode,
} from '../audio/lyricSyncTypes';

const ALIGNMENT_MODES: Array<{
  mode: LyricSyncMode;
  label: string;
  badge: string;
  desc: string;
}> = [
  {
    mode: 'fast',
    label: 'Fast',
    badge: 'Single Window · Low Overhead',
    desc: 'Quick forced alignment across standard verse/hook bars with minimal GPU/CPU wait.',
  },
  {
    mode: 'balanced',
    label: 'Balanced',
    badge: 'Recommended Default',
    desc: 'Best balance of crisp word onsets, natural tail trimming, and speed on long tracks.',
  },
  {
    mode: 'precision',
    label: 'High Precision',
    badge: 'Tighter Context · Best Boundaries',
    desc: 'Extra window overlap and refined boundary pass for rapid double-time flows and uncut sessions.',
  },
];

const UNLOAD_OPTIONS: Array<{ value: 0 | 90 | 300; label: string }> = [
  { value: 0, label: '0s (Immediate)' },
  { value: 90, label: '90s (Default)' },
  { value: 300, label: '300s (5 min)' },
];

function formatSpeed(bps?: number): string | null {
  if (!bps || bps <= 0) return null;
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

function formatEta(sec?: number | null): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return null;
  if (sec < 60) return `${Math.round(sec)}s left`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s left`;
}

export const AiWordSyncSettingsTab: React.FC = () => {
  const settings = useLyricSyncStore((s) => s.settings);
  const env = useLyricSyncStore((s) => s.env);
  const loadingEnv = useLyricSyncStore((s) => s.loadingEnv);
  const provenanceSummary = useLyricSyncStore((s) => s.provenanceSummary);
  const engineAvailability = useLyricSyncStore((s) => s.engineAvailability);
  const entriesByTrackEngine = useLyricSyncStore((s) => s.entriesByTrackEngine);
  const setupProgress = useLyricSyncStore((s) => s.setupProgress);
  const setupLogs = useLyricSyncStore((s) => s.setupLogs);
  const batchState = useLyricSyncStore((s) => s.batchState);
  const activeDualRun = useLyricSyncStore((s) => s.activeDualRun);
  const alignProgressByTrack = useLyricSyncStore((s) => s.alignProgressByTrack);
  const cancelAlign = useLyricSyncStore((s) => s.cancelAlign);

  const refreshEnvironment = useLyricSyncStore((s) => s.refreshEnvironment);
  const refreshEngineAvailability = useLyricSyncStore((s) => s.refreshEngineAvailability);
  const refreshProvenance = useLyricSyncStore((s) => s.refreshProvenance);
  const refreshBatchStatus = useLyricSyncStore((s) => s.refreshBatchStatus);
  const updateSettings = useLyricSyncStore((s) => s.updateSettings);
  const installEngine = useLyricSyncStore((s) => s.installEngine);
  const downloadModel = useLyricSyncStore((s) => s.downloadModel);
  const downloadHybridModels = useLyricSyncStore((s) => s.downloadHybridModels);
  const loadTrackEngines = useLyricSyncStore((s) => s.loadTrackEngines);
  const alignTrack = useLyricSyncStore((s) => s.alignTrack);
  const alignTrackBothEngines = useLyricSyncStore((s) => s.alignTrackBothEngines);
  const deleteWordSyncCache = useLyricSyncStore((s) => s.deleteWordSyncCache);
  const preferredEngineByTrack = useLyricSyncStore((s) => s.preferredEngineByTrack);
  const openCompareModal = useLyricSyncStore((s) => s.openCompareModal);
  const setActiveModel = useLyricSyncStore((s) => s.setActiveModel);
  const deleteModel = useLyricSyncStore((s) => s.deleteModel);
  const uninstallEngine = useLyricSyncStore((s) => s.uninstallEngine);
  const cancelJob = useLyricSyncStore((s) => s.cancelJob);
  const clearCache = useLyricSyncStore((s) => s.clearCache);
  const unloadWorker = useLyricSyncStore((s) => s.unloadWorker);
  const enqueueBatchAlignment = useLyricSyncStore((s) => s.enqueueBatchAlignment);
  const cancelBatchAlignment = useLyricSyncStore((s) => s.cancelBatchAlignment);
  const clearCompletedBatch = useLyricSyncStore((s) => s.clearCompletedBatch);
  const queueIds = usePlayerStore((s) => s.queueIds);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const tracks = useLibraryStore((s) => s.tracks);
  const playlists = usePlaylistStore((s) => s.playlists);
  const pushToast = useUIStore((s) => s.pushToast);

  const [logsOpen, setLogsOpen] = useState(false);
  const [batchIssuesOpen, setBatchIssuesOpen] = useState(false);
  const [batchSource, setBatchSource] = useState<string>('queue');
  const [batchForce, setBatchForce] = useState(false);
  const [includeUnknownUpgrade, setIncludeUnknownUpgrade] = useState(false);
  const [forceOverwriteWave9, setForceOverwriteWave9] = useState(false);
  const [runningBoth, setRunningBoth] = useState(false);
  const [resyncingCurrent, setResyncingCurrent] = useState(false);
  const [resyncStartedAt, setResyncStartedAt] = useState<number | null>(null);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [clearCurrentOpen, setClearCurrentOpen] = useState(false);
  const [clearCurrentScopeMode, setClearCurrentScopeMode] = useState<'active' | 'all'>('active');
  const [clearingCurrent, setClearingCurrent] = useState(false);
  const [downloadingHybrid, setDownloadingHybrid] = useState(false);

  useEffect(() => {
    if (!runningBoth && !resyncingCurrent && !batchState.active) return;
    const t = window.setInterval(() => setNowTs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [runningBoth, resyncingCurrent, batchState.active]);

  const formatElapsed = (startedAt?: number | null): string => {
    if (!startedAt) return '0s';
    const sec = Math.max(0, Math.floor((nowTs - startedAt) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  const currentTrack = useMemo(
    () => (currentTrackId ? tracks.find((t) => t.id === currentTrackId) ?? null : null),
    [currentTrackId, tracks]
  );
  const currentTrackEngines = currentTrackId ? entriesByTrackEngine[currentTrackId] : undefined;
  const currentActiveEngine: AlignmentEngineId = currentTrackId
    ? preferredEngineByTrack[currentTrackId] ?? settings.defaultAlignmentEngine
    : settings.defaultAlignmentEngine;
  const currentAlignProgress = currentTrackId ? alignProgressByTrack[currentTrackId] : undefined;
  const hybridCap = engineAvailability?.whisper_v3_hybrid ?? null;

  const wave9TargetEngine: AlignmentEngineId = hybridCap?.ready
    ? 'whisper_v3_hybrid'
    : settings.defaultAlignmentEngine;

  const upgradeCandidateIds = useMemo(() => {
    const fm = provenanceSummary?.upgradeableFullMixIds ?? [];
    const unk = includeUnknownUpgrade ? (provenanceSummary?.upgradeableUnknownIds ?? []) : [];
    return Array.from(new Set([...fm, ...unk]));
  }, [provenanceSummary, includeUnknownUpgrade]);

  const wave9UpgradeCandidateIds = useMemo(() => {
    const engBucket = provenanceSummary?.perEngine?.[wave9TargetEngine];
    if (engBucket) {
      return Array.from(new Set([...engBucket.outdatedWave9Ids, ...engBucket.upgradeableFullMixIds]));
    }
    const outdated = provenanceSummary?.outdatedWave9Ids ?? [];
    const fm = provenanceSummary?.upgradeableFullMixIds ?? [];
    return Array.from(new Set([...outdated, ...fm]));
  }, [provenanceSummary, wave9TargetEngine]);

  const wave9TargetIds = useMemo(() => {
    if (!forceOverwriteWave9) return wave9UpgradeCandidateIds;
    return queueIds.length > 0 ? queueIds : wave9UpgradeCandidateIds;
  }, [forceOverwriteWave9, queueIds, wave9UpgradeCandidateIds]);

  const selectedBatchTarget = useMemo(() => {
    if (batchSource === 'queue') {
      return {
        label: `Current Queue (${queueIds.length})`,
        trackIds: queueIds,
      };
    }
    const pl = playlists.find((p) => p.id === batchSource);
    if (!pl) {
      return {
        label: `Current Queue (${queueIds.length})`,
        trackIds: queueIds,
      };
    }
    return {
      label: `Playlist: ${pl.name}`,
      trackIds: pl.trackIds,
    };
  }, [batchSource, queueIds, playlists]);

  useEffect(() => {
    void refreshEnvironment();
    void refreshEngineAvailability();
    void refreshProvenance();
    void refreshBatchStatus();
  }, [refreshEnvironment, refreshEngineAvailability, refreshProvenance, refreshBatchStatus]);

  useEffect(() => {
    if (!currentTrackId) return;
    void loadTrackEngines(currentTrackId);
  }, [currentTrackId, loadTrackEngines]);

  const handleDownloadHybridModels = async () => {
    setDownloadingHybrid(true);
    try {
      const res = await downloadHybridModels();
      if (res.ok) {
        pushToast('Hybrid Models Ready', 'Whisper large-v3 and wav2vec2-large cached locally.', 'success');
      } else {
        pushToast('Hybrid Download Failed', res.error || 'Could not download hybrid models.', 'error');
      }
    } finally {
      setDownloadingHybrid(false);
    }
  };

  const handleRunBothAndCompare = async () => {
    if (!currentTrackId) return;
    setRunningBoth(true);
    try {
      const res = await alignTrackBothEngines(currentTrackId);
      if (res.ok) {
        pushToast('Dual-Engine Ready', 'Both alignments completed. Opening A/B comparison.', 'success');
        openCompareModal(currentTrackId);
      } else {
        pushToast(
          'Dual-Engine Partial/Failed',
          res.errors.join(' | ') || 'One or both engines failed.',
          'warning'
        );
        await loadTrackEngines(currentTrackId);
      }
    } finally {
      setRunningBoth(false);
    }
  };

  const handleForceResyncCurrent = async () => {
    if (!currentTrackId) return;
    setResyncingCurrent(true);
    try {
      const res = await alignTrack(currentTrackId, {
        engineId: currentActiveEngine,
        force: true,
        forceRegenerate: true,
      });
      if (res.ok) {
        pushToast(
          'Force Re-sync Complete',
          `Re-aligned with ${formatAlignmentEngineLabel(currentActiveEngine)}.`,
          'success'
        );
        void refreshProvenance();
      } else {
        pushToast(
          'Force Re-sync Failed',
          res.error || 'Previous cached alignment was preserved.',
          'error'
        );
      }
    } finally {
      setResyncingCurrent(false);
      setResyncStartedAt(null);
    }
  };

  const handleConfirmClearCurrent = async () => {
    if (!currentTrackId) return;
    const scope: DeleteWordSyncCacheScope =
      clearCurrentScopeMode === 'all'
        ? 'all'
        : currentActiveEngine === 'whisper_v3_hybrid'
          ? 'hybrid'
          : 'mms';
    setClearingCurrent(true);
    try {
      const res = await deleteWordSyncCache(currentTrackId, scope);
      if (res.ok) {
        setClearCurrentOpen(false);
        pushToast(
          'Word-Sync Cache Cleared',
          `Removed ${res.deleted.length} cache file(s). Audio, stems, and .lrc files were kept.`,
          'info'
        );
        void refreshProvenance();
      } else {
        pushToast('Clear Failed', res.error || 'Could not clear word-sync cache.', 'error');
      }
    } finally {
      setClearingCurrent(false);
    }
  };

  const handleCopyInstallCmd = () => {
    if (!hybridCap?.rocmSafeInstallCommand) return;
    void navigator.clipboard?.writeText(hybridCap.rocmSafeInstallCommand).then(() => {
      pushToast('Copied Command', 'ROCm-safe pip command copied to clipboard.', 'info');
    });
  };

  const busy =
    setupProgress?.status === 'installing' ||
    setupProgress?.status === 'downloading' ||
    setupProgress?.status === 'self_testing';

  const handleInstall = async (backend: 'auto' | 'cpu') => {
    const res = await installEngine({ backend, modelId: settings.activeModelId });
    if (res.ok) {
      pushToast('AI Word-Sync Ready', 'MMS-300M CTC engine verified and ready offline.', 'success');
    } else if (!/cancel/i.test(res.error ?? '')) {
      pushToast('AI Word-Sync Install Failed', res.error || 'Setup failed.', 'error');
    }
  };

  const handleClearCache = async () => {
    const res = await clearCache();
    pushToast('Word-Sync Cache Cleared', `Removed ${res.cleared} cached alignment files.`, 'info');
  };

  const handleUninstall = async () => {
    await uninstallEngine();
    pushToast(
      'AI Word-Sync Removed',
      'Removed sibling word-sync-venv & models. Your AI Stems environment was untouched.',
      'info'
    );
  };

  const speedLabel = formatSpeed(setupProgress?.speedBps);
  const etaLabel = formatEta(setupProgress?.etaSec);
  const dlMB =
    typeof setupProgress?.downloadedBytes === 'number'
      ? (setupProgress.downloadedBytes / (1024 * 1024)).toFixed(1)
      : null;
  const totalMB =
    typeof setupProgress?.totalBytes === 'number' && setupProgress.totalBytes > 0
      ? (setupProgress.totalBytes / (1024 * 1024)).toFixed(1)
      : null;

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">
            AI Word-Sync (MMS-300M CTC Forced Aligner)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
            Optional local, offline forced alignment upgrading line-synced `.lrc` lyrics into crisp word-by-word karaoke timing &amp; true vocal end points (`speechEndMs`). Runs in its own sibling Python venv — never touches your AI Stems environment.
          </p>
        </div>
        <button
          type="button"
          disabled={loadingEnv || busy}
          onClick={() => void refreshEnvironment()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-xs font-medium text-white/80 transition disabled:opacity-40 whitespace-nowrap"
        >
          <RefreshCw size={13} className={loadingEnv ? 'animate-spin' : ''} />
          <span>Refresh Status</span>
        </button>
      </div>

      {/* Engine Status & One-Click Installer Card */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  env?.ready
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                    : env?.installed
                      ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                      : 'bg-white/[0.06] border-white/[0.12] text-white/70'
                }`}
              >
                {env?.ready ? <Check size={12} /> : <Wand2 size={12} />}
                {env?.ready
                  ? 'Engine Ready (Offline)'
                  : env?.installed
                    ? 'Model Missing'
                    : 'Not Installed'}
              </span>

              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border bg-white/[0.05] border-white/[0.1] text-white/80">
                <Cpu size={12} />
                {env?.backend === 'rocm' && env.gpuActive
                  ? `ROCm GPU · ${env.runtimeLabel || 'Active'}`
                  : env?.backend === 'cuda' && env.gpuActive
                    ? 'CUDA GPU'
                    : 'CPU Mode'}
              </span>

              {env?.warmWorkerLoaded && (
                <button
                  type="button"
                  onClick={() => void unloadWorker()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/30 text-violet-200 transition"
                >
                  <Zap size={11} />
                  Warm Worker · Unload VRAM
                </button>
              )}

              {env?.aiStemsVenvDetected && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-mono border bg-sky-500/10 border-sky-400/25 text-sky-200">
                  AI Stems Venv Read-Only ({env.aiStemsPythonVersion || 'Detected'})
                </span>
              )}
            </div>

            {env?.gpuName && (
              <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                Device: {env.gpuName}
                {env.pythonVersion ? ` · Python ${env.pythonVersion}` : ''}
                {env.ffmpegFound ? ' · ffmpeg OK' : ' · ffmpeg missing'}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!env?.ready && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleInstall('auto')}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition disabled:opacity-45 whitespace-nowrap"
                  style={{ background: 'var(--accent)', color: '#0a0b0f' }}
                >
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  Install &amp; Download Model
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleInstall('cpu')}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-xs font-medium text-white/85 transition disabled:opacity-45 whitespace-nowrap"
                >
                  Install CPU-Only
                </button>
              </>
            )}

            {(env?.canFallbackToCpu || setupProgress?.canFallbackToCpu) && !busy && (
              <button
                type="button"
                onClick={() => void handleInstall('cpu')}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-xs font-semibold text-amber-200 transition whitespace-nowrap"
              >
                <AlertTriangle size={13} />
                Retry on CPU
              </button>
            )}

            {env?.installed && !busy && (
              <button
                type="button"
                onClick={() => void handleUninstall()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-xs font-semibold text-rose-200 transition whitespace-nowrap"
              >
                <Trash2 size={13} />
                Uninstall Engine
              </button>
            )}
          </div>
        </div>

        {/* Persistent Progress & Log Drawer */}
        {setupProgress && (busy || setupProgress.status === 'error' || setupProgress.status === 'cancelled') && (
          <div className="rounded-xl bg-black/35 border border-white/[0.08] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                {busy && <Loader2 size={13} className="animate-spin text-[var(--accent)] shrink-0" />}
                {setupProgress.status === 'error' && (
                  <AlertTriangle size={13} className="text-rose-400 shrink-0" />
                )}
                <span className="font-medium text-white truncate">
                  {setupProgress.stageIndex && setupProgress.stageTotal
                    ? `[${setupProgress.stageIndex}/${setupProgress.stageTotal}] `
                    : ''}
                  {setupProgress.stageLabel || 'Working…'}
                </span>
              </div>

              <div className="flex items-center gap-2.5 shrink-0 font-mono text-[11px] text-white/75 tabular-nums">
                {dlMB && totalMB && (
                  <span>
                    {dlMB} / {totalMB} MB
                  </span>
                )}
                {speedLabel && <span>{speedLabel}</span>}
                {etaLabel && <span>{etaLabel}</span>}
                <span className="font-bold text-white">{Math.round(setupProgress.percent ?? 0)}%</span>
                {busy && (
                  <button
                    type="button"
                    onClick={() => void cancelJob()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-[10.5px] font-sans font-semibold text-rose-200"
                  >
                    <Square size={9} fill="currentColor" />
                    Cancel
                  </button>
                )}
              </div>
            </div>

            <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${Math.max(2, Math.min(100, setupProgress.percent ?? 0))}%`,
                  background: setupProgress.status === 'error' ? '#f43f5e' : 'var(--accent)',
                }}
              />
            </div>

            {setupProgress.error && (
              <p className="text-[11px] text-rose-300 leading-relaxed">{setupProgress.error}</p>
            )}

            {setupLogs.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setLogsOpen((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-white/60 hover:text-white transition"
                >
                  {logsOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  Install Logs ({setupLogs.length})
                </button>
                {logsOpen && (
                  <pre className="mt-2 max-h-40 overflow-y-auto rounded-lg bg-black/55 border border-white/[0.06] p-2.5 text-[10.5px] font-mono text-white/70 whitespace-pre-wrap break-all">
                    {setupLogs.join('\n')}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3 Alignment Mode Cards */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-white/60">
          Alignment Mode
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {ALIGNMENT_MODES.map((opt) => {
            const active = settings.alignmentMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => void updateSettings({ alignmentMode: opt.mode })}
                className={`text-left rounded-2xl p-4 border transition ${
                  active
                    ? 'bg-white/[0.08] border-[var(--accent)]/60 shadow-lg'
                    : 'bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.08]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white">{opt.label}</span>
                  {active && (
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ background: 'var(--accent)', boxShadow: '0 0 8px var(--accent)' }}
                    />
                  )}
                </div>
                <div className="text-[10.5px] font-mono text-white/55 mt-1">{opt.badge}</div>
                <p className="text-[11px] text-[var(--text-secondary)] mt-2 leading-relaxed">
                  {opt.desc}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Controls */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Default Sync Mode */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-white">Default Sync Mode</label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
              {(['standard', 'ai'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => void updateSettings({ defaultSyncMode: m })}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                    settings.defaultSyncMode === m
                      ? 'bg-white text-black'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {m === 'standard' ? 'Standard LRC' : 'AI Word-Sync'}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-white/45">
              Switch per track anytime via the toolbar pill in Fullscreen Karaoke.
            </p>
          </div>

          {/* Timing Pacing */}
          {/* Instant A/B reality check: flip between paced lyrics and the raw
           * aligner output on cached tracks without waiting 4 minutes for the GPU
           * to chew through the song again. */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-white">Timing Pacing</label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
              {(['balanced', 'raw'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void updateSettings({ timingPacingMode: p })}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                    settings.timingPacingMode === p
                      ? 'bg-white text-black'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {p === 'balanced' ? 'Balanced' : 'Raw Aligner'}
                </button>
              ))}
            </div>
            {/* Default to `Balanced` because most humans prefer lyrics that move with
             * the vocal instead of teleporting for 18ms and stalling for 5 seconds. */}
            <p className="text-[11px] text-white/45">
              Repairs rushed words and dragged line endings live on cached tracks with zero re-alignment.
            </p>
          </div>

          {/* Idle VRAM Unload */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-white">Idle VRAM Unload</label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
              {UNLOAD_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => void updateSettings({ idleVramUnloadSec: opt.value })}
                  className={`py-1.5 rounded-lg text-[11px] font-mono font-semibold transition ${
                    settings.idleVramUnloadSec === opt.value
                      ? 'bg-white text-black'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {opt.value}s
                </button>
              ))}
            </div>
            <p className="text-[11px] text-white/45">
              Releases the warm Python worker &amp; VRAM automatically when idle.
            </p>
          </div>
        </div>

        {/* Word Lead Slider */}
        <div className="space-y-2 pt-3 border-t border-white/[0.07]">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">Word Lead Timing</span>
            <span className="font-mono tabular-nums text-white/85">
              {settings.wordLeadMs > 0 ? `+${settings.wordLeadMs}` : settings.wordLeadMs}ms
            </span>
          </div>
          <input
            type="range"
            min={-500}
            max={500}
            step={10}
            value={settings.wordLeadMs}
            onChange={(e) => void updateSettings({ wordLeadMs: parseInt(e.target.value, 10) })}
            className="vault-slider w-full"
          />
          <div className="flex justify-between text-[10.5px] text-white/45 font-mono">
            <span>-500ms (Earlier)</span>
            <span>-30ms (Default)</span>
            <span>+500ms (Later)</span>
          </div>
        </div>

        {/* Pre-cache & Audio Source Priority */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/[0.07]">
          <label className="inline-flex items-center gap-2.5 text-xs text-white/90 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.preCacheNextTrack}
              onChange={(e) => void updateSettings({ preCacheNextTrack: e.target.checked })}
              className="accent-[var(--accent)]"
            />
            <span>
              Pre-cache next track in queue
              <span className="block text-[10.5px] text-white/45">
                Off by default — yields automatically whenever AI Stems or MP4 VAAPI uses the GPU.
              </span>
            </span>
          </label>

          <label className="inline-flex items-center gap-2.5 text-xs text-white/90 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.preferRawVocals}
              onChange={(e) => void updateSettings({ preferRawVocals: e.target.checked })}
              className="accent-[var(--accent)]"
            />
            <span>
              Prefer Raw Vocals stem when available
              <span className="block text-[10.5px] text-white/45 font-mono">
                vocals_dry → vocals → bandpass_mix
              </span>
            </span>
          </label>
        </div>
      </div>

      {/* Audio Source Provenance & Safe Upgrade Card */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wand2 size={14} className="text-emerald-300" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white/75">
              Audio Source Provenance
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void refreshProvenance()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-[10.5px] font-medium text-white/75 transition"
          >
            <RefreshCw size={11} />
            <span>Rescan</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-3">
            <div className="text-lg font-bold font-mono text-emerald-200 tabular-nums">
              {provenanceSummary?.rawVocalsCount ?? 0}
            </div>
            <div className="text-[10.5px] text-emerald-100/75 mt-0.5">Raw Vocals</div>
          </div>
          <div className="rounded-xl bg-sky-500/10 border border-sky-400/25 p-3">
            <div className="text-lg font-bold font-mono text-sky-200 tabular-nums">
              {provenanceSummary?.fullMixCount ?? 0}
            </div>
            <div className="text-[10.5px] text-sky-100/75 mt-0.5">Full Mix</div>
          </div>
          <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-3">
            <div className="text-lg font-bold font-mono text-amber-200 tabular-nums">
              {provenanceSummary?.unknownCount ?? 0}
            </div>
            <div className="text-[10.5px] text-amber-100/75 mt-0.5">Legacy / Unknown</div>
          </div>
        </div>

        <p className="text-[11px] text-white/55 leading-relaxed">
          Legacy caches without recorded provenance are shown honestly as{' '}
          <span className="font-mono text-amber-200/90">Unknown</span>. Upgrading writes atomically
          with a single rollback backup (<span className="font-mono text-white/70">.prev.json</span>)
          and never silently overwrites an existing Raw Vocals alignment with Full Mix.
        </p>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-[11px] text-white/70 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeUnknownUpgrade}
              onChange={(e) => setIncludeUnknownUpgrade(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>
              Include Legacy / Unknown tracks with ready vocal stems (
              {provenanceSummary?.upgradeableUnknownIds.length ?? 0})
            </span>
          </label>

          <button
            type="button"
            disabled={busy || !env?.ready || upgradeCandidateIds.length === 0}
            onClick={async () => {
              const res = await enqueueBatchAlignment(upgradeCandidateIds, {
                force: true,
                preferRawVocals: true,
                allowDowngradeToFullMix: false,
                label: `Upgrade to Raw Vocals (${upgradeCandidateIds.length})`,
              });
              if (res.ok) {
                pushToast(
                  'Raw Vocals Upgrade Queued',
                  `${res.enqueued} track${res.enqueued === 1 ? '' : 's'} queued sequentially through gpuLock.`,
                  'success'
                );
              } else {
                pushToast('Upgrade Queue', res.error || 'Could not start upgrade queue.', 'error');
              }
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-semibold text-emerald-200 transition disabled:opacity-40 cursor-pointer"
          >
            <Wand2 size={13} />
            <span>
              Upgrade Ready Full-Mix Tracks → Raw Vocals ({upgradeCandidateIds.length})
            </span>
          </button>
        </div>

        {/* Wave 9 Pipeline Upgrade Summary */}
        <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
          {provenanceSummary?.perEngine && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10.5px] font-mono">
              <div className="rounded-lg bg-black/25 border border-white/[0.07] px-3 py-2 text-white/75">
                <span className="text-white/95 font-semibold">MMS-300M:</span>{' '}
                {provenanceSummary.perEngine.mms_300m.totalCached} cached ·{' '}
                <span className="text-emerald-300">{provenanceSummary.perEngine.mms_300m.rawVocalsCount} raw</span> ·{' '}
                <span className="text-sky-300">{provenanceSummary.perEngine.mms_300m.fullMixCount} mix</span> ·{' '}
                <span className="text-amber-200">{provenanceSummary.perEngine.mms_300m.unknownCount} ?</span>
              </div>
              <div className="rounded-lg bg-black/25 border border-white/[0.07] px-3 py-2 text-white/75">
                <span className="text-white/95 font-semibold">Hybrid:</span>{' '}
                {provenanceSummary.perEngine.whisper_v3_hybrid.totalCached} cached ·{' '}
                <span className="text-emerald-300">{provenanceSummary.perEngine.whisper_v3_hybrid.wave9UpToDateCount} W9</span> ·{' '}
                <span className="text-amber-300">{provenanceSummary.perEngine.whisper_v3_hybrid.wave9OutdatedCount} Pre-W9</span>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-[11px] font-mono text-white/80">
                Target: <strong className="text-violet-200">{formatAlignmentEngineLabel(wave9TargetEngine)}</strong>{' '}
                <span className="text-white/35">·</span> Wave 9:{' '}
                <strong className="text-emerald-300">
                  {provenanceSummary?.perEngine?.[wave9TargetEngine]?.wave9UpToDateCount ??
                    provenanceSummary?.wave9UpToDateCount ??
                    0}
                </strong>{' '}
                <span className="text-white/35">|</span> Pre-Wave 9:{' '}
                <strong className="text-amber-300">
                  {provenanceSummary?.perEngine?.[wave9TargetEngine]?.wave9OutdatedCount ??
                    provenanceSummary?.wave9OutdatedCount ??
                    0}
                </strong>
              </div>
              <label className="inline-flex items-center gap-2 text-[11px] text-white/65 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={forceOverwriteWave9}
                  onChange={(e) => setForceOverwriteWave9(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>
                  Force overwrite current queue ({queueIds.length}) with {formatAlignmentEngineLabel(wave9TargetEngine)}
                </span>
              </label>
            </div>
            <button
              type="button"
              disabled={busy || !env?.ready || wave9TargetIds.length === 0}
              onClick={async () => {
                if (wave9TargetIds.length === 0) {
                  pushToast('Upgrade Outdated', 'No outdated tracks found to upgrade.', 'info');
                  return;
                }
                const res = await enqueueBatchAlignment(wave9TargetIds, {
                  engineId: wave9TargetEngine,
                  language: settings.hybridLanguage,
                  force: true,
                  preferRawVocals: true,
                  allowDowngradeToFullMix: false,
                  label: forceOverwriteWave9
                    ? `Force ${formatAlignmentEngineLabel(wave9TargetEngine)} W9 (${wave9TargetIds.length})`
                    : `Upgrade to Wave 9 (${formatAlignmentEngineLabel(wave9TargetEngine)}, ${wave9TargetIds.length})`,
                });
                if (res.ok) {
                  pushToast(
                    'Wave 9 Upgrade Queued',
                    `${res.enqueued} track${res.enqueued === 1 ? '' : 's'} queued on ${formatAlignmentEngineLabel(wave9TargetEngine)} through gpuLock.`,
                    'success'
                  );
                } else {
                  pushToast('Wave 9 Upgrade', res.error || 'Could not start Wave 9 upgrade queue.', 'error');
                }
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-xs font-semibold text-violet-100 transition disabled:opacity-40 cursor-pointer"
              title={`Queues ${wave9TargetIds.length} track(s) on ${formatAlignmentEngineLabel(wave9TargetEngine)}`}
            >
              <RefreshCw size={13} />
              <span>
                {forceOverwriteWave9
                  ? `Force Re-sync ${formatAlignmentEngineLabel(wave9TargetEngine)} (${wave9TargetIds.length})`
                  : `Upgrade Outdated to Wave 9 (${wave9TargetIds.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Batch Queue / Playlist Alignment */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ListMusic size={14} className="text-[var(--accent)]" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white/75">
              Batch Queue / Playlist Alignment
            </h3>
          </div>
          <span className="text-[10.5px] font-mono text-white/45">
            Warm Worker · Skips Cached · Auto-Yields GPU
          </span>
        </div>

        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          Pre-align an entire playback queue or playlist sequentially on the warm local worker.
          Already-cached tracks for the active model &amp; mode are skipped automatically, and your{' '}
          <span className="font-mono text-white/75">.lrc</span> files on disk are never modified.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={batchSource}
            onChange={(e) => setBatchSource(e.target.value)}
            className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-black/30 border border-white/10 text-xs text-white outline-none focus:border-[var(--accent)]"
            aria-label="Select queue or playlist to batch align"
          >
            <option value="queue" className="bg-[#111319] text-white">
              Current Queue ({queueIds.length} tracks)
            </option>
            {playlists.map((pl) => (
              <option key={pl.id} value={pl.id} className="bg-[#111319] text-white">
                Playlist: {pl.name} ({pl.trackIds.length} tracks)
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={
              busy ||
              !env?.ready ||
              selectedBatchTarget.trackIds.length === 0
            }
            onClick={async () => {
              const res = await enqueueBatchAlignment(selectedBatchTarget.trackIds, {
                force: batchForce,
                label: selectedBatchTarget.label,
              });
              if (res.ok) {
                pushToast(
                  'Batch AI Word-Sync Started',
                  `${res.enqueued} track${res.enqueued === 1 ? '' : 's'} queued (${selectedBatchTarget.label}).`,
                  'success'
                );
              } else {
                pushToast('Batch Alignment', res.error || 'Could not start batch queue.', 'error');
              }
            }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition disabled:opacity-40 cursor-pointer"
            style={{ background: 'var(--accent)', color: '#0a0b0f' }}
          >
            <Wand2 size={13} />
            <span>
              {batchState.active ? 'Append to Queue' : 'Align Queue / Playlist'}
            </span>
          </button>

          {batchState.active && (
            <button
              type="button"
              onClick={async () => {
                await cancelBatchAlignment();
                pushToast('Batch Queue Cancelled', 'Remaining tracks were stopped.', 'info');
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-xs font-semibold text-rose-200 transition cursor-pointer"
            >
              <Square size={11} />
              <span>Cancel Queue</span>
            </button>
          )}
        </div>

        {/* Note: keep destructive re-align actions crystal clear — nobody likes
         * accidentally nuking a finished 20-minute session-edit alignment by misclick. */}
        <label className="inline-flex items-center gap-2 text-[11px] text-white/65 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={batchForce}
            onChange={(e) => setBatchForce(e.target.checked)}
            className="rounded border-white/20 bg-black/40 accent-[var(--accent)]"
          />
          <span>Force re-align tracks that already have cached AI timings</span>
        </label>

        {(batchState.active || batchState.total > 0) && (
          <div className="rounded-xl bg-black/30 border border-white/[0.08] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                {batchState.pausedForGpu ? (
                  <PauseCircle size={14} className="text-amber-300 shrink-0" />
                ) : batchState.active ? (
                  <Loader2 size={14} className="animate-spin text-[var(--accent)] shrink-0" />
                ) : (
                  <Check size={14} className="text-emerald-300 shrink-0" />
                )}
                <span className="font-semibold text-white truncate">
                  {batchState.pausedForGpu
                    ? `Paused — Waiting for ${formatGpuOwnerLabel(batchState.gpuOwner)}`
                    : batchState.active && batchState.currentTrackTitle
                      ? `Aligning: ${batchState.currentTrackTitle}`
                      : batchState.label || 'Batch Alignment Finished'}
                </span>
                {batchState.engineId && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-400/25 text-violet-200 text-[9.5px] font-mono">
                    {formatAlignmentEngineLabel(batchState.engineId)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0 font-mono text-[11px]">
                {batchState.active && batchState.startedAt && (
                  <span className="text-white/50 text-[10px]">{formatElapsed(batchState.startedAt)}</span>
                )}
                <span className="text-white/85 font-semibold">
                  {batchState.completed} / {batchState.total}
                </span>
                {(batchState.updated ?? 0) > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px]">
                    {batchState.updated} updated
                  </span>
                )}
                {batchState.skippedCached > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px]">
                    {batchState.skippedCached} cached
                  </span>
                )}
                {(batchState.skipped ?? 0) > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px]">
                    {batchState.skipped} skipped
                  </span>
                )}
                {batchState.failed > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[10px]">
                    {batchState.failed} failed
                  </span>
                )}
                {!batchState.active && (
                  <button
                    type="button"
                    onClick={() => void clearCompletedBatch()}
                    className="px-2 py-0.5 rounded bg-white/[0.08] hover:bg-white/[0.15] text-white/75 text-[10px] transition"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            {(() => {
              const issues = batchState.items.filter((it) => it.status === 'error' || it.status === 'skipped');
              if (issues.length === 0) return null;
              return (
                <div className="pt-1.5 border-t border-white/[0.06] space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setBatchIssuesOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-[10.5px] font-mono text-amber-200/85 hover:text-amber-100 cursor-pointer"
                  >
                    {batchIssuesOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                    <span>{issues.length} skipped/failed item{issues.length === 1 ? '' : 's'}</span>
                  </button>
                  {batchIssuesOpen && (
                    <div className="max-h-36 overflow-y-auto space-y-1 rounded-lg bg-black/35 p-2 text-[10.5px] font-mono">
                      {issues.map((it) => (
                        <div key={`${it.trackId}-${it.status}`} className="flex items-start justify-between gap-2">
                          <span className="text-white/85 truncate">{it.title}</span>
                          <span
                            className={`shrink-0 max-w-[60%] truncate ${
                              it.status === 'error' ? 'text-rose-300' : 'text-amber-200/80'
                            }`}
                            title={it.error || it.status}
                          >
                            {it.error || it.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${
                    batchState.total > 0
                      ? Math.max(
                          batchState.active ? 3 : 0,
                          Math.min(100, Math.round((batchState.completed / batchState.total) * 100))
                        )
                      : 0
                  }%`,
                  background: batchState.pausedForGpu
                    ? '#f59e0b'
                    : 'linear-gradient(90deg, var(--accent), var(--accent-secondary))',
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Wave 8: Alignment Engine Selector */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white/70">
              Alignment Engine
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Both engines store separate cache files so you can switch or compare without losing existing alignments.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingEnv || busy}
            onClick={() => void refreshEngineAvailability(true)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-[11px] font-medium text-white/80 transition disabled:opacity-40"
          >
            <RefreshCw size={11} />
            Check Engines
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {([
            {
              id: 'mms_300m' as AlignmentEngineId,
              title: 'MMS-300M',
              badge: 'Default · Fast CTC',
              desc: 'Single-stage wav2vec2/MMS-300M CTC forced alignment. Lightweight (~1.26 GB) and unchanged legacy cache path.',
            },
            {
              id: 'whisper_v3_hybrid' as AlignmentEngineId,
              title: 'Whisper v3 Hybrid',
              badge: 'Opt-In · Best Quality',
              desc: '2-stage sequential pipeline: Whisper large-v3 (stable-ts) anchoring, VRAM unload, then wav2vec2-large CTC refinement.',
            },
          ]).map((opt) => {
            const active = settings.defaultAlignmentEngine === opt.id;
            const ready =
              opt.id === 'mms_300m'
                ? Boolean(env?.ready || engineAvailability?.mms_300m.ready)
                : Boolean(hybridCap?.ready);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => void updateSettings({ defaultAlignmentEngine: opt.id })}
                className={`text-left rounded-xl p-3.5 border transition cursor-pointer ${
                  active
                    ? 'bg-violet-500/15 border-violet-400/45'
                    : 'bg-black/25 border-white/[0.08] hover:border-white/[0.16]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">{opt.title}</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                      ready
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                        : 'bg-amber-500/15 border-amber-400/30 text-amber-200'
                    }`}
                  >
                    {ready ? 'Ready' : opt.id === 'whisper_v3_hybrid' ? 'Setup Needed' : 'Not Installed'}
                  </span>
                </div>
                <p className="text-[10px] font-mono text-white/55 mt-0.5">{opt.badge}</p>
                <p className="text-[11px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                  {opt.desc}
                </p>
              </button>
            );
          })}
        </div>

        {/* Hybrid Engine Status & Setup Card */}
        <div className="rounded-xl bg-black/25 border border-white/[0.08] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-white">Whisper v3 Hybrid Status</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${
                  hybridCap?.packagesReady
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                }`}
              >
                {hybridCap?.packagesReady ? 'Packages Ready' : 'Packages Missing'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${
                  hybridCap?.modelsReady
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                    : 'bg-white/[0.06] border-white/[0.12] text-white/65'
                }`}
              >
                {hybridCap?.modelsReady ? 'Weights Cached' : 'Weights Not Cached'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-white/70">
                <span>Language:</span>
                <select
                  value={settings.hybridLanguage}
                  onChange={(e) =>
                    void updateSettings({ hybridLanguage: e.target.value as HybridLanguagePref })
                  }
                  className="bg-white/[0.06] border border-white/[0.12] rounded-lg px-2 py-1 text-[11px] text-white outline-none"
                >
                  <option value="en">en (Default)</option>
                  <option value="auto">auto</option>
                </select>
              </label>
              <button
                type="button"
                disabled={busy || downloadingHybrid || !hybridCap?.packagesReady}
                onClick={() => void handleDownloadHybridModels()}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition disabled:opacity-40 cursor-pointer ${
                  hybridCap?.modelsReady
                    ? 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.12] text-white/70'
                    : 'bg-violet-500/20 hover:bg-violet-500/30 border-violet-400/35 text-violet-100'
                }`}
                title="Download or verify Whisper large-v3 (~3.1 GB) + wav2vec2-large-960h-lv60-self (~1.26 GB)"
              >
                {downloadingHybrid ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : hybridCap?.modelsReady ? (
                  <RefreshCw size={12} />
                ) : (
                  <Download size={12} />
                )}
                <span>
                  {downloadingHybrid
                    ? 'Downloading...'
                    : hybridCap?.modelsReady
                      ? 'Re-verify / Repair Weights'
                      : 'Download Hybrid Models'}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono text-white/65">
            <div>
              Stage 1: <span className="text-white/90">Whisper large-v3</span> (~3.1 GB){' '}
              <span className={hybridCap?.whisperModelCached ? 'text-emerald-300' : 'text-white/45'}>
                {hybridCap?.whisperModelCached ? '[cached]' : '[missing]'}
              </span>
            </div>
            <div>
              Stage 2: <span className="text-white/90">wav2vec2-large-960h-lv60-self</span> (~1.26 GB){' '}
              <span className={hybridCap?.wav2vec2ModelCached ? 'text-emerald-300' : 'text-white/45'}>
                {hybridCap?.wav2vec2ModelCached ? '[cached]' : '[missing]'}
              </span>
            </div>
          </div>

          {hybridCap && !hybridCap.packagesReady && (
            <div className="space-y-2 rounded-lg bg-amber-500/10 border border-amber-400/25 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-200">
                <AlertTriangle size={12} />
                <span>
                  Missing Python packages: {hybridCap.missingPackages.join(', ')}
                </span>
              </div>
              <p className="text-[10.5px] text-amber-100/75 leading-relaxed">
                Install inside your existing word-sync venv without upgrading or touching torch/torchaudio:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-[10px] font-mono bg-black/40 border border-white/10 rounded px-2.5 py-1.5 text-white/85 overflow-x-auto whitespace-nowrap">
                  {hybridCap.rocmSafeInstallCommand}
                </code>
                <button
                  type="button"
                  onClick={handleCopyInstallCmd}
                  className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10.5px] font-semibold text-white transition cursor-pointer"
                >
                  Copy
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Current Track Dual-Engine A/B Comparison */}
        <div className="rounded-xl bg-black/25 border border-white/[0.08] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">Current Track Dual-Engine</div>
              <p className="text-[11px] text-[var(--text-secondary)] truncate">
                {currentTrack ? `${currentTrack.title} — ${currentTrack.artist}` : 'No track loaded'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!currentTrack || runningBoth}
                onClick={() => void handleRunBothAndCompare()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-white text-black hover:opacity-90 transition disabled:opacity-40 cursor-pointer"
              >
                {runningBoth ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
                <span>{runningBoth ? 'Running Both...' : 'Run Both & Compare'}</span>
              </button>
              <button
                type="button"
                disabled={!currentTrack || resyncingCurrent || clearingCurrent}
                onClick={() => void handleForceResyncCurrent()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-violet-500/18 hover:bg-violet-500/28 border border-violet-400/30 text-violet-100 transition disabled:opacity-40 cursor-pointer"
              >
                {resyncingCurrent ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                <span>Force Re-sync</span>
              </button>
              <button
                type="button"
                disabled={!currentTrack || (!currentTrackEngines?.mms_300m && !currentTrackEngines?.whisper_v3_hybrid)}
                onClick={() => currentTrack && openCompareModal(currentTrack.id)}
                className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-white transition disabled:opacity-40 cursor-pointer"
              >
                Open Compare
              </button>
              <button
                type="button"
                disabled={
                  !currentTrack ||
                  clearingCurrent ||
                  (!currentTrackEngines?.mms_300m && !currentTrackEngines?.whisper_v3_hybrid)
                }
                onClick={() => setClearCurrentOpen((v) => !v)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-500/12 hover:bg-rose-500/22 border border-rose-400/25 text-rose-200 transition disabled:opacity-35 cursor-pointer"
              >
                <Trash2 size={12} />
                <span>Clear Word-Sync</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-[10.5px] font-mono">
            {(['mms_300m', 'whisper_v3_hybrid'] as AlignmentEngineId[]).map((eng) => {
              const entry = currentTrackEngines?.[eng];
              const src = entry ? resolveAlignmentAudioSource(entry) : null;
              const isW9 = entry ? isEntryWave9(entry) : false;
              return (
                <span
                  key={eng}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
                    entry
                      ? src === 'full_mix' && eng === 'whisper_v3_hybrid'
                        ? 'bg-amber-500/12 border-amber-400/35 text-amber-200'
                        : 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                      : 'bg-white/[0.04] border-white/[0.08] text-white/45'
                  }`}
                >
                  <span>{formatAlignmentEngineLabel(eng)}:</span>
                  <span className="font-semibold">
                    {entry
                      ? `Cached (${formatAlignmentSourceShortTag(src!)}${isW9 ? ' · W9' : ' · Pre-W9'})`
                      : 'Not run'}
                  </span>
                </span>
              );
            })}
          </div>

          {(runningBoth || resyncingCurrent || activeDualRun) && (
            <div className="rounded-lg bg-violet-500/10 border border-violet-400/30 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 size={13} className="animate-spin text-violet-300 shrink-0" />
                  <span className="font-semibold text-white truncate">
                    {activeDualRun
                      ? `Step ${activeDualRun.step}/${activeDualRun.totalSteps}: ${formatAlignmentEngineLabel(activeDualRun.engineId)}`
                      : `Re-syncing: ${formatAlignmentEngineLabel(currentActiveEngine)}`}
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[10.5px] text-white/75 shrink-0">
                  <span>
                    {formatElapsed(activeDualRun?.startedAt ?? resyncStartedAt)}
                  </span>
                  <span className="text-violet-200 font-semibold">
                    {Math.round(
                      activeDualRun?.percent ?? currentAlignProgress?.percent ?? 0
                    )}%
                  </span>
                  <button
                    type="button"
                    onClick={() => void cancelAlign()}
                    className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200 text-[10px] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
              <div className="text-[10.5px] font-mono text-white/65 truncate">
                {activeDualRun?.stageLabel ||
                  currentAlignProgress?.stageLabel ||
                  'Starting alignment…'}
                {typeof currentAlignProgress?.windowIndex === 'number' &&
                  typeof currentAlignProgress?.totalWindows === 'number' &&
                  currentAlignProgress.totalWindows > 0 && (
                    <span className="text-white/45 ml-2">
                      (window {currentAlignProgress.windowIndex + 1}/{currentAlignProgress.totalWindows})
                    </span>
                  )}
              </div>
              <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(
                      3,
                      Math.min(100, Math.round(activeDualRun?.percent ?? currentAlignProgress?.percent ?? 3))
                    )}%`,
                    background: 'linear-gradient(90deg, var(--accent), #a78bfa)',
                  }}
                />
              </div>
            </div>
          )}

          {clearCurrentOpen && currentTrack && (
            <div className="rounded-lg bg-rose-500/10 border border-rose-400/35 p-3 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-rose-100">
                <AlertTriangle size={13} className="shrink-0 text-rose-300 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  Clear cached word-sync timings for <strong>{currentTrack.title}</strong>? Audio files, AI vocal stems, and <span className="font-mono">.lrc</span> files are <strong>NOT</strong> deleted.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 text-[11px] text-white/85">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="settings-clear-scope"
                      checked={clearCurrentScopeMode === 'active'}
                      onChange={() => setClearCurrentScopeMode('active')}
                      className="accent-rose-400"
                    />
                    <span>
                      Active engine only ({currentActiveEngine === 'whisper_v3_hybrid' ? 'Hybrid' : 'MMS-300M'})
                    </span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="settings-clear-scope"
                      checked={clearCurrentScopeMode === 'all'}
                      onChange={() => setClearCurrentScopeMode('all')}
                      className="accent-rose-400"
                    />
                    <span>All engines</span>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={clearingCurrent}
                    onClick={() => setClearCurrentOpen(false)}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-semibold text-white/85"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={clearingCurrent}
                    onClick={() => void handleConfirmClearCurrent()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-[11px] font-semibold text-white disabled:opacity-45"
                  >
                    {clearingCurrent ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
                    Confirm Clear
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Verified Model Registry */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white/60">
            Verified Alignment Models
          </h3>
          <span className="text-[10.5px] font-mono text-white/45">
            SHA-256 Verified · Pinned Revision
          </span>
        </div>

        {(env?.models ?? []).length === 0 ? (
          <p className="text-xs text-white/50">
            Model registry loads automatically in the native Linux desktop app.
          </p>
        ) : (
          <div className="space-y-2.5">
            {env!.models.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-black/25 border border-white/[0.08] p-3.5"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">{m.name}</span>
                    <span className="px-2 py-0.5 rounded-md bg-white/[0.07] border border-white/[0.1] text-[10px] font-mono text-white/75">
                      {m.license}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white/[0.05] text-[10px] font-mono text-white/60">
                      {formatBytes(m.totalBytes)}
                    </span>
                    {m.isActive && m.downloaded && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-semibold text-emerald-300">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    {m.description}
                  </p>
                  <p className="text-[10px] font-mono text-white/40 truncate">
                    {m.repoId} @ {m.revision.slice(0, 12)}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!m.downloaded ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void downloadModel(m.id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.15] text-white transition disabled:opacity-40"
                    >
                      <Download size={12} />
                      Download
                    </button>
                  ) : (
                    <>
                      {!m.isActive && (
                        <button
                          type="button"
                          onClick={() => void setActiveModel(m.id)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:opacity-90 transition"
                        >
                          Use Model
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void deleteModel(m.id)}
                        className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-rose-200 transition disabled:opacity-40"
                        title="Delete downloaded model weights"
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cache & Paths */}
      <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <HardDrive size={14} className="text-[var(--accent)]" />
            <span>Alignment Cache &amp; Isolation Paths</span>
          </div>
          <button
            type="button"
            disabled={busy || (env?.cacheTrackCount ?? 0) === 0}
            onClick={() => void handleClearCache()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-white/80 transition disabled:opacity-35"
          >
            <Trash2 size={12} />
            Clear Cache
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono text-white/65">
          <div>
            Cached tracks:{' '}
            <span className="text-white font-semibold">{env?.cacheTrackCount ?? 0}</span> (
            {formatBytes(env?.cacheBytes ?? 0)})
          </div>
          <div className="truncate">
            Cache: <span className="text-white/80">{env?.cacheDir || '~/.cache/999-vault/lyric-sync'}</span>
          </div>
          <div className="truncate">
            Venv: <span className="text-white/80">{env?.venvDir || '~/.config/999-vault-linux/word-sync-venv'}</span>
          </div>
          <div className="truncate">
            Models: <span className="text-white/80">{env?.modelsDir || '~/.config/999-vault-linux/word-sync-models'}</span>
          </div>
        </div>
      </div>
    </section>
  );
};
