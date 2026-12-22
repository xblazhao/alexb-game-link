// Each scene uses the same distant ridge line and traveller as the original triptych.
const { abs, sin, cos, floor, hypot, sqrt } = Math;

export function atmosphere(p) {
  const {
    scene,
    dot,
    rect,
    mix,
    rand,
    rnd,
    sun,
    sky,
    top,
    glow,
    line,
    ellipse,
  } = p;
  if (scene === 3) {
    function balloon(x, y, s, main, second) {
      for (let j = -s; j < s * 1.8; j++) {
        const width =
          j < 0
            ? sqrt(s * s - j * j)
            : s * sqrt(1 - (j / (s * 1.9)) ** 2) * (1 - (j / s) * 0.225);
        for (let i = -width; i <= width; i++)
          dot(
            x + i,
            y + j,
            mix(
              abs(i) < width * 0.23 || abs(i) > 0.76 * width ? main : second,
              0x713627,
              (0.5 + i / width) * 0.36,
            ),
          );
      }
      for (let i of [-1, 1])
        line(
          x + i * s * 0.45,
          y + s * 1.7,
          x + i * s * 0.14,
          y + s * 2.35,
          0x58332c,
        );
      rect(x - s * 0.24, y + floor(s * 2.3), s * 0.55, s * 0.4, 0x613c2b);
      rect(x - s * 0.29, y + floor(s * 2.3), s * 0.6, 1, main);
    }
    balloon(215, 70, 15, 0xff6331, 0xffebb0);
    balloon(247, 87, 7, 0x1e738c, sun);
    balloon(456, 53, 9, 0xe85634, sun);
    balloon(315, 98, 4, 0xad6d62, sun);
  }
  if (scene === 4) {
    for (let i = 0; i < 4000; i++) {
      const x = rand(0, 640),
        y = rand(0, 172);
      const r = abs(y - 175 + x * 0.39 + sin(x / 80) * 15);
      if (r < 40) glow(x, y, rand(1, 8), 0x80abff, (1 - r / 40) * 0.16);
    }
    const x0 = 293,
      y0 = 109,
      r = 57;
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++) {
        const d = hypot(x, y);
        if (d > r) continue;
        let q = y + x * 0.27 - x * x * 0.003;
        let tint =
          0.22 * sin(q / 5) + 0.06 * sin(q / 1.3) + 0.08 * sin(q * 0.53);
        let c = mix(0xff97e8, 0x7872f6, 0.62 + tint);
        c = mix(c, 0x261658, Math.max(0, (x + y * 0.3 + 14) / 75) * 0.8);
        dot(
          x0 + x,
          y0 + y,
          mix(c, sun, Math.max(0, 1 - (r - d) / 10) ** 2 * 0.84),
        );
      }
    for (let y = -24; y <= 24; y++)
      for (let x = -118; x <= 118; x++) {
        const d = hypot(x, y * 5);
        if (d < 76 || d > 118 || (d > 99 && d < 105) || (d > 87 && d < 89))
          continue;
        const X = x * 0.943 + y * 0.333,
          Y = y * 0.943 - x * 0.333;
        if (y < 0 && hypot(X, Y) < r) continue;
        dot(
          x0 + X,
          y0 + Y,
          mix(0x8cedff, 0xffcfff, (d - 76) / 42),
          rnd() * 0.25 + (d > 94 ? 0.45 : 0.7),
        );
      }
    for (const [x, y, w] of [
      [224, 118, 8],
      [354, 34, 13],
      [422, 66, 4],
    ]) {
      glow(x, y, 3 * w, 0xff93cd, 0.75);
      ellipse(x, y, w, w, 0xffcaff);
      ellipse(x + 3, y, w - 2, w - 1, 0x50459b);
    }
    for (let i = 0; i < 13; i++) {
      let x = rand(0, 600),
        y = rand(0, 100);
      for (let k = 0; k < 42; k++) dot(x + k, y - k * 0.39, sun, 0.9 - k / 46);
      glow(x, y, 6, 0x97d7ff, 0.7);
    }
  }
}

export function landmark(p, x) {
  const {
    scene,
    rect,
    ellipse,
    line,
    dot,
    glow,
    mix,
    mid,
    far,
    stone,
    shadow,
    leaf,
    pine,
    sun,
    tip,
    sky,
    flag,
    rand,
    rnd,
    ridge,
    fir,
  } = p;
  const oak = 0x603634,
    tile = 0xb43d2b;
  function house(cx, cy, w, h, roof, lit, snow = false) {
    const half = floor(w / 2);
    rect(cx - half, cy - h, w, h, stone);
    rect(cx - half, cy - h, half, h, mix(mid, lit, 0.35));
    rect(cx + floor(w * 0.22), cy - h - half, 4, half, leaf);
    for (let j = 0; j < half + 3; j++) {
      rect(cx - j, cy - h - half + j, 2 * j + 1, 1, roof);
      if (snow) rect(cx - j, cy - h - half + j, 2 * j + 1, 1, tip);
      if (j > 2)
        rect(cx - j + 2, cy - h - half + j, Math.max(0, j * 0.93 - 3), 1, leaf);
    }
    rect(cx + 1, cy - h + 4, 4, h - 4, leaf);
    for (let j = -half + 2; j < half - 2; j += 7) {
      rect(cx + j, cy - h + 4, 4, 5, leaf);
      rect(cx + j, cy - h + 4, 3, 4, lit);
      glow(cx + j, cy - h + 5, 9, lit, 0.45);
    }
    rect(cx - half - 1, cy - h + 2, w + 2, 1, pine);
  }
  if (scene === 3) {
    for (let k = 0; k < 51; k++) {
      const w = 7 + k * 0.105;
      rect(x - w, 133 + k, 2 * w, 1, 0xffd494);
      rect(x + 2, 133 + k, w - 2, 1, 0xbb7844);
    }
    for (let j = 0; j < 16; j++)
      rect(x - j, 118 + j, 2 * j + 1, 1, j > 13 ? oak : tile);
    rect(x - 3, 166, 6, 15, oak);
    for (const j of [145, 156]) rect(x - 1, j, 3, 5, leaf);
    for (let n = 0; n < 4; n++) {
      const a = (n * Math.PI) / 2 + 0.52,
        c = cos(a),
        s = sin(a);
      for (let j = 1; j <= 46; j++) {
        for (let i = 0; i < 9; i++) {
          if (i > 1 && j < 11) continue;
          const color =
            i < 2 || i === 8 || j % 5 === 0 ? oak : mix(sun, 0xfab863, 0.25);
          rect(x + c * j - s * i, 132 + s * j + c * i, 1.5, 1.5, color);
        }
      }
    }
    ellipse(x, 132, 4, 4, oak);
    ellipse(x - 1, 131, 2, 2, 0xffbc43);
    house(346, 183, 19, 15, tile, sun);
    house(398, 186, 26, 16, tile, sun);
    for (let i = 0; i < 24; i++)
      rect(315 + i * 5, 174 + abs(i - 11) * 0.91, 2, 7, oak);
  }
  if (scene === 4) {
    rect(x - 33, 159, 65, 23, pine);
    for (let i = -30; i <= 30; i++) {
      let h = floor(sqrt(900 - i * i));
      rect(
        x + i,
        158 - h,
        1,
        h + 1,
        mix(i < -8 ? mid : stone, tip, (30 - i) * 0.005),
      );
      dot(x + i, 158 - h, tip);
    }
    rect(x - 31, 157, 62, 3, leaf);
    for (let i = -29; i <= 28; i += 6)
      rect(x + i, 162, 3, 6, i % 4 === 1 ? sun : tip);
    for (let i = -2; i < 45; i++)
      for (let k = -5; k <= 5; k++)
        rect(
          x - i * 0.8 + k * 0.6,
          137 - i * 0.6 - k * 0.8,
          1.4,
          1.4,
          i % 12 === 0 ? tip : k >= 2 ? mid : shadow,
        );
    rect(x - 40, 106, 8, 9, tip);
    glow(x - 36, 108, 14, 0x9cfffd, 0.65);
    for (const t of [x - 35, x + 39, x + 47]) {
      const h = rand(30, 59);
      line(t, 187, t, 187 - h, leaf);
      rect(t - 1, 160, 3, 27, stone);
      glow(t, 187 - h, 8, flag, 0.86);
      rect(t - 1, 187 - h, 2, 2, 0xff5488);
    }
    for (let j = 0; j < 19; j++) {
      let dx = rand(-145, -61),
        h = rand(12, 36);
      rect(361 + dx, 219 - h, 10, h, stone, 0.9);
      for (let i = 0; i < h - 2; i += 4)
        rect(363 + dx, 221 - h + i, rand(1, 5), 1, tip, 0.6);
    }
  }
  if (scene === 5) {
    for (let j = 0; j < 60; j++) {
      let dx = floor(j * 0.06);
      for (let sign of [-1, 1]) {
        const w = x + sign * (23 + dx) - 3;
        rect(w, 123 + j, 7, 1, oak);
        rect(w, 123 + j, 5, 1, 0xe74426);
        if (j > 47) rect(w - 1, 123 + j, 9, 1, leaf);
      }
    }
    for (let i = -42; i <= 42; i++) {
      let y = 115 - floor(7 * (abs(i) / 42) ** 3);
      rect(x + i, y, 1, 9, tile);
      rect(x + i, y, 1, 4, leaf);
      dot(x + i, y, 0xffcd94);
      if (abs(i) < 36) rect(x + i, 133, 1, 4, tile);
    }
    rect(x - 4, 123, 9, 11, oak);
    rect(x - 2, 124, 5, 8, 0xffb255);
    for (let n = -2; n <= 2; n++) {
      let y = 141 - n * n * 1.6;
      line(x + n * 9, y, x + n * 9 + 9, 141 - (n + 1) ** 2 * 1.6, oak);
      rect(x + n * 9, y, 2, 6, sun);
    }
    for (const t of [x - 14, x + 14]) {
      rect(t - 1, 156, 3, 24, oak);
      rect(t - 3, 152, 7, 8, tile);
      rect(t - 2, 153, 5, 6, sun);
      rect(t - 5, 151, 11, 2, leaf);
      glow(t, 157, 13, 0xff994c, 0.9);
    }
    for (let i = 0; i < 21; i++)
      rect(x - 12 - i * 0.7, 180 + i * 2, 25 + 1.4 * i, 2, i % 2 ? pine : mid);
  }
  if (scene === 6) {
    function island(cx, y, w, s) {
      for (let i = -w; i < w; i++) {
        let f = 1 - abs(i) / w;
        const h = Math.max(
          1,
          f * w * (1 + 0.4 * ridge(i * 5, 4)) + 0.29 * w + rand(0, 3),
        );
        let c = mix(stone, leaf, 0.04 + (floor(i / 4) % 6) * 0.09 + f * 0.34);
        rect(cx + i, y, 1, h, c);
        rect(cx + i, y - 2, 1, rand(3, 7), s ? 0x679f44 : mid);
        rect(cx + i, y - 2, 1, 2, s ? 0x9bdf67 : far);
        if (rnd() < 0.09) fir(cx + i, y - 2, rand(5, 18), pine);
        if (rnd() < 0.12) rect(cx + i, y + 2, 1, rand(4, 16), 0x386146);
      }
      for (let k = 0; k < 3; k++) {
        const X = cx + floor((k - 1) * w * 0.59),
          l = k === 1 ? 9 : 4;
        for (let j = 0; j < 190 - y; j++) {
          for (let i = -l / 2; i <= l / 2; i++)
            dot(
              X + i + floor((j / 95) ** 2 * 6),
              y - 2 + j,
              mix(0x4abed5, sun, rnd() * 0.6 + (i < 0 ? 0.22 : 0)),
              Math.min(1, (190 - y - j) / 22),
            );
          if (j > 5) dot(X + rand(-l, l), j + y, sun, 0.84);
        }
      }
    }
    island(214, 112, 28, false);
    island(449, 87, 24, false);
    island(254, 151, 11, false);
    island(x, 100, 43, true);
    for (let k = -1; k <= 1; k++) {
      let h = k === 0 ? 44 : 26,
        X = x + k * 13;
      rect(X - 4, 102 - h, 9, h - 5, stone);
      rect(X - 4, 102 - h, 4, h - 5, far);
      for (let i = 0; i < 12; i++)
        rect(X - i * 0.5, 90 - h + i, 1 + i, 1, pine);
      rect(X - 1, 107 - h, 2, 5, sun);
    }
    line(x, 41, x, 51, pine);
    rect(x, 41, 9, 4, flag);
    for (let k = 0; k < 80; k++)
      ellipse(
        x + rand(-20, 20),
        rand(165, 181),
        rand(4, 14),
        rand(1, 5),
        sun,
        0.21,
      );
  }
  if (scene === 7) {
    const light = 0xffcc63;
    for (let i = 0; i < 120; i++) {
      let x0 = 311 + sin(i * 0.064) * 8 - i * 0.35;
      ellipse(
        floor(x0),
        145 - i,
        5 + floor(i / 9),
        rand(2, 5),
        0xffe4e1,
        0.12 * (1 - i / 122),
      );
    }
    for (let k = 0; k < 19; k++)
      fir(x + rand(-54, 66), 194, rand(20, 64), stone, tip);
    rect(x - 4, 121, 11, 58, pine);
    for (let i = 0; i < 24; i++)
      rect(x + 1 - i * 0.36, 100 + i, i * 0.72 + 1, 1, leaf);
    rect(x - 2, 126, 6, 8, light);
    glow(x + 1, 130, 14, light, 0.77);
    house(x + 23, 182, 35, 27, pine, light, true);
    house(x - 17, 181, 23, 21, pine, light, true);
    house(x - 35, 191, 20, 15, pine, light, true);
    house(x + 49, 202, 21, 18, pine, light, true);
  }
}
export function foreground(p) {
  const {
    scene,
    ellipse,
    rect,
    line,
    glow,
    dot,
    mix,
    rand,
    rnd,
    leaf,
    ink,
    shadow,
    pine,
    sun,
    tip,
    grass,
    ridge,
  } = p;
  if (scene === 3) {
    for (let i = 0; i < 280; i++) {
      const x = rand(0, 238),
        y = rand(290, 331),
        h = rand(7, 43);
      const t = rand(1, 12),
        c = mix(grass, ink, (y - 290) / 43);
      line(x, y, x + t, y - h, c);
      line(x + t, y - h, x + t + 5, y - h - 8, c);
      for (let j = 0; j < 6; j++) rect(x + t + j, y - h - j * 1.5, 1, 3, c);
    }
  }
  if (scene === 5) {
    function blossom(x, y, r) {
      for (let i = 0; i < 180; i++) {
        const a = rnd() * Math.PI * 2,
          d = rnd() * r;
        const u = x + floor(cos(a) * d),
          v = y + floor(sin(a) * d * 0.6);
        let col = mix(0xff94b5, 0x862755, (v - y + r * 0.4) / r);
        ellipse(u, v, rand(2, 8), rand(2, 5), col);
        for (let j = 0; j < 14; j++)
          rect(
            u + rand(-7, 7),
            v + rand(-7, 1),
            rand(1, 3),
            rand(1, 2),
            rnd() < 0.3 ? 0xffcfcd : 0xff6487,
            0.72,
          );
      }
    }
    for (let k = 0; k < 2; k++) {
      let s = k ? -1 : 1,
        base = k ? 580 : 63;
      for (let j = 0; j < 265; j++) {
        const x = base + s * (52 + sin(j / 45) * 23);
        rect(x, 304 - j, 34 - j / 9, 1, ink);
      }
      for (let i = 0; i < 18; i++) {
        let x = base + s * rand(19, 180),
          y = rand(10, 115);
        for (let j = 0; j < 5; j++) line(base + 42 * s + j, 166, x + j, y, ink);
        blossom(x, y, rand(19, 46));
      }
    }
    for (let i = 0; i < 380; i++) {
      let x = rand(0, 640),
        y = rand(34, 350);
      rect(x, y, rand(1, 3), rand(1, 2), 0xff8faf);
      dot(x + 2, y - 1, 0xffddd6);
    }
  }
  if (scene === 6) {
    for (let k = 0; k < 76; k++) {
      const x = rand(8, 623),
        y = rand(224, 344);
      if (abs(x - 310) < 113) continue;
      const w = rand(3, 13);
      rect(x - 1, y - w, 3, w * 1.32, tip, 0.7);
      ellipse(x, y - w, w, Math.ceil(w * 0.5), 0x33b6ba);
      rect(x - w, y - w, 2 * w, 1, 0xbcf9ea);
      glow(x, y - w, w * 2, 0x60f9f7, 0.64);
    }
  }
  if (scene === 7) {
    for (let x = 0; x < 640; x++)
      if (x < 254 || x > 411) {
        const y = (x < 254 ? 292 : 316) + floor(ridge(x + 52, 1) * 6);
        rect(x, y - 3, 1, rand(3, 7), tip, 0.85);
      }
    for (let i = 0; i < 1280; i++) {
      const x = rand(0, 640),
        y = rand(0, 380),
        w = i % 13 ? 1 : 2;
      rect(x, y, w, w, i % 2 ? tip : sun, rnd() * 0.65 + 0.22);
      if (i % 55 === 0) glow(x, y, 5, sun, 0.46);
    }
    for (let i = 0; i < 20; i++) {
      let x = rand(294, 367),
        y = rand(230, 266);
      rect(x, y, rand(1, 10), 1, 0xffde8f, 0.76);
    }
  }
}
