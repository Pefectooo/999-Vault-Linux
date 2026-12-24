import React, { useEffect, useMemo, useState } from 'react';
import { X, Sparkles, Sliders, Disc3 } from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { ERA_STATIONS } from '../constants/eras';
import { evaluateSmartPlaylist, SMART_PLAYLIST_PRESETS } from '../utils/harmonicMix';
import type { SmartPlaylistRules, TrackStatus } from '../types';

const STATUS_OPTIONS: Array<{ value: TrackStatus; label: string }> = [
  { value: 'released', label: 'Released' },
  { value: 'leaked', label: 'Leaked' },
  { value: 'unsurfaced', label: 'Unsurfaced' },
  { value: 'session', label: 'Session' },
  { value: 'misc', label: 'Misc' },
];

const SORT_OPTIONS: Array<{ value: NonNullable<SmartPlaylistRules['sortBy']>; label: string }> = [
  { value: 'harmonic', label: 'Harmonic Mix (Camelot + BPM)' },
  { value: 'playCount', label: 'Play Count' },
  { value: 'bpm', label: 'BPM' },
  { value: 'recordedDate', label: 'Recorded Date' },
  { value: 'addedAt', label: 'Date Added' },
  { value: 'title', label: 'Title (A–Z)' },
];

export const SmartPlaylistModal: React.FC = () => {
  const modal = useUIStore((s) => s.smartPlaylistModal);
  const closeModal = useUIStore((s) => s.closeSmartPlaylistModal);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const pushToast = useUIStore((s) => s.pushToast);

  const tracks = useLibraryStore((s) => s.tracks);
  const createSmartPlaylist = usePlaylistStore((s) => s.createSmartPlaylist);
  const updateSmartPlaylistRules = usePlaylistStore((s) => s.updateSmartPlaylistRules);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [eras, setEras] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<TrackStatus[]>([]);
  const [producersRaw, setProducersRaw] = useState('');
  const [bpmMin, setBpmMin] = useState('');
  const [bpmMax, setBpmMax] = useState('');
  const [yearMin, setYearMin] = useState('');
  const [yearMax, setYearMax] = useState('');
  const [musicalKey, setMusicalKey] = useState('');
  const [minPlays, setMinPlays] = useState('');
  const [limit, setLimit] = useState('');
  const [losslessOnly, setLosslessOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [hasLyricsOnly, setHasLyricsOnly] = useState(false);
  const [sortBy, setSortBy] = useState<NonNullable<SmartPlaylistRules['sortBy']>>('harmonic');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const editing = modal.editing;

  useEffect(() => {
    if (!modal.open) return;
    if (editing?.smartRules) {
      const r = editing.smartRules;
      setName(editing.name);
      setDescription(editing.description);
      setEras(r.eras ?? []);
      setStatuses(r.statuses ?? []);
      setProducersRaw((r.producers ?? []).join(', '));
      setBpmMin(r.bpmMin ? String(r.bpmMin) : '');
      setBpmMax(r.bpmMax ? String(r.bpmMax) : '');
      setYearMin(r.yearMin ? String(r.yearMin) : '');
      setYearMax(r.yearMax ? String(r.yearMax) : '');
      setMusicalKey(r.musicalKey ?? '');
      setMinPlays(r.minPlays ? String(r.minPlays) : '');
      setLimit(r.limit ? String(r.limit) : '');
      setLosslessOnly(Boolean(r.losslessOnly));
      setFavoritesOnly(Boolean(r.favoritesOnly));
      setHasLyricsOnly(Boolean(r.hasLyricsOnly));
      setSortBy(r.sortBy ?? 'harmonic');
      setSortDir(r.sortDir ?? 'desc');
    } else {
      setName('');
      setDescription('');
      setEras([]);
      setStatuses([]);
      setProducersRaw('');
      setBpmMin('');
      setBpmMax('');
      setYearMin('');
      setYearMax('');
      setMusicalKey('');
      setMinPlays('');
      setLimit('');
      setLosslessOnly(false);
      setFavoritesOnly(false);
      setHasLyricsOnly(false);
      setSortBy('harmonic');
      setSortDir('desc');
    }
  }, [modal.open, editing]);

  const parsedNum = (val: string): number | null => {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  };

  const draftRules = useMemo<SmartPlaylistRules>(() => {
    const producers = producersRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      eras: eras.length > 0 ? eras : undefined,
      statuses: statuses.length > 0 ? statuses : undefined,
      producers: producers.length > 0 ? producers : undefined,
      bpmMin: parsedNum(bpmMin),
      bpmMax: parsedNum(bpmMax),
      yearMin: parsedNum(yearMin),
      yearMax: parsedNum(yearMax),
      musicalKey: musicalKey.trim() || null,
      minPlays: parsedNum(minPlays),
      limit: parsedNum(limit),
      losslessOnly: losslessOnly || undefined,
      favoritesOnly: favoritesOnly || undefined,
      hasLyricsOnly: hasLyricsOnly || undefined,
      sortBy,
      sortDir,
    };
  }, [
    eras,
    statuses,
    producersRaw,
    bpmMin,
    bpmMax,
    yearMin,
    yearMax,
    musicalKey,
    minPlays,
    limit,
    losslessOnly,
    favoritesOnly,
    hasLyricsOnly,
    sortBy,
    sortDir,
  ]);

  const previewMatches = useMemo(() => {
    if (!modal.open) return [];
    return evaluateSmartPlaylist(tracks, draftRules);
  }, [modal.open, tracks, draftRules]);

  if (!modal.open) return null;

  const toggleEra = (code: string) => {
    setEras((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  };

  const toggleStatus = (status: TrackStatus) => {
    setStatuses((prev) => (prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status]));
  };

  const applyPreset = (presetIdx: number) => {
    const p = SMART_PLAYLIST_PRESETS[presetIdx];
    if (!p) return;
    setName(p.name);
    setDescription(p.description);
    setEras(p.rules.eras ?? []);
    setStatuses(p.rules.statuses ?? []);
    setProducersRaw((p.rules.producers ?? []).join(', '));
    setBpmMin(p.rules.bpmMin ? String(p.rules.bpmMin) : '');
    setBpmMax(p.rules.bpmMax ? String(p.rules.bpmMax) : '');
    setYearMin(p.rules.yearMin ? String(p.rules.yearMin) : '');
    setYearMax(p.rules.yearMax ? String(p.rules.yearMax) : '');
    setMusicalKey(p.rules.musicalKey ?? '');
    setMinPlays(p.rules.minPlays ? String(p.rules.minPlays) : '');
    setLimit(p.rules.limit ? String(p.rules.limit) : '');
    setLosslessOnly(Boolean(p.rules.losslessOnly));
    setFavoritesOnly(Boolean(p.rules.favoritesOnly));
    setHasLyricsOnly(Boolean(p.rules.hasLyricsOnly));
    setSortBy(p.rules.sortBy ?? 'harmonic');
    setSortDir(p.rules.sortDir ?? 'desc');
  };

  const handleSave = () => {
    const finalName = name.trim() || 'Smart Vault Mix';
    const finalDesc = description.trim() || `Auto-updating rule mix (${previewMatches.length} tracks)`;
    if (editing) {
      updateSmartPlaylistRules(editing.id, finalName, finalDesc, draftRules);
      pushToast('Smart Playlist updated', `${finalName} · ${previewMatches.length} matching tracks`, 'success');
      closeModal();
      openPlaylist(editing.id);
    } else {
      const created = createSmartPlaylist(finalName, finalDesc, draftRules);
      pushToast('Smart Playlist created', `${created.name} · ${previewMatches.length} matching tracks`, 'success');
      closeModal();
      openPlaylist(created.id);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[72] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0e0f14] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent)]/15 text-[var(--accent)]">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                {editing ? 'Edit Smart Playlist Rules' : 'New Smart Playlist'}
              </h2>
              <p className="text-xs text-white/50">
                Auto-updating live rules + optional Camelot Wheel harmonic DJ ordering
              </p>
            </div>
          </div>
          <button
            onClick={closeModal}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/60 hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Quick Presets */}
          {!editing && (
            <div className="space-y-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                Quick Presets
              </span>
              <div className="flex flex-wrap gap-2">
                {SMART_PLAYLIST_PRESETS.map((preset, idx) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(idx)}
                    className="rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-white/80 transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--accent)]/12 hover:text-white"
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Name & Description */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-white/70">Playlist Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. 2018 Late Night Leaks"
                className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-white/70">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional note..."
                className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          {/* Eras Filter */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-white/70">Eras (leave empty for all eras)</span>
            <div className="flex flex-wrap gap-1.5">
              {ERA_STATIONS.map((era) => {
                const code = era.eraCode ?? '';
                const active = eras.includes(code);
                return (
                  <button
                    key={era.id}
                    type="button"
                    onClick={() => toggleEra(code)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-white'
                        : 'border-white/[0.08] bg-white/[0.03] text-white/60 hover:text-white'
                    }`}
                  >
                    {era.shortName}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Status Filter */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-white/70">Release Status</span>
            <div className="flex flex-wrap gap-1.5">
              {STATUS_OPTIONS.map((st) => {
                const active = statuses.includes(st.value);
                return (
                  <button
                    key={st.value}
                    type="button"
                    onClick={() => toggleStatus(st.value)}
                    className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-white'
                        : 'border-white/[0.08] bg-white/[0.03] text-white/60 hover:text-white'
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Numeric & Metadata Criteria */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-white/70">Producers (comma-sep)</label>
              <input
                type="text"
                value={producersRaw}
                onChange={(e) => setProducersRaw(e.target.value)}
                placeholder="Nick Mira, DT, Metro"
                className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-white/70">BPM Range</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  value={bpmMin}
                  onChange={(e) => setBpmMin(e.target.value)}
                  placeholder="Min"
                  className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs text-white tabular-nums placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
                />
                <span className="text-white/35">–</span>
                <input
                  type="number"
                  value={bpmMax}
                  onChange={(e) => setBpmMax(e.target.value)}
                  placeholder="Max"
                  className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs text-white tabular-nums placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-white/70">Year Range</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  value={yearMin}
                  onChange={(e) => setYearMin(e.target.value)}
                  placeholder="2017"
                  className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs text-white tabular-nums placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
                />
                <span className="text-white/35">–</span>
                <input
                  type="number"
                  value={yearMax}
                  onChange={(e) => setYearMax(e.target.value)}
                  placeholder="2019"
                  className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs text-white tabular-nums placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-white/70">Musical Key / Camelot</label>
              <input
                type="text"
                value={musicalKey}
                onChange={(e) => setMusicalKey(e.target.value)}
                placeholder="e.g. F# Minor or 11A"
                className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-white/70">Minimum Plays</label>
              <input
                type="number"
                min={0}
                value={minPlays}
                onChange={(e) => setMinPlays(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs text-white tabular-nums placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-white/70">Track Limit</label>
              <input
                type="number"
                min={1}
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                placeholder="Unlimited"
                className="w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs text-white tabular-nums placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          {/* Toggles + Sort */}
          <div className="grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-4 sm:grid-cols-2">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: 'Lossless Only', active: losslessOnly, toggle: () => setLosslessOnly((v) => !v) },
                { label: 'Favorites Only', active: favoritesOnly, toggle: () => setFavoritesOnly((v) => !v) },
                { label: 'Synced Lyrics', active: hasLyricsOnly, toggle: () => setHasLyricsOnly((v) => !v) },
              ].map((flag) => (
                <button
                  key={flag.label}
                  type="button"
                  onClick={flag.toggle}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    flag.active
                      ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-white'
                      : 'border-white/[0.08] bg-white/[0.03] text-white/60 hover:text-white'
                  }`}
                >
                  {flag.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Sliders className="h-3.5 w-3.5 shrink-0 text-white/45" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as NonNullable<SmartPlaylistRules['sortBy']>)}
                className="flex-1 rounded-lg border border-white/[0.1] bg-[#161822] px-2.5 py-1.5 text-xs text-white focus:border-[var(--accent)] focus:outline-none"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Sort: {opt.label}
                  </option>
                ))}
              </select>
              {sortBy !== 'harmonic' && (
                <button
                  type="button"
                  onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 font-mono text-xs text-white/80 hover:bg-white/[0.1]"
                >
                  {sortDir === 'asc' ? 'ASC' : 'DESC'}
                </button>
              )}
            </div>
          </div>

          {/* Live Preview Banner */}
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-white">
                <Disc3 className="h-4 w-4 text-[var(--accent)]" />
                <span>Live Vault Preview</span>
              </div>
              <span className="font-mono text-xs font-semibold text-[var(--accent)] tabular-nums">
                {previewMatches.length} {previewMatches.length === 1 ? 'track' : 'tracks'} match
              </span>
            </div>
            {previewMatches.length > 0 && (
              <p className="mt-1.5 truncate text-[11px] text-white/50">
                {previewMatches
                  .slice(0, 6)
                  .map((t) => t.title)
                  .join(' · ')}
                {previewMatches.length > 6 ? ` · +${previewMatches.length - 6} more` : ''}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] px-6 py-4">
          <button
            type="button"
            onClick={closeModal}
            className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-2 text-xs font-medium text-white/75 hover:bg-white/[0.09] hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-xl px-5 py-2 text-xs font-semibold transition-transform hover:brightness-110 active:scale-[0.98]"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {editing ? 'Update Smart Playlist' : 'Create Smart Playlist'}
          </button>
        </div>
      </div>
    </div>
  );
};
