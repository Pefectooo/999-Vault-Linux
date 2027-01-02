import type { AudioTrack } from '../types';

export interface DuplicateEntry {
  index: number;
  trackId: string;
  track: AudioTrack | null;
  filePath: string;
  format: string;
  bitrate: number;
  fileSize: number;
  duration: number;
  versionTag: string;
}

export interface DuplicateGroup {
  key: string;
  label: string;
  kind: 'exact' | 'potential';
  entries: DuplicateEntry[];
}

export interface PlaylistDuplicateReport {
  exactGroups: DuplicateGroup[];
  potentialGroups: DuplicateGroup[];
  exactRemoveCount: number;
  potentialCount: number;
}

const DISTINCT_VERSION_RE =
  /(\[[^\]]*(session\s*edit|stem|instrumental|acapella|demo|acoustic|slowed|reverb|sped\s*up|mastered|unmastered|og|v\d+)[^\]]*\]|\([^)]*(session\s*edit|stem|instrumental|acapella|demo|acoustic|slowed|reverb|sped\s*up|mastered|unmastered|og|v\d+)[^)]*\))/gi;

function extractDistinctVersionSignature(title: string): string {
  const matches = title.match(DISTINCT_VERSION_RE);
  if (!matches) return '';
  return matches
    .map((m) => m.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
    .sort()
    .join('|');
}

function normPath(filePath?: string | null): string {
  return (filePath || '').trim().replace(/\\/g, '/').toLowerCase();
}

function normBaseTitleArtist(track: AudioTrack): string {
  const cleanTitle = (track.title || track.fileName || '')
    .toLowerCase()
    .replace(/\b(feat\.?|ft\.?)\s+[^([\]]+/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const cleanArtist = (track.artist || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${cleanTitle}::${cleanArtist}`;
}

function getTrackFormatLabel(track: AudioTrack | null): string {
  if (!track) return '';
  if (track.codec && track.codec.trim()) return track.codec.trim().toUpperCase();
  const extMatch = (track.filePath || track.fileName || '').match(/\.([a-z0-9]{2,5})$/i);
  return extMatch ? extMatch[1]!.toUpperCase() : '';
}

export function trackQualityScore(track: AudioTrack | null): number {
  if (!track) return 0;
  const fmt = getTrackFormatLabel(track).toLowerCase();
  const isLossless = fmt === 'flac' || fmt === 'wav' || fmt === 'alac' || fmt === 'aiff';
  const fmtScore = isLossless ? 1_000_000 : fmt === 'm4a' || fmt === 'ogg' ? 100_000 : 0;
  const br = typeof track.bitrate === 'number' && Number.isFinite(track.bitrate) ? track.bitrate : 0;
  const brScore = Math.min(10_000, Math.max(0, br)) * 10;
  const sizeScore = Number.isFinite(track.fileSize) ? Math.min(9_999, Math.floor(track.fileSize / 100_000)) : 0;
  return fmtScore + brScore + sizeScore;
}

export function findPlaylistDuplicates(
  trackIds: ReadonlyArray<string>,
  tracksById: ReadonlyMap<string, AudioTrack>
): PlaylistDuplicateReport {
  const exactMap = new Map<string, DuplicateEntry[]>();

  trackIds.forEach((trackId, index) => {
    const track = tracksById.get(trackId) ?? null;
    const fp = normPath(track?.filePath);
    const key = fp ? `path:${fp}` : `id:${trackId}`;
    const entry: DuplicateEntry = {
      index,
      trackId,
      track,
      filePath: track?.filePath || '',
      format: getTrackFormatLabel(track),
      bitrate: track?.bitrate ?? 0,
      fileSize: track?.fileSize || 0,
      duration: track?.duration || 0,
      versionTag: extractDistinctVersionSignature(track?.title || ''),
    };
    const list = exactMap.get(key);
    if (list) list.push(entry);
    else exactMap.set(key, [entry]);
  });

  const exactGroups: DuplicateGroup[] = [];
  const primaryEntries: DuplicateEntry[] = [];

  for (const [key, entries] of exactMap.entries()) {
    primaryEntries.push(entries[0]!);
    if (entries.length > 1) {
      const sample = entries[0]!;
      exactGroups.push({
        key,
        label: sample.track?.title || sample.trackId,
        kind: 'exact',
        entries,
      });
    }
  }

  // Potential duplicates compare only distinct primary entries sharing the same
  // normalized title + artist AND exact distinct version signature, so
  // `[Session Edit]`, `(Stem)`, `(v2)`, `(Demo)`, `(Acoustic)`, `(Slowed)` stay distinct.
  const potentialMap = new Map<string, DuplicateEntry[]>();
  for (const entry of primaryEntries) {
    if (!entry.track) continue;
    const baseKey = normBaseTitleArtist(entry.track);
    if (!baseKey || baseKey.startsWith('::')) continue;
    const fullKey = `${baseKey}::ver=${entry.versionTag}`;
    const list = potentialMap.get(fullKey);
    if (list) list.push(entry);
    else potentialMap.set(fullKey, [entry]);
  }

  const potentialGroups: DuplicateGroup[] = [];
  for (const [key, entries] of potentialMap.entries()) {
    if (entries.length > 1) {
      potentialGroups.push({
        key,
        label: entries[0]!.track?.title || entries[0]!.trackId,
        kind: 'potential',
        entries,
      });
    }
  }

  const exactRemoveCount = exactGroups.reduce((sum, g) => sum + Math.max(0, g.entries.length - 1), 0);
  const potentialCount = potentialGroups.reduce((sum, g) => sum + Math.max(0, g.entries.length - 1), 0);

  return {
    exactGroups,
    potentialGroups,
    exactRemoveCount,
    potentialCount,
  };
}

export function selectDuplicateIndicesToRemove(
  groups: ReadonlyArray<DuplicateGroup>,
  strategy: 'first' | 'last' | 'highest-quality'
): Set<number> {
  const remove = new Set<number>();
  for (const group of groups) {
    if (group.entries.length <= 1) continue;
    let keepEntry = group.entries[0]!;
    if (strategy === 'last') {
      keepEntry = group.entries[group.entries.length - 1]!;
    } else if (strategy === 'highest-quality') {
      let bestScore = trackQualityScore(keepEntry.track);
      for (const e of group.entries.slice(1)) {
        const s = trackQualityScore(e.track);
        if (s > bestScore) {
          bestScore = s;
          keepEntry = e;
        }
      }
    }
    for (const e of group.entries) {
      if (e.index !== keepEntry.index) remove.add(e.index);
    }
  }
  return remove;
}
