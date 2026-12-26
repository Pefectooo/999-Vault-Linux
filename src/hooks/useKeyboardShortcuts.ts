import { useEffect } from 'react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useUIStore } from '../stores/useUIStore';
import { useUndoStore } from '../stores/useUndoStore';
import { useShortcutsStore, matchesKeyEvent } from '../stores/useShortcutsStore';
import { karaokeClock } from '../audio/KaraokeClock';
import { formatDuration } from '../utils/format';

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Never intercept while the user is actively recording a new shortcut binding
      const shortcutsState = useShortcutsStore.getState();
      if (shortcutsState.recordingAction !== null) return;

      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        Boolean(target?.isContentEditable);

      const { bindings } = shortcutsState;

      // Command Search works even inside inputs when bound with Ctrl/Meta
      if (matchesKeyEvent(e, bindings.openSearch) && (bindings.openSearch.ctrl || !isInput)) {
        e.preventDefault();
        const ui = useUIStore.getState();
        ui.setCommandSearchOpen(!ui.commandSearchOpen);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !isInput) {
        if (useUndoStore.getState().stack.length > 0) {
          e.preventDefault();
          useUndoStore.getState().undoLast();
        }
        return;
      }

      if (e.key === 'Escape') {
        const ui = useUIStore.getState();
        if (ui.showSplash) {
          ui.dismissSplash();
        } else if (ui.contextMenu) {
          ui.closeContextMenu();
        } else if (ui.shortcutsModalOpen) {
          ui.setShortcutsModalOpen(false);
        } else if (ui.commandSearchOpen) {
          ui.setCommandSearchOpen(false);
        } else if (ui.clipMakerModal.open) {
          ui.closeClipMaker();
        } else if (ui.studioFxOpen) {
          ui.setStudioFxOpen(false);
        } else if (ui.abCompareTrackIds) {
          ui.closeAbCompare();
        } else if (ui.smartPlaylistModal.open) {
          ui.closeSmartPlaylistModal();
        } else if (ui.batchRenameTrackIds) {
          ui.closeBatchRename();
        } else if (ui.quickMetadataTrackId) {
          ui.openQuickMetadata(null);
        } else if (ui.lrcCreatorTrackId) {
          ui.openLrcCreator(null);
        } else if (ui.lyricsSyncTrackId) {
          ui.openLyricsSync(null);
        } else if (ui.coverPickerTrackId) {
          ui.openCoverPicker(null);
        } else if (ui.eqModalOpen) {
          ui.setEqModalOpen(false);
        } else if (ui.geniusDrawer.open) {
          ui.closeGeniusDrawer();
        } else if (ui.customRadioModal.open) {
          ui.closeCustomRadioModal();
        } else if (ui.lyricCardModalOpen) {
          ui.setLyricCardModalOpen(false);
        } else if (ui.cinemaOpen) {
          ui.setCinemaOpen(false);
        } else if (ui.karaokeOpen) {
          ui.setKaraokeOpen(false);
        } else if (ui.queueOpen) {
          ui.setQueueOpen(false);
        }
        return;
      }

      if (isInput) return;

      const player = usePlayerStore.getState();
      const ui = useUIStore.getState();

      // Custom Remappable Shortcuts
      if (matchesKeyEvent(e, bindings.openShortcuts)) {
        e.preventDefault();
        ui.setShortcutsModalOpen(!ui.shortcutsModalOpen);
        return;
      }
      if (matchesKeyEvent(e, bindings.playPause)) {
        e.preventDefault();
        void player.togglePlayPause();
        return;
      }
      if (matchesKeyEvent(e, bindings.nextTrack)) {
        e.preventDefault();
        void player.next();
        ui.pushHudToast('Next Track', undefined, 'info');
        return;
      }
      if (matchesKeyEvent(e, bindings.prevTrack)) {
        e.preventDefault();
        void player.previous();
        ui.pushHudToast('Previous Track', undefined, 'info');
        return;
      }
      if (matchesKeyEvent(e, bindings.seekForward)) {
        e.preventDefault();
        player.seek(Math.min(player.duration || player.currentTime + 5, player.currentTime + 5));
        ui.pushHudToast('Seek +5s', undefined, 'info');
        return;
      }
      if (matchesKeyEvent(e, bindings.seekBackward)) {
        e.preventDefault();
        player.seek(Math.max(0, player.currentTime - 5));
        ui.pushHudToast('Seek -5s', undefined, 'info');
        return;
      }
      if (matchesKeyEvent(e, bindings.volumeUp)) {
        e.preventDefault();
        const nextVol = Math.min(1, player.volume + 0.05);
        player.setVolume(nextVol);
        ui.pushHudToast('Volume', `${Math.round(nextVol * 100)}%`, 'info');
        return;
      }
      if (matchesKeyEvent(e, bindings.volumeDown)) {
        e.preventDefault();
        const nextVol = Math.max(0, player.volume - 0.05);
        player.setVolume(nextVol);
        ui.pushHudToast('Volume', `${Math.round(nextVol * 100)}%`, 'info');
        return;
      }
      if (matchesKeyEvent(e, bindings.toggleMute)) {
        e.preventDefault();
        player.toggleMute();
        const muted = usePlayerStore.getState().muted;
        ui.pushHudToast(muted ? 'Muted' : 'Unmuted', muted ? undefined : `${Math.round(player.volume * 100)}%`, 'info');
        return;
      }
      if (matchesKeyEvent(e, bindings.toggleLike)) {
        e.preventDefault();
        if (player.currentTrackId) {
          const lib = useLibraryStore.getState();
          const tr = lib.getTrackById(player.currentTrackId);
          lib.toggleFavorite(player.currentTrackId);
          ui.pushHudToast(tr?.isFavorite ? 'Removed from Favorites' : 'Added to Favorites', tr?.title, 'info');
        }
        return;
      }
      if (matchesKeyEvent(e, bindings.toggleKaraoke)) {
        e.preventDefault();
        if (!ui.cinemaOpen) {
          ui.setKaraokeOpen(!ui.karaokeOpen);
        }
        return;
      }
      if (matchesKeyEvent(e, bindings.toggleQueue)) {
        e.preventDefault();
        ui.setQueueOpen(!ui.queueOpen);
        return;
      }
      if (matchesKeyEvent(e, bindings.toggleEq)) {
        e.preventDefault();
        ui.setEqModalOpen(!ui.eqModalOpen);
        return;
      }
      if (matchesKeyEvent(e, bindings.toggleSlowed)) {
        e.preventDefault();
        player.toggleSlowedReverb();
        const on = usePlayerStore.getState().slowedReverb.enabled;
        ui.pushHudToast(on ? 'Slowed + Reverb ON' : 'Slowed + Reverb OFF', undefined, on ? 'success' : 'info');
        return;
      }
      if (matchesKeyEvent(e, bindings.toggleLoopAB)) {
        e.preventDefault();
        const res = player.cycleAbLoop();
        if (res.phase === 'A' && res.a !== null) {
          ui.pushHudToast('A–B Loop: Point A Set', `${res.a.toFixed(1)}s`, 'info');
        } else if (res.phase === 'B' && res.a !== null && res.b !== null) {
          ui.pushHudToast('A–B Loop ON', `${res.a.toFixed(1)}s → ${res.b.toFixed(1)}s`, 'success');
        } else {
          ui.pushHudToast('A–B Loop OFF', undefined, 'info');
        }
        return;
      }
      if (matchesKeyEvent(e, bindings.toggleStopAfter)) {
        e.preventDefault();
        const armed = player.toggleStopAfterCurrentTrack();
        ui.pushHudToast(armed ? 'Stop After Current Track' : 'Stop After Track Cleared', undefined, 'info');
        return;
      }
      if (matchesKeyEvent(e, bindings.toggleAutoMix)) {
        e.preventDefault();
        const on = player.toggleAutoMix();
        ui.pushHudToast(
          on ? 'Auto-Mix DJ Enabled' : 'Auto-Mix DJ Off',
          on ? `${player.autoMixCrossfadeSec}s harmonic crossfade` : undefined,
          on ? 'success' : 'info'
        );
        return;
      }

      // 1-8 Hot Cue Points (disabled while CinemaVisualizer is open so 1-4 stay Cinema scene switches)
      if (!ui.cinemaOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const digitMatch = e.code.match(/^Digit([1-8])$/);
        if (digitMatch && player.currentTrackId) {
          e.preventDefault();
          const slot = Number(digitMatch[1]) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
          const lib = useLibraryStore.getState();
          const track = lib.tracks.find((t) => t.id === player.currentTrackId);
          if (track) {
            const existing = (track.cuePoints ?? []).find((c) => c.slot === slot);
            if (e.shiftKey || !existing) {
              lib.setCuePoint(track.id, slot, player.currentTime);
              ui.pushHudToast(`Saved Cue ${slot}`, formatDuration(player.currentTime), 'success');
            } else {
              player.seek(existing.timeSec);
              ui.pushHudToast(`Cue ${slot}`, `${existing.label} · ${formatDuration(existing.timeSec)}`, 'info');
            }
          }
          return;
        }
      }

      const lower = e.key.toLowerCase();

      // Secondary fixed utility keys (non-conflicting with custom bindings above)
      if (lower === 'l' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!ui.cinemaOpen) ui.setKaraokeOpen(!ui.karaokeOpen);
      } else if (lower === 'v' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        ui.setCinemaOpen(!ui.cinemaOpen);
      } else if (lower === 'x' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        ui.setStudioFxOpen(!ui.studioFxOpen);
      } else if (lower === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (player.currentTrackId) {
          ui.openClipMaker(player.currentTrackId, player.loopA, player.loopB);
        }
      } else if (lower === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        player.cycleRepeat();
        const nextRepeat = usePlayerStore.getState().repeat;
        const label = nextRepeat === 'one' ? 'Repeat: One' : nextRepeat === 'all' ? 'Repeat: All' : 'Repeat: Off';
        ui.pushHudToast(label, undefined, nextRepeat === 'off' ? 'info' : 'success');
      } else if (lower === 's' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        player.toggleShuffle();
        const nextShuffle = usePlayerStore.getState().shuffle;
        ui.pushHudToast(
          nextShuffle ? 'Smart Shuffle ON' : 'Smart Shuffle OFF',
          nextShuffle ? '50-track anti-repeat' : undefined,
          nextShuffle ? 'success' : 'info'
        );
      } else if ((e.key === '[' || e.key === '{') && ui.karaokeOpen && player.currentTrackId) {
        e.preventDefault();
        const lib = useLibraryStore.getState();
        const active = lib.tracks.find((t) => t.id === player.currentTrackId);
        const step = e.shiftKey ? 500 : 50;
        const nextMs = Math.max(-60000, Math.min(60000, (active?.syncOffsetMs ?? 0) - step));
        lib.setTrackSyncOffset(player.currentTrackId, nextMs);
        karaokeClock.setTrackSyncOffsetMs(nextMs);
        ui.pushHudToast('Sync Offset', `${nextMs >= 0 ? '+' : ''}${nextMs}ms`, 'info');
      } else if ((e.key === ']' || e.key === '}') && ui.karaokeOpen && player.currentTrackId) {
        e.preventDefault();
        const lib = useLibraryStore.getState();
        const active = lib.tracks.find((t) => t.id === player.currentTrackId);
        const step = e.shiftKey ? 500 : 50;
        const nextMs = Math.max(-60000, Math.min(60000, (active?.syncOffsetMs ?? 0) + step));
        lib.setTrackSyncOffset(player.currentTrackId, nextMs);
        karaokeClock.setTrackSyncOffsetMs(nextMs);
        ui.pushHudToast('Sync Offset', `${nextMs >= 0 ? '+' : ''}${nextMs}ms`, 'info');
      } else if (lower === 'i' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (player.currentTrackId) {
          ui.openSongInfo(player.currentTrackId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
