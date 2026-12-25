import { useEffect, useRef, useState } from 'react';
import { vaultApi } from '../utils/vaultBridge';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import {
  buildCatalogMatchIndex,
  fetchAllCatalogSongsCached,
  fetchJuiceWrldCovers,
  fetchJuiceWrldEraCover,
  matchTrackInCatalogIndex,
  type CatalogMatchIndex,
} from '../api/juicewrldApi';
import { getEffectiveCoverKey, getEffectiveCoverUrl } from '../utils/format';
import { findActiveLyricState } from '../utils/lrcParser';
import { ERA_STATIONS } from '../constants/eras';
import type { AudioTrack, MiniPlayerState } from '../types';

interface DiscordResolvedMeta {
  trackId: string;
  coverUrl: string | null;
  eraCode: string | null;
  songUrl: string | null;
  projectName: string | null;
}

const discordMetaCache = new Map<string, DiscordResolvedMeta>();
let sharedCatalogIndexPromise: Promise<CatalogMatchIndex | null> | null = null;
const eraCoverCache = new Map<string, string | null>();

function toPublicHttpsUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const full = trimmed.startsWith('/') ? `https://juicewrld.io${trimmed}` : trimmed;
  if (!/^https:\/\//i.test(full) || full.length > 256) return null;
  return full;
}

function pickLocalHttpsCover(track: AudioTrack | undefined): string | null {
  if (!track) return null;
  const custom = toPublicHttpsUrl(track.customCoverUrl);
  if (custom) return custom;
  for (const c of track.coverCandidates ?? []) {
    const candidate = toPublicHttpsUrl(c?.url);
    if (candidate) return candidate;
  }
  return null;
}

async function getSharedCatalogIndex(): Promise<CatalogMatchIndex | null> {
  if (!sharedCatalogIndexPromise) {
    sharedCatalogIndexPromise = fetchAllCatalogSongsCached()
      .then((songs) => (songs.length > 0 ? buildCatalogMatchIndex(songs) : null))
      .catch(() => null);
  }
  return sharedCatalogIndexPromise;
}

async function getCachedEraCover(eraCode: string): Promise<string | null> {
  const key = eraCode.trim().toUpperCase();
  if (!key) return null;
  if (eraCoverCache.has(key)) return eraCoverCache.get(key) ?? null;
  try {
    const cov = await fetchJuiceWrldEraCover(key);
    const url = toPublicHttpsUrl(cov?.url);
    eraCoverCache.set(key, url);
    return url;
  } catch {
    eraCoverCache.set(key, null);
    return null;
  }
}

async function resolveDiscordTrackMeta(track: AudioTrack): Promise<DiscordResolvedMeta> {
  const cached = discordMetaCache.get(track.id);
  if (cached) return cached;

  let coverUrl = pickLocalHttpsCover(track);
  let eraCode = track.eraCode ?? null;
  let songUrl = toPublicHttpsUrl(track.juicewrldUrl);
  let projectName = track.projectName ?? null;
  let matchedSongId = track.juicewrldId ?? null;

  if (!coverUrl || !eraCode || !songUrl) {
    const index = await getSharedCatalogIndex();
    if (index) {
      const matched = matchTrackInCatalogIndex(track, index);
      if (matched) {
        matchedSongId = matchedSongId || matched.hit.id;
        coverUrl = coverUrl || toPublicHttpsUrl(matched.hit.cover);
        eraCode = eraCode || matched.hit.era || null;
        songUrl = songUrl || toPublicHttpsUrl(matched.hit.url);
        projectName = projectName || matched.hit.project || null;
      }
    }
  }

  if (!coverUrl && matchedSongId) {
    try {
      const covers = await fetchJuiceWrldCovers(matchedSongId);
      const preferred = covers.find((c) => c.official) ?? covers[0];
      coverUrl = toPublicHttpsUrl(preferred?.url);
    } catch {
      // ignore cover lookup failure
    }
  }

  if (!coverUrl) {
    coverUrl = await getCachedEraCover(eraCode || 'JW999');
  }
  if (!coverUrl && eraCode && eraCode.toUpperCase() !== 'JW999') {
    coverUrl = await getCachedEraCover('JW999');
  }

  const resolved: DiscordResolvedMeta = {
    trackId: track.id,
    coverUrl,
    eraCode,
    songUrl,
    projectName,
  };
  if (discordMetaCache.size > 250) {
    const firstKey = discordMetaCache.keys().next().value;
    if (firstKey) discordMetaCache.delete(firstKey);
  }
  discordMetaCache.set(track.id, resolved);
  return resolved;
}

export function useMprisSync(): void {
  const lastSyncRef = useRef(0);

  useEffect(() => {
    const unsubMpris = vaultApi.mpris.onCommand((raw) => {
      const cmd = raw as {
        type: string;
        offsetSeconds?: number;
        positionSeconds?: number;
        volume?: number;
        shuffle?: boolean;
        loopStatus?: 'None' | 'Playlist' | 'Track';
        rate?: number;
      };
      const player = usePlayerStore.getState();
      switch (cmd.type) {
        case 'play': void player.play(); break;
        case 'pause': player.pause(); break;
        case 'playPause': void player.togglePlayPause(); break;
        case 'stop': player.stop(); break;
        case 'next': void player.next(); break;
        case 'previous': void player.previous(); break;
        case 'seek': player.seek(player.currentTime + (cmd.offsetSeconds ?? 0)); break;
        case 'setPosition': player.seek(cmd.positionSeconds ?? 0); break;
        case 'setVolume': if (typeof cmd.volume === 'number') player.setVolume(cmd.volume); break;
        case 'setShuffle': if (typeof cmd.shuffle === 'boolean') player.setShuffle(cmd.shuffle); break;
        case 'setLoopStatus':
          player.setRepeat(cmd.loopStatus === 'Track' ? 'one' : cmd.loopStatus === 'Playlist' ? 'all' : 'off');
          break;
        case 'setRate':
          if (typeof cmd.rate === 'number') player.setSlowedReverb({ enabled: cmd.rate !== 1, speed: cmd.rate });
          break;
      }
    });

    const unsubMini = vaultApi.mini.onCommand((raw) => {
      const cmd = raw as { type: string; value?: number };
      const player = usePlayerStore.getState();
      if (cmd.type === 'playPause') void player.togglePlayPause();
      else if (cmd.type === 'next') void player.next();
      else if (cmd.type === 'prev') void player.previous();
      else if (cmd.type === 'seek' && typeof cmd.value === 'number') player.seek(cmd.value);
      else if (cmd.type === 'toggleSlowed') player.toggleSlowedReverb();
      else if (cmd.type === 'toggleStopAfter') player.toggleStopAfterCurrentTrack();
      else if (cmd.type === 'openKaraoke') useUIStore.getState().setKaraokeOpen(true);
      else if (cmd.type === 'setRating' && typeof cmd.value === 'number' && player.currentTrackId) {
        const lib = useLibraryStore.getState();
        const curr = lib.tracks.find((t) => t.id === player.currentTrackId);
        const nextVal = curr?.rating === cmd.value ? null : cmd.value;
        void lib.setTrackRating(player.currentTrackId, nextVal);
      } else if (cmd.type === 'cycleStemsMode' && player.currentTrackId) {
        const curr = useLibraryStore.getState().tracks.find((t) => t.id === player.currentTrackId);
        if (!curr) return;
        const stems = useStemsStore.getState();
        if (stems.stemsActive && stems.activeTrackId === curr.id) {
          const nextMode =
            stems.mode === 'full' ? 'acapella' : stems.mode === 'acapella' ? 'instrumental' : 'full';
          stems.setMode(nextMode);
        } else {
          const cached = stems.readyByTrackId[curr.id];
          if (cached) {
            void stems.activateCachedForTrack(curr.id, cached, 'acapella');
          } else {
            void stems.checkTrackCached(curr).then((found) => {
              if (found) {
                void useStemsStore.getState().activateCachedForTrack(curr.id, found, 'acapella');
              } else {
                const st = useStemsStore.getState();
                if (st.status?.installed && (st.status.downloadedModels?.length ?? 0) > 0) {
                  void st.separateAndActivateTrack(curr, 'acapella');
                } else {
                  useUIStore
                    .getState()
                    .pushToast('AI Stems Not Ready', 'Install AI Stems in Stems Vault to isolate vocals & beats.', 'info');
                }
              }
            });
          }
        }
      }
    });

    const unsubMiniClose = vaultApi.mini.onClosed(() => {
      useUIStore.getState().setMiniPlayerOpen(false);
    });

    return () => {
      unsubMpris();
      unsubMini();
      unsubMiniClose();
    };
  }, []);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const queueIds = usePlayerStore((s) => s.queueIds);
  const slowedReverb = usePlayerStore((s) => s.slowedReverb);
  const stopAfterCurrentTrack = usePlayerStore((s) => s.stopAfterCurrentTrack);
  const currentLyrics = usePlayerStore((s) => s.currentLyrics);
  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const discordEnabled = useSettingsStore((s) => s.discordEnabled);
  const discordClientId = useSettingsStore((s) => s.discordClientId);
  const discordConnected = useSettingsStore((s) => s.discordStatus.connected);
  const desktopNotifications = useSettingsStore((s) => s.desktopNotifications);
  const stemsActive = useStemsStore((s) => s.stemsActive);
  const stemsTrackId = useStemsStore((s) => s.activeTrackId);
  const stemMode = useStemsStore((s) => s.mode);
  const stemVocalLevel = useStemsStore((s) => s.vocalLevel);
  const stemsReadyForTrack = useStemsStore((s) => (currentTrackId ? Boolean(s.readyByTrackId[currentTrackId]) : false));
  const accent = useThemeStore((s) => s.getEffectiveTokens().accent);
  const prevNotifiedTrackIdRef = useRef<string | null>(null);
  const [resolvedDiscordMeta, setResolvedDiscordMeta] = useState<DiscordResolvedMeta | null>(null);

  useEffect(() => {
    if (!discordEnabled || !track) {
      setResolvedDiscordMeta(null);
      return;
    }
    let cancelled = false;
    const immediateCover = pickLocalHttpsCover(track);
    if (immediateCover && track.eraCode && track.juicewrldUrl) {
      setResolvedDiscordMeta({
        trackId: track.id,
        coverUrl: immediateCover,
        eraCode: track.eraCode,
        songUrl: toPublicHttpsUrl(track.juicewrldUrl),
        projectName: track.projectName ?? null,
      });
      return;
    }

    void resolveDiscordTrackMeta(track).then((meta) => {
      if (!cancelled) {
        setResolvedDiscordMeta(meta);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    discordEnabled,
    track?.id,
    track?.customCoverUrl,
    track?.coverCandidates?.length,
    track?.eraCode,
    track?.juicewrldId,
    track?.juicewrldUrl,
  ]);

  useEffect(() => {
    if (!track) {
      prevNotifiedTrackIdRef.current = null;
      return;
    }
    if (isPlaying && track.id !== prevNotifiedTrackIdRef.current) {
      prevNotifiedTrackIdRef.current = track.id;
      if (desktopNotifications) {
        void vaultApi.notifications.showTrackChange({
          title: track.title,
          artist: track.artist,
          era: track.eraName || track.eraCode,
          artCacheKey: getEffectiveCoverKey(track),
        });
      }
    }
  }, [track, isPlaying, desktopNotifications]);

  const lastDiscordImmediateKeyRef = useRef<string>('');
  const lastDiscordSyncRef = useRef<{ atMs: number; posSec: number; speed: number; isPlaying: boolean }>({
    atMs: 0,
    posSec: 0,
    speed: 1,
    isPlaying: false,
  });

  useEffect(() => {
    const now = Date.now();
    // Push track/playstate immediately; throttle time ticks cleanly
    const lyricState =
      currentLyrics && currentLyrics.lines.length > 0
        ? findActiveLyricState(currentLyrics.lines, currentTime * 1000)
        : null;
    const activeLyric =
      lyricState && lyricState.lineIndex >= 0
        ? currentLyrics?.lines[lyricState.lineIndex]?.text ?? ''
        : '';
    const nextLyric =
      lyricState && lyricState.lineIndex >= 0
        ? currentLyrics?.lines[lyricState.lineIndex + 1]?.text ?? ''
        : currentLyrics?.lines[0]?.text ?? '';

    const isTrackUsingStems = Boolean(stemsActive && track && stemsTrackId === track.id);

    const miniState: MiniPlayerState = {
      trackId: track?.id ?? null,
      title: track?.title ?? 'Nothing Playing',
      artist: track?.artist ?? '999 Vault',
      eraCode: track?.eraCode ?? null,
      coverUrl: track ? getEffectiveCoverUrl(track) : null,
      isPlaying,
      currentTime,
      duration,
      activeLyric,
      nextLyric,
      slowedReverb: slowedReverb.enabled,
      speed: slowedReverb.speed,
      accent,
      rating: track?.rating ?? null,
      stemsMode: isTrackUsingStems ? stemMode : 'full',
      stemsActive: isTrackUsingStems,
      stemsAvailable: stemsReadyForTrack || isTrackUsingStems,
      stopAfterTrack: stopAfterCurrentTrack,
    };
    vaultApi.mini.syncState(miniState);

    const activeMeta = resolvedDiscordMeta && resolvedDiscordMeta.trackId === track?.id ? resolvedDiscordMeta : null;
    const remoteCover = pickLocalHttpsCover(track) ?? activeMeta?.coverUrl ?? null;
    const resolvedEraCode = track?.eraCode ?? activeMeta?.eraCode ?? null;
    const eraStation = resolvedEraCode
      ? ERA_STATIONS.find((e) => e.eraCode?.toUpperCase() === resolvedEraCode.toUpperCase())
      : undefined;
    const resolvedEraName =
      track?.eraName ??
      (eraStation ? eraStation.name.replace(/\s*\([^)]+\)\s*$/, '').trim() : null);
    const resolvedSongUrl = toPublicHttpsUrl(track?.juicewrldUrl) ?? activeMeta?.songUrl ?? null;
    const resolvedAlbum =
      track?.projectName ||
      activeMeta?.projectName ||
      (track?.album && track.album.toLowerCase() !== 'local vault' ? track.album : null);

    const effectiveSpeed = slowedReverb.enabled ? Math.max(0.25, slowedReverb.speed) : 1;
    const discordMixMode = isTrackUsingStems ? stemMode : 'full';
    const discordVocalLevel =
      isTrackUsingStems && stemMode === 'custom'
        ? Math.round(Math.max(0, Math.min(1, stemVocalLevel)) * 20) / 20
        : null;
    const discordImmediateKey = [
      discordEnabled ? 1 : 0,
      discordConnected ? 1 : 0,
      discordClientId.trim(),
      track?.id ?? '',
      isPlaying ? 1 : 0,
      slowedReverb.enabled ? 1 : 0,
      effectiveSpeed.toFixed(2),
      discordMixMode,
      discordVocalLevel ?? '',
      remoteCover ?? '',
      resolvedEraCode ?? '',
      resolvedEraName ?? '',
      resolvedSongUrl ?? '',
    ].join('|');

    const discordImmediateChanged = discordImmediateKey !== lastDiscordImmediateKeyRef.current;
    const lastSync = lastDiscordSyncRef.current;
    const expectedPos = lastSync.isPlaying
      ? lastSync.posSec + ((now - lastSync.atMs) / 1000) * lastSync.speed
      : lastSync.posSec;
    const seekDetected = Boolean(track) && Math.abs(currentTime - expectedPos) > 2.5;
    const periodicHeartbeat = now - lastSync.atMs >= 60_000;

    if (discordImmediateChanged || seekDetected || periodicHeartbeat) {
      lastDiscordImmediateKeyRef.current = discordImmediateKey;
      lastDiscordSyncRef.current = {
        atMs: now,
        posSec: currentTime,
        speed: effectiveSpeed,
        isPlaying,
      };

      const yearMatch = track?.recordedDate?.match(/\b(20\d{2})\b/);
      const recordedYear = yearMatch ? Number(yearMatch[1]) : track?.year ?? null;

      void vaultApi.discord
        .update({
          enabled: discordEnabled,
          clientId: discordClientId.trim(),
          trackTitle: track?.title ?? null,
          artist: track?.artist ?? null,
          album: resolvedAlbum,
          eraCode: resolvedEraCode,
          eraName: resolvedEraName,
          isPlaying,
          positionSeconds: currentTime,
          durationSeconds: duration || track?.duration || 0,
          slowedReverb: slowedReverb.enabled,
          speed: slowedReverb.speed,
          coverUrl: remoteCover,
          songUrl: resolvedSongUrl,
          statusLabel: track?.statusLabel ?? null,
          codec: track?.codec ?? null,
          lossless: Boolean(track?.lossless),
          bitrate: track?.bitrate ?? null,
          recordedYear,
          mixMode: discordMixMode,
          vocalLevel: discordVocalLevel,
        })
        .then((status) => {
          const prev = useSettingsStore.getState().discordStatus;
          if (
            status &&
            (prev.connected !== status.connected ||
              prev.socketPath !== status.socketPath ||
              prev.error !== status.error ||
              prev.clientId !== status.clientId)
          ) {
            useSettingsStore.getState().setDiscordStatus(status);
          }
        })
        .catch(() => {});
    }

    if (now - lastSyncRef.current < 850 && currentTime > 0.2) return;
    lastSyncRef.current = now;

    void vaultApi.mpris.update({
      trackId: track?.id ?? null,
      title: track?.title ?? '999 Vault',
      artist: track?.artist ?? 'Juice WRLD',
      album: track?.album ?? 'Local Vault',
      era: track?.eraCode ?? null,
      lengthSeconds: duration || track?.duration || 0,
      positionSeconds: currentTime,
      isPlaying,
      volume,
      rate: slowedReverb.enabled ? slowedReverb.speed : 1.0,
      shuffle,
      repeat,
      artCacheKey: track ? getEffectiveCoverKey(track) : null,
      canGoNext: queueIds.length > 1,
      canGoPrevious: queueIds.length > 1 || currentTime > 3,
    });
  }, [
    track,
    isPlaying,
    currentTime,
    duration,
    volume,
    shuffle,
    repeat,
    queueIds.length,
    slowedReverb,
    currentLyrics,
    discordEnabled,
    discordClientId,
    discordConnected,
    resolvedDiscordMeta,
    stemsActive,
    stemsTrackId,
    stemMode,
    stemVocalLevel,
    stemsReadyForTrack,
    stopAfterCurrentTrack,
    accent,
  ]);
}
