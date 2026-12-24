import {
  matchLocalTrackToJuiceWrld,
  getJuiceWrldSongDetail,
  fetchJuiceWrldCovers,
  fetchJuiceWrldLyrics,
} from './juicewrldApi';
import { vaultApi } from '../utils/vaultBridge';
import { serializeLrc } from '../utils/lrcParser';
import { extractAlternateTitles } from '../utils/fuzzyMatch';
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

  return {
    title: detail.title || track.title,
    artist: detail.artists || track.artist,
    album: detail.projectName || detail.eraName || track.album,
    juicewrldId: detail.id,
    juicewrldUrl: detail.url,
    eraCode: detail.era ?? track.eraCode,
    eraName: detail.eraName ?? track.eraName,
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
  patch?: Partial<AudioTrack>;
  detail?: JuiceWrldSongDetail;
  error?: string;
}> {
  const match = await matchLocalTrackToJuiceWrld(track, { forceSearch });
  if (!match) {
    return { ok: false, confidence: 0, error: 'No confident match found on juicewrld.io.' };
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
    patch,
    detail: match.detail,
  };
}

export async function syncSingleTrackLrc(
  track: AudioTrack,
  writeSidecar: boolean
): Promise<{ ok: boolean; lrcPath?: string; songId?: string; synced?: boolean; error?: string }> {
  const match = await matchLocalTrackToJuiceWrld(track);
  if (!match) return { ok: false, error: 'No song match' };
  const lyrics = await fetchJuiceWrldLyrics(match.detail.id);
  if (!lyrics || lyrics.lines.length === 0) return { ok: false, error: 'No lyrics available' };

  const raw = lyrics.rawLrc || serializeLrc(lyrics, {
    title: match.detail.title,
    artist: match.detail.artists,
    album: match.detail.projectName ?? match.detail.eraName ?? track.album,
  });

  const sidecarTarget = writeSidecar
    ? track.filePath.replace(/\.[^/.]+$/, '.lrc')
    : null;
  const savedPath = await vaultApi.lyrics.write(track.id, raw, sidecarTarget);
  return { ok: true, lrcPath: savedPath, songId: match.detail.id, synced: lyrics.synced };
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
      await new Promise((r) => setTimeout(r, 200));
    }
    return this.cancelled;
  }
}

export async function buildAutoTagDryRun(
  tracks: AudioTrack[],
  controller: BatchJobController,
  onProgress: (done: number, total: number, matched: number, failed: number, current: string, items: AutoTagDiffItem[]) => void
): Promise<AutoTagDiffItem[]> {
  const items: AutoTagDiffItem[] = [];
  let done = 0;
  let matched = 0;
  let failed = 0;

  for (const track of tracks) {
    if (await controller.waitWhilePaused()) break;
    try {
      const match = await matchLocalTrackToJuiceWrld(track, { forceSearch: false });
      if (match && match.confidence >= 0.5) {
        matched++;
        items.push({
          trackId: track.id,
          fileName: track.fileName,
          currentTitle: track.title,
          matchedId: match.detail.id,
          matchedTitle: match.detail.title,
          confidence: match.confidence,
          eraCode: match.detail.era,
          eraName: match.detail.eraName,
          status: match.detail.status,
          producers: match.detail.credits.producers.map((p) => p.name),
          coverUrl: match.detail.cover,
          detail: match.detail,
          apply: match.confidence >= 0.68,
        });
      } else {
        failed++;
      }
    } catch {
      failed++;
    }
    done++;
    onProgress(done, tracks.length, matched, failed, track.title, [...items]);
    await new Promise((r) => setTimeout(r, 120));
  }

  return items;
}
