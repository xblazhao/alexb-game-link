// Render the AlexB worlds as lossless low-resolution pixel art.
// Coordinates share a central safe area for narrow windows and phones.
import { PNG } from "pngjs";
import fs from "node:fs";
import { landmark, atmosphere, foreground } from "./journeys.mjs";
const W = 640,
  H = 400,
  floor = Math.floor,
  abs = Math.abs,
  sin = Math.sin;
const color = (x) => parseInt(x, 16);
function mix(a, b, t) {
  t = Math.max(0, Math.min(1, t));
  let result = 0;
  for (const k of [16, 8, 0])
    result |=
      Math.round(((a >> k) & 255) * (1 - t) + ((b >> k) & 255) * t) << k;
  return result;
}
for (let scene = 0; scene < 8; scene++) {
  let seed = 11348 + scene * 311;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rand = (a, b) => floor(a + rnd() * (b - a + 1));
  const buf = new Uint32Array(W * H);
  const get = (x, y) => buf[floor(y) * W + floor(x)];
  function dot(x, y, c, alpha = 1) {
    x = floor(x);
    y = floor(y);
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    buf[y * W + x] = alpha >= 1 ? c : mix(get(x, y), c, alpha);
  }
  function rect(x, y, w, h, c, a = 1) {
    for (let i = 0; i < w; i++)
      for (let j = 0; j < h; j++) dot(x + i, y + j, c, a);
  }
  function ellipse(x, y, w, h, c, a = 1) {
    for (let j = -h; j <= h; j++) {
      let r = floor(w * Math.sqrt(1 - (j / h) ** 2));
      rect(x - r, y + j, 2 * r + 1, 1, c, a);
    }
  }
  function line(x, y, u, v, c, a = 1) {
    let n = Math.max(abs(x - u), abs(y - v), 1);
    for (let i = 0; i <= n; i++)
      dot(x + ((u - x) * i) / n, y + ((v - y) * i) / n, c, a);
  }
  function glow(x, y, r, c, brightness) {
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        const f = 1 - Math.hypot(i, j) / r;
        if (f > 0) dot(x + i, y + j, c, f * f * brightness);
      }
  }
  function ridge(x, s = 0) {
    return (
      sin(x * 0.012 + s) +
      0.5 * sin(x * 0.045 + s) +
      0.25 * sin(x * 0.092 + s) +
      0.12 * sin(x * 0.203 + s) +
      0.06 * sin(x * 0.38 + s) +
      0.04 * sin(x * 0.9 + s)
    );
  }
  const [
    top,
    sky,
    dawn,
    sun,
    far,
    mid,
    stone,
    pine,
    leaf,
    shadow,
    ink,
    sprout,
    grass,
    tip,
    flag,
  ] = [
    "082932 47a499 ffeaa1 ffffd8 83b39a 418885 20676a 0d464a 103736 082427 061719 32704b 74ad4d c7e569 f34626",
    "261844 97558b ffb777 fff2c1 c68285 955375 663960 41284e 322043 211938 131328 8c4363 d85771 ffab91 ffd563",
    "071337 214579 7efbf4 e2fff9 5688b0 305586 233967 1c2a54 18254a 0c1831 091126 235890 4c9ac2 a1e6fa ff6641",
    "194669 58abd2 ffe295 fffbd2 bbba82 83935d 5f7946 394e3a 273934 1a2c29 122021 b87326 e9ab38 ffe883 e6431a",
    "10092e 42328b f696d4 f7deff 9c74bb 6355ae 453577 282060 211a4c 151034 0a0923 6842ab 56a5fa a7f3ff ff507b",
    "652353 f39a9c ffdab4 fff6d6 dc8992 b4547b 843460 5b284b 471f41 311932 20142a b73666 ff7793 fff1c8 ff5b1a",
    "0d485a 48bbb6 f8ffcd ffffe5 8ac4ae 53a894 327f71 17544d 143d3f 082f36 06212a 309363 90d45d e5ff8a f25326",
    "101d43 5479ac f8b99c fff6d2 99a5c2 6677a2 384e7a 2b4066 152b4c 12203b 09162b 6c99ca b2d5fa f2faff fd6337",
  ][scene]
    .split(" ")
    .map(color);
  let sx = [292, 343, 283, 283, 293, 341, 303, 342][scene],
    sy = [134, 127, 115, 146, 109, 121, 106, 128][scene],
    sr = [56, 47, 32, 47, 57, 61, 34, 36][scene];
  const paint = {
    scene,
    rect,
    line,
    dot,
    get,
    ellipse,
    glow,
    mix,
    rand,
    rnd,
    ridge,
    fir,
    top,
    sky,
    dawn,
    sun,
    far,
    mid,
    stone,
    pine,
    leaf,
    shadow,
    ink,
    sprout,
    grass,
    tip,
    flag,
  };
  const horizon = 229;
  for (let y = 0; y < H; y++) {
    const c = y < 100 ? mix(top, sky, y / 100) : mix(sky, dawn, (y - 100) / 89);
    for (let x = 0; x < W; x++) {
      let d = Math.hypot(x - sx, y - sy);
      dot(x, y, mix(c, dawn, 0.53 * Math.max(0, 1 - d / 218) ** 2));
      if (scene === 2 && y < 128) {
        const edge = 85 + ridge(x, 8) * 23 + sin(x / 30) * 21;
        if (y < edge)
          dot(
            x,
            y,
            0x12ffe1,
            0.54 * (1 - (edge - y) / 100) ** 3 * (0.8 + 0.2 * rnd()),
          );
      }
    }
  }
  for (let i = 0; i < (scene ? 530 : 230); i++) {
    let x = rand(0, W),
      y = rand(0, 132);
    dot(x, y, sun, rnd() * (1 - y / 180));
    if (i % 33 === 0) {
      glow(x, y, 7, sun, 0.3);
      rect(x - 1, y, 3, 1, sun);
      rect(x, y - 2, 1, 5, sun);
    }
  }
  glow(sx, sy, 154, dawn, 0.7);
  glow(sx, sy, 94, sun, 0.96);
  ellipse(sx, sy, sr, sr, sun);
  if (scene === 2)
    ellipse(sx - 9, sy - 9, sr - 4, sr - 4, mix(sky, dawn, 0.32));
  for (let i = 0; i < (scene === 4 ? 12 : 88); i++) {
    const x = rand(0, W),
      y = rand(43, 182),
      sz = rand(10, 62);
    const c =
      y < 122 ? mix(top, sky, (y - 24) / 115) : mix(sky, dawn, (y - 97) / 95);
    const t = rnd() * 0.36 + 0.24;
    if (abs(x - sx) < 92 && y < sy + 5) continue;
    for (let l = -sz; l < sz; l++) {
      const h = Math.round(
        (1 - abs(l) / sz) * (sz / 6) * (1 + ridge(l / 2, i) * 0.42),
      );
      if (h > 0) rect(x + l, y - h, 1, h, c, t);
      if (rnd() > 0.13) dot(x + l, y, dawn, 0.56);
    }
    rect(x - 5, y + rand(2, 6), rand(6, 26), 1, dawn, 0.6);
  }
  for (let i = 0; i < 9; i++) {
    let x = sx + rand(-74, 56),
      y = sy + rand(16, 49);
    rect(x, y, rand(10, 54), 1, mix(sky, dawn, 0.7), 0.65);
  }
  atmosphere(paint);
  function fir(x, y, h, c, lit = c) {
    rect(x - h * 0.012, y - h, Math.max(1, h * 0.025), h, c);
    for (let j = 1; j < h * 0.91; j++) {
      let w =
        (j * 0.22 + 1) *
        (0.5 + 0.5 * (((j * 14) / h) % 1)) *
        (0.6 + rnd() * 0.63);
      rect(x - w, y - h + j, 2 * w, 1, c);
      for (let k of [-1, 1]) {
        let z = x + k * w;
        line(
          z,
          y - h + j,
          z + k * rand(0, 2),
          y - h + j + rand(0, 3),
          k === 1 && rnd() < 0.4 ? lit : c,
        );
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    let c = [far, mix(far, mid, 0.5), mid, stone][i];
    let width = [72, 54, 32, 27][i];
    for (let x = 0; x < W; x++) {
      const f = abs(x - sx) / 195;
      const y0 = floor(
        198 +
          i * 10 -
          width * 0.94 * Math.min(1.1, f) +
          ridge(x * 1.75, i + 22 + scene * 3) * width * 0.38 +
          rnd() * 3,
      );
      if (i > 1 && x % 3 === 0) fir(x, y0 + 5, rand(5, 13), c);
      for (let y = y0; y <= horizon; y++) {
        let z = (y - y0) / width;
        let q =
          ridge((x + y * 0.61) * 4, i + scene) + ridge(x + y * 0.39) * 0.7;
        let slope = x < sx ? -1 : 1;
        let rock = q * slope > 0.34 && z < 0.59 ? mix(c, dawn, 0.24) : c;
        if (i === 0 && z < 0.068 + q * 0.07) rock = mix(c, sun, 0.64);
        dot(x, y, mix(rock, dawn, 0.47 * ((y - y0) / (horizon - y0)) ** 2));
      }
    }
  }
  const castleX = [371, 273, 367, 370, 373, 287, 380, 282][scene];
  const roof = mix(pine, mid, 0.18),
    face = mix(mid, far, 0.32),
    wall = stone;
  function pennant(x, y, n) {
    line(x, y, x, y - n, roof);
    for (let i = 0; i < n; i++)
      rect(x - i, y - n + 1 + sin(i * 0.38), 1, 3 - (i * 2) / n, flag);
  }
  function tower(x, y, w, h, banner = false) {
    rect(x - w, y, 2 * w, h, wall);
    rect(x - w, y, w * 0.68, h, face);
    rect(x - w - 1, y, 2 * w + 2, 2, roof);
    rect(x - w - 1, y + 3, 2 * w + 2, 1, roof);
    for (let i = 0; i < w * 2.95; i++) {
      let l = floor((w + 2) * (1 - i / (3 * w)) ** 1.5);
      rect(x - l, y - i, 2 * l + 1, 1, roof);
      rect(x - l, y - i, l / 2, 1, wall);
    }
    if (banner) pennant(x, y - w * 3, 11);
    for (let i = 6; i < h - 1; i += 9)
      for (let k = -w + 2; k < w - 1; k += 3)
        rect(x + k, y + i, 1, rand(2, 4), rnd() > 0.67 ? 0xffda86 : pine);
  }
  if (!scene) {
    // Small connecting viaduct
    for (let x = 362; x < 535; x++) {
      const arch = abs(((x - 362) % 21) - 10);
      const length = arch > 8 ? 38 : 6 + 8 - Math.sqrt(81 - arch ** 2);
      rect(x, 190, 1, length, stone);
      dot(x, 188, stone);
      if (x % 5 === 0) dot(x, 189, stone);
    }
    tower(389, 136, 4, 48, true);
    tower(361, 115, 5, 62);
    tower(372, 106, 8, 72, true);
    tower(379, 128, 5, 52);
    rect(345, 157, 58, 24, wall);
    for (let i = 0; i < 57; i += 4) {
      rect(345 + i, 155, 2, 3, wall);
      rect(345 + i, 161, 1, 3, rnd() < 0.5 ? sun : pine);
    }
    tower(348, 151, 4, 31, true);
    tower(358, 140, 6, 40);
    tower(394, 154, 4, 30);
    tower(380, 148, 6, 35);
    rect(366, 167, 6, 16, pine);
    ellipse(369, 167, 3, 4, pine);
  } else if (scene === 1) {
    const x = castleX;
    for (let j = 0; j < 5; j++) {
      let w = 28 - j * 3,
        y = 164 - j * 15;
      rect(x - w + 7, y, 2 * w - 13, 17, wall);
      for (let i = 0; i < w - 8; i += 4)
        for (let k of [-1, 1]) rect(x + i * k, y + 4, 2, 6, sun);
      for (let i = -w; i <= w; i++) {
        let h = 8 - floor((abs(i) / w) * 7);
        rect(x + i, y - h - floor((abs(i) / w) ** 7 * 5), 1, h + 4, roof);
        dot(x + i, y + 3 - floor((abs(i) / w) ** 7 * 5), flag);
      }
    }
    line(x, 105, x, 77, roof);
    ellipse(x, 81, 1, 2, flag);
  } else if (scene === 2) {
    for (let i = -160; i <= 160; i++)
      for (let j = 0; j < abs(i) * 0.15; j++)
        dot(castleX + i, 109 + j - abs(i) * 0.1, sun, 0.6 * (1 - abs(i) / 160));
    for (let i = 0; i < 65; i++) {
      let w = 6 + i * 0.09;
      rect(castleX - w, 115 + i, w * 2, 1, i % 22 < 10 ? wall : face);
    }
    rect(castleX - 10, 115, 20, 3, roof);
    rect(castleX - 6, 101, 12, 14, wall);
    rect(castleX - 5, 103, 10, 11, sun);
    for (let i = 0; i <= 10; i++) rect(castleX - i, 92 + i, 2 * i + 1, 1, roof);
    glow(castleX, 108, 34, sun, 1);
    rect(castleX - 33, 164, 24, 16, wall);
  } else landmark(paint, castleX);
  for (let x = castleX - 74; x < castleX + 76; x++) {
    let d = abs(x - castleX);
    let y0 = floor(
      179 + Math.max(0, d - 24) * 0.99 + ridge(x * 2, 14) * 3 + rnd() * 2,
    );
    for (let y = y0; y < horizon; y++) {
      let r =
        ridge(
          floor((x + Math.sign(castleX - x) * (y - y0) * 0.38) / 3) * 10,
          2,
        ) *
          0.18 +
        rnd() * 0.05;
      dot(x, y, mix(stone, far, 0.075 + r + (y - y0) * 0.009));
    }
    if (d > 24 && x % 3 === 0) fir(x, y0 + 5, rand(5, 17), stone);
  }
  for (let i = 0; i < (scene === 4 ? 0 : 18); i++) {
    const x = sx + rand(-73, 43),
      y = sy + rand(-44, 30),
      w = i % 3 === 0 ? 3 : 2;
    line(x - w, y - 1, x, y + 1, roof);
    line(x, y + 1, x + w, y - 1, roof);
  }
  for (let y = horizon; y < 333; y++) {
    let offset = rand(-3, 3) * (y - horizon) * 0.04;
    for (let x = 0; x < W; x++) {
      let d = abs(x - sx),
        v = y - horizon;
      let sample = get(
        Math.max(0, Math.min(W - 1, x + offset)),
        horizon - v - 1 + rand(-1, 0),
      );
      if (x % 12 === 0) offset = rand(-4, 4);
      dot(x, y, mix(sample, mid, v / 85 + 0.12));
      if (d < sr * 0.84 && rnd() < 0.09) rect(x, y, rand(2, 9), 1, sun, 0.58);
    }
    for (let n = 0; n < 11; n++)
      rect(rand(0, W), y, rand(2, 31), 1, rnd() < 0.3 ? dawn : sky, 0.33);
  }
  for (let j = 0; j < 3; j++) {
    let c = [pine, leaf, shadow][j];
    for (let side of [-1, 1]) {
      let end = side === 1 ? 385 + 27 * j : 257 - 14 * j;
      for (let x = end; x < W && x >= 0; x += side) {
        let y =
          245 + j * 23 - floor(abs(end - x) * 0.37) + ridge(x, j + 33) * 3;
        if (x % 3 === 0) fir(x, y, rand(7, 23) + abs(x - end) * 0.2, c, mid);
        rect(x, y, 1, Math.max(0, rand(0, 2) + abs(end - x) * 1.08), c);
      }
    }
  }
  for (let j = 0; j < 60; j++) {
    let x = rand(0, 166);
    if (j % 2) x = 640 - x;
    fir(x, rand(313, 384), rand(90, 269), ink, leaf);
  }
  function outcrop(start, end, y, dir) {
    for (let x = start; x < end; x++) {
      let level = floor(y + ridge(x + 52, 1) * 6 + (0.5 - rnd()) * 3);
      let d = dir < 0 ? end - x : x - start;
      for (let k = level; k < H; k++) {
        if (d < (k - level) * 0.69 + sin(k * 0.25) * 5) continue;
        let n = ridge((x - (k - level) * 0.25) * 3, 2);
        let c = n < -0.6 ? ink : n < 0.3 ? shadow : leaf;
        dot(
          x,
          k,
          k - level < 4 + n * 3 ? sprout : mix(c, ink, (k - level) / 65),
        );
      }
      if (rnd() < 0.14) ellipse(x, level, rand(4, 13), rand(3, 7), leaf);
      for (let i = 0; i < 3; i++) {
        const size = rand(0, 8);
        line(
          x,
          level + 2,
          x + rand(0, 3),
          level - size,
          [leaf, sprout, grass][rand(0, 2)],
        );
        if (rnd() < 0.2) dot(x, level - size, tip);
      }
      if (rnd() < 0.07) {
        let h = rand(6, 15);
        line(x, level, x + 1, level - h, grass);
        rect(x, level - h, 2, 2, rnd() < 0.4 ? sun : flag);
      }
    }
  }
  outcrop(0, 302, 292, -1);
  outcrop(402, 640, 317, 1);
  for (let x = 0; x < W; x++) {
    let h = 335 + ridge(x, 1) * 12 + rand(-2, 2);
    rect(x, h, 1, H - h, ink);
  }
  foreground(paint);
  // A solitary scarfed explorer on the ridge
  const px = 277,
    py = 286;
  const sprite = [
    "      xxxxxx    ",
    "    xxxxxxxxt   ",
    "   xxxhhhhhxtt  ",
    "  xxxhhhhhhhtx  ",
    "  xxhbbhhhhhht  ",
    "  xxhbbbxxxxxx  ",
    "  xxhbbxxxxxxt  ",
    "   xxbbxxxtxxt  ",
    "   xxxxxxxxtxx  ",
    "    xrrrrrrrx   ",
    "   xrrroooooox  ",
    "   xxxxxrrrxx   ",
    "  xaaahhhbxxt   ",
    " xagggaxhbbht   ",
    " xaaaaaxhbbht   ",
    " xagggaxhbbbx   ",
    " xaaaaaxhbbbx   ",
    "  xxxxhhhhxxx   ",
    "    xxxxxxxt    ",
    "    xxx  xxx    ",
    "   xbxx  xbxt   ",
    "   xxxx  xxxx   ",
  ];
  const palette = {
    x: ink,
    h: leaf,
    b: shadow,
    t: tip,
    a: 0x694331,
    g: 0xd69450,
    r: flag,
    o: 0xffb546,
  };
  let scale = 2;
  for (let j = 0; j < sprite.length; j++)
    for (let i = 0; i < sprite[j].length; i++) {
      let color = palette[sprite[j][i]];
      if (color)
        rect(px + (i - 8) * scale, py + (j - 22) * scale, scale, scale, color);
    }
  for (let j = 0; j < 53; j++) {
    let t = py - 25 + floor(sin(j / 7) * 3 - j * 0.17);
    rect(px - j - 6, t, 1, 6 - j * 0.08, flag);
    if (j < 33) dot(px - j - 6, t, 0xffbb55);
  }
  for (let i = 0; i < 123; i++) {
    let x = rand(0, W),
      y = rand(198, 378);
    if (abs(x - 313) < 65 && y < 280) continue;
    glow(x, y, rand(3, 7), tip, 0.4);
    rect(x, y, i % 4 === 0 ? 2 : 1, 1, tip);
  }
  let png = new PNG({ width: W, height: H });
  for (let i = 0; i < W * H; i++)
    png.data.writeUInt32BE((buf[i] * 256 + 255) >>> 0, i * 4);
  fs.writeFileSync(
    "public/images/world-" + scene + ".png",
    PNG.sync.write(png),
  );
  // Emit separate previews so entering the creation form doesn't fetch eight large images.
  const thumbnail = new PNG({ width: 160, height: 100 });
  for (let y = 0; y < 100; y++)
    for (let x = 0; x < 160; x++) {
      const channels = [0, 0, 0];
      for (let j = 0; j < 4; j++)
        for (let k = 0; k < 4; k++) {
          const rgb = get(x * 4 + k, y * 4 + j);
          channels[0] += rgb >> 16;
          channels[1] += (rgb >> 8) & 255;
          channels[2] += rgb & 255;
        }
      const offset = (y * 160 + x) * 4;
      for (let k = 0; k < 3; k++)
        thumbnail.data[offset + k] = Math.round(channels[k] / 16);
      thumbnail.data[offset + 3] = 255;
    }
  fs.writeFileSync(
    "public/images/thumb-" + scene + ".png",
    PNG.sync.write(thumbnail),
  );
}
