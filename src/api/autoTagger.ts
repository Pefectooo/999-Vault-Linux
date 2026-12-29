import {
  buildCatalogMatchIndex,
  fetchAllCatalogSongsCached,
  matchLocalTrackToJuiceWrld,
  matchTrackInCatalogIndex,
  getJuiceWrldSongDetail,
  fetchJuiceWrldCovers,
  fetchJuiceWrldLyrics,
  type CatalogMatchIndex,
} from './juicewrldApi';
import { vaultApi } from '../utils/vaultBridge';
import { serializeLrc } from '../utils/lrcParser';
import { extractAlternateTitles, type CatalogMatchScore } from '../utils/fuzzyMatch';
import { isSessionEditTrack } from '../utils/sessionEdits';
import { resolveCanonicalEra } from '../constants/eras';
import type { AlternateCover, AudioTrack, AutoTagDiffItem, JuiceWrldSongDetail } from '../types';

export function buildTrackPatchFromDetail(
  track: AudioTrack,
  detail: JuiceWrldSongDetail,
  covers: AlternateCover[] = []
): Partial<AudioTrack> {
  const mergedCovers: AlternateCover[] = [];
  const seenUrls = new Set<string>();

  if (track.embeddedCoverKey) {
    const embUrl = `vault-media://art/${track.embeddedCoverKey}`;
    seenUrls.add(embUrl);
    mergedCovers.push({
      id: `embedded-${track.embeddedCoverKey}`,
      url: embUrl,
      cacheKey: track.embeddedCoverKey,
      source: 'embedded',
      official: true,
    });
  }

  for (const existing of track.coverCandidates) {
    if (existing.source === 'local' && !seenUrls.has(existing.url)) {
      seenUrls.add(existing.url);
      mergedCovers.push(existing);
    }
  }

  if (detail.cover && !seenUrls.has(detail.cover)) {
    seenUrls.add(detail.cover);
    mergedCovers.push({
      id: `jw-main-${detail.id}`,
      songId: detail.id,
      url: detail.cover,
      official: detail.status === 'released',
      source: 'juicewrld',
    });
  }

  for (const c of covers) {
    if (!seenUrls.has(c.url)) {
      seenUrls.add(c.url);
      mergedCovers.push(c);
    }
  }

  const canonicalEra = resolveCanonicalEra({
    eraCode: detail.era ?? track.eraCode,
    eraName: detail.eraName ?? track.eraName,
    projectName: detail.projectName ?? detail.project ?? track.projectName,
    album: track.album,
    artist: detail.artists ?? track.artist,
    title: detail.title ?? track.title,
    releasedDate: detail.dates?.released?.date ?? detail.dates?.released?.text ?? track.releasedDate,
    recordedDate: detail.dates?.recorded?.date ?? detail.dates?.recorded?.text ?? track.recordedDate,
    year: track.year,
  });

  return {
    title: detail.title || track.title,
    artist: detail.artists || track.artist,
    album: detail.projectName || canonicalEra.eraName || detail.eraName || track.album,
    juicewrldId: detail.id,
    juicewrldUrl: detail.url,
    eraCode: canonicalEra.eraCode ?? detail.era ?? track.eraCode,
    eraName: canonicalEra.eraName ?? detail.eraName ?? track.eraName,
    projectName: detail.projectName ?? track.projectName,
    status: detail.status ?? track.status,
    statusLabel: detail.statusLabel ?? track.statusLabel,
    altTitles: extractAlternateTitles(detail),
    producers: detail.credits?.producers ?? [],
    engineers: detail.credits?.engineers ?? [],
    recordedDate: detail.dates?.recorded?.text ?? null,
    releasedDate: detail.dates?.released?.text ?? null,
    surfacedDate: detail.dates?.surfaced?.text ?? null,
    bpm: detail.bpm ?? track.bpm,
    musicalKey: detail.key ?? track.musicalKey,
    quality: detail.quality ?? track.quality,
    location: detail.location ?? track.location,
    trackType: detail.type ?? track.trackType ?? null,
    roleLabel: detail.roleLabel ?? track.roleLabel ?? null,
    versionLabel: detail.versionLabel ?? track.versionLabel ?? null,
    previewedDate: detail.dates?.previewed?.text ?? track.previewedDate ?? null,
    sampleInfo:
      detail.sample ??
      (Array.isArray(detail.samples) && detail.samples.length > 0 ? detail.samples.join(', ') : null) ??
      detail.instrumental ??
      track.sampleInfo ??
      null,
    notes: detail.notes ?? [],
    snippetCount: detail.snippets ?? 0,
    coverCandidates: mergedCovers,
    autoTaggedAt: Date.now(),
  };
}

export async function applyManualSongLink(
  track: AudioTrack,
  songId: string
): Promise<{
  ok: boolean;
  patch?: Partial<AudioTrack>;
  detail?: JuiceWrldSongDetail;
  error?: string;
}> {
  const detail = await getJuiceWrldSongDetail(songId);
  if (!detail) {
    return { ok: false, error: 'Could not load song details from juicewrld.io.' };
  }
  const covers = await fetchJuiceWrldCovers(detail.id).catch(() => []);
  const patch = buildTrackPatchFromDetail(track, detail, covers);

  if (!track.customCoverKey && !track.embeddedCoverKey && detail.cover) {
    try {
      const saved = await vaultApi.api.downloadCover(detail.cover);
      patch.customCoverKey = saved.cacheKey;
      patch.customCoverUrl = saved.mediaUrl;
    } catch {
      patch.customCoverUrl = detail.cover;
    }
  }

  return { ok: true, patch, detail };
}

export async function autoTagSingleTrack(
  track: AudioTrack,
  forceSearch = false
): Promise<{
  ok: boolean;
  confidence: number;
  matchScore?: CatalogMatchScore;
  patch?: Partial<AudioTrack>;
  detail?: JuiceWrldSongDetail;
  error?: string;
}> {
  const match = await matchLocalTrackToJuiceWrld(track, { forceSearch });
  if (!match) {
    return { ok: false, confidence: 0, error: 'No confident match found on juicewrld.io.' };
  }
  if (!match.matchScore.autoApplySafe) {
    return {
      ok: false,
      confidence: match.confidence,
      matchScore: match.matchScore,
      detail: match.detail,
      error: `Blocked auto-apply for "${match.detail.title}" (${Math.round(match.confidence * 100)}% · ${match.matchScore.reason}). Use Manual Match to confirm.`,
    };
  }
  const covers = await fetchJuiceWrldCovers(match.detail.id);
  const patch = buildTrackPatchFromDetail(track, match.detail, covers);

  // Download primary cover if track has no embedded/custom cover yet
  if (!track.customCoverKey && !track.embeddedCoverKey && match.detail.cover) {
    try {
      const saved = await vaultApi.api.downloadCover(match.detail.cover);
      patch.customCoverKey = saved.cacheKey;
      patch.customCoverUrl = saved.mediaUrl;
    } catch {
      // leave remote URL available in coverCandidates
    }
  }

  return {
    ok: true,
    confidence: match.confidence,
    matchScore: match.matchScore,
    patch,
    detail: match.detail,
  };
}

export async function syncSingleTrackLrc(
  track: AudioTrack,
  writeSidecar: boolean,
  catalogIndex?: CatalogMatchIndex | null
): Promise<{ ok: boolean; lrcPath?: string; songId?: string; synced?: boolean; error?: string }> {
  if (isSessionEditTrack(track) && !track.customSessionLyrics) {
    return { ok: false, error: 'Skipped (Studio Session edit)' };
  }
  let songId = track.juicewrldId;
  let metaTitle = track.title;
  let metaArtist = track.artist;
  let metaAlbum = track.album;

  if (!songId && catalogIndex) {
    const fast = matchTrackInCatalogIndex(track, catalogIndex);
    if (fast && fast.matchScore.autoApplySafe && fast.confidence >= 0.72) {
      if (!fast.hit.hasLyrics) {
        return { ok: false, songId: fast.hit.id, error: 'No lyrics available' };
      }
      songId = fast.hit.id;
      metaTitle = fast.hit.title;
      metaAlbum = fast.hit.project ?? fast.hit.era ?? track.album;
    }
  } else if (songId && catalogIndex) {
    const known = catalogIndex.byId.get(songId);
    if (known && !known.hasLyrics) {
      return { ok: false, songId, error: 'No lyrics available' };
    }
  }

  if (!songId) {
    const match = await matchLocalTrackToJuiceWrld(track, { catalogIndex });
    if (!match) return { ok: false, error: 'No song match' };
    if (!match.matchScore.autoApplySafe) {
      return {
        ok: false,
        songId: match.detail.id,
        error: `Skipped (${match.matchScore.reason})`,
      };
    }
    if (!match.detail.hasLyrics) return { ok: false, songId: match.detail.id, error: 'No lyrics available' };
    songId = match.detail.id;
    metaTitle = match.detail.title;
    metaArtist = match.detail.artists;
    metaAlbum = match.detail.projectName ?? match.detail.eraName ?? track.album;
  }

  const lyrics = await fetchJuiceWrldLyrics(songId);
  if (!lyrics || lyrics.lines.length === 0) return { ok: false, songId, error: 'No lyrics available' };

  const raw = lyrics.rawLrc || serializeLrc(lyrics, {
    title: metaTitle,
    artist: metaArtist,
    album: metaAlbum,
  });

  const sidecarTarget = writeSidecar
    ? track.filePath.replace(/\.[^/.]+$/, '.lrc')
    : null;
  const savedPath = await vaultApi.lyrics.write(track.id, raw, sidecarTarget);
  return { ok: true, lrcPath: savedPath, songId, synced: lyrics.synced };
}

export class BatchJobController {
  public cancelled = false;
  public paused = false;

  cancel(): void {
    this.cancelled = true;
    this.paused = false;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  async waitWhilePaused(): Promise<boolean> {
    while (this.paused && !this.cancelled) {
      await new Promise((r) => setTimeout(r, 150));
    }
    return this.cancelled;
  }
}

export async function runConcurrentBatch<T>(
  items: T[],
  controller: BatchJobController,
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      if (await controller.waitWhilePaused()) return;
      const idx = cursor++;
      if (idx >= items.length) return;
      const item = items[idx];
      if (item === undefined) return;
      await worker(item, idx);
    }
  });
  await Promise.all(runners);
}

export async function buildAutoTagDryRun(
  tracks: AudioTrack[],
  controller: BatchJobController,
  onProgress: (done: number, total: number, matched: number, failed: number, current: string, items: AutoTagDiffItem[]) => void
): Promise<AutoTagDiffItem[]> {
  onProgress(0, tracks.length, 0, 0, 'Loading juicewrld.io catalog index...', []);
  const catalog = await fetchAllCatalogSongsCached().catch(() => []);
  const catalogIndex = catalog.length > 0 ? buildCatalogMatchIndex(catalog) : null;

  const items: AutoTagDiffItem[] = [];
  let done = 0;
  let matched = 0;
  let failed = 0;
  let lastProgressAt = 0;

  await runConcurrentBatch(tracks, controller, 4, async (track) => {
    try {
      const match = await matchLocalTrackToJuiceWrld(track, { forceSearch: false, catalogIndex });
      if (match && match.confidence >= 0.45) {
        const canonicalEra = resolveCanonicalEra({
          eraCode: match.detail.era,
          eraName: match.detail.eraName,
          projectName: match.detail.projectName ?? match.detail.project,
          artist: match.detail.artists,
          title: match.detail.title,
          releasedDate: match.detail.dates?.released?.date ?? match.detail.dates?.released?.text,
          recordedDate: match.detail.dates?.recorded?.date ?? match.detail.dates?.recorded?.text,
        });
        matched++;
        items.push({
          trackId: track.id,
          fileName: track.fileName,
          currentTitle: track.title,
          matchedId: match.detail.id,
          matchedTitle: match.detail.title,
          confidence: match.confidence,
          eraCode: canonicalEra.eraCode ?? match.detail.era,
          eraName: canonicalEra.eraName ?? match.detail.eraName,
          status: match.detail.status,
          producers: match.detail.credits.producers.map((p) => p.name),
          coverUrl: match.detail.cover,
          detail: match.detail,
          apply: match.matchScore.autoApplySafe && match.confidence >= 0.72,
        });
      } else {
        failed++;
      }
    } catch {
      failed++;
    }
    done++;
    const now = Date.now();
    // Emit UI progress smoothly without cloning huge arrays on every cached tick
    if (done === tracks.length || now - lastProgressAt >= 120) {
      lastProgressAt = now;
      onProgress(done, tracks.length, matched, failed, track.title, [...items]);
    }
  });

  onProgress(done, tracks.length, matched, failed, controller.cancelled ? 'Cancelled' : 'Complete', [...items]);
  return items;
}
