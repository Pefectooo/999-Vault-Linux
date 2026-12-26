import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { KARAOKE_PRESETS } from '../constants/karaokePresets';
import { makeId } from '../utils/format';
import type { KaraokeConfig, KaraokePreset } from '../types';

interface KaraokeState extends KaraokeConfig {
  customPresets: KaraokePreset[];
  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  applyPreset: (presetId: string) => void;
  updateConfig: (patch: Partial<KaraokeConfig>) => void;
  saveCustomPreset: (name: string) => KaraokePreset;
  deleteCustomPreset: (id: string) => void;
}

const DEFAULT_P = KARAOKE_PRESETS[0]!;

const EXTRA_KARAOKE_DEFAULTS = {
  pastLineOpacity: 0.42,
  upcomingLineOpacity: 0.56,
  coverBackdropOpacity: 0.68,
  coverGlowIntensity: 0.62,
  activeWordScale: 1.07,
  activePaddingX: 18,
  verticalFocusPct: 46,
  sidebarFontScale: 1.0,
  fullscreenCoverSize: 'standard' as const,
  showInstrumentalDots: true,
  autoHideControls: true,
  showHoverTimestamps: true,
  lookaheadPrewarm: true,
  gradientAngleDeg: 90,
  shadowColor: '#000000',
  shadowOffsetY: 4,
};

function stripPresetMeta(p: KaraokePreset): Omit<KaraokeConfig, 'presetId' | 'timingOffsetMs' | 'vocalPacingMultiplier'> {
  const { id: _id, name: _n, description: _d, custom: _c, ...rest } = p;
  void _id; void _n; void _d; void _c;
  return {
    ...EXTRA_KARAOKE_DEFAULTS,
    ...rest,
  };
}

const DEFAULT_STATE: KaraokeConfig = {
  presetId: DEFAULT_P.id,
  timingOffsetMs: 0,
  vocalPacingMultiplier: 1.0,
  ...stripPresetMeta(DEFAULT_P),
};

export const useKaraokeStore = create<KaraokeState>((set, get) => ({
  ...DEFAULT_STATE,
  customPresets: [],

  hydrate: async () => {
    const saved = await vaultApi.storage.read<{
      karaoke?: Partial<KaraokeConfig> & { customPresets?: KaraokePreset[] };
    }>('settings', {});
    if (saved.karaoke) {
      set({
        ...DEFAULT_STATE,
        ...saved.karaoke,
        vocalPacingMultiplier:
          typeof saved.karaoke.vocalPacingMultiplier === 'number'
            ? Math.max(0.75, Math.min(1.35, saved.karaoke.vocalPacingMultiplier))
            : DEFAULT_STATE.vocalPacingMultiplier,
        maxLineWidthPct:
          typeof saved.karaoke.maxLineWidthPct === 'number'
            ? saved.karaoke.maxLineWidthPct
            : DEFAULT_STATE.maxLineWidthPct,
        pastLineOpacity:
          typeof saved.karaoke.pastLineOpacity === 'number'
            ? saved.karaoke.pastLineOpacity
            : DEFAULT_STATE.pastLineOpacity,
        upcomingLineOpacity:
          typeof saved.karaoke.upcomingLineOpacity === 'number'
            ? saved.karaoke.upcomingLineOpacity
            : DEFAULT_STATE.upcomingLineOpacity,
        coverBackdropOpacity:
          typeof saved.karaoke.coverBackdropOpacity === 'number'
            ? saved.karaoke.coverBackdropOpacity
            : DEFAULT_STATE.coverBackdropOpacity,
        coverGlowIntensity:
          typeof saved.karaoke.coverGlowIntensity === 'number'
            ? saved.karaoke.coverGlowIntensity
            : DEFAULT_STATE.coverGlowIntensity,
        activeWordScale:
          typeof saved.karaoke.activeWordScale === 'number'
            ? saved.karaoke.activeWordScale
            : DEFAULT_STATE.activeWordScale,
        activePaddingX:
          typeof saved.karaoke.activePaddingX === 'number'
            ? saved.karaoke.activePaddingX
            : DEFAULT_STATE.activePaddingX,
        verticalFocusPct:
          typeof saved.karaoke.verticalFocusPct === 'number'
            ? saved.karaoke.verticalFocusPct
            : DEFAULT_STATE.verticalFocusPct,
        sidebarFontScale:
          typeof saved.karaoke.sidebarFontScale === 'number'
            ? saved.karaoke.sidebarFontScale
            : DEFAULT_STATE.sidebarFontScale,
        fullscreenCoverSize:
          saved.karaoke.fullscreenCoverSize === 'compact' ||
          saved.karaoke.fullscreenCoverSize === 'standard' ||
          saved.karaoke.fullscreenCoverSize === 'large'
            ? saved.karaoke.fullscreenCoverSize
            : DEFAULT_STATE.fullscreenCoverSize,
        backgroundStyle: saved.karaoke.backgroundStyle ?? DEFAULT_STATE.backgroundStyle,
        wordAnimationStyle: saved.karaoke.wordAnimationStyle ?? DEFAULT_STATE.wordAnimationStyle,
        activeCardStyle: saved.karaoke.activeCardStyle ?? DEFAULT_STATE.activeCardStyle,
        scrollSpringStiffness:
          typeof saved.karaoke.scrollSpringStiffness === 'number'
            ? saved.karaoke.scrollSpringStiffness
            : DEFAULT_STATE.scrollSpringStiffness,
        visibleLinesMode:
          saved.karaoke.visibleLinesMode === '3-line' ||
          saved.karaoke.visibleLinesMode === '5-line' ||
          saved.karaoke.visibleLinesMode === '7-line' ||
          saved.karaoke.visibleLinesMode === 'full'
            ? saved.karaoke.visibleLinesMode
            : DEFAULT_STATE.visibleLinesMode,
        alignment:
          saved.karaoke.alignment === 'left' ||
          saved.karaoke.alignment === 'right' ||
          saved.karaoke.alignment === 'center'
            ? saved.karaoke.alignment
            : DEFAULT_STATE.alignment,
        gradientAngleDeg:
          typeof saved.karaoke.gradientAngleDeg === 'number'
            ? Math.max(0, Math.min(360, saved.karaoke.gradientAngleDeg))
            : DEFAULT_STATE.gradientAngleDeg,
        shadowColor:
          typeof saved.karaoke.shadowColor === 'string' && saved.karaoke.shadowColor
            ? saved.karaoke.shadowColor
            : DEFAULT_STATE.shadowColor,
        shadowOffsetY:
          typeof saved.karaoke.shadowOffsetY === 'number'
            ? Math.max(-12, Math.min(20, saved.karaoke.shadowOffsetY))
            : DEFAULT_STATE.shadowOffsetY,
        customPresets: Array.isArray(saved.karaoke.customPresets) ? saved.karaoke.customPresets : [],
      });
    }
  },

  persist: async () => {
    const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
    const {
      hydrate: _h,
      persist: _p,
      applyPreset: _a,
      updateConfig: _u,
      saveCustomPreset: _s,
      deleteCustomPreset: _d,
      ...data
    } = get();
    void _h; void _p; void _a; void _u; void _s; void _d;
    await vaultApi.storage.write('settings', {
      ...prev,
      karaoke: data,
    });
  },

  applyPreset: (presetId) => {
    const p = [...KARAOKE_PRESETS, ...get().customPresets].find((x) => x.id === presetId);
    if (!p) return;
    set({
      presetId: p.id,
      ...stripPresetMeta(p),
    });
    void get().persist();
  },

  updateConfig: (patch) => {
    set({ ...patch });
    void get().persist();
  },

  saveCustomPreset: (name) => {
    const s = get();
    const preset: KaraokePreset = {
      id: makeId('kp'),
      name: name.trim() || `Custom Style ${s.customPresets.length + 1}`,
      description: 'Custom saved Karaoke Studio style.',
      custom: true,
      highlightEffect: s.highlightEffect,
      transitionEffect: s.transitionEffect,
      visualMode: s.visualMode,
      motionCurve: s.motionCurve,
      activeBadge: s.activeBadge,
      backgroundStyle: s.backgroundStyle,
      wordAnimationStyle: s.wordAnimationStyle,
      activeCardStyle: s.activeCardStyle,
      scrollSpringStiffness: s.scrollSpringStiffness,
      visibleLinesMode: s.visibleLinesMode,
      fontFamily: s.fontFamily,
      fontWeight: s.fontWeight,
      textTransform: s.textTransform,
      alignment: s.alignment,
      fontSizePx: s.fontSizePx,
      lineSpacing: s.lineSpacing,
      lineGapPx: s.lineGapPx,
      letterSpacingEm: s.letterSpacingEm,
      maxLineWidthPx: s.maxLineWidthPx,
      maxLineWidthPct: s.maxLineWidthPct,
      activeScale: s.activeScale,
      activeWordScale: s.activeWordScale,
      activePaddingX: s.activePaddingX,
      activeGlowPx: s.activeGlowPx,
      dropShadowPx: s.dropShadowPx,
      outlineStrokePx: s.outlineStrokePx,
      pillOpacity: s.pillOpacity,
      pillRadiusPx: s.pillRadiusPx,
      inactiveOpacity: s.inactiveOpacity,
      pastLineOpacity: s.pastLineOpacity,
      upcomingLineOpacity: s.upcomingLineOpacity,
      inactiveBlurPx: s.inactiveBlurPx,
      scrollVignette: s.scrollVignette,
      backdropBlurPx: s.backdropBlurPx,
      bgDimOpacity: s.bgDimOpacity,
      coverBackdropOpacity: s.coverBackdropOpacity,
      coverGlowIntensity: s.coverGlowIntensity,
      verticalFocusPct: s.verticalFocusPct,
      sidebarFontScale: s.sidebarFontScale,
      fullscreenCoverSize: s.fullscreenCoverSize,
      showInstrumentalDots: s.showInstrumentalDots,
      autoHideControls: s.autoHideControls,
      showHoverTimestamps: s.showHoverTimestamps,
      lookaheadPrewarm: s.lookaheadPrewarm,
      adaptiveColor: s.adaptiveColor,
      glowIntensity: s.glowIntensity,
      blurAmountPx: s.blurAmountPx,
      activeTextColor: s.activeTextColor,
      gradientEndColor: s.gradientEndColor,
      gradientAngleDeg: s.gradientAngleDeg,
      shadowColor: s.shadowColor,
      shadowOffsetY: s.shadowOffsetY,
      wordHighlightColor: s.wordHighlightColor,
      inactiveTextColor: s.inactiveTextColor,
      pillBgColor: s.pillBgColor,
      strokeColor: s.strokeColor,
      showSectionTags: s.showSectionTags,
      showTimestamps: s.showTimestamps,
      hideAdlibs: s.hideAdlibs,
    };
    set((prev) => ({ customPresets: [...prev.customPresets, preset], presetId: preset.id }));
    void get().persist();
    return preset;
  },

  deleteCustomPreset: (id) => {
    set((prev) => ({
      customPresets: prev.customPresets.filter((p) => p.id !== id),
      presetId: prev.presetId === id ? DEFAULT_P.id : prev.presetId,
    }));
    void get().persist();
  },
}));
