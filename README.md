# 999 Vault Linux

A native Linux desktop audio player, studio DSP workstation, and archive companion built for large local Juice WRLD libraries — featuring a Liquid Glass adaptive interface, local AI Vocal Isolation (BS-RoFormer / Mel-Band RoFormer), Fullscreen Karaoke, Cinema Visualizer, and live `juicewrld.io` + Genius metadata integration.

---

## Highlights & Features

### Native Local Audio Engine & Per-Device EQ Profiles
- **Zero-copy native streaming** via custom `vault-audio://` protocol (FLAC, WAV, MP3, M4A, OGG, OPUS) with fast virtualized browsing for libraries with thousands of tracks.
- **True Loudness Normalization (-14 LUFS) & Equal-Power Crossfade**: Per-track EBU R128 loudness analysis via `ffmpeg` cached in the local vault for consistent playback volume, paired with smooth equal-power (`cos`/`sin`) crossfades across standard tracks and active AI Stems.
- **Interactive Waveform with 8 Cue Points & Draggable A–B Loop**: Drop up to 8 color-coded Cue pins (`1–8` to jump, `Shift+1–8` to set), drag A/B loop handles directly on the waveform, and send any A–B selection straight to Clip Maker in one click.
- **10-Band Parametric Equalizer, Slowed + Reverb & Per-Device Audio Profiles**: Procedural convolution reverb, customizable speed/decay/wet mix, plus automatic **Per-Device EQ / Volume Profiles** that remember your headphones vs. speakers over PipeWire / PulseAudio hot-plug events.
- **Persistent Spotify-style playback history** (unlimited Previous track traversal), **Startup Session Resume** (restores your exact last track, timestamp, Up Next queue, shuffle, and repeat mode paused on launch with optional auto-play), Smart Shuffle with 50-track anti-repeat & Rare Gems weighting, Sleep Timer with 10s fade-out, and Smart Silence Trimmer (`-55 dB` leading/trailing silence auto-skip).

### AI Vocal Isolator, Vocal Cleaner, Mashup Studio & Stems Vault
- **One-click Linux setup** in **Settings → AI Stems**: automatically provisions an isolated Python `venv` in `~/.config/999-vault-linux/venv`, detects **NVIDIA CUDA** and **AMD ROCm GPUs** — including native **ROCm 7.2** builds for **RDNA 4 (`gfx1200` / `gfx1201`, RX 9060 XT / RX 9070 XT)**, automatic `HSA_OVERRIDE_GFX_VERSION` for RDNA2/RDNA3 consumer cards, live GPU compute kernel verification, automatic Python 3.12 provisioning on Python 3.14 distros, and safe multi-threaded CPU fallback — and downloads RoFormer weights to `~/.config/999-vault-linux/models/`.
- **Fast GPU Inference & Multi-Mode Per-Song Versions**: configurable **Fast** (`FP16 --use_autocast · Batch 4 · Overlap 2`), **Balanced** (`FP16 · Batch 4 · Overlap 4`), and **Studio Max** (`FP32 · Batch 2 · Overlap 8`) modes with automatic conservative-GPU and CPU safety fallback, live active device indicator (`AMD GPU` / `CUDA GPU` / `CPU`), and **multi-version per-track caching** — separate a song quickly in Fast/Balanced first, then generate and keep an additional **Studio Max** version of the exact same song and switch between cached versions instantly.
- **Hybrid Acapella Vocal Cleaner (Live DSP + AI De-Reverb)**: Instant ON/OFF vocal polish toggle with 3 cleanliness tiers (**Light**, **Studio**, **Ultra Dry** — high-pass sub cut, bleed notch, presence polish, de-esser, soft-knee bleed gate, and brickwall limiter) running exclusively on the isolated vocal bus, plus optional local **AI De-Reverb** (`dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt`) cached per song as `vocals_dry.flac` with instant live hot-swapping.
- **Mashup Studio (2-Track Vocal + Beat Mixer)**: Dedicated dual-deck mixer pairing **Deck A (Vocals)** from one track with **Deck B (Instrumental)** from another — automatically loads cached AI stems (with 1-click AI separation), matches half-time/double-time **BPM**, checks **Camelot harmonic key compatibility**, adjusts semitone pitch & millisecond beat-grid alignment, applies Vocal Cleaner DSP + crossfader, and renders offline to **FLAC**, **MP3 320 kbps**, or **WAV**.
- **Stems Vault & Background Batch Queue**: Dedicated **Stems Vault** sidebar view displaying all disk-cached stem songs, cached quality modes, AI De-Reverb status, and disk usage (`MB`), plus a sequential **Batch AI Stems Queue** to separate multiple tracks or entire playlists in the background while you keep listening.
- **Millisecond-accurate dual-stem playback & Apple Music Sing controls**: Seamlessly switches the active song into phase-locked Vocals + Instrumental Web Audio tracks routed through the full DSP chain (Slowed + Reverb, 10-band EQ, Studio FX, and KaraokeClock), with quick **Full Mix / Acapella / Instrumental** modes and a smooth **0–100% Vocal Volume** slider in the Player Bar, Fullscreen Karaoke, and Studio FX Lab.

### Clip Maker, Studio FX Lab & Command Palette (`Ctrl+K`)
- **Clip Maker (`C`)**: Zoomed interactive waveform trimmer with draggable Start/End handles, precise `mm:ss.d` inputs, quick duration presets (`15s` / `30s` / `60s` / `From A–B Loop`), Fade-In/Fade-Out, Full/Vocals/Instrumental source selector, offline export to **FLAC / MP3 320 kbps / WAV**, and 1-click **Save as Snippet** into the Snippets Vault.
- **Studio FX Lab & Offline Renderer**: Real-time Web Audio effects (**8D Spatial Orbit**, **Nightcore / Sped-Up**, **Vinyl / Cassette Lo-Fi**) and offline export of Active Mix, Cleaned Acapella Vocal, or Instrumental to **FLAC**, **MP3 320 kbps**, or **WAV**.
- **Upgraded `Ctrl+K` Command Palette & Keyboard Shortcuts Cheat Sheet (`?`)**: Instant searchable shortcut reference (`?`), responsive global tooltips on every icon button, and `Ctrl+K` quick actions (`>` commands, `#` era/producer filter) covering Mashup Studio, Clip Maker, AI Stems, Cue Points, Device EQ Profiles, and Backups.

### Cinema Visualizer (Fullscreen / Second Monitor)
- Dedicated 60fps canvas visualizer with **Spinning Vinyl**, **Retro Cassette Deck**, and **Live Frequency Spectrum** scenes, optional synced lyrics stage with collision-free HUD clearance, and quick access to Studio FX Lab and Equalizer right from fullscreen.

### Fullscreen Karaoke, Unified Visual Polish & Interactive Queue Drawer
- **Seamless Fullscreen Player**: Unclipped ambient cover lighting, subtle anti-banding film-grain dithering on dark backdrops, 650ms dual-layer cover & background crossfades on track change, a streamlined single-row header, and a unified floating bottom dock.
- **Cross-Theme Visual Cohesion (100% English UI)**: Unified theme-aware tokens across every Theme Preset, Surface Material (`Liquid Glass`, `Frosted Glass`, `Flat Matte`, `Crisp Border`, `Elevated`), Corner Style, and all 7 Player Dock Styles with consistent English copy and tooltips across the entire app.
- **Drag-and-Drop Up Next & History Queue Drawer**: Reorder upcoming tracks with crisp insertion indicators, promote any track to **Play Next** in one click, **Shuffle Remaining** without touching the active track, filter live by title/artist/album, track total remaining runtime, and switch between **Up Next** and **History**.
- Sub-millisecond interpolated `KaraokeClock` supporting word-by-word and syllable-paced `.LRC` syncing, 16 curated visual presets, 3-dot instrumental countdown breaks, per-song persistent sync offset (`[` / `]`), interactive `.LRC` retiming drawer, and sidecar `.lrc` batch sync.
- Integrated **Up Next**, **Lyrics**, **Notes & Genius Annotations**, and clickable **Credits** panels.

### Library Power Tools, Local BPM/Key Analyzer, Archive & Games
- **Multi-Select Bulk Actions & Batch Tag Editor**: Select multiple tracks in Table or Grid view (`Shift+Click` range select, `Ctrl+A` select all, `Esc` clear) to batch-edit Era, Status, Album/Project, Year, Producers, 5-Star Ratings, and Custom Tags with explicit opt-in field checkboxes, or send selections directly to Playlists, Local BPM/Key Analysis, or the AI Stems Queue.
- **Local Auto BPM & Musical Key Analyzer**: 100% offline Web Audio DSP tempo (onset autocorrelation) and musical key (Goertzel chromagram + Krumhansl–Schmuckler profile) detector with Camelot Wheel mapping — runnable on single tracks, Mashup Studio decks, or as a cancelable background batch job.
- **Custom Collector Tags, 5-Star Track Ratings & Quick Inline Metadata Editor**: Rate tracks 1–5★, attach custom `#tags` (with collector presets like `Grail`, `Late Night`, `Studio`, `Hype`), drag-and-drop PNG/JPG/WebP/GIF images directly onto cover art in Song Info or Cover Picker, and edit any track's metadata inline in one modal.
- **Live Folder Watcher**: Automatic background directory monitoring in Electron that incrementally imports newly dropped audio files and cleans up deleted files without requiring a full manual rescan (configurable in Settings).
- **Smart Library Filters**: Filter your local library by **BPM range** (with hip-hop/trap presets), **Camelot Key**, **Audio Quality** (`Lossless`, `320k`, `Standard/Low`), **Star Rating** (`1★–5★`), **Custom Tag**, and **Audit Flags** (`Missing Cover`, `Missing .LRC`, `Missing BPM / Key`, `Untagged`, `Has AI Stems`, `Has Cue Points`), and save any active filter as a live **Smart Playlist**.
- **Vault Backup & Restore with Preview + Merge**: Inspect any `.json` backup before restoring (tracks, favorites, ratings, custom tags, playlists, Cue points, chapters, lyrics, EQ device profiles) and choose non-destructive **Merge** or full **Replace**.
- **Chronological Tracker & Timeline**: Live `juicewrld.io` catalog matched against your local vault with clickable credits, studio locations, and date filters.
- **Vault Completionist Map & Same-Night Studio Explorer**: Track Era & Producer completion percentages, collector badges, and discover songs recorded on the exact same night or studio.
- **Smart Playlists & DJ Harmonic Sorting**: Dynamic rule-based playlists plus Camelot Wheel BPM/Key harmonic ordering.
- **A/B Version Comparator**: Instantly switch and compare alternate local versions (`OG`, `v2`, `Session Edit`, `FLAC` vs `MP3`) synced to the exact timestamp.
- **999 Vaultle (Daily Guessing Games)**: 4 playable modes (**Audio Guess**, **Lyric Guess**, **Era & Year**, **Unsurfaced Snippets**) with deterministic Daily Challenge streaks and Endless Practice using hybrid `juicewrld.io` + local audio playback.
- **Snippets Vault, Smart Era/Mood Radio & Listening Stats (Wrapped)**.

### Native Linux Desktop Integrations
- **MPRIS2 (`org.mpris.MediaPlayer2.vault999`)** for KDE, GNOME, Hyprland/Waybar, and hardware media keys.
- **Discord Rich Presence** via direct Linux Unix IPC socket (native, Flatpak, Snap, Vesktop, Equibop) with cover art and live playback progress bar.
- **Native Desktop Notifications (`libnotify`)** and always-on-top **Floating Mini-Player**.

---

## Requirements

- **Linux** (X11 or Wayland)
- **Node.js 20+** and **npm**
- *(Optional, for AI Vocal Isolator)* **Python 3.10–3.14** (automatic Python 3.12 provisioning for GPU wheels + Python 3.14 RoFormer compatibility), `python3-venv`, and `ffmpeg` (**NVIDIA CUDA** & **AMD ROCm** GPU acceleration supported, with multi-core CPU fallback)

---

## Installation (Linux)

Clone the repository and run the automated installer script:

```bash
git clone <your-repo-url>
cd 999-vault-linux
chmod +x install.sh
./install.sh
```

The installer builds the production Electron bundle and creates:
- App bundle: `~/.local/share/999-vault-linux`
- CLI launcher: `~/.local/bin/999-vault`
- Desktop & Application menu shortcuts (`.desktop`) with icons

To uninstall (your local database in `~/.config/999-vault-linux/` is preserved):

```bash
./install.sh --uninstall
```

---

## Development & Scripts

```bash
# Install dependencies
npm install

# Run Electron + Vite renderer in dev mode
npm run dev:electron

# Build Electron main/preload + React renderer
npm run build

# Build unpacked Linux desktop bundle
npm run build:linux

# Run unit tests (Vitest)
npm test

# Type-check renderer & Electron main process
npm run typecheck
```

---

## Persistent Data & Cache Paths

All user data stays 100% local on your machine and is preserved across app updates:

| Path | Contents |
| --- | --- |
| `~/.config/999-vault-linux/vault-db.json` | Library index, auto-tagged metadata, synced `.LRC` cache, playlists, listening stats, and settings |
| `~/.config/999-vault-linux/venv/` | Isolated Python virtual environment for `audio-separator` |
| `~/.config/999-vault-linux/models/` | Downloaded BS-RoFormer / Mel-Band RoFormer model weights |
| `~/.cache/999-vault/stems/` | Cached lossless FLAC vocals & instrumental stems (configurable size cap in Settings) |

---

## Tech Stack

- **Desktop & Backend**: Electron, TypeScript, Node.js, `@particle/dbus-next`, `music-metadata`
- **Frontend**: React 19, Tailwind CSS v4, Zustand, `@tanstack/react-virtual`, Lucide Icons, Web Audio API
- **AI Stems Engine**: Python `audio-separator` (BS-RoFormer / Mel-Band RoFormer)
- **Testing & Bundling**: Vite, esbuild, electron-builder, Vitest

---

## License

MIT
