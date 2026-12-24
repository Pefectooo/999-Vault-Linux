import React, { useMemo, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { getEraAccent } from '../constants/eras';
import { getTrackCoverCandidates, type CoverTrackLike } from '../utils/format';

interface TrackCoverProps {
  track?: (CoverTrackLike & { eraCode?: string | null; title?: string | null }) | null;
  src?: string | null;
  eraCode?: string | null;
  title?: string | null;
  alt?: string;
  className?: string;
  iconSize?: number;
  loading?: 'lazy' | 'eager';
}

export const TrackCover: React.FC<TrackCoverProps> = ({
  track,
  src,
  eraCode,
  title,
  alt = '',
  className = 'w-full h-full object-cover',
  iconSize = 20,
  loading = 'lazy',
}) => {
  const candidates = useMemo(() => {
    const list: string[] = [];
    if (track) {
      for (const u of getTrackCoverCandidates(track)) {
        if (!list.includes(u)) list.push(u);
      }
    }
    if (src && !list.includes(src)) list.push(src);
    return list;
  }, [src, track]);

  const candidatesKey = candidates.join('|');
  const [attemptState, setAttemptState] = useState<{ key: string; attempt: number }>({
    key: candidatesKey,
    attempt: 0,
  });

  const attemptIndex = attemptState.key === candidatesKey ? attemptState.attempt : 0;
  const activeUrl = candidates[attemptIndex] ?? null;

  if (activeUrl) {
    return (
      <img
        key={activeUrl}
        src={activeUrl}
        alt={alt}
        loading={loading}
        draggable={false}
        onError={() =>
          setAttemptState((prev) => ({
            key: candidatesKey,
            attempt: (prev.key === candidatesKey ? prev.attempt : 0) + 1,
          }))
        }
        className={className}
      />
    );
  }

  const accent = getEraAccent(eraCode ?? track?.eraCode);
  const label = (title ?? track?.title ?? '').trim();
  const mono = label ? label.slice(0, 2).toUpperCase() : '';

  return (
    <div
      className="w-full h-full flex flex-col items-center justify-center relative overflow-hidden select-none"
      style={{
        background: `radial-gradient(circle at 28% 22%, ${accent}42 0%, rgba(16,18,26,0.96) 62%, rgba(8,9,13,1) 100%)`,
      }}
    >
      <Disc3 size={iconSize} style={{ color: accent, opacity: 0.78 }} />
      {mono && iconSize >= 28 && (
        <span
          className="mt-1 text-[10px] font-mono font-bold tracking-[0.2em] uppercase"
          style={{ color: accent, opacity: 0.65 }}
        >
          {mono}
        </span>
      )}
    </div>
  );
};
