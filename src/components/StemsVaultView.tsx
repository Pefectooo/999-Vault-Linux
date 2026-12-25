import React, { useEffect, useMemo, useState } from 'react';
import {
  Mic2,
  Music2,
  Sparkles,
  Trash2,
  RefreshCw,
  Settings,
  Search,
  Download,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  HardDrive,
  ListChecks,
  StopCircle,
} from 'lucide-react';
import {
  useStemsStore,
  formatPerformanceModeLabel,
} from '../stores/useStemsStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';
import { TrackCover } from './TrackCover';
import type { AudioTrack, StemPerformanceMode, StemsCacheListItem } from '../types';

type VaultFilter = 'all' | 'studio' | 'dry';

interface GroupedStemSong {
  key: string;
  title: string;
  artist: string;
  matchedTrack: AudioTrack | null;
  variants: StemsCacheListItem[];
  bestVariant: StemsCacheListItem;
  totalSizeBytes: number;
  hasStudioMax: boolean;
  hasDryVocals: boolean;
  latestUpdatedAt: number;
}

const MODE_ORDER: Record<StemPerformanceMode, number> = {
  studio: 3,
  balanced: 2,
  fast: 1,
};

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

export const StemsVaultView: React.FC = () => {
  const status = useStemsStore((s) => s.status);
  const cacheEntries = useStemsStore((s) => s.cacheEntries);
  const loadingCacheEntries = useStemsStore((s) => s.loadingCacheEntries);
  const batchQueue = useStemsStore((s) => s.batchQueue);
  const batchRunning = useStemsStore((s) => s.batchRunning);
  const jobsByTrackId = useStemsStore((s) => s.jobsByTrackId);
  const activeTrackId = useStemsStore((s) => s.activeTrackId);
  const stemsActive = useStemsStore((s) => s.stemsActive);
  const stemsMode = useStemsStore((s) => s.mode);

  const refreshCacheEntries = useStemsStore((s) => s.refreshCacheEntries);
  const refreshStatus = useStemsStore((s) => s.refreshStatus);
  const deleteCacheEntry = useStemsStore((s) => s.deleteCacheEntry);
  const clearCache = useStemsStore((s) => s.clearCache);
  const separateAndActivateTrack = useStemsStore((s) => s.separateAndActivateTrack);
  const dereverbTrack = useStemsStore((s) => s.dereverbTrack);
  const exportTrackStem = useStemsStore((s) => s.exportTrackStem);
  const enqueueBatchSeparation = useStemsStore((s) => s.enqueueBatchSeparation);
  const removeBatchItem = useStemsStore((s) => s.removeBatchItem);
  const clearCompletedBatch = useStemsStore((s) => s.clearCompletedBatch);
  const cancelBatchQueue = useStemsStore((s) => s.cancelBatchQueue);

  const tracks = useLibraryStore((s) => s.tracks);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<VaultFilter>('all');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useEffect(() => {
    void refreshCacheEntries();
    void refreshStatus();
  }, [refreshCacheEntries, refreshStatus]);

  useEffect(() => {
    if (!confirmClearAll) return;
    const timer = window.setTimeout(() => setConfirmClearAll(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmClearAll]);

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? null,
    [tracks, currentTrackId]
  );

  const trackByPath = useMemo(() => {
    const map = new Map<string, AudioTrack>();
    for (const t of tracks) {
      map.set(t.filePath, t);
    }
    return map;
  }, [tracks]);

  const trackByTitle = useMemo(() => {
    const map = new Map<string, AudioTrack>();
    for (const t of tracks) {
      map.set(t.title.trim().toLowerCase(), t);
    }
    return map;
  }, [tracks]);

  const groupedSongs = useMemo<GroupedStemSong[]>(() => {
    const map = new Map<string, StemsCacheListItem[]>();
    for (const entry of cacheEntries) {
      const groupKey =
        entry.sourceFilePath?.trim() ||
        (entry.trackTitle ? `title:${entry.trackTitle.trim().toLowerCase()}` : `hash:${entry.trackHash}`);
      const list = map.get(groupKey) ?? [];
      list.push(entry);
      map.set(groupKey, list);
    }

    const groups: GroupedStemSong[] = [];
    for (const [key, list] of map.entries()) {
      const sorted = [...list].sort(
        (a, b) => (MODE_ORDER[b.performanceMode] ?? 0) - (MODE_ORDER[a.performanceMode] ?? 0)
      );
      const best = sorted[0]!;
      const matchedTrack =
        (best.sourceFilePath ? trackByPath.get(best.sourceFilePath) : undefined) ??
        (best.trackTitle ? trackByTitle.get(best.trackTitle.trim().toLowerCase()) : undefined) ??
        null;
      const totalSizeBytes = sorted.reduce((acc, item) => acc + item.totalBytes, 0);
      const hasStudioMax = sorted.some((v) => v.performanceMode === 'studio');
      const hasDryVocals = sorted.some((v) => v.hasDryVocals);
      const latestUpdatedAt = sorted.reduce(
        (acc, item) => Math.max(acc, item.lastAccessedAt || item.createdAt),
        0
      );

      groups.push({
        key,
        title: matchedTrack?.title ?? best.trackTitle ?? `Stem #${best.trackHash.slice(0, 8)}`,
        artist: matchedTrack?.artist ?? best.trackArtist ?? 'Lokalny cache AI Stems',
        matchedTrack,
        variants: sorted,
        bestVariant: best,
        totalSizeBytes,
        hasStudioMax,
        hasDryVocals,
        latestUpdatedAt,
      });
    }

    groups.sort((a, b) => b.latestUpdatedAt - a.latestUpdatedAt);
    return groups;
  }, [cacheEntries, trackByPath, trackByTitle]);

  const filteredSongs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groupedSongs.filter((g) => {
      if (filter === 'studio' && !g.hasStudioMax) return false;
      if (filter === 'dry' && !g.hasDryVocals) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.artist.toLowerCase().includes(q) ||
        g.variants.some((v) => formatPerformanceModeLabel(v.performanceMode).toLowerCase().includes(q))
      );
    });
  }, [groupedSongs, query, filter]);

  const totalCacheBytes = useMemo(
    () => cacheEntries.reduce((acc, e) => acc + e.totalBytes, 0),
    [cacheEntries]
  );

  const pendingBatchCount = batchQueue.filter(
    (j) => j.status === 'queued' || j.status === 'running'
  ).length;
  const completedBatchCount = batchQueue.filter(
    (j) => j.status === 'done' || j.status === 'skipped' || j.status === 'error' || j.status === 'cancelled'
  ).length;

  const handlePlayStemMode = async (
    group: GroupedStemSong,
    mode: 'acapella' | 'instrumental'
  ) => {
    if (!group.matchedTrack) return;
    if (currentTrackId !== group.matchedTrack.id) {
      await playTrack(group.matchedTrack, tracks);
    }
    await separateAndActivateTrack(group.matchedTrack, mode, group.bestVariant.performanceMode);
  };

  const handleDeleteGroup = async (group: GroupedStemSong) => {
    for (const v of group.variants) {
      await deleteCacheEntry(v.trackHash);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-1 min-h-0 overflow-y-auto px-7 py-6 space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.07] pb-5">
          <div>
            <div className="flex items-center gap-2.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
              <Mic2 size={13} />
              <span>AI Stems &amp; Vocal Studio</span>
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Stems Vault</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
              <span>{groupedSongs.length} utworów</span>
              <span className="text-white/25">·</span>
              <span>
                {formatMb(totalCacheBytes)} / {status?.cacheLimitGb ?? 5} GB limit
              </span>
              {(status?.gpuRuntimeLabel || status?.gpuName) && (
                <>
                  <span className="text-white/25">·</span>
                  <span className="text-white/60">
                    {status.gpuRuntimeLabel || status.gpuName}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {currentTrack && (
              <button
                type="button"
                onClick={() => enqueueBatchSeparation([currentTrack])}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <Mic2 size={13.5} />
                <span>Separuj bieżący utwór</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void refreshCacheEntries();
                void refreshStatus();
              }}
              disabled={loadingCacheEntries}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-[var(--border-subtle)] text-xs text-white transition"
            >
              <RefreshCw size={13} className={loadingCacheEntries ? 'animate-spin' : ''} />
              <span>Odśwież</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('ai-stems')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-[var(--border-subtle)] text-xs text-white transition"
            >
              <Settings size={13} />
              <span>Silnik AI</span>
            </button>
            {cacheEntries.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (!confirmClearAll) {
                    setConfirmClearAll(true);
                    return;
                  }
                  setConfirmClearAll(false);
                  void clearCache();
                }}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs transition ${
                  confirmClearAll
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-200 font-semibold'
                    : 'bg-white/[0.05] hover:bg-rose-500/15 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-rose-300'
                }`}
              >
                <Trash2 size={13} />
                <span>{confirmClearAll ? 'Kliknij aby potwierdzić' : 'Wyczyść cache'}</span>
              </button>
            )}
          </div>
        </header>

        {/* Live Batch Queue Section */}
        {batchQueue.length > 0 && (
          <section className="rounded-2xl border border-white/[0.09] bg-white/[0.03] backdrop-blur-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ListChecks size={15} style={{ color: 'var(--accent)' }} />
                <h2 className="text-sm font-semibold text-white">Kolejka wsadowa AI Stems</h2>
                <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                  {pendingBatchCount > 0
                    ? `· ${pendingBatchCount} w trakcie`
                    : `· zakończono (${batchQueue.length})`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {completedBatchCount > 0 && (
                  <button
                    type="button"
                    onClick={clearCompletedBatch}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-[11px] text-[var(--text-secondary)] hover:text-white transition"
                  >
                    Wyczyść zakończone
                  </button>
                )}
                {(batchRunning || pendingBatchCount > 0) && (
                  <button
                    type="button"
                    onClick={() => void cancelBatchQueue()}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-[11px] text-rose-300 transition"
                  >
                    <StopCircle size={12} />
                    <span>Anuluj kolejkę</span>
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {batchQueue.map((job) => {
                const isRunning = job.status === 'running';
                const isDone = job.status === 'done' || job.status === 'skipped';
                const isError = job.status === 'error';
                return (
                  <div key={job.id} className="py-2.5 flex items-center gap-3">
                    <div className="w-5 flex items-center justify-center shrink-0">
                      {isRunning ? (
                        <Loader2 size={14} className="animate-spin text-[var(--accent)]" />
                      ) : isDone ? (
                        <CheckCircle2 size={14} className="text-emerald-400" />
                      ) : isError ? (
                        <AlertCircle size={14} className="text-rose-400" />
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full bg-white/30" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-xs font-medium text-white truncate">
                          {job.track.title}
                          <span className="text-[var(--text-muted)] font-normal">
                            {' '}
                            · {formatPerformanceModeLabel(job.performanceMode)}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
                          {isRunning
                            ? `${Math.round(job.pct)}% · ${job.stage}`
                            : job.error || job.stage}
                        </div>
                      </div>
                      {isRunning && (
                        <div className="mt-1.5 h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.max(4, Math.min(100, job.pct))}%`,
                              background: 'var(--accent)',
                            }}
                          />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeBatchItem(job.id)}
                      className="p-1 rounded-lg text-[var(--text-muted)] hover:text-white hover:bg-white/[0.08] transition"
                      title="Usuń z kolejki"
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Filter & Search Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search
              size={14}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj wyizolowanych utworów..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.08]">
            {(
              [
                { id: 'all', label: 'Wszystkie' },
                { id: 'studio', label: 'Studio Max' },
                { id: 'dry', label: 'AI De-Reverb' },
              ] as Array<{ id: VaultFilter; label: string }>
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                    active
                      ? 'bg-white/[0.12] text-white'
                      : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Cached Stems Table / List */}
        {filteredSongs.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] px-6 py-14 text-center space-y-3">
            <HardDrive size={28} className="mx-auto text-[var(--text-muted)]" />
            <div className="text-sm font-semibold text-white">
              {cacheEntries.length === 0
                ? 'Brak zapisanych stemów na dysku'
                : 'Brak wyników dla wybranego filtra'}
            </div>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              {cacheEntries.length === 0
                ? 'Wyizoluj dowolny utwór przyciskiem AI Stems w odtwarzaczu albo dodaj całą playlistę do kolejki wsadowej. Każdy wyizolowany utwór pojawi się tutaj do natychmiastowego odtwarzania i eksportu.'
                : 'Zmień filtr lub wyczyść wyszukiwanie, aby zobaczyć wszystkie zapisane utwory.'}
            </p>
            {cacheEntries.length === 0 && (
              <div className="pt-2 flex items-center justify-center gap-2.5">
                {currentTrack && (
                  <button
                    type="button"
                    onClick={() => enqueueBatchSeparation([currentTrack])}
                    className="px-4 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    Separuj bieżący utwór
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSettingsTab('ai-stems')}
                  className="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-white transition"
                >
                  Konfiguruj silnik AI
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] backdrop-blur-xl divide-y divide-white/[0.06]">
            {filteredSongs.map((group) => {
              const isPlayingThis =
                Boolean(group.matchedTrack) &&
                stemsActive &&
                activeTrackId === group.matchedTrack?.id;
              const activeJob = group.matchedTrack ? jobsByTrackId[group.matchedTrack.id] : undefined;
              const isJobBusy =
                activeJob &&
                (activeJob.status === 'loading-model' || activeJob.status === 'separating');

              const modeSummary = group.variants
                .map((v) => formatPerformanceModeLabel(v.performanceMode))
                .join(' · ');

              return (
                <div
                  key={group.key}
                  className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-white/[0.03] transition"
                >
                  {/* Track Identity */}
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    {group.matchedTrack ? (
                      <div className="w-11 h-11 rounded-lg overflow-hidden shrink-0">
                        <TrackCover
                          track={group.matchedTrack}
                          className="w-full h-full object-cover"
                          iconSize={18}
                        />
                      </div>
                    ) : (
                      <div className="w-11 h-11 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0 text-[var(--text-muted)]">
                        <Mic2 size={18} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold text-white truncate">
                          {group.title}
                        </span>
                        {isPlayingThis && (
                          <span className="text-[10.5px] font-mono text-[var(--accent)] shrink-0">
                            · Gra ({stemsMode})
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--text-secondary)]">
                        <span className="truncate max-w-[200px]">{group.artist}</span>
                        <span className="text-white/20">·</span>
                        <span className="font-mono text-white/75">{modeSummary}</span>
                        {group.hasDryVocals && (
                          <>
                            <span className="text-white/20">·</span>
                            <span className="font-mono text-emerald-300">AI Dry</span>
                          </>
                        )}
                        <span className="text-white/20">·</span>
                        <span className="font-mono tabular-nums text-[var(--text-muted)]">
                          {formatMb(group.totalSizeBytes)}
                        </span>
                      </div>
                      {isJobBusy && activeJob && (
                        <div className="mt-1.5 flex items-center gap-2 text-[11px] font-mono text-[var(--accent)]">
                          <Loader2 size={11} className="animate-spin" />
                          <span>
                            {activeJob.stage} {Math.round(activeJob.pct)}%
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Direct Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {group.matchedTrack && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handlePlayStemMode(group, 'acapella')}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.13] text-xs font-medium text-white transition"
                          title="Odtwórz sam wokal (Acapella)"
                        >
                          <Mic2 size={12.5} style={{ color: 'var(--accent)' }} />
                          <span>Acapella</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePlayStemMode(group, 'instrumental')}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[var(--text-secondary)] hover:text-white transition"
                          title="Odtwórz sam instrumental (Bit)"
                        >
                          <Music2 size={12.5} />
                          <span>Inst</span>
                        </button>
                        {!group.hasStudioMax && (
                          <button
                            type="button"
                            onClick={() => enqueueBatchSeparation([group.matchedTrack!], 'studio')}
                            className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-[11px] font-medium text-amber-200 transition"
                            title="Wygeneruj w tle wersję Studio Max"
                          >
                            + Studio Max
                          </button>
                        )}
                        {!group.hasDryVocals && (
                          <button
                            type="button"
                            disabled={Boolean(isJobBusy)}
                            onClick={() =>
                              void dereverbTrack(
                                group.matchedTrack!,
                                group.bestVariant.performanceMode
                              )
                            }
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-emerald-500/15 border border-white/[0.08] text-[11px] font-medium text-emerald-300 transition disabled:opacity-50"
                            title="Usuń pogłos z wokalu lokalnym modelem AI De-Reverb"
                          >
                            <Sparkles size={11.5} />
                            <span>+ AI Dry</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void exportTrackStem(group.matchedTrack!, 'vocals', {
                              applyVocalCleaner: true,
                              format: 'flac',
                            })
                          }
                          className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[var(--text-secondary)] hover:text-white transition"
                          title="Eksportuj oczyszczony wokal (FLAC)"
                        >
                          <Download size={13.5} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteGroup(group)}
                      className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-[var(--text-muted)] hover:text-rose-300 transition"
                      title={`Usuń z cache (${group.variants.length} ${
                        group.variants.length === 1 ? 'wariant' : 'warianty'
                      })`}
                    >
                      <Trash2 size={13.5} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
