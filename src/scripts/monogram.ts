/**
 * The monogram: Carter Daly's initials fused into one ring. An oxblood seam
 * splits the ring a little left of centre; the left arc is the C, and the
 * right half, a stem plus a bowl around its counter, is the D.
 *
 * Built small-first, after current identity practice: a bold silhouette
 * that still reads at 16px, made from a small set of parts (one ring, one
 * stem), with one distinctive detail (the seam) and a construction that
 * implies its motion (light passing across a ring). Neutrals plus a single
 * accent, straight from the site's palette.
 *
 * Single source for every icon: /favicon.svg is served from this module
 * (src/pages/favicon.svg.ts) and faviconMotion.ts draws these paths. The
 * raster fallbacks in public/ (favicon.ico, apple-touch-icon.png) are
 * rendered from /favicon.svg; re-render them if the geometry changes.
 */

export const TILE = "#0f0f0e"; // --color-bg
export const INK = "#d8cfc4"; // --accent-tertiary
export const ACCENT = "#8a101e"; // --accent-secondary

// ── Construction (64-unit grid) ─────────────────────────────────────────
const CX = 32, CY = 32;
const R = 25; // ring radius
const STROKE = 10;
const SEAM = 4; // seam width
const SEAM_AT = -3; // seam centre, relative to the ring's centre
const STEM = 7; // the D's stem, right of the seam

const ri = R - STROKE;
const s0 = CX + SEAM_AT - SEAM / 2; // seam's left edge
const s1 = CX + SEAM_AT + SEAM / 2; // seam's right edge
const sr = s1 + STEM; // stem's right edge, where the D's counter begins
const outerY = (x: number) => Math.sqrt(R * R - (x - CX) ** 2);
const innerY = (x: number) => Math.sqrt(Math.max(0, ri * ri - (x - CX) ** 2));
const f = (v: number) => +v.toFixed(3);

/** The C: the ring left of the seam. */
export const C_PATH =
  `M${f(s0)} ${f(CY - outerY(s0))}A${R} ${R} 0 0 0 ${f(s0)} ${f(CY + outerY(s0))}` +
  `V${f(CY + innerY(s0))}A${ri} ${ri} 0 0 1 ${f(s0)} ${f(CY - innerY(s0))}Z`;
/** The D: the disc right of the seam, its counter cut even-odd. */
export const D_PATH =
  `M${f(s1)} ${f(CY - outerY(s1))}A${R} ${R} 0 1 1 ${f(s1)} ${f(CY + outerY(s1))}Z` +
  `M${f(sr)} ${f(CY - innerY(sr))}A${ri} ${ri} 0 0 1 ${f(sr)} ${f(CY + innerY(sr))}Z`;
/** The seam, its ends following the ring. */
export const SEAM_PATH =
  `M${f(s0)} ${f(CY - outerY(s0))}A${R} ${R} 0 0 1 ${f(s1)} ${f(CY - outerY(s1))}` +
  `V${f(CY + outerY(s1))}A${R} ${R} 0 0 1 ${f(s0)} ${f(CY + outerY(s0))}Z`;

export function monogramSvg() {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><title>Carter Daly</title>` +
    `<rect width="64" height="64" fill="${TILE}"/>` +
    `<path d="${C_PATH}" fill="${INK}"/>` +
    `<path d="${D_PATH}" fill="${INK}" fill-rule="evenodd"/>` +
    `<path d="${SEAM_PATH}" fill="${ACCENT}"/></svg>`
  );
}
