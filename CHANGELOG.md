# Changelog

All notable changes to **999 Vault** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **History Note:** No `.git` directory or release tags were present in this workspace snapshot, so historical commit hashes, compare links, and release dates could not be verified from git history. Entries below reflect verified modules and capabilities in the current `package.json` (`1.0.0`) codebase.

## [Unreleased]

### Added
- Root engineering documentation: `CODEBASE_MAP.md`, `CHANGELOG.md`, and `AGENTS.md`.
- **Interactive Vault Constellation Map**: Pan-and-zoom SVG Era & Producer constellation (`src/components/VaultMapView.tsx`, `src/utils/vaultConstellation.ts`) with 12 Era stars, orbiting Producer satellites, 4 status lenses (`All Archive`, `Owned`, `Missing`, `Unsurfaced Grails`), `Constellation | Grid` toggle, and direct **Play Era / Producer** and **Play Unheard** actions.
- **Weekly 5×5 Vault Bingo Expansion & Weekly Boss Milestone**: 54-tile pool across `Easy` / `Rare` / `Grail` tiers with portaled interactive hover tooltips & quick-action buttons (`src/utils/vaultBingoEngine.ts`, `src/components/VaultBingoPanel.tsx`, `src/components/GamesView.tsx`), rotating 16-boss **Weekly Boss Milestone** (`claimedBossWeeks` in `src/stores/useXpStore.ts`), and 1080×1350 PNG card export (`src/utils/bingoCanvas.ts`).
- **Expanded Non-Repeating Quest Pools & Unit Test Suites**: 72 Daily Quests and 51 Weekly Challenges (`src/utils/xpEngine.ts`), plus unit test suites in `src/__tests__/core.test.ts` covering non-repeating quest rotation, full progression resets, 54-tile Bingo & Weekly Bosses, `reorderMixtapeTracks`, and `buildVaultConstellationGraph`.
- **Editorial Bento Home Hub & Collapsible Sidebar Studio Dock**: Rebuilt Home Hub (`src/components/HomeHub.tsx`, `src/components/HomeCollectorStrip.tsx`, `src/components/HomeDailyAndAmbientBento.tsx`), moved **Snippets** to `src/components/TopBar.tsx`, and reorganized Sidebar Studio Tools into `src/components/SidebarStudioDock.tsx`.
- **Root MIT `LICENSE` & Persistence/Backup Unit Tests**: Added root `LICENSE` matching `package.json` (`MIT` / `999 Vault`) and added targeted unit tests in `src/__tests__/core.test.ts` covering `electron/storage.ts` `'xp-profile'` allowlist persistence, unknown store rejection, older backups lacking `'xp-profile'`, and nested/legacy `theme` & `karaoke` backup merges.
- **Audio Pipeline Headroom & PipeWire Routing Utilities (`src/audio/audioPipelineUtils.ts`)**: Added pure, unit-tested helpers for ReplayGain tag sanitization (`[-12, +6] dB`, `NaN`/`Infinity` safe), bypass-safe preamp/headroom computation, C1-continuous unity-gain soft-knee peak ceiling (`-2.0 dBFS` knee → `-0.3 dBFS` true-peak cap), and PipeWire sink deduplication/fallback.

### Changed
- **999 Tape Deck Redesign**: Rebuilt `src/components/MixtapeBuilderView.tsx` into a dark 2-column studio with a slide-out Saved Tapes drawer, visual Side A/B cassette deck, debounced live mini cover preview, and native drag-and-drop track reordering (`reorderMixtapeTracks` in `src/utils/mixtapeCanvas.ts`).
- **Full Stats Reset Scope**: `useStatsStore.resetStats` (`src/stores/useStatsStore.ts`) now also clears `useGamesStore` game stats and resets `useXpStore` (`src/stores/useXpStore.ts`) level/XP claims, quests, `claimedBossWeeks`, and arena stats while preserving user collections (`collectorHandle`, `topGrailIds`, `savedQuotes`, `customMixtapes`, `savedTournaments`, `savedTierLists`).
- **Documentation Audit & Reconciliation**: Reconciled `README.md`, `CODEBASE_MAP.md`, `AGENTS.md`, and `CHANGELOG.md` against the real repository state (protocols, storage paths, views/modals/stores counts, screenshots, AI Stems internals, and verified scripts).

### Fixed
- **Linux PipeWire Crackling, Clipping & `pw-top` Xruns (`src/audio/AudioEngine.ts`, `electron/main.ts`, `electron/protocol.ts`, `src/App.tsx`, `install.sh`)**:
  - Kept `preampDb` active even when the 10-band EQ is bypassed (`enabled: false`) and replaced the always-on `DynamicsCompressorNode` (whose Chromium automatic makeup gain + 6 ms lookahead distorted hot tracks) with a unity-gain soft-knee peak ceiling (`WaveShaperNode`, linear below `-2 dBFS`, capped at `-0.3 dBFS`).
  - Added dynamic click-free true-bypass routing so inactive 10-band EQ filters, Lo-Fi 2x-oversampled WaveShaper/noise source, ConvolverNode reverb, and 8D Spatial LFO are disconnected/stopped when off instead of starving the audio render thread.
  - Added short click-free gain envelopes on `loadAndPlay`, `play`, `pause`, `seek`, `stop`, stem handoffs, and sink switches, and replaced raw `setTargetAtTime` calls with ramp-safe `safeSetTarget`.
  - Fixed conflicting `setSinkId` calls by routing exclusively through `AudioContext.setSinkId` (never on `MediaElementAudioSourceNode`-captured `<audio>` elements), debounced/deduplicated PipeWire `devicechange` bursts (`350ms`) with automatic default-sink fallback, and added capped `AudioContext` `statechange` recovery.
  - Deferred periodic stop-the-world V8 GC and main-process memory sweeps while audio is actively playing (`src/utils/memoryManager.ts`, `src/stores/useSettingsStore.ts`, `src/App.tsx`), added `--disable-renderer-backgrounding` / `--disable-background-timer-throttling` flags (`electron/main.ts`, `install.sh`, `package.json`), increased `vault-audio://` stream `highWaterMark` to `512 KB` without double-stream wrapping (`electron/protocol.ts`), and added full `AudioContext.close()` teardown across `AudioEngine`, `AmbientSoundscapeEngine`, and `GameAudioController` on exit.
- **Electron `'xp-profile'` Persistence & Backup Coverage**: Added `'xp-profile'` to `allowedStores` in `electron/storage.ts` (and reset `dbCache` on `setStorageRootDir`), hydrated `useXpStore` on backup restore in `src/components/SettingsView.tsx`, and preserved/merged `'xp-profile'` safely in `src/utils/vaultBackup.ts` when restoring older backups lacking `'xp-profile'`.
- **Backup Merge Non-Allowlisted Store Reads**: Removed invalid top-level `vaultApi.storage.read('theme')` / `vaultApi.storage.read('karaoke')` calls from `src/components/SettingsView.tsx`, updated `mergeBackupBundle` (`src/utils/vaultBackup.ts`) to merge nested `settings.theme` and `settings.karaoke` with backward-compatible folding of legacy flat top-level keys, and stripped non-allowlisted keys from merged output.
- **Transient `ffmpeg` Process Teardown**: Tracked transient `ffmpeg`/CLI child processes spawned by `dialog:saveAudioFile` (`electron/main.ts`) and `runCommandCapture` / `measureTrackLoudness` (`electron/aiStems.ts`) in active process sets and terminated them during `before-quit` teardown. *(Audited `webviewTag: true` on `mainWindow` and retained it because `SnippetsVault.tsx` and `SnippetPlayer.tsx` actively render `<webview>` embeds.)*
- **Vault Map Wheel Zoom Isolation**: Attached a native non-passive `wheel` listener (`{ passive: false }`) with `overscroll-contain` on the constellation viewport (`src/components/VaultMapView.tsx`) so scrolling over the map strictly controls map zoom without scrolling the outer tab.
- **999 Tape Deck Styling**: Eliminated undefined CSS variable borders in `src/components/MixtapeBuilderView.tsx`.

### Security
- **Hardened `<webview>` Attachment (`electron/main.ts`)**: Added a `will-attach-webview` guard on `mainWindow.webContents` that strips `preload`, enforces `nodeIntegration: false`, `contextIsolation: true`, and `sandbox: true`, and allows only `http:` / `https:` guest URLs while preserving `webviewTag: true` for snippet embeds in `src/components/SnippetsVault.tsx` and `src/components/SnippetPlayer.tsx`.
- **Open-Source Repository Hygiene**: Hardened `.gitignore` to exclude `.aistudio/`, `public/assets/aistudio/`, and `.env*` files so internal artifacts, uploaded chat screenshots, and local environment secrets are not committed.

## [1.0.0] - Undated Baseline

> High-level summary of core subsystems verified in the untagged `999-vault-linux` (`package.json` `1.0.0`) source tree.

### Added
- **Native Linux Electron Desktop Shell & Local Streaming**: `electron/main.ts`, `electron/preload.ts`, `electron/protocol.ts` (`vault-audio://` & `vault-media://`), `electron/storage.ts` (atomic `vault-db.json` & backup/restore), `electron/diskCache.ts`, `electron/scanner.ts`, `electron/folderWatcher.ts`, `electron/memorySweeper.ts`, and `install.sh`.
- **Web Audio Engine & Studio DSP**: `src/audio/AudioEngine.ts`, `src/audio/ReverbSynthesizer.ts`, `src/audio/vocalCleanerDsp.ts`, `src/audio/silenceTrimmer.ts`, `src/audio/bpmKeyAnalyzer.ts`, `src/audio/wavExporter.ts`, `src/utils/deviceProfiles.ts`, `src/utils/harmonicMix.ts`, and `src/workers/waveformWorker.ts`.
- **Local AI Stems & Mashup / Clip Studio**: `electron/aiStems.ts` (BS-RoFormer / Mel-Band RoFormer, NVIDIA CUDA, AMD ROCm 7.2 / RDNA 4, AI De-Reverb, CPU fallback), `src/stores/useStemsStore.ts`, `src/components/StemsVaultView.tsx`, `src/audio/MashupEngine.ts`, `src/components/MashupStudioView.tsx`, `src/audio/clipRenderer.ts`, `src/components/ClipMakerModal.tsx`, and `src/components/StudioFxModal.tsx`.
- **Karaoke Engine, Lyrics & Bar Finder**: `src/audio/KaraokeClock.ts`, `src/utils/lrcParser.ts`, `src/utils/karaokeTiming.ts`, `src/utils/sessionEdits.ts`, `src/utils/lyricSearch.ts`, `src/components/KaraokeViewer.tsx`, `src/components/LrcCreatorModal.tsx`, `src/components/BarFinderView.tsx`, and `src/components/LyricCardModal.tsx`.
- **Archive, Games, Progression & Visualizers**: `src/api/juicewrldApi.ts`, `src/api/autoTagger.ts`, `src/api/geniusApi.ts`, `electron/apiProxy.ts`, `src/utils/vaultleEngine.ts`, `src/utils/vaultArenaEngine.ts`, `src/utils/grailBracketEngine.ts`, `src/utils/achievements.ts`, `src/utils/historyAnalytics.ts`, `src/utils/statsHelpers.ts`, `src/audio/AmbientSoundscapeEngine.ts`, and `src/components/CinemaVisualizer.tsx`.
- **Linux Desktop Integrations**: `electron/mpris.ts` (`org.mpris.MediaPlayer2.vault999`), `electron/discordRpc.ts` (direct Linux Unix IPC), native notifications, and `src/components/FloatingMiniPlayerOverlay.tsx`.
