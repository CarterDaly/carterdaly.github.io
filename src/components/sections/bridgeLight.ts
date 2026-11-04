/**
 * Light pass for the bridge hero: what makes the sun, the lamps and the
 * glitter on the river read as emitting light rather than as bright glyphs.
 *
 * Built like a camera's bloom. Emitters write into a coarse light buffer at
 * two radii: every light gets a tight halo, and only the sun and the sky
 * around it feed a wide atmospheric scatter, so lamps stay points rather
 * than orbs. The light is tone-mapped so overlaps saturate softly instead of
 * clipping, then screened over the glyphs. Static light (sunlit sky and
 * windows) is spread once per layout; only the moving lights are spread
 * each frame, which linearity allows.
 *
 * Optional by design: the renderer only creates a pass when HeroField hands
 * it a glow canvas, so switching the flag there off restores the flat look.
 */

export type LightLayout = {
  W: number; // css px
  H: number;
  cols: number;
  rows: number;
  cw: number; // css px per cell
  ch: number;
  root: number; // root font-size, px
  mask: Float32Array; // per-cell copy mask, 0..1
};

// ── Tuning knobs ────────────────────────────────────────────────────────
const TEXEL_REM = 0.4; // light buffer resolution (≈6px at the 15px root)
const COARSE = 4; // the wide pass runs on a buffer this much coarser
const HALO_R = 1; // box radius of the tight halo, in texels (×3 passes)
const SCATTER_R = 3; // box radius of the wide scatter, in coarse texels (×3 passes)
const HALO_K = 2; // how much each spread contributes before tone-mapping
const SCATTER_K = 1.6;
const RED_HALO_K = 2;
const RED_SCATTER_K = 0.5;
const WARM_GAIN = 0.5; // peak brightness of the warm light, 0..1
const RED_GAIN = 0.85; // peak strength of the oxblood light
const MASK_EXP = 1.5; // light behind the copy falls off faster than the glyphs

// Colours from the design system: warm light is the tertiary neutral, the
// tail lights scatter oxblood. Both are screened, so black adds nothing.
const WARM = [0xd8, 0xcf, 0xc4]; // --accent-tertiary
const RED = [0x8a, 0x10, 0x1e]; // --accent-secondary

// Separable box blur with clamped edges; three passes approximate a gaussian
function blur(a: Float32Array, tmp: Float32Array, w: number, h: number, r: number) {
  const n = 2 * r + 1;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += a[row + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = acc / n;
        acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc / n;
        acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
  }
}

export function createLightPass(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  let gw = 0, gh = 0, qw = 0, qh = 0, cells = 0;
  let cellTexel = new Int32Array(0);
  let perTexel = 1; // cells per texel, so emission is an area average
  let tMask = new Float32Array(0);
  // Halo (fine) and scatter (coarse) buffers, static and per-frame; red
  // runs one buffer through both spreads
  let stH = new Float32Array(0), stS = stH, stSq = stH;
  let dH = stH, dS = stH, dSq = stH, dR = stH, dRq = stH, tmp = stH, tmpQ = stH;
  let img: ImageData | null = null;
  let px = new Uint32Array(0);

  const downsample = (src: Float32Array, dst: Float32Array) => {
    dst.fill(0);
    for (let y = 0; y < gh; y++) {
      const qy = Math.min(qh - 1, (y / COARSE) | 0);
      for (let x = 0; x < gw; x++) dst[qy * qw + Math.min(qw - 1, (x / COARSE) | 0)] += src[y * gw + x];
    }
    const k = 1 / (COARSE * COARSE);
    for (let i = 0; i < dst.length; i++) dst[i] *= k;
  };

  // Bilinear read of a coarse buffer at a fine texel
  const coarseAt = (q: Float32Array, x: number, y: number) => {
    const fx = Math.max(0, Math.min(qw - 1.001, (x + 0.5) / COARSE - 0.5));
    const fy = Math.max(0, Math.min(qh - 1.001, (y + 0.5) / COARSE - 0.5));
    const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy;
    const i = iy * qw + ix, j = Math.min(qw - 1, ix + 1) - ix, k = iy + 1 < qh ? qw : 0;
    return (q[i] * (1 - ax) + q[i + j] * ax) * (1 - ay) + (q[i + k] * (1 - ax) + q[i + k + j] * ax) * ay;
  };

  return {
    /** Size the light buffer to a new layout. */
    layout(L: LightLayout) {
      const T = Math.max(2, L.root * TEXEL_REM);
      gw = Math.max(1, Math.ceil(L.W / T));
      gh = Math.max(1, Math.ceil(L.H / T));
      qw = Math.max(1, Math.ceil(gw / COARSE));
      qh = Math.max(1, Math.ceil(gh / COARSE));
      cells = L.cols * L.rows;
      perTexel = (T * T) / (L.cw * L.ch);
      cellTexel = new Int32Array(cells);
      for (let j = 0; j < L.rows; j++) {
        const ty = Math.min(gh - 1, (((j + 0.5) * L.ch) / T) | 0);
        for (let i = 0; i < L.cols; i++)
          cellTexel[j * L.cols + i] = ty * gw + Math.min(gw - 1, (((i + 0.5) * L.cw) / T) | 0);
      }
      const n = gw * gh, nq = qw * qh;
      tMask = new Float32Array(n);
      for (let ty = 0; ty < gh; ty++) {
        const j = Math.min(L.rows - 1, (((ty + 0.5) * T) / L.ch) | 0);
        for (let tx = 0; tx < gw; tx++) {
          const i = Math.min(L.cols - 1, (((tx + 0.5) * T) / L.cw) | 0);
          tMask[ty * gw + tx] = Math.pow(L.mask[j * L.cols + i], MASK_EXP);
        }
      }
      stH = new Float32Array(n); stS = new Float32Array(n); dH = new Float32Array(n); dS = new Float32Array(n);
      dR = new Float32Array(n); tmp = new Float32Array(n);
      stSq = new Float32Array(nq); dSq = new Float32Array(nq); dRq = new Float32Array(nq); tmpQ = new Float32Array(nq);
      canvas.width = gw;
      canvas.height = gh;
      canvas.style.width = `${L.W}px`;
      canvas.style.height = `${L.H}px`;
      img = ctx.createImageData(gw, gh);
      px = new Uint32Array(img.data.buffer);
    },

    /** Light that never moves, spread once: halo and scatter per cell. */
    setStatic(halo: (c: number) => number, scatter: (c: number) => number) {
      stH.fill(0);
      stS.fill(0);
      for (let c = 0; c < cells; c++) {
        const h = halo(c), s = scatter(c);
        if (h > 0) stH[cellTexel[c]] += h / perTexel;
        if (s > 0) stS[cellTexel[c]] += s / perTexel;
      }
      downsample(stS, stSq);
      blur(stH, tmp, gw, gh, HALO_R);
      blur(stSq, tmpQ, qw, qh, SCATTER_R);
    },

    /** Start a frame's moving light. */
    begin() {
      dH.fill(0);
      dS.fill(0);
      dR.fill(0);
    },

    /** A cell emitting this frame: warm halo, warm scatter, oxblood. */
    emit(c: number, halo: number, scatter: number, red: number) {
      const t = cellTexel[c];
      if (halo) dH[t] += halo / perTexel;
      if (scatter) dS[t] += scatter / perTexel;
      if (red) dR[t] += red / perTexel;
    },

    /** Spread this frame's light and screen it over the art. */
    render() {
      if (!img) return;
      downsample(dS, dSq);
      downsample(dR, dRq);
      blur(dH, tmp, gw, gh, HALO_R);
      blur(dR, tmp, gw, gh, HALO_R);
      blur(dSq, tmpQ, qw, qh, SCATTER_R);
      blur(dRq, tmpQ, qw, qh, SCATTER_R);
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const t = y * gw + x, m = tMask[t];
          const w = HALO_K * (stH[t] + dH[t]) + SCATTER_K * (coarseAt(stSq, x, y) + coarseAt(dSq, x, y));
          const r = RED_HALO_K * dR[t] + RED_SCATTER_K * coarseAt(dRq, x, y);
          // Filmic: light that piles up saturates softly instead of clipping
          const iw = (1 - Math.exp(-w)) * WARM_GAIN * m, ir = (1 - Math.exp(-r)) * RED_GAIN * m;
          const R = Math.min(255, WARM[0] * iw + RED[0] * ir);
          const G = Math.min(255, WARM[1] * iw + RED[1] * ir);
          const B = Math.min(255, WARM[2] * iw + RED[2] * ir);
          px[t] = (255 << 24) | (B << 16) | (G << 8) | R;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
  };
}

export type LightPass = ReturnType<typeof createLightPass>;
