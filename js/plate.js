// Plate physics: vibration modes of a thin plate and its response to a driving force.
//
// A plate driven at one point by a sinusoidal force of frequency f responds as a sum of
// its normal modes. Each mode k has a shape phi_k(x, y) and a natural frequency f_k, and
// behaves like a damped oscillator:
//
//   c_k(f) = phi_k(drive) * f^2 / (Q * (f_k^2 - f^2 + i f f_k / Q))
//
// The f^2 factor turns displacement into acceleration, and dividing by Q normalises the
// response so a mode driven exactly at resonance has |c_k| = |phi_k(drive)| <= 1.
// Modes whose shape is zero at the drive point are not excited at all, exactly like a
// real plate bolted to a speaker at its centre.

export const N = 200; // field grid resolution (nodes over [-1, 1])
const PI = Math.PI;
const GX = new Float32Array(N);
for (let i = 0; i < N; i++) GX[i] = -1 + (2 * i) / (N - 1);

export const DRIVE_POINTS = {
  square: { center: [0, 0], off: [0.31, 0.19], edge: [0.97, 0.41] },
  circle: { center: [0, 0], off: [0.3, 0.12], edge: [0.95 * Math.cos(0.5), 0.95 * Math.sin(0.5)] },
};

export function makePlate(shape) {
  return shape === 'circle' ? circlePlate() : squarePlate();
}

// ---------------------------------------------------------------- square plate
// Free-edge square plate, approximated by the classic Chladni/Rayleigh modes
//   phi = cos(n pi u) cos(m pi v) +/- cos(m pi u) cos(n pi v),   u, v in [0, 1]
// with f_nm proportional to n^2 + m^2. The +/- pair is degenerate in theory; Poisson
// coupling splits it slightly in real plates, so the two patterns appear at
// neighbouring frequencies.
function squarePlate() {
  const F0 = 21, SPLIT = 0.035, MAX = 20, FMAX = 9000;
  const cosT = [];
  for (let n = 0; n <= MAX; n++) {
    const a = new Float32Array(N);
    for (let i = 0; i < N; i++) a[i] = Math.cos(n * PI * (GX[i] + 1) * 0.5);
    cosT.push(a);
  }
  const modes = [];
  for (let n = 0; n <= MAX; n++) {
    for (let m = n; m <= MAX; m++) {
      if (n === 0 && m === 0) continue;
      const f = F0 * (n * n + m * m);
      if (n === m) modes.push({ n, m, s: 0, f });
      else {
        modes.push({ n, m, s: 1, f: f * (1 + SPLIT) });
        modes.push({ n, m, s: -1, f: f * (1 - SPLIT) });
      }
    }
  }
  const list = modes.filter((md) => md.f < FMAX);
  for (const md of list) {
    if (md.s === 0) { md.norm = 1; continue; }
    let mx = 0;
    const cn = cosT[md.n], cm = cosT[md.m];
    for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) {
      const v = Math.abs(cn[i] * cm[j] + md.s * cm[i] * cn[j]);
      if (v > mx) mx = v;
    }
    md.norm = mx || 1;
  }
  const evalAt = (md, x, y) => {
    const u = (x + 1) / 2, v = (y + 1) / 2;
    const a = Math.cos(md.n * PI * u) * Math.cos(md.m * PI * v);
    if (!md.s) return a / md.norm;
    const b = Math.cos(md.m * PI * u) * Math.cos(md.n * PI * v);
    return (a + md.s * b) / md.norm;
  };
  const cache = new Map();
  const field = (md) => {
    let F = cache.get(md);
    if (F) return F;
    F = new Float32Array(N * N);
    const cn = cosT[md.n], cm = cosT[md.m], k = 1 / md.norm, s = md.s;
    for (let j = 0; j < N; j++) {
      const r = j * N, cmj = cm[j], cnj = cn[j];
      for (let i = 0; i < N; i++) F[r + i] = (cn[i] * cmj + s * cm[i] * cnj) * k;
    }
    cache.set(md, F);
    return F;
  };
  const label = (md) => (md.s === 0 ? `(${md.n}, ${md.m})` : `(${md.n}, ${md.m})${md.s > 0 ? '+' : '−'}`);
  const describe = (md) =>
    md.s === 0 ? `mode (${md.n}, ${md.m})` : `mode (${md.n}, ${md.m}) ${md.s > 0 ? 'symmetric' : 'antisymmetric'}`;
  const plate = {
    shape: 'square', modes: list, field, label, describe,
    setDrive([x, y]) { for (const md of list) md.c = evalAt(md, x, y); },
    inside: () => true,
  };
  return plate;
}

// ---------------------------------------------------------------- circular plate
// Free-edge circular plate (Kirchhoff plate theory, Poisson ratio 0.3). Mode shapes are
//   W = [J_n(k r) + C I_n(k r)] cos(n (theta - theta_drive))
// where k and C are fixed by the two free-edge conditions at r = 1:
//   bending moment  M_r = W'' + nu (W'/r - n^2 W / r^2)                     = 0
//   edge shear      V_r = (lap W)' - (1 - nu) n^2 (W'/r - W/r^2) / r       = 0
// Using lap J_n(kr) = -k^2 J_n and lap I_n(kr) = +k^2 I_n. The I_n term grows towards the
// rim, which is why the outer rings of a real plate move as much as the inner ones.
// The pattern orients itself to the drive point, as it does on a real plate.
const NU = 0.3, NMAX_C = 14, KMAX = 30;
const TRAP = 96;
const TH_T = Array.from({ length: TRAP + 1 }, (_, t) => (t * PI) / TRAP);
function trap(fn) {
  let s = 0.5 * (fn(TH_T[0]) + fn(TH_T[TRAP]));
  for (let t = 1; t < TRAP; t++) s += fn(TH_T[t]);
  return s / TRAP; // (1/pi) * integral over [0, pi]
}
// Bessel J_n and modified Bessel I_n from their integral forms (trapezoid rule is
// spectrally accurate for these periodic integrands).
const Jn = (n, x) => trap((t) => Math.cos(n * t - x * Math.sin(t)));
const In = (n, x) => trap((t) => Math.exp(x * Math.cos(t)) * Math.cos(n * t));
const Jd = (n, x) => (n === 0 ? -Jn(1, x) : 0.5 * (Jn(n - 1, x) - Jn(n + 1, x)));
const Id = (n, x) => (n === 0 ? In(1, x) : 0.5 * (In(n - 1, x) + In(n + 1, x)));

// Edge conditions for one radial function with value A, slope A1 = dR/dr, curvature A2,
// and laplacian-slope L1 = d/dr(lap R), all at r = 1.
function edge(n, A, A1, A2, L1) {
  return [A2 + NU * (A1 - n * n * A), L1 - (1 - NU) * n * n * (A1 - A)];
}
function edgeTerms(n, k) {
  const j = Jn(n, k), j1 = k * Jd(n, k);
  const j2 = -j1 - (k * k - n * n) * j; // from Bessel's equation, at r = 1
  const i = In(n, k), i1 = k * Id(n, k);
  const i2 = -i1 + (k * k + n * n) * i; // modified Bessel equation
  return { J: edge(n, j, j1, j2, -k * k * j1), I: edge(n, i, i1, i2, k * k * i1), i };
}
function det(n, k) {
  const { J, I, i } = edgeTerms(n, k);
  return (J[0] * I[1] - J[1] * I[0]) / i; // dividing by I_n(k) > 0 keeps it bounded
}

let CIRCLE_CACHE = null;
function circleModes() {
  if (CIRCLE_CACHE) return CIRCLE_CACHE;
  const C = 12, FMAX = 9000, RS = 512, modes = [];
  for (let n = 0; n <= NMAX_C; n++) {
    let k0 = Math.max(0.9, 0.85 * n), d0 = det(n, k0);
    for (let k = k0 + 0.02; k < KMAX; k += 0.02) {
      const d = det(n, k);
      if ((d < 0) !== (d0 < 0)) {
        // refine by bisection
        let a = k - 0.02, b = k, da = d0;
        for (let it = 0; it < 30; it++) {
          const m = 0.5 * (a + b), dm = det(n, m);
          if ((dm < 0) === (da < 0)) { a = m; da = dm; } else b = m;
        }
        const kk = 0.5 * (a + b), f = C * kk * kk;
        if (f < FMAX) {
          const { J, I } = edgeTerms(n, kk);
          const cI = -J[0] / I[0];
          // radial profile table
          const prof = new Float32Array(RS + 1);
          let mx = 0;
          for (let q = 0; q <= RS; q++) {
            const r = q / RS, v = Jn(n, kk * r) + cI * In(n, kk * r);
            prof[q] = v;
            if (Math.abs(v) > mx) mx = Math.abs(v);
          }
          for (let q = 0; q <= RS; q++) prof[q] /= mx;
          let circles = 0;
          for (let q = 8; q < RS; q++) if ((prof[q] < 0) !== (prof[q + 1] < 0)) circles++;
          modes.push({ n, m: circles, k: kk, f, prof });
        }
      }
      d0 = d;
    }
  }
  modes.sort((a, b) => a.f - b.f);
  return (CIRCLE_CACHE = modes);
}
const radial = (md, r) => {
  const p = r * 512, i = p | 0;
  if (i >= 512) return md.prof[512];
  const t = p - i;
  return md.prof[i] * (1 - t) + md.prof[i + 1] * t;
};

function circlePlate() {
  const modes = circleModes();
  const R = new Float32Array(N * N), TH = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    R[j * N + i] = Math.hypot(GX[i], GX[j]);
    TH[j * N + i] = Math.atan2(GX[j], GX[i]);
  }
  let theta0 = 0;
  const cache = new Map();
  const field = (md) => {
    let F = cache.get(md);
    if (F) return F;
    F = new Float32Array(N * N);
    for (let q = 0; q < N * N; q++) {
      const r = R[q];
      F[q] = r > 1.0 ? 0 : radial(md, r) * Math.cos(md.n * (TH[q] - theta0));
    }
    cache.set(md, F);
    return F;
  };
  const label = (md) => `${md.n}d · ${md.m}c`;
  const describe = (md) =>
    `${md.n} nodal diameter${md.n === 1 ? '' : 's'}, ${md.m} circle${md.m === 1 ? '' : 's'}`;
  return {
    shape: 'circle', modes, field, label, describe,
    setDrive([x, y]) {
      theta0 = Math.atan2(y, x);
      cache.clear();
      const r = Math.hypot(x, y);
      for (const md of modes) md.c = radial(md, r);
    },
    inside: (x, y) => x * x + y * y < 1,
  };
}

// ---------------------------------------------------------------- response

function modeResponse(md, f, Q) {
  const D = md.f * md.f - f * f, E = (f * md.f) / Q;
  const g = (md.c * f * f) / Q / (D * D + E * E);
  return [g * D, -g * E];
}

const scratch = { re: new Float32Array(N * N), im: new Float32Array(N * N), g2: new Float32Array(N * N) };

/**
 * Acceleration field of the plate, in units of g, written into `out`.
 * Peaks at different frequencies add in energy (their cross terms average out over time);
 * modes driven at the same frequency add coherently, with phase.
 * Returns the dominant mode and the largest value in the field.
 */
export function computeGamma(plate, peaks, Q, power, out) {
  const { re, im, g2 } = scratch;
  g2.fill(0);
  let dom = null, domW = 0;
  for (const p of peaks) {
    if (!(p.a > 1e-4) || p.f < 15) continue;
    const resp = [];
    let mx = 0;
    for (const md of plate.modes) {
      if (Math.abs(md.c) < 1e-3) continue;
      const [a, b] = modeResponse(md, p.f, Q);
      const w = Math.hypot(a, b);
      if (w > mx) mx = w;
      resp.push([md, a, b, w]);
    }
    if (!resp.length) continue;
    resp.sort((u, v) => v[3] - u[3]);
    const keep = resp.filter((r, i) => i < 14 && r[3] > mx * 0.03);
    if (keep[0][3] * p.a > domW) { domW = keep[0][3] * p.a; dom = keep[0][0]; }
    re.fill(0); im.fill(0);
    for (const [md, a, b] of keep) {
      const F = plate.field(md);
      for (let q = 0; q < F.length; q++) { const v = F[q]; re[q] += a * v; im[q] += b * v; }
    }
    const a2 = p.a * p.a;
    for (let q = 0; q < g2.length; q++) g2[q] += a2 * (re[q] * re[q] + im[q] * im[q]);
  }
  let peak = 0;
  for (let q = 0; q < out.length; q++) {
    const v = power * Math.sqrt(g2[q]);
    out[q] = v;
    if (v > peak) peak = v;
  }
  return { dom, peak };
}

/** Overall response of the plate vs frequency (for the resonance curve). */
export function responseCurve(plate, Q, freqs) {
  const out = new Float32Array(freqs.length);
  freqs.forEach((f, i) => {
    let s = 0;
    for (const md of plate.modes) {
      if (Math.abs(md.c) < 1e-3) continue;
      const [a, b] = modeResponse(md, f, Q);
      s += a * a + b * b;
    }
    out[i] = Math.sqrt(s);
  });
  return out;
}

/** Modes the current drive point can excite, sorted by frequency. */
export function resonances(plate, fmin = 40, fmax = 5000) {
  return plate.modes
    .filter((md) => Math.abs(md.c) > 0.3 && md.f >= fmin && md.f <= fmax)
    .sort((a, b) => a.f - b.f);
}
