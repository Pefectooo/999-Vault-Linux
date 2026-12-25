import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Activity,
  Pencil,
  Globe,
  Play,
  Loader2,
  FileText,
  ExternalLink,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useRadioStore } from '../stores/useRadioStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useEqStore } from '../stores/useEqStore';
import { useAnalyzerStore } from '../stores/useAnalyzerStore';
import {
  useStemsStore,
  formatVocalCleanerLevelLabel,
} from '../stores/useStemsStore';
import { THEME_PRESETS } from '../constants/themes';
import { fuzzySubsequenceScore } from '../utils/fuzzyMatch';
import { formatDuration } from '../utils/format';
import { vaultApi } from '../utils/vaultBridge';
import { searchJuiceWrldByLyrics, hydrateRemoteLyricSnippet } from '../api/juicewrldApi';
import type { LocalLyricSearchHit, RemoteLyricSearchHit } from '../utils/lyricSearch';
import type { AudioTrack } from '../types';

interface SearchEntry {
  id: string;
  kind: 'action' | 'track' | 'lyric' | 'station' | 'playlist' | 'theme';
  title: string;
  subtitle: string;
  score: number;
  run: () => void;
}

interface LyricViewEntry {
  id: string;
  section: 'local' | 'remote';
  title: string;
  meta: string;
  matchedLine: string | null;
  prevLine?: string | null;
  nextLine?: string | null;
  timeSec: number | null;
  sourceLabel: string;
  matchCount?: number;
  ownedTrack?: AudioTrack | null;
  run: () => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedVerse(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (!clean) return text;

  // Try full phrase highlight first, then individual words (>= 2 chars)
  const phraseRe = new RegExp(`(${escapeRegExp(clean)})`, 'ig');
  if (phraseRe.test(text)) {
    const parts = text.split(new RegExp(`(${escapeRegExp(clean)})`, 'ig'));
    return parts.map((part, i) =>
      part.toLowerCase() === clean.toLowerCase() ? (
        <mark
          key={i}
          className="bg-amber-400/25 text-amber-100 rounded px-0.5 font-semibold"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );
  }

  const words = Array.from(
    new Set(
      clean
        .split(/\s+/)
        .map((w) => w.replace(/[^a-zA-Z0-9']/g, ''))
        .filter((w) => w.length >= 2)
    )
  );
  if (words.length === 0) return text;

  const wordRe = new RegExp(`(${words.map(escapeRegExp).join('|')})`, 'ig');
  const parts = text.split(wordRe);
  const wordSet = new Set(words.map((w) => w.toLowerCase()));
  return parts.map((part, i) =>
    wordSet.has(part.toLowerCase()) ? (
      <mark
        key={i}
        className="bg-amber-400/25 text-amber-100 rounded px-0.5 font-semibold"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

export const CommandSearchModal: React.FC = () => {
  const open = useUIStore((s) => s.commandSearchOpen);
  const mode = useUIStore((s) => s.commandSearchMode);
  const setCommandSearchOpen = useUIStore((s) => s.setCommandSearchOpen);
  const close = useCallback(() => setCommandSearchOpen(false), [setCommandSearchOpen]);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const setCinemaOpen = useUIStore((s) => s.setCinemaOpen);
  const setStudioFxOpen = useUIStore((s) => s.setStudioFxOpen);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const setEqModalOpen = useUIStore((s) => s.setEqModalOpen);
  const setLyricCardModalOpen = useUIStore((s) => s.setLyricCardModalOpen);
  const setShortcutsModalOpen = useUIStore((s) => s.setShortcutsModalOpen);
  const openClipMaker = useUIStore((s) => s.openClipMaker);
  const openQuickMetadata = useUIStore((s) => s.openQuickMetadata);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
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
  const [localLyricHits, setLocalLyricHits] = useState<LocalLyricSearchHit[]>([]);
  const [remoteLyricHits, setRemoteLyricHits] = useState<RemoteLyricSearchHit[]>([]);
  const [localSearching, setLocalSearching] = useState(false);
  const [remoteSearching, setRemoteSearching] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lyricReqTokenRef = useRef(0);

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? null,
    [tracks, currentTrackId]
  );

  const trackById = useMemo(() => {
    const map = new Map<string, AudioTrack>();
    for (const t of tracks) map.set(t.id, t);
    return map;
  }, [tracks]);

  const trackByJuiceWrldId = useMemo(() => {
    const map = new Map<string, AudioTrack>();
    for (const t of tracks) {
      if (t.juicewrldId && !map.has(t.juicewrldId)) {
        map.set(t.juicewrldId, t);
      }
    }
    return map;
  }, [tracks]);

  const sidecarEntries = useMemo(
    () =>
      tracks
        .filter((t) => Boolean(t.lrcPath))
        .map((t) => ({ trackId: t.id, lrcPath: t.lrcPath! })),
    [tracks]
  );

  const rawTrimmed = query.trim();
  const quotePrefixMode = mode === 'all' && rawTrimmed.startsWith('"');
  const isLyricsView = mode === 'lyrics' || quotePrefixMode;
  const cleanLyricQuery = useMemo(() => {
    if (quotePrefixMode) return rawTrimmed.replace(/^"+|"+$/g, '').trim();
    return rawTrimmed;
  }, [quotePrefixMode, rawTrimmed]);

  const playLocalTrackAt = useCallback(
    (track: AudioTrack, timeSec: number | null) => {
      const targetSec = timeSec != null && Number.isFinite(timeSec) && timeSec > 0 ? timeSec : null;
      if (usePlayerStore.getState().currentTrackId === track.id) {
        if (targetSec !== null) {
          seek(targetSec);
        }
        if (!usePlayerStore.getState().isPlaying) {
          void usePlayerStore.getState().togglePlayPause();
        }
        return;
      }
      void playTrack(track, tracks).then(() => {
        if (targetSec !== null) {
          seek(targetSec);
        }
      });
    },
    [playTrack, seek, tracks]
  );

  // Debounced dual-source lyric search (Local .LRC files + juicewrld.io database)
  useEffect(() => {
    if (!open) return;

    const searchText = isLyricsView ? cleanLyricQuery : rawTrimmed;
    const isCommandOrTag = !isLyricsView && (rawTrimmed.startsWith('>') || rawTrimmed.startsWith('#'));

    if (isCommandOrTag || searchText.length < (isLyricsView ? 2 : 3)) {
      lyricReqTokenRef.current += 1;
      setLocalLyricHits([]);
      setRemoteLyricHits([]);
      setLocalSearching(false);
      setRemoteSearching(false);
      setRemoteError(null);
      return;
    }

    const token = ++lyricReqTokenRef.current;
    setLocalSearching(true);
    if (isLyricsView) {
      setRemoteSearching(true);
      setRemoteError(null);
    } else {
      setRemoteLyricHits([]);
      setRemoteSearching(false);
      setRemoteError(null);
    }

    const timer = window.setTimeout(() => {
      // 1. Local .LRC search (sidecars + vault cache)
      void vaultApi.lyrics
        .searchLocal(searchText, sidecarEntries, isLyricsView ? 30 : 8)
        .then((hits) => {
          if (lyricReqTokenRef.current !== token) return;
          setLocalLyricHits(hits);
          setLocalSearching(false);
        })
        .catch(() => {
          if (lyricReqTokenRef.current !== token) return;
          setLocalLyricHits([]);
          setLocalSearching(false);
        });

      // 2. juicewrld.io full-text lyric search (in Lyrics mode or "quote" mode)
      if (isLyricsView) {
        void searchJuiceWrldByLyrics(searchText, 28)
          .then((hits) => {
            if (lyricReqTokenRef.current !== token) return;
            setRemoteLyricHits(hits);
            setRemoteSearching(false);

            // Lazily hydrate exact matched verse text for top 8 hits
            const topToHydrate = hits.slice(0, 8);
            if (topToHydrate.length === 0) return;

            void (async () => {
              for (let i = 0; i < topToHydrate.length; i += 2) {
                if (lyricReqTokenRef.current !== token) return;
                const batch = topToHydrate.slice(i, i + 2);
                const resolved = await Promise.all(
                  batch.map(async (item) => {
                    try {
                      const snippet = await hydrateRemoteLyricSnippet(
                        item.id,
                        item.matchLineNumber,
                        searchText
                      );
                      return { id: item.id, snippet };
                    } catch {
                      return { id: item.id, snippet: { matchedLine: null, startMs: null } };
                    }
                  })
                );
                if (lyricReqTokenRef.current !== token) return;
                setRemoteLyricHits((prev) =>
                  prev.map((entry) => {
                    const found = resolved.find((r) => r.id === entry.id);
                    if (!found) return entry;
                    return {
                      ...entry,
                      matchedLine: found.snippet.matchedLine ?? entry.matchedLine ?? null,
                      matchTimeSec:
                        entry.matchTimeSec ??
                        (found.snippet.startMs != null ? found.snippet.startMs / 1000 : null),
                    };
                  })
                );
              }
            })();
          })
          .catch(() => {
            if (lyricReqTokenRef.current !== token) return;
            setRemoteLyricHits([]);
            setRemoteSearching(false);
            setRemoteError('Could not reach juicewrld.io lyric index right now.');
          });
      }
    }, 240);

    return () => {
      window.clearTimeout(timer);
    };
  }, [open, isLyricsView, cleanLyricQuery, rawTrimmed, sidecarEntries]);

  const switchMode = useCallback(
    (nextMode: 'all' | 'lyrics') => {
      setCommandSearchOpen(true, nextMode);
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    },
    [setCommandSearchOpen]
  );

  // Build All-Mode entries
  const allResults = useMemo(() => {
    if (isLyricsView) return [];
    const raw = query.trim();
    const actionsOnly = raw.startsWith('>');
    const tagFilterMode = raw.startsWith('#');
    const q = actionsOnly || tagFilterMode ? raw.slice(1).trim() : raw;
    const ql = q.toLowerCase();

    const entries: SearchEntry[] = [];

    if (!tagFilterMode) {
      const studioActions: SearchEntry[] = [
        {
          id: 'act-search-lyrics',
          kind: 'action',
          title: 'Search Songs by Lyrics / Verses (Local .LRC + juicewrld.io)',
          subtitle: 'Find any track by a lyric fragment or bar across your vault and the juicewrld.io database',
          score: q
            ? fuzzySubsequenceScore(q, 'search songs by lyrics verses line bar quote text lrc juicewrld')
            : 84,
          run: () => {
            setQuery('');
            switchMode('lyrics');
          },
        },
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
            ? fuzzySubsequenceScore(q, 'open cinema visualizer fullscreen')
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
          id: 'act-edit-metadata',
          kind: 'action',
          title: 'Edit Current Track Metadata, Rating & Tags',
          subtitle: currentTrack
            ? `Quick inline metadata editor · ${currentTrack.title}`
            : 'Select a track first',
          score: q ? fuzzySubsequenceScore(q, 'edit metadata tags rating bpm key title artist era') : 73,
          run: () => {
            if (!currentTrack) {
              pushToast('No Active Track', 'Play a song first.', 'warning');
            } else {
              openQuickMetadata(currentTrack.id);
            }
            close();
          },
        },
        {
          id: 'act-analyze-bpm-key',
          kind: 'action',
          title: 'Analyze Missing BPM & Musical Key (Local DSP)',
          subtitle: `Run local tempo & key analyzer across ${tracks.filter((t) => !t.bpm || !t.musicalKey).length} tracks`,
          score: q ? fuzzySubsequenceScore(q, 'analyze bpm key tempo camelot local dsp detector') : 75,
          run: () => {
            void useAnalyzerStore.getState().analyzeBatch(tracks, { onlyMissing: true });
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
            id: `lyr-active-${line.index}`,
            kind: 'lyric',
            title: `“${line.text}”`,
            subtitle: `Active track · Seek to ${formatDuration(line.startMs / 1000)}`,
            score: 88 - Math.min(20, lyricHits),
            run: () => {
              seek(line.startMs / 1000);
              setKaraokeOpen(true);
              close();
            },
          });
          lyricHits++;
          if (lyricHits >= 5) break;
        }
      }
    }

    // Cross-library local .LRC matches (surfaced automatically when query >= 3 chars)
    if (!tagFilterMode && q.length >= 3 && localLyricHits.length > 0) {
      for (const hit of localLyricHits.slice(0, 6)) {
        const track = trackById.get(hit.trackId);
        if (!track) continue;
        const timeText = hit.startMs != null ? ` · ${formatDuration(hit.startMs / 1000)}` : '';
        entries.push({
          id: `lyr-vault-${hit.trackId}`,
          kind: 'lyric',
          title: `“${hit.matchedLine}”`,
          subtitle: `${track.title}${timeText} · Local .LRC`,
          score: Math.min(92, Math.round(hit.score * 0.78)),
          run: () => {
            playLocalTrackAt(track, hit.startMs != null ? hit.startMs / 1000 : null);
            close();
          },
        });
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

    // Local Tracks (in # mode, match eras / producers / project names / custom tags)
    for (const t of tracks) {
      const tagStr = (t.userTags ?? []).join(' ');
      const prodStr = t.producers.map((p) => p.name).join(' ');
      const hay = tagFilterMode
        ? `${t.eraCode ?? ''} ${prodStr} ${tagStr} ${t.projectName ?? ''} ${t.title}`
        : `${t.title} ${t.artist} ${t.eraCode ?? ''} ${prodStr} ${tagStr} ${t.fileName} ${t.altTitles.join(' ')}`;
      const sc = q ? fuzzySubsequenceScore(q, hay) : tagFilterMode ? 24 : 22;
      if (sc > 0) {
        entries.push({
          id: `tr-${t.id}`,
          kind: 'track',
          title: t.title,
          subtitle: `${t.artist}${t.eraCode ? ` · ${t.eraCode}` : ''}${
            t.producers.length > 0 ? ` · prod. ${t.producers.slice(0, 2).map((p) => p.name).join(', ')}` : ''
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
    isLyricsView,
    query,
    tracks,
    playlists,
    currentLyrics,
    currentTrackId,
    currentTrack,
    localLyricHits,
    trackById,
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
    playLocalTrackAt,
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
    openQuickMetadata,
    setActiveView,
    setSettingsTab,
    openPlaylist,
    openSongInfo,
    selectThemePreset,
    pushToast,
    pushHudToast,
    switchMode,
    close,
  ]);

  // Build Lyrics-Mode entries (Section 1: Local .LRC, Section 2: juicewrld.io DB)
  const lyricEntries = useMemo<LyricViewEntry[]>(() => {
    if (!isLyricsView) return [];
    const list: LyricViewEntry[] = [];

    for (const hit of localLyricHits) {
      const track = trackById.get(hit.trackId);
      if (!track) continue;
      const metaParts = [track.artist, track.eraCode, track.versionLabel].filter(Boolean);
      const timeSec = hit.startMs != null ? hit.startMs / 1000 : null;
      list.push({
        id: `local-lrc-${hit.trackId}`,
        section: 'local',
        title: track.title,
        meta: metaParts.join(' · '),
        matchedLine: hit.matchedLine,
        prevLine: hit.prevLine,
        nextLine: hit.nextLine,
        timeSec,
        sourceLabel: hit.source === 'sidecar' ? 'Sidecar .LRC' : 'Vault .LRC',
        matchCount: hit.matchCount,
        ownedTrack: track,
        run: () => {
          playLocalTrackAt(track, timeSec);
          close();
        },
      });
    }

    for (const hit of remoteLyricHits) {
      const owned = trackByJuiceWrldId.get(hit.id) ?? null;
      const metaParts = [
        hit.era,
        hit.status ? hit.status.charAt(0).toUpperCase() + hit.status.slice(1) : null,
        hit.versionLabel,
        hit.project,
      ].filter(Boolean);
      list.push({
        id: `remote-jw-${hit.id}`,
        section: 'remote',
        title: hit.title,
        meta: metaParts.join(' · ') || 'juicewrld.io Catalog',
        matchedLine:
          hit.matchedLine ??
          (hit.matchLineNumber != null
            ? `Matched near lyric line #${hit.matchLineNumber}`
            : 'Matched in juicewrld.io lyrics index'),
        timeSec: hit.matchTimeSec,
        sourceLabel: 'juicewrld.io',
        ownedTrack: owned,
        run: () => {
          openCatalogSongInfo(hit.id);
          close();
        },
      });
    }

    return list;
  }, [
    isLyricsView,
    localLyricHits,
    remoteLyricHits,
    trackById,
    trackByJuiceWrldId,
    playLocalTrackAt,
    openCatalogSongInfo,
    close,
  ]);

  const activeListLength = isLyricsView ? lyricEntries.length : allResults.length;

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, open, mode]);

  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current[selectedIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex, open]);

  if (!open) return null;

  const safeIndex = activeListLength > 0 ? Math.min(selectedIndex, activeListLength - 1) : -1;

  const localLyricEntries = lyricEntries.filter((e) => e.section === 'local');
  const remoteLyricEntries = lyricEntries.filter((e) => e.section === 'remote');

  const iconFor = (entry: SearchEntry) => {
    if (entry.kind === 'station') return <Radio size={15} style={{ color: 'var(--accent)' }} />;
    if (entry.kind === 'playlist') return <ListMusic size={15} className="text-sky-400" />;
    if (entry.kind === 'track') return <Music size={15} className="text-[var(--text-secondary)]" />;
    if (entry.kind === 'lyric') return <Quote size={15} className="text-amber-300" />;
    if (entry.kind === 'theme') return <Palette size={15} className="text-violet-300" />;
    if (entry.id === 'act-search-lyrics') return <Quote size={15} className="text-amber-300" />;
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
    if (entry.id === 'act-edit-metadata') return <Pencil size={15} style={{ color: 'var(--accent)' }} />;
    if (entry.id === 'act-analyze-bpm-key') return <Activity size={15} className="text-emerald-300" />;
    if (entry.id === 'act-scan') return <FolderPlus size={15} className="text-amber-300" />;
    if (entry.id === 'act-settings' || entry.id === 'act-ai-stems-settings')
      return <Settings size={15} className="text-zinc-300" />;
    return <Sparkles size={15} className="text-amber-300" />;
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[8vh] bg-black/65 backdrop-blur-sm p-4"
      onClick={close}
    >
      <div
        className="vault-modal animate-pop-in w-full max-w-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Input + Mode Switcher */}
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-[var(--border-subtle)]">
          {isLyricsView ? (
            <Quote size={17} className="text-amber-300 shrink-0" />
          ) : (
            <Search size={17} className="text-[var(--text-muted)] shrink-0" />
          )}
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                close();
                return;
              }
              if (e.key === 'Tab' && !e.shiftKey) {
                e.preventDefault();
                switchMode(mode === 'lyrics' ? 'all' : 'lyrics');
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (activeListLength > 0) {
                  setSelectedIndex((prev) => (prev + 1) % activeListLength);
                }
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (activeListLength > 0) {
                  setSelectedIndex((prev) => (prev - 1 + activeListLength) % activeListLength);
                }
                return;
              }
              if (e.key === 'Enter' && safeIndex >= 0) {
                e.preventDefault();
                if (isLyricsView) {
                  lyricEntries[safeIndex]?.run();
                } else {
                  allResults[safeIndex]?.run();
                }
              }
            }}
            placeholder={
              isLyricsView
                ? 'Type any lyric line or verse fragment (searches local .LRC + juicewrld.io)...'
                : 'Search tracks, > commands, # era/producer, or "verse snippet...'
            }
            className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-[var(--text-muted)] outline-none"
          />

          {/* Compact All / Lyrics Segmented Switcher */}
          <div className="flex items-center p-0.5 rounded-lg bg-white/[0.06] border border-white/[0.08] shrink-0">
            <button
              type="button"
              onClick={() => switchMode('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                mode === 'all' && !quotePrefixMode
                  ? 'bg-white/[0.15] text-white'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => switchMode('lyrics')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                isLyricsView
                  ? 'bg-amber-400/20 text-amber-200 border border-amber-400/25'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              <Quote size={11} />
              Lyrics
            </button>
          </div>

          <kbd className="hidden sm:inline px-2 py-0.5 rounded bg-white/[0.07] text-[10px] font-mono text-[var(--text-muted)] shrink-0">
            ESC
          </kbd>
        </div>

        {/* Results Body */}
        <div className="max-h-[470px] overflow-y-auto p-2">
          {isLyricsView ? (
            cleanLyricQuery.length < 2 ? (
              <div className="py-10 px-6 text-center space-y-3">
                <div className="w-11 h-11 rounded-2xl mx-auto bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-300">
                  <Quote size={20} />
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-white">
                    Search Songs by Lyric Snippet or Verse
                  </div>
                  <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
                    Type at least 2 characters of any lyric line. Matches are pulled simultaneously
                    from your local <span className="font-mono text-white/75">.lrc</span> files and
                    the <span className="font-mono text-white/75">juicewrld.io</span> database.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
                  <span>Try:</span>
                  {['still see your shadows', 'codeine crazy', '999 to get in', 'percs and lean'].map(
                    (example) => (
                      <button
                        key={example}
                        type="button"
                        onClick={() => {
                          setQuery(example);
                          inputRef.current?.focus();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-white/80 hover:text-white transition"
                      >
                        “{example}”
                      </button>
                    )
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3 p-1">
                {/* Section 1: Local .LRC Files */}
                <div>
                  <div className="flex items-center justify-between px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <span className="flex items-center gap-1.5">
                      <FileText size={12} className="text-emerald-300" />
                      Local .LRC Library ({localLyricEntries.length})
                    </span>
                    {localSearching && (
                      <span className="flex items-center gap-1 text-[10px] font-mono text-white/60 normal-case">
                        <Loader2 size={11} className="animate-spin" />
                        Scanning .lrc files...
                      </span>
                    )}
                  </div>

                  {!localSearching && localLyricEntries.length === 0 ? (
                    <div className="px-3 py-3 rounded-xl bg-white/[0.02] border border-white/[0.05] text-xs text-[var(--text-muted)]">
                      No matches in your local <span className="font-mono">.lrc</span> files for “
                      {cleanLyricQuery}”.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {localLyricEntries.map((entry, localIdx) => {
                        const isSelected = localIdx === safeIndex;
                        return (
                          <button
                            key={entry.id}
                            ref={(el) => {
                              itemRefs.current[localIdx] = el;
                            }}
                            type="button"
                            onMouseEnter={() => setSelectedIndex(localIdx)}
                            onClick={entry.run}
                            className={`w-full flex items-start gap-3 px-3 py-2.5 rounded-xl text-left transition ${
                              isSelected ? 'bg-white/[0.11]' : 'hover:bg-white/[0.06]'
                            }`}
                          >
                            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/20 flex items-center justify-center shrink-0 mt-0.5 text-emerald-300">
                              <Play size={13} className="translate-x-[0.5px]" />
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-white truncate">
                                  {entry.title}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {entry.timeSec != null && (
                                    <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-mono text-amber-200">
                                      {formatDuration(entry.timeSec)}
                                    </span>
                                  )}
                                  <span className="text-[10px] font-mono text-emerald-300/80">
                                    {entry.sourceLabel}
                                  </span>
                                </div>
                              </div>
                              {entry.matchedLine && (
                                <div className="text-xs text-white/85 leading-snug">
                                  “{renderHighlightedVerse(entry.matchedLine, cleanLyricQuery)}”
                                </div>
                              )}
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                {entry.meta}
                                {entry.matchCount && entry.matchCount > 1
                                  ? ` · ${entry.matchCount} matching lines`
                                  : ''}
                                {entry.timeSec != null
                                  ? ` · Click to jump to ${formatDuration(entry.timeSec)}`
                                  : ' · Click to play track'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Section 2: juicewrld.io Database */}
                <div>
                  <div className="flex items-center justify-between px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <span className="flex items-center gap-1.5">
                      <Globe size={12} className="text-sky-300" />
                      juicewrld.io Database ({remoteLyricEntries.length})
                    </span>
                    {remoteSearching && (
                      <span className="flex items-center gap-1 text-[10px] font-mono text-white/60 normal-case">
                        <Loader2 size={11} className="animate-spin" />
                        Querying juicewrld.io...
                      </span>
                    )}
                  </div>

                  {remoteError ? (
                    <div className="px-3 py-3 rounded-xl bg-rose-500/10 border border-rose-400/20 text-xs text-rose-200">
                      {remoteError}
                    </div>
                  ) : !remoteSearching && remoteLyricEntries.length === 0 ? (
                    <div className="px-3 py-3 rounded-xl bg-white/[0.02] border border-white/[0.05] text-xs text-[var(--text-muted)]">
                      No matching songs found in the juicewrld.io lyrics database for “
                      {cleanLyricQuery}”.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {remoteLyricEntries.map((entry, remIdx) => {
                        const flatIdx = localLyricEntries.length + remIdx;
                        const isSelected = flatIdx === safeIndex;
                        return (
                          <div
                            key={entry.id}
                            className={`flex items-start gap-2 rounded-xl transition ${
                              isSelected ? 'bg-white/[0.11]' : 'hover:bg-white/[0.06]'
                            }`}
                            onMouseEnter={() => setSelectedIndex(flatIdx)}
                          >
                            <button
                              ref={(el) => {
                                itemRefs.current[flatIdx] = el;
                              }}
                              type="button"
                              onClick={entry.run}
                              className="flex-1 min-w-0 flex items-start gap-3 px-3 py-2.5 text-left"
                            >
                              <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-400/20 flex items-center justify-center shrink-0 mt-0.5 text-sky-300">
                                <Globe size={14} />
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-sm font-semibold text-white truncate">
                                    {entry.title}
                                  </span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {entry.timeSec != null && (
                                      <span className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-mono text-sky-200">
                                        {formatDuration(entry.timeSec)}
                                      </span>
                                    )}
                                    <ExternalLink size={11} className="text-white/40" />
                                  </div>
                                </div>
                                {entry.matchedLine && (
                                  <div className="text-xs text-white/85 leading-snug">
                                    “{renderHighlightedVerse(entry.matchedLine, cleanLyricQuery)}”
                                  </div>
                                )}
                                <div className="text-[11px] text-[var(--text-muted)] truncate">
                                  {entry.meta}
                                </div>
                              </div>
                            </button>

                            {entry.ownedTrack && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playLocalTrackAt(entry.ownedTrack!, entry.timeSec);
                                  close();
                                }}
                                title={
                                  entry.timeSec != null
                                    ? `Play local copy at ${formatDuration(entry.timeSec)}`
                                    : 'Play local copy'
                                }
                                className="self-center mr-2.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/25 text-emerald-200 text-[11px] font-semibold flex items-center gap-1 shrink-0 transition"
                              >
                                <Play size={11} />
                                In Vault
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )
          ) : allResults.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <div className="text-xs text-[var(--text-muted)]">
                No matching tracks, lyrics, stations, or commands found.
              </div>
              {rawTrimmed.length >= 2 && (
                <button
                  type="button"
                  onClick={() => switchMode('lyrics')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/25 text-xs font-medium text-amber-200 transition"
                >
                  <Quote size={12} />
                  Search “{rawTrimmed}” in Local .LRC + juicewrld.io Lyrics
                </button>
              )}
            </div>
          ) : (
            <>
              {allResults.map((entry, idx) => {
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
              })}

              {rawTrimmed.length >= 2 &&
                !rawTrimmed.startsWith('>') &&
                !rawTrimmed.startsWith('#') && (
                  <div className="mt-1 pt-1 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => switchMode('lyrics')}
                      className="w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl text-left text-xs text-amber-200/90 hover:bg-amber-400/10 transition"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Quote size={13} className="shrink-0" />
                        <span className="truncate">
                          Search “{rawTrimmed}” across all local .LRC files & juicewrld.io lyrics
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-white/50 shrink-0">TAB</span>
                    </button>
                  </div>
                )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-white/[0.07] bg-white/[0.02] text-[10.5px] font-mono text-[var(--text-muted)]">
          <span>↑↓ Navigate · Enter Open/Play · Tab All/Lyrics · Esc Close</span>
          <span>&gt; Commands · # Era/Tag · &quot;Lyrics</span>
        </div>
      </div>
    </div>
  );
};
