import type {
  KaraokeActiveBadge,
  KaraokeActiveCardStyle,
  KaraokeBackgroundStyle,
  KaraokeHighlightEffect,
  KaraokeMotionCurve,
  KaraokeTransitionEffect,
  KaraokeVisualMode,
  KaraokeWordAnimation,
} from '../types';

export interface KaraokeOptionDef<T extends string> {
  value: T;
  label: string;
}

export const KARAOKE_VISUAL_MODES: readonly KaraokeOptionDef<KaraokeVisualMode>[] = [
  { value: 'verse', label: 'Verse' },
  { value: 'word', label: 'Word' },
  { value: 'pop', label: 'Pop' },
  { value: 'letter', label: 'Letter' },
  { value: 'fill', label: 'Fill' },
  { value: 'spotlight', label: 'Spotlight' },
  { value: 'bounce', label: 'Bounce' },
  { value: 'syllable-sweep', label: 'Syllable Sweep' },
  { value: 'typewriter', label: 'Typewriter' },
  { value: 'dual-line', label: 'Dual Focus' },
  { value: 'cinema-sub', label: 'Cinema Subtitle' },
  { value: 'echo-stack', label: 'Echo Stack' },
  { value: 'kinetic-center', label: 'Kinetic Center' },
  { value: 'cascade', label: 'Cascade' },
] as const;

export const KARAOKE_HIGHLIGHT_EFFECTS: readonly KaraokeOptionDef<KaraokeHighlightEffect>[] = [
  { value: 'gradient-wipe', label: 'Gradient Wipe' },
  { value: 'neon-glow', label: 'Neon Glow' },
  { value: 'scale-pop', label: 'Scale Pop' },
  { value: 'bold-lift', label: 'Bold Lift' },
  { value: 'underline-sweep', label: 'Underline Sweep' },
  { value: 'soft-halo', label: 'Soft Halo' },
  { value: 'chromatic-shine', label: 'Chromatic Shine' },
  { value: 'liquid-ink', label: 'Liquid Ink' },
  { value: 'inverted-pill', label: 'Inverted Pill' },
  { value: 'ember-trail', label: 'Ember Trail' },
  { value: 'double-stroke', label: 'Outline Fill' },
  { value: 'highlighter-mark', label: 'Marker Sweep' },
  { value: 'split-curtain', label: 'Center Split' },
  { value: 'frost-shimmer', label: 'Metallic Foil' },
] as const;

export const KARAOKE_TRANSITION_EFFECTS: readonly KaraokeOptionDef<KaraokeTransitionEffect>[] = [
  { value: 'spring-slide', label: 'Spring Slide' },
  { value: 'cross-fade', label: 'Cross-Fade' },
  { value: 'depth-blur', label: 'Depth-Blur' },
  { value: 'kinetic-zoom', label: 'Kinetic Zoom' },
  { value: 'smooth-drift', label: 'Smooth Drift' },
  { value: 'snappy-cut', label: 'Snappy Cut' },
  { value: 'flip-3d', label: 'Perspective Flip' },
  { value: 'curtain-mask', label: 'Vertical Reveal' },
  { value: 'side-glide', label: 'Side Glide' },
  { value: 'tilt-swing', label: 'Subtle Tilt' },
  { value: 'focus-rack', label: 'Rack Focus' },
  { value: 'elastic-drop', label: 'Weighted Drop' },
] as const;

export const KARAOKE_MOTION_CURVES: readonly KaraokeOptionDef<KaraokeMotionCurve>[] = [
  { value: 'smooth', label: 'Smooth' },
  { value: 'spring', label: 'Spring' },
  { value: 'heartbeat', label: 'Bass Heartbeat' },
  { value: 'elastic', label: 'Elastic' },
  { value: 'linear', label: 'Linear' },
  { value: 'cinematic', label: 'Cinematic Expo' },
  { value: 'whip-snap', label: 'Whip Snap' },
  { value: 'silk-ease', label: 'Silk Ease' },
  { value: 'bouncy-land', label: 'Overshoot' },
  { value: 'stepped-beat', label: 'Staccato Step' },
] as const;

export const KARAOKE_BACKGROUND_STYLES: readonly KaraokeOptionDef<KaraokeBackgroundStyle>[] = [
  { value: 'cover-orbs', label: 'Cover + Ambient Orbs' },
  { value: 'blurred-cover', label: 'Adaptive Blurred Cover' },
  { value: 'audio-orbs', label: 'Audio-Reactive Orbs' },
  { value: 'audio-waveform', label: 'Live Audio Waveform' },
  { value: 'floating-particles', label: 'Floating Particles' },
  { value: 'bass-pulse-rings', label: 'Bass Pulse Rings' },
  { value: 'dynamic-aura', label: 'Dynamic Era Aura' },
  { value: 'vinyl-spotlight', label: 'Vinyl Spotlight' },
  { value: 'gradient-mesh', label: 'Gradient Mesh' },
  { value: 'solid-obsidian', label: 'Solid Obsidian' },
  { value: 'aurora-ribbons', label: 'Aurora Ribbons' },
  { value: 'crt-scanlines', label: 'Studio CRT' },
  { value: 'starfield-drift', label: 'Starfield Drift' },
  { value: 'liquid-blobs', label: 'Liquid Blobs' },
  { value: 'horizon-grid', label: 'Retro Horizon' },
  { value: 'prism-sweep', label: 'Prism Sweep' },
  { value: 'rain-glass', label: 'Rainy Glass' },
  { value: 'deep-vignette', label: 'Minimal Vignette' },
] as const;

export const KARAOKE_WORD_ANIMATIONS: readonly KaraokeOptionDef<KaraokeWordAnimation>[] = [
  { value: 'color-fill', label: 'Color Fill' },
  { value: 'glow-lift', label: 'Glow Lift' },
  { value: 'scale-pop', label: 'Scale Pop' },
  { value: 'underline-sweep', label: 'Underline Sweep' },
  { value: 'gradient-shift', label: 'Gradient Shift' },
  { value: 'soft-float', label: 'Soft Float' },
  { value: 'bright-pulse', label: 'Bright Pulse' },
  { value: 'blur-reveal', label: 'Focus Reveal' },
  { value: 'letter-expand', label: 'Tracking Breathe' },
  { value: 'tilt-bounce', label: 'Tilt Pop' },
  { value: 'wave-ripple', label: 'Ripple Hop' },
  { value: 'fade-behind', label: 'Fade Behind' },
  { value: 'flash-strike', label: 'Attack Flash' },
  { value: 'bass-jolt', label: 'Bass Punch' },
] as const;

export const KARAOKE_ACTIVE_CARD_STYLES: readonly KaraokeOptionDef<KaraokeActiveCardStyle>[] = [
  { value: 'none', label: 'None' },
  { value: 'subtle-glass', label: 'Subtle Glass' },
  { value: 'frosted-pill', label: 'Frosted Pill' },
  { value: 'gradient-glass', label: 'Gradient Glass' },
  { value: 'hairline-frame', label: 'Hairline Frame' },
  { value: 'left-accent-bar', label: 'Left Accent Bar' },
  { value: 'neon-outline', label: 'Neon Outline' },
  { value: 'spotlight-band', label: 'Spotlight Band' },
  { value: 'dual-rails', label: 'Side Rails' },
  { value: 'corner-brackets', label: 'Cinema Brackets' },
  { value: 'top-bottom-rule', label: 'Editorial Rules' },
  { value: 'deep-elevated', label: 'Elevated Card' },
  { value: 'underline-deck', label: 'Progress Deck' },
] as const;

export const KARAOKE_ACTIVE_BADGES: readonly KaraokeOptionDef<KaraokeActiveBadge>[] = [
  { value: 'none', label: 'None' },
  { value: 'flame', label: 'Flame' },
  { value: 'dot', label: 'Dot' },
  { value: 'glow-bar', label: 'Glow Bar' },
  { value: 'eq-bars', label: 'EQ Bars' },
  { value: 'sparkle', label: 'Sparkle' },
  { value: 'triple-nine', label: '999 Mark' },
  { value: 'vinyl-spin', label: 'Vinyl Spin' },
  { value: 'chevron-play', label: 'Arrow Pulse' },
  { value: 'wave-line', label: 'Oscilloscope' },
  { value: 'progress-ring', label: 'Line Ring' },
  { value: 'diamond-pulse', label: 'Diamond' },
] as const;

export const KARAOKE_EFFECT_COUNTS = {
  visualModes: KARAOKE_VISUAL_MODES.length,
  highlightEffects: KARAOKE_HIGHLIGHT_EFFECTS.length,
  transitionEffects: KARAOKE_TRANSITION_EFFECTS.length,
  motionCurves: KARAOKE_MOTION_CURVES.length,
  backgroundStyles: KARAOKE_BACKGROUND_STYLES.length,
  wordAnimations: KARAOKE_WORD_ANIMATIONS.length,
  activeCardStyles: KARAOKE_ACTIVE_CARD_STYLES.length,
  activeBadges: KARAOKE_ACTIVE_BADGES.length,
} as const;

export const KARAOKE_TOTAL_EFFECTS =
  KARAOKE_EFFECT_COUNTS.visualModes +
  KARAOKE_EFFECT_COUNTS.highlightEffects +
  KARAOKE_EFFECT_COUNTS.transitionEffects +
  KARAOKE_EFFECT_COUNTS.motionCurves +
  KARAOKE_EFFECT_COUNTS.backgroundStyles +
  KARAOKE_EFFECT_COUNTS.wordAnimations +
  KARAOKE_EFFECT_COUNTS.activeCardStyles +
  KARAOKE_EFFECT_COUNTS.activeBadges;

export function getMotionCurveCss(curve: KaraokeMotionCurve): string {
  switch (curve) {
    case 'smooth':
      return 'cubic-bezier(0.22, 1, 0.36, 1)';
    case 'spring':
      return 'cubic-bezier(0.2, 1.25, 0.38, 1)';
    case 'elastic':
      return 'cubic-bezier(0.34, 1.56, 0.64, 1)';
    case 'heartbeat':
      return 'cubic-bezier(0.4, 0, 0.2, 1)';
    case 'linear':
      return 'linear';
    case 'cinematic':
      return 'cubic-bezier(0.16, 1, 0.3, 1)';
    case 'whip-snap':
      return 'cubic-bezier(0.76, 0, 0.24, 1)';
    case 'silk-ease':
      return 'cubic-bezier(0.45, 0, 0.55, 1)';
    case 'bouncy-land':
      return 'cubic-bezier(0.34, 1.56, 0.64, 1)';
    case 'stepped-beat':
      return 'steps(3, end)';
  }
}

/**
 * Safely maps all 14 `KaraokeVisualMode` values onto the 7 native Clip Maker
 * ASS animation modes without any runtime or TypeScript gaps.
 */
export function resolveBaseClipAnimationMode(
  mode: KaraokeVisualMode
): 'verse' | 'word' | 'pop' | 'letter' | 'fill' | 'spotlight' | 'bounce' {
  switch (mode) {
    case 'verse':
    case 'word':
    case 'pop':
    case 'letter':
    case 'fill':
    case 'spotlight':
    case 'bounce':
      return mode;
    case 'syllable-sweep':
      return 'word';
    case 'typewriter':
      return 'letter';
    case 'dual-line':
      return 'verse';
    case 'cinema-sub':
      return 'verse';
    case 'echo-stack':
      return 'spotlight';
    case 'kinetic-center':
      return 'pop';
    case 'cascade':
      return 'bounce';
  }
}

export function getTransitionDurationMs(effect: KaraokeTransitionEffect, compact = false): number {
  switch (effect) {
    case 'snappy-cut':
      return compact ? 95 : 110;
    case 'smooth-drift':
      return compact ? 320 : 440;
    case 'cross-fade':
      return compact ? 260 : 340;
    case 'flip-3d':
      return compact ? 280 : 360;
    case 'curtain-mask':
      return compact ? 240 : 320;
    case 'side-glide':
      return compact ? 240 : 310;
    case 'tilt-swing':
      return compact ? 260 : 340;
    case 'focus-rack':
      return compact ? 290 : 380;
    case 'elastic-drop':
      return compact ? 280 : 370;
    case 'spring-slide':
    case 'depth-blur':
    case 'kinetic-zoom':
      return compact ? 250 : 280;
  }
}

export function getTransitionExtraBlurPx(effect: KaraokeTransitionEffect): number {
  switch (effect) {
    case 'focus-rack':
      return 1.8;
    case 'depth-blur':
      return 0.55;
    case 'spring-slide':
    case 'cross-fade':
    case 'kinetic-zoom':
    case 'smooth-drift':
    case 'snappy-cut':
    case 'flip-3d':
    case 'curtain-mask':
    case 'side-glide':
    case 'tilt-swing':
    case 'elastic-drop':
      return 0;
  }
}

export function getTransitionTransform(
  effect: KaraokeTransitionEffect,
  opts: { isActive: boolean; isPast: boolean; activeScale: number; compact?: boolean }
): string {
  const { isActive, isPast, activeScale, compact = false } = opts;
  const dir = isPast ? -1 : 1;
  if (isActive) {
    return `translate3d(0, 0, 0) scale(${activeScale.toFixed(3)})`;
  }
  switch (effect) {
    case 'kinetic-zoom':
      return 'translate3d(0, 0, 0) scale(0.90)';
    case 'spring-slide':
      return `translate3d(0, ${dir * (compact ? 6 : 10)}px, 0) scale(0.96)`;
    case 'smooth-drift':
      return `translate3d(0, ${dir * (compact ? 4 : 6)}px, 0) scale(0.97)`;
    case 'flip-3d':
      return `perspective(700px) rotateX(${dir * (compact ? 14 : 22)}deg) translate3d(0, ${dir * 6}px, 0) scale(0.95)`;
    case 'curtain-mask':
      return `translate3d(0, ${dir * (compact ? 8 : 14)}px, 0) scaleY(0.92)`;
    case 'side-glide':
      return `translate3d(${dir * (compact ? -10 : -18)}px, 0, 0) scale(0.96)`;
    case 'tilt-swing':
      return `translate3d(0, ${dir * 5}px, 0) rotate(${dir * -1.8}deg) scale(0.96)`;
    case 'focus-rack':
      return `translate3d(0, ${dir * 4}px, 0) scale(0.94)`;
    case 'elastic-drop':
      return `translate3d(0, ${dir * (compact ? -8 : -14)}px, 0) scale(0.95)`;
    case 'cross-fade':
    case 'depth-blur':
    case 'snappy-cut':
      return 'translate3d(0, 0, 0) scale(0.97)';
  }
}

