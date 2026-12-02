// Generates the app icons (PNG) with no dependencies: a cream visiting card
// inside gold "scan" corners on deep brown. Run: npm run icons
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const BROWN = [59, 36, 20], CREAM = [251, 245, 234], GOLD = [201, 160, 74], INK = [92, 58, 34];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, px) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// signed distance to rounded rect centred at (cx,cy) with half sizes (hw,hh) and radius r
function rrect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function shade(u, v, full) {
  // u,v in 0..1. Returns [r,g,b,a]
  const bgR = full ? -1 : 0.22; // rounded background corners for normal icons
  if (!full && rrect(u, v, 0.5, 0.5, 0.5, 0.5, bgR) > 0) return [0, 0, 0, 0];
  const s = full ? 0.8 : 1; // maskable: keep art inside the safe zone
  const X = 0.5 + (u - 0.5) / s, Y = 0.5 + (v - 0.5) / s;
  // card
  const card = rrect(X, Y, 0.5, 0.52, 0.30, 0.19, 0.035);
  if (card <= 0) {
    if (Math.hypot(X - 0.30, Y - 0.45) < 0.055) return [...GOLD, 255];
    const line = (y0, x0, x1, h) => Y > y0 - h && Y < y0 + h && X > x0 && X < x1;
    if (line(0.43, 0.40, 0.70, 0.016)) return [...INK, 255];
    if (line(0.505, 0.40, 0.62, 0.011)) return [...GOLD, 255];
    if (line(0.60, 0.26, 0.70, 0.011)) return [...INK, 200];
    if (line(0.655, 0.26, 0.56, 0.011)) return [...INK, 200];
    return [...CREAM, 255];
  }
  // gold scan corners
  const t = 0.028, L = 0.11, x0 = 0.14, x1 = 0.86, y0 = 0.22, y1 = 0.82;
  const near = (a, b) => Math.abs(a - b) < t / 2;
  const inSeg = (a, from, to) => a >= Math.min(from, to) - t / 2 && a <= Math.max(from, to) + t / 2;
  for (const [cx, dx] of [[x0, 1], [x1, -1]]) for (const [cy, dy] of [[y0, 1], [y1, -1]]) {
    if (near(X, cx) && inSeg(Y, cy, cy + dy * L)) return [...GOLD, 255];
    if (near(Y, cy) && inSeg(X, cx, cx + dx * L)) return [...GOLD, 255];
  }
  return [...BROWN, 255];
}
function render(size, full) {
  const px = Buffer.alloc(size * size * 4);
  const SS = 4;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const c = shade((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size, full);
      r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
    }
    const i = (y * size + x) * 4;
    px[i] = a ? r / a : 0; px[i + 1] = a ? g / a : 0; px[i + 2] = a ? b / a : 0; px[i + 3] = a / (SS * SS);
  }
  return png(size, px);
}
mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', render(192, false));
writeFileSync('public/icons/icon-512.png', render(512, false));
writeFileSync('public/icons/icon-maskable-512.png', render(512, true));
writeFileSync('public/icons/apple-touch-icon.png', render(180, true)); // iOS rounds corners itself
console.log('Icons written to public/icons');
