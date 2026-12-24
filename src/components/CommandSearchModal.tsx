import React, { useMemo, useState } from 'react';
import {
  Search,
  Music,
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
  Palette,
  Quote,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useRadioStore } from '../stores/useRadioStore';
import { usePlaylistStore } from '../stores/usePlaylistStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useThemeStore } from '../stores/useThemeStore';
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
  const setActiveView = useUIStore((s) => s.setActiveView);
  const setEqModalOpen = useUIStore((s) => s.setEqModalOpen);
  const setLyricCardModalOpen = useUIStore((s) => s.setLyricCardModalOpen);
  const openPlaylist = useUIStore((s) => s.openPlaylist);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const pushToast = useUIStore((s) => s.pushToast);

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

  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim();
    const ql = q.toLowerCase();
    const entries: SearchEntry[] = [
      {
        id: 'act-karaoke',
        kind: 'action',
        title: 'Open Fullscreen Karaoke',
        subtitle: 'Frame-perfect synced lyrics viewer (F / L)',
        score: q ? fuzzySubsequenceScore(q, 'open fullscreen karaoke lyrics') : 70,
        run: () => { setKaraokeOpen(true); close(); },
      },
      {
        id: 'act-slowed',
        kind: 'action',
        title: 'Activate Slowed + Reverb',
        subtitle: 'Toggle 0.80x atmospheric tape slowdown (S)',
        score: q ? fuzzySubsequenceScore(q, 'activate toggle slowed reverb mode dsp') : 68,
        run: () => { toggleSlowedReverb(); close(); },
      },
      {
        id: 'act-card',
        kind: 'action',
        title: 'Create Shareable Lyric Quote Card PNG',
        subtitle: 'Render a 1080×1080 quote card from active lyrics',
        score: q ? fuzzySubsequenceScore(q, 'create shareable lyric quote card png export') : 66,
        run: () => { setLyricCardModalOpen(true); close(); },
      },
      {
        id: 'act-eq',
        kind: 'action',
        title: 'Open 10-Band EQ & DSP',
        subtitle: 'Equalizer, Reverb, Stereo Pan & 6 Transition Engines',
        score: q ? fuzzySubsequenceScore(q, 'open 10 band eq equalizer dsp transitions') : 64,
        run: () => { setEqModalOpen(true); close(); },
      },
      {
        id: 'act-random',
        kind: 'action',
        title: 'Play Random Vault Track',
        subtitle: 'Shuffle straight into a random local file',
        score: q ? fuzzySubsequenceScore(q, 'play random vault track shuffle surprise') : 62,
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
        score: q ? fuzzySubsequenceScore(q, 'scan music folder import audio library') : 60,
        run: () => { void addFoldersAndScan(); close(); },
      },
      {
        id: 'act-info',
        kind: 'action',
        title: 'Open Current Song Info & Snippets',
        subtitle: 'Credits, alternate covers, versions & Genius notes (I)',
        score: q ? fuzzySubsequenceScore(q, 'song info snippets genius credits') : 56,
        run: () => {
          if (currentTrackId) openSongInfo(currentTrackId);
          close();
        },
      },
      {
        id: 'act-settings',
        kind: 'action',
        title: 'Open Settings & Memory Sweeper',
        subtitle: 'Layout presets, themes, Karaoke Studio, RAM cleanup',
        score: q ? fuzzySubsequenceScore(q, 'settings memory sweeper ram layout') : 54,
        run: () => { setActiveView('settings'); close(); },
      },
    ];

    // Active track synced lyric verses search
    if (currentLyrics && currentLyrics.lines.length > 0 && q.length >= 2) {
      let lyricHits = 0;
      for (const line of currentLyrics.lines) {
        if (line.text.toLowerCase().includes(ql)) {
          entries.push({
            id: `lyr-${line.index}`,
            kind: 'lyric',
            title: `“${line.text}”`,
            subtitle: `Seek active track to ${formatDuration(line.startMs / 1000)}`,
            score: 80 - Math.min(20, lyricHits),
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

    // Radio Stations
    for (const s of getAllStations()) {
      const sc = q ? fuzzySubsequenceScore(q, `${s.name} ${s.shortName} ${s.eraCode ?? ''}`) : 30;
      if (sc > 0) {
        entries.push({
          id: `st-${s.id}`,
          kind: 'station',
          title: s.name,
          subtitle: s.kind === 'era' ? `Era Radio • ${s.dateSpan}` : s.kind === 'mood' ? 'Mood & Format Radio' : 'Custom Radio',
          score: sc,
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
    for (const pl of playlists) {
      const sc = q ? fuzzySubsequenceScore(q, pl.name) : 28;
      if (sc > 0) {
        entries.push({
          id: `pl-${pl.id}`,
          kind: 'playlist',
          title: pl.name,
          subtitle: `Playlist • ${pl.trackIds.length} tracks`,
          score: sc,
          run: () => { openPlaylist(pl.id); close(); },
        });
      }
    }

    // Local Tracks
    for (const t of tracks) {
      const hay = `${t.title} ${t.artist} ${t.eraCode ?? ''} ${t.fileName} ${t.altTitles.join(' ')}`;
      const sc = q ? fuzzySubsequenceScore(q, hay) : 22;
      if (sc > 0) {
        entries.push({
          id: `tr-${t.id}`,
          kind: 'track',
          title: t.title,
          subtitle: `${t.artist}${t.eraCode ? ` • ${t.eraCode}` : ''}${t.projectName ? ` • ${t.projectName}` : ''}`,
          score: sc + (q ? 10 : 0),
          run: () => { void playOrToggleTrack(t, tracks); close(); },
        });
      }
    }

    entries.sort((a, b) => b.score - a.score);
    return entries.slice(0, 44);
  }, [
    query,
    tracks,
    playlists,
    currentLyrics,
    currentTrackId,
    getAllStations,
    resolveStationTracks,
    selectStation,
    playTrack,
    playOrToggleTrack,
    seek,
    toggleSlowedReverb,
    addFoldersAndScan,
    setKaraokeOpen,
    setEqModalOpen,
    setLyricCardModalOpen,
    setActiveView,
    openPlaylist,
    openSongInfo,
    selectThemePreset,
    pushToast,
  ]);

  if (!open) return null;

  const iconFor = (entry: SearchEntry) => {
    if (entry.kind === 'station') return <Radio size={15} style={{ color: 'var(--accent)' }} />;
    if (entry.kind === 'playlist') return <ListMusic size={15} className="text-sky-400" />;
    if (entry.kind === 'track') return <Music size={15} className="text-[var(--text-secondary)]" />;
    if (entry.kind === 'lyric') return <Quote size={15} className="text-amber-300" />;
    if (entry.kind === 'theme') return <Palette size={15} className="text-violet-300" />;
    if (entry.id === 'act-slowed') return <Waves size={15} style={{ color: 'var(--accent)' }} />;
    if (entry.id === 'act-karaoke') return <Mic2 size={15} className="text-pink-400" />;
    if (entry.id === 'act-card') return <ImagePlus size={15} className="text-emerald-300" />;
    if (entry.id === 'act-eq') return <Sliders size={15} className="text-sky-300" />;
    if (entry.id === 'act-random') return <Shuffle size={15} className="text-orange-300" />;
    if (entry.id === 'act-scan') return <FolderPlus size={15} className="text-amber-300" />;
    if (entry.id === 'act-settings') return <Settings size={15} className="text-zinc-300" />;
    return <Sparkles size={15} className="text-amber-300" />;
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[12vh] bg-black/65 backdrop-blur-sm p-4"
      onClick={close}
    >
      <div
        className="animate-pop-in w-full max-w-2xl rounded-2xl border border-white/14 bg-[#101219]/96 backdrop-blur-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-[var(--border-subtle)]">
          <Search size={18} className="text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) {
                results[0].run();
              }
            }}
            placeholder="Search tracks, synced lyrics, eras, themes, or quick actions..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-[var(--text-muted)] outline-none"
          />
          <kbd className="px-2 py-0.5 rounded bg-white/[0.07] text-[10px] font-mono text-[var(--text-muted)]">ESC</kbd>
        </div>

        <div className="max-h-[440px] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-muted)]">
              No matching tracks, lyrics, stations, or commands.
            </div>
          ) : (
            results.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={entry.run}
                className="w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-xl text-left hover:bg-white/[0.08] transition"
              >
                <div className="w-8 h-8 rounded-lg bg-white/[0.05] flex items-center justify-center shrink-0">
                  {iconFor(entry)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white truncate">{entry.title}</div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">{entry.subtitle}</div>
                </div>
                <span className="text-[10px] uppercase tracking-wider font-mono text-[var(--text-muted)]">
                  {entry.kind}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
