import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { THEME_PRESETS, LAYOUT_PRESETS, BASE_LAYOUT_DEFAULTS } from '../constants/themes';
import { DEFAULT_ADAPTIVE_PALETTE } from '../utils/colorExtractor';
import { makeId } from '../utils/format';
import type {
  AdaptivePalette,
  AnimatedBgConfig,
  AppLayoutConfig,
  CustomThemePreset,
  ScrollbarMode,
  SidebarLayout,
  ThemeTokens,
} from '../types';

interface ThemeState {
  presetId: string;
  adaptiveEnabled: boolean;
  customOverrides: Partial<ThemeTokens>;
  scrollbarMode: ScrollbarMode;
  sidebarLayout: SidebarLayout;
  layout: AppLayoutConfig;
  animatedBg: AnimatedBgConfig;
  adaptivePalette: AdaptivePalette;
  customThemePresets: CustomThemePreset[];

  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  selectPreset: (presetId: string) => void;
  setAdaptiveEnabled: (enabled: boolean) => void;
  setTokenOverride: <K extends keyof ThemeTokens>(key: K, value: ThemeTokens[K]) => void;
  resetOverrides: () => void;
  setScrollbarMode: (mode: ScrollbarMode) => void;
  setSidebarLayout: (layout: SidebarLayout) => void;
  applyLayoutPreset: (layoutPresetId: string) => void;
  setLayoutConfig: (patch: Partial<AppLayoutConfig>) => void;
  setAnimatedBg: (patch: Partial<AnimatedBgConfig>) => void;
  setAdaptivePalette: (palette: AdaptivePalette) => void;
  saveCustomThemePreset: (name: string) => CustomThemePreset;
  applyCustomThemePreset: (id: string) => void;
  deleteCustomThemePreset: (id: string) => void;
  exportThemeJson: () => string;
  importThemeJson: (raw: string) => { ok: boolean; error?: string };
  getEffectiveTokens: () => ThemeTokens;
}

const DEFAULT_PRESET = THEME_PRESETS[0]!;
const DEFAULT_LAYOUT: AppLayoutConfig = {
  ...BASE_LAYOUT_DEFAULTS,
  ...LAYOUT_PRESETS[0]!.config,
};

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixHex(baseHex: string, targetHex: string, weight: number): string {
  const w = Math.max(0, Math.min(1, weight));
  const a = hexToRgb(baseHex);
  const b = hexToRgb(targetHex);
  if (!a || !b) return w >= 0.5 ? targetHex : baseHex;
  const r = Math.round(a[0] + (b[0] - a[0]) * w);
  const g = Math.round(a[1] + (b[1] - a[1]) * w);
  const bl = Math.round(a[2] + (b[2] - a[2]) * w);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

const LEGACY_THEME_MAP: Record<string, string> = {
  'midnight-999': 'vault-obsidian-999',
  'nordic-slate': 'nordic-frosted-slate',
  'warm-vinyl': 'warm-analog-vinyl',
  'crimson-studio': 'crimson-velvet-studio',
  'glassmorphism-frosted': 'lnd-violet',
  'nordic-ice': 'outsiders-midnight',
  'cyber-neon': 'tokyo-midnight-neon',
  'editorial-minimal': 'monochrome-leica',
  'abyssal-purple': 'lnd-violet',
};

const LEGACY_LAYOUT_MAP: Record<string, string> = {
  'liquid-glass-prism': 'liquid-glass',
  'vault-studio': 'clean-dark',
  'minimalist-focus': 'classic-minimal',
  theater: 'spacious-glass',
  'vinyl-lounge-grid': 'spacious-glass',
  'archivist-crate': 'compact-studio',
  'editorial-gallery': 'liquid-glass',
};

export const useThemeStore = create<ThemeState>((set, get) => ({
  presetId: DEFAULT_PRESET.id,
  adaptiveEnabled: true,
  customOverrides: {},
  scrollbarMode: 'adaptive',
  sidebarLayout: 'expanded',
  layout: { ...DEFAULT_LAYOUT },
  animatedBg: {
    enabled: true,
    blurPx: 96,
    speed: 0.6,
    reactivity: 0.7,
    opacity: 0.34,
    colorSource: 'adaptive',
    customColors: ['#f59e0b', '#e11d48', '#38bdf8'],
  },
  adaptivePalette: DEFAULT_ADAPTIVE_PALETTE,
  customThemePresets: [],

  hydrate: async () => {
    const saved = await vaultApi.storage.read<{
      theme?: {
        presetId?: string;
        adaptiveEnabled?: boolean;
        customOverrides?: Partial<ThemeTokens>;
        scrollbarMode?: ScrollbarMode;
        sidebarLayout?: SidebarLayout;
        layout?: Partial<AppLayoutConfig>;
        animatedBg?: AnimatedBgConfig;
        customThemePresets?: CustomThemePreset[];
      };
    }>('settings', {});
    const t = saved.theme;
    if (!t) return;
    const mappedId = t.presetId ? (LEGACY_THEME_MAP[t.presetId] ?? t.presetId) : DEFAULT_PRESET.id;
    const preset = THEME_PRESETS.find((p) => p.id === mappedId) ?? DEFAULT_PRESET;
    const rawLayout = t.layout;
    const wasLegacyLayout = Boolean(rawLayout?.layoutPresetId && LEGACY_LAYOUT_MAP[rawLayout.layoutPresetId]);
    const mappedLayoutId = rawLayout?.layoutPresetId
      ? (LEGACY_LAYOUT_MAP[rawLayout.layoutPresetId] ?? rawLayout.layoutPresetId)
      : DEFAULT_LAYOUT.layoutPresetId;
    const nextLayout: AppLayoutConfig = rawLayout
      ? {
          ...DEFAULT_LAYOUT,
          ...rawLayout,
          layoutPresetId: mappedLayoutId,
          // Reset old broken left-panel presets so returning users immediately get the clean right-hand layout
          lyricsPanelPosition:
            wasLegacyLayout && rawLayout.lyricsPanelPosition === 'left'
              ? 'right'
              : (rawLayout.lyricsPanelPosition ?? DEFAULT_LAYOUT.lyricsPanelPosition),
        }
      : { ...DEFAULT_LAYOUT };
    set({
      presetId: preset.id,
      adaptiveEnabled: typeof t.adaptiveEnabled === 'boolean' ? t.adaptiveEnabled : preset.adaptive,
      customOverrides: t.customOverrides ?? {},
      scrollbarMode: t.scrollbarMode ?? preset.scrollbarMode ?? 'adaptive',
      sidebarLayout: t.sidebarLayout ?? 'expanded',
      layout: nextLayout,
      animatedBg: t.animatedBg ? { ...get().animatedBg, ...t.animatedBg } : get().animatedBg,
      customThemePresets: Array.isArray(t.customThemePresets) ? t.customThemePresets : [],
    });
  },

  persist: async () => {
    const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
    const {
      presetId,
      adaptiveEnabled,
      customOverrides,
      scrollbarMode,
      sidebarLayout,
      layout,
      animatedBg,
      customThemePresets,
    } = get();
    await vaultApi.storage.write('settings', {
      ...prev,
      theme: {
        presetId,
        adaptiveEnabled,
        customOverrides,
        scrollbarMode,
        sidebarLayout,
        layout,
        animatedBg,
        customThemePresets,
      },
    });
  },

  selectPreset: (presetId) => {
    const preset = THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    set((s) => ({
      presetId: preset.id,
      adaptiveEnabled: preset.adaptive,
      customOverrides: {},
      scrollbarMode: preset.scrollbarMode ?? s.scrollbarMode,
      layout: preset.layoutDefaults
        ? { ...s.layout, ...preset.layoutDefaults, layoutPresetId: 'custom' }
        : s.layout,
    }));
    void get().persist();
  },

  setAdaptiveEnabled: (adaptiveEnabled) => {
    set({ adaptiveEnabled });
    void get().persist();
  },

  setTokenOverride: (key, value) => {
    set((s) => ({
      customOverrides: { ...s.customOverrides, [key]: value },
    }));
    void get().persist();
  },

  resetOverrides: () => {
    set({ customOverrides: {} });
    void get().persist();
  },

  setScrollbarMode: (scrollbarMode) => {
    set({ scrollbarMode });
    void get().persist();
  },

  setSidebarLayout: (sidebarLayout) => {
    set((s) => ({
      sidebarLayout,
      layout: {
        ...s.layout,
        sidebarWidth: sidebarLayout === 'compact' ? 'compact' : s.layout.sidebarWidth === 'compact' || s.layout.sidebarWidth === 'hidden' ? 'standard' : s.layout.sidebarWidth,
      },
    }));
    void get().persist();
  },

  applyLayoutPreset: (layoutPresetId) => {
    const p = LAYOUT_PRESETS.find((x) => x.id === layoutPresetId);
    if (!p) return;
    set((s) => ({
      presetId: p.themePresetId,
      adaptiveEnabled: p.adaptiveEnabled,
      scrollbarMode: p.scrollbarMode,
      customOverrides: {},
      sidebarLayout: p.config.sidebarWidth === 'compact' ? 'compact' : 'expanded',
      layout: { ...BASE_LAYOUT_DEFAULTS, ...p.config },
      animatedBg: { ...s.animatedBg, opacity: p.animatedBgOpacity },
    }));
    void get().persist();
  },

  setLayoutConfig: (patch) => {
    set((s) => {
      const nextOverrides = { ...s.customOverrides };
      if (patch.cornerStyle !== undefined) {
        delete nextOverrides.radiusPx;
      }
      const nextLayout: AppLayoutConfig = {
        ...s.layout,
        ...patch,
        layoutPresetId: patch.layoutPresetId ?? 'custom',
      };
      if (patch.sidebarWidth === 'wide' && patch.sidebarPx === undefined) {
        nextLayout.sidebarPx = 296;
      } else if (patch.sidebarWidth === 'standard' && patch.sidebarPx === undefined && s.layout.sidebarWidth === 'wide') {
        nextLayout.sidebarPx = 236;
      } else if (patch.sidebarPx !== undefined && s.layout.sidebarWidth === 'wide') {
        nextLayout.sidebarWidth = 'standard';
      }
      return {
        customOverrides: nextOverrides,
        sidebarLayout:
          patch.sidebarWidth === 'compact'
            ? 'compact'
            : patch.sidebarWidth === 'standard' || patch.sidebarWidth === 'wide'
              ? (s.sidebarLayout === 'floating' ? 'floating' : 'expanded')
              : s.sidebarLayout,
        layout: nextLayout,
      };
    });
    void get().persist();
  },

  setAnimatedBg: (patch) => {
    set((s) => ({ animatedBg: { ...s.animatedBg, ...patch } }));
    void get().persist();
  },

  setAdaptivePalette: (adaptivePalette) => set({ adaptivePalette }),

  saveCustomThemePreset: (name) => {
    const s = get();
    const preset: CustomThemePreset = {
      id: makeId('tp'),
      name: name.trim() || `Custom Theme ${s.customThemePresets.length + 1}`,
      presetId: s.presetId,
      adaptiveEnabled: s.adaptiveEnabled,
      customOverrides: { ...s.customOverrides },
      scrollbarMode: s.scrollbarMode,
      layout: { ...s.layout },
      animatedBg: { ...s.animatedBg },
    };
    set((prev) => ({ customThemePresets: [...prev.customThemePresets, preset] }));
    void get().persist();
    return preset;
  },

  applyCustomThemePreset: (id) => {
    const p = get().customThemePresets.find((x) => x.id === id);
    if (!p) return;
    set({
      presetId: p.presetId,
      adaptiveEnabled: p.adaptiveEnabled,
      customOverrides: { ...p.customOverrides },
      scrollbarMode: p.scrollbarMode,
      layout: { ...DEFAULT_LAYOUT, ...p.layout },
      animatedBg: { ...get().animatedBg, ...p.animatedBg },
    });
    void get().persist();
  },

  deleteCustomThemePreset: (id) => {
    set((prev) => ({
      customThemePresets: prev.customThemePresets.filter((p) => p.id !== id),
    }));
    void get().persist();
  },

  exportThemeJson: () => {
    const s = get();
    return JSON.stringify(
      {
        version: 2,
        app: '999-vault-linux',
        presetId: s.presetId,
        adaptiveEnabled: s.adaptiveEnabled,
        customOverrides: s.customOverrides,
        scrollbarMode: s.scrollbarMode,
        layout: s.layout,
        animatedBg: s.animatedBg,
      },
      null,
      2
    );
  },

  importThemeJson: (raw) => {
    try {
      const parsed = JSON.parse(raw) as Partial<CustomThemePreset>;
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: 'Invalid JSON object.' };
      }
      const preset = THEME_PRESETS.find((p) => p.id === parsed.presetId) ?? DEFAULT_PRESET;
      set({
        presetId: preset.id,
        adaptiveEnabled:
          typeof parsed.adaptiveEnabled === 'boolean' ? parsed.adaptiveEnabled : get().adaptiveEnabled,
        customOverrides:
          parsed.customOverrides && typeof parsed.customOverrides === 'object'
            ? parsed.customOverrides
            : {},
        scrollbarMode:
          parsed.scrollbarMode === 'gray' ||
          parsed.scrollbarMode === 'adaptive' ||
          parsed.scrollbarMode === 'custom'
            ? parsed.scrollbarMode
            : get().scrollbarMode,
        layout:
          parsed.layout && typeof parsed.layout === 'object'
            ? { ...DEFAULT_LAYOUT, ...parsed.layout }
            : get().layout,
        animatedBg:
          parsed.animatedBg && typeof parsed.animatedBg === 'object'
            ? { ...get().animatedBg, ...parsed.animatedBg }
            : get().animatedBg,
      });
      void get().persist();
      return { ok: true };
    } catch {
      return { ok: false, error: 'Could not parse theme JSON.' };
    }
  },

  getEffectiveTokens: () => {
    const { presetId, customOverrides, adaptiveEnabled, adaptivePalette, layout } = get();
    const preset = THEME_PRESETS.find((p) => p.id === presetId) ?? DEFAULT_PRESET;
    const base: ThemeTokens = { ...preset.tokens, ...customOverrides };
    const intensity = Math.max(0, Math.min(1, layout.adaptiveIntensity ?? 0.85));
    if (adaptiveEnabled && !customOverrides.accent) {
      base.accent = mixHex(preset.tokens.accent, adaptivePalette.vibrant, intensity);
    }
    if (adaptiveEnabled && !customOverrides.accentSecondary) {
      base.accentSecondary = mixHex(preset.tokens.accentSecondary, adaptivePalette.dominant, intensity);
    }
    return base;
  },
}));
