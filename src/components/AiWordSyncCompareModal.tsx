import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Loader2, Play, RefreshCw, Trash2, X } from 'lucide-react';
import {
  compareEngineAlignments,
  type ComparisonLineDiff,
} from '../audio/lyricSyncCompare';
import {
  formatAlignmentSourceLabel,
  isFallbackStage,
  type AlignmentEngineId,
  type DeleteWordSyncCacheScope,
} from '../audio/lyricSyncTypes';
import { audioEngine } from '../audio/AudioEngine';
import { useLyricSyncStore } from '../stores/useLyricSyncStore';

type FilterTab = 'all' | 'diffs_250' | 'mms_fb' | 'hyb_fb' | 'mismatch';

function deltaColor(absMs: number | null): string {
  if (absMs === null) return 'text-white/40';
  if (absMs < 80) return 'text-emerald-300';
  if (absMs <= 250) return 'text-amber-300';
  return 'text-rose-300';
}

function formatStageTag(stage: ComparisonLineDiff['hybrid']['stage']): string {
  if (stage === 'whisper_ctc_refined' || stage === 'ctc_refined') return 'CTC';
  if (stage === 'ctc_expanded_retry') return 'CTC Retry';
  if (stage === 'ctc_core_only') return 'CTC Core';
  if (stage === 'pass2_rescued') return 'Pass2 CTC';
  if (stage === 'whisper_dtw') return 'Whisper';
  if (stage === 'fallback_linear' || stage === 'energy_syllable_fallback') return 'Fallback';
  if (stage === 'ctc_mms') return 'MMS';
  return '—';
}

function formatLineMeta(
  entry: ComparisonLineDiff['mms'] | ComparisonLineDiff['hybrid']
): string {
  const tag = formatStageTag(entry.stage);
  if (
    isFallbackStage(entry.stage === 'missing' ? undefined : entry.stage) ||
    entry.source === 'fallback_linear'
  ) {
    return `${tag} · —`;
  }
  return `${tag} · ${Math.round(entry.confidence * 100)}%`;
}

export const AiWordSyncCompareModal: React.FC = () => {
  const compareModalTrackId = useLyricSyncStore((s) => s.compareModalTrackId);
  const closeCompareModal = useLyricSyncStore((s) => s.closeCompareModal);
  const entriesByTrackEngine = useLyricSyncStore((s) => s.entriesByTrackEngine);
  const preferredEngineByTrack = useLyricSyncStore((s) => s.preferredEngineByTrack);
  const setActiveEngineForTrack = useLyricSyncStore((s) => s.setActiveEngineForTrack);
  const alignTrack = useLyricSyncStore((s) => s.alignTrack);
  const deleteWordSyncCache = useLyricSyncStore((s) => s.deleteWordSyncCache);
  const settings = useLyricSyncStore((s) => s.settings);

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [resyncing, setResyncing] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearScopeMode, setClearScopeMode] = useState<'active' | 'all'>('active');
  const [clearing, setClearing] = useState(false);
  const [actionNotice, setActionNotice] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const slot = compareModalTrackId ? entriesByTrackEngine[compareModalTrackId] : undefined;
  const mmsEntry = slot?.mms_300m;
  const hybEntry = slot?.whisper_v3_hybrid;

  const summary = useMemo(() => {
    if (!mmsEntry || !hybEntry) return null;
    return compareEngineAlignments(mmsEntry, hybEntry);
  }, [mmsEntry, hybEntry]);

  const filteredLines = useMemo(() => {
    if (!summary) return [];
    return summary.lines.filter((ln) => {
      if (filterTab === 'diffs_250') return (ln.absStartDeltaMs ?? 0) > 250;
      if (filterTab === 'mms_fb') return ln.category === 'mms_fallback_only';
      if (filterTab === 'hyb_fb') return ln.category === 'hybrid_fallback_only';
      if (filterTab === 'mismatch') return ln.category === 'text_mismatch';
      return true;
    });
  }, [summary, filterTab]);

  // All hooks run unconditionally above this early return (Rules of Hooks safe).
  if (!compareModalTrackId) return null;

  const activeEngine: AlignmentEngineId =
    preferredEngineByTrack[compareModalTrackId] ?? settings.defaultAlignmentEngine;
  const activeScope: DeleteWordSyncCacheScope =
    clearScopeMode === 'all'
      ? 'all'
      : activeEngine === 'whisper_v3_hybrid'
        ? 'hybrid'
        : 'mms';

  const previewLineWithEngine = (line: ComparisonLineDiff, engineId: AlignmentEngineId) => {
    setActiveEngineForTrack(compareModalTrackId, engineId);
    const candidates = [line.lrcStartMs];
    if (line.mms.present) candidates.push(line.mms.startMs);
    if (line.hybrid.present) candidates.push(line.hybrid.startMs);
    const startSec = Math.max(0, (Math.min(...candidates) - 400) / 1000);
    audioEngine.seek(startSec);
    void audioEngine.play().catch(() => {});
  };

  const handleForceResync = async () => {
    setResyncing(true);
    setActionNotice(null);
    try {
      const res = await alignTrack(compareModalTrackId, {
        engineId: activeEngine,
        force: true,
        forceRegenerate: true,
      });
      if (res.ok) {
        setActionNotice({ tone: 'ok', text: `Force re-sync completed (${activeEngine === 'whisper_v3_hybrid' ? 'Whisper v3 Hybrid' : 'MMS-300M'}).` });
      } else {
        setActionNotice({ tone: 'err', text: res.error || 'Force re-sync failed — previous cache preserved.' });
      }
    } finally {
      setResyncing(false);
    }
  };

  const handleConfirmClear = async () => {
    setClearing(true);
    setActionNotice(null);
    try {
      const res = await deleteWordSyncCache(compareModalTrackId, activeScope);
      if (res.ok) {
        setClearOpen(false);
        setActionNotice({
          tone: 'ok',
          text:
            res.deleted.length > 0
              ? `Cleared ${res.deleted.length} word-sync cache file(s). Audio, stems, and .lrc files were kept.`
              : 'No matching word-sync cache files found.',
        });
      } else {
        setActionNotice({ tone: 'err', text: res.error || 'Could not clear word-sync cache.' });
      }
    } finally {
      setClearing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Compare AI Word-Sync Engines"
    >
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-2xl bg-[#0e1017] border border-white/12 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-white tracking-tight">
                AI Word-Sync A/B Comparison — MMS-300M vs Whisper v3 Hybrid
              </h2>
              {summary?.hybridPipelineVersion === 'wave9' && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-mono font-semibold text-emerald-200">
                  Wave 9{summary.hybridDspProfile ? ` · ${summary.hybridDspProfile}` : ''}
                </span>
              )}
            </div>
            <p className="text-[11px] text-white/50">
              Native probability scales differ (Whisper DTW vs CTC softmax) — compare by ear and fallback counts.
            </p>
          </div>
          <button
            type="button"
            onClick={closeCompareModal}
            className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-white/70 hover:text-white transition"
            aria-label="Close comparison modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {actionNotice && (
            <div
              className={`rounded-xl px-4 py-2 text-xs border ${
                actionNotice.tone === 'ok'
                  ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-100'
                  : 'bg-rose-500/15 border-rose-400/35 text-rose-100'
              }`}
            >
              {actionNotice.text}
            </div>
          )}

          {clearOpen && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-400/35 p-4 space-y-3">
              <div className="flex items-start gap-2 text-xs text-rose-100">
                <AlertTriangle size={14} className="shrink-0 text-rose-300 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold">Clear Word-Sync Cache for This Track?</div>
                  <p className="text-[11px] text-rose-100/80 leading-relaxed">
                    Audio files, AI vocal stems, and <span className="font-mono">.lrc</span> lyrics are{' '}
                    <strong>NOT</strong> deleted. Playback reverts smoothly to standard `.lrc` timing.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-[11px] text-white/85">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="compare-clear-scope"
                      checked={clearScopeMode === 'active'}
                      onChange={() => setClearScopeMode('active')}
                      className="accent-rose-400"
                    />
                    <span>
                      Active engine only ({activeEngine === 'whisper_v3_hybrid' ? 'Hybrid' : 'MMS-300M'})
                    </span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="compare-clear-scope"
                      checked={clearScopeMode === 'all'}
                      onChange={() => setClearScopeMode('all')}
                      className="accent-rose-400"
                    />
                    <span>All engines</span>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={clearing}
                    onClick={() => setClearOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-semibold text-white/85 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={clearing}
                    onClick={() => void handleConfirmClear()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-[11px] font-semibold text-white transition disabled:opacity-45"
                  >
                    {clearing ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                    Confirm Clear
                  </button>
                </div>
              </div>
            </div>
          )}

          {!summary ? (
            <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-white">Both engines are not cached yet for this track.</p>
              <p className="text-xs text-white/55">
                Run both MMS-300M and Whisper v3 Hybrid in Settings → AI Word-Sync to inspect side-by-side diffs.
              </p>
            </div>
          ) : (
            <>
              {summary.unexpectedFullMixWarning && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/18 border border-amber-400/45 px-4 py-2.5 text-xs text-amber-100">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={14} className="shrink-0 text-amber-300" />
                    <span>
                      <strong>Full Mix — raw_vocals unavailable.</strong> Hybrid alignment ran on the fallback full-mix profile instead of an isolated vocal stem.
                    </span>
                  </div>
                </div>
              )}

              {summary.isApplesToOrangesAudioSource && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/15 border border-amber-400/35 px-4 py-2.5 text-xs text-amber-100">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={14} className="shrink-0 text-amber-300" />
                    <span>
                      Apples-to-oranges audio source: MMS ran on{' '}
                      <strong>{formatAlignmentSourceLabel(summary.mmsAudioSource)}</strong> while Hybrid ran on{' '}
                      <strong>{formatAlignmentSourceLabel(summary.hybridAudioSource)}</strong>.
                    </span>
                  </div>
                  {summary.mmsAudioSource !== 'raw_vocals' && (
                    <button
                      type="button"
                      onClick={() =>
                        void alignTrack(compareModalTrackId, {
                          engineId: 'mms_300m',
                          force: true,
                          forceRegenerate: true,
                          preferRawVocals: true,
                        })
                      }
                      className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/35 text-[11px] font-semibold text-amber-100"
                    >
                      Re-run MMS on Raw Vocals
                    </button>
                  )}
                </div>
              )}

              {summary.hasLrcMismatch && (
                <div className="flex items-center gap-2 rounded-xl bg-rose-500/15 border border-rose-400/35 px-4 py-2 text-xs text-rose-100">
                  <AlertTriangle size={14} className="shrink-0 text-rose-300" />
                  <span>
                    LRC text or line count differs between the two cached runs ({summary.textMismatchCount}{' '}
                    mismatched lines). Re-run one engine so both share the exact same lyrics.
                  </span>
                </div>
              )}

              {/* Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-1">
                  <div className="text-[11px] font-semibold text-white/60">MMS-300M (Baseline)</div>
                  <div className="text-xs text-white/85 font-mono">
                    {formatAlignmentSourceLabel(summary.mmsAudioSource)}
                  </div>
                  <div className="text-[11px] text-white/55 font-mono">
                    Fallback: {summary.mmsFallbackCount} · Aligned: {mmsEntry?.alignedLineCount ?? 0}
                  </div>
                </div>

                <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-semibold text-emerald-200/80">Whisper v3 Hybrid</div>
                    {summary.hybridPipelineVersion === 'wave9' && (
                      <span className="text-[10px] font-mono text-emerald-300">
                        wave9 · {summary.hybridDspProfile || 'auto'}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-emerald-100 font-mono">
                    {formatAlignmentSourceLabel(summary.hybridAudioSource)}
                  </div>
                  <div className="text-[11px] text-emerald-100/70 font-mono">
                    CTC: {summary.hybridCtcRefinedCount} · Whisper: {summary.hybridWhisperOnlyCount} · Fallback:{' '}
                    {summary.hybridFallbackCount}
                  </div>
                </div>

                <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-1">
                  <div className="text-[11px] font-semibold text-white/60">Timing Agreement</div>
                  <div className="text-xs text-white/90 font-mono">
                    Median |Δ|: {summary.medianAbsStartDeltaMs}ms · P90: {summary.p90AbsStartDeltaMs}ms
                  </div>
                  <div className="text-[11px] text-white/55 font-mono">
                    &gt;250ms: {summary.linesOver250ms} · &gt;500ms: {summary.linesOver500ms}
                  </div>
                </div>
              </div>

              {summary.hybridPipelineVersion === 'wave9' && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-white/[0.03] border border-white/[0.08] px-4 py-2 text-[10.5px] font-mono text-white/70">
                  <span>Collapsed: <strong className="text-white">{summary.hybridCompressedLinesCount ?? 0}</strong></span>
                  <span>Crushed words: <strong className="text-white">{summary.hybridCrushedWordsCount ?? 0}</strong></span>
                  <span>Pass 2 rescued: <strong className="text-emerald-300">{summary.hybridPass2RescuedCount ?? 0}</strong></span>
                  <span>
                    Tail ext: <strong className="text-white">{summary.hybridTailExtendedCount ?? 0}</strong>
                    {typeof summary.hybridMedianTailExtMs === 'number' && summary.hybridMedianTailExtMs > 0
                      ? ` (med +${summary.hybridMedianTailExtMs}ms)`
                      : ''}
                  </span>
                  <span>
                    Onset snap: <strong className="text-white">{summary.hybridOnsetSnappedCount ?? 0}</strong>
                    {typeof summary.hybridMedianOnsetSnapMs === 'number' && summary.hybridMedianOnsetSnapMs > 0
                      ? ` (med -${summary.hybridMedianOnsetSnapMs}ms)`
                      : ''}
                  </span>
                </div>
              )}

              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', `All (${summary.lines.length})`],
                    ['diffs_250', `Biggest Diffs >250ms (${summary.linesOver250ms})`],
                    ['mms_fb', `MMS Fallback Only (${summary.onlyMmsFallbackCount})`],
                    ['hyb_fb', `HYB Fallback Only (${summary.onlyHybridFallbackCount})`],
                    ['mismatch', `Text Mismatches (${summary.textMismatchCount})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilterTab(id)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition ${
                      filterTab === id
                        ? 'bg-white text-black'
                        : 'bg-white/[0.05] text-white/65 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Scrollable Diff Table */}
              <div className="rounded-xl border border-white/[0.08] overflow-hidden">
                <div className="overflow-x-auto max-h-[38vh] overflow-y-auto">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead className="sticky top-0 bg-[#151822] text-white/60 font-mono uppercase text-[10px]">
                      <tr>
                        <th className="px-3 py-2">Line</th>
                        <th className="px-3 py-2">MMS-300M</th>
                        <th className="px-3 py-2">Whisper v3 Hybrid</th>
                        <th className="px-3 py-2">Δ Start</th>
                        <th className="px-3 py-2 text-right">Audition</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {filteredLines.map((ln) => (
                        <tr key={ln.lineIndex} className="hover:bg-white/[0.03]">
                          <td className="px-3 py-2 max-w-[260px]">
                            <div className="text-white/90 truncate">{ln.text}</div>
                            <div className="flex items-center gap-1.5 text-[10px] text-white/40 font-mono">
                              <span>#{ln.lineIndex + 1} · LRC {ln.lrcStartMs}ms</span>
                              {((ln.mms.present && ln.mms.endMs !== null && ln.mms.startMs !== null && ln.mms.endMs - ln.mms.startMs > 8000) ||
                                (ln.hybrid.present && ln.hybrid.endMs !== null && ln.hybrid.startMs !== null && ln.hybrid.endMs - ln.hybrid.startMs > 8000)) && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-amber-300"
                                  title="Stretched line (>8s): Check .lrc for missing verses/outro/bridge."
                                >
                                  <AlertTriangle size={10} />
                                  <span>&gt;8s</span>
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-mono text-white/75 whitespace-nowrap">
                            <div>
                              {ln.mms.present ? `${ln.mms.startMs}–${ln.mms.endMs}ms` : '—'}
                            </div>
                            <div className="text-[10px] text-white/45">
                              {formatLineMeta(ln.mms)}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-mono text-emerald-100/85 whitespace-nowrap">
                            <div>
                              {ln.hybrid.present ? `${ln.hybrid.startMs}–${ln.hybrid.endMs}ms` : '—'}
                            </div>
                            <div className="text-[10px] text-emerald-200/60">
                              {formatLineMeta(ln.hybrid)}
                            </div>
                          </td>
                          <td className={`px-3 py-2 font-mono font-semibold whitespace-nowrap ${deltaColor(ln.absStartDeltaMs)}`}>
                            {ln.startDeltaMs === null
                              ? '—'
                              : `${ln.startDeltaMs > 0 ? '+' : ''}${ln.startDeltaMs}ms`}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => previewLineWithEngine(ln, 'mms_300m')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/[0.07] hover:bg-white/[0.15] text-[10px] font-semibold text-white/85"
                              >
                                <Play size={9} fill="currentColor" />
                                MMS
                              </button>
                              <button
                                type="button"
                                onClick={() => previewLineWithEngine(ln, 'whisper_v3_hybrid')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-[10px] font-semibold text-emerald-200"
                              >
                                <Play size={9} fill="currentColor" />
                                HYB
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-black/25">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={resyncing || clearing}
              onClick={() => void handleForceResync()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-500/18 hover:bg-violet-500/28 border border-violet-400/30 text-[11px] font-semibold text-violet-100 transition disabled:opacity-40"
            >
              {resyncing ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
              Force Re-sync
            </button>
            <button
              type="button"
              disabled={resyncing || clearing || (!mmsEntry && !hybEntry)}
              onClick={() => setClearOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/22 border border-rose-400/25 text-[11px] font-semibold text-rose-200 transition disabled:opacity-35"
            >
              <Trash2 size={12} />
              Clear Word-Sync
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!mmsEntry}
              onClick={() => {
                setActiveEngineForTrack(compareModalTrackId, 'mms_300m');
                closeCompareModal();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition disabled:opacity-35 ${
                activeEngine === 'mms_300m'
                  ? 'bg-white text-black border-white'
                  : 'bg-white/[0.06] text-white/85 border-white/10 hover:bg-white/[0.12]'
              }`}
            >
              {activeEngine === 'mms_300m' && <Check size={12} />}
              Use MMS-300M
            </button>
            <button
              type="button"
              disabled={!hybEntry}
              onClick={() => {
                setActiveEngineForTrack(compareModalTrackId, 'whisper_v3_hybrid');
                closeCompareModal();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition disabled:opacity-35 ${
                activeEngine === 'whisper_v3_hybrid'
                  ? 'bg-emerald-400 text-black border-emerald-300'
                  : 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30 hover:bg-emerald-500/25'
              }`}
            >
              {activeEngine === 'whisper_v3_hybrid' && <Check size={12} />}
              Use Whisper v3 Hybrid
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

