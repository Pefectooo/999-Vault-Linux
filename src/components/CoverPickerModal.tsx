import React, { useEffect, useRef, useState } from 'react';
import { X, Upload, Check, RefreshCw, Image as ImageIcon } from 'lucide-react';
import { useUIStore } from '../stores/useUIStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import {
  fetchJuiceWrldCovers,
  fetchJuiceWrldEraCover,
  matchLocalTrackToJuiceWrld,
} from '../api/juicewrldApi';
import { vaultApi } from '../utils/vaultBridge';
import { buildArtUrl, getEffectiveCoverUrl } from '../utils/format';
import { CoverDropZone } from './CoverDropZone';
import type { AlternateCover } from '../types';

export const CoverPickerModal: React.FC = () => {
  const trackId = useUIStore((s) => s.coverPickerTrackId);
  const close = () => useUIStore.getState().openCoverPicker(null);
  const pushToast = useUIStore((s) => s.pushToast);

  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === trackId));
  const setTrackCover = useLibraryStore((s) => s.setTrackCover);
  const updateTrack = useLibraryStore((s) => s.updateTrack);

  const [embeddedCovers, setEmbeddedCovers] = useState<AlternateCover[]>([]);
  const [songCovers, setSongCovers] = useState<AlternateCover[]>([]);
  const [eraFallback, setEraFallback] = useState<AlternateCover | null>(null);
  const [matchedSongLabel, setMatchedSongLabel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});

  const requestIdRef = useRef(0);

  const loadStrictCovers = async () => {
    if (!track) return;
    const reqId = ++requestIdRef.current;

    // Immediately clear stale state so covers from previous track NEVER bleed across
    setSongCovers([]);
    setEraFallback(null);
    setMatchedSongLabel(null);
    setFailedIds({});
    setEmbeddedCovers(
      track.embeddedCoverKey
        ? [
            {
              id: `embedded-${track.embeddedCoverKey}`,
              url: buildArtUrl(track.embeddedCoverKey, track.filePath),
              cacheKey: track.embeddedCoverKey,
              credit: 'Embedded file art',
              official: true,
              source: 'embedded',
            },
          ]
        : []
    );

    setLoading(true);
    try {
      let songId = track.juicewrldId;
      let eraCode = track.eraCode;
      let mainCover: string | null = null;
      let songTitle = track.title;

      if (!songId) {
        const match = await matchLocalTrackToJuiceWrld(track);
        if (requestIdRef.current !== reqId) return;
        if (match) {
          songId = match.detail.id;
          eraCode = eraCode ?? match.detail.era;
          mainCover = match.detail.cover;
          songTitle = match.detail.title;
          updateTrack(track.id, { juicewrldId: songId, eraCode });
        }
      }

      if (songId) {
        setMatchedSongLabel(`${songTitle} (${songId})`);
      }

      const [remote, eraCover] = await Promise.all([
        songId ? fetchJuiceWrldCovers(songId) : Promise.resolve([]),
        eraCode ? fetchJuiceWrldEraCover(eraCode) : Promise.resolve(null),
      ]);
      if (requestIdRef.current !== reqId) return;

      const strictList: AlternateCover[] = [];
      const seen = new Set<string>();
      const push = (c: AlternateCover) => {
        if (!c.url || seen.has(c.url)) return;
        seen.add(c.url);
        strictList.push(c);
      };

      // Keep local uploads previously added to this specific track
      for (const local of track.coverCandidates.filter((c) => c.source === 'local')) {
        push(local);
      }

      if (mainCover && songId) {
        push({
          id: `jw-main-${songId}`,
          songId,
          url: mainCover,
          credit: 'Official / Primary Cover',
          official: true,
          source: 'juicewrld',
        });
      }

      // Strictly only covers returned for THIS exact songId
      for (const c of remote) {
        if (c.songId === songId) push(c);
      }

      setSongCovers(strictList);
      setEraFallback(eraCover);
      updateTrack(track.id, {
        coverCandidates: [
          ...(track.embeddedCoverKey
            ? [{ id: `embedded-${track.embeddedCoverKey}`, url: buildArtUrl(track.embeddedCoverKey, track.filePath), cacheKey: track.embeddedCoverKey, source: 'embedded' as const, official: true }]
            : []),
          ...strictList,
        ],
      });
    } catch {
      if (requestIdRef.current === reqId) {
        setSongCovers([]);
      }
    } finally {
      if (requestIdRef.current === reqId) setLoading(false);
    }
  };

  useEffect(() => {
    setEmbeddedCovers([]);
    setSongCovers([]);
    setEraFallback(null);
    setMatchedSongLabel(null);
    setFailedIds({});
    if (!trackId || !track) return;
    void loadStrictCovers();
    return () => {
      requestIdRef.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId]);

  if (!trackId || !track) return null;

  const activeUrl = getEffectiveCoverUrl(track);

  const handleSelect = async (cover: AlternateCover) => {
    setSavingId(cover.id);
    await setTrackCover(track.id, cover);
    setSavingId(null);
    pushToast('Cover art updated', 'Adaptive UI & Karaoke palette synced', 'success');
    close();
  };

  const handleUploadLocal = async () => {
    const res = await vaultApi.dialogs.pickImageFile();
    if (!res) return;
    await setTrackCover(track.id, {
      id: `local-${res.cacheKey}`,
      url: res.mediaUrl,
      cacheKey: res.cacheKey,
      credit: 'Custom local image',
      source: 'local',
    });
    pushToast('Custom cover saved', 'Adaptive UI & Karaoke palette synced', 'success');
    close();
  };

  const renderTile = (c: AlternateCover) => {
    const isSelected =
      (c.source === 'embedded' && !track.customCoverKey && !track.customCoverUrl) ||
      Boolean(c.cacheKey && track.customCoverKey === c.cacheKey) ||
      Boolean(c.url && track.customCoverUrl === c.url) ||
      Boolean(activeUrl && c.url && activeUrl.split('?')[0] === c.url.split('?')[0]);
    const isBroken = Boolean(failedIds[c.id]);
    return (
      <button
        key={c.id}
        type="button"
        disabled={savingId !== null}
        onClick={() => void handleSelect(c)}
        className={`group relative rounded-2xl overflow-hidden border text-left transition hover:-translate-y-0.5 ${
          isSelected ? 'ring-2 border-[var(--accent)]' : 'border-white/10 hover:border-white/30'
        }`}
      >
        <div className="aspect-square bg-black/40 relative flex items-center justify-center">
          {isBroken ? (
            <div className="flex flex-col items-center justify-center gap-1.5 text-[var(--text-muted)]">
              <ImageIcon size={24} className="opacity-50" />
              <span className="text-[10px]">Unavailable</span>
            </div>
          ) : (
            <img
              src={c.url}
              alt={c.credit ?? 'Cover'}
              loading="lazy"
              onError={() => setFailedIds((prev) => ({ ...prev, [c.id]: true }))}
              className="w-full h-full object-cover"
            />
          )}
          {isSelected && (
            <div
              className="absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center shadow-lg"
              style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Check size={13} strokeWidth={3} />
            </div>
          )}
          {savingId === c.id && (
            <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-xs text-white">
              Applying...
            </div>
          )}
        </div>
        <div className="p-2.5 bg-white/[0.03]">
          <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
            {c.source === 'embedded'
              ? 'Embedded Art'
              : c.source === 'local'
                ? 'Custom Upload'
                : c.source === 'era-fallback'
                  ? 'Era Cover Fallback'
                  : c.artist
                    ? `By ${c.artist}`
                    : 'Song Cover'}
          </div>
          <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
            {c.official ? 'Official' : c.tags?.[0] ?? (c.width ? `${c.width}×${c.height}` : c.credit ?? c.source)}
          </div>
        </div>
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={close}
    >
      <CoverDropZone
        track={track}
        onApplied={close}
        className="animate-pop-in w-full max-w-3xl max-h-[85vh] flex flex-col vault-modal shadow-2xl overflow-hidden"
      >
        <div
          className="flex flex-col flex-1 min-h-0"
          onClick={(e) => e.stopPropagation()}
        >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)] gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
              <ImageIcon size={18} style={{ color: 'var(--accent)' }} />
              <span>Choose Cover Art</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] truncate">
              {track.title}
              {matchedSongLabel ? ` — strictly matched to ${matchedSongLabel}` : ' — strict song-ID verification'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadStrictCovers()}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleUploadLocal()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              <Upload size={13} />
              <span>Upload Custom Local</span>
            </button>
            <button type="button" onClick={close} className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-muted)]">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-dashed border-[var(--border-subtle)] bg-white/[0.025] text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <Upload size={15} style={{ color: 'var(--accent)' }} className="shrink-0" />
              <span className="truncate">
                Drag and drop any <strong className="text-[var(--text-primary)]">PNG, JPG, WebP, or GIF</strong> anywhere onto this window to set custom cover art instantly.
              </span>
            </div>
          </div>

          {/* Embedded */}
          {embeddedCovers.length > 0 && (
            <section>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-2.5">
                Embedded Local File Artwork
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {embeddedCovers.map(renderTile)}
              </div>
            </section>
          )}

          {/* Strictly Matched Song Covers */}
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-2.5">
              Official &amp; Alternate Covers for This Exact Song
            </h3>
            {loading ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)] flex items-center justify-center gap-2">
                <RefreshCw size={16} className="animate-spin" style={{ color: 'var(--accent)' }} />
                <span>Verifying covers strictly for this song ID...</span>
              </div>
            ) : songCovers.length === 0 ? (
              <div className="p-5 rounded-xl bg-white/[0.03] border border-dashed border-white/10 text-xs text-[var(--text-muted)]">
                No song-specific covers returned from juicewrld.io for this exact entry.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {songCovers.map(renderTile)}
              </div>
            )}
          </section>

          {/* Clearly Labeled Era Cover Fallback */}
          {eraFallback && (
            <section>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] mb-2.5">
                Era Cover Fallback ({track.eraCode})
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {renderTile(eraFallback)}
              </div>
            </section>
          )}
        </div>
        </div>
      </CoverDropZone>
    </div>
  );
};
