import type { AudioTrack } from '../types';

export interface FilenameTemplatePreset {
  id: string;
  label: string;
  template: string;
  example: string;
}

export const FILENAME_TEMPLATE_PRESETS: FilenameTemplatePreset[] = [
  {
    id: 'era-title-version',
    label: '[Era] Title (Version)',
    template: '[{era}] {title} ({version})',
    example: '[GBGR] Lucid Dreams (v2).flac',
  },
  {
    id: 'artist-title-version',
    label: 'Artist - Title (Version)',
    template: '{artist} - {title} ({version})',
    example: 'Juice WRLD - Rental (OG).flac',
  },
  {
    id: 'title-era-bpm-key',
    label: 'Title [Era · BPM · Key]',
    template: '{title} [{era} - {bpm}BPM - {key}]',
    example: '734 [GBGR - 142BPM - F# Minor].mp3',
  },
  {
    id: 'year-era-title',
    label: 'Year - [Era] Title',
    template: '{year} - [{era}] {title}',
    example: '2018 - [DRFL] Flaws And Sins.flac',
  },
  {
    id: 'clean-title',
    label: 'Clean Title Only',
    template: '{title}',
    example: 'Starstruck.mp3',
  },
];

export const AVAILABLE_FILENAME_TOKENS = [
  { token: '{title}', description: 'Track title' },
  { token: '{artist}', description: 'Artist name' },
  { token: '{era}', description: 'Era code (e.g. GBGR, DRFL)' },
  { token: '{version}', description: 'Version label (e.g. v2, OG, Session)' },
  { token: '{year}', description: 'Recorded / release year' },
  { token: '{bpm}', description: 'Tempo BPM' },
  { token: '{key}', description: 'Musical key' },
  { token: '{album}', description: 'Album or project name' },
  { token: '{status}', description: 'Vault status (Released / Leaked / Session)' },
  { token: '{producer}', description: 'Primary producer' },
] as const;

export interface RenamePreviewRow {
  track: AudioTrack;
  currentFileName: string;
  proposedFileName: string;
  extension: string;
  changed: boolean;
  conflict: 'duplicate-target' | 'empty-name' | null;
  hasSidecarLrc: boolean;
}

export function extractFileExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === fileName.length - 1) return '';
  return fileName.slice(dotIdx);
}

/**
 * Sanitizes a single filename stem (without extension) so it is safe on Linux, macOS, and Windows.
 */
export function sanitizeFilenameStem(raw: string): string {
  return raw
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, ' ')
    // Clean empty wrappers left behind when an optional token (like {version} or {era}) was missing
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\{\s*\}/g, '')
    // Clean empty separators inside brackets/parens e.g. "[ - ]" or "( - )"
    .replace(/\[\s*[-·•–—]\s*\]/g, '')
    .replace(/\(\s*[-·•–—]\s*\)/g, '')
    // Clean dangling separators next to closing brackets or start/end
    .replace(/\[\s*[-·•–—]+\s*/g, '[')
    .replace(/\s*[-·•–—]+\s*\]/g, ']')
    .replace(/\(\s*[-·•–—]+\s*/g, '(')
    .replace(/\s*[-·•–—]+\s*\)/g, ')')
    .replace(/\s*-\s*-\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.\-·_]+|[\s.\-·_]+$/g, '')
    .slice(0, 180)
    .trim();
}

export function formatTrackFileName(track: AudioTrack, template: string): string {
  const ext = extractFileExtension(track.fileName || track.filePath);
  const yearMatch = track.recordedDate?.match(/\b(20\d{2})\b/);
  const yearStr = track.year ? String(track.year) : yearMatch ? yearMatch[1] ?? '' : '';
  const statusStr = track.status
    ? track.status.charAt(0).toUpperCase() + track.status.slice(1)
    : '';
  const primaryProducer = track.producers?.[0]?.name ?? '';
  const albumOrProject =
    track.projectName || (track.album && track.album.toLowerCase() !== 'local vault' ? track.album : '');

  const values: Record<string, string> = {
    title: track.title || '',
    artist: track.artist || '',
    era: track.eraCode || '',
    version: track.versionLabel || '',
    year: yearStr,
    bpm: track.bpm ? String(Math.round(track.bpm)) : '',
    key: track.musicalKey || '',
    album: albumOrProject,
    status: statusStr,
    producer: primaryProducer,
  };

  let rendered = template;
  for (const [key, val] of Object.entries(values)) {
    rendered = rendered.replace(new RegExp(`\\{${key}\\}`, 'gi'), val);
  }

  // Strip any leftover token-adjacent empty delimiters like " -  - " or empty "BPM"
  rendered = rendered
    .replace(/\bBPM\b/gi, (m, offset, str) => {
      const before = str.slice(Math.max(0, offset - 3), offset);
      return /\d\s*$/.test(before) ? m : '';
    });

  const cleanStem = sanitizeFilenameStem(rendered);
  if (!cleanStem) return '';
  return `${cleanStem}${ext}`;
}

/**
 * Generates a full preview table for batch renaming with per-folder target collision detection.
 */
export function buildBatchRenamePreview(
  tracks: AudioTrack[],
  template: string,
  allLibraryTracks: AudioTrack[] = tracks
): RenamePreviewRow[] {
  // Track occupied paths in each folder (excluding tracks being renamed away from those paths)
  const selectedIds = new Set(tracks.map((t) => t.id));
  const staticOccupied = new Set<string>();
  for (const t of allLibraryTracks) {
    if (!selectedIds.has(t.id)) {
      staticOccupied.add(`${t.folderPath}/${t.fileName}`.toLowerCase());
    }
  }

  const rows: RenamePreviewRow[] = tracks.map((track) => {
    const ext = extractFileExtension(track.fileName || track.filePath);
    const proposed = formatTrackFileName(track, template);
    return {
      track,
      currentFileName: track.fileName,
      proposedFileName: proposed,
      extension: ext,
      changed: Boolean(proposed) && proposed !== track.fileName,
      conflict: proposed ? null : 'empty-name',
      hasSidecarLrc: Boolean(track.lrcPath),
    };
  });

  // Count proposed target keys per folder to detect intra-batch collisions
  const targetCounts = new Map<string, number>();
  for (const row of rows) {
    if (!row.proposedFileName) continue;
    const key = `${row.track.folderPath}/${row.proposedFileName}`.toLowerCase();
    targetCounts.set(key, (targetCounts.get(key) ?? 0) + 1);
  }

  for (const row of rows) {
    if (row.conflict) continue;
    const key = `${row.track.folderPath}/${row.proposedFileName}`.toLowerCase();
    if ((targetCounts.get(key) ?? 0) > 1 || (row.changed && staticOccupied.has(key))) {
      row.conflict = 'duplicate-target';
    }
  }

  return rows;
}
