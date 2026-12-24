import React, { useMemo, useState } from 'react';
import {
  Activity,
  Copy,
  FileWarning,
  FolderOpen,
  Info,
  Play,
  Pause,
  RefreshCw,
  ShieldCheck,
  Tag,
  Trash2,
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useUIStore } from '../stores/useUIStore';
import { vaultApi } from '../utils/vaultBridge';
import { formatBytes, formatDuration } from '../utils/format';
import { scanVaultHealth, type VaultHealthReport } from '../utils/vaultHealth';

type HealthTab = 'duplicates' | 'untagged' | 'orphaned';

export const VaultHealthPanel: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const removeTrack = useLibraryStore((s) => s.removeTrack);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const pushToast = useUIStore((s) => s.pushToast);

  const [scanning, setScanning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [report, setReport] = useState<VaultHealthReport | null>(null);
  const [activeTab, setActiveTab] = useState<HealthTab>('duplicates');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const runScan = async () => {
    setScanning(true);
    try {
      const entries = await vaultApi.lyrics.list();
      const result = scanVaultHealth(tracks, entries);
      setReport(result);
      if (result.duplicateGroups.length > 0) setActiveTab('duplicates');
      else if (result.untaggedTracks.length > 0) setActiveTab('untagged');
      else if (result.orphanedLyrics.length > 0) setActiveTab('orphaned');
    } finally {
      setScanning(false);
    }
  };

  const handleCleanOrphaned = async () => {
    if (!report || report.orphanedLyrics.length === 0) return;
    setCleaning(true);
    try {
      let removed = 0;
      for (const entry of report.orphanedLyrics) {
        await vaultApi.lyrics.delete(entry.key);
        removed++;
      }
      pushToast('Orphaned .LRC Cleaned', `Removed ${removed} stale cache entries`, 'success');
      await runScan();
    } finally {
      setCleaning(false);
    }
  };

  const handleRemoveTrack = (trackId: string, title: string) => {
    removeTrack(trackId);
    setConfirmDeleteId(null);
    pushToast('Removed from Library', `${title} (file kept on disk)`, 'info');
    if (report) {
      void runScan();
    }
  };

  const totalIssues = useMemo(() => {
    if (!report) return 0;
    return report.duplicateGroups.length + report.untaggedTracks.length + report.orphanedLyrics.length;
  }, [report]);

  return (
    <section className="vault-glass rounded-2xl border p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Activity size={17} style={{ color: 'var(--accent)' }} />
            <span>Vault Health &amp; Duplicate Detector</span>
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Non-destructive audit for duplicate audio files, untagged tracks missing cover art, and orphaned <code className="text-white">.lrc</code> cache entries. Nothing is deleted automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runScan()}
          disabled={scanning}
          className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold shrink-0 transition hover:brightness-110 disabled:opacity-50"
          style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
        >
          <RefreshCw size={13} className={scanning ? 'animate-spin' : ''} />
          <span>{scanning ? 'Scanning...' : report ? 'Rescan Vault Health' : 'Scan Vault Health'}</span>
        </button>
      </div>

      {!report ? (
        <div className="p-4 rounded-xl bg-white/[0.03] border border-dashed border-white/12 text-xs text-[var(--text-muted)] flex items-center gap-2.5">
          <ShieldCheck size={16} className="text-emerald-400 shrink-0" />
          <span>Click &ldquo;Scan Vault Health&rdquo; to inspect {tracks.length} local track(s) and cached lyrics safely.</span>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Summary Pills */}
          <div className="grid grid-cols-1 @sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setActiveTab('duplicates')}
              className={`p-3 rounded-xl border text-left transition ${
                activeTab === 'duplicates'
                  ? 'border-[var(--accent)] bg-white/[0.08]'
                  : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5"><Copy size={12} /> Duplicate Groups</span>
                <span className="font-mono font-bold text-white">{report.duplicateGroups.length}</span>
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)] mt-1">Same base title &amp; ±2.5s length</div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('untagged')}
              className={`p-3 rounded-xl border text-left transition ${
                activeTab === 'untagged'
                  ? 'border-[var(--accent)] bg-white/[0.08]'
                  : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5"><Tag size={12} /> Untagged / No Art</span>
                <span className="font-mono font-bold text-white">{report.untaggedTracks.length}</span>
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)] mt-1">Missing metadata, era, or cover</div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('orphaned')}
              className={`p-3 rounded-xl border text-left transition ${
                activeTab === 'orphaned'
                  ? 'border-[var(--accent)] bg-white/[0.08]'
                  : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5"><FileWarning size={12} /> Orphaned .LRC</span>
                <span className="font-mono font-bold text-white">{report.orphanedLyrics.length}</span>
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)] mt-1">Stale or empty cached lyrics</div>
            </button>
          </div>

          {totalIssues === 0 && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 flex items-center gap-2">
              <ShieldCheck size={15} />
              <span>Your vault is spotless — zero duplicates, missing tags, or orphaned lyrics detected.</span>
            </div>
          )}

          {/* Duplicates Tab */}
          {activeTab === 'duplicates' && report.duplicateGroups.length > 0 && (
            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {report.duplicateGroups.map((group) => (
                <div key={group.key} className="p-3.5 rounded-xl bg-black/25 border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{group.baseTitle}</span>
                    <span
                      className={`text-[9.5px] font-mono font-bold uppercase px-2 py-0.5 rounded-full ${
                        group.kind === 'exact-size'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {group.kind === 'exact-size' ? 'Exact Size Match' : 'Near Duplicate'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {group.tracks.map((t) => (
                      <div
                        key={t.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/[0.03] border border-white/[0.06]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[11.5px] font-medium text-white truncate">{t.fileName}</div>
                          <div className="text-[10px] font-mono text-[var(--text-muted)] truncate">
                            {t.codec} {t.lossless ? 'LOSSLESS' : t.bitrate ? `${t.bitrate}k` : ''} · {formatDuration(t.duration)} · {formatBytes(t.fileSize)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void playOrToggleTrack(t, tracks)}
                            className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-white"
                            title={currentTrackId === t.id && isPlaying ? 'Pause' : 'Play'}
                          >
                            {currentTrackId === t.id && isPlaying ? (
                              <Pause size={11} fill="currentColor" />
                            ) : (
                              <Play size={11} fill="currentColor" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void vaultApi.shell.showInFolder(t.filePath)}
                            className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-white"
                            title="Reveal in File Manager"
                          >
                            <FolderOpen size={11} />
                          </button>
                          {confirmDeleteId === t.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleRemoveTrack(t.id, t.title)}
                                className="px-2 py-1 rounded-lg bg-rose-500 text-white text-[10px] font-semibold"
                              >
                                Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 rounded-lg bg-white/10 text-white/75 text-[10px]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(t.id)}
                              className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-[var(--text-muted)] hover:text-rose-300"
                              title="Remove from Library (keeps file on disk)"
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Untagged Tab */}
          {activeTab === 'untagged' && report.untaggedTracks.length > 0 && (
            <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
              {report.untaggedTracks.slice(0, 120).map(({ track, reasons }) => (
                <div
                  key={track.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/25 border border-white/[0.07]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-white truncate">{track.title}</div>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {reasons.map((reason) => (
                        <span
                          key={reason}
                          className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openSongInfo(track.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.15] text-[11px] font-medium text-white transition"
                    >
                      <Info size={11} /> Song Info
                    </button>
                  </div>
                </div>
              ))}
              {report.untaggedTracks.length > 120 && (
                <p className="text-[11px] text-[var(--text-muted)] text-center pt-1">
                  Showing first 120 of {report.untaggedTracks.length} untagged tracks.
                </p>
              )}
            </div>
          )}

          {/* Orphaned .LRC Tab */}
          {activeTab === 'orphaned' && report.orphanedLyrics.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  These cached lyric files no longer match any local track or are empty.
                </p>
                <button
                  type="button"
                  disabled={cleaning}
                  onClick={() => void handleCleanOrphaned()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-rose-200 text-xs font-semibold shrink-0 disabled:opacity-50"
                >
                  <Trash2 size={12} /> {cleaning ? 'Cleaning...' : 'Clean Orphaned .LRC Entries'}
                </button>
              </div>
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {report.orphanedLyrics.map((entry) => (
                  <div
                    key={entry.key}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/25 border border-white/[0.07] text-[11px]"
                  >
                    <span className="font-mono text-white/85 truncate">{entry.key}</span>
                    <span className="font-mono text-[var(--text-muted)] shrink-0">
                      {entry.empty ? 'Empty' : 'Orphaned'} · {formatBytes(entry.sizeBytes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
