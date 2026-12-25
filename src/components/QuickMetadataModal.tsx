import React, { useEffect, useState } from 'react';
import { X, Check, Pencil, Activity, Tag, Plus, Loader2 } from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useAnalyzerStore } from '../stores/useAnalyzerStore';
import { useUndoStore } from '../stores/useUndoStore';
import { ERA_STATIONS } from '../constants/eras';
import { parseMusicalKeyToCamelot } from '../utils/harmonicMix';
import { normalizeUserTag, SUGGESTED_USER_TAGS } from '../utils/libraryFilters';
import { StarRating } from './StarRating';
import type { TrackStatus } from '../types';

export const QuickMetadataModal: React.FC = () => {
  const trackId = useUIStore((s) => s.quickMetadataTrackId);
  const close = () => useUIStore.getState().openQuickMetadata(null);

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === trackId));
  const updateTrack = useLibraryStore((s) => s.updateTrack);

  const analyzerRunning = useAnalyzerStore((s) => s.running);
  const analyzerTrackId = useAnalyzerStore((s) => s.currentTrackId);
  const analyzeTrack = useAnalyzerStore((s) => s.analyzeTrack);

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [eraCode, setEraCode] = useState('');
  const [status, setStatus] = useState<TrackStatus | ''>('');
  const [year, setYear] = useState('');
  const [bpm, setBpm] = useState('');
  const [musicalKey, setMusicalKey] = useState('');
  const [producersText, setProducersText] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [userTags, setUserTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [notesText, setNotesText] = useState('');

  useEffect(() => {
    if (!track) return;
    setTitle(track.title);
    setArtist(track.artist);
    setAlbum(track.projectName || track.album || '');
    setEraCode(track.eraCode ?? '');
    setStatus(track.status ?? '');
    setYear(track.year ? String(track.year) : '');
    setBpm(track.bpm ? String(track.bpm) : '');
    setMusicalKey(track.musicalKey ?? '');
    setProducersText(track.producers.map((p) => p.name).join(', '));
    setRating(track.rating ?? null);
    setUserTags(track.userTags ?? []);
    setTagDraft('');
    setNotesText((track.notes ?? []).join('\n'));
  }, [trackId, track?.id]);

  // Sync live BPM & Key if user clicked inline Analyze while modal is open
  useEffect(() => {
    if (!track) return;
    if (track.bpm && !bpm) setBpm(String(track.bpm));
    if (track.musicalKey && !musicalKey) setMusicalKey(track.musicalKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.bpm, track?.musicalKey]);

  useEffect(() => {
    if (!trackId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [trackId]);

  if (!trackId || !track) return null;

  const camelot = parseMusicalKeyToCamelot(musicalKey)?.code ?? null;
  const isAnalyzingThis = analyzerRunning && analyzerTrackId === track.id;

  const addTag = (raw?: string) => {
    const clean = normalizeUserTag(raw ?? tagDraft);
    if (!clean) return;
    setUserTags((prev) =>
      prev.some((t) => t.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]
    );
    if (!raw) setTagDraft('');
  };

  const handleAnalyzeInline = async () => {
    const res = await analyzeTrack(track);
    if (res) {
      if (res.bpm) setBpm(String(res.bpm));
      if (res.musicalKey) setMusicalKey(res.musicalKey);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim() || track.title;
    const cleanArtist = artist.trim() || 'Juice WRLD';
    const cleanAlbum = album.trim();
    const eraInfo = ERA_STATIONS.find((s) => s.eraCode === eraCode);
    const parsedYear = year.trim() ? Number(year.trim()) : null;
    const parsedBpm = bpm.trim() ? Number(bpm.trim()) : null;

    const existingProdMap = new Map(track.producers.map((p) => [p.name.toLowerCase(), p]));
    const producers = producersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => existingProdMap.get(name.toLowerCase()) ?? { name });

    const notes = notesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const prevTrackSnapshot = {
      title: track.title,
      artist: track.artist,
      album: track.album,
      projectName: track.projectName,
      eraCode: track.eraCode,
      eraName: track.eraName,
      status: track.status,
      year: track.year,
      bpm: track.bpm,
      musicalKey: track.musicalKey,
      producers: [...track.producers],
      rating: track.rating ?? null,
      userTags: [...(track.userTags ?? [])],
      notes: [...track.notes],
    };
    const targetId = track.id;

    updateTrack(targetId, {
      title: cleanTitle,
      artist: cleanArtist,
      album: cleanAlbum || track.album,
      projectName: cleanAlbum || null,
      eraCode: eraCode || null,
      eraName: eraCode ? eraInfo?.shortName ?? eraCode : null,
      status: status || null,
      year: parsedYear && Number.isFinite(parsedYear) ? parsedYear : null,
      bpm: parsedBpm && Number.isFinite(parsedBpm) ? Math.round(parsedBpm) : null,
      musicalKey: musicalKey.trim() || null,
      producers,
      rating,
      userTags,
      notes,
    });

    useUndoStore.getState().pushUndo('Metadata Saved', cleanTitle, () => {
      useLibraryStore.getState().updateTrack(targetId, prevTrackSnapshot);
    });
    close();
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={close}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="vault-modal animate-pop-in w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              <Pencil size={17} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[var(--text-primary)] truncate">
                Quick Metadata Editor
              </h2>
              <p className="text-xs text-[var(--text-muted)] truncate">{track.fileName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            className="p-2 rounded-xl hover:bg-white/[0.1] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition"
            aria-label="Close metadata editor"
          >
            <X size={16} />
          </button>
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="vault-input w-full px-3 py-2 text-xs"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Artist
              </label>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                className="vault-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Album / Project
              </label>
              <input
                type="text"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                placeholder="e.g. Death Race for Love Sessions"
                className="vault-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Year
              </label>
              <input
                type="number"
                min={2010}
                max={2035}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="2019"
                className="vault-input w-full px-3 py-2 text-xs font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Era
              </label>
              <select
                value={eraCode}
                onChange={(e) => setEraCode(e.target.value)}
                className="vault-input w-full px-3 py-2 text-xs"
              >
                <option value="">Untagged / None</option>
                {ERA_STATIONS.map((era) => (
                  <option key={era.id} value={era.eraCode}>
                    {era.shortName} ({era.eraCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Release Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TrackStatus | '')}
                className="vault-input w-full px-3 py-2 text-xs"
              >
                <option value="released">Released</option>
                <option value="leaked">Leaked</option>
                <option value="session">Studio Session</option>
                <option value="unsurfaced">Unsurfaced</option>
                <option value="misc">Misc</option>
                <option value="">Untagged</option>
              </select>
            </div>
          </div>

          {/* BPM, Key & Inline Analyzer */}
          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Tempo &amp; Musical Key
              </span>
              <button
                type="button"
                disabled={analyzerRunning}
                onClick={() => void handleAnalyzeInline()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[11px] font-semibold text-[var(--text-primary)] transition disabled:opacity-45"
              >
                {isAnalyzingThis ? (
                  <Loader2 size={12} className="animate-spin text-[var(--accent)]" />
                ) : (
                  <Activity size={12} style={{ color: 'var(--accent)' }} />
                )}
                <span>{isAnalyzingThis ? 'Analyzing...' : 'Auto-Detect BPM & Key'}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10.5px] text-[var(--text-muted)]">BPM</label>
                <input
                  type="number"
                  min={40}
                  max={240}
                  value={bpm}
                  onChange={(e) => setBpm(e.target.value)}
                  placeholder="e.g. 142"
                  className="vault-input w-full px-3 py-2 text-xs font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[10.5px] text-[var(--text-muted)]">Musical Key</label>
                  {camelot && (
                    <span className="text-[10.5px] font-mono text-[var(--accent)]">
                      Camelot {camelot}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={musicalKey}
                  onChange={(e) => setMusicalKey(e.target.value)}
                  placeholder="e.g. F# Minor or C Major"
                  className="vault-input w-full px-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Producers & Rating */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Producers (comma-separated)
              </label>
              <input
                type="text"
                value={producersText}
                onChange={(e) => setProducersText(e.target.value)}
                placeholder="Nick Mira, DT, Taz Taylor"
                className="vault-input w-full px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Star Rating
              </label>
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)]">
                <StarRating value={rating} size={16} onChange={setRating} />
                <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                  {rating ? `${rating}/5` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Custom User Tags */}
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Tag size={12} style={{ color: 'var(--accent)' }} />
              <span>Custom Collector Tags</span>
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTag();
                  }
                }}
                placeholder="Add a custom tag and press Enter..."
                className="vault-input flex-1 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => addTag()}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-[var(--text-primary)] transition"
              >
                <Plus size={13} /> Add
              </button>
            </div>
            {userTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {userTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setUserTags((prev) => prev.filter((t) => t !== tag))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--text-primary)] hover:bg-rose-500/20 hover:border-rose-400/50 transition"
                    title="Click to remove tag"
                  >
                    <span>#{tag}</span>
                    <X size={11} />
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_USER_TAGS.map((preset) => {
                const exists = userTags.some((t) => t.toLowerCase() === preset.toLowerCase());
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={exists}
                    onClick={() => addTag(preset)}
                    className="px-2 py-0.5 rounded-md text-[10.5px] bg-white/[0.05] hover:bg-white/[0.11] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-35 transition"
                  >
                    + {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Track Notes (one per line)
            </label>
            <textarea
              rows={3}
              value={notesText}
              onChange={(e) => setNotesText(e.target.value)}
              placeholder="Session details, version differences, sample notes..."
              className="vault-input w-full px-3 py-2 text-xs resize-y"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={close}
            className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110"
            style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
          >
            <Check size={14} />
            <span>Save Changes</span>
          </button>
        </div>
      </form>
    </div>
  );
};
