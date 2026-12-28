<div align="center">

<img src="assets/icon.png" alt="999 Vault Logo" width="116" height="116" />

# 999 Vault (Linux)

**Native Linux desktop audio workstation, local AI stems studio, and interactive archive built for large local Juice WRLD libraries.**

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

<img src="docs/screenshots/home-hub.png" alt="999 Vault (Linux) — Editorial Bento Home Hub & Liquid Glass Interface" width="100%" />

<sub><i><b>Editorial Bento Home Hub</b> — Liquid Glass adaptive workspace with Collector XP &amp; Daily Quests strip, Ready-on-Deck hero &amp; Up Next preview, Daily Grail / Ambient Lab bento, Top Bar Snippets, and collapsible Sidebar Studio Dock.</i></sub>

</div>

---

## Overview

**999 Vault (Linux)** turns a local collection of `FLAC`, `WAV`, `MP3`, `M4A`, `OGG`, and `OPUS` files into a low-latency desktop music player, real-time Web Audio DSP rack, local AI stem-separation studio, and collector archive — **local-first** (all audio, library state, and AI processing run locally; optional `juicewrld.io` / Genius metadata lookups, Google Fonts, and optional one-time AI Stems setup downloads for `uv`/Python, PyTorch wheels, and RoFormer model weights are the only external network requests) with native Linux D-Bus, PipeWire/PulseAudio, and Unix IPC integrations.

| Pillar | What It Delivers |
| --- | --- |
| **Direct Local Streaming** | Custom `vault-audio://` HTTP Range streaming, virtualized tables/grids for large libraries, `-14 LUFS` loudness normalization, 6 transition engines, 10-band EQ, and per-device PipeWire/PulseAudio profiles |
| **Local AI Stems & Mashups** | Guided **BS-RoFormer / Mel-Band RoFormer** separation on **NVIDIA CUDA**, **AMD ROCm 7.2** (including RDNA 4 `gfx1200`/`gfx1201`), or CPU — with **AI De-Reverb**, live **Vocal Cleaner DSP**, and dual-deck **Mashup Studio** |
| **Studio & Creation Suite** | Dark 2-column **999 Tape Deck** (Side A / Side B sequencer, live mini cover preview, slide-out Saved Tapes drawer & 1200×1200 PNG Cover/Poster Studio), **Clip Maker**, **Studio FX Lab**, **Ambient Lab**, **LRC Creator**, and **Shareable Lyric Cards** |
| **Deep Archival Intelligence** | Optional live `juicewrld.io` + **Genius** metadata & annotations, interactive 12-era **Vault Constellation Map**, **Bar Finder** full-vault `.lrc` concordance, offline **BPM/Key + Camelot** analyzer, and **A/B Version Comparator** |
| **Games & Collector Endgame** | **999 Vaultle** (4 modes), **Vault Arena** (3 modes), 54-tile **Weekly 5×5 Bingo** + **16-Boss Milestone** & PNG export, **Grail Brackets & Tier Lists**, **72 Daily / 51 Weekly Quests**, **Levels up to 2,500 / Prestige XX**, and **Collector Passport PNG** |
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
      <img src="docs/screenshots/tape-deck.png" alt="999 Tape Deck — Dark 2-Column Side A / Side B Sequencer" />
      <br />
      <strong>999 Tape Deck (Side A / Side B Sequencer)</strong>
      <br />
      <sub>Dark 2-column sequencer with drag-and-drop track ordering, visual dual cassette reels, live mini cover preview, slide-out Saved Tapes drawer, and Side A/B splitting.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/tape-deck-studio.png" alt="999 Tape Deck — Cover & Poster Studio" />
      <br />
      <strong>Cover &amp; Poster Studio (1200×1200 PNG)</strong>
      <br />
      <sub>5 pressing templates (<code>Obsidian Vinyl</code>, <code>Editorial 999</code>, <code>Collage Grid</code>, <code>Gradient Grain</code>, <code>Cassette J-Card</code>), custom palettes, and tracklist poster export.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/vault-map.png" alt="Interactive Vault Constellation Map — 12 Eras & Orbiting Producers" />
      <br />
      <strong>Interactive Vault Constellation Map</strong>
      <br />
      <sub>Pan-and-zoom SVG constellation of 12 Era stars &amp; orbiting Producer satellites with 4 Status Lenses, Constellation/Grid toggle, and 1-click Play Era / Play Unheard.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/bar-finder.png" alt="Bar Finder — Full-Vault Lyric Concordance" />
      <br />
      <strong>Bar Finder (Full-Vault Lyric Concordance)</strong>
      <br />
      <sub>Search every local <code>.lrc</code> by Exact Phrase, All Words, or Rhyme End with auto-mined <code>#Vault Motifs</code> and 1-click exact-second <b>Jump to Bar</b>.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/grail-arena.png" alt="Grail Brackets & Tier Lists — 1v1 Elimination Tournament" />
      <br />
      <strong>Grail Brackets &amp; Tier Lists</strong>
      <br />
      <sub>8 / 16 / 32-track 1v1 elimination brackets with inline audio preview, BPM/Key metadata, undo history, and custom <code>S+</code> to <code>D</code> tier boards.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/mashup-studio.png" alt="Mashup Studio — Dual-Deck AI Vocal & Beat Mixer" />
      <br />
      <strong>Mashup Studio (Dual-Deck Stem Mixer)</strong>
      <br />
      <sub>Pair AI-isolated Dry Vocals (De-Reverb + Vocal Cleaner DSP) with any instrumental — BPM sync, semitone pitch shift, ms offset nudge, and FLAC/MP3/WAV export.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/fullscreen-karaoke.png" alt="Fullscreen Karaoke, Official Session Lore & Genius Annotations" />
      <br />
      <strong>Fullscreen Karaoke, Lore &amp; Genius Annotations</strong>
      <br />
      <sub>Unclipped adaptive cover lighting, word-synced <code>KaraokeClock</code>, Official Session Lore, clickable Genius breakdowns, and floating Player Dock.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/vaultle-games.png" alt="999 Vaultle, Vault Arena & Weekly Bingo" />
      <br />
      <strong>999 Vaultle, Vault Arena &amp; Weekly Bingo</strong>
      <br />
      <sub>Deterministic daily challenges &amp; endless practice across Audio Guess, Lyric Guess, Era &amp; Year, Unsurfaced Grails, 3 Arena modes, and 54-tile Weekly Bingo.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/tracker-timeline.png" alt="Chronological Tracker & Timeline matched against local library" />
      <br />
      <strong>Chronological Tracker &amp; Timeline</strong>
      <br />
      <sub>Full <code>juicewrld.io</code> catalog archive matched against your local vault with status filters, clickable producer/engineer credits, and studio date sorting.</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/stats-xp.png" alt="Listening Stats, Wrapped & Collector XP Hub" width="100%" />
      <br />
      <strong>Listening Stats, Wrapped &amp; Collector XP Hub</strong>
      <br />
      <sub>Anti-cheat verified play counts (70%+ threshold), Daily Listening Goal, Collector XP &amp; Source Breakdown, Levels up to 2,500 &amp; Prestige XX, Streak Shield, Interactive Wrapped, and Collector Passport PNG export.</sub>
    </td>
  </tr>
</table>

---

## Architecture & Audio DSP Pipeline

### Desktop Process & Subsystem Architecture

```mermaid
flowchart TB
  subgraph Renderer["React 19 Renderer (Vite 8 + Tailwind v4)"]
    direction LR
    UI["Workspace UI<br/>18 Views · 23 Modals & Drawers"] <--> ZUSTAND["State Layer<br/>18 Zustand Stores"]
    ZUSTAND <--> AUDIO["Audio & Sync<br/>Web Audio DSP · KaraokeClock"]
  end

  subgraph Preload["Context-Isolated Preload Bridge"]
    IPC["window.vaultApi"]
  end

  subgraph Main["Electron Main Process (Node.js / TypeScript)"]
    direction LR
    PROTO["Custom Protocols<br/>vault-audio:// & vault-media://"]
    STORE["Atomic Storage & Watcher<br/>vault-db.json · .lrc · Live Watch"]
    PROXY["Rate-Limited API Proxy<br/>juicewrld.io & Genius"]
    STEMS["AI Stems Engine<br/>Python venv · CUDA / ROCm / CPU"]
    LINUX["Native Linux Daemons<br/>MPRIS2 · Discord IPC · libnotify"]
  end

  ZUSTAND <--> IPC
  IPC <--> PROTO
  IPC <--> STORE
  IPC <--> PROXY
  IPC <--> STEMS
  IPC <--> LINUX
```

### Real-Time Web Audio DSP Signal Chain

Every standard track and phase-locked AI Stem pair routes through a dual-deck Web Audio graph:

```mermaid
flowchart LR
  DA["Deck A / Deck B<br/>(Equal-Power Crossfade &<br/>6 Transition Engines)"] --> NORM
  SV["AI Vocals Stem"] --> VDSP["Vocal Cleaner Bus<br/>HPF → Bleed Notch → Presence<br/>→ De-Esser → RMS Gate → Limiter"] --> NORM
  SI["AI Instrumental Stem"] --> NORM
  NORM["-14 LUFS<br/>Loudness Gain"] --> PRE["Preamp"]
  PRE --> EQ["10-Band Parametric EQ<br/>32Hz – 16kHz"]
  EQ --> BASS["Bass Shelf"]
  BASS --> COMP["Soft Limiter /<br/>DynamicsCompressor"]
  COMP --> REV["Parallel Dry / Wet<br/>Convolution Reverb<br/>& Tape Saturation"]
  REV --> PAN["8D Spatial<br/>StereoPanner"]
  PAN --> MASTER["Master Gain"]
  MASTER --> FFT["60fps FFT<br/>AnalyserNode"]
  FFT --> OUT["PipeWire / PulseAudio<br/>Output Sink"]
```

---

## Audio Engine & Studio DSP

### Playback & Transition Engines
- **Direct Local Streaming**: Serves local `FLAC`, `WAV`, `MP3`, `M4A`, `OGG`, and `OPUS` files via `vault-audio://` with HTTP `206` Range streaming, allowlist path guards, and periodic GC memory sweeping.
- **6 Seamless Transition Styles**:
  - `Smooth Crossfade` — Equal-power (`cos`/`sin`) overlapping blend across both standard tracks and active AI Stems
  - `Vinyl Brake Stop` — Turntable spin-down pitch drop into the next track
  - `Concert Echo Out` — Lush hall reverb wash tail blending into the intro
  - `DJ Filter Sweep` — Resonant low-pass sweep out and sweep back in
  - `Clean Dip Fade` — Smooth dip to silence before fading the next track in
  - `Gapless Direct` — Direct handoff with zero overlap
- **True Loudness Normalization (`-14 LUFS`)**: Per-track EBU R128 loudness measurement via `ffmpeg` cached in `vault-db.json` for consistent playback volume across leaks, demos, and mastered releases.
- **Interactive Waveform, 8 Cue Points & A–B Loop**: Drop up to 8 color-coded Cue pins (`1`–`8` jump, `Shift+1`–`8` set), drag A–B loop handles on the waveform, and send any selection straight to **Clip Maker** in one click.
- **10-Band Parametric EQ & Per-Device Audio Profiles**: Full `32 Hz` – `16 kHz` EQ with 6 studio presets (`Flat`, `Bass Boost`, `808 & Sub`, `Vocal Clarity`, `Studio Reference`, `Late Night`) plus automatic **Per-Device EQ & Volume Profiles** that switch when connecting headphones, DACs, or speakers over PipeWire / PulseAudio.
- **Slowed + Reverb, Studio FX Lab & Ambient Soundscape Lab**: Procedural impulse-response convolution reverb with custom speed/decay/wet mix, **8D Spatial Orbit**, **Nightcore / Sped-Up**, **Vinyl / Cassette Lo-Fi**, 6-channel procedural **Ambient Soundscapes** (`Midnight Rain`, `Vinyl Crackle`, `3 AM Highway Cabin`, `Studio Tape Hiss`, `Late Night Fireplace`, `Distant City Hum`), and offline rendering to **FLAC**, **MP3 320 kbps**, or **WAV** (automatic WAV fallback if `ffmpeg` is unavailable).
- **Clip Maker (`C`)**: Zoomed interactive waveform trimmer with `mm:ss.d` precision, `15s` / `30s` / `60s` / `From A–B Loop` presets, fade-in/out, Full / Vocals / Instrumental stem source selector, offline audio export, and 1-click **Save as Snippet**.
- **Session Quality-of-Life**: Persistent Spotify-style history, **Startup Session Resume** (track, timestamp, queue, shuffle, repeat), Smart Shuffle (50-track anti-repeat + Rare Gems weighting), Sleep Timer with 10s fade-out, and Smart Silence Trimmer (`-55 dB` for `> 1.5s`).

---

## AI Vocal Isolator, Vocal Cleaner & Mashup Studio

### Guided Local Linux AI Setup (`Settings → AI Stems`)
999 Vault provisions an isolated Python virtual environment in `~/.config/999-vault-linux/venv` and downloads **BS-RoFormer / Mel-Band RoFormer** model weights to `~/.config/999-vault-linux/models/` with automated GPU/CPU detection.

| Hardware Target | Support & Automatic Handling |
| --- | --- |
| **NVIDIA GPUs (CUDA)** | Automatic CUDA detection and PyTorch CUDA wheel provisioning |
| **AMD RDNA 4 (`gfx1200` / `gfx1201`)** | Native **ROCm 7.2** builds for RX 9060 XT / RX 9070 XT with compute kernel verification |
| **AMD RDNA 2 / RDNA 3** | Automatic `HSA_OVERRIDE_GFX_VERSION` environment injection for consumer Radeon cards |
| **Rolling Distros (Python 3.14)** | Automatic portable Python 3.12 provisioning via `uv` for PyTorch GPU wheels + Python 3.14 compatibility handling |
| **CPU Fallback** | Safe multi-threaded CPU inference with automatic fallback if GPU memory or kernels fail |

### Multi-Mode Per-Song Stem Caching
Separate a track in **Fast** or **Balanced** mode first, then generate and keep an additional **Studio Max** version of the same song — switch between cached versions directly without re-processing.

| Quality Mode | Profile | Best For |
| --- | --- | --- |
| **Fast** | High-speed half-precision GPU pass | Rapid previews, batch playlist queuing, karaoke singing |
| **Balanced** | Higher-overlap half-precision GPU pass | Everyday listening, live vocal/beat mixing, clean acapellas |
| **Studio Max** | Full-precision high-overlap pass | Archival mashup renders, minimal bleed, critical studio listening |

*(See `CODEBASE_MAP.md` Section 3 for internal `audio-separator` flags, batch/overlap values, and exact `.ckpt` checkpoint filenames.)*

### Hybrid Vocal Cleaner, Mashup Studio & Stems Vault
- **Hybrid Acapella Vocal Cleaner**: Live ON/OFF polish bus running strictly on the isolated vocal stem with 3 tiers (**Light**, **Studio**, **Ultra Dry** — high-pass sub cut, bleed notch, presence shelf, de-esser, soft-knee RMS bleed gate, brickwall limiter) plus optional local **AI De-Reverb** cached per track as `vocals_dry.flac`.
- **Live Sing Controls**: Phase-locked Vocals + Instrumental playback routed through your full EQ/Reverb/FX chain with **Full Mix / Acapella / Instrumental** toggles and a continuous **0–100% Vocal Volume** slider.
- **Mashup Studio (2-Track Vocal + Beat Mixer)**: Pair **Deck A (Vocals)** with **Deck B (Instrumental)** — auto-loads cached AI stems (with 1-click separation), syncs half-time/double-time **BPM**, flags **Camelot harmonic key compatibility**, nudges semitone pitch & millisecond beat-grid offset, applies Vocal Cleaner + Beat Low-Pass + Crossfader, and renders offline to **FLAC**, **MP3 320 kbps**, or **WAV**.
- **Stems Vault & Background Batch Queue**: Dedicated manager displaying all cached songs, stored quality modes, AI De-Reverb badges, and disk usage (`MB`), plus a sequential background queue so you can separate entire playlists while listening.

---

## Fullscreen Karaoke, Cinema Visualizer & Liquid Glass UI

- **rAF-Interpolated `KaraokeClock`**: Smooth interpolated word-by-word and syllable-paced `.lrc` rendering, 16 curated visual presets, 3-dot instrumental countdown breaks, per-song sync offset (`±60s`, nudged via `[` / `]` and `Shift+[` / `Shift+]`), interactive `.lrc` retiming drawer, **LRC Creator**, sidecar `.lrc` batch sync, and **Shareable Lyric Cards**.
- **Cinema Visualizer**: Dedicated 60fps canvas for fullscreen or second-monitor setups featuring **Spinning Vinyl**, **Retro Cassette Deck**, and **Live Frequency Spectrum** scenes with synced lyrics HUD.
- **Liquid Glass Design System & Navigation**: Editorial Bento **Home Hub**, **Snippets** directly in the Top Bar, collapsible **Sidebar Studio Dock**, 16 UI theme presets, unclipped ambient cover lighting, 5 Surface Materials (`Liquid Glass`, `Frosted Glass`, `Flat Matte`, `Crisp Border`, `Elevated`), custom Corner Styles, and 7 Player Dock Styles.
- **Interactive Queue Drawer**: Drag-and-drop track reordering, 1-click **Play Next**, **Shuffle Remaining**, live filter, remaining runtime total, and **Up Next / History** tabs.

---

## Archival Tools, 999 Tape Deck & Bar Finder

- **Chronological Tracker & Timeline**: Live `juicewrld.io` catalog matched dynamically against your local library with status filters (`Released`, `Leaked`, `Unsurfaced / Grails`, `In My Vault`, `Missing From Vault`), clickable producers/engineers, studio locations, and date sorting.
- **Interactive Vault Constellation Map & Same-Night Studio Explorer**: Pan-and-zoom SVG constellation across all **12 Juice WRLD Eras** (`WIL`, `JUTE`, `AFF`, `HIH 999`, `JW 999`, `BDM`, `ND </3`, `GB&GR`, `WOD`, `DRFL`, `OUT`, `POST`) and orbiting Producer satellites — featuring 4 Status Lenses (`All Archive`, `Owned`, `Missing`, `Unsurfaced Grails`), `Constellation | Grid` toggle, node search jump, isolated scroll-wheel zoom, 1-click **Play Era / Producer** and **Play Unheard**, plus same-night / same-studio session discovery.
- **999 Tape Deck (Mixtape Builder & Cover Studio)**: Dark 2-column sequencer for custom **Side A / Side B** archival mixtapes with native drag-and-drop track reordering, animated dual cassette reels, live mini cover preview, slide-out **Saved Tapes** drawer, auto-build presets, and a built-in **1200×1200 PNG Cover & Tracklist Poster Studio** with 5 pressing templates (`Obsidian Vinyl`, `Editorial 999`, `Collage Grid`, `Gradient Grain`, `Cassette J-Card`), custom color palettes, and Parental Advisory badge toggles.
- **Bar Finder (Full-Vault Lyric Concordance)**: Indexes all local `.lrc` sidecars and vault lyrics to search across your entire discography by **Exact Phrase**, **All Words**, or **Rhyme End** — complete with auto-generated `#Vault Motifs`, Era filters, quote bookmarking, and 1-click **Jump to Bar** that seeks straight to the matched timestamp.
- **Local Offline BPM & Musical Key Analyzer**: Offline Web Audio tempo (onset autocorrelation) + musical key (Goertzel chromagram & Krumhansl–Schmuckler profiles) detector with **Camelot Wheel** harmonic sorting — runnable per track or as a cancelable batch job.
- **Power Management Suite**:
  - **Multi-Select Bulk Actions (`Shift+Click`, `Ctrl+A`)**: Opt-in **Batch Tag Editor** (Era, Status, Album, Year, Producers, 1–5★ Ratings, `#Tags`) and **Batch File Renamer** with live filename pattern previews and sidecar `.lrc` sync.
  - **Smart Library Filters & Live Smart Playlists**: Filter by BPM range, Camelot Key, Audio Quality (`Lossless` / `320k` / `Standard`), Star Rating, Custom `#Tag`, and Audit Flags (`Missing Cover`, `Missing .lrc`, `Missing BPM/Key`, `Has AI Stems`, `Has Cue Points`).
  - **A/B Version Comparator**: Compare alternate local versions (`OG`, `v2`, `Session Edit`, `FLAC` vs `MP3`) synced to the active timestamp.
  - **Live Folder Watcher, Vault Health & Backup/Restore**: Automatic incremental folder monitoring, library diagnostics panel (`VaultHealthPanel` in Settings), and previewable JSON **Backup & Restore** with non-destructive **Merge** or full **Replace**.

---

## Games, Tournaments & Collector Progression

- **999 Vaultle (Daily & Endless)**: 4 playable modes — **Audio Guess** (progressive clips), **Lyric Guess**, **Era & Year** (blind clip), and **Unsurfaced Grails** (verified unsurfaced snippets) — with deterministic daily challenges and shareable streak cards.
- **Vault Arena (3 Arcade Modes)**: **Lyric Fill**, **Era Clash**, and **Speed Blitz** with combo multipliers and personal high scores.
- **Weekly 5×5 Vault Bingo & Weekly Boss Milestone**: 54-tile pool across **Easy**, **Rare**, and **Grail** tiers with tier-weighted line XP bonuses, interactive hover tooltips (plain-English requirements, live progress bar, and quick-action jump buttons), a rotating **16-Boss Weekly Boss Milestone**, Daily Grail Roll, and **1080×1350 PNG Bingo Card Export**.
- **Grail Brackets & Tier Lists**: Launch **8 / 16 / 32-track 1v1 elimination tournaments** from any era or playlist with inline audio previews and undo support, or rank tracks on customizable **`S+` to `D` Tier Boards**.
- **Collector XP, Quests, Prestige & Passport**:
  - **Anti-Cheat Verified Plays**: Play counts and listening XP only register after genuinely listening to **70%+** of a track in continuous playback.
  - **Deep Endgame Progression**: **72 Daily Quests** and **51 Weekly Challenges** (non-repeating rotation), **Levels up to 2,500**, **Prestige I–XX**, **200+ Achievements** (including **44 secret**), Perk Tree modifiers, Streak Shields, and full stats/progression reset (preserving saved collections).
  - **Collector Passport & Interactive Wrapped**: Export a high-res **Collector Passport PNG** or step through an **Interactive Wrapped** summary of your listening history.

---

## Native Linux Desktop Integrations

- **MPRIS2 (`org.mpris.MediaPlayer2.vault999`)**: Native D-Bus media player interface supporting KDE Plasma, GNOME, Hyprland / Waybar, lock screen widgets, and hardware media keys.
- **Discord Rich Presence**: Connects directly over the Linux Unix IPC socket — supports **native Discord, Flatpak, Snap, Vesktop, and Equibop**, displaying cover art, active AI stem mix mode, and live elapsed/remaining progress.
- **Native Notifications (`libnotify`)**: Desktop notifications with album art and era badge on track change when unfocused or minimized.
- **Always-on-Top Floating Mini-Player**: Compact borderless playback overlay for Wayland and X11 (`--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations`).

---

<details>
<summary><b>Complete Workspace Views &amp; Modals/Drawers Reference (18 Views · 23 Modals &amp; Drawers · 18 Stores)</b></summary>

- **18 `ActiveView` Routes**: `Home Hub`, `Local Library`, `Favorites` (`LibraryView` filtered to favorites), `Listening History`, `Chronological Tracker`, `Snippets Vault`, `Smart Radio` (12 Era + 8 Mood + custom stations), `Games Hub` (Vaultle / Arena / Weekly Bingo), `Grail Brackets & Tier Lists`, `999 Tape Deck`, `Bar Finder`, `Vault Constellation Map`, `Stems Vault`, `Mashup Studio`, `Playlist View`, `Song Info View`, `Listening Stats & XP Hub`, and `Settings` (includes embedded `Vault Health Panel`).
- **23 Modals & Drawers** (`19 *Modal.tsx` + `GameStatsModal` + `3 *Drawer.tsx`): `Command Palette (Ctrl+K)`, `Keyboard Shortcuts (?)`, `Equalizer & Per-Device Profiles`, `Studio FX Lab`, `Ambient Soundscape Lab`, `Clip Maker`, `A/B Version Comparator`, `Batch Tag Editor`, `Batch File Renamer`, `Quick Metadata Editor`, `Cover Picker`, `Manual Match Modal`, `Smart Playlist Builder`, `Custom Radio Modal`, `Lyrics Batch Sync`, `LRC Creator`, `Shareable Lyric Card`, `Collector Passport`, `Interactive Wrapped`, `GameStatsModal` (`src/components/games/GameStatsPanel.tsx`), plus `Queue Drawer`, `Lyric Retime Drawer`, and `Genius Drawer` (alongside fullscreen `Karaoke Viewer`, `Cinema Visualizer`, and `Floating Mini-Player`).

</details>

---

## Requirements

| Dependency | Requirement | Notes |
| --- | --- | --- |
| **Operating System** | Linux (X11 or Wayland) | Built for modern Linux desktops (Arch / CachyOS, Fedora, Ubuntu, KDE, GNOME, Hyprland) |
| **Node.js & npm** | Node.js **20+** & `npm` | Verified by `install.sh` to build and run the Electron bundle |
| **FFmpeg** *(recommended)* | `ffmpeg` on `PATH` | Used for `-14 LUFS` loudness analysis, FLAC/MP3 export (falls back to WAV), and AI stems |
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
- **Desktop & App Menu Entries**: `~/.local/share/applications/999-vault.desktop` & `${XDG_DESKTOP_DIR:-~/Desktop}/999-vault.desktop` with hicolor icons

Launch from your application menu, desktop shortcut, or terminal:

```bash
999-vault
```

### Updating & Uninstalling
- **Update**: Pull the latest changes (`git pull`) and re-run `./install.sh` — it replaces the app bundle while preserving your local database, lyrics, and AI models.
- **Uninstall**:
  ```bash
  ./install.sh --uninstall
  ```
  *(Your persistent database in `~/.config/999-vault-linux/` is preserved automatically.)*

---

## Keyboard Shortcuts

Press **`?`** anywhere in the app to open the searchable shortcuts & remapper modal, or **`Ctrl+K`** for the **Command Palette** (`>` studio commands, `#` era/producer/tag filters, `"..."` full-text lyric search).

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Ctrl+K` | Open Command Palette (`>` commands · `#` era/producer/tag · `"..."` lyrics) |
| `?` | Open Keyboard Shortcuts Cheat Sheet & Remapper |
| `C` | Open Clip Maker for the active track |
| `1` – `8` | Jump to Cue Point `1`–`8` (or save if slot is empty) |
| `Shift+1` – `Shift+8` | Save/overwrite Cue Point `1`–`8` at current timestamp |
| `[` / `]` | Nudge Karaoke `.lrc` sync offset by `±50ms` (`Shift+[` / `Shift+]` for `±500ms`, clamped to `±60s`) |
| `Shift+Click` / `Ctrl+A` / `Esc` | Range select / Select all / Clear bulk selection |

---

## Persistent Data & Cache Paths

User library, playback, and AI stem data stay local on disk and survive reinstalls and upgrades. `<config>` resolves to Electron's `userData` directory (defaulting to `~/.config/999-vault-linux/` or `$XDG_CONFIG_HOME/999-vault-linux/`). Note that AI Stems paths currently reside directly under `~/.config/999-vault-linux/` and `~/.cache/999-vault/stems/` (ignoring `$XDG_CONFIG_HOME` / `$XDG_CACHE_HOME`):

| Path | Contents & Limits |
| --- | --- |
| `<config>/vault-db.json` | Atomic JSON store for library index, cue points, chapters, playlists, custom radios, listening stats, game stats, `xp-profile` (Collector XP, quests, bingo, mixtapes, brackets, saved quotes), session resume, pins, and settings |
| `<config>/lyrics/` | Cached & custom-timed `.lrc` files (sidecar `.lrc` next to audio files takes read priority) |
| `<config>/cache/{covers,api,waveforms}/` | Bounded LRU disk caches (`covers` 200 MB, `api` 50 MB, `waveforms` 20 MB) |
| `~/.config/999-vault-linux/{venv,tools-venv,models,ai-stems-config.json}` | Isolated Python AI stems environment, `uv` helper venv, downloaded RoFormer weights, and AI stems config *(fixed under `~`, does not read `$XDG_CONFIG_HOME`)* |
| `~/.cache/999-vault/stems/` | Cached lossless FLAC vocals, instrumentals, and `vocals_dry.flac` stems *(fixed under `~`, does not read `$XDG_CACHE_HOME`; configurable GB cap in Settings)* |

---

## Development

`npm` is the canonical script runner (`package.json` scripts and `install.sh` invoke `npm`):

```bash
# Install dependencies
npm install

# Run Electron + Vite renderer in dev mode
npm run dev:electron

# Run Vite renderer only (browser preview on http://localhost:3000)
npm run dev

# Build Electron main/preload + React renderer
npm run build

# Package unpacked Linux desktop bundle (release/linux-unpacked/)
npm run build:linux

# Run unit tests (Vitest)
npm test

# Type-check renderer & Electron main process (renderer-only shortcut: npm run lint)
npm run typecheck
```

---

## Troubleshooting

<details>
<summary><b>AI Stems GPU detection on AMD ROCm or Python 3.14 distros</b></summary>

- Open **Settings → AI Stems** and run the built-in setup/repair action.
- On rolling distros shipping Python 3.14 (e.g., Arch / CachyOS / Fedora), 999 Vault provisions a standalone Python 3.12 runtime via `uv` for PyTorch GPU wheels and handles Python 3.14 compatibility automatically.
- For consumer **AMD RDNA 2 / RDNA 3** cards, `HSA_OVERRIDE_GFX_VERSION` is injected automatically; **RDNA 4 (`gfx1200`/`gfx1201`)** uses native ROCm 7.2 wheels.
- Ensure `ffmpeg` is installed via your distro's package manager (`pacman -S ffmpeg`, `dnf install ffmpeg`, or `apt install ffmpeg`).

</details>

<details>
<summary><b>Discord Rich Presence not connecting (Flatpak / Snap / Vesktop)</b></summary>

- 999 Vault scans standard Linux Unix IPC sockets (`$XDG_RUNTIME_DIR/discord-ipc-*`, Flatpak `app/com.discordapp.Discord/`, Snap, Vesktop, and Equibop).
- Make sure Discord / Vesktop is running and **Activity Privacy → Display current activity as a status message** is enabled in Discord settings.

</details>

<details>
<summary><b>Wayland window decorations or hardware media keys</b></summary>

- The installed launcher (`~/.local/bin/999-vault`) passes `--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations`.
- Hardware media keys and KDE/GNOME/Waybar player widgets use `org.mpris.MediaPlayer2.vault999` (check **Settings → Integrations** to verify MPRIS2 status).

</details>

---

## Tech Stack

- **Desktop & Native Linux**: Electron 45, TypeScript 5.8, Node.js, `@particle/dbus-next` (MPRIS2), `music-metadata`
- **Frontend & Real-Time Audio**: React 19, Tailwind CSS v4, Zustand 5, `@tanstack/react-virtual`, Lucide Icons, Web Audio API
- **AI Stem Separation**: Python `audio-separator` (BS-RoFormer / Mel-Band RoFormer / Mel-Band De-Reverb) with CUDA & AMD ROCm 7.2
- **Build & Verification**: Vite 8, esbuild, electron-builder, Vitest 3

---

## License

Licensed under the **MIT License** — see [`LICENSE`](./LICENSE).
