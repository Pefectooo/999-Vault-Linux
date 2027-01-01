import React, { useEffect } from 'react';
import { useLibraryStore } from './stores/useLibraryStore';
import { usePlayerStore } from './stores/usePlayerStore';
import { useEqStore } from './stores/useEqStore';
import { usePlaylistStore } from './stores/usePlaylistStore';
import { useRadioStore } from './stores/useRadioStore';
import { useThemeStore } from './stores/useThemeStore';
import { useKaraokeStore } from './stores/useKaraokeStore';
import { useLyricSyncStore } from './stores/useLyricSyncStore';
import { useSettingsStore } from './stores/useSettingsStore';
import { useStatsStore } from './stores/useStatsStore';
import { useGamesStore } from './stores/useGamesStore';
import { useXpStore } from './stores/useXpStore';
import { useStemsStore } from './stores/useStemsStore';
import { useAnalyzerStore } from './stores/useAnalyzerStore';
import { usePinsStore } from './stores/usePinsStore';
import { useShortcutsStore } from './stores/useShortcutsStore';
import { useUIStore } from './stores/useUIStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useAdaptiveTheme } from './hooks/useAdaptiveTheme';
import { useMprisSync } from './hooks/useMprisSync';
import { configurePeriodicGc, scheduleIdleGc } from './utils/memoryManager';
import { audioEngine } from './audio/AudioEngine';
import { ambientSoundscapeEngine } from './audio/AmbientSoundscapeEngine';
import { useAmbientStore } from './stores/useAmbientStore';
import { gameAudioController } from './audio/GameAudioController';
import { previewAudioController } from './audio/PreviewAudioController';
import { createDeviceSignature, resolveTargetSinkId } from './audio/audioPipelineUtils';
import { getEffectiveCoverUrl } from './utils/format';
import { formatBackupAge, isBackupOverdue } from './utils/vaultBackup';
import { vaultApi } from './utils/vaultBridge';
import { SplashScreen } from './components/SplashScreen';
import { AudioReactiveBackground } from './components/AudioReactiveBackground';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { LyricsPanel } from './components/LyricsPanel';
import { HomeHub } from './components/HomeHub';
import { LibraryView } from './components/LibraryView';
import { TrackerView } from './components/TrackerView';
import { SnippetsVault } from './components/SnippetsVault';
import { RadioView } from './components/RadioView';
import { GamesView } from './components/GamesView';
import { GrailArenaView } from './components/GrailArenaView';
import { ProgressionHudOverlay } from './components/ProgressionHudOverlay';
import { PlaylistView } from './components/PlaylistView';
import { SongInfoView } from './components/SongInfoView';
import { StatsView } from './components/StatsView';
import { HistoryView } from './components/HistoryView';
import { VaultMapView } from './components/VaultMapView';
import { StemsVaultView } from './components/StemsVaultView';
import { MashupStudioView } from './components/MashupStudioView';
import { SettingsView } from './components/SettingsView';
import { PlayerBar } from './components/PlayerBar';
import { KaraokeViewer } from './components/KaraokeViewer';
import { AiWordSyncCompareModal } from './components/AiWordSyncCompareModal';
import { CinemaVisualizer } from './components/CinemaVisualizer';
import { StudioFxModal } from './components/StudioFxModal';
import { AbComparatorModal } from './components/AbComparatorModal';
import { SmartPlaylistModal } from './components/SmartPlaylistModal';
import { QueueDrawer } from './components/QueueDrawer';
import { EqualizerModal } from './components/EqualizerModal';
import { CoverPickerModal } from './components/CoverPickerModal';
import { QuickMetadataModal } from './components/QuickMetadataModal';
import { BatchRenameModal } from './components/BatchRenameModal';
import { LyricsSyncModal } from './components/LyricsSyncModal';
import { LrcCreatorModal } from './components/LrcCreatorModal';
import { CustomRadioModal } from './components/CustomRadioModal';
import { LyricCardModal } from './components/LyricCardModal';
import { ClipMakerModal } from './components/ClipMakerModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { ContextMenu } from './components/ContextMenu';
import { CommandSearchModal } from './components/CommandSearchModal';
import { GeniusDrawer } from './components/GeniusDrawer';
import { MiniPlayer } from './components/MiniPlayer';
import { MixtapeBuilderView } from './components/MixtapeBuilderView';
import { BarFinderView } from './components/BarFinderView';
import { AmbientLabModal } from './components/AmbientLabModal';
import { FloatingMiniPlayerOverlay } from './components/FloatingMiniPlayerOverlay';

const HudToastPill: React.FC = () => {
  const hud = useUIStore((s) => s.hudToast);
  if (!hud) return null;
  const dotColor =
    hud.variant === 'success'
      ? '#10b981'
      : hud.variant === 'warning'
        ? '#f59e0b'
        : hud.variant === 'error'
          ? '#f43f5e'
          : 'var(--accent)';
  return (
    <div
      key={hud.id}
      className="animate-hud-pill vault-popover pointer-events-none fixed top-[64px] left-1/2 z-[95] flex items-center gap-2.5 px-4 py-2 rounded-full"
    >
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ background: dotColor, boxShadow: `0 0 10px ${dotColor}` }}
      />
      <span className="text-xs font-semibold text-white whitespace-nowrap">{hud.title}</span>
      {hud.detail && (
        <span className="text-[11px] font-mono text-white/65 whitespace-nowrap border-l border-white/12 pl-2.5 tabular-nums">
          {hud.detail}
        </span>
      )}
    </div>
  );
};

const ToastStack: React.FC = () => {
  const toasts = useUIStore((s) => s.toasts);
  const dismissToast = useUIStore((s) => s.dismissToast);
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed right-5 z-[90] flex flex-col gap-2 max-w-sm pointer-events-none"
      style={{ bottom: 'calc(var(--dock-offset-bottom, 78px) + 18px)' }}
    >
      {toasts.map((t) => {
        const accent =
          t.variant === 'success'
            ? '#10b981'
            : t.variant === 'warning'
              ? '#f59e0b'
              : t.variant === 'error'
                ? '#f43f5e'
                : 'var(--accent)';
        return (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className="animate-pop-in vault-popover pointer-events-auto cursor-pointer px-4 py-3 flex items-start gap-2.5"
          >
            <span
              className="mt-1 w-2 h-2 rounded-full shrink-0"
              style={{ background: accent, boxShadow: `0 0 8px ${accent}` }}
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white">{t.title}</div>
              {t.description && (
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                  {t.description}
                </div>
              )}
            </div>
            {t.actionLabel && t.onAction && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  t.onAction?.();
                  dismissToast(t.id);
                }}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 transition hover:brightness-110"
                style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
              >
                {t.actionLabel}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
};

const AmbientCoverBackdrop: React.FC = () => {
  const ambientEnabled = useThemeStore((s) => s.layout.ambientCoverEnabled);
  const ambientOpacity = useThemeStore((s) => s.layout.ambientCoverOpacity);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const coverUrl = track ? getEffectiveCoverUrl(track) : null;

  if (!ambientEnabled || ambientOpacity <= 0.01) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {coverUrl && (
        <img
          src={coverUrl}
          alt=""
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover scale-125 transition-opacity duration-700"
          style={{
            opacity: `var(--ambient-cover-opacity, ${ambientOpacity})`,
            filter: 'blur(82px) saturate(1.32) brightness(0.62)',
            transform: 'translate3d(0,0,0) scale(1.26)',
          }}
        />
      )}
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{
          background:
            'radial-gradient(ellipse 75% 58% at 18% 12%, color-mix(in srgb, var(--bg-aura-1, var(--accent)) 22%, transparent) 0%, color-mix(in srgb, var(--bg-aura-1, var(--accent)) 8%, transparent) 38%, transparent 72%), radial-gradient(ellipse 68% 58% at 84% 78%, color-mix(in srgb, var(--bg-aura-2, var(--accent-secondary)) 18%, transparent) 0%, color-mix(in srgb, var(--bg-aura-2, var(--accent-secondary)) 6%, transparent) 40%, transparent 74%), linear-gradient(180deg, color-mix(in srgb, var(--bg-base) 56%, transparent) 0%, color-mix(in srgb, var(--bg-base) 76%, transparent) 55%, color-mix(in srgb, var(--bg-base) 90%, transparent) 100%)',
        }}
      />
      <div className="vault-dither-overlay absolute inset-0" />
    </div>
  );
};

const MainWorkspace: React.FC = () => {
  const activeView = useUIStore((s) => s.activeView);
  const showSplash = useUIStore((s) => s.showSplash);
  const dismissSplash = useUIStore((s) => s.dismissSplash);
  const gcIntervalMinutes = useSettingsStore((s) => s.gcIntervalMinutes);
  const lyricsPanelPosition = useThemeStore((s) => s.layout.lyricsPanelPosition);
  const sidebarWidth = useThemeStore((s) => s.layout.sidebarWidth);
  const topBarStyle = useThemeStore((s) => s.layout.topBarStyle);
  const setLayoutConfig = useThemeStore((s) => s.setLayoutConfig);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  useKeyboardShortcuts();
  useAdaptiveTheme();
  useMprisSync();

  useEffect(() => {
    const runSweep = (aggressive: boolean) => {
      void useSettingsStore.getState().cleanRamNow(aggressive);
    };

    useLyricSyncStore.getState().initSubscription();
    usePlayerStore.getState().initEngine(runSweep);
    void Promise.all([
      useLibraryStore.getState().hydrate(),
      usePlaylistStore.getState().hydrate(),
      useRadioStore.getState().hydrate(),
      useThemeStore.getState().hydrate(),
      useKaraokeStore.getState().hydrate(),
      useLyricSyncStore.getState().hydrate(),
      useStatsStore.getState().hydrate(),
      useGamesStore.getState().hydrate(),
      useXpStore.getState().hydrate(),
      useSettingsStore.getState().hydrate(),
      usePlayerStore.getState().hydrateAudioPrefs(),
      useEqStore.getState().hydrate(),
      useStemsStore.getState().hydrate(),
      useAmbientStore.getState().hydrate(),
      usePinsStore.getState().hydrate(),
      useShortcutsStore.getState().hydrate(),
    ]).then(() => {
      const settingsState = useSettingsStore.getState();
      if (settingsState.resumeSessionOnLaunch && !usePlayerStore.getState().currentTrackId) {
        void usePlayerStore.getState().restorePlaybackSession(settingsState.autoPlayOnResume);
      }

      const trackCount = useLibraryStore.getState().tracks.length;
      if (
        trackCount > 0 &&
        settingsState.autoBackupEnabled &&
        isBackupOverdue(settingsState.lastBackupAt, settingsState.backupReminderDays)
      ) {
        useUIStore.getState().pushToast(
          'Vault Backup Reminder',
          `${formatBackupAge(settingsState.lastBackupAt)} · Schedule: every ${settingsState.backupReminderDays}d`,
          'warning',
          {
            actionLabel: 'Backup Now',
            onAction: () => {
              void vaultApi.backup.export().then((res) => {
                if (res.cancelled) return;
                if (res.ok) {
                  useSettingsStore.getState().markBackupCompleted();
                  useUIStore.getState().pushToast('Backup Exported', res.filePath || 'Saved backup JSON', 'success');
                } else {
                  useUIStore.getState().pushToast('Backup Failed', res.error || 'Unknown error', 'error');
                }
              });
            },
          }
        );
      }
    });

    const unsubWatcher = vaultApi.library.onWatcherDelta((delta) => {
      const summary = useLibraryStore
        .getState()
        .applyWatcherDelta(delta.addedOrUpdated, delta.removedPaths);
      const parts: string[] = [];
      if (summary.added > 0) parts.push(`+${summary.added} added`);
      if (summary.updated > 0) parts.push(`${summary.updated} updated`);
      if (summary.removed > 0) parts.push(`${summary.removed} removed`);
      if (parts.length > 0) {
        useUIStore.getState().pushToast('Library Synced', parts.join(' · '), 'info');
      }
      void useSettingsStore.getState().refreshWatcherStatus();
    });

    let unloaded = false;
    const handleTeardown = () => {
      if (unloaded) return;
      unloaded = true;
      void usePlayerStore.getState().persistPlaybackSession();
      previewAudioController.stop();
      void ambientSoundscapeEngine.dispose();
      void gameAudioController.closeContext();
      void audioEngine.dispose();
    };
    window.addEventListener('beforeunload', handleTeardown);
    window.addEventListener('pagehide', handleTeardown);

    return () => {
      unsubWatcher();
      window.removeEventListener('beforeunload', handleTeardown);
      window.removeEventListener('pagehide', handleTeardown);
    };
  }, []);

  useEffect(() => {
    useStemsStore.getState().deactivateStemsForTrackChange(currentTrackId);
    const { queueIds, queueIndex } = usePlayerStore.getState();
    const nextTrackId = queueIndex >= 0 && queueIndex + 1 < queueIds.length ? queueIds[queueIndex + 1] : null;
    if (nextTrackId) {
      void useLyricSyncStore.getState().preCacheNextTrackIfEnabled(nextTrackId);
    }
  }, [currentTrackId]);

  useEffect(() => {
    configurePeriodicGc(gcIntervalMinutes, (aggressive) => {
      // Never trigger stop-the-world GC or main-process memory sweeps while audio is actively streaming
      if (!aggressive && audioEngine.isActivelyPlaying()) return;
      void useSettingsStore.getState().cleanRamNow(aggressive);
    });
  }, [gcIntervalMinutes]);

  useEffect(() => {
    scheduleIdleGc(isPlaying, (aggressive) => {
      if (audioEngine.isActivelyPlaying()) return;
      void useSettingsStore.getState().cleanRamNow(aggressive);
    });
  }, [isPlaying]);

  // Debounced & deduplicated PipeWire/OS devicechange handler:
  // prevents sink rebind loops during rapid stream setup bursts and recovers cleanly to default sink if a device disappears
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return;
    let debounceTimer: number | null = null;
    let lastDeviceSig = '';

    const processDeviceChange = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput');
        const outputIds = outputs.map((d) => d.deviceId);
        const savedSinkId = useSettingsStore.getState().outputDeviceId || '';
        const { targetSinkId, fellBackToDefault } = resolveTargetSinkId(savedSinkId, outputIds);

        if (fellBackToDefault) {
          void audioEngine.setOutputDevice('');
        }

        const lookupId = targetSinkId || 'default';
        const activeOut =
          outputs.find((d) => d.deviceId === lookupId) ??
          outputs.find((d) => d.deviceId === 'default') ??
          outputs[0];
        if (!activeOut) return;

        const sig = createDeviceSignature(activeOut.deviceId, activeOut.label);
        if (sig === lastDeviceSig) return;
        lastDeviceSig = sig;

        const matched = useEqStore.getState().applyProfileForDevice(activeOut.deviceId, activeOut.label);
        if (matched) {
          if (typeof matched.outputVolume === 'number') {
            usePlayerStore.getState().setVolume(matched.outputVolume);
          }
          useUIStore.getState().pushHudToast('Audio Profile', matched.deviceLabel, 'info');
        }
      } catch {
        // ignore permission/enumeration failures
      }
    };

    const handleDeviceChange = () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void processDeviceChange();
      }, 350);
    };

    navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
    return () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
    };
  }, []);

  return (
    <div className="relative h-screen w-screen flex flex-col overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
      <AmbientCoverBackdrop />
      <AudioReactiveBackground />

      <TopBar />

      {sidebarWidth === 'hidden' && topBarStyle === 'hidden' && (
        <button
          type="button"
          onClick={() => setLayoutConfig({ sidebarWidth: 'standard', topBarStyle: 'standard' })}
          className="fixed top-3 left-3 z-30 px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-xl border border-white/15 text-[11px] font-semibold text-white shadow-lg transition"
        >
          Show Navigation
        </button>
      )}

      <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
        <Sidebar />
        {lyricsPanelPosition === 'left' && <LyricsPanel />}
        <main className="flex-1 min-w-0 min-h-0 overflow-hidden">
          {activeView === 'home' && <HomeHub />}
          {activeView === 'library' && <LibraryView />}
          {activeView === 'favorites' && <LibraryView favoritesOnly />}
          {activeView === 'tracker' && <TrackerView />}
          {activeView === 'snippets' && <SnippetsVault />}
          {activeView === 'radio' && <RadioView />}
          {activeView === 'games' && <GamesView />}
          {activeView === 'grail-arena' && <GrailArenaView />}
          {activeView === 'mixtapes' && <MixtapeBuilderView />}
          {activeView === 'bar-finder' && <BarFinderView />}
          {activeView === 'playlist' && <PlaylistView />}
          {activeView === 'song-info' && <SongInfoView />}
          {activeView === 'stats' && <StatsView />}
          {activeView === 'history' && <HistoryView />}
          {activeView === 'vault-map' && <VaultMapView />}
          {activeView === 'stems-vault' && <StemsVaultView />}
          {activeView === 'mashup' && <MashupStudioView />}
          {activeView === 'settings' && <SettingsView />}
        </main>
        {lyricsPanelPosition === 'right' && <LyricsPanel />}
      </div>

      <PlayerBar />

      {/* Overlays & Drawers */}
      <KaraokeViewer />
      <AiWordSyncCompareModal />
      <CinemaVisualizer />
      <StudioFxModal />
      <AbComparatorModal />
      <SmartPlaylistModal />
      <QueueDrawer />
      <EqualizerModal />
      <CoverPickerModal />
      <QuickMetadataModal />
      <BatchRenameModal />
      <LyricsSyncModal />
      <LrcCreatorModal />
      <CustomRadioModal />
      <LyricCardModal />
      <ClipMakerModal />
      <ShortcutsModal />
      <CommandSearchModal />
      <GeniusDrawer />
      <ContextMenu />
      <AnalyzerProgressPill />
      <HudToastPill />
      <ToastStack />
      <ProgressionHudOverlay />
      <AmbientLabModal />
      <FloatingMiniPlayerOverlay />

      {showSplash && <SplashScreen onFinish={dismissSplash} />}
    </div>
  );
};

const AnalyzerProgressPill: React.FC = () => {
  const running = useAnalyzerStore((s) => s.running);
  const currentTitle = useAnalyzerStore((s) => s.currentTitle);
  const completed = useAnalyzerStore((s) => s.completed);
  const total = useAnalyzerStore((s) => s.total);
  const cancelBatch = useAnalyzerStore((s) => s.cancelBatch);

  if (!running) return null;
  const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

  return (
    <div
      className="vault-popover fixed right-4 z-[85] w-72 rounded-2xl p-3 space-y-2 shadow-2xl"
      style={{ bottom: 'calc(var(--dock-offset-bottom, 96px) + 14px)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
            Analyzing BPM &amp; Key
          </div>
          <div className="text-xs font-medium text-[var(--text-primary)] truncate">
            {currentTitle || 'Decoding audio...'}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            {completed}/{total}
          </span>
          <button
            type="button"
            onClick={cancelBatch}
            className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 text-[10.5px] font-semibold transition"
          >
            Stop
          </button>
        </div>
      </div>
      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-200"
          style={{ width: `${pct}%`, background: 'var(--accent)' }}
        />
      </div>
    </div>
  );
};

export const App: React.FC = () => {
  const isMiniMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mode') === 'mini';

  return isMiniMode ? <MiniPlayer /> : <MainWorkspace />;
};

export default App;
