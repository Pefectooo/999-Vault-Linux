import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  ListStart,
  ListPlus,
  ListMusic,
  ChevronRight,
  Plus,
  Info,
  Image as ImageIcon,
  Sparkles,
  Subtitles,
  FolderOpen,
  Trash2,
  ExternalLink,
  CalendarClock,
  Copy,
  Radio,
  Mic2,
  Music2,
  Download,
  Scissors,
  Layers,
  Pencil,
  Activity,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useRadioStore } from '../stores/useRadioStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useAnalyzerStore } from '../stores/useAnalyzerStore';
import { StarRating } from './StarRating';
import { ERA_STATIONS } from '../constants/eras';
import { autoTagSingleTrack } from '../api/autoTagger';
import { parseLrc, serializeLrc } from '../utils/lrcParser';
import { vaultApi } from '../utils/vaultBridge';

type SubmenuId = 'none' | 'playlist' | 'lrc' | 'stems';

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export const ContextMenu: React.FC = () => {
  const menu = useUIStore((s) => s.contextMenu);
  const close = useUIStore((s) => s.closeContextMenu);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const openLyricsSync = useUIStore((s) => s.openLyricsSync);
  const openQuickMetadata = useUIStore((s) => s.openQuickMetadata);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const openClipMaker = useUIStore((s) => s.openClipMaker);
  const openMashupWithTrack = useUIStore((s) => s.openMashupWithTrack);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const pushToast = useUIStore((s) => s.pushToast);
  const pushHudToast = useUIStore((s) => s.pushHudToast);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const playNextInQueue = usePlayerStore((s) => s.playNextInQueue);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentLyrics = usePlayerStore((s) => s.currentLyrics);
  const setCurrentLyrics = usePlayerStore((s) => s.setCurrentLyrics);

  const playlists = usePlaylistStore((s) => s.playlists);
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist);
  const addTrackToPlaylist = usePlaylistStore((s) => s.addTrackToPlaylist);
  const removeTrackFromPlaylist = usePlaylistStore((s) => s.removeTrackFromPlaylist);

  const selectStation = useRadioStore((s) => s.selectStation);
  const resolveStationTracks = useRadioStore((s) => s.resolveStationTracks);

  const tracks = useLibraryStore((s) => s.tracks);
  const updateTrack = useLibraryStore((s) => s.updateTrack);
  const setTrackRating = useLibraryStore((s) => s.setTrackRating);
  const removeTrack = useLibraryStore((s) => s.removeTrack);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);
  const [submenu, setSubmenu] = useState<SubmenuId>('none');
  const [lockedSubmenu, setLockedSubmenu] = useState<SubmenuId>('none');
  const closeTimerRef = useRef<number | null>(null);

  const cancelCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    if (lockedSubmenu !== 'none') return;
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setSubmenu('none');
      closeTimerRef.current = null;
    }, 180);
  };

  const enterSubmenu = (id: SubmenuId) => {
    cancelCloseTimer();
    setSubmenu(id);
  };

  const toggleLockedSubmenu = (id: SubmenuId) => {
    cancelCloseTimer();
    if (lockedSubmenu === id) {
      setLockedSubmenu('none');
      setSubmenu('none');
    } else {
      setLockedSubmenu(id);
      setSubmenu(id);
    }
  };

  useEffect(() => {
    setSubmenu('none');
    setLockedSubmenu('none');
    cancelCloseTimer();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = () => close();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onResize = () => close();
    const timer = window.setTimeout(() => {
      window.addEventListener('click', onDown);
      window.addEventListener('keydown', onKey);
      window.addEventListener('resize', onResize);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      cancelCloseTimer();
      window.removeEventListener('click', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [menu, close]);

  // Viewport clamping measured against actual rendered menu dimensions
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) {
      setCoords(null);
      return;
    }
    const rect = menuRef.current.getBoundingClientRect();
    const margin = 10;
    const left = Math.max(margin, Math.min(menu.x, window.innerWidth - rect.width - margin));
    const top = Math.max(margin, Math.min(menu.y, window.innerHeight - rect.height - margin));
    setCoords({ left, top });
  }, [menu]);

  if (!menu) return null;

  const menuW = 276;
  const fallbackLeft = Math.max(10, Math.min(menu.x, window.innerWidth - menuW - 12));
  const fallbackTop = Math.max(10, Math.min(menu.y, window.innerHeight - 260));
  const left = coords?.left ?? fallbackLeft;
  const top = coords?.top ?? fallbackTop;
  const flipSubmenuLeft = left + menuW + 230 > window.innerWidth;
  const flipSubmenuUp = top + 300 > window.innerHeight;
  const submenuPositionClass = `${flipSubmenuLeft ? 'right-full pr-3' : 'left-full pl-3'} ${flipSubmenuUp ? 'bottom-0' : 'top-0'}`;

  const handleCopy = async (label: string, text: string) => {
    close();
    const ok = await copyToClipboard(text);
    pushHudToast(ok ? `Copied ${label}` : 'Copy failed', ok ? undefined : 'Clipboard unavailable', ok ? 'success' : 'warning');
  };

  // 1. SNIPPETS TAB RMB CONTEXT MENU
  if (menu.snippet) {
    const { snippet: snip, linkedLocalTrack, isPreviewing, onTogglePreview } = menu.snippet;
    const linkedSongId = snip.songs?.[0];
    const isLinkedCurrent = Boolean(linkedLocalTrack && currentTrackId === linkedLocalTrack.id);

    return (
      <div
        ref={menuRef}
        className="vault-popover animate-pop-in fixed z-[85] w-[276px] p-1.5 text-xs select-none"
        style={{ left, top }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3 py-2 border-b border-white/[0.08] mb-1">
          <div className="font-semibold text-white truncate">{snip.title}</div>
          <div className="text-[10.5px] text-[var(--text-muted)] truncate">
            {snip.kind.toUpperCase()} Snippet{snip.dateText ? ` · ${snip.dateText}` : ''}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            close();
            onTogglePreview();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
        >
          {isPreviewing ? <Pause size={14} /> : <Play size={14} />}
          <span>{isPreviewing ? 'Pause Preview & Resume' : 'Play / Preview Snippet'}</span>
        </button>

        {linkedLocalTrack && (
          <button
            type="button"
            onClick={() => {
              close();
              void playOrToggleTrack(linkedLocalTrack, tracks);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
          >
            {isLinkedCurrent && isPlaying ? <Pause size={14} /> : <Play size={14} />}
            <span>{isLinkedCurrent && isPlaying ? 'Pause Local Track' : isLinkedCurrent ? 'Resume Local Track' : 'Play Local Track'}</span>
          </button>
        )}

        {(linkedLocalTrack || linkedSongId) && (
          <button
            type="button"
            onClick={() => {
              close();
              if (linkedLocalTrack) openSongInfo(linkedLocalTrack.id);
              else if (linkedSongId) openCatalogSongInfo(linkedSongId);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
          >
            <Info size={14} /> <span>Go to Linked Song Info</span>
          </button>
        )}

        <div className="my-1 border-t border-white/[0.08]" />

        <button
          type="button"
          onClick={() =>
            void handleCopy(
              'Snippet Info',
              [snip.title, snip.category, snip.dateText, snip.tagLabels.join(', '), snip.url].filter(Boolean).join(' · ')
            )
          }
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
        >
          <Copy size={14} /> <span>Copy Snippet Title &amp; Info</span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopy('Media URL', snip.url)}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
        >
          <Copy size={14} /> <span>Copy Media URL</span>
        </button>

        <button
          type="button"
          onClick={() => {
            close();
            void vaultApi.shell.openExternal(snip.url);
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
        >
          <ExternalLink size={14} /> <span>Open on juicewrld.io</span>
        </button>
      </div>
    );
  }

  // 2. TRACKER TAB RMB CONTEXT MENU
  if (menu.trackerSong) {
    const { song, localTrack } = menu.trackerSong;
    const isLocalCurrent = Boolean(localTrack && currentTrackId === localTrack.id);
    const eraStation = song.era
      ? ERA_STATIONS.find((st) => st.eraCode?.toUpperCase() === song.era?.toUpperCase())
      : undefined;

    const handleStartEraRadio = () => {
      close();
      if (!eraStation) return;
      selectStation(eraStation.id);
      const matched = resolveStationTracks(eraStation, tracks);
      if (matched.length > 0) {
        void playTrack(matched[0]!, matched, eraStation.id);
        pushHudToast(`Tuned to ${eraStation.shortName}`, `${matched.length} local tracks`, 'success');
      } else {
        setActiveView('radio');
        pushHudToast(eraStation.shortName, 'No local tracks matched yet', 'info');
      }
    };

    const renderPlaylistSubmenu = (trackId: string) => (
      <div
        className="relative"
        onMouseEnter={() => enterSubmenu('playlist')}
        onMouseLeave={scheduleClose}
      >
        <button
          type="button"
          onClick={() => toggleLockedSubmenu('playlist')}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition ${
            submenu === 'playlist' ? 'bg-white/[0.12] text-white' : 'text-[var(--text-primary)] hover:bg-white/[0.09]'
          }`}
        >
          <span className="flex items-center gap-2.5"><ListMusic size={14} /> Add to Playlist</span>
          <ChevronRight size={13} className="text-[var(--text-muted)]" />
        </button>
        {submenu === 'playlist' && (
          <div
            className={`absolute z-10 ${submenuPositionClass}`}
            onMouseEnter={() => enterSubmenu('playlist')}
            onMouseLeave={scheduleClose}
          >
            <div className="vault-popover animate-pop-in w-56 p-1.5 max-h-64 overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  const pl = createPlaylist(song.title.slice(0, 24), '', [trackId]);
                  close();
                  openPlaylist(pl.id);
                  pushToast('Created playlist', pl.name, 'success');
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[var(--accent)] hover:bg-white/[0.09] font-medium"
              >
                <Plus size={13} /> <span>New Playlist</span>
              </button>
              <div className="my-1 border-t border-white/[0.08]" />
              {playlists.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-[var(--text-muted)]">No playlists yet</div>
              ) : (
                playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      addTrackToPlaylist(pl.id, trackId);
                      close();
                      pushToast(`Added to ${pl.name}`, song.title, 'success');
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] truncate"
                  >
                    {pl.name}
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    );

    return (
      <div
        ref={menuRef}
        className="vault-popover animate-pop-in fixed z-[85] w-[276px] p-1.5 text-xs select-none"
        style={{ left, top }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3 py-2 border-b border-white/[0.08] mb-1">
          <div className="font-semibold text-white truncate">{song.title}</div>
          <div className="text-[10.5px] text-[var(--text-muted)] truncate">
            {song.era || 'Tracker'}{song.status ? ` · ${song.status}` : ''}{localTrack ? ' · In Vault' : ''}
          </div>
        </div>

        {localTrack && (
          <>
            <button
              type="button"
              onClick={() => {
                close();
                void playOrToggleTrack(localTrack, tracks);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
            >
              {isLocalCurrent && isPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{isLocalCurrent && isPlaying ? 'Pause Local Track' : isLocalCurrent ? 'Resume Local Track' : 'Play Local Track'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                playNextInQueue(localTrack.id);
                pushHudToast('Playing Next', localTrack.title, 'info');
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
            >
              <ListStart size={14} /> <span>Play Next</span>
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                addToQueue(localTrack.id);
                pushHudToast('Added to Queue', localTrack.title, 'info');
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
            >
              <ListPlus size={14} /> <span>Add to Queue</span>
            </button>
            {renderPlaylistSubmenu(localTrack.id)}
            <button
              type="button"
              onClick={() => {
                close();
                openCoverPicker(localTrack.id);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
            >
              <ImageIcon size={14} /> <span>Change Cover Art</span>
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                void vaultApi.shell.showInFolder(localTrack.filePath);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
            >
              <FolderOpen size={14} /> <span>Reveal in File Manager</span>
            </button>
            <div className="my-1 border-t border-white/[0.08]" />
          </>
        )}

        <button
          type="button"
          onClick={() => {
            close();
            if (localTrack) openSongInfo(localTrack.id);
            else openCatalogSongInfo(song.id);
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
        >
          <Info size={14} /> <span>Go to Song Info &amp; Snippets</span>
        </button>

        {eraStation && (
          <button
            type="button"
            onClick={handleStartEraRadio}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
          >
            <Radio size={14} /> <span>Start {eraStation.shortName} Era Radio</span>
          </button>
        )}

        {song.era && (
          <button
            type="button"
            onClick={() => {
              close();
              openTrackerWithFilter({
                kind: 'era',
                label: `Era: ${song.era}`,
                value: song.era!,
                sortMode: 'oldest-recorded',
              });
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
          >
            <CalendarClock size={14} /> <span>Filter Tracker by {song.era}</span>
          </button>
        )}

        <div className="my-1 border-t border-white/[0.08]" />

        <button
          type="button"
          onClick={() =>
            void handleCopy(
              'Track Info',
              [
                song.title,
                song.era,
                song.status,
                song.dates?.recorded?.text ? `Rec: ${song.dates.recorded.text}` : null,
                song.dates?.released?.text ? `Rel: ${song.dates.released.text}` : song.dates?.surfaced?.text ? `Leak: ${song.dates.surfaced.text}` : null,
              ]
                .filter(Boolean)
                .join(' · ')
            )
          }
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
        >
          <Copy size={14} /> <span>Copy Track Info</span>
        </button>

        {song.url && (
          <button
            type="button"
            onClick={() => {
              close();
              void vaultApi.shell.openExternal(song.url!);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
          >
            <ExternalLink size={14} /> <span>Open on juicewrld.io</span>
          </button>
        )}
      </div>
    );
  }

  // 3. Catalog-only RMB Context Menu (e.g., On This Day / Song of the Day not matched in local vault)
  if (!menu.track && menu.catalogSong) {
    const cs = menu.catalogSong;
    return (
      <div
        ref={menuRef}
        className="vault-popover animate-pop-in fixed z-[85] w-[276px] p-1.5 text-xs select-none"
        style={{ left, top }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3 py-2 border-b border-white/[0.08] mb-1">
          <div className="font-semibold text-white truncate">{cs.title}</div>
          <div className="text-[10.5px] text-[var(--text-muted)] truncate">
            {cs.subtitle || (cs.era ? `Catalog · ${cs.era}` : 'juicewrld.io Catalog')}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            close();
            openCatalogSongInfo(cs.id);
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
        >
          <Info size={14} /> <span>Song Info &amp; Snippets</span>
        </button>
        {cs.era && (
          <button
            type="button"
            onClick={() => {
              close();
              openTrackerWithFilter({
                kind: 'era',
                label: `Era: ${cs.era}`,
                value: cs.era!,
                sortMode: 'oldest-recorded',
              });
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
          >
            <CalendarClock size={14} /> <span>Filter {cs.era} in Tracker</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleCopy('Track Info', [cs.title, cs.era, cs.subtitle].filter(Boolean).join(' · '))}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
        >
          <Copy size={14} /> <span>Copy Track Info</span>
        </button>
        {cs.url && (
          <button
            type="button"
            onClick={() => {
              close();
              void vaultApi.shell.openExternal(cs.url!);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
          >
            <ExternalLink size={14} /> <span>Open on juicewrld.io</span>
          </button>
        )}
      </div>
    );
  }

  // 4. LOCAL TRACK RMB CONTEXT MENU
  if (!menu.track) return null;
  const { track } = menu;
  const isCurrent = currentTrackId === track.id;

  const handleAutoTag = async () => {
    close();
    pushToast('Auto-tagging...', track.title, 'info');
    const res = await autoTagSingleTrack(track);
    if (res.ok && res.patch) {
      updateTrack(track.id, res.patch);
      pushToast('Tagged from juicewrld.io', `${res.patch.title ?? track.title} (${Math.round(res.confidence * 100)}%)`, 'success');
    } else {
      pushToast('No match found', res.error, 'warning');
    }
  };

  const handleSyncLrc = () => {
    close();
    openLyricsSync(track.id);
  };

  const handleImportLrc = async () => {
    close();
    const picked = await vaultApi.dialogs.pickLrcFile();
    if (!picked) return;
    await vaultApi.lyrics.write(track.id, picked.content, null);
    const parsed = parseLrc(picked.content, 'imported');
    updateTrack(track.id, { hasSyncedLyrics: parsed.synced });
    if (currentTrackId === track.id) setCurrentLyrics(parsed);
    pushToast('.LRC imported', `${parsed.lines.length} lines`, 'success');
  };

  const handleExportLrc = async () => {
    close();
    const local = await vaultApi.lyrics.read(track.id, track.lrcPath);
    const content =
      local?.content ??
      (currentTrackId === track.id && currentLyrics
        ? currentLyrics.rawLrc || serializeLrc(currentLyrics, { title: track.title, artist: track.artist })
        : null);
    if (!content) {
      pushToast('No .LRC to export', 'Sync or import lyrics first.', 'warning');
      return;
    }
    const saved = await vaultApi.dialogs.saveLrcFile(track.title, content);
    if (saved) pushToast('Exported .LRC', saved, 'success');
  };

  const handleRemove = async () => {
    close();
    await removeTrack(track.id, false);
    pushToast('Removed from library', 'Local audio file was kept safe on disk.', 'info');
  };

  return (
    <div
      ref={menuRef}
      className="vault-popover animate-pop-in fixed z-[85] w-[276px] p-1.5 text-xs select-none"
      style={{ left, top }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="px-3 py-2 border-b border-white/[0.08] mb-1 space-y-1.5">
        <div>
          <div className="font-semibold text-white truncate">{track.title}</div>
          <div className="text-[10.5px] text-[var(--text-muted)] truncate">{track.artist}</div>
        </div>
        <div className="flex items-center justify-between pt-0.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Rating</span>
          <StarRating
            value={track.rating}
            size={13}
            onChange={(next) => {
              setTrackRating(track.id, next);
              pushHudToast(next ? `Rated ${next} ★` : 'Rating cleared', track.title, 'success');
              close();
            }}
          />
        </div>
      </div>

      <button type="button" onClick={() => { close(); void playOrToggleTrack(track, tracks); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
        {isCurrent && isPlaying ? <Pause size={14} /> : <Play size={14} />}
        <span>{isCurrent && isPlaying ? 'Pause' : isCurrent ? 'Resume' : 'Play Now'}</span>
      </button>

      {isCurrent && (
        <button type="button" onClick={() => { close(); void playTrack(track, tracks); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
          <RotateCcw size={14} /> <span>Restart from 0:00</span>
        </button>
      )}

      <button type="button" onClick={() => { close(); playNextInQueue(track.id); pushHudToast('Playing Next', track.title, 'info'); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
        <ListStart size={14} /> <span>Play Next</span>
      </button>

      <button type="button" onClick={() => { close(); addToQueue(track.id); pushHudToast('Added to Queue', track.title, 'info'); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
        <ListPlus size={14} /> <span>Add to Queue</span>
      </button>

      {/* Add to Playlist Submenu */}
      <div
        className="relative"
        onMouseEnter={() => enterSubmenu('playlist')}
        onMouseLeave={scheduleClose}
      >
        <button
          type="button"
          onClick={() => toggleLockedSubmenu('playlist')}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition ${
            submenu === 'playlist' ? 'bg-white/[0.12] text-white' : 'text-[var(--text-primary)] hover:bg-white/[0.09]'
          }`}
        >
          <span className="flex items-center gap-2.5"><ListMusic size={14} /> Add to Playlist</span>
          <ChevronRight size={13} className="text-[var(--text-muted)]" />
        </button>

        {submenu === 'playlist' && (
          <div
            className={`absolute z-10 ${submenuPositionClass}`}
            onMouseEnter={() => enterSubmenu('playlist')}
            onMouseLeave={scheduleClose}
          >
            <div className="vault-popover animate-pop-in w-56 p-1.5 max-h-64 overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  const pl = createPlaylist(track.title.slice(0, 24), '', [track.id]);
                  close();
                  openPlaylist(pl.id);
                  pushToast('Created playlist', pl.name, 'success');
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[var(--accent)] hover:bg-white/[0.09] font-medium"
              >
                <Plus size={13} /> <span>New Playlist</span>
              </button>
              <div className="my-1 border-t border-white/[0.08]" />
              {playlists.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-[var(--text-muted)]">No playlists yet</div>
              ) : (
                playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      addTrackToPlaylist(pl.id, track.id);
                      close();
                      pushToast(`Added to ${pl.name}`, track.title, 'success');
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] truncate"
                  >
                    {pl.name}
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {menu.playlistId && menu.playlistIndex !== undefined && (
        <button
          type="button"
          onClick={() => {
            removeTrackFromPlaylist(menu.playlistId!, menu.playlistIndex!);
            close();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-rose-300 hover:bg-rose-500/15 transition"
        >
          <Trash2 size={14} /> <span>Remove from Playlist</span>
        </button>
      )}

      <div className="my-1 border-t border-white/[0.08]" />

      <button type="button" onClick={() => { close(); openSongInfo(track.id); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
        <Info size={14} /> <span>Song Info &amp; Snippets</span>
      </button>

      <button type="button" onClick={() => { close(); openQuickMetadata(track.id); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
        <Pencil size={14} /> <span>Edit Metadata...</span>
      </button>

      <button type="button" onClick={() => { close(); openCoverPicker(track.id); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
        <ImageIcon size={14} /> <span>Change Cover Art</span>
      </button>

      <button
        type="button"
        onClick={() => {
          close();
          void useAnalyzerStore.getState().analyzeTrack(track);
        }}
        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
      >
        <Activity size={14} style={{ color: 'var(--accent)' }} /> <span>Analyze BPM &amp; Key</span>
      </button>

      <button type="button" onClick={() => void handleAutoTag()} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
        <Sparkles size={14} /> <span>Auto-Tag from juicewrld.io</span>
      </button>

      <button
        type="button"
        onClick={() => {
          close();
          openClipMaker(track.id);
        }}
        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
      >
        <Scissors size={14} /> <span>Cut Audio Clip (Clip Maker)</span>
      </button>

      <button
        type="button"
        onClick={() => {
          close();
          openMashupWithTrack('vocal', track.id);
        }}
        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
      >
        <Layers size={14} className="text-fuchsia-300" /> <span>Mashup: Load as Vocals (Deck A)</span>
      </button>

      <button
        type="button"
        onClick={() => {
          close();
          openMashupWithTrack('inst', track.id);
        }}
        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition"
      >
        <Layers size={14} className="text-sky-300" /> <span>Mashup: Load as Beat (Deck B)</span>
      </button>

      {/* LRC Submenu */}
      <div
        className="relative"
        onMouseEnter={() => enterSubmenu('lrc')}
        onMouseLeave={scheduleClose}
      >
        <button
          type="button"
          onClick={() => toggleLockedSubmenu('lrc')}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition ${
            submenu === 'lrc' ? 'bg-white/[0.12] text-white' : 'text-[var(--text-primary)] hover:bg-white/[0.09]'
          }`}
        >
          <span className="flex items-center gap-2.5"><Subtitles size={14} /> Sync / Import / Export .LRC</span>
          <ChevronRight size={13} className="text-[var(--text-muted)]" />
        </button>

        {submenu === 'lrc' && (
          <div
            className={`absolute z-10 ${submenuPositionClass}`}
            onMouseEnter={() => enterSubmenu('lrc')}
            onMouseLeave={scheduleClose}
          >
            <div className="vault-popover animate-pop-in w-52 p-1.5">
              <button type="button" onClick={() => void handleSyncLrc()} className="w-full text-left px-3 py-2 rounded-xl text-white hover:bg-white/[0.09]">
                Sync from juicewrld.io
              </button>
              <button type="button" onClick={() => void handleImportLrc()} className="w-full text-left px-3 py-2 rounded-xl text-white hover:bg-white/[0.09]">
                Import Local .LRC
              </button>
              <button type="button" onClick={() => void handleExportLrc()} className="w-full text-left px-3 py-2 rounded-xl text-white hover:bg-white/[0.09]">
                Export .LRC File
              </button>
            </div>
          </div>
        )}
      </div>

      {/* AI Stems Export & Isolation Submenu */}
      <div
        className="relative"
        onMouseEnter={() => enterSubmenu('stems')}
        onMouseLeave={scheduleClose}
      >
        <button
          type="button"
          onClick={() => toggleLockedSubmenu('stems')}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition ${
            submenu === 'stems' ? 'bg-white/[0.12] text-white' : 'text-[var(--text-primary)] hover:bg-white/[0.09]'
          }`}
        >
          <span className="flex items-center gap-2.5"><Mic2 size={14} /> AI Stems (Vocals / Beat)</span>
          <ChevronRight size={13} className="text-[var(--text-muted)]" />
        </button>

        {submenu === 'stems' && (
          <div
            className={`absolute z-10 ${submenuPositionClass}`}
            onMouseEnter={() => enterSubmenu('stems')}
            onMouseLeave={scheduleClose}
          >
            <div className="vault-popover animate-pop-in w-64 p-1.5">
              {isCurrent && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      void useStemsStore.getState().separateAndActivateTrack(track, 'instrumental');
                    }}
                    className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-xl text-[var(--accent)] hover:bg-white/[0.09] font-medium"
                  >
                    <Mic2 size={13} />
                    <span>Isolate Live (RoFormer)</span>
                  </button>
                  <div className="my-1 border-t border-white/[0.08]" />
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  close();
                  useStemsStore.getState().enqueueBatchSeparation([track]);
                }}
                className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-xl text-white hover:bg-white/[0.09]"
              >
                <ListPlus size={13} className="text-sky-300" />
                <span>Add to AI Stems Queue</span>
              </button>
              <div className="my-1 border-t border-white/[0.08]" />
              <button
                type="button"
                onClick={() => {
                  close();
                  void useStemsStore.getState().exportTrackStem(track, 'vocals', {
                    applyVocalCleaner: true,
                    format: 'flac',
                  });
                }}
                className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-xl text-emerald-300 hover:bg-white/[0.09] font-medium"
              >
                <Sparkles size={13} />
                <span>Export Cleaned Vocals</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  void useStemsStore.getState().exportTrackStem(track, 'vocals');
                }}
                className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-xl text-white hover:bg-white/[0.09]"
              >
                <Download size={13} className="text-white/70" />
                <span>Export Vocals (Acapella)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  void useStemsStore.getState().exportTrackStem(track, 'instrumental');
                }}
                className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-xl text-white hover:bg-white/[0.09]"
              >
                <Music2 size={13} className="text-white/70" />
                <span>Export Instrumental (Beat)</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <button type="button" onClick={() => void handleCopy('Track Info', `${track.title} — ${track.artist}${track.eraCode ? ` [${track.eraCode}]` : ''}`)} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
        <Copy size={14} /> <span>Copy Track Info</span>
      </button>

      <button type="button" onClick={() => { close(); void vaultApi.shell.showInFolder(track.filePath); }} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[var(--text-primary)] hover:bg-white/[0.09] transition">
        <FolderOpen size={14} /> <span>Reveal in File Manager</span>
      </button>

      <div className="my-1 border-t border-white/[0.08]" />

      <button type="button" onClick={() => void handleRemove()} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-rose-400 hover:bg-rose-500/15 transition">
        <Trash2 size={14} /> <span>Remove from Library</span>
      </button>
    </div>
  );
};
