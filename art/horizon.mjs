// Alpha layers for the tinted dusk backdrop. The same texture fits all eight skies.
import { PNG } from "pngjs";
import { writeFileSync } from "node:fs";
const w = 1040,
  h = 400;
const bg = new PNG({ width: w, height: h });
let seed = 1791;
function random() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}
const { floor, sin, abs } = Math;
function pixel(x, y, alpha) {
  x = floor(x);
  y = floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const pos = (x + y * w) * 4;
  bg.data.writeUInt32BE((0x04081b00 + alpha) >>> 0, pos);
}
function pine(x, y, size, a) {
  for (let j = 0; j < size; j++) {
    const spread = floor(
      0.6 + j * (0.1 + 0.11 * (((j * 8) / size) % 1)) * (0.53 + random() * 0.7),
    );
    for (let i = -spread; i <= spread; i++)
      pixel(x + i, y - size + j + ((abs(i) * 0.25) | 0), a);
  }
}
for (let layer = 0; layer < 4; layer++) {
  const a = [44, 78, 122, 170][layer];
  for (let x = 0; x < w; x++) {
    const u = x + layer * 174;
    const valley = abs(x - w * 0.45) / (w * 0.55);
    const big =
      sin(u * 0.024) * 18 +
      sin(u * 0.038) * 10 +
      sin(u * 0.081) * 6 +
      sin(u * 0.142) * 2 +
      sin(u * 0.4);
    const y = floor(
      192 +
        43 * layer -
        103 * valley ** 2 +
        big * (1.4 - layer * 0.19) +
        random() * 3,
    );
    if (layer > 0 && random() < 0.48) {
      pine(
        x,
        y + 4,
        6 + floor(random() * (layer * layer * 4) * (0.65 + valley ** 5)),
        a,
      );
    }
    for (let i = y; i < h; i++) pixel(x, i, a);
  }
}
for (let i = 0; i < 38; i++) {
  const x = i % 2 ? random() * 67 : w - random() * 70;
  pine(x, h + 5, 106 + floor(random() * 150), 194);
}
writeFileSync("public/images/horizon.png", PNG.sync.write(bg));
const stars = new PNG({ width: 480, height: 300 });
for (let i = 0; i < 242; i++) {
  const x = 4 + floor(random() * 470),
    y = 5 + floor(random() * 290);
  const opacity = 20 + floor(random() * 147);
  stars.data.writeUInt32BE((0xfff9eb00 + opacity) >>> 0, 4 * (x + y * 480));
  if (i % 38 === 0)
    for (const delta of [-2, -1, 1, 2, 480, -480]) {
      const a = abs(delta) === 2 ? 60 : 110;
      stars.data.writeUInt32BE(
        (0xfff9eb00 + a) >>> 0,
        4 * (x + y * 480 + delta),
      );
    }
}
writeFileSync("public/images/stars.png", PNG.sync.write(stars));
