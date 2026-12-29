import { vaultApi } from '../utils/vaultBridge';
import { LRUCache } from '../utils/lruCache';
import { registerCache } from '../utils/memoryManager';
import { searchLyricsContent, type RemoteLyricSearchHit } from '../utils/lyricSearch';
import { parseJuiceWrldLyrics, parseLrc, type JuiceWrldLyricsPayload } from '../utils/lrcParser';
import {
  buildSearchQueryFromTrack,
  cleanTrackTitle,
  extractAlternateTitles,
  extractMeaningfulSubtitles,
  normalizeText,
  scoreCatalogCandidate,
  type CatalogMatchScore,
} from '../utils/fuzzyMatch';
import type {
  AlternateCover,
  AudioTrack,
  DailySongEntry,
  JuiceWrldSongDetail,
  OnThisDayItem,
  ParsedLyrics,
  TrackerCatalogSong,
  TrackSnippet,
  TrackStatus,
} from '../types';

const BASE_URL = 'https://juicewrld.io/api/v1';

const apiMemCache = new LRUCache<string, unknown>({
  maxEntries: 200,
  ttlMs: 10 * 60 * 1000,
});

registerCache({
  name: 'juicewrld-api',
  size: () => apiMemCache.size,
  bytes: () => apiMemCache.size * 4096,
  prune: (aggressive) => apiMemCache.pruneExpired() + (aggressive ? apiMemCache.trimToRatio(0.4) : 0),
});

async function fetchJson<T>(pathWithQuery: string, ttlMs = 10 * 60 * 1000, bypassCache = false): Promise<T | null> {
  const url = `${BASE_URL}${pathWithQuery}`;
  if (!bypassCache) {
    const cached = apiMemCache.get(url);
    if (cached !== undefined) return cached as T;
  }

  const res = await vaultApi.api.proxy({
    url,
    ttlMs,
    bypassCache,
    provider: 'juicewrld',
  });

  if (!res.ok) return null;
  try {
    const json = JSON.parse(res.body) as T;
    apiMemCache.set(url, json, ttlMs);
    return json;
  } catch {
    return null;
  }
}

export type SearchSongHit = TrackerCatalogSong;

export async function searchJuiceWrldSongs(query: string, limit = 15): Promise<SearchSongHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const data = await fetchJson<{ data?: { songs?: SearchSongHit[] } }>(
    `/search?q=${encodeURIComponent(q)}&limit=${Math.min(50, limit)}`
  );
  if (data?.data?.songs && data.data.songs.length > 0) {
    return data.data.songs;
  }
  const list = await fetchJson<{ data?: SearchSongHit[] }>(
    `/songs?q=${encodeURIComponent(q)}&limit=${Math.min(50, limit)}`
  );
  return list?.data ?? [];
}

export async function getJuiceWrldSongDetail(songId: string): Promise<JuiceWrldSongDetail | null> {
  if (!songId) return null;
  const res = await fetchJson<{ data?: JuiceWrldSongDetail }>(`/songs/${encodeURIComponent(songId)}`);
  return res?.data ?? null;
}

export async function searchJuiceWrldSongsWithAlts(
  query: string,
  limit = 15
): Promise<SearchSongHit[]> {
  const hits = await searchJuiceWrldSongs(query, limit);
  if (hits.length === 0) return [];
  const topIds = hits.slice(0, 6).map((h) => h.id);
  const details = await Promise.all(
    topIds.map((id) => getJuiceWrldSongDetail(id).catch(() => null))
  );
  const byId = new Map<string, string[]>();
  for (const d of details) {
    if (d) byId.set(d.id, extractAlternateTitles(d));
  }
  return hits.map((h) => ({
    ...h,
    altTitles: byId.get(h.id) ?? extractAlternateTitles(h),
  }));
}

export interface CatalogMatchIndex {
  songs: TrackerCatalogSong[];
  byId: Map<string, TrackerCatalogSong>;
  byNormTitle: Map<string, TrackerCatalogSong[]>;
  byToken: Map<string, TrackerCatalogSong[]>;
}

export function buildCatalogMatchIndex(songs: TrackerCatalogSong[]): CatalogMatchIndex {
  const byId = new Map<string, TrackerCatalogSong>();
  const byNormTitle = new Map<string, TrackerCatalogSong[]>();
  const byToken = new Map<string, TrackerCatalogSong[]>();

  for (const s of songs) {
    byId.set(s.id, s);
    const allTitles = [s.title, ...(s.altTitles ?? [])];
    for (const rawTitle of allTitles) {
      const norm = normalizeText(rawTitle);
      if (!norm) continue;
      const arr = byNormTitle.get(norm);
      if (arr) arr.push(s);
      else byNormTitle.set(norm, [s]);

      for (const tok of norm.split(' ')) {
        if (tok.length < 3) continue;
        const list = byToken.get(tok);
        if (list) list.push(s);
        else byToken.set(tok, [s]);
      }
    }
  }
  return { songs, byId, byNormTitle, byToken };
}

export type MatchableTrack = Pick<AudioTrack, 'title' | 'fileName' | 'duration' | 'juicewrldId'> &
  Partial<Pick<AudioTrack, 'artist' | 'eraCode' | 'altTitles'>>;

function scoreTrackAgainstCatalogHit(
  track: MatchableTrack,
  candidate: {
    title: string;
    altTitles?: string[];
    durationSec?: number | null;
    artist?: string | null;
    eraCode?: string | null;
    versionLabel?: string | null;
  }
): CatalogMatchScore {
  return scoreCatalogCandidate(
    {
      title: track.title,
      fileName: track.fileName,
      altTitles: track.altTitles ?? [],
      durationSec: track.duration || null,
      artist: track.artist ?? null,
      eraCode: track.eraCode ?? null,
    },
    candidate
  );
}

export function matchTrackInCatalogIndex(
  track: MatchableTrack,
  index: CatalogMatchIndex
): { hit: TrackerCatalogSong; confidence: number; matchScore: CatalogMatchScore } | null {
  if (track.juicewrldId) {
    const exact = index.byId.get(track.juicewrldId);
    if (exact) {
      const matchScore = scoreTrackAgainstCatalogHit(track, {
        title: exact.title,
        altTitles: extractAlternateTitles(exact),
        durationSec: exact.duration?.seconds ?? null,
        eraCode: exact.era ?? null,
        versionLabel: exact.versionLabel ?? null,
      });
      // Keep explicit ID link authoritative when durations do not conflict; surface mismatch if they do.
      const effectiveConfidence =
        matchScore.durationGuardStatus === 'mismatch' ? matchScore.confidence : Math.max(matchScore.confidence, 0.96);
      return {
        hit: exact,
        confidence: effectiveConfidence,
        matchScore: {
          ...matchScore,
          confidence: effectiveConfidence,
          autoApplySafe: matchScore.durationGuardStatus !== 'mismatch',
        },
      };
    }
  }

  const q1 = buildSearchQueryFromTrack(track.title, track.fileName);
  const q2 = cleanTrackTitle(track.fileName);
  const queries: string[] = [];
  const pushQuery = (raw: string) => {
    const cleaned = cleanTrackTitle(raw);
    if (cleaned.length < 2) return;
    const norm = normalizeText(cleaned);
    if (!norm) return;
    if (!queries.some((existing) => normalizeText(existing) === norm)) {
      queries.push(cleaned);
    }
  };
  pushQuery(q1);
  pushQuery(q2);
  for (const sub of extractMeaningfulSubtitles(track.title)) pushQuery(sub);
  for (const sub of extractMeaningfulSubtitles(track.fileName)) pushQuery(sub);
  for (const alt of track.altTitles ?? []) pushQuery(alt);
  if (queries.length === 0) return null;

  const candidates = new Map<string, TrackerCatalogSong>();

  for (const q of queries) {
    const norm = normalizeText(q);
    const exactHits = index.byNormTitle.get(norm);
    if (exactHits) {
      for (const h of exactHits) candidates.set(h.id, h);
    }
    const tokens = norm.split(' ').filter((t) => t.length >= 3);
    if (tokens.length > 0) {
      // Score candidates by token overlap to keep search sub-millisecond
      const counts = new Map<string, { song: TrackerCatalogSong; hits: number }>();
      for (const tok of tokens) {
        const list = index.byToken.get(tok);
        if (!list) continue;
        for (const s of list) {
          const prev = counts.get(s.id);
          if (prev) prev.hits++;
          else counts.set(s.id, { song: s, hits: 1 });
        }
      }
      const topByTok = Array.from(counts.values())
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 18);
      for (const item of topByTok) candidates.set(item.song.id, item.song);
    }
  }

  if (candidates.size === 0) return null;

  let best: { hit: TrackerCatalogSong; confidence: number; matchScore: CatalogMatchScore } | null = null;
  for (const hit of candidates.values()) {
    const alts = extractAlternateTitles(hit);
    const matchScore = scoreTrackAgainstCatalogHit(track, {
      title: hit.title,
      altTitles: alts,
      durationSec: hit.duration?.seconds ?? null,
      eraCode: hit.era ?? null,
      versionLabel: hit.versionLabel ?? null,
    });
    if (
      !best ||
      matchScore.confidence > best.confidence ||
      (matchScore.confidence === best.confidence &&
        matchScore.autoApplySafe &&
        !best.matchScore.autoApplySafe)
    ) {
      best = { hit, confidence: matchScore.confidence, matchScore };
    }
  }

  return best && best.confidence >= 0.55 ? best : null;
}

export async function matchLocalTrackToJuiceWrld(
  track: MatchableTrack,
  opts?: { forceSearch?: boolean; catalogIndex?: CatalogMatchIndex | null }
): Promise<{
  hit: SearchSongHit;
  detail: JuiceWrldSongDetail;
  confidence: number;
  matchScore: CatalogMatchScore;
} | null> {
  if (!opts?.forceSearch && track.juicewrldId) {
    const detail = await getJuiceWrldSongDetail(track.juicewrldId);
    if (detail) {
      const alts = extractAlternateTitles(detail);
      const matchScore = scoreTrackAgainstCatalogHit(track, {
        title: detail.title,
        altTitles: alts,
        durationSec: detail.duration?.seconds ?? null,
        artist: detail.artists ?? null,
        eraCode: detail.era ?? null,
        versionLabel: detail.versionLabel ?? null,
      });
      const effectiveConfidence =
        matchScore.durationGuardStatus === 'mismatch'
          ? matchScore.confidence
          : Math.max(matchScore.confidence, 0.96);
      return {
        hit: {
          id: detail.id,
          title: detail.title,
          url: detail.url,
          status: detail.status,
          era: detail.era,
          project: detail.project,
          family: detail.family,
          versionLabel: detail.versionLabel,
          dates: detail.dates,
          duration: detail.duration,
          cover: detail.cover,
          hasAudio: detail.hasAudio,
          hasLyrics: detail.hasLyrics,
          altTitles: alts,
        },
        detail: { ...detail, altTitles: alts },
        confidence: effectiveConfidence,
        matchScore: {
          ...matchScore,
          confidence: effectiveConfidence,
          autoApplySafe: matchScore.durationGuardStatus !== 'mismatch',
        },
      };
    }
  }

  // Fast path: match locally against preloaded 3,400+ catalog in <1ms (saves 4-6 API calls per track!)
  if (!opts?.forceSearch && opts?.catalogIndex) {
    const localHit = matchTrackInCatalogIndex(track, opts.catalogIndex);
    if (localHit && localHit.confidence >= 0.72 && localHit.matchScore.autoApplySafe) {
      const detail = await getJuiceWrldSongDetail(localHit.hit.id);
      if (detail) {
        const alts = extractAlternateTitles(detail);
        const detailScore = scoreTrackAgainstCatalogHit(track, {
          title: detail.title,
          altTitles: alts,
          durationSec: detail.duration?.seconds ?? localHit.hit.duration?.seconds ?? null,
          artist: detail.artists ?? null,
          eraCode: detail.era ?? null,
          versionLabel: detail.versionLabel ?? null,
        });
        return {
          hit: { ...localHit.hit, altTitles: alts },
          detail: { ...detail, altTitles: alts },
          confidence: detailScore.confidence,
          matchScore: detailScore,
        };
      }
    }
  }

  const q1 = buildSearchQueryFromTrack(track.title, track.fileName);
  const q2 = cleanTrackTitle(track.fileName);
  const queries: string[] = [];
  const pushQuery = (raw: string) => {
    const cleaned = cleanTrackTitle(raw);
    if (cleaned.length < 2) return;
    const norm = normalizeText(cleaned);
    if (!norm) return;
    if (!queries.some((existing) => normalizeText(existing) === norm)) {
      queries.push(cleaned);
    }
  };
  pushQuery(q1);
  pushQuery(q2);
  for (const sub of extractMeaningfulSubtitles(track.title)) pushQuery(sub);
  for (const sub of extractMeaningfulSubtitles(track.fileName)) pushQuery(sub);
  for (const alt of track.altTitles ?? []) pushQuery(alt);
  if (queries.length === 0) return null;

  const seenHits = new Map<string, SearchSongHit>();
  const apiOrder: SearchSongHit[] = [];

  for (const q of queries.slice(0, 3)) {
    const batch = await searchJuiceWrldSongs(q, 15);
    for (const h of batch) {
      if (!seenHits.has(h.id)) {
        seenHits.set(h.id, h);
        apiOrder.push(h);
      }
    }
    // Stop early only when a strong auto-safe candidate is already present
    const hasStrongCandidate = batch.some((h) => {
      const s = scoreTrackAgainstCatalogHit(track, {
        title: h.title,
        altTitles: extractAlternateTitles(h),
        durationSec: h.duration?.seconds ?? null,
        eraCode: h.era ?? null,
        versionLabel: h.versionLabel ?? null,
      });
      return s.autoApplySafe && s.confidence >= 0.88;
    });
    if (hasStrongCandidate) break;
  }

  // Prefix fallback (e.g. "NLMB What I Claim" -> "What I Claim")
  if (apiOrder.length === 0 && q1.split(' ').length >= 3) {
    const dropped = q1.split(' ').slice(1).join(' ');
    if (dropped.length >= 2) {
      const batch = await searchJuiceWrldSongs(dropped, 15);
      for (const h of batch) {
        if (!seenHits.has(h.id)) {
          seenHits.set(h.id, h);
          apiOrder.push(h);
        }
      }
    }
  }

  if (apiOrder.length === 0) return null;

  const titleScored = apiOrder
    .map((hit) => {
      const matchScore = scoreTrackAgainstCatalogHit(track, {
        title: hit.title,
        altTitles: extractAlternateTitles(hit),
        durationSec: hit.duration?.seconds ?? null,
        eraCode: hit.era ?? null,
        versionLabel: hit.versionLabel ?? null,
      });
      return { hit, roughScore: matchScore.confidence, matchScore };
    })
    .sort((a, b) => b.roughScore - a.roughScore);

  // If the top match already has high title+duration confidence, only fetch 1 detail instead of 3
  const topRough = titleScored[0];
  const candidateIds: string[] = [];
  if (topRough && topRough.roughScore >= 0.9 && topRough.matchScore.autoApplySafe) {
    candidateIds.push(topRough.hit.id);
  } else {
    const pushId = (id: string) => {
      if (!candidateIds.includes(id) && candidateIds.length < 4) candidateIds.push(id);
    };
    for (const s of titleScored.slice(0, 3)) pushId(s.hit.id);
    for (const h of apiOrder.slice(0, 2)) pushId(h.id);
  }

  const details = await Promise.all(
    candidateIds.map((id) => getJuiceWrldSongDetail(id).catch(() => null))
  );

  let bestResult: {
    hit: SearchSongHit;
    detail: JuiceWrldSongDetail;
    confidence: number;
    matchScore: CatalogMatchScore;
  } | null = null;

  for (const detail of details) {
    if (!detail) continue;
    const alts = extractAlternateTitles(detail);
    const matchScore = scoreTrackAgainstCatalogHit(track, {
      title: detail.title,
      altTitles: alts,
      durationSec: detail.duration?.seconds ?? null,
      artist: detail.artists ?? null,
      eraCode: detail.era ?? null,
      versionLabel: detail.versionLabel ?? null,
    });
    const hit = seenHits.get(detail.id) ?? {
      id: detail.id,
      title: detail.title,
      url: detail.url,
      status: detail.status,
      era: detail.era,
      project: detail.project,
      family: detail.family,
      versionLabel: detail.versionLabel,
      dates: detail.dates,
      duration: detail.duration,
      cover: detail.cover,
      hasAudio: detail.hasAudio,
      hasLyrics: detail.hasLyrics,
      altTitles: alts,
    };
    if (
      !bestResult ||
      matchScore.confidence > bestResult.confidence ||
      (matchScore.confidence === bestResult.confidence &&
        matchScore.autoApplySafe &&
        !bestResult.matchScore.autoApplySafe)
    ) {
      bestResult = {
        hit: { ...hit, altTitles: alts },
        detail: { ...detail, altTitles: alts },
        confidence: matchScore.confidence,
        matchScore,
      };
    }
  }

  if (!bestResult || bestResult.confidence < 0.45) return null;
  return bestResult;
}

export async function fetchJuiceWrldLyrics(songId: string): Promise<ParsedLyrics | null> {
  if (!songId) return null;

  // Prefer the pure raw .lrc endpoint directly so verse boundaries and timestamps stay 100% verbatim
  const lrcRes = await vaultApi.api.proxy({
    url: `${BASE_URL}/songs/${encodeURIComponent(songId)}/lyrics?format=lrc`,
    ttlMs: 30 * 60 * 1000,
    provider: 'juicewrld',
  });
  const trimmedLrc = lrcRes.ok ? lrcRes.body.trim() : '';
  if (trimmedLrc.length > 0 && !trimmedLrc.startsWith('{') && !trimmedLrc.startsWith('<')) {
    const parsedLrc = parseLrc(lrcRes.body, 'juicewrld');
    if (parsedLrc.lines.length > 0) {
      return parsedLrc;
    }
  }

  // Fallback to JSON endpoint using immutable line.text only
  const jsonRes = await fetchJson<{ data?: JuiceWrldLyricsPayload }>(
    `/songs/${encodeURIComponent(songId)}/lyrics`,
    30 * 60 * 1000
  );
  if (jsonRes?.data && (jsonRes.data.lines?.length || jsonRes.data.plain)) {
    return parseJuiceWrldLyrics(jsonRes.data);
  }
  return null;
}

/**
 * Strictly song-specific cover fetcher: verifies every returned cover's songId matches songId
 * so covers from unrelated tracks can never bleed into the Cover Picker.
 */
export async function fetchJuiceWrldCovers(songId: string): Promise<AlternateCover[]> {
  if (!songId) return [];
  interface RawCover {
    id: number;
    songId: string;
    artist?: string;
    credit?: string;
    official?: boolean;
    image: string;
    width?: number;
    height?: number;
    tags?: string[];
  }
  const res = await fetchJson<{ data?: RawCover[] }>(
    `/covers?song=${encodeURIComponent(songId)}&limit=50`,
    30 * 60 * 1000
  );
  if (!res?.data) return [];
  const seen = new Set<string>();
  const covers: AlternateCover[] = [];
  for (const c of res.data) {
    // STRICT song-ID validation
    if (c.songId && c.songId !== songId) continue;
    if (!c.image || seen.has(c.image)) continue;
    seen.add(c.image);
    covers.push({
      id: `jw-cover-${songId}-${c.id}`,
      songId: c.songId || songId,
      url: c.image,
      artist: c.artist,
      credit: c.credit,
      official: Boolean(c.official),
      tags: c.tags ?? [],
      width: c.width,
      height: c.height,
      source: 'juicewrld',
    });
  }
  return covers;
}

export async function fetchJuiceWrldEraCover(eraCode: string): Promise<AlternateCover | null> {
  if (!eraCode) return null;
  const res = await fetchJson<{ data?: { code: string; name: string; cover: string | null } }>(
    `/eras/${encodeURIComponent(eraCode.toLowerCase())}`,
    60 * 60 * 1000
  );
  if (!res?.data?.cover) return null;
  return {
    id: `era-fallback-${res.data.code}`,
    url: res.data.cover,
    credit: `Era Cover · ${res.data.name}`,
    official: false,
    tags: ['Era Fallback'],
    source: 'era-fallback',
  };
}

export async function fetchJuiceWrldSnippets(songId: string): Promise<TrackSnippet[]> {
  if (!songId) return [];
  interface RawSnippet {
    id: string;
    title: string;
    url: string;
    tags?: string[];
    tagLabels?: string[];
    category?: string;
    kind?: 'audio' | 'video';
    uploaded?: boolean;
    date?: { text?: string } | null;
    poster?: string | null;
    songs?: string[];
  }
  const res = await fetchJson<{ data?: RawSnippet[] }>(
    `/snippets?song=${encodeURIComponent(songId)}&limit=50`,
    20 * 60 * 1000
  );
  if (!res?.data) return [];
  return res.data.map((s) => ({
    id: s.id,
    title: s.title,
    url: s.url,
    tags: s.tags ?? [],
    tagLabels: s.tagLabels ?? [],
    category: s.category ?? 'Snippet',
    kind: s.kind === 'audio' ? 'audio' : 'video',
    uploaded: Boolean(s.uploaded),
    dateText: s.date?.text ?? null,
    poster: s.poster ?? null,
    songs: s.songs ?? [],
  }));
}

export async function fetchAllSnippets(params: {
  kind?: 'audio' | 'video';
  q?: string;
  limit?: number;
  offset?: number;
  bypassCache?: boolean;
}): Promise<{ snippets: TrackSnippet[]; total: number; hasMore: boolean }> {
  const qs = new URLSearchParams();
  if (params.kind) qs.set('kind', params.kind);
  if (params.q && params.q.trim().length >= 2) qs.set('q', params.q.trim());
  qs.set('limit', String(Math.min(100, params.limit ?? 36)));
  qs.set('offset', String(Math.max(0, params.offset ?? 0)));

  interface RawSnippet {
    id: string;
    title: string;
    url: string;
    tags?: string[];
    tagLabels?: string[];
    category?: string;
    kind?: 'audio' | 'video';
    uploaded?: boolean;
    date?: { text?: string } | null;
    poster?: string | null;
    songs?: string[];
  }

  const res = await fetchJson<{
    data?: RawSnippet[];
    meta?: { total: number; next: string | null };
  }>(`/snippets?${qs.toString()}`, 10 * 60 * 1000, params.bypassCache);

  const list = res?.data ?? [];
  return {
    snippets: list.map((s) => ({
      id: s.id,
      title: s.title,
      url: s.url,
      tags: s.tags ?? [],
      tagLabels: s.tagLabels ?? [],
      category: s.category ?? 'Snippet',
      kind: s.kind === 'audio' ? 'audio' : 'video',
      uploaded: Boolean(s.uploaded),
      dateText: s.date?.text ?? null,
      poster: s.poster ?? null,
      songs: s.songs ?? [],
    })),
    total: res?.meta?.total ?? list.length,
    hasMore: Boolean(res?.meta?.next),
  };
}

export async function fetchTrackerSongsPage(params: {
  q?: string;
  status?: TrackStatus | 'ALL';
  era?: string;
  limit?: number;
  offset?: number;
}): Promise<{ songs: TrackerCatalogSong[]; total: number; hasMore: boolean }> {
  const qs = new URLSearchParams();
  if (params.q && params.q.trim().length >= 2) qs.set('q', params.q.trim());
  if (params.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params.era && params.era !== 'ALL') qs.set('era', params.era);
  qs.set('limit', String(Math.min(200, params.limit ?? 100)));
  qs.set('offset', String(Math.max(0, params.offset ?? 0)));

  const res = await fetchJson<{
    data?: TrackerCatalogSong[];
    meta?: { total: number; next: string | null };
  }>(`/songs?${qs.toString()}`, 10 * 60 * 1000);

  return {
    songs: res?.data ?? [],
    total: res?.meta?.total ?? (res?.data?.length ?? 0),
    hasMore: Boolean(res?.meta?.next),
  };
}

export async function fetchDailySong(): Promise<DailySongEntry | null> {
  const res = await fetchJson<{ data?: DailySongEntry[] }>('/daily?limit=3', 15 * 60 * 1000);
  return res?.data?.[0] ?? null;
}

export function filterStrictOnThisDaySongs(
  songs: TrackerCatalogSong[],
  date = new Date()
): OnThisDayItem[] {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const targetMmDd = `${mm}-${dd}`;
  const currentYear = date.getFullYear();

  const matches: OnThisDayItem[] = [];
  const seenKeys = new Map<string, number>();

  for (const song of songs) {
    // STRICT: Only Recorded or Released dates. Never Leaked/Surfaced-only. Zero ±day fuzziness.
    const candidates: Array<{ kind: 'Recorded' | 'Released'; raw: { date: string | null; text: string } | null }> = [
      { kind: 'Released', raw: song.dates?.released ?? null },
      { kind: 'Recorded', raw: song.dates?.recorded ?? null },
    ];
    for (const ev of candidates) {
      const iso = ev.raw?.date;
      if (!iso || iso.length < 10) continue;
      const year = parseInt(iso.slice(0, 4), 10);
      if (Number.isNaN(year) || year >= currentYear) continue;
      if (iso.slice(5, 10) !== targetMmDd) continue;

      const dedupeKey = `${(song.family || normalizeText(song.title) || song.id).toLowerCase()}:${year}`;
      const isSession = song.status === 'session' || /\bsessions?\b/i.test(song.id);
      const existingIdx = seenKeys.get(dedupeKey);

      const entry: OnThisDayItem = {
        song,
        eventKind: ev.kind,
        year,
        dateText: ev.raw!.text,
        exactMatch: true,
      };

      if (existingIdx === undefined) {
        seenKeys.set(dedupeKey, matches.length);
        matches.push(entry);
      } else if (!isSession && /\bsessions?\b/i.test(matches[existingIdx]!.song.id)) {
        // Prefer main song entry over linked session duplicate
        matches[existingIdx] = entry;
      }
      break;
    }
  }

  return matches.sort((a, b) => a.year - b.year || a.song.title.localeCompare(b.song.title)).slice(0, 12);
}

export async function fetchAllCatalogSongsCached(): Promise<TrackerCatalogSong[]> {
  const cacheKey = 'catalog-all-songs';
  const ttl24h = 24 * 60 * 60 * 1000;
  const cached = apiMemCache.get(cacheKey);
  if (cached) return cached as TrackerCatalogSong[];

  const pool: TrackerCatalogSong[] = [];
  const first = await fetchJson<{ data?: TrackerCatalogSong[]; meta?: { total: number; next: string | null } }>(
    '/songs?limit=200&offset=0',
    ttl24h
  );
  if (!first?.data) return [];
  pool.push(...first.data);

  const total = first.meta?.total ?? first.data.length;
  const remainingOffsets: number[] = [];
  for (let off = 200; off < total && off < 4000; off += 200) {
    remainingOffsets.push(off);
  }

  // Polite batches of 4 concurrent cached pages
  for (let i = 0; i < remainingOffsets.length; i += 4) {
    const batch = remainingOffsets.slice(i, i + 4);
    const pages = await Promise.all(
      batch.map((off) =>
        fetchJson<{ data?: TrackerCatalogSong[] }>(`/songs?limit=200&offset=${off}`, ttl24h)
      )
    );
    for (const p of pages) {
      if (p?.data) pool.push(...p.data);
    }
  }

  apiMemCache.set(cacheKey, pool, ttl24h);
  return pool;
}

export async function fetchOnThisDaySongs(date = new Date()): Promise<OnThisDayItem[]> {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const targetMmDd = `${mm}-${dd}`;
  const cacheKey = `otd-strict:${targetMmDd}`;
  const ttl24h = 24 * 60 * 60 * 1000;
  const cached = apiMemCache.get(cacheKey);
  if (cached) return cached as OnThisDayItem[];

  const pool = await fetchAllCatalogSongsCached();
  if (pool.length === 0) return [];

  const final = filterStrictOnThisDaySongs(pool, date);
  apiMemCache.set(cacheKey, final, ttl24h);
  return final;
}

function slugifyPerson(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export async function fetchJuiceWrldPersonCredits(
  name: string,
  slug?: string,
  role?: 'producer' | 'engineer'
): Promise<TrackerCatalogSong[]> {
  const targetName = name.trim();
  if (!targetName) return [];

  const trySlugs: string[] = [];
  if (slug) trySlugs.push(slug);

  // Resolve exact slug via /search?q= people results when slug not explicitly known
  if (trySlugs.length === 0) {
    const searchRes = await fetchJson<{
      data?: { people?: Array<{ slug: string; name: string }> };
    }>(`/search?q=${encodeURIComponent(targetName)}&limit=10`, 30 * 60 * 1000);
    const people = searchRes?.data?.people ?? [];
    const exact = people.find((p) => p.name.toLowerCase() === targetName.toLowerCase());
    if (exact?.slug) trySlugs.push(exact.slug);
    else if (people[0]?.slug) trySlugs.push(people[0].slug);
  }

  const fallbackSlug = slugifyPerson(targetName);
  if (fallbackSlug && !trySlugs.includes(fallbackSlug)) trySlugs.push(fallbackSlug);

  interface RawCreditSong extends TrackerCatalogSong {
    roles?: string[];
  }

  for (const s of trySlugs) {
    const personRes = await fetchJson<{
      data?: { credits?: RawCreditSong[] };
    }>(`/people/${encodeURIComponent(s)}`, 30 * 60 * 1000);
    const credits = personRes?.data?.credits;
    if (Array.isArray(credits) && credits.length > 0) {
      if (role) {
        const filtered = credits.filter(
          (c) => !Array.isArray(c.roles) || c.roles.some((r) => r.toLowerCase().includes(role))
        );
        if (filtered.length > 0) return filtered;
      }
      return credits;
    }
  }

  // Fallback query against /songs?q=
  const fallback = await fetchTrackerSongsPage({ q: targetName, limit: 200, offset: 0 });
  return fallback.songs;
}

interface RawLyricSearchSong {
  id: string;
  title: string;
  url: string;
  status: string;
  era?: string | null;
  project?: string | null;
  versionLabel?: string | null;
  cover?: string | null;
  hasLyrics?: boolean;
  duration?: { seconds?: number | null } | null;
  lyricsMatch?: { line?: number | null; time?: number | null } | null;
}

/**
 * Full-text lyric & verse search directly against the juicewrld.io database
 * using GET /api/v1/songs?lyrics=<query>.
 */
export async function searchJuiceWrldByLyrics(
  query: string,
  limit = 28
): Promise<RemoteLyricSearchHit[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];

  const safeLimit = Math.max(1, Math.min(60, limit));
  const res = await fetchJson<{ data?: RawLyricSearchSong[] }>(
    `/songs?lyrics=${encodeURIComponent(clean)}&limit=${safeLimit}`,
    10 * 60 * 1000
  );

  const items = res?.data;
  if (!Array.isArray(items) || items.length === 0) return [];

  return items.map((s) => ({
    id: s.id,
    title: s.title,
    url: s.url || `https://juicewrld.io/song/${s.id}`,
    status: s.status || 'leaked',
    era: s.era ?? null,
    project: s.project ?? null,
    versionLabel: s.versionLabel ?? null,
    cover: s.cover ?? null,
    hasLyrics: Boolean(s.hasLyrics ?? true),
    durationSeconds: typeof s.duration?.seconds === 'number' ? s.duration.seconds : null,
    matchLineNumber: typeof s.lyricsMatch?.line === 'number' ? s.lyricsMatch.line : null,
    matchTimeSec: typeof s.lyricsMatch?.time === 'number' ? s.lyricsMatch.time : null,
    matchedLine: null,
  }));
}

/**
 * Hydrates the exact matched verse line text for a juicewrld.io lyric search result.
 */
export async function hydrateRemoteLyricSnippet(
  songId: string,
  matchLineNumber: number | null,
  query: string
): Promise<{ matchedLine: string | null; startMs: number | null }> {
  const lyrics = await fetchJuiceWrldLyrics(songId);
  if (!lyrics || lyrics.lines.length === 0) {
    return { matchedLine: null, startMs: null };
  }

  // First try exact query search across fetched lines for highest accuracy
  if (lyrics.rawLrc) {
    const exact = searchLyricsContent(lyrics.rawLrc, query);
    if (exact) {
      return { matchedLine: exact.matchedLine, startMs: exact.startMs };
    }
  }

  const needle = query.trim().toLowerCase();
  const byText = lyrics.lines.find((l) => l.text.toLowerCase().includes(needle));
  if (byText) {
    return { matchedLine: byText.text, startMs: byText.startMs };
  }

  // Fallback to the 1-indexed (or 0-indexed) line number reported by juicewrld.io
  if (matchLineNumber !== null && matchLineNumber >= 0) {
    const candidate = lyrics.lines[matchLineNumber - 1] ?? lyrics.lines[matchLineNumber];
    if (candidate) {
      return { matchedLine: candidate.text, startMs: candidate.startMs };
    }
  }

  return { matchedLine: lyrics.lines[0]?.text ?? null, startMs: lyrics.lines[0]?.startMs ?? null };
}

export function filterCatalogByDate(
  songs: TrackerCatalogSong[],
  dateValue: string,
  kind: 'recordedDate' | 'releaseDate' | 'previewedDate'
): TrackerCatalogSong[] {
  const needle = dateValue.trim().toLowerCase();
  if (!needle) return [];
  const isoMatch = /^\d{4}-\d{2}(-\d{2})?/.exec(needle)?.[0] ?? null;

  return songs.filter((s) => {
    const candidates =
      kind === 'recordedDate'
        ? [s.dates?.recorded]
        : kind === 'previewedDate'
          ? [s.dates?.previewed]
          : [s.dates?.released, s.dates?.surfaced];
    for (const c of candidates) {
      if (!c) continue;
      if (isoMatch && c.date && c.date.toLowerCase().startsWith(isoMatch)) return true;
      if (c.text && c.text.toLowerCase() === needle) return true;
      if (c.text && needle.length >= 5 && c.text.toLowerCase().includes(needle)) return true;
      if (c.date && needle.length >= 4 && c.date.toLowerCase() === needle) return true;
    }
    return false;
  });
}

export function filterCatalogByProject(
  songs: TrackerCatalogSong[],
  projectValue: string
): TrackerCatalogSong[] {
  const needle = normalizeText(projectValue);
  if (!needle) return [];
  return songs.filter((s) => {
    const proj = normalizeText(s.project ?? '');
    if (!proj) return false;
    return proj === needle || proj.includes(needle) || needle.includes(proj);
  });
}

export function localTrackToTrackerSong(t: AudioTrack): TrackerCatalogSong {
  return {
    id: t.juicewrldId || `local-${t.id}`,
    title: t.title,
    url: t.juicewrldUrl || '',
    status: t.status ?? 'leaked',
    era: t.eraCode,
    project: t.projectName,
    family: null,
    versionLabel: t.versionLabel ?? null,
    dates: {
      recorded: t.recordedDate ? { date: null, text: t.recordedDate } : null,
      previewed: t.previewedDate ? { date: null, text: t.previewedDate } : null,
      released: t.releasedDate ? { date: null, text: t.releasedDate } : null,
      surfaced: t.surfacedDate ? { date: null, text: t.surfacedDate } : null,
    },
    duration: t.duration ? { seconds: t.duration, text: '' } : null,
    cover: t.customCoverUrl ?? null,
    hasAudio: true,
    hasLyrics: t.hasSyncedLyrics,
    altTitles: t.altTitles,
  };
}

export function filterTrackerByMetadataAttribute(
  allCatalog: TrackerCatalogSong[],
  localTracks: AudioTrack[],
  kind: 'location' | 'bpm' | 'key' | 'trackType' | 'quality' | 'project',
  value: string
): TrackerCatalogSong[] {
  const needleRaw = value.trim().toLowerCase();
  const needleNorm = normalizeText(value);
  if (!needleRaw) return [];

  const byId = new Map<string, TrackerCatalogSong>();
  const catalogById = new Map<string, TrackerCatalogSong>();
  const catalogByTitle = new Map<string, TrackerCatalogSong>();
  for (const s of allCatalog) {
    catalogById.set(s.id, s);
    const n = normalizeText(s.title);
    if (n && !catalogByTitle.has(n)) catalogByTitle.set(n, s);
  }

  if (kind === 'project') {
    for (const s of filterCatalogByProject(allCatalog, value)) {
      byId.set(s.id, s);
    }
  }

  for (const t of localTracks) {
    let matched = false;
    switch (kind) {
      case 'location': {
        const loc = (t.location ?? '').trim().toLowerCase();
        matched = Boolean(loc && (loc === needleRaw || loc.includes(needleRaw) || needleRaw.includes(loc)));
        break;
      }
      case 'bpm': {
        const targetBpm = parseInt(needleRaw, 10);
        matched = Number.isFinite(targetBpm) && t.bpm !== null && Math.round(t.bpm) === targetBpm;
        break;
      }
      case 'key': {
        const mk = (t.musicalKey ?? '').trim().toLowerCase();
        matched = Boolean(mk && mk === needleRaw);
        break;
      }
      case 'trackType': {
        const tt = (t.trackType ?? '').trim().toLowerCase();
        const rl = (t.roleLabel ?? '').trim().toLowerCase();
        matched = Boolean(
          (tt && (tt === needleRaw || tt.includes(needleRaw))) ||
            (rl && (rl === needleRaw || rl.includes(needleRaw)))
        );
        break;
      }
      case 'quality': {
        const q = (t.quality ?? '').trim().toLowerCase();
        matched = Boolean(q && q === needleRaw);
        break;
      }
      case 'project': {
        const p = normalizeText(t.projectName ?? '');
        matched = Boolean(p && needleNorm && (p === needleNorm || p.includes(needleNorm) || needleNorm.includes(p)));
        break;
      }
    }
    if (matched) {
      const cat =
        (t.juicewrldId ? catalogById.get(t.juicewrldId) : undefined) ??
        catalogByTitle.get(normalizeText(t.title)) ??
        localTrackToTrackerSong(t);
      byId.set(cat.id, cat);
    }
  }

  return Array.from(byId.values());
}

export async function fetchJuiceWrldExternalLinks(
  songId: string
): Promise<Array<{ platform: string; url: string; title: string; plays?: number }>> {
  if (!songId) return [];
  const res = await fetchJson<{
    data?: Array<{ platform: string; url: string; title: string; plays?: number }>;
  }>(`/songs/${encodeURIComponent(songId)}/links`, 30 * 60 * 1000);
  return res?.data ?? [];
}

export async function checkJuiceWrldHealth(): Promise<{ ok: boolean; updatedAt?: string }> {
  const res = await fetchJson<{ data?: { updatedAt?: string } }>('', 60 * 1000, true);
  return { ok: Boolean(res?.data), updatedAt: res?.data?.updatedAt };
}

function toProxiedMediaUrl(rawPathOrUrl: string): string {
  const fullUrl = rawPathOrUrl.startsWith('http')
    ? rawPathOrUrl
    : `https://juicewrld.io${rawPathOrUrl.startsWith('/') ? '' : '/'}${rawPathOrUrl}`;
  return vaultApi.toRemoteAudioProxyUrl ? vaultApi.toRemoteAudioProxyUrl(fullUrl) : fullUrl;
}

function extractMediaPathsFromHtml(html: string): string[] {
  // Unescape JSON-encoded slashes inside Next.js RSC flight payloads
  const normalized = html.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
  const matches = normalized.match(/\/media\/[a-zA-Z0-9._/%()+-]+(?:\?[^"'\\<>\s]*)?/g) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of matches) {
    // Strip trailing punctuation/backslashes
    const cleaned = raw.replace(/[\\'",;)\]]+$/, '');
    if (seen.has(cleaned)) continue;
    // Skip fonts and static images
    if (/\.(woff2?|ttf|otf|eot|jpg|jpeg|png|webp|gif|svg|css|js)(\?|$)/i.test(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

/**
 * Resolve direct streamable audio URLs for a juicewrld.io catalog song (Modes 1 & 3).
 * Returns CORS-safe proxied URLs prioritized with main full-song audio first.
 */
export async function resolveJuiceWrldTrackAudioUrls(songId: string): Promise<string[]> {
  if (!songId) return [];
  const cacheKey = `jw-track-audio:${songId}`;
  const cached = apiMemCache.get(cacheKey);
  if (cached !== undefined) return cached as string[];

  const pageUrl = `https://juicewrld.io/song/${encodeURIComponent(songId)}`;
  const res = await vaultApi.api.proxy({
    url: pageUrl,
    ttlMs: 30 * 60 * 1000,
    provider: 'juicewrld',
  });

  if (!res.ok || !res.body) return [];

  const paths = extractMediaPathsFromHtml(res.body);
  const audioOnly = paths.filter((p) => /\.(mp3|m4a|ogg|wav|flac|aac|opus)(\?|$)/i.test(p));

  // Prioritize main `/media/jw/` full audio over instrumentals/snippets
  const scored = audioOnly
    .map((p) => {
      const lower = p.toLowerCase();
      let score = 0;
      if (lower.startsWith('/media/jw/')) score += 40;
      if (lower.includes('released%20discography') || lower.includes('unreleased')) score += 15;
      if (lower.includes('instrumental') || lower.includes('acapella') || lower.includes('stem')) score -= 35;
      if (lower.includes('snip') || lower.includes('preview')) score -= 25;
      if (lower.endsWith('.mp3') || lower.includes('.mp3?')) score += 10;
      return { p, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => toProxiedMediaUrl(x.p));

  apiMemCache.set(cacheKey, scored, 30 * 60 * 1000);
  return scored;
}

/**
 * Resolve a direct playable media URL for a juicewrld.io snippet (Mode 4 Unsurfaced Grails).
 * Supports both audio snippets (.mp3/.ogg/.m4a/.wav) and MP4/WebM IG Live clips (audio track decoded natively).
 */
export async function resolveJuiceWrldSnippetAudioUrl(snippet: TrackSnippet): Promise<string | null> {
  if (!snippet?.url) return null;

  if (
    snippet.url.startsWith('vault-audio://') ||
    snippet.url.startsWith('vault-media://') ||
    /\.(mp3|m4a|ogg|wav|flac|aac|opus|mp4|webm)(\?|$)/i.test(snippet.url)
  ) {
    return snippet.url.startsWith('https://juicewrld.io/')
      ? toProxiedMediaUrl(snippet.url)
      : snippet.url;
  }

  const cacheKey = `jw-snip-audio:${snippet.id}`;
  const cached = apiMemCache.get(cacheKey);
  if (cached !== undefined) return cached as string | null;

  const res = await vaultApi.api.proxy({
    url: snippet.url,
    ttlMs: 30 * 60 * 1000,
    provider: 'juicewrld',
  });

  if (!res.ok || !res.body) {
    apiMemCache.set(cacheKey, null, 5 * 60 * 1000);
    return null;
  }

  const paths = extractMediaPathsFromHtml(res.body);
  const playable = paths.filter((p) =>
    /\.(mp3|ogg|m4a|wav|aac|opus|mp4|webm)(\?|$)/i.test(p)
  );

  if (playable.length === 0) {
    apiMemCache.set(cacheKey, null, 10 * 60 * 1000);
    return null;
  }

  // Prefer exact snippet ID path match, then native audio formats, then mp4/webm
  const scored = playable
    .map((p) => {
      const lower = p.toLowerCase();
      let score = 0;
      if (snippet.id && lower.includes(`/${snippet.id.toLowerCase()}/`)) score += 100;
      if (/\.(mp3|ogg|m4a|wav|opus|aac)(\?|$)/i.test(lower)) score += 30;
      else if (/\.(mp4|webm)(\?|$)/i.test(lower)) score += 20;
      return { p, score };
    })
    .sort((a, b) => b.score - a.score);

  const chosen = scored[0] ? toProxiedMediaUrl(scored[0].p) : null;
  apiMemCache.set(cacheKey, chosen, 30 * 60 * 1000);
  return chosen;
}
