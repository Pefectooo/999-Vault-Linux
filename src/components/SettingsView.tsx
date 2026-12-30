import React, { useEffect, useRef, useState } from 'react';
import {
  FolderPlus,
  Trash2,
  RefreshCw,
  Palette,
  Sparkles,
  Mic2,
  Volume2,
  Plug,
  Cpu,
  Play,
  Pause,
  Square,
  Check,
  RotateCcw,
  Sliders,
  Layout,
  Download,
  Upload,
  Plus,
  X,
  Database,
  Bell,
  Moon,
  Shuffle,
  Scissors,
  Subtitles,
  Headphones,
  Wand2,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useThemeStore } from '../stores/useThemeStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useEqStore } from '../stores/useEqStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { useRadioStore } from '../stores/useRadioStore';
import { useKaraokeStore } from '../stores/useKaraokeStore';
import { useLyricSyncStore } from '../stores/useLyricSyncStore';
import { useStatsStore } from '../stores/useStatsStore';
import { useXpStore } from '../stores/useXpStore';
import { THEME_PRESETS, FONT_OPTIONS, LAYOUT_PRESETS } from '../constants/themes';
import { TRANSITION_STYLES } from '../audio/AudioEngine';
import { BatchJobController, buildAutoTagDryRun, buildTrackPatchFromDetail, runConcurrentBatch, syncSingleTrackLrc } from '../api/autoTagger';
import { buildCatalogMatchIndex, checkJuiceWrldHealth, fetchAllCatalogSongsCached, fetchJuiceWrldCovers } from '../api/juicewrldApi';
import { testGeniusToken } from '../api/geniusApi';
import { getRegisteredCacheSummary, getRendererHeapMB } from '../utils/memoryManager';
import { formatBytes } from '../utils/format';
import { vaultApi } from '../utils/vaultBridge';
import { KaraokeStudioControls } from './KaraokeStudioControls';
import { VaultHealthPanel } from './VaultHealthPanel';
import { AiStemsSettingsPanel } from './AiStemsSettingsPanel';
import { AiWordSyncSettingsTab } from './AiWordSyncSettingsTab';
import {
  formatBackupAge,
  inspectBackupBundle,
  isBackupOverdue,
  mergeBackupBundle,
  type VaultBackupBundle,
  type VaultBackupPreview,
} from '../utils/vaultBackup';
import type {
  AppLayoutConfig,
  TransitionStyle,
} from '../types';

const TABS = [
  { id: 'layout', label: 'App Layout & Interface', icon: <Layout size={15} /> },
  { id: 'library', label: 'Library & Batch Sync', icon: <FolderPlus size={15} /> },
  { id: 'appearance', label: 'Appearance & Scrollbars', icon: <Palette size={15} /> },
  { id: 'background', label: 'Animated Background', icon: <Sparkles size={15} /> },
  { id: 'karaoke', label: 'Karaoke Styles', icon: <Subtitles size={15} /> },
  { id: 'audio', label: 'Audio & Output', icon: <Volume2 size={15} /> },
  { id: 'ai-stems', label: 'AI Stems', icon: <Mic2 size={15} /> },
  { id: 'ai-word-sync', label: 'AI Word-Sync', icon: <Wand2 size={15} /> },
  { id: 'integrations', label: 'Integrations', icon: <Plug size={15} /> },
  { id: 'memory', label: 'Performance & Memory', icon: <Cpu size={15} /> },
] as const;

export const SettingsView: React.FC = () => {
  const settingsTab = useUIStore((s) => s.settingsTab);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const setEqModalOpen = useUIStore((s) => s.setEqModalOpen);
  const pushToast = useUIStore((s) => s.pushToast);

  const folders = useLibraryStore((s) => s.folders);
  const tracks = useLibraryStore((s) => s.tracks);
  const addFoldersAndScan = useLibraryStore((s) => s.addFoldersAndScan);
  const removeFolder = useLibraryStore((s) => s.removeFolder);
  const rescanLibrary = useLibraryStore((s) => s.rescanLibrary);
  const batchUpdateTracks = useLibraryStore((s) => s.batchUpdateTracks);

  const theme = useThemeStore();
  const effectiveTokens = theme.getEffectiveTokens();
  const player = usePlayerStore();
  const eq = useEqStore();
  const settings = useSettingsStore();

  const controllerRef = useRef<BatchJobController | null>(null);
  const themeImportRef = useRef<HTMLInputElement | null>(null);
  const [customThemeName, setCustomThemeName] = useState('');
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [jwHealth, setJwHealth] = useState<{ tested: boolean; ok: boolean; updatedAt?: string }>({ tested: false, ok: false });
  const [geniusStatus, setGeniusStatus] = useState<string | null>(null);
  const [rendererHeapMB, setRendererHeapMB] = useState<number | null>(null);
  const [cacheSummary, setCacheSummary] = useState<Array<{ name: string; entries: number; bytes: number }>>([]);
  const [sweeping, setSweeping] = useState(false);
  const [discordReconnecting, setDiscordReconnecting] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<{
    filePath: string;
    bundle: VaultBackupBundle;
    preview: VaultBackupPreview;
  } | null>(null);
  const [applyingBackup, setApplyingBackup] = useState(false);

  const hydrateAllVaultStores = async () => {
    await Promise.all([
      useLibraryStore.getState().hydrate(),
      usePlaylistStore.getState().hydrate(),
      useRadioStore.getState().hydrate(),
      useThemeStore.getState().hydrate(),
      useKaraokeStore.getState().hydrate(),
      useLyricSyncStore.getState().hydrate(),
      useStatsStore.getState().hydrate(),
      useSettingsStore.getState().hydrate(),
      useEqStore.getState().hydrate(),
      useXpStore.getState().hydrate(),
    ]);
  };

  const handlePickBackupPreview = async () => {
    const picked = await vaultApi.backup.pickFile();
    if (picked.cancelled) return;
    if (!picked.ok || !picked.data) {
      pushToast('Invalid Backup File', picked.error || 'Unable to read .json file', 'error');
      return;
    }
    const preview = inspectBackupBundle(picked.data);
    if (!preview.valid || !preview.bundle) {
      pushToast('Invalid Backup File', preview.error || 'Unsupported file format.', 'error');
      return;
    }
    setPendingBackup({
      filePath: picked.filePath || 'backup.json',
      bundle: preview.bundle,
      preview,
    });
  };

  const handleApplyPendingBackup = async (mode: 'merge' | 'replace') => {
    if (!pendingBackup) return;
    setApplyingBackup(true);
    try {
      let bundleToApply: VaultBackupBundle = pendingBackup.bundle;
      if (mode === 'merge') {
        const [library, playlists, radios, settingsStore, stats, games, pins, xpProfile] = await Promise.all([
          vaultApi.storage.read('library', null),
          vaultApi.storage.read('playlists', null),
          vaultApi.storage.read('radios', null),
          vaultApi.storage.read('settings', null),
          vaultApi.storage.read('stats', null),
          vaultApi.storage.read('games', null),
          vaultApi.storage.read('pins', null),
          vaultApi.storage.read('xp-profile', null),
        ]);
        bundleToApply = mergeBackupBundle(
          {
            library,
            playlists,
            radios,
            settings: settingsStore,
            stats,
            games,
            pins,
            'xp-profile': xpProfile,
          },
          pendingBackup.bundle
        );
      }
      const res = await vaultApi.backup.applyBundle(bundleToApply as unknown as Record<string, unknown>);
      if (!res.ok) {
        pushToast('Restore Failed', res.error || 'Unable to save backup.', 'error');
        return;
      }
      await hydrateAllVaultStores();
      setPendingBackup(null);
      pushToast(
        mode === 'merge' ? 'Backup Merged' : 'Full Backup Restored',
        `${res.storesRestored ?? 0} stores and ${res.lyricsRestored ?? 0} lyrics files updated`,
        'success'
      );
    } finally {
      setApplyingBackup(false);
    }
  };

  useEffect(() => {
    if (settingsTab === 'audio' && navigator.mediaDevices?.enumerateDevices) {
      void navigator.mediaDevices.enumerateDevices().then((list) => {
        setAudioDevices(list.filter((d) => d.kind === 'audiooutput'));
      }).catch(() => {});
    }
    if (settingsTab === 'memory') {
      void settings.refreshMemoryStats();
      setRendererHeapMB(getRendererHeapMB());
      setCacheSummary(getRegisteredCacheSummary());
      const id = window.setInterval(() => {
        void settings.refreshMemoryStats();
        setRendererHeapMB(getRendererHeapMB());
        setCacheSummary(getRegisteredCacheSummary());
      }, 3000);
      return () => window.clearInterval(id);
    }
    if (settingsTab === 'integrations') {
      void settings.refreshIntegrationStatuses();
      const id = window.setInterval(() => {
        void settings.refreshIntegrationStatuses();
      }, 3000);
      return () => window.clearInterval(id);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsTab]);

  // Batch LRC Sync
  const startBatchLrcSync = async () => {
    if (tracks.length === 0) {
      pushToast('No local tracks', 'Add a music folder first.', 'warning');
      return;
    }
    const ctrl = new BatchJobController();
    controllerRef.current = ctrl;
    settings.updateBatchJob({
      kind: 'lrc-sync',
      running: true,
      paused: false,
      total: tracks.length,
      done: 0,
      matched: 0,
      failed: 0,
      currentLabel: 'Starting .LRC sync...',
      message: '',
      previewItems: [],
    });

    settings.updateBatchJob({ currentLabel: 'Loading juicewrld.io catalog index...' });
    const catalog = await fetchAllCatalogSongsCached().catch(() => []);
    const catalogIndex = catalog.length > 0 ? buildCatalogMatchIndex(catalog) : null;

    let done = 0;
    let matched = 0;
    let failed = 0;
    let lastUiAt = 0;
    const pendingPatches: Array<{ trackId: string; patch: Partial<typeof tracks[number]> }> = [];

    await runConcurrentBatch(tracks, ctrl, 4, async (track) => {
      try {
        const res = await syncSingleTrackLrc(track, settings.writeSidecarLrc, catalogIndex);
        if (res.ok) {
          matched++;
          pendingPatches.push({
            trackId: track.id,
            patch: {
              hasSyncedLyrics: Boolean(res.synced),
              lrcPath: res.lrcPath ?? track.lrcPath,
              juicewrldId: res.songId ?? track.juicewrldId,
            },
          });
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
      done++;
      const now = Date.now();
      if (pendingPatches.length >= 12) {
        batchUpdateTracks(pendingPatches.splice(0, pendingPatches.length));
      }
      if (done === tracks.length || now - lastUiAt >= 120) {
        lastUiAt = now;
        settings.updateBatchJob({ done, matched, failed, currentLabel: track.title });
      }
    });

    if (pendingPatches.length > 0) {
      batchUpdateTracks(pendingPatches);
    }

    settings.updateBatchJob({
      running: false,
      paused: false,
      done,
      matched,
      failed,
      currentLabel: ctrl.cancelled ? 'Cancelled' : 'Complete',
      message: `Synced ${matched} .LRC file(s), ${failed} skipped/unavailable.`,
    });
    pushToast('Batch .LRC Sync Finished', `${matched} synced · ${failed} skipped`, 'success');
  };

  // Batch Auto-Tag Dry-Run Preview
  const startAutoTagPreview = async () => {
    if (tracks.length === 0) {
      pushToast('No local tracks', 'Add a music folder first.', 'warning');
      return;
    }
    const ctrl = new BatchJobController();
    controllerRef.current = ctrl;
    settings.updateBatchJob({
      kind: 'auto-tag-preview',
      running: true,
      paused: false,
      total: tracks.length,
      done: 0,
      matched: 0,
      failed: 0,
      currentLabel: 'Scanning matches on juicewrld.io...',
      message: '',
      previewItems: [],
    });

    const items = await buildAutoTagDryRun(tracks, ctrl, (done, total, matched, failed, current, snapshot) => {
      settings.updateBatchJob({ done, total, matched, failed, currentLabel: current, previewItems: snapshot });
    });

    settings.updateBatchJob({
      running: false,
      paused: false,
      currentLabel: ctrl.cancelled ? 'Preview cancelled' : 'Preview ready — review matches below',
      message: `Found ${items.length} matches across ${tracks.length} local files.`,
      previewItems: items,
    });
  };

  const applyApprovedAutoTags = async () => {
    const approved = settings.batchJob.previewItems.filter((i) => i.apply);
    if (approved.length === 0) return;
    const ctrl = new BatchJobController();
    controllerRef.current = ctrl;
    settings.updateBatchJob({
      kind: 'auto-tag-apply',
      running: true,
      paused: false,
      total: approved.length,
      done: 0,
      matched: 0,
      failed: 0,
      currentLabel: 'Applying metadata & covers...',
    });

    const byId = new Map(tracks.map((t) => [t.id, t]));
    const patches: Array<{ trackId: string; patch: ReturnType<typeof buildTrackPatchFromDetail> }> = [];
    let done = 0;
    let lastUiAt = 0;

    await runConcurrentBatch(approved, ctrl, 4, async (item) => {
      const track = byId.get(item.trackId);
      if (track) {
        const covers = await fetchJuiceWrldCovers(item.detail.id).catch(() => []);
        patches.push({ trackId: track.id, patch: buildTrackPatchFromDetail(track, item.detail, covers) });
      }
      done++;
      const now = Date.now();
      if (done === approved.length || now - lastUiAt >= 120) {
        lastUiAt = now;
        settings.updateBatchJob({ done, matched: patches.length, currentLabel: item.matchedTitle });
      }
    });

    batchUpdateTracks(patches);
    settings.updateBatchJob({
      running: false,
      paused: false,
      done,
      matched: patches.length,
      currentLabel: ctrl.cancelled ? 'Cancelled' : 'Applied successfully',
      message: `Updated metadata & alternate covers for ${patches.length} track(s).`,
      previewItems: [],
    });
    pushToast('Library Auto-Tagged', `Updated ${patches.length} track(s)`, 'success');
  };

  const job = settings.batchJob;

  return (
    <div className="h-full flex min-h-0">
      {/* Inner Settings Nav */}
      <nav className="w-48 xl:w-52 shrink-0 border-r border-[var(--border-subtle)] p-3.5 overflow-y-auto space-y-1">
        <h1 className="text-lg font-bold text-white px-3 mb-4">Settings</h1>
        {TABS.map((t) => {
          const active = settingsTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSettingsTab(t.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-left transition ${
                active
                  ? 'bg-white/[0.1] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              <span style={active ? { color: 'var(--accent)' } : undefined}>{t.icon}</span>
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Settings Content */}
      <div className="flex-1 w-full min-w-0 overflow-y-auto">
        <div className="@container max-w-4xl mx-auto px-6 md:px-8 py-6 space-y-6">
        {/* TAB 0: APP LAYOUT & INTERFACE */}
        {settingsTab === 'layout' && (
          <>
            <section className="vault-glass rounded-2xl border p-6 space-y-4">
              <div>
                <h2 className="text-lg font-bold text-white">Workspace Presets ({LAYOUT_PRESETS.length})</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  One-click Apple Music / Liquid Glass workspace layouts applied live across the player.
                </p>
              </div>
              <div className="grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 gap-3">
                {LAYOUT_PRESETS.map((p) => {
                  const active = theme.layout.layoutPresetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        theme.applyLayoutPreset(p.id);
                        useUIStore.getState().pushHudToast('Workspace preset applied', p.name, 'success');
                      }}
                      className={`p-3.5 rounded-2xl border text-left transition flex flex-col gap-2.5 ${
                        active
                          ? 'ring-2 border-[var(--accent)] bg-white/[0.09]'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-9 h-5 rounded-md border border-white/20 shrink-0 flex overflow-hidden"
                            style={{ background: p.swatch[0] }}
                          >
                            <span className="flex-1 h-full" style={{ background: p.swatch[0] }} />
                            <span className="w-2.5 h-full" style={{ background: p.swatch[1] }} />
                            <span className="w-2.5 h-full" style={{ background: p.swatch[2] }} />
                          </span>
                          <span className="text-xs font-bold text-white truncate">{p.name}</span>
                        </div>
                        {active && (
                          <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-white/15 text-[var(--accent)] shrink-0">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">{p.description}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="vault-glass rounded-2xl border p-6 space-y-5">
              <h2 className="text-lg font-bold text-white">Layout, Density &amp; Motion</h2>

              <div className="grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Sidebar Mode</label>
                  <select
                    value={theme.layout.sidebarWidth === 'hidden' ? 'hidden' : theme.sidebarLayout === 'floating' ? 'floating' : theme.layout.sidebarWidth}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === 'floating') {
                        theme.setSidebarLayout('floating');
                      } else if (v === 'compact') {
                        theme.setSidebarLayout('compact');
                      } else if (v === 'hidden') {
                        theme.setLayoutConfig({ sidebarWidth: 'hidden' });
                      } else {
                        theme.setSidebarLayout('expanded');
                        theme.setLayoutConfig({ sidebarWidth: v as AppLayoutConfig['sidebarWidth'] });
                      }
                    }}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="compact">Compact (Icons)</option>
                    <option value="standard">Standard</option>
                    <option value="wide">Wide</option>
                    <option value="floating">Floating Glass</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Top Bar Style</label>
                  <select
                    value={theme.layout.topBarStyle}
                    onChange={(e) => theme.setLayoutConfig({ topBarStyle: e.target.value as AppLayoutConfig['topBarStyle'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="standard">Standard (58px)</option>
                    <option value="compact">Compact (48px)</option>
                    <option value="minimal">Minimal Pill Bar</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Right Panel Position</label>
                  <select
                    value={theme.layout.lyricsPanelPosition}
                    onChange={(e) => theme.setLayoutConfig({ lyricsPanelPosition: e.target.value as AppLayoutConfig['lyricsPanelPosition'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="right">Right</option>
                    <option value="left">Left</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Right Panel Cover Size</label>
                  <select
                    value={theme.layout.rightPanelCoverSize ?? 'balanced'}
                    onChange={(e) => theme.setLayoutConfig({ rightPanelCoverSize: e.target.value as AppLayoutConfig['rightPanelCoverSize'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="compact">Compact (112px)</option>
                    <option value="balanced">Balanced (144px)</option>
                    <option value="large">Large (180px)</option>
                    <option value="hidden">Hidden (Mini Row)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Player Dock Style</label>
                  <select
                    value={theme.layout.playerDockStyle}
                    onChange={(e) => theme.setLayoutConfig({ playerDockStyle: e.target.value as AppLayoutConfig['playerDockStyle'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="docked">Full-Width Docked</option>
                    <option value="floating">Floating Capsule</option>
                    <option value="pill-island">Pill Island</option>
                    <option value="ultra-slim">Ultra-Slim (60px)</option>
                    <option value="adaptive-glow">Adaptive Glow Glass</option>
                    <option value="edge-progress">Edge Progress Bar</option>
                    <option value="minimal-matte">Minimal Matte Obsidian</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Playbar / Scrubber Style</label>
                  <select
                    value={theme.layout.scrubberStyle}
                    onChange={(e) => theme.setLayoutConfig({ scrubberStyle: e.target.value as AppLayoutConfig['scrubberStyle'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="line">Minimal Hairline</option>
                    <option value="pill">Smooth Pill</option>
                    <option value="waveform">Slim Waveform Bars</option>
                    <option value="neon">Neon Glow Line</option>
                    <option value="segmented">Segmented LED</option>
                    <option value="ribbon">Liquid Ribbon</option>
                    <option value="dots">Timeline Dots</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Library View</label>
                  <select
                    value={theme.layout.libraryViewMode}
                    onChange={(e) => theme.setLayoutConfig({ libraryViewMode: e.target.value as AppLayoutConfig['libraryViewMode'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="table">Table List</option>
                    <option value="compact-table">Compact Table (44px)</option>
                    <option value="grid">Artwork Grid</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Row Spacing Density</label>
                  <select
                    value={theme.layout.rowDensity}
                    onChange={(e) => theme.setLayoutConfig({ rowDensity: e.target.value as AppLayoutConfig['rowDensity'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="compact">Compact (50px)</option>
                    <option value="comfortable">Comfortable (60px)</option>
                    <option value="spacious">Spacious (70px)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Content Padding Density</label>
                  <select
                    value={theme.layout.contentDensity ?? 'balanced'}
                    onChange={(e) => theme.setLayoutConfig({ contentDensity: e.target.value as AppLayoutConfig['contentDensity'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="compact">Cozy (Compact)</option>
                    <option value="balanced">Balanced</option>
                    <option value="spacious">Airy (Spacious)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Artwork Shadow Depth</label>
                  <select
                    value={theme.layout.artworkShadow}
                    onChange={(e) => theme.setLayoutConfig({ artworkShadow: e.target.value as AppLayoutConfig['artworkShadow'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="flat">Flat</option>
                    <option value="soft">Soft</option>
                    <option value="dramatic">Dramatic</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">UI Animation Speed</label>
                  <select
                    value={theme.layout.animationSpeed}
                    onChange={(e) => theme.setLayoutConfig({ animationSpeed: e.target.value as AppLayoutConfig['animationSpeed'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="off">Off (Instant)</option>
                    <option value="fast">Fast</option>
                    <option value="smooth">Smooth</option>
                    <option value="cinematic">Cinematic</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Accent Button Style</label>
                  <select
                    value={theme.layout.accentButtonStyle}
                    onChange={(e) => theme.setLayoutConfig({ accentButtonStyle: e.target.value as AppLayoutConfig['accentButtonStyle'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="solid">Solid Fill</option>
                    <option value="gradient">Gradient</option>
                    <option value="outline">Outline</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">UI Corner Style</label>
                  <select
                    value={theme.layout.cornerStyle}
                    onChange={(e) => theme.setLayoutConfig({ cornerStyle: e.target.value as AppLayoutConfig['cornerStyle'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="sharp">Sharp (4px)</option>
                    <option value="subtle">Subtle (8px)</option>
                    <option value="balanced">Balanced (12px)</option>
                    <option value="soft">Soft (16px)</option>
                    <option value="pill">Ultra Round (20px)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Surface Material</label>
                  <select
                    value={theme.layout.surfaceMaterial}
                    onChange={(e) => theme.setLayoutConfig({ surfaceMaterial: e.target.value as AppLayoutConfig['surfaceMaterial'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="liquid-glass">Liquid Glass</option>
                    <option value="frosted-glass">Frosted Glass</option>
                    <option value="flat-matte">Flat Matte</option>
                    <option value="crisp-border">Crisp Border</option>
                    <option value="elevated">Elevated</option>
                  </select>
                </div>
              </div>

              {/* Granular Dimensions, Cover Glow & Ambient Wash */}
              <div className="pt-4 border-t border-[var(--border-subtle)] grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 gap-4">
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Left Sidebar Width</span>
                    <span className="font-mono text-white">{theme.layout.sidebarPx ?? 236}px</span>
                  </div>
                  <input type="range" min={180} max={320} step={4} value={theme.layout.sidebarPx ?? 236} onChange={(e) => theme.setLayoutConfig({ sidebarPx: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Right Panel Width</span>
                    <span className="font-mono text-white">{theme.layout.rightPanelPx ?? 328}px</span>
                  </div>
                  <input type="range" min={260} max={440} step={4} value={theme.layout.rightPanelPx ?? 328} onChange={(e) => theme.setLayoutConfig({ rightPanelPx: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Cover Corner Radius</span>
                    <span className="font-mono text-white">{theme.layout.coverRadiusPx ?? 14}px</span>
                  </div>
                  <input type="range" min={0} max={28} step={1} value={theme.layout.coverRadiusPx ?? 14} onChange={(e) => theme.setLayoutConfig({ coverRadiusPx: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Cover Back-Glow</span>
                    <span className="font-mono text-white">{Math.round((theme.layout.coverGlowIntensity ?? 0.32) * 100)}%</span>
                  </div>
                  <input type="range" min={0} max={1} step={0.02} value={theme.layout.coverGlowIntensity ?? 0.32} onChange={(e) => theme.setLayoutConfig({ coverGlowIntensity: parseFloat(e.target.value) })} className="vault-slider w-full" />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Ambient Cover Wash</span>
                    <span className="font-mono text-white">{Math.round((theme.layout.ambientCoverOpacity ?? 0.34) * 100)}%</span>
                  </div>
                  <input type="range" min={0} max={0.85} step={0.02} value={theme.layout.ambientCoverOpacity ?? 0.34} onChange={(e) => theme.setLayoutConfig({ ambientCoverOpacity: parseFloat(e.target.value) })} className="vault-slider w-full" />
                </div>

                <div className="flex flex-col gap-2 justify-end">
                  <label className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] text-xs cursor-pointer">
                    <span className="text-[var(--text-secondary)]">Ambient Cover Glow</span>
                    <input type="checkbox" checked={theme.layout.ambientCoverEnabled !== false} onChange={(e) => theme.setLayoutConfig({ ambientCoverEnabled: e.target.checked })} className="accent-[var(--accent)]" />
                  </label>
                  <label className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] text-xs cursor-pointer">
                    <span className="text-[var(--text-secondary)]">Card Hover Lift</span>
                    <input type="checkbox" checked={theme.layout.hoverLiftEnabled !== false} onChange={(e) => theme.setLayoutConfig({ hoverLiftEnabled: e.target.checked })} className="accent-[var(--accent)]" />
                  </label>
                </div>
              </div>

              {/* Typography & Scale */}
              <div className="pt-4 border-t border-[var(--border-subtle)] grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Global UI Font Family</label>
                  <select
                    value={effectiveTokens.fontFamily}
                    onChange={(e) => theme.setTokenOverride('fontFamily', e.target.value)}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    {FONT_OPTIONS.map((f) => (
                      <option key={f.id} value={f.value}>{f.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Global UI Scale</span>
                    <span className="font-mono text-white">{theme.layout.uiScalePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={85}
                    max={115}
                    step={1}
                    value={theme.layout.uiScalePct}
                    onChange={(e) => theme.setLayoutConfig({ uiScalePct: parseInt(e.target.value, 10) })}
                    className="vault-slider w-full"
                  />
                </div>

                <label className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] text-xs cursor-pointer">
                  <span className="text-[var(--text-secondary)]">Monospace Numbers</span>
                  <input
                    type="checkbox"
                    checked={theme.layout.monospaceNumbers}
                    onChange={(e) => theme.setLayoutConfig({ monospaceNumbers: e.target.checked })}
                    className="accent-[var(--accent)]"
                  />
                </label>
              </div>

              {/* Quick Colors, Dual-Accent & Scrollbars */}
              <div className="pt-4 border-t border-[var(--border-subtle)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-white">Colors, Dual-Accent &amp; Scrollbars</div>
                  <label className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-[var(--border-subtle)] text-xs cursor-pointer">
                    <span className="text-[var(--text-secondary)]">High-Contrast Mode</span>
                    <input
                      type="checkbox"
                      checked={Boolean(theme.layout.highContrastMode)}
                      onChange={(e) => theme.setLayoutConfig({ highContrastMode: e.target.checked })}
                      className="accent-[var(--accent)]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 @md:grid-cols-3 gap-3">
                  <label className="min-w-0 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs cursor-pointer">
                    <span className="text-[var(--text-secondary)]">Primary Accent</span>
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(effectiveTokens.accent) ? effectiveTokens.accent : '#f59e0b'}
                      onChange={(e) => {
                        theme.setAdaptiveEnabled(false);
                        theme.setTokenOverride('accent', e.target.value);
                      }}
                      className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 shrink-0"
                    />
                  </label>
                  <label className="min-w-0 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs cursor-pointer">
                    <span className="text-[var(--text-secondary)]">Secondary Accent</span>
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(effectiveTokens.accentSecondary) ? effectiveTokens.accentSecondary : '#fb7185'}
                      onChange={(e) => {
                        theme.setAdaptiveEnabled(false);
                        theme.setTokenOverride('accentSecondary', e.target.value);
                      }}
                      className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 shrink-0"
                    />
                  </label>
                  <label className="min-w-0 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs cursor-pointer">
                    <span className="text-[var(--text-secondary)]">Surface Background</span>
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(effectiveTokens.bgElevated) ? effectiveTokens.bgElevated : '#12141c'}
                      onChange={(e) => theme.setTokenOverride('bgElevated', e.target.value)}
                      className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0 shrink-0"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 @md:grid-cols-2 gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)]">
                  <div>
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className="text-[var(--text-secondary)]">Dual-Accent Gradient Angle</span>
                      <span className="font-mono tabular-nums text-white">{theme.layout.accentGradientAngle ?? 135}°</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={5}
                      value={theme.layout.accentGradientAngle ?? 135}
                      onChange={(e) => theme.setLayoutConfig({ accentGradientAngle: parseInt(e.target.value, 10) })}
                      className="vault-slider w-full"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <div
                      className="h-8 flex-1 rounded-lg border border-white/15 shadow-inner"
                      style={{ background: 'var(--accent-gradient)' }}
                    />
                    <button
                      type="button"
                      onClick={() => theme.setLayoutConfig({ accentButtonStyle: theme.layout.accentButtonStyle === 'gradient' ? 'solid' : 'gradient' })}
                      className="px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 border border-white/12 transition"
                      style={
                        theme.layout.accentButtonStyle === 'gradient'
                          ? { background: 'var(--accent-gradient)', color: 'var(--accent-contrast)', borderColor: 'transparent' }
                          : { background: 'rgba(255,255,255,0.06)', color: '#ffffff' }
                      }
                    >
                      {theme.layout.accentButtonStyle === 'gradient' ? 'Gradient Active' : 'Use Gradient'}
                    </button>
                  </div>
                </div>

                {/* Scrollbar Full Controls */}
                <div className="p-3.5 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-white">Scrollbar Customization</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-black/30 border border-white/[0.06]">
                        {(['gray', 'adaptive', 'custom'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => theme.setScrollbarMode(mode)}
                            className={`py-1 px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap transition ${
                              theme.scrollbarMode === mode
                                ? 'bg-white text-black'
                                : 'text-[var(--text-muted)] hover:text-white'
                            }`}
                          >
                            {mode === 'gray' ? 'Gray' : mode === 'adaptive' ? 'Adaptive' : 'Custom'}
                          </button>
                        ))}
                      </div>
                      {theme.scrollbarMode === 'custom' && (
                        <input
                          type="color"
                          value={theme.layout.scrollbarCustomColor}
                          onChange={(e) => theme.setLayoutConfig({ scrollbarCustomColor: e.target.value })}
                          className="w-7 h-7 rounded cursor-pointer bg-transparent border-0 shrink-0"
                          title="Custom Scrollbar Color"
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-4 gap-3 items-end">
                    <div>
                      <div className="flex justify-between text-xs mb-1.5">
                        <span className="text-[var(--text-secondary)]">Width</span>
                        <span className="font-mono tabular-nums text-white">{theme.layout.scrollbarWidthPx}px</span>
                      </div>
                      <input
                        type="range"
                        min={4}
                        max={14}
                        step={1}
                        value={theme.layout.scrollbarWidthPx}
                        onChange={(e) => theme.setLayoutConfig({ scrollbarWidthPx: parseInt(e.target.value, 10) })}
                        className="vault-slider w-full"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1.5">
                        <span className="text-[var(--text-secondary)]">Opacity</span>
                        <span className="font-mono tabular-nums text-white">{Math.round((theme.layout.scrollbarOpacity ?? 0.65) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={1}
                        step={0.05}
                        value={theme.layout.scrollbarOpacity ?? 0.65}
                        onChange={(e) => theme.setLayoutConfig({ scrollbarOpacity: parseFloat(e.target.value) })}
                        className="vault-slider w-full"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Shape</label>
                      <select
                        value={theme.layout.scrollbarShape ?? 'pill'}
                        onChange={(e) => theme.setLayoutConfig({ scrollbarShape: e.target.value as 'pill' | 'rounded' | 'sharp' })}
                        className="vault-input w-full px-2.5 py-1.5 rounded-lg text-xs outline-none"
                      >
                        <option value="pill">Pill (Full Round)</option>
                        <option value="rounded">Rounded (4px)</option>
                        <option value="sharp">Sharp (Square)</option>
                      </select>
                    </div>
                    <label className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white/[0.03] border border-[var(--border-subtle)] text-xs cursor-pointer">
                      <span className="text-[var(--text-secondary)] whitespace-nowrap">Auto-Hide</span>
                      <input
                        type="checkbox"
                        checked={Boolean(theme.layout.scrollbarAutoHide)}
                        onChange={(e) => theme.setLayoutConfig({ scrollbarAutoHide: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {/* TAB 1: LIBRARY & BATCH SYNC */}
        {settingsTab === 'library' && (
          <>
            <section className="vault-glass rounded-2xl border p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-white">Local Music Folders</h2>
                  <p className="text-xs text-[var(--text-muted)]">100% local Linux directories — never uploaded anywhere.</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void addFoldersAndScan()}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
                    style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    <FolderPlus size={14} /> Add Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => void rescanLibrary()}
                    disabled={folders.length === 0}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-xs text-white whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    <RefreshCw size={13} /> Rescan
                  </button>
                </div>
              </div>

              {folders.length === 0 ? (
                <div className="p-4 rounded-xl bg-white/[0.03] border border-dashed border-white/15 text-xs text-[var(--text-muted)]">
                  No folders added yet. Click &ldquo;Add Folder&rdquo; to index your Juice WRLD collection.
                </div>
              ) : (
                <div className="space-y-2">
                  {folders.map((folder) => (
                    <div key={folder} className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                      <span className="text-xs font-mono text-white truncate">{folder}</span>
                      <button
                        type="button"
                        onClick={() => void removeFolder(folder)}
                        className="p-1.5 rounded-lg hover:bg-rose-500/20 text-[var(--text-muted)] hover:text-rose-400"
                        title="Remove folder from vault"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Live Folder Watcher */}
              <div className="pt-3 border-t border-[var(--border-subtle)] flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-white">Live Folder Watcher</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold font-mono tabular-nums ${
                        settings.watcherStatus.enabled && settings.watcherStatus.watchingCount > 0
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/[0.08] text-[var(--text-muted)]'
                      }`}
                    >
                      {!vaultApi.isElectron
                        ? 'Desktop only'
                        : settings.watcherStatus.enabled && settings.watcherStatus.watchingCount > 0
                          ? `Watching ${settings.watcherStatus.watchingCount} dir${settings.watcherStatus.watchingCount === 1 ? '' : 's'}`
                          : settings.folderWatcherEnabled
                            ? 'Idle'
                            : 'Paused'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] max-w-xl">
                    Automatically imports newly dropped audio files and removes deleted files from your watched folders without requiring a full rescan.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Toggle live folder watcher"
                  aria-checked={settings.folderWatcherEnabled}
                  onClick={() => void settings.setFolderWatcherEnabled(!settings.folderWatcherEnabled)}
                  className={`w-11 h-6 rounded-full relative transition shrink-0 ${settings.folderWatcherEnabled ? '' : 'bg-white/20'}`}
                  style={settings.folderWatcherEnabled ? { background: 'var(--accent)' } : undefined}
                >
                  <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${settings.folderWatcherEnabled ? 'left-[22px]' : 'left-0.5'}`} />
                </button>
              </div>
            </section>

            {/* Batch Sync & Auto-Tagging */}
            <section className="vault-glass rounded-2xl border p-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-white">Batch .LRC Sync &amp; Auto-Tagging</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Politely rate-limited against juicewrld.io (≤100 req/min with ETag caching) with pause, resume, and cancel.
                </p>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.writeSidecarLrc}
                  onChange={(e) => settings.setWriteSidecarLrc(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Also save sidecar <code className="text-white">.lrc</code> files next to local audio files</span>
              </label>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={job.running}
                  onClick={() => void startBatchLrcSync()}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-40"
                  style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  <Mic2 size={14} /> Sync All .LRC Files
                </button>
                <button
                  type="button"
                  disabled={job.running}
                  onClick={() => void startAutoTagPreview()}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/12 text-xs font-semibold text-white transition disabled:opacity-40"
                >
                  <Sparkles size={14} /> Auto-Tag Entire Library (Dry-Run Preview)
                </button>
              </div>

              {(job.running || job.message || job.total > 0) && (
                <div className="p-4 rounded-xl bg-black/35 border border-white/10 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white truncate">{job.currentLabel || job.message}</span>
                    <span className="font-mono text-[var(--text-muted)] shrink-0 ml-2">
                      {job.done}/{job.total} • {job.matched} matched • {job.failed} skipped
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-150"
                      style={{
                        background: 'var(--accent)',
                        width: job.total > 0 ? `${Math.round((job.done / job.total) * 100)}%` : '0%',
                      }}
                    />
                  </div>
                  {job.message && <p className="text-[11px] text-[var(--text-secondary)]">{job.message}</p>}

                  {job.running && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (job.paused) {
                            controllerRef.current?.resume();
                            settings.updateBatchJob({ paused: false });
                          } else {
                            controllerRef.current?.pause();
                            settings.updateBatchJob({ paused: true });
                          }
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs text-white"
                      >
                        {job.paused ? <Play size={12} /> : <Pause size={12} />}
                        <span>{job.paused ? 'Resume' : 'Pause'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          controllerRef.current?.cancel();
                          settings.updateBatchJob({ running: false, paused: false, currentLabel: 'Cancelled' });
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs text-rose-300"
                      >
                        <Square size={11} /> Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Dry-Run Preview Diff Table */}
              {!job.running && job.previewItems.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      Dry-Run Matches ({job.previewItems.filter((i) => i.apply).length}/{job.previewItems.length} selected)
                    </span>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => settings.setAllPreviewItemsApply(true)} className="text-[11px] text-[var(--text-secondary)] hover:text-white">Select All</button>
                      <button type="button" onClick={() => settings.setAllPreviewItemsApply(false)} className="text-[11px] text-[var(--text-secondary)] hover:text-white">None</button>
                      <button
                        type="button"
                        onClick={() => void applyApprovedAutoTags()}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold"
                        style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                      >
                        <Check size={13} /> Apply Selected Tags
                      </button>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/[0.06]">
                    {job.previewItems.map((it) => (
                      <label key={it.trackId} className="flex items-center gap-3 px-3.5 py-2.5 text-xs hover:bg-white/[0.04] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={it.apply}
                          onChange={() => settings.togglePreviewItemApply(it.trackId)}
                          className="accent-[var(--accent)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-white font-medium truncate">
                            {it.currentTitle} <span className="text-[var(--text-muted)]">→</span> {it.matchedTitle}
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                            {it.eraCode ?? 'No era'} · {it.status ?? '—'} · {it.producers.slice(0, 2).join(', ') || 'No producer listed'}
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-emerald-400">{Math.round(it.confidence * 100)}%</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Persistent Database & Backup */}
            <section className="vault-glass rounded-2xl border p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <Database size={17} style={{ color: 'var(--accent)' }} />
                    <span>Persistent Database &amp; Backups</span>
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    All synced metadata, alternate covers, <code className="text-white">.lrc</code> lyrics, playlists, custom radios, presets, and verified 70%+ stats are saved atomically inside your Linux userData directory and are <strong className="text-white/85">never wiped</strong> when rebuilding with <code className="text-white">install.sh</code>.
                  </p>
                </div>
              </div>

              <div className="px-3.5 py-2.5 rounded-xl bg-black/30 border border-white/[0.08] text-[11px] font-mono text-[var(--text-secondary)] break-all">
                DB Path: <span className="text-white">{settings.dbPath || '~/.config/999-vault-linux/vault-db.json'}</span>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void vaultApi.backup.export().then((res) => {
                      if (res.cancelled) return;
                      if (res.ok) {
                        settings.markBackupCompleted();
                        pushToast('Backup Exported', res.filePath || 'Saved backup JSON', 'success');
                      } else {
                        pushToast('Backup Failed', res.error || 'Unknown error', 'error');
                      }
                    });
                  }}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition hover:brightness-110"
                  style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                >
                  <Download size={13.5} /> Export Full Backup (.json)
                </button>
                <button
                  type="button"
                  onClick={() => void handlePickBackupPreview()}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/12 text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
                >
                  <Upload size={13.5} /> Import with Preview (.json)
                </button>
                <button
                  type="button"
                  disabled={tracks.length === 0}
                  onClick={() => {
                    void usePlaylistStore.getState().exportTracksAsM3u8('999 Vault Full Library', tracks).then((saved) => {
                      if (saved) pushToast('Exported Vault .M3U8', saved, 'success');
                    });
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-white transition disabled:opacity-40"
                >
                  <Download size={13} /> Export Vault (.M3U8)
                </button>
                <button
                  type="button"
                  disabled={tracks.filter((t) => t.isFavorite).length === 0}
                  onClick={() => {
                    const favs = tracks.filter((t) => t.isFavorite);
                    void usePlaylistStore.getState().exportTracksAsM3u8('999 Vault Favorites', favs).then((saved) => {
                      if (saved) pushToast('Exported Favorites .M3U8', saved, 'success');
                    });
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-white transition disabled:opacity-40"
                >
                  <Download size={13} /> Export Favorites (.M3U8)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void usePlaylistStore.getState().importPlaylistM3u8().then((res) => {
                      if (res.cancelled) return;
                      if (res.playlist) {
                        pushToast('Imported .M3U8', `${res.playlist.name} (${res.matchedCount} matched)`, 'success');
                      }
                    });
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-white transition"
                >
                  <Upload size={13} /> Import (.M3U8)
                </button>
              </div>

              {/* Auto-Backup Reminder Schedule */}
              {(() => {
                const overdue =
                  settings.autoBackupEnabled &&
                  isBackupOverdue(settings.lastBackupAt, settings.backupReminderDays);
                return (
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-white">
                        <Bell size={13.5} style={{ color: overdue ? '#f59e0b' : 'var(--accent)' }} />
                        <span>Auto-Backup Reminder</span>
                        {overdue && (
                          <span className="text-[10px] font-mono font-bold text-amber-400">OVERDUE</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                        {formatBackupAge(settings.lastBackupAt)}
                        {settings.lastBackupAt
                          ? ` (${new Date(settings.lastBackupAt).toLocaleDateString()})`
                          : ' · Prompts on launch when overdue'}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {(
                        [
                          [0, 'Off'],
                          [7, '7d'],
                          [14, '14d'],
                          [30, '30d'],
                        ] as const
                      ).map(([days, label]) => {
                        const active =
                          (days === 0 && (!settings.autoBackupEnabled || settings.backupReminderDays === 0)) ||
                          (days > 0 && settings.autoBackupEnabled && settings.backupReminderDays === days);
                        return (
                          <button
                            key={days}
                            type="button"
                            onClick={() => settings.setBackupReminderDays(days)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold transition whitespace-nowrap ${
                              active
                                ? 'bg-white text-black'
                                : 'bg-white/[0.06] text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.12]'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {pendingBackup && (
                <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/[0.07] p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-emerald-200">
                        Backup Preview Before Import
                      </div>
                      <div className="text-[11px] font-mono text-white/65 truncate mt-0.5">
                        {pendingBackup.filePath}
                        {pendingBackup.preview.exportedAt
                          ? ` · ${new Date(pendingBackup.preview.exportedAt).toLocaleString()}`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingBackup(null)}
                      className="p-1 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.08] transition"
                      aria-label="Close backup preview"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-lg bg-black/30 border border-white/[0.07] px-3 py-2">
                      <div className="text-[10px] text-white/50 uppercase">Tracks / Favorites</div>
                      <div className="font-mono font-semibold text-white tabular-nums">
                        {pendingBackup.preview.trackCount} / {pendingBackup.preview.favoriteCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-black/30 border border-white/[0.07] px-3 py-2">
                      <div className="text-[10px] text-white/50 uppercase">Playlists / Stations</div>
                      <div className="font-mono font-semibold text-white tabular-nums">
                        {pendingBackup.preview.playlistCount} / {pendingBackup.preview.radioCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-black/30 border border-white/[0.07] px-3 py-2">
                      <div className="text-[10px] text-white/50 uppercase">Cues / Chapters</div>
                      <div className="font-mono font-semibold text-white tabular-nums">
                        {pendingBackup.preview.cuePointCount} / {pendingBackup.preview.chapterCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-black/30 border border-white/[0.07] px-3 py-2">
                      <div className="text-[10px] text-white/50 uppercase">Lyrics / EQ Profiles</div>
                      <div className="font-mono font-semibold text-white tabular-nums">
                        {pendingBackup.preview.lyricsCount} / {pendingBackup.preview.deviceProfileCount}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={applyingBackup}
                      onClick={() => void handleApplyPendingBackup('merge')}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition whitespace-nowrap shrink-0 disabled:opacity-50"
                      style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                    >
                      <Check size={13.5} />
                      {applyingBackup ? 'Saving...' : 'Merge with Current Vault'}
                    </button>
                    <button
                      type="button"
                      disabled={applyingBackup}
                      onClick={() => void handleApplyPendingBackup('replace')}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-xs font-semibold text-amber-200 transition whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Upload size={13.5} /> Replace All
                    </button>
                    <button
                      type="button"
                      disabled={applyingBackup}
                      onClick={() => setPendingBackup(null)}
                      className="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs text-white/75 transition whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>

            <VaultHealthPanel />
          </>
        )}

        {/* TAB 2: APPEARANCE & SCROLLBARS */}
        {settingsTab === 'appearance' && (
          <>
            <section className="vault-glass rounded-2xl border p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-white">Curated Visual Themes ({THEME_PRESETS.length})</h2>
                  <p className="text-xs text-[var(--text-muted)]">Studio palettes with smooth live cross-fades &amp; JSON import/export.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const json = theme.exportThemeJson();
                      const blob = new Blob([json], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `999-vault-theme-${theme.presetId}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                      pushToast('Theme exported', 'Saved JSON preset file', 'success');
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-white transition"
                  >
                    <Download size={12} /> Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => themeImportRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-white transition"
                  >
                    <Upload size={12} /> Import JSON
                  </button>
                  <input
                    ref={themeImportRef}
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void file.text().then((raw) => {
                        const res = theme.importThemeJson(raw);
                        if (res.ok) pushToast('Theme imported', file.name, 'success');
                        else pushToast('Import failed', res.error, 'error');
                      });
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={theme.resetOverrides}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[var(--text-secondary)] hover:text-white transition"
                  >
                    <RotateCcw size={12} /> Reset
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 gap-3">
                {THEME_PRESETS.map((p) => {
                  const active = theme.presetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => theme.selectPreset(p.id)}
                      className={`p-3.5 rounded-2xl border text-left transition ${
                        active ? 'ring-2 border-[var(--accent)] bg-white/[0.08]' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2.5">
                        <div className="flex -space-x-1.5">
                          {p.swatch.map((hex, i) => (
                            <span key={i} className="w-5 h-5 rounded-full border border-white/20" style={{ background: hex }} />
                          ))}
                        </div>
                        {p.adaptive && (
                          <span className="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-white/10 text-[var(--accent)]">
                            Adaptive
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold text-white">{p.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5 line-clamp-2">{p.description}</div>
                    </button>
                  );
                })}
              </div>

              {/* Save Custom UI Theme Preset */}
              <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const saved = theme.saveCustomThemePreset(customThemeName);
                    setCustomThemeName('');
                    pushToast('Saved custom theme', saved.name, 'success');
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    value={customThemeName}
                    onChange={(e) => setCustomThemeName(e.target.value)}
                    placeholder="Save current UI look as custom theme..."
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0"
                    style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                  >
                    <Plus size={13} /> Save Preset
                  </button>
                </form>

                {theme.customThemePresets.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {theme.customThemePresets.map((cp) => (
                      <div
                        key={cp.id}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.06] border border-white/10 text-xs text-white"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            theme.applyCustomThemePreset(cp.id);
                            useUIStore.getState().pushHudToast('Applied custom theme', cp.name, 'success');
                          }}
                          className="font-medium hover:text-[var(--accent)] transition"
                        >
                          {cp.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => theme.deleteCustomThemePreset(cp.id)}
                          className="text-[var(--text-muted)] hover:text-rose-400"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Glass & Surfaces */}
            <section className="vault-glass rounded-2xl border p-6 space-y-4">
              <h2 className="text-lg font-bold text-white">Glass &amp; Surfaces</h2>
              <div className="grid grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Card Elevation Shadow</label>
                  <select
                    value={theme.layout.cardElevation}
                    onChange={(e) => theme.setLayoutConfig({ cardElevation: e.target.value as AppLayoutConfig['cardElevation'] })}
                    className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                  >
                    <option value="none">None</option>
                    <option value="soft">Soft</option>
                    <option value="medium">Medium</option>
                    <option value="dramatic">Dramatic</option>
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Glass Blur Strength</span>
                    <span className="font-mono text-white">{effectiveTokens.glassBlurPx}px</span>
                  </div>
                  <input type="range" min={0} max={48} value={effectiveTokens.glassBlurPx}
                    onChange={(e) => theme.setTokenOverride('glassBlurPx', parseInt(e.target.value, 10))}
                    className="vault-slider w-full" />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Surface Opacity</span>
                    <span className="font-mono text-white">{Math.round(theme.layout.surfaceOpacity * 100)}%</span>
                  </div>
                  <input type="range" min={0.2} max={1} step={0.02} value={theme.layout.surfaceOpacity}
                    onChange={(e) => theme.setLayoutConfig({ surfaceOpacity: parseFloat(e.target.value) })}
                    className="vault-slider w-full" />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Border Opacity</span>
                    <span className="font-mono text-white">{Math.round(theme.layout.borderOpacity * 100)}%</span>
                  </div>
                  <input type="range" min={0} max={0.4} step={0.01} value={theme.layout.borderOpacity}
                    onChange={(e) => theme.setLayoutConfig({ borderOpacity: parseFloat(e.target.value) })}
                    className="vault-slider w-full" />
                </div>

                <div className="@md:col-span-2">
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Global Border Radius</span>
                    <span className="font-mono tabular-nums text-white">{effectiveTokens.radiusPx}px</span>
                  </div>
                  <input type="range" min={0} max={24} value={effectiveTokens.radiusPx}
                    onChange={(e) => theme.setTokenOverride('radiusPx', parseInt(e.target.value, 10))}
                    className="vault-slider w-full" />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Sidebar Opacity</span>
                    <span className="font-mono tabular-nums text-white">{Math.round((theme.layout.sidebarOpacity ?? 0.58) * 100)}%</span>
                  </div>
                  <input type="range" min={0.15} max={1} step={0.02} value={theme.layout.sidebarOpacity ?? 0.58}
                    onChange={(e) => theme.setLayoutConfig({ sidebarOpacity: parseFloat(e.target.value) })}
                    className="vault-slider w-full" />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Top Bar Opacity</span>
                    <span className="font-mono tabular-nums text-white">{Math.round((theme.layout.topBarOpacity ?? 0.62) * 100)}%</span>
                  </div>
                  <input type="range" min={0.15} max={1} step={0.02} value={theme.layout.topBarOpacity ?? 0.62}
                    onChange={(e) => theme.setLayoutConfig({ topBarOpacity: parseFloat(e.target.value) })}
                    className="vault-slider w-full" />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[var(--text-secondary)]">Right Panel Opacity</span>
                    <span className="font-mono tabular-nums text-white">{Math.round((theme.layout.rightPanelOpacity ?? 0.52) * 100)}%</span>
                  </div>
                  <input type="range" min={0.15} max={1} step={0.02} value={theme.layout.rightPanelOpacity ?? 0.52}
                    onChange={(e) => theme.setLayoutConfig({ rightPanelOpacity: parseFloat(e.target.value) })}
                    className="vault-slider w-full" />
                </div>
              </div>
            </section>

            {/* Colors & Scrollbars */}
            <section className="vault-glass rounded-2xl border p-6 space-y-5">
              <h2 className="text-lg font-bold text-white">Colors &amp; Custom Scrollbars</h2>

              <div className="grid grid-cols-1 @md:grid-cols-2 gap-4 items-center p-4 rounded-xl bg-white/[0.04]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-white">Adaptive Cover Color Engine</div>
                    <div className="text-[11px] text-[var(--text-muted)]">Blends cover art accents live into UI chrome.</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => theme.setAdaptiveEnabled(!theme.adaptiveEnabled)}
                    className={`w-10 h-5 rounded-full relative transition shrink-0 ${theme.adaptiveEnabled ? '' : 'bg-white/20'}`}
                    style={theme.adaptiveEnabled ? { background: 'var(--accent)' } : undefined}
                  >
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${theme.adaptiveEnabled ? 'left-[22px]' : 'left-0.5'}`} />
                  </button>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[var(--text-secondary)]">Adaptive Intensity</span>
                    <span className="font-mono text-white">{Math.round(theme.layout.adaptiveIntensity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={theme.layout.adaptiveIntensity}
                    onChange={(e) => theme.setLayoutConfig({ adaptiveIntensity: parseFloat(e.target.value) })}
                    className="vault-slider w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 @sm:grid-cols-2 @xl:grid-cols-3 gap-3">
                {(
                  [
                    ['accent', 'Primary Accent'],
                    ['accentSecondary', 'Secondary Accent'],
                    ['bgBase', 'App Background'],
                    ['bgElevated', 'Panel Surface'],
                    ['textPrimary', 'Primary Text'],
                    ['textMuted', 'Muted Text'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="min-w-0 px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-between gap-2 text-xs cursor-pointer">
                    <span className="text-[var(--text-secondary)]">{label}</span>
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(effectiveTokens[key]) ? effectiveTokens[key] : '#101218'}
                      onChange={(e) => theme.setTokenOverride(key, e.target.value)}
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0 shrink-0"
                    />
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-1 @md:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-subtle)] items-center">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)]">
                  <span className="text-xs text-[var(--text-secondary)]">Scrollbar Style</span>
                  <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-black/30 border border-white/[0.06]">
                    {(['gray', 'adaptive', 'custom'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => theme.setScrollbarMode(mode)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                          theme.scrollbarMode === mode ? 'bg-white text-black' : 'text-[var(--text-muted)] hover:text-white'
                        }`}
                      >
                        {mode === 'gray' ? 'Gray' : mode === 'adaptive' ? 'Adaptive' : 'Custom'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)]">
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[var(--text-secondary)]">Scrollbar Width</span>
                      <span className="font-mono tabular-nums text-white">{theme.layout.scrollbarWidthPx}px</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={14}
                      step={1}
                      value={theme.layout.scrollbarWidthPx}
                      onChange={(e) => theme.setLayoutConfig({ scrollbarWidthPx: parseInt(e.target.value, 10) })}
                      className="vault-slider w-full"
                    />
                  </div>
                  {theme.scrollbarMode === 'custom' && (
                    <input
                      type="color"
                      value={theme.layout.scrollbarCustomColor}
                      onChange={(e) => theme.setLayoutConfig({ scrollbarCustomColor: e.target.value })}
                      className="w-8 h-8 rounded cursor-pointer bg-transparent border-0 shrink-0"
                      title="Custom Scrollbar Color"
                    />
                  )}
                </div>

                <div className="p-3 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)]">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[var(--text-secondary)]">Scrollbar Opacity</span>
                    <span className="font-mono tabular-nums text-white">{Math.round((theme.layout.scrollbarOpacity ?? 0.65) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={theme.layout.scrollbarOpacity ?? 0.65}
                    onChange={(e) => theme.setLayoutConfig({ scrollbarOpacity: parseFloat(e.target.value) })}
                    className="vault-slider w-full"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-[var(--border-subtle)]">
                  <select
                    value={theme.layout.scrollbarShape ?? 'pill'}
                    onChange={(e) => theme.setLayoutConfig({ scrollbarShape: e.target.value as 'pill' | 'rounded' | 'sharp' })}
                    className="vault-input px-2.5 py-1.5 rounded-lg text-xs outline-none"
                  >
                    <option value="pill">Pill Thumb</option>
                    <option value="rounded">Rounded Thumb</option>
                    <option value="sharp">Sharp Thumb</option>
                  </select>
                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={Boolean(theme.layout.scrollbarAutoHide)}
                      onChange={(e) => theme.setLayoutConfig({ scrollbarAutoHide: e.target.checked })}
                      className="accent-[var(--accent)]"
                    />
                    <span>Auto-Hide</span>
                  </label>
                </div>
              </div>

              <div className="max-w-xs">
                <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Sidebar Mode</label>
                <select
                  value={theme.layout.sidebarWidth === 'hidden' ? 'hidden' : theme.sidebarLayout === 'floating' ? 'floating' : theme.layout.sidebarWidth}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'floating') {
                      theme.setSidebarLayout('floating');
                    } else if (v === 'compact') {
                      theme.setSidebarLayout('compact');
                    } else if (v === 'hidden') {
                      theme.setLayoutConfig({ sidebarWidth: 'hidden' });
                    } else {
                      theme.setSidebarLayout('expanded');
                      theme.setLayoutConfig({ sidebarWidth: v as AppLayoutConfig['sidebarWidth'] });
                    }
                  }}
                  className="vault-input w-full px-3 py-2 rounded-xl text-xs outline-none"
                >
                  <option value="standard">Expanded</option>
                  <option value="compact">Compact Icons</option>
                  <option value="wide">Wide</option>
                  <option value="floating">Floating Glass</option>
                  <option value="hidden">Hidden</option>
                </select>
              </div>
            </section>
          </>
        )}

        {/* TAB 3: ANIMATED BACKGROUND */}
        {settingsTab === 'background' && (
          <section className="vault-glass rounded-2xl border p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">Audio-Reactive Animated Background</h2>
                <p className="text-xs text-[var(--text-muted)]">Heavily blurred floating orbs pulsing with live AnalyserNode spectrum bands.</p>
              </div>
              <button
                type="button"
                onClick={() => theme.setAnimatedBg({ enabled: !theme.animatedBg.enabled })}
                className={`w-11 h-6 rounded-full relative transition ${theme.animatedBg.enabled ? '' : 'bg-white/20'}`}
                style={theme.animatedBg.enabled ? { background: 'var(--accent)' } : undefined}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${theme.animatedBg.enabled ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Blur Intensity</span>
                  <span className="font-mono text-white">{theme.animatedBg.blurPx}px</span>
                </div>
                <input type="range" min={40} max={160} step={2} value={theme.animatedBg.blurPx}
                  onChange={(e) => theme.setAnimatedBg({ blurPx: parseInt(e.target.value, 10) })}
                  className="vault-slider w-full" />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Motion Speed</span>
                  <span className="font-mono text-white">{Math.round(theme.animatedBg.speed * 100)}%</span>
                </div>
                <input type="range" min={0.1} max={2.0} step={0.05} value={theme.animatedBg.speed}
                  onChange={(e) => theme.setAnimatedBg({ speed: parseFloat(e.target.value) })}
                  className="vault-slider w-full" />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Audio Reactivity</span>
                  <span className="font-mono text-white">{Math.round(theme.animatedBg.reactivity * 100)}%</span>
                </div>
                <input type="range" min={0} max={1.5} step={0.05} value={theme.animatedBg.reactivity}
                  onChange={(e) => theme.setAnimatedBg({ reactivity: parseFloat(e.target.value) })}
                  className="vault-slider w-full" />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Opacity</span>
                  <span className="font-mono text-white">{Math.round(theme.animatedBg.opacity * 100)}%</span>
                </div>
                <input type="range" min={0.08} max={0.95} step={0.02} value={theme.animatedBg.opacity}
                  onChange={(e) => theme.setAnimatedBg({ opacity: parseFloat(e.target.value) })}
                  className="vault-slider w-full" />
              </div>

              <div className="pt-2">
                <span className="block text-xs text-[var(--text-secondary)] mb-2">Color Source</span>
                <div className="flex gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => theme.setAnimatedBg({ colorSource: 'adaptive' })}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold border ${theme.animatedBg.colorSource === 'adaptive' ? 'text-[#0a0b0e]' : 'bg-white/[0.04] border-white/10 text-[var(--text-secondary)]'}`}
                    style={theme.animatedBg.colorSource === 'adaptive' ? { background: 'var(--accent)', borderColor: 'var(--accent)' } : undefined}
                  >
                    Adaptive from Cover Art
                  </button>
                  <button
                    type="button"
                    onClick={() => theme.setAnimatedBg({ colorSource: 'custom' })}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold border ${theme.animatedBg.colorSource === 'custom' ? 'bg-white text-black border-white' : 'bg-white/[0.04] border-white/10 text-[var(--text-secondary)]'}`}
                  >
                    Custom Palette
                  </button>
                </div>

                {theme.animatedBg.colorSource === 'custom' && (
                  <div className="flex items-center gap-3">
                    {theme.animatedBg.customColors.map((hex, i) => (
                      <label key={i} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <span>Orb {i + 1}</span>
                        <input
                          type="color"
                          value={hex}
                          onChange={(e) => {
                            const next: [string, string, string] = [...theme.animatedBg.customColors] as [string, string, string];
                            next[i] = e.target.value;
                            theme.setAnimatedBg({ customColors: next });
                          }}
                          className="w-8 h-8 rounded bg-transparent border-0 cursor-pointer"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* TAB 4: DEEP KARAOKE STUDIO CUSTOMIZER */}
        {settingsTab === 'karaoke' && (
          <KaraokeStudioControls showLivePreview />
        )}

        {/* TAB 5: AUDIO & OUTPUT */}
        {settingsTab === 'audio' && (
          <>
          <section className="vault-glass rounded-2xl border p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">Linux Audio &amp; Output DSP</h2>
                <p className="text-xs text-[var(--text-muted)]">Native PipeWire / PulseAudio / ALSA output via Chromium audio sink.</p>
              </div>
              <button
                type="button"
                onClick={() => setEqModalOpen(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold"
                style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
              >
                <Sliders size={14} /> Open 10-Band EQ
              </button>
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Output Device (PipeWire / PulseAudio / ALSA)</label>
              <select
                value={settings.outputDeviceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  void settings.setOutputDevice(nextId);
                  const dev = audioDevices.find((d) => d.deviceId === nextId);
                  const label = dev?.label || (nextId ? `Audio Output (${nextId.slice(0, 8)})` : 'System Default Output');
                  const matched = eq.applyProfileForDevice(nextId || 'default', label);
                  if (matched) {
                    if (typeof matched.outputVolume === 'number') {
                      player.setVolume(matched.outputVolume);
                    }
                    pushToast('Loaded EQ Profile', `${matched.deviceLabel} (${matched.presetId})`, 'info');
                  }
                }}
                className="vault-input w-full px-3.5 py-2.5 rounded-xl text-xs outline-none"
              >
                <option value="">System Default Output</option>
                {audioDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>{d.label || `Audio Output (${d.deviceId.slice(0, 8)})`}</option>
                ))}
              </select>
            </div>

            {/* Per-Device Audio & EQ Profiles */}
            <div className="rounded-xl border border-white/[0.08] bg-black/25 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Headphones size={14} style={{ color: 'var(--accent)' }} />
                    <span>Per-Device EQ &amp; Audio Profiles (Headphones / Speakers)</span>
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Automatically switches 10-band EQ, Bass Boost, Preamp, and volume when changing audio output.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const activeId = settings.outputDeviceId || 'default';
                    const dev = audioDevices.find((d) => d.deviceId === settings.outputDeviceId);
                    const activeLabel =
                      dev?.label ||
                      (settings.outputDeviceId
                        ? `Audio Output (${settings.outputDeviceId.slice(0, 8)})`
                        : 'System Default Output');
                    eq.saveDeviceProfile(activeId, activeLabel, player.volume);
                    pushToast('Saved Device Profile', activeLabel, 'success');
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition whitespace-nowrap shrink-0"
                  style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                >
                  <Plus size={13} /> Save Current EQ for This Output
                </button>
              </div>

              {eq.activeDeviceProfileLabel && (
                <div className="text-[11px] text-emerald-300 font-medium">
                  Active profile: <span className="font-semibold text-white">{eq.activeDeviceProfileLabel}</span>
                </div>
              )}

              {eq.deviceProfiles.length === 0 ? (
                <div className="text-[11px] text-[var(--text-muted)] py-1">
                  No saved device profiles yet. Configure EQ and volume for your headphones or speakers, then click the button above.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {eq.deviceProfiles.map((prof) => (
                    <div
                      key={prof.deviceId}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/[0.04] border border-white/[0.07]"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{prof.deviceLabel}</div>
                        <div className="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums">
                          Preset: {prof.presetId} · Preamp {prof.preampDb >= 0 ? `+${prof.preampDb}` : prof.preampDb} dB · Bass +{prof.bassBoostDb} dB
                          {typeof prof.outputVolume === 'number' ? ` · Vol ${Math.round(prof.outputVolume * 100)}%` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const matched = eq.applyProfileForDevice(prof.deviceId, prof.deviceLabel);
                            if (matched && typeof matched.outputVolume === 'number') {
                              player.setVolume(matched.outputVolume);
                            }
                            pushToast('Applied Profile', prof.deviceLabel, 'success');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-medium text-white transition whitespace-nowrap shrink-0"
                        >
                          Apply
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            eq.deleteDeviceProfile(prof.deviceId);
                            pushToast('Deleted Profile', prof.deviceLabel, 'info');
                          }}
                          className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-red-500/25 text-white/60 hover:text-red-300 transition"
                          aria-label={`Delete profile ${prof.deviceLabel}`}
                        >
                          <Trash2 size={12.5} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Track-to-Track Transition Style</label>
                <select
                  value={eq.transitionStyle}
                  onChange={(e) => eq.setConfig({ transitionStyle: e.target.value as TransitionStyle })}
                  className="vault-input w-full px-3.5 py-2.5 rounded-xl text-xs outline-none"
                >
                  {TRANSITION_STYLES.map((ts) => (
                    <option key={ts.id} value={ts.id}>{ts.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-[var(--text-secondary)]">Transition Length</span>
                  <span className="font-mono text-white">{eq.transitionLengthSec}s</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={1}
                  value={eq.transitionLengthSec}
                  onChange={(e) => eq.setConfig({ transitionLengthSec: parseInt(e.target.value, 10) })}
                  className="vault-slider w-full mt-2"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Default Slowed + Reverb Preset</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="flex justify-between text-xs mb-1"><span>Speed</span><span className="font-mono">{player.slowedReverb.speed.toFixed(2)}x</span></div>
                  <input type="range" min={0.5} max={1.25} step={0.01} value={player.slowedReverb.speed}
                    onChange={(e) => player.setSlowedReverb({ speed: parseFloat(e.target.value) })} className="vault-slider w-full" />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1"><span>Reverb Mix</span><span className="font-mono">{Math.round(player.slowedReverb.wetMix * 100)}%</span></div>
                  <input type="range" min={0} max={1} step={0.01} value={player.slowedReverb.wetMix}
                    onChange={(e) => player.setSlowedReverb({ wetMix: parseFloat(e.target.value) })} className="vault-slider w-full" />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1"><span>Decay</span><span className="font-mono">{player.slowedReverb.decay.toFixed(1)}s</span></div>
                  <input type="range" min={0.5} max={8} step={0.1} value={player.slowedReverb.decay}
                    onChange={(e) => player.setSlowedReverb({ decay: parseFloat(e.target.value) })} className="vault-slider w-full" />
                </div>
              </div>
            </div>
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                  <Moon size={13} style={player.sleepTimerMode !== 'off' ? { color: 'var(--accent)' } : undefined} />
                  <span>Smart Sleep Timer (10s Fade-Out)</span>
                </h3>
                {player.sleepTimerMode !== 'off' && (
                  <span className="text-xs font-mono font-semibold" style={{ color: 'var(--accent)' }}>
                    {player.sleepTimerMode === 'end-of-track'
                      ? 'Armed: End of Track'
                      : `${Math.floor(player.sleepTimerRemainingSec / 60)}:${String(Math.max(0, Math.ceil(player.sleepTimerRemainingSec % 60))).padStart(2, '0')} remaining`}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {([15, 30, 45, 60] as const).map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      player.setSleepTimer(mins);
                      pushToast('Sleep Timer started', `Pausing after ${mins} min with 10s fade-out`, 'info');
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-xs font-mono text-white transition"
                  >
                    {mins}m
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    player.setSleepTimer('end-of-track');
                    pushToast('Sleep Timer armed', 'Playback will pause at end of current track', 'info');
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition ${
                    player.sleepTimerMode === 'end-of-track'
                      ? 'bg-[var(--accent)] text-black border-[var(--accent)] font-semibold'
                      : 'bg-white/[0.06] hover:bg-white/[0.14] border-white/10 text-white'
                  }`}
                >
                  End of Current Track
                </button>
                {player.sleepTimerMode !== 'off' && (
                  <button
                    type="button"
                    onClick={() => {
                      player.setSleepTimer('off');
                      pushToast('Sleep Timer cancelled', undefined, 'info');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/18 hover:bg-rose-500/28 text-rose-300 text-xs font-semibold transition"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="vault-glass rounded-2xl border p-6 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Shuffle size={17} style={{ color: 'var(--accent)' }} />
                  <span>Smart Shuffle (Anti-Repeat &amp; Rare Gems)</span>
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 max-w-xl">
                  Always keeps a 50-track history buffer preventing both exact track IDs and alternate versions sharing the same normalized base title from repeating back-to-back.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={player.smartShuffleRareGems}
                onClick={() => player.setSmartShuffleRareGems(!player.smartShuffleRareGems)}
                className={`w-11 h-6 rounded-full relative transition shrink-0 ${player.smartShuffleRareGems ? '' : 'bg-white/20'}`}
                style={player.smartShuffleRareGems ? { background: 'var(--accent)' } : undefined}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${player.smartShuffleRareGems ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Favor Unplayed / Least-Played Gems:{' '}
              <span className="font-semibold text-white">{player.smartShuffleRareGems ? 'Enabled' : 'Disabled'}</span>
            </p>
          </section>

          <section className="vault-glass rounded-2xl border p-6 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Scissors size={17} style={{ color: 'var(--accent)' }} />
                  <span>Smart Silence Trimmer</span>
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 max-w-xl">
                  Automatically skips dead leading and trailing silence below <code className="text-white">-55 dB</code> lasting longer than <code className="text-white">1.5s</code> on raw studio leaks and multi-minute session files.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.silenceTrimmerEnabled}
                onClick={() => settings.setSilenceTrimmerEnabled(!settings.silenceTrimmerEnabled)}
                className={`w-11 h-6 rounded-full relative transition shrink-0 ${settings.silenceTrimmerEnabled ? '' : 'bg-white/20'}`}
                style={settings.silenceTrimmerEnabled ? { background: 'var(--accent)' } : undefined}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${settings.silenceTrimmerEnabled ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>
          </section>

          <section className="vault-glass rounded-2xl border p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <RotateCcw size={16} style={{ color: 'var(--accent)' }} />
                  <span>Resume Playback Session on Launch</span>
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 max-w-xl">
                  Automatically restores your last played track, exact timestamp, Up Next queue, shuffle, and repeat mode when reopening 999 Vault.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Resume playback session on launch"
                aria-checked={settings.resumeSessionOnLaunch}
                onClick={() => settings.setResumeSessionOnLaunch(!settings.resumeSessionOnLaunch)}
                className={`w-11 h-6 rounded-full relative transition shrink-0 ${settings.resumeSessionOnLaunch ? '' : 'bg-white/20'}`}
                style={settings.resumeSessionOnLaunch ? { background: 'var(--accent)' } : undefined}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${settings.resumeSessionOnLaunch ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>

            {settings.resumeSessionOnLaunch && (
              <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-white">Auto-Play Immediately on Restore</div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    When disabled (recommended), the restored track opens paused at your exact saved timestamp.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Auto-play on session resume"
                  aria-checked={settings.autoPlayOnResume}
                  onClick={() => settings.setAutoPlayOnResume(!settings.autoPlayOnResume)}
                  className={`w-11 h-6 rounded-full relative transition shrink-0 ${settings.autoPlayOnResume ? '' : 'bg-white/20'}`}
                  style={settings.autoPlayOnResume ? { background: 'var(--accent)' } : undefined}
                >
                  <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${settings.autoPlayOnResume ? 'left-[22px]' : 'left-0.5'}`} />
                </button>
              </div>
            )}
          </section>
          </>
        )}

        {/* TAB 5B: AI STEMS (ROFORMER VOCAL ISOLATOR) */}
        {settingsTab === 'ai-stems' && <AiStemsSettingsPanel />}
        {settingsTab === 'ai-word-sync' && <AiWordSyncSettingsTab />}

        {/* TAB 6: INTEGRATIONS */}
        {settingsTab === 'integrations' && (
          <div className="space-y-5">
            <section className="vault-glass rounded-2xl border p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">juicewrld.io Public API</h2>
                  <p className="text-xs text-[var(--text-muted)]">Live metadata, eras, snippets, alternate covers &amp; synced .LRC lyrics. No key required.</p>
                </div>
                <button
                  type="button"
                  onClick={() => void checkJuiceWrldHealth().then((r) => setJwHealth({ tested: true, ok: r.ok, updatedAt: r.updatedAt }))}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white whitespace-nowrap shrink-0"
                >
                  Test Connection
                </button>
              </div>
              {jwHealth.tested && (
                <p className={`text-xs ${jwHealth.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {jwHealth.ok ? `Connected — catalogue updated ${jwHealth.updatedAt ?? 'recently'}` : 'Could not reach juicewrld.io API.'}
                </p>
              )}
            </section>

            <section className="vault-glass rounded-2xl border p-6 space-y-3">
              <h2 className="text-base font-bold text-white">Genius API (Annotations &amp; Lore)</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Enter your free read-only Client Access Token from genius.com/api-clients to unlock live song descriptions and clickable lyric annotations.
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={settings.geniusToken}
                  onChange={(e) => settings.setGeniusToken(e.target.value)}
                  placeholder="Paste Genius Client Access Token..."
                  className="flex-1 px-3.5 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white font-mono outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => void testGeniusToken(settings.geniusToken).then((r) => setGeniusStatus(r.message))}
                  className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white"
                >
                  Test Token
                </button>
              </div>
              {geniusStatus && <p className="text-xs text-[var(--text-secondary)]">{geniusStatus}</p>}
            </section>

            <section className="vault-glass rounded-2xl border p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-white">Linux MPRIS2 (D-Bus Media Keys)</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Bus: <code className="text-white">{settings.mprisStatus.busName}</code> • Works with KDE, GNOME, Hyprland/Waybar &amp; lock screens.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void settings.setMprisEnabled(!settings.mprisEnabled)}
                  className={`w-10 h-5 rounded-full relative transition ${settings.mprisEnabled ? '' : 'bg-white/20'}`}
                  style={settings.mprisEnabled ? { background: 'var(--accent)' } : undefined}
                >
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${settings.mprisEnabled ? 'left-[22px]' : 'left-0.5'}`} />
                </button>
              </div>
              <div className="text-xs">
                Status:{' '}
                <span className={settings.mprisStatus.active ? 'text-emerald-400 font-semibold' : 'text-[var(--text-muted)]'}>
                  {settings.mprisStatus.active ? 'Active on session D-Bus' : settings.mprisStatus.error ?? 'Inactive'}
                </span>
              </div>
            </section>

            <section className="vault-glass rounded-2xl border p-6 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-white">Discord Rich Presence (Linux IPC)</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Connects directly to local Discord Unix IPC socket (native, Flatpak, Snap, Vesktop, or Equibop).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => settings.setDiscordConfig(!settings.discordEnabled)}
                  className={`w-10 h-5 rounded-full relative transition shrink-0 ${settings.discordEnabled ? '' : 'bg-white/20'}`}
                  style={settings.discordEnabled ? { background: 'var(--accent)' } : undefined}
                >
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${settings.discordEnabled ? 'left-[22px]' : 'left-0.5'}`} />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={settings.discordClientId}
                  onChange={(e) => settings.setDiscordConfig(settings.discordEnabled, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setDiscordReconnecting(true);
                      void settings.reconnectDiscord().then((st) => {
                        setDiscordReconnecting(false);
                        pushToast(
                          st.connected ? 'Discord RPC Connected' : 'Discord RPC Not Connected',
                          st.connected ? (st.socketPath ?? 'IPC socket active') : (st.error ?? 'Disconnected'),
                          st.connected ? 'success' : 'warning'
                        );
                      });
                    }
                  }}
                  placeholder="Discord Application Client ID (17–21 digits)"
                  className="flex-1 min-w-[220px] max-w-sm px-3.5 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white font-mono outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  disabled={discordReconnecting}
                  onClick={() => {
                    setDiscordReconnecting(true);
                    void settings.reconnectDiscord().then((st) => {
                      setDiscordReconnecting(false);
                      pushToast(
                        st.connected ? 'Discord RPC Connected' : 'Discord RPC Not Connected',
                        st.connected ? (st.socketPath ?? 'IPC socket active') : (st.error ?? 'Disconnected'),
                        st.connected ? 'success' : 'warning'
                      );
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-xs font-semibold text-white transition disabled:opacity-50"
                >
                  <RefreshCw size={12} className={discordReconnecting ? 'animate-spin' : ''} />
                  <span>{discordReconnecting ? 'Connecting...' : 'Reconnect'}</span>
                </button>
              </div>
              <div className="text-xs">
                Status:{' '}
                <span
                  className={
                    settings.discordStatus.connected
                      ? 'text-emerald-400 font-semibold'
                      : settings.discordStatus.error
                        ? 'text-amber-300 font-medium'
                        : 'text-[var(--text-muted)]'
                  }
                >
                  {discordReconnecting
                    ? 'Connecting to Discord IPC...'
                    : settings.discordStatus.connected
                      ? `Connected (${settings.discordStatus.socketPath})`
                      : settings.discordStatus.error ?? (settings.discordEnabled ? 'Waiting for Discord IPC...' : 'Disconnected')}
                </span>
              </div>
            </section>

            <section className="vault-glass rounded-2xl border p-6 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <Bell size={16} style={{ color: 'var(--accent)' }} />
                    <span>Native Linux Notifications (libnotify)</span>
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Show a clean, silent desktop notification with cover art, title, and era on track change when the window is minimized or unfocused.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => settings.setDesktopNotifications(!settings.desktopNotifications)}
                  className={`w-10 h-5 rounded-full relative transition shrink-0 ${settings.desktopNotifications ? '' : 'bg-white/20'}`}
                  style={settings.desktopNotifications ? { background: 'var(--accent)' } : undefined}
                >
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${settings.desktopNotifications ? 'left-[22px]' : 'left-0.5'}`} />
                </button>
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                Status:{' '}
                <span className={settings.desktopNotifications ? 'text-emerald-400 font-semibold' : ''}>
                  {settings.desktopNotifications ? 'Enabled (silent, unfocused/minimized only)' : 'Disabled'}
                </span>
              </div>
            </section>
          </div>
        )}

        {/* TAB 7: PERFORMANCE & MEMORY */}
        {settingsTab === 'memory' && (
          <section className="vault-glass rounded-2xl border p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-white">Performance &amp; Memory Sweeper</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Zero-leak streaming architecture with bounded LRU caches and <code className="text-white">--expose-gc</code>.
                </p>
              </div>
              <button
                type="button"
                disabled={sweeping}
                onClick={async () => {
                  setSweeping(true);
                  const res = await settings.cleanRamNow(true);
                  setRendererHeapMB(getRendererHeapMB());
                  setCacheSummary(getRegisteredCacheSummary());
                  setSweeping(false);
                  pushToast(
                    'RAM Swept Clean',
                    `Freed ${res.freedMainMB} MB RAM • ${formatBytes(res.freedDiskBytes)} disk cache trimmed`,
                    'success'
                  );
                }}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold transition hover:brightness-110 disabled:opacity-50"
                style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <Cpu size={14} />
                <span>{sweeping ? 'Cleaning...' : 'Clean RAM Now'}</span>
              </button>
            </div>

            {settings.memoryStats && (
              <div className="grid grid-cols-2 @2xl:grid-cols-4 gap-3.5">
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                  <div className="text-[11px] text-[var(--text-muted)]">Total Working Set</div>
                  <div className="text-xl font-bold font-mono text-white mt-1">{settings.memoryStats.totalWorkingSetMB} MB</div>
                </div>
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                  <div className="text-[11px] text-[var(--text-muted)]">Main Process RSS</div>
                  <div className="text-xl font-bold font-mono text-white mt-1">{settings.memoryStats.mainRssMB} MB</div>
                </div>
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                  <div className="text-[11px] text-[var(--text-muted)]">Renderer JS Heap</div>
                  <div className="text-xl font-bold font-mono text-white mt-1">
                    {rendererHeapMB !== null ? `${rendererHeapMB} MB` : `${settings.memoryStats.mainHeapUsedMB} MB`}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                  <div className="text-[11px] text-[var(--text-muted)]">Bounded Disk Cache</div>
                  <div className="text-xl font-bold font-mono text-white mt-1">{formatBytes(settings.memoryStats.diskCache.totalBytes)}</div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-2">
                <div className="text-xs font-semibold text-white">Active In-Memory LRU Caches</div>
                {cacheSummary.map((c) => (
                  <div key={c.name} className="flex justify-between text-xs text-[var(--text-secondary)]">
                    <span className="font-mono">{c.name}</span>
                    <span className="font-mono">{c.entries} items · {formatBytes(c.bytes)}</span>
                  </div>
                ))}
              </div>

              {settings.memoryStats && (
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-2">
                  <div className="text-xs font-semibold text-white">Disk Cache Caps</div>
                  <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                    <span>Cover Art ({settings.memoryStats.diskCache.coversCount})</span>
                    <span className="font-mono">{formatBytes(settings.memoryStats.diskCache.coversBytes)} / 200 MB</span>
                  </div>
                  <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                    <span>API ETag Cache ({settings.memoryStats.diskCache.apiCount})</span>
                    <span className="font-mono">{formatBytes(settings.memoryStats.diskCache.apiBytes)} / 50 MB</span>
                  </div>
                  <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                    <span>Waveforms ({settings.memoryStats.diskCache.waveformsCount})</span>
                    <span className="font-mono">{formatBytes(settings.memoryStats.diskCache.waveformsBytes)} / 20 MB</span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="text-xs text-[var(--text-secondary)]">
                Auto-GC Interval:{' '}
                <select
                  value={settings.gcIntervalMinutes}
                  onChange={(e) => settings.setGcIntervalMinutes(parseInt(e.target.value, 10))}
                  className="vault-input ml-2 px-3 py-1.5 rounded-lg"
                >
                  <option value={5}>Every 5 minutes</option>
                  <option value={10}>Every 10 minutes (Default)</option>
                  <option value={15}>Every 15 minutes</option>
                  <option value={30}>Every 30 minutes</option>
                  <option value={0}>Manual only</option>
                </select>
              </div>
              <div className="text-xs font-mono text-[var(--text-muted)]">
                global.gc(): {settings.memoryStats?.gcExposed ? 'Exposed & Active' : 'Unavailable in browser mode'}
              </div>
            </div>
          </section>
        )}
        </div>
      </div>
    </div>
  );
};
