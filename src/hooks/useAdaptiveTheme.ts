import { useEffect } from 'react';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useKaraokeStore } from '../stores/useKaraokeStore';
import { extractPaletteFromImage, DEFAULT_ADAPTIVE_PALETTE } from '../utils/colorExtractor';
import { getEffectiveCoverUrl } from '../utils/format';

export function useAdaptiveTheme(): void {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const track = useLibraryStore((s) => s.tracks.find((t) => t.id === currentTrackId));
  const presetId = useThemeStore((s) => s.presetId);
  const adaptiveEnabled = useThemeStore((s) => s.adaptiveEnabled);
  const customOverrides = useThemeStore((s) => s.customOverrides);
  const scrollbarMode = useThemeStore((s) => s.scrollbarMode);
  const layout = useThemeStore((s) => s.layout);
  const adaptivePalette = useThemeStore((s) => s.adaptivePalette);
  const setAdaptivePalette = useThemeStore((s) => s.setAdaptivePalette);
  const getEffectiveTokens = useThemeStore((s) => s.getEffectiveTokens);
  const karaokeAdaptive = useKaraokeStore((s) => s.adaptiveColor);

  const coverUrl = track ? getEffectiveCoverUrl(track) : null;

  useEffect(() => {
    let active = true;
    if (!coverUrl) {
      setAdaptivePalette(DEFAULT_ADAPTIVE_PALETTE);
      return;
    }
    void extractPaletteFromImage(coverUrl).then((palette) => {
      if (active) setAdaptivePalette(palette);
    });
    return () => {
      active = false;
    };
  }, [coverUrl, setAdaptivePalette]);

  useEffect(() => {
    const tokens = getEffectiveTokens();
    const root = document.documentElement;
    root.setAttribute('data-scrollbar', scrollbarMode);
    root.setAttribute('data-scrollbar-autohide', layout.scrollbarAutoHide ? 'true' : 'false');
    root.setAttribute('data-high-contrast', layout.highContrastMode ? 'true' : 'false');
    root.setAttribute('data-surface-material', layout.surfaceMaterial);
    root.setAttribute('data-corner-style', layout.cornerStyle);
    root.setAttribute('data-accent-btn', layout.accentButtonStyle);
    root.setAttribute('data-anim-speed', layout.animationSpeed);
    root.setAttribute('data-mono-nums', layout.monospaceNumbers ? 'true' : 'false');
    root.setAttribute('data-hover-lift', layout.hoverLiftEnabled === false ? 'false' : 'true');

    const cornerPx =
      layout.cornerStyle === 'sharp'
        ? 4
        : layout.cornerStyle === 'subtle'
          ? 8
          : layout.cornerStyle === 'balanced'
            ? 12
            : layout.cornerStyle === 'pill'
              ? 20
              : 16;
    const effectiveRadiusPx = customOverrides.radiusPx ?? cornerPx;
    const modalRadiusPx = Math.min(24, Math.max(8, effectiveRadiusPx + 4));
    const controlRadiusPx = Math.min(14, Math.max(6, effectiveRadiusPx - 4));
    const dockOffsetBottomPx =
      layout.playerDockStyle === 'ultra-slim'
        ? 60
        : layout.playerDockStyle === 'floating'
          ? 86
          : layout.playerDockStyle === 'pill-island'
            ? 82
            : layout.playerDockStyle === 'edge-progress' || layout.playerDockStyle === 'minimal-matte'
              ? 74
              : 78;
    const coverRadiusPx = Math.max(0, Math.min(28, layout.coverRadiusPx ?? 14));
    const coverGlowAlpha = Math.max(0, Math.min(1, layout.coverGlowIntensity ?? 0.45));
    const sidebarPx = Math.max(180, Math.min(320, layout.sidebarPx ?? 228));
    const rightPanelPx = Math.max(260, Math.min(440, layout.rightPanelPx ?? 328));
    const padX = layout.contentDensity === 'compact' ? 16 : layout.contentDensity === 'spacious' ? 34 : 24;
    const padY = layout.contentDensity === 'compact' ? 14 : layout.contentDensity === 'spacious' ? 30 : 22;
    const ambientOp = layout.ambientCoverEnabled === false ? 0 : Math.max(0, Math.min(0.85, layout.ambientCoverOpacity ?? 0.36));
    const shadowVal =
      layout.artworkShadow === 'flat'
        ? 'none'
        : layout.artworkShadow === 'dramatic'
          ? `0 22px 54px -10px rgba(0, 0, 0, 0.78), 0 0 ${Math.round(42 * coverGlowAlpha + 8)}px color-mix(in srgb, var(--accent-glow) ${Math.round(coverGlowAlpha * 100)}%, transparent)`
          : `0 12px 30px -10px rgba(0, 0, 0, 0.56), 0 0 ${Math.round(28 * coverGlowAlpha)}px color-mix(in srgb, var(--accent-glow) ${Math.round(coverGlowAlpha * 70)}%, transparent)`;

    const cardShadowVal =
      layout.cardElevation === 'none'
        ? 'none'
        : layout.cardElevation === 'dramatic'
          ? '0 24px 60px -16px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255,255,255,0.09)'
          : layout.cardElevation === 'medium'
            ? '0 16px 40px -16px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255,255,255,0.08)'
            : '0 8px 26px -16px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255,255,255,0.07)';

    const animMult =
      layout.animationSpeed === 'off'
        ? '0'
        : layout.animationSpeed === 'fast'
          ? '0.65'
          : layout.animationSpeed === 'cinematic'
            ? '1.5'
            : '1';

    const gradAngle = Math.max(0, Math.min(360, layout.accentGradientAngle ?? 135));
    const accentGradient = `linear-gradient(${gradAngle}deg, var(--accent), var(--accent-secondary))`;

    const accentBtnBg =
      layout.accentButtonStyle === 'gradient'
        ? accentGradient
        : layout.accentButtonStyle === 'outline'
          ? 'transparent'
          : 'var(--accent)';

    const accentBtnColor =
      layout.accentButtonStyle === 'outline' ? 'var(--accent)' : 'var(--accent-contrast)';

    const highContrast = Boolean(layout.highContrastMode);
    const surfaceOpacity = Math.max(0.2, Math.min(1, highContrast ? Math.max(0.88, layout.surfaceOpacity ?? 0.68) : (layout.surfaceOpacity ?? 0.68)));
    const borderOpacity = Math.max(0, Math.min(0.45, highContrast ? Math.max(0.26, layout.borderOpacity ?? 0.08) : (layout.borderOpacity ?? 0.08)));
    const sidebarOpacity = Math.max(0.15, Math.min(1, highContrast ? Math.max(0.88, layout.sidebarOpacity ?? 0.58) : (layout.sidebarOpacity ?? 0.58)));
    const topBarOpacity = Math.max(0.15, Math.min(1, highContrast ? Math.max(0.9, layout.topBarOpacity ?? 0.62) : (layout.topBarOpacity ?? 0.62)));
    const rightPanelOpacity = Math.max(0.15, Math.min(1, highContrast ? Math.max(0.88, layout.rightPanelOpacity ?? 0.52) : (layout.rightPanelOpacity ?? 0.52)));

    const sbWidth = Math.max(4, Math.min(14, layout.scrollbarWidthPx ?? 6));
    const sbOpacity = Math.max(0.2, Math.min(1, layout.scrollbarOpacity ?? 0.65));
    const sbHoverOpacity = Math.min(1, sbOpacity + 0.28);
    const sbRadius =
      layout.scrollbarShape === 'sharp'
        ? '0px'
        : layout.scrollbarShape === 'rounded'
          ? '4px'
          : '9999px';
    const customSbColor = layout.scrollbarCustomColor || tokens.accent;

    const hexToRgba = (hex: string, alpha: number, fallbackRgb: string) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
      if (!m) return `rgba(${fallbackRgb}, ${alpha.toFixed(2)})`;
      const n = parseInt(m[1]!, 16);
      return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha.toFixed(2)})`;
    };

    const thumbColor =
      scrollbarMode === 'custom'
        ? hexToRgba(customSbColor, sbOpacity, '245, 158, 11')
        : scrollbarMode === 'adaptive'
          ? hexToRgba(tokens.accent, sbOpacity, '245, 158, 11')
          : `rgba(255, 255, 255, ${(sbOpacity * 0.45).toFixed(2)})`;
    const thumbHoverColor =
      scrollbarMode === 'custom'
        ? hexToRgba(customSbColor, sbHoverOpacity, '245, 158, 11')
        : scrollbarMode === 'adaptive'
          ? hexToRgba(tokens.accent, sbHoverOpacity, '245, 158, 11')
          : `rgba(255, 255, 255, ${Math.min(0.88, sbHoverOpacity * 0.72).toFixed(2)})`;

    const scalePct = Math.max(85, Math.min(115, layout.uiScalePct ?? 100));
    root.style.fontSize = `${(scalePct / 100) * 16}px`;

    root.style.setProperty('--bg-base', tokens.bgBase);
    root.style.setProperty('--bg-elevated', tokens.bgElevated);
    root.style.setProperty('--bg-surface', tokens.bgSurface);
    root.style.setProperty('--bg-glass', tokens.bgGlass);
    root.style.setProperty('--surface-opacity', String(surfaceOpacity));
    root.style.setProperty('--border-opacity', String(borderOpacity));
    root.style.setProperty('--sidebar-opacity', sidebarOpacity.toFixed(2));
    root.style.setProperty('--topbar-opacity', topBarOpacity.toFixed(2));
    root.style.setProperty('--right-panel-opacity', rightPanelOpacity.toFixed(2));
    root.style.setProperty('--sidebar-w', `${sidebarPx}px`);
    root.style.setProperty('--right-panel-w', `${rightPanelPx}px`);
    root.style.setProperty('--content-pad-x', `${padX}px`);
    root.style.setProperty('--content-pad-y', `${padY}px`);
    root.style.setProperty('--cover-radius', `${coverRadiusPx}px`);
    root.style.setProperty('--cover-glow-alpha', coverGlowAlpha.toFixed(2));
    root.style.setProperty('--ambient-cover-opacity', ambientOp.toFixed(2));
    root.style.setProperty('--text-primary', highContrast ? '#ffffff' : tokens.textPrimary);
    root.style.setProperty('--text-secondary', highContrast ? '#e5e7eb' : tokens.textSecondary);
    root.style.setProperty('--text-muted', highContrast ? '#cbd5e1' : tokens.textMuted);
    root.style.setProperty('--accent', tokens.accent);
    root.style.setProperty('--accent-primary', tokens.accent);
    root.style.setProperty('--accent-secondary', tokens.accentSecondary);
    root.style.setProperty('--accent-gradient', accentGradient);
    root.style.setProperty('--accent-glow', adaptiveEnabled ? adaptivePalette.glow : `${tokens.accent}55`);
    root.style.setProperty('--bg-aura-1', adaptiveEnabled ? adaptivePalette.vibrant : tokens.accent);
    root.style.setProperty('--bg-aura-2', adaptiveEnabled ? adaptivePalette.dominant : tokens.accentSecondary);
    root.style.setProperty(
      '--border-subtle',
      highContrast
        ? `rgba(255, 255, 255, ${Math.max(0.28, borderOpacity).toFixed(3)})`
        : (customOverrides.borderSubtle ?? `rgba(255, 255, 255, ${borderOpacity.toFixed(3)})`)
    );
    root.style.setProperty(
      '--glass-border',
      highContrast
        ? `rgba(255, 255, 255, ${Math.max(0.28, borderOpacity).toFixed(3)})`
        : (customOverrides.borderSubtle ?? `rgba(255, 255, 255, ${borderOpacity.toFixed(3)})`)
    );
    root.style.setProperty('--accent-contrast', adaptiveEnabled ? adaptivePalette.accentText : '#0b0c10');
    root.style.setProperty('--accent-btn-bg', accentBtnBg);
    root.style.setProperty('--accent-btn-color', accentBtnColor);
    root.style.setProperty('--artwork-shadow', shadowVal);
    root.style.setProperty('--card-shadow', cardShadowVal);
    root.style.setProperty('--anim-mult', animMult);
    root.style.setProperty('--radius-ui', `${effectiveRadiusPx}px`);
    root.style.setProperty('--radius-modal', `${modalRadiusPx}px`);
    root.style.setProperty('--radius-control', `${controlRadiusPx}px`);
    root.style.setProperty('--dock-offset-bottom', `${dockOffsetBottomPx}px`);
    root.style.setProperty('--glass-blur', `${tokens.glassBlurPx}px`);
    root.style.setProperty('--app-font', tokens.fontFamily);
    root.style.setProperty('--karaoke-accent', karaokeAdaptive ? adaptivePalette.vibrant : tokens.accent);
    root.style.setProperty('--karaoke-glow', karaokeAdaptive ? adaptivePalette.glow : `${tokens.accent}55`);
    root.style.setProperty('--scrollbar-width', `${sbWidth}px`);
    root.style.setProperty('--scrollbar-radius', sbRadius);
    root.style.setProperty('--scrollbar-thumb', thumbColor);
    root.style.setProperty('--scrollbar-thumb-hover', thumbHoverColor);
  }, [
    presetId,
    adaptiveEnabled,
    customOverrides,
    scrollbarMode,
    layout,
    adaptivePalette,
    karaokeAdaptive,
    getEffectiveTokens,
  ]);
}
