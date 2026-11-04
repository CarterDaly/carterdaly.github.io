/**
 * East River Bridge Sunrise — the hero's background.
 *
 * Ported from "east-river-bridge-sunrise" in ASCII Magic's library
 * (github.com/kailashsr38/ascii-magic-art), MIT licensed; notice below.
 *
 * The original paints a fixed 192×108 grid. This port evaluates the same
 * scene per character cell in the original's world coordinates, so it can
 * be set at any density and framed for any viewport: wide screens crop the
 * native frame, tall ones extend it with more river below. Hand-placed
 * pixel art (skyline, towers, traffic, the tug) keeps its exact geometry;
 * gradients, cables, arches, clouds and the sun are evaluated continuously
 * so they stay smooth at high density.
 *
 * Colour follows the site's system: each cell's colour is reduced to
 * luminance and set in the dense ASCII look, glyph weight and tone carrying
 * the light in the tertiary neutral. Oxblood is reserved for one
 * micro-detail: the tail lights heading out across the deck.
 *
 * Given a glow canvas, the renderer also runs ./bridgeLight: the sun, lamps
 * and sunlit sky bloom, and the sun's path on the river shimmers instead of
 * sitting still. Without one it draws exactly the flat version.
 *
 * ---
 * MIT License
 *
 * Copyright (c) 2026 ASCII Magic (ascii-magic.com)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a
 * copy of this software and associated documentation files (the
 * "Software"), to deal in the Software without restriction, including
 * without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit
 * persons to whom the Software is furnished to do so, subject to the
 * following conditions:
 *
 * The above copyright notice and this permission notice shall be included
 * in all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
 * OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
 * NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 * OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
 * USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

import { createLightPass } from "./bridgeLight";

/** One character of the hero copy, section-relative, as laid out at rest. */
export type Glyph = {
  ch: string;
  font: string; // CSS font shorthand
  size: number; // font size, px
  left: number;
  right: number;
  top: number;
  bottom: number;
  baseline: number;
};

export type BridgeOptions = {
  reducedMotion: boolean;
  /** The hero copy's characters; the art thins around their letterforms. */
  textGlyphs: () => Glyph[];
  /** Turns on the light pass; null keeps the flat version. */
  glowCanvas?: HTMLCanvasElement | null;
};

// ── Tuning knobs ────────────────────────────────────────────────────────
// Glyph grid
const GLYPH_REM = 0.36; // ≈5.4px at the 15px root: photographic density
const GLYPH_REM_NARROW = 0.4;
const NARROW_PX = 640;
const CELL_W = 0.6; // JetBrains Mono advance per em
const CELL_H = 1.0; // rows touch, as in printed ASCII
const FPS = 15; // the piece's own rate
const SLICE_MS = 8; // the static picture is built in slices this long, so it never blocks the page
const FONT = '"JetBrains Mono", "SFMono-Regular", Menlo, monospace';
// Framing, in world units (one unit = one cell of the original)
const NATIVE_W = 192;
const NATIVE_H = 108;
const FOCUS = [38, 12, 128, 100]; // x0 y0 x1 y1: the near tower, the sun, the deck and the tug
const MAX_EXT_X = 22; // how far wide screens may run past the native frame, each side
const SUN_ABOVE_COPY = 0.5; // portrait: the sun sits this far down the free band above the copy
const SUN_CLEAR_REM = 2; // landscape: gap kept between the copy's right edge and the sun
// Tone: luminance → glyph weight and alpha. The floor sits just under the
// top of the sky, so the bridge and the deep river drop out to negative
// space and the sunrise carries the density.
const Y_LO = 0.2;
const Y_HI = 0.95;
const GLYPH_GAMMA = 0.9;
const TONE_GAMMA = 1.1;
const TONE_MIN = 0.04;
const TONE_MAX = 0.94;
// Copy mask: the art thins around the copy's actual letterforms (not its
// line boxes), so the fade begins right at each stroke. The fade scales with
// each line's type size, so the halo stays in proportion: wide and soft
// around the headline, close around the small text.
const MASK_FLOOR = 0.05; // art presence directly behind the type
const MASK_PAD_REM = 0;
const MASK_FALL_EM = 0.5; // fade distance as a share of the type size (0.5 ≈ 2.5rem at the headline)
const MASK_FALL_MIN_REM = 1.5; // but never tighter than this, so small text keeps a cushion
const MASK_CURVE = 2; // ease-out power: higher = art returns faster at the letter edge; 1 = linear
const MASK_STEP = 1.5; // css px per cell of the letterform distance field
// Entrance: the frame opens from the horizon while the sun clears the skyline
const REVEAL_S = 2.4;
const SUN_RISE = 16; // world units below its resting place
const SUN_RISE_S = 4.5;
const STILL_T = 14; // the moment a reduced-motion still shows
// Light pass (only with a glow canvas)
// Each emitter: [halo, scatter]. Only the sun and its sky feed the wide
// scatter; lamps and glitter stay points with a tight halo.
const BRIGHT_LO = 0.6; // static colours above this luminance start to emit…
const BRIGHT_HI = 0.92; // …and emit fully here: the sky around the sun, sunlit windows
const SKY_EMIT = [0.3, 0.35];
const SUN_EMIT = [1, 1.2];
const LAMP_EMIT = 1.1; // halo only; a lamp is one pixel of the original, so it emits hard
const TAIL_EMIT = 3.5; // oxblood
const CABIN_EMIT = 0.8;
const GLINT_EMIT = 0.45; // concentrated on the path's centre line, so it sparkles rather than fogs
const GLINT_ROLL = 0.22; // the glitter's swell rolling toward the viewer, noise units/s
const GLINT_SWAY = 0.5; // and its sideways shimmer, rad/s

const INK_CSS = "#d8cfc4"; // --accent-tertiary
const OXBLOOD_CSS = "#8a101e"; // --accent-secondary
// The dense ASCII ramp, light → heavy
const RAMP = " .'`^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";
const RAMP_TOP = RAMP.length - 1;
const TONES = 31;

// ── Helpers from the piece and its kit ──────────────────────────────────
type RGB = [number, number, number];
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (t: number) => t * t * (3 - 2 * t);
const mod = (a: number, n: number) => ((a % n) + n) % n;
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
type Stops = [number, RGB][];
const stops = (s: [number, string][]): Stops => s.map(([t, h]) => [t, hex(h)]);
const rampC = (s: Stops, t: number): RGB => {
  t = clamp(t);
  for (let i = 1; i < s.length; i++)
    if (t <= s[i][0]) return mix(s[i - 1][1], s[i][1], (t - s[i - 1][0]) / (s[i][0] - s[i - 1][0] || 1));
  return s[s.length - 1][1];
};
const hash = (a: number, b: number) => {
  let h = Math.imul(a * 374761393 + b * 668265263, 1274126177);
  h ^= h >>> 15;
  return ((Math.imul(h, 2246822519) ^ (h >>> 13)) >>> 0) / 4294967296;
};
function hash2(x: number, y: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise2(x: number, y: number, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = smoothstep(x - xi), yf = smoothstep(y - yi);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return lerp(lerp(a, b, xf), lerp(c, d, xf), yf);
}
function fbm(x: number, y: number, octaves = 4, seed = 0) {
  let v = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    v += amp * noise2(x * f, y * f, seed + i * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return v / norm;
}
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp(x), 3);

// ── The scene ───────────────────────────────────────────────────────────
const SKY = 0, CITY = 1, WATER = 2, BRIDGE = 3;
const HZ = 79;
const SUN: [number, number] = [112, 54];
const SR = 7;
const deckY = (x: number) => lerp(88, 74, (x + 5) / 200);
const deckTh = (x: number) => lerp(5, 2, (x + 5) / 200);

const SKY_STOPS = stops([[0, "#3a3a78"], [0.22, "#5a4a8a"], [0.42, "#8a5a90"], [0.6, "#c06a88"], [0.75, "#e88a7c"], [0.88, "#f8aa78"], [1, "#fcc888"]]);
const WATER_STOPS = stops([[0, "#6a4c84"], [0.2, "#4a3c7a"], [0.55, "#3a3470"], [0.8, "#2a2858"], [1, "#1c1c44"]]);
const GLOW = hex("#fcc888");
const SKY_ABOVE = hex("#1e1e44"); // tall screens: the sky deepens above the native frame
const EDGE = hex("#b47e8c"), FAR = hex("#9a6a86"), NEAR = hex("#80587e"), BASE = hex("#6a4a74");
const WIN_A = hex("#f0a878"), WIN_B = hex("#d08870");
const PATH_A = hex("#f8c088"), PATH_B = hex("#e89878");
const ST = hex("#2c2032"), ST2 = hex("#46303e"), LIT = hex("#6a4448"), INK = hex("#140e1c"), CAB = hex("#1e1626");
const SUN_CORE = hex("#fff6dc"), SUN_RIM = hex("#ffe6a8");
const HEAD = hex("#f4c890"), TAIL = hex("#e83a3a"), RED = hex("#c84a3a");
const SMOKE = hex("#9a8a9a"), SMOKE2 = hex("#b8a8b0"), GULL = hex("#e0d0d8"), WAKE = hex("#f0a090");

// [cx, top, width, scale]
type Tower = [number, number, number, number];
const T1: Tower = [52, 15, 24, 1];
const T2: Tower = [160, 46, 11, 0.45];
const A: [number, number] = [T1[0] - 6, T1[1] + 1];
const B: [number, number] = [T1[0] + 6, T1[1] + 1];
const Cc: [number, number] = [T2[0] - 2.5, T2[1] + 1];
const D: [number, number] = [T2[0] + 2.5, T2[1] + 1];
type Pt = [number, number];
const SPANS: [Pt, Pt, Pt][] = [[[-30, 78], [10, 66], A], [B, [106, 108], Cc], [D, [180, 62], [215, 54]]];
const STAYS: [number, number, number, number][] = [];
for (let k = 1; k <= 6; k++) {
  STAYS.push([B[0], B[1] + 2, B[0] + k * 8, deckY(B[0] + k * 8)]);
  STAYS.push([A[0], A[1] + 2, A[0] - k * 8, deckY(A[0] - k * 8)]);
}
for (let k = 1; k <= 5; k++) {
  STAYS.push([Cc[0], Cc[1] + 1, Cc[0] - k * 5, deckY(Cc[0] - k * 5)]);
  STAYS.push([D[0], D[1] + 1, D[0] + k * 5, deckY(D[0] + k * 5)]);
}
const PIER_FOOT = NATIVE_H + 2; // where the piers meet the river
const PIER_REFLECT = 26; // tall screens: how far their reflections run

// The skyline: the original's chain of towers, continued right and mirrored
// left so wide frames find buildings past the native edges
const SKYLINE: [number, number, number][] = [];
for (let x = -2; x < NATIVE_W + MAX_EXT_X + 2;) {
  const w = 4 + Math.floor(hash(x, 1) * 8);
  let h = 8 + Math.floor(hash(x, 2) * 16 + 10 * Math.max(0, Math.sin((x - 100) / 30)));
  if (x > 128 && x < 175) h += 10;
  SKYLINE.push([x, w, h]);
  x += w + (hash(x, 3) < 0.25 ? 1 : 0);
}
for (let x = -2; x > -MAX_EXT_X - 2;) {
  const w = 4 + Math.floor(hash(x, 11) * 8);
  const x0 = x - w - (hash(x, 13) < 0.25 ? 1 : 0);
  SKYLINE.unshift([x0, w, 8 + Math.floor(hash(x0, 2) * 16 + 10 * Math.max(0, Math.sin((x0 - 100) / 30)))]);
  x = x0;
}
SKYLINE.push([143, 7, 50]); // the spire tower

// Which skyline buildings cover each integer column, in draw order
const CITY_COLS = new Map<number, number[]>();
SKYLINE.forEach(([x0, w], k) => {
  for (let X = x0; X < x0 + w; X++) {
    const list = CITY_COLS.get(X);
    if (list) list.push(k);
    else CITY_COLS.set(X, [k]);
  }
});

function cityAt(X: number, Y: number, buildings: number[]): RGB | null {
  let col: RGB | null = null;
  for (const k of buildings) {
    const [x0, w, h] = SKYLINE[k];
    const top = HZ - h;
    if (h === 50) {
      if (Y >= top - 6 && Y < top) {
        const inset = Math.floor((top - Y) / 3);
        if (X >= x0 + 1 + inset && X < x0 + w - 1 - inset) col = NEAR;
      }
      if (Y >= top - 16 && Y < top - 6 && X === x0 + 3) col = BASE;
    }
    if (Y < top || Y >= HZ) continue;
    col = X === x0 + w - 1 ? EDGE : mix(h < 20 ? FAR : NEAR, BASE, ((Y - top) / Math.max(1, h)) * 0.6);
    if (
      Y >= top + 2 && Y < HZ - 1 && (Y - top - 2) % 3 === 0 &&
      X >= x0 + 1 && X < x0 + w - 1 && (X - x0 - 1) % 2 === 0 && hash(X * 7, Y) < 0.3
    ) col = hash(X, Y) < 0.5 ? WIN_A : WIN_B;
  }
  return col;
}

// Main cable through one span at x: its y
function cableAt(span: [Pt, Pt, Pt], x: number): number | null {
  const [a, c, b] = span;
  if (x < a[0] || x > b[0]) return null;
  const qa = a[0] - 2 * c[0] + b[0], qb = 2 * (c[0] - a[0]), qc = a[0] - x;
  let s: number;
  if (Math.abs(qa) < 1e-9) s = -qc / qb;
  else {
    const r = Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc));
    s = (-qb + r) / (2 * qa);
    if (s < -1e-6 || s > 1 + 1e-6) s = (-qb - r) / (2 * qa);
  }
  s = clamp(s);
  return (1 - s) ** 2 * a[1] + 2 * (1 - s) * s * c[1] + s * s * b[1];
}
const SUSPENDER_ANCHOR = SPANS.map((sp) => (sp[0][0] < 0 ? 0 : Math.round(sp[0][0] + 0.02 * (sp[1][0] - sp[0][0]))));

function segDist(px: number, py: number, x0: number, y0: number, x1: number, y1: number) {
  const vx = x1 - x0, vy = y1 - y0;
  const t = clamp(((px - x0) * vx + (py - y0) * vy) / (vx * vx + vy * vy));
  return Math.hypot(px - x0 - vx * t, py - y0 - vy * t);
}

const TOWERS = [T1, T2];
const FOOTING_TOP = TOWERS.map(([cx]) => Math.round(HZ + (cx < 100 ? 18 : 2)));

// Everything about the scene that depends only on x, worked out once per
// column of cells rather than once per cell
type Column = {
  x: number;
  X: number;
  buildings: number[];
  pier: boolean[]; // under each tower's footing
  deckY: number;
  deckTh: number;
  cables: [number, number][]; // top and bottom of each main cable crossing here
  hangers: [number, number][]; // first row and deck of each suspender here
  stays: number[];
  body: boolean[];
  rx: number[];
  cornice: boolean[];
  arch: number[]; // the pointed arch's top at x, or NaN outside an arch
};

function columnAt(x: number): Column {
  const X = Math.round(x);
  const col: Column = {
    x, X,
    buildings: CITY_COLS.get(X) ?? [],
    pier: [], deckY: deckY(x), deckTh: deckTh(x),
    cables: [], hangers: [], stays: [], body: [], rx: [], cornice: [], arch: [],
  };
  SPANS.forEach((span, si) => {
    const lo = cableAt(span, Math.max(span[0][0], x - 0.5)), hi = cableAt(span, Math.min(span[2][0], x + 0.5));
    if (lo !== null && hi !== null && x >= span[0][0] && x <= span[2][0])
      col.cables.push([Math.min(lo, hi), Math.max(lo, hi)]);
    const start = span[0][0] + 0.02 * (span[1][0] - span[0][0]);
    if (X < Math.round(start) || X >= span[2][0] || mod(X - SUSPENDER_ANCHOR[si], 3) !== 0) return;
    if (Math.abs(X - T1[0]) < 14 || Math.abs(X - T2[0]) < 7) return;
    const at = cableAt(span, X);
    if (at !== null) col.hangers.push([Math.round(at) + 2, deckY(X)]);
  });
  STAYS.forEach(([sx0, , sx1], k) => {
    if (x >= Math.min(sx0, sx1) - 1 && x <= Math.max(sx0, sx1) + 1) col.stays.push(k);
  });
  for (const [cx, top, w, sc] of TOWERS) {
    col.body.push(X >= Math.round(cx - w / 2) && X <= Math.round(cx + w / 2));
    col.rx.push(X - (cx - w / 2));
    col.cornice.push(X >= Math.round(cx - w / 2 - sc) && X <= Math.round(cx + w / 2 + sc));
    col.pier.push(X >= Math.round(cx - w / 2 - 2) && X <= cx + w / 2 + 2);
    const aw = w * 0.27, gap = w * 0.12, aTop = top + 8 * sc;
    let arch = NaN;
    for (const ax of [cx - gap / 2 - aw, cx + gap / 2]) {
      if (X < Math.floor(ax + 0.5) || X >= ax + aw - 0.3) continue;
      arch = aTop + Math.pow(Math.abs((x + 0.5 - ax) / aw - 0.5) * 2, 0.7) * aw * 0.9;
    }
    col.arch.push(arch);
  }
  return col;
}

function skyAt(x: number, y: number): RGB {
  let c = rampC(SKY_STOPS, y / HZ);
  if (y < 0) c = mix(c, SKY_ABOVE, clamp(-y / 60));
  return mix(c, GLOW, clamp(1 - Math.hypot(x - SUN[0], (y - SUN[1]) * 1.2) / 50) * 0.55);
}

// Sky and skyline: what the river mirrors and the arches open onto
function aboveAt(col: Column, y: number, out: { c: RGB; l: number }) {
  const city = col.buildings.length ? cityAt(col.X, Math.round(y), col.buildings) : null;
  out.c = city ?? skyAt(col.x, y);
  out.l = city ? CITY : SKY;
}

// The sun's broken path on the river: blend weight at a point, 0 = none.
// t = null is the original's still path; the light pass animates it.
function glintAt(x: number, y: number, t: number | null) {
  const v = (y - HZ) / (NATIVE_H - HZ), vw = Math.min(v, 1), w = 3 + vw * 12, dx = Math.abs(x - SUN[0]);
  if (dx >= w) return 0;
  const n = t !== null ? noise2(x / 3 + Math.sin(t * GLINT_SWAY + y * 0.9) * 0.45, y * 1.2 - t * GLINT_ROLL, 6) : noise2(x / 3, y * 1.2, 6);
  if (n <= 0.42 + (dx / w) * 0.3) return 0;
  // Past the native frame it keeps its width and fades out down the river
  return Math.max(0, (0.85 - vw * 0.3) * (1 - Math.max(0, y - NATIVE_H) / 110));
}
const glintColor = (y: number) => ((y - HZ) / (NATIVE_H - HZ) < 0.3 ? PATH_A : PATH_B);

function backgroundAt(col: Column, y: number, out: { c: RGB; l: number }, withGlint = true) {
  if (y < HZ) return aboveAt(col, y, out);
  const x = col.x, v = (y - HZ) / (NATIVE_H - HZ);
  let c = rampC(WATER_STOPS, v);
  if (fbm(x / 14, y * 0.8, 3, 5) > 0.55) {
    aboveAt(col, HZ - 1 - (y - HZ) * 2, out);
    c = mix(c, out.c, 0.35);
  }
  const g = withGlint ? glintAt(x, y, null) : 0;
  if (g > 0) c = mix(c, glintColor(y), g);
  // Below the native frame the piers' reflections trail off into the river
  const fade = 1 - (y - PIER_FOOT) / PIER_REFLECT;
  if (y >= PIER_FOOT - 0.5 && fade > 0 && (col.pier[0] || col.pier[1]))
    c = mix(c, INK, 0.6 * fade * (noise2(x / 2, y * 0.9, 9) > 0.35 ? 1 : 0.45));
  out.c = c;
  out.l = WATER;
}

/** The static picture at one world point: background, then the bridge. */
function sceneAt(col: Column, y: number, out: { c: RGB; l: number }, withGlint = true) {
  backgroundAt(col, y, out, withGlint);
  let c = out.c, l = out.l;
  const X = col.X, Y = Math.round(y);
  // Towers, then their cornices
  TOWERS.forEach(([, top, w, sc], k) => {
    if (col.body[k] && Y >= top && Y < PIER_FOOT) {
      const rx = col.rx[k];
      c = rx > w - 2.5 * sc ? LIT : rx < 1 ? ST2 : Y % Math.max(2, Math.round(6 * sc)) === 0 ? INK : ST;
      l = BRIDGE;
    }
    if (col.cornice[k]) {
      if (Y === top || Y === top + Math.round(4 * sc)) { c = ST2; l = BRIDGE; }
      else if (Y === top + 1) { c = INK; l = BRIDGE; }
    }
  });
  // Gothic arches open back onto the background
  TOWERS.forEach(([cx, top, , sc], k) => {
    if (Number.isNaN(col.arch[k]) || Y < Math.floor(top + 8 * sc) || Y >= deckY(cx) - 0.5 || y + 0.5 < col.arch[k]) return;
    backgroundAt(col, y, out, withGlint);
    c = out.c;
    l = out.l;
  });
  // Deck with a truss band
  if (y >= col.deckY - 0.5 && y < col.deckY + col.deckTh - 0.5) {
    c = (y + 0.5 - col.deckY) / col.deckTh < 0.25 ? ST2 : mod(X + Y, 3) === 0 ? CAB : INK;
    l = BRIDGE;
  }
  // Main cables, then the suspenders hung from them
  for (const [top, bot] of col.cables) {
    if (y >= top - 0.5 && y < bot + 0.5) { c = CAB; l = BRIDGE; }
    else if (y >= bot + 0.5 && y < bot + 1.5) { c = INK; l = BRIDGE; }
  }
  for (const [first, deck] of col.hangers)
    if (Y >= first && Y < deck) { c = mix(c, ST2, 0.8); l = BRIDGE; }
  // Diagonal stays
  for (const k of col.stays) {
    const [sx0, sy0, sx1, sy1] = STAYS[k];
    if (y < Math.min(sy0, sy1) - 1 || y > Math.max(sy0, sy1) + 1) continue;
    if (segDist(col.x, y, sx0, sy0, sx1, sy1) < 0.55) { c = mix(c, ST2, 0.8); l = BRIDGE; }
  }
  // Pier footings
  TOWERS.forEach((_, k) => {
    if (col.pier[k] && Y >= FOOTING_TOP[k] && Y < PIER_FOOT) { c = INK; l = BRIDGE; }
  });
  out.c = c;
  out.l = l;
}

// ── Distance to the copy's letterforms ──────────────────────────────────
// Exact squared Euclidean distance transform, one dimension at a time
// (Felzenszwalb & Huttenlocher), over a grid where ink cells are 0.
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

type InkField = { x0: number; y0: number; w: number; h: number; dist: Float32Array };

// Draw the copy's characters into a coarse alpha grid and measure, for
// every point near the copy, how far it is from the nearest stroke (css px)
function inkField(glyphs: Glyph[], margin: number): InkField | null {
  if (!glyphs.length) return null;
  const x0 = Math.min(...glyphs.map((g) => g.left)) - margin;
  const y0 = Math.min(...glyphs.map((g) => g.top)) - margin;
  const w = Math.ceil((Math.max(...glyphs.map((g) => g.right)) + margin - x0) / MASK_STEP);
  const h = Math.ceil((Math.max(...glyphs.map((g) => g.bottom)) + margin - y0) / MASK_STEP);
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const c = cv.getContext("2d", { willReadFrequently: true })!;
  c.scale(1 / MASK_STEP, 1 / MASK_STEP);
  c.translate(-x0, -y0);
  c.fillStyle = "#fff";
  c.textBaseline = "alphabetic";
  for (const g of glyphs) {
    if (c.font !== g.font) c.font = g.font;
    c.fillText(g.ch, g.left, g.baseline);
  }
  const alpha = c.getImageData(0, 0, w, h).data;
  const n = Math.max(w, h), BIG = 1e20;
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const grid = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) grid[i] = alpha[i * 4 + 3] > 64 ? 0 : BIG;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  const dist = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) dist[y * w + x] = Math.sqrt(d[x]) * MASK_STEP;
  }
  return { x0, y0, w, h, dist };
}

// ── Glyph atlas ─────────────────────────────────────────────────────────
// Each glyph is rasterised once into a cell-sized tile. The first paint
// copies tiles straight into pixel data; later updates stamp them with
// drawImage, tone riding on globalAlpha.
function buildAtlas(tw: number, th: number, fontPx: number) {
  const canvas = document.createElement("canvas");
  canvas.width = tw * RAMP.length;
  canvas.height = th;
  const c = canvas.getContext("2d")!;
  c.font = `${fontPx}px ${FONT}`;
  c.textBaseline = "middle";
  c.textAlign = "center";
  c.fillStyle = INK_CSS;
  [...RAMP].forEach((g, gi) => {
    c.save();
    c.beginPath();
    c.rect(gi * tw, 0, tw, th);
    c.clip();
    c.fillText(g, gi * tw + tw / 2, th / 2);
    c.restore();
  });
  return canvas;
}

// ── Mount ───────────────────────────────────────────────────────────────
export function mountEastRiverBridge(
  section: HTMLElement,
  canvas: HTMLCanvasElement,
  opts: BridgeOptions,
): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const rm = opts.reducedMotion;
  const scratch = { c: [0, 0, 0] as RGB, l: 0 };
  let alive = true;
  const glow = opts.glowCanvas ?? null;
  const light = glow ? createLightPass(glow) : null;

  // Layout (rebuilt on resize)
  let W = 0, H = 0, dpr = 1, cols = 0, rows = 0;
  let cwD = 0, chD = 0; // device px per cell: integers, so the grid is exact
  let U = 1, vx0 = 0, vy0 = 0, ux = 1, uy = 1; // px per world unit, view origin, world units per cell
  let atlas: HTMLCanvasElement | null = null;
  // Per cell: the static picture, the copy mask, and what's on the canvas
  let sR = new Float32Array(0), sG = sR, sB = sR, mask = sR;
  let sL = new Uint8Array(0);
  let shown = new Int32Array(0);
  // Per frame: the working colour of cells the animation touched
  let oR = new Float32Array(0), oG = oR, oB = oR;
  let acc = new Uint8Array(0);
  let stamp = new Int32Array(0);
  let frameId = 0;
  let touched: number[] = [], prevTouched: number[] = [];
  // Light pass: water cells the sun's path can reach, with their world point
  let glintCells = new Int32Array(0), glintX = new Float32Array(0), glintY = glintX;

  // Cell code: glyph | tone << 7 | accent << 12 | accent tone << 13; 0 = empty
  const q5 = (v: number) => Math.max(0, Math.min(TONES, Math.round(v * TONES)));
  const encode = (r: number, g: number, b: number, accent: number, m: number) => {
    if (accent) return (1 << 12) | (q5(0.95 * m) << 13);
    const v = clamp(((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 - Y_LO) / (Y_HI - Y_LO));
    const gi = Math.round(Math.pow(v, GLYPH_GAMMA) * RAMP_TOP);
    if (!gi) return 0;
    return gi | (q5((TONE_MIN + (TONE_MAX - TONE_MIN) * Math.pow(v, TONE_GAMMA)) * m) << 7);
  };
  const paintCell = (c: number, code: number) => {
    shown[c] = code;
    const x = (c % cols) * cwD, y = ((c / cols) | 0) * chD;
    ctx.clearRect(x, y, cwD, chD);
    if (code & (1 << 12)) {
      ctx.globalAlpha = ((code >> 13) & 31) / TONES;
      ctx.fillStyle = OXBLOOD_CSS;
      ctx.fillRect(x, y, cwD, chD);
    }
    const gi = code & 127, tone = ((code >> 7) & 31) / TONES;
    if (!gi || !tone || !atlas) return;
    ctx.globalAlpha = tone;
    ctx.drawImage(atlas, gi * cwD, 0, cwD, chD, x, y, cwD, chD);
  };

  const INK_RGB = hex(INK_CSS);
  const rgba = ([r, g, b]: RGB, a: number) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

  // The static picture: every cell's pixels written straight into image
  // data a band of rows at a time, rather than tens of thousands of
  // drawImage calls. It's painted on a detached canvas in slices, so it
  // never blocks the page, and swapped in whole once complete.
  type Picture = {
    cols: number; rows: number; cwD: number; chD: number;
    R: Float32Array; G: Float32Array; B: Float32Array; mask: Float32Array;
    codes: Int32Array; atlas: HTMLCanvasElement;
  };
  const paintStatic = async (P: Picture, width: number, height: number, gen: number) => {
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const octx = out.getContext("2d")!;
    const aw = P.atlas.width;
    const tiles = P.atlas.getContext("2d")!.getImageData(0, 0, aw, P.chD).data;
    const band = Math.max(1, Math.floor(262144 / (width * P.chD))); // ≈1 MB of pixels per band
    const img = octx.createImageData(width, band * P.chD);
    const px = new Uint32Array(img.data.buffer);
    let deadline = performance.now() + SLICE_MS;
    for (let j0 = 0; j0 < P.rows; j0 += band) {
      px.fill(0);
      const j1 = Math.min(P.rows, j0 + band);
      for (let j = j0; j < j1; j++) {
        for (let i = 0; i < P.cols; i++) {
          const c = j * P.cols + i, code = encode(P.R[c], P.G[c], P.B[c], 0, P.mask[c]);
          P.codes[c] = code;
          const gi = code & 127, tone = ((code >> 7) & 31) / TONES;
          if (!gi || !tone) continue;
          const x0 = i * P.cwD, y0 = (j - j0) * P.chD;
          for (let yy = 0; yy < P.chD; yy++) {
            const row = (y0 + yy) * width + x0, src = (yy * aw + gi * P.cwD) * 4 + 3;
            for (let xx = 0; xx < P.cwD && x0 + xx < width; xx++) {
              const a = tiles[src + xx * 4];
              if (a) px[row + xx] = rgba(INK_RGB, Math.round(a * tone));
            }
          }
        }
      }
      octx.putImageData(img, 0, j0 * P.chD, 0, 0, width, (j1 - j0) * P.chD);
      if (performance.now() > deadline) {
        await new Promise((r) => setTimeout(r, 0));
        if (gen !== generation || !alive) return null;
        deadline = performance.now() + SLICE_MS;
      }
    }
    return out;
  };

  // Lay out and set the static picture. The scene is evaluated in slices
  // across tasks, and the new layout only replaces the old one once it's
  // complete, so a resize never shows a half-built frame.
  let generation = 0;
  const build = async () => {
    const gen = ++generation;
    const nW = section.clientWidth, nH = section.clientHeight;
    if (!nW || !nH) return false;
    const nDpr = Math.min(window.devicePixelRatio || 1, 2);
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const fontCss = root * (nW < NARROW_PX ? GLYPH_REM_NARROW : GLYPH_REM);
    const nCwD = Math.max(2, Math.round(fontCss * CELL_W * nDpr));
    const nChD = Math.max(3, Math.round(fontCss * CELL_H * nDpr));
    const cw = nCwD / nDpr, ch = nChD / nDpr;
    const nCols = Math.ceil(nW / cw), nRows = Math.ceil(nH / ch);

    // ── Framing against what's on screen: on short landscape phones the
    // hero runs past the fold, and the scene must sit above it
    const sectionTop = section.getBoundingClientRect().top + window.scrollY;
    const V = clamp(window.innerHeight - sectionTop, 1, nH);
    const glyphs = opts.textGlyphs();
    const copyTop = glyphs.length ? Math.min(...glyphs.map((g) => g.top)) : V * 0.4;
    const fw = FOCUS[2] - FOCUS[0], fh = FOCUS[3] - FOCUS[1];
    let nU = Math.max(nW / NATIVE_W, V / NATIVE_H); // cover the native frame…
    nU = Math.min(nU, nW / fw, V / fh); // …never cropping the focus…
    nU = Math.max(nU, nW / (NATIVE_W + 2 * MAX_EXT_X)); // …or running past the painted world
    const winW = nW / nU, winV = V / nU;
    let nVx0 = winW >= NATIVE_W
      ? (NATIVE_W - winW) / 2
      : clamp((FOCUS[0] + FOCUS[2]) / 2 - winW / 2, 0, NATIVE_W - winW);
    // Landscape screens set the copy beside the art: slide the view so the
    // sun clears the end of the headline, as far as the painted world allows
    if (nW >= V && glyphs.length) {
      const clearX = Math.max(...glyphs.map((g) => g.right)) + SR * nU + root * SUN_CLEAR_REM;
      nVx0 = Math.max(-MAX_EXT_X, Math.min(nVx0, SUN[0] - clearX / nU));
    }
    // Portrait screens set the copy over the middle of the art, so the
    // sun goes in the free band above it and the river runs on below;
    // landscape ones keep the native vertical framing
    const nVy0 = nW < V
      ? SUN[1] - (copyTop * SUN_ABOVE_COPY) / nU
      : clamp((FOCUS[1] + FOCUS[3]) / 2 - winV / 2, Math.min(0, NATIVE_H - winV), Math.max(0, NATIVE_H - winV));
    const nUx = cw / nU, nUy = ch / nU;

    // ── Copy mask: distance to the nearest stroke, one field per type size
    const pad = root * MASK_PAD_REM;
    const bySize = new Map<number, Glyph[]>();
    for (const g of glyphs) bySize.set(g.size, [...(bySize.get(g.size) ?? []), g]);
    const fields = [...bySize].map(([size, gs]) => {
      const fall = Math.max(root * MASK_FALL_MIN_REM, size * MASK_FALL_EM);
      return { fall, ink: inkField(gs, pad + fall + MASK_STEP) };
    });

    const nc = nCols * nRows;
    const nR = new Float32Array(nc), nG = new Float32Array(nc), nB = new Float32Array(nc);
    const nL = new Uint8Array(nc), nMask = new Float32Array(nc).fill(1);
    const columns = Array.from({ length: nCols }, (_, i) => columnAt(nVx0 + (i + 0.5) * nUx));
    const nGlint: number[] = [], nGlintX: number[] = [], nGlintY: number[] = [];
    let deadline = performance.now() + SLICE_MS;
    for (let j = 0; j < nRows; j++) {
      const y = nVy0 + (j + 0.5) * nUy, py = (j + 0.5) * ch;
      for (let i = 0; i < nCols; i++) {
        const c = j * nCols + i;
        sceneAt(columns[i], y, scratch, !light);
        if (light && scratch.l === WATER && y >= HZ) {
          const x = columns[i].x, v = Math.min(1, (y - HZ) / (NATIVE_H - HZ));
          if (Math.abs(x - SUN[0]) < 3 + v * 12) { nGlint.push(c); nGlintX.push(x); nGlintY.push(y); }
        }
        nR[c] = scratch.c[0];
        nG[c] = scratch.c[1];
        nB[c] = scratch.c[2];
        nL[c] = scratch.l;
        const px = (i + 0.5) * cw;
        for (const { fall, ink } of fields) {
          if (!ink) continue;
          const gx = Math.floor((px - ink.x0) / MASK_STEP), gy = Math.floor((py - ink.y0) / MASK_STEP);
          if (gx < 0 || gy < 0 || gx >= ink.w || gy >= ink.h) continue;
          // Ease-out: the art starts coming back right at the stroke, then
          // settles gently into full strength
          const x = clamp((ink.dist[gy * ink.w + gx] - pad) / fall);
          nMask[c] = Math.min(nMask[c], MASK_FLOOR + (1 - MASK_FLOOR) * (1 - Math.pow(1 - x, MASK_CURVE)));
        }
      }
      if (performance.now() > deadline) {
        await new Promise((r) => setTimeout(r, 0));
        if (gen !== generation || !alive) return false;
        deadline = performance.now() + SLICE_MS;
      }
    }

    const nAtlas = buildAtlas(nCwD, nChD, nCwD / CELL_W);
    const nShown = new Int32Array(nc);
    const picture = await paintStatic(
      { cols: nCols, rows: nRows, cwD: nCwD, chD: nChD, R: nR, G: nG, B: nB, mask: nMask, codes: nShown, atlas: nAtlas },
      Math.round(nW * nDpr), Math.round(nH * nDpr), gen,
    );
    if (!picture) return false;

    // ── Commit
    W = nW; H = nH; dpr = nDpr; cwD = nCwD; chD = nChD; cols = nCols; rows = nRows;
    U = nU; vx0 = nVx0; vy0 = nVy0; ux = nUx; uy = nUy;
    sR = nR; sG = nG; sB = nB; sL = nL; mask = nMask;
    oR = new Float32Array(nc); oG = new Float32Array(nc); oB = new Float32Array(nc);
    acc = new Uint8Array(nc);
    stamp = new Int32Array(nc);
    shown = nShown;
    touched = [];
    prevTouched = [];
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    atlas = nAtlas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(picture, 0, 0);
    glintCells = Int32Array.from(nGlint);
    glintX = Float32Array.from(nGlintX);
    glintY = Float32Array.from(nGlintY);
    if (light) {
      light.layout({ W, H, cols, rows, cw, ch, root, mask });
      // Bright-pass, as in a camera: the brightest parts of the still picture glow
      const bright = (c: number) =>
        smoothstep(clamp(((0.2126 * sR[c] + 0.7152 * sG[c] + 0.0722 * sB[c]) / 255 - BRIGHT_LO) / (BRIGHT_HI - BRIGHT_LO)));
      light.setStatic((c) => bright(c) * SKY_EMIT[0], (c) => bright(c) * SKY_EMIT[1]);
    }
    return true;
  };

  // ── The animation, layered over the static picture ─────────────────────
  // Blend colour col by a into cell c, only where the painted layer is at or
  // behind upTo — the piece's depth rule
  const add = (c: number, col: RGB, a: number, upTo = 255, accent = 0, halo = 0, scatter = 0, red = 0) => {
    if (a <= 0 || sL[c] > upTo) return;
    if (light && (halo || scatter || red)) light.emit(c, halo, scatter, red);
    if (stamp[c] !== frameId) {
      stamp[c] = frameId;
      oR[c] = sR[c];
      oG[c] = sG[c];
      oB[c] = sB[c];
      acc[c] = 0;
      touched.push(c);
    }
    if (a >= 1) {
      oR[c] = col[0]; oG[c] = col[1]; oB[c] = col[2];
      acc[c] = accent;
    } else {
      oR[c] = lerp(oR[c], col[0], a); oG[c] = lerp(oG[c], col[1], a); oB[c] = lerp(oB[c], col[2], a);
      if (accent) acc[c] = accent;
    }
  };
  // Visit every cell whose centre falls in a world-space box
  const cells = (xa: number, ya: number, xb: number, yb: number, fn: (c: number, x: number, y: number) => void) => {
    const i0 = Math.max(0, Math.floor((xa - vx0) / ux)), i1 = Math.min(cols - 1, Math.ceil((xb - vx0) / ux));
    const j0 = Math.max(0, Math.floor((ya - vy0) / uy)), j1 = Math.min(rows - 1, Math.ceil((yb - vy0) / uy));
    for (let j = j0; j <= j1; j++) {
      const y = vy0 + (j + 0.5) * uy;
      for (let i = i0; i <= i1; i++) fn(j * cols + i, vx0 + (i + 0.5) * ux, y);
    }
  };

  const cars = Array.from({ length: 16 }, (_, i) => ({ dir: i % 2, ph: hash(i, 4), sp: 9 + hash(i, 5) * 6 }));
  const clouds: [number, number, number, number, RGB, number][] = [
    [0.2, 0.35, 12, 1.4, hex("#d07a88"), 0.6], [0.7, 0.28, 22, 1.2, hex("#f0a090"), 0.45],
    [0.95, 0.4, 34, 1.6, hex("#d07a88"), 0.7], [0.45, 0.22, 40, 1.1, hex("#f0a090"), 0.5],
  ];
  const gulls = [[0, 0, 0], [9, 3, 1.4], [18, -2, 2.6], [5, 7, 3.3]];

  const animate = (t: number) => {
    frameId++;
    prevTouched = touched;
    touched = [];
    light?.begin();
    // Glitter on the river, rolling toward the viewer
    for (let k = 0; k < glintCells.length; k++) {
      const x = glintX[k], y = glintY[k], g = glintAt(x, y, t);
      if (g <= 0) continue;
      const w = 3 + Math.min(1, (y - HZ) / (NATIVE_H - HZ)) * 12, core = 1 - Math.abs(x - SUN[0]) / w;
      add(glintCells[k], glintColor(y), g, WATER, 0, g * core * core * core * GLINT_EMIT);
    }
    // The sun clearing the skyline
    const sy = SUN[1] + (rm ? 0 : SUN_RISE * (1 - easeOutCubic(t / SUN_RISE_S)));
    cells(SUN[0] - SR, sy - SR, SUN[0] + SR, sy + SR, (c, x, y) => {
      const d = Math.hypot(x - SUN[0], y - sy);
      if (d < SR) add(c, d < SR - 1.3 ? SUN_CORE : SUN_RIM, 1, SKY, 0, SUN_EMIT[0], SUN_EMIT[1]);
    });
    // Drifting cloud
    for (const [u, len, cy, th, col, sp] of clouds) {
      const L = len * NATIVE_W, period = NATIVE_W * 1.6;
      const cx = mod(u * NATIVE_W + t * sp, period) - NATIVE_W * 0.3;
      cells(cx - L / 2, cy - th * 3, cx + L / 2, cy + th * 3, (c, x, y) => {
        const along = 1 - Math.abs((x - cx) / (L / 2)), wob = Math.sin(x * 0.1 + cy) * th;
        const a = clamp(along * 2.5) * clamp(1 - Math.abs(y - cy - wob) / (th * 1.5 * (0.4 + along)));
        if (a > 0.05) add(c, col, a * 0.75, SKY);
      });
    }
    // Traffic on the deck: headlights coming in, tail lights heading out
    for (const car of cars) {
      const span = NATIVE_W + 20, p = (car.ph * span + t * car.sp) % span;
      const x = car.dir ? NATIVE_W + 10 - p : p - 10;
      const rx = Math.round(x), ry = Math.round(deckY(x)) - 1, sc = lerp(1, 0.4, x / NATIVE_W);
      const len = Math.max(2, Math.round(4 * sc)), lamp = car.dir ? rx : rx + len - 1;
      cells(rx - 0.5, ry - 1.5, rx + len - 0.5, ry + 0.5, (c, wx, wy) => {
        const X = Math.round(wx), Y = Math.round(wy);
        if (X < rx || X >= rx + len) return;
        if (Y === ry || (sc > 0.6 && Y === ry - 1)) add(c, INK, 1, CITY);
        if (Y === ry && X === lamp) add(c, car.dir ? HEAD : TAIL, 1, BRIDGE, car.dir ? 0 : 1, car.dir ? LAMP_EMIT : 0, 0, car.dir ? 0 : TAIL_EMIT);
      });
    }
    // The tug pushing upstream: wake, hull, cabin, stack, smoke
    const tx = Math.round(((t * 3 + 40) % (NATIVE_W + 60)) - 30), ty = 96;
    cells(tx - 30, ty - 30, tx + 20, ty + 8, (c, wx, wy) => {
      const X = Math.round(wx), Y = Math.round(wy), rx = X - tx, ry = ty + 1 - Y, k = tx - X;
      if (k >= 1 && k < 30) {
        const sp = Math.floor(k / 5);
        if (Y === ty + 1 + sp) add(c, WAKE, 0.6 - k / 55, WATER);
        if (Y === ty + 1 - Math.min(sp, 1)) add(c, WAKE, 0.35 - k / 90, WATER);
      }
      if (rx >= 0 && rx < 20 && ry >= 0 && ry < 3 && rx > ry - 1 && rx < 20 - ry) add(c, INK, 1, WATER);
      if (rx >= 4 && rx < 13 && ry >= 3 && ry < 7) add(c, ry === 4 ? HEAD : RED, 1, WATER, 0, ry === 4 ? CABIN_EMIT : 0);
      if (rx >= 6 && rx < 11 && Y === ty - 6) add(c, INK, 1, WATER);
      if ((rx === 8 || rx === 9) && ty - Y >= 7 && ty - Y < 10) add(c, INK, 1, WATER);
      for (let p = 0; p < 7; p++) {
        const age = (t * 0.45 + p / 7) % 1, r = 0.8 + age * 2.6;
        const d = Math.hypot(wx - (tx + 8.5 - age * 18), wy - (ty - 11 - age * 12)) / r;
        if (d < 1) add(c, d < 0.5 ? SMOKE2 : SMOKE, (1 - age) * 0.6, WATER);
      }
    });
    // Gulls wheeling over the river
    const gt = (t % 24) / 24, gx = lerp(NATIVE_W + 20, -30, gt), gy = 34 + Math.sin(gt * 7) * 6;
    const birds = gulls.map(([ox, oy, ph]) => [
      Math.round(gx + ox + Math.sin(t * 0.7 + ph) * 2), Math.round(gy + oy), Math.sin(t * 6 + ph) > 0 ? 1 : 0,
    ]);
    cells(gx - 6, gy - 10, gx + 26, gy + 10, (c, wx, wy) => {
      const X = Math.round(wx), Y = Math.round(wy);
      for (const [bx, by, up] of birds) {
        const dx = Math.abs(X - bx), dy = Y - by;
        if ((dx === 0 && dy === 0) || (dx === 1 && dy === (up ? -1 : 0)) || (dx === 2 && dy === (up ? -1 : 1)))
          add(c, GULL, 1);
      }
    });
    // Redraw what changed: cells touched now, and cells touched last frame
    // that need restoring to the static picture
    for (const list of [prevTouched, touched]) {
      for (const c of list) {
        const live = stamp[c] === frameId;
        const code = live
          ? encode(oR[c], oG[c], oB[c], acc[c], mask[c])
          : encode(sR[c], sG[c], sB[c], 0, mask[c]);
        if (code !== shown[c]) paintCell(c, code);
      }
    }
    ctx.globalAlpha = 1;
    light?.render();
  };

  // ── Loop ───────────────────────────────────────────────────────────────
  let raf = 0, visible = true, t0 = 0, last = 0, resizeTimer = 0, firstResize = true;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible || now - last < 1000 / FPS - 2) return;
    last = now;
    animate((now - t0) / 1000);
  };

  // The frame opens from the horizon line, a slit widening to the full hero
  const reveal = () => {
    const hz = clamp((HZ - vy0) * U, 0, H);
    for (const el of glow ? [canvas, glow] : [canvas]) {
      el.style.transition = "none";
      el.style.clipPath = `inset(${hz}px 0px ${Math.max(0, H - hz - 1)}px 0px)`;
      el.getBoundingClientRect();
      el.style.transition = `clip-path ${REVEAL_S}s cubic-bezier(0.16, 1, 0.3, 1)`;
      el.style.clipPath = "inset(0px 0px 0px 0px)";
    }
  };

  const onResize = () => {
    // ResizeObserver reports once on observe; the first build already ran
    if (firstResize) { firstResize = false; return; }
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(async () => {
      if (alive && (await build())) animate(rm ? STILL_T : (performance.now() - t0) / 1000);
    }, 140);
  };
  const ro = new ResizeObserver(onResize);
  const io = new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
  });

  // Glyphs are set in the site's mono, and the mask traces the copy's own
  // faces; wait for both so neither is measured in a fallback face.
  const fontReady = document.fonts
    ? Promise.race([
        Promise.all([document.fonts.load(`400 12px "JetBrains Mono"`, RAMP), document.fonts.ready]),
        new Promise((r) => setTimeout(r, 1500)),
      ])
    : Promise.resolve();
  fontReady.then(async () => {
    if (!alive || !(await build())) return;
    ro.observe(section);
    io.observe(section);
    if (rm) {
      animate(STILL_T);
      return;
    }
    // The first animated frame lands on the next animation frame, its own task
    t0 = performance.now();
    reveal();
    raf = requestAnimationFrame(frame);
  });

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    clearTimeout(resizeTimer);
    ro.disconnect();
    io.disconnect();
  };
}
