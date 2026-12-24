export interface ResponsiveGridMetrics {
  cols: number;
  cardWidth: number;
  rowHeight: number;
}

/**
 * Pure deterministic layout calculator shared by LibraryView's artwork grid and
 * its @tanstack/react-virtual row virtualizer so the DOM column count ALWAYS matches
 * the virtualized row height (zero vertical card overlap at any viewport size).
 */
export function computeResponsiveGridMetrics(
  containerWidth: number,
  options: {
    paddingPx?: number;
    gapPx?: number;
    cardPaddingPx?: number;
    metaHeightPx?: number;
    rowGapPx?: number;
    minCardWidth?: number;
    maxCols?: number;
    uiScalePct?: number;
  } = {}
): ResponsiveGridMetrics {
  const paddingPx = options.paddingPx ?? 32;
  const gapPx = options.gapPx ?? 16;
  const cardPaddingPx = options.cardPaddingPx ?? 24;
  const scale = Math.max(0.85, Math.min(1.15, (options.uiScalePct ?? 100) / 100));
  const metaHeightPx = Math.round((options.metaHeightPx ?? 82) * scale);
  const rowGapPx = options.rowGapPx ?? 16;
  const minCardWidth = Math.round((options.minCardWidth ?? 172) * scale);
  const maxCols = options.maxCols ?? 6;

  const usable = Math.max(200, containerWidth - paddingPx);
  const rawCols = Math.floor((usable + gapPx) / (minCardWidth + gapPx));
  const cols = Math.max(1, Math.min(maxCols, rawCols));
  const cardWidth = Math.max(120, (usable - gapPx * (cols - 1)) / cols);
  // Square artwork container fills card inner width, plus image bottom margin + metadata block + card padding + row gap
  const artHeight = Math.max(96, cardWidth - cardPaddingPx);
  const imageMarginBottom = 12;
  const rowHeight = Math.ceil(artHeight + imageMarginBottom + metaHeightPx + cardPaddingPx + rowGapPx);

  return { cols, cardWidth, rowHeight };
}
