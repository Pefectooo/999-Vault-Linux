import type { AudioDeviceProfile, AudioTrack, Playlist, RadioStation } from '../types';

export interface VaultBackupBundle {
  app: string;
  version: number;
  exportedAt: number;
  stores: Record<string, unknown>;
  lyrics?: Record<string, string>;
}

export interface VaultBackupPreview {
  valid: boolean;
  error?: string;
  app?: string;
  version?: number;
  exportedAt: number | null;
  trackCount: number;
  favoriteCount: number;
  cuePointCount: number;
  chapterCount: number;
  playlistCount: number;
  radioCount: number;
  lyricsCount: number;
  deviceProfileCount: number;
  hasStats: boolean;
  hasSettings: boolean;
  hasXpProfile: boolean;
  bundle?: VaultBackupBundle;
}

export function inspectBackupBundle(raw: unknown): VaultBackupPreview {
  if (!raw || typeof raw !== 'object') {
    return {
      valid: false,
      error: 'Selected file is not a valid JSON object.',
      exportedAt: null,
      trackCount: 0,
      favoriteCount: 0,
      cuePointCount: 0,
      chapterCount: 0,
      playlistCount: 0,
      radioCount: 0,
      lyricsCount: 0,
      deviceProfileCount: 0,
      hasStats: false,
      hasSettings: false,
      hasXpProfile: false,
    };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.app !== '999-vault-linux' || !obj.stores || typeof obj.stores !== 'object') {
    return {
      valid: false,
      error: 'File is not from 999 Vault Linux or is missing the "stores" section.',
      exportedAt: null,
      trackCount: 0,
      favoriteCount: 0,
      cuePointCount: 0,
      chapterCount: 0,
      playlistCount: 0,
      radioCount: 0,
      lyricsCount: 0,
      deviceProfileCount: 0,
      hasStats: false,
      hasSettings: false,
      hasXpProfile: false,
    };
  }

  const stores = obj.stores as Record<string, unknown>;
  const lib = (stores.library ?? {}) as { tracks?: AudioTrack[] };
  const tracks = Array.isArray(lib.tracks) ? lib.tracks : [];
  const favoriteCount = tracks.filter((t) => Boolean(t?.isFavorite)).length;
  const cuePointCount = tracks.reduce((sum, t) => sum + (Array.isArray(t?.cuePoints) ? t.cuePoints.length : 0), 0);
  const chapterCount = tracks.reduce((sum, t) => sum + (Array.isArray(t?.chapters) ? t.chapters.length : 0), 0);

  const playlistsStore = stores.playlists as { playlists?: Playlist[] } | Playlist[] | undefined;
  const playlists = Array.isArray(playlistsStore)
    ? playlistsStore
    : Array.isArray(playlistsStore?.playlists)
      ? playlistsStore.playlists
      : [];

  const radiosStore = stores.radios as { stations?: RadioStation[]; customStations?: RadioStation[] } | undefined;
  const radioCount =
    (Array.isArray(radiosStore?.stations) ? radiosStore.stations.length : 0) +
    (Array.isArray(radiosStore?.customStations) ? radiosStore.customStations.length : 0);

  const settingsStore = (stores.settings ?? {}) as { eq?: { deviceProfiles?: AudioDeviceProfile[] } };
  const deviceProfileCount = Array.isArray(settingsStore.eq?.deviceProfiles)
    ? settingsStore.eq.deviceProfiles.length
    : 0;

  const lyrics = obj.lyrics && typeof obj.lyrics === 'object' ? (obj.lyrics as Record<string, string>) : {};
  const lyricsCount = Object.keys(lyrics).length;

  const bundle: VaultBackupBundle = {
    app: '999-vault-linux',
    version: typeof obj.version === 'number' ? obj.version : 1,
    exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
    stores,
    lyrics,
  };

  return {
    valid: true,
    app: bundle.app,
    version: bundle.version,
    exportedAt: bundle.exportedAt,
    trackCount: tracks.length,
    favoriteCount,
    cuePointCount,
    chapterCount,
    playlistCount: playlists.length,
    radioCount,
    lyricsCount,
    deviceProfileCount,
    hasStats: Boolean(stores.stats && typeof stores.stats === 'object'),
    hasSettings: Boolean(stores.settings && typeof stores.settings === 'object'),
    hasXpProfile: Boolean(stores['xp-profile'] && typeof stores['xp-profile'] === 'object'),
    bundle,
  };
}

function mergeTrackUserMetadata(local: AudioTrack, incoming: AudioTrack): AudioTrack {
  const mergedCuesMap = new Map<number, NonNullable<AudioTrack['cuePoints']>[number]>();
  for (const c of incoming.cuePoints ?? []) mergedCuesMap.set(c.slot, c);
  for (const c of local.cuePoints ?? []) mergedCuesMap.set(c.slot, c);

  const chapterIds = new Set((local.chapters ?? []).map((c) => c.id));
  const mergedChapters = [
    ...(local.chapters ?? []),
    ...(incoming.chapters ?? []).filter((c) => !chapterIds.has(c.id)),
  ].sort((a, b) => a.timeSec - b.timeSec);

  const noteIds = new Set((local.timestampNotes ?? []).map((n) => n.id));
  const mergedNotes = [
    ...(local.timestampNotes ?? []),
    ...(incoming.timestampNotes ?? []).filter((n) => !noteIds.has(n.id)),
  ].sort((a, b) => a.timeSec - b.timeSec);

  const snippetIds = new Set((local.customSnippets ?? []).map((s) => s.id));
  const mergedSnippets = [
    ...(local.customSnippets ?? []),
    ...(incoming.customSnippets ?? []).filter((s) => !snippetIds.has(s.id)),
  ];

  const tagMap = new Map<string, string>();
  for (const tag of [...(incoming.userTags ?? []), ...(local.userTags ?? [])]) {
    const clean = tag.trim();
    if (clean) tagMap.set(clean.toLowerCase(), clean);
  }
  const mergedRating = Math.max(local.rating ?? 0, incoming.rating ?? 0) || null;

  return {
    ...local,
    isFavorite: Boolean(local.isFavorite || incoming.isFavorite),
    playCount: Math.max(local.playCount ?? 0, incoming.playCount ?? 0),
    lastPlayedAt: Math.max(local.lastPlayedAt ?? 0, incoming.lastPlayedAt ?? 0) || null,
    syncOffsetMs: local.syncOffsetMs ?? incoming.syncOffsetMs,
    bpm: local.bpm ?? incoming.bpm,
    musicalKey: local.musicalKey ?? incoming.musicalKey,
    analyzedAt: Math.max(local.analyzedAt ?? 0, incoming.analyzedAt ?? 0) || null,
    rating: mergedRating,
    userTags: Array.from(tagMap.values()),
    eraName: local.eraName ?? incoming.eraName,
    eraCode: local.eraCode ?? incoming.eraCode,
    status: local.status ?? incoming.status,
    customCoverKey: local.customCoverKey ?? incoming.customCoverKey,
    customCoverUrl: local.customCoverUrl ?? incoming.customCoverUrl,
    cuePoints: Array.from(mergedCuesMap.values()).sort((a, b) => a.slot - b.slot),
    chapters: mergedChapters,
    timestampNotes: mergedNotes,
    customSnippets: mergedSnippets,
  };
}

/**
 * Non-destructively merges an incoming Vault backup bundle into current local stores.
 * Preserves local folders/tracks while combining favorites, cue points, chapters, playlists,
 * custom EQ device profiles, and listening stats.
 */
export function mergeBackupBundle(
  currentStores: Record<string, unknown>,
  incoming: VaultBackupBundle
): VaultBackupBundle {
  const mergedStores: Record<string, unknown> = { ...currentStores };

  // 1. Merge Library (match by id or filePath)
  const curLib = (currentStores.library ?? {}) as { folders?: string[]; tracks?: AudioTrack[] };
  const incLib = (incoming.stores.library ?? {}) as { folders?: string[]; tracks?: AudioTrack[] };
  const mergedFolders = Array.from(new Set([...(curLib.folders ?? []), ...(incLib.folders ?? [])]));
  const incById = new Map<string, AudioTrack>();
  const incByPath = new Map<string, AudioTrack>();
  for (const t of incLib.tracks ?? []) {
    if (t?.id) incById.set(t.id, t);
    if (t?.filePath) incByPath.set(t.filePath, t);
  }
  const seenIds = new Set<string>();
  const mergedTracks: AudioTrack[] = (curLib.tracks ?? []).map((local) => {
    seenIds.add(local.id);
    const match = incById.get(local.id) ?? incByPath.get(local.filePath);
    return match ? mergeTrackUserMetadata(local, match) : local;
  });
  for (const t of incLib.tracks ?? []) {
    if (t?.id && !seenIds.has(t.id) && !mergedTracks.some((x) => x.filePath === t.filePath)) {
      mergedTracks.push(t);
    }
  }
  mergedStores.library = { folders: mergedFolders, tracks: mergedTracks };

  // 2. Merge Playlists (by id, union trackIds — supports both Playlist[] and { playlists: Playlist[] })
  const curPlRaw = currentStores.playlists as Playlist[] | { playlists?: Playlist[] } | undefined;
  const incPlRaw = incoming.stores.playlists as Playlist[] | { playlists?: Playlist[] } | undefined;
  if (curPlRaw || incPlRaw) {
    const curList = Array.isArray(curPlRaw) ? curPlRaw : Array.isArray(curPlRaw?.playlists) ? curPlRaw.playlists : [];
    const incList = Array.isArray(incPlRaw) ? incPlRaw : Array.isArray(incPlRaw?.playlists) ? incPlRaw.playlists : [];
    const byId = new Map<string, Playlist>();
    for (const p of curList) byId.set(p.id, p);
    for (const p of incList) {
      const existing = byId.get(p.id);
      if (!existing) {
        byId.set(p.id, p);
      } else {
        byId.set(p.id, {
          ...existing,
          trackIds: Array.from(new Set([...existing.trackIds, ...p.trackIds])),
          updatedAt: Math.max(existing.updatedAt, p.updatedAt),
        });
      }
    }
    const mergedList = Array.from(byId.values());
    mergedStores.playlists = Array.isArray(curPlRaw) || Array.isArray(incPlRaw)
      ? mergedList
      : { ...(curPlRaw ?? {}), playlists: mergedList };
  }

  // 3. Merge Settings (keep current preferences, union EQ customPresets & deviceProfiles,
  //    merge nested settings.theme / settings.karaoke with backward-compatible fallback for legacy top-level keys)
  const isPlainObject = (val: unknown): val is Record<string, unknown> =>
    Boolean(val && typeof val === 'object' && !Array.isArray(val));

  const curSet = isPlainObject(currentStores.settings) ? currentStores.settings : {};
  const incSet = isPlainObject(incoming.stores.settings) ? incoming.stores.settings : {};
  const curEq = isPlainObject(curSet.eq) ? curSet.eq : {};
  const incEq = isPlainObject(incSet.eq) ? incSet.eq : {};
  const curDevices = Array.isArray(curEq.deviceProfiles) ? (curEq.deviceProfiles as AudioDeviceProfile[]) : [];
  const incDevices = Array.isArray(incEq.deviceProfiles) ? (incEq.deviceProfiles as AudioDeviceProfile[]) : [];
  const devMap = new Map<string, AudioDeviceProfile>();
  for (const d of incDevices) devMap.set(d.deviceId, d);
  for (const d of curDevices) devMap.set(d.deviceId, d);

  const curPresets = Array.isArray(curEq.customPresets) ? (curEq.customPresets as Array<{ id: string }>) : [];
  const incPresets = Array.isArray(incEq.customPresets) ? (incEq.customPresets as Array<{ id: string }>) : [];
  const presetMap = new Map<string, { id: string }>();
  for (const p of incPresets) presetMap.set(p.id, p);
  for (const p of curPresets) presetMap.set(p.id, p);

  const curTheme = isPlainObject(curSet.theme)
    ? curSet.theme
    : isPlainObject(currentStores.theme)
      ? currentStores.theme
      : null;
  const incTheme = isPlainObject(incSet.theme)
    ? incSet.theme
    : isPlainObject(incoming.stores.theme)
      ? incoming.stores.theme
      : null;

  const curKaraoke = isPlainObject(curSet.karaoke)
    ? curSet.karaoke
    : isPlainObject(currentStores.karaoke)
      ? currentStores.karaoke
      : null;
  const incKaraoke = isPlainObject(incSet.karaoke)
    ? incSet.karaoke
    : isPlainObject(incoming.stores.karaoke)
      ? incoming.stores.karaoke
      : null;

  const mergedSettings: Record<string, unknown> = {
    ...incSet,
    ...curSet,
    eq: {
      ...incEq,
      ...curEq,
      customPresets: Array.from(presetMap.values()),
      deviceProfiles: Array.from(devMap.values()),
    },
  };
  if (curTheme || incTheme) {
    mergedSettings.theme = { ...(incTheme ?? {}), ...(curTheme ?? {}) };
  }
  if (curKaraoke || incKaraoke) {
    mergedSettings.karaoke = { ...(incKaraoke ?? {}), ...(curKaraoke ?? {}) };
  }
  mergedStores.settings = mergedSettings;
  delete mergedStores.theme;
  delete mergedStores.karaoke;

  // 4. Keep stats if missing locally, otherwise preserve local stats
  if (!currentStores.stats && incoming.stores.stats) {
    mergedStores.stats = incoming.stores.stats;
  }

  // 5. Merge custom radios if present
  if (!currentStores.radios && incoming.stores.radios) {
    mergedStores.radios = incoming.stores.radios;
  }

  // 6. Preserve games and pins if missing locally
  if (!currentStores.games && incoming.stores.games) {
    mergedStores.games = incoming.stores.games;
  }
  if (!currentStores.pins && incoming.stores.pins) {
    mergedStores.pins = incoming.stores.pins;
  }

  // 7. Preserve or non-destructively merge xp-profile (safe when older backups omit it)
  const curXp = isPlainObject(currentStores['xp-profile']) ? currentStores['xp-profile'] : null;
  const incXp = isPlainObject(incoming.stores['xp-profile']) ? incoming.stores['xp-profile'] : null;
  if (curXp && incXp) {
    const curClaimed = isPlainObject(curXp.claimedQuestIds) ? curXp.claimedQuestIds : {};
    const incClaimed = isPlainObject(incXp.claimedQuestIds) ? incXp.claimedQuestIds : {};
    mergedStores['xp-profile'] = {
      ...incXp,
      ...curXp,
      claimedQuestIds: { ...incClaimed, ...curClaimed },
    };
  } else if (!curXp && incXp) {
    mergedStores['xp-profile'] = incXp;
  }

  return {
    app: '999-vault-linux',
    version: incoming.version,
    exportedAt: Date.now(),
    stores: mergedStores,
    lyrics: incoming.lyrics ?? {},
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Returns true if the Vault backup is overdue according to the user's reminder interval.
 */
export function isBackupOverdue(
  lastBackupAt: number | null,
  reminderDays: number,
  nowMs = Date.now()
): boolean {
  if (!reminderDays || reminderDays <= 0) return false;
  if (!lastBackupAt || lastBackupAt <= 0) return true;
  return nowMs - lastBackupAt >= reminderDays * DAY_MS;
}

/**
 * Human-readable age string for the last completed Vault backup.
 */
export function formatBackupAge(lastBackupAt: number | null, nowMs = Date.now()): string {
  if (!lastBackupAt || lastBackupAt <= 0) return 'Never backed up';
  const diffMs = Math.max(0, nowMs - lastBackupAt);
  const days = Math.floor(diffMs / DAY_MS);
  if (days === 0) return 'Backed up today';
  if (days === 1) return 'Backed up 1 day ago';
  return `Backed up ${days} days ago`;
}

