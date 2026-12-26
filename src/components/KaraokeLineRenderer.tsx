import React from 'react';
import type { KaraokeConfig, LyricWord } from '../types';
import type { KaraokeFrameEvaluation } from '../utils/karaokeTiming';

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return `rgba(255,255,255,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function stripAdlibs(text: string): string {
  return text.replace(/\s*\([^)]*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}

export function getActiveCardStyles(
  karaoke: KaraokeConfig,
  isActive: boolean,
  activeColor: string,
  pillFill: string
): React.CSSProperties {
  if (!isActive) {
    return {
      backgroundColor: 'transparent',
      border: '1px solid transparent',
      boxShadow: 'none',
    };
  }
  switch (karaoke.activeCardStyle) {
    case 'none':
      return { backgroundColor: 'transparent', border: '1px solid transparent' };
    case 'frosted-pill':
      return {
        backgroundColor: pillFill,
        border: '1px solid rgba(255,255,255,0.14)',
        backdropFilter: 'blur(18px)',
        boxShadow: '0 10px 30px -12px rgba(0,0,0,0.55)',
      };
    case 'left-accent-bar':
      return {
        backgroundColor: 'rgba(255,255,255,0.04)',
        border: '1px solid transparent',
        boxShadow: `inset 3px 0 0 0 ${activeColor}`,
      };
    case 'neon-outline':
      return {
        backgroundColor: hexToRgba(karaoke.pillBgColor, Math.min(0.18, karaoke.pillOpacity)),
        border: `1px solid ${karaoke.adaptiveColor ? 'var(--karaoke-accent)' : karaoke.wordHighlightColor}`,
        boxShadow: '0 0 22px -4px var(--karaoke-glow), inset 0 0 12px -6px var(--karaoke-glow)',
      };
    case 'hairline-frame':
      return {
        backgroundColor: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.22)',
        boxShadow: '0 6px 20px -12px rgba(0,0,0,0.6)',
      };
    case 'gradient-glass':
      return {
        backgroundImage: `linear-gradient(125deg, color-mix(in srgb, ${activeColor} 22%, rgba(255,255,255,0.05)) 0%, rgba(255,255,255,0.04) 100%)`,
        border: '1px solid rgba(255,255,255,0.12)',
        backdropFilter: 'blur(16px)',
        boxShadow: '0 10px 28px -12px rgba(0,0,0,0.58)',
      };
    case 'subtle-glass':
    default:
      return karaoke.pillOpacity > 0
        ? {
            backgroundColor: pillFill,
            border: '1px solid rgba(255,255,255,0.09)',
          }
        : { backgroundColor: 'transparent', border: '1px solid transparent' };
  }
}

interface KaraokeLineContentProps {
  rawText: string;
  lineIdx: number;
  words: LyricWord[];
  isActive: boolean;
  karaoke: KaraokeConfig;
  activeColor: string;
  wordColor: string;
  endStop: string;
  compact?: boolean;
}

/**
 * Zero-rerender GPU-composited Karaoke line renderer shared by Fullscreen Karaoke and
 * Right-Sidebar Lyrics panel. NEVER takes intra-line progress props: frame updates are
 * pushed directly onto DOM data attributes and CSS custom properties via
 * `applyKaraokeLineDomFrame(...)` inside the KaraokeClock RAF loop.
 */
export const KaraokeLineContent: React.FC<KaraokeLineContentProps> = React.memo(
  ({
    rawText,
    lineIdx,
    words,
    isActive,
    karaoke,
    activeColor,
    wordColor,
    endStop,
    compact = false,
  }) => {
    const display = karaoke.hideAdlibs ? stripAdlibs(rawText) || rawText : rawText;
    const wordAnim = karaoke.wordAnimationStyle ?? 'color-fill';
    const glowMin = compact ? 8 : 12;
    const glowPx = Math.max(glowMin, compact ? Math.round(karaoke.activeGlowPx * 0.72) : karaoke.activeGlowPx);
    const activeShadow =
      karaoke.activeGlowPx > 0 || wordAnim === 'glow-lift' || karaoke.highlightEffect === 'soft-halo'
        ? `0 0 ${glowPx}px var(--karaoke-glow)`
        : 'none';
    const isHalo =
      isActive &&
      (karaoke.highlightEffect === 'soft-halo' || karaoke.visualMode === 'spotlight');
    const isChromatic = isActive && karaoke.highlightEffect === 'chromatic-shine';
    const wordScale = compact
      ? Math.min(1.07, karaoke.activeWordScale ?? 1.09)
      : (karaoke.activeWordScale ?? 1.09);
    const align = karaoke.alignment ?? 'center';
    const textAlignClass = align === 'left' ? 'text-left' : align === 'right' ? 'text-right' : 'text-center';
    const flexJustify = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
    const gradAngle = karaoke.gradientAngleDeg ?? 90;

    // WORD, POP, SPOTLIGHT & BOUNCE Modes
    if (
      (karaoke.visualMode === 'word' ||
        karaoke.visualMode === 'pop' ||
        karaoke.visualMode === 'spotlight' ||
        karaoke.visualMode === 'bounce') &&
      words.length > 0
    ) {
      const isPopMode = karaoke.visualMode === 'pop' || wordAnim === 'scale-pop';
      const animAttr =
        karaoke.visualMode === 'bounce'
          ? 'bounce'
          : wordAnim === 'soft-float'
            ? 'soft-float'
            : wordAnim === 'bright-pulse'
              ? 'bright-pulse'
              : wordAnim === 'gradient-shift'
                ? 'gradient-shift'
                : isPopMode
                  ? 'pop'
                  : wordAnim === 'glow-lift'
                    ? 'glow-lift'
                    : 'default';
      const useGradientOverlay =
        wordAnim === 'color-fill' ||
        wordAnim === 'gradient-shift' ||
        karaoke.highlightEffect === 'gradient-wipe' ||
        isChromatic;
      const showUnderline =
        wordAnim === 'underline-sweep' || karaoke.highlightEffect === 'underline-sweep';

      return (
        <span
          className={`inline-flex flex-wrap gap-x-[0.26em] gap-y-[0.04em] ${textAlignClass} lyric-balance ${
            isHalo ? 'karaoke-halo-pulse' : ''
          }`}
          style={
            {
              justifyContent: flexJustify,
              textAlign: align,
              '--kw-pending': isActive ? hexToRgba('#ffffff', 0.58) : karaoke.inactiveTextColor,
              '--kw-active': activeColor,
              '--kw-word': wordColor,
              '--kw-shadow': activeShadow,
              '--kw-scale': wordScale.toFixed(2),
              '--kw-lift': compact ? '-1.5px' : '-2.5px',
            } as React.CSSProperties
          }
        >
          {words.map((w, wi) => (
            <span
              key={`${lineIdx}-${wi}`}
              data-word-idx={wi}
              data-w-state="pending"
              data-w-anim={animAttr}
              data-w-wipe={useGradientOverlay ? '1' : '0'}
              className="karaoke-word relative inline-block"
            >
              <span className="relative inline-block">
                <span>{w.text}</span>
                {useGradientOverlay && (
                  <span
                    aria-hidden="true"
                    className="karaoke-word-wipe"
                    style={{
                      backgroundImage:
                        wordAnim === 'gradient-shift' || isChromatic
                          ? `linear-gradient(${gradAngle}deg, ${wordColor} 0%, ${endStop} 55%, ${activeColor} 100%)`
                          : wordColor === activeColor
                            ? `linear-gradient(${gradAngle}deg, ${wordColor} 0%, color-mix(in srgb, ${activeColor} 78%, #ffffff) 100%)`
                            : `linear-gradient(${gradAngle}deg, ${wordColor} 0%, ${activeColor} 100%)`,
                    }}
                  >
                    {w.text}
                  </span>
                )}
                {showUnderline && (
                  <span
                    aria-hidden="true"
                    className="karaoke-word-underline"
                    style={{
                      background: wordColor,
                      boxShadow: '0 0 10px var(--karaoke-glow)',
                    }}
                  />
                )}
              </span>
            </span>
          ))}
        </span>
      );
    }

    // LETTER Mode — smooth character-by-character progressive sweep
    if (karaoke.visualMode === 'letter') {
      const chars = Array.from(display || '♪');
      return (
        <span
          className={`inline ${textAlignClass} lyric-balance ${isHalo ? 'karaoke-halo-pulse' : ''}`}
          style={
            {
              textAlign: align,
              '--kc-pending': isActive ? hexToRgba('#ffffff', 0.54) : karaoke.inactiveTextColor,
              '--kc-active': activeColor,
              '--kc-lead-shadow': karaoke.activeGlowPx > 0 ? `0 0 ${glowPx}px var(--karaoke-glow)` : 'none',
            } as React.CSSProperties
          }
        >
          {chars.map((ch, ci) => (
            <span
              key={ci}
              data-char-idx={ci}
              data-c-state="pending"
              className="karaoke-char"
            >
              {ch}
            </span>
          ))}
        </span>
      );
    }

    // VERSE & FILL Modes — GPU clip-path liquid wipe
    const useFillOverlay =
      karaoke.visualMode === 'fill' ||
      karaoke.highlightEffect === 'gradient-wipe' ||
      isChromatic;
    return (
      <span className={`relative inline-block ${textAlignClass} lyric-balance ${isHalo ? 'karaoke-halo-pulse' : ''}`} style={{ textAlign: align }}>
        <span
          style={{
            color: !isActive
              ? karaoke.inactiveTextColor
              : karaoke.visualMode === 'fill'
                ? hexToRgba('#ffffff', 0.54)
                : activeColor,
          }}
        >
          {display || '♪'}
        </span>
        {useFillOverlay && (
          <span
            aria-hidden="true"
            data-fill-overlay="1"
            className="karaoke-fill-overlay"
            style={{
              opacity: isActive ? 1 : 0,
              backgroundImage: isChromatic
                ? `linear-gradient(${gradAngle}deg, ${wordColor} 0%, #ffffff 50%, ${endStop} 100%)`
                : `linear-gradient(${gradAngle}deg, ${wordColor} 0%, ${endStop} 100%)`,
              filter:
                isActive && karaoke.activeGlowPx > 2
                  ? `drop-shadow(0 0 ${Math.round(karaoke.activeGlowPx * (compact ? 0.45 : 0.6))}px var(--karaoke-glow))`
                  : 'none',
            }}
          >
            {display || '♪'}
          </span>
        )}
        {karaoke.highlightEffect === 'underline-sweep' && (
          <span
            data-line-underline="1"
            className="karaoke-line-underline"
            style={{
              opacity: isActive ? 1 : 0,
              background: activeColor,
              boxShadow: isActive ? '0 0 14px var(--karaoke-glow)' : 'none',
            }}
          />
        )}
      </span>
    );
  }
);

KaraokeLineContent.displayName = 'KaraokeLineContent';

/**
 * Direct DOM frame updater called inside the KaraokeClock RAF callback.
 * Zero React reconciliation / re-renders per animation frame.
 */
export function applyKaraokeLineDomFrame(
  lineEl: HTMLElement | null | undefined,
  evalFrame: KaraokeFrameEvaluation,
  isActive: boolean,
  visualMode: KaraokeConfig['visualMode'],
  rateScale: number
): void {
  if (!lineEl) return;
  lineEl.style.setProperty('--karaoke-rate-scale', rateScale.toFixed(3));
  lineEl.style.setProperty('--line-p', isActive ? evalFrame.lineProgress.toFixed(4) : '0');

  if (
    visualMode === 'word' ||
    visualMode === 'pop' ||
    visualMode === 'spotlight' ||
    visualMode === 'bounce'
  ) {
    const wordEls = lineEl.querySelectorAll<HTMLElement>('[data-word-idx]');
    for (let i = 0; i < wordEls.length; i++) {
      const el = wordEls[i]!;
      if (!isActive) {
        if (el.dataset.wState !== 'pending') el.dataset.wState = 'pending';
        el.style.setProperty('--p', '0');
        continue;
      }
      if (i < evalFrame.wordIndex) {
        if (el.dataset.wState !== 'passed') el.dataset.wState = 'passed';
        el.style.setProperty('--p', '1');
      } else if (i === evalFrame.wordIndex) {
        if (el.dataset.wState !== 'active') el.dataset.wState = 'active';
        el.style.setProperty('--p', evalFrame.wordProgress.toFixed(4));
      } else {
        if (el.dataset.wState !== 'pending') el.dataset.wState = 'pending';
        el.style.setProperty('--p', '0');
      }
    }
    return;
  }

  if (visualMode === 'letter') {
    const charEls = lineEl.querySelectorAll<HTMLElement>('[data-char-idx]');
    const total = charEls.length;
    const exact = isActive ? evalFrame.lineProgress * total : -1;
    const leadIdx = isActive ? Math.floor(exact) : -1;
    for (let i = 0; i < total; i++) {
      const el = charEls[i]!;
      const nextState = !isActive ? 'pending' : i < leadIdx ? 'lit' : i === leadIdx ? 'lead' : 'pending';
      if (el.dataset.cState !== nextState) el.dataset.cState = nextState;
    }
  }
}

export function resetKaraokeLineDom(lineEl: HTMLElement | null | undefined): void {
  if (!lineEl) return;
  lineEl.style.setProperty('--line-p', '0');
  const wordEls = lineEl.querySelectorAll<HTMLElement>('[data-word-idx]');
  for (let i = 0; i < wordEls.length; i++) {
    const el = wordEls[i]!;
    if (el.dataset.wState !== 'pending') el.dataset.wState = 'pending';
    el.style.setProperty('--p', '0');
  }
  const charEls = lineEl.querySelectorAll<HTMLElement>('[data-char-idx]');
  for (let i = 0; i < charEls.length; i++) {
    const el = charEls[i]!;
    if (el.dataset.cState !== 'pending') el.dataset.cState = 'pending';
  }
}
