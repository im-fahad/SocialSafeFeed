/**
 * Draws the extension icon (a blue shield with a white check) and encodes it as PNG using only
 * Node's zlib, so no image tooling or committed binaries are needed.
 *
 *   node scripts/generate-icons.mjs [outDir]   (default: dist/icons)
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

export const ICON_SIZES = [16, 32, 48, 128];
const SHIELD = [0x25, 0x7d, 0xe0];
const SAMPLES = 4; // 4×4 supersampling for anti-aliasing

// ---------------------------------------------------------------- PNG encoding

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- drawing (16×16 design grid)

function insideShield(u, v) {
  const dx = Math.abs(u - 8);
  if (dx > 6.2) return false;
  if (v < 1 + (dx / 6.2) * 1.9) return false; // pointed top edge
  if (v <= 8) return true;
  const t = (v - 8) / 7; // tapering bottom ending in a point at v = 15
  return t <= 1 && dx <= 6.2 * (1 - t * t);
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function onCheck(u, v, halfWidth) {
  return (
    distanceToSegment(u, v, 5, 8.2, 7.1, 10.3) <= halfWidth || distanceToSegment(u, v, 7.1, 10.3, 11.2, 6.1) <= halfWidth
  );
}

export function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  // Small icons get a relatively bolder check so it survives downscaling.
  const halfWidth = size <= 16 ? 1.05 : size <= 32 ? 0.95 : 0.85;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let shield = 0;
      let check = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const u = ((x + (sx + 0.5) / SAMPLES) / size) * 16;
          const v = ((y + (sy + 0.5) / SAMPLES) / size) * 16;
          if (insideShield(u, v)) {
            shield++;
            if (onCheck(u, v, halfWidth)) check++;
          }
        }
      }
      const n = SAMPLES * SAMPLES;
      const alpha = shield / n;
      const white = shield === 0 ? 0 : check / shield;
      const i = (y * size + x) * 4;
      rgba[i] = Math.round(SHIELD[0] + (255 - SHIELD[0]) * white);
      rgba[i + 1] = Math.round(SHIELD[1] + (255 - SHIELD[1]) * white);
      rgba[i + 2] = Math.round(SHIELD[2] + (255 - SHIELD[2]) * white);
      rgba[i + 3] = Math.round(alpha * 255);
    }
  }
  return encodePng(size, size, rgba);
}

export async function writeIcons(outDir) {
  await mkdir(outDir, { recursive: true });
  await Promise.all(ICON_SIZES.map((size) => writeFile(path.join(outDir, `icon-${size}.png`), renderIcon(size))));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = path.resolve(process.argv[2] ?? 'dist/icons');
  await writeIcons(outDir);
  console.log(`Icons written to ${outDir}`);
}
