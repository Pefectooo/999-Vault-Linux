# 999 Vault — Agent Working Rules

Concise operating rules for coding agents working in this repository. Keep token usage low by routing via the map rather than scanning the tree.

---

## 1. Mandatory Reading Order

1. Read **`AGENTS.md`** (this file) first.
2. Read **`CODEBASE_MAP.md`** next, and use **Section 4 (`Quick-Lookup Routing`)** to jump directly to the relevant files.
3. **Avoid broad repository scans** (`find`, recursive `ls`, wide `grep`) unless `CODEBASE_MAP.md` flags a missing, renamed, or conflicting path.

---

## 2. Verified Commands

Run fast, scoped checks during iteration; run full checks before completing a task.

### Fast Per-Task Checks
- Targeted Vitest suite: `npx vitest run -t "<suite-or-test-pattern>"`
- Full unit test suite (`src/__tests__/core.test.ts`, 127 tests): `npm test` (runs `vitest run`)
- Renderer TypeScript check (`tsconfig.json`): `npm run lint` (runs `tsc --noEmit -p tsconfig.json`)
- Renderer + Electron TypeScript check: `npm run typecheck` (runs `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.electron.json`)

### Full Build & Packaging Checks (Slower)
- Full production build (Electron main/preload + Vite renderer): `npm run build`
  - Electron bundle only (`dist-electron/main.mjs`, `dist-electron/preload.cjs`): `npm run build:electron`
  - Renderer bundle only (`dist/`): `npm run build:renderer`
- Unpacked Linux desktop build (`release/linux-unpacked/`): `npm run build:linux`
- Regenerate app icons (`assets/icon.png`, `assets/icon.svg`): `npm run generate:icon`
- Local Electron dev session (do not launch inside non-interactive agent containers): `npm run dev:electron`

---

## 3. Repository Invariants

Preserve these contracts whenever modifying code:

1. **100% English UI & Code**: All user-facing copy, tooltips, labels, error messages, and source comments in `src/` and `electron/` must remain in English.
2. **Verbatim `.LRC` & Timing Integrity**: Never strip or alter raw lyric text or timestamps when parsing/caching in `src/utils/lrcParser.ts`, `src/utils/karaokeTiming.ts`, or `electron/storage.ts`. Keep sidecar `.lrc` read precedence over `<config>/lyrics/` and preserve `isCorruptedJuiceWrldCachedLrc` auto-refresh behavior.
3. **Large-Library Performance**: Keep library tables/grids virtualized (`@tanstack/react-virtual` in `src/components/LibraryView.tsx`), preserve bounded `LRUCache` / `electron/diskCache.ts` caps (`covers` 200 MB, `api` 50 MB, `waveforms` 20 MB), and keep heavy waveform peak computation off the UI thread (`src/workers/waveformWorker.ts`).
4. **AI Stems GPU/CPU & ROCm Compatibility**: In `electron/aiStems.ts`, preserve NVIDIA CUDA detection, AMD ROCm 7.2 channel ordering (including RDNA 4 `gfx1200`/`gfx1201`), `HSA_OVERRIDE_GFX_VERSION` mapping, Python 3.12 provisioning, safe CPU fallback, multi-mode stem caching (`fast`/`balanced`/`studio`), and `vocals_dry.flac` AI De-Reverb support.
5. **Electron Security & Allowlists**:
   - Keep `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` on `BrowserWindow` in `electron/main.ts`.
   - Expose main-process features strictly through `electron/preload.ts` (`window.vaultApi`) and mirror browser fallbacks in `src/utils/vaultBridge.ts`.
   - Never bypass `isPathAllowed` in `electron/protocol.ts` or `ALLOWED_HOSTS` + atomic `juicewrld.io` slot pacing in `electron/apiProxy.ts`.
6. **Clean Child-Process, Watcher & Socket Teardown**: Preserve `before-quit` cleanup in `electron/main.ts` (`folderWatcher.stop()`, `aiStemsManager.stopAllWorkers()`, `mprisService.stop()`, `discordRpc.disconnect()`), and ensure abort signals/streams close file descriptors cleanly.
7. **Key Type & Styling Contracts**:
   - `AudioTrack.producers` is `CreditPerson[]` (`{ name: string }`), not `string[]`.
   - `usePlayerStore` exposes `currentTrackId: string | null` (not `currentTrack`).
   - Only reference CSS variables defined in `src/index.css` / `src/hooks/useAdaptiveTheme.ts`; do not introduce undefined `var(--...)` fallbacks.
8. **Open-Source Privacy Hygiene**: Never commit hardcoded personal usernames, local user home paths, API keys, tokens, `.env*`, `.aistudio/`, or uploaded chat assets (`public/assets/aistudio/`).

---

## 4. Commit Conventions

Use **Conventional Commits** (`type(scope): imperative summary`), e.g.:
- `feat(vault-map): add producer satellite constellation lens`
- `fix(vault-map): isolate wheel zoom with non-passive listener`
- `refactor(tape-deck): split saved tapes into slide-out drawer`
- `test(bingo): cover 54-tile tiers and weekly boss reset`
- `docs(repo): update CODEBASE_MAP and CHANGELOG`

*(Note: `.git` history was not present in the bootstrap snapshot to inspect historical prefixes; adopt Conventional Commits going forward.)*

---

## 5. Mandatory Doc-Sync & Honest Reporting

- **Same-Turn / Same-Commit Sync**: Whenever files are added, renamed, deleted, or materially repurposed, update **`CODEBASE_MAP.md`** and add a concise bullet under **`CHANGELOG.md` → `## [Unreleased]`** in the same turn and commit.
- **No Unverified Claims**: Only report tests, typechecks, lints, or builds that you actually executed and observed passing in the current turn. If a check was not run or failed, state that explicitly.
