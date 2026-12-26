import type { AudioTrack, PlaylistSortBy } from '../types';

export interface PlaylistTrackEntry {
  track: AudioTrack;
  plIndex: number;
}

/**
 * Pure comparator for sorting playlist entries according to a playlist's remembered sort
 * preference while preserving original `plIndex` for custom order and context menus.
 */
export function sortPlaylistEntries(
  entries: PlaylistTrackEntry[],
  sortBy: PlaylistSortBy = 'custom',
  sortDir: 'asc' | 'desc' = 'asc'
): PlaylistTrackEntry[] {
  if (sortBy === 'custom') {
    return sortDir === 'desc' ? [...entries].reverse() : entries;
  }

  const mult = sortDir === 'desc' ? -1 : 1;
  return [...entries].sort((a, b) => {
    const ta = a.track;
    const tb = b.track;
    let cmp = 0;

    switch (sortBy) {
      case 'title':
        cmp = ta.title.localeCompare(tb.title, undefined, { sensitivity: 'base' });
        break;
      case 'artist':
        cmp = ta.artist.localeCompare(tb.artist, undefined, { sensitivity: 'base' });
        break;
      case 'era':
        cmp = (ta.eraCode || 'ZZZ').localeCompare(tb.eraCode || 'ZZZ', undefined, { sensitivity: 'base' });
        break;
      case 'bpm':
        cmp = (ta.bpm ?? 0) - (tb.bpm ?? 0);
        break;
      case 'duration':
        cmp = (ta.duration || 0) - (tb.duration || 0);
        break;
      case 'addedAt':
        cmp = (ta.addedAt || 0) - (tb.addedAt || 0);
        break;
      case 'rating':
        cmp = (ta.rating ?? 0) - (tb.rating ?? 0);
        break;
      default:
        cmp = a.plIndex - b.plIndex;
        break;
    }

    if (cmp !== 0) return cmp * mult;
    return a.plIndex - b.plIndex;
  });
}

export function sortPlaylistTracks(
  tracks: AudioTrack[],
  sortBy: PlaylistSortBy = 'custom',
  sortDir: 'asc' | 'desc' = 'asc'
): AudioTrack[] {
  return sortPlaylistEntries(
    tracks.map((track, plIndex) => ({ track, plIndex })),
    sortBy,
    sortDir
  ).map((e) => e.track);
}
