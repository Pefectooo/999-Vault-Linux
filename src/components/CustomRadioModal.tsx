import React, { useEffect, useState } from 'react';
import { X, Image as ImageIcon } from 'lucide-react';
import { ERA_STATIONS } from '../constants/eras';
import { useRadioStore } from '../stores/useRadioStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useUIStore } from '../stores/useUIStore';
import { vaultApi } from '../utils/vaultBridge';
import type { TrackStatus } from '../types';

const ICONS = ['disc', 'flame', 'moon', 'zap', 'sparkles', 'heart-crack', 'car', 'mic', 'gem', 'crown', 'compass', 'gauge'];
const COLORS = ['#f59e0b', '#e11d48', '#38bdf8', '#a78bfa', '#10b981', '#f97316', '#ec4899', '#2dd4bf'];
const STATUSES: TrackStatus[] = ['released', 'leaked', 'session', 'unsurfaced', 'misc'];

export const CustomRadioModal: React.FC = () => {
  const modal = useUIStore((s) => s.customRadioModal);
  const close = useUIStore((s) => s.closeCustomRadioModal);
  const pushToast = useUIStore((s) => s.pushToast);

  const createCustomStation = useRadioStore((s) => s.createCustomStation);
  const updateCustomStation = useRadioStore((s) => s.updateCustomStation);
  const tracks = useLibraryStore((s) => s.tracks);

  const editing = modal.editing;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [accent, setAccent] = useState('#f59e0b');
  const [icon, setIcon] = useState('sparkles');
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [selectedEras, setSelectedEras] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<TrackStatus[]>([]);
  const [producersInput, setProducersInput] = useState('');
  const [keywordsInput, setKeywordsInput] = useState('');
  const [seedTrackIds, setSeedTrackIds] = useState<string[]>([]);
  const [seedSearch, setSeedSearch] = useState('');

  useEffect(() => {
    if (!modal.open) return;
    if (editing) {
      setName(editing.name);
      setDescription(editing.description);
      setAccent(editing.accent);
      setIcon(editing.icon);
      setCoverUrl(editing.coverUrl ?? null);
      setSelectedEras(editing.rules.eras ?? []);
      setSelectedStatuses(editing.rules.statuses ?? []);
      setProducersInput((editing.rules.producers ?? []).join(', '));
      setKeywordsInput((editing.rules.keywords ?? []).join(', '));
      setSeedTrackIds(editing.rules.seedTrackIds ?? []);
    } else {
      setName('');
      setDescription('');
      setAccent('#f59e0b');
      setIcon('sparkles');
      setCoverUrl(null);
      setSelectedEras([]);
      setSelectedStatuses([]);
      setProducersInput('');
      setKeywordsInput('');
      setSeedTrackIds([]);
    }
    setSeedSearch('');
  }, [modal.open, editing]);

  if (!modal.open) return null;

  const toggleEra = (code: string) =>
    setSelectedEras((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));

  const toggleStatus = (st: TrackStatus) =>
    setSelectedStatuses((prev) => (prev.includes(st) ? prev.filter((c) => c !== st) : [...prev, st]));

  const toggleSeed = (id: string) =>
    setSeedTrackIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));

  const pickCover = async () => {
    const picked = await vaultApi.dialogs.pickImageFile();
    if (picked) setCoverUrl(picked.mediaUrl);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      pushToast('Station name required', undefined, 'warning');
      return;
    }
    const payload = {
      name: name.trim(),
      shortName: name.trim(),
      description: description.trim() || 'Custom rule-based station from your local vault.',
      accent,
      gradientFrom: `${accent}55`,
      gradientTo: '#090a0f',
      icon,
      coverUrl,
      rules: {
        eras: selectedEras,
        statuses: selectedStatuses,
        producers: producersInput.split(',').map((s) => s.trim()).filter(Boolean),
        keywords: keywordsInput.split(',').map((s) => s.trim()).filter(Boolean),
        seedTrackIds,
      },
    };
    if (editing) {
      updateCustomStation(editing.id, payload);
      pushToast('Station updated', payload.name, 'success');
    } else {
      createCustomStation(payload);
      pushToast('Station created', payload.name, 'success');
    }
    close();
  };

  const seedMatches = tracks
    .filter((t) => !seedSearch.trim() || t.title.toLowerCase().includes(seedSearch.toLowerCase()))
    .slice(0, 18);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <form
        onSubmit={handleSave}
        className="animate-pop-in w-full max-w-2xl max-h-[88vh] flex flex-col vault-panel bg-[#101218] border border-white/10 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)]">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            {editing ? 'Edit Custom Radio Station' : 'Build Custom Radio Station'}
          </h2>
          <button type="button" onClick={close} className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)]">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Station Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Nick Mira Late Night"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Cover Image</label>
              <button
                type="button"
                onClick={() => void pickCover()}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]"
              >
                <ImageIcon size={15} />
                <span className="truncate">{coverUrl ? 'Custom cover selected (change)' : 'Pick local cover image...'}</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description of this station's vibe..."
              className="w-full px-3.5 py-2 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Accent Color</label>
              <div className="flex flex-wrap gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setAccent(c)}
                    className={`w-7 h-7 rounded-full transition ${accent === c ? 'ring-2 ring-white scale-110' : 'opacity-75 hover:opacity-100'}`}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Icon Style</label>
              <div className="flex flex-wrap gap-1.5">
                {ICONS.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    onClick={() => setIcon(ic)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono border transition ${
                      icon === ic
                        ? 'bg-white/15 border-white/40 text-white'
                        : 'bg-white/[0.04] border-transparent text-[var(--text-muted)] hover:text-white'
                    }`}
                  >
                    {ic}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">Include Eras</label>
            <div className="flex flex-wrap gap-1.5">
              {ERA_STATIONS.map((era) => {
                const code = era.eraCode!;
                const on = selectedEras.includes(code);
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => toggleEra(code)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                      on ? 'text-[#0a0b0e]' : 'bg-white/[0.04] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                    style={on ? { background: era.accent, borderColor: era.accent } : undefined}
                  >
                    {era.shortName}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">Include Release Status</label>
            <div className="flex flex-wrap gap-2">
              {STATUSES.map((st) => {
                const on = selectedStatuses.includes(st);
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => toggleStatus(st)}
                    className={`px-3 py-1 rounded-full text-[11px] capitalize border transition ${
                      on ? 'bg-white text-black border-white font-semibold' : 'bg-white/[0.04] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {st}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Producers (comma separated)</label>
              <input
                type="text"
                value={producersInput}
                onChange={(e) => setProducersInput(e.target.value)}
                placeholder="Nick Mira, Metro Boomin, Max Lord"
                className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Keywords (comma separated)</label>
              <input
                type="text"
                value={keywordsInput}
                onChange={(e) => setKeywordsInput(e.target.value)}
                placeholder="guitar, freestyle, v2, acoustic"
                className="w-full px-3 py-2 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] outline-none"
              />
            </div>
          </div>

          {tracks.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Hand-Picked Seed Tracks ({seedTrackIds.length} selected)
              </label>
              <input
                type="text"
                value={seedSearch}
                onChange={(e) => setSeedSearch(e.target.value)}
                placeholder="Search local tracks to pin..."
                className="w-full mb-2 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-[var(--border-subtle)] text-xs outline-none"
              />
              <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1.5 pr-1">
                {seedMatches.map((t) => {
                  const on = seedTrackIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleSeed(t.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-left text-[11px] truncate border transition ${
                        on
                          ? 'bg-[var(--accent)]/20 border-[var(--accent)] text-[var(--text-primary)]'
                          : 'bg-white/[0.03] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-white/[0.07]'
                      }`}
                    >
                      {t.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-[var(--border-subtle)] bg-black/20">
          <button
            type="button"
            onClick={close}
            className="px-4 py-2 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-white/[0.07]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-5 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110"
            style={{ background: accent, color: '#090a0d' }}
          >
            {editing ? 'Save Changes' : 'Create Station'}
          </button>
        </div>
      </form>
    </div>
  );
};
