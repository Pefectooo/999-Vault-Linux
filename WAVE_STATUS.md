# 999 Vault — Update Wave Status

## Wave 1 of 3 — COMPLETED
- **Verified**: `npm run typecheck` (0 errors), `npm test` (154/154 passed, incl. `unzip -t` + SHA-256 ZIP verification), `npm run build` (clean `dist-electron/` + `dist/`), hygiene audit (`HYGIENE_AUDIT_CLEAN`).
- **Scope**:
  1. **Fullscreen Karaoke UI cleanup** ([`KaraokeViewer.tsx`](src/components/KaraokeViewer.tsx)):
     - Removed duplicate `S+R` button from the left track metadata card; balanced `Like` and `Covers` in an equal `grid-cols-2` row with `aria-label`s.
     - Preserved `SlowedReverbControl` exclusively in the top-right fullscreen toolbar.
     - Docked the `Style` drawer flush against the right edge of the fullscreen viewport outside the centered `max-w-[1440px]` container, with zero overlap against the top bar or bottom player dock.
  2. **AI Vocal Isolator — `.zip` Stem Pack Export** ([`electron/stemZipExporter.ts`](electron/stemZipExporter.ts), [`electron/main.ts`](electron/main.ts), [`electron/preload.ts`](electron/preload.ts), [`src/utils/vaultBridge.ts`](src/utils/vaultBridge.ts), [`src/stores/useStemsStore.ts`](src/stores/useStemsStore.ts), [`src/components/VocalIsolatorControl.tsx`](src/components/VocalIsolatorControl.tsx), [`src/components/StemsVaultView.tsx`](src/components/StemsVaultView.tsx)):
     - Zero-dependency pure-Node streaming STORE-mode (`method 0`) + IEEE CRC-32 + UTF-8 (`0x0800`) atomic `.zip` writer (no external `zip` CLI, no `shell: true`).
     - Packs `Vocals` + `Instrumental` + optional `vocals_dry.flac` + optional `.lrc` + `README.txt` with canonical `realpath` checks and Zip-Slip filename sanitization.
     - Strict read-only reads against `~/.cache/999-vault/stems/` and `lyrics/`.
  3. **Trophy Room Expansion & Dynamic Placeholder Fix** ([`src/utils/achievements.ts`](src/utils/achievements.ts), [`src/stores/useXpStore.ts`](src/stores/useXpStore.ts), [`src/components/StatsView.tsx`](src/components/StatsView.tsx), [`src/components/HomeCollectorStrip.tsx`](src/components/HomeCollectorStrip.tsx), [`src/components/ProgressionHudOverlay.tsx`](src/components/ProgressionHudOverlay.tsx), [`src/components/WrappedCardModal.tsx`](src/components/WrappedCardModal.tsx)):
     - Replaced stale `"Search 136 trophies..."` placeholder and `"206 trophies"` copy with dynamic catalog totals.
     - Expanded catalog from `206` → **`294` unique achievements** (`33,345` max Trophy Score, `48` secrets, `73` chained across 18 chains) preserving all `206` baseline IDs and all `VAULT_RANKS` absolute thresholds.
     - Instrumented `stemZipExports` telemetry (optional field on `XpProfileData`; bumped `seenUnlockedAchievementIds` cap to `600`).
- **VelocityCut Compatibility Contract**: Preserved untouched (`vault-db.json` top-level `version`, `updatedAt`, `stores.library.tracks[]` fields, and `~/.cache/999-vault/stems/` naming `instrumental.flac`, `vocals.flac`, `vocals_dry.flac`, `meta.json`).

---

## Wave 2 of 3 — PLANNED
- `Clean Vocals` DSP chain overhaul.
- `Ambient Lab` volume, richness, and preset expansion.

---

## Wave 3 of 3 — PLANNED
- Lyric-driven Radio Mood station classifier overhaul.
- Clip Maker MP4 video export with burned-in karaoke lyrics.
