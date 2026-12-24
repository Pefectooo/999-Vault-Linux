import { useCallback, useEffect, useState } from 'react';
import {
  getJuiceWrldSongDetail,
  fetchJuiceWrldSnippets,
  fetchJuiceWrldExternalLinks,
  matchLocalTrackToJuiceWrld,
} from '../api/juicewrldApi';
import { fetchGeniusSongData } from '../api/geniusApi';
import { useSettingsStore } from '../stores/useSettingsStore';
import { LRUCache } from '../utils/lruCache';
import { registerCache } from '../utils/memoryManager';
import type { AudioTrack, GeniusSongData, JuiceWrldSongDetail, TrackSnippet } from '../types';

interface CachedEnrichment {
  detail: JuiceWrldSongDetail | null;
  snippets: TrackSnippet[];
  links: Array<{ platform: string; url: string; title: string; plays?: number }>;
  genius: GeniusSongData | null;
  geniusError: string | null;
  geniusNeedsToken: boolean;
}

const enrichmentCache = new LRUCache<string, CachedEnrichment>({
  maxEntries: 60,
  ttlMs: 15 * 60 * 1000,
});

registerCache({
  name: 'track-enrichment',
  size: () => enrichmentCache.size,
  bytes: () => enrichmentCache.size * 8192,
  prune: (aggressive) => enrichmentCache.pruneExpired() + (aggressive ? enrichmentCache.trimToRatio(0.4) : 0),
});

export function useTrackEnrichment(
  track: AudioTrack | undefined | null,
  catalogId?: string | null
) {
  const geniusToken = useSettingsStore((s) => s.geniusToken);
  const [detail, setDetail] = useState<JuiceWrldSongDetail | null>(null);
  const [snippets, setSnippets] = useState<TrackSnippet[]>([]);
  const [links, setLinks] = useState<Array<{ platform: string; url: string; title: string; plays?: number }>>([]);
  const [genius, setGenius] = useState<GeniusSongData | null>(null);
  const [geniusError, setGeniusError] = useState<string | null>(null);
  const [geniusNeedsToken, setGeniusNeedsToken] = useState(false);
  const [loadingJw, setLoadingJw] = useState(false);
  const [loadingGenius, setLoadingGenius] = useState(false);

  const key = track
    ? `t:${track.id}:${track.juicewrldId ?? ''}:${geniusToken ? 'g1' : 'g0'}`
    : catalogId
      ? `c:${catalogId}:${geniusToken ? 'g1' : 'g0'}`
      : '';

  const runLoad = useCallback(
    async (bypassCache = false) => {
      if (!track && !catalogId) {
        setDetail(null);
        setSnippets([]);
        setLinks([]);
        setGenius(null);
        setGeniusError(null);
        setGeniusNeedsToken(false);
        return;
      }

      if (!bypassCache && key) {
        const hit = enrichmentCache.get(key);
        if (hit) {
          setDetail(hit.detail);
          setSnippets(hit.snippets);
          setLinks(hit.links);
          setGenius(hit.genius);
          setGeniusError(hit.geniusError);
          setGeniusNeedsToken(hit.geniusNeedsToken);
          return;
        }
      }

      setLoadingJw(true);
      setLoadingGenius(true);
      setGeniusError(null);
      setGeniusNeedsToken(false);

      let resolvedTitle = track?.title ?? '';
      let resolvedArtist = track?.artist ?? 'Juice WRLD';
      let nextDetail: JuiceWrldSongDetail | null = null;
      let nextSnippets: TrackSnippet[] = [];
      let nextLinks: Array<{ platform: string; url: string; title: string; plays?: number }> = [];

      try {
        if (catalogId && !track) {
          nextDetail = await getJuiceWrldSongDetail(catalogId);
        } else if (track) {
          const match = await matchLocalTrackToJuiceWrld(track);
          nextDetail = match?.detail ?? null;
        }
        if (nextDetail) {
          resolvedTitle = nextDetail.title;
          resolvedArtist = nextDetail.artists || 'Juice WRLD';
          const [snips, extLinks] = await Promise.all([
            fetchJuiceWrldSnippets(nextDetail.id),
            fetchJuiceWrldExternalLinks(nextDetail.id),
          ]);
          nextSnippets = snips;
          nextLinks = extLinks;
        }
      } catch {
        nextDetail = null;
      } finally {
        setDetail(nextDetail);
        setSnippets(nextSnippets);
        setLinks(nextLinks);
        setLoadingJw(false);
      }

      let nextGenius: GeniusSongData | null = null;
      let nextGeniusError: string | null = null;
      let nextNeedsToken = false;

      if (resolvedTitle) {
        const res = await fetchGeniusSongData(resolvedTitle, resolvedArtist, geniusToken);
        nextGenius = res.data;
        nextNeedsToken = Boolean(res.needsToken);
        nextGeniusError = res.error ?? null;
      }

      setGenius(nextGenius);
      setGeniusNeedsToken(nextNeedsToken);
      setGeniusError(nextGeniusError);
      setLoadingGenius(false);

      if (key) {
        enrichmentCache.set(key, {
          detail: nextDetail,
          snippets: nextSnippets,
          links: nextLinks,
          genius: nextGenius,
          geniusError: nextGeniusError,
          geniusNeedsToken: nextNeedsToken,
        });
      }
    },
    [track, catalogId, geniusToken, key]
  );

  useEffect(() => {
    setDetail(null);
    setSnippets([]);
    setLinks([]);
    setGenius(null);
    void runLoad(false);
  }, [runLoad]);

  return {
    detail,
    setDetail,
    snippets,
    links,
    genius,
    geniusError,
    geniusNeedsToken,
    loadingJw,
    loadingGenius,
    reload: () => runLoad(true),
  };
}
