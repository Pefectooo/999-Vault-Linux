import { ERA_STATIONS, normalizeEraCode, resolveCanonicalEra } from '../constants/eras';
import { buildCatalogMatchIndex, matchTrackInCatalogIndex } from '../api/juicewrldApi';
import type {
  AudioTrack,
  GameModeId,
  ListeningStats,
  ModeGameStats,
  TrackerCatalogSong,
  TrackStatus,
} from '../types';

const MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Normalizes an exact calendar recording date into canonical YYYY-MM-DD.
 * Returns null for vague dates like "2018", "Late 2017", or "February 2019"
 * so Same-Night Studio matching only links genuine same-day studio sessions.
 */
export function normalizeExactDate(iso?: string | null, text?: string | null): string | null {
  if (iso) {
    const isoMatch = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  if (!text) return null;
  const cleaned = text.trim();

  const directIso = cleaned.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (directIso) return `${directIso[1]}-${directIso[2]}-${directIso[3]}`;

  // "December 19, 2018" or "Dec 19th 2018"
  const mdy = cleaned.match(/^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i);
  if (mdy) {
    const m = MONTHS[mdy[1]!.toLowerCase()];
    const d = Number(mdy[2]);
    const y = Number(mdy[3]);
    if (m && d >= 1 && d <= 31 && y >= 2010 && y <= 2035) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // "19 December 2018"
  const dmy = cleaned.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?,?\s+(\d{4})$/i);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = MONTHS[dmy[2]!.toLowerCase()];
    const y = Number(dmy[3]);
    if (m && d >= 1 && d <= 31 && y >= 2010 && y <= 2035) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  return null;
}

export interface SessionTarget {
  localTrackId?: string | null;
  juicewrldId?: string | null;
  recordedIso?: string | null;
  recordedText?: string | null;
  location?: string | null;
}

export interface SessionMatchItem {
  id: string;
  title: string;
  eraCode: string | null;
  status: TrackStatus | null;
  recordedText: string | null;
  location: string | null;
  localTrack?: AudioTrack;
  catalogSong?: TrackerCatalogSong;
  reason: 'same-night' | 'same-studio';
}

export interface SameSessionResult {
  dateKey: string | null;
  studioKey: string | null;
  sameNight: SessionMatchItem[];
  sameStudio: SessionMatchItem[];
}

export function findSameSessionSongs(
  target: SessionTarget,
  localTracks: AudioTrack[],
  catalogSongs: TrackerCatalogSong[]
): SameSessionResult {
  const dateKey = normalizeExactDate(target.recordedIso, target.recordedText);
  const studioRaw = target.location?.trim() || null;
  const studioKey = studioRaw && studioRaw.length >= 3 ? studioRaw.toLowerCase() : null;

  const sameNight: SessionMatchItem[] = [];
  const sameStudio: SessionMatchItem[] = [];
  const seenLocalIds = new Set<string>();
  const seenCatalogIds = new Set<string>();

  if (target.localTrackId) seenLocalIds.add(target.localTrackId);
  if (target.juicewrldId) seenCatalogIds.add(target.juicewrldId);

  const localByJwId = new Map<string, AudioTrack>();
  for (const t of localTracks) {
    if (t.juicewrldId) localByJwId.set(t.juicewrldId, t);
  }

  // 1. Match local tracks recorded on the exact same studio night
  if (dateKey) {
    for (const t of localTracks) {
      if (seenLocalIds.has(t.id)) continue;
      const tDate = normalizeExactDate(null, t.recordedDate);
      if (tDate === dateKey) {
        seenLocalIds.add(t.id);
        if (t.juicewrldId) seenCatalogIds.add(t.juicewrldId);
        sameNight.push({
          id: `local:${t.id}`,
          title: t.title,
          eraCode: t.eraCode,
          status: t.status,
          recordedText: t.recordedDate,
          location: t.location,
          localTrack: t,
          reason: 'same-night',
        });
      }
    }

    // 2. Match catalog songs recorded on the exact same studio night
    for (const s of catalogSongs) {
      if (seenCatalogIds.has(s.id)) continue;
      const sDate = normalizeExactDate(s.dates?.recorded?.date, s.dates?.recorded?.text);
      if (sDate === dateKey) {
        const owned = localByJwId.get(s.id);
        if (owned && seenLocalIds.has(owned.id)) continue;
        seenCatalogIds.add(s.id);
        if (owned) seenLocalIds.add(owned.id);
        sameNight.push({
          id: `cat:${s.id}`,
          title: s.title,
          eraCode: s.era,
          status: s.status,
          recordedText: s.dates?.recorded?.text ?? s.dates?.recorded?.date ?? null,
          location: null,
          localTrack: owned,
          catalogSong: s,
          reason: 'same-night',
        });
      }
    }
  }

  // 3. Match local tracks recorded at the same studio/location
  if (studioKey) {
    for (const t of localTracks) {
      if (seenLocalIds.has(t.id)) continue;
      const loc = t.location?.trim().toLowerCase();
      if (loc && (loc === studioKey || loc.includes(studioKey) || studioKey.includes(loc))) {
        seenLocalIds.add(t.id);
        sameStudio.push({
          id: `studio:${t.id}`,
          title: t.title,
          eraCode: t.eraCode,
          status: t.status,
          recordedText: t.recordedDate,
          location: t.location,
          localTrack: t,
          reason: 'same-studio',
        });
      }
    }
  }

  // Owned local tracks first, then alphabetical
  sameNight.sort((a, b) => {
    const aOwned = a.localTrack ? 0 : 1;
    const bOwned = b.localTrack ? 0 : 1;
    if (aOwned !== bOwned) return aOwned - bOwned;
    return a.title.localeCompare(b.title);
  });

  sameStudio.sort((a, b) => a.title.localeCompare(b.title));

  return {
    dateKey,
    studioKey: studioRaw,
    sameNight: sameNight.slice(0, 40),
    sameStudio: sameStudio.slice(0, 24),
  };
}

export interface EraCompletionItem {
  eraCode: string;
  name: string;
  shortName: string;
  dateSpan: string;
  accent: string;
  ownedCount: number;
  localCount: number;
  totalCount: number;
  releasedOwned: number;
  releasedTotal: number;
  leakedOwned: number;
  leakedTotal: number;
  unsurfacedCount: number;
  percent: number;
  obtainablePercent: number;
  missingSongs: TrackerCatalogSong[];
}

export interface ProducerVaultSummary {
  name: string;
  trackCount: number;
  totalPlays: number;
  eras: string[];
  topTrack: AudioTrack | null;
}

export interface VaultCompletionSummary {
  totalLocalTracks: number;
  matchedCatalogCount: number;
  totalCatalogCount: number;
  obtainableCatalogCount: number;
  overallPercent: number;
  obtainablePercent: number;
  releasedOwned: number;
  releasedTotal: number;
  leakedOwned: number;
  leakedTotal: number;
  unsurfacedTotal: number;
  eras: EraCompletionItem[];
  producers: ProducerVaultSummary[];
}

export function computeVaultCompletion(
  localTracks: AudioTrack[],
  catalogSongs: TrackerCatalogSong[]
): VaultCompletionSummary {
  const index = buildCatalogMatchIndex(catalogSongs);
  const ownedCatalogIds = new Set<string>();

  for (const t of localTracks) {
    if (t.juicewrldId && index.byId.has(t.juicewrldId)) {
      ownedCatalogIds.add(t.juicewrldId);
      continue;
    }
    const matched = matchTrackInCatalogIndex(t, index);
    if (matched && matched.confidence >= 0.72) {
      ownedCatalogIds.add(matched.hit.id);
    }
  }

  // Count local tracks per canonical era directly (works even offline when catalogSongs is empty)
  const localCountByEra = new Map<string, number>();
  for (const t of localTracks) {
    const resolved = resolveCanonicalEra({
      eraCode: t.eraCode,
      eraName: t.eraName,
      projectName: t.projectName,
      album: t.album,
      artist: t.artist,
      title: t.title,
      releasedDate: t.releasedDate,
      recordedDate: t.recordedDate,
      year: t.year,
    });
    const code = normalizeEraCode(resolved.eraCode);
    if (code) localCountByEra.set(code, (localCountByEra.get(code) ?? 0) + 1);
  }

  // Group catalog songs by canonical era
  const catalogByEra = new Map<string, TrackerCatalogSong[]>();
  let releasedTotal = 0;
  let releasedOwned = 0;
  let leakedTotal = 0;
  let leakedOwned = 0;
  let unsurfacedTotal = 0;

  for (const s of catalogSongs) {
    const owned = ownedCatalogIds.has(s.id);
    if (s.status === 'released') {
      releasedTotal++;
      if (owned) releasedOwned++;
    } else if (s.status === 'leaked') {
      leakedTotal++;
      if (owned) leakedOwned++;
    } else if (s.status === 'unsurfaced') {
      unsurfacedTotal++;
    }
    const resolved = resolveCanonicalEra({
      eraCode: s.era,
      projectName: s.project,
      title: s.title,
      releasedDate: s.dates?.released?.date ?? s.dates?.released?.text ?? null,
      recordedDate: s.dates?.recorded?.date ?? s.dates?.recorded?.text ?? null,
    });
    const era = normalizeEraCode(resolved.eraCode);
    if (!era) continue;
    const arr = catalogByEra.get(era);
    if (arr) arr.push(s);
    else catalogByEra.set(era, [s]);
  }

  const statusPriority: Record<string, number> = {
    released: 0,
    leaked: 1,
    session: 2,
    misc: 3,
    unsurfaced: 4,
  };

  const eras: EraCompletionItem[] = ERA_STATIONS.map((station) => {
    const code = normalizeEraCode(station.eraCode);
    const list = catalogByEra.get(code) ?? [];
    let ownedCount = 0;
    let relOwned = 0;
    let relTotal = 0;
    let leakOwned = 0;
    let leakTotal = 0;
    let unsurfaced = 0;
    const missingSongs: TrackerCatalogSong[] = [];

    for (const song of list) {
      const owned = ownedCatalogIds.has(song.id);
      if (owned) ownedCount++;
      else missingSongs.push(song);

      if (song.status === 'released') {
        relTotal++;
        if (owned) relOwned++;
      } else if (song.status === 'leaked') {
        leakTotal++;
        if (owned) leakOwned++;
      } else if (song.status === 'unsurfaced') {
        unsurfaced++;
      }
    }

    missingSongs.sort((a, b) => {
      const pa = statusPriority[a.status] ?? 5;
      const pb = statusPriority[b.status] ?? 5;
      if (pa !== pb) return pa - pb;
      return a.title.localeCompare(b.title);
    });

    const totalCount = list.length;
    const obtainable = Math.max(0, totalCount - unsurfaced);
    const obtainableOwned = relOwned + leakOwned;
    const localCount = localCountByEra.get(code) ?? 0;

    return {
      eraCode: code,
      name: station.name,
      shortName: station.shortName,
      dateSpan: station.dateSpan ?? '',
      accent: station.accent,
      ownedCount,
      localCount,
      totalCount,
      releasedOwned: relOwned,
      releasedTotal: relTotal,
      leakedOwned: leakOwned,
      leakedTotal: leakTotal,
      unsurfacedCount: unsurfaced,
      percent: totalCount > 0 ? Math.round((ownedCount / totalCount) * 100) : 0,
      obtainablePercent: obtainable > 0 ? Math.min(100, Math.round((obtainableOwned / obtainable) * 100)) : 0,
      missingSongs,
    };
  });

  // Top Producers coverage from local library
  const producerMap = new Map<
    string,
    { name: string; trackCount: number; totalPlays: number; eras: Set<string>; topTrack: AudioTrack | null }
  >();
  for (const t of localTracks) {
    for (const p of t.producers ?? []) {
      const cleanName = p.name?.trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      let entry = producerMap.get(key);
      if (!entry) {
        entry = { name: cleanName, trackCount: 0, totalPlays: 0, eras: new Set<string>(), topTrack: null };
        producerMap.set(key, entry);
      }
      entry.trackCount++;
      entry.totalPlays += t.playCount ?? 0;
      if (t.eraCode || t.projectName) {
        const resolved = resolveCanonicalEra({
          eraCode: t.eraCode,
          eraName: t.eraName,
          projectName: t.projectName,
          album: t.album,
          artist: t.artist,
          title: t.title,
          releasedDate: t.releasedDate,
          recordedDate: t.recordedDate,
          year: t.year,
        });
        const norm = normalizeEraCode(resolved.eraCode);
        if (norm) entry.eras.add(norm);
      }
      if (!entry.topTrack || (t.playCount ?? 0) > (entry.topTrack.playCount ?? 0)) {
        entry.topTrack = t;
      }
    }
  }

  const producers: ProducerVaultSummary[] = [...producerMap.values()]
    .map((e) => ({
      name: e.name,
      trackCount: e.trackCount,
      totalPlays: e.totalPlays,
      eras: [...e.eras],
      topTrack: e.topTrack,
    }))
    .sort((a, b) => b.trackCount - a.trackCount || b.totalPlays - a.totalPlays)
    .slice(0, 24);

  const totalCatalogCount = catalogSongs.length;
  const matchedCatalogCount = ownedCatalogIds.size;
  const obtainableCatalogCount = Math.max(0, totalCatalogCount - unsurfacedTotal);
  const obtainableOwnedCount = releasedOwned + leakedOwned;

  return {
    totalLocalTracks: localTracks.length,
    matchedCatalogCount,
    totalCatalogCount,
    obtainableCatalogCount,
    overallPercent: totalCatalogCount > 0 ? Math.round((matchedCatalogCount / totalCatalogCount) * 100) : 0,
    obtainablePercent:
      obtainableCatalogCount > 0
        ? Math.min(100, Math.round((obtainableOwnedCount / obtainableCatalogCount) * 100))
        : 0,
    releasedOwned,
    releasedTotal,
    leakedOwned,
    leakedTotal,
    unsurfacedTotal,
    eras,
    producers,
  };
}

export interface CollectorBadge {
  id: string;
  title: string;
  subtitle: string;
  current: number;
  target: number;
  unit: string;
  unlocked: boolean;
}

export function computeCollectorBadges(
  localTracks: AudioTrack[],
  stats: Pick<ListeningStats, 'totalSeconds' | 'totalPlays'>,
  gamesStats: Record<GameModeId, ModeGameStats> | null | undefined,
  completion: VaultCompletionSummary
): CollectorBadge[] {
  const losslessCount = localTracks.filter((t) => t.lossless).length;
  const erasOwned = completion.eras.filter((e) => e.localCount > 0 || e.ownedCount > 0).length;
  const maxEraObtainablePct = completion.eras.reduce((m, e) => Math.max(m, e.obtainablePercent), 0);
  const documentedTracks = localTracks.filter((t) => Boolean(t.recordedDate) && (t.producers.length > 0 || Boolean(t.location))).length;
  const listeningHours = Math.floor((stats.totalSeconds || 0) / 3600);
  const bestVaultleStreak = gamesStats
    ? Object.values(gamesStats).reduce((m, s) => Math.max(m, s.bestStreak || 0), 0)
    : 0;
  const totalVaultleWins = gamesStats
    ? Object.values(gamesStats).reduce((sum, s) => sum + (s.gamesWon || 0), 0)
    : 0;

  return [
    {
      id: 'vault-archivist',
      title: 'Vault Archivist',
      subtitle: 'Build a local library of 100+ tracks',
      current: localTracks.length,
      target: 100,
      unit: 'tracks',
      unlocked: localTracks.length >= 100,
    },
    {
      id: 'deep-vault',
      title: 'Deep Vault Collector',
      subtitle: 'Archive 500+ tracks in your Linux vault',
      current: localTracks.length,
      target: 500,
      unit: 'tracks',
      unlocked: localTracks.length >= 500,
    },
    {
      id: 'all-12-eras',
      title: 'Every Era Represented',
      subtitle: 'Own tracks spanning all 12 Juice WRLD eras',
      current: erasOwned,
      target: 12,
      unit: 'eras',
      unlocked: erasOwned >= 12,
    },
    {
      id: 'era-completionist',
      title: 'Era Completionist',
      subtitle: 'Reach 50%+ leaked/released coverage in any era',
      current: maxEraObtainablePct,
      target: 50,
      unit: '%',
      unlocked: maxEraObtainablePct >= 50,
    },
    {
      id: 'lossless-audiophile',
      title: 'Lossless Audiophile',
      subtitle: 'Collect 25+ FLAC / WAV / ALAC masters',
      current: losslessCount,
      target: 25,
      unit: 'lossless',
      unlocked: losslessCount >= 25,
    },
    {
      id: 'studio-historian',
      title: 'Studio Historian',
      subtitle: 'Enrich 50+ tracks with recording dates & credits',
      current: documentedTracks,
      target: 50,
      unit: 'tagged',
      unlocked: documentedTracks >= 50,
    },
    {
      id: 'vault-veteran',
      title: 'Vault Veteran',
      subtitle: 'Accumulate 10+ hours of verified playback',
      current: listeningHours,
      target: 10,
      unit: 'hrs',
      unlocked: listeningHours >= 10,
    },
    {
      id: 'vaultle-master',
      title: '999 Vaultle Ace',
      subtitle: 'Win 10+ rounds or reach a 3-day daily streak',
      current: Math.max(totalVaultleWins, bestVaultleStreak * 3),
      target: 10,
      unit: 'wins',
      unlocked: totalVaultleWins >= 10 || bestVaultleStreak >= 3,
    },
  ];
}
