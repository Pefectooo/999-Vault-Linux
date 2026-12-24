import { useEffect, useRef } from 'react';
import { vaultApi } from '../utils/vaultBridge';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { getEffectiveCoverKey, getEffectiveCoverUrl } from '../utils/format';
import { findActiveLyricState } from '../utils/lrcParser';
import type { MiniPlayerState } from '../types';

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
      else if (cmd.type === 'openKaraoke') useUIStore.getState().setKaraokeOpen(true);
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
  const currentLyrics = usePlayerStore((s) => s.currentLyrics);
  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const discordEnabled = useSettingsStore((s) => s.discordEnabled);
  const discordClientId = useSettingsStore((s) => s.discordClientId);
  const desktopNotifications = useSettingsStore((s) => s.desktopNotifications);
  const accent = useThemeStore((s) => s.getEffectiveTokens().accent);
  const prevNotifiedTrackIdRef = useRef<string | null>(null);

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
  const lastDiscordTickRef = useRef<number>(0);

  useEffect(() => {
    const now = Date.now();
    // Push track/playstate immediately; throttle time ticks cleanly
    const activeLyric =
      currentLyrics && currentLyrics.lines.length > 0
        ? currentLyrics.lines[findActiveLyricState(currentLyrics.lines, currentTime * 1000).lineIndex]?.text ?? ''
        : '';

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
      slowedReverb: slowedReverb.enabled,
      speed: slowedReverb.speed,
      accent,
    };
    vaultApi.mini.syncState(miniState);

    const discordImmediateKey = `${discordEnabled}|${discordClientId.trim()}|${track?.id ?? ''}|${isPlaying ? 1 : 0}|${slowedReverb.enabled ? 1 : 0}|${slowedReverb.speed.toFixed(2)}`;
    const discordImmediateChanged = discordImmediateKey !== lastDiscordImmediateKeyRef.current;

    if (discordImmediateChanged || now - lastDiscordTickRef.current >= 3000) {
      lastDiscordImmediateKeyRef.current = discordImmediateKey;
      lastDiscordTickRef.current = now;
      const remoteCover =
        track?.customCoverUrl && /^https:\/\//i.test(track.customCoverUrl)
          ? track.customCoverUrl
          : track?.coverCandidates?.find((c) => typeof c.url === 'string' && /^https:\/\//i.test(c.url))?.url ?? null;

      void vaultApi.discord
        .update({
          enabled: discordEnabled,
          clientId: discordClientId.trim(),
          trackTitle: track?.title ?? null,
          artist: track?.artist ?? null,
          album: track?.album ?? null,
          eraCode: track?.eraCode ?? null,
          eraName: track?.eraName ?? null,
          isPlaying,
          positionSeconds: currentTime,
          durationSeconds: duration || track?.duration || 0,
          slowedReverb: slowedReverb.enabled,
          speed: slowedReverb.speed,
          coverUrl: remoteCover,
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
    accent,
  ]);
}
