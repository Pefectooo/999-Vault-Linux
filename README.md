# 999 Vault Linux

A native Linux desktop audio player, studio DSP workstation, and archive companion built for large local Juice WRLD libraries — featuring a Liquid Glass adaptive interface, local AI Vocal Isolation (BS-RoFormer / Mel-Band RoFormer), Fullscreen Karaoke, Cinema Visualizer, and live `juicewrld.io` + Genius metadata integration.

---

## Highlights & Features

### Native Local Audio Engine
- **Zero-copy native streaming** via custom `vault-audio://` protocol (FLAC, WAV, MP3, M4A, OGG, OPUS) with fast virtualized browsing for libraries with thousands of tracks.
- **Persistent Spotify-style playback history** (unlimited Previous track traversal), Smart Shuffle with 50-track anti-repeat & Rare Gems weighting, A-B loop points, Sleep Timer with 10s fade-out, and Smart Silence Trimmer (`-55 dB` leading/trailing silence auto-skip).
- **10-Band Parametric Equalizer & Slowed + Reverb DSP** with procedural convolution reverb, customizable speed/decay/wet mix, and per-device audio output routing.

### AI Vocal Isolator (BS-RoFormer / Mel-Band RoFormer)
- **One-click Linux setup** in **Settings → AI Stems**: automatically provisions an isolated Python `venv` in `~/.config/999-vault-linux/venv`, detects **NVIDIA CUDA** and **AMD ROCm GPUs** — including native **ROCm 7.2** builds for **RDNA 4 (`gfx1200` / `gfx1201`, RX 9060 XT / RX 9070 XT)**, automatic `HSA_OVERRIDE_GFX_VERSION` for RDNA2/RDNA3 consumer cards, live GPU compute kernel verification, automatic Python 3.12 provisioning on Python 3.14 distros, and safe multi-threaded CPU fallback — and downloads RoFormer weights to `~/.config/999-vault-linux/models/`.
- **Fast GPU Inference & Multi-Mode Per-Song Versions**: configurable **Fast** (`FP16 --use_autocast · Batch 4 · Overlap 2`), **Balanced** (`FP16 · Batch 4 · Overlap 4`), and **Studio Max** (`FP32 · Batch 2 · Overlap 8`) modes with automatic conservative-GPU and CPU safety fallback, live active device indicator (`AMD GPU` / `CUDA GPU` / `CPU`), and **multi-version per-track caching** — separate a song quickly in Fast/Balanced first, then generate and keep an additional **Studio Max** version of the exact same song and switch between cached versions instantly.
- **Non-blocking background separation** with live percentage progress while your current track continues playing uninterrupted.
- **Millisecond-accurate dual-stem playback** seamlessly switches the active song into phase-locked Vocals + Instrumental Web Audio tracks routed through the full DSP chain (Slowed + Reverb, 10-band EQ, Studio FX, and KaraokeClock).
- **Apple Music Sing-style controls** available in the Player Bar, Fullscreen Karaoke, and Studio FX Lab: quick **Full Mix / Acapella / Instrumental** modes, smooth **0–100% Vocal Volume** slider, instant local FLAC stem caching (`~/.cache/999-vault/stems/<hash>/`) with configurable cache cap & cleanup, and **Export Isolated Vocals / Instrumental** from any track's right-click menu.

### Studio FX Lab & Offline WAV Export
- Real-time Web Audio effects: **8D Spatial Orbit**, **Nightcore / Sped-Up**, **Vinyl / Cassette Lo-Fi** (warm saturation + procedural crackle), and integrated **AI Vocal Isolator**.
- **Offline 16-bit Lossless WAV Renderer** exports your current track with all active DSP effects, EQ, and Slowed + Reverb baked directly to disk.

### Cinema Visualizer (Fullscreen / Second Monitor)
- Dedicated 60fps canvas visualizer with **Spinning Vinyl**, **Retro Cassette Deck**, and **Live Frequency Spectrum** scenes, optional synced lyrics stage, and quick access to Studio FX Lab and Equalizer right from fullscreen.

### Fullscreen Karaoke & Live Lyrics
- Sub-millisecond interpolated `KaraokeClock` supporting word-by-word and syllable-paced `.LRC` syncing, 16 curated visual presets, 3-dot instrumental countdown breaks, per-song persistent sync offset (`[` / `]`), interactive `.LRC` retiming drawer, and sidecar `.lrc` batch sync.
- Integrated **Up Next**, **Lyrics**, **Notes & Genius Annotations**, and clickable **Credits** panels.

### Archive, Discovery & Games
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
