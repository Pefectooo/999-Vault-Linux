import { create } from 'zustand';
import { makeId } from '../utils/format';
import type {
  ActiveView,
  AudioTrack,
  CinemaSceneId,
  GeniusSongData,
  HudToastMessage,
  Playlist,
  RadioStation,
  RightSidebarTab,
  ToastMessage,
  TrackerCatalogSong,
  TrackerCreditFilter,
  TrackSnippet,
} from '../types';

let hudToastTimer: number | null = null;

export interface ContextMenuState {
  track?: AudioTrack;
  catalogSong?: {
    id: string;
    title: string;
    era?: string | null;
    url?: string | null;
    subtitle?: string | null;
  };
  snippet?: {
    snippet: TrackSnippet;
    linkedLocalTrack?: AudioTrack;
    isPreviewing: boolean;
    onTogglePreview: () => void;
  };
  trackerSong?: {
    song: TrackerCatalogSong;
    localTrack?: AudioTrack;
  };
  x: number;
  y: number;
  playlistId?: string;
  playlistIndex?: number;
}

interface UIState {
  activeView: ActiveView;
  activePlaylistId: string | null;
  songInfoTrackId: string | null;
  songInfoCatalogId: string | null;
  rightSidebarTab: RightSidebarTab;
  trackerFilter: TrackerCreditFilter | null;
  snippetsSearchQuery: string | null;
  settingsTab: string;
  showSplash: boolean;
  karaokeOpen: boolean;
  cinemaOpen: boolean;
  cinemaScene: CinemaSceneId;
  cinemaShowLyrics: boolean;
  studioFxOpen: boolean;
  abCompareTrackIds: [string, string] | null;
  smartPlaylistModal: { open: boolean; editing: Playlist | null };
  queueOpen: boolean;
  eqModalOpen: boolean;
  commandSearchOpen: boolean;
  commandSearchMode: 'all' | 'lyrics';
  lyricCardModalOpen: boolean;
  coverPickerTrackId: string | null;
  lyricsSyncTrackId: string | null;
  lrcCreatorTrackId: string | null;
  quickMetadataTrackId: string | null;
  batchRenameTrackIds: string[] | null;
  customRadioModal: { open: boolean; editing: RadioStation | null };
  contextMenu: ContextMenuState | null;
  geniusDrawer: { open: boolean; data: GeniusSongData | null; activeAnnotationId: number | null };
  shortcutsModalOpen: boolean;
  clipMakerModal: {
    open: boolean;
    trackId: string | null;
    initialStartSec: number | null;
    initialEndSec: number | null;
  };
  mashupSeed: {
    vocalTrackId?: string | null;
    instTrackId?: string | null;
  };
  miniPlayerOpen: boolean;
  floatingMiniPlayerOpen: boolean;
  toasts: ToastMessage[];
  hudToast: HudToastMessage | null;

  setActiveView: (view: ActiveView) => void;
  setRightSidebarTab: (tab: RightSidebarTab) => void;
  openTrackerWithFilter: (filter: TrackerCreditFilter) => void;
  clearTrackerFilter: () => void;
  openSnippetsWithQuery: (query: string) => void;
  clearSnippetsSearchQuery: () => void;
  openPlaylist: (playlistId: string) => void;
  openSongInfo: (trackId: string) => void;
  openCatalogSongInfo: (juicewrldId: string) => void;
  setSettingsTab: (tab: string) => void;
  dismissSplash: () => void;
  setKaraokeOpen: (open: boolean) => void;
  setCinemaOpen: (open: boolean) => void;
  setCinemaScene: (scene: CinemaSceneId) => void;
  setCinemaShowLyrics: (show: boolean) => void;
  setStudioFxOpen: (open: boolean) => void;
  openAbCompare: (trackAId: string, trackBId?: string | null) => void;
  closeAbCompare: () => void;
  openSmartPlaylistModal: (editing?: Playlist | null) => void;
  closeSmartPlaylistModal: () => void;
  setQueueOpen: (open: boolean) => void;
  setEqModalOpen: (open: boolean) => void;
  setCommandSearchOpen: (open: boolean, mode?: 'all' | 'lyrics') => void;
  setLyricCardModalOpen: (open: boolean) => void;
  openCoverPicker: (trackId: string | null) => void;
  openLyricsSync: (trackId: string | null) => void;
  openLrcCreator: (trackId: string | null) => void;
  openQuickMetadata: (trackId: string | null) => void;
  openBatchRename: (trackIds: string[]) => void;
  closeBatchRename: () => void;
  openCustomRadioModal: (editing?: RadioStation | null) => void;
  closeCustomRadioModal: () => void;
  openContextMenu: (menu: ContextMenuState) => void;
  closeContextMenu: () => void;
  openGeniusDrawer: (data: GeniusSongData, annotationId?: number | null) => void;
  closeGeniusDrawer: () => void;
  setShortcutsModalOpen: (open: boolean) => void;
  openClipMaker: (trackId: string, initialStartSec?: number | null, initialEndSec?: number | null) => void;
  closeClipMaker: () => void;
  openMashupWithTrack: (deck: 'vocal' | 'inst', trackId: string) => void;
  setMiniPlayerOpen: (open: boolean) => void;
  setFloatingMiniPlayerOpen: (open: boolean) => void;
  toggleFloatingMiniPlayer: () => void;
  pushToast: (
    title: string,
    description?: string,
    variant?: ToastMessage['variant'],
    opts?: { actionLabel?: string; onAction?: () => void }
  ) => void;
  dismissToast: (id: string) => void;
  pushHudToast: (title: string, detail?: string, variant?: HudToastMessage['variant'], durationMs?: number) => void;
  dismissHudToast: () => void;
}

export const useUIStore = create<UIState>((set, get) => ({
  activeView: 'home',
  activePlaylistId: null,
  songInfoTrackId: null,
  songInfoCatalogId: null,
  rightSidebarTab: 'lyrics',
  trackerFilter: null,
  snippetsSearchQuery: null,
  settingsTab: 'layout',
  showSplash: true,
  karaokeOpen: false,
  cinemaOpen: false,
  cinemaScene: 'vinyl',
  cinemaShowLyrics: true,
  studioFxOpen: false,
  abCompareTrackIds: null,
  smartPlaylistModal: { open: false, editing: null },
  queueOpen: false,
  eqModalOpen: false,
  commandSearchOpen: false,
  commandSearchMode: 'all',
  lyricCardModalOpen: false,
  coverPickerTrackId: null,
  lyricsSyncTrackId: null,
  lrcCreatorTrackId: null,
  quickMetadataTrackId: null,
  batchRenameTrackIds: null,
  customRadioModal: { open: false, editing: null },
  contextMenu: null,
  geniusDrawer: { open: false, data: null, activeAnnotationId: null },
  shortcutsModalOpen: false,
  clipMakerModal: { open: false, trackId: null, initialStartSec: null, initialEndSec: null },
  mashupSeed: { vocalTrackId: null, instTrackId: null },
  miniPlayerOpen: false,
  floatingMiniPlayerOpen: false,
  toasts: [],
  hudToast: null,

  setActiveView: (activeView) => set({ activeView, contextMenu: null }),
  setRightSidebarTab: (rightSidebarTab) => set({ rightSidebarTab }),
  openTrackerWithFilter: (trackerFilter) =>
    set({
      activeView: 'tracker',
      karaokeOpen: false,
      cinemaOpen: false,
      contextMenu: null,
      trackerFilter,
    }),
  clearTrackerFilter: () => set({ trackerFilter: null }),
  openSnippetsWithQuery: (snippetsSearchQuery) =>
    set({
      activeView: 'snippets',
      karaokeOpen: false,
      cinemaOpen: false,
      contextMenu: null,
      snippetsSearchQuery,
    }),
  clearSnippetsSearchQuery: () => set({ snippetsSearchQuery: null }),
  openPlaylist: (activePlaylistId) => set({ activeView: 'playlist', activePlaylistId, contextMenu: null }),
  openSongInfo: (songInfoTrackId) =>
    set({
      activeView: 'song-info',
      songInfoTrackId,
      songInfoCatalogId: null,
      karaokeOpen: false,
      cinemaOpen: false,
      contextMenu: null,
    }),
  openCatalogSongInfo: (songInfoCatalogId) =>
    set({
      activeView: 'song-info',
      songInfoTrackId: null,
      songInfoCatalogId,
      karaokeOpen: false,
      cinemaOpen: false,
      contextMenu: null,
    }),
  setSettingsTab: (settingsTab) => set({ activeView: 'settings', settingsTab, contextMenu: null }),
  dismissSplash: () => set({ showSplash: false }),
  setKaraokeOpen: (karaokeOpen) => set({ karaokeOpen, cinemaOpen: karaokeOpen ? false : get().cinemaOpen, contextMenu: null }),
  setCinemaOpen: (cinemaOpen) => set({ cinemaOpen, karaokeOpen: cinemaOpen ? false : get().karaokeOpen, contextMenu: null }),
  setCinemaScene: (cinemaScene) => set({ cinemaScene }),
  setCinemaShowLyrics: (cinemaShowLyrics) => set({ cinemaShowLyrics }),
  setStudioFxOpen: (studioFxOpen) => set({ studioFxOpen, contextMenu: null }),
  openAbCompare: (trackAId, trackBId = null) =>
    set({ abCompareTrackIds: [trackAId, trackBId ?? ''], contextMenu: null }),
  closeAbCompare: () => set({ abCompareTrackIds: null }),
  openSmartPlaylistModal: (editing = null) => set({ smartPlaylistModal: { open: true, editing }, contextMenu: null }),
  closeSmartPlaylistModal: () => set({ smartPlaylistModal: { open: false, editing: null } }),
  setQueueOpen: (queueOpen) => set({ queueOpen }),
  setEqModalOpen: (eqModalOpen) => set({ eqModalOpen }),
  setCommandSearchOpen: (commandSearchOpen, mode) =>
    set((s) => ({
      commandSearchOpen,
      commandSearchMode: mode ?? (commandSearchOpen ? s.commandSearchMode : 'all'),
    })),
  setLyricCardModalOpen: (lyricCardModalOpen) => set({ lyricCardModalOpen }),
  openCoverPicker: (coverPickerTrackId) => set({ coverPickerTrackId, contextMenu: null }),
  openLyricsSync: (lyricsSyncTrackId) => set({ lyricsSyncTrackId, contextMenu: null }),
  openLrcCreator: (lrcCreatorTrackId) => set({ lrcCreatorTrackId, contextMenu: null }),
  openQuickMetadata: (quickMetadataTrackId) => set({ quickMetadataTrackId, contextMenu: null }),
  openBatchRename: (trackIds) =>
    set({ batchRenameTrackIds: trackIds.length > 0 ? trackIds : null, contextMenu: null }),
  closeBatchRename: () => set({ batchRenameTrackIds: null }),
  openCustomRadioModal: (editing = null) => set({ customRadioModal: { open: true, editing } }),
  closeCustomRadioModal: () => set({ customRadioModal: { open: false, editing: null } }),
  openContextMenu: (contextMenu) => set({ contextMenu }),
  closeContextMenu: () => set({ contextMenu: null }),
  openGeniusDrawer: (data, activeAnnotationId = null) =>
    set({ geniusDrawer: { open: true, data, activeAnnotationId } }),
  closeGeniusDrawer: () =>
    set({ geniusDrawer: { open: false, data: null, activeAnnotationId: null } }),
  setShortcutsModalOpen: (shortcutsModalOpen) => set({ shortcutsModalOpen, contextMenu: null }),
  openClipMaker: (trackId, initialStartSec = null, initialEndSec = null) =>
    set({
      clipMakerModal: { open: true, trackId, initialStartSec, initialEndSec },
      contextMenu: null,
    }),
  closeClipMaker: () =>
    set({ clipMakerModal: { open: false, trackId: null, initialStartSec: null, initialEndSec: null } }),
  openMashupWithTrack: (deck, trackId) =>
    set((s) => ({
      activeView: 'mashup',
      karaokeOpen: false,
      cinemaOpen: false,
      contextMenu: null,
      mashupSeed: {
        ...s.mashupSeed,
        vocalTrackId: deck === 'vocal' ? trackId : s.mashupSeed.vocalTrackId,
        instTrackId: deck === 'inst' ? trackId : s.mashupSeed.instTrackId,
      },
    })),
  setMiniPlayerOpen: (miniPlayerOpen) => set({ miniPlayerOpen }),
  setFloatingMiniPlayerOpen: (floatingMiniPlayerOpen) => set({ floatingMiniPlayerOpen }),
  toggleFloatingMiniPlayer: () =>
    set((s) => ({ floatingMiniPlayerOpen: !s.floatingMiniPlayerOpen })),

  pushToast: (title, description, variant = 'info', opts) => {
    const id = makeId('toast');
    const hasAction = Boolean(opts?.actionLabel && opts?.onAction);
    set((s) => ({
      toasts: [
        ...s.toasts.slice(-3),
        {
          id,
          title,
          description,
          variant,
          actionLabel: opts?.actionLabel,
          onAction: opts?.onAction,
        },
      ],
    }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, hasAction ? 6500 : 3800);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  pushHudToast: (title, detail, variant = 'info', durationMs = 1400) => {
    if (hudToastTimer !== null) {
      window.clearTimeout(hudToastTimer);
      hudToastTimer = null;
    }
    const id = makeId('hud');
    set({ hudToast: { id, title, detail, variant } });
    hudToastTimer = window.setTimeout(() => {
      if (get().hudToast?.id === id) {
        set({ hudToast: null });
      }
      hudToastTimer = null;
    }, durationMs);
  },

  dismissHudToast: () => {
    if (hudToastTimer !== null) {
      window.clearTimeout(hudToastTimer);
      hudToastTimer = null;
    }
    set({ hudToast: null });
  },
}));
