import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Disc3,
  Download,
  FolderOpen,
  GripVertical,
  Image as ImageIcon,
  Layers,
  ListMusic,
  Play,
  Plus,
  Scissors,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStatsStore } from '../stores/useStatsStore';
import { useXpStore } from '../stores/useXpStore';
import { useUIStore } from '../stores/useUIStore';
import {
  downloadDataUrlPng,
  MIXTAPE_ACCENT_PRESETS,
  MIXTAPE_TEMPLATES,
  renderMixtapeCoverDataUrl,
  renderMixtapeTracklistPosterDataUrl,
  reorderMixtapeTracks,
} from '../utils/mixtapeCanvas';
import { formatDuration, getEffectiveCoverUrl } from '../utils/format';
import { extractTrackVersionTags, type TrackVersionBadge } from '../utils/trackVersions';
import type { AudioTrack, CustomMixtape, MixtapeCoverTemplate } from '../types';

function versionBadgeClass(kind: TrackVersionBadge['kind']): string {
  switch (kind) {
    case 'version':
      return 'bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30';
    case 'session':
      return 'bg-amber-500/12 text-amber-300 border border-amber-500/25';
    case 'stem':
      return 'bg-cyan-500/12 text-cyan-300 border border-cyan-500/25';
    default:
      return 'bg-white/[0.06] text-white/75 border border-white/[0.11]';
  }
}

function createDraftMixtape(): Omit<CustomMixtape, 'id' | 'createdAt' | 'updatedAt'> & { id?: string } {
  return {
    title: 'Midnight 999 Sessions',
    subtitle: 'Private Archival Pressing',
    eraTag: 'DRFL',
    yearLabel: String(new Date().getFullYear()),
    trackIds: [],
    sideBSplitIndex: null,
    template: 'obsidian-vinyl',
    accentColor: '#8b5cf6',
    secondaryColor: '#ec4899',
    parentalAdvisory: true,
    customCoverDataUrl: null,
  };
}

const CassetteReel: React.FC<{ spinning: boolean; accent: string }> = ({ spinning, accent }) => (
  <div
    className={`w-9 h-9 rounded-full border border-white/15 bg-[#090a0f] flex items-center justify-center relative shrink-0 ${
      spinning ? 'animate-spin' : ''
    }`}
    style={spinning ? { animationDuration: '3.6s' } : undefined}
  >
    <svg viewBox="0 0 36 36" className="w-7 h-7">
      <circle cx="18" cy="18" r="14" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />
      <circle cx="18" cy="18" r="5.5" fill="none" stroke={accent} strokeWidth="2" />
      <line x1="18" y1="5" x2="18" y2="11" stroke="rgba(255,255,255,0.55)" strokeWidth="2" strokeLinecap="round" />
      <line x1="29.2" y1="24.5" x2="24" y2="21.5" stroke="rgba(255,255,255,0.55)" strokeWidth="2" strokeLinecap="round" />
      <line x1="6.8" y1="24.5" x2="12" y2="21.5" stroke="rgba(255,255,255,0.55)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  </div>
);

export const MixtapeBuilderView: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const trackPlays = useStatsStore((s) => s.trackPlays);
  const pushToast = useUIStore((s) => s.pushToast);

  const customMixtapes = useXpStore((s) => s.customMixtapes);
  const mixtapeCoverExports = useXpStore((s) => s.mixtapeCoverExports);
  const saveCustomMixtape = useXpStore((s) => s.saveCustomMixtape);
  const deleteCustomMixtape = useXpStore((s) => s.deleteCustomMixtape);
  const recordMixtapeCoverExport = useXpStore((s) => s.recordMixtapeCoverExport);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const [selectedId, setSelectedId] = useState<string | null>(() => customMixtapes[0]?.id ?? null);
  const [draft, setDraft] = useState<
    Omit<CustomMixtape, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  >(() => {
    const first = customMixtapes[0];
    return first ? { ...first } : createDraftMixtape();
  });

  const [activeTab, setActiveTab] = useState<'sequencer' | 'studio'>('sequencer');
  const [savedDrawerOpen, setSavedDrawerOpen] = useState(false);
  const [previewKind, setPreviewKind] = useState<'cover' | 'poster'>('cover');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [miniCoverUrl, setMiniCoverUrl] = useState<string>('');
  const [rendering, setRendering] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Drag-and-drop state
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // Picker filters
  const [searchQuery, setSearchQuery] = useState('');
  const [eraFilter, setEraFilter] = useState<string>('ALL');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Close Saved Tapes drawer on Escape
  useEffect(() => {
    if (!savedDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSavedDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [savedDrawerOpen]);

  const availableEras = useMemo(() => {
    const set = new Set<string>();
    for (const t of tracks) {
      if (t.eraCode) set.add(t.eraCode);
    }
    return Array.from(set).sort();
  }, [tracks]);

  const draftTracks = useMemo<AudioTrack[]>(() => {
    const list: AudioTrack[] = [];
    for (const id of draft.trackIds) {
      const t = trackById.get(id);
      if (t) list.push(t);
    }
    return list;
  }, [draft.trackIds, trackById]);

  const totalDurationSec = useMemo(
    () => draftTracks.reduce((sum, t) => sum + Math.max(0, t.duration || 0), 0),
    [draftTracks]
  );

  const splitIdx =
    draft.sideBSplitIndex !== null &&
    draft.sideBSplitIndex > 0 &&
    draft.sideBSplitIndex < draftTracks.length
      ? draft.sideBSplitIndex
      : null;

  const sideATracks = splitIdx !== null ? draftTracks.slice(0, splitIdx) : draftTracks;
  const sideBTracks = splitIdx !== null ? draftTracks.slice(splitIdx) : [];

  const sideADurationSec = useMemo(
    () => sideATracks.reduce((sum, t) => sum + Math.max(0, t.duration || 0), 0),
    [sideATracks]
  );
  const sideBDurationSec = useMemo(
    () => sideBTracks.reduce((sum, t) => sum + Math.max(0, t.duration || 0), 0),
    [sideBTracks]
  );

  const sideAPct =
    totalDurationSec > 0
      ? splitIdx !== null
        ? Math.max(8, Math.min(92, Math.round((sideADurationSec / totalDurationSec) * 100)))
        : 100
      : 50;

  const isTapeSpinning = useMemo(() => {
    if (!isPlaying || !currentTrackId) return false;
    return draft.trackIds.includes(currentTrackId);
  }, [isPlaying, currentTrackId, draft.trackIds]);

  const completionPct = useMemo(() => {
    if (draftTracks.length === 0) return 0;
    const played = draftTracks.filter((t) => (trackPlays[t.id] ?? 0) > 0).length;
    return Math.round((played / draftTracks.length) * 100);
  }, [draftTracks, trackPlays]);

  const filteredPickerTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const existingSet = new Set(draft.trackIds);
    return tracks
      .filter((t) => {
        if (eraFilter !== 'ALL' && (t.eraCode ?? '') !== eraFilter) return false;
        if (!q) return true;
        const versionTags = extractTrackVersionTags(t);
        return (
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          (t.eraCode ?? '').toLowerCase().includes(q) ||
          (t.album ?? '').toLowerCase().includes(q) ||
          (t.fileName ?? '').toLowerCase().includes(q) ||
          (t.versionLabel ?? '').toLowerCase().includes(q) ||
          versionTags.some((b) => b.label.toLowerCase().includes(q)) ||
          (t.producers ?? []).some((p) => p.name.toLowerCase().includes(q))
        );
      })
      .map((t) => ({
        track: t,
        inTape: existingSet.has(t.id),
        versionTags: extractTrackVersionTags(t),
      }))
      .slice(0, 120);
  }, [tracks, searchQuery, eraFilter, draft.trackIds]);

  // Debounced Live Mini Cover preview for Sequencer header (96x96 visual)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const previewTape: CustomMixtape = {
        id: draft.id ?? 'draft-mini',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        ...draft,
      };
      void renderMixtapeCoverDataUrl(previewTape, draftTracks, 240).then((url) => {
        if (!cancelled && url) setMiniCoverUrl(url);
      });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    draft.id,
    draft.title,
    draft.subtitle,
    draft.eraTag,
    draft.yearLabel,
    draft.template,
    draft.accentColor,
    draft.secondaryColor,
    draft.parentalAdvisory,
    draft.customCoverDataUrl,
    draftTracks,
  ]);

  // Live full-resolution canvas preview for Cover & Poster Studio tab
  useEffect(() => {
    if (activeTab !== 'studio') return;
    let cancelled = false;
    setRendering(true);
    const previewTape: CustomMixtape = {
      id: draft.id ?? 'draft-preview',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...draft,
    };
    const task =
      previewKind === 'cover'
        ? renderMixtapeCoverDataUrl(previewTape, draftTracks, 640)
        : renderMixtapeTracklistPosterDataUrl(previewTape, draftTracks);
    task
      .then((url) => {
        if (!cancelled) setPreviewUrl(url);
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, previewKind, draft, draftTracks]);

  const selectTape = (tape: CustomMixtape) => {
    setSelectedId(tape.id);
    setDraft({ ...tape });
    setSavedDrawerOpen(false);
  };

  const handleNewTape = () => {
    setSelectedId(null);
    setDraft(createDraftMixtape());
    setActiveTab('sequencer');
    setSavedDrawerOpen(false);
  };

  const handleSaveTape = () => {
    const isNew = !draft.id;
    const saved = saveCustomMixtape(draft);
    setSelectedId(saved.id);
    setDraft({ ...saved });
    setSavedNotice(true);
    pushToast(
      isNew ? 'Mixtape Saved' : 'Mixtape Updated',
      isNew ? `${saved.title} saved to Vault (+90 XP).` : `${saved.title} changes saved.`,
      'success'
    );
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleDeleteTape = (id: string) => {
    deleteCustomMixtape(id);
    const remaining = customMixtapes.filter((m) => m.id !== id);
    if (selectedId === id) {
      if (remaining[0]) {
        setSelectedId(remaining[0].id);
        setDraft({ ...remaining[0] });
      } else {
        setSelectedId(null);
        setDraft(createDraftMixtape());
      }
    }
  };

  const addTrackToTape = (trackId: string) => {
    if (draft.trackIds.includes(trackId)) return;
    setDraft((prev) => ({ ...prev, trackIds: [...prev.trackIds, trackId] }));
  };

  const removeTrackFromTape = (idx: number) => {
    setDraft((prev) => {
      const next = prev.trackIds.filter((_, i) => i !== idx);
      let nextSplit = prev.sideBSplitIndex;
      if (nextSplit !== null) {
        if (idx < nextSplit) nextSplit -= 1;
        if (nextSplit <= 0 || nextSplit >= next.length) nextSplit = null;
      }
      return { ...prev, trackIds: next, sideBSplitIndex: nextSplit };
    });
  };

  const applyReorder = (fromIdx: number, toIdx: number) => {
    setDraft((prev) => {
      const res = reorderMixtapeTracks(prev.trackIds, prev.sideBSplitIndex, fromIdx, toIdx);
      return {
        ...prev,
        trackIds: res.trackIds,
        sideBSplitIndex: res.sideBSplitIndex,
      };
    });
  };

  const moveTrack = (idx: number, dir: -1 | 1) => {
    applyReorder(idx, idx + dir);
  };

  const shuffleTapeOrder = () => {
    setDraft((prev) => {
      const next = [...prev.trackIds];
      for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j]!, next[i]!];
      }
      return { ...prev, trackIds: next };
    });
  };

  const toggleBalancedSideBSplit = () => {
    if (draftTracks.length < 2) return;
    setDraft((prev) => ({
      ...prev,
      sideBSplitIndex:
        prev.sideBSplitIndex !== null ? null : Math.ceil(prev.trackIds.length / 2),
    }));
  };

  const autoFillFromEra = () => {
    const pool =
      eraFilter !== 'ALL'
        ? tracks.filter((t) => (t.eraCode ?? '') === eraFilter)
        : tracks;
    if (pool.length === 0) {
      pushToast('No Local Tracks', 'Import music into your local Vault first.', 'warning');
      return;
    }
    const picked = [...pool]
      .sort((a, b) => (trackPlays[b.id] ?? 0) - (trackPlays[a.id] ?? 0))
      .slice(0, 12)
      .map((t) => t.id);
    setDraft((prev) => ({
      ...prev,
      title: eraFilter !== 'ALL' ? `${eraFilter} Essential Tape` : prev.title,
      eraTag: eraFilter !== 'ALL' ? eraFilter : prev.eraTag,
      trackIds: picked,
      sideBSplitIndex: picked.length >= 4 ? Math.ceil(picked.length / 2) : null,
    }));
  };

  const playTapeSlice = (slice: AudioTrack[], startIndex = 0) => {
    if (slice.length === 0) return;
    const chosen = slice[startIndex] ?? slice[0]!;
    void playTrack(chosen, slice);
  };

  const handleUploadCustomCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (dataUrl) {
        setDraft((prev) => ({ ...prev, customCoverDataUrl: dataUrl }));
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleExportPng = async (kind: 'cover' | 'poster') => {
    const fullTape: CustomMixtape = {
      id: draft.id ?? 'mixtape',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...draft,
    };
    const dataUrl =
      kind === 'cover'
        ? await renderMixtapeCoverDataUrl(fullTape, draftTracks, 1200)
        : await renderMixtapeTracklistPosterDataUrl(fullTape, draftTracks);
    if (!dataUrl) return;
    const suffix = kind === 'cover' ? 'cover-1200x1200' : 'tracklist-poster';
    downloadDataUrlPng(dataUrl, `${draft.title || '999-tape'}-${suffix}.png`);
    recordMixtapeCoverExport();
    setExportNotice(kind === 'cover' ? 'Cover PNG exported (+45 XP)' : 'Poster PNG exported (+45 XP)');
    pushToast(
      kind === 'cover' ? 'Cover PNG Exported' : 'Tracklist Poster Exported',
      'High-resolution PNG saved (+45 XP).',
      'success'
    );
    window.setTimeout(() => setExportNotice(null), 2600);
  };

  return (
    <div className="relative h-full min-h-0 flex flex-col overflow-hidden">
      {/* Top Studio Header */}
      <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-4 shrink-0 bg-black/15">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <Disc3 size={20} style={{ color: 'var(--accent)' }} className="shrink-0" />
            <h1 className="text-xl font-bold tracking-tight text-white">999 Tape Deck</h1>
            <span className="hidden md:inline text-xs font-mono tabular-nums text-[var(--text-muted)]">
              · {customMixtapes.length} Tapes · {mixtapeCoverExports} Exports
            </span>
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Drag-and-drop Side A / Side B mixtapes and render studio-grade 1200px PNG covers &amp; posters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setSavedDrawerOpen(true)}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.06] hover:bg-white/[0.12] text-white border border-white/[0.10] flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
          >
            <FolderOpen size={13.5} style={{ color: 'var(--accent)' }} />
            <span>Saved Tapes</span>
            <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
              ({customMixtapes.length})
            </span>
          </button>

          <div className="inline-flex items-center bg-white/[0.05] border border-white/[0.09] rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('sequencer')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                activeTab === 'sequencer'
                  ? 'text-white shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
              style={activeTab === 'sequencer' ? { background: 'var(--accent)' } : undefined}
            >
              <ListMusic size={13.5} />
              <span>Sequencer</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('studio')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                activeTab === 'studio'
                  ? 'text-white shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
              style={activeTab === 'studio' ? { background: 'var(--accent)' } : undefined}
            >
              <ImageIcon size={13.5} />
              <span>Cover &amp; Poster Studio</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleNewTape}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.06] hover:bg-white/[0.12] text-white border border-white/[0.10] flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
          >
            <Plus size={13.5} />
            <span>New Tape</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Studio Body */}
      {activeTab === 'sequencer' ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left Column (7 cols): Live Cover + Metadata + Visual Cassette + Drag-and-Drop Sequencer */}
          <div className="lg:col-span-7 flex flex-col min-h-0 overflow-hidden lg:border-r border-white/[0.08]">
            {/* Top Metadata + Live Mini Cover Card */}
            <div className="p-5 border-b border-white/[0.08] bg-white/[0.02] space-y-4 shrink-0">
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                {/* Live 96x96 Mini Cover Preview */}
                <button
                  type="button"
                  onClick={() => setActiveTab('studio')}
                  title="Click to customize cover art & poster templates"
                  className="group relative w-24 h-24 rounded-xl overflow-hidden border border-white/[0.14] bg-[#0b0c12] shadow-xl shrink-0"
                >
                  {miniCoverUrl ? (
                    <img
                      src={miniCoverUrl}
                      alt="Live mixtape cover preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div
                      className="w-full h-full flex flex-col items-center justify-center text-white/80 font-mono text-[10px] font-bold"
                      style={{
                        background: `linear-gradient(135deg, ${draft.accentColor}55, ${draft.secondaryColor}44)`,
                      }}
                    >
                      <Disc3 size={22} />
                      <span className="mt-1">999</span>
                    </div>
                  )}
                  <span className="absolute inset-x-0 bottom-0 py-1 bg-black/75 text-[10px] font-semibold text-white text-center opacity-0 group-hover:opacity-100 transition">
                    Edit Cover
                  </span>
                </button>

                {/* Roomy Dark Metadata Inputs */}
                <div className="flex-1 min-w-0 w-full grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-7">
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Mixtape Title
                    </label>
                    <input
                      value={draft.title}
                      onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                      placeholder="Midnight 999 Sessions"
                      className="w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/[0.10] text-sm font-semibold text-white placeholder:text-white/30 focus:outline-none focus:border-[var(--accent)] transition"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Era Tag
                    </label>
                    <input
                      value={draft.eraTag}
                      onChange={(e) => setDraft((p) => ({ ...p, eraTag: e.target.value }))}
                      placeholder="DRFL"
                      className="w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/[0.10] text-sm font-mono text-white placeholder:text-white/30 focus:outline-none focus:border-[var(--accent)] transition"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Year
                    </label>
                    <input
                      value={draft.yearLabel}
                      onChange={(e) => setDraft((p) => ({ ...p, yearLabel: e.target.value }))}
                      placeholder="2026"
                      className="w-full px-2.5 py-2 rounded-lg bg-white/[0.04] border border-white/[0.10] text-sm font-mono text-white placeholder:text-white/30 focus:outline-none focus:border-[var(--accent)] transition"
                    />
                  </div>
                  <div className="sm:col-span-12">
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Subtitle / Edition Note
                    </label>
                    <input
                      value={draft.subtitle}
                      onChange={(e) => setDraft((p) => ({ ...p, subtitle: e.target.value }))}
                      placeholder="Private Archival Pressing"
                      className="w-full px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.10] text-xs text-white/90 placeholder:text-white/30 focus:outline-none focus:border-[var(--accent)] transition"
                    />
                  </div>
                </div>
              </div>

              {/* Visual Side A / Side B Cassette Deck */}
              <div className="rounded-xl border border-white/[0.09] bg-[#0b0d14]/85 px-4 py-3 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <CassetteReel spinning={isTapeSpinning} accent={draft.accentColor} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider">
                        <span className="font-bold text-white truncate">
                          {draft.title || 'Untitled Tape'}
                        </span>
                        <span style={{ color: draft.accentColor }} className="shrink-0">
                          {splitIdx !== null ? 'SIDE A / B' : 'CONTINUOUS'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] mt-0.5">
                        {draftTracks.length} tracks · {formatDuration(totalDurationSec)} · {completionPct}% heard
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={toggleBalancedSideBSplit}
                      disabled={draftTracks.length < 2}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.11] text-white/85 border border-white/[0.09] disabled:opacity-35 transition whitespace-nowrap"
                    >
                      {splitIdx !== null ? 'Merge Sides' : 'Split Side A/B'}
                    </button>
                    <CassetteReel spinning={isTapeSpinning} accent={draft.secondaryColor} />
                  </div>
                </div>

                {/* Tape Runtime Distribution Bar */}
                <div className="space-y-1">
                  <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden flex">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${draftTracks.length > 0 ? sideAPct : 0}%`,
                        background: draft.accentColor,
                      }}
                    />
                    {splitIdx !== null && (
                      <div
                        className="h-full transition-all duration-300 border-l border-black/60"
                        style={{
                          width: `${100 - sideAPct}%`,
                          background: draft.secondaryColor,
                        }}
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                    <span>
                      Side A: {sideATracks.length} tracks ({formatDuration(sideADurationSec)})
                    </span>
                    <span>
                      {splitIdx !== null
                        ? `Side B: ${sideBTracks.length} tracks (${formatDuration(sideBDurationSec)})`
                        : 'Click Scissors on any track to flip to Side B'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Playback & Save Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => playTapeSlice(draftTracks, 0)}
                    disabled={draftTracks.length === 0}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-40 transition hover:brightness-110 whitespace-nowrap"
                    style={{ background: draft.accentColor }}
                  >
                    <Play size={13} fill="currentColor" />
                    <span>Play Full Tape</span>
                  </button>
                  {splitIdx !== null && (
                    <>
                      <button
                        type="button"
                        onClick={() => playTapeSlice(sideATracks, 0)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-white/[0.11] text-white border border-white/[0.09] transition whitespace-nowrap"
                      >
                        Side A ({sideATracks.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => playTapeSlice(sideBTracks, 0)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-white/[0.11] text-white border border-white/[0.09] transition whitespace-nowrap"
                      >
                        Side B ({sideBTracks.length})
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={shuffleTapeOrder}
                    disabled={draftTracks.length < 2}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-white/[0.11] text-white/85 border border-white/[0.09] flex items-center gap-1.5 disabled:opacity-35 transition whitespace-nowrap"
                  >
                    <Shuffle size={12.5} />
                    <span>Shuffle</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTape}
                    className="px-4 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 transition hover:brightness-110 whitespace-nowrap"
                    style={{ background: 'var(--accent)' }}
                  >
                    {savedNotice ? <Check size={14} /> : <Layers size={14} />}
                    <span>
                      {savedNotice ? 'Saved to Vault' : draft.id ? 'Update Tape' : 'Save Tape (+90 XP)'}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Drag-and-Drop Track Sequencer List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-1.5">
              {draftTracks.length === 0 ? (
                <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center px-6 rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015]">
                  <Disc3 size={34} className="text-[var(--text-muted)] mb-2.5" />
                  <p className="text-sm font-semibold text-white">Your tape deck is empty</p>
                  <p className="text-xs text-[var(--text-muted)] mt-1 max-w-xs leading-relaxed">
                    Add tracks from the Vault picker on the right or auto-build a 12-track pressing to start sequencing.
                  </p>
                  <button
                    type="button"
                    onClick={autoFillFromEra}
                    disabled={tracks.length === 0}
                    className="mt-4 px-4 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-40 transition hover:brightness-110"
                    style={{ background: 'var(--accent)' }}
                  >
                    <Sparkles size={13} />
                    <span>Auto-Build Top 12 Tape</span>
                  </button>
                </div>
              ) : (
                draftTracks.map((track, idx) => {
                  const showSideAHeader = idx === 0;
                  const showSideBHeader = splitIdx === idx;
                  const artUrl = getEffectiveCoverUrl(track);
                  const isDragging = dragFromIdx === idx;
                  const isDropTarget = dragOverIdx === idx && dragFromIdx !== null && dragFromIdx !== idx;
                  const isCurrentPlaying = currentTrackId === track.id;

                  return (
                    <React.Fragment key={`${track.id}-${idx}`}>
                      {showSideAHeader && (
                        <div className="flex items-center justify-between px-2 pt-0.5 pb-1 text-[10.5px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                          <span>
                            {splitIdx !== null ? 'Side A' : 'Continuous Tape'} · Drag rows to reorder
                          </span>
                          <span className="tabular-nums">{sideATracks.length} tracks</span>
                        </div>
                      )}
                      {showSideBHeader && (
                        <div className="flex items-center gap-3 py-2.5 px-2">
                          <div className="flex-1 h-px bg-white/[0.12]" />
                          <span
                            className="text-[10.5px] font-mono font-bold uppercase tracking-widest"
                            style={{ color: draft.secondaryColor }}
                          >
                            Side B Flip · {sideBTracks.length} tracks
                          </span>
                          <div className="flex-1 h-px bg-white/[0.12]" />
                        </div>
                      )}

                      <div
                        draggable
                        onDragStart={(e) => {
                          setDragFromIdx(idx);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(idx));
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverIdx !== idx) setDragOverIdx(idx);
                        }}
                        onDragLeave={() => {
                          if (dragOverIdx === idx) setDragOverIdx(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const sourceIdx =
                            dragFromIdx !== null
                              ? dragFromIdx
                              : Number.parseInt(e.dataTransfer.getData('text/plain'), 10);
                          if (Number.isFinite(sourceIdx) && sourceIdx !== idx) {
                            applyReorder(sourceIdx, idx);
                          }
                          setDragFromIdx(null);
                          setDragOverIdx(null);
                        }}
                        onDragEnd={() => {
                          setDragFromIdx(null);
                          setDragOverIdx(null);
                        }}
                        className={`group flex items-center gap-2.5 px-3 py-2 rounded-xl border transition select-none ${
                          isDropTarget
                            ? 'bg-white/[0.08] border-[var(--accent)] ring-1 ring-[var(--accent)]/60'
                            : isDragging
                              ? 'opacity-45 bg-white/[0.02] border-white/[0.12]'
                              : isCurrentPlaying
                                ? 'bg-white/[0.06] border-[var(--accent)]/45'
                                : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.05] hover:border-white/[0.14]'
                        }`}
                      >
                        <span
                          className="text-white/30 group-hover:text-white/65 cursor-grab active:cursor-grabbing shrink-0"
                          title="Drag to reorder"
                        >
                          <GripVertical size={14} />
                        </span>

                        <span className="w-5 text-right text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>

                        <div className="w-9 h-9 rounded-lg overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center">
                          {artUrl ? (
                            <img
                              src={artUrl}
                              alt=""
                              className="w-full h-full object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <Disc3 size={15} className="text-[var(--text-muted)]" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {track.title}
                          </div>
                          <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                            <span className="text-[11px] text-[var(--text-muted)] truncate">
                              {track.artist}
                              {track.eraCode ? ` · ${track.eraCode}` : ''}
                            </span>
                            {extractTrackVersionTags(track).map((badge) => (
                              <span
                                key={badge.label}
                                className={`px-1.5 py-[1px] rounded text-[10px] font-mono leading-tight shrink-0 ${versionBadgeClass(badge.kind)}`}
                              >
                                {badge.label}
                              </span>
                            ))}
                          </div>
                        </div>

                        <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                          {formatDuration(track.duration)}
                        </span>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => playTapeSlice(draftTracks, idx)}
                            title="Play from here"
                            className="p-1.5 rounded-md text-white/65 hover:text-white hover:bg-white/10 transition"
                          >
                            <Play size={12} fill="currentColor" />
                          </button>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((p) => ({
                                  ...p,
                                  sideBSplitIndex: p.sideBSplitIndex === idx ? null : idx,
                                }))
                              }
                              title="Start Side B at this track"
                              className={`p-1.5 rounded-md transition ${
                                splitIdx === idx
                                  ? 'text-amber-300 bg-amber-500/15'
                                  : 'text-white/45 hover:text-white hover:bg-white/10'
                              }`}
                            >
                              <Scissors size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => moveTrack(idx, -1)}
                            disabled={idx === 0}
                            title="Move up"
                            className="p-1.5 rounded-md text-white/45 hover:text-white hover:bg-white/10 disabled:opacity-25 transition"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveTrack(idx, 1)}
                            disabled={idx === draftTracks.length - 1}
                            title="Move down"
                            className="p-1.5 rounded-md text-white/45 hover:text-white hover:bg-white/10 disabled:opacity-25 transition"
                          >
                            <ArrowDown size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeTrackFromTape(idx)}
                            title="Remove from tape"
                            className="p-1.5 rounded-md text-white/45 hover:text-rose-400 hover:bg-rose-500/10 transition"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column (5 cols): Add From Vault Track Picker */}
          <div className="lg:col-span-5 flex flex-col min-h-0 overflow-hidden bg-black/15">
            <div className="p-5 border-b border-white/[0.08] space-y-3 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-white/90">
                    Add From Vault
                  </span>
                  <span className="ml-2 text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                    {tracks.length} local
                  </span>
                </div>
                <button
                  type="button"
                  onClick={autoFillFromEra}
                  disabled={tracks.length === 0}
                  className="text-[11px] font-semibold hover:underline disabled:opacity-40 whitespace-nowrap"
                  style={{ color: 'var(--accent)' }}
                >
                  Auto-Build {eraFilter === 'ALL' ? 'Top 12' : `${eraFilter} Tape`}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search
                    size={13.5}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search title, era, producer..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-white/[0.04] border border-white/[0.10] text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-[var(--accent)] transition"
                  />
                </div>
                <select
                  value={eraFilter}
                  onChange={(e) => setEraFilter(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#12141e] border border-white/[0.10] text-xs text-white focus:outline-none focus:border-[var(--accent)] transition shrink-0"
                >
                  <option value="ALL">All Eras</option>
                  {availableEras.map((era) => (
                    <option key={era} value={era}>
                      {era}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-1">
              {filteredPickerTracks.length === 0 ? (
                <div className="py-12 px-4 text-center text-xs text-[var(--text-muted)]">
                  {tracks.length === 0
                    ? 'Import a local music folder to sequence tracks into a custom 999 tape.'
                    : 'No matching tracks found for your search filter.'}
                </div>
              ) : (
                filteredPickerTracks.map(({ track, inTape, versionTags }) => (
                  <div
                    key={track.id}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/[0.05] border border-transparent hover:border-white/[0.07] transition"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white truncate">{track.title}</div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] truncate">
                          {track.eraCode ?? 'Vault'} · {formatDuration(track.duration)}
                        </span>
                        {versionTags.map((badge) => (
                          <span
                            key={badge.label}
                            className={`px-1.5 py-[1px] rounded text-[10px] font-mono leading-tight shrink-0 ${versionBadgeClass(badge.kind)}`}
                          >
                            {badge.label}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => addTrackToTape(track.id)}
                      disabled={inTape}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${
                        inTape
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 cursor-default'
                          : 'bg-white/[0.06] hover:bg-[var(--accent)] text-white border border-white/[0.10]'
                      }`}
                    >
                      {inTape ? <Check size={11} /> : <Plus size={11} />}
                      <span>{inTape ? 'Added' : 'Add'}</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Cover & Poster Designer Studio */
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto">
          {/* Live Preview Canvas */}
          <div className="lg:col-span-7 p-6 flex flex-col items-center justify-start lg:border-r border-white/[0.08] bg-black/10">
            <div className="w-full max-w-md flex items-center justify-between mb-4">
              <div className="inline-flex items-center bg-white/[0.05] border border-white/[0.09] rounded-xl p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewKind('cover')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    previewKind === 'cover'
                      ? 'text-white'
                      : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                  style={previewKind === 'cover' ? { background: 'var(--accent)' } : undefined}
                >
                  1200×1200 Cover
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewKind('poster')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    previewKind === 'poster'
                      ? 'text-white'
                      : 'text-[var(--text-secondary)] hover:text-white'
                  }`}
                  style={previewKind === 'poster' ? { background: 'var(--accent)' } : undefined}
                >
                  1200×1600 Poster
                </button>
              </div>

              {exportNotice && (
                <span className="text-xs font-mono text-emerald-400">{exportNotice}</span>
              )}
            </div>

            <div
              className={`relative w-full max-w-md rounded-2xl overflow-hidden border border-white/[0.12] bg-[#09090d] shadow-2xl ${
                previewKind === 'cover' ? 'aspect-square' : 'aspect-[3/4]'
              }`}
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Mixtape preview"
                  className={`w-full h-full object-contain transition-opacity ${
                    rendering ? 'opacity-65' : 'opacity-100'
                  }`}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
                  Rendering canvas preview...
                </div>
              )}
            </div>

            <div className="mt-5 w-full max-w-md grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void handleExportPng('cover')}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-2 transition hover:brightness-110"
                style={{ background: draft.accentColor }}
              >
                <Download size={14} />
                <span>Export Cover PNG</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportPng('poster')}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-white/[0.06] hover:bg-white/[0.12] text-white border border-white/[0.10] flex items-center justify-center gap-2 transition"
              >
                <Download size={14} />
                <span>Export Tracklist Poster</span>
              </button>
            </div>
          </div>

          {/* Designer Controls */}
          <div className="lg:col-span-5 p-6 space-y-6">
            {/* Templates */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2.5">
                Pressing Template
              </h3>
              <div className="grid grid-cols-1 gap-2">
                {MIXTAPE_TEMPLATES.map((tpl) => {
                  const active = draft.template === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          template: tpl.id as MixtapeCoverTemplate,
                        }))
                      }
                      className={`text-left px-3.5 py-2.5 rounded-xl border transition ${
                        active
                          ? 'bg-white/[0.09] border-[var(--accent)]'
                          : 'bg-white/[0.03] border-white/[0.08] hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">{tpl.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {tpl.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Palette */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2.5">
                Color Palette
              </h3>
              <div className="grid grid-cols-4 gap-2 mb-3">
                {MIXTAPE_ACCENT_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() =>
                      setDraft((p) => ({
                        ...p,
                        accentColor: preset.primary,
                        secondaryColor: preset.secondary,
                      }))
                    }
                    title={preset.name}
                    className={`p-1.5 rounded-xl border text-left transition ${
                      draft.accentColor === preset.primary
                        ? 'border-white/60 bg-white/10'
                        : 'border-white/[0.08] bg-white/[0.03] hover:border-white/25'
                    }`}
                  >
                    <div
                      className="h-5 rounded-md w-full"
                      style={{
                        background: `linear-gradient(135deg, ${preset.primary}, ${preset.secondary})`,
                      }}
                    />
                    <div className="text-[10px] text-[var(--text-secondary)] truncate mt-1">
                      {preset.name}
                    </div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.09] text-xs text-[var(--text-secondary)]">
                  <span>Primary</span>
                  <input
                    type="color"
                    value={draft.accentColor}
                    onChange={(e) => setDraft((p) => ({ ...p, accentColor: e.target.value }))}
                    className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.09] text-xs text-[var(--text-secondary)]">
                  <span>Secondary</span>
                  <input
                    type="color"
                    value={draft.secondaryColor}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, secondaryColor: e.target.value }))
                    }
                    className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            {/* Custom Cover Image & Advisory */}
            <div className="space-y-3 pt-3 border-t border-white/[0.08]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-white">Custom Cover Art</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Overrides automatic track artwork inside templates.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadCustomCover}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] text-white border border-white/[0.10] flex items-center gap-1.5 transition"
                  >
                    <Upload size={12} />
                    <span>Upload</span>
                  </button>
                  {draft.customCoverDataUrl && (
                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, customCoverDataUrl: null }))}
                      className="px-2.5 py-1.5 rounded-lg text-xs text-rose-400 hover:bg-rose-500/10 transition"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <label className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-white">Parental Advisory Stamp</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Classic archival corner sticker on cover art.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={draft.parentalAdvisory}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, parentalAdvisory: e.target.checked }))
                  }
                  className="accent-[var(--accent)] w-4 h-4"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Out Saved Tapes Drawer */}
      {savedDrawerOpen && (
        <div className="fixed inset-0 z-[95] flex">
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-sm"
            onClick={() => setSavedDrawerOpen(false)}
          />
          <aside className="relative z-10 w-[min(340px,88vw)] h-full bg-[#0d0f17]/98 border-r border-white/[0.12] shadow-2xl flex flex-col overflow-hidden animate-pop-in">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderOpen size={16} style={{ color: 'var(--accent)' }} />
                <span className="text-sm font-bold text-white">Saved Tapes</span>
                <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                  ({customMixtapes.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSavedDrawerOpen(false)}
                className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.08] transition"
                aria-label="Close saved tapes drawer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-3 border-b border-white/[0.07]">
              <button
                type="button"
                onClick={handleNewTape}
                className="w-full py-2 rounded-xl text-xs font-semibold text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] flex items-center justify-center gap-1.5 transition"
              >
                <Plus size={13.5} />
                <span>Create New Tape</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {customMixtapes.length === 0 ? (
                <div className="p-5 text-center rounded-xl border border-dashed border-white/[0.12] text-xs text-[var(--text-muted)] leading-relaxed">
                  No saved tapes yet. Sequence tracks in the Tape Deck and click Save Tape to earn +90 XP.
                </div>
              ) : (
                customMixtapes.map((tape) => {
                  const tapeTracks = tape.trackIds
                    .map((id) => trackById.get(id))
                    .filter((t): t is AudioTrack => Boolean(t));
                  const playedCount = tapeTracks.filter((t) => (trackPlays[t.id] ?? 0) > 0).length;
                  const pct =
                    tapeTracks.length > 0 ? Math.round((playedCount / tapeTracks.length) * 100) : 0;
                  const active = selectedId === tape.id;

                  return (
                    <div
                      key={tape.id}
                      onClick={() => selectTape(tape)}
                      className={`group rounded-xl p-3 border cursor-pointer transition ${
                        active
                          ? 'bg-white/[0.08] border-[var(--accent)]/60'
                          : 'bg-white/[0.02] border-white/[0.07] hover:bg-white/[0.06] hover:border-white/[0.14]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <div
                          className="w-10 h-10 rounded-lg shrink-0 flex items-center justify-center text-[11px] font-bold font-mono text-white shadow-inner"
                          style={{
                            background: `linear-gradient(135deg, ${tape.accentColor}, ${tape.secondaryColor})`,
                          }}
                        >
                          999
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {tape.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums mt-0.5">
                            {tapeTracks.length} tracks · {tape.eraTag || 'Vault'}
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center gap-2">
                        <div className="flex-1 h-1 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, background: tape.accentColor }}
                          />
                        </div>
                        <span className="text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                          {pct}%
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playTapeSlice(tapeTracks, 0);
                          }}
                          disabled={tapeTracks.length === 0}
                          title="Play mixtape"
                          className="p-1 rounded-md text-white/65 hover:text-white hover:bg-white/10 disabled:opacity-30"
                        >
                          <Play size={12} fill="currentColor" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteTape(tape.id);
                          }}
                          title="Delete mixtape"
                          className="p-1 rounded-md text-white/40 hover:text-rose-400 hover:bg-rose-500/10 opacity-0 group-hover:opacity-100 transition"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
