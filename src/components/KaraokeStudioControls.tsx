import React, { useState } from 'react';
import { Flame, Plus, X } from 'lucide-react';
import { useKaraokeStore } from '../stores/useKaraokeStore';
import { useThemeStore } from '../stores/useThemeStore';
import { useUIStore } from '../stores/useUIStore';
import { KARAOKE_PRESETS } from '../constants/karaokePresets';
import { KARAOKE_FONT_OPTIONS } from '../constants/themes';
import { PLAYER_DOCK_OPTIONS, SCRUBBER_OPTIONS } from '../utils/dockStyles';
import type {
  AppLayoutConfig,
  KaraokeActiveBadge,
  KaraokeActiveCardStyle,
  KaraokeBackgroundStyle,
  KaraokeHighlightEffect,
  KaraokeMotionCurve,
  KaraokeTransitionEffect,
  KaraokeVisibleLinesMode,
  KaraokeVisualMode,
  KaraokeWordAnimation,
} from '../types';

interface KaraokeStudioControlsProps {
  compact?: boolean;
  showLivePreview?: boolean;
}

export const KaraokeStudioControls: React.FC<KaraokeStudioControlsProps> = ({
  compact = false,
  showLivePreview = false,
}) => {
  const karaoke = useKaraokeStore();
  const playerDockStyle = useThemeStore((s) => s.layout.playerDockStyle);
  const scrubberStyle = useThemeStore((s) => s.layout.scrubberStyle);
  const setLayoutConfig = useThemeStore((s) => s.setLayoutConfig);
  const pushToast = useUIStore((s) => s.pushToast);
  const [customStyleName, setCustomStyleName] = useState('');

  const allPresets = [...KARAOKE_PRESETS, ...karaoke.customPresets];
  const activeHexColor = karaoke.adaptiveColor ? 'var(--karaoke-accent)' : karaoke.activeTextColor;
  const wordHexColor = karaoke.adaptiveColor ? 'var(--karaoke-accent)' : karaoke.wordHighlightColor;
  const pillAlphaHex = Math.round(karaoke.pillOpacity * 255)
    .toString(16)
    .padStart(2, '0');
  const pillBg =
    karaoke.pillOpacity > 0
      ? karaoke.adaptiveColor
        ? `color-mix(in srgb, var(--karaoke-accent) ${Math.round(karaoke.pillOpacity * 100)}%, transparent)`
        : `${karaoke.pillBgColor}${pillAlphaHex}`
      : 'transparent';

  return (
    <div className={`@container ${compact ? 'space-y-4' : 'space-y-5'}`}>
      {/* Optional Live Studio Preview Banner */}
      {showLivePreview && (
        <section
          className="rounded-3xl border border-white/10 p-8 overflow-hidden relative"
          style={{
            background: `radial-gradient(circle at 30% 40%, var(--karaoke-glow) 0%, rgba(8,9,14,${karaoke.bgDimOpacity}) 65%, rgba(5,6,10,0.96) 100%)`,
          }}
        >
          <div className="absolute top-3 right-4 text-[10px] font-mono uppercase tracking-widest text-white/40">
            Live Studio Preview
          </div>
          <div
            className={`mx-auto flex flex-col ${
              karaoke.alignment === 'left'
                ? 'items-start text-left'
                : karaoke.alignment === 'right'
                  ? 'items-end text-right'
                  : 'items-center text-center'
            }`}
            style={{
              maxWidth: `${karaoke.maxLineWidthPct}%`,
              gap: `${Math.min(20, Math.round(karaoke.lineGapPx * 0.65))}px`,
              fontFamily: karaoke.fontFamily,
            }}
          >
            {karaoke.showSectionTags && (
              <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-white/45">
                Chorus
              </span>
            )}
            <div
              className="lyric-balance"
              style={{
                fontSize: `${Math.max(16, Math.round(karaoke.fontSizePx * 0.58))}px`,
                lineHeight: karaoke.lineSpacing,
                letterSpacing: `${karaoke.letterSpacingEm}em`,
                textTransform: karaoke.textTransform,
                fontWeight: karaoke.fontWeight,
                color: karaoke.inactiveTextColor,
                opacity: karaoke.inactiveOpacity,
                filter: karaoke.inactiveBlurPx > 0 ? `blur(${Math.min(4, karaoke.inactiveBlurPx).toFixed(1)}px)` : undefined,
              }}
            >
              I still see your shadows in my room
            </div>
            <div
              className="inline-flex items-center gap-2.5 px-4 py-1.5 lyric-balance lyric-line-gpu"
              style={{
                fontSize: `${Math.max(18, Math.round(karaoke.fontSizePx * 0.68))}px`,
                lineHeight: karaoke.lineSpacing,
                letterSpacing: `${karaoke.letterSpacingEm}em`,
                textTransform: karaoke.textTransform,
                fontWeight: karaoke.fontWeight,
                transform: `scale(${karaoke.activeScale.toFixed(2)})`,
                borderRadius: `${karaoke.pillRadiusPx}px`,
                background: pillBg,
                color: activeHexColor,
                WebkitTextStroke:
                  karaoke.outlineStrokePx > 0
                    ? `${karaoke.outlineStrokePx}px ${karaoke.strokeColor}`
                    : undefined,
                textShadow: [
                  karaoke.activeGlowPx > 0 ? `0 0 ${karaoke.activeGlowPx}px var(--karaoke-glow)` : '',
                  karaoke.dropShadowPx > 0
                    ? `0 ${karaoke.shadowOffsetY ?? 4}px ${karaoke.dropShadowPx}px ${karaoke.shadowColor || '#000000'}`
                    : '',
                ]
                  .filter(Boolean)
                  .join(', ') || undefined,
              }}
            >
              {karaoke.activeBadge === 'glow-bar' && (
                <span
                  className="w-1 self-stretch min-h-[1.2em] rounded-full shrink-0"
                  style={{ background: wordHexColor, boxShadow: '0 0 12px var(--karaoke-glow)' }}
                />
              )}
              {karaoke.activeBadge === 'flame' && (
                <Flame size={18} className="text-orange-400 shrink-0" fill="currentColor" />
              )}
              {karaoke.activeBadge === 'dot' && (
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ background: wordHexColor, boxShadow: '0 0 10px var(--karaoke-glow)' }}
                />
              )}
              <span>
                {karaoke.hideAdlibs
                  ? "Can't take back the love that I gave you"
                  : "Can't take back the love (yeah) that I gave you"}
              </span>
              {karaoke.showTimestamps && (
                <span className="text-[11px] font-mono text-white/40 font-normal ml-1">0:24</span>
              )}
            </div>
            <div
              className="lyric-balance"
              style={{
                fontSize: `${Math.max(16, Math.round(karaoke.fontSizePx * 0.58))}px`,
                lineHeight: karaoke.lineSpacing,
                letterSpacing: `${karaoke.letterSpacingEm}em`,
                textTransform: karaoke.textTransform,
                fontWeight: karaoke.fontWeight,
                color: karaoke.inactiveTextColor,
                opacity: karaoke.inactiveOpacity,
                filter: karaoke.inactiveBlurPx > 0 ? `blur(${Math.min(4, karaoke.inactiveBlurPx).toFixed(1)}px)` : undefined,
              }}
            >
              It&apos;s to the point where I love and I hate you
            </div>
          </div>
        </section>
      )}

      {/* Presets & Save Custom Style */}
      <section className={`${compact ? 'space-y-3' : 'vault-glass rounded-2xl border p-6 space-y-4'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h3 className={`${compact ? 'text-[11px] uppercase tracking-[0.14em] text-white/60' : 'text-lg text-white'} font-bold`}>
            Presets ({allPresets.length})
          </h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const p = karaoke.saveCustomPreset(customStyleName);
              setCustomStyleName('');
              pushToast('Saved custom Karaoke style', p.name, 'success');
            }}
            className="w-full @lg:w-auto flex items-center gap-2"
          >
            <input
              type="text"
              value={customStyleName}
              onChange={(e) => setCustomStyleName(e.target.value)}
              placeholder="Custom style name..."
              className="min-w-0 flex-1 @lg:w-44 px-3 py-1.5 rounded-xl bg-white/[0.05] border border-[var(--border-subtle)] text-xs text-white placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
              style={{ background: 'var(--accent-btn-bg)', color: 'var(--accent-btn-color)' }}
            >
              <Plus size={13} /> Save Custom Style
            </button>
          </form>
        </div>

        <div className={`grid gap-2.5 ${compact ? 'grid-cols-2' : 'grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3'}`}>
          {allPresets.map((p) => (
            <div
              key={p.id}
              onClick={() => karaoke.applyPreset(p.id)}
              className={`relative rounded-2xl border text-left transition cursor-pointer ${
                compact ? 'p-2.5' : 'p-3.5'
              } ${
                karaoke.presetId === p.id
                  ? 'ring-1 border-[var(--accent)] bg-white/[0.09]'
                  : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className={`${compact ? 'text-[11px]' : 'text-xs'} font-bold text-white leading-tight`}>
                  {p.name}
                </div>
                {p.custom && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      karaoke.deleteCustomPreset(p.id);
                    }}
                    className="p-0.5 rounded text-[var(--text-muted)] hover:text-rose-400 shrink-0"
                    title="Delete custom style"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              {!compact && (
                <div className="text-[11px] text-[var(--text-muted)] mt-1 line-clamp-2">
                  {p.description}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Typography & Geometry */}
      <section className={`${compact ? 'space-y-3 pt-3 border-t border-white/[0.08]' : 'vault-glass rounded-2xl border p-6 space-y-4'}`}>
        <h3 className={`${compact ? 'text-[11px] uppercase tracking-[0.14em] text-white/60' : 'text-sm text-white'} font-bold`}>
          Typography &amp; Geometry
        </h3>
        <div className={`grid gap-3 ${compact ? 'grid-cols-2' : 'grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-4'}`}>
          <div className={compact ? 'col-span-2' : ''}>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Font Family</label>
            <select
              value={karaoke.fontFamily}
              onChange={(e) => karaoke.updateConfig({ fontFamily: e.target.value })}
              className="w-full px-3 py-2 rounded-xl vault-input text-xs"
            >
              {KARAOKE_FONT_OPTIONS.map((f) => (
                <option key={f.id} value={f.value}>{f.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Font Weight</label>
            <select
              value={karaoke.fontWeight}
              onChange={(e) => karaoke.updateConfig({ fontWeight: parseInt(e.target.value, 10) })}
              className="w-full px-3 py-2 rounded-xl vault-input text-xs"
            >
              {[300, 400, 500, 600, 700, 800, 900].map((w) => (
                <option key={w} value={w}>{w}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Text Transform</label>
            <select
              value={karaoke.textTransform}
              onChange={(e) => karaoke.updateConfig({ textTransform: e.target.value as 'none' | 'uppercase' | 'lowercase' })}
              className="w-full px-3 py-2 rounded-xl vault-input text-xs"
            >
              <option value="none">None</option>
              <option value="uppercase">UPPERCASE</option>
              <option value="lowercase">lowercase</option>
            </select>
          </div>
          <div className={compact ? 'col-span-2' : ''}>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Alignment</label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.04] border border-[var(--border-subtle)]">
              {(['left', 'center', 'right'] as const).map((al) => (
                <button
                  key={al}
                  type="button"
                  onClick={() => karaoke.updateConfig({ alignment: al })}
                  className={`py-1 rounded-lg text-[11px] font-semibold capitalize transition ${
                    (karaoke.alignment ?? 'center') === al
                      ? 'bg-white text-black'
                      : 'text-[var(--text-muted)] hover:text-white'
                  }`}
                >
                  {al}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={`grid gap-3 pt-1 ${compact ? 'grid-cols-1' : 'grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3'}`}>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Font Size</span><span className="font-mono">{karaoke.fontSizePx}px</span></div>
            <input type="range" min={18} max={56} step={1} value={karaoke.fontSizePx} onChange={(e) => karaoke.updateConfig({ fontSizePx: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Line Height</span><span className="font-mono">{karaoke.lineSpacing.toFixed(2)}</span></div>
            <input type="range" min={1.1} max={2.1} step={0.04} value={karaoke.lineSpacing} onChange={(e) => karaoke.updateConfig({ lineSpacing: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Gap Between Lines</span><span className="font-mono">{karaoke.lineGapPx}px</span></div>
            <input type="range" min={8} max={56} step={1} value={karaoke.lineGapPx} onChange={(e) => karaoke.updateConfig({ lineGapPx: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Letter Spacing</span><span className="font-mono">{karaoke.letterSpacingEm.toFixed(3)}em</span></div>
            <input type="range" min={-0.05} max={0.15} step={0.005} value={karaoke.letterSpacingEm} onChange={(e) => karaoke.updateConfig({ letterSpacingEm: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Max Line Width</span><span className="font-mono">{karaoke.maxLineWidthPct}%</span></div>
            <input type="range" min={50} max={100} step={2} value={karaoke.maxLineWidthPct} onChange={(e) => karaoke.updateConfig({ maxLineWidthPct: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Visible Line Density</label>
            <select
              value={karaoke.visibleLinesMode ?? '5-line'}
              onChange={(e) => karaoke.updateConfig({ visibleLinesMode: e.target.value as KaraokeVisibleLinesMode })}
              className="w-full px-3 py-2 rounded-xl vault-input text-xs"
            >
              <option value="3-line">3-Line Cinema Focus</option>
              <option value="5-line">5-Line Balanced</option>
              <option value="7-line">7-Line Wide Focus</option>
              <option value="full">Full Scroll List</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Fullscreen Cover Size</label>
            <select
              value={karaoke.fullscreenCoverSize ?? 'standard'}
              onChange={(e) => karaoke.updateConfig({ fullscreenCoverSize: e.target.value as 'compact' | 'standard' | 'large' })}
              className="w-full px-3 py-2 rounded-xl vault-input text-xs"
            >
              <option value="compact">Compact (240px)</option>
              <option value="standard">Balanced (310px)</option>
              <option value="large">Large Showcase (380px)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Visual Effects & Motion */}
      <section className={`${compact ? 'space-y-3 pt-3 border-t border-white/[0.08]' : 'vault-glass rounded-2xl border p-6 space-y-4'}`}>
        <h3 className={`${compact ? 'text-[11px] uppercase tracking-[0.14em] text-white/60' : 'text-sm text-white'} font-bold`}>
          Visual Effects &amp; Motion
        </h3>
        <div className={`grid gap-3 ${compact ? 'grid-cols-2' : 'grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-4'}`}>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Visual Mode</label>
            <select value={karaoke.visualMode} onChange={(e) => karaoke.updateConfig({ visualMode: e.target.value as KaraokeVisualMode })} className="w-full px-2.5 py-2 rounded-xl vault-input text-xs">
              <option value="verse">Verse</option>
              <option value="word">Word</option>
              <option value="pop">Pop</option>
              <option value="letter">Letter</option>
              <option value="fill">Fill</option>
              <option value="spotlight">Spotlight</option>
              <option value="bounce">Bounce</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Highlight Effect</label>
            <select value={karaoke.highlightEffect} onChange={(e) => karaoke.updateConfig({ highlightEffect: e.target.value as KaraokeHighlightEffect })} className="w-full px-2.5 py-2 rounded-xl vault-input text-xs">
              <option value="gradient-wipe">Gradient Wipe</option>
              <option value="neon-glow">Neon Glow</option>
              <option value="scale-pop">Scale Pop</option>
              <option value="bold-lift">Bold Lift</option>
              <option value="underline-sweep">Underline Sweep</option>
              <option value="soft-halo">Soft Halo</option>
              <option value="chromatic-shine">Chromatic Shine</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Line Transition</label>
            <select value={karaoke.transitionEffect} onChange={(e) => karaoke.updateConfig({ transitionEffect: e.target.value as KaraokeTransitionEffect })} className="w-full px-2.5 py-2 rounded-xl vault-input text-xs">
              <option value="spring-slide">Spring Slide</option>
              <option value="cross-fade">Cross-Fade</option>
              <option value="depth-blur">Depth-Blur</option>
              <option value="kinetic-zoom">Kinetic Zoom</option>
              <option value="smooth-drift">Smooth Drift</option>
              <option value="snappy-cut">Snappy Cut</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Motion Curve</label>
            <select value={karaoke.motionCurve} onChange={(e) => karaoke.updateConfig({ motionCurve: e.target.value as KaraokeMotionCurve })} className="w-full px-2.5 py-2 rounded-xl vault-input text-xs">
              <option value="smooth">Smooth</option>
              <option value="spring">Spring</option>
              <option value="heartbeat">Bass Heartbeat</option>
              <option value="elastic">Elastic</option>
              <option value="linear">Linear</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Background Style</label>
            <select
              value={karaoke.backgroundStyle}
              onChange={(e) => karaoke.updateConfig({ backgroundStyle: e.target.value as KaraokeBackgroundStyle })}
              className="w-full px-2.5 py-2 rounded-xl vault-input text-xs"
            >
              <option value="cover-orbs">Cover + Ambient Orbs</option>
              <option value="blurred-cover">Adaptive Blurred Cover</option>
              <option value="audio-orbs">Audio-Reactive Orbs</option>
              <option value="audio-waveform">Live Audio Waveform</option>
              <option value="floating-particles">Floating Particles</option>
              <option value="bass-pulse-rings">Bass Pulse Rings</option>
              <option value="dynamic-aura">Dynamic Era Aura</option>
              <option value="vinyl-spotlight">Vinyl Spotlight</option>
              <option value="gradient-mesh">Gradient Mesh</option>
              <option value="solid-obsidian">Solid Obsidian</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Word Animation</label>
            <select
              value={karaoke.wordAnimationStyle}
              onChange={(e) => karaoke.updateConfig({ wordAnimationStyle: e.target.value as KaraokeWordAnimation })}
              className="w-full px-2.5 py-2 rounded-xl vault-input text-xs"
            >
              <option value="color-fill">Color Fill</option>
              <option value="glow-lift">Glow Lift</option>
              <option value="scale-pop">Scale Pop</option>
              <option value="underline-sweep">Underline Sweep</option>
              <option value="gradient-shift">Gradient Shift</option>
              <option value="soft-float">Soft Float</option>
              <option value="bright-pulse">Bright Pulse</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Active Card Style</label>
            <select
              value={karaoke.activeCardStyle}
              onChange={(e) => karaoke.updateConfig({ activeCardStyle: e.target.value as KaraokeActiveCardStyle })}
              className="w-full px-2.5 py-2 rounded-xl vault-input text-xs"
            >
              <option value="none">None</option>
              <option value="subtle-glass">Subtle Glass</option>
              <option value="frosted-pill">Frosted Pill</option>
              <option value="gradient-glass">Gradient Glass</option>
              <option value="hairline-frame">Hairline Frame</option>
              <option value="left-accent-bar">Left Accent Bar</option>
              <option value="neon-outline">Neon Outline</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Active Line Badge</label>
            <select value={karaoke.activeBadge} onChange={(e) => karaoke.updateConfig({ activeBadge: e.target.value as KaraokeActiveBadge })} className="w-full px-2.5 py-2 rounded-xl vault-input text-xs">
              <option value="none">None</option>
              <option value="flame">Flame</option>
              <option value="dot">Dot</option>
              <option value="glow-bar">Glow Bar</option>
              <option value="eq-bars">EQ Bars</option>
              <option value="sparkle">Sparkle</option>
            </select>
          </div>
        </div>

        <div className={`grid gap-3 pt-1 ${compact ? 'grid-cols-1' : 'grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3'}`}>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span>Word Sweep Pacing</span>
              <span className="font-mono">
                {karaoke.vocalPacingMultiplier.toFixed(2)}x{' '}
                {karaoke.vocalPacingMultiplier <= 0.85
                  ? 'Tight'
                  : karaoke.vocalPacingMultiplier >= 1.2
                    ? 'Relaxed'
                    : 'Natural'}
              </span>
            </div>
            <input type="range" min={0.75} max={1.35} step={0.01} value={karaoke.vocalPacingMultiplier} onChange={(e) => karaoke.updateConfig({ vocalPacingMultiplier: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Scroll Spring Stiffness</span><span className="font-mono">{karaoke.scrollSpringStiffness.toFixed(2)}</span></div>
            <input type="range" min={0.06} max={0.28} step={0.01} value={karaoke.scrollSpringStiffness} onChange={(e) => karaoke.updateConfig({ scrollSpringStiffness: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Active Line Scale</span><span className="font-mono">{karaoke.activeScale.toFixed(2)}x</span></div>
            <input type="range" min={1} max={1.2} step={0.01} value={karaoke.activeScale} onChange={(e) => karaoke.updateConfig({ activeScale: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Active Word Pop Scale</span><span className="font-mono">{(karaoke.activeWordScale ?? 1.09).toFixed(2)}x</span></div>
            <input type="range" min={1.0} max={1.2} step={0.01} value={karaoke.activeWordScale ?? 1.09} onChange={(e) => karaoke.updateConfig({ activeWordScale: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Active Glow</span><span className="font-mono">{karaoke.activeGlowPx}px</span></div>
            <input type="range" min={0} max={40} step={1} value={karaoke.activeGlowPx} onChange={(e) => karaoke.updateConfig({ activeGlowPx: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Drop Shadow Depth</span><span className="font-mono tabular-nums">{karaoke.dropShadowPx}px</span></div>
            <input type="range" min={0} max={28} step={1} value={karaoke.dropShadowPx} onChange={(e) => karaoke.updateConfig({ dropShadowPx: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Shadow Offset Y</span><span className="font-mono tabular-nums">{karaoke.shadowOffsetY ?? 4}px</span></div>
            <input type="range" min={-12} max={20} step={1} value={karaoke.shadowOffsetY ?? 4} onChange={(e) => karaoke.updateConfig({ shadowOffsetY: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Gradient Angle</span><span className="font-mono tabular-nums">{karaoke.gradientAngleDeg ?? 90}°</span></div>
            <input type="range" min={0} max={360} step={5} value={karaoke.gradientAngleDeg ?? 90} onChange={(e) => karaoke.updateConfig({ gradientAngleDeg: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Outline Stroke</span><span className="font-mono tabular-nums">{karaoke.outlineStrokePx}px</span></div>
            <input type="range" min={0} max={3} step={0.5} value={karaoke.outlineStrokePx} onChange={(e) => karaoke.updateConfig({ outlineStrokePx: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Active Pill Opacity</span><span className="font-mono">{Math.round(karaoke.pillOpacity * 100)}%</span></div>
            <input type="range" min={0} max={1} step={0.02} value={karaoke.pillOpacity} onChange={(e) => karaoke.updateConfig({ pillOpacity: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Active Pill Radius</span><span className="font-mono">{karaoke.pillRadiusPx}px</span></div>
            <input type="range" min={0} max={32} step={1} value={karaoke.pillRadiusPx} onChange={(e) => karaoke.updateConfig({ pillRadiusPx: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Active Horizontal Padding</span><span className="font-mono">{karaoke.activePaddingX ?? 18}px</span></div>
            <input type="range" min={4} max={36} step={1} value={karaoke.activePaddingX ?? 18} onChange={(e) => karaoke.updateConfig({ activePaddingX: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Vertical Focus Position</span><span className="font-mono">{karaoke.verticalFocusPct ?? 46}%</span></div>
            <input type="range" min={30} max={65} step={1} value={karaoke.verticalFocusPct ?? 46} onChange={(e) => karaoke.updateConfig({ verticalFocusPct: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Sidebar Font Scale</span><span className="font-mono">{Math.round((karaoke.sidebarFontScale ?? 1.0) * 100)}%</span></div>
            <input type="range" min={0.75} max={1.35} step={0.05} value={karaoke.sidebarFontScale ?? 1.0} onChange={(e) => karaoke.updateConfig({ sidebarFontScale: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
        </div>
      </section>

      {/* Colors, Depth & Backdrop */}
      <section className={`${compact ? 'space-y-3 pt-3 border-t border-white/[0.08]' : 'vault-glass rounded-2xl border p-6 space-y-4'}`}>
        <h3 className={`${compact ? 'text-[11px] uppercase tracking-[0.14em] text-white/60' : 'text-sm text-white'} font-bold`}>
          Colors, Depth &amp; Backdrop
        </h3>

        <div className="flex items-center justify-between gap-3 py-2 px-3.5 rounded-xl bg-white/[0.04]">
          <div>
            <div className="text-xs font-semibold text-white">Adaptive Color Mode</div>
            {!compact && (
              <div className="text-[11px] text-[var(--text-muted)]">
                Automatically pulls active highlight &amp; aura colors from cover art.
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => karaoke.updateConfig({ adaptiveColor: !karaoke.adaptiveColor })}
            className={`w-10 h-5 rounded-full relative transition shrink-0 ${karaoke.adaptiveColor ? '' : 'bg-white/20'}`}
            style={karaoke.adaptiveColor ? { background: 'var(--accent)' } : undefined}
          >
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${karaoke.adaptiveColor ? 'left-[22px]' : 'left-0.5'}`} />
          </button>
        </div>

        <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3'}`}>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Past Line Opacity</span><span className="font-mono">{Math.round((karaoke.pastLineOpacity ?? 0.42) * 100)}%</span></div>
            <input type="range" min={0.12} max={0.85} step={0.02} value={karaoke.pastLineOpacity ?? 0.42} onChange={(e) => karaoke.updateConfig({ pastLineOpacity: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Upcoming Line Opacity</span><span className="font-mono">{Math.round((karaoke.upcomingLineOpacity ?? 0.56) * 100)}%</span></div>
            <input type="range" min={0.18} max={0.9} step={0.02} value={karaoke.upcomingLineOpacity ?? 0.56} onChange={(e) => karaoke.updateConfig({ upcomingLineOpacity: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Inactive Depth Blur</span><span className="font-mono">{karaoke.inactiveBlurPx.toFixed(1)}px</span></div>
            <input type="range" min={0} max={6} step={0.2} value={karaoke.inactiveBlurPx} onChange={(e) => karaoke.updateConfig({ inactiveBlurPx: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Backdrop Blur</span><span className="font-mono">{karaoke.backdropBlurPx}px</span></div>
            <input type="range" min={20} max={140} step={4} value={karaoke.backdropBlurPx} onChange={(e) => karaoke.updateConfig({ backdropBlurPx: parseInt(e.target.value, 10) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Background Dim Tint</span><span className="font-mono">{Math.round(karaoke.bgDimOpacity * 100)}%</span></div>
            <input type="range" min={0.24} max={0.92} step={0.02} value={karaoke.bgDimOpacity} onChange={(e) => karaoke.updateConfig({ bgDimOpacity: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Cover Backdrop Intensity</span><span className="font-mono">{Math.round((karaoke.coverBackdropOpacity ?? 0.56) * 100)}%</span></div>
            <input type="range" min={0.1} max={0.95} step={0.02} value={karaoke.coverBackdropOpacity ?? 0.56} onChange={(e) => karaoke.updateConfig({ coverBackdropOpacity: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1"><span>Cover Back-Glow Intensity</span><span className="font-mono">{Math.round((karaoke.coverGlowIntensity ?? 0.52) * 100)}%</span></div>
            <input type="range" min={0} max={1} step={0.02} value={karaoke.coverGlowIntensity ?? 0.52} onChange={(e) => karaoke.updateConfig({ coverGlowIntensity: parseFloat(e.target.value) })} className="vault-slider w-full" />
          </div>
        </div>

        <div className={`grid gap-2.5 pt-1 ${compact ? 'grid-cols-2' : 'grid-cols-1 @sm:grid-cols-2 @xl:grid-cols-3'}`}>
          {(
            [
              ['activeTextColor', 'Active Text'],
              ['gradientEndColor', 'Gradient End'],
              ['wordHighlightColor', 'Word Karaoke'],
              ['inactiveTextColor', 'Inactive Text'],
              ['pillBgColor', 'Pill Backdrop'],
              ['strokeColor', 'Stroke'],
              ['shadowColor', 'Drop Shadow'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-between gap-2 text-[11px] cursor-pointer"
            >
              <span className="text-[var(--text-secondary)] truncate">{label}</span>
              <input
                type="color"
                value={/^#[0-9a-f]{6}$/i.test(karaoke[key]) ? karaoke[key] : '#ffffff'}
                onChange={(e) => karaoke.updateConfig({ [key]: e.target.value })}
                className="w-6 h-6 rounded cursor-pointer bg-transparent border-0 shrink-0"
              />
            </label>
          ))}
        </div>

        <div className={`grid ${compact ? 'grid-cols-1 gap-2' : 'grid-cols-1 @sm:grid-cols-2 @3xl:grid-cols-4 gap-3'} pt-1`}>
          {(
            [
              ['scrollVignette', 'Scroll Vignette Fade'],
              ['showSectionTags', 'Section Tags'],
              ['showTimestamps', 'Timestamps'],
              ['hideAdlibs', 'Hide Adlibs (...)'],
              ['showInstrumentalDots', '3-Dot Countdown'],
              ['autoHideControls', 'Auto-Hide Bottom Bar'],
              ['showHoverTimestamps', 'Hover Timestamps'],
              ['lookaheadPrewarm', 'Lookahead Pre-Warm'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={karaoke[key] !== false && Boolean(karaoke[key])}
                onChange={(e) => karaoke.updateConfig({ [key]: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </section>

      {/* Player Dock & Playbar Quick Styles */}
      <section className="vault-glass rounded-2xl border p-4 space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/65">
          Player Dock &amp; Playbar Style
        </div>
        <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-1 @sm:grid-cols-2'}`}>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Player Dock Style</label>
            <select
              value={playerDockStyle}
              onChange={(e) => setLayoutConfig({ playerDockStyle: e.target.value as AppLayoutConfig['playerDockStyle'] })}
              className="w-full px-3 py-2 rounded-xl vault-input text-xs outline-none"
            >
              {PLAYER_DOCK_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Playbar / Scrubber Style</label>
            <select
              value={scrubberStyle}
              onChange={(e) => setLayoutConfig({ scrubberStyle: e.target.value as AppLayoutConfig['scrubberStyle'] })}
              className="w-full px-3 py-2 rounded-xl vault-input text-xs outline-none"
            >
              {SCRUBBER_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>
    </div>
  );
};
