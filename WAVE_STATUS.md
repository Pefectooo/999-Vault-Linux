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

## Wave 2 of 3 — COMPLETED
- **Verified**: `npm run typecheck` (0 errors across renderer + electron), `npm test` (161/161 passed), `npm run build` (clean `dist-electron/` + `dist/` incl. `dist/worklets/clean-vocals-processor.js`), hygiene audit (`HYGIENE_AUDIT_CLEAN`).
- **Scope**:
  1. **`Clean Vocals` Studio DSP Overhaul** ([`public/worklets/clean-vocals-processor.js`](public/worklets/clean-vocals-processor.js), [`src/audio/vocalCleanerDsp.ts`](src/audio/vocalCleanerDsp.ts), [`src/audio/AudioEngine.ts`](src/audio/AudioEngine.ts), [`src/audio/wavExporter.ts`](src/audio/wavExporter.ts), [`src/audio/MashupEngine.ts`](src/audio/MashupEngine.ts), [`src/audio/clipRenderer.ts`](src/audio/clipRenderer.ts), [`src/stores/useStemsStore.ts`](src/stores/useStemsStore.ts), [`src/stores/usePlayerStore.ts`](src/stores/usePlayerStore.ts), [`src/components/VocalIsolatorControl.tsx`](src/components/VocalIsolatorControl.tsx)):
     - Rebuilt signal chain to studio order (`HPF 70/90/115 Hz` → `De-Mud 260–300 Hz` → `Hysteretic Downward Expander` → `Split-Band Dynamic De-Esser 5.2–8.5 kHz` → `Presence + Silky Air Shelf` → `Opto Leveler` → `Loudness-Matched Makeup` → `Soft Ceiling Limiter -1.5 dB`).
     - Added allocation-free `AudioWorkletProcessor` with automatic Web Audio envelope-follower + bandpass-sidechain fallback, click-free true-bypass routing (`Off`, `Hold A/B`, `Full Mix`, `Instrumental`), automatic `vocals_dry.flac` compensation (`Dry-tuned` pill), and collapsible `Fine Tune ▾` accordion persisted in `settings`.
  2. **`Ambient Lab` Calibrated Gain, Richness & 10-Channel/10-Preset Expansion** ([`src/audio/ambientPresets.ts`](src/audio/ambientPresets.ts), [`src/audio/AmbientSoundscapeEngine.ts`](src/audio/AmbientSoundscapeEngine.ts), [`src/stores/useAmbientStore.ts`](src/stores/useAmbientStore.ts), [`src/components/HomeDailyAndAmbientBento.tsx`](src/components/HomeDailyAndAmbientBento.tsx), [`src/components/AmbientLabModal.tsx`](src/components/AmbientLabModal.tsx), [`src/App.tsx`](src/App.tsx)):
     - Recalibrated RMS-normalized stereo noise beds + filter-insertion compensation + perceptual Master taper (`+20.3 dB` louder at `48%` Master / `68%` Rain; `-19.5 dBFS` at default `60%` Master) with `-2.0 dB` bus soft limiter & `<= -1.0 dBFS` WaveShaper ceiling.
     - Expanded `6` → `10` stereo channels (preserving all 6 original IDs) and `5` → `10` curated presets (preserving all 5 original IDs) + persisted custom preset save/delete (`settings.ambientLab`), leak-proof `AmbientEventScheduler` with organic stereo micro-events, live bus RMS meter, channel Solo/Mute/pan indicators, `Activity`, `Space` (`ConvolverNode` room reverb), `Mix Pocket` EQ, `+6 dB Boost`, `Play while paused`, and `Crack` thunder audition button.
- **Wave 1 & VelocityCut Compatibility Contract**: Preserved untouched (`294` Trophy Room achievements, `VAULT_RANKS`, Fullscreen Karaoke layout, `stemZipExporter.ts`, `vault-db.json` library schema, and read-only `~/.cache/999-vault/stems/` files).

---

## Wave 3 of 3 — PLANNED
- Lyric-driven Radio Mood station classifier overhaul.
- Clip Maker MP4 video export with burned-in karaoke lyrics.
