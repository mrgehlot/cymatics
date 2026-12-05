// Sand grains on a vibrating plate, and the renderer that draws them.
//
// Physics: a grain resting on a plate that oscillates with peak acceleration A is only
// thrown into the air when A exceeds gravity, i.e. when Gamma = A / g > 1. Below that it
// stays put. Above it, every bounce lands at a random nearby spot, with the hop length
// growing with how far Gamma exceeds 1. The result is a random walk whose step size
// depends on position: grains keep moving until they reach the region around a nodal
// line where Gamma < 1, where they stop. That is the mechanism behind Chladni figures.

import { N } from './plate.js?v=6';

export class Sand {
  constructor(max = 120000) {
    this.max = max;
    this.x = new Float32Array(max);
    this.y = new Float32Array(max);
    this.h = new Float32Array(max); // current hop height (visual)
    this.shade = new Uint8Array(max);
    this.n = 0;
  }

  sprinkle(n, shape) {
    this.n = Math.min(n, this.max);
    for (let i = 0; i < this.n; i++) this.place(i, shape);
  }

  resize(n, shape) {
    const old = this.n;
    this.n = Math.min(n, this.max);
    for (let i = old; i < this.n; i++) this.place(i, shape);
  }

  place(i, shape) {
    let x, y;
    do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; }
    while (shape === 'circle' && x * x + y * y > 0.98);
    this.x[i] = x * 0.985; this.y[i] = y * 0.985; this.h[i] = 0;
    this.shade[i] = (Math.random() * 255) | 0;
  }

  /** Advance by dt seconds in the acceleration field G (units of g, N x N grid). */
  step(G, dt, shape) {
    const X = this.x, Y = this.y, H = this.h, n = this.n;
    const s = (N - 1) * 0.5;
    const K = 0.1 * Math.min(dt * 60, 3); // hop length per unit of excess acceleration, per frame
    const settle = Math.pow(0.55, dt * 60);
    const circle = shape === 'circle';
    for (let p = 0; p < n; p++) {
      let x = X[p], y = Y[p];
      // bilinear sample of Gamma at the grain
      const gx = (x + 1) * s, gy = (y + 1) * s;
      let i = gx | 0, j = gy | 0;
      if (i > N - 2) i = N - 2; if (j > N - 2) j = N - 2;
      const tx = gx - i, ty = gy - j, q = j * N + i;
      const g = (G[q] * (1 - tx) + G[q + 1] * tx) * (1 - ty) + (G[q + N] * (1 - tx) + G[q + N + 1] * tx) * ty;
      const e = g - 1;
      if (e > 0) {
        const a = e > 2.5 ? 2.5 : e;
        const len = K * a;
        x += (Math.random() - 0.5) * len;
        y += (Math.random() - 0.5) * len;
        const hop = a * Math.random();
        H[p] = hop > H[p] * settle ? hop : H[p] * settle;
        if (circle) {
          const r2 = x * x + y * y;
          if (r2 > 0.985 * 0.985) { const r = Math.sqrt(r2), k = (2 * 0.985 - r) / r; x *= k; y *= k; }
        } else {
          if (x > 0.995) x = 1.99 - x; else if (x < -0.995) x = -1.99 - x;
          if (y > 0.995) y = 1.99 - y; else if (y < -0.995) y = -1.99 - y;
        }
        X[p] = x; Y[p] = y;
      } else {
        H[p] *= settle;
      }
    }
  }
}

// ---------------------------------------------------------------- renderer

const pack = (r, g, b) => (255 << 24) | (b << 16) | (g << 8) | r;

const SAND = [];
for (let i = 0; i < 256; i++) {
  const t = i / 255, k = 0.78 + 0.22 * t;
  SAND.push([Math.round(232 * k), Math.round(220 * k), Math.round(192 * k)]);
}

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = 0;
  }

  resize(px, shape) {
    const W = Math.max(200, Math.min(1400, Math.round(px)));
    if (W === this.W && shape === this.shape) return;
    this.W = W; this.shape = shape;
    this.cv.width = W; this.cv.height = W;
    this.img = this.ctx.createImageData(W, W);
    this.buf = new Uint32Array(this.img.data.buffer);
    this.bg = new Uint32Array(W * W);
    this.bgRGB = new Uint8ClampedArray(W * W * 3);
    this.gridIdx = new Int32Array(W * W);
    this.mask = new Uint8Array(W * W);
    this.gs = Math.max(1, Math.round(W / 620));
    const c = W / 2;
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / c - 1, v = (y + 0.5) / c - 1;
        const q = y * W + x;
        this.gridIdx[q] = Math.round((v + 1) * 0.5 * (N - 1)) * N + Math.round((u + 1) * 0.5 * (N - 1));
        let r, g, b;
        const inside = shape === 'circle' ? u * u + v * v <= 1 : true;
        this.mask[q] = inside ? 1 : 0;
        if (!inside) { r = 11; g = 12; b = 14; }
        else {
          // dark anodised plate, soft top-left light, brushed grain
          const light = 0.55 + 0.45 * Math.max(0, 1 - Math.hypot(u + 0.45, v + 0.55) * 0.55);
          const brush = (Math.sin(v * 900 + Math.sin(u * 7) * 3) * 0.5 + 0.5) * 0.06 + Math.random() * 0.05;
          const base = 26 * light + 30 * brush;
          r = base; g = base * 1.04; b = base * 1.12;
          if (shape === 'circle') {
            const d = 1 - Math.sqrt(u * u + v * v);
            if (d < 0.012) { const k = 1 + (0.012 - d) * 40; r *= k; g *= k; b *= k; }
          }
        }
        this.bgRGB[q * 3] = r; this.bgRGB[q * 3 + 1] = g; this.bgRGB[q * 3 + 2] = b;
        this.bg[q] = pack(r | 0, g | 0, b | 0);
      }
    }
  }

  draw(sand, G, showMap) {
    const { W, buf, gs } = this;
    if (showMap) {
      const idx = this.gridIdx, rgb = this.bgRGB;
      for (let q = 0; q < W * W; q++) {
        const g = G[idx[q]];
        let r = rgb[q * 3], gg = rgb[q * 3 + 1], b = rgb[q * 3 + 2];
        if (this.mask[q]) {
          if (g < 1) {
            // still zone: where sand can rest
            const t = (1 - g) * 0.5;
            r += 20 * t; gg += 60 * t; b += 70 * t;
          } else {
            // moving zone: warmer with stronger vibration
            const t = Math.min(1, (g - 1) / 3);
            r += 120 * t; gg += 40 * t; b += 10 * t;
          }
        }
        buf[q] = pack(r > 255 ? 255 : r | 0, gg > 255 ? 255 : gg | 0, b > 255 ? 255 : b | 0);
      }
    } else buf.set(this.bg);

    const X = sand.x, Y = sand.y, H = sand.h, S = sand.shade, n = sand.n;
    const c = W / 2, lift = gs * 3.2, lim = W - gs - 1;
    for (let p = 0; p < n; p++) {
      let px = ((X[p] + 1) * c) | 0, py = ((Y[p] + 1) * c) | 0;
      if (px < 0) px = 0; else if (px > lim) px = lim;
      if (py < 0) py = 0; else if (py > lim) py = lim;
      const col = SAND[S[p]];
      const h = H[p];
      if (h > 0.08) {
        // airborne grain: faint shadow where it will land, grain lifted and lit
        const q0 = py * W + px;
        const sh = buf[q0];
        buf[q0] = (sh & 0xff000000) | (((sh >> 17) & 0x7f) << 16) | (((sh >> 9) & 0x7f) << 8) | ((sh >> 1) & 0x7f);
        py -= (h * lift) | 0;
        if (py < 0) py = 0;
        const k = 1 + h * 0.08;
        const v = pack(Math.min(255, col[0] * k) | 0, Math.min(255, col[1] * k) | 0, Math.min(255, col[2] * k) | 0);
        for (let dy = 0; dy < gs; dy++) { const r = (py + dy) * W + px; for (let dx = 0; dx < gs; dx++) buf[r + dx] = v; }
      } else {
        const v = pack(col[0], col[1], col[2]);
        for (let dy = 0; dy < gs; dy++) { const r = (py + dy) * W + px; for (let dx = 0; dx < gs; dx++) buf[r + dx] = v; }
      }
    }
    this.ctx.putImageData(this.img, 0, 0);
  }
}
