import React from 'react';
import type { KaraokeConfig, LyricWord } from '../types';
import type { KaraokeFrameEvaluation } from '../utils/karaokeTiming';

// =========================================================================
//  KaraokeLineRenderer — Keep It Fast Or Keep Your Resignation Letter Ready
// =========================================================================
//  This file renders every animated word, letter, wipe, underline, and
//  active-card glass effect. The whole trick behind 144Hz–240Hz pacing is
//  simple: React sets up the skeleton once, and the RAF loop pokes ONLY
//  dirty-checked CSS custom properties (`--p`, `--line-p`) directly on
//  cached DOM nodes. Do NOT "clean this up" with React state per frame
//  unless you enjoy watching the entire UI choke on its own garbage collector.
// =========================================================================

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '').replace('#', '').trim();
  if (!/^[0-9a-f]{6}$/i.test(clean)) return `rgba(15,18,26,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export interface ResolvedKaraokePalette {
  activeColor: string;
  wordColor: string;
  inactiveColor: string;
  pendingActiveColor: string;
  endStop: string;
  leadCharColor: string;
  pillFill: string;
}

function sanitizeColorToken(raw: string | undefined | null, fallback: string): string {
  const trimmed = (raw ?? '').trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

/**
 * Deterministic, flicker-free Karaoke color resolver shared by Fullscreen Karaoke,
 * Right-Sidebar Lyrics, and unit tests. Never falls back to stark `#ffffff` / `#e5e7eb`
 * transient colors on active/pending/lead states or mode switches.
 */
export function resolveKaraokePalette(
  karaoke: KaraokeConfig,
  compact = false
): ResolvedKaraokePalette {
  const adaptiveAccent = 'var(--karaoke-accent, var(--accent, #f59e0b))';
  const adaptiveSecondary = 'var(--accent-secondary, var(--karaoke-accent, #fbbf24))';
  const inactiveColor = sanitizeColorToken(karaoke.inactiveTextColor, 'rgba(148,163,184,0.72)');
  const activeColor = karaoke.adaptiveColor
    ? adaptiveAccent
    : sanitizeColorToken(karaoke.activeTextColor, adaptiveAccent);
  const wordColor = karaoke.adaptiveColor
    ? adaptiveAccent
    : sanitizeColorToken(karaoke.wordHighlightColor, activeColor);
  const endStop = karaoke.adaptiveColor
    ? `color-mix(in srgb, ${adaptiveAccent} 68%, ${adaptiveSecondary})`
    : sanitizeColorToken(karaoke.gradientEndColor, activeColor);
  const pendingActiveColor = `color-mix(in srgb, ${inactiveColor} 72%, ${activeColor} 28%)`;
  const leadCharColor = `color-mix(in srgb, ${wordColor} 84%, ${endStop} 16%)`;
  const pillAlpha = compact ? Math.min(0.36, karaoke.pillOpacity) : karaoke.pillOpacity;
  const pillFill = karaoke.adaptiveColor
    ? compact
      ? `color-mix(in srgb, var(--karaoke-accent, #f59e0b) ${Math.round(Math.min(0.32, karaoke.pillOpacity) * 100)}%, rgba(15,18,26,0.32))`
      : `color-mix(in srgb, var(--karaoke-accent, #f59e0b) ${Math.round(karaoke.pillOpacity * 100)}%, transparent)`
    : hexToRgba(karaoke.pillBgColor, pillAlpha);

  return {
    activeColor,
    wordColor,
    inactiveColor,
    pendingActiveColor,
    endStop,
    leadCharColor,
    pillFill,
  };
}

export function stripAdlibs(text: string): string {
  return text.replace(/\s*\([^)]*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}

// Yes, `backdropFilter: blur(18px)` on an actively animated `frosted-pill`
// or `gradient-glass` card costs real compositor time.
// No, we are NOT downgrading it to a flat grey Windows 95 box just to
// brag about benchmark numbers while the app looks like a tax portal.
// Pick `none` or `subtle-glass` if your toaster starts wheezing.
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
    // Note: inset box-shadows and 1px glowing borders are surprisingly cheap
    // compared to backdrop blur. Leave these crisp — this is the classy shit
    // that stops neon mode from looking like a 2009 Winamp skin.
    case 'left-accent-bar':
      return {
        backgroundColor: 'rgba(255,255,255,0.04)',
        border: '1px solid transparent',
        boxShadow: `inset 3px 0 0 0 ${activeColor}`,
      };
    case 'neon-outline':
      return {
        backgroundColor: hexToRgba(karaoke.pillBgColor, Math.min(0.18, karaoke.pillOpacity)),
        border: `1px solid ${karaoke.adaptiveColor ? 'var(--karaoke-accent, #f59e0b)' : karaoke.wordHighlightColor}`,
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
 * Right-Sidebar Lyrics panel. NEVER takes intra-line progress props and NEVER hardcodes
 * transient `data-w-state="pending"` / `data-c-state="pending"` attributes in JSX so
 * React re-renders cannot clobber imperative RAF DOM highlight states for 1–3 frames.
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
    const palette = resolveKaraokePalette(karaoke, compact);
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
              '--kw-pending': isActive ? palette.pendingActiveColor : palette.inactiveColor,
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
                            ? `linear-gradient(${gradAngle}deg, ${wordColor} 0%, ${endStop} 100%)`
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
              '--kc-pending': isActive ? palette.pendingActiveColor : palette.inactiveColor,
              '--kc-active': activeColor,
              '--kc-lead': palette.leadCharColor,
              '--kc-lead-shadow': karaoke.activeGlowPx > 0 ? `0 0 ${glowPx}px var(--karaoke-glow)` : 'none',
            } as React.CSSProperties
          }
        >
          {chars.map((ch, ci) => (
            <span
              key={ci}
              data-char-idx={ci}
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
              ? palette.inactiveColor
              : karaoke.visualMode === 'fill'
                ? palette.pendingActiveColor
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
                ? `linear-gradient(${gradAngle}deg, ${wordColor} 0%, ${endStop} 52%, ${activeColor} 100%)`
                : `linear-gradient(${gradAngle}deg, ${wordColor} 0%, ${endStop} 100%)`,
              // FUCK THAT SECOND `drop-shadow`.
              // We used to run a live `filter: drop-shadow(...)` straight on the moving
              // fill overlay while the base text underneath ALREADY had a static
              // `textShadow` glow. Running a per-frame blur filter on top of an animated
              // clip mask was pure goddamn self-harm. Static base glow stays; duplicate
              // GPU misery dies here forever.
              filter: 'none',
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

interface LineDomCache {
  words: HTMLElement[];
  chars: HTMLElement[];
  lastRateScale: string;
  lastLineP: string;
  lastWordIdx: number;
  lastWordP: string;
  lastWordSettled: boolean;
  lastCharLeadIdx: number;
  lastActive: boolean;
}

const lineDomCacheMap = new WeakMap<HTMLElement, LineDomCache>();

// WeakMap/DOM caching because calling `querySelectorAll()` 240 times a
// second across a 400-line session edit is how you politely ask V8 to
// light your CPU cores on fire and walk out the door.
function getLineDomCache(lineEl: HTMLElement): LineDomCache {
  let cache = lineDomCacheMap.get(lineEl);
  if (!cache) {
    cache = {
      words: [],
      chars: [],
      lastRateScale: '',
      lastLineP: '',
      lastWordIdx: -2,
      lastWordP: '',
      lastWordSettled: false,
      lastCharLeadIdx: -2,
      lastActive: false,
    };
    lineDomCacheMap.set(lineEl, cache);
  }
  return cache;
}

function getCachedWords(lineEl: HTMLElement, cache: LineDomCache): HTMLElement[] {
  if (cache.words.length === 0 || !cache.words[0]?.isConnected) {
    cache.words = Array.from(lineEl.querySelectorAll<HTMLElement>('[data-word-idx]'));
    cache.lastWordIdx = -2;
    cache.lastWordP = '';
  }
  return cache.words;
}

function getCachedChars(lineEl: HTMLElement, cache: LineDomCache): HTMLElement[] {
  if (cache.chars.length === 0 || !cache.chars[0]?.isConnected) {
    cache.chars = Array.from(lineEl.querySelectorAll<HTMLElement>('[data-char-idx]'));
    cache.lastCharLeadIdx = -2;
  }
  return cache.chars;
}

/**
 * Direct DOM frame updater called inside the KaraokeClock RAF callback.
 * Zero React reconciliation, zero per-frame querySelectorAll, and dirty-checked
 * CSS custom property writes for locked 144Hz–240Hz frame pacing.
 */
// =========================================================================
//  NO `useState`. NO `querySelectorAll`. NO LAYOUT READS. NO MERCY.
// =========================================================================
//  98%+ of frames hit the fast path where `lastWordIdx === activeIdx`
//  and touch literally ONE DOM node (`wordEls[activeIdx]`).
//  If I find a React setter or a forced reflow sneaking in here during
//  a PR, I'm flinging your keyboard straight into the North Sea.
// =========================================================================
export function applyKaraokeLineDomFrame(
  lineEl: HTMLElement | null | undefined,
  evalFrame: KaraokeFrameEvaluation,
  isActive: boolean,
  visualMode: KaraokeConfig['visualMode'],
  rateScale: number
): void {
  if (!lineEl) return;
  const cache = getLineDomCache(lineEl);

  const rateStr = rateScale.toFixed(3);
  if (cache.lastRateScale !== rateStr) {
    cache.lastRateScale = rateStr;
    lineEl.style.setProperty('--karaoke-rate-scale', rateStr);
  }

  const linePStr = isActive ? evalFrame.lineProgress.toFixed(4) : '0';
  if (cache.lastLineP !== linePStr) {
    cache.lastLineP = linePStr;
    lineEl.style.setProperty('--line-p', linePStr);
  }

  const nextResting = isActive && evalFrame.isRestingAfterSpeech ? '1' : '0';
  if (lineEl.dataset && lineEl.dataset.resting !== nextResting) {
    lineEl.dataset.resting = nextResting;
  }

  if (
    visualMode === 'word' ||
    visualMode === 'pop' ||
    visualMode === 'spotlight' ||
    visualMode === 'bounce'
  ) {
    const wordEls = getCachedWords(lineEl, cache);
    const total = wordEls.length;
    if (total === 0) return;

    if (!isActive) {
      if (cache.lastActive || cache.lastWordIdx !== -1) {
        for (let i = 0; i < total; i++) {
          const el = wordEls[i]!;
          if (el.dataset.wState !== 'pending') el.dataset.wState = 'pending';
          el.style.setProperty('--p', '0');
        }
        cache.lastActive = false;
        cache.lastWordIdx = -1;
        cache.lastWordP = '0';
        cache.lastWordSettled = false;
      }
      return;
    }

    const activeIdx = evalFrame.wordIndex;
    const activeWordSettled =
      evalFrame.wordProgress >= 0.9999 &&
      (evalFrame.isRestingAfterSpeech || evalFrame.inInterWordGap);
    const wordPStr = activeWordSettled ? '1' : evalFrame.wordProgress.toFixed(4);
    const desiredActiveState = activeWordSettled ? 'passed' : 'active';

    // Fast path (98%+ of 144Hz–240Hz frames): active word index unchanged — touch ONLY that 1 node!
    if (cache.lastActive && cache.lastWordIdx === activeIdx) {
      if (activeIdx >= 0 && activeIdx < total) {
        const activeEl = wordEls[activeIdx]!;
        if (cache.lastWordSettled !== activeWordSettled) {
          cache.lastWordSettled = activeWordSettled;
          if (activeEl.dataset.wState !== desiredActiveState) {
            activeEl.dataset.wState = desiredActiveState;
          }
        }
        if (cache.lastWordP !== wordPStr) {
          cache.lastWordP = wordPStr;
          activeEl.style.setProperty('--p', wordPStr);
        }
      }
      return;
    }

    // Word boundary crossed or line just activated: sync states once across the line
    for (let i = 0; i < total; i++) {
      const el = wordEls[i]!;
      if (i < activeIdx) {
        if (el.dataset.wState !== 'passed') {
          el.dataset.wState = 'passed';
          el.style.setProperty('--p', '1');
        }
      } else if (i === activeIdx) {
        if (el.dataset.wState !== desiredActiveState) el.dataset.wState = desiredActiveState;
        el.style.setProperty('--p', wordPStr);
      } else {
        if (el.dataset.wState !== 'pending') {
          el.dataset.wState = 'pending';
          el.style.setProperty('--p', '0');
        }
      }
    }
    cache.lastActive = true;
    cache.lastWordIdx = activeIdx;
    cache.lastWordP = wordPStr;
    cache.lastWordSettled = activeWordSettled;
    return;
  }

  // Letter-by-letter mode: surprisingly decent until a 12-word double-time
  // bar flies past at 11 syllables/sec and lights up characters like an
  // airport runway in a thunderstorm. Dirty-check `lastCharLeadIdx` so we
  // don't spam attribute writes when nothing actually moved.
  if (visualMode === 'letter') {
    const charEls = getCachedChars(lineEl, cache);
    const total = charEls.length;
    if (total === 0) return;
    const leadIdx = isActive ? Math.floor(evalFrame.lineProgress * total) : -1;
    if (cache.lastActive === isActive && cache.lastCharLeadIdx === leadIdx) {
      return;
    }
    for (let i = 0; i < total; i++) {
      const el = charEls[i]!;
      const nextState = !isActive ? 'pending' : i < leadIdx ? 'lit' : i === leadIdx ? 'lead' : 'pending';
      if (el.dataset.cState !== nextState) el.dataset.cState = nextState;
    }
    cache.lastActive = isActive;
    cache.lastCharLeadIdx = leadIdx;
  }
}

// Dirty-checked reset so we stop screaming `style.setProperty('--p', '0')`
// and mutating dataset flags on lines that have already been stone-cold
// dead for the last five minutes.
export function resetKaraokeLineDom(lineEl: HTMLElement | null | undefined): void {
  if (!lineEl) return;
  const cache = getLineDomCache(lineEl);
  if (
    !cache.lastActive &&
    cache.lastWordIdx === -1 &&
    cache.lastLineP === '0' &&
    cache.lastCharLeadIdx === -1 &&
    lineEl.dataset.resting === '0'
  ) {
    return;
  }
  if (cache.lastLineP !== '0') {
    cache.lastLineP = '0';
    lineEl.style.setProperty('--line-p', '0');
  }
  if (lineEl.dataset.resting !== '0') {
    lineEl.dataset.resting = '0';
  }
  const wordEls = getCachedWords(lineEl, cache);
  for (let i = 0; i < wordEls.length; i++) {
    const el = wordEls[i]!;
    if (el.dataset.wState !== 'pending') {
      el.dataset.wState = 'pending';
      el.style.setProperty('--p', '0');
    } else if (el.style.getPropertyValue('--p') !== '0') {
      el.style.setProperty('--p', '0');
    }
  }
  const charEls = getCachedChars(lineEl, cache);
  for (let i = 0; i < charEls.length; i++) {
    const el = charEls[i]!;
    if (el.dataset.cState !== 'pending') el.dataset.cState = 'pending';
  }
  cache.lastActive = false;
  cache.lastWordIdx = -1;
  cache.lastWordP = '0';
  cache.lastWordSettled = false;
  cache.lastCharLeadIdx = -1;
}
