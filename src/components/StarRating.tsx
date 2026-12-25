import React, { useState } from 'react';
import { Star } from 'lucide-react';

interface StarRatingProps {
  value: number | null | undefined;
  onChange?: (next: number | null) => void;
  size?: number;
  readOnly?: boolean;
  showEmpty?: boolean;
  className?: string;
}

export const StarRating: React.FC<StarRatingProps> = ({
  value,
  onChange,
  size = 14,
  readOnly = false,
  showEmpty = true,
  className = '',
}) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const activeRating = Math.max(0, Math.min(5, Math.round(value ?? 0)));
  const displayRating = hovered ?? activeRating;

  if (readOnly && activeRating === 0 && !showEmpty) {
    return null;
  }

  return (
    <div
      className={`inline-flex items-center gap-0.5 ${className}`}
      onMouseLeave={() => setHovered(null)}
      role={readOnly ? 'img' : 'radiogroup'}
      aria-label={activeRating > 0 ? `Rated ${activeRating} out of 5 stars` : 'Unrated'}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= displayRating;
        if (readOnly) {
          return (
            <Star
              key={star}
              size={size}
              className={filled ? 'text-amber-400' : 'text-[var(--text-muted)]/30'}
              fill={filled ? 'currentColor' : 'none'}
            />
          );
        }
        return (
          <button
            key={star}
            type="button"
            onMouseEnter={() => setHovered(star)}
            onClick={(e) => {
              e.stopPropagation();
              onChange?.(activeRating === star ? null : star);
            }}
            className="p-0.5 rounded transition hover:scale-110 focus:outline-none"
            title={activeRating === star ? 'Clear rating' : `Rate ${star} star${star === 1 ? '' : 's'}`}
            aria-label={`Rate ${star} star${star === 1 ? '' : 's'}`}
          >
            <Star
              size={size}
              className={
                filled
                  ? 'text-amber-400 transition-colors'
                  : 'text-[var(--text-muted)]/45 hover:text-amber-300/80 transition-colors'
              }
              fill={filled ? 'currentColor' : 'none'}
            />
          </button>
        );
      })}
    </div>
  );
};
