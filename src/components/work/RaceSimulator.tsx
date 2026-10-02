/**
 * The race, replayed, with a ghost for the call not taken.
 *
 * Plays back the held-out race (2025 Saudi Arabian Grand Prix) from
 * /f1/race.json, exported by scripts/export_site_figures.py in the model repo
 * (schema "f1bnn.race/1"). Twenty real cars run from the timing feed. Pick a
 * driver and a pit lap, and a ghost car runs beside the real one: the real
 * car's lap times plus the model's simulated difference between the two plans.
 * For the featured team's drivers, every rung of the model ladder can plan the
 * stop, and a strip shows where each would have stopped.
 *
 * The ghost is anchored to reality on purpose. The simulator freezes traffic
 * and track position, so its absolute times drift; the drift is shared by
 * every plan, so the *difference* between two plans is the one number it can
 * stand behind. Drawing the ghost at "real time + simulated difference" shows
 * exactly that number and nothing it cannot support.
 *
 * Layout: on desktop the verdict sits beside the stop chart, so choosing a lap
 * and reading what it was worth happen side by side. On a phone the same
 * source order stacks as map, running order, controls, verdict.
 */
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

const DATA_URL = "/f1/race.json";

/* ─── Data shape (schema f1bnn.race/1) ───────────────────────────────────── */

type LapSeries = {
  lap: number[];
  t: number[];
  lap_s: number[];
  pos: (number | null)[];
  tyre: string[];
  tyre_age: (number | null)[];
  pit: number[];
};

type Driver = {
  code: string;
  number: string;
  name: string;
  team: string;
  color: string | null;
  grid: number | null;
  finish: number | null;
  status: string | null;
  laps_completed: number;
};

type Plan = {
  id: number;
  pit_lap: number;
  compound: string;
  total_s: number;
  sd_s: number;
  gap_to_best_s: number;
  in_window: boolean;
  p_beats_best: number | null;
  pit_loss_s: number;
  lap_delta_s?: number[];
  vs_team_s: { mean: number[]; p05: number[]; p95: number[] };
};

type DriverSim = {
  decision_lap: number;
  total_laps: number;
  laps: number[];
  state: { compound: string; tyre_age: number; position: number | null };
  team_plan: { id: number; pit_lap: number; compound: string; simulated_exactly: boolean };
  best_plan_id: number;
  window: { lo: number; hi: number; width: number; tolerance_s: number };
  regret_s: number;
  plans: Plan[];
};

type Ladder = {
  default: string;
  models: { key: string; label?: string; step?: number }[];
  drivers: Record<string, Record<string, DriverSim>>;
  rules?: Record<string, { pit_lap: number }>;
};

type RaceDoc = {
  schema: string;
  race: { name: string; season: number; total_laps: number; circuit?: string };
  track: {
    outline: [number, number][];
    width: number;
    height: number;
    pace_profile: number[];
    corners?: { label: string; x: number; y: number }[];
  } | null;
  drivers: Driver[];
  laps: Record<string, LapSeries>;
  flags: { safety_car: number[]; virtual_safety_car: number[]; red_flag: number[] };
  simulation: {
    window_tolerance_s: number;
    focus: string[];
    focus_team: string | null;
    drivers: Record<string, DriverSim>;
    ladder?: Ladder;
  };
};

/* ─── Tokens ─────────────────────────────────────────────────────────────── */

const HAIR = "rgba(216,207,196,0.12)";
const HAIR_STRONG = "rgba(216,207,196,0.22)";
const ASPHALT = "#292825";
const SURFACE = "#0f0f0e";
// Small text needs 4.5:1 against the page. The oxblood accent manages about
// 2:1, so the ghost reads in the warm neutral instead.
const GHOST_TEXT = "var(--accent-tertiary)";
// Same dark-theme hues as the model repo's figures, so a compound has one
// color wherever it appears.
const TYRE: Record<string, { color: string; name: string }> = {
  S: { color: "#d95926", name: "Soft" },
  M: { color: "#c98500", name: "Medium" },
  H: { color: "#3987e5", name: "Hard" },
  I: { color: "#199e70", name: "Intermediate" },
  W: { color: "#3987e5", name: "Wet" },
};
const COMPOUND_LETTER: Record<string, string> = { SOFT: "S", MEDIUM: "M", HARD: "H" };

/** Names for the six rungs of the model ladder, shared with the page's scorecard. */
export const MODEL_LABEL: Record<string, string> = {
  rules: "Rule of thumb",
  ridge_clean: "Linear, plannable inputs",
  ridge_all: "Linear, all inputs",
  lgbm_bag: "Boosted trees",
  bnn: "Bayesian neural network",
  hier: "Hierarchical Bayesian model",
};
const SPEEDS = [25, 50, 100];
const SCALE = 1000; // track coordinates arrive normalized to 0..1

const tyreName = (compound: string) => TYRE[COMPOUND_LETTER[compound] ?? compound]?.name ?? compound;
const tyreColor = (compound: string) => TYRE[COMPOUND_LETTER[compound] ?? compound]?.color ?? "#e6e2da";
const fmtGap = (s: number) => `${s > 0 ? "+" : s < 0 ? "−" : "±"}${Math.abs(s).toFixed(1)} s`;
const aheadOrBehind = (s: number) =>
  Math.abs(s) < 0.05 ? "level" : `${Math.abs(s).toFixed(1)} s ${s < 0 ? "ahead" : "behind"}`;
/** A 90% range in words, e.g. "1.1 to 2.7 s ahead". Negative gaps are ahead. */
function rangeInWords(lo: number, hi: number) {
  if (hi < 0) return `${Math.abs(hi).toFixed(1)} to ${Math.abs(lo).toFixed(1)} s ahead`;
  if (lo > 0) return `${lo.toFixed(1)} to ${hi.toFixed(1)} s behind`;
  return `${aheadOrBehind(lo)} to ${aheadOrBehind(hi)}`;
}
const surname = (name: string) => name.split(" ").slice(-1)[0];

const CAPS = "text-[0.6875rem] uppercase tracking-[0.22em]";
const capsStyle: React.CSSProperties = { fontFamily: "var(--font-display)", color: "var(--accent-tertiary)", fontWeight: 500 };

/* ─── Geometry and timing ────────────────────────────────────────────────── */

/** First index whose value is greater than x (binary search). */
function upperBound(arr: number[], x: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Linear interpolation into a table sampled evenly on 0..1. */
function sample(table: number[], f: number): number {
  const x = Math.min(Math.max(f, 0), 1) * (table.length - 1);
  const i = Math.floor(x);
  const j = Math.min(i + 1, table.length - 1);
  return table[i] + (table[j] - table[i]) * (x - i);
}

/** A point a fraction d of the way round a closed outline. */
function pointOnTrack(outline: [number, number][], d: number): [number, number] {
  const n = outline.length;
  const x = (((d % 1) + 1) % 1) * n;
  const i = Math.floor(x) % n;
  const j = (i + 1) % n;
  const f = x - Math.floor(x);
  return [
    (outline[i][0] + (outline[j][0] - outline[i][0]) * f) * SCALE,
    (outline[i][1] + (outline[j][1] - outline[i][1]) * f) * SCALE,
  ];
}

type CarState = {
  completed: number; // laps finished at time T
  progress: number; // completed + fraction of the current lap, by distance
  frac: number; // fraction of the current lap, by distance
  done: boolean; // past the last recorded lap
  inPit: boolean; // in the pit lane: the end of an in-lap or a stop in progress
};

/**
 * Where a car is at race time T, from its lap-end times.
 *
 * Within a lap the car follows the fastest lap's time-to-distance profile, so
 * it brakes into corners. An out-lap is much longer than a racing lap because
 * it contains the stop, so the car waits at the box for the excess and then
 * drives the lap at its normal pace, instead of crawling all the way round.
 */
function carAt(t: number[], pit: number[], profile: number[], typical: number, T: number): CarState {
  const i = upperBound(t, T);
  if (i >= t.length) {
    return { completed: t.length, progress: t.length, frac: 0, done: true, inPit: false };
  }
  const start = i === 0 ? 0 : t[i - 1];
  const dur = Math.max(t[i] - start, 1e-6);
  const elapsed = T - start;
  let f = elapsed / dur;
  if (pit[i] === 2 && dur > typical * 1.08) {
    const wait = dur - typical;
    if (elapsed < wait) return { completed: i, progress: i, frac: 0, done: false, inPit: true };
    f = (elapsed - wait) / typical;
  }
  const d = sample(profile, f);
  const inPit = (pit[i] === 1 && f > 0.94) || (pit[i] === 2 && f < 0.04);
  return { completed: i, progress: i + d, frac: d, done: false, inPit };
}

function median(xs: number[]): number {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : 90;
}

const FINISHED = /^(Finished|Lapped|\+\d+ ?Laps?)/;

/**
 * A container's width and the root font size. The charts below draw at one SVG
 * unit per CSS pixel (or convert to it), so their text stays readable on a phone
 * and still follows the site's rem-based zoom.
 */
function useMeasure() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ w: 0, rem: 16 });
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setSize({ w: e.contentRect.width, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, size] as const;
}

/* ─── A select that matches the page: hairline, no system chrome ─────────── */

function LineSelect({ label, value, onChange, children }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-baseline gap-3 min-w-0">
      <span className={CAPS} style={capsStyle}>{label}</span>
      <span className="relative min-w-0">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="appearance-none bg-transparent border-b pb-1 pr-6 max-w-full text-[0.9375rem] truncate cursor-pointer transition-colors hover:border-[var(--accent-tertiary)] focus-visible:outline-none focus-visible:border-[var(--color-text)]"
          style={{ borderColor: HAIR_STRONG, color: "var(--color-text)", fontFamily: "var(--font-sans)" }}
        >
          {children}
        </select>
        <svg className="pointer-events-none absolute right-0.5 top-[0.55em] w-[0.6rem] h-[0.6rem]" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="var(--accent-tertiary)" strokeWidth="1.3" />
        </svg>
      </span>
    </label>
  );
}

/* ─── Component ──────────────────────────────────────────────────────────── */

type Props = {
  /** Where race.json is served from. */
  src?: string;
  /** Driver selected on load; defaults to the first of the featured team. */
  defaultDriver?: string;
  /** Pit lap of the ghost on load; defaults to the model's best plan. */
  defaultPitLap?: number;
  /** Start the replay at the end of this lap instead of at the start. */
  startLap?: number;
  /** Play when scrolled into view. Ignored when the reader prefers reduced motion. */
  autoplay?: boolean;
};

export function RaceSimulator({
  src = DATA_URL,
  defaultDriver,
  defaultPitLap,
  startLap,
  autoplay = true,
}: Props = {}) {
  const rm = !!useReducedMotion();
  const [doc, setDoc] = useState<RaceDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [T, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(SPEEDS[1]);
  const [driver, setDriver] = useState<string | null>(null);
  const [planId, setPlanId] = useState<number | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [drawn, setDrawn] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const autoplayed = useRef(false);
  const [mapRef, mapSize] = useMeasure();

  /* Load once, when the component first comes near the viewport. */
  useEffect(() => {
    const el = rootRef.current;
    if (!el || doc) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        fetch(src)
          .then((r) => {
            if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
            return r.json() as Promise<RaceDoc>;
          })
          .then((d) => {
            setDoc(d);
            const sims = d.simulation.drivers;
            const first =
              (defaultDriver && sims[defaultDriver] ? defaultDriver : null) ??
              d.simulation.focus[0] ??
              Object.keys(sims)[0];
            if (!first) return;
            setDriver(first);
            const chosen = sims[first].plans
              .filter((p) => p.pit_lap === defaultPitLap)
              .sort((a, b) => a.total_s - b.total_s)[0];
            setPlanId(chosen?.id ?? sims[first].best_plan_id);
            if (startLap && d.laps[first]) {
              const leaderEnd = Math.min(
                ...Object.values(d.laps).map((l) => l.t[startLap - 1] ?? Infinity),
              );
              if (Number.isFinite(leaderEnd)) setT(leaderEnd);
            }
          })
          .catch((e: Error) => setError(e.message));
      },
      { rootMargin: "400px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [doc, src, defaultDriver, defaultPitLap, startLap]);

  /* The circuit draws itself in once the race arrives. */
  useEffect(() => {
    if (!doc) return;
    const raf = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(raf);
  }, [doc]);

  /* Autoplay once the replay is on screen, unless motion is reduced. */
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !doc || rm || !autoplay || autoplayed.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting && e.intersectionRatio > 0.35)) {
          autoplayed.current = true;
          setPlaying(true);
          io.disconnect();
        }
      },
      { threshold: [0, 0.35, 0.6] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [doc, rm, autoplay]);

  const raceEnd = useMemo(() => {
    if (!doc) return 1;
    return Math.max(...Object.values(doc.laps).map((l) => l.t[l.t.length - 1] ?? 0));
  }, [doc]);

  /* The clock. */
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      setT((prev) => {
        const next = prev + dt * speed;
        if (next >= raceEnd) {
          setPlaying(false);
          return raceEnd;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, raceEnd]);

  const ladder = doc?.simulation.ladder;
  const baseModel = ladder?.default ?? "bnn";
  /** One driver's plans under one rung; the default rung is simulation.drivers. */
  const simFor = useCallback(
    (code: string, key: string | null): DriverSim | null => {
      if (!doc) return null;
      if (!key || key === baseModel) return doc.simulation.drivers[code] ?? null;
      return doc.simulation.ladder?.drivers[code]?.[key] ?? doc.simulation.drivers[code] ?? null;
    },
    [doc, baseModel],
  );
  const activeModel = model ?? baseModel;
  const sim = doc && driver ? simFor(driver, activeModel) : null;
  const hasLadder = (code: string) => !!(ladder?.drivers[code] && Object.keys(ladder.drivers[code]).length);
  const ladderHere = !!driver && hasLadder(driver);
  const plan = sim?.plans.find((p) => p.id === planId) ?? null;
  const teamPlan = sim?.plans.find((p) => p.id === sim.team_plan.id) ?? null;
  const bestPlan = sim?.plans.find((p) => p.id === sim.best_plan_id) ?? null;

  /* The strip's per-model plans change only with the driver, not with the clock. */
  const stripSims = useMemo(() => {
    if (!driver || !ladder) return null;
    return Object.fromEntries(ladder.models.map((m) => [m.key, simFor(driver, m.key)]));
  }, [driver, ladder, simFor]);

  /* Ghost lap-end times: the real car's, shifted by the simulated gap. */
  const ghost = useMemo(() => {
    if (!doc || !driver || !sim || !plan || plan.id === sim.team_plan.id) return null;
    const real = doc.laps[driver];
    const offset = new Map(sim.laps.map((lap, j) => [lap, plan.vs_team_s.mean[j]]));
    const t = real.t.map((time, k) => time + (offset.get(real.lap[k]) ?? 0));
    const pit = real.lap.map((lap, k) => {
      if (lap <= sim.decision_lap) return real.pit[k];
      return lap === plan.pit_lap ? 1 : lap === plan.pit_lap + 1 ? 2 : 0;
    });
    return { t, pit };
  }, [doc, driver, sim, plan]);

  /* Each car's normal lap, so a stop can be shown as a wait at the box. */
  const typical = useMemo(() => {
    const out: Record<string, number> = {};
    if (doc) for (const [code, s] of Object.entries(doc.laps)) out[code] = median(s.lap_s);
    return out;
  }, [doc]);

  const selectDriver = useCallback(
    (code: string) => {
      if (!doc) return;
      setDriver(code);
      // Models other than the default exist only for the featured drivers.
      const keep = doc.simulation.ladder?.drivers[code]?.[model ?? ""] ? model : null;
      setModel(keep);
      const s = keep ? doc.simulation.ladder!.drivers[code][keep] : doc.simulation.drivers[code];
      setPlanId(s.best_plan_id);
    },
    [doc, model],
  );

  /* A new model plans the same stop differently: jump to its best plan. */
  const selectModel = useCallback(
    (key: string) => {
      if (!driver) return;
      setModel(key);
      const s = simFor(driver, key);
      if (s) setPlanId(s.best_plan_id);
    },
    [driver, simFor],
  );

  /* Keyboard: space plays and pauses. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
    if (e.key === " ") {
      e.preventDefault();
      setPlaying((p) => !p);
    }
  };

  if (error) {
    return (
      <div ref={rootRef} className="py-10 text-[0.9375rem]" style={{ color: "var(--color-muted)" }}>
        The race replay could not be loaded ({error}).
      </div>
    );
  }
  if (!doc || !doc.track || !sim || !plan || !teamPlan || !bestPlan || !driver) {
    // Holds roughly the replay's height so the page does not jump when it lands.
    return (
      <div ref={rootRef} className="min-h-[34rem] lg:min-h-[52rem] border-t pt-5" style={{ borderColor: HAIR_STRONG }}>
        <span className={CAPS} style={{ ...capsStyle, color: "var(--color-muted)" }}>Loading the race</span>
      </div>
    );
  }

  const track = doc.track;
  const profile = track.pace_profile;
  const driverMeta = new Map(doc.drivers.map((d) => [d.code, d]));
  const focus = driverMeta.get(driver)!;
  const focusColor = focus.color ?? "var(--color-text)";
  const simulated = doc.drivers.filter((d) => doc.simulation.drivers[d.code]);
  const ownTeam = doc.simulation.focus_team ?? driverMeta.get(doc.simulation.focus[0])?.team ?? "The featured team";
  const team = focus.team;

  /* Every car at time T. */
  const cars = doc.drivers.map((d) => {
    const s = doc.laps[d.code];
    const state = carAt(s.t, s.pit, profile, typical[d.code], T);
    const finished = FINISHED.test(d.status ?? "");
    return { d, s, state, retired: state.done && !finished };
  });
  const focusCar = cars.find((c) => c.d.code === driver)!;
  // The ghost is the real car until the decision lap; it appears where they split.
  const split = focusCar.state.completed >= sim.decision_lap;
  const ghostState = ghost && split ? carAt(ghost.t, ghost.pit, profile, typical[driver], T) : null;

  type Row = { key: string; ghost: boolean; car: (typeof cars)[number]; state: CarState; t: number[] };
  const rows: Row[] = cars.map((c) => ({ key: c.d.code, ghost: false, car: c, state: c.state, t: c.s.t }));
  if (ghost && ghostState && !focusCar.retired) {
    rows.push({ key: "ghost", ghost: true, car: focusCar, state: ghostState, t: ghost.t });
  }
  // Ordered the way a timing screen orders them: at the line. Laps completed
  // first, then who crossed it earlier. Ordering by distance round the lap
  // instead disagrees with the gap column whenever a car is in the pits.
  const lastCrossing = (r: Row) => (r.state.completed ? r.t[r.state.completed - 1] : 0);
  rows.sort((a, b) => {
    if (a.car.retired !== b.car.retired) return a.car.retired ? 1 : -1;
    if (b.state.completed !== a.state.completed) return b.state.completed - a.state.completed;
    return lastCrossing(a) - lastCrossing(b);
  });
  const leader = rows.find((r) => !r.ghost) ?? rows[0];
  const leaderLap = Math.min(leader.state.completed + 1, doc.race.total_laps);
  const sc = doc.flags.safety_car.includes(leaderLap);
  const vsc = doc.flags.virtual_safety_car.includes(leaderLap);

  /** The timing-screen gap: to the leader, at this car's last line crossing. */
  const gapToLeader = (r: Row): string => {
    const n = r.state.completed;
    if (n === 0 || r === leader) return n === 0 ? "" : "Leader";
    const crossed = r.t[n - 1];
    const lapsDown = upperBound(leader.t, crossed) - n;
    if (lapsDown >= 1) return `+${lapsDown} lap${lapsDown > 1 ? "s" : ""}`;
    const lt = leader.t[n - 1];
    return lt === undefined ? "" : `+${(crossed - lt).toFixed(1)}`;
  };

  /* The ghost's running gap to the real car, at the last lap both completed. */
  const both = ghostState ? Math.min(ghostState.completed, focusCar.state.completed) : 0;
  const liveGap = ghost && both > 0 ? ghost.t[both - 1] - doc.laps[driver].t[both - 1] : 0;
  const finalGap = plan.vs_team_s.mean[plan.vs_team_s.mean.length - 1];
  const finalLo = plan.vs_team_s.p05[plan.vs_team_s.p05.length - 1];
  const finalHi = plan.vs_team_s.p95[plan.vs_team_s.p95.length - 1];
  const focusIndex = rows.findIndex((r) => !r.ghost && r.car.d.code === driver);
  const ghostIndex = rows.findIndex((r) => r.ghost);
  const ghostRank = ghostState
    ? rows.filter((r) => !r.car.retired).findIndex((r) => r.ghost) + 1 || null
    : null;

  /* Plans on the selected compound, for the pit-lap control. */
  const compounds = Array.from(new Set(sim.plans.map((p) => p.compound)));
  const onCompound = sim.plans.filter((p) => p.compound === plan.compound).sort((a, b) => a.pit_lap - b.pit_lap);
  const stepPlan = (dir: -1 | 1) => {
    const i = onCompound.findIndex((p) => p.id === plan.id);
    const next = onCompound[Math.min(Math.max(i + dir, 0), onCompound.length - 1)];
    if (next) setPlanId(next.id);
  };

  const pad = 40;
  const vbW = track.width * SCALE + pad * 2;
  const vbH = track.height * SCALE + pad * 2;
  const path = track.outline.map(([x, y], i) => `${i ? "L" : "M"}${(x * SCALE).toFixed(1)},${(y * SCALE).toFixed(1)}`).join("") + "Z";
  const cx = (track.outline.reduce((a, p) => a + p[0], 0) / track.outline.length) * SCALE;
  const cy = (track.outline.reduce((a, p) => a + p[1], 0) / track.outline.length) * SCALE;
  const [sfx, sfy] = pointOnTrack(track.outline, 0);
  // The pit lane, drawn just inside the start line: off the racing line, so a
  // stopped car reads as stopped rather than as a car parked on the track.
  const toCenter = Math.hypot(cx - sfx, cy - sfy) || 1;
  const pitXY: [number, number] = [sfx + ((cx - sfx) / toCenter) * 34, sfy + ((cy - sfy) / toCenter) * 34];
  const where = (st: CarState): [number, number] =>
    st.done ? [sfx, sfy] : st.inPit ? pitXY : pointOnTrack(track.outline, st.frac);
  // Track units per CSS pixel, so marks and labels keep a fixed on-screen size.
  const k = mapSize.w ? vbW / mapSize.w : 1.75;
  const px = (rem: number) => rem * mapSize.rem * k;
  const drawStyle: React.CSSProperties = {
    strokeDasharray: 1,
    strokeDashoffset: drawn ? 0 : 1,
    transition: "stroke-dashoffset 1.8s cubic-bezier(0.16, 1, 0.3, 1)",
  };
  // The scrubber steps in whole seconds, so "the end" is within one of it.
  const atEnd = T >= raceEnd - 1;
  const tol = sim.window.tolerance_s.toFixed(0);
  const material = Math.abs(finalGap) > sim.window.tolerance_s;

  return (
    <div ref={rootRef} onKeyDown={onKeyDown} aria-label="Race replay with simulated pit strategies">
      {/* ─── Status line ─────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4 pb-4 border-b" style={{ borderColor: HAIR_STRONG }}>
        <div className="flex items-baseline gap-5">
          <span className="text-[1.375rem] leading-none tabular-nums" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)", fontWeight: 500, letterSpacing: "-0.01em" }}>
            Lap {leaderLap}
            <span style={{ color: "var(--color-muted)" }}>/{doc.race.total_laps}</span>
          </span>
          <span className={CAPS} style={capsStyle}>{doc.race.circuit ?? doc.race.name} {doc.race.season}</span>
          {(sc || vsc) && (
            <span className={CAPS} style={{ ...capsStyle, color: "#c98500" }}>
              {sc ? "Safety car" : "Virtual safety car"}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3 min-w-0">
          {/* The reader plays strategist for one team (Ferrari in this export):
              its drivers were planned by every model, the rest of the grid by
              the default model only. The dropdown groups them to say so. */}
          <LineSelect label="Driver" value={driver} onChange={selectDriver}>
            {[
              { label: `Your team, ${ownTeam} · every model`, own: true },
              { label: `Rest of the grid · ${MODEL_LABEL[baseModel] ?? baseModel} only`, own: false },
            ].map((g) => {
              const group = simulated.filter((d) => hasLadder(d.code) === g.own);
              return group.length ? (
                <optgroup key={g.label} label={g.label} style={{ background: SURFACE }}>
                  {group.map((d) => (
                    <option key={d.code} value={d.code} style={{ background: SURFACE }}>
                      {d.name} · {d.team}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </LineSelect>
          {ladderHere && ladder ? (
            <LineSelect label="Model" value={activeModel} onChange={selectModel}>
              {ladder.models.filter((m) => m.key === baseModel || ladder.drivers[driver]?.[m.key]).map((m) => (
                <option key={m.key} value={m.key} style={{ background: SURFACE }}>
                  {MODEL_LABEL[m.key] ?? m.label ?? m.key}
                </option>
              ))}
            </LineSelect>
          ) : (
            <span className="flex items-baseline gap-3 min-w-0">
              <span className={CAPS} style={capsStyle}>Model</span>
              <span className="border-b pb-1 text-[0.9375rem]" style={{ borderColor: HAIR, color: "var(--color-muted)" }}>
                {MODEL_LABEL[baseModel] ?? baseModel}
              </span>
              <span className="text-[0.6875rem]" style={{ color: "var(--color-muted)" }}>{ownTeam} drivers can switch</span>
            </span>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-x-12 gap-y-12 mt-8">
        {/* ─── Track and transport ──────────────────────────────────────
            The running order is taller than the map, so on desktop the map
            centers in the spare height and the scrubber lines up with the
            tower's last row instead of leaving a gap under itself. */}
        <div className="lg:col-span-8 flex flex-col">
          <div className="lg:flex-1 flex items-center">
          <div ref={mapRef} className="w-full">
          <svg viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`} className="block w-full h-auto" role="img"
            aria-label={`Track map of ${doc.race.circuit ?? doc.race.name} with car positions on lap ${leaderLap}`}>
            <path d={path} pathLength={1} fill="none" stroke={ASPHALT} strokeWidth={22} strokeLinejoin="round" style={drawStyle} />
            <path d={path} pathLength={1} fill="none" stroke="rgba(216,207,196,0.2)" strokeWidth={1.5} strokeLinejoin="round" style={drawStyle} />
            <circle cx={sfx} cy={sfy} r={px(0.2)} fill="none" stroke="var(--color-muted)" strokeWidth={1.5} />
            {/* Turn numbers help on a wide map and are clutter on a phone. */}
            {mapSize.w >= 500 && track.corners?.map((c) => {
              const dx = c.x * SCALE - cx;
              const dy = c.y * SCALE - cy;
              const len = Math.hypot(dx, dy) || 1;
              return (
                <text key={c.label} x={c.x * SCALE + (dx / len) * px(1.1)} y={c.y * SCALE + (dy / len) * px(1.1) + px(0.22)}
                  textAnchor="middle" fontSize={px(0.625)} fill="rgba(156,153,143,0.5)" style={{ fontFamily: "var(--font-mono)" }}>
                  {c.label}
                </text>
              );
            })}
            {cars.filter((c) => !c.retired && c.d.code !== driver).map((c) => {
              const [x, y] = where(c.state);
              return (
                <circle key={c.d.code} cx={x} cy={y} r={px(0.28)} fill={c.d.color ?? "#9c998f"}
                  stroke={SURFACE} strokeWidth={px(0.1)} opacity={c.state.inPit ? 0.45 : 0.9} />
              );
            })}
            {ghost && ghostState && !ghostState.done && (() => {
              const [x, y] = where(ghostState);
              return (
                <g>
                  <circle cx={x} cy={y} r={px(0.4)} fill="none" stroke={focusColor} strokeWidth={px(0.12)} strokeDasharray={`${px(0.2)} ${px(0.12)}`} />
                  <text x={x} y={y - px(0.75)} textAnchor="middle" fontSize={px(0.75)} fill={GHOST_TEXT}
                    stroke={SURFACE} strokeWidth={px(0.25)} paintOrder="stroke" style={{ fontFamily: "var(--font-mono)" }}>
                    ghost
                  </text>
                </g>
              );
            })()}
            {(() => {
              const c = focusCar;
              if (c.retired) return null;
              const [x, y] = where(c.state);
              return (
                <g>
                  <circle cx={x} cy={y} r={px(0.4)} fill={focusColor} stroke={SURFACE} strokeWidth={px(0.1)} />
                  <text x={x} y={y + px(1.3)} textAnchor="middle" fontSize={px(0.75)} fill="var(--color-text)"
                    stroke={SURFACE} strokeWidth={px(0.25)} paintOrder="stroke" style={{ fontFamily: "var(--font-mono)" }}>
                    {driver}
                  </text>
                </g>
              );
            })()}
          </svg>
          </div>
          </div>

          <div className="mt-6 flex items-center gap-6">
            <button type="button" onClick={() => { if (atEnd) setT(0); setPlaying((p) => !p); }}
              className={`${CAPS} w-[4.25rem] text-left transition-colors hover:text-[var(--accent-tertiary)]`}
              style={{ fontFamily: "var(--font-display)", color: "var(--color-text)", fontWeight: 500 }}
              aria-label={playing ? "Pause replay" : "Play replay"}>
              {playing ? "Pause" : atEnd ? "Replay" : "Play"}
            </button>
            <input type="range" min={0} max={raceEnd} step={1} value={T}
              onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }}
              className="scrub flex-1" style={{ "--p": `${(T / raceEnd) * 100}%` } as React.CSSProperties}
              aria-label="Race time" />
            <div className="flex gap-3" role="group" aria-label="Playback speed">
              {SPEEDS.map((s) => (
                <button key={s} type="button" onClick={() => setSpeed(s)}
                  className="text-[0.75rem] tabular-nums transition-colors hover:text-[var(--color-text)]"
                  style={{ fontFamily: "var(--font-mono)", color: s === speed ? "var(--color-text)" : "var(--color-muted)",
                    textDecoration: s === speed ? "underline" : "none", textUnderlineOffset: "4px" }}
                  aria-pressed={s === speed}>
                  {s}×
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ─── Running order ──────────────────────────────────────────── */}
        <ol className="lg:col-span-4 text-[0.75rem] self-start" aria-label="Running order">
          {rows.map((r, i) => {
            // On a phone the full tower is longer than the replay; keep the
            // podium and the neighborhood of the car being followed.
            const near = (k: number) => k >= 0 && Math.abs(i - k) <= 2;
            const keepOnMobile = i < 3 || near(focusIndex) || near(ghostIndex);
            const c = r.car;
            const isFocus = !r.ghost && c.d.code === driver;
            const tyreSeries = c.s.tyre;
            const tyre = r.ghost
              ? (doc.laps[driver].lap[r.state.completed] ?? 0) > plan.pit_lap
                ? COMPOUND_LETTER[plan.compound] ?? "H"
                : tyreSeries[Math.min(r.state.completed, tyreSeries.length - 1)]
              : tyreSeries[Math.min(r.state.completed, tyreSeries.length - 1)];
            const color = r.ghost
              ? GHOST_TEXT
              : c.retired ? "rgba(156,153,143,0.5)" : isFocus ? "var(--color-text)" : "var(--color-muted)";
            return (
              <li key={r.key} className={`${keepOnMobile ? "grid" : "hidden lg:grid"} grid-cols-[1.5rem_1fr_auto] gap-3 py-[0.15rem] border-b items-baseline`}
                style={{ borderColor: HAIR, color }}>
                <span className="tabular-nums" style={{ fontFamily: "var(--font-mono)" }}>{c.retired ? "" : i + 1}</span>
                <span className="flex items-baseline gap-2">
                  <span className="inline-block w-[0.2rem] h-[0.75rem] self-center"
                    style={{ background: r.ghost ? "transparent" : c.d.color ?? "#9c998f",
                      outline: r.ghost ? `1px dashed ${focusColor}` : "none" }} />
                  <span style={{ fontWeight: isFocus || r.ghost ? 600 : 400 }}>
                    {c.d.code}{r.ghost ? ` ghost · lap ${plan.pit_lap}` : ""}
                  </span>
                  <span className="text-[0.6875rem]" style={{ color: TYRE[tyre]?.color ?? "inherit", fontFamily: "var(--font-mono)" }}>{tyre}</span>
                  {r.state.inPit && <span className="text-[0.6875rem] uppercase tracking-[0.14em]">Pit</span>}
                </span>
                <span className="tabular-nums whitespace-nowrap" style={{ fontFamily: "var(--font-mono)" }}
                  title={r.ghost ? `Gap to ${focus.name}'s real race, the stop ${team} actually made` : undefined}>
                  {/* Every other row is a gap to the leader; the ghost's is to its own real car. */}
                  {r.ghost && !c.retired && (
                    <span className="mr-1.5 text-[0.625rem]" style={{ color: "var(--color-muted)" }}>vs real {driver}</span>
                  )}
                  {c.retired ? "Out" : r.ghost ? fmtGap(liveGap).replace(" s", "") : gapToLeader(r)}
                </span>
              </li>
            );
          })}
        </ol>

        {/* ─── The stop: each model's pick, then the reader's ─────────── */}
        <div className="lg:col-span-8 pt-8 border-t" style={{ borderColor: HAIR_STRONG }}>
          {ladderHere && ladder && stripSims && (
            <div className="mb-12">
              <p className={`${CAPS} mb-5`} style={capsStyle}>Where each model would stop {surname(focus.name)}</p>
              <StopStrip
                ladder={ladder}
                baseModel={baseModel}
                driver={driver}
                team={team}
                sims={stripSims}
                active={activeModel}
                onSelect={selectModel}
              />
            </div>
          )}
          <p className={`${CAPS} mb-1.5`} style={capsStyle}>Choose the ghost&rsquo;s stop</p>
          <p className="mb-4 text-[0.8125rem]" style={{ color: "var(--color-muted)" }}>
            Seconds lost against the best plan, by pit lap. Click a point.
          </p>
          <SweepChart sim={sim} selectedId={plan.id} team={team} onSelect={setPlanId} />
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
            <button type="button" onClick={() => stepPlan(-1)} className="text-[0.9375rem] transition-colors hover:text-[var(--accent-tertiary)]" style={{ color: "var(--color-text)" }} aria-label="Stop one lap earlier">‹ Earlier</button>
            <span className="text-[0.9375rem] tabular-nums" style={{ fontFamily: "var(--font-mono)", color: "var(--color-text)" }}>
              Lap {plan.pit_lap} · {tyreName(plan.compound)}
            </span>
            <button type="button" onClick={() => stepPlan(1)} className="text-[0.9375rem] transition-colors hover:text-[var(--accent-tertiary)]" style={{ color: "var(--color-text)" }} aria-label="Stop one lap later">Later ›</button>
            {compounds.length > 1 && (
              <span className="flex gap-5" role="group" aria-label="Tyre after the stop">
                {compounds.map((c) => {
                  const best = sim.plans.filter((p) => p.compound === c).sort((a, b) => a.total_s - b.total_s)[0];
                  const on = c === plan.compound;
                  return (
                    <button key={c} type="button" onClick={() => setPlanId(best.id)}
                      className="flex items-center gap-2 text-[0.8125rem] transition-colors hover:text-[var(--color-text)]"
                      style={{ color: on ? "var(--color-text)" : "var(--color-muted)" }}
                      aria-pressed={on}>
                      <span className="inline-block w-3 h-[2px]" style={{ background: tyreColor(c) }} />
                      <span style={{ textDecoration: on ? "underline" : "none", textUnderlineOffset: "4px" }}>{tyreName(c)}</span>
                    </button>
                  );
                })}
              </span>
            )}
          </div>
        </div>

        {/* ─── The verdict ────────────────────────────────────────────── */}
        <div className="lg:col-span-4 pt-8 border-t" style={{ borderColor: HAIR_STRONG }} aria-live="polite">
          <dl className="text-[0.875rem]">
            {[
              ["At lap " + sim.decision_lap, `P${sim.state.position ?? "?"} · ${tyreName(sim.state.compound)}, ${sim.state.tyre_age} laps old`],
              [team, `Stopped lap ${sim.team_plan.pit_lap} · ${tyreName(sim.team_plan.compound)}`],
              ["Model", `Best lap ${bestPlan.pit_lap} · ${tyreName(bestPlan.compound)}`],
              ["Window", `Laps ${sim.window.lo} to ${sim.window.hi}`],
            ].map(([k, v]) => (
              <div key={k} className="grid grid-cols-[5.75rem_1fr] gap-3 py-2 border-b items-baseline" style={{ borderColor: HAIR }}>
                <dt className={CAPS} style={capsStyle}>{k}</dt>
                <dd className="tabular-nums" style={{ fontFamily: "var(--font-mono)", color: "var(--color-text)", fontSize: "0.8125rem" }}>{v}</dd>
              </div>
            ))}
          </dl>

          {plan.id === teamPlan.id ? (
            <p className="mt-8 text-[1rem] leading-[1.65]" style={{ color: "var(--color-text)" }}>
              This is the stop {team} made. Pick another lap to race a ghost against it.
            </p>
          ) : (
            <>
              <p className="mt-8 flex items-baseline gap-3 leading-none">
                <span className="dissolve-target" style={{ fontFamily: "var(--font-display)", fontSize: "clamp(2.5rem, 4.4vw, 3.5rem)", letterSpacing: "-0.035em", color: "var(--color-text)", fontWeight: 500 }}>
                  {Math.abs(finalGap) < 0.05 ? "0.0" : Math.abs(finalGap).toFixed(1)} s
                </span>
                <span className="text-[1.0625rem]" style={{ fontFamily: "var(--font-display)", color: "var(--color-muted)", fontWeight: 500 }}>
                  {finalGap < -0.05 ? "ahead" : finalGap > 0.05 ? "behind" : "level"}
                </span>
              </p>
              <p className="mt-3 text-[0.875rem] leading-[1.6]" style={{ color: "var(--color-muted)" }}>
                at the flag, stopping lap {plan.pit_lap} instead of {sim.team_plan.pit_lap}. 90% range{" "}
                {rangeInWords(finalLo, finalHi)}.
              </p>
              {/* The verdict is about the two plans being raced, so it compares
                  their gap with the spread of one real pit stop. */}
              <p className="mt-6 text-[0.9375rem] leading-[1.65] border-l pl-4" style={{ color: "var(--color-text)", borderColor: material ? "var(--accent-tertiary)" : HAIR_STRONG }}>
                {material
                  ? `More than one pit stop's ${tol}\u00a0s spread, so a real disagreement with ${team}.`
                  : `Less than one pit stop's ${tol}\u00a0s spread, so not worth acting on.`}
              </p>
              <p className="mt-5 text-[0.75rem] tabular-nums" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }}>
                {ghostState && !ghostState.done
                  ? `Ghost ${fmtGap(liveGap)} vs the real car · P${ghostRank}`
                  : !split
                    ? `The ghost splits off after lap ${sim.decision_lap}.`
                    : ""}
              </p>
            </>
          )}
          <p className="mt-6 text-[0.75rem] leading-[1.6]" style={{ color: "var(--color-muted)" }}>
            The ghost runs the real car&rsquo;s laps plus the simulated difference
            between the two plans. The simulator assumes clear air, so it compares
            plans; it does not forecast the race.
          </p>
        </div>
      </div>
    </div>
  );
}

/* ─── Where each model would stop ────────────────────────────────────────── */

/**
 * One row per rung: its recommended lap, its decision window as a band, and
 * the team's real stop as a rule through every row. The rule of thumb has no
 * simulation, so it has a lap and no window.
 */
const StopStrip = memo(function StopStrip({
  ladder, baseModel, driver, team, sims, active, onSelect,
}: {
  ladder: Ladder;
  baseModel: string;
  driver: string;
  team: string;
  sims: Record<string, DriverSim | null>;
  active: string;
  onSelect: (key: string) => void;
}) {
  const base = sims[baseModel];
  if (!base) return null;
  const rule = ladder.rules?.[driver]?.pit_lap;
  type Row = { key: string; step: number; best: number | null; lo: number | null; hi: number | null; clickable: boolean };
  const rows: Row[] = [];
  if (rule !== undefined) rows.push({ key: "rules", step: 0, best: rule, lo: null, hi: null, clickable: false });
  for (const m of ladder.models) {
    const s = sims[m.key];
    if (!s || (m.key !== baseModel && !ladder.drivers[driver]?.[m.key])) continue;
    const best = s.plans.find((p) => p.id === s.best_plan_id)?.pit_lap ?? null;
    rows.push({ key: m.key, step: m.step ?? rows.length, best, lo: s.window.lo, hi: s.window.hi, clickable: true });
  }
  const x0 = base.decision_lap;
  const x1 = base.total_laps;
  // Percent along the lap axis, inset so a dot at either end is not clipped.
  const pct = (lap: number) => `${2 + ((lap - x0) / (x1 - x0)) * 96}%`;
  const teamLap = base.team_plan.pit_lap;
  const ticks = Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i).filter((l) => l % 5 === 0);
  const LABEL_COL = "grid grid-cols-[minmax(7.5rem,13rem)_1fr] gap-x-4 items-center";

  return (
    <div role="group" aria-label={`Recommended stop lap for ${driver} under each model; ${team} stopped on lap ${teamLap}.`}>
      {rows.map((r) => {
        const on = r.key === active;
        const label = (
          <>
            <span className="inline-block w-4 tabular-nums" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }}>{r.step}</span>
            {MODEL_LABEL[r.key] ?? r.key}
          </>
        );
        return (
          <div key={r.key} className={`${LABEL_COL} min-h-[2rem] group`}>
            {r.clickable ? (
              <button type="button" onClick={() => onSelect(r.key)} aria-pressed={on}
                className="text-left text-[0.8125rem] leading-tight py-1 transition-colors group-hover:text-[var(--color-text)]"
                style={{ color: on ? "var(--color-text)" : "var(--color-muted)" }}>
                <span style={{ textDecoration: on ? "underline" : "none", textUnderlineOffset: "4px" }}>{label}</span>
              </button>
            ) : (
              <span className="text-[0.8125rem] leading-tight py-1" style={{ color: "var(--color-muted)" }}>{label}</span>
            )}
            <div className="relative h-full min-h-[2rem]" aria-hidden="true"
              onClick={() => r.clickable && onSelect(r.key)} style={{ cursor: r.clickable ? "pointer" : "default" }}>
              <div className="absolute inset-x-0 top-1/2 h-px" style={{ background: HAIR }} />
              {r.lo !== null && r.hi !== null && (
                <div className="absolute top-1/2 -translate-y-1/2 h-[5px] rounded-full"
                  style={{ left: pct(r.lo - 0.4), width: `calc(${pct(r.hi + 0.4)} - ${pct(r.lo - 0.4)})`,
                    background: on ? "rgba(216,207,196,0.4)" : "rgba(216,207,196,0.22)" }} />
              )}
              <div className="absolute top-0 bottom-0 w-px" style={{ left: pct(teamLap), background: "rgba(230,226,218,0.55)" }} />
              {r.best !== null && (
                <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-300"
                  style={{ left: pct(r.best), width: on ? "0.75rem" : "0.55rem", height: on ? "0.75rem" : "0.55rem",
                    background: on ? "var(--color-text)" : "var(--color-muted)", boxShadow: `0 0 0 2px ${SURFACE}` }} />
              )}
            </div>
          </div>
        );
      })}
      <div className={LABEL_COL}>
        <span className="text-[0.75rem]" style={{ color: "var(--color-muted)" }}>Pit lap</span>
        <div className="relative h-5">
          {ticks.map((l) => (
            <span key={l} className={`absolute -translate-x-1/2 text-[0.75rem] tabular-nums ${l % 10 ? "hidden sm:block" : ""}`}
              style={{ left: pct(l), color: "var(--color-muted)", fontFamily: "var(--font-mono)" }}>{l}</span>
          ))}
        </div>
      </div>
      <p className="mt-3 text-[0.75rem] leading-[1.6]" style={{ color: "var(--color-muted)" }}>
        Dot: the model&rsquo;s best lap. Band: its decision window. Line: lap {teamLap}, {team}&rsquo;s stop.
      </p>
    </div>
  );
});

/* ─── The sweep, as a control ────────────────────────────────────────────── */

const SweepChart = memo(function SweepChart({ sim, selectedId, team, onSelect }: {
  sim: DriverSim;
  selectedId: number;
  team: string;
  onSelect: (id: number) => void;
}) {
  const [ref, size] = useMeasure();
  const W = Math.max(280, size.w || 640);
  const H = Math.round(Math.min(250, Math.max(200, W * 0.36)));
  const fs = 0.6875 * size.rem;
  const m = { l: fs * 3.4, r: 16, t: 16, b: fs * 3 };
  const laps = sim.plans.map((p) => p.pit_lap);
  const x0 = Math.min(...laps) - 0.5;
  const x1 = Math.max(...laps) + 0.5;
  const top = Math.max(4, ...sim.plans.map((p) => p.gap_to_best_s));
  const step = [1, 2, 5, 10, 20, 50].find((k) => top / k <= 5) ?? 100;
  const yMax = Math.ceil((top * 1.04) / step) * step;
  const X = (lap: number) => m.l + ((lap - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (s: number) => m.t + (1 - s / yMax) * (H - m.t - m.b);
  const tol = sim.window.tolerance_s;
  const byCompound = new Map<string, Plan[]>();
  for (const p of sim.plans) byCompound.set(p.compound, [...(byCompound.get(p.compound) ?? []), p]);
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);
  const lapTicks = laps.filter((l, i, a) => a.indexOf(l) === i && l % 5 === 0);
  const teamPlan = sim.plans.find((p) => p.id === sim.team_plan.id);

  const hit = Math.min(13, (X(x0 + 1) - X(x0)) / 2);

  return (
    <div ref={ref}>
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full h-auto" role="img"
      aria-label={`Seconds lost against the best plan by pit lap. Decision window laps ${sim.window.lo} to ${sim.window.hi}.`}>
      <rect x={X(sim.window.lo - 0.5)} y={m.t} width={X(sim.window.hi + 0.5) - X(sim.window.lo - 0.5)} height={H - m.t - m.b} fill="rgba(216,207,196,0.06)" />
      {ticks.map((t) => (
        <g key={t}>
          <line x1={m.l} x2={W - m.r} y1={Y(t)} y2={Y(t)} stroke={HAIR} />
          <text x={m.l - 8} y={Y(t) + 4} textAnchor="end" fontSize={fs} fill="var(--color-muted)" style={{ fontFamily: "var(--font-mono)" }}>{t}s</text>
        </g>
      ))}
      <line x1={m.l} x2={W - m.r} y1={Y(tol)} y2={Y(tol)} stroke="var(--color-muted)" strokeDasharray="2 4" />
      <text x={W - m.r} y={Y(tol) - 6} textAnchor="end" fontSize={fs} fill="var(--color-muted)">{tol.toFixed(0)} s: one pit stop&rsquo;s spread</text>
      <text x={X(sim.window.lo - 0.5) + 6} y={m.t + 14} fontSize={fs} fill="var(--color-muted)">decision window</text>
      {lapTicks.map((l) => (
        <text key={l} x={X(l)} y={H - 12} textAnchor="middle" fontSize={fs} fill="var(--color-muted)" style={{ fontFamily: "var(--font-mono)" }}>{l}</text>
      ))}
      {Array.from(byCompound.entries()).map(([compound, plans]) => {
        const sorted = [...plans].sort((a, b) => a.pit_lap - b.pit_lap);
        const color = tyreColor(compound);
        const d = sorted.map((p, i) => `${i ? "L" : "M"}${X(p.pit_lap).toFixed(1)},${Y(p.gap_to_best_s).toFixed(1)}`).join("");
        return (
          <g key={compound}>
            <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {sorted.map((p) => {
              const on = p.id === selectedId;
              return (
                <g key={p.id} style={{ cursor: "pointer" }} onClick={() => onSelect(p.id)}>
                  <circle cx={X(p.pit_lap)} cy={Y(p.gap_to_best_s)} r={hit} fill="transparent" />
                  <circle cx={X(p.pit_lap)} cy={Y(p.gap_to_best_s)} r={on ? 7 : 3}
                    fill={on ? "var(--color-text)" : color} stroke={SURFACE} strokeWidth={2} />
                  <title>Lap {p.pit_lap}, {tyreName(compound)}: +{p.gap_to_best_s.toFixed(2)} s against the best plan</title>
                </g>
              );
            })}
          </g>
        );
      })}
      {teamPlan && (
        <g pointerEvents="none">
          <circle cx={X(teamPlan.pit_lap)} cy={Y(teamPlan.gap_to_best_s)} r={7} fill="none" stroke="var(--color-text)" strokeWidth={1.5} />
          <text x={X(teamPlan.pit_lap) + 10} y={Y(teamPlan.gap_to_best_s) + 17} fontSize={fs} fill="var(--color-text)">{team}&rsquo;s stop</text>
        </g>
      )}
    </svg>
    </div>
  );
});
