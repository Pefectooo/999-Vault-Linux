import { vaultApi } from '../utils/vaultBridge';
import { LRUCache } from '../utils/lruCache';
import { registerCache } from '../utils/memoryManager';
import { cleanTrackTitle, scoreTitleMatch } from '../utils/fuzzyMatch';
import type { GeniusAnnotation, GeniusSongData } from '../types';

const GENIUS_BASE = 'https://api.genius.com';

const geniusMemCache = new LRUCache<string, GeniusSongData>({
  maxEntries: 80,
  ttlMs: 30 * 60 * 1000,
});

registerCache({
  name: 'genius-api',
  size: () => geniusMemCache.size,
  bytes: () => geniusMemCache.size * 6144,
  prune: (aggressive) => geniusMemCache.pruneExpired() + (aggressive ? geniusMemCache.trimToRatio(0.4) : 0),
});

async function geniusGet<T>(endpoint: string, token: string): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const url = `${GENIUS_BASE}${endpoint}`;
  const res = await vaultApi.api.proxy({
    url,
    headers: {
      Authorization: `Bearer ${token.trim()}`,
    },
    ttlMs: 30 * 60 * 1000,
    provider: 'genius',
  });
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: res.status === 401 ? 'Invalid or expired Genius Client Access Token.' : res.error ?? `HTTP ${res.status}`,
    };
  }
  try {
    const parsed = JSON.parse(res.body) as { response?: T };
    return { ok: true, status: res.status, data: parsed.response };
  } catch {
    return { ok: false, status: res.status, error: 'Invalid JSON returned from Genius API.' };
  }
}

export async function testGeniusToken(token: string): Promise<{ ok: boolean; message: string }> {
  if (!token.trim()) return { ok: false, message: 'Enter a Genius Client Access Token first.' };
  const res = await geniusGet<{ hits?: unknown[] }>('/search?q=Juice+WRLD+Lucid+Dreams', token);
  if (res.ok) return { ok: true, message: 'Connected to Genius API successfully.' };
  return { ok: false, message: res.error ?? 'Connection failed.' };
}

export async function fetchGeniusSongData(
  title: string,
  artist: string,
  token: string
): Promise<{ data: GeniusSongData | null; error?: string; needsToken?: boolean }> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    return {
      data: null,
      needsToken: true,
      error: 'Add your free Genius Client Access Token in Settings → Integrations to load song descriptions & lyric annotations.',
    };
  }

  const cleanedTitle = cleanTrackTitle(title) || title;
  const cacheKey = `${artist.toLowerCase()}::${cleanedTitle.toLowerCase()}`;
  const cached = geniusMemCache.get(cacheKey);
  if (cached) return { data: cached };

  const query = `${cleanedTitle} ${artist || 'Juice WRLD'}`.trim();
  interface SearchHit {
    type: string;
    result: {
      id: number;
      title: string;
      full_title: string;
      artist_names: string;
      url: string;
      song_art_image_url?: string;
    };
  }
  const searchRes = await geniusGet<{ hits?: SearchHit[] }>(
    `/search?q=${encodeURIComponent(query)}`,
    cleanToken
  );
  if (!searchRes.ok) {
    return { data: null, error: searchRes.error };
  }

  const hits = (searchRes.data?.hits ?? []).filter((h) => h.type === 'song' || h.result?.id);
  if (hits.length === 0) {
    return { data: null, error: 'No matching song found on Genius.' };
  }

  const ranked = hits
    .map((h) => ({
      hit: h.result,
      score: scoreTitleMatch(cleanedTitle, h.result.title) + (h.result.artist_names.toLowerCase().includes('juice') ? 0.25 : 0),
    }))
    .sort((a, b) => b.score - a.score);

  const best = ranked[0]?.hit;
  if (!best) return { data: null, error: 'No matching song found on Genius.' };

  interface SongPayload {
    song: {
      id: number;
      title: string;
      full_title: string;
      artist_names: string;
      url: string;
      description?: { plain?: string };
      release_date_for_display?: string | null;
      recording_location?: string | null;
      song_art_image_url?: string | null;
      album?: { name?: string } | null;
      producer_artists?: Array<{ name: string }>;
      writer_artists?: Array<{ name: string }>;
      featured_artists?: Array<{ name: string }>;
    };
  }

  const [songRes, referentsRes] = await Promise.all([
    geniusGet<SongPayload>(`/songs/${best.id}?text_format=plain`, cleanToken),
    geniusGet<{
      referents?: Array<{
        id: number;
        fragment: string;
        url: string;
        annotations?: Array<{
          id: number;
          verified?: boolean;
          votes_total?: number;
          body?: { plain?: string };
          authors?: Array<{ user?: { name?: string } }>;
        }>;
      }>;
    }>(`/referents?song_id=${best.id}&per_page=50&text_format=plain`, cleanToken),
  ]);

  if (!songRes.ok || !songRes.data?.song) {
    return { data: null, error: songRes.error ?? 'Failed to load Genius song details.' };
  }

  const s = songRes.data.song;
  const annotations: GeniusAnnotation[] = [];
  for (const ref of referentsRes.data?.referents ?? []) {
    const ann = ref.annotations?.[0];
    const bodyText = ann?.body?.plain?.trim();
    if (!ref.fragment || !bodyText) continue;
    annotations.push({
      id: ann?.id ?? ref.id,
      fragment: ref.fragment.trim(),
      body: bodyText,
      url: ref.url || s.url,
      votesTotal: ann?.votes_total ?? 0,
      verified: Boolean(ann?.verified),
      authors: (ann?.authors ?? []).map((a) => a.user?.name).filter((n): n is string => Boolean(n)),
    });
  }

  const result: GeniusSongData = {
    id: s.id,
    title: s.title,
    fullTitle: s.full_title,
    artistNames: s.artist_names,
    url: s.url,
    description: s.description?.plain?.trim() ?? '',
    releaseDateForDisplay: s.release_date_for_display ?? null,
    recordingLocation: s.recording_location ?? null,
    songArtUrl: s.song_art_image_url ?? null,
    albumName: s.album?.name ?? null,
    producers: (s.producer_artists ?? []).map((p) => p.name),
    writers: (s.writer_artists ?? []).map((w) => w.name),
    featuredArtists: (s.featured_artists ?? []).map((f) => f.name),
    annotations,
  };

  geniusMemCache.set(cacheKey, result);
  return { data: result };
}
