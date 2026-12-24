import type { AudioTrack, LyricsCacheEntry } from '../types';
import { getNormalizedBaseTitle } from './versionGrouping';
import { extractVersionHint } from './fuzzyMatch';

export interface DuplicateGroup {
  key: string;
  baseTitle: string;
  kind: 'exact-size' | 'near-duplicate';
  tracks: AudioTrack[];
}

export interface UntaggedTrackIssue {
  track: AudioTrack;
  reasons: string[];
}

export interface VaultHealthReport {
  scannedAt: number;
  totalTracks: number;
  duplicateGroups: DuplicateGroup[];
  untaggedTracks: UntaggedTrackIssue[];
  orphanedLyrics: LyricsCacheEntry[];
}

function sanitizeKeyForMatch(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
}

/**
 * Non-destructive Vault Health & Duplicate Auditor:
 * 1. Exact/near duplicates (matching normalized base title + duration within ±2.5s;
 *    distinct explicit version tags like v2 vs Session Edit are only grouped if size & duration match closely).
 * 2. Untagged / missing-metadata tracks (missing juicewrldId, eraCode, or cover art).
 * 3. Orphaned or empty/corrupt .lrc cache entries.
 */
export function scanVaultHealth(
  tracks: AudioTrack[],
  lyricsEntries: LyricsCacheEntry[]
): VaultHealthReport {
  // 1. Group by normalized base title
  const byBase = new Map<string, AudioTrack[]>();
  for (const t of tracks) {
    const base = getNormalizedBaseTitle(t);
    if (!base) continue;
    const arr = byBase.get(base) ?? [];
    arr.push(t);
    byBase.set(base, arr);
  }

  const duplicateGroups: DuplicateGroup[] = [];
  for (const [baseTitle, group] of byBase.entries()) {
    if (group.length < 2) continue;
    // Cluster pairs within ±2.5s duration
    const visited = new Set<string>();
    for (let i = 0; i < group.length; i++) {
      const a = group[i]!;
      if (visited.has(a.id)) continue;
      const cluster: AudioTrack[] = [a];
      const hintA = extractVersionHint(`${a.title} ${a.fileName}`);

      for (let j = i + 1; j < group.length; j++) {
        const b = group[j]!;
        if (visited.has(b.id)) continue;
        const durDiff = Math.abs((a.duration || 0) - (b.duration || 0));
        const exactSize = a.fileSize > 0 && a.fileSize === b.fileSize;
        const hintB = extractVersionHint(`${b.title} ${b.fileName}`);

        if (exactSize && durDiff <= 1.0) {
          cluster.push(b);
        } else if (durDiff <= 2.5 && (!hintA || !hintB || hintA === hintB)) {
          cluster.push(b);
        }
      }

      if (cluster.length >= 2) {
        for (const item of cluster) visited.add(item.id);
        const allSameSize = cluster.every((c) => c.fileSize > 0 && c.fileSize === cluster[0]!.fileSize);
        duplicateGroups.push({
          key: `${baseTitle}:${cluster[0]!.id}`,
          baseTitle: cluster[0]!.title,
          kind: allSameSize ? 'exact-size' : 'near-duplicate',
          tracks: cluster,
        });
      }
    }
  }

  // 2. Untagged / missing cover art
  const untaggedTracks: UntaggedTrackIssue[] = [];
  for (const t of tracks) {
    const reasons: string[] = [];
    if (!t.juicewrldId) reasons.push('No juicewrld.io match');
    if (!t.eraCode) reasons.push('Missing era');
    if (!t.embeddedCoverKey && !t.customCoverKey && !t.customCoverUrl) reasons.push('No cover art');
    if (reasons.length > 0) {
      untaggedTracks.push({ track: t, reasons });
    }
  }

  // 3. Orphaned or empty .lrc cache entries
  const validTrackKeys = new Set(tracks.map((t) => sanitizeKeyForMatch(t.id)));
  const orphanedLyrics = lyricsEntries.filter((entry) => {
    const normalized = entry.key.replace(/\.lrc$/i, '');
    return entry.empty || !validTrackKeys.has(normalized);
  });

  return {
    scannedAt: Date.now(),
    totalTracks: tracks.length,
    duplicateGroups,
    untaggedTracks,
    orphanedLyrics,
  };
}
