import React, { useEffect, useState } from 'react';
import { Play, Pause, Heart, Info, Image, MoreHorizontal, Check, Star, Headphones } from 'lucide-react';
import { formatDuration } from '../utils/format';
import { getEraAccent } from '../constants/eras';
import { previewAudioController } from '../audio/PreviewAudioController';
import { TrackCover } from './TrackCover';
import { MiniRowWaveform } from './MiniRowWaveform';
import type { AudioTrack } from '../types';

export type TrackRowDensity = 'compact' | 'comfortable' | 'spacious';

interface TrackRowProps {
  track: AudioTrack;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: () => void;
  onSeekPlay?: (seconds: number) => void;
  onInfo: () => void;
  onCoverPicker: () => void;
  onToggleFavorite?: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  selected?: boolean;
  selectionMode?: boolean;
  onToggleSelect?: (e: React.MouseEvent) => void;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  compact?: boolean;
  density?: TrackRowDensity;
}

const HEIGHT_CLASS: Record<TrackRowDensity, string> = {
  compact: 'h-[50px]',
  comfortable: 'h-[60px]',
  spacious: 'h-[70px]',
};

export const TrackRow: React.FC<TrackRowProps> = React.memo(
  ({
    track,
    index,
    isCurrent,
    isPlaying,
    onPlay,
    onSeekPlay,
    onInfo,
    onCoverPicker,
    onToggleFavorite,
    onContextMenu,
    selected = false,
    selectionMode = false,
    onToggleSelect,
    draggable,
    onDragStart,
    onDragOver,
    onDrop,
    compact = false,
    density = 'comfortable',
  }) => {
    const eraAccent = getEraAccent(track.eraCode);
    const heightClass = compact ? 'h-[44px]' : HEIGHT_CLASS[density];
    const artSize = compact ? 'w-7 h-7' : density === 'compact' ? 'w-9 h-9' : density === 'spacious' ? 'w-12 h-12' : 'w-10 h-10';
    const showCheckbox = Boolean(onToggleSelect && (selectionMode || selected));
    const [isPreviewing, setIsPreviewing] = useState(false);

    useEffect(() => {
      if (!isPreviewing) return;
      return previewAudioController.subscribe((activeId) => {
        if (activeId !== track.id) setIsPreviewing(false);
      });
    }, [isPreviewing, track.id]);

    const handlePreviewStart = (e: React.PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      setIsPreviewing(true);
      previewAudioController.start(track);
    };

    const handlePreviewStop = (e: React.PointerEvent) => {
      e.stopPropagation();
      if (isPreviewing) {
        setIsPreviewing(false);
        previewAudioController.stop();
      }
    };

    return (
      <div
        role="row"
        tabIndex={0}
        draggable={draggable}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onClick={(e) => {
          if (onToggleSelect && (selectionMode || e.shiftKey || e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            onToggleSelect(e);
          }
        }}
        onDoubleClick={() => {
          if (!selectionMode) onPlay();
        }}
        onContextMenu={onContextMenu}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onPlay();
        }}
        className={`group grid items-center gap-3 px-4 rounded-xl cursor-pointer select-none transition-colors ${heightClass} ${
          compact
            ? 'grid-cols-[36px_minmax(0,1fr)_90px_84px_138px]'
            : 'grid-cols-[40px_minmax(180px,2.4fr)_minmax(110px,1.25fr)_90px_88px_142px]'
        } ${
          selected
            ? 'bg-[var(--accent)]/15 ring-1 ring-inset ring-[var(--accent)]/45 text-[var(--text-primary)]'
            : isCurrent
              ? 'bg-white/[0.09] text-[var(--text-primary)]'
              : 'hover:bg-white/[0.05] text-[var(--text-secondary)]'
        }`}
      >
        {/* Index / Play / Multi-Select Checkbox */}
        <div className="flex items-center justify-center w-8">
          {showCheckbox ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSelect?.(e);
              }}
              className={`w-5 h-5 rounded-md border flex items-center justify-center transition ${
                selected
                  ? 'border-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'border-white/30 bg-white/[0.04] hover:border-white/60'
              }`}
              style={selected ? { background: 'var(--accent)' } : undefined}
              aria-label={selected ? 'Deselect track' : 'Select track'}
            >
              {selected && <Check size={12} strokeWidth={3} />}
            </button>
          ) : (
            <>
              <span
                className={`text-xs font-mono group-hover:hidden ${
                  isCurrent ? 'font-bold' : 'text-[var(--text-muted)]'
                }`}
                style={isCurrent ? { color: 'var(--accent)' } : undefined}
              >
                {isCurrent && isPlaying ? '♪' : index + 1}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay();
                }}
                className="hidden group-hover:flex items-center justify-center w-7 h-7 rounded-full bg-white/[0.12] hover:bg-white/[0.2] text-white transition"
                aria-label={isCurrent && isPlaying ? 'Pause' : 'Play'}
              >
                {isCurrent && isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" className="ml-0.5" />}
              </button>
            </>
          )}
        </div>

        {/* Cover + Title */}
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`relative ${artSize} rounded-lg overflow-hidden shrink-0 bg-white/[0.06] flex items-center justify-center`}
            style={{ boxShadow: 'var(--artwork-shadow)' }}
          >
            <TrackCover track={track} iconSize={16} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`text-[13.5px] font-medium truncate ${
                  isCurrent ? '' : 'text-[var(--text-primary)]'
                }`}
                style={isCurrent ? { color: 'var(--accent)' } : undefined}
              >
                {track.title}
              </span>
              {typeof track.rating === 'number' && track.rating > 0 && (
                <span
                  className="inline-flex items-center gap-0.5 text-[10px] font-mono text-amber-400 shrink-0 tabular-nums"
                  title={`Rated ${track.rating}/5`}
                >
                  <Star size={10} fill="currentColor" />
                  {track.rating}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] truncate">
              <span className="truncate">{track.artist}</span>
              {track.hasSyncedLyrics && (
                <span className="px-1.5 py-[1px] rounded text-[9px] font-semibold uppercase tracking-wider bg-white/[0.07] text-[var(--text-secondary)] shrink-0">
                  LRC
                </span>
              )}
              {!compact &&
                track.userTags &&
                track.userTags.slice(0, 2).map((tag) => (
                  <span
                    key={tag}
                    className="hidden md:inline-flex px-1.5 py-[1px] rounded text-[9.5px] font-medium bg-[var(--accent)]/12 text-[var(--accent)] shrink-0"
                  >
                    #{tag}
                  </span>
                ))}
            </div>
          </div>
        </div>

        {/* Album / Project */}
        {!compact && (
          <div className="text-xs text-[var(--text-secondary)] truncate">
            {track.projectName || track.album || '—'}
          </div>
        )}

        {/* Era Badge */}
        <div>
          {track.eraCode ? (
            <span
              className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold tracking-wide"
              style={{
                background: `${eraAccent}22`,
                color: eraAccent,
                border: `1px solid ${eraAccent}44`,
              }}
            >
              {track.eraCode}
            </span>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">—</span>
          )}
        </div>

        {/* Duration / Hover Interactive Mini Waveform */}
        <div className="relative flex items-center justify-end h-7">
          <span
            className={`text-xs font-mono text-[var(--text-muted)] text-right tabular-nums transition-opacity ${
              onSeekPlay ? 'group-hover:opacity-0' : ''
            }`}
          >
            {formatDuration(track.duration)}
          </span>
          {onSeekPlay && (
            <div className="absolute inset-0 flex items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <MiniRowWaveform
                track={track}
                isCurrent={isCurrent}
                onSeekPlay={onSeekPlay}
              />
            </div>
          )}
        </div>

        {/* Inline hover actions + persistent favorite indicator */}
        <div className="flex items-center justify-end gap-1">
          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite();
              }}
              className={`p-1.5 rounded-lg hover:bg-white/[0.1] transition ${
                track.isFavorite
                  ? 'opacity-100 text-rose-400'
                  : 'opacity-0 group-hover:opacity-100 focus:opacity-100 text-[var(--text-secondary)] hover:text-rose-300'
              }`}
              title={track.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
            >
              <Heart size={14} fill={track.isFavorite ? 'currentColor' : 'none'} />
            </button>
          )}
          <div
            className={`flex items-center gap-0.5 transition-opacity ${
              isPreviewing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
            }`}
          >
            <button
              type="button"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={handlePreviewStart}
              onPointerUp={handlePreviewStop}
              onPointerLeave={handlePreviewStop}
              onPointerCancel={handlePreviewStop}
              className={`p-1.5 rounded-lg transition ${
                isPreviewing
                  ? 'bg-[var(--accent)]/25 text-[var(--accent)] ring-1 ring-[var(--accent)]/50'
                  : 'hover:bg-white/[0.1] text-[var(--text-secondary)] hover:text-white'
              }`}
              title="Hold to Preview Snippet (~30%)"
              aria-label="Hold to preview track"
            >
              <Headphones size={14} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInfo();
              }}
              className="p-1.5 rounded-lg hover:bg-white/[0.1] text-[var(--text-secondary)] hover:text-white transition"
              title="Song Info & Snippets"
            >
              <Info size={14} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCoverPicker();
              }}
              className="p-1.5 rounded-lg hover:bg-white/[0.1] text-[var(--text-secondary)] hover:text-white transition"
              title="Change Cover Art"
            >
              <Image size={14} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onContextMenu(e);
              }}
              className="p-1.5 rounded-lg hover:bg-white/[0.1] text-[var(--text-secondary)] hover:text-white transition"
              title="More options"
            >
              <MoreHorizontal size={14} />
            </button>
          </div>
        </div>
      </div>
    );
  }
);

TrackRow.displayName = 'TrackRow';
