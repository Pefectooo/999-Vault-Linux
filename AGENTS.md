# 999 Vault — Agent Working Rules

## 1. Mandatory Reading Order

1. Read **`AGENTS.md`** and **`CODEBASE_MAP.md`** first before running broad repository scans.
2. Use **`CODEBASE_MAP.md` Section 4 (`Quick-Lookup Routing`)** and the Module Index to open only the specific files needed; avoid recursive `find`/`ls` or wide `grep` scans unless the map flags a missing, renamed, or conflicting path.

## 2. Verified Commands

`npm` is the canonical CLI runner (`package.json` scripts and `install.sh` invoke `npm`; `bun.lock` is also present in the repo, and `package-lock.json` is not committed). Run fast, scoped checks during iteration and full checks before finishing.

### Fast Per-Task Checks
- Targeted Vitest run: `npx vitest run -t "<suite-or-test-pattern>"`
- Full unit test suite (`src/__tests__/core.test.ts`): `npm test` (`vitest run`)
- Full TypeScript check (renderer + Electron): `npm run typecheck` (`tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.electron.json`)
- Renderer-only TypeScript check: `npm run lint` (`tsc --noEmit -p tsconfig.json` — no ESLint configured; skip if already running `npm run typecheck`)

### Full Build, Dev & Packaging Checks (Slower)
- Production build (Electron main/preload + Vite renderer): `npm run build`
  - Electron bundle only (`dist-electron/main.mjs`, `dist-electron/preload.cjs`): `npm run build:electron`
  - Renderer bundle only (`dist/`): `npm run build:renderer`
- Unpacked Linux desktop bundle (`release/linux-unpacked/`): `npm run build:linux`
- Regenerate app icons (`assets/icon.png`, `assets/icon.svg`): `npm run generate:icon`
- Vite renderer dev server (browser preview on port `3000`; do not launch inside non-interactive agent containers): `npm run dev`
- Local Electron + Vite dev session (do not launch inside non-interactive agent containers): `npm run dev:electron`

## 3. Repository Invariants

Preserve these contracts whenever modifying code (see `CODEBASE_MAP.md` Section 3 for exact constants, cache caps, CLI flags, and paths):

1. **100% English UI & Code**: Keep all user-facing copy, tooltips, labels, error messages, and comments in `src/`, `electron/`, `scripts/`, and `install.sh` in English.
2. **Verbatim `.lrc` & Timing Integrity**: Never strip or corrupt raw lyric lines or timestamps in `src/utils/lrcParser.ts`, `src/utils/karaokeTiming.ts`, or `electron/storage.ts`. Keep sidecar `.lrc` read precedence over `<config>/lyrics/` and preserve `isCorruptedJuiceWrldCachedLrc` auto-refresh behavior.
3. **Large-Library Performance**: Keep library tables/grids virtualized (`@tanstack/react-virtual` in `src/components/LibraryView.tsx`), respect bounded `LRUCache` / `electron/diskCache.ts` caps (`CODEBASE_MAP.md` Section 3), and keep heavy waveform peak decoding off the UI thread (`src/workers/waveformWorker.ts`).
4. **AI Stems GPU/CPU & ROCm Compatibility**: In `electron/aiStems.ts`, preserve NVIDIA CUDA, AMD ROCm channel ordering, `HSA_OVERRIDE_GFX_VERSION`, Python 3.12 provisioning, Python 3.14 `beartype` handling, safe CPU fallback, multi-mode stem caching, and `vocals_dry.flac` AI De-Reverb support (`CODEBASE_MAP.md` Section 3).
5. **Electron Security & Allowlists**:
   - Keep `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` on both `BrowserWindow` instances (`mainWindow` and `miniWindow`) in `electron/main.ts`. `webviewTag: true` is retained intentionally on `mainWindow` for `<webview>` snippet embeds in `src/components/SnippetsVault.tsx` and `src/components/SnippetPlayer.tsx`, hardened by `will-attach-webview` (strips `preload`, forces `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, and allows only `http:` / `https:` guest URLs).
   - Expose main-process capabilities strictly via `electron/preload.ts` (`window.vaultApi`) and mirror browser fallbacks in `src/utils/vaultBridge.ts`.
   - Never bypass `isPathAllowed` in `electron/protocol.ts` or `ALLOWED_HOSTS` + atomic `juicewrld.io` slot pacing in `electron/apiProxy.ts`.
6. **Clean Child-Process, Watcher & Socket Teardown**: Preserve `before-quit` cleanup in `electron/main.ts` (`folderWatcher.stop()`, `stopActiveExportProcesses()`, `aiStemsManager.stopAllWorkers()` including `stopAllTransientProcesses()`, `mprisService.stop()`, `discordRpc.disconnect()`), track transient `ffmpeg`/CLI child processes in a `Set`, and ensure abort signals/streams close file descriptors cleanly.
7. **Storage Allowlist & Backup Schema Alignment**: Every `vaultApi.storage.read`/`write` and `readJsonStore`/`writeJsonStore` key must be present in `allowedStores` (`electron/storage.ts`). Keep backup export/restore/merge (`electron/storage.ts`, `src/utils/vaultBackup.ts`, `src/components/SettingsView.tsx`) aligned with allowlisted top-level keys and nested `settings.*` sub-objects (`theme`, `karaoke`, `eq`, etc.) while maintaining backward-compatible read/merge defaults for older backups.
8. **Key Type & Styling Contracts**:
   - `AudioTrack.producers` is `CreditPerson[]` (`{ name: string }`), not `string[]`.
   - `usePlayerStore` exposes `currentTrackId: string | null` (not `currentTrack`).
   - Do not reference undefined `--*` CSS variables; use only tokens defined in `src/index.css` or synced by `src/hooks/useAdaptiveTheme.ts`.
9. **Open-Source Privacy Hygiene**: Never commit personal usernames, hardcoded local home paths, API keys, tokens, `.env*`, `.aistudio/`, or uploaded chat assets (`public/assets/aistudio/`).
10. **Linux PipeWire / Web Audio Stability**: Route output sinks exclusively via `AudioContext.setSinkId` (never on `MediaElementAudioSourceNode`-captured `<audio>` elements), let `AudioContext` inherit the native PipeWire graph sample rate with `latencyHint: 'playback'`, keep inactive heavy DSP nodes (EQ, Lo-Fi, Convolver, 8D LFO) dynamically bypassed/stopped, keep `preampDb` active when EQ is bypassed, never run periodic stop-the-world `gc()` while audio is actively playing, and close all `AudioContext` instances cleanly on teardown.

## 4. Commit Conventions

Use **Conventional Commits** (`type(scope): imperative summary`), e.g.:
- `feat(vault-map): add producer satellite constellation lens`
- `fix(vault-map): isolate wheel zoom with non-passive listener`
- `refactor(tape-deck): split saved tapes into slide-out drawer`
- `test(bingo): cover 54-tile tiers and weekly boss reset`
- `docs(repo): reconcile CODEBASE_MAP, CHANGELOG, AGENTS, and README`

## 5. Mandatory Doc-Sync, Compatibility & Honest Reporting

- **Same-Turn / Same-Commit Sync**: Whenever files are added, renamed, deleted, or materially repurposed, update **`CODEBASE_MAP.md`** and add a concise bullet under **`CHANGELOG.md` → `## [Unreleased]`** in the same turn and commit. Update **`README.md`** whenever user-facing features, screenshots, CLI commands, or requirements change.
- **`vault-db.json` Backward Compatibility**: Keep persisted store schema changes additive with safe defaults on read (`electron/storage.ts` and `src/stores/*`) so existing user databases survive upgrades without data loss.
- **Honest Verification Reporting**: Only report tests, typechecks, or builds that you actually executed and observed passing in the current turn. For strictly docs-only changes, state that explicitly and report which fast verification checks (path/script checks, `npm run typecheck`, `npm test`) were still run.
