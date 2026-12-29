import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Play,
  Pause,
  Sparkles,
  Image as ImageIcon,
  FolderOpen,
  ExternalLink,
  BookOpen,
  Plus,
  RefreshCw,
  Clock,
  Calendar,
  MapPin,
  FileAudio,
  Music,
  Mic2,
  Radio,
  Layers,
  Search,
  Send,
  Trash2,
  ArrowUpRight,
  Tag,
  Disc3,
  Users,
  Bookmark,
  GitCompareArrows,
  Pencil,
  Activity,
  X,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useRadioStore } from '../stores/useRadioStore';
import { useAnalyzerStore } from '../stores/useAnalyzerStore';
import { useTrackEnrichment } from '../hooks/useTrackEnrichment';
import { autoTagSingleTrack } from '../api/autoTagger';
import { fetchAllCatalogSongsCached } from '../api/juicewrldApi';
import { vaultApi } from '../utils/vaultBridge';
import { formatBytes, formatDuration, formatSampleRate } from '../utils/format';
import { findSameSessionSongs } from '../utils/vaultExplorer';
import { SUGGESTED_USER_TAGS } from '../utils/libraryFilters';
import { ERA_STATIONS, getEraAccent, resolveCanonicalEra } from '../constants/eras';
import { TrackCover } from './TrackCover';
import { CoverDropZone } from './CoverDropZone';
import { StarRating } from './StarRating';
import { SnippetPlayer } from './SnippetPlayer';
import { ManualMatchModal } from './ManualMatchModal';
import { VersionSwitcher } from './VersionSwitcher';
import type { TrackerCatalogSong } from '../types';

export const SongInfoView: React.FC = () => {
  const songInfoTrackId = useUIStore((s) => s.songInfoTrackId);
  const songInfoCatalogId = useUIStore((s) => s.songInfoCatalogId);
  const openSongInfo = useUIStore((s) => s.openSongInfo);
  const openCatalogSongInfo = useUIStore((s) => s.openCatalogSongInfo);
  const openTrackerWithFilter = useUIStore((s) => s.openTrackerWithFilter);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const openCoverPicker = useUIStore((s) => s.openCoverPicker);
  const openQuickMetadata = useUIStore((s) => s.openQuickMetadata);
  const openLyricsSync = useUIStore((s) => s.openLyricsSync);
  const openGeniusDrawer = useUIStore((s) => s.openGeniusDrawer);
  const openAbCompare = useUIStore((s) => s.openAbCompare);
  const setKaraokeOpen = useUIStore((s) => s.setKaraokeOpen);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const pushToast = useUIStore((s) => s.pushToast);

  const tracks = useLibraryStore((s) => s.tracks);
  const updateTrack = useLibraryStore((s) => s.updateTrack);
  const setTrackRating = useLibraryStore((s) => s.setTrackRating);
  const addUserTag = useLibraryStore((s) => s.addUserTag);
  const removeUserTag = useLibraryStore((s) => s.removeUserTag);
  const addCustomSnippet = useLibraryStore((s) => s.addCustomSnippet);
  const addTimestampNote = useLibraryStore((s) => s.addTimestampNote);
  const deleteTimestampNote = useLibraryStore((s) => s.deleteTimestampNote);
  const addChapter = useLibraryStore((s) => s.addChapter);
  const deleteChapter = useLibraryStore((s) => s.deleteChapter);

  const analyzerRunning = useAnalyzerStore((s) => s.running);
  const analyzeTrack = useAnalyzerStore((s) => s.analyzeTrack);

  const directTrack = tracks.find((t) => t.id === songInfoTrackId);
  const matchedLocalByCatalog =
    !directTrack && songInfoCatalogId
      ? tracks.find((t) => t.juicewrldId === songInfoCatalogId)
      : undefined;
  const track = directTrack ?? matchedLocalByCatalog;

  const playTrack = usePlayerStore((s) => s.playTrack);
  const playOrToggleTrack = usePlayerStore((s) => s.playOrToggleTrack);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const seek = usePlayerStore((s) => s.seek);
  const loadLyricsForTrack = usePlayerStore((s) => s.loadLyricsForTrack);
  const selectStation = useRadioStore((s) => s.selectStation);
  const resolveStationTracks = useRadioStore((s) => s.resolveStationTracks);

  const {
    detail,
    setDetail,
    snippets,
    links,
    genius,
    geniusError,
    geniusNeedsToken,
    loadingJw,
    loadingGenius,
    reload,
  } = useTrackEnrichment(track, !directTrack ? songInfoCatalogId : null);

  const [tagging, setTagging] = useState(false);
  const [manualMatchOpen, setManualMatchOpen] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [chapterInput, setChapterInput] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [catalogSongs, setCatalogSongs] = useState<TrackerCatalogSong[]>([]);

  useEffect(() => {
    let active = true;
    void fetchAllCatalogSongsCached()
      .then((songs) => {
        if (active) setCatalogSongs(songs);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const recordedIsoForSession = detail?.dates?.recorded?.date ?? null;
  const recordedTextForSession = detail?.dates?.recorded?.text ?? track?.recordedDate ?? null;
  const locationForSession = detail?.location ?? track?.location ?? null;

  const sameSession = useMemo(
    () =>
      findSameSessionSongs(
        {
          localTrackId: track?.id ?? null,
          juicewrldId: detail?.id ?? track?.juicewrldId ?? songInfoCatalogId,
          recordedIso: recordedIsoForSession,
          recordedText: recordedTextForSession,
          location: locationForSession,
        },
        tracks,
        catalogSongs
      ),
    [
      track?.id,
      track?.juicewrldId,
      detail?.id,
      songInfoCatalogId,
      recordedIsoForSession,
      recordedTextForSession,
      locationForSession,
      tracks,
      catalogSongs,
    ]
  );

  if (!track && !songInfoCatalogId) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
        <p className="text-sm">No track selected.</p>
        <button
          type="button"
          onClick={() => setActiveView('library')}
          className="px-4 py-2 rounded-xl bg-white/10 text-white text-xs"
        >
          Back to Library
        </button>
      </div>
    );
  }

  const resolvedEra = resolveCanonicalEra({
    eraCode: detail?.era ?? track?.eraCode ?? null,
    eraName: detail?.eraName ?? track?.eraName ?? null,
    projectName: detail?.projectName ?? detail?.project ?? track?.projectName ?? null,
    album: track?.album ?? null,
    artist: detail?.artists ?? track?.artist ?? null,
    title: detail?.title ?? track?.title ?? null,
    releasedDate: detail?.dates?.released?.date ?? detail?.dates?.released?.text ?? track?.releasedDate ?? null,
    recordedDate: detail?.dates?.recorded?.date ?? detail?.dates?.recorded?.text ?? track?.recordedDate ?? null,
    year: track?.year ?? null,
  });
  const eraCode = resolvedEra.eraCode;
  const eraName = resolvedEra.eraName;
  const eraAccent = getEraAccent(eraCode);
  const statusValue = detail?.status ?? track?.status ?? null;
  const statusLabel = detail?.statusLabel ?? track?.statusLabel ?? statusValue;
  const allSnippets = [...(track?.customSnippets ?? []), ...snippets];
  const producers = detail?.credits?.producers?.length ? detail.credits.producers : (track?.producers ?? []);
  const engineers = detail?.credits?.engineers?.length ? detail.credits.engineers : (track?.engineers ?? []);
  const altTitles = detail?.altTitles?.length ? detail.altTitles : (track?.altTitles ?? []);
  const officialNotes = detail?.notes?.length ? detail.notes : (track?.notes ?? []);
  const personalNotes = track?.timestampNotes ?? [];
  const recorded = detail?.dates?.recorded?.text ?? track?.recordedDate ?? null;
  const recordedIso = detail?.dates?.recorded?.date ?? null;
  const released = detail?.dates?.released?.text ?? track?.releasedDate ?? null;
  const releasedIso = detail?.dates?.released?.date ?? null;
  const surfaced = detail?.dates?.surfaced?.text ?? track?.surfacedDate ?? null;
  const surfacedIso = detail?.dates?.surfaced?.date ?? null;
  const location = detail?.location ?? track?.location ?? null;
  const bpm = detail?.bpm ?? track?.bpm ?? null;
  const musicalKey = detail?.key ?? track?.musicalKey ?? null;
  const trackType = detail?.type ?? track?.trackType ?? null;
  const roleLabel = detail?.roleLabel ?? track?.roleLabel ?? null;
  const versionLabel = detail?.versionLabel ?? track?.versionLabel ?? null;
  const previewed = detail?.dates?.previewed?.text ?? track?.previewedDate ?? null;
  const previewedIso = detail?.dates?.previewed?.date ?? null;
  const remasterFlag = Boolean(detail?.remaster);
  const sampleFromNotes = officialNotes.find((n) => /\bsample[sd]?\b|\binterpolation\b/i.test(n)) ?? null;
  const sampleInfo =
    detail?.sample ||
    (detail?.samples?.length ? detail.samples.join(' · ') : null) ||
    detail?.instrumental ||
    track?.sampleInfo ||
    sampleFromNotes ||
    null;
  const titleText = detail?.title ?? track?.title ?? (loadingJw ? 'Loading song...' : 'Unknown Track');
  const artistText = detail?.artists ?? track?.artist ?? 'Juice WRLD';
  const versions = detail?.versions;
  const featuredArtists = (() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (raw: string) => {
      const name = raw.trim().replace(/^[([{"']+|[)\]}"']+$/g, '');
      if (!name) return;
      const lower = name.toLowerCase();
      if (lower.includes('juice wrld') || lower.includes('juicethekidd') || lower === 'juice' || seen.has(lower)) return;
      seen.add(lower);
      out.push(name);
    };
    const artistParts = artistText.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i);
    for (const part of artistParts) add(part);
    for (const a of track?.featuredArtists ?? []) add(a);
    for (const a of genius?.featuredArtists ?? []) add(a);
    return out;
  })();

  const handleAutoTag = async () => {
    if (!track) return;
    setTagging(true);
    const res = await autoTagSingleTrack(track);
    setTagging(false);
    if (res.ok && res.patch) {
      updateTrack(track.id, res.patch);
      if (res.detail) setDetail(res.detail);
      const breakdown = res.matchScore?.reason ? ` · ${res.matchScore.reason}` : '';
      pushToast(
        'Auto-tagged from juicewrld.io',
        `Confidence ${Math.round(res.confidence * 100)}%${breakdown}`,
        'success'
      );
    } else {
      pushToast('Auto-tag blocked', res.error, 'warning');
    }
  };

  const handleStartEraRadio = () => {
    const station = eraCode
      ? ERA_STATIONS.find((s) => s.eraCode?.toUpperCase() === eraCode.toUpperCase())
      : undefined;
    if (!station) {
      setActiveView('radio');
      return;
    }
    selectStation(station.id);
    const queue = resolveStationTracks(station, tracks);
    if (queue.length > 0) {
      void playTrack(queue[0]!, queue, station.id);
      pushToast(`Tuned to ${station.shortName}`, `${queue.length} local tracks queued`, 'success');
    } else {
      pushToast('Era Radio opened', `No local tracks tagged ${station.shortName} yet`, 'info');
    }
    setActiveView('radio');
  };

  const handleAddLocalSnippet = async () => {
    if (!track) return;
    const picked = await vaultApi.dialogs.pickAudioFile();
    if (!picked) return;
    addCustomSnippet(track.id, {
      id: `local-snip-${Date.now()}`,
      title: picked.fileName.replace(/\.[^/.]+$/, ''),
      url: picked.mediaUrl,
      localPath: picked.filePath,
      tags: ['snippet'],
      tagLabels: ['Local Snippet'],
      category: 'Local Audio',
      kind: 'audio',
      uploaded: true,
    });
    pushToast('Added local snippet', picked.fileName, 'success');
  };

  const handleOpenKaraoke = async () => {
    if (!track) return;
    if (currentTrackId !== track.id) {
      await playTrack(track, tracks);
    }
    await loadLyricsForTrack(track, true);
    setKaraokeOpen(true);
  };

  const handlePinNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!track || !noteInput.trim()) return;
    const sec = currentTrackId === track.id ? currentTime : 0;
    addTimestampNote(track.id, sec, noteInput);
    setNoteInput('');
    pushToast('Note pinned', `Saved at ${formatDuration(sec)}`, 'success');
  };

  const handleAddChapter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!track || !chapterInput.trim()) return;
    const sec = currentTrackId === track.id ? currentTime : 0;
    addChapter(track.id, sec, chapterInput);
    setChapterInput('');
    pushToast('Chapter added', `Saved at ${formatDuration(sec)}`, 'success');
  };

  return (
    <div className="h-full overflow-y-auto px-6 md:px-8 pt-6 pb-10">
      <button
        type="button"
        onClick={() => setActiveView(songInfoCatalogId && !directTrack ? 'tracker' : 'library')}
        className="mb-5 inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] hover:text-white transition"
      >
        <ArrowLeft size={15} /> {songInfoCatalogId && !directTrack ? 'Back to Tracker' : 'Back to Library'}
      </button>

      {/* Magazine Hero Header */}
      <div
        className="rounded-3xl p-7 border border-[var(--border-subtle)] mb-7 flex flex-col lg:flex-row gap-7 items-start"
        style={{
          background: `linear-gradient(135deg, ${eraAccent}22 0%, rgba(16,18,24,0.88) 55%, rgba(8,9,12,0.94) 100%)`,
        }}
      >
        <CoverDropZone track={track} className="w-52 h-52 shrink-0">
          <button
            type="button"
            disabled={!track}
            onClick={() => track && openCoverPicker(track.id)}
            className="group relative w-52 h-52 rounded-2xl overflow-hidden bg-black/40 border border-white/12 disabled:cursor-default"
            style={{ boxShadow: 'var(--artwork-shadow)' }}
            title={track ? 'Click to browse alternate covers or drop an image file here' : 'Catalog cover art'}
          >
            <TrackCover
              track={track}
              src={detail?.cover}
              eraCode={eraCode}
              title={titleText}
              iconSize={48}
              loading="eager"
              className="w-full h-full object-cover transition group-hover:scale-105"
            />
            {track && (
              <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center gap-1 text-white text-xs transition px-3 text-center">
                <ImageIcon size={20} />
                <span className="font-semibold">Alternate Covers</span>
                <span className="text-[10px] text-white/75">or drop image file</span>
              </div>
            )}
          </button>
        </CoverDropZone>

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2.5">
            {eraCode && (
              <button
                type="button"
                onClick={() =>
                  openTrackerWithFilter({
                    kind: 'era',
                    label: `Era: ${eraName || eraCode}`,
                    value: eraCode,
                    sortMode: 'oldest-recorded',
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide transition hover:brightness-125 cursor-pointer"
                style={{ background: `${eraAccent}28`, color: eraAccent, border: `1px solid ${eraAccent}55` }}
                title="Filter Tracker by Era"
              >
                <span>{eraName ? `${eraName} (${eraCode})` : eraCode}</span>
                <ArrowUpRight size={11} />
              </button>
            )}
            {statusValue && statusLabel && (
              <button
                type="button"
                onClick={() =>
                  openTrackerWithFilter({
                    kind: 'status',
                    label: `Status: ${statusLabel}`,
                    value: statusValue,
                    sortMode: 'oldest-recorded',
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.08] hover:bg-white/[0.18] text-white capitalize transition cursor-pointer"
                title="Filter Tracker by Status"
              >
                <span>{statusLabel}</span>
                <ArrowUpRight size={11} />
              </button>
            )}
            {trackType && (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.06] border border-white/[0.08] text-[var(--text-secondary)]">
                {trackType}{roleLabel && roleLabel.toLowerCase() !== trackType.toLowerCase() ? ` · ${roleLabel}` : ''}
              </span>
            )}
            {remasterFlag && (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sky-500/18 text-sky-300">
                Remaster
              </span>
            )}
            {track ? (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/18 text-emerald-300">
                In My Vault{track.lossless ? ' · Lossless' : ''}
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.06] text-[var(--text-muted)]">
                Catalog Entry (Not in local vault)
              </span>
            )}
            {track && <VersionSwitcher track={track} placement="down" />}
          </div>

          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-white">{titleText}</h1>
          <p className="mt-1.5 text-base text-[var(--text-secondary)]">
            {artistText}
            {detail?.projectName || track?.projectName ? ` • ${detail?.projectName || track?.projectName}` : ''}
          </p>

          {altTitles.length > 0 && (
            <div className="mt-3 text-xs text-[var(--text-muted)]">
              <span className="uppercase tracking-wider mr-2">Also known as:</span>
              <span className="text-[var(--text-secondary)]">{altTitles.join(' · ')}</span>
            </div>
          )}

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2.5 mt-6">
            {track && (
              <>
                <button
                  type="button"
                  onClick={() => void playOrToggleTrack(track, tracks)}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-semibold transition hover:brightness-110"
                  style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                >
                  {currentTrackId === track.id && isPlaying ? (
                    <>
                      <Pause size={14} fill="currentColor" /> Pause
                    </>
                  ) : currentTrackId === track.id ? (
                    <>
                      <Play size={14} fill="currentColor" /> Resume
                    </>
                  ) : (
                    <>
                      <Play size={14} fill="currentColor" /> Play Track
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => openQuickMetadata(track.id)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-xs font-medium text-white transition"
                >
                  <Pencil size={14} style={{ color: 'var(--accent)' }} />
                  <span>Edit Metadata</span>
                </button>
                <button
                  type="button"
                  disabled={analyzerRunning}
                  onClick={() => void analyzeTrack(track)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-xs font-medium text-white transition disabled:opacity-45"
                >
                  <Activity size={14} className={analyzerRunning ? 'animate-pulse text-[var(--accent)]' : ''} />
                  <span>Analyze BPM &amp; Key</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleAutoTag()}
                  disabled={tagging}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-xs font-medium text-white transition"
                >
                  <Sparkles size={14} className={tagging ? 'animate-pulse' : ''} />
                  <span>{tagging ? 'Tagging...' : 'Apply API Metadata'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setManualMatchOpen(true)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-xs font-medium text-white transition"
                >
                  <Search size={14} />
                  <span>Manual Match / Search</span>
                </button>
                <button
                  type="button"
                  onClick={() => openLyricsSync(track.id)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-white transition"
                >
                  <RefreshCw size={14} />
                  <span>Sync Lyrics</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCoverPicker(track.id)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-white transition"
                >
                  <ImageIcon size={14} /> Alternate Covers
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenKaraoke()}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-white transition"
                >
                  <Mic2 size={14} /> Karaoke
                </button>
                <button
                  type="button"
                  onClick={() => openAbCompare(track.id)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-white transition"
                >
                  <GitCompareArrows size={14} style={{ color: 'var(--accent)' }} /> Compare A/B
                </button>
                <button
                  type="button"
                  onClick={() => void vaultApi.shell.showInFolder(track.filePath)}
                  className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-xs text-[var(--text-secondary)] hover:text-white transition"
                >
                  <FolderOpen size={14} /> Reveal File
                </button>
              </>
            )}

            {eraCode && (
              <button
                type="button"
                onClick={handleStartEraRadio}
                className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-white transition"
              >
                <Radio size={14} style={{ color: eraAccent }} /> Start Era Radio
              </button>
            )}

            {(detail?.url || track?.juicewrldUrl) && (
              <button
                type="button"
                onClick={() => void vaultApi.shell.openExternal((detail?.url || track?.juicewrldUrl)!)}
                className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] text-xs text-[var(--text-secondary)] hover:text-white transition"
              >
                <ExternalLink size={13} /> Open on juicewrld.io
              </button>
            )}
          </div>

          {/* Inline 5-Star Rating & Custom Collector Tags */}
          {track && (
            <div className="mt-5 pt-4 border-t border-white/[0.08] flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Rating
                </span>
                <StarRating
                  value={track.rating}
                  size={15}
                  onChange={(next) => {
                    setTrackRating(track.id, next);
                    pushToast(next ? `Rated ${next} ★` : 'Rating Cleared', track.title, 'success');
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[220px]">
                <Tag size={12} className="text-[var(--text-muted)] shrink-0" />
                {(track.userTags ?? []).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => removeUserTag(track.id, tag)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--accent)]/15 border border-[var(--accent)]/40 text-white hover:bg-rose-500/20 hover:border-rose-400/50 transition"
                    title="Click to remove tag"
                  >
                    <span>#{tag}</span>
                    <X size={10} />
                  </button>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!tagDraft.trim()) return;
                    addUserTag(track.id, tagDraft);
                    setTagDraft('');
                  }}
                  className="inline-flex items-center gap-1"
                >
                  <input
                    type="text"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    placeholder="+ Add tag..."
                    className="w-28 px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.1] text-[11px] text-white placeholder:text-white/40 outline-none focus:border-[var(--accent)]"
                  />
                </form>
                {(track.userTags ?? []).length === 0 && (
                  <div className="hidden md:flex items-center gap-1">
                    {SUGGESTED_USER_TAGS.slice(0, 4).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => addUserTag(track.id, preset)}
                        className="px-1.5 py-0.5 rounded text-[10px] bg-white/[0.04] hover:bg-white/[0.1] text-white/55 hover:text-white transition"
                      >
                        +{preset}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Magazine Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Left 2 Columns */}
        <div className="xl:col-span-2 space-y-6">
          {/* Playable Snippets */}
          <section className="vault-glass rounded-2xl border p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-lg font-bold text-white">Playable Snippets</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Previewing any snippet automatically pauses main playback and resumes afterward.
                </p>
              </div>
              {track && (
                <button
                  type="button"
                  onClick={() => void handleAddLocalSnippet()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-xs text-white transition"
                >
                  <Plus size={13} /> Attach Local Snippet
                </button>
              )}
            </div>

            {loadingJw && allSnippets.length === 0 ? (
              <div className="py-8 text-xs text-[var(--text-muted)] flex items-center gap-2">
                <RefreshCw size={14} className="animate-spin" /> Loading snippets from juicewrld.io...
              </div>
            ) : allSnippets.length === 0 ? (
              <div className="py-8 text-xs text-[var(--text-muted)] text-center rounded-xl bg-white/[0.02] border border-dashed border-white/10">
                No snippets listed on juicewrld.io for this track.
              </div>
            ) : (
              <div className="space-y-3">
                {allSnippets.map((snip) => (
                  <SnippetPlayer key={snip.id} snippet={snip} />
                ))}
              </div>
            )}
          </section>

          {/* Known Versions & Studio Sessions */}
          {versions && (versions.entries.length > 0 || versions.sessions.length > 0) && (
            <section className="vault-glass rounded-2xl border p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Layers size={18} style={{ color: eraAccent }} />
                <h2 className="text-lg font-bold text-white">Known Versions &amp; Studio Sessions</h2>
              </div>

              {versions.entries.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {versions.entries.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => openCatalogSongInfo(v.id)}
                      className={`p-3 rounded-xl border text-left transition ${
                        v.id === detail?.id
                          ? 'border-[var(--accent)] bg-white/[0.08]'
                          : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">{v.title}</span>
                        {v.main && (
                          <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                            Main
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                        {v.label} · {v.status}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {versions.sessions.length > 0 && (
                <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                  <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                    Linked Studio Sessions
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {versions.sessions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => openCatalogSongInfo(s.id)}
                        className="p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.07] text-left transition"
                      >
                        <div className="text-xs font-medium text-white truncate">{s.title}</div>
                        <div className="text-[10.5px] text-[var(--text-muted)] truncate">{s.roleLabel || s.label}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Same Studio Night & Session Explorer */}
          {(sameSession.sameNight.length > 0 || sameSession.sameStudio.length > 0) && (
            <section className="vault-glass rounded-2xl border p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calendar size={17} style={{ color: eraAccent }} />
                  <h2 className="text-lg font-bold text-white">Same Studio Night &amp; Session</h2>
                </div>
                <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                  {[sameSession.dateKey, sameSession.studioKey].filter(Boolean).join(' · ')}
                </span>
              </div>

              {sameSession.sameNight.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                    Recorded Same Day ({sameSession.sameNight.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {sameSession.sameNight.slice(0, 12).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5 hover:bg-white/[0.06] transition"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (item.localTrack) openSongInfo(item.localTrack.id);
                            else if (item.catalogSong) openCatalogSongInfo(item.catalogSong.id);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-xs font-semibold text-white">{item.title}</div>
                          <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                            {[
                              item.localTrack ? 'In Vault' : 'Catalog',
                              item.eraCode,
                              item.status,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </button>
                        {item.localTrack && (
                          <button
                            type="button"
                            onClick={() => void playOrToggleTrack(item.localTrack!, tracks)}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.08] text-white hover:bg-white/[0.16] transition"
                            title="Play from vault"
                          >
                            <Play size={12} fill="currentColor" className="ml-0.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {sameSession.sameStudio.length > 0 && (
                <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                  <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                    Also Recorded at {sameSession.studioKey} ({sameSession.sameStudio.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {sameSession.sameStudio.slice(0, 8).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2 hover:bg-white/[0.06] transition"
                      >
                        <button
                          type="button"
                          onClick={() => item.localTrack && openSongInfo(item.localTrack.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-xs font-medium text-white">{item.title}</div>
                          <div className="mt-0.5 truncate text-[10.5px] text-[var(--text-muted)]">
                            {[item.recordedText, item.eraCode].filter(Boolean).join(' · ')}
                          </div>
                        </button>
                        {item.localTrack && (
                          <button
                            type="button"
                            onClick={() => void playOrToggleTrack(item.localTrack!, tracks)}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.08] text-white hover:bg-white/[0.16] transition"
                            title="Play from vault"
                          >
                            <Play size={12} fill="currentColor" className="ml-0.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* UNIFIED 3-SECTION NOTES: Official Lore + Genius + Personal Timestamped Notes */}
          <section className="vault-glass rounded-2xl border p-6 space-y-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sparkles size={17} style={{ color: 'var(--accent)' }} />
              <span>Official Session Notes &amp; Lore (juicewrld.io)</span>
            </h2>
            {officialNotes.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {loadingJw ? 'Loading session lore...' : 'No official session notes listed on juicewrld.io for this track.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {officialNotes.map((n, i) => (
                  <p key={i} className="text-sm text-[var(--text-secondary)] leading-relaxed">
                    {n}
                  </p>
                ))}
              </div>
            )}
          </section>

          <section className="vault-glass rounded-2xl border p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <BookOpen size={18} className="text-[#ffff64]" />
                <h2 className="text-lg font-bold text-white">Genius Description &amp; Annotations</h2>
              </div>
              {genius && (
                <button
                  type="button"
                  onClick={() => openGeniusDrawer(genius)}
                  className="text-xs font-semibold text-[#ffff64] hover:underline"
                >
                  Open Side Drawer ({genius.annotations.length})
                </button>
              )}
            </div>

            {loadingGenius ? (
              <div className="py-6 text-xs text-[var(--text-muted)] flex items-center gap-2">
                <RefreshCw size={14} className="animate-spin" /> Fetching Genius background &amp; annotations...
              </div>
            ) : geniusNeedsToken ? (
              <div className="p-4 rounded-xl bg-white/[0.03] border border-dashed border-white/15 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[var(--text-secondary)] max-w-md">{geniusError}</p>
                <button
                  type="button"
                  onClick={() => setSettingsTab('integrations')}
                  className="px-3.5 py-2 rounded-xl bg-[#ffff64] text-black text-xs font-bold"
                >
                  Configure Genius Token
                </button>
              </div>
            ) : geniusError && !genius ? (
              <div className="text-xs text-[var(--text-muted)]">{geniusError}</div>
            ) : genius ? (
              <div className="space-y-4">
                {genius.description && (
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
                    {genius.description}
                  </p>
                )}
                {genius.annotations.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {genius.annotations.slice(0, 6).map((ann) => (
                      <button
                        key={ann.id}
                        type="button"
                        onClick={() => openGeniusDrawer(genius, ann.id)}
                        className="p-3.5 rounded-xl bg-white/[0.04] hover:bg-[#ffff64]/[0.08] border border-white/[0.08] hover:border-[#ffff64]/40 text-left transition"
                      >
                        <div className="text-xs font-semibold text-white line-clamp-2 italic mb-1.5">
                          “{ann.fragment}”
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] line-clamp-2">{ann.body}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </section>

          {track && (
            <section className="vault-glass rounded-2xl border p-6 space-y-4">
              <h2 className="text-lg font-bold text-white">
                Personal Timestamped Notes ({personalNotes.length})
              </h2>
              <form onSubmit={handlePinNote} className="flex items-center gap-2">
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={`Pin a note at ${formatDuration(currentTrackId === track.id ? currentTime : 0)}...`}
                  className="flex-1 px-3.5 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  disabled={!noteInput.trim()}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold disabled:opacity-35"
                  style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                >
                  <Send size={13} />
                </button>
              </form>
              {personalNotes.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No personal notes saved for this track yet.</p>
              ) : (
                <div className="space-y-2">
                  {personalNotes.map((n) => (
                    <div
                      key={n.id}
                      className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (currentTrackId === track.id) seek(n.timeSec);
                          else void playTrack(track, tracks).then(() => seek(n.timeSec));
                        }}
                        className="px-2 py-0.5 rounded-md font-mono text-[11px] font-bold shrink-0"
                        style={{ background: 'var(--accent-glow)', color: 'var(--accent)' }}
                      >
                        {formatDuration(n.timeSec)}
                      </button>
                      <p className="text-xs text-white/90 flex-1 leading-relaxed">{n.text}</p>
                      <button
                        type="button"
                        onClick={() => deleteTimestampNote(track.id, n.id)}
                        className="p-1 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/15"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {track && (
            <section className="vault-glass rounded-2xl border p-6 space-y-4">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Bookmark size={16} style={{ color: 'var(--accent)' }} />
                <span>Studio Chapters &amp; Waveform Bookmarks ({track.chapters?.length ?? 0})</span>
              </h2>
              <form onSubmit={handleAddChapter} className="flex items-center gap-2">
                <input
                  type="text"
                  value={chapterInput}
                  onChange={(e) => setChapterInput(e.target.value)}
                  placeholder={`Mark a chapter at ${formatDuration(currentTrackId === track.id ? currentTime : 0)} (e.g. Beat Switch)...`}
                  className="flex-1 px-3.5 py-2 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  disabled={!chapterInput.trim()}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold disabled:opacity-35"
                  style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
                >
                  Mark
                </button>
              </form>
              {(track.chapters?.length ?? 0) === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  No chapters saved yet. Drop chapter ticks above or directly on the waveform scrubber.
                </p>
              ) : (
                <div className="space-y-2">
                  {(track.chapters ?? []).map((ch) => (
                    <div
                      key={ch.id}
                      className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (currentTrackId === track.id) seek(ch.timeSec);
                          else void playTrack(track, tracks).then(() => seek(ch.timeSec));
                        }}
                        className="px-2 py-0.5 rounded-md font-mono text-[11px] font-bold shrink-0 hover:brightness-125 transition"
                        style={{ background: 'color-mix(in srgb, #fde047 22%, transparent)', color: '#fef08a' }}
                      >
                        {formatDuration(ch.timeSec)}
                      </button>
                      <span className="text-xs font-medium text-white/90 flex-1 truncate">{ch.label}</span>
                      <button
                        type="button"
                        onClick={() => deleteChapter(track.id, ch.id)}
                        className="p-1 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/15"
                        title="Delete chapter"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right Clickable Metadata Column */}
        <div className="space-y-6">
          <section className="vault-glass rounded-2xl border p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)] whitespace-nowrap">
                Clickable Credits &amp; Dates
              </h3>
              <span className="text-[10px] text-[var(--text-muted)] whitespace-nowrap shrink-0">Opens Tracker →</span>
            </div>

            <div className="space-y-2.5 text-xs">
              {(trackType || roleLabel || versionLabel) && (
                <div className="flex items-start gap-2.5 px-2 py-1 -mx-2">
                  <Tag size={14} className="text-[var(--text-muted)] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[var(--text-muted)]">Category / Release Slot</div>
                    <div className="text-white font-medium break-words">
                      {[trackType, roleLabel && roleLabel.toLowerCase() !== (trackType ?? '').toLowerCase() ? roleLabel : null, versionLabel]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!recorded}
                onClick={() =>
                  recorded &&
                  openTrackerWithFilter({
                    kind: 'recordedDate',
                    label: `Recorded: ${recorded}`,
                    value: recordedIso || recorded,
                    dateText: recorded,
                    sortMode: 'oldest-recorded',
                  })
                }
                className="group w-full flex items-start gap-2.5 p-2 -mx-2 rounded-xl hover:bg-white/[0.06] text-left transition disabled:opacity-60 disabled:cursor-default cursor-pointer"
              >
                <Calendar size={14} className="text-[var(--text-muted)] mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-[var(--text-muted)]">Recorded</div>
                  <div className="text-white font-medium group-hover:text-[var(--accent)] transition">
                    {recorded || 'Unknown'}
                  </div>
                </div>
                {recorded && <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--accent)] mt-1" />}
              </button>

              {previewed && (
                <button
                  type="button"
                  onClick={() =>
                    openTrackerWithFilter({
                      kind: 'previewedDate',
                      label: `Previewed: ${previewed}`,
                      value: previewedIso || previewed,
                      dateText: previewed,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="group w-full flex items-start gap-2.5 p-2 -mx-2 rounded-xl hover:bg-white/[0.06] text-left transition cursor-pointer"
                >
                  <Clock size={14} className="text-sky-400 mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[var(--text-muted)]">Previewed</div>
                    <div className="text-white font-medium group-hover:text-[var(--accent)] transition">{previewed}</div>
                  </div>
                  <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--accent)] mt-1" />
                </button>
              )}

              <button
                type="button"
                disabled={!surfaced}
                onClick={() =>
                  surfaced &&
                  openTrackerWithFilter({
                    kind: 'releaseDate',
                    label: `Leaked: ${surfaced}`,
                    value: surfacedIso || surfaced,
                    dateText: surfaced,
                    sortMode: 'oldest-leaked',
                  })
                }
                className="group w-full flex items-start gap-2.5 p-2 -mx-2 rounded-xl hover:bg-white/[0.06] text-left transition disabled:opacity-60 disabled:cursor-default cursor-pointer"
              >
                <Clock size={14} className="text-[var(--text-muted)] mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-[var(--text-muted)]">Surfaced / Leaked</div>
                  <div className="text-white font-medium group-hover:text-[var(--accent)] transition">
                    {surfaced || 'Unknown'}
                  </div>
                </div>
                {surfaced && <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--accent)] mt-1" />}
              </button>

              {released && (
                <button
                  type="button"
                  onClick={() =>
                    openTrackerWithFilter({
                      kind: 'releaseDate',
                      label: `Released: ${released}`,
                      value: releasedIso || released,
                      dateText: released,
                      sortMode: 'oldest-released',
                    })
                  }
                  className="group w-full flex items-start gap-2.5 p-2 -mx-2 rounded-xl hover:bg-white/[0.06] text-left transition cursor-pointer"
                >
                  <Clock size={14} className="text-emerald-400 mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[var(--text-muted)]">Released</div>
                    <div className="text-white font-medium group-hover:text-[var(--accent)] transition">{released}</div>
                  </div>
                  <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--accent)] mt-1" />
                </button>
              )}

              {location && (
                <button
                  type="button"
                  onClick={() =>
                    openTrackerWithFilter({
                      kind: 'location',
                      label: `Location: ${location}`,
                      value: location,
                      sortMode: 'oldest-recorded',
                    })
                  }
                  className="group w-full flex items-start gap-2.5 p-2 -mx-2 rounded-xl hover:bg-white/[0.06] text-left transition cursor-pointer"
                >
                  <MapPin size={14} className="text-[var(--text-muted)] mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[var(--text-muted)]">Studio Location</div>
                    <div className="text-white font-medium group-hover:text-[var(--accent)] transition">{location}</div>
                  </div>
                  <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 text-[var(--accent)] mt-1" />
                </button>
              )}

              {(bpm || musicalKey) && (
                <div className="flex items-start gap-2.5 px-2 py-1 -mx-2">
                  <Music size={14} className="text-[var(--text-muted)] mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[var(--text-muted)]">Tempo &amp; Key</div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5 font-mono">
                      {bpm ? (
                        <button
                          type="button"
                          onClick={() =>
                            openTrackerWithFilter({
                              kind: 'bpm',
                              label: `Tempo: ${Math.round(bpm)} BPM`,
                              value: String(Math.round(bpm)),
                              sortMode: 'oldest-recorded',
                            })
                          }
                          className="text-white font-medium hover:text-[var(--accent)] transition cursor-pointer"
                        >
                          {Math.round(bpm)} BPM
                        </button>
                      ) : (
                        <span className="text-white/50">—</span>
                      )}
                      <span className="text-white/35">·</span>
                      {musicalKey ? (
                        <button
                          type="button"
                          onClick={() =>
                            openTrackerWithFilter({
                              kind: 'key',
                              label: `Musical Key: ${musicalKey}`,
                              value: musicalKey,
                              sortMode: 'oldest-recorded',
                            })
                          }
                          className="text-white font-medium hover:text-[var(--accent)] transition cursor-pointer"
                        >
                          {musicalKey}
                        </button>
                      ) : (
                        <span className="text-white/50">—</span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {sampleInfo && (
                <div className="flex items-start gap-2.5 px-2 py-1 -mx-2">
                  <Disc3 size={14} className="text-amber-300 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[var(--text-muted)]">Sample / Instrumental</div>
                    <div className="text-white/90 leading-relaxed">{sampleInfo}</div>
                  </div>
                </div>
              )}
            </div>

            {featuredArtists.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-subtle)]">
                <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)] mb-2 flex items-center gap-1.5">
                  <Users size={11} />
                  <span>Featured Artists</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {featuredArtists.map((artist) => (
                    <button
                      key={artist}
                      type="button"
                      onClick={() =>
                        openTrackerWithFilter({
                          kind: 'artist',
                          label: `Artist: ${artist}`,
                          value: artist,
                          sortMode: 'oldest-recorded',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-[var(--accent)] hover:text-black text-xs text-white font-medium transition cursor-pointer"
                    >
                      <span>{artist}</span>
                      <ArrowUpRight size={10} className="opacity-65" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {producers.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-subtle)]">
                <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)] mb-2">Producers</div>
                <div className="flex flex-wrap gap-1.5">
                  {producers.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() =>
                        openTrackerWithFilter({
                          kind: 'producer',
                          label: `Producer: ${p.name}`,
                          value: p.name,
                          slug: p.slug,
                          sortMode: 'oldest-recorded',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-[var(--accent)] hover:text-black text-xs text-white font-medium transition cursor-pointer"
                    >
                      <span>{p.name}</span>
                      <ArrowUpRight size={10} className="opacity-65" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {engineers.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-subtle)]">
                <div className="text-[10.5px] uppercase tracking-wider text-[var(--text-muted)] mb-2">Engineers</div>
                <div className="flex flex-wrap gap-1.5">
                  {engineers.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() =>
                        openTrackerWithFilter({
                          kind: 'engineer',
                          label: `Engineer: ${p.name}`,
                          value: p.name,
                          slug: p.slug,
                          sortMode: 'oldest-recorded',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-[var(--accent)] hover:text-black text-xs text-[var(--text-secondary)] font-medium transition cursor-pointer"
                    >
                      <span>{p.name}</span>
                      <ArrowUpRight size={10} className="opacity-65" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {track && (
            <section className="vault-glass rounded-2xl border p-5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] flex items-center gap-2">
                <FileAudio size={14} /> Local File Specs
              </h3>
              <dl className="grid grid-cols-2 gap-y-2.5 gap-x-3 text-xs">
                <dt className="text-[var(--text-muted)]">Codec</dt>
                <dd className="text-white font-mono text-right">{track.codec}</dd>
                <dt className="text-[var(--text-muted)]">Bitrate</dt>
                <dd className="text-white font-mono text-right">{track.bitrate ? `${track.bitrate} kbps` : '—'}</dd>
                <dt className="text-[var(--text-muted)]">Sample Rate</dt>
                <dd className="text-white font-mono text-right">{formatSampleRate(track.sampleRate)}</dd>
                <dt className="text-[var(--text-muted)]">Duration</dt>
                <dd className="text-white font-mono text-right">{formatDuration(track.duration)}</dd>
                <dt className="text-[var(--text-muted)]">File Size</dt>
                <dd className="text-white font-mono text-right">{formatBytes(track.fileSize)}</dd>
                <dt className="text-[var(--text-muted)]">Channels</dt>
                <dd className="text-white font-mono text-right">{track.channels ? `${track.channels}ch` : '—'}</dd>
              </dl>
              <div className="pt-2 border-t border-[var(--border-subtle)] text-[10.5px] font-mono text-[var(--text-muted)] break-all">
                {track.filePath}
              </div>
            </section>
          )}

          {links.length > 0 && (
            <section className="vault-glass rounded-2xl border p-5 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                External References
              </h3>
              {links.slice(0, 4).map((l, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => void vaultApi.shell.openExternal(l.url)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] text-left text-xs text-white transition"
                >
                  <span className="truncate">{l.title}</span>
                  <ExternalLink size={12} className="shrink-0 text-[var(--text-muted)]" />
                </button>
              ))}
            </section>
          )}
        </div>
      </div>

      {track && (
        <ManualMatchModal
          open={manualMatchOpen}
          track={track}
          onClose={() => setManualMatchOpen(false)}
          onLinked={(linkedDetail) => {
            setDetail(linkedDetail);
            void reload();
          }}
        />
      )}
    </div>
  );
};
