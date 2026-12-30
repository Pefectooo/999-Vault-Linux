import type { ClipVideoAspect, ClipVideoLineCount } from '../types';

export interface ClipVideoDimensions {
  width: number;
  height: number;
}

export interface LayoutRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ClipLayoutGeometry {
  aspect: ClipVideoAspect;
  width: number;
  height: number;
  coverRadiusPx: number;
  coverBox: LayoutRect | null;
  headerBox: LayoutRect | null;
  /** Outer rounded dark container for the LIVE SPECTRUM card. */
  spectrumBox: LayoutRect | null;
  /** Pinned top header strip strictly inside spectrumBox (LIVE SPECTRUM / ACTIVE). */
  spectrumLabelBox: LayoutRect | null;
  /** Segmented vertical equalizer bar viewport strictly inside spectrumBox below spectrumLabelBox. */
  spectrumBarsBox: LayoutRect | null;
  metadataBox: LayoutRect | null;
  lyricsBox: LayoutRect | null;
  progressBarBox: LayoutRect;
  auraCenter: { x: number; y: number } | null;
  headerAlign: 'left' | 'center';
  headerTitleMaxChars: number;
  lyricsMaxCharsPerLine: number;
  baseActiveFontSize: number;
  baseAdjacentFontSize: number;
  baseOuterFontSize: number;
}

export function getClipVideoDimensions(aspect: ClipVideoAspect): ClipVideoDimensions {
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  if (aspect === '16:9') return { width: 1920, height: 1080 };
  return { width: 1080, height: 1920 };
}

/**
 * Returns true if two layout rectangles overlap (or are closer than `minGapPx`).
 */
export function rectsOverlap(a: LayoutRect | null, b: LayoutRect | null, minGapPx = 0): boolean {
  if (!a || !b) return false;
  return !(
    a.x + a.width + minGapPx <= b.x ||
    b.x + b.width + minGapPx <= a.x ||
    a.y + a.height + minGapPx <= b.y ||
    b.y + b.height + minGapPx <= a.y
  );
}

/**
 * Returns true if `inner` is strictly contained within `outer` (with optional inset margin).
 */
export function rectContains(outer: LayoutRect | null, inner: LayoutRect | null, minInsetPx = 0): boolean {
  if (!outer || !inner) return false;
  return (
    inner.x >= outer.x + minInsetPx &&
    inner.y >= outer.y + minInsetPx &&
    inner.x + inner.width <= outer.x + outer.width - minInsetPx &&
    inner.y + inner.height <= outer.y + outer.height - minInsetPx
  );
}

function buildSpectrumSubBoxes(spectrumBox: LayoutRect | null): {
  spectrumLabelBox: LayoutRect | null;
  spectrumBarsBox: LayoutRect | null;
} {
  if (!spectrumBox) {
    return { spectrumLabelBox: null, spectrumBarsBox: null };
  }

  const padX = spectrumBox.width >= 360 ? 18 : 14;
  const hasLabel = spectrumBox.height >= 88;
  const spectrumLabelBox: LayoutRect | null = hasLabel
    ? {
        x: spectrumBox.x + padX,
        y: spectrumBox.y + 10,
        width: Math.max(40, spectrumBox.width - padX * 2),
        height: 20,
      }
    : null;

  const barsTopOffset = hasLabel ? 38 : 12;
  const barsBottomPad = hasLabel ? 14 : 12;
  const spectrumBarsBox: LayoutRect = {
    x: spectrumBox.x + padX,
    y: spectrumBox.y + barsTopOffset,
    width: Math.max(64, spectrumBox.width - padX * 2),
    height: Math.max(28, spectrumBox.height - barsTopOffset - barsBottomPad),
  };

  return { spectrumLabelBox, spectrumBarsBox };
}

/**
 * Single declarative non-overlapping layout engine shared identically by
 * `clipAssCompiler.ts`, `electron/clipVideoExporter.ts`, and unit tests.
 *
 * - `16:9` (`1920x1080`): Fullscreen Karaoke 2-column mirror:
 *   - Left column (`x=128`, `w=452`): Rounded `420x420` cover (`radius=24`) -> >=28px gap ->
 *     Title/Artist/Badges -> >=24px gap -> `LIVE SPECTRUM` (`452x114`) with segmented bars
 *     strictly inside `[card.x+18, card.y+38, card.w-36, card.h-52]` -> >=22px gap ->
 *     Readable `ERA`/`RECORDED`/`PRODUCERS` metadata table.
 *   - Right column (`x=656`, `w=1148`, `y=88..996`): Centered 3-line (default) or 5-line lyric stack.
 *   - Bottom progress bar (`x=128`, `y=1034`, `w=1664`, `h=6`): Isolated strictly below both columns.
 * - `9:16` (`1080x1920`): Top cover/header/spectrum + centered lyrics + bottom safe-zone progress bar.
 * - `1:1` (`1080x1080`): Compact top strip (cover + header + right spectrum) + centered lyrics + slim bar.
 */
export function computeClipLayoutGeometry(options: {
  aspect: ClipVideoAspect;
  showHeader: boolean;
  showSpectrum: boolean;
  hasCover: boolean;
  hasLyrics: boolean;
  hasMetadata?: boolean;
  lineCount?: ClipVideoLineCount;
}): ClipLayoutGeometry {
  const { aspect, showHeader, showSpectrum, hasCover, hasLyrics, hasMetadata = false, lineCount = 3 } = options;
  const { width, height } = getClipVideoDimensions(aspect);

  if (aspect === '16:9') {
    const progressBarBox: LayoutRect = { x: 128, y: 1034, width: 1664, height: 6 };

    // Cover-only / no-lyrics hero: cleanly centered cover + title + spectrum
    if (!hasLyrics && showHeader) {
      const coverBox: LayoutRect | null = hasCover ? { x: 750, y: 92, width: 420, height: 420 } : null;
      const headerBox: LayoutRect = { x: 460, y: hasCover ? 540 : 270, width: 1000, height: 140 };
      const spectrumBox: LayoutRect | null = showSpectrum
        ? { x: 640, y: hasCover ? 706 : 454, width: 640, height: 120 }
        : null;
      const metadataBox: LayoutRect | null = hasMetadata
        ? { x: 560, y: spectrumBox ? 850 : 706, width: 800, height: 152 }
        : null;
      const { spectrumLabelBox, spectrumBarsBox } = buildSpectrumSubBoxes(spectrumBox);

      return {
        aspect,
        width,
        height,
        coverRadiusPx: 24,
        coverBox,
        headerBox,
        spectrumBox,
        spectrumLabelBox,
        spectrumBarsBox,
        metadataBox,
        lyricsBox: null,
        progressBarBox,
        auraCenter: coverBox
          ? { x: coverBox.x + Math.round(coverBox.width / 2), y: coverBox.y + Math.round(coverBox.height / 2) }
          : { x: 960, y: 460 },
        headerAlign: 'center',
        headerTitleMaxChars: 34,
        lyricsMaxCharsPerLine: 42,
        baseActiveFontSize: 64,
        baseAdjacentFontSize: 38,
        baseOuterFontSize: 28,
      };
    }

    // Lyrics-only full-frame centered mode (Show Header & Cover OFF)
    if (!showHeader) {
      const spectrumBox: LayoutRect | null = showSpectrum
        ? { x: 660, y: 886, width: 600, height: 114 }
        : null;
      const lyricsBox: LayoutRect | null = hasLyrics
        ? { x: 160, y: 88, width: 1600, height: showSpectrum ? 768 : 908 }
        : null;
      const { spectrumLabelBox, spectrumBarsBox } = buildSpectrumSubBoxes(spectrumBox);

      return {
        aspect,
        width,
        height,
        coverRadiusPx: 24,
        coverBox: null,
        headerBox: null,
        spectrumBox,
        spectrumLabelBox,
        spectrumBarsBox,
        metadataBox: null,
        lyricsBox,
        progressBarBox,
        auraCenter: { x: 960, y: 500 },
        headerAlign: 'center',
        headerTitleMaxChars: 36,
        lyricsMaxCharsPerLine: lineCount === 5 ? 44 : 40,
        baseActiveFontSize: lineCount === 5 ? 60 : 66,
        baseAdjacentFontSize: lineCount === 5 ? 36 : 40,
        baseOuterFontSize: 27,
      };
    }

    // True Fullscreen Karaoke 2-column mirror:
    // Left column (x=128..580, w=452), Right column (x=656..1804, w=1148), Progress bar (y=1034)
    const leftX = 128;
    const leftW = 452;
    const coverSize = 420;
    const coverBox: LayoutRect | null = hasCover
      ? { x: leftX + Math.round((leftW - coverSize) / 2), y: 66, width: coverSize, height: coverSize }
      : null;

    // >= 28px gap below 420x420 cover (66 + 420 = 486 -> header starts at 514)
    const headerY = hasCover ? 514 : 210;
    const headerBox: LayoutRect = { x: leftX, y: headerY, width: leftW, height: 140 };

    // >= 24px gap below title/subtitle/badges (514 + 140 = 654 -> spectrum card starts at 678)
    const spectrumY = headerY + headerBox.height + 24;
    const spectrumBox: LayoutRect | null = showSpectrum
      ? { x: leftX, y: spectrumY, width: leftW, height: 114 }
      : null;
    const { spectrumLabelBox, spectrumBarsBox } = buildSpectrumSubBoxes(spectrumBox);

    // >= 22px gap below LIVE SPECTRUM card (678 + 114 = 792 -> metadata starts at 814..1000)
    const metaY = spectrumBox ? spectrumBox.y + spectrumBox.height + 22 : headerY + headerBox.height + 28;
    const metadataBox: LayoutRect | null = hasMetadata
      ? { x: leftX, y: metaY, width: leftW, height: Math.max(120, 1002 - metaY) }
      : null;

    // Right column strictly isolated (76px horizontal gutter from left column, 38px above progress bar)
    const lyricsBox: LayoutRect = { x: 656, y: 88, width: 1148, height: 908 };

    return {
      aspect,
      width,
      height,
      coverRadiusPx: 24,
      coverBox,
      headerBox,
      spectrumBox,
      spectrumLabelBox,
      spectrumBarsBox,
      metadataBox,
      lyricsBox,
      progressBarBox,
      auraCenter: coverBox
        ? { x: coverBox.x + Math.round(coverBox.width / 2), y: coverBox.y + Math.round(coverBox.height / 2) }
        : { x: leftX + Math.round(leftW / 2), y: 400 },
      headerAlign: 'left',
      headerTitleMaxChars: 22,
      lyricsMaxCharsPerLine: lineCount === 5 ? 36 : 33,
      baseActiveFontSize: lineCount === 5 ? 58 : 64,
      baseAdjacentFontSize: lineCount === 5 ? 34 : 38,
      baseOuterFontSize: 27,
    };
  }

  if (aspect === '9:16') {
    // Bottom safe zone (~81% Y) above TikTok/Reels/Shorts HUD
    const progressBarBox: LayoutRect = { x: 112, y: 1556, width: width - 224, height: 6 };

    if (!hasLyrics && showHeader) {
      const coverBox: LayoutRect | null = hasCover ? { x: 320, y: 400, width: 440, height: 440 } : null;
      const headerBox: LayoutRect = { x: 90, y: hasCover ? 868 : 640, width: 900, height: 156 };
      const spectrumBox: LayoutRect | null = showSpectrum
        ? { x: 190, y: hasCover ? 1052 : 840, width: 700, height: 124 }
        : null;
      const { spectrumLabelBox, spectrumBarsBox } = buildSpectrumSubBoxes(spectrumBox);
      return {
        aspect,
        width,
        height,
        coverRadiusPx: 26,
        coverBox,
        headerBox,
        spectrumBox,
        spectrumLabelBox,
        spectrumBarsBox,
        metadataBox: null,
        lyricsBox: null,
        progressBarBox,
        auraCenter: coverBox ? { x: 540, y: 620 } : { x: 540, y: 760 },
        headerAlign: 'center',
        headerTitleMaxChars: 26,
        lyricsMaxCharsPerLine: 24,
        baseActiveFontSize: 58,
        baseAdjacentFontSize: 36,
        baseOuterFontSize: 26,
      };
    }

    if (!showHeader) {
      const spectrumBox: LayoutRect | null = showSpectrum
        ? { x: 190, y: 1412, width: 700, height: 100 }
        : null;
      const lyricsBox: LayoutRect | null = hasLyrics
        ? { x: 90, y: 230, width: 900, height: showSpectrum ? 1148 : 1270 }
        : null;
      const { spectrumLabelBox, spectrumBarsBox } = buildSpectrumSubBoxes(spectrumBox);
      return {
        aspect,
        width,
        height,
        coverRadiusPx: 24,
        coverBox: null,
        headerBox: null,
        spectrumBox,
        spectrumLabelBox,
        spectrumBarsBox,
        metadataBox: null,
        lyricsBox,
        progressBarBox,
        auraCenter: { x: 540, y: 880 },
        headerAlign: 'center',
        headerTitleMaxChars: 26,
        lyricsMaxCharsPerLine: lineCount === 5 ? 25 : 23,
        baseActiveFontSize: lineCount === 5 ? 54 : 60,
        baseAdjacentFontSize: lineCount === 5 ? 33 : 37,
        baseOuterFontSize: 25,
      };
    }

    // Standard 9:16: Cover (108..348) -> 28px gap -> Header (376..502) -> 24px gap -> Spectrum (526..622) -> 34px gap -> Lyrics (656..1506) -> 50px gap -> Progress (1556)
    const coverBox: LayoutRect | null = hasCover ? { x: 420, y: 108, width: 240, height: 240 } : null;
    const headerBox: LayoutRect = { x: 90, y: hasCover ? 376 : 184, width: 900, height: 126 };
    const spectrumBox: LayoutRect | null = showSpectrum
      ? { x: 190, y: hasCover ? 526 : 338, width: 700, height: 96 }
      : null;
    const { spectrumLabelBox, spectrumBarsBox } = buildSpectrumSubBoxes(spectrumBox);
    const lyricsBox: LayoutRect = { x: 90, y: 656, width: 900, height: 850 };

    return {
      aspect,
      width,
      height,
      coverRadiusPx: 24,
      coverBox,
      headerBox,
      spectrumBox,
      spectrumLabelBox,
      spectrumBarsBox,
      metadataBox: null,
      lyricsBox,
      progressBarBox,
      auraCenter: coverBox ? { x: 540, y: 228 } : { x: 540, y: 280 },
      headerAlign: 'center',
      headerTitleMaxChars: 26,
      lyricsMaxCharsPerLine: lineCount === 5 ? 24 : 22,
      baseActiveFontSize: lineCount === 5 ? 54 : 58,
      baseAdjacentFontSize: lineCount === 5 ? 33 : 36,
      baseOuterFontSize: 25,
    };
  }

  // 1:1 (1080x1080)
  const progressBarBox: LayoutRect = { x: 76, y: 1044, width: width - 152, height: 6 };

  if (!hasLyrics && showHeader) {
    const coverBox: LayoutRect | null = hasCover ? { x: 350, y: 120, width: 380, height: 380 } : null;
    const headerBox: LayoutRect = { x: 110, y: hasCover ? 528 : 340, width: 860, height: 146 };
    const spectrumBox: LayoutRect | null = showSpectrum
      ? { x: 230, y: hasCover ? 702 : 520, width: 620, height: 124 }
      : null;
    const { spectrumLabelBox, spectrumBarsBox } = buildSpectrumSubBoxes(spectrumBox);
    return {
      aspect,
      width,
      height,
      coverRadiusPx: 24,
      coverBox,
      headerBox,
      spectrumBox,
      spectrumLabelBox,
      spectrumBarsBox,
      metadataBox: null,
      lyricsBox: null,
      progressBarBox,
      auraCenter: coverBox ? { x: 540, y: 310 } : { x: 540, y: 460 },
      headerAlign: 'center',
      headerTitleMaxChars: 28,
      lyricsMaxCharsPerLine: 28,
      baseActiveFontSize: 54,
      baseAdjacentFontSize: 33,
      baseOuterFontSize: 24,
    };
  }

  if (!showHeader) {
    const spectrumBox: LayoutRect | null = showSpectrum
      ? { x: 240, y: 906, width: 600, height: 100 }
      : null;
    const lyricsBox: LayoutRect | null = hasLyrics
      ? { x: 84, y: 88, width: 912, height: showSpectrum ? 788 : 914 }
      : null;
    const { spectrumLabelBox, spectrumBarsBox } = buildSpectrumSubBoxes(spectrumBox);
    return {
      aspect,
      width,
      height,
      coverRadiusPx: 20,
      coverBox: null,
      headerBox: null,
      spectrumBox,
      spectrumLabelBox,
      spectrumBarsBox,
      metadataBox: null,
      lyricsBox,
      progressBarBox,
      auraCenter: { x: 540, y: 500 },
      headerAlign: 'center',
      headerTitleMaxChars: 30,
      lyricsMaxCharsPerLine: lineCount === 5 ? 30 : 28,
      baseActiveFontSize: lineCount === 5 ? 50 : 56,
      baseAdjacentFontSize: lineCount === 5 ? 31 : 35,
      baseOuterFontSize: 23,
    };
  }

  // Standard 1:1: Compact top strip (y=56..208), centered 3/5-line lyrics (y=254..1002), slim progress bar (y=1044)
  const coverBox: LayoutRect | null = hasCover ? { x: 72, y: 56, width: 152, height: 152 } : null;
  const headerX = hasCover ? 252 : 76;
  const headerW = showSpectrum ? (hasCover ? 468 : 644) : (hasCover ? 756 : 928);
  const headerBox: LayoutRect = { x: headerX, y: 56, width: headerW, height: 152 };
  const spectrumBox: LayoutRect | null = showSpectrum
    ? { x: 744, y: 56, width: 264, height: 152 }
    : null;
  const { spectrumLabelBox, spectrumBarsBox } = buildSpectrumSubBoxes(spectrumBox);
  const lyricsBox: LayoutRect = { x: 84, y: 254, width: 912, height: 748 };

  return {
    aspect,
    width,
    height,
    coverRadiusPx: 18,
    coverBox,
    headerBox,
    spectrumBox,
    spectrumLabelBox,
    spectrumBarsBox,
    metadataBox: null,
    lyricsBox,
    progressBarBox,
    auraCenter: coverBox ? { x: 148, y: 132 } : { x: 540, y: 220 },
    headerAlign: hasCover ? 'left' : 'center',
    headerTitleMaxChars: showSpectrum ? 21 : 32,
    lyricsMaxCharsPerLine: lineCount === 5 ? 30 : 28,
    baseActiveFontSize: lineCount === 5 ? 48 : 54,
    baseAdjacentFontSize: lineCount === 5 ? 30 : 34,
    baseOuterFontSize: 22,
  };
}
