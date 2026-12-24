import React, { useEffect, useMemo, useState } from 'react';
import {
  Map as MapIcon,
  RefreshCw,
  Award,
  CheckCircle2,
  Search,
  ChevronRight,
  Users,
  ExternalLink,
} from 'lucide-react';
import { fetchAllCatalogSongsCached } from '../api/juicewrldApi';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useStatsStore } from '../stores/useStatsStore';
import { useGamesStore } from '../stores/useGamesStore';
import { useUIStore } from '../stores/useUIStore';
import { computeCollectorBadges, computeVaultCompletion } from '../utils/vaultExplorer';
import type { TrackerCatalogSong, TrackStatus } from '../types';

type MissingStatusFilter = 'all' | 'released' | 'leaked' | 'unsurfaced';

export const VaultMapView: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const totalSeconds = useStatsStore((s) => s.totalSeconds);
  const totalPlays = useStatsStore((s) => s.totalPlays);
  const gamesStats = useGamesStore((s) => s.stats);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);

  const [catalogSongs, setCatalogSongs] = useState<TrackerCatalogSong[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEraCode, setSelectedEraCode] = useState<string | null>(null);
  const [missingStatus, setMissingStatus] = useState<MissingStatusFilter>('all');
  const [missingSearch, setMissingSearch] = useState('');

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const songs = await fetchAllCatalogSongsCached();
      setCatalogSongs(songs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, []);

  const completion = useMemo(
    () => computeVaultCompletion(tracks, catalogSongs),
    [tracks, catalogSongs]
  );

  const badges = useMemo(
    () =>
      computeCollectorBadges(
        tracks,
        { totalSeconds, totalPlays },
        gamesStats,
        completion
      ),
    [tracks, totalSeconds, totalPlays, gamesStats, completion]
  );

  const selectedEra = useMemo(
    () => completion.eras.find((e) => e.eraCode === selectedEraCode) ?? null,
    [completion.eras, selectedEraCode]
  );

  const filteredMissing = useMemo(() => {
    if (!selectedEra) return [];
    const q = missingSearch.trim().toLowerCase();
    return selectedEra.missingSongs.filter((s) => {
      if (missingStatus !== 'all' && s.status !== missingStatus) return false;
      if (q && !s.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [selectedEra, missingStatus, missingSearch]);

  const unlockedCount = badges.filter((b) => b.unlocked).length;

  const statusTextColor = (status: TrackStatus): string => {
    if (status === 'released') return 'text-emerald-400';
    if (status === 'leaked') return 'text-violet-400';
    if (status === 'unsurfaced') return 'text-amber-400';
    return 'text-white/50';
  };

  return (
    <div className="h-full overflow-y-auto px-6 md:px-8 pt-6 pb-12 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.18em] text-[var(--text-muted)]">
            <MapIcon size={13} style={{ color: 'var(--accent)' }} />
            <span>Vault Completionist Map</span>
          </div>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
            Era &amp; Producer Archive Progress
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Live comparison between your local Linux library and the full juicewrld.io discography.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadCatalog()}
          disabled={loading}
          className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.05] px-4 py-2 text-xs font-medium text-white/85 transition hover:bg-white/[0.1] disabled:opacity-50"
        >
          <RefreshCw size={13.5} className={loading ? 'animate-spin' : ''} />
          <span>{loading ? 'Syncing Catalog...' : 'Refresh Catalog'}</span>
        </button>
      </div>

      {/* Top KPI Strip (Single Elevation, Zero Pills, Tabular Nums) */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            Obtainable Coverage
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
            {completion.obtainablePercent}%
          </div>
          <div className="mt-1 text-xs text-white/50 tabular-nums">
            {completion.releasedOwned + completion.leakedOwned} / {completion.obtainableCatalogCount} leaked &amp; released
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            Released Discography
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-emerald-400 tabular-nums">
            {completion.releasedOwned}
            <span className="text-base font-normal text-white/35"> / {completion.releasedTotal}</span>
          </div>
          <div className="mt-1 text-xs text-white/50 tabular-nums">
            Official singles, albums &amp; SoundCloud
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            Leaked Vault
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-violet-400 tabular-nums">
            {completion.leakedOwned}
            <span className="text-base font-normal text-white/35"> / {completion.leakedTotal}</span>
          </div>
          <div className="mt-1 text-xs text-white/50 tabular-nums">
            {completion.unsurfacedTotal} unsurfaced grails tracked
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            Collector Milestones
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
            {unlockedCount}
            <span className="text-base font-normal text-white/35"> / {badges.length}</span>
          </div>
          <div className="mt-1 text-xs text-white/50">
            Computed from live vault &amp; stats
          </div>
        </div>
      </div>

      {/* 12-Era Completion Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">12 Juice WRLD Eras</h2>
            <p className="text-xs text-white/50">
              Click any era to inspect missing released, leaked, or unsurfaced catalog entries.
            </p>
          </div>
          {selectedEra && (
            <button
              type="button"
              onClick={() => setSelectedEraCode(null)}
              className="text-xs text-white/55 hover:text-white"
            >
              Close Era Inspector
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {completion.eras.map((era) => {
            const isSelected = selectedEraCode === era.eraCode;
            return (
              <button
                key={era.eraCode}
                type="button"
                onClick={() => {
                  setSelectedEraCode(isSelected ? null : era.eraCode);
                  setMissingStatus('all');
                  setMissingSearch('');
                }}
                className={`group rounded-2xl border p-4 text-left transition-colors ${
                  isSelected
                    ? 'border-white/35 bg-white/[0.07]'
                    : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.045]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="font-mono text-xs font-bold"
                        style={{ color: era.accent }}
                      >
                        {era.shortName}
                      </span>
                      <span className="text-[11px] text-white/40">{era.dateSpan}</span>
                    </div>
                    <div className="mt-0.5 truncate text-sm font-semibold text-white">
                      {era.name}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-lg font-bold text-white tabular-nums">
                      {era.obtainablePercent}%
                    </div>
                    <div className="text-[10.5px] font-mono text-white/45 tabular-nums">
                      {era.ownedCount}/{era.totalCount || era.localCount}
                    </div>
                  </div>
                </div>

                {/* Era Completion Bar */}
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.max(era.obtainablePercent > 0 ? 3 : 0, era.obtainablePercent)}%`,
                      backgroundColor: era.accent,
                    }}
                  />
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[11px] text-white/50 tabular-nums">
                  <span>
                    Rel {era.releasedOwned}/{era.releasedTotal} · Leak {era.leakedOwned}/{era.leakedTotal} · Grails{' '}
                    {era.unsurfacedCount}
                  </span>
                  <ChevronRight
                    size={13}
                    className={`transition-transform ${isSelected ? 'rotate-90 text-white' : 'text-white/35 group-hover:translate-x-0.5'}`}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Expandable Missing Tracks Inspector for Selected Era */}
      {selectedEra && (
        <section className="rounded-2xl border border-white/[0.1] bg-white/[0.03] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">
                Missing from {selectedEra.name}{' '}
                <span className="font-mono text-xs font-normal text-white/45 tabular-nums">
                  ({selectedEra.missingSongs.length} not matched locally)
                </span>
              </h3>
              <p className="text-xs text-white/50">
                Click any song to view its full juicewrld.io lore, dates, producers, and playable snippets.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['all', 'released', 'leaked', 'unsurfaced'] as MissingStatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setMissingStatus(st)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium capitalize transition ${
                    missingStatus === st
                      ? 'border-white/30 bg-white text-black'
                      : 'border-white/[0.08] bg-white/[0.03] text-white/65 hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="relative max-w-sm">
            <Search size={13.5} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
            <input
              type="text"
              value={missingSearch}
              onChange={(e) => setMissingSearch(e.target.value)}
              placeholder={`Search missing ${selectedEra.shortName} songs...`}
              className="w-full rounded-xl border border-white/[0.1] bg-black/30 py-2 pl-9 pr-3 text-xs text-white placeholder:text-white/35 focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          {filteredMissing.length === 0 ? (
            <p className="py-6 text-center text-xs text-white/45">
              {selectedEra.missingSongs.length === 0
                ? '100% of catalog songs in this era are matched in your local vault.'
                : 'No missing songs match your current filter.'}
            </p>
          ) : (
            <div className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {filteredMissing.slice(0, 120).map((song) => (
                <button
                  key={song.id}
                  type="button"
                  onClick={() => openCatalogSongInfo(song.id)}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 text-left transition hover:border-white/20 hover:bg-white/[0.06]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-white">{song.title}</div>
                    <div className="mt-0.5 truncate text-[11px] text-white/45">
                      <span className={`capitalize ${statusTextColor(song.status)}`}>{song.status}</span>
                      {song.dates?.recorded?.text ? ` · ${song.dates.recorded.text}` : ''}
                    </div>
                  </div>
                  <ExternalLink size={12.5} className="shrink-0 text-white/35" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Top Producers Vault Coverage */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Users size={16} style={{ color: 'var(--accent)' }} />
          <h2 className="text-lg font-bold text-white">Top Producers in Your Vault</h2>
        </div>
        {completion.producers.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6 text-xs text-white/50">
            Run Auto-Tag in Settings to populate producer credits across your local vault.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {completion.producers.slice(0, 16).map((prod) => (
              <button
                key={prod.name}
                type="button"
                onClick={() =>
                  openTrackerWithFilter({ kind: 'producer', label: prod.name, value: prod.name })
                }
                className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 py-3 text-left transition hover:border-white/20 hover:bg-white/[0.05]"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">{prod.name}</div>
                  <div className="mt-0.5 truncate text-[11px] text-white/45 tabular-nums">
                    {prod.eras.slice(0, 3).join(' · ') || 'Vault'}
                    {prod.totalPlays > 0 ? ` · ${prod.totalPlays} plays` : ''}
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono text-sm font-bold text-[var(--accent)] tabular-nums">
                  {prod.trackCount}
                  <div className="text-[10px] font-normal text-white/40">tracks</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Data-Driven Collector Badges */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Award size={16} style={{ color: 'var(--accent)' }} />
          <h2 className="text-lg font-bold text-white">Collector Milestones</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {badges.map((badge) => {
            const pct = Math.min(100, Math.round((badge.current / Math.max(1, badge.target)) * 100));
            return (
              <div
                key={badge.id}
                className={`rounded-2xl border p-4 ${
                  badge.unlocked
                    ? 'border-[var(--accent)]/40 bg-[var(--accent)]/[0.07]'
                    : 'border-white/[0.08] bg-white/[0.02]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">{badge.title}</div>
                    <p className="mt-0.5 text-xs text-white/50">{badge.subtitle}</p>
                  </div>
                  {badge.unlocked && (
                    <CheckCircle2 size={16} className="shrink-0" style={{ color: 'var(--accent)' }} />
                  )}
                </div>

                <div className="mt-3.5 flex items-center justify-between font-mono text-[11px] text-white/55 tabular-nums">
                  <span>
                    {Math.min(badge.current, badge.target)} / {badge.target} {badge.unit}
                  </span>
                  <span>{pct}%</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: badge.unlocked ? 'var(--accent)' : 'rgba(255,255,255,0.35)',
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
