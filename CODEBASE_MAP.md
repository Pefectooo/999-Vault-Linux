# 999 Vault — Codebase Map

> **Maintenance Rule:** Read `AGENTS.md` and `CODEBASE_MAP.md` first before running broad repository scans. Whenever files are added, renamed, deleted, or materially repurposed, update the corresponding entry in this file.

## 1. Tracked Directory Tree

```text
.
├── .gitignore                        # Ignores build outputs, .aistudio/, public/assets/aistudio/, .env*
├── AGENTS.md                         # Concise working rules, invariants & verified commands for agents
├── CHANGELOG.md                      # Keep a Changelog history & [Unreleased] tracker
├── CODEBASE_MAP.md                   # This architectural map & quick-lookup routing table
├── LICENSE                           # Root MIT license file (matches package.json license & author)
├── README.md                         # Project documentation, feature overview & Linux install guide
├── WAVE_STATUS.md                    # Multi-wave roadmap & Wave 1/2/3 completion status
├── bun.lock                          # Bun lockfile snapshot (canonical CLI scripts use npm; no package-lock.json)
├── index.html                        # Vite SPA HTML entry point, ./icon.svg favicon & Google Fonts stylesheet
├── install.sh                        # Linux desktop installer/uninstaller (~/.local/share, ~/.local/bin, .desktop)
├── package.json                      # Scripts, Electron/React dependencies, MIT license field & electron-builder config
├── tsconfig.json                     # Renderer TypeScript strict config (src/)
├── tsconfig.electron.json            # Main/preload TypeScript strict config (electron/)
├── vite.config.ts                    # Vite 8 + React + Tailwind v4 config (port 3000) & /jw-proxy dev proxy
├── assets/
│   ├── icon.png                      # Packaged 512px Electron/Linux app icon
│   └── icon.svg                      # Vector source icon
├── docs/
│   └── screenshots/                  # 12 showcase PNGs (all 12 embedded in README.md): bar-finder, fullscreen-karaoke,
│                                     # grail-arena, home-hub, library, mashup-studio, stats-xp, tape-deck,
│                                     # tape-deck-studio, tracker-timeline, vault-map, vaultle-games
├── public/
│   ├── icon.svg                      # Web favicon referenced by index.html (./icon.svg) and copied into dist/
│   └── worklets/
│       └── clean-vocals-processor.js # Allocation-free AudioWorkletProcessor (hysteretic expander + split-band de-esser)
├── python/                           # Optional offline AI Word-Sync worker (MMS-300M CTC + Whisper v3 Hybrid aligners)
│   ├── word_aligner.py               # Stdlib-safe CTC Viterbi aligner + --engine / --language / --check-engines / --serve JSONL loop
│   ├── hybrid_aligner.py             # Opt-in 2-stage Whisper large-v3 (stable-ts 2.19.1 align_whisper_chunk) + wav2vec2-large CTC refinement, Wave 9 normalizer/DSP/Pass 2 rescue, FP16→FP32 fallback, traceback/VRAM cleanup & online-env PyTorch-only download
│   ├── word_normalizer.py            # Pure-stdlib Wave 9 1:1 display-preserving spoken-text normalizer (slang, digits, stutters, ad-libs, dynamic vocab filter)
│   ├── acoustic_dsp.py               # Wave 9 physical sanity gates, energy/syllable fallback, two-pass drift/outlier detection & vectorized NumPy DSP (raw_vocals/full_mix)
│   ├── audit_word_sync.py            # Read-only pure-stdlib CLI auditor ranking collapsed/crushed/fallback/leaked caches & Wave 9 coverage
│   ├── test_word_aligner.py          # Python unit tests for normalizer, windows, Viterbi, EOF watchdog
│   ├── test_hybrid_aligner.py        # Pure-Python unit tests for hybrid chunking, align_whisper_chunk, FP16 fallback, cleanup order, download env/ignore_patterns & offline-env argv rule
│   └── test_wave9.py                 # Wave 9 unittest suite (normalizer, sanity gates, confidence-leak fix, drift rescue, audit CLI, Wave 8.1 invariants, guarded NumPy DSP)
├── scripts/
│   ├── build-electron.mjs            # esbuild bundler for dist-electron/main.mjs & preload.cjs
│   ├── generate-icon.mjs             # Procedural PNG/SVG app icon generator
│   └── setup-word-sync.sh            # CLI parity setup/check/dry-run/uninstall for sibling word-sync-venv
├── electron/                         # Electron main process, preload bridge & native Linux services
│   ├── aiStems.ts                    # Local Python BS-RoFormer/Mel-Band RoFormer, CUDA/ROCm 7.2, De-Reverb & LUFS (shares gpuLock)
│   ├── apiProxy.ts                   # Rate-limited HTTPS proxy (juicewrld.io, Genius) + disk API/cover cache
│   ├── clipVideoExporter.ts          # FFmpeg/ffprobe 60fps MP4 exporter (animated backdrop, music-metadata cover, gpuLock, VAAPI/libx264)
│   ├── discordRpc.ts                 # Direct Linux Unix IPC Discord Rich Presence client
│   ├── diskCache.ts                  # Bounded disk caches (covers 200MB, api 50MB, waveforms 20MB)
│   ├── folderWatcher.ts              # Incremental fs.watch library directory monitor
│   ├── gpuLock.ts                    # Neutral GPU mutex + change-subscription pubsub shared by ai-stems, word-sync, and video-export
│   ├── lyricSyncInstaller.ts         # Hardened resumable HuggingFace downloader, sibling venv installer & manifest verifier
│   ├── lyricSyncService.ts           # Warm JSONL word_aligner.py orchestrator, in-flight dedup, gpuLock auto-resume, sequential batch queue & idle VRAM unload
│   ├── main.ts                       # Electron entry point, BrowserWindow/MiniWindow, IPC handlers (incl. lyricsSync & clip:resolveCover) & teardown
│   ├── memorySweeper.ts              # Main-process memory stats & cache/GC sweeper
│   ├── mpris.ts                      # D-Bus MPRIS2 service (org.mpris.MediaPlayer2.vault999)
│   ├── preload.ts                    # Sandboxed contextBridge exposing window.vaultApi
│   ├── protocol.ts                   # vault-audio:// & vault-media:// custom protocols + path allowlist
│   ├── radioMoodScanner.ts           # Non-blocking read-only .lrc mood feature scanner & disk cache (~/.cache/999-vault/radio-mood-index.json)
│   ├── scanner.ts                    # Recursive audio metadata scanner (music-metadata) + sidecar .lrc
│   ├── stemZipExporter.ts            # Pure-Node streaming STORE+CRC32 atomic .zip pack exporter (read-only cache)
│   ├── storage.ts                    # Atomic vault-db.json persistence, backup/restore & local .lrc search
│   ├── types.ts                      # Shared Electron main/preload IPC types
│   └── waveformHelper.ts             # Fast file-byte waveform sampler & disk peak cache helper
└── src/                              # React 19 + TypeScript + Tailwind v4 renderer
    ├── main.tsx                      # React root mount
    ├── App.tsx                       # App shell, hydration, 18-view router, modals & ?mode=mini overlay
    ├── index.css                     # Tailwind v4 import, theme CSS variables & glass surface utilities
    ├── __tests__/
    │   ├── core.test.ts              # Vitest unit & integration suite covering Waves 1–3.2 core engines/utils/stores
    │   ├── lyricSync.test.ts         # Wave 4–6 AI Word-Sync installer/HTTP/normalizer/postprocess/pacer/culling/frame-eval/store/hooks suite
    │   ├── wave9.test.ts             # Wave 9 confidence-leak fix, DSP span preservation, compare summary, wordLeadMs clamp, rest hold, atomic write & deleteWordSyncCache suite
    │   └── clipVideoWave4.test.ts    # Wave 4 wrapBalanced, \q2, AI Word-Sync ASS & animated 60fps MP4 render suite
    ├── api/                          # juicewrld.io catalog/lyrics/covers, auto-tagger & Genius API
    ├── audio/                        # Web Audio engine, DSP, KaraokeClock, wordTimingPacer, Mashup, Clip/WAV export, BPM/Key
    ├── components/                   # All UI views, 20 modals (incl. GameStatsModal), 3 drawers, controls & components/games/*
    ├── constants/                    # 12 Era & 8 Mood radio stations, 16 Karaoke presets & 16 UI themes
    ├── hooks/                        # Adaptive theme CSS sync, global shortcuts, MPRIS/Discord, enrichment
    ├── stores/                       # 18 Zustand state stores (library, player, stems, xp, stats, etc.)
    ├── types/
    │   └── index.ts                  # Canonical renderer TypeScript domain models
    ├── utils/                        # Pure engines (XP, Bingo, Vaultle, Arena, Constellation, LRC, Queue, etc.)
    └── workers/
        └── waveformWorker.ts         # Web Worker computing normalized waveform peaks off-main-thread
```

*(Repo note: no `.github/workflows/` directory currently exists in the workspace.)*

## 2. File-by-File Module Index

### Core Shell, Electron Main & IPC
- `electron/main.ts` — Electron entry point; creates sandboxed `BrowserWindow` (`webviewTag: true` retained for `SnippetsVault` / `SnippetPlayer` embeds, guarded by `will-attach-webview`) + floating mini-player (`?mode=mini`), registers protocols & all `ipcMain` handlers (including `stems:exportZip`, `radio:scanMoodIndex`, `clip:getVideoCapabilities`, `clip:exportVideo`, `clip:cancelVideo`, and tracked transient `ffmpeg` export processes), hydrates allowed roots/watcher, and runs `before-quit` teardown (`stopActiveExportProcesses`, `stopAllClipVideoExports`, `aiStemsManager.stopAllWorkers`, `folderWatcher`, MPRIS2, Discord RPC).
- `electron/preload.ts` — Sandboxed `contextBridge.exposeInMainWorld('vaultApi', ...)` exposing typed renderer API namespaces (`dialogs`, `audio`, `storage`, `backup`, `notifications`, `library`, `lyrics`, `shell`, `api`, `waveform`, `mpris`, `discord`, `memory`, `mini`, `stems` incl. `exportZip`, `radio`, `clip`).
- `electron/clipVideoExporter.ts` — `encodeRgbaPng`, `createRoundedRectMaskPng`, `createCoverRimPng`, `createCoverShadowPng`, `createRadialAuraPng`, `createSpectrumCardPng`, `resolveAndMaterializeCoverPng`, `probeInstalledFontMap`, `probeInstalledFonts`, `resolveAvailableFont`, `probeFfmpegCapabilities`, `buildClipFiltergraphSpec`, `buildClipFiltergraph`, `exportClipKaraokeVideo`, `cancelClipVideoExport`, `stopAllClipVideoExports`; pure-Node `ffmpeg`/`ffprobe` true-CFR 30/60fps MP4 karaoke exporter materializing covers (path/`file://`/`data:`/embedded picture) into opaque RGB24 `cover.png`, blurred cover backdrop + radial aura, `setsar=1` `alphamerge` rounded cover + accent rim, `93.75 Hz` hop `showfreqs` `LIVE SPECTRUM` strictly inside `spectrumBarsBox`, `eval=frame` accent progress bar, `libass` (`fontsdir`), `h264_vaapi` → `libx264` fallback, `coverLoaded`/`warnings`, atomic `.part.mp4` verification, and process cancellation.
- `electron/radioMoodScanner.ts` — `getRadioMoodIndexCachePath`, `scanRadioMoodLyricIndex`; non-blocking batched read-only `.lrc` scanner persisting compact derived mood feature vectors to `~/.cache/999-vault/radio-mood-index.json`.
- `electron/stemZipExporter.ts` — `crc32Buffer`, `computeFileCrc32AndSize`, `sanitizeZipSegment`, `sanitizeZipEntryPath`, `writeStoreZipAtomic`, `validateStemFileInRoot`, `resolveValidatedLrcPath`, `exportStemZipPack`; zero-dependency pure-Node streaming STORE-mode (`method 0`) + IEEE CRC-32 + UTF-8 (`0x0800`) atomic `.zip` pack writer with canonical `realpath` validation and Zip-Slip protection (read-only against stems & lyrics caches).
- `electron/protocol.ts` — `registerVaultScheme`, `registerVaultProtocolHandlers`, `setAllowedLibraryRoots`, `allowExtraAudioFile`, `isPathAllowed`, `encodeVaultAudioUrl`, `extractVaultAudioPath`, `getAudioMimeType`; streams local audio via `fs.createReadStream` with HTTP Range (`206`) support (`vault-audio://`), serves cached cover art & allowlisted remote media (`vault-media://`).
- `electron/storage.ts` — `setStorageRootDir`, `getAppConfigDir`, `getVaultDbPath`, `getLyricsDir`, `getCacheDir`, `ensureAppDirs`, `readJsonStore`, `writeJsonStore`, `exportFullBackup`, `restoreFullBackup`, `readLyricsFile`, `writeLyricsFile`, `deleteLyricsFile`, `listLyricsEntries`, `searchLocalLyricsFiles`; atomic lock-serialized `vault-db.json` persistence and sidecar/vault `.lrc` storage.
- `electron/diskCache.ts` — `saveCoverBuffer`, `resolveCoverFilePath`, `readApiCache`, `writeApiCache`, `readWaveformCache`, `writeWaveformCache`, `pruneNamespace`, `pruneAllCaches`, `getCacheStats`; LRU-by-atime disk caches (`covers` 200 MB, `api` 50 MB, `waveforms` 20 MB).
- `electron/memorySweeper.ts` — `collectMemoryStats`, `performMemorySweep`; reports RSS/heap/cache telemetry and triggers disk cache pruning + optional V8 GC.
- `electron/types.ts` — Shared IPC request/response contracts (`AudioTrack`, `ScanProgress`, `FolderWatcherDelta`, `MprisStatePayload`, `DiscordStatePayload`, `StemsEngineStatus`, `StemsJobProgress`, etc.).
- `src/utils/vaultBridge.ts` — `VaultBridgeApi`, `vaultApi`; isomorphic Electron IPC / browser `localStorage` fallback bridge used across renderer stores.
- `src/main.tsx` — Mounts `<App />` into `#root`.
- `src/App.tsx` — `App`; hydrates stores on startup, routes all 18 `ActiveView` destinations, mounts global modals/drawers, `ProgressionHudOverlay`, and `FloatingMiniPlayerOverlay` (`?mode=mini`).
- `src/index.css` — Tailwind CSS v4 entry (`@import "tailwindcss";`), base theme CSS custom properties, scrollbar styling, and Liquid Glass utility classes.

### Audio Engine, DSP, Loudness, Export & Vocal Cleaner
- `src/audio/AudioEngine.ts` — `audioEngine`, `EQ_FREQUENCIES`, `EQ_PRESETS` (6), `TRANSITION_STYLES` (6); dual-deck Web Audio playback graph (`latencyHint: 'playback'`) with dynamic true-bypass 10-band EQ/Lo-Fi/Reverb/8D LFO stages, studio-ordered Clean Vocals chain (AudioWorklet + Web Audio fallback, `Hold A/B` bypass, `vocals_dry` compensation), bypass-safe preamp/headroom, unity-gain soft-knee peak ceiling (`WaveShaperNode`), click-free transport envelopes, equal-power crossfades, phase-locked dual-stem playback, single-owner `AudioContext.setSinkId` routing, PipeWire `statechange` recovery, and `dispose()` teardown.
- `src/audio/audioPipelineUtils.ts` — `sanitizeLoudnessGainDb`, `computeLoudnessGainLinear`, `isEqFlatOrBypassed`, `computeEffectivePreampDb`, `computeEffectivePreampLinear`, `createSoftCeilingCurve`, `normalizeSinkId`, `resolveTargetSinkId`, `shouldApplySinkSwitch`, `createDeviceSignature`; pure, unit-tested DSP headroom, soft ceiling, ReplayGain safety, and PipeWire sink routing helpers.
- `src/audio/ReverbSynthesizer.ts` — `getSyntheticImpulseResponse`, `clearImpulseCache`; procedural stereo convolution reverb IR generator with cache.
- `src/audio/vocalCleanerDsp.ts` — `VocalCleanerDspParams`, `getVocalCleanerParams`, `sanitizeVocalCleanerFineTune`, `shouldEngageVocalCleaner`, `stepDownwardExpander`, `processDownwardExpanderBuffer`, `processSplitBandDeEsserBuffer`; pure studio DSP profiles (`light` / `studio` / `ultra`) with `vocals_dry` compensation, Fine-Tune offsets, hysteretic downward expander, split-band dynamic de-esser, opto leveler, and loudness-matched makeup gain.
- `src/audio/silenceTrimmer.ts` — `SILENCE_THRESHOLD_DB` (`-55`), `MIN_SILENCE_MS` (`1500`), `SilenceTrimStateMachine`; leading/trailing silence auto-skip state machine.
- `src/audio/bpmKeyAnalyzer.ts` — `downsampleMono`, `detectBpmFromPcm`, `detectKeyFromPcm`, `analyzeAudioTrackBpmAndKey`; offline PCM onset-autocorrelation BPM detector + Goertzel chromagram / Krumhansl-Schmuckler musical key detector.
- `src/audio/wavExporter.ts` — `encodePcmChannelsToWav`, `encodeAudioBufferToWav`, `renderTrackMixToWav`; offline `OfflineAudioContext` mix/stem renderer with active DSP chain to WAV bytes (transcoded by Electron `ffmpeg` to FLAC or 320 kbps MP3).
- `src/audio/PreviewAudioController.ts` — `previewAudioController`; standalone snippet/track preview audio controller isolated from main deck state.
- `src/audio/GameAudioController.ts` — `GameAudioController`, `gameAudioController`; dedicated short-clip audio engine (`latencyHint: 'playback'`, context suspend/close teardown) for 999 Vaultle and Vault Arena rounds.
- `src/utils/deviceProfiles.ts` — `normalizeDeviceLabel`, `findMatchingDeviceProfile`; matches PipeWire/PulseAudio output devices to saved per-device EQ/volume profiles.
- `src/utils/harmonicMix.ts` — `parseMusicalKeyToCamelot`, `computeCamelotDistance`, `computeEffectiveBpmDelta`, `sortTracksHarmonically`, `scoreAutoMixPair`, `pickBestAutoMixCandidate`, `evaluateSmartPlaylist`; Camelot Wheel harmonic sorting, Auto-Mix DJ scoring, and dynamic Smart Playlist rule evaluation.
- `electron/waveformHelper.ts` — `getWaveformSample`, `saveComputedWaveformPeaks`; byte-sampling waveform fallback and disk peak cache bridge.
- `src/utils/waveformPeaks.ts` — `loadWaveformPeaks`; resolves cached waveform peaks or dispatches decoding to `waveformWorker.ts`.
- `src/workers/waveformWorker.ts` — Web Worker computing normalized waveform peak arrays off the UI thread.

### AI Stems Engine, ROCm/CUDA Provisioning & Cache
- `electron/aiStems.ts` — `AVAILABLE_STEM_MODELS` (3 RoFormer models), `DEFAULT_STEM_MODEL`, `AI_DEREVERB_MODEL`, `getAiStemsPaths`, `computeStemTrackHash`, `buildRocmWheelChannels`, `resolveSeparatorInferenceConfig`, `buildSeparatorPerformanceArgs`, `buildWarmWorkerKey`, `shouldReuseWarmWorker`, `buildWarmWorkerScript`, `parseWarmWorkerJsonLine`, `buildExecutionDiagnostics`, `formatDiagnosticsLogLine`, `createJobProgressThrottler`, `parseWorkerProgressLine`, `normalizeAudioSeparatorVersion`, `computeLoudnessGainDb`, `measureTrackLoudness`, `stopAllTransientProcesses`, `aiStemsManager`; manages isolated Python `venv` + `tools-venv` (`uv`), persistent warm stdin-JSON `audio-separator` worker (120s idle VRAM release + CLI fallback), NVIDIA CUDA / AMD ROCm 7.2 (including RDNA 4 `gfx1200`/`gfx1201`), `HSA_OVERRIDE_GFX_VERSION`, Python 3.12 auto-provisioning + Python 3.14 `beartype` prelude, throttled IPC progress, explicit job timeouts, structured execution/CPU-fallback diagnostics, multi-mode stem caching (`fast`/`balanced`/`studio`), AI De-Reverb (`vocals_dry.flac`), tracked transient `ffmpeg` EBU R128 loudness / CLI spawns, and worker/transient process cancellation & teardown.
- `src/stores/useStemsStore.ts` — `useStemsStore`, `formatPerformanceModeLabel` (`studio` → `Studio Max`, `balanced` → `Balanced`, `fast` → `Fast`), `formatVocalCleanerLevelLabel`; renderer state for AI Stems setup, active separation/de-reverb jobs, sequential batch queue with execution diagnostics, cached stem versions, vocal volume, live Vocal Cleaner DSP toggles, and `.zip` stem pack export (`exportTrackStemZip`, `exportingZipTrackId`).
- `src/components/AiStemsSettingsPanel.tsx` — `AiStemsSettingsPanel`; one-click engine setup, model downloader, GPU/CPU status with explicit CPU fallback diagnostics & last-run metrics, performance mode, and stem cache size cap UI inside Settings.
- `src/components/StemsVaultView.tsx` — `StemsVaultView`; dedicated view listing disk-cached stems, cached modes, De-Reverb status, freed-space deletion, CPU fallback indicators, `ZIP Pack` export, and batch separation queue.
- `src/components/VocalIsolatorControl.tsx` — `VocalIsolatorControl`; Player Bar / Karaoke stem mode switcher (`Full Mix` / `Acapella` / `Instrumental`), 0–100% vocal fader, live progress with CPU fallback notices, Clean Vocals DSP controls (`Dry-tuned` badge, `Hold A/B` compare, collapsible `Fine Tune ▾`), and single-stem + `ZIP Pack` export buttons.

### Mashup Studio, Clip Maker & 999 Tape Deck
- `src/audio/MashupEngine.ts` — `MashupEngine`, `DEFAULT_MASHUP_PARAMS`; dual-deck real-time vocal + instrumental Web Audio mixer with pitch/BPM sync, offset alignment, crossfader, and offline rendering.
- `src/audio/mashupMath.ts` — `computeBpmMatchRate`, `semitonesToPlaybackRate`, `evaluateMashupKeyCompatibility`, `clampClipRange`, `formatPreciseTime`, `parsePreciseTime`; half-time/double-time BPM matching, Camelot key compatibility, and clip range math.
- `src/audio/clipRenderer.ts` — `getEffectiveClipPlaybackRate`, `computeClipOutputDurationSec`, `extractWaveformPeaksFromBuffer`, `renderClipToWav`; trims audio ranges with fade-in/fade-out, Wave 2 Clean Vocals Studio DSP, and optional Slowed + Reverb parity for Clip Maker audio/MP4 exports & Snippets Vault.
- `src/audio/karaokeVideoLayout.ts` — `ClipLayoutRect`, `ClipLayoutGeometry`, `getClipVideoDimensions`, `rectsOverlap`, `rectContains`, `computeClipLayoutGeometry`; single declarative non-overlapping `16:9` / `9:16` / `1:1` bounding-box layout engine with strict `spectrumLabelBox` + `spectrumBarsBox` containment inside `spectrumBox`, `>= 28px` cover→header and `>= 24px` header→spectrum clearances, two-column metadata table region, and isolated bottom progress bar.
- `src/audio/resolveKaraokeVideoStyle.ts` — `VALID_CLIP_ANIMATION_MODES`, `isValidClipAnimationMode`, `formatClipAnimationModeLabel`, `isDefaultFallbackAdaptivePalette`, `isValidHexColor`, `sanitizeHexColor`, `cssColorToAssColor`, `cssColorToAssBgrTag`, `blendHexColors`, `ensureReadableAccentHex`, `buildPendingColorHex`, `buildPendingAssColor`, `buildInactiveAssColor`, `buildGlowAssColor`, `resolveKaraokeVideoFont`, `resolveKaraokeVideoStyle` (plus layout re-exports from `karaokeVideoLayout.ts`); single source of truth for Clip Maker MP4 karaoke style & animation-mode inheritance, amber fallback guard, live CSS accent fallback, and condensed font resolution.
- `src/audio/clipAssCompiler.ts` — `getClipVideoDimensions`, `cssColorToAssColor`, `escapeAssText`, `formatAssTimestamp`, `wrapLyricLine`, `resolveClipKaraokeStyle`, `compileClipAssSubtitles`; pure TypeScript `.lrc` → UTF-8 `.ass` subtitle compiler for Clip Maker MP4 karaoke exports with zero-truncation 3/5-line stacks, smooth `\move` vertical slot gliding (adaptive `moveDurMs <= 35%` clamping), all 7 Fullscreen Karaoke animation modes (`verse`/`word`/`pop`/`letter`/`fill`/`spotlight`/`bounce`), soft `ActiveGlow` halo fade-out, Polish UTF-8, `16px`/`20px` two-column metadata table, and `LIVE SPECTRUM` / `ACTIVE` badges.
- `src/components/MashupStudioView.tsx` — `MashupStudioView`; dual-deck vocal + beat studio UI with auto-stem loading, harmonic compatibility indicators, live preview, and FLAC/MP3/WAV export.
- `src/components/ClipMakerModal.tsx` — `ClipMakerModal`; zoomed waveform trimmer, A–B loop import, `15s`/`30s`/`60s` presets, fade/DSP/S+R controls, FLAC/MP3/WAV & **MP4 Karaoke (1080p)** video export with same-origin cover data-URL materialization, amber fallback guard, live `--karaoke-accent` sync, default `3 Lines` (`3 | 5` toggle), `Transition / Mode` (`Match Fullscreen` + 7 modes), `Spectrum Visualizer`, live `Style Preview Swatch`, LRC cue detection, live progress/Cancel, and Save-as-Snippet flow.
- `src/components/StudioFxModal.tsx` — `StudioFxModal`; real-time Studio FX rack (8D Spatial Orbit, Nightcore, Vinyl/Cassette Lo-Fi) and offline active-mix/stem renderer.
- `src/utils/mixtapeCanvas.ts` — `MIXTAPE_TEMPLATES` (5: `Obsidian Vinyl`, `Editorial 999`, `Collage Grid`, `Gradient Grain`, `Cassette J-Card`), `MIXTAPE_ACCENT_PRESETS`, `renderMixtapeCoverDataUrl`, `renderMixtapeTracklistPosterDataUrl`, `downloadDataUrlPng`, `reorderMixtapeTracks`; 1200×1200 cover & tracklist poster PNG renderers and Side A/B-preserving reorder helper.
- `src/utils/trackVersions.ts` — `TrackVersionBadge`, `extractTrackVersionTags`; extracts exact version (`v1`, `v1.1`, `v1.2`, `v1.5`, `v2`, `v5`) and variant (`Session Edit`, `Stem`, `OG`, `Alt`, `Demo`, `Studio Session`) badges for Tape Deck sequencer & picker rows without altering `track.title`.
- `src/components/MixtapeBuilderView.tsx` — `MixtapeBuilderView`; dark 2-column **999 Tape Deck** studio with slide-out Saved Tapes drawer, visual Side A/B cassette deck, drag-and-drop sequencer, exact version/variant badges, live mini cover preview, and Cover & Poster Studio.

### Lyrics, LRC, Karaoke Engine, Bar Finder & Quote Cards
- `src/audio/KaraokeClock.ts` — `KaraokeClock`, `karaokeClock`; `requestAnimationFrame`-interpolated playback clock with synchronous `getSnapshotFrame()` pre-paint reads synced to `AudioEngine` events and per-track sync offsets.
- `src/audio/lyricSyncTypes.ts` — AI Word-Sync domain contracts (`AlignedWord`, `AlignedLine`, `AlignmentAudioSource`, `TimingPacingMode`, `TimingAnomalyFlag`, `AiWordSyncSettings`, `resolveAlignmentAudioSource`, `computeAlignmentDiagnostics`, `sanitizeAiWordSyncSettings`) incl. provenance (`raw_vocals`/`full_mix`/`unknown`), `preferRawVocals`, `timingPacingMode`, and honest diagnostics.
- `src/audio/lyricSyncPostprocess.ts` — `postprocessAlignedWindow`, `resolveActiveWordTiming`, `shiftAlignedLineRigid`; adaptive `p20` RMS onset guard, conservative raw-vocal pre-roll drift clamp, tail trimming (consuming 10ms `rmsDb` envelope + per-word CTC `confidence` already emitted by `python/word_aligner.py`), runaway cap, and timeline retime delta application.
- `src/audio/lyricSyncCompare.ts` — `computeLrcFingerprint`, `compareEngineAlignments`; pure dual-engine A/B comparison stats (median/P90 `|Δ start|`, `>250ms`/`>500ms` counts, stage/fallback breakdowns, apples-to-oranges audio-source & LRC-mismatch warnings).
- `src/audio/wordTimingPacer.ts` — `paceAlignedLyrics`, `estimateSyllables`, `formatPacingTooltip`, `computeKaraokeCullWindow`, `isKaraokeLineCulled`, `isKaraokeBreakCulled`, `buildKaraokeTrackIdentity`, `shouldResetKaraokeScrollTrack`; pure immutable display-time word & line timing pacer (`Balanced` vs `Raw Aligner`) repairing ultra-short rushes, dragged endings, swallowed pauses, and skewed/too-fast/too-slow lines without mutating disk caches, plus geometry-preserving offscreen culling and track-identity helpers.
- `src/utils/lrcParser.ts` — `isCorruptedJuiceWrldCachedLrc`, `parseLrc`, `parseJuiceWrldLyrics`, `serializeLrc`, `synthesizeWordTimings`, `findActiveLyricState`; strict verbatim `.lrc` parser/serializer preserving raw line timing and detecting corrupted cached payloads.
- `src/utils/karaokeTiming.ts` — `prepareKaraokeTimeline`, `evaluateKaraokeFrame`, `CriticallyDampedSpring`, `countSyllables`, `getWordTimingWeight`, `applyMusicalCurve`; word/syllable interpolation with clean `inInterWordGap` / `isRestingAfterSpeech` settling, instrumental break detection, and spring physics.
- `src/utils/sessionEdits.ts` — `isSessionEditTrack`, `shouldShowKaraokeLyrics`, `parseRawLyricsToDraftLines`, `formatLrcTimestamp`, `buildLrcFromTimedLines`; studio session edit karaoke opt-out and LRC Creator timestamp builder.
- `src/utils/lyricSearch.ts` — `searchLyricsContent`, `searchAllLyricsHits`, `computeLyricConcordance`, `highlightBarQuerySegments`; local + remote lyric search and Bar Finder concordance engine (`phrase`, `all-words`, `rhyme`).
- `src/components/KaraokeViewer.tsx` — `KaraokeViewer`; 144Hz–240Hz GPU-composited fullscreen karaoke stage (`translate3d` spring track with cached `ResizeObserver` offsets, geometry-preserving `visibility: hidden` offscreen line/break culling disabled on manual scroll, quantized `isNear`/`isBlurRange`/`isCulled` + custom `React.memo` row comparator, scoped `.lyric-line-gpu[data-active/near]` promotion, `heartbeat` opacity-only row & box-shadow artwork transitions, same-track scroll-Y preservation via `trackIdentityKey`, display-time `paceAlignedLyrics` + diagnostic tooltip, dynamic AI Word-Sync header badge + live `AI · RAW`/`Mix`/`?` status pill + `Upgrade to Raw Vocals`, `Up Next` batch alignment trigger, pre-paint `useLayoutEffect` priming, self-unmounting dual-layer `crossfadeCover`, right-edge docked `Style` drawer, offset retiming, and unified dock).
- `src/components/KaraokeLineRenderer.tsx` — `KaraokeLineContent`, `resolveKaraokePalette`, `applyKaraokeLineDomFrame`, `resetKaraokeLineDom`, `stripAdlibs`, `getActiveCardStyles`; zero-re-render flicker-free `WeakMap`-cached DOM-driven word/char/fill highlight renderer with `filter: 'none'` fill overlay, clean inter-word gap/rest settling, and dirty-checked DOM resets.
- `src/components/KaraokeCanvasBackground.tsx` — `KaraokeCanvasBackground`; animated ambient canvas backdrop for fullscreen karaoke.
- `src/components/KaraokeStudioControls.tsx` — `KaraokeStudioControls`; floating fullscreen studio controls (presets, typography, vocal isolator, FX).
- `src/components/AiWordSyncSettingsTab.tsx` — `AiWordSyncSettingsTab`; AI Word-Sync engine setup, model/device status, auto-align defaults, `Timing Pacing` (`Balanced` / `Raw Aligner`), `Prefer Raw Vocals` toggle, `Audio Source Provenance` upgrade card, and Wave 8 dual-engine `Alignment Engine` / `Whisper v3 Hybrid Status` / `Current Track Dual-Engine` controls.
- `src/components/AiWordSyncCompareModal.tsx` — `AiWordSyncCompareModal`; globally mounted side-by-side `MMS-300M` vs `Whisper v3 Hybrid` A/B comparison modal with filter tabs, seek-and-audition buttons, and non-destructive engine switching.
- `src/components/InstrumentalDots.tsx` — `InstrumentalDots`, `applyInstrumentalDotsFrame`; 3-dot instrumental interlude countdown indicator.
- `src/components/LyricsPanel.tsx` — `LyricsPanel`; right-dock live lyrics panel sharing the identical `paceAlignedLyrics` → `retimeDeltas` pipeline and tooltip diagnostics, with pre-paint priming, track-identity timeline guard, sync/retime triggers, quote bookmarking, and Genius drawer access.
- `src/components/LyricRetimeDrawer.tsx` — `LyricRetimeDrawer`; interactive per-song `.lrc` offset (`±60s`) and line timing adjustment drawer.
- `src/components/LyricsSyncModal.tsx` — `LyricsSyncModal`; fetch, score (title + aliases + duration guard), preview, and write synced `.lrc` from `juicewrld.io` or local file picker.
- `src/components/LrcCreatorModal.tsx` — `LrcCreatorModal`; tap-to-time in-app `.lrc` editor from raw lyrics text.
- `src/components/LyricCardModal.tsx` — `LyricCardModal`; shareable styled lyric quote card PNG generator.
- `src/components/BarFinderView.tsx` — `BarFinderView`; full-vault lyric search (`Exact Phrase`, `All Words`, `Rhyme End`), `#Vault Motifs` concordance, translucent dark borders with accent hover/active rings, and 1-click timestamp jump-to-play.
- `src/components/GeniusDrawer.tsx` — `GeniusDrawer`; Genius song annotations & lore drawer.

### Ambient Lab, Radio, Themes & Visualizers
- `src/audio/ambientPresets.ts` — `AMBIENT_CHANNEL_META` (10), `AMBIENT_PRESETS` (10), `computeAmbientMasterGain`, `computeAmbientChannelGain`, `computeAmbientEffectiveRms`, `computeAmbientStackOutputPeakLinear`, `computeAmbientEventIntervalMs`, `sanitizeCustomAmbientPreset`, `migrateAmbientPersistedState`; calibrated gain staging, preset definitions, custom preset validation, and 6→10-channel persistence migration.
- `src/audio/AmbientSoundscapeEngine.ts` — `AmbientEventScheduler`, `ambientSoundscapeEngine`; calibrated procedural 10-channel stereo Web Audio soundscape synthesizer (`midnight-rain`, `vinyl-crackle`, `highway-cabin`, `tape-hiss`, `fireplace`, `city-hum`, `distant-thunder`, `night-waves`, `wind-trees`, `cassette-flutter`) with evolving micro-events, `ConvolverNode` stereo Space reverb, `Mix Pocket` EQ, `+6 dB` boost, soft bus limiter (`<= -1 dBFS`), and live RMS/pulse metering.
- `src/stores/useAmbientStore.ts` — `AMBIENT_CHANNEL_META`, `AMBIENT_PRESETS`, `useAmbientStore`; persisted (`settings.ambientLab`) 10-channel levels, mute/solo, `Activity`/`Space`/`Mix Pocket`/`+6 dB` boost, `Play while paused`, curated + custom preset CRUD, and Thunder `Crack` trigger.
- `src/components/AmbientLabModal.tsx` — `AmbientLabModal`; full 10-channel stereo mixer with live bus RMS meter, curated + custom preset save/delete, Solo/Mute/pan badges, live event pulse bars, and Thunder `Crack` audition.
- `src/audio/radioMoodClassifier.ts` — `MOOD_CLASSIFIER_VERSION`, `extractLyricMoodFeatures`, `evaluateTrackMoods`, `resolveSmartMoodStationEntries`, `normalizeTrackBaseTitleForDedupe`, `sanitizeRadioUserOverrides`; deterministic phrase-aware lyric + tempo/key + negative-veto classifier and version deduplicator powering smart Mood Radio stations.
- `src/stores/useRadioStore.ts` — `useRadioStore`; custom user radio stations (`radios` store), lyric mood feature cache hydration (`vaultApi.radio.scanMoodIndex`), and per-station hide/pin/sort/dedupe overrides (`settings.radioOverrides`).
- `src/components/RadioView.tsx` — `RadioView`; Era & Mood smart radio stations launcher with live lyric indexing status, `Best Match` / `A–Z` sorting, `Dedupe versions`, explainable confidence/`Why?` popovers, `Not this vibe` hide/undo/reset controls, and custom station manager.
- `src/components/CustomRadioModal.tsx` — `CustomRadioModal`; custom Era/Mood/BPM/Tag radio builder.
- `src/components/CinemaVisualizer.tsx` — `CinemaVisualizer`; fullscreen 60fps canvas visualizer (Spinning Vinyl, Retro Cassette Deck, Live Frequency Spectrum + synced lyrics).
- `src/components/AudioReactiveBackground.tsx` — `AudioReactiveBackground`; subtle audio-band reactive ambient layer.
- `src/components/MiniSpectrumVisualizer.tsx` — `MiniSpectrumVisualizer`; compact live spectrum bars.
- `src/utils/colorExtractor.ts` — `DEFAULT_ADAPTIVE_PALETTE`, `extractPaletteFromImage`; cover art dominant/vibrant color extraction for adaptive Liquid Glass themes.
- `src/utils/dockStyles.ts` — `PLAYER_DOCK_OPTIONS` (7), `SCRUBBER_OPTIONS` (7), `getPlayerDockAppearance`; player dock styles and scrubber appearance presets.
- `src/utils/gridLayout.ts` — `computeResponsiveGridMetrics`; responsive virtualized grid column/card sizing.

### Library Scanning, Folder Watcher, Filters, Batch Tag/Renamer & Vault Health
- `electron/scanner.ts` — `scanLibraryFolder`, `parseSingleAudioFile`, `cleanFileTitle`, `cancelActiveScan`; recursive audio file scanner extracting `music-metadata` tags, cover art, durations, and sidecar `.lrc` paths.
- `electron/folderWatcher.ts` — `LibraryFolderWatcher`; debounced recursive directory watcher emitting `library:watcherDelta` incremental add/change/remove events.
- `src/utils/fuzzyMatch.ts` — `cleanTrackTitle`, `extractVersionHint`, `extractMeaningfulSubtitles`, `normalizeText`, `levenshtein`, `tokenJaccard`, `extractAlternateTitles`, `scoreCatalogCandidate`, `scoreTitleMatch`, `fuzzySubsequenceScore`; unified strict title + alias + duration-guarded candidate matcher for Auto-Tagger, Lyrics Sync, and catalog linking.
- `src/utils/libraryFilters.ts` — `DEFAULT_SMART_FILTER`, `SUGGESTED_USER_TAGS`, `filterTracksSmart`, `buildSmartPlaylistRulesFromFilter`, `buildBatchTagPatch`; multi-criteria smart filtering (BPM, Camelot key, quality, rating, custom tags, audit flags) and batch tag patching.
- `src/utils/filenameFormatter.ts` — `FILENAME_TEMPLATE_PRESETS`, `AVAILABLE_FILENAME_TOKENS`, `formatTrackFileName`, `buildBatchRenamePreview`; safe token-based filename formatting and collision-checked batch rename previews.
- `src/utils/versionGrouping.ts` — `getNormalizedBaseTitle`, `getVersionDisplayLabel`, `findTrackVersions`; groups alternate local versions (`OG`, `v2`, `Session Edit`, `FLAC` vs `MP3`) for A/B comparison.
- `src/utils/vaultHealth.ts` — `scanVaultHealth`; detects duplicate tracks, untagged files, missing covers/LRC/BPM, and library health issues.
- `src/utils/vaultBackup.ts` — `inspectBackupBundle`, `mergeBackupBundle`, `isBackupOverdue`, `formatBackupAge`; `.json` vault backup inspection, non-destructive merge, and overdue reminder checks.
- `src/utils/queueHelpers.ts` — `moveQueueItemInArray`, `moveQueueItemToNext`, `shuffleRemainingQueueIds`, `buildSmartShuffledQueueIds`, `restoreUnshuffledQueueIds`, `promoteAutoMixNextInQueue`, `pickAutoRefillTrackIds`, `buildAuthoritativeUpNext`; deterministic queue manipulation, materialized shuffle, Auto-Mix lookahead, and auto-refill.
- `src/utils/smartShuffle.ts` — `pickSmartShuffleIndex`; 50-track anti-repeat & Rare Gems weighted shuffle selector.
- `src/utils/playlistSort.ts` — `sortPlaylistEntries`, `sortPlaylistTracks`; per-playlist sorting helpers.
- `src/utils/playlistDedup.ts` — `findPlaylistDuplicates`, `selectDuplicateIndicesToRemove`, `trackQualityScore`; exact/potential duplicate detection preserving `[Session Edit]`/`(Stem)`/`(v2)`/`(Demo)`/`(Slowed)` and quality-aware keep selection.
- `src/utils/trackerDateSort.ts` — `parseTrackerDateEntry`, `compareTrackerLeakDate`, `compareTrackerDateField`, `formatTrackerReleaseOrLeakLabel`; deterministic ISO/human/range/fuzzy date parser and leak-tier sorting.
- `src/utils/sessionResume.ts` — `sanitizeSessionSnapshot`; validates startup resume snapshot (track, timestamp, queue, shuffle/repeat).
- `src/utils/playTracker.ts` — `PlaySessionTracker`; anti-cheat verified play counter requiring `>= 70%` genuine continuous playback time.

### Games (Vaultle, Vault Arena, Weekly Bingo), Grail Brackets, XP & Achievements
- `src/utils/vaultleEngine.ts` — `AUDIO_GUESS_DURATIONS`, `VAULTLE_ERA_OPTIONS`, `getTodayDateKey`; deterministic daily/endless round generators and guess evaluators for 4 Vaultle modes (Audio Guess, Lyric Guess, Era & Year, Unsurfaced Grails).
- `src/utils/vaultArenaEngine.ts` — `ERA_CHRONOLOGY_ORDER`, `buildLyricFillQuestion`, `buildEraClashQuestions`, `buildSpeedBlitzDeck`, `computeArenaXpReward`; 3 Vault Arena game mode engines.
- `src/utils/vaultBingoEngine.ts` — `BINGO_TILE_POOL_SIZE` (54), `WEEKLY_BOSS_POOL_SIZE` (16), tier-weighted line XP rewards (`easy`/`rare`/`grail`), deterministic weekly 5×5 board generator with `howTo` instructions and Weekly Boss Milestone evaluator.
- `src/utils/bingoCanvas.ts` — `renderWeeklyBingoCardDataUrl`; renders 1080×1350 shareable PNG poster of the active Weekly 5×5 Bingo board.
- `src/utils/grailBracketEngine.ts` — `TIER_ORDER` (`S+`, `S`, `A`, `B`, `C`, `D`), `createTournamentBracket`, `pickBracketWinner`, `undoLastBracketPick`; `8 | 16 | 32`-track single-elimination Grail tournament bracket and tier-list state engine.
- `src/utils/xpEngine.ts` — `MAX_VAULT_LEVEL` (2500), `VAULT_COLLECTOR_RANKS`, `PRESTIGE_MIN_LEVEL`, `MAX_PRESTIGE_LEVEL` (20 / Prestige XX), `DAILY_QUEST_POOL_SIZE` (72), `WEEKLY_QUEST_POOL_SIZE` (51); unified XP engine, non-repeating daily/weekly quests, prestige/perk multipliers, era/producer mastery, and personal records.
- `src/utils/achievements.ts` — `computeDailyGoalProgress`, `computeVaultAchievements`, `summarizeVaultAchievements`; 294 collector achievements (48 secret, 73 chained across 18 chains, `33,345` max Trophy Score) and daily listening goal tracker.
- `src/utils/historyAnalytics.ts` — `groupPlaysIntoSessions`, `computeRangeStats`, `computeActivityHeatmap`, `computeVaultDeepStats`; session grouping, date-range analytics, and activity heatmaps.
- `src/utils/statsHelpers.ts` — `getLocalDateKey`, `computeListeningStreaks`, `getStreakShieldStatus`, `computeActivitySummary`, `computeListeningClock`, `computeListenerPersona`, `computeSonicAndVaultAnalytics`; streaks, Streak Shield, listening clock, and listener persona engine.
- `src/utils/statsExport.ts` — `buildTracksStatsCsv`, `buildAchievementsCsv`, `buildVaultStatsJsonExport`, `triggerFileDownload`; CSV/JSON stats exporters.
- `src/utils/vaultExplorer.ts` — `findSameSessionSongs`, `computeVaultCompletion`, `computeCollectorBadges`; `juicewrld.io` catalog vs. local library completion metrics and same-night/studio explorer.
- `src/utils/vaultConstellation.ts` — `normalizeVaultEraCode`, `buildVaultConstellationGraph`; deterministic 12-Era star (distinct `WIL` 2015 vs `JUTE` 2016) + chronological year markers + orbiting Producer satellites with top producers, notable cuts, weighted edges, and 4 status lenses (`all`, `owned`, `missing`, `unsurfaced`).

### External APIs (`juicewrld.io`, Genius), Discord RPC & MPRIS2
- `electron/apiProxy.ts` — `proxyApiRequest`, `downloadRemoteCover`; HTTPS allowlist (`juicewrld.io`, `api.genius.com`, `images.genius.com`, `images.rapgenius.com`), atomic slot-paced `juicewrld.io` rate limiter (`515ms` slot / ~115 req/min), ETag disk cache, and cover art downloader.
- `src/api/juicewrldApi.ts` — `searchJuiceWrldSongs`, `getJuiceWrldSongDetail`, `buildCatalogMatchIndex`, `matchLocalTrackToJuiceWrld`, `fetchJuiceWrldLyrics`, `fetchJuiceWrldCovers`, `fetchJuiceWrldSnippets`, `fetchAllCatalogSongsCached`, `filterCatalogByDate`; full `juicewrld.io` REST client with catalog indexing and cover/lyrics/snippet fetchers.
- `src/api/autoTagger.ts` — `buildTrackPatchFromDetail`, `applyManualSongLink`, `autoTagSingleTrack`, `syncSingleTrackLrc`, `BatchJobController`, `runConcurrentBatch`, `buildAutoTagDryRun`; concurrent auto-tagger & `.lrc` batch syncer with dry-run diff preview.
- `src/api/geniusApi.ts` — `testGeniusToken`, `fetchGeniusSongData`; Genius API client using user-supplied Client Access Token.
- `electron/discordRpc.ts` — `DiscordRpcClient`, `validateDiscordClientId`, `findDiscordSocketPaths`, `normalizeDiscordImageUrl`, `buildDiscordActivity`; direct Linux Unix socket Discord RPC client supporting native, Flatpak, Snap, Vesktop, and Equibop.
- `electron/mpris.ts` — `MprisService`; Linux D-Bus `org.mpris.MediaPlayer2.vault999` media controller & metadata broadcaster.

### Zustand Stores (`src/stores/` — 18 Stores Total)
*(Also see domain-grouped stores above: `src/stores/useStemsStore.ts`, `src/stores/useAmbientStore.ts`, `src/stores/useRadioStore.ts`.)*
- `src/stores/useLibraryStore.ts` — `useLibraryStore`, `CUE_SLOT_COLORS`; local tracks, folders, scan/watcher updates, metadata/ratings/tags/cue points/chapters, and multi-select state.
- `src/stores/usePlayerStore.ts` — `usePlayerStore`, `RepeatMode`; active track (`currentTrackId`), authoritative Up Next queue, Spotify-style history, shuffle/repeat, Slowed + Reverb, Studio FX, Auto-Mix, sleep timer, A–B loop, and session resume.
- `src/stores/usePlaylistStore.ts` — `usePlaylistStore`; manual & Smart Playlists, `.M3U8` import/export, and per-playlist sort preferences.
- `src/stores/useStatsStore.ts` — `useStatsStore`; verified play history, per-track play counts, total listening seconds, and full stats reset coordination (`resetStats` also resets `useGamesStore` & `useXpStore` progression).
- `src/stores/useXpStore.ts` — `useXpStore`; XP claims (daily/weekly quests, bingo lines, `claimedBossWeeks`, achievements with `seenUnlockedAchievementIds` cap `600`), Prestige, collector perks, unlockables, custom mixtapes, Grail brackets/tier lists, `stemZipExports` telemetry (`recordStemZipExport`), and saved lyric quotes.
- `src/stores/useGamesStore.ts` — `useGamesStore`; Vaultle & Vault Arena streaks, round logs, and personal bests.
- `src/stores/useKaraokeStore.ts` — `useKaraokeStore`; active karaoke preset, typography, per-song sync offsets, and fullscreen karaoke preferences.
- `src/stores/useEqStore.ts` — `DEFAULT_EQ_CONFIG`, `useEqStore`; 10-band EQ bands, presets, and per-device EQ/volume profiles.
- `src/stores/useThemeStore.ts` — `useThemeStore`; 16 UI theme presets, 5 surface materials, layout presets, adaptive cover palette, dock/scrubber styles, and custom token overrides.
- `src/stores/useSettingsStore.ts` — `useSettingsStore`; Genius token, MPRIS2/Discord config, output device, sidecar `.lrc`, notifications, silence trimmer, folder watcher, backup reminders, RAM sweep, and batch job state.
- `src/stores/useUIStore.ts` — `useUIStore`, `ContextMenuState`; active navigation view (`ActiveView`), right-dock tab, modal/drawer visibility, context menu, command palette, toasts, and tracker filter handoff.
- `src/stores/useShortcutsStore.ts` — `SHORTCUT_META`, `DEFAULT_SHORTCUT_BINDINGS`, `useShortcutsStore`; remappable keyboard shortcuts and conflict detection.
- `src/stores/useAnalyzerStore.ts` — `useAnalyzerStore`; background batch BPM & musical key analysis queue.
- `src/stores/usePinsStore.ts` — `usePinsStore`; sidebar pinned tracks/playlists/eras.
- `src/stores/useUndoStore.ts` — `useUndoStore`; undo stack for reversible library/playlist edits.

### UI Views, Panels, Chrome & Modals (`src/components/`)
- **Workspace Views & Panels**:
  - `src/components/HomeHub.tsx` — `HomeHub`; Editorial Bento Home Hub with Ready-on-Deck hero, vault telemetry, and Up Next preview.
  - `src/components/HomeCollectorStrip.tsx` — `HomeCollectorStrip`; compact Home profile strip displaying level, Prestige, XP bar, streak, and Daily Quests.
  - `src/components/HomeDailyAndAmbientBento.tsx` — `HomeDailyAndAmbientBento`; Daily Grail Roll, Song of the Day, On This Day, and quick Ambient Lab switcher bento.
  - `src/components/LibraryView.tsx` — `LibraryView`; virtualized List/Compact/Grid local library (`favoritesOnly` powers `favorites` view), smart filters, bulk actions, and `.M3U8` import/export.
  - `src/components/TrackRow.tsx` — `TrackRow`, `TrackRowDensity`; virtualized track row with ratings, tags, era badge, and quick actions.
  - `src/components/TrackCover.tsx` — `TrackCover`; resilient cover art image loader with candidate fallbacks.
  - `src/components/MiniRowWaveform.tsx` — `MiniRowWaveform`; inline compact waveform preview strip.
  - `src/components/VaultMapView.tsx` — `VaultMapView`; interactive pan/zoom SVG Era & Producer Constellation (`Constellation | Grid` toggle with sortable Grid pills, 4 status lenses, 3 edge filter pills, hover/click dimming, `Escape`-closeable Inspector with live local slice readiness).
  - `src/components/TrackerView.tsx` — `TrackerView`; chronological `juicewrld.io` catalog & timeline matched against local tracks with status/credit/date filters and deterministic `trackerDateSort` leak sorting.
  - `src/components/PlaylistDuplicatesModal.tsx` — `PlaylistDuplicatesModal`; Exact/Potential duplicate review modal with quality-aware quick-select and 1-click Undo removal.
  - `src/components/SnippetsVault.tsx` — `SnippetsVault`; unsurfaced & custom audio snippets vault.
  - `src/components/SnippetPlayer.tsx` — `SnippetPlayer`; inline snippet audio preview player.
  - `src/components/GamesView.tsx` — `GamesView`; hub switching between 999 Vaultle (4 modes), Vault Arena (3 modes), and Weekly Bingo.
  - `src/components/VaultBingoPanel.tsx` — `VaultBingoPanel`; 5×5 Weekly Bingo board with portaled interactive tooltips, difficulty tier legend, Weekly Boss Milestone card, and PNG export.
  - `src/components/games/VaultArenaPanel.tsx` — `VaultArenaPanel`; Lyric Fill, Era Clash, and Speed Blitz arcade gameplay panel.
  - `src/components/games/AudioClipDeck.tsx` — `AudioClipDeck`; interactive audio clip player for Vaultle & Arena rounds.
  - `src/components/games/GameRevealCard.tsx` — `GameRevealCard`; post-round answer reveal & lore card.
  - `src/components/games/GameStatsPanel.tsx` — `GameStatsModal`; per-mode win rates, streaks, and guess distribution modal.
  - `src/components/games/SongAutocomplete.tsx` — `SongAutocomplete`; fuzzy song title guess autocomplete input.
  - `src/components/GrailArenaView.tsx` — `GrailArenaView`; 8/16/32-track 1v1 Grail Brackets tournaments & `S+`–`D` Tier Lists.
  - `src/components/StatsView.tsx` — `StatsView`; listening analytics, activity heatmaps, dynamic Trophy Room search placeholder (`Search ${total} trophies...`), Wrapped/Passport triggers, and stats reset UI.
  - `src/components/StatsXpHubSections.tsx` — `VaultXpHubSection`, `QuestsChallengesSection`, `TopGrailsShowcaseSection`, `PeriodComparisonsAndRecordsSection`, `SavedLyricQuotesSection`; XP hub & quests sections inside Stats.
  - `src/components/StatsMasteryAndPrestigeSections.tsx` — `ActiveBuffsAndShieldSection`, `PrestigeSeasonalAndPinnedSection`, `EraMasteryGridSection`, `UnlockablesWardrobeSection`, `CollectorPerkTreeSection`, `ProducerMasteryGridSection`; mastery, prestige, perks & wardrobe sections inside Stats.
  - `src/components/PlaylistView.tsx` — `PlaylistView`; manual & Smart Playlist workspace with drag-and-drop ordering and per-playlist sorting.
  - `src/components/PlaylistCollageCover.tsx` — `PlaylistCollageCover`; 2×2 dynamic cover collage for playlists.
  - `src/components/HistoryView.tsx` — `HistoryView`; chronological listening session history viewer.
  - `src/components/SongInfoView.tsx` — `SongInfoView`; full track metadata, credits, chapters, cover art drop zone, and same-night/same-studio explorer.
  - `src/components/SettingsView.tsx` — `SettingsView`; 9-tab settings workspace (`App Layout & Interface`, `Library & Batch Sync`, `Appearance & Scrollbars`, `Animated Background`, `Karaoke Styles`, `Audio & Output`, `AI Stems`, `Integrations`, `Performance & Memory`).
  - `src/components/VaultHealthPanel.tsx` — `VaultHealthPanel`; library diagnostics panel (duplicates, untagged, missing covers/LRC/BPM) embedded in Settings.
- **App Chrome, Overlays & Controls**:
  - `src/components/TopBar.tsx` — `TopBar`; primary top navigation (`Home`, `Library`, `Stems`, `Mashup`, `Tracker`, `Snippets`, `Radio`, `Stats`), quick search trigger, and import action.
  - `src/components/Sidebar.tsx` — `Sidebar`; Collection links, Library Eras filter pills, Playlists list, and pinned items.
  - `src/components/SidebarStudioDock.tsx` — `SidebarStudioDock`; compact bottom-left Studio Tools dock with categorized expandable Studio Drawer (also triggered via `vault:open-studio-drawer` from `PlayerBar`'s `Playback Options` popover).
  - `src/components/PlayerBar.tsx` — `PlayerBar`; bottom transport bar across 7 dock styles with DSP, stem, queue, and fullscreen triggers.
  - `src/components/WaveformSeekbar.tsx` — `WaveformSeekbar`; interactive waveform scrubber with 8 color-coded cue pins and draggable A–B loop handles.
  - `src/components/QueueDrawer.tsx` — `QueueDrawer`; drag-and-drop Up Next & History drawer with Play Next, Shuffle Remaining, and live filter.
  - `src/components/MiniPlayer.tsx` — `MiniPlayer`; compact mini-player controls rendered inside the mini window.
  - `src/components/FloatingMiniPlayerOverlay.tsx` — `FloatingMiniPlayerOverlay`; standalone always-on-top mini-player shell (`?mode=mini`).
  - `src/components/ProgressionHudOverlay.tsx` — `ProgressionHudOverlay`; live XP/trophy unlock toasts and level-up banners.
  - `src/components/SplashScreen.tsx` — `SplashScreen`; startup intro animation overlay.
  - `src/components/ContextMenu.tsx` — `ContextMenu`; global right-click context menu for tracks, playlists, tracker entries, and snippets.
  - `src/components/VaultTooltip.tsx` — `VaultTooltip`; responsive portaled tooltip component.
  - `src/components/SlowedReverbControl.tsx` — `SlowedReverbControl`; Slowed + Reverb popover (speed, decay, wet mix).
  - `src/components/SleepTimerControl.tsx` — `SleepTimerControl`; sleep timer popover with 10s fade-out.
  - `src/components/VersionSwitcher.tsx` — `VersionSwitcher`; quick switcher between grouped local track versions.
  - `src/components/CoverDropZone.tsx` — `CoverDropZone`; drag-and-drop PNG/JPG/WebP/GIF cover art target.
  - `src/components/StarRating.tsx` — `StarRating`; interactive 1–5★ rating control.
- **Modals** *(also see domain-grouped modals above: `ClipMakerModal.tsx`, `StudioFxModal.tsx`, `LyricsSyncModal.tsx`, `LrcCreatorModal.tsx`, `LyricCardModal.tsx`, `AmbientLabModal.tsx`, `CustomRadioModal.tsx`, plus `GameStatsModal` inside `src/components/games/GameStatsPanel.tsx` — 20 modals + 3 drawers = 23 total)*:
  - `src/components/CommandSearchModal.tsx` — `CommandSearchModal`; `Ctrl+K` Command Palette supporting `>` studio commands, `#` era/producer/tag filters, and `"..."` full-text lyric search.
  - `src/components/ShortcutsModal.tsx` — `ShortcutsModal`; `?` searchable keyboard shortcuts cheat sheet & remapper.
  - `src/components/EqualizerModal.tsx` — `EqualizerModal`; 10-band parametric EQ & per-device audio profile modal.
  - `src/components/AbComparatorModal.tsx` — `AbComparatorModal`; timestamp-synced A/B comparator for alternate track versions.
  - `src/components/BatchTagEditorModal.tsx` — `BatchTagEditorModal`; opt-in multi-track metadata, rating, and `#tag` editor.
  - `src/components/BatchRenameModal.tsx` — `BatchRenameModal`; token-templated batch audio + sidecar `.lrc` file renamer with preview.
  - `src/components/QuickMetadataModal.tsx` — `QuickMetadataModal`; inline single-track metadata editor.
  - `src/components/ManualMatchModal.tsx` — `ManualMatchModal`; manual `juicewrld.io` catalog search & link modal.
  - `src/components/CoverPickerModal.tsx` — `CoverPickerModal`; choose local, dropped, or remote `juicewrld.io` cover art.
  - `src/components/SmartPlaylistModal.tsx` — `SmartPlaylistModal`; dynamic rule-based Smart Playlist builder.
  - `src/components/CollectorPassportModal.tsx` — `CollectorPassportModal`; shareable high-res Collector Passport PNG generator.
  - `src/components/WrappedCardModal.tsx` — `WrappedCardModal`; interactive Wrapped summary & card exporter.

### Types, Constants, Hooks, Scripts & Installers
- `src/types/index.ts` — Canonical renderer types (`ActiveView`, `AudioTrack`, `CreditPerson`, `XpProfileData`, `SmartPlaylist`, `KaraokePreset`, `ThemeTokens`, etc.).
- `src/constants/eras.ts` — `ERA_STATIONS` (12), `MOOD_STATIONS` (8), `ALL_PREDEFINED_STATIONS`, `matchTracksForStation`, `getEraAccent`.
- `src/constants/karaokePresets.ts` — `KARAOKE_PRESETS` (16 curated fullscreen karaoke visual presets).
- `src/constants/karaokeEffectsRegistry.ts` — single-source-of-truth registry of all 107 Karaoke effects (`14` visual modes, `14` highlight effects, `12` line transitions, `10` motion curves, `18` background styles, `14` word animations, `13` active card styles, `12` active badges) plus exhaustive CSS/transition/Clip Maker mapping helpers (verified by `src/__tests__/wave11.test.ts`).
- `src/constants/themes.ts` — `THEME_PRESETS` (16 curated UI themes), `FONT_OPTIONS`, `KARAOKE_FONT_OPTIONS`, `LAYOUT_PRESETS`.
- `src/hooks/useAdaptiveTheme.ts` — `useAdaptiveTheme`; syncs theme tokens, adaptive cover palette, scrollbar colors, and CSS custom properties to `document.documentElement`.
- `src/hooks/useKeyboardShortcuts.ts` — `useKeyboardShortcuts`; binds remappable shortcuts (`useShortcutsStore`) plus utility keys (`1`–`8` / `Shift+1`–`8` cues, `C` Clip Maker, `[` / `]` `±50ms` & `Shift+[` / `]` `±500ms` sync offset, `L` Karaoke, `V` Cinema, `X` Studio FX, `R` Repeat, `Ctrl+Z` Undo).
- `src/hooks/useMprisSync.ts` — `useMprisSync`; synchronizes active playback state to Electron MPRIS2, Discord RPC, and mini-player window.
- `src/hooks/useTrackEnrichment.ts` — `useTrackEnrichment`; on-demand track enrichment (loudness, metadata, lyrics, waveforms).
- `src/utils/format.ts` — `formatDuration`, `formatBytes`, `formatSampleRate`, `buildArtUrl`, `getTrackCoverCandidates`, `getEffectiveCoverUrl`, `classifyTrackQuality`, `clamp`, `makeId`.
- `src/utils/lruCache.ts` — `LRUCache`; bounded in-memory LRU cache utility.
- `src/utils/memoryManager.ts` — `objectUrlRegistry`, `registerCache`, `runRendererMemorySweep`, `configurePeriodicGc`; renderer heap/objectURL cleanup registry.
- `scripts/build-electron.mjs` — esbuild build script compiling `electron/main.ts` → `dist-electron/main.mjs` (ESM) and `electron/preload.ts` → `dist-electron/preload.cjs` (CJS).
- `scripts/generate-icon.mjs` — Generates `assets/icon.png` and `assets/icon.svg`.
- `install.sh` — Automated Linux production builder & installer (`--uninstall` supported), preserving `~/.config/999-vault-linux/`.

### Test Suite
- `src/__tests__/core.test.ts` — Vitest unit & integration test suite across core engines, utilities, stores, and protocol/RPC helpers.

## 3. Entry Points & Runtime Contracts

### Startup Entry Points
| Surface | Entry Point | Build Output / Command |
| --- | --- | --- |
| Electron Main Process | `electron/main.ts` | `dist-electron/main.mjs` via `npm run build:electron` |
| Electron Preload Bridge | `electron/preload.ts` | `dist-electron/preload.cjs` via `npm run build:electron` |
| React Renderer SPA | `index.html` → `src/main.tsx` → `src/App.tsx` | `dist/` via `npm run build:renderer` (`vite build`) |
| Floating Mini-Player | Same renderer loaded with `?mode=mini` | Spawned by `mini:open` / `mini:toggle` in `electron/main.ts` |
| Waveform Worker | `src/workers/waveformWorker.ts` | Bundled ES Web Worker by Vite |
| Linux Installer CLI | `install.sh` | Builds Linux unpacked app & installs `~/.local/bin/999-vault` + `.desktop` files |

### Protocols, Preload API vs. Raw IPC Channels & External APIs
- **Custom Electron Protocols** (`electron/protocol.ts`, registered privileged before `app.whenReady()`):
  - `vault-audio://stream?path=<encoded>` (plus `vault-audio://file/<encoded>` & legacy forms) — Direct local streaming via Node `fs.createReadStream` with HTTP `206` Range support, restricted by `isPathAllowed` to `allowedRoots`, `allowedExtraFiles`, and `~/.cache/999-vault/stems`.
  - `vault-media://art/<cacheKey>` — Serves cached cover artwork from `<config>/cache/covers/` with magic-byte MIME detection and path-traversal protection.
  - `vault-media://proxy?url=<httpsUrl>` — Proxies remote audio/media strictly from allowlisted hosts.
- **`<webview>` Embed Guard (`electron/main.ts`)**:
  - `webviewTag: true` is retained intentionally on `mainWindow` for `<webview>` snippet embeds in `src/components/SnippetsVault.tsx` and `src/components/SnippetPlayer.tsx`. A `will-attach-webview` handler strips `preload`, forces `nodeIntegration: false`, `contextIsolation: true`, and `sandbox: true`, and restricts guest `src` URLs strictly to `http:` / `https:` (blocking `file:`, `vault-audio:`, `vault-media:`, `javascript:`, etc.).
- **Renderer `window.vaultApi` Namespaces (`electron/preload.ts` & `src/utils/vaultBridge.ts`)**:
  - Exposed namespaces: `dialogs`, `audio`, `storage`, `backup`, `notifications`, `library`, `lyrics`, `shell`, `api`, `waveform`, `mpris`, `discord`, `memory`, `mini`, `stems` plus URL helpers `toAudioUrl`, `toArtUrl`, `toRemoteAudioProxyUrl`.
- **Raw `ipcMain` Invoke/Send Channels (`electron/main.ts`)**:
  - `dialog:{pickFolders,pickImageFile,saveDroppedCoverImage,pickAudioFile,pickLrcFile,saveLrcFile,saveWavFile,saveAudioFile,pickM3u8File,saveM3u8File}`
  - `audio:measureLoudness`, `storage:{read,write,getDbPath}`, `backup:{export,restore,pickFile,applyBundle}`, `notifications:trackChange`
  - `library:{setFolders,setWatcherEnabled,watcherStatus,allowExtraAudio}`, `library:watcherDelta` (main→renderer), `scanner:{scan,cancel}`, `scanner:progress` (main→renderer)
  - `lyrics:{read,write,delete,list,searchLocal}`, `shell:{showInFolder,trashItem,openExternal}`, `files:batchRename`
  - `api:proxy`, `cover:download`, `waveform:{sample,savePeaks}`, `mpris:{update,setEnabled,status}`, `mpris:command` (main→renderer), `discord:{update,reconnect,status}`, `memory:{stats,sweep}`
  - `mini:{open,close,toggle,restoreMain,syncState,state,command,closed}`
  - `stems:{getStatus,installEngine,downloadModel,setConfig,clearCache,checkCached,separate,dereverb,listCacheEntries,deleteCacheEntry,cancel,exportStem}`, `stems:{setupProgress,jobProgress}` (main→renderer)
- **External APIs & Dev Proxy**:
  - `electron/apiProxy.ts` allowlists `https://` requests only to `juicewrld.io`, `api.genius.com`, `images.genius.com`, and `images.rapgenius.com`, with an atomic `515ms` slot pacer (~115 req/min) for `juicewrld.io` and ETag disk caching.
  - `vite.config.ts` serves dev on port `3000` and mounts `/jw-proxy` → `https://juicewrld.io` in web dev mode; `index.html` also loads Google Fonts (`fonts.googleapis.com`).
- **AI Stems CLI & Checkpoint Internals (`electron/aiStems.ts`)**:
  - Separation models: `model_bs_roformer_ep_317_sdr_12.9755.ckpt` (default), `mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt`, `model_mel_band_roformer_ep_3005_sdr_11.4360.ckpt`.
  - AI De-Reverb model: `dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt` → cached as `vocals_dry.flac`.
  - GPU args (`buildSeparatorPerformanceArgs`): `fast` (`--mdxc_batch_size 4 --mdxc_overlap 2 --use_autocast`), `balanced` (`--mdxc_batch_size 4 --mdxc_overlap 4 --use_autocast`), `studio` / `Studio Max` (`--mdxc_batch_size 2 --mdxc_overlap 8`); conservative GPU drops batch size to `1`; CPU uses batch size `1` and overlap `2` (`4` for `studio`).
  - Hardware & Python handling: CUDA detection, AMD ROCm 7.2/7.1/6.x wheel channel ordering (RDNA 4 `gfx1200`/`gfx1201` on ROCm 7.2), `HSA_OVERRIDE_GFX_VERSION` injection for RDNA 2/3, standalone Python 3.12 provisioning via `uv` (`tools-venv`) on Python 3.14-only distros, plus Python 3.14 PEP 649 `@beartype` compatibility prelude.

### Runtime Directories, `vault-db.json` Schema & Persistent Caches
`<config>` resolves to Electron `app.getPath('userData')` at runtime (`setStorageRootDir` in `electron/main.ts`), or `$XDG_CONFIG_HOME/999-vault-linux/` (fallback `~/.config/999-vault-linux/`) in pure Node/tests.

| Path | Managed By | Contents & Limits |
| --- | --- | --- |
| `<config>/vault-db.json` | `electron/storage.ts` | Atomic JSON store with allowlisted top-level keys: `library` (`folders`, `tracks` incl. `cuePoints`/`chapters`), `playlists`, `radios`, `settings` (nested `general`, `audio`, `eq`, `theme`, `karaoke`, `shortcuts`, `vocalCleaner`), `stats`, `games`, `session`, `pins`, `xp-profile`. *(Ambient state is in-memory only.)* |
| `<config>/lyrics/*.lrc` | `electron/storage.ts` | Cached synced `.lrc` files (sidecar `.lrc` next to audio takes read priority) |
| `<config>/cache/covers/` | `electron/diskCache.ts` | Cover art cache (200 MB cap, oldest-atime pruned) |
| `<config>/cache/api/` | `electron/diskCache.ts` | ETag API response cache (50 MB cap) |
| `<config>/cache/waveforms/` | `electron/diskCache.ts` | Quantized `.wf` peak caches (20 MB cap) |
| `~/.config/999-vault-linux/{venv,tools-venv,models,ai-stems-config.json}` | `electron/aiStems.ts` | Hardcoded under `os.homedir()` (ignores `$XDG_CONFIG_HOME`/`userData`): Python venv, `uv` tools-venv, RoFormer `.ckpt` weights & AI stems config |
| `~/.cache/999-vault/stems/` | `electron/aiStems.ts` | Hardcoded under `os.homedir()` (omits `-linux`, ignores `$XDG_CACHE_HOME`): cached FLAC vocals, instrumentals & `vocals_dry.flac` stems (user-configurable GB cap) |
| `~/.local/share/999-vault-linux/` & `~/.local/bin/999-vault` | `install.sh` | Installed Linux Electron bundle & CLI launcher (`--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations --disable-renderer-backgrounding --disable-background-timer-throttling`) |
| `~/.local/share/applications/999-vault.desktop` & `${XDG_DESKTOP_DIR:-~/Desktop}/999-vault.desktop` | `install.sh` | Linux application menu & desktop shortcuts + hicolor icons (`~/.local/share/icons/hicolor/`) |

### Test Mapping
- **Covered by `src/__tests__/core.test.ts`**:
  - **Core Utilities & Stores**: `LRUCache`, `fuzzyMatch`, `electron/protocol.ts` URL codec, `electron/storage.ts` (`readJsonStore`, `writeJsonStore`, `exportFullBackup`, `restoreFullBackup` allowlist & `xp-profile`), `src/utils/format.ts` (`classifyTrackQuality`, `getTrackCoverCandidates`), `vaultHealth`, `filenameFormatter`, `vaultBackup` (nested & legacy `theme`/`karaoke` + `xp-profile` merge), `versionGrouping`, `memoryManager` (`runRendererMemorySweep` GC skip guard), `useUndoStore`, `usePinsStore`, `useShortcutsStore`.
  - **Audio, DSP & Queue**: `PlaySessionTracker`, `KaraokeClock`, `SilenceTrimStateMachine`, `audioPipelineUtils` (ReplayGain sanitization, bypass-safe preamp/headroom, unity-gain soft-knee ceiling curve, PipeWire sink routing dedupe/fallback), `vocalCleanerDsp`, `ambientPresets`, `AmbientEventScheduler`, `mashupMath`, `clipRenderer`, `clipAssCompiler`, `electron/clipVideoExporter.ts` (real headless `ffmpeg` + `ffprobe` MP4 export & cancellation), `bpmKeyAnalyzer`, `deviceProfiles`, `harmonicMix`, `smartShuffle`, `queueHelpers`, `playlistSort`, `sessionResume`, `usePlayerStore` (`playOrToggleTrack`).
  - **Lyrics & Karaoke**: `lrcParser` (verbatim preservation, word timing synthesis, `isCorruptedJuiceWrldCachedLrc`), `karaokeTiming` (`CriticallyDampedSpring`, frame evaluation), `sessionEdits`, `lyricSearch`, `KARAOKE_PRESETS`.
  - **UI Themes & Layout**: `THEME_PRESETS`, `LAYOUT_PRESETS`, `gridLayout`, `libraryFilters`.
  - **Archive, Games, XP & Integrations**: `ERA_STATIONS`/`MOOD_STATIONS`, `radioMoodClassifier`, `electron/radioMoodScanner.ts` (disk cache reuse), `juicewrldApi` date filters & alternate-title matching, `electron/discordRpc.ts` validation & activity builder, `vaultleEngine`, `vaultArenaEngine`, `grailBracketEngine`, `vaultBingoEngine`, `xpEngine`, `useXpStore` reset, `achievements` (`294`), `statsHelpers`, `historyAnalytics`, `statsExport`, `mixtapeCanvas` (`reorderMixtapeTracks`), `vaultConstellation` (`buildVaultConstellationGraph`).
- **Not Directly Tested / Runtime-Only**:
  - React UI component rendering & DOM hooks (`src/components/*`, `src/hooks/*`), live Web Audio API node graphs (`AudioEngine`, `MashupEngine`, `AmbientSoundscapeEngine`), `waveformWorker.ts`, Electron main/IPC/window lifecycle (`electron/main.ts`, `preload.ts`, `scanner.ts`, `folderWatcher.ts`, `diskCache.ts`, `apiProxy.ts`, `mpris.ts`, `memorySweeper.ts`), and live Python/CUDA/ROCm `aiStems.ts` execution.

## 4. Quick-Lookup Routing ("Where to Edit")

| Task | Primary Files (1–3) |
| --- | --- |
| Playback, Up Next queue, shuffle, Auto-Mix, or transitions | `src/stores/usePlayerStore.ts`, `src/audio/AudioEngine.ts`, `src/utils/queueHelpers.ts` |
| 10-band EQ, headroom, soft ceiling & PipeWire sink routing | `src/audio/audioPipelineUtils.ts`, `src/audio/AudioEngine.ts`, `src/stores/useEqStore.ts` |
| Studio FX, Slowed+Reverb & convolution reverb | `src/components/StudioFxModal.tsx`, `src/components/SlowedReverbControl.tsx`, `src/audio/ReverbSynthesizer.ts` |
| AI Vocal Isolator, ROCm/CUDA setup, or AI De-Reverb | `electron/aiStems.ts`, `src/stores/useStemsStore.ts`, `src/components/AiStemsSettingsPanel.tsx` |
| Stems Vault manager or Player Bar stem fader | `src/components/StemsVaultView.tsx`, `src/components/VocalIsolatorControl.tsx`, `src/audio/vocalCleanerDsp.ts` |
| Mashup Studio dual-deck mixer | `src/audio/MashupEngine.ts`, `src/audio/mashupMath.ts`, `src/components/MashupStudioView.tsx` |
| Clip Maker trimming, audio & MP4 karaoke video export | `src/audio/clipRenderer.ts`, `src/audio/clipAssCompiler.ts`, `electron/clipVideoExporter.ts`, `src/components/ClipMakerModal.tsx` |
| 999 Tape Deck sequencer, Side A/B, or Cover/Poster PNG | `src/components/MixtapeBuilderView.tsx`, `src/utils/mixtapeCanvas.ts` |
| Fullscreen Karaoke stage & DOM line rendering | `src/components/KaraokeViewer.tsx`, `src/components/KaraokeLineRenderer.tsx`, `src/audio/KaraokeClock.ts` |
| `.lrc` parsing, timing math, or LRC Creator | `src/utils/lrcParser.ts`, `src/utils/karaokeTiming.ts`, `src/components/LrcCreatorModal.tsx` |
| Lyric retiming drawer & session-edit opt-out | `src/components/LyricRetimeDrawer.tsx`, `src/utils/sessionEdits.ts` |
| `.lrc` batch sync & manual match modals | `src/components/LyricsSyncModal.tsx`, `src/components/ManualMatchModal.tsx` |
| Bar Finder lyric concordance or Lyric Quote Cards | `src/components/BarFinderView.tsx`, `src/utils/lyricSearch.ts`, `src/components/LyricCardModal.tsx` |
| Ambient Soundscape Lab | `src/audio/AmbientSoundscapeEngine.ts`, `src/stores/useAmbientStore.ts`, `src/components/AmbientLabModal.tsx` |
| Cinema Visualizer (Vinyl / Cassette / Spectrum) | `src/components/CinemaVisualizer.tsx`, `src/components/AudioReactiveBackground.tsx` |
| Floating Mini-Player overlay & window sync | `src/components/FloatingMiniPlayerOverlay.tsx`, `src/components/MiniPlayer.tsx`, `electron/main.ts` |
| Local library scanning, live watcher, or virtualized list/grid | `electron/scanner.ts`, `electron/folderWatcher.ts`, `src/components/LibraryView.tsx` |
| Smart filters, Batch Tag Editor, or Batch File Renamer | `src/utils/libraryFilters.ts`, `src/components/BatchTagEditorModal.tsx`, `src/components/BatchRenameModal.tsx` |
| Offline BPM/Key analyzer & Camelot harmonic sorting | `src/audio/bpmKeyAnalyzer.ts`, `src/stores/useAnalyzerStore.ts`, `src/utils/harmonicMix.ts` |
| A/B Version Comparator & version grouping | `src/components/AbComparatorModal.tsx`, `src/utils/versionGrouping.ts`, `src/components/VersionSwitcher.tsx` |
| Playlists, Smart Playlists, or `.M3U8` import/export | `src/stores/usePlaylistStore.ts`, `src/components/PlaylistView.tsx`, `src/components/SmartPlaylistModal.tsx` |
| Snippets Vault & snippet preview playback | `src/components/SnippetsVault.tsx`, `src/components/SnippetPlayer.tsx`, `src/audio/PreviewAudioController.ts` |
| Smart Era/Mood Radio, lyric classifier & custom stations | `src/audio/radioMoodClassifier.ts`, `electron/radioMoodScanner.ts`, `src/components/RadioView.tsx`, `src/stores/useRadioStore.ts` |
| Interactive Vault Constellation Map & Era/Producer explorer | `src/components/VaultMapView.tsx`, `src/utils/vaultConstellation.ts`, `src/utils/vaultExplorer.ts` |
| `juicewrld.io` catalog & Auto-Tagger API layer | `electron/apiProxy.ts`, `src/api/juicewrldApi.ts`, `src/api/autoTagger.ts` |
| Chronological Tracker & Genius annotations | `src/components/TrackerView.tsx`, `src/api/geniusApi.ts`, `src/components/GeniusDrawer.tsx` |
| Weekly 5×5 Bingo, Weekly Boss Milestone, or Bingo PNG | `src/utils/vaultBingoEngine.ts`, `src/utils/bingoCanvas.ts`, `src/components/VaultBingoPanel.tsx` |
| 999 Vaultle, Vault Arena, or Grail Brackets UI | `src/utils/vaultleEngine.ts`, `src/utils/vaultArenaEngine.ts`, `src/components/GrailArenaView.tsx` |
| Games hub UI & Grail bracket engine | `src/components/GamesView.tsx`, `src/utils/grailBracketEngine.ts` |
| XP levels, Prestige, Daily/Weekly Quests, Achievements, or Reset | `src/utils/xpEngine.ts`, `src/stores/useXpStore.ts`, `src/stores/useStatsStore.ts` |
| Listening analytics, Wrapped cards, or Collector Passport PNG | `src/components/StatsView.tsx`, `src/components/WrappedCardModal.tsx`, `src/components/CollectorPassportModal.tsx` |
| Settings workspace | `src/components/SettingsView.tsx`, `src/stores/useSettingsStore.ts` |
| Vault Backup/Restore or Vault Health diagnostics | `src/utils/vaultBackup.ts`, `electron/storage.ts`, `src/components/VaultHealthPanel.tsx` |
| Disk caches, waveform peaks, or RAM/GC memory sweeper | `electron/diskCache.ts`, `electron/memorySweeper.ts`, `src/utils/memoryManager.ts` |
| Waveform decoding worker & renderer IPC bridge | `src/workers/waveformWorker.ts`, `src/utils/vaultBridge.ts` |
| Command Palette (`Ctrl+K`) or remappable keyboard shortcuts | `src/components/CommandSearchModal.tsx`, `src/stores/useShortcutsStore.ts`, `src/hooks/useKeyboardShortcuts.ts` |
| Undo stack or Sidebar Pins | `src/stores/useUndoStore.ts`, `src/stores/usePinsStore.ts`, `src/components/Sidebar.tsx` |
| Home Hub, Sidebar Studio Dock, or Top Bar navigation | `src/components/HomeHub.tsx`, `src/components/SidebarStudioDock.tsx`, `src/components/TopBar.tsx` |
| Themes, adaptive cover colors, or Player Dock styles | `src/constants/themes.ts`, `src/stores/useThemeStore.ts`, `src/hooks/useAdaptiveTheme.ts` |
| Electron IPC & custom protocols | `electron/main.ts`, `electron/preload.ts`, `electron/protocol.ts` |
| MPRIS2, Discord RPC & playback sync | `electron/mpris.ts`, `electron/discordRpc.ts`, `src/hooks/useMprisSync.ts` |
| Build pipeline, icon generation, or Linux desktop installer | `scripts/build-electron.mjs`, `scripts/generate-icon.mjs`, `install.sh` |
