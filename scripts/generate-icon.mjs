import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 512;
const pixels = Buffer.alloc(SIZE * SIZE * 4);

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function blendPixel(x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || a <= 0) return;
  const idx = (y * SIZE + x) * 4;
  const srcA = clamp01(a);
  const dstA = pixels[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  pixels[idx] = Math.round((r * srcA + pixels[idx] * dstA * (1 - srcA)) / outA);
  pixels[idx + 1] = Math.round((g * srcA + pixels[idx + 1] * dstA * (1 - srcA)) / outA);
  pixels[idx + 2] = Math.round((b * srcA + pixels[idx + 2] * dstA * (1 - srcA)) / outA);
  pixels[idx + 3] = Math.round(outA * 255);
}

function roundedRectSDF(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - hw + r;
  const dy = Math.abs(y - cy) - hh + r;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp01(((px - x1) * dx + (py - y1) * dy) / lenSq);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function accentColor(t) {
  // Warm gold (#fcd34d) -> amber (#f59e0b) -> crimson (#e11d48)
  const u = clamp01(t);
  if (u < 0.5) {
    const k = u / 0.5;
    return [
      252 + (245 - 252) * k,
      211 + (158 - 211) * k,
      77 + (11 - 77) * k,
    ];
  }
  const k = (u - 0.5) / 0.5;
  return [
    245 + (225 - 245) * k,
    158 + (29 - 158) * k,
    11 + (72 - 11) * k,
  ];
}

// 1. Rounded obsidian base + radial glow + subtle outer ring
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const sdf = roundedRectSDF(x + 0.5, y + 0.5, 256, 256, 232, 232, 108);
    if (sdf > 1.5) continue;
    const cov = clamp01(1 - (sdf + 0.5) / 1.5);
    const diag = (x + y) / (SIZE * 2);
    let r = 20 + (26 - 20) * diag * 0.5 - 6 * Math.sin(diag * Math.PI);
    let g = 17 - 6 * Math.sin(diag * Math.PI) * 0.8 - 4 * diag;
    let b = 24 - 8 * Math.sin(diag * Math.PI) * 0.5 - 6 * diag;

    const glowDist = Math.hypot(x - 256, y - 240) / 210;
    if (glowDist < 1) {
      const f = Math.pow(1 - glowDist, 2.1);
      r += 245 * f * 0.24;
      g += 130 * f * 0.16;
      b += 65 * f * 0.12;
    }

    // Subtle crisp glass border
    if (sdf > -5 && sdf < 1) {
      const bCov = clamp01(1 - Math.abs(sdf + 2) / 2.2);
      r += 255 * bCov * 0.14;
      g += 255 * bCov * 0.14;
      b += 255 * bCov * 0.14;
    }

    blendPixel(x, y, Math.min(255, r), Math.min(255, g), Math.min(255, b), cov);

    // Outer subtle harmonic ring
    const ringD = Math.abs(Math.hypot(x - 256, y - 256) - 160);
    if (ringD < 4.5) {
      const [ar, ag, ab] = accentColor(diag);
      blendPixel(x, y, ar, ag, ab, clamp01(1 - ringD / 4.5) * 0.26 * cov);
    }
  }
}

// 2. Draw three stylized geometric "9" glyphs
const nineCenters = [166, 256, 346];
const glyphY = 230;
const glyphR = 29;
const strokeW = 9.5;

for (const cx of nineCenters) {
  const minX = Math.floor(cx - glyphR - strokeW - 8);
  const maxX = Math.ceil(cx + glyphR + strokeW + 8);
  const minY = Math.floor(glyphY - glyphR - strokeW - 8);
  const maxY = Math.ceil(glyphY + 86);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      // Top loop circle
      const dLoop = Math.abs(Math.hypot(x - cx, y - glyphY) - glyphR);
      // Right descending tail curling gently left
      const dTail1 = distToSegment(x, y, cx + glyphR, glyphY, cx + glyphR - 3, glyphY + 34);
      const dTail2 = distToSegment(x, y, cx + glyphR - 3, glyphY + 34, cx + glyphR - 18, glyphY + 59);
      const dTail3 = distToSegment(x, y, cx + glyphR - 18, glyphY + 59, cx - 10, glyphY + 73);
      const d = Math.min(dLoop, dTail1, dTail2, dTail3);
      if (d < strokeW + 2) {
        const cov = clamp01(strokeW + 1 - d);
        const [ar, ag, ab] = accentColor((x - 120) / 280);
        blendPixel(x, y, ar, ag, ab, cov);
      }
    }
  }
}

// 3. Harmonic equalizer bars below the 999 mark
const bars = [
  { x: 176, h: 24 },
  { x: 202, h: 42 },
  { x: 228, h: 60 },
  { x: 256, h: 74 },
  { x: 284, h: 52 },
  { x: 310, h: 36 },
  { x: 336, h: 22 },
];
for (const bar of bars) {
  const cy = 358;
  const hw = 6;
  const hh = bar.h / 2;
  for (let y = Math.floor(cy - hh - 4); y <= Math.ceil(cy + hh + 4); y++) {
    for (let x = Math.floor(bar.x - hw - 4); x <= Math.ceil(bar.x + hw + 4); x++) {
      const sdf = roundedRectSDF(x + 0.5, y + 0.5, bar.x, cy, hw, hh, hw);
      if (sdf < 1.2) {
        const cov = clamp01(1 - sdf / 1.2) * 0.92;
        const [ar, ag, ab] = accentColor((x - 160) / 200);
        blendPixel(x, y, ar, ag, ab, cov);
      }
    }
  }
}

// Encode PNG
const raw = Buffer.alloc(SIZE * (1 + SIZE * 4));
for (let y = 0; y < SIZE; y++) {
  raw[y * (1 + SIZE * 4)] = 0;
  pixels.copy(raw, y * (1 + SIZE * 4) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const idat = zlib.deflateSync(raw, { level: 9 });
const png = Buffer.concat([
  signature,
  makeChunk('IHDR', ihdr),
  makeChunk('IDAT', idat),
  makeChunk('IEND', Buffer.alloc(0)),
]);

const outPath = path.resolve('assets/icon.png');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, png);
console.log(`Generated ${outPath} (${png.length} bytes)`);
