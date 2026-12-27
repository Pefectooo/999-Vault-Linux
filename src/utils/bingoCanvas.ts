import type { BingoTileTier, VaultBingoBoard } from './vaultBingoEngine';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    let last = lines[maxLines - 1] ?? '';
    while (ctx.measureText(last).width > maxWidth && last.length > 3) {
      last = `${last.slice(0, -2)}…`;
    }
    lines[maxLines - 1] = last;
  }
  return lines;
}

function tierAccentHex(tier: BingoTileTier): string {
  if (tier === 'grail') return '#fbbf24';
  if (tier === 'rare') return '#38bdf8';
  return '#a1a1aa';
}

function tierShortLabel(tier: BingoTileTier): string {
  if (tier === 'grail') return 'GRAIL';
  if (tier === 'rare') return 'RARE';
  return 'EASY';
}

/**
 * Renders a shareable 1080x1350 studio-grade Weekly 5x5 Vault Bingo PNG poster.
 */
export function renderWeeklyBingoCardDataUrl(params: {
  board: VaultBingoBoard;
  collectorHandle: string;
  accentColor?: string;
}): string {
  const { board, collectorHandle, accentColor = '#f59e0b' } = params;
  const width = 1080;
  const height = 1350;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Deep studio obsidian background
  ctx.fillStyle = '#090a0f';
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient top-left glow
  const glow = ctx.createRadialGradient(180, 120, 40, 260, 220, 680);
  glow.addColorStop(0, `${accentColor}30`);
  glow.addColorStop(0.55, 'rgba(139, 92, 246, 0.08)');
  glow.addColorStop(1, 'rgba(9, 10, 15, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Subtle bottom-right emerald accent glow
  const glow2 = ctx.createRadialGradient(920, 1220, 30, 920, 1220, 460);
  glow2.addColorStop(0, 'rgba(52, 211, 153, 0.14)');
  glow2.addColorStop(1, 'rgba(9, 10, 15, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Outer editorial frame
  drawRoundedRect(ctx, 32, 32, width - 64, height - 64, 28);
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header metadata
  ctx.textAlign = 'left';
  ctx.fillStyle = accentColor;
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(`999 VAULT // WEEKLY 5×5 BINGO // ${board.weekKey}`, 68, 92);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 46px "Inter", system-ui, sans-serif';
  ctx.fillText('Vault Bingo Card', 68, 148);

  ctx.fillStyle = 'rgba(255,255,255,0.58)';
  ctx.font = '500 20px "Inter", system-ui, sans-serif';
  ctx.fillText(`Collector: ${collectorHandle || '999 Collector'}`, 68, 182);

  // Right-side KPI summary
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 34px "JetBrains Mono", monospace';
  ctx.fillText(`${board.completedTilesCount}/25 TILES`, width - 68, 134);

  ctx.fillStyle = '#34d399';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText(
    `${board.completedLinesCount}/12 LINES${board.isBlackout ? ' · BLACKOUT' : ''}`,
    width - 68,
    170
  );

  // Hairline divider
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(68, 208);
  ctx.lineTo(width - 68, 208);
  ctx.stroke();

  // Compute completed line set
  const lineTileSet = new Set<number>();
  for (const line of board.lines) {
    if (line.completed) {
      for (const idx of line.indices) lineTileSet.add(idx);
    }
  }

  // 5x5 Tile Grid
  const gridLeft = 68;
  const gridTop = 232;
  const gap = 16;
  const tileSize = Math.floor((width - 68 * 2 - gap * 4) / 5); // ~176px
  const tileHeight = 162;

  for (let i = 0; i < board.tiles.length && i < 25; i++) {
    const tile = board.tiles[i]!;
    const row = Math.floor(i / 5);
    const col = i % 5;
    const x = gridLeft + col * (tileSize + gap);
    const y = gridTop + row * (tileHeight + gap);
    const inCompletedLine = lineTileSet.has(tile.index);
    const pct =
      tile.target > 0 ? Math.min(1, Math.max(0, tile.progress / tile.target)) : 1;

    drawRoundedRect(ctx, x, y, tileSize, tileHeight, 18);
    if (tile.isFree) {
      ctx.fillStyle = `${accentColor}2e`;
      ctx.fill();
      ctx.strokeStyle = `${accentColor}cc`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (tile.completed) {
      ctx.fillStyle = inCompletedLine
        ? 'rgba(16, 185, 129, 0.22)'
        : 'rgba(16, 185, 129, 0.13)';
      ctx.fill();
      ctx.strokeStyle = inCompletedLine
        ? 'rgba(52, 211, 153, 0.85)'
        : 'rgba(52, 211, 153, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      ctx.fill();
      ctx.strokeStyle =
        tile.tier === 'grail'
          ? 'rgba(251, 191, 36, 0.28)'
          : tile.tier === 'rare'
            ? 'rgba(56, 189, 248, 0.24)'
            : 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Tier tag / free stamp top row
    ctx.textAlign = 'left';
    ctx.fillStyle = tile.isFree ? accentColor : tierAccentHex(tile.tier);
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillText(tile.isFree ? '★ 999 FREE' : tierShortLabel(tile.tier), x + 14, y + 26);

    if (tile.completed && !tile.isFree) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#34d399';
      ctx.font = '800 15px "Inter", system-ui, sans-serif';
      ctx.fillText('✓', x + tileSize - 14, y + 27);
    }

    // Wrapped title
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 18px "Inter", system-ui, sans-serif';
    const titleLines = wrapTextLines(ctx, tile.title, tileSize - 28, 3);
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, x + 14, y + 58 + idx * 22);
    });

    // Progress label & bar
    ctx.fillStyle = tile.completed ? '#6ee7b7' : 'rgba(255,255,255,0.52)';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText(tile.progressLabel, x + 14, y + tileHeight - 28);

    const barX = x + 14;
    const barY = y + tileHeight - 17;
    const barW = tileSize - 28;
    const barH = 6;
    drawRoundedRect(ctx, barX, barY, barW, barH, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();

    if (pct > 0) {
      drawRoundedRect(ctx, barX, barY, Math.max(6, barW * pct), barH, 3);
      ctx.fillStyle = tile.completed ? '#34d399' : tile.isFree ? accentColor : tierAccentHex(tile.tier);
      ctx.fill();
    }
  }

  // Weekly Boss Milestone Banner below grid
  const bossY = gridTop + 5 * (tileHeight + gap) + 12;
  const bossW = width - 68 * 2;
  const bossH = 112;
  const boss = board.bossMilestone;

  drawRoundedRect(ctx, 68, bossY, bossW, bossH, 20);
  ctx.fillStyle = boss.completed ? 'rgba(16, 185, 129, 0.14)' : 'rgba(251, 191, 36, 0.09)';
  ctx.fill();
  ctx.strokeStyle = boss.completed ? 'rgba(52, 211, 153, 0.5)' : 'rgba(251, 191, 36, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = boss.completed ? '#34d399' : '#fbbf24';
  ctx.font = '700 14px "JetBrains Mono", monospace';
  ctx.fillText(`WEEKLY BOSS MILESTONE · +${boss.xpReward.toLocaleString()} XP`, 92, bossY + 32);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 24px "Inter", system-ui, sans-serif';
  ctx.fillText(boss.title, 92, bossY + 64);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(boss.claimed ? 'CLAIMED' : `${boss.progressPct}%`, width - 92, bossY + 58);

  const bossBarX = 92;
  const bossBarY = bossY + 84;
  const bossBarW = bossW - 48;
  drawRoundedRect(ctx, bossBarX, bossBarY, bossBarW, 9, 4.5);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fill();
  if (boss.progressPct > 0) {
    drawRoundedRect(ctx, bossBarX, bossBarY, Math.max(10, (bossBarW * boss.progressPct) / 100), 9, 4.5);
    ctx.fillStyle = boss.completed ? '#34d399' : '#fbbf24';
    ctx.fill();
  }

  // Footer
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.font = '600 16px "JetBrains Mono", monospace';
  ctx.fillText('999 VAULT // LOCAL ARCHIVE EDITION', 68, height - 62);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.fillText(new Date().toISOString().slice(0, 10), width - 68, height - 62);

  return canvas.toDataURL('image/png');
}
