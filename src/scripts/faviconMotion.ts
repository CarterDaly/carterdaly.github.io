/**
 * Favicon shimmer: every few seconds a band of light sweeps diagonally
 * across the monogram's ring, brightening the warm neutral toward white,
 * then the icon rests on the static /favicon.svg until the next pass.
 *
 * Frames are drawn to a canvas and swapped into the icon link as PNG data
 * URLs, which Chrome, Edge and Firefox redraw in the tab strip. The rhythm
 * is kept by a tiny Web Worker, because a background tab's own timers are
 * throttled to a second or slower and the shimmer matters most when the tab
 * sits unfocused in the strip. Safari doesn't repaint favicons changed from
 * script, so it shows the static icon. Skipped under prefers-reduced-motion.
 */
import { ACCENT, C_PATH, D_PATH, INK, SEAM_PATH, TILE } from "./monogram";

// ── Rhythm ──────────────────────────────────────────────────────────────
const PERIOD = 6; // s from one pass to the next
const SWEEP = 1.1; // s a pass takes
const FIRST = 1.5; // s after load before the first pass
const FPS = 24;
// ── The band ────────────────────────────────────────────────────────────
const ANGLE = -0.42; // rad from vertical: the light leans like a reflection
const BAND = 13; // half-width, grid units
const PEAK = 0.85; // white at the band's centre
const SIZE = 64; // canvas px: sharp in a 2x tab strip

const easeInOut = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x);

// The clock lives in a worker so it isn't throttled with the tab. It either
// ticks at frame rate (during a pass) or wakes once (for the next pass).
const CLOCK = `let i=0,t=0;onmessage=(e)=>{clearInterval(i);clearTimeout(t);` +
  `if(e.data.every)i=setInterval(()=>postMessage("tick"),e.data.every);` +
  `if(e.data.after)t=setTimeout(()=>postMessage("pass"),e.data.after)}`;

function start() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!link || !ctx) return;
  const staticHref = link.href;
  const c = new Path2D(C_PATH), d = new Path2D(D_PATH), seam = new Path2D(SEAM_PATH);
  const ink = new Path2D();
  ink.addPath(c);
  ink.addPath(d);
  ctx.scale(SIZE / 64, SIZE / 64);

  const dx = Math.cos(ANGLE), dy = Math.sin(ANGLE); // across the band
  const reach = 32 * (Math.abs(dx) + Math.abs(dy)) + BAND; // corner to corner, plus the band
  const draw = (p: number) => {
    ctx.fillStyle = TILE;
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = INK;
    ctx.fill(ink, "evenodd");
    // The band, clipped to the ring's ink
    const o = -reach + 2 * reach * easeInOut(p);
    const mx = 32 + dx * o, my = 32 + dy * o;
    const g = ctx.createLinearGradient(mx - dx * BAND, my - dy * BAND, mx + dx * BAND, my + dy * BAND);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, `rgba(255,255,255,${PEAK})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.save();
    ctx.clip(ink, "evenodd");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    ctx.restore();
    ctx.fillStyle = ACCENT;
    ctx.fill(seam);
  };

  let t0 = 0;
  const rest = () => {
    link.type = "image/svg+xml";
    link.href = staticHref;
  };
  const tick = (schedule: (msg: { every?: number; after?: number }) => void) => (msg: string) => {
    const now = performance.now();
    if (msg === "pass") {
      t0 = now;
      schedule({ every: 1000 / FPS });
      return;
    }
    const p = (now - t0) / 1000 / SWEEP;
    if (p >= 1) {
      rest();
      schedule({ after: (PERIOD - SWEEP) * 1000 });
      return;
    }
    draw(p);
    link.type = "image/png";
    link.href = canvas.toDataURL("image/png");
  };

  try {
    const worker = new Worker(URL.createObjectURL(new Blob([CLOCK], { type: "text/javascript" })));
    const schedule = (msg: { every?: number; after?: number }) => worker.postMessage(msg);
    worker.onmessage = (e) => tick(schedule)(e.data);
    schedule({ after: FIRST * 1000 });
  } catch {
    // No workers: keep the rhythm on the page's own timers
    let id = 0;
    const schedule = (msg: { every?: number; after?: number }) => {
      clearInterval(id);
      clearTimeout(id);
      if (msg.every) id = window.setInterval(() => on("tick"), msg.every);
      if (msg.after) id = window.setTimeout(() => on("pass"), msg.after);
    };
    const on = tick(schedule);
    schedule({ after: FIRST * 1000 });
  }
}

start();
