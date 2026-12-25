import type { AudioTrack, LibraryAuditFilter, QualityFilter, SmartPlaylistRules, TrackStatus } from '../types';
import { classifyTrackQuality } from './format';
import { parseMusicalKeyToCamelot } from './harmonicMix';

export interface LibrarySmartFilterState {
  bpmMin: number | null;
  bpmMax: number | null;
  musicalKey: string; // 'ALL' or Camelot code / key string
  quality: QualityFilter;
  audit: LibraryAuditFilter[];
}

export const DEFAULT_SMART_FILTER: LibrarySmartFilterState = {
  bpmMin: null,
  bpmMax: null,
  musicalKey: 'ALL',
  quality: 'ALL',
  audit: [],
};

export function countActiveSmartFilters(filter: LibrarySmartFilterState): number {
  let count = 0;
  if (filter.bpmMin !== null || filter.bpmMax !== null) count++;
  if (filter.musicalKey !== 'ALL' && filter.musicalKey.trim() !== '') count++;
  if (filter.quality !== 'ALL') count++;
  count += filter.audit.length;
  return count;
}

export function extractUniqueMusicalKeys(tracks: AudioTrack[]): Array<{ value: string; label: string; count: number }> {
  const map = new Map<string, { value: string; label: string; count: number }>();
  for (const t of tracks) {
    if (!t.musicalKey) continue;
    const cam = parseMusicalKeyToCamelot(t.musicalKey);
    const value = cam ? cam.code : t.musicalKey.trim();
    const label = cam ? `${cam.code} · ${cam.label}` : t.musicalKey.trim();
    const prev = map.get(value);
    if (prev) {
      prev.count++;
    } else {
      map.set(value, { value, label, count: 1 });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function filterTracksSmart(
  tracks: AudioTrack[],
  filter: LibrarySmartFilterState,
  stemsTrackPaths?: Set<string>
): AudioTrack[] {
  const targetCam = filter.musicalKey !== 'ALL' ? parseMusicalKeyToCamelot(filter.musicalKey) : null;
  const keyNeedle = filter.musicalKey !== 'ALL' ? filter.musicalKey.trim().toLowerCase() : '';

  return tracks.filter((t) => {
    // BPM range
    if (filter.bpmMin !== null && Number.isFinite(filter.bpmMin)) {
      if (!t.bpm || t.bpm < filter.bpmMin) return false;
    }
    if (filter.bpmMax !== null && Number.isFinite(filter.bpmMax)) {
      if (!t.bpm || t.bpm > filter.bpmMax) return false;
    }

    // Musical Key / Camelot
    if (keyNeedle) {
      const trackCam = parseMusicalKeyToCamelot(t.musicalKey);
      if (targetCam && trackCam) {
        if (trackCam.code !== targetCam.code) return false;
      } else if (!(t.musicalKey ?? '').toLowerCase().includes(keyNeedle)) {
        return false;
      }
    }

    // Audio quality tier
    if (filter.quality !== 'ALL') {
      const q = classifyTrackQuality(t);
      if (filter.quality === 'lossless' && q.tier !== 'lossless') return false;
      if (filter.quality === '320k' && q.tier !== 'high-320') return false;
      if (filter.quality === 'low' && q.tier !== 'low' && q.tier !== 'standard') return false;
    }

    // Audit flags (AND logic so user can pinpoint exact combinations)
    for (const flag of filter.audit) {
      if (flag === 'missing-cover') {
        if (t.embeddedCoverKey || t.customCoverKey || t.customCoverUrl) return false;
      } else if (flag === 'missing-lyrics') {
        if (t.hasSyncedLyrics) return false;
      } else if (flag === 'untagged') {
        if (t.juicewrldId && t.eraCode) return false;
      } else if (flag === 'has-stems') {
        if (!stemsTrackPaths || !stemsTrackPaths.has(t.filePath)) return false;
      } else if (flag === 'has-cues') {
        if (!Array.isArray(t.cuePoints) || t.cuePoints.length === 0) return false;
      }
    }

    return true;
  });
}

export function buildSmartPlaylistRulesFromFilter(
  filter: LibrarySmartFilterState,
  eraFilter?: string,
  statusFilter?: string
): SmartPlaylistRules {
  const rules: SmartPlaylistRules = {
    sortBy: 'harmonic',
  };
  if (eraFilter && eraFilter !== 'ALL') rules.eras = [eraFilter];
  if (statusFilter && statusFilter !== 'ALL') rules.statuses = [statusFilter as TrackStatus];
  if (filter.bpmMin !== null) rules.bpmMin = filter.bpmMin;
  if (filter.bpmMax !== null) rules.bpmMax = filter.bpmMax;
  if (filter.musicalKey !== 'ALL') rules.musicalKey = filter.musicalKey;
  if (filter.quality === 'lossless') rules.losslessOnly = true;
  return rules;
}
