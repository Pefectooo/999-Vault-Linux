import { useEffect } from 'react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useUIStore } from '../stores/useUIStore';
import { karaokeClock } from '../audio/KaraokeClock';

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const ui = useUIStore.getState();
        ui.setCommandSearchOpen(!ui.commandSearchOpen);
        return;
      }

      if (e.key === 'Escape') {
        const ui = useUIStore.getState();
        if (ui.showSplash) {
          ui.dismissSplash();
        } else if (ui.contextMenu) {
          ui.closeContextMenu();
        } else if (ui.commandSearchOpen) {
          ui.setCommandSearchOpen(false);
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

      if (e.code === 'Space') {
        e.preventDefault();
        void player.togglePlayPause();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        player.seek(Math.max(0, player.currentTime - 5));
        ui.pushHudToast('Seek -5s', undefined, 'info');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        player.seek(Math.min(player.duration || player.currentTime + 5, player.currentTime + 5));
        ui.pushHudToast('Seek +5s', undefined, 'info');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const nextVol = Math.min(1, player.volume + 0.05);
        player.setVolume(nextVol);
        ui.pushHudToast('Volume', `${Math.round(nextVol * 100)}%`, 'info');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextVol = Math.max(0, player.volume - 0.05);
        player.setVolume(nextVol);
        ui.pushHudToast('Volume', `${Math.round(nextVol * 100)}%`, 'info');
      } else if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey) {
        player.toggleMute();
        const muted = usePlayerStore.getState().muted;
        ui.pushHudToast(muted ? 'Muted' : 'Unmuted', muted ? undefined : `${Math.round(player.volume * 100)}%`, 'info');
      } else if ((e.key.toLowerCase() === 'l' || e.key.toLowerCase() === 'f') && !e.ctrlKey && !e.metaKey) {
        ui.setKaraokeOpen(!ui.karaokeOpen);
      } else if (e.key === '[' && ui.karaokeOpen && player.currentTrackId) {
        e.preventDefault();
        const lib = useLibraryStore.getState();
        const active = lib.tracks.find((t) => t.id === player.currentTrackId);
        const nextMs = Math.max(-5000, Math.min(5000, (active?.syncOffsetMs ?? 0) - 50));
        lib.setTrackSyncOffset(player.currentTrackId, nextMs);
        karaokeClock.setTrackSyncOffsetMs(nextMs);
        ui.pushHudToast('Sync Offset', `${nextMs >= 0 ? '+' : ''}${nextMs}ms`, 'info');
      } else if (e.key === ']' && ui.karaokeOpen && player.currentTrackId) {
        e.preventDefault();
        const lib = useLibraryStore.getState();
        const active = lib.tracks.find((t) => t.id === player.currentTrackId);
        const nextMs = Math.max(-5000, Math.min(5000, (active?.syncOffsetMs ?? 0) + 50));
        lib.setTrackSyncOffset(player.currentTrackId, nextMs);
        karaokeClock.setTrackSyncOffsetMs(nextMs);
        ui.pushHudToast('Sync Offset', `${nextMs >= 0 ? '+' : ''}${nextMs}ms`, 'info');
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        player.toggleSlowedReverb();
        const next = usePlayerStore.getState().slowedReverb;
        ui.pushHudToast(
          next.enabled ? 'Slowed + Reverb ON' : 'Slowed + Reverb OFF',
          next.enabled ? `${next.speed.toFixed(2)}x · ${Math.round(next.wetMix * 100)}%` : 'Normal 1.00x',
          next.enabled ? 'success' : 'info'
        );
      } else if (e.key.toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey) {
        const res = player.cycleAbLoop();
        if (res.phase === 'A' && res.a !== null) {
          ui.pushHudToast('A–B Loop: A Set', `${res.a.toFixed(1)}s`, 'info');
        } else if (res.phase === 'B' && res.a !== null && res.b !== null) {
          ui.pushHudToast('A–B Loop ON', `${res.a.toFixed(1)}s → ${res.b.toFixed(1)}s`, 'success');
        } else {
          ui.pushHudToast('A–B Loop OFF', undefined, 'info');
        }
      } else if (e.key.toLowerCase() === 'i' && !e.ctrlKey && !e.metaKey) {
        if (player.currentTrackId) {
          ui.openSongInfo(player.currentTrackId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
