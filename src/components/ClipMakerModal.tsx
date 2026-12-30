import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Scissors,
  Play,
  Pause,
  Download,
  BookmarkPlus,
  Loader2,
  Sparkles,
  Film,
  Subtitles,
  Cpu,
  AlertTriangle,
  Square,
  Wand2,
} from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useStemsStore } from '../stores/useStemsStore';
import { useKaraokeStore } from '../stores/useKaraokeStore';
import { useLyricSyncStore } from '../stores/useLyricSyncStore';
import { useThemeStore } from '../stores/useThemeStore';
import { vaultApi } from '../utils/vaultBridge';
import { getEffectiveCoverUrl, makeId } from '../utils/format';
import { extractPaletteFromImage } from '../utils/colorExtractor';
import { parseLrc } from '../utils/lrcParser';
import { computeBaseLrcHash } from '../audio/lyricSyncTypes';
import { clampClipRange, formatPreciseTime, parsePreciseTime } from '../audio/mashupMath';
import {
  computeClipOutputDurationSec,
  extractWaveformPeaksFromBuffer,
  getEffectiveClipPlaybackRate,
  renderClipToWav,
} from '../audio/clipRenderer';
import { compileClipAssSubtitles } from '../audio/clipAssCompiler';
import {
  formatClipAnimationModeLabel,
  isDefaultFallbackAdaptivePalette,
  resolveKaraokeVideoStyle,
  VALID_CLIP_ANIMATION_MODES,
} from '../audio/resolveKaraokeVideoStyle';
import type {
  AdaptivePalette,
  AudioExportFormat,
  CachedStemsResult,
  ClipExportFormat,
  ClipVideoAnimationMode,
  ClipVideoAspect,
  ClipVideoCapabilities,
  ClipVideoFps,
  ClipVideoLineCount,
  ClipVideoStylePreset,
} from '../types';

async function loadCoverImageAsDataUrl(url: string | null): Promise<string | null> {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) return trimmed;

  // 1. Direct fetch -> Blob -> Data URL (works on vault-media://, blob:, and CORS-safe URLs without canvas taint)
  try {
    const res = await fetch(trimmed);
    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 0 && blob.size <= 20 * 1024 * 1024 && blob.type.startsWith('image/')) {
        const dataUrl = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
        if (dataUrl && dataUrl.startsWith('data:image/')) return dataUrl;
      }
    }
  } catch {
    // fall through to offscreen canvas draw fallback
  }

  // 2. Fallback: load <img> into an offscreen canvas (max 800x800 PNG)
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Cover image load failed'));
      img.src = trimmed;
    });
    const maxDim = 800;
    const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const out = canvas.toDataURL('image/png');
    canvas.width = 0;
    canvas.height = 0;
    return out.startsWith('data:image/') ? out : null;
  } catch {
    return null;
  }
}

function readLiveKaraokeAccentCss(): string | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  try {
    const raw = window.getComputedStyle(document.documentElement).getPropertyValue('--karaoke-accent').trim();
    return /^#[0-9a-f]{6}$/i.test(raw) || /^rgba?\(/i.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

type ClipSourceKind = 'full' | 'vocals' | 'instrumental';

interface ExportProgressState {
  busy: boolean;
  pct: number;
  stage: string;
  jobId: string | null;
  fps?: number | null;
  etaSec?: number | null;
  encoder?: 'h264_vaapi' | 'libx264';
}

export const ClipMakerModal: React.FC = () => {
  const clipMaker = useUIStore((s) => s.clipMakerModal);
  const closeClipMaker = useUIStore((s) => s.closeClipMaker);
  const pushToast = useUIStore((s) => s.pushToast);
  const setActiveView = useUIStore((s) => s.setActiveView);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === clipMaker.trackId) ?? null);
  const addCustomSnippet = useLibraryStore((s) => s.addCustomSnippet);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const loopA = usePlayerStore((s) => s.loopA);
  const loopB = usePlayerStore((s) => s.loopB);
  const mainPlaying = usePlayerStore((s) => s.isPlaying);
  const toggleMainPlay = usePlayerStore((s) => s.togglePlayPause);
  const slowedReverb = usePlayerStore((s) => s.slowedReverb);
  const vocalCleaner = useStemsStore((s) => s.vocalCleaner);
  const selectedModel = useStemsStore((s) => s.status?.selectedModel);
  const karaokeConfig = useKaraokeStore();
  const lyricSyncSettings = useLyricSyncStore((s) => s.settings);
  const lyricSyncEnv = useLyricSyncStore((s) => s.env);
  const aiCacheEntry = useLyricSyncStore((s) => (track ? s.cacheByTrack[track.id] : undefined));
  const aiAlignProgress = useLyricSyncStore((s) => (track ? s.alignProgressByTrack[track.id] : undefined));
  const retimeDeltas = useLyricSyncStore((s) => (track ? s.retimeDeltasByTrack[track.id] : undefined));
  const loadCachedWordSync = useLyricSyncStore((s) => s.loadCachedForTrack);
  const alignWordSyncTrack = useLyricSyncStore((s) => s.alignTrack);
  const liveThemeAdaptivePalette = useThemeStore((s) => s.adaptivePalette);
  const getEffectiveThemeTokens = useThemeStore((s) => s.getEffectiveTokens);

  const [sourceKind, setSourceKind] = useState<ClipSourceKind>('full');
  const [cachedStems, setCachedStems] = useState<CachedStemsResult | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [decoding, setDecoding] = useState(false);

  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(30);
  const [startInput, setStartInput] = useState('0:00.0');
  const [endInput, setEndInput] = useState('0:30.0');
  const [fadeInSec, setFadeInSec] = useState(0.2);
  const [fadeOutSec, setFadeOutSec] = useState(0.4);
  const [applyCleaner, setApplyCleaner] = useState(true);
  const [applySlowedReverb, setApplySlowedReverb] = useState(false);
  const [exportFormat, setExportFormat] = useState<ClipExportFormat>('flac');
  const [clipTitle, setClipTitle] = useState('');

  // Wave 3 / 3.1 / 3.2 / Wave 4 MP4 Karaoke Video Settings
  const [videoAspect, setVideoAspect] = useState<ClipVideoAspect>('9:16');
  const [videoFps, setVideoFps] = useState<ClipVideoFps>(30);
  const [videoLineCount, setVideoLineCount] = useState<ClipVideoLineCount>(3);
  const [videoAnimationMode, setVideoAnimationMode] = useState<ClipVideoAnimationMode | 'match'>('match');
  const [videoStylePreset, setVideoStylePreset] = useState<ClipVideoStylePreset>('active');
  const [includeLyrics, setIncludeLyrics] = useState(true);
  const [showHeader, setShowHeader] = useState(true);
  const [showWaveform, setShowWaveform] = useState(true);
  const [animatedBackdrop, setAnimatedBackdrop] = useState(true);
  const [useAiWordSync, setUseAiWordSync] = useState(true);
  const [rawLrc, setRawLrc] = useState<string | null>(null);
  const [videoCaps, setVideoCaps] = useState<ClipVideoCapabilities | null>(null);
  const [trackAdaptivePalette, setTrackAdaptivePalette] = useState<AdaptivePalette | null>(null);
  const [materializedCoverDataUrl, setMaterializedCoverDataUrl] = useState<string | null>(null);
  const [resolvedCoverPath, setResolvedCoverPath] = useState<string | null>(null);
  const [resolvedCoverLoaded, setResolvedCoverLoaded] = useState<boolean | null>(null);
  const [coverWarning, setCoverWarning] = useState<string | null>(null);

  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewPos, setPreviewPos] = useState(0);
  const [exportState, setExportState] = useState<ExportProgressState>({
    busy: false,
    pct: 0,
    stage: '',
    jobId: null,
  });

  const waveRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<'start' | 'end' | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeJobIdRef = useRef<string | null>(null);

  const totalDur = Math.max(1, track?.duration || 1);

  const collectTrackCoverUrls = (t: NonNullable<typeof track>): string[] => {
    const urls: string[] = [];
    const eff = getEffectiveCoverUrl(t);
    if (eff) urls.push(eff);
    if (Array.isArray(t.coverCandidates)) {
      for (const c of t.coverCandidates) {
        if (c.url) urls.push(c.url);
      }
    }
    return Array.from(new Set(urls));
  };

  // Initialize range, cached stems, lyrics, AI Word-Sync cache, and ffmpeg video capabilities on open
  useEffect(() => {
    if (!clipMaker.open || !track) return;
    setSourceKind('full');
    setClipTitle(`${track.title} (Clip)`);
    setApplySlowedReverb(Boolean(slowedReverb.enabled));
    setVideoLineCount(3);
    setUseAiWordSync(
      lyricSyncSettings.defaultSyncMode === 'ai' || Boolean(useLyricSyncStore.getState().cacheByTrack[track.id])
    );

    const initStart = clipMaker.initialStartSec ?? 0;
    const initEnd = clipMaker.initialEndSec ?? Math.min(totalDur, initStart + 30);
    const clamped = clampClipRange(initStart, initEnd, totalDur);
    setStartSec(clamped.startSec);
    setEndSec(clamped.endSec);
    setStartInput(formatPreciseTime(clamped.startSec));
    setEndInput(formatPreciseTime(clamped.endSec));
    setPreviewPos(clamped.startSec);

    void vaultApi.stems
      .checkCached(track.filePath, track.fileSize, track.mtimeMs, selectedModel)
      .then((res) => setCachedStems(res))
      .catch(() => setCachedStems(null));

    void vaultApi.lyrics
      .read(track.id, track.lrcPath)
      .then((res) => {
        const content = res?.content ?? null;
        setRawLrc(content);
        if (content) {
          const parsed = parseLrc(content, 'sidecar');
          const hash = parsed.lines.length > 0 ? computeBaseLrcHash(parsed.lines) : undefined;
          void loadCachedWordSync(track.id, hash).then((cached) => {
            if (cached) setUseAiWordSync(true);
          });
        }
      })
      .catch(() => setRawLrc(null));

    void vaultApi.clip
      .getVideoCapabilities()
      .then((caps) => setVideoCaps(caps))
      .catch(() => setVideoCaps(null));

    // Resolve cover art & extract palette in Electron main (immune to CORS/vault-media issues),
    // with renderer loadCoverImageAsDataUrl fallback for browser preview only.
    let paletteActive = true;
    const coverUrl = getEffectiveCoverUrl(track);
    const coverUrls = collectTrackCoverUrls(track);
    const artKey =
      track.customCoverKey ||
      track.embeddedCoverKey ||
      track.coverCandidates?.find((c) => Boolean(c.cacheKey))?.cacheKey ||
      null;

    setMaterializedCoverDataUrl(null);
    setResolvedCoverPath(null);
    setResolvedCoverLoaded(null);
    setCoverWarning(null);
    if (track.id === currentTrackId && !isDefaultFallbackAdaptivePalette(liveThemeAdaptivePalette)) {
      setTrackAdaptivePalette(liveThemeAdaptivePalette);
    } else {
      setTrackAdaptivePalette(null);
    }

    void (async () => {
      if (vaultApi.isElectron) {
        const resolved = await vaultApi.clip
          .resolveCover({
            artCacheKey: artKey,
            coverUrl,
            coverUrls,
            trackFilePath: track.filePath,
          })
          .catch(() => null);
        if (!paletteActive) return;
        if (resolved && resolved.loaded) {
          setResolvedCoverLoaded(true);
          setResolvedCoverPath(resolved.filePath ?? null);
          if (resolved.dataUrl) setMaterializedCoverDataUrl(resolved.dataUrl);
          if (resolved.palette && !isDefaultFallbackAdaptivePalette(resolved.palette)) {
            setTrackAdaptivePalette(resolved.palette);
          }
          setCoverWarning(null);
          return;
        }
        if (resolved) {
          setResolvedCoverLoaded(false);
          setCoverWarning(resolved.warning ?? 'Cover art could not be loaded — using animated fallback backdrop.');
        }
      }

      if (coverUrl) {
        const dataUrl = await loadCoverImageAsDataUrl(coverUrl);
        if (!paletteActive) return;
        if (dataUrl) {
          setMaterializedCoverDataUrl(dataUrl);
          setResolvedCoverLoaded(true);
          setCoverWarning(null);
        } else if (!vaultApi.isElectron) {
          setResolvedCoverLoaded(false);
        }
        const pal = await extractPaletteFromImage(dataUrl ?? coverUrl);
        if (!paletteActive) return;
        if (!isDefaultFallbackAdaptivePalette(pal)) {
          setTrackAdaptivePalette(pal);
        } else if (track.id === currentTrackId && !isDefaultFallbackAdaptivePalette(liveThemeAdaptivePalette)) {
          setTrackAdaptivePalette(liveThemeAdaptivePalette);
        }
      } else {
        setResolvedCoverLoaded(false);
        setCoverWarning('No cover artwork found — using animated fallback backdrop.');
      }
    })();

    return () => {
      paletteActive = false;
    };
  }, [
    clipMaker.open,
    clipMaker.trackId,
    clipMaker.initialStartSec,
    clipMaker.initialEndSec,
    track,
    currentTrackId,
    liveThemeAdaptivePalette,
    totalDur,
    selectedModel,
    slowedReverb.enabled,
    lyricSyncSettings.defaultSyncMode,
    loadCachedWordSync,
  ]);

  // Subscribe to live MP4 video export progress
  useEffect(() => {
    if (!clipMaker.open) return;
    const unsub = vaultApi.clip.onVideoProgress((prog) => {
      if (!activeJobIdRef.current || prog.jobId !== activeJobIdRef.current) return;
      // Map ffmpeg 0..100% into overall 25..100% (first 25% is WAV audio render)
      const combinedPct = Math.max(25, Math.min(100, 25 + Math.round(prog.pct * 0.75)));
      setExportState({
        busy: true,
        pct: combinedPct,
        stage: prog.stage,
        jobId: prog.jobId,
        fps: prog.fps ?? null,
        etaSec: prog.etaSec ?? null,
        encoder: prog.encoder,
      });
    });
    return () => unsub();
  }, [clipMaker.open]);

  const activeAudioUrl = useMemo(() => {
    if (!track) return '';
    if (sourceKind === 'vocals' && cachedStems?.cached) {
      const p = cachedStems.dryVocalsPath ?? cachedStems.vocalsPath;
      if (p) return vaultApi.toAudioUrl(p);
    }
    if (sourceKind === 'instrumental' && cachedStems?.cached && cachedStems.instrumentalPath) {
      return vaultApi.toAudioUrl(cachedStems.instrumentalPath);
    }
    return vaultApi.toAudioUrl(track.filePath);
  }, [track, sourceKind, cachedStems]);

  // Decode audio peaks for crisp zoomed waveform
  useEffect(() => {
    if (!clipMaker.open || !activeAudioUrl) return;
    let cancelled = false;
    setDecoding(true);
    void (async () => {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      try {
        const res = await fetch(activeAudioUrl);
        if (!res.ok || cancelled) return;
        const buf = await ctx.decodeAudioData((await res.arrayBuffer()).slice(0));
        if (!cancelled) {
          setPeaks(extractWaveformPeaksFromBuffer(buf, 128));
        }
      } catch {
        if (!cancelled) {
          setPeaks(Array.from({ length: 128 }, (_, i) => 0.25 + Math.abs(Math.sin(i * 0.27)) * 0.65));
        }
      } finally {
        await ctx.close().catch(() => {});
        if (!cancelled) setDecoding(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clipMaker.open, activeAudioUrl]);

  const stopPreview = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setPreviewPlaying(false);
  };

  useEffect(() => {
    if (!clipMaker.open) stopPreview();
    return () => stopPreview();
  }, [clipMaker.open, activeAudioUrl]);

  useEffect(() => {
    if (!previewPlaying) return;
    const id = window.setInterval(() => {
      const a = audioRef.current;
      if (!a) return;
      if (a.currentTime >= endSec || a.currentTime < startSec - 0.15) {
        a.currentTime = startSec;
      }
      setPreviewPos(a.currentTime);
    }, 50);
    return () => window.clearInterval(id);
  }, [previewPlaying, startSec, endSec]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current || !waveRef.current) return;
      const rect = waveRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const t = ratio * totalDur;
      if (dragRef.current === 'start') {
        const next = clampClipRange(t, endSec, totalDur);
        setStartSec(next.startSec);
        setStartInput(formatPreciseTime(next.startSec));
      } else {
        const next = clampClipRange(startSec, t, totalDur);
        setEndSec(next.endSec);
        setEndInput(formatPreciseTime(next.endSec));
      }
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [startSec, endSec, totalDur]);

  const effectiveSlowedReverb = useMemo(
    () => (applySlowedReverb && slowedReverb.enabled ? slowedReverb : null),
    [applySlowedReverb, slowedReverb]
  );

  const effectiveRate = getEffectiveClipPlaybackRate(effectiveSlowedReverb);
  const clipLength = Math.max(0.5, endSec - startSec);
  const outputLengthSec = computeClipOutputDurationSec(startSec, endSec, effectiveSlowedReverb);

  const effectiveAdaptivePalette =
    trackAdaptivePalette ??
    (track && track.id === currentTrackId && !isDefaultFallbackAdaptivePalette(liveThemeAdaptivePalette)
      ? liveThemeAdaptivePalette
      : null);

  const liveCssAccentHex = useMemo(
    () => (track && track.id === currentTrackId ? readLiveKaraokeAccentCss() : null),
    [track, currentTrackId, liveThemeAdaptivePalette, karaokeConfig.adaptiveColor]
  );

  const themeAccentHex = getEffectiveThemeTokens().accent;

  const resolvedVideoStyle = useMemo(
    () =>
      resolveKaraokeVideoStyle({
        preset: videoStylePreset,
        activeKaraoke: karaokeConfig,
        adaptivePalette: effectiveAdaptivePalette,
        liveCssAccentHex,
        themeAccentHex,
        installedFonts: videoCaps?.installedFonts,
        installedFontFiles: videoCaps?.installedFontFiles,
        lineCount: videoLineCount,
        animationModeOverride: videoAnimationMode,
      }),
    [
      videoStylePreset,
      karaokeConfig,
      effectiveAdaptivePalette,
      liveCssAccentHex,
      themeAccentHex,
      videoCaps?.installedFonts,
      videoCaps?.installedFontFiles,
      videoLineCount,
      videoAnimationMode,
    ]
  );

  const badgeText = useMemo(() => {
    const parts: string[] = [];
    if (sourceKind === 'vocals') parts.push(applyCleaner ? 'CLEAN VOCALS · STUDIO' : 'VOCALS');
    else if (sourceKind === 'instrumental') parts.push('INSTRUMENTAL');
    if (effectiveSlowedReverb) parts.push(`SLOWED ${effectiveRate.toFixed(2)}× + REVERB`);
    return parts.length > 0 ? parts.join('  •  ') : null;
  }, [sourceKind, applyCleaner, effectiveSlowedReverb, effectiveRate]);

  const effectiveCoverUrl = useMemo(() => (track ? getEffectiveCoverUrl(track) : null), [track]);

  const trackCoverKey = useMemo(() => {
    if (!track) return null;
    return (
      track.customCoverKey ||
      track.embeddedCoverKey ||
      track.coverCandidates?.find((c) => Boolean(c.cacheKey))?.cacheKey ||
      null
    );
  }, [track]);

  const hasAnyCoverSource = Boolean(trackCoverKey || effectiveCoverUrl || materializedCoverDataUrl);

  const clipTrackMetadata = useMemo(() => {
    if (!track) return null;
    return {
      statusLabel: track.statusLabel ?? track.status ?? null,
      album: track.projectName ?? track.album ?? null,
      eraCode: track.eraCode ?? null,
      eraName: track.eraName ?? null,
      recordedDate: track.recordedDate ?? null,
      producers: (track.producers ?? []).map((p) => p.name).filter(Boolean),
    };
  }, [track]);

  const effectiveTimingOffsetMs = (karaokeConfig.timingOffsetMs ?? 0) + (track?.syncOffsetMs ?? 0);

  const activeAiWordSync = useAiWordSync ? aiCacheEntry ?? null : null;

  // Live preview of .ass lyric cue count inside [startSec, endSec]
  const compiledAssPreview = useMemo(() => {
    if (!track || exportFormat !== 'mp4') return null;
    return compileClipAssSubtitles({
      rawLrc,
      startSec,
      endSec,
      playbackRate: effectiveRate,
      timingOffsetMs: effectiveTimingOffsetMs,
      wordLeadMs: lyricSyncSettings.wordLeadMs,
      retimeDeltasMs: retimeDeltas,
      aiWordSync: activeAiWordSync,
      aspect: videoAspect,
      lineCount: videoLineCount,
      animationMode: videoAnimationMode,
      stylePreset: videoStylePreset,
      activeKaraoke: karaokeConfig,
      adaptivePalette: effectiveAdaptivePalette,
      liveCssAccentHex,
      themeAccentHex,
      installedFonts: videoCaps?.installedFonts,
      installedFontFiles: videoCaps?.installedFontFiles,
      includeLyrics,
      showHeader,
      showSpectrum: showWaveform,
      hasCover: hasAnyCoverSource,
      trackTitle: track.title,
      trackArtist: track.artist || 'Juice WRLD',
      trackEra: track.eraName ?? track.eraCode ?? null,
      badgeText,
      metadata: clipTrackMetadata,
    });
  }, [
    track,
    hasAnyCoverSource,
    exportFormat,
    rawLrc,
    startSec,
    endSec,
    effectiveRate,
    effectiveTimingOffsetMs,
    lyricSyncSettings.wordLeadMs,
    retimeDeltas,
    activeAiWordSync,
    karaokeConfig,
    effectiveAdaptivePalette,
    liveCssAccentHex,
    themeAccentHex,
    videoAspect,
    videoLineCount,
    videoAnimationMode,
    videoStylePreset,
    videoCaps?.installedFonts,
    videoCaps?.installedFontFiles,
    includeLyrics,
    showHeader,
    showWaveform,
    badgeText,
    clipTrackMetadata,
  ]);

  if (!clipMaker.open || !track) return null;

  const startPct = (startSec / totalDur) * 100;
  const endPct = (endSec / totalDur) * 100;
  const previewPct = (previewPos / totalDur) * 100;
  const isMp4 = exportFormat === 'mp4';

  const applyPresetLength = (lenSec: number) => {
    const clamped = clampClipRange(startSec, Math.min(totalDur, startSec + lenSec), totalDur);
    setStartSec(clamped.startSec);
    setEndSec(clamped.endSec);
    setStartInput(formatPreciseTime(clamped.startSec));
    setEndInput(formatPreciseTime(clamped.endSec));
  };

  const togglePreview = async () => {
    if (previewPlaying) {
      stopPreview();
      return;
    }
    if (mainPlaying) {
      await toggleMainPlay();
    }
    const audio = new Audio(activeAudioUrl);
    audio.currentTime = startSec;
    audio.playbackRate = effectiveRate;
    audioRef.current = audio;
    try {
      await audio.play();
      setPreviewPlaying(true);
    } catch {
      pushToast('Preview failed', 'Unable to play a preview of the selected clip.', 'error');
    }
  };

  const handleCancelExport = async () => {
    const jobId = activeJobIdRef.current;
    if (!jobId) return;
    setExportState((prev) => ({ ...prev, stage: 'Cancelling export…' }));
    await vaultApi.clip.cancelVideo(jobId).catch(() => {});
  };

  const handleExport = async () => {
    stopPreview();
    const safeName =
      clipTitle.trim() || `${track.title} (${formatPreciseTime(startSec)}-${formatPreciseTime(endSec)})`;

    if (isMp4) {
      if (outputLengthSec > 180) {
        pushToast('Clip too long for MP4', 'Please keep MP4 karaoke clips under 3 minutes (180s).', 'warning');
        return;
      }
      const jobId = makeId('clipvid');
      activeJobIdRef.current = jobId;
      setExportState({ busy: true, pct: 4, stage: 'Rendering clip audio…', jobId });

      try {
        const wav = await renderClipToWav({
          audioUrl: activeAudioUrl,
          startSec,
          endSec,
          fadeInSec,
          fadeOutSec,
          vocalCleaner: sourceKind === 'vocals' && applyCleaner ? { ...vocalCleaner, enabled: true } : null,
          slowedReverb: effectiveSlowedReverb,
          onProgress: (pct, stage) =>
            setExportState({
              busy: true,
              pct: Math.max(4, Math.min(24, Math.round(pct * 0.24))),
              stage,
              jobId,
            }),
        });

        // Resolve cover art & palette cleanly via main process before compiling final ASS + FFmpeg payload
        let coverDataUrlForExport = materializedCoverDataUrl;
        let coverFilePathForExport = resolvedCoverPath;
        let finalAdaptivePalette = effectiveAdaptivePalette;

        if (vaultApi.isElectron && (!coverDataUrlForExport || !finalAdaptivePalette)) {
          const resolved = await vaultApi.clip
            .resolveCover({
              artCacheKey: trackCoverKey,
              coverUrl: effectiveCoverUrl,
              coverUrls: collectTrackCoverUrls(track),
              trackFilePath: track.filePath,
            })
            .catch(() => null);
          if (resolved?.loaded) {
            coverDataUrlForExport = coverDataUrlForExport ?? resolved.dataUrl ?? null;
            coverFilePathForExport = coverFilePathForExport ?? resolved.filePath ?? null;
            if (!finalAdaptivePalette && resolved.palette && !isDefaultFallbackAdaptivePalette(resolved.palette)) {
              finalAdaptivePalette = resolved.palette;
            }
            setResolvedCoverLoaded(true);
            setCoverWarning(null);
          } else if (resolved) {
            setResolvedCoverLoaded(false);
            setCoverWarning(resolved.warning ?? 'No cover artwork found — using animated fallback backdrop.');
          }
        }

        if (!coverDataUrlForExport && effectiveCoverUrl) {
          coverDataUrlForExport = await loadCoverImageAsDataUrl(effectiveCoverUrl);
        }

        if (!finalAdaptivePalette && coverDataUrlForExport) {
          const freshPal = await extractPaletteFromImage(coverDataUrlForExport);
          if (!isDefaultFallbackAdaptivePalette(freshPal)) {
            finalAdaptivePalette = freshPal;
          }
        }

        const compiled = compileClipAssSubtitles({
          rawLrc,
          startSec,
          endSec,
          playbackRate: effectiveRate,
          timingOffsetMs: effectiveTimingOffsetMs,
          wordLeadMs: lyricSyncSettings.wordLeadMs,
          retimeDeltasMs: retimeDeltas,
          aiWordSync: activeAiWordSync,
          aspect: videoAspect,
          lineCount: videoLineCount,
          animationMode: videoAnimationMode,
          stylePreset: videoStylePreset,
          activeKaraoke: karaokeConfig,
          adaptivePalette: finalAdaptivePalette,
          liveCssAccentHex,
          themeAccentHex,
          installedFonts: videoCaps?.installedFonts,
          installedFontFiles: videoCaps?.installedFontFiles,
          includeLyrics,
          showHeader,
          showSpectrum: showWaveform,
          hasCover: Boolean(hasAnyCoverSource || coverDataUrlForExport || coverFilePathForExport),
          trackTitle: track.title,
          trackArtist: track.artist || 'Juice WRLD',
          trackEra: track.eraName ?? track.eraCode ?? null,
          badgeText,
          metadata: clipTrackMetadata,
        });

        setExportState({
          busy: true,
          pct: 25,
          stage: 'Choose destination MP4…',
          jobId,
        });

        const res = await vaultApi.clip.exportVideo({
          jobId,
          defaultName: safeName,
          wavBytes: wav,
          durationSec: compiled.outputDurationSec,
          aspect: videoAspect,
          fps: videoFps,
          lineCount: videoLineCount,
          animationMode: compiled.animationMode,
          assContent: compiled.hasEvents ? compiled.assContent : null,
          artCacheKey: trackCoverKey,
          coverUrl: effectiveCoverUrl,
          coverFilePath: coverFilePathForExport,
          coverDataUrl: coverDataUrlForExport,
          trackFilePath: track.filePath,
          showHeader,
          showWaveform,
          hasLyrics: compiled.hasLyricsEvents,
          hasMetadata: compiled.hasMetadataBlock,
          layoutHasCover: compiled.layout.coverBox !== null,
          animatedBackdrop,
          waveformAccentHex: compiled.style.accentHex,
          fontFilePath: compiled.style.resolvedVideoStyle.fontFilePath,
          preferVaapi: true,
        });

        if (res.cancelled) {
          pushToast('MP4 export cancelled', 'Temporary files cleaned up cleanly.', 'info');
        } else if (!res.ok) {
          pushToast('MP4 export failed', res.error || 'Video render failed.', 'error');
        } else if (res.filePath) {
          const encLabel = res.encoderUsed === 'h264_vaapi' ? 'VAAPI GPU' : 'libx264';
          const coverNotice =
            showHeader && res.coverLoaded === false ? ' · gradient backdrop (no cover found)' : '';
          pushToast(
            'Karaoke MP4 exported',
            `${res.filePath} (${videoAspect} · ${videoFps}fps · ${compiled.style.resolvedVideoStyle.animationModeLabel} · ${encLabel}${coverNotice})`,
            'success'
          );
        }
      } catch (err) {
        pushToast('MP4 export failed', err instanceof Error ? err.message : String(err), 'error');
      } finally {
        activeJobIdRef.current = null;
        setExportState({ busy: false, pct: 0, stage: '', jobId: null });
      }
      return;
    }

    // Standard Audio Export (FLAC / MP3 / WAV)
    setExportState({ busy: true, pct: 5, stage: 'Starting...', jobId: null });
    try {
      const wav = await renderClipToWav({
        audioUrl: activeAudioUrl,
        startSec,
        endSec,
        fadeInSec,
        fadeOutSec,
        vocalCleaner: sourceKind === 'vocals' && applyCleaner ? { ...vocalCleaner, enabled: true } : null,
        slowedReverb: effectiveSlowedReverb,
        onProgress: (pct, stage) => setExportState({ busy: true, pct, stage, jobId: null }),
      });
      const saved = await vaultApi.dialogs.saveAudioFile(safeName, wav, exportFormat as AudioExportFormat);
      if (saved) {
        pushToast('Audio clip exported', saved, 'success');
      }
    } catch (err) {
      pushToast('Clip export failed', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setExportState({ busy: false, pct: 0, stage: '', jobId: null });
    }
  };

  const handleSaveAsSnippet = async () => {
    stopPreview();
    setExportState({ busy: true, pct: 5, stage: 'Rendering snippet...', jobId: null });
    try {
      const wav = await renderClipToWav({
        audioUrl: activeAudioUrl,
        startSec,
        endSec,
        fadeInSec,
        fadeOutSec,
        vocalCleaner: sourceKind === 'vocals' && applyCleaner ? { ...vocalCleaner, enabled: true } : null,
        slowedReverb: effectiveSlowedReverb,
        onProgress: (pct, stage) => setExportState({ busy: true, pct, stage, jobId: null }),
      });
      const safeName = clipTitle.trim() || `${track.title} Snippet`;
      const savedPath = await vaultApi.dialogs.saveAudioFile(safeName, wav, 'flac');
      if (savedPath) {
        const mediaUrl = vaultApi.isElectron ? await vaultApi.library.allowExtraAudio(savedPath) : savedPath;
        addCustomSnippet(track.id, {
          id: makeId('snip'),
          title: safeName,
          url: mediaUrl,
          localPath: savedPath,
          tags: ['clip', 'snippet'],
          tagLabels: ['Clip Maker'],
          category: 'Local Clip',
          kind: 'audio',
          uploaded: true,
          dateText: new Date().toISOString().slice(0, 10),
        });
        pushToast('Saved as Snippet', `${safeName} added to Snippets Vault`, 'success');
      }
    } catch (err) {
      pushToast('Failed to save snippet', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setExportState({ busy: false, pct: 0, stage: '', jobId: null });
    }
  };

  const hasVocalStem = Boolean(cachedStems?.cached && (cachedStems.dryVocalsPath || cachedStems.vocalsPath));
  const hasInstStem = Boolean(cachedStems?.cached && cachedStems.instrumentalPath);
  const ffmpegMissing = Boolean(isMp4 && vaultApi.isElectron && videoCaps && !videoCaps.ffmpegAvailable);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/72 backdrop-blur-md p-4"
      onClick={() => {
        if (!exportState.busy) closeClipMaker();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto vault-modal p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-[var(--accent)] shrink-0">
              {isMp4 ? <Film size={18} /> : <Scissors size={18} />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">
                {isMp4 ? 'Clip Maker · MP4 Karaoke Video' : 'Clip Maker · Cut Audio Clip'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {track.title} · {track.artist} · {formatPreciseTime(totalDur)}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={exportState.busy}
            onClick={() => closeClipMaker()}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08] transition disabled:opacity-35"
            aria-label="Close Clip Maker"
          >
            <X size={18} />
          </button>
        </div>

        {/* Source selector + Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setSourceKind('full')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                sourceKind === 'full' ? 'bg-white text-black' : 'text-white/65 hover:text-white'
              }`}
            >
              Full Mix
            </button>
            <button
              type="button"
              disabled={!hasVocalStem}
              onClick={() => setSourceKind('vocals')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition disabled:opacity-35 ${
                sourceKind === 'vocals' ? 'bg-fuchsia-400 text-black' : 'text-white/65 hover:text-white'
              }`}
              title={hasVocalStem ? 'Use cached AI vocal stem' : 'Isolate vocals in AI Stems first'}
            >
              Clean Vocals
            </button>
            <button
              type="button"
              disabled={!hasInstStem}
              onClick={() => setSourceKind('instrumental')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition disabled:opacity-35 ${
                sourceKind === 'instrumental' ? 'bg-sky-400 text-black' : 'text-white/65 hover:text-white'
              }`}
              title={hasInstStem ? 'Use cached AI instrumental stem' : 'Isolate instrumental in AI Stems first'}
            >
              Instrumental
            </button>
          </div>

          <div className="flex items-center gap-1">
            {[15, 30, 60].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => applyPresetLength(sec)}
                className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-mono text-white/80 transition"
              >
                {sec}s
              </button>
            ))}
            {loopA !== null && loopB !== null && (
              <button
                type="button"
                onClick={() => {
                  const clamped = clampClipRange(loopA, loopB, totalDur);
                  setStartSec(clamped.startSec);
                  setEndSec(clamped.endSec);
                  setStartInput(formatPreciseTime(clamped.startSec));
                  setEndInput(formatPreciseTime(clamped.endSec));
                }}
                className="px-2.5 py-1 rounded-lg bg-[var(--accent)]/20 border border-[var(--accent)]/45 text-xs font-semibold text-[var(--accent)] transition"
              >
                From A–B Loop
              </button>
            )}
          </div>
        </div>

        {/* Interactive Waveform with Draggable Start & End Handles */}
        <div className="space-y-2">
          <div
            ref={waveRef}
            className="relative h-24 w-full rounded-xl border border-white/[0.09] bg-black/45 overflow-hidden select-none px-1 flex items-center gap-[2px]"
          >
            {decoding ? (
              <div className="w-full flex items-center justify-center gap-2 text-xs text-white/60">
                <Loader2 size={15} className="animate-spin" /> Analyzing waveform...
              </div>
            ) : (
              peaks.map((p, idx) => {
                const ratio = (idx / Math.max(1, peaks.length - 1)) * 100;
                const inside = ratio >= startPct && ratio <= endPct;
                return (
                  <span
                    key={idx}
                    className="flex-1 rounded-full transition-colors"
                    style={{
                      height: `${Math.max(14, Math.round(p * 88))}%`,
                      backgroundColor: inside ? 'var(--accent)' : 'rgba(255,255,255,0.16)',
                    }}
                  />
                );
              })
            )}

            <div
              className="pointer-events-none absolute inset-y-0 border-x-2 border-[var(--accent)]"
              style={{
                left: `${startPct}%`,
                width: `${Math.max(0.5, endPct - startPct)}%`,
                background: 'color-mix(in srgb, var(--accent) 16%, transparent)',
              }}
            />

            {previewPlaying && (
              <div
                className="pointer-events-none absolute inset-y-0 w-[2px] bg-white shadow-[0_0_8px_#fff] z-20"
                style={{ left: `${previewPct}%` }}
              />
            )}

            <div
              onPointerDown={() => {
                dragRef.current = 'start';
              }}
              className="absolute inset-y-0 w-4 -translate-x-1/2 z-30 cursor-ew-resize flex items-start justify-center"
              style={{ left: `${startPct}%` }}
            >
              <span className="mt-1 px-1.5 py-0.5 rounded bg-[var(--accent)] text-black font-mono text-[9px] font-bold shadow">
                START
              </span>
            </div>

            <div
              onPointerDown={() => {
                dragRef.current = 'end';
              }}
              className="absolute inset-y-0 w-4 -translate-x-1/2 z-30 cursor-ew-resize flex items-end justify-center"
              style={{ left: `${endPct}%` }}
            >
              <span className="mb-1 px-1.5 py-0.5 rounded bg-[var(--accent)] text-black font-mono text-[9px] font-bold shadow">
                END
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 items-center">
            <div>
              <label className="block text-[10.5px] uppercase tracking-wider text-white/50 mb-1">Start</label>
              <input
                type="text"
                value={startInput}
                onChange={(e) => setStartInput(e.target.value)}
                onBlur={() => {
                  const parsed = parsePreciseTime(startInput);
                  const next = clampClipRange(parsed ?? startSec, endSec, totalDur);
                  setStartSec(next.startSec);
                  setStartInput(formatPreciseTime(next.startSec));
                }}
                className="w-full px-3 py-1.5 vault-input font-mono text-xs tabular-nums"
              />
            </div>

            <div className="text-center">
              <div className="text-[10.5px] uppercase tracking-wider text-white/50 mb-1">
                {effectiveSlowedReverb ? 'Output Length (S+R)' : 'Clip Length'}
              </div>
              <div className="text-sm font-mono font-bold text-white tabular-nums">
                {effectiveSlowedReverb
                  ? `${formatPreciseTime(clipLength)} → ${formatPreciseTime(outputLengthSec)}`
                  : formatPreciseTime(clipLength)}
              </div>
            </div>

            <div>
              <label className="block text-[10.5px] uppercase tracking-wider text-white/50 mb-1">End</label>
              <input
                type="text"
                value={endInput}
                onChange={(e) => setEndInput(e.target.value)}
                onBlur={() => {
                  const parsed = parsePreciseTime(endInput);
                  const next = clampClipRange(startSec, parsed ?? endSec, totalDur);
                  setEndSec(next.endSec);
                  setEndInput(formatPreciseTime(next.endSec));
                }}
                className="w-full px-3 py-1.5 vault-input font-mono text-xs tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Fade-In / Fade-Out */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.08]">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Fade-In (smooth entry)</span>
              <span className="font-mono tabular-nums text-white">{fadeInSec.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={3}
              step={0.1}
              value={fadeInSec}
              onChange={(e) => setFadeInSec(parseFloat(e.target.value))}
              className="vault-slider w-full"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Fade-Out (smooth exit)</span>
              <span className="font-mono tabular-nums text-white">{fadeOutSec.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={3}
              step={0.1}
              value={fadeOutSec}
              onChange={(e) => setFadeOutSec(parseFloat(e.target.value))}
              className="vault-slider w-full"
            />
          </div>
        </div>

        {/* Optional DSP Toggles */}
        {(sourceKind === 'vocals' || slowedReverb.enabled) && (
          <div className="flex flex-wrap items-center gap-4">
            {sourceKind === 'vocals' && (
              <label className="flex items-center gap-2 text-xs text-fuchsia-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyCleaner}
                  onChange={(e) => setApplyCleaner(e.target.checked)}
                  className="accent-fuchsia-400"
                />
                <Sparkles size={13} />
                Apply Vocal Cleaner DSP (Studio Wave 2)
              </label>
            )}
            {slowedReverb.enabled && (
              <label className="flex items-center gap-2 text-xs text-violet-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applySlowedReverb}
                  onChange={(e) => setApplySlowedReverb(e.target.checked)}
                  className="accent-violet-400"
                />
                <span>
                  Bake Slowed + Reverb ({slowedReverb.speed.toFixed(2)}× · {Math.round(slowedReverb.wetMix * 100)}% wet)
                </span>
              </label>
            )}
          </div>
        )}

        {/* Filename + Format Selector */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/[0.08]">
          <input
            type="text"
            value={clipTitle}
            onChange={(e) => setClipTitle(e.target.value)}
            placeholder="Output filename..."
            className="flex-1 min-w-[180px] px-3 py-2 vault-input text-xs"
          />

          <select
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value as ClipExportFormat)}
            className="px-3 py-2 vault-input text-xs font-semibold"
          >
            <option value="mp4">MP4 Karaoke (1080p)</option>
            <option value="flac">FLAC (Lossless)</option>
            <option value="mp3">MP3 (320 kbps)</option>
            <option value="wav">WAV (16-bit)</option>
          </select>
        </div>

        {/* Wave 3 Compact MP4 Video Settings Panel */}
        {isMp4 && (
          <div className="rounded-xl border border-white/[0.1] bg-white/[0.03] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Film size={14} className="text-[var(--accent)]" />
                Karaoke Video Settings
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {compiledAssPreview && compiledAssPreview.cueCount > 0 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-[10.5px] font-semibold text-emerald-300">
                    <Subtitles size={11} />
                    LRC Ready · {compiledAssPreview.cueCount} cue{compiledAssPreview.cueCount === 1 ? '' : 's'}
                    {compiledAssPreview.wordSynced ? ' · Word-sync' : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/12 border border-amber-400/25 text-[10.5px] font-medium text-amber-200/90">
                    <Subtitles size={11} />
                    {rawLrc ? '0 cues in range — cover video' : 'No lyrics — cover video only'}
                  </span>
                )}

                {videoCaps && videoCaps.ffmpegAvailable && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.1] text-[10.5px] font-mono text-white/75">
                    <Cpu size={11} />
                    {videoCaps.vaapiAvailable ? 'VAAPI GPU' : 'libx264 CPU'}
                  </span>
                )}
              </div>
            </div>

            {ffmpegMissing && (
              <div className="flex items-center gap-2 rounded-lg bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-xs text-rose-200">
                <AlertTriangle size={14} className="shrink-0" />
                <span>ffmpeg was not detected in PATH. Install ffmpeg on your system to export MP4 karaoke videos.</span>
              </div>
            )}

            {showHeader && (resolvedCoverLoaded === false || isDefaultFallbackAdaptivePalette(effectiveAdaptivePalette)) && (
              <div className="flex items-center gap-2 rounded-lg bg-amber-500/12 border border-amber-400/30 px-3 py-2 text-[11px] text-amber-200">
                <AlertTriangle size={13} className="shrink-0 text-amber-300" />
                <span>
                  {coverWarning ||
                    (resolvedCoverLoaded === false
                      ? 'Cover art not found — rendering animated fallback backdrop.'
                      : 'Using fallback accent palette — attach or pick a track cover for adaptive colors.')}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Aspect Ratio */}
              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/50 mb-1">Aspect Ratio</div>
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-black/35 border border-white/[0.08]">
                  {(['9:16', '1:1', '16:9'] as ClipVideoAspect[]).map((asp) => (
                    <button
                      key={asp}
                      type="button"
                      onClick={() => setVideoAspect(asp)}
                      className={`py-1 rounded-md text-[11px] font-mono font-semibold transition ${
                        videoAspect === asp ? 'bg-white text-black' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {asp}
                    </button>
                  ))}
                </div>
              </div>

              {/* FPS */}
              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/50 mb-1">Frame Rate</div>
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-black/35 border border-white/[0.08]">
                  {([30, 60] as ClipVideoFps[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setVideoFps(f)}
                      className={`py-1 rounded-md text-[11px] font-mono font-semibold transition ${
                        videoFps === f ? 'bg-white text-black' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {f} fps
                    </button>
                  ))}
                </div>
              </div>

              {/* Lyric Lines (3 | 5) */}
              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/50 mb-1">Visible Lines</div>
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-black/35 border border-white/[0.08]">
                  {([3, 5] as ClipVideoLineCount[]).map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setVideoLineCount(count)}
                      className={`py-1 rounded-md text-[11px] font-mono font-semibold transition ${
                        videoLineCount === count ? 'bg-white text-black' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {count} Lines
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Karaoke Style + Transition / Mode + Live Style Preview Swatch */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/50 mb-1">Karaoke Style</div>
                <select
                  value={videoStylePreset}
                  onChange={(e) => setVideoStylePreset(e.target.value as ClipVideoStylePreset)}
                  className="w-full px-2.5 py-1.5 vault-input text-[11px] font-semibold"
                >
                  <option value="active">Active Fullscreen Style</option>
                  <option value="clean-minimal">Clean Minimal</option>
                  <option value="warm-ember">Warm Ember</option>
                  <option value="999-chrome">999 Chrome</option>
                </select>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/50 mb-1">Transition / Mode</div>
                <select
                  value={videoAnimationMode}
                  onChange={(e) =>
                    setVideoAnimationMode(e.target.value as ClipVideoAnimationMode | 'match')
                  }
                  className="w-full px-2.5 py-1.5 vault-input text-[11px] font-semibold"
                >
                  <option value="match">
                    Match Fullscreen ({formatClipAnimationModeLabel(karaokeConfig.visualMode ?? 'word')})
                  </option>
                  {VALID_CLIP_ANIMATION_MODES.map((m) => (
                    <option key={m} value={m}>
                      {formatClipAnimationModeLabel(m)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-black/35 border border-white/[0.08] text-[11px] text-white/80 truncate"
              title={`Resolved export style: ${resolvedVideoStyle.accentHex} · ${resolvedVideoStyle.fontFamily} · ${resolvedVideoStyle.animationModeLabel} · ${videoFps}fps${
                !resolvedVideoStyle.isExactFontMatch &&
                resolvedVideoStyle.requestedFontFamily !== resolvedVideoStyle.fontFamily
                  ? ` (fallback for ${resolvedVideoStyle.requestedFontFamily})`
                  : ''
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{
                  backgroundColor: resolvedVideoStyle.accentHex,
                  boxShadow: `0 0 8px ${resolvedVideoStyle.accentHex}`,
                }}
              />
              <span className="font-mono font-semibold text-white">{resolvedVideoStyle.accentHex}</span>
              <span className="text-white/30">·</span>
              <span className="truncate font-medium text-white/85">{resolvedVideoStyle.fontFamily}</span>
              <span className="text-white/30">·</span>
              <span className="font-semibold text-white/90">{resolvedVideoStyle.animationModeLabel}</span>
              <span className="text-white/30">·</span>
              <span className="font-mono text-white/75">{videoFps}fps</span>
              {resolvedVideoStyle.isAdaptive && (
                <>
                  <span className="text-white/30">·</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-300/90">
                    Adaptive
                  </span>
                </>
              )}
              {activeAiWordSync && (
                <>
                  <span className="text-white/30">·</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-violet-300">
                    AI Sync
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5 text-xs text-white/80">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeLyrics}
                  onChange={(e) => setIncludeLyrics(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Burn-in Karaoke Lyrics
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showHeader}
                  onChange={(e) => setShowHeader(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Track Header & Cover
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showWaveform}
                  onChange={(e) => setShowWaveform(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Spectrum Visualizer
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={animatedBackdrop}
                  onChange={(e) => setAnimatedBackdrop(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Animated Backdrop
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAiWordSync}
                  disabled={!rawLrc}
                  onChange={(e) => setUseAiWordSync(e.target.checked)}
                  className="accent-violet-400"
                />
                Use AI Word-Sync
              </label>
              {rawLrc && !aiCacheEntry && (
                <button
                  type="button"
                  disabled={aiAlignProgress?.status === 'aligning'}
                  onClick={() => {
                    if (!lyricSyncEnv?.ready) {
                      closeClipMaker();
                      setActiveView('settings');
                      setSettingsTab('ai-word-sync');
                      return;
                    }
                    setUseAiWordSync(true);
                    void alignWordSyncTrack(track.id, { priorityMs: Math.round(startSec * 1000) });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-[10.5px] font-semibold text-violet-200 transition disabled:opacity-45"
                >
                  <Wand2 size={11} />
                  {aiAlignProgress?.status === 'aligning'
                    ? `Syncing ${Math.round(aiAlignProgress.percent ?? 0)}%…`
                    : lyricSyncEnv?.ready
                      ? 'Sync Words Now'
                      : 'Install AI Word-Sync'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Inline Export Progress Bar + Cancel */}
        {exportState.busy && (
          <div className="rounded-xl border border-white/[0.1] bg-black/40 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-white/90 font-medium truncate">
                {exportState.stage || 'Exporting…'}
              </span>
              <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] text-white/70 tabular-nums">
                {typeof exportState.fps === 'number' && exportState.fps > 0 && (
                  <span>{Math.round(exportState.fps)} fps</span>
                )}
                {typeof exportState.etaSec === 'number' && exportState.etaSec > 0 && (
                  <span>ETA {exportState.etaSec}s</span>
                )}
                <span className="text-white font-bold">{exportState.pct}%</span>
              </div>
            </div>
            <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-150"
                style={{
                  width: `${Math.max(3, Math.min(100, exportState.pct))}%`,
                  background: 'var(--accent)',
                }}
              />
            </div>
          </div>
        )}

        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={exportState.busy}
            onClick={() => void togglePreview()}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white transition whitespace-nowrap disabled:opacity-45"
          >
            {previewPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
            {previewPlaying ? 'Stop Preview' : 'Loop Preview'}
          </button>

          <div className="flex items-center gap-2">
            {exportState.busy && exportState.jobId && (
              <button
                type="button"
                onClick={() => void handleCancelExport()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-rose-200 transition whitespace-nowrap"
              >
                <Square size={12} fill="currentColor" />
                Cancel
              </button>
            )}

            <button
              type="button"
              disabled={exportState.busy}
              onClick={() => void handleSaveAsSnippet()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] text-xs font-semibold text-white transition whitespace-nowrap disabled:opacity-45"
            >
              <BookmarkPlus size={14} />
              Save as Snippet
            </button>

            <button
              type="button"
              disabled={exportState.busy || ffmpegMissing}
              onClick={() => void handleExport()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap disabled:opacity-45"
              style={{ background: 'var(--accent)', color: '#0a0b0f' }}
            >
              {exportState.busy ? <Loader2 size={14} className="animate-spin" /> : isMp4 ? <Film size={14} /> : <Download size={14} />}
              {exportState.busy
                ? `${exportState.pct}%`
                : isMp4
                  ? 'Export MP4 Video'
                  : `Export ${exportFormat.toUpperCase()}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
