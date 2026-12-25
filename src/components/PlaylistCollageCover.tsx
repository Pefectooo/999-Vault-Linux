import React, { useMemo } from 'react';
import { ListMusic, Sparkles } from 'lucide-react';
import { getEffectiveCoverUrl } from '../utils/format';
import type { AudioTrack, Playlist } from '../types';

interface PlaylistCollageCoverProps {
  playlist: Playlist;
  tracks: AudioTrack[];
  iconSize?: number;
  className?: string;
}

export const PlaylistCollageCover: React.FC<PlaylistCollageCoverProps> = ({
  playlist,
  tracks,
  iconSize = 36,
  className = 'w-full h-full',
}) => {
  const uniqueCovers = useMemo(() => {
    if (playlist.coverUrl) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const track of tracks) {
      const url = getEffectiveCoverUrl(track);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push(url);
      if (out.length >= 4) break;
    }
    return out;
  }, [playlist.coverUrl, tracks]);

  if (playlist.coverUrl) {
    return (
      <img
        src={playlist.coverUrl}
        alt=""
        loading="lazy"
        decoding="async"
        className={`${className} object-cover`}
      />
    );
  }

  if (uniqueCovers.length === 1) {
    return (
      <img
        src={uniqueCovers[0]}
        alt=""
        loading="lazy"
        decoding="async"
        className={`${className} object-cover`}
      />
    );
  }

  if (uniqueCovers.length >= 2) {
    const tiles = [
      uniqueCovers[0]!,
      uniqueCovers[1]!,
      uniqueCovers[2] ?? uniqueCovers[1]!,
      uniqueCovers[3] ?? uniqueCovers[0]!,
    ];
    return (
      <div className={`${className} grid grid-cols-2 grid-rows-2 gap-[1px] bg-black/50 overflow-hidden`}>
        {tiles.map((url, idx) => (
          <img
            key={`${url}-${idx}`}
            src={url}
            alt=""
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        ))}
      </div>
    );
  }

  return (
    <div className={`${className} flex items-center justify-center bg-white/[0.04]`}>
      {playlist.isSmart ? (
        <Sparkles size={iconSize} style={{ color: 'var(--accent)' }} />
      ) : (
        <ListMusic size={iconSize} className="text-[var(--text-muted)]" />
      )}
    </div>
  );
};
