import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface VaultTooltipProps {
  label: string;
  shortcut?: string;
  placement?: 'top' | 'bottom' | 'left' | 'right';
  disabled?: boolean;
  delayMs?: number;
  className?: string;
  children: React.ReactElement;
}

/**
 * Portal-rendered instant tooltip clamped to viewport bounds so it never gets
 * clipped by overflow-hidden sidebars, docks, or fullscreen overlays.
 */
export const VaultTooltip: React.FC<VaultTooltipProps> = ({
  label,
  shortcut,
  placement = 'top',
  disabled = false,
  delayMs = 110,
  className,
  children,
}) => {
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ x: number; y: number; resolvedPlacement: 'top' | 'bottom' | 'left' | 'right' }>({
    x: 0,
    y: 0,
    resolvedPlacement: placement,
  });

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const computeCoords = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let resolved = placement;

    if (placement === 'top' && rect.top < 48) resolved = 'bottom';
    if (placement === 'bottom' && vh - rect.bottom < 48) resolved = 'top';
    if (placement === 'right' && vw - rect.right < 160) resolved = 'left';
    if (placement === 'left' && rect.left < 160) resolved = 'right';

    let x = rect.left + rect.width / 2;
    let y = rect.top - 8;

    if (resolved === 'bottom') {
      y = rect.bottom + 8;
    } else if (resolved === 'right') {
      x = rect.right + 10;
      y = rect.top + rect.height / 2;
    } else if (resolved === 'left') {
      x = rect.left - 10;
      y = rect.top + rect.height / 2;
    }

    if (resolved === 'top' || resolved === 'bottom') {
      x = Math.max(96, Math.min(vw - 96, x));
    } else {
      y = Math.max(24, Math.min(vh - 24, y));
    }

    setCoords({ x, y, resolvedPlacement: resolved });
  }, [placement]);

  const handleOpen = useCallback(() => {
    if (disabled || !label) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      computeCoords();
      setOpen(true);
    }, delayMs);
  }, [clearTimer, computeCoords, delayMs, disabled, label]);

  const handleClose = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => setOpen(false);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  const transformClass =
    coords.resolvedPlacement === 'top'
      ? '-translate-x-1/2 -translate-y-full'
      : coords.resolvedPlacement === 'bottom'
        ? '-translate-x-1/2'
        : coords.resolvedPlacement === 'right'
          ? '-translate-y-1/2'
          : '-translate-x-full -translate-y-1/2';

  return (
    <span
      ref={anchorRef}
      className={className ? `inline-flex ${className}` : 'inline-flex'}
      onMouseEnter={handleOpen}
      onMouseLeave={handleClose}
      onFocus={handleOpen}
      onBlur={handleClose}
      onMouseDown={handleClose}
    >
      {children}
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            className={`pointer-events-none fixed z-[220] flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium text-white shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-xl whitespace-nowrap transition-opacity duration-100 ${transformClass}`}
            style={{
              left: coords.x,
              top: coords.y,
              background: 'color-mix(in srgb, var(--bg-elevated) 94%, transparent)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <span>{label}</span>
            {shortcut && (
              <kbd className="rounded bg-white/[0.1] px-1.5 py-[1px] font-mono text-[9.5px] text-white/75">
                {shortcut}
              </kbd>
            )}
          </div>,
          document.body
        )}
    </span>
  );
};
