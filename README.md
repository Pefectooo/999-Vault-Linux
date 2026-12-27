<div align="center">

<img src="assets/icon.png" alt="999 Vault Logo" width="116" height="116" />

# 999 Vault (Linux)

**Native Linux desktop audio workstation, local AI stems studio, and interactive archive built for massive Juice WRLD libraries.**

[![Platform](https://img.shields.io/badge/Platform-Linux%20(X11%20%7C%20Wayland)-FCC624?style=for-the-badge&logo=linux&logoColor=black)](#native-linux-desktop-integrations)
[![Electron](https://img.shields.io/badge/Electron-45-47848F?style=for-the-badge&logo=electron&logoColor=white)](#tech-stack)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](#tech-stack)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](#tech-stack)
[![AI Stems](https://img.shields.io/badge/AI%20Stems-CUDA%20%7C%20ROCm%207.2%20%7C%20CPU-8A2BE2?style=for-the-badge&logo=pytorch&logoColor=white)](#ai-vocal-isolator-vocal-cleaner--mashup-studio)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge)](#license)

<p>
  <a href="#screenshots">Screenshots</a> •
  <a href="#architecture--audio-dsp-pipeline">Architecture</a> •
  <a href="#audio-engine--studio-dsp">Audio &amp; DSP</a> •
  <a href="#ai-vocal-isolator-vocal-cleaner--mashup-studio">AI Stems &amp; Mashup</a> •
  <a href="#archival-tools-999-tape-deck--bar-finder">Tape Deck &amp; Archive</a> •
  <a href="#games-tournaments--collector-progression">Games &amp; XP</a> •
  <a href="#installation-linux">Install</a>
</p>

<br />

<img src="docs/screenshots/home-hub.png" alt="999 Vault (Linux) — Home Hub & Liquid Glass Interface" width="100%" />

<sub><i><b>Home Hub</b> — Liquid Glass adaptive workspace with Collector XP progression, Daily Quests, Ready-on-Deck quick launch, vault lossless/lyrics telemetry, and live right-hand Lyrics &amp; Queue dock.</i></sub>

</div>

---

## Overview

**999 Vault (Linux)** transforms a local collection of thousands of `FLAC`, `WAV`, `MP3`, `M4A`, `OGG`, and `OPUS` files into a zero-latency desktop music player, real-time Web Audio DSP rack, local AI stem-separation studio, and collector archive — **100% local-first** with native Linux D-Bus, PipeWire/PulseAudio, and Unix IPC integrations.

| Pillar | What It Delivers |
| --- | --- |
| **Zero-Copy Local Playback** | Custom `vault-audio://` protocol, virtualized tables/grids for 2,500+ tracks, `-14 LUFS` loudness normalization, 6 transition engines, 10-band EQ, and per-device PipeWire/PulseAudio profiles |
| **Local AI Stems & Mashups** | One-click **BS-RoFormer / Mel-Band RoFormer** separation on **NVIDIA CUDA**, **AMD ROCm 7.2** (including RDNA 4 `gfx1200`/`gfx1201`), or CPU — with **AI De-Reverb**, live **Vocal Cleaner DSP**, and dual-deck **Mashup Studio** |
| **Studio & Creation Suite** | **999 Tape Deck** (Side A / Side B mixtape sequencer + 1200×1200 PNG Cover & Poster Studio), **Clip Maker**, **Studio FX Lab**, **Ambient Lab**, **LRC Creator**, and **Shareable Lyric Cards** |
| **Deep Archival Intelligence** | Live `juicewrld.io` + **Genius** metadata & annotations, 12-era **Vault Completionist Map**, **Bar Finder** full-vault lyric concordance, offline **BPM/Key + Camelot** analyzer, and **A/B Version Comparator** |
| **Games & Collector Endgame** | **999 Vaultle** (4 modes), **Vault Arena** (3 modes), **Vault Bingo**, **Grail Brackets & Tier Lists**, **Anti-Cheat Verified Plays**, **XP / Perk Tree / Prestige**, and **Collector Passport PNG** |
| **Native Linux Integration** | **MPRIS2** (`org.mpris.MediaPlayer2.vault999`), direct Linux Unix IPC **Discord Rich Presence** (native, Flatpak, Snap, Vesktop, Equibop), **`libnotify`** alerts, and Wayland/X11 **Floating Mini-Player** |

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/library.png" alt="Local Library — Virtualized Track Table & Smart Filters" />
      <br />
      <strong>Local Library &amp; Smart Filters</strong>
      <br />
      <sub>Virtualized List/Compact/Grid views, 5★ ratings, custom <code>#tags</code>, era badges, BPM/Key readiness, bulk actions, and <code>.M3U8</code> import/export.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/tape-deck.png" alt="999 Tape Deck — Side A / Side B Mixtape Sequencer" />
      <br />
      <strong>999 Tape Deck (Side A / Side B Sequencer)</strong>
      <br />
      <sub>Drag-and-drop archival mixtapes with animated dual cassette reels, Side A/B splitting, auto-build presets, and 1200px PNG Cover &amp; Poster Studio.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/tape-deck-studio.png" alt="999 Tape Deck — Cover & Poster Studio" />
      <br />
      <strong>Cover &amp; Poster Studio (1200×1200 PNG)</strong>
      <br />
      <sub>5 studio pressing templates (<code>Obsidian Vinyl</code>, <code>Editorial 999</code>, <code>Collage Grid</code>, <code>Gradient Grain</code>, <code>Cassette J-Card</code>), custom palettes, and tracklist poster export.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/bar-finder.png" alt="Bar Finder — Full-Vault Lyric Concordance" />
      <br />
      <strong>Bar Finder (Full-Vault Lyric Concordance)</strong>
      <br />
      <sub>Search every local <code>.lrc</code> by Exact Phrase, All Words, or Rhyme End with auto-mined <code>#Vault Motifs</code> and 1-click exact-second <b>Jump to Bar</b>.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/grail-arena.png" alt="Grail Brackets & Tier Lists — 1v1 Elimination Tournament" />
      <br />
      <strong>Grail Brackets &amp; Tier Lists</strong>
      <br />
      <sub>8 / 16 / 32-track 1v1 elimination brackets with instant inline audio preview, BPM/Key metadata, undo history, and custom <code>S+</code> to <code>D</code> tier boards.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/mashup-studio.png" alt="Mashup Studio — Dual-Deck AI Vocal & Beat Mixer" />
      <br />
      <strong>Mashup Studio (Dual-Deck Stem Mixer)</strong>
      <br />
      <sub>Pair AI-isolated Dry Vocals (De-Reverb + Vocal Cleaner DSP) with any instrumental — BPM sync, semitone pitch shift, ms offset nudge, and lossless FLAC/MP3/WAV export.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/fullscreen-karaoke.png" alt="Fullscreen Karaoke, Official Session Lore & Genius Annotations" />
      <br />
      <strong>Fullscreen Karaoke, Lore &amp; Genius Annotations</strong>
      <br />
      <sub>Unclipped adaptive cover lighting, word-synced <code>KaraokeClock</code>, Official Session Lore, clickable Genius breakdowns, and floating Player Dock.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/vaultle-games.png" alt="999 Vaultle, Vault Arena & Bingo" />
      <br />
      <strong>999 Vaultle, Vault Arena &amp; Bingo</strong>
      <br />
      <sub>Deterministic daily challenges &amp; endless practice across Audio Guess, Lyric Guess, Era &amp; Year, Unsurfaced Grails, 3 Arena modes, and Weekly Bingo.</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/stats-xp.png" alt="Listening Stats, Wrapped & Collector XP Hub" width="100%" />
      <br />
      <strong>Listening Stats, Wrapped &amp; Collector XP Hub</strong>
      <br />
      <sub>Anti-cheat verified play counts (70%+ threshold), Daily Listening Goal, Collector XP &amp; Source Breakdown, 2x XP Overdrive, Session Combo, Streak Shield, Interactive Wrapped, and Collector Passport PNG export.</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>View Additional Screenshot: Chronological Tracker &amp; Timeline (2,400+ Track Archive)</b></summary>
<br />
<img src="docs/screenshots/tracker-timeline.png" alt="Chronological Tracker & Timeline matched against local library" width="100%" />
</details>

---

## Architecture & Audio DSP Pipeline

### Desktop Process & Subsystem Architecture

```mermaid
flowchart TB
  subgraph Renderer["React 19 Renderer (Vite 8 + Tailwind v4)"]
    direction LR
    UI["Workspace UI\n18 Views & 20+ Modals"] <--> ZUSTAND["State Layer\n18 Zustand Stores"]
    ZUSTAND <--> AUDIO["Audio & Sync\nWeb Audio DSP · KaraokeClock"]
  end

  subgraph Preload["Context-Isolated Preload Bridge"]
    IPC["vaultBridge IPC API"]
  end

  subgraph Main["Electron Main Process (Node.js / TypeScript)"]
    direction LR
    PROTO["Custom Protocols\nvault-audio:// & vault-art://"]
    STORE["Atomic Storage & Watcher\nvault-db.json · .lrc · Live Watch"]
    PROXY["Rate-Limited API Proxy\njuicewrld.io & Genius"]
    STEMS["AI Stems Engine\nPython venv · CUDA / ROCm / CPU"]
    LINUX["Native Linux Daemons\nMPRIS2 · Discord IPC · libnotify"]
  end

  ZUSTAND <--> IPC
  IPC <--> PROTO
  IPC <--> STORE
  IPC <--> PROXY
  IPC <--> STEMS
  IPC <--> LINUX
```

### Real-Time Web Audio DSP Signal Chain

Every standard track and phase-locked AI Stem pair routes through a glitch-free, dual-deck Web Audio graph:

```mermaid
flowchart LR
  DA["Deck A / Deck B\n(Equal-Power Crossfade &\n6 Transition Engines)"] --> NORM
  SV["AI Vocals Stem"] --> VDSP["Vocal Cleaner Bus\nHPF → Bleed Notch → Presence\n→ De-Esser → RMS Gate → Limiter"] --> NORM
  SI["AI Instrumental Stem"] --> NORM
  NORM["-14 LUFS\nLoudness Gain"] --> PRE["Preamp"]
  PRE --> EQ["10-Band Parametric EQ\n32Hz – 16kHz"]
  EQ --> BASS["Bass Shelf"]
  BASS --> COMP["Soft Limiter /\nDynamicsCompressor"]
  COMP --> REV["Parallel Dry / Wet\nConvolution Reverb\n& Tape Saturation"]
  REV --> PAN["8D Spatial\nStereoPanner"]
  PAN --> MASTER["Master Gain"]
  MASTER --> FFT["60fps FFT\nAnalyserNode"]
  FFT --> OUT["PipeWire / PulseAudio\nOutput Sink"]
```

---

## Audio Engine & Studio DSP

### Playback & Transition Engines
- **Zero-Copy Native Streaming**: Serves local `FLAC`, `WAV`, `MP3`, `M4A`, `OGG`, and `OPUS` directly via `vault-audio://` with HTTP range support and periodic GC memory sweeping for long listening sessions.
- **6 Seamless Transition Styles**:
  - `Smooth Crossfade` — Equal-power (`cos`/`sin`) overlapping blend across both standard tracks and active AI Stems
  - `Vinyl Brake Stop` — Turntable spin-down pitch drop into the next track
  - `Concert Echo Out` — Lush hall reverb wash tail blending into the intro
  - `DJ Filter Sweep` — Resonant low-pass sweep out and sweep back in
  - `Clean Dip Fade` — Smooth dip to silence before fading the next track in
  - `Gapless Direct` — Sample-tight handoff with zero overlap
- **True Loudness Normalization (`-14 LUFS`)**: Per-track EBU R128 loudness measurement via `ffmpeg` cached in `vault-db.json` for consistent volume across leaks, demos, and mastered releases.
- **Interactive Waveform, 8 Cue Points & A–B Loop**: Drop up to 8 color-coded Cue pins (`1–8` jump, `Shift+1–8` set), drag A–B loop handles on the waveform, and send any selection straight to **Clip Maker** in one click.
- **10-Band Parametric EQ & Per-Device Audio Profiles**: Full `32 Hz` – `16 kHz` graphic/parametric EQ with 6 studio presets (`Flat`, `Bass Boost`, `808 & Sub`, `Vocal Clarity`, `Studio Reference`, `Late Night`) plus automatic **Per-Device EQ & Volume Profiles** that hot-swap when connecting headphones, DACs, or speakers over PipeWire / PulseAudio.
- **Slowed + Reverb, Studio FX Lab & Ambient Soundscape Lab**: Procedural impulse-response convolution reverb with custom speed/decay/wet mix, **8D Spatial Orbit**, **Nightcore / Sped-Up**, **Vinyl / Cassette Lo-Fi**, layered **Ambient Soundscapes** (rain, vinyl crackle, studio hum, night ambience), and offline rendering to **FLAC**, **MP3 320 kbps**, or **WAV**.
- **Clip Maker (`C`)**: Zoomed interactive waveform trimmer with `mm:ss.d` precision, `15s` / `30s` / `60s` / `From A–B Loop` presets, fade-in/out, Full / Vocals / Instrumental stem source selector, offline audio export, and 1-click **Save as Snippet**.
- **Session Quality-of-Life**: Persistent Spotify-style history, **Startup Session Resume** (exact track, timestamp, queue, shuffle, repeat), Smart Shuffle (50-track anti-repeat + Rare Gems weighting), Sleep Timer with 10s fade-out, and Smart Silence Trimmer (`-55 dB`).

---

## AI Vocal Isolator, Vocal Cleaner & Mashup Studio

### One-Click Local Linux AI Setup (`Settings → AI Stems`)
999 Vault provisions an isolated Python virtual environment in `~/.config/999-vault-linux/venv` and downloads **BS-RoFormer / Mel-Band RoFormer** model weights to `~/.config/999-vault-linux/models/` — no manual conda or pip debugging required.

| Hardware Target | Support & Automatic Handling |
| --- | --- |
| **NVIDIA GPUs (CUDA)** | Automatic CUDA detection and PyTorch CUDA wheel provisioning |
| **AMD RDNA 4 (`gfx1200` / `gfx1201`)** | Native **ROCm 7.2** builds for RX 9060 XT / RX 9070 XT with live compute kernel verification |
| **AMD RDNA 2 / RDNA 3** | Automatic `HSA_OVERRIDE_GFX_VERSION` environment injection for consumer Radeon cards |
| **Rolling Distros (Python 3.14)** | Automatic Python 3.12 provisioning for GPU wheels + Python 3.14 `beartype` compatibility prelude |
| **CPU Fallback** | Safe multi-threaded CPU inference with automatic fallback if GPU memory or kernels fail |

### Multi-Mode Per-Song Stem Caching
Separate a track rapidly in **Fast** or **Balanced** mode first, then generate and keep an additional **Studio Max** version of the exact same song — switch between cached versions instantaneously without re-processing.

| Quality Mode | Precision & Batching | Overlap | Best For |
| --- | --- | --- | --- |
| **Fast** | `FP16 --use_autocast` · Batch 4 | `2` | Rapid previews, batch playlist queuing, karaoke singing |
| **Balanced** | `FP16` · Batch 4 | `4` | Everyday listening, live vocal/beat mixing, clean acapellas |
| **Studio Max** | `FP32` · Batch 2 | `8` | Archival mashup renders, minimal bleed, critical studio listening |

### Hybrid Vocal Cleaner, Mashup Studio & Stems Vault
- **Hybrid Acapella Vocal Cleaner**: Live ON/OFF polish bus running strictly on the isolated vocal stem with 3 tiers (**Light**, **Studio**, **Ultra Dry** — high-pass sub cut, bleed notch, presence shelf, de-esser, soft-knee RMS bleed gate, brickwall limiter) plus optional local **AI De-Reverb** (`dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt`) cached per track as `vocals_dry.flac`.
- **Apple Music Sing Live Controls**: Phase-locked Vocals + Instrumental playback routed through your full EQ/Reverb/FX chain with **Full Mix / Acapella / Instrumental** toggles and a continuous **0–100% Vocal Volume** slider.
- **Mashup Studio (2-Track Vocal + Beat Mixer)**: Pair **Deck A (Vocals)** with **Deck B (Instrumental)** — auto-loads cached AI stems (with 1-click separation), syncs half-time/double-time **BPM**, flags **Camelot harmonic key compatibility** (e.g. `6A` vs `5A`), nudges semitone pitch & millisecond beat-grid offset, applies Vocal Cleaner + Beat Low-Pass + Crossfader, and renders offline to **FLAC**, **MP3 320 kbps**, or **WAV**.
- **Stems Vault & Background Batch Queue**: Dedicated manager displaying all cached songs, stored quality modes, AI De-Reverb badges, and disk usage (`MB`), plus a sequential background queue so you can separate entire playlists while listening.

---

## Fullscreen Karaoke, Cinema Visualizer & Liquid Glass UI

- **Sub-Millisecond `KaraokeClock`**: Smooth interpolated word-by-word and syllable-paced `.LRC` rendering, 16 curated visual presets, 3-dot instrumental countdown breaks, per-song sync offset (`[` / `]`), interactive `.LRC` retiming drawer, **LRC Creator**, sidecar `.lrc` batch sync, and **Shareable Lyric Cards**.
- **Cinema Visualizer**: Dedicated 60fps canvas for fullscreen or second-monitor setups featuring **Spinning Vinyl**, **Retro Cassette Deck**, and **Live Frequency Spectrum** scenes with collision-free synced lyrics HUD.
- **Liquid Glass Design System**: Unclipped ambient cover lighting with anti-banding film-grain dithering, 650ms dual-layer cover/background crossfades, 5 Surface Materials (`Liquid Glass`, `Frosted Glass`, `Flat Matte`, `Crisp Border`, `Elevated`), custom Corner Styles, and 7 Player Dock Styles.
- **Interactive Queue Drawer**: Drag-and-drop track reordering, 1-click **Play Next**, **Shuffle Remaining**, live filter, remaining runtime total, and **Up Next / History** tabs.

---

## Archival Tools, 999 Tape Deck & Bar Finder

- **Chronological Tracker & Timeline**: Live `juicewrld.io` catalog matched dynamically against your local library with status filters (`Released`, `Leaked`, `Unsurfaced / Grails`, `In My Vault`, `Missing From Vault`), clickable producers/engineers, studio locations, and date sorting.
- **Vault Completionist Map & Same-Night Studio Explorer**: Real-time completion progress across all **12 Juice WRLD Eras** (`WIL`, `JUTE`, `AFF`, `HIH 999`, `JW 999`, `BDM`, `ND </3`, `GB&GR`, `WOD`, `DRFL`, `OUT`, `POST`) and producer discographies, plus same-night / same-studio session discovery.
- **999 Tape Deck (Mixtape Builder & Cover Studio)**: Sequence custom **Side A / Side B** archival mixtapes with drag-and-drop reordering, auto-build presets, animated cassette reels, and a built-in **1200×1200 PNG Cover & Tracklist Poster Studio** with multiple pressing templates (`Obsidian Vinyl`, etc.), custom color palettes, and Parental Advisory badge toggles.
- **Bar Finder (Full-Vault Lyric Concordance)**: Indexes all local `.lrc` sidecars and vault lyrics to search across your entire discography by **Exact Phrase**, **All Words**, or **Rhyme End** — complete with auto-generated `#Vault Motifs`, Era filters, quote bookmarking, and 1-click **Jump to Bar** that seeks straight to the exact second in the track.
- **Local Offline BPM & Musical Key Analyzer**: 100% offline Web Audio tempo (onset autocorrelation) + musical key (Goertzel chromagram & Krumhansl–Schmuckler profiles) detector with **Camelot Wheel** harmonic sorting — runnable per track or as a cancelable batch job.
- **Power Management Suite**:
  - **Multi-Select Bulk Actions (`Shift+Click`, `Ctrl+A`)**: Opt-in **Batch Tag Editor** (Era, Status, Album, Year, Producers, 1–5★ Ratings, `#Tags`) and **Batch File Renamer** with live filename pattern previews and sidecar `.lrc` sync.
  - **Smart Library Filters & Live Smart Playlists**: Filter by BPM range, Camelot Key, Audio Quality (`Lossless` / `320k` / `Standard`), Star Rating, Custom `#Tag`, and Audit Flags (`Missing Cover`, `Missing .LRC`, `Missing BPM/Key`, `Has AI Stems`, `Has Cue Points`).
  - **A/B Version Comparator**: Compare alternate local versions (`OG`, `v2`, `Session Edit`, `FLAC` vs `MP3`) synced to the exact millisecond.
  - **Live Folder Watcher, Vault Health & Backup/Restore**: Automatic incremental folder monitoring, library diagnostics panel, and previewable JSON **Backup & Restore** with non-destructive **Merge** or full **Replace**.

---

## Games, Tournaments & Collector Progression

- **999 Vaultle (Daily & Endless)**: 4 playable modes — **Audio Guess** (Heardle-style progressive clips), **Lyric Guess**, **Era & Year** (5s blind clip), and **Unsurfaced Grails** (verified unsurfaced snippets) — with deterministic daily challenges and shareable streak cards.
- **Vault Arena (3 Arcade Modes)**: **Lyric Fill**, **Era Clash**, and **Speed Blitz** with combo multipliers and personal high scores.
- **Grail Brackets & Tier Lists**: Launch **8 / 16 / 32-track 1v1 elimination tournaments** from any era or playlist with inline audio previews and undo support, or rank tracks on customizable **`S+` to `D` Tier Boards**.
- **Vault Bingo & Daily Grail Roll**: Weekly collector Bingo boards with line/blackout XP bonuses and a daily Grail spotlight roll.
- **Collector XP, Prestige & Passport**:
  - **Anti-Cheat Verified Plays**: Play counts and listening XP only register after genuinely listening to **70%+** of a track.
  - **Progression System**: Earn XP from listening, Bar Finder jumps, Tape Deck builds, games, and Daily Quests; unlock titles, profile frames, auras, Perk Tree modifiers, Streak Shields, and Prestige ranks.
  - **Collector Passport & Interactive Wrapped**: Export a high-res **Collector Passport PNG** or step through an **Interactive Wrapped** summary of your listening history.

---

## Native Linux Desktop Integrations

- **MPRIS2 (`org.mpris.MediaPlayer2.vault999`)**: Native D-Bus media player interface supporting KDE Plasma, GNOME, Hyprland / Waybar, lock screen widgets, and hardware media keys.
- **Discord Rich Presence**: Connects directly over the Linux Unix IPC socket — works out-of-the-box with **native Discord, Flatpak, Snap, Vesktop, and Equibop**, displaying cover art, active AI stem mix mode, and live elapsed/remaining progress.
- **Native Notifications (`libnotify`)**: Clean, silent desktop notifications with album art and era badge on track change when unfocused or minimized.
- **Always-on-Top Floating Mini-Player**: Compact borderless playback overlay for Wayland and X11 (`--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations`).

---

<details>
<summary><b>Complete Workspace Views &amp; Studio Modals Reference (18 Views · 20+ Modals)</b></summary>

| Category | Components |
| --- | --- |
| **Core Listening** | Home Hub, Local Library (List/Compact/Grid), Favorites, Playlist View, Song Info View, Listening History, Floating Mini-Player |
| **Studio & Audio** | Stems Vault, Mashup Studio, Equalizer & Per-Device Profiles, Studio FX Lab, Ambient Soundscape Lab, Clip Maker, A/B Version Comparator, Slowed + Reverb, Sleep Timer |
| **Lyrics & Visuals** | Fullscreen Karaoke Viewer, Cinema Visualizer, Live Lyrics Panel, LRC Creator, Lyric Retime Drawer, Lyrics Batch Sync, Shareable Lyric Card Modal, Genius Drawer |
| **Archive & Creation** | Chronological Tracker & Timeline, Vault Completionist Map, 999 Tape Deck (Sequencer + Cover/Poster Studio), Bar Finder, Snippets Vault, Smart Radio, Vault Health Panel |
| **Library Utilities** | Command Palette (`Ctrl+K`), Keyboard Shortcuts (`?`), Batch Tag Editor, Batch File Renamer, Quick Metadata Modal, Cover Picker & Drop Zone, Smart Playlist Builder, Manual Match Modal |
| **Games & Stats** | 999 Vaultle, Vault Arena, Vault Bingo, Grail Brackets & Tier Lists, Listening Stats & XP Hub, Collector Passport Modal, Interactive Wrapped Modal |

</details>

---

## Requirements

| Dependency | Requirement | Notes |
| --- | --- | --- |
| **Operating System** | Linux (X11 or Wayland) | Tested on Arch / CachyOS, Fedora, Ubuntu, KDE, GNOME, and Hyprland |
| **Node.js & npm** | Node.js **20+** & `npm` | Required to build and run the Electron bundle |
| **FFmpeg** *(recommended)* | `ffmpeg` on `PATH` | Required for `-14 LUFS` loudness analysis, FLAC/MP3 export, and AI stems |
| **AI Stems** *(optional)* | Python **3.10–3.14** + `python3-venv` | Supports NVIDIA CUDA, AMD ROCm 7.2 (RDNA 2/3/4), and multi-core CPU |

---

## Installation (Linux)

Clone the repository and run the automated desktop installer:

```bash
git clone https://github.com/Pefectooo/999-Vault-Linux.git
cd 999-Vault-Linux
chmod +x install.sh
./install.sh
```

The installer verifies Node.js 20+, builds the production Electron + Vite bundle, and installs:
- **App Bundle**: `~/.local/share/999-vault-linux`
- **CLI Launcher**: `~/.local/bin/999-vault`
- **Desktop & App Menu Entries**: `~/.local/share/applications/999-vault.desktop` & `~/Desktop/999-vault.desktop` with icons

Launch from your application menu, desktop shortcut, or terminal:

```bash
999-vault
```

### Updating & Uninstalling
- **Update**: Pull the latest changes (`git pull`) and re-run `./install.sh` — it cleanly replaces the app bundle while keeping your entire local database, lyrics, and AI models untouched.
- **Uninstall**:
  ```bash
  ./install.sh --uninstall
  ```
  *(Your persistent database in `~/.config/999-vault-linux/` is preserved automatically.)*

---

## Keyboard Shortcuts

Press **`?`** anywhere in the app to open the interactive shortcuts modal, or **`Ctrl+K`** for the **Command Palette** (`>` for studio commands, `#` for era/producer filtering).

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Ctrl+K` | Open Command Palette (`>` commands · `#` era/producer filter) |
| `?` | Open Keyboard Shortcuts Cheat Sheet |
| `C` | Open Clip Maker for the active track |
| `1` – `8` | Jump immediately to Cue Point `1`–`8` |
| `Shift+1` – `Shift+8` | Set Cue Point `1`–`8` at current timestamp |
| `[` / `]` | Nudge Karaoke `.LRC` sync offset (`-` / `+` ms) |
| `Shift+Click` / `Ctrl+A` / `Esc` | Range select / Select all / Clear bulk selection |

---

## Persistent Data & Cache Paths

All user data stays **100% local** on disk and survives app reinstalls and upgrades:

| Path | Contents |
| --- | --- |
| `~/.config/999-vault-linux/vault-db.json` | Library index, enriched metadata, playlists, Cue points, chapters, listening stats, XP profile, and settings |
| `~/.config/999-vault-linux/lyrics/` | Cached & custom-timed `.lrc` lyrics files |
| `~/.config/999-vault-linux/venv/` | Isolated Python virtual environment for `audio-separator` |
| `~/.config/999-vault-linux/models/` | Downloaded BS-RoFormer / Mel-Band RoFormer / AI De-Reverb checkpoints |
| `~/.cache/999-vault/stems/` | Cached lossless FLAC vocals & instrumental stems *(configurable size cap in Settings)* |

---

## Development

```bash
# Install dependencies
npm install

# Run Electron + Vite renderer with hot reload
npm run dev:electron

# Run Vite renderer only (browser preview on http://localhost:3000)
npm run dev

# Build Electron main/preload + React renderer
npm run build

# Package unpacked Linux desktop bundle (release/linux-unpacked/)
npm run build:linux

# Run unit tests (Vitest)
npm test

# Type-check renderer & Electron main process
npm run typecheck
```

---

## Troubleshooting

<details>
<summary><b>AI Stems GPU detection on AMD ROCm or Python 3.14 distros</b></summary>

- Open **Settings → AI Stems** and click the built-in setup/verify action.
- On **Arch / CachyOS / Fedora** systems shipping Python 3.14, 999 Vault automatically provisions a compatible Python 3.12 runtime for PyTorch GPU wheels and injects the `beartype` compatibility prelude.
- For consumer **AMD RDNA 2 / RDNA 3** cards, `HSA_OVERRIDE_GFX_VERSION` is applied automatically; **RDNA 4 (`gfx1200`/`gfx1201`)** uses native ROCm 7.2 wheels.
- Ensure `ffmpeg` is installed via your distro's package manager (`pacman -S ffmpeg`, `dnf install ffmpeg`, or `apt install ffmpeg`).

</details>

<details>
<summary><b>Discord Rich Presence not connecting (Flatpak / Snap / Vesktop)</b></summary>

- 999 Vault scans standard Linux Unix IPC sockets (`$XDG_RUNTIME_DIR/discord-ipc-*`, Flatpak `app/com.discordapp.Discord/`, Snap, Vesktop, and Equibop).
- Make sure Discord / Vesktop is running and **Activity Privacy → Display current activity as a status message** is enabled in Discord settings.

</details>

<details>
<summary><b>Wayland window decorations or hardware media keys</b></summary>

- The installed launcher (`~/.local/bin/999-vault`) automatically passes `--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations`.
- Hardware media keys and KDE/GNOME/Waybar player widgets work via `org.mpris.MediaPlayer2.vault999` (check **Settings → Integrations** to verify `Active on session D-Bus`).

</details>

---

## Tech Stack

- **Desktop & Native Linux**: Electron 45, TypeScript 5.8, Node.js, `@particle/dbus-next` (MPRIS2), `music-metadata`
- **Frontend & Real-Time Audio**: React 19, Tailwind CSS v4, Zustand 5, `@tanstack/react-virtual`, Lucide Icons, Web Audio API
- **AI Stem Separation**: Python `audio-separator` (BS-RoFormer / Mel-Band RoFormer / Mel-Band De-Reverb) with CUDA & AMD ROCm 7.2
- **Build & Verification**: Vite 8, esbuild, electron-builder, Vitest

---

## License

Released under the **MIT License**.
