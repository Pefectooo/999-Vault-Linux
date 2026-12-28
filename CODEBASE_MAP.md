# 999 Vault — Codebase Map

> **Maintenance Rule:** Read CODEBASE_MAP.md first before running broad repository scans. Whenever files are added, renamed, deleted, or materially repurposed, update the corresponding entry in this file.

---

## 1. Tracked Directory Tree

```text
.
├── .gitignore                        # Ignores build outputs, .aistudio/, public/assets/aistudio/, .env*
├── AGENTS.md                         # Concise working rules, invariants & verified commands for agents
├── CHANGELOG.md                      # Keep a Changelog history & [Unreleased] tracker
├── CODEBASE_MAP.md                   # This architectural map & quick-lookup routing table
├── README.md                         # Project documentation, feature overview & Linux install guide
├── bun.lock                          # Bun lockfile snapshot
├── index.html                        # Vite SPA HTML entry point & Google Fonts loader
├── install.sh                        # Linux desktop installer/uninstaller (~/.local/share & .desktop)
├── package.json                      # Scripts, Electron/React dependencies & electron-builder config
├── tsconfig.json                     # Renderer TypeScript strict config (src/)
├── tsconfig.electron.json            # Main/preload TypeScript strict config (electron/)
├── vite.config.ts                    # Vite 8 + React + Tailwind v4 config & /jw-proxy dev proxy
├── assets/
│   ├── icon.png                      # Packaged 512px Electron/Linux app icon
│   └── icon.svg                      # Vector source icon
├── docs/
│   └── screenshots/                  # 12 README showcase PNG screenshots (bar-finder, fullscreen-karaoke,
│                                     # grail-arena, home-hub, library, mashup-studio, stats-xp, tape-deck,
│                                     # tape-deck-studio, tracker-timeline, vault-map, vaultle-games)
├── public/
│   └── icon.svg                      # Web favicon copied into dist/
├── scripts/
│   ├── build-electron.mjs            # esbuild bundler for dist-electron/main.mjs & preload.cjs
│   └── generate-icon.mjs             # Procedural PNG/SVG app icon generator
├── electron/                         # Electron main process, preload bridge & native Linux services
│   ├── aiStems.ts                    # Local Python BS-RoFormer/Mel-Band RoFormer, CUDA/ROCm 7.2 & De-Reverb
│   ├── apiProxy.ts                   # Rate-limited HTTPS proxy (juicewrld.io, Genius) + disk API/cover cache
│   ├── discordRpc.ts                 # Direct Linux Unix IPC Discord Rich Presence client
│   ├── diskCache.ts                  # Bounded disk caches (covers 200MB, api 50MB, waveforms 20MB)
│   ├── folderWatcher.ts              # Incremental fs.watch library directory monitor
│   ├── main.ts                       # Electron entry point, BrowserWindow/MiniWindow, IPC handlers, lifecycle
│   ├── memorySweeper.ts              # Main-process memory stats & cache/GC sweeper
│   ├── mpris.ts                      # D-Bus MPRIS2 service (org.mpris.MediaPlayer2.vault999)
│   ├── preload.ts                    # Sandboxed contextBridge exposing window.vaultApi
│   ├── protocol.ts                   # vault-audio:// & vault-media:// custom protocols + path allowlist
│   ├── scanner.ts                    # Recursive audio metadata scanner (music-metadata) + sidecar .lrc
│   ├── storage.ts                    # Atomic vault-db.json persistence, backup/restore & local .lrc search
│   ├── types.ts                      # Shared Electron main/preload IPC types
│   └── waveformHelper.ts             # Fast file-byte waveform sampler & disk peak cache helper
└── src/                              # React 19 + TypeScript + Tailwind v4 renderer
    ├── main.tsx                      # React root mount
    ├── App.tsx                       # App shell, hydration, view router, modals & global overlays
    ├── index.css                     # Tailwind v4 import, theme CSS variables & glass surface utilities
    ├── __tests__/
    │   └── core.test.ts              # Vitest suite (49 describe suites, 127 tests across core modules)
    ├── api/                          # juicewrld.io catalog/lyrics/covers, auto-tagger & Genius API
    ├── audio/                        # Web Audio engine, DSP, KaraokeClock, Mashup, Clip/WAV export, BPM/Key
    ├── components/                   # All UI views, modals, player controls & components/games/*
    ├── constants/                    # 12 Era/Mood radio stations, 16 Karaoke presets & 16 UI themes
    ├── hooks/                        # Adaptive theme CSS sync, global shortcuts, MPRIS/Discord, enrichment
    ├── stores/                       # 18 Zustand state stores (library, player, stems, xp, stats, etc.)
    ├── types/
    │   └── index.ts                  # Canonical renderer TypeScript domain models
    ├── utils/                        # Pure engines (XP, Bingo, Vaultle, Arena, Constellation, LRC, Queue, etc.)
    └── workers/
        └── waveformWorker.ts         # Web Worker computing normalized waveform peaks off-main-thread
```

---

## 2. File-by-File Module Index

### Core Shell, Electron Main & IPC
- `electron/main.ts` — Electron entry point; creates sandboxed `BrowserWindow` + floating mini-player window, registers custom protocols & all `ipcMain` handlers, hydrates allowed roots/watcher, and runs clean `before-quit` teardown.
- `electron/preload.ts` — Sandboxed `contextBridge.exposeInMainWorld('vaultApi', ...)` defining typed IPC namespaces (`dialogs`, `audio`, `storage`, `backup`, `notifications`, `library`, `lyrics`, `shell`, `api`, `waveform`, `mpris`, `discord`, `memory`, `mini`, `stems`).
- `electron/protocol.ts` — `registerVaultScheme`, `registerVaultProtocolHandlers`, `setAllowedLibraryRoots`, `allowExtraAudioFile`, `isPathAllowed`, `encodeVaultAudioUrl`, `extractVaultAudioPath`, `getAudioMimeType`; streams local audio with HTTP Range support (`vault-audio://`), serves cached cover art & allowlisted remote media (`vault-media://`).
- `electron/storage.ts` — `setStorageRootDir`, `getAppConfigDir`, `getVaultDbPath`, `getLyricsDir`, `getCacheDir`, `ensureAppDirs`, `readJsonStore`, `writeJsonStore`, `exportFullBackup`, `restoreFullBackup`, `readLyricsFile`, `writeLyricsFile`, `deleteLyricsFile`, `listLyricsEntries`, `searchLocalLyricsFiles`; atomic lock-serialized `vault-db.json` persistence and sidecar/vault `.lrc` storage.
- `electron/diskCache.ts` — `saveCoverBuffer`, `resolveCoverFilePath`, `readApiCache`, `writeApiCache`, `readWaveformCache`, `writeWaveformCache`, `pruneNamespace`, `pruneAllCaches`, `getCacheStats`; LRU-by-atime disk caches for covers (`200 MB`), API responses (`50 MB`), and waveforms (`20 MB`).
- `electron/memorySweeper.ts` — `collectMemoryStats`, `performMemorySweep`; reports RSS/heap/cache telemetry and triggers disk cache pruning + optional V8 GC.
- `electron/types.ts` — Shared IPC request/response contracts (`AudioTrack`, `ScanProgress`, `FolderWatcherDelta`, `MprisStatePayload`, `DiscordStatePayload`, `StemsEngineStatus`, `StemsJobProgress`, etc.).
- `src/utils/vaultBridge.ts` — `VaultBridgeApi`, `vaultApi`; isomorphic Electron IPC / browser `localStorage` fallback bridge used across renderer stores.
- `src/main.tsx` — Mounts `<App />` into `#root`.
- `src/App.tsx` — `App`; hydrates stores on startup, switches main views (`home`, `library`, `stems`, `mashup`, `tracker`, `snippets`, `radio`, `stats`, `vaultMap`, `tapeDeck`, `barFinder`, `games`, `grailArena`, `history`, `playlist`, `settings`), mounts global modals, `ProgressionHudOverlay`, and `FloatingMiniPlayerOverlay` (`?mini=1`).
- `src/index.css` — Tailwind CSS v4 entry (`@import "tailwindcss";`), base theme CSS custom properties, scrollbar styling, and Liquid Glass utility classes.

### Audio Engine, DSP, Loudness, Export & Vocal Cleaner
- `src/audio/AudioEngine.ts` — `audioEngine`, `EQ_FREQUENCIES`, `EQ_PRESETS`, `TRANSITION_STYLES`; dual-deck Web Audio playback graph with 10-band EQ, Slowed + Reverb, 8D/Nightcore/Vinyl Studio FX, equal-power crossfades, phase-locked dual-stem playback (`Vocals` + `Instrumental`), loudness gain compensation, and real-time analyser bands.
- `src/audio/ReverbSynthesizer.ts` — `getSyntheticImpulseResponse`, `clearImpulseCache`; procedural stereo convolution reverb IR generator with cache.
- `src/audio/vocalCleanerDsp.ts` — `VocalCleanerDspParams`, `getVocalCleanerParams`; pure DSP parameter profiles (`light` / `studio` / `ultra`) for the isolated vocal bus (HPF, bleed notch, presence, de-esser, gate, limiter).
- `src/audio/silenceTrimmer.ts` — `SILENCE_THRESHOLD_DB`, `MIN_SILENCE_MS`, `SilenceTrimStateMachine`; `-55 dB` leading/trailing silence auto-skip state machine.
- `src/audio/bpmKeyAnalyzer.ts` — `downsampleMono`, `detectBpmFromPcm`, `detectKeyFromPcm`, `analyzeAudioTrackBpmAndKey`; offline PCM onset-autocorrelation BPM detector + Goertzel chromagram / Krumhansl-Schmuckler musical key detector.
- `src/audio/wavExporter.ts` — `encodePcmChannelsToWav`, `encodeAudioBufferToWav`, `renderTrackMixToWav`; offline `OfflineAudioContext` mix/stem renderer with active DSP chain to WAV bytes (transcoded by Electron `ffmpeg` when exporting FLAC/MP3).
- `src/audio/PreviewAudioController.ts` — `previewAudioController`; standalone snippet/track preview audio controller isolated from main deck state.
- `src/audio/GameAudioController.ts` — `GameAudioController`, `gameAudioController`; dedicated short-clip audio engine for 999 Vaultle and Vault Arena rounds.
- `src/utils/deviceProfiles.ts` — `normalizeDeviceLabel`, `findMatchingDeviceProfile`; matches PipeWire/PulseAudio output devices to saved per-device EQ/volume profiles.
- `src/utils/harmonicMix.ts` — `parseMusicalKeyToCamelot`, `computeCamelotDistance`, `computeEffectiveBpmDelta`, `sortTracksHarmonically`, `scoreAutoMixPair`, `pickBestAutoMixCandidate`, `evaluateSmartPlaylist`; Camelot Wheel harmonic sorting, Auto-Mix DJ scoring, and dynamic Smart Playlist rule evaluation.
- `electron/waveformHelper.ts` — `getWaveformSample`, `saveComputedWaveformPeaks`; byte-sampling waveform fallback and disk peak cache bridge.
- `src/utils/waveformPeaks.ts` — `loadWaveformPeaks`; resolves cached waveform peaks or dispatches decoding to `waveformWorker.ts`.
- `src/workers/waveformWorker.ts` — Web Worker computing normalized waveform peak arrays off the UI thread.

### AI Stems Engine, ROCm/CUDA Provisioning & Cache
- `electron/aiStems.ts` — `AVAILABLE_STEM_MODELS`, `DEFAULT_STEM_MODEL`, `AI_DEREVERB_MODEL`, `getAiStemsPaths`, `computeStemTrackHash`, `buildRocmWheelChannels`, `buildSeparatorPerformanceArgs`, `parseWorkerProgressLine`, `normalizeAudioSeparatorVersion`, `aiStemsManager`; manages isolated Python `venv` + `tools-venv` provisioning, NVIDIA CUDA / AMD ROCm 7.2 (including RDNA 4 `gfx1200`/`gfx1201`) detection, `HSA_OVERRIDE_GFX_VERSION` mapping, Python 3.12 auto-provisioning, GPU/CPU fallback, multi-mode stem caching (`fast`/`balanced`/`studio`), AI De-Reverb (`vocals_dry.flac`), and child-process cancellation/teardown.
- `src/stores/useStemsStore.ts` — `useStemsStore`, `formatPerformanceModeLabel`, `formatVocalCleanerLevelLabel`; renderer state for AI Stems engine setup, active separation/de-reverb jobs, sequential batch queue, cached stem versions, vocal volume, and live Vocal Cleaner DSP toggles.
- `src/components/AiStemsSettingsPanel.tsx` — `AiStemsSettingsPanel`; one-click engine setup, model downloader, GPU/CPU status, performance mode, and stem cache size cap UI inside Settings.
- `src/components/StemsVaultView.tsx` — `StemsVaultView`; dedicated view listing disk-cached stems, cached modes, De-Reverb status, freed-space deletion, and batch separation queue.
- `src/components/VocalIsolatorControl.tsx` — `VocalIsolatorControl`; Player Bar / Karaoke stem mode switcher (`Full Mix` / `Acapella` / `Instrumental`), 0–100% vocal fader, and Vocal Cleaner DSP controls.

### Mashup Studio, Clip Maker & 999 Tape Deck
- `src/audio/MashupEngine.ts` — `MashupEngine`, `DEFAULT_MASHUP_PARAMS`; dual-deck real-time vocal + instrumental Web Audio mixer with pitch/BPM sync, offset alignment, crossfader, and offline rendering.
- `src/audio/mashupMath.ts` — `computeBpmMatchRate`, `semitonesToPlaybackRate`, `evaluateMashupKeyCompatibility`, `clampClipRange`, `formatPreciseTime`, `parsePreciseTime`; half-time/double-time BPM matching, Camelot key compatibility, and clip range math.
- `src/audio/clipRenderer.ts` — `extractWaveformPeaksFromBuffer`, `renderClipToWav`; trims audio ranges with fade-in/fade-out for Clip Maker exports & Snippets Vault.
- `src/components/MashupStudioView.tsx` — `MashupStudioView`; dual-deck vocal + beat studio UI with auto-stem loading, harmonic compatibility indicators, live preview, and FLAC/MP3/WAV export.
- `src/components/ClipMakerModal.tsx` — `ClipMakerModal`; zoomed waveform trimmer, A–B loop import, duration presets, fade controls, audio export, and Save-as-Snippet flow.
- `src/components/StudioFxModal.tsx` — `StudioFxModal`; real-time Studio FX rack (8D Spatial Orbit, Nightcore, Vinyl/Cassette Lo-Fi) and offline active-mix/stem renderer.
- `src/utils/mixtapeCanvas.ts` — `MIXTAPE_TEMPLATES`, `MIXTAPE_ACCENT_PRESETS`, `renderMixtapeCoverDataUrl`, `renderMixtapeTracklistPosterDataUrl`, `downloadDataUrlPng`, `reorderMixtapeTracks`; 1200×1200 cover & tracklist poster PNG renderers and Side A/B-preserving track reorder helper.
- `src/components/MixtapeBuilderView.tsx` — `MixtapeBuilderView`; dark 2-column **999 Tape Deck** studio with slide-out Saved Tapes drawer, visual Side A/B cassette deck, drag-and-drop sequencer, live mini cover preview, and Cover & Poster Studio.

### Lyrics, LRC, Karaoke Engine, Bar Finder & Quote Cards
- `src/audio/KaraokeClock.ts` — `KaraokeClock`, `karaokeClock`; sub-millisecond `requestAnimationFrame`-interpolated playback clock synced to `AudioEngine` events.
- `src/utils/lrcParser.ts` — `isCorruptedJuiceWrldCachedLrc`, `parseLrc`, `parseJuiceWrldLyrics`, `serializeLrc`, `synthesizeWordTimings`, `findActiveLyricState`; strict verbatim `.LRC` parser/serializer preserving raw line timing and detecting corrupted cached payloads.
- `src/utils/karaokeTiming.ts` — `prepareKaraokeTimeline`, `evaluateKaraokeFrame`, `CriticallyDampedSpring`, `countSyllables`, `getWordTimingWeight`, `applyMusicalCurve`; word/syllable interpolation, instrumental break detection, and smooth scroll/focus spring physics.
- `src/utils/sessionEdits.ts` — `isSessionEditTrack`, `shouldShowKaraokeLyrics`, `parseRawLyricsToDraftLines`, `formatLrcTimestamp`, `buildLrcFromTimedLines`; studio session edit karaoke opt-out and LRC Creator timestamp builder.
- `src/utils/lyricSearch.ts` — `searchLyricsContent`, `searchAllLyricsHits`, `computeLyricConcordance`, `highlightBarQuerySegments`; local + remote lyric search and Bar Finder concordance engine.
- `src/components/KaraokeViewer.tsx` — `KaraokeViewer`; fullscreen player & synced karaoke stage with dual-layer cover crossfades, preset themes, offset retiming, and unified dock.
- `src/components/KaraokeLineRenderer.tsx` — `KaraokeLineContent`, `applyKaraokeLineDomFrame`, `resetKaraokeLineDom`, `stripAdlibs`, `getActiveCardStyles`; zero-re-render DOM-driven word highlight & spring animation renderer.
- `src/components/KaraokeCanvasBackground.tsx` — `KaraokeCanvasBackground`; animated ambient canvas backdrop for fullscreen karaoke.
- `src/components/KaraokeStudioControls.tsx` — `KaraokeStudioControls`; floating fullscreen studio controls (presets, typography, vocal isolator, FX).
- `src/components/InstrumentalDots.tsx` — `InstrumentalDots`, `applyInstrumentalDotsFrame`; 3-dot instrumental interlude countdown indicator.
- `src/components/LyricsPanel.tsx` — `LyricsPanel`; right-dock live lyrics panel with sync/retime triggers, quote bookmarking, and Genius drawer access.
- `src/components/LyricRetimeDrawer.tsx` — `LyricRetimeDrawer`; interactive per-song `.LRC` offset (`±60s`) and line timing adjustment drawer.
- `src/components/LyricsSyncModal.tsx` — `LyricsSyncModal`; fetch, preview, and write synced `.LRC` from `juicewrld.io` or local file picker.
- `src/components/LrcCreatorModal.tsx` — `LrcCreatorModal`; tap-to-time in-app `.LRC` editor from raw lyrics text.
- `src/components/LyricCardModal.tsx` — `LyricCardModal`; shareable styled lyric quote card PNG generator.
- `src/components/BarFinderView.tsx` — `BarFinderView`; full-vault lyric search, concordance word frequency view, and instant timestamp jump-to-play.
- `src/components/GeniusDrawer.tsx` — `GeniusDrawer`; Genius song annotations & lore drawer.

### Ambient Lab, Radio, Themes & Visualizers
- `src/audio/AmbientSoundscapeEngine.ts` — `ambientSoundscapeEngine`; procedural multi-channel Web Audio soundscape synthesizer (rain, vinyl crackle, night wind, studio hum, etc.).
- `src/stores/useAmbientStore.ts` — `AMBIENT_CHANNEL_META`, `AMBIENT_PRESETS`, `useAmbientStore`; ambient channel levels, presets, and active toggle state.
- `src/components/AmbientLabModal.tsx` — `AmbientLabModal`; full multi-channel mixer & preset selector for Ambient Soundscape Lab.
- `src/stores/useRadioStore.ts` — `useRadioStore`; custom user radio stations persisted to `radios` store.
- `src/components/RadioView.tsx` — `RadioView`; Era & Mood smart radio stations launcher and custom station manager.
- `src/components/CustomRadioModal.tsx` — `CustomRadioModal`; custom Era/Mood/BPM/Tag radio builder.
- `src/components/CinemaVisualizer.tsx` — `CinemaVisualizer`; fullscreen 60fps canvas visualizer (Spinning Vinyl, Retro Cassette Deck, Live Frequency Spectrum + synced lyrics).
- `src/components/AudioReactiveBackground.tsx` — `AudioReactiveBackground`; subtle audio-band reactive ambient layer.
- `src/components/MiniSpectrumVisualizer.tsx` — `MiniSpectrumVisualizer`; compact live spectrum bars.
- `src/utils/colorExtractor.ts` — `DEFAULT_ADAPTIVE_PALETTE`, `extractPaletteFromImage`; cover art dominant/vibrant color extraction for adaptive Liquid Glass themes.
- `src/utils/dockStyles.ts` — `PLAYER_DOCK_OPTIONS`, `SCRUBBER_OPTIONS`, `getPlayerDockAppearance`; 7 player dock styles and scrubber appearance presets.
- `src/utils/gridLayout.ts` — `computeResponsiveGridMetrics`; responsive virtualized grid column/card sizing.

### Library Scanning, Folder Watcher, Filters, Batch Tag/Renamer & Vault Health
- `electron/scanner.ts` — `scanLibraryFolder`, `parseSingleAudioFile`, `cleanFileTitle`, `cancelActiveScan`; recursive audio file scanner extracting `music-metadata` tags, cover art, durations, and sidecar `.lrc` paths.
- `electron/folderWatcher.ts` — `LibraryFolderWatcher`; debounced recursive directory watcher emitting `library:watcherDelta` incremental add/change/remove events.
- `src/utils/fuzzyMatch.ts` — `cleanTrackTitle`, `extractVersionHint`, `normalizeText`, `levenshtein`, `tokenJaccard`, `extractAlternateTitles`, `scoreTitleMatch`, `fuzzySubsequenceScore`; fuzzy matching for Auto-Tagger, search, and catalog linking.
- `src/utils/libraryFilters.ts` — `DEFAULT_SMART_FILTER`, `SUGGESTED_USER_TAGS`, `filterTracksSmart`, `buildSmartPlaylistRulesFromFilter`, `buildBatchTagPatch`; multi-criteria smart filtering (BPM, Camelot key, quality, rating, custom tags, audit flags) and batch tag patching.
- `src/utils/filenameFormatter.ts` — `FILENAME_TEMPLATE_PRESETS`, `AVAILABLE_FILENAME_TOKENS`, `formatTrackFileName`, `buildBatchRenamePreview`; safe token-based filename formatting and collision-checked batch rename previews.
- `src/utils/versionGrouping.ts` — `getNormalizedBaseTitle`, `getVersionDisplayLabel`, `findTrackVersions`; groups alternate local versions (`OG`, `v2`, `Session Edit`, `FLAC` vs `MP3`) for A/B comparison.
- `src/utils/vaultHealth.ts` — `scanVaultHealth`; detects duplicate tracks, untagged files, missing covers/LRC/BPM, and library health issues.
- `src/utils/vaultBackup.ts` — `inspectBackupBundle`, `mergeBackupBundle`, `isBackupOverdue`, `formatBackupAge`; `.json` vault backup inspection, non-destructive merge, and overdue reminder checks.
- `src/utils/queueHelpers.ts` — `moveQueueItemInArray`, `moveQueueItemToNext`, `shuffleRemainingQueueIds`, `buildSmartShuffledQueueIds`, `restoreUnshuffledQueueIds`, `promoteAutoMixNextInQueue`, `pickAutoRefillTrackIds`, `buildAuthoritativeUpNext`; deterministic queue manipulation, materialized shuffle, Auto-Mix lookahead, and auto-refill.
- `src/utils/smartShuffle.ts` — `pickSmartShuffleIndex`; 50-track anti-repeat & Rare Gems weighted shuffle selector.
- `src/utils/playlistSort.ts` — `sortPlaylistEntries`, `sortPlaylistTracks`; per-playlist sorting helpers.
- `src/utils/sessionResume.ts` — `sanitizeSessionSnapshot`; validates startup resume snapshot (track, timestamp, queue, shuffle/repeat).
- `src/utils/playTracker.ts` — `PlaySessionTracker`; anti-cheat verified play counter (requires continuous listening threshold before crediting plays & XP).

### Games (Vaultle, Vault Arena, Weekly Bingo), Grail Brackets, XP & Achievements
- `src/utils/vaultleEngine.ts` — `AUDIO_GUESS_DURATIONS`, `VAULTLE_ERA_OPTIONS`, `getTodayDateKey`, deterministic daily/endless round generators and guess evaluators for 4 Vaultle modes (Audio Guess, Lyric Guess, Era & Year, Unsurfaced Snippets).
- `src/utils/vaultArenaEngine.ts` — `ERA_CHRONOLOGY_ORDER`, `buildLyricFillQuestion`, `buildEraClashQuestions`, `buildSpeedBlitzDeck`, `computeArenaXpReward`; 3 Vault Arena game mode engines.
- `src/utils/vaultBingoEngine.ts` — `BINGO_TILE_POOL_SIZE` (54), `WEEKLY_BOSS_POOL_SIZE` (16), tier-weighted line XP rewards (`easy`/`rare`/`grail`), deterministic weekly 5×5 board generator with `howTo` instructions and Weekly Boss Milestone evaluator.
- `src/utils/bingoCanvas.ts` — `renderWeeklyBingoCardDataUrl`; renders 1080×1350 shareable PNG poster of the active Weekly 5×5 Bingo board.
- `src/utils/grailBracketEngine.ts` — `TIER_ORDER`, `createTournamentBracket`, `pickBracketWinner`, `undoLastBracketPick`; single-elimination Grail tournament bracket and tier-list state engine.
- `src/utils/xpEngine.ts` — `MAX_VAULT_LEVEL`, `VAULT_COLLECTOR_RANKS`, `PRESTIGE_MIN_LEVEL`, `MAX_PRESTIGE_LEVEL`, `DAILY_QUEST_POOL_SIZE` (72), `WEEKLY_QUEST_POOL_SIZE` (51), unified XP calculation, non-repeating daily/weekly quests, prestige/perk multipliers, era/producer mastery, and personal records.
- `src/utils/achievements.ts` — `computeDailyGoalProgress`, `computeVaultAchievements`, `summarizeVaultAchievements`; 100+ collector achievements (including 40+ secret achievements) and daily listening goal tracker.
- `src/utils/historyAnalytics.ts` — `groupPlaysIntoSessions`, `computeRangeStats`, `computeActivityHeatmap`, `computeVaultDeepStats`; session grouping, date-range analytics, and activity heatmaps.
- `src/utils/statsHelpers.ts` — `getLocalDateKey`, `computeListeningStreaks`, `getStreakShieldStatus`, `computeActivitySummary`, `computeListeningClock`, `computeListenerPersona`, `computeSonicAndVaultAnalytics`; streaks, Streak Shield, listening clock, and listener persona engine.
- `src/utils/statsExport.ts` — `buildTracksStatsCsv`, `buildAchievementsCsv`, `buildVaultStatsJsonExport`, `triggerFileDownload`; CSV/JSON stats exporters.
- `src/utils/vaultExplorer.ts` — `findSameSessionSongs`, `computeVaultCompletion`, `computeCollectorBadges`; `juicewrld.io` catalog vs. local library completion metrics and same-night/studio explorer.
- `src/utils/vaultConstellation.ts` — `normalizeVaultEraCode`, `buildVaultConstellationGraph`; deterministic 12-Era star + orbiting Producer satellite SVG constellation graph builder with 4 status lenses (`all`, `owned`, `missing`, `unsurfaced`).

### External APIs (`juicewrld.io`, Genius), Discord RPC & MPRIS2
- `electron/apiProxy.ts` — `proxyApiRequest`, `downloadRemoteCover`; HTTPS allowlist (`juicewrld.io`, `api.genius.com`, `images.genius.com`, `images.rapgenius.com`), atomic slot-paced `juicewrld.io` rate limiter (~115 req/min), ETag disk cache, and cover art downloader.
- `src/api/juicewrldApi.ts` — `searchJuiceWrldSongs`, `getJuiceWrldSongDetail`, `buildCatalogMatchIndex`, `matchLocalTrackToJuiceWrld`, `fetchJuiceWrldLyrics`, `fetchJuiceWrldCovers`, `fetchJuiceWrldSnippets`, `fetchAllCatalogSongsCached`, `filterCatalogByDate`; full `juicewrld.io` REST client with catalog indexing and cover/lyrics/snippet fetchers.
- `src/api/autoTagger.ts` — `buildTrackPatchFromDetail`, `applyManualSongLink`, `autoTagSingleTrack`, `syncSingleTrackLrc`, `BatchJobController`, `runConcurrentBatch`, `buildAutoTagDryRun`; high-speed concurrent auto-tagger & `.LRC` batch syncer with dry-run diff preview.
- `src/api/geniusApi.ts` — `testGeniusToken`, `fetchGeniusSongData`; Genius API client using user-supplied Client Access Token.
- `electron/discordRpc.ts` — `DiscordRpcClient`, `validateDiscordClientId`, `findDiscordSocketPaths`, `normalizeDiscordImageUrl`, `buildDiscordActivity`; direct Linux Unix socket Discord RPC client supporting native, Flatpak, Snap, Vesktop, and Equibop.
- `electron/mpris.ts` — `MprisService`; Linux D-Bus `org.mpris.MediaPlayer2.vault999` media controller & metadata broadcaster.

### UI Views, Modals, Controls & Zustand Stores
- **Stores (`src/stores/`)**:
  - `src/stores/useLibraryStore.ts` — `useLibraryStore`, `CUE_SLOT_COLORS`; local tracks, folders, scan/watcher updates, metadata/ratings/tags/cue points, and multi-select state.
  - `src/stores/usePlayerStore.ts` — `usePlayerStore`, `RepeatMode`; active track, authoritative Up Next queue, Spotify-style history, shuffle/repeat, Slowed + Reverb, Studio FX, Auto-Mix, sleep timer, A–B loop, and session resume.
  - `src/stores/usePlaylistStore.ts` — `usePlaylistStore`; manual & Smart Playlists, `.M3U8` import/export, and per-playlist sort preferences.
  - `src/stores/useStatsStore.ts` — `useStatsStore`; verified play history, per-track play counts, total listening seconds, and full stats reset coordination.
  - `src/stores/useXpStore.ts` — `useXpStore`; XP claims (daily/weekly quests, bingo lines, weekly boss weeks, achievements), Prestige, collector perks, unlockables, custom mixtapes, Grail brackets/tier lists, and saved lyric quotes.
  - `src/stores/useGamesStore.ts` — `useGamesStore`; Vaultle & Vault Arena streaks, round logs, and personal bests.
  - `src/stores/useKaraokeStore.ts` — `useKaraokeStore`; active karaoke preset, typography, per-song sync offsets, and fullscreen karaoke preferences.
  - `src/stores/useEqStore.ts` — `DEFAULT_EQ_CONFIG`, `useEqStore`; 10-band EQ bands, presets, and per-device EQ/volume profiles.
  - `src/stores/useThemeStore.ts` — `useThemeStore`; 16 UI theme presets, surface material, layout presets, adaptive cover palette, dock/scrubber styles, and custom token overrides.
  - `src/stores/useSettingsStore.ts` — `useSettingsStore`; Genius token, MPRIS2/Discord config, output device, sidecar `.LRC`, notifications, silence trimmer, folder watcher, backup reminders, RAM sweep, and batch job state.
  - `src/stores/useUIStore.ts` — `useUIStore`, `ContextMenuState`; active navigation view, right-dock tab, modal visibility, context menu, command palette, toasts, and tracker filter handoff.
  - `src/stores/useShortcutsStore.ts` — `SHORTCUT_META`, `DEFAULT_SHORTCUT_BINDINGS`, `useShortcutsStore`; remappable keyboard shortcuts and conflict detection.
  - `src/stores/useAnalyzerStore.ts` — `useAnalyzerStore`; background batch BPM & musical key analysis queue.
  - `src/stores/usePinsStore.ts` — `usePinsStore`; sidebar pinned tracks/playlists/eras.
  - `src/stores/useUndoStore.ts` — `useUndoStore`; undo stack for reversible library/playlist edits.
- **Primary Views (`src/components/`)**:
  - `src/components/HomeHub.tsx`, `src/components/HomeCollectorStrip.tsx`, `src/components/HomeDailyAndAmbientBento.tsx` — Editorial Bento Home Hub with collector XP/quests strip, Ready-on-Deck hero + Up Next preview, Daily Grail Roll / Song of the Day / On This Day bento, and quick Ambient Lab switcher.
  - `src/components/LibraryView.tsx`, `src/components/TrackRow.tsx`, `src/components/TrackCover.tsx`, `src/components/MiniRowWaveform.tsx` — Virtualized List/Compact/Grid library browser, smart filter bar, multi-select bulk actions, and `.M3U8` import/export.
  - `src/components/VaultMapView.tsx` — Interactive pan/zoom SVG Era & Producer Constellation (`Constellation | Grid` toggle, 4 status lenses, node search, direct Play Era/Producer & Play Unheard).
  - `src/components/TrackerView.tsx` — Chronological `juicewrld.io` catalog & timeline matched against local tracks with credit/date filters.
  - `src/components/SnippetsVault.tsx`, `src/components/SnippetPlayer.tsx` — Unsurfaced & custom audio snippets vault with inline preview player.
  - `src/components/GamesView.tsx`, `src/components/VaultBingoPanel.tsx`, `src/components/games/VaultArenaPanel.tsx`, `src/components/games/AudioClipDeck.tsx`, `src/components/games/GameRevealCard.tsx`, `src/components/games/GameStatsPanel.tsx`, `src/components/games/SongAutocomplete.tsx` — 999 Vaultle (4 modes), Vault Arena (3 modes), and 5×5 Weekly Vault Bingo (hover tooltips, Boss Milestone, PNG export).
  - `src/components/GrailArenaView.tsx` — Interactive Grail Brackets tournaments & drag-and-drop Tier Lists.
  - `src/components/StatsView.tsx`, `src/components/StatsXpHubSections.tsx`, `src/components/StatsMasteryAndPrestigeSections.tsx`, `src/components/CollectorPassportModal.tsx`, `src/components/WrappedCardModal.tsx` — Listening analytics, XP/Quests hub, Era/Producer mastery, Prestige/Perks, Collector Passport PNG, and Wrapped cards.
  - `src/components/PlaylistView.tsx`, `src/components/PlaylistCollageCover.tsx`, `src/components/HistoryView.tsx`, `src/components/SongInfoView.tsx`, `src/components/SettingsView.tsx`, `src/components/VaultHealthPanel.tsx` — Playlist workspace, listening session history, deep Song Info / same-night studio inspector, full Settings, and Vault Health diagnostics.
- **Navigation, Player Chrome & Modals (`src/components/`)**:
  - `src/components/TopBar.tsx`, `src/components/Sidebar.tsx`, `src/components/SidebarStudioDock.tsx`, `src/components/PlayerBar.tsx`, `src/components/WaveformSeekbar.tsx`, `src/components/QueueDrawer.tsx`, `src/components/MiniPlayer.tsx`, `src/components/FloatingMiniPlayerOverlay.tsx`, `src/components/ProgressionHudOverlay.tsx`, `src/components/SplashScreen.tsx` — App shell chrome, collapsible Studio Tools dock, waveform scrubber with 8 cue points & A–B loop, drag-and-drop Queue Drawer, and always-on-top mini-player.
  - `src/components/CommandSearchModal.tsx`, `src/components/ContextMenu.tsx`, `src/components/VaultTooltip.tsx`, `src/components/ShortcutsModal.tsx`, `src/components/EqualizerModal.tsx`, `src/components/SlowedReverbControl.tsx`, `src/components/SleepTimerControl.tsx`, `src/components/AbComparatorModal.tsx`, `src/components/VersionSwitcher.tsx`, `src/components/BatchTagEditorModal.tsx`, `src/components/BatchRenameModal.tsx`, `src/components/QuickMetadataModal.tsx`, `src/components/ManualMatchModal.tsx`, `src/components/CoverPickerModal.tsx`, `src/components/CoverDropZone.tsx`, `src/components/SmartPlaylistModal.tsx`, `src/components/StarRating.tsx` — Command palette (`Ctrl+K`), contextual menus, DSP controls, version comparator, and metadata/cover/playlist editors.

### Types, Constants, Hooks, Scripts & Installers
- `src/types/index.ts` — Canonical renderer types (`AudioTrack`, `CreditPerson`, `XpProfileData`, `SmartPlaylist`, `KaraokePreset`, `ThemeTokens`, etc.).
- `src/constants/eras.ts` — `ERA_STATIONS`, `MOOD_STATIONS`, `ALL_PREDEFINED_STATIONS`, `matchTracksForStation`, `getEraAccent`; 12 Juice WRLD eras & mood station rules.
- `src/constants/karaokePresets.ts` — `KARAOKE_PRESETS`; 16 curated fullscreen karaoke visual presets.
- `src/constants/themes.ts` — `THEME_PRESETS`, `FONT_OPTIONS`, `KARAOKE_FONT_OPTIONS`, `LAYOUT_PRESETS`; 16 curated UI themes and layout presets.
- `src/hooks/useAdaptiveTheme.ts` — `useAdaptiveTheme`; syncs theme tokens, adaptive cover palette, scrollbar colors, and CSS custom properties to `document.documentElement`.
- `src/hooks/useKeyboardShortcuts.ts` — `useKeyboardShortcuts`; binds global & remappable keyboard shortcuts.
- `src/hooks/useMprisSync.ts` — `useMprisSync`; synchronizes active playback state to Electron MPRIS2, Discord RPC, and mini-player window.
- `src/hooks/useTrackEnrichment.ts` — `useTrackEnrichment`; on-demand track enrichment (loudness, metadata, lyrics, waveforms).
- `src/utils/format.ts` — `formatDuration`, `formatBytes`, `formatSampleRate`, `buildArtUrl`, `getTrackCoverCandidates`, `getEffectiveCoverUrl`, `classifyTrackQuality`, `clamp`, `makeId`.
- `src/utils/lruCache.ts` — `LRUCache`; bounded in-memory LRU cache utility.
- `src/utils/memoryManager.ts` — `objectUrlRegistry`, `registerCache`, `runRendererMemorySweep`, `configurePeriodicGc`; renderer heap/objectURL cleanup registry.
- `scripts/build-electron.mjs` — esbuild build script compiling `electron/main.ts` → `dist-electron/main.mjs` (ESM) and `electron/preload.ts` → `dist-electron/preload.cjs` (CJS).
- `scripts/generate-icon.mjs` — Generates `assets/icon.png` and `assets/icon.svg`.
- `install.sh` — Automated Linux production builder & installer (`--uninstall` supported), preserving `~/.config/999-vault-linux/`.

### Test Suite
- `src/__tests__/core.test.ts` — Vitest unit & integration test suite (49 `describe` blocks, 127 tests).

---

## 3. Entry Points & Runtime Contracts

### Startup Entry Points
| Surface | Entry Point | Build Output / Command |
| --- | --- | --- |
| Electron Main Process | `electron/main.ts` | `dist-electron/main.mjs` via `npm run build:electron` |
| Electron Preload Bridge | `electron/preload.ts` | `dist-electron/preload.cjs` via `npm run build:electron` |
| React Renderer SPA | `index.html` → `src/main.tsx` → `src/App.tsx` | `dist/` via `npm run build:renderer` (`vite build`) |
| Floating Mini-Player | Same renderer loaded with `?mini=1` | Spawned by `mini:open` / `mini:toggle` in `electron/main.ts` |
| Waveform Worker | `src/workers/waveformWorker.ts` | Bundled ES Web Worker by Vite |
| Linux Installer CLI | `install.sh` | Builds Linux unpacked app & installs `~/.local/bin/999-vault` |

### IPC, Custom Protocols & External API Contracts
- **Custom Electron Protocols** (`electron/protocol.ts`, registered privileged before `app.whenReady()`):
  - `vault-audio://stream?path=<encoded>` (plus legacy path forms) — Zero-copy HTTP Range streaming restricted to `allowedRoots`, `allowedExtraFiles`, and `~/.cache/999-vault/stems`.
  - `vault-media://art/<cacheKey>` — Serves cached cover artwork from `cache/covers/` with magic-byte MIME detection and path-traversal protection.
  - `vault-media://proxy?url=<httpsUrl>` — Proxies remote audio/media strictly from allowlisted hosts.
- **Renderer Bridge (`window.vaultApi` via `electron/preload.ts` & `src/utils/vaultBridge.ts`)**:
  - `dialogs:*` (folder/image/audio/LRC/WAV/FLAC/MP3/M3U8 pickers & exporters), `audio:measureLoudness`, `storage:{read,write,getDbPath}`, `backup:{export,restore,pickFile,applyBundle}`, `notifications:trackChange`, `library:{setFolders,allowExtraAudio,setWatcherEnabled,watcherStatus}` + `scanner:{scan,cancel,progress}` + `library:watcherDelta`, `lyrics:{read,write,delete,list,searchLocal}`, `shell:{showInFolder,trashItem,openExternal}` + `files:batchRename`, `api:proxy`, `cover:download`, `waveform:{sample,savePeaks}`, `mpris:{update,setEnabled,status,command}`, `discord:{update,reconnect,status}`, `memory:{stats,sweep}`, `mini:{open,close,toggle,restoreMain,syncState,state,command,closed}`, `stems:{getStatus,installEngine,downloadModel,setConfig,clearCache,checkCached,separate,dereverb,listCacheEntries,deleteCacheEntry,cancel,exportStem,setupProgress,jobProgress}`.
- **External APIs & Dev Proxy**:
  - `electron/apiProxy.ts` allowlists only `https://` requests to `juicewrld.io`, `api.genius.com`, `images.genius.com`, and `images.rapgenius.com`, with an atomic ~115 req/min slot pacer for `juicewrld.io` and ETag-backed disk caching.
  - `vite.config.ts` mounts `/jw-proxy` → `https://juicewrld.io` in web dev mode.

### Runtime Directories & Persistent Caches
| Path | Managed By | Contents & Limits |
| --- | --- | --- |
| `$XDG_CONFIG_HOME/999-vault-linux/` (or `~/.config/999-vault-linux/`, overridden by Electron `app.getPath('userData')`) | `electron/storage.ts` | Persistent root directory |
| `<config>/vault-db.json` | `electron/storage.ts` | Atomic JSON store (`library`, `playlists`, `radios`, `settings`, `stats`, `games`, `session`, `pins`) |
| `<config>/lyrics/*.lrc` | `electron/storage.ts` | Cached synced `.LRC` files (sidecar `.lrc` next to audio takes read priority) |
| `<config>/cache/covers/` | `electron/diskCache.ts` | Cover art cache (200 MB cap, oldest-atime pruned) |
| `<config>/cache/api/` | `electron/diskCache.ts` | ETag API response cache (50 MB cap) |
| `<config>/cache/waveforms/` | `electron/diskCache.ts` | Quantized `.wf` peak caches (20 MB cap) |
| `~/.config/999-vault-linux/{venv,tools-venv,models,ai-stems-config.json}` | `electron/aiStems.ts` | Isolated Python AI stems environment, RoFormer weights & engine config |
| `~/.cache/999-vault/stems/` | `electron/aiStems.ts` | Cached lossless FLAC vocals, instrumentals & `vocals_dry.flac` stems (user-configurable GB cap) |
| `~/.local/share/999-vault-linux/` & `~/.local/bin/999-vault` | `install.sh` | Installed Linux Electron bundle & CLI launcher |

### Test Mapping
- `src/__tests__/core.test.ts` (49 `describe` suites, 127 tests):
  - **Core Utilities & Storage**: `LRUCache`, `fuzzyMatch`, `vault-audio://` URL codec (`electron/protocol.ts`), `classifyTrackQuality` & `getTrackCoverCandidates` (`src/utils/format.ts`), `scanVaultHealth`, `filenameFormatter`, `vaultBackup`, `versionGrouping`, `useUndoStore`, `usePinsStore`, `useShortcutsStore`.
  - **Audio, DSP & Queue**: `PlaySessionTracker`, `KaraokeClock`, `SilenceTrimStateMachine`, `vocalCleanerDsp`, `mashupMath`, `clipRenderer`, `bpmKeyAnalyzer`, `deviceProfiles`, `harmonicMix` (Camelot & Auto-Mix), `smartShuffle`, `queueHelpers`, `playlistSort`, `sessionResume`, `usePlayerStore` (`playOrToggleTrack`).
  - **Lyrics & Karaoke**: `lrcParser` (verbatim preservation, word timing synthesis, `isCorruptedJuiceWrldCachedLrc`), `karaokeTiming` (`CriticallyDampedSpring`, frame evaluation), `sessionEdits`, `lyricSearch`, `KARAOKE_PRESETS` (16).
  - **UI Themes & Layout**: `THEME_PRESETS` (16), `LAYOUT_PRESETS`, `gridLayout`, `libraryFilters`.
  - **Archive, Games, XP & Integrations**: `ERA_STATIONS`/`MOOD_STATIONS`, `juicewrldApi` date filters & alternate-title matching, `discordRpc` validation & activity builder, `vaultleEngine`, `vaultArenaEngine`, `grailBracketEngine`, `vaultBingoEngine` (54 tiles + 16 Weekly Bosses), `xpEngine` (Levels 2500, Prestige XX, 72 Daily / 51 Weekly quests) & `useXpStore` reset, `achievements`, `statsHelpers`, `historyAnalytics`, `statsExport`, `mixtapeCanvas` (`reorderMixtapeTracks`), `vaultConstellation` (`buildVaultConstellationGraph`).

---

## 4. Quick-Lookup Routing ("Where to Edit")

| Task | Primary Files |
| --- | --- |
| Playback, queue, shuffle, Auto-Mix, or transitions | `src/stores/usePlayerStore.ts`, `src/audio/AudioEngine.ts`, `src/utils/queueHelpers.ts`, `src/utils/smartShuffle.ts` |
| Equalizer, Slowed+Reverb, Studio FX, or per-device profiles | `src/audio/AudioEngine.ts`, `src/stores/useEqStore.ts`, `src/utils/deviceProfiles.ts`, `src/components/EqualizerModal.tsx`, `src/components/StudioFxModal.tsx` |
| AI Vocal Isolator, ROCm/CUDA setup, or AI De-Reverb | `electron/aiStems.ts`, `src/stores/useStemsStore.ts`, `src/components/AiStemsSettingsPanel.tsx`, `src/components/StemsVaultView.tsx`, `src/components/VocalIsolatorControl.tsx` |
| Mashup Studio or Clip Maker offline audio export | `src/audio/MashupEngine.ts`, `src/audio/mashupMath.ts`, `src/audio/clipRenderer.ts`, `src/audio/wavExporter.ts`, `src/components/MashupStudioView.tsx`, `src/components/ClipMakerModal.tsx` |
| 999 Tape Deck sequencer, Side A/B, or PNG cover/poster | `src/components/MixtapeBuilderView.tsx`, `src/utils/mixtapeCanvas.ts`, `src/stores/useXpStore.ts` |
| Fullscreen Karaoke, `.LRC` parsing, sync offset, or LRC Creator | `src/components/KaraokeViewer.tsx`, `src/components/KaraokeLineRenderer.tsx`, `src/audio/KaraokeClock.ts`, `src/utils/lrcParser.ts`, `src/utils/karaokeTiming.ts`, `src/components/LrcCreatorModal.tsx` |
| Bar Finder lyric search or Lyric Quote Cards | `src/components/BarFinderView.tsx`, `src/utils/lyricSearch.ts`, `electron/storage.ts`, `src/components/LyricCardModal.tsx` |
| Ambient Soundscape Lab | `src/audio/AmbientSoundscapeEngine.ts`, `src/stores/useAmbientStore.ts`, `src/components/AmbientLabModal.tsx`, `src/components/HomeDailyAndAmbientBento.tsx` |
| Local library scanning, folder watching, or smart filters | `electron/scanner.ts`, `electron/folderWatcher.ts`, `src/stores/useLibraryStore.ts`, `src/utils/libraryFilters.ts`, `src/components/LibraryView.tsx` |
| Batch tag editor, batch file renamer, or Vault Health | `src/components/BatchTagEditorModal.tsx`, `src/components/BatchRenameModal.tsx`, `src/utils/filenameFormatter.ts`, `src/components/VaultHealthPanel.tsx`, `src/utils/vaultHealth.ts` |
| Interactive Vault Map constellation or Era/Producer explorer | `src/components/VaultMapView.tsx`, `src/utils/vaultConstellation.ts`, `src/utils/vaultExplorer.ts` |
| `juicewrld.io` catalog, Auto-Tagger, or Genius integration | `electron/apiProxy.ts`, `src/api/juicewrldApi.ts`, `src/api/autoTagger.ts`, `src/api/geniusApi.ts`, `src/components/TrackerView.tsx` |
| Weekly 5×5 Bingo, Weekly Boss Milestone, or Bingo PNG export | `src/utils/vaultBingoEngine.ts`, `src/utils/bingoCanvas.ts`, `src/components/VaultBingoPanel.tsx`, `src/components/GamesView.tsx` |
| 999 Vaultle, Vault Arena, or Grail Brackets / Tier Lists | `src/utils/vaultleEngine.ts`, `src/utils/vaultArenaEngine.ts`, `src/utils/grailBracketEngine.ts`, `src/components/GamesView.tsx`, `src/components/GrailArenaView.tsx` |
| XP levels, Prestige, Daily/Weekly Quests, Achievements, or Stats reset | `src/utils/xpEngine.ts`, `src/utils/achievements.ts`, `src/stores/useXpStore.ts`, `src/stores/useStatsStore.ts`, `src/components/StatsView.tsx` |
| Home Hub layout, Sidebar Studio Dock, or Top Bar navigation | `src/components/HomeHub.tsx`, `src/components/HomeCollectorStrip.tsx`, `src/components/TopBar.tsx`, `src/components/Sidebar.tsx`, `src/components/SidebarStudioDock.tsx`, `src/App.tsx` |
| Themes, adaptive cover colors, or Player Dock styles | `src/constants/themes.ts`, `src/stores/useThemeStore.ts`, `src/hooks/useAdaptiveTheme.ts`, `src/utils/colorExtractor.ts`, `src/utils/dockStyles.ts` |
| Electron IPC channels, custom protocols, MPRIS2, or Discord RPC | `electron/main.ts`, `electron/preload.ts`, `electron/protocol.ts`, `electron/mpris.ts`, `electron/discordRpc.ts`, `src/utils/vaultBridge.ts` |
