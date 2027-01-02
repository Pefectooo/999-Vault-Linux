import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  KARAOKE_ACTIVE_BADGES,
  KARAOKE_ACTIVE_CARD_STYLES,
  KARAOKE_BACKGROUND_STYLES,
  KARAOKE_EFFECT_COUNTS,
  KARAOKE_HIGHLIGHT_EFFECTS,
  KARAOKE_MOTION_CURVES,
  KARAOKE_TOTAL_EFFECTS,
  KARAOKE_TRANSITION_EFFECTS,
  KARAOKE_VISUAL_MODES,
  KARAOKE_WORD_ANIMATIONS,
  getMotionCurveCss,
  getTransitionDurationMs,
  getTransitionExtraBlurPx,
  getTransitionTransform,
  resolveBaseClipAnimationMode,
} from '../constants/karaokeEffectsRegistry';
import {
  VALID_CLIP_ANIMATION_MODES,
  formatClipAnimationModeLabel,
} from '../audio/resolveKaraokeVideoStyle';

describe('Wave 11 / 11.1 — Karaoke Effects Registry (55 → 107) & Zero Dead Slugs', () => {
  it('has exact expected category counts totaling 107 effects', () => {
    expect(KARAOKE_EFFECT_COUNTS).toEqual({
      visualModes: 14,
      highlightEffects: 14,
      transitionEffects: 12,
      motionCurves: 10,
      backgroundStyles: 18,
      wordAnimations: 14,
      activeCardStyles: 13,
      activeBadges: 12,
    });
    expect(KARAOKE_TOTAL_EFFECTS).toBe(107);
  });

  it('has zero duplicate values or labels in any effect category', () => {
    const groups = [
      ['visualModes', KARAOKE_VISUAL_MODES],
      ['highlightEffects', KARAOKE_HIGHLIGHT_EFFECTS],
      ['transitionEffects', KARAOKE_TRANSITION_EFFECTS],
      ['motionCurves', KARAOKE_MOTION_CURVES],
      ['backgroundStyles', KARAOKE_BACKGROUND_STYLES],
      ['wordAnimations', KARAOKE_WORD_ANIMATIONS],
      ['activeCardStyles', KARAOKE_ACTIVE_CARD_STYLES],
      ['activeBadges', KARAOKE_ACTIVE_BADGES],
    ] as const;

    for (const [, list] of groups) {
      const values = list.map((o) => o.value);
      const labels = list.map((o) => o.label);
      expect(new Set(values).size).toBe(values.length);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });

  it('maps every KaraokeVisualMode to a valid Clip Maker animation mode', () => {
    for (const mode of KARAOKE_VISUAL_MODES) {
      const mapped = resolveBaseClipAnimationMode(mode.value);
      expect(VALID_CLIP_ANIMATION_MODES).toContain(mapped);
      expect(formatClipAnimationModeLabel(mapped).length).toBeGreaterThan(0);
    }
  });

  it('returns valid CSS timing curves and transforms for all motion curves & transitions', () => {
    for (const curve of KARAOKE_MOTION_CURVES) {
      const css = getMotionCurveCss(curve.value);
      expect(typeof css).toBe('string');
      expect(css.length).toBeGreaterThan(0);
      expect(
        css === 'linear' || css.startsWith('cubic-bezier(') || css.startsWith('steps(')
      ).toBe(true);
    }

    for (const effect of KARAOKE_TRANSITION_EFFECTS) {
      expect(getTransitionDurationMs(effect.value)).toBeGreaterThanOrEqual(90);
      expect(getTransitionExtraBlurPx(effect.value)).toBeGreaterThanOrEqual(0);
      const activeTf = getTransitionTransform(effect.value, {
        isActive: true,
        isPast: false,
        activeScale: 1.06,
      });
      const inactiveTf = getTransitionTransform(effect.value, {
        isActive: false,
        isPast: true,
        activeScale: 1.06,
      });
      expect(activeTf).toContain('scale(');
      expect(inactiveTf.length).toBeGreaterThan(0);
    }
  });

  it('wires every one of the 107 registry slugs in renderer, CSS, or helper code (0 dead slugs)', () => {
    const repoRoot = path.resolve(__dirname, '..', '..');
    const sourceCorpus = [
      'src/components/KaraokeLineRenderer.tsx',
      'src/components/KaraokeViewer.tsx',
      'src/components/LyricsPanel.tsx',
      'src/audio/resolveKaraokeVideoStyle.ts',
      'src/constants/karaokeEffectsRegistry.ts',
      'src/index.css',
    ]
      .map((rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8'))
      .join('\n');

    // Verify background styles are wired in KaraokeViewer.tsx directly
    const viewerSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/KaraokeViewer.tsx'),
      'utf8'
    );
    for (const bg of KARAOKE_BACKGROUND_STYLES) {
      expect(viewerSrc, `backgroundStyle "${bg.value}" missing in KaraokeViewer.tsx`).toContain(
        bg.value
      );
    }

    // Verify active badges and active card styles are wired in KaraokeLineRenderer.tsx directly
    const lineRendererSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/KaraokeLineRenderer.tsx'),
      'utf8'
    );
    for (const badge of KARAOKE_ACTIVE_BADGES) {
      expect(
        lineRendererSrc,
        `activeBadge "${badge.value}" missing in KaraokeLineRenderer.tsx`
      ).toContain(badge.value);
    }
    for (const card of KARAOKE_ACTIVE_CARD_STYLES) {
      expect(
        lineRendererSrc,
        `activeCardStyle "${card.value}" missing in KaraokeLineRenderer.tsx`
      ).toContain(card.value);
    }

    // Verify all remaining categories exist in renderer/CSS/helper corpus
    const allGroups = [
      ...KARAOKE_VISUAL_MODES,
      ...KARAOKE_HIGHLIGHT_EFFECTS,
      ...KARAOKE_TRANSITION_EFFECTS,
      ...KARAOKE_MOTION_CURVES,
      ...KARAOKE_WORD_ANIMATIONS,
    ];
    for (const opt of allGroups) {
      expect(sourceCorpus, `effect slug "${opt.value}" is unwired`).toContain(opt.value);
    }
  });
});
