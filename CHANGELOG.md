# Changelog

All notable changes to **999 Vault** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **History Note:** This repository snapshot did not include `.git` metadata or git tags when `CHANGELOG.md` was bootstrapped, so historical commit hashes and release dates could not be extracted automatically. Entries below reflect verified modules and capabilities present in the current `package.json` (`1.0.0`) codebase.

---

## [Unreleased]

### Added
- Root engineering documentation: `CODEBASE_MAP.md`, `CHANGELOG.md`, and `AGENTS.md`.
- **Interactive Vault Constellation Map**: Pan-and-zoom SVG Era & Producer constellation (`src/components/VaultMapView.tsx`, `src/utils/vaultConstellation.ts`) with 12 Era stars, orbiting Producer satellites, 4 status lenses (`All Archive`, `Owned`, `Missing`, `Unsurfaced Grails`), `Constellation | Grid` toggle, and direct **Play Era / Producer** and **Play Unheard** actions.
- **Weekly 5×5 Vault Bingo Expansion & Weekly Boss Milestone**: 54-tile pool across `Easy` / `Rare` / `Grail` tiers with portaled interactive hover tooltips & quick-action buttons (`src/utils/vaultBingoEngine.ts`, `src/components/VaultBingoPanel.tsx`, `src/components/GamesView.tsx`), rotating 16-boss **Weekly Boss Milestone** (`claimedBossWeeks` in `src/stores/useXpStore.ts`), and 1080×1350 PNG card export (`src/utils/bingoCanvas.ts`).
- **Expanded Non-Repeating Quest Pools**: 72 Daily Quests and 51 Weekly Challenges (`src/utils/xpEngine.ts`), plus expanded unit test coverage in `src/__tests__/core.test.ts` (127 passing tests).
- **Editorial Bento Home Hub & Collapsible Sidebar Studio Dock**: Rebuilt Home Hub (`src/components/HomeHub.tsx`, `src/components/HomeCollectorStrip.tsx`, `src/components/HomeDailyAndAmbientBento.tsx`), moved **Snippets** to `src/components/TopBar.tsx`, and reorganized Sidebar Studio Tools into `src/components/SidebarStudioDock.tsx`.

### Changed
- **999 Tape Deck Redesign**: Rebuilt `src/components/MixtapeBuilderView.tsx` into a dark 2-column studio with a slide-out Saved Tapes drawer, visual Side A/B cassette deck, debounced live mini cover preview, and native drag-and-drop track reordering (`reorderMixtapeTracks` in `src/utils/mixtapeCanvas.ts`).
- **Full Stats Reset**: Resetting listening statistics also clears collector level/XP claims, completed quests, and claimed Weekly Boss weeks (`src/stores/useStatsStore.ts`, `src/stores/useXpStore.ts`).
- **Open-Source Repo Hygiene**: Hardened `.gitignore` to exclude `.aistudio/`, `public/assets/aistudio/`, and `.env*` files.

### Fixed
- **Vault Map Wheel Zoom Isolation**: Attached a native non-passive `wheel` listener (`{ passive: false }`) with `overscroll-contain` on the constellation viewport (`src/components/VaultMapView.tsx`) so scrolling over the map strictly controls map zoom without scrolling the outer tab.
- **999 Tape Deck Styling**: Eliminated undefined CSS variable borders in `src/components/MixtapeBuilderView.tsx`.

---

## [1.0.0] — Baseline (`package.json`)

> Baseline capabilities verified in the current `999-vault-linux` (`v1.0.0`) source tree (untagged snapshot).

### Added
- **Native Linux Electron Desktop Shell & Zero-Copy Audio**: `electron/main.ts`, `electron/preload.ts`, `electron/protocol.ts` (`vault-audio://` & `vault-media://`), `electron/storage.ts` (atomic `vault-db.json` & backup/restore), `electron/diskCache.ts`, `electron/scanner.ts`, `electron/folderWatcher.ts`, `electron/memorySweeper.ts`, and `install.sh`.
- **Web Audio Engine & Studio DSP**: `src/audio/AudioEngine.ts`, `src/audio/ReverbSynthesizer.ts`, `src/audio/vocalCleanerDsp.ts`, `src/audio/silenceTrimmer.ts`, `src/audio/bpmKeyAnalyzer.ts`, `src/audio/wavExporter.ts`, `src/utils/deviceProfiles.ts`, `src/utils/harmonicMix.ts`, and `src/workers/waveformWorker.ts`.
- **Local AI Stems & Mashup / Clip Studio**: `electron/aiStems.ts` (BS-RoFormer / Mel-Band RoFormer, NVIDIA CUDA, AMD ROCm 7.2 / RDNA 4, AI De-Reverb, CPU fallback), `src/stores/useStemsStore.ts`, `src/components/StemsVaultView.tsx`, `src/audio/MashupEngine.ts`, `src/components/MashupStudioView.tsx`, `src/audio/clipRenderer.ts`, `src/components/ClipMakerModal.tsx`, and `src/components/StudioFxModal.tsx`.
- **Karaoke Engine, Lyrics & Bar Finder**: `src/audio/KaraokeClock.ts`, `src/utils/lrcParser.ts`, `src/utils/karaokeTiming.ts`, `src/utils/sessionEdits.ts`, `src/utils/lyricSearch.ts`, `src/components/KaraokeViewer.tsx`, `src/components/LrcCreatorModal.tsx`, `src/components/BarFinderView.tsx`, and `src/components/LyricCardModal.tsx`.
- **Archive, Games, Progression & Visualizers**: `src/api/juicewrldApi.ts`, `src/api/autoTagger.ts`, `src/api/geniusApi.ts`, `electron/apiProxy.ts`, `src/utils/vaultleEngine.ts`, `src/utils/vaultArenaEngine.ts`, `src/utils/grailBracketEngine.ts`, `src/utils/achievements.ts`, `src/utils/historyAnalytics.ts`, `src/utils/statsHelpers.ts`, `src/audio/AmbientSoundscapeEngine.ts`, and `src/components/CinemaVisualizer.tsx`.
- **Linux Desktop Integrations**: `electron/mpris.ts` (`org.mpris.MediaPlayer2.vault999`), `electron/discordRpc.ts` (direct Linux Unix IPC), native notifications, and `src/components/FloatingMiniPlayerOverlay.tsx`.
