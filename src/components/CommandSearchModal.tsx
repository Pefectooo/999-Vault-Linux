import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Music,
  Music2,
  Radio,
  ListMusic,
  Waves,
  Mic2,
  Settings,
  Sparkles,
  ImagePlus,
  Shuffle,
  FolderPlus,
  Sliders,
  SlidersHorizontal,
  Palette,
  Quote,
  Disc3,
  Volume2,
  Download,
  HardDrive,
  Wand2,
  Scissors,
  Keyboard,
  Headphones,
  Database,
  Layers,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useRadioStore } from '../stores/useRadioStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useEqStore } from '../stores/useEqStore';
import {
  useStemsStore,
  formatVocalCleanerLevelLabel,
} from '../stores/useStemsStore';
import { THEME_PRESETS } from '../constants/themes';
import { fuzzySubsequenceScore } from '../utils/fuzzyMatch';
import { formatDuration } from '../utils/format';

interface SearchEntry {
  id: string;
  kind: 'action' | 'track' | 'lyric' | 'station' | 'playlist' | 'theme';
  title: string;
  subtitle: string;
  score: number;
  run: () => void;
}

export const CommandSearchModal: React.FC = () => {
  const open = useUIStore((s) => s.commandSearchOpen);
  const close = () => useUIStore.getState().setCommandSearchOpen(false);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);
  const setStudioFxOpen = useUIStore((s) => s.setStudioFxOpen);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const setEqModalOpen = useUIStore((s) => s.setEqModalOpen);
  const setLyricCardModalOpen = useUIStore((s) => s.setLyricCardModalOpen);
  const setShortcutsModalOpen = useUIStore((s) => s.setShortcutsModalOpen);
  const openClipMaker = useUIStore((s) => s.openClipMaker);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const pushToast = useUIStore((s) => s.pushToast);
  const pushHudToast = useUIStore((s) => s.pushHudToast);

  const tracks = useLibraryStore((s) => s.tracks);
  const addFoldersAndScan = useLibraryStore((s) => s.addFoldersAndScan);
  const getAllStations = useRadioStore((s) => s.getAllStations);
  const selectStation = useRadioStore((s) => s.selectStation);
  const resolveStationTracks = useRadioStore((s) => s.resolveStationTracks);
  const playlists = usePlaylistStore((s) => s.playlists);
  const selectThemePreset = useThemeStore((s) => s.selectPreset);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const seek = usePlayerStore((s) => s.seek);
  const toggleSlowedReverb = usePlayerStore((s) => s.toggleSlowedReverb);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const currentLyrics = usePlayerStore((s) => s.currentLyrics);
  const loopA = usePlayerStore((s) => s.loopA);
  const loopB = usePlayerStore((s) => s.loopB);

  const replayGainEnabled = useEqStore((s) => s.replayGainEnabled);
  const transitionLengthSec = useEqStore((s) => s.transitionLengthSec);
  const setEqConfig = useEqStore((s) => s.setConfig);

  const stemsActive = useStemsStore((s) => s.stemsActive);
  const stemsMode = useStemsStore((s) => s.mode);
  const vocalCleaner = useStemsStore((s) => s.vocalCleaner);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? null,
    [tracks, currentTrackId]
  );

  const results = useMemo(() => {
    const raw = query.trim();
    const actionsOnly = raw.startsWith('>');
    const tagFilterMode = raw.startsWith('#');
    const q = actionsOnly || tagFilterMode ? raw.slice(1).trim() : raw;
    const ql = q.toLowerCase();

    const entries: SearchEntry[] = [];

    if (!tagFilterMode) {
      const studioActions: SearchEntry[] = [
        {
          id: 'act-stems-acapella',
          kind: 'action',
          title: 'AI Stems: Acapella (Vocals Only)',
          subtitle: currentTrack
            ? `Isolate and play vocals only · ${currentTrack.title}`
            : 'Select a track first to isolate vocals',
          score: q
            ? fuzzySubsequenceScore(q, 'ai stems acapella vocals only vocal isolator roformer')
            : 82,
          run: () => {
            if (!currentTrack) {
              pushToast('No Active Track', 'Play a song first.', 'warning');
            } else if (stemsActive && useStemsStore.getState().activeTrackId === currentTrack.id) {
              useStemsStore.getState().setMode('acapella');
              pushHudToast('Acapella', 'Vocals Only Active', 'info');
            } else {
              void useStemsStore.getState().separateAndActivateTrack(currentTrack, 'acapella');
            }
            close();
          },
        },
        {
          id: 'act-stems-inst',
          kind: 'action',
          title: 'AI Stems: Instrumental (Beat Only)',
          subtitle: currentTrack
            ? `Remove vocals and keep the beat · ${currentTrack.title}`
            : 'Select a track first',
          score: q
            ? fuzzySubsequenceScore(q, 'ai stems instrumental beat only karaoke vocal remover')
            : 80,
          run: () => {
            if (!currentTrack) {
              pushToast('No Active Track', 'Play a song first.', 'warning');
            } else if (stemsActive && useStemsStore.getState().activeTrackId === currentTrack.id) {
              useStemsStore.getState().setMode('instrumental');
              pushHudToast('Instrumental', 'Beat Only Active', 'info');
            } else {
              void useStemsStore.getState().separateAndActivateTrack(currentTrack, 'instrumental');
            }
            close();
          },
        },
        {
          id: 'act-stems-full',
          kind: 'action',
          title: 'AI Stems: Full Mix (Original)',
          subtitle: stemsActive ? `Current mode: ${stemsMode}` : 'Restore full vocal & instrumental mix',
          score: q
            ? fuzzySubsequenceScore(q, 'ai stems full mix original track')
            : stemsActive
              ? 78
              : 40,
          run: () => {
            useStemsStore.getState().setMode('full');
            pushHudToast('Full Mix', 'Vocals 100% · Instrumental 100%', 'info');
            close();
          },
        },
        {
          id: 'act-vocal-cleaner-toggle',
          kind: 'action',
          title: `Vocal Cleaner (DSP): ${vocalCleaner.enabled ? 'Turn Off' : 'Turn On'}`,
          subtitle: `Level: ${formatVocalCleanerLevelLabel(vocalCleaner.level)} · HPF, Bleed Notch, De-Esser, Soft Gate, Limiter`,
          score: q
            ? fuzzySubsequenceScore(
                q,
                'vocal cleaner clean sterile acapella de-reverb limiter dsp'
              )
            : 76,
          run: () => {
            void useStemsStore.getState().toggleVocalCleaner();
            close();
          },
        },
        {
          id: 'act-vocal-cleaner-level',
          kind: 'action',
          title: 'Cycle Vocal Cleaner Level (Light / Studio / Ultra Dry)',
          subtitle: `Current: ${formatVocalCleanerLevelLabel(vocalCleaner.level)}`,
          score: q
            ? fuzzySubsequenceScore(q, 'vocal cleaner level light studio ultra dry')
            : 72,
          run: () => {
            void useStemsStore.getState().cycleVocalCleanerLevel();
            close();
          },
        },
        {
          id: 'act-ai-dereverb',
          kind: 'action',
          title: 'AI De-Reverb: Remove Room Reverb from Vocals (Mel-Band RoFormer)',
          subtitle: currentTrack
            ? `Local AI De-Reverb model for ${currentTrack.title}`
            : 'Requires an active track with isolated vocals',
          score: q
            ? fuzzySubsequenceScore(q, 'ai dereverb de-reverb remove reverb echo dry vocal')
            : 70,
          run: () => {
            if (!currentTrack) {
              pushToast('No Active Track', 'Play a song first.', 'warning');
            } else {
              void useStemsStore.getState().dereverbTrack(currentTrack);
            }
            close();
          },
        },
        {
          id: 'act-studio-max',
          kind: 'action',
          title: 'AI Stems: Switch / Generate Studio Max',
          subtitle: currentTrack
            ? `Highest separation quality for ${currentTrack.title}`
            : 'Requires an active track',
          score: q
            ? fuzzySubsequenceScore(q, 'studio max quality roformer bs-roformer ai stems')
            : 66,
          run: () => {
            if (!currentTrack) {
              pushToast('No Active Track', 'Play a song first.', 'warning');
            } else {
              void useStemsStore.getState().switchOrGenerateQuality(currentTrack, 'studio');
            }
            close();
          },
        },
        {
          id: 'act-export-clean-vocal',
          kind: 'action',
          title: 'Export Cleaned Vocals (FLAC)',
          subtitle: currentTrack
            ? `Bakes Vocal Cleaner DSP into a FLAC file · ${currentTrack.title}`
            : 'Requires an active track',
          score: q
            ? fuzzySubsequenceScore(q, 'export cleaned vocals acapella flac wav')
            : 64,
          run: () => {
            if (!currentTrack) {
              pushToast('No Active Track', 'Play a song first.', 'warning');
            } else {
              void useStemsStore.getState().exportTrackStem(currentTrack, 'vocals', {
                applyVocalCleaner: true,
                format: 'flac',
              });
            }
            close();
          },
        },
        {
          id: 'act-stems-vault',
          kind: 'action',
          title: 'Open Stems Vault (Stem Library & Batch Queue)',
          subtitle: 'Manage cached stems on disk and background separation queue',
          score: q
            ? fuzzySubsequenceScore(q, 'stems vault library batch queue cache')
            : 74,
          run: () => {
            setActiveView('stems-vault');
            close();
          },
        },
        {
          id: 'act-mashup',
          kind: 'action',
          title: 'Mashup Studio: Dual-Deck Mixer (Vocals + Another Beat)',
          subtitle: 'Blend vocals from one track with a beat from another · BPM Sync + FLAC/MP3 Export',
          score: q
            ? fuzzySubsequenceScore(q, 'mashup studio dual deck mixer vocals beat deck a deck b bpm sync')
            : 79,
          run: () => {
            setActiveView('mashup');
            close();
          },
        },
        {
          id: 'act-clip-maker',
          kind: 'action',
          title: 'Clip Maker: Cut Audio Clip from Current Track (C)',
          subtitle: currentTrack
            ? `Trim and export to FLAC / MP3 320k / WAV or Snippet · ${currentTrack.title}`
            : 'Select a track first',
          score: q
            ? fuzzySubsequenceScore(q, 'clip maker cut audio trim flac mp3 wav snippet')
            : 77,
          run: () => {
            if (!currentTrack) {
              pushToast('No Active Track', 'Play a song first.', 'warning');
            } else {
              openClipMaker(currentTrack.id, loopA, loopB);
            }
            close();
          },
        },
        {
          id: 'act-shortcuts',
          kind: 'action',
          title: 'Keyboard Shortcuts & Studio Guide (?)',
          subtitle: 'All playback, Hot Cue 1–8, A–B Loop, and AI Stems hotkeys',
          score: q
            ? fuzzySubsequenceScore(q, 'keyboard shortcuts hotkeys help guide ?')
            : 71,
          run: () => {
            setShortcutsModalOpen(true);
            close();
          },
        },
        {
          id: 'act-device-profiles',
          kind: 'action',
          title: 'Per-Device EQ Profiles (Headphones / Speakers)',
          subtitle: 'Automatic EQ & volume profiles per PipeWire / PulseAudio output',
          score: q
            ? fuzzySubsequenceScore(q, 'eq profiles audio device headphones speakers pipewire output')
            : 60,
          run: () => {
            setSettingsTab('audio');
            close();
          },
        },
        {
          id: 'act-backup',
          kind: 'action',
          title: 'Vault Backup & Restore (.json)',
          subtitle: 'Export or import with preview (Merge / Replace): playlists, tags, cues, stats',
          score: q
            ? fuzzySubsequenceScore(q, 'backup restore export import json merge vault database')
            : 59,
          run: () => {
            setSettingsTab('library');
            close();
          },
        },
        {
          id: 'act-loudness',
          kind: 'action',
          title: `Loudness Normalization (LUFS): ${replayGainEnabled ? 'Turn Off' : 'Turn On'}`,
          subtitle: 'Level perceived volume across tracks to -14 LUFS',
          score: q
            ? fuzzySubsequenceScore(q, 'loudness normalization lufs replaygain volume level')
            : 65,
          run: () => {
            const next = !replayGainEnabled;
            setEqConfig({ replayGainEnabled: next });
            pushHudToast(
              next ? 'Loudness Normalization: ON' : 'Loudness Normalization: OFF',
              next ? 'Target: -14 LUFS (EBU R128)' : 'Original file dynamics',
              'info'
            );
            close();
          },
        },
        {
          id: 'act-crossfade',
          kind: 'action',
          title: `Smooth Crossfade (Equal-Power): ${transitionLengthSec > 0 ? 'Turn Off' : 'Turn On (4s)'}`,
          subtitle:
            transitionLengthSec > 0
              ? `Active: ${transitionLengthSec}s seamless blending between tracks`
              : 'Enable 4-second equal-power cos/sin track transitions',
          score: q
            ? fuzzySubsequenceScore(q, 'smooth crossfade equal power transition')
            : 63,
          run: () => {
            const nextSec = transitionLengthSec > 0 ? 0 : 4;
            setEqConfig({ transitionStyle: 'crossfade', transitionLengthSec: nextSec });
            pushHudToast(
              nextSec > 0 ? `Crossfade: ${nextSec}s` : 'Crossfade: OFF',
              nextSec > 0 ? 'Equal-Power (cos/sin) curve' : 'Instant track switch',
              'info'
            );
            close();
          },
        },
        {
          id: 'act-studio-fx',
          kind: 'action',
          title: 'Open Studio FX Lab & WAV/FLAC Export',
          subtitle: 'Slowed+Reverb, Nightcore, 8D Spatial, Lo-Fi & Export',
          score: q
            ? fuzzySubsequenceScore(q, 'open studio fx lab slowed reverb nightcore export wav flac')
            : 69,
          run: () => {
            setStudioFxOpen(true);
            close();
          },
        },
        {
          id: 'act-cinema',
          kind: 'action',
          title: 'Open Cinema Visualizer',
          subtitle: 'Fullscreen audio-reactive visualizer (V)',
          score: q
            ? fuzzySubsequenceScore(q, 'open cinema visualizer fullscreen wizualizer')
            : 67,
          run: () => {
            setCinemaOpen(true);
            close();
          },
        },
        {
          id: 'act-karaoke',
          kind: 'action',
          title: 'Open Fullscreen Karaoke',
          subtitle: 'Frame-perfect synced lyrics viewer (F / L)',
          score: q ? fuzzySubsequenceScore(q, 'open fullscreen karaoke lyrics') : 68,
          run: () => {
            setKaraokeOpen(true);
            close();
          },
        },
        {
          id: 'act-slowed',
          kind: 'action',
          title: 'Toggle Slowed + Reverb',
          subtitle: 'Toggle 0.80x atmospheric tape slowdown (S)',
          score: q ? fuzzySubsequenceScore(q, 'activate toggle slowed reverb mode dsp') : 62,
          run: () => {
            toggleSlowedReverb();
            close();
          },
        },
        {
          id: 'act-eq',
          kind: 'action',
          title: 'Open 10-Band EQ & DSP',
          subtitle: 'Equalizer, Reverb, Stereo Pan & Transition Engines',
          score: q ? fuzzySubsequenceScore(q, 'open 10 band eq equalizer dsp transitions') : 61,
          run: () => {
            setEqModalOpen(true);
            close();
          },
        },
        {
          id: 'act-card',
          kind: 'action',
          title: 'Create Shareable Lyric Quote Card PNG',
          subtitle: 'Render a 1080×1080 quote card from active lyrics',
          score: q
            ? fuzzySubsequenceScore(q, 'create shareable lyric quote card png export')
            : 58,
          run: () => {
            setLyricCardModalOpen(true);
            close();
          },
        },
        {
          id: 'act-random',
          kind: 'action',
          title: 'Play Random Vault Track',
          subtitle: 'Shuffle straight into a random local file',
          score: q ? fuzzySubsequenceScore(q, 'play random vault track shuffle surprise') : 57,
          run: () => {
            if (tracks.length > 0) {
              const pick = tracks[Math.floor(Math.random() * tracks.length)]!;
              void playTrack(pick, tracks);
            } else {
              pushToast('Library empty', 'Scan a music folder first.', 'warning');
            }
            close();
          },
        },
        {
          id: 'act-scan',
          kind: 'action',
          title: 'Scan Music Folder',
          subtitle: 'Add Linux directory with local audio files',
          score: q ? fuzzySubsequenceScore(q, 'scan music folder import audio library') : 55,
          run: () => {
            void addFoldersAndScan();
            close();
          },
        },
        {
          id: 'act-info',
          kind: 'action',
          title: 'Open Current Song Info & Snippets',
          subtitle: 'Credits, alternate covers, versions & Genius notes (I)',
          score: q ? fuzzySubsequenceScore(q, 'song info snippets genius credits') : 54,
          run: () => {
            if (currentTrackId) openSongInfo(currentTrackId);
            close();
          },
        },
        {
          id: 'act-ai-stems-settings',
          kind: 'action',
          title: 'Open Settings → AI Stems',
          subtitle: 'Engine installer, RoFormer models, and cache limit',
          score: q
            ? fuzzySubsequenceScore(q, 'settings ai stems engine models roformer cache')
            : 53,
          run: () => {
            setSettingsTab('ai-stems');
            close();
          },
        },
        {
          id: 'act-settings',
          kind: 'action',
          title: 'Open Settings & Memory Sweeper',
          subtitle: 'Layout presets, themes, Karaoke Studio, RAM cleanup',
          score: q ? fuzzySubsequenceScore(q, 'settings memory sweeper ram layout') : 52,
          run: () => {
            setActiveView('settings');
            close();
          },
        },
      ];

      for (const act of studioActions) {
        if (!q || act.score > 0) {
          entries.push(act);
        }
      }
    }

    if (actionsOnly) {
      entries.sort((a, b) => b.score - a.score);
      return entries.slice(0, 40);
    }

    // Active track synced lyric verses search
    if (!tagFilterMode && currentLyrics && currentLyrics.lines.length > 0 && q.length >= 2) {
      let lyricHits = 0;
      for (const line of currentLyrics.lines) {
        if (line.text.toLowerCase().includes(ql)) {
          entries.push({
            id: `lyr-${line.index}`,
            kind: 'lyric',
            title: `“${line.text}”`,
            subtitle: `Seek active track to ${formatDuration(line.startMs / 1000)}`,
            score: 88 - Math.min(20, lyricHits),
            run: () => {
              seek(line.startMs / 1000);
              setKaraokeOpen(true);
              close();
            },
          });
          lyricHits++;
          if (lyricHits >= 6) break;
        }
      }
    }

    // Themes
    if (!tagFilterMode) {
      for (const th of THEME_PRESETS) {
        const sc = q ? fuzzySubsequenceScore(q, `theme ${th.name} ${th.description}`) : 18;
        if (sc > 0 && (q || sc > 18)) {
          entries.push({
            id: `th-${th.id}`,
            kind: 'theme',
            title: `Theme: ${th.name}`,
            subtitle: th.description,
            score: sc,
            run: () => {
              selectThemePreset(th.id);
              pushToast('Theme applied', th.name, 'success');
              close();
            },
          });
        }
      }
    }

    // Radio Stations
    for (const s of getAllStations()) {
      const hay = `${s.name} ${s.shortName} ${s.eraCode ?? ''}`;
      const sc = q ? fuzzySubsequenceScore(q, hay) : tagFilterMode ? 45 : 30;
      if (sc > 0) {
        entries.push({
          id: `st-${s.id}`,
          kind: 'station',
          title: s.name,
          subtitle:
            s.kind === 'era'
              ? `Era Radio · ${s.dateSpan}`
              : s.kind === 'mood'
                ? 'Mood & Format Radio'
                : 'Custom Radio',
          score: sc + (tagFilterMode ? 10 : 0),
          run: () => {
            selectStation(s.id);
            const matched = resolveStationTracks(s, tracks);
            if (matched.length > 0) {
              void playTrack(matched[0]!, matched, s.id);
            } else {
              pushToast('Station opened', 'No local tracks matched yet.', 'info');
            }
            setActiveView('radio');
            close();
          },
        });
      }
    }

    // Playlists
    if (!tagFilterMode) {
      for (const pl of playlists) {
        const sc = q ? fuzzySubsequenceScore(q, pl.name) : 28;
        if (sc > 0) {
          entries.push({
            id: `pl-${pl.id}`,
            kind: 'playlist',
            title: pl.name,
            subtitle: `Playlist · ${pl.trackIds.length} tracks`,
            score: sc,
            run: () => {
              openPlaylist(pl.id);
              close();
            },
          });
        }
      }
    }

    // Local Tracks (in # mode, match eras / producers / project names)
    for (const t of tracks) {
      const hay = tagFilterMode
        ? `${t.eraCode ?? ''} ${t.producers.join(' ')} ${t.projectName ?? ''} ${t.title}`
        : `${t.title} ${t.artist} ${t.eraCode ?? ''} ${t.producers.join(' ')} ${t.fileName} ${t.altTitles.join(' ')}`;
      const sc = q ? fuzzySubsequenceScore(q, hay) : tagFilterMode ? 24 : 22;
      if (sc > 0) {
        entries.push({
          id: `tr-${t.id}`,
          kind: 'track',
          title: t.title,
          subtitle: `${t.artist}${t.eraCode ? ` · ${t.eraCode}` : ''}${
            t.producers.length > 0 ? ` · prod. ${t.producers.slice(0, 2).join(', ')}` : ''
          }`,
          score: sc + (q ? 14 : 0),
          run: () => {
            void playOrToggleTrack(t, tracks);
            close();
          },
        });
      }
    }

    entries.sort((a, b) => b.score - a.score);
    return entries.slice(0, 48);
  }, [
    query,
    tracks,
    playlists,
    currentLyrics,
    currentTrackId,
    currentTrack,
    loopA,
    loopB,
    stemsActive,
    stemsMode,
    vocalCleaner,
    replayGainEnabled,
    transitionLengthSec,
    getAllStations,
    resolveStationTracks,
    selectStation,
    playTrack,
    playOrToggleTrack,
    seek,
    toggleSlowedReverb,
    addFoldersAndScan,
    setKaraokeOpen,
    setCinemaOpen,
    setStudioFxOpen,
    setEqModalOpen,
    setEqConfig,
    setLyricCardModalOpen,
    setShortcutsModalOpen,
    openClipMaker,
    setActiveView,
    setSettingsTab,
    openPlaylist,
    openSongInfo,
    selectThemePreset,
    pushToast,
    pushHudToast,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current[selectedIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex, open]);

  if (!open) return null;

  const safeIndex = results.length > 0 ? Math.min(selectedIndex, results.length - 1) : -1;

  const iconFor = (entry: SearchEntry) => {
    if (entry.kind === 'station') return <Radio size={15} style={{ color: 'var(--accent)' }} />;
    if (entry.kind === 'playlist') return <ListMusic size={15} className="text-sky-400" />;
    if (entry.kind === 'track') return <Music size={15} className="text-[var(--text-secondary)]" />;
    if (entry.kind === 'lyric') return <Quote size={15} className="text-amber-300" />;
    if (entry.kind === 'theme') return <Palette size={15} className="text-violet-300" />;
    if (entry.id === 'act-stems-acapella' || entry.id === 'act-karaoke')
      return <Mic2 size={15} style={{ color: 'var(--accent)' }} />;
    if (entry.id === 'act-stems-inst' || entry.id === 'act-stems-full')
      return <Music2 size={15} className="text-sky-300" />;
    if (
      entry.id === 'act-vocal-cleaner-toggle' ||
      entry.id === 'act-vocal-cleaner-level' ||
      entry.id === 'act-ai-dereverb'
    )
      return <Wand2 size={15} className="text-emerald-300" />;
    if (entry.id === 'act-export-clean-vocal') return <Download size={15} className="text-emerald-300" />;
    if (entry.id === 'act-stems-vault') return <HardDrive size={15} className="text-amber-300" />;
    if (entry.id === 'act-mashup') return <Layers size={15} className="text-fuchsia-300" />;
    if (entry.id === 'act-clip-maker') return <Scissors size={15} className="text-emerald-300" />;
    if (entry.id === 'act-shortcuts') return <Keyboard size={15} className="text-sky-300" />;
    if (entry.id === 'act-device-profiles') return <Headphones size={15} className="text-violet-300" />;
    if (entry.id === 'act-backup') return <Database size={15} className="text-amber-300" />;
    if (entry.id === 'act-loudness' || entry.id === 'act-crossfade')
      return <Volume2 size={15} className="text-sky-300" />;
    if (entry.id === 'act-studio-fx') return <SlidersHorizontal size={15} className="text-violet-300" />;
    if (entry.id === 'act-cinema') return <Disc3 size={15} className="text-pink-400" />;
    if (entry.id === 'act-slowed') return <Waves size={15} style={{ color: 'var(--accent)' }} />;
    if (entry.id === 'act-card') return <ImagePlus size={15} className="text-emerald-300" />;
    if (entry.id === 'act-eq') return <Sliders size={15} className="text-sky-300" />;
    if (entry.id === 'act-random') return <Shuffle size={15} className="text-orange-300" />;
    if (entry.id === 'act-scan') return <FolderPlus size={15} className="text-amber-300" />;
    if (entry.id === 'act-settings' || entry.id === 'act-ai-stems-settings')
      return <Settings size={15} className="text-zinc-300" />;
    return <Sparkles size={15} className="text-amber-300" />;
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] bg-black/65 backdrop-blur-sm p-4"
      onClick={close}
    >
      <div
        className="vault-modal animate-pop-in w-full max-w-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-[var(--border-subtle)]">
          <Search size={18} className="text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                close();
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (results.length > 0) {
                  setSelectedIndex((prev) => (prev + 1) % results.length);
                }
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (results.length > 0) {
                  setSelectedIndex((prev) => (prev - 1 + results.length) % results.length);
                }
                return;
              }
              if (e.key === 'Enter' && safeIndex >= 0 && results[safeIndex]) {
                e.preventDefault();
                results[safeIndex]!.run();
              }
            }}
            placeholder="Search tracks, lyrics, or type > actions, # era / producer..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-[var(--text-muted)] outline-none"
          />
          <kbd className="px-2 py-0.5 rounded bg-white/[0.07] text-[10px] font-mono text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[440px] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-muted)]">
              No matching tracks, lyrics, stations, or commands found.
            </div>
          ) : (
            results.map((entry, idx) => {
              const isSelected = idx === safeIndex;
              return (
                <button
                  key={entry.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={entry.run}
                  className={`w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-xl text-left transition ${
                    isSelected ? 'bg-white/[0.11]' : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0">
                    {iconFor(entry)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-white truncate">{entry.title}</div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {entry.subtitle}
                    </div>
                  </div>
                  <span className="text-[10px] uppercase tracking-wider font-mono text-[var(--text-muted)]">
                    {entry.kind}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-white/[0.07] bg-white/[0.02] text-[10.5px] font-mono text-[var(--text-muted)]">
          <span>↑↓ Navigate · Enter Run · Esc Close</span>
          <span>&gt; Commands Only · # Era / Producer</span>
        </div>
      </div>
    </div>
  );
};
