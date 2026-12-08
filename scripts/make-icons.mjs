#!/usr/bin/env node
/**
 * Draws the app icons for the public build (pwa/icons/*.png): a white lightning bolt on the accent colour.
 * Node built-ins only (zlib for PNG compression and CRC), no image packages. Run: npm run icons
 *
 * Full-bleed squares: iOS rounds the corners of apple-touch-icon itself, and the maskable icon keeps the bolt
 * inside the central safe zone so Android can crop it to any shape.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const OUT = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'pwa', 'icons');
const BG = [0x4a, 0x5b, 0xd4]; // --accent in src/styles.css
const FG = [0xff, 0xff, 0xff];
// Lightning bolt in a 0..1 box.
const BOLT = [[0.55, 0.05], [0.25, 0.55], [0.47, 0.55], [0.42, 0.95], [0.75, 0.42], [0.53, 0.42], [0.66, 0.05]];
const SAMPLES = 4; // 4x4 samples per pixel for smooth edges

const ICONS = [
  { file: 'apple-touch-icon.png', size: 180, scale: 0.62 },
  { file: 'icon-192.png', size: 192, scale: 0.62 },
  { file: 'icon-512.png', size: 512, scale: 0.62 },
  { file: 'maskable-512.png', size: 512, scale: 0.48 }, // safe zone is the inner 80% circle
];

function inside(x, y, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, scale) {
  const off = (1 - scale) / 2;
  const poly = BOLT.map(([x, y]) => [off + x * scale, off + y * scale]);
  const rows = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    rows[row] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      let cover = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          if (inside((x + (sx + 0.5) / SAMPLES) / size, (y + (sy + 0.5) / SAMPLES) / size, poly)) cover++;
        }
      }
      const a = cover / (SAMPLES * SAMPLES);
      for (let c = 0; c < 3; c++) rows[row + 1 + x * 3 + c] = Math.round(BG[c] * (1 - a) + FG[c] * a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
for (const { file, size, scale } of ICONS) {
  writeFileSync(join(OUT, file), png(size, scale));
  console.log(`pwa/icons/${file} (${size}x${size})`);
}
