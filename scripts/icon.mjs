import fs from "node:fs/promises";
import { deflateSync } from "node:zlib";
// A small original geometric sun mark, generated locally without external artwork.
const n = 128,
  pixels = Buffer.alloc((n * 4 + 1) * n);
const segment = (x, y, ax, ay, bx, by) => {
  const t = Math.max(
    0,
    Math.min(
      1,
      ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) /
        ((bx - ax) ** 2 + (by - ay) ** 2),
    ),
  );
  return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
};
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const i = y * (n * 4 + 1) + 1 + x * 4;
    const rounded =
      Math.hypot(
        Math.max(Math.abs(x - 63.5) - 36, 0),
        Math.max(Math.abs(y - 63.5) - 36, 0),
      ) <= 24;
    const d = Math.hypot(x - 63.5, y - 63.5);
    let mark = Math.abs(d - 17) < 2;
    for (let r = 0; r < 8; r++) {
      const a = (r * Math.PI) / 4;
      if (
        segment(
          x,
          y,
          63.5 + Math.cos(a) * 28,
          63.5 + Math.sin(a) * 28,
          63.5 + Math.cos(a) * 35,
          63.5 + Math.sin(a) * 35,
        ) < 2
      )
        mark = true;
    }
    const color = mark ? [245, 250, 244] : [44, 119, 108];
    pixels[i] = color[0];
    pixels[i + 1] = color[1];
    pixels[i + 2] = color[2];
    pixels[i + 3] = rounded ? 255 : 0;
  }
function crc32(b) {
  let c = 0xffffffff;
  for (const v of b) {
    c ^= v;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const t = Buffer.from(type);
  const b = Buffer.alloc(data.length + 12);
  b.writeUInt32BE(data.length);
  t.copy(b, 4);
  data.copy(b, 8);
  b.writeUInt32BE(crc32(Buffer.concat([t, data])), b.length - 4);
  return b;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(n);
header.writeUInt32BE(n, 4);
header[8] = 8;
header[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(pixels)),
  chunk("IEND", Buffer.alloc(0)),
]);
const ico = Buffer.alloc(22);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(1, 4);
ico[6] = n;
ico[7] = n;
ico.writeUInt16LE(1, 10);
ico.writeUInt16LE(32, 12);
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18);
await fs.mkdir("assets", { recursive: true });
await fs.writeFile("assets/icon.png", png);
await fs.writeFile("assets/icon.ico", Buffer.concat([ico, png]));
