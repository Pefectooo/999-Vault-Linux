import type { AudioTrack, LibraryAuditFilter, QualityFilter, SmartPlaylistRules, TrackStatus } from '../types';
import { classifyTrackQuality } from './format';
import { parseMusicalKeyToCamelot } from './harmonicMix';

export interface LibrarySmartFilterState {
  bpmMin: number | null;
  bpmMax: number | null;
  musicalKey: string; // 'ALL' or Camelot code / key string
  quality: QualityFilter;
  audit: LibraryAuditFilter[];
  minRating?: number | null;
  userTag?: string; // 'ALL' or specific tag
}

export const DEFAULT_SMART_FILTER: LibrarySmartFilterState = {
  bpmMin: null,
  bpmMax: null,
  musicalKey: 'ALL',
  quality: 'ALL',
  audit: [],
  minRating: null,
  userTag: 'ALL',
};

export const SUGGESTED_USER_TAGS: string[] = [
  'Grail',
  'OG File',
  'Session',
  'Drive',
  'Late Night',
  'Hype',
  'Sad',
  'Gym',
  'Rare',
  'Favorite Mix',
];

export function normalizeUserTag(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 32);
}

export function mergeUserTags(existing: string[] | undefined, toAdd: string[], toRemove: string[] = []): string[] {
  const removeSet = new Set(toRemove.map((t) => normalizeUserTag(t).toLowerCase()).filter(Boolean));
  const seen = new Set<string>();
  const out: string[] = [];

  for (const tag of [...(existing ?? []), ...toAdd]) {
    const clean = normalizeUserTag(tag);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (removeSet.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function countActiveSmartFilters(filter: LibrarySmartFilterState): number {
  let count = 0;
  if (filter.bpmMin !== null || filter.bpmMax !== null) count++;
  if (filter.musicalKey !== 'ALL' && filter.musicalKey.trim() !== '') count++;
  if (filter.quality !== 'ALL') count++;
  if (typeof filter.minRating === 'number' && filter.minRating > 0) count++;
  if (filter.userTag && filter.userTag !== 'ALL' && filter.userTag.trim() !== '') count++;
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

export function extractUniqueUserTags(tracks: AudioTrack[]): Array<{ tag: string; count: number }> {
  const map = new Map<string, { tag: string; count: number }>();
  for (const t of tracks) {
    for (const raw of t.userTags ?? []) {
      const clean = normalizeUserTag(raw);
      if (!clean) continue;
      const key = clean.toLowerCase();
      const prev = map.get(key);
      if (prev) {
        prev.count++;
      } else {
        map.set(key, { tag: clean, count: 1 });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function filterTracksSmart(
  tracks: AudioTrack[],
  filter: LibrarySmartFilterState,
  stemsTrackPaths?: Set<string>
): AudioTrack[] {
  const targetCam = filter.musicalKey !== 'ALL' ? parseMusicalKeyToCamelot(filter.musicalKey) : null;
  const keyNeedle = filter.musicalKey !== 'ALL' ? filter.musicalKey.trim().toLowerCase() : '';
  const tagNeedle = filter.userTag && filter.userTag !== 'ALL' ? filter.userTag.trim().toLowerCase() : '';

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

    // Minimum star rating
    if (typeof filter.minRating === 'number' && filter.minRating > 0) {
      if ((t.rating ?? 0) < filter.minRating) return false;
    }

    // Custom user tag
    if (tagNeedle) {
      const hasTag = (t.userTags ?? []).some((tag) => tag.toLowerCase() === tagNeedle);
      if (!hasTag) return false;
    }

    // Audit flags (AND logic so user can pinpoint exact combinations)
    for (const flag of filter.audit) {
      if (flag === 'missing-cover') {
        if (t.embeddedCoverKey || t.customCoverKey || t.customCoverUrl) return false;
      } else if (flag === 'missing-lyrics') {
        if (t.hasSyncedLyrics) return false;
      } else if (flag === 'missing-bpm-key') {
        if (t.bpm && t.musicalKey) return false;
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
  if (typeof filter.minRating === 'number' && filter.minRating > 0) rules.minRating = filter.minRating;
  if (filter.userTag && filter.userTag !== 'ALL') rules.userTags = [filter.userTag];
  return rules;
}

export interface BatchTagSpec {
  eraCode?: string | null;
  eraName?: string | null;
  status?: TrackStatus | null;
  statusLabel?: string | null;
  album?: string | null;
  year?: number | null;
  producerName?: string | null;
  rating?: number | null; // undefined = leave untouched, 0 = clear, 1..5 = set
  addUserTags?: string[];
  removeUserTags?: string[];
}

export function buildBatchTagPatch(track: AudioTrack, spec: BatchTagSpec): Partial<AudioTrack> {
  const patch: Partial<AudioTrack> = {};
  if (spec.eraCode !== undefined) {
    patch.eraCode = spec.eraCode;
    if (spec.eraName !== undefined) patch.eraName = spec.eraName;
  }
  if (spec.status !== undefined) {
    patch.status = spec.status;
    if (spec.statusLabel !== undefined) patch.statusLabel = spec.statusLabel;
  }
  if (spec.album !== undefined && spec.album !== null) {
    patch.album = spec.album.trim() || track.album;
    patch.projectName = spec.album.trim() || track.projectName;
  }
  if (spec.year !== undefined) {
    patch.year = spec.year;
  }
  if (spec.producerName !== undefined && spec.producerName !== null && spec.producerName.trim()) {
    const prod = spec.producerName.trim();
    const exists = track.producers.some((p) => p.name.toLowerCase() === prod.toLowerCase());
    if (!exists) {
      patch.producers = [...track.producers, { name: prod }];
    }
  }
  if (spec.rating !== undefined) {
    patch.rating = spec.rating && spec.rating >= 1 && spec.rating <= 5 ? Math.round(spec.rating) : null;
  }
  if ((spec.addUserTags && spec.addUserTags.length > 0) || (spec.removeUserTags && spec.removeUserTags.length > 0)) {
    patch.userTags = mergeUserTags(track.userTags, spec.addUserTags ?? [], spec.removeUserTags ?? []);
  }
  return patch;
}
