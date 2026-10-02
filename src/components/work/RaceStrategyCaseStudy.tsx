/**
 * Race strategy & FastF1, project case study.
 *
 * Same editorial language as the forecasting pane (Neue Haas as the dominant
 * voice, Satoshi for reading, mono only as a technical accent, structure from
 * hairlines and folios), different shape. NixTLA is a tool, so its page ends on
 * the app. This project is an evaluation with a live artifact, so the replay
 * leads and every later section is a figure first and a sentence or two after.
 * Depth lives in the repo's write-up; this page is sized for a two-minute read.
 *
 * Numbers arrive as props from src/data/f1Facts.ts, computed at build time
 * from the model repo's export, so a retrain changes the page rather than
 * leaving it stale. Historical numbers from the audits are the exception.
 */
import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

import { EASE, Marker, Reveal, Rule, TextLink } from "./caseStudyPrimitives";
import { MODEL_LABEL, RaceSimulator } from "./RaceSimulator";
import type { F1Facts, Rung } from "../../data/f1Facts";

const SOURCE_URL = "https://github.com/CarterDaly/F1_BNN";
const WRITEUP_URL = `${SOURCE_URL}/blob/main/docs/CASE_STUDY.md`;
const AUDITS_URL = `${SOURCE_URL}/blob/main/docs/DEBUGGING.md`;

const HAIR = "rgba(216,207,196,0.12)";
const HAIR_STRONG = "rgba(216,207,196,0.2)";
const INK = "var(--color-text)";
const DIM = "rgba(156,153,143,0.6)";

const caps: React.CSSProperties = { fontFamily: "var(--font-display)", color: "var(--accent-tertiary)", fontWeight: 500 };
const display = (size: string, weight = 500): React.CSSProperties => ({
  fontFamily: "var(--font-display)",
  fontSize: size,
  lineHeight: 1.08,
  letterSpacing: "-0.025em",
  color: INK,
  fontWeight: weight,
});

/** A section-opening statement in the editorial voice. */
function Statement({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={`dissolve-target ${className}`} style={display("clamp(2rem, 4.6vw, 3.5rem)")}>
      {children}
    </p>
  );
}

/** The smaller editorial voice, for sections where a figure does the talking. */
function Lede({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <p
      className={`dissolve-target ${className}`}
      style={{ ...display("clamp(1.4rem, 2.4vw, 1.9rem)", 400), lineHeight: 1.25, letterSpacing: "-0.015em" }}
    >
      {children}
    </p>
  );
}

const Accent = ({ children }: { children: React.ReactNode }) => (
  <span style={{ color: "var(--accent-secondary)" }}>{children}</span>
);

/* ─── Scorecard ──────────────────────────────────────────────────────────── */

type PanelKey = "forecast" | "decision" | "honesty";

/** A round axis that covers [lo, hi] in about four steps. */
function niceAxis(lo: number, hi: number) {
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((k) => k * mag >= raw) ?? 10) * mag;
  const a = Math.floor(lo / step) * step;
  const b = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = a; v <= b + step / 2; v += step) ticks.push(+v.toFixed(6));
  return { domain: [a, b] as [number, number], ticks };
}

type Panel = {
  key: PanelKey;
  title: string;
  note: React.ReactNode;
  domain: [number, number];
  ticks: number[];
  tick: (v: number) => string;
};

function buildPanels(rungs: Rung[]): Panel[] {
  const vals = (f: (r: Rung) => (number | null)[]) => rungs.flatMap(f).filter((v): v is number => v != null);
  const fc = niceAxis(Math.min(...vals((r) => [r.forecast])), Math.max(...vals((r) => [r.forecast])));
  const dc = niceAxis(
    Math.min(...vals((r) => [r.decision, r.decisionLo])),
    Math.max(...vals((r) => [r.decision, r.decisionHi])),
  );
  const hc = niceAxis(Math.min(...vals((r) => [r.raceCoverage])), Math.max(0.9, ...vals((r) => [r.lapCoverage])));
  return [
    { key: "forecast", title: "Forecast", note: "Interval score on unseen races, s. Lower is better.", ...fc, tick: (v) => v.toFixed(2) },
    { key: "decision", title: "Decision", note: "Laps from the team’s real stop. Lower is better.", ...dc, tick: (v) => `${v}` },
    {
      key: "honesty",
      title: "Honesty",
      note: (
        <>
          Inside its 90% range:{" "}
          <span className="inline-block w-2 h-2 rounded-full align-middle" style={{ border: `1.5px solid ${INK}` }} /> laps,{" "}
          <span className="inline-block w-2 h-2 rounded-full align-middle" style={{ background: INK }} /> whole races
        </>
      ),
      ...hc,
      tick: (v) => `${Math.round(v * 100)}%`,
    },
  ];
}

/** Percent along a panel, inset so marks at either end are not clipped. */
const at = (p: Panel, v: number) => 3 + ((v - p.domain[0]) / (p.domain[1] - p.domain[0])) * 94;

function Mark({ left, on, ring = false, size }: { left: number; on: boolean; ring?: boolean; size?: string }) {
  const s = size ?? (on ? "0.625rem" : "0.5rem");
  return (
    <span
      className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
      style={{
        left: `${left}%`,
        width: s,
        height: s,
        background: ring ? "var(--color-bg)" : on ? INK : DIM,
        border: ring ? `1.5px solid ${on ? INK : DIM}` : "none",
        boxShadow: "0 0 0 2px var(--color-bg)",
      }}
    />
  );
}

/** A direct label beside a mark; `from`/`to` are the extent of the mark it labels. */
function ValueLabel({ from, to, children }: { from: number; to: number; children: React.ReactNode }) {
  const flip = to > 78;
  const left = flip ? from : to;
  return (
    <span
      className="absolute top-1/2 -translate-y-1/2 text-[0.75rem] tabular-nums whitespace-nowrap"
      style={{
        fontFamily: "var(--font-mono)",
        color: INK,
        ...(flip ? { right: `calc(${100 - left}% + 0.7rem)` } : { left: `calc(${left}% + 0.7rem)` }),
      }}
    >
      {children}
    </span>
  );
}

/** One rung's mark in one panel. Chart marks are hidden from screen readers; the table below carries the numbers. */
function Cell({ p, r, on, i, rm }: { p: Panel; r: Rung; on: boolean; i: number; rm: boolean }) {
  return (
    <div className="relative h-full self-stretch" aria-hidden="true">
      {p.key === "honesty" && <Target p={p} label={i === 0} />}
      <CellMarks p={p} r={r} on={on} i={i} rm={rm} />
    </div>
  );
}

function CellMarks({ p, r, on, i, rm }: { p: Panel; r: Rung; on: boolean; i: number; rm: boolean }) {
  const rail = <span className="absolute inset-x-0 top-1/2 h-px" style={{ background: HAIR }} />;
  if (p.key === "forecast" || p.key === "decision") {
    const v = p.key === "forecast" ? r.forecast : r.decision;
    if (v == null)
      return (
        <span className="absolute top-1/2 -translate-y-1/2 text-[0.75rem]" style={{ color: DIM }}>n/a</span>
      );
    const x = at(p, v);
    return (
      <>
        {rail}
        {p.key === "decision" && r.decisionLo != null && r.decisionHi != null && (
          <span
            className="absolute top-1/2 h-px"
            style={{ left: `${at(p, r.decisionLo)}%`, width: `${at(p, r.decisionHi) - at(p, r.decisionLo)}%`, background: on ? "rgba(230,226,218,0.6)" : DIM }}
          />
        )}
        <Mark left={x} on={on} />
        {on && (
          <ValueLabel
            from={Math.min(x, r.decisionLo != null && p.key === "decision" ? at(p, r.decisionLo) : x)}
            to={Math.max(x, r.decisionHi != null && p.key === "decision" ? at(p, r.decisionHi) : x)}
          >
            {p.key === "forecast" ? v.toFixed(3) : v.toFixed(1)}
          </ValueLabel>
        )}
      </>
    );
  }
  // Honesty: the ring is the usual per-lap test, the dot is whole races. The
  // line between them draws in from the ring, so the drop reads as a drop.
  if (r.lapCoverage == null || r.raceCoverage == null)
    return (
      <span className="absolute top-1/2 -translate-y-1/2 text-[0.75rem]" style={{ color: DIM }}>n/a</span>
    );
  const lap = at(p, r.lapCoverage);
  const race = at(p, r.raceCoverage);
  const lo = Math.min(lap, race);
  return (
    <>
      {rail}
      <motion.span
        className="absolute top-1/2 h-px"
        style={{ left: `${lo}%`, width: `${Math.abs(lap - race)}%`, background: on ? INK : DIM, transformOrigin: lap > race ? "right" : "left" }}
        initial={rm ? false : { scaleX: 0 }}
        whileInView={{ scaleX: 1 }}
        viewport={{ once: true, margin: "0px 0px -80px 0px" }}
        transition={{ duration: 1, delay: 0.25 + i * 0.07, ease: EASE }}
      />
      <Mark left={lap} on={on} ring />
      <motion.span
        initial={rm ? false : { opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true, margin: "0px 0px -80px 0px" }}
        transition={{ duration: 0.4, delay: 0.85 + i * 0.07 }}
      >
        <Mark left={race} on={on} />
        {on && <ValueLabel from={Math.min(race, lap)} to={Math.max(race, lap)}>{Math.round(r.raceCoverage * 100)}%</ValueLabel>}
      </motion.span>
    </>
  );
}

const cost = (r: Rung) =>
  r.planSeconds == null ? "n/a" : r.planSeconds === 0 ? "instant" : `${r.planSeconds < 1 ? r.planSeconds.toFixed(2) : r.planSeconds.toFixed(1)} s`;

/** Plain words for a non-specialist, then the technical name for everyone else. */
const MODEL_NOTE: Record<string, { plain: string; tech: string }> = {
  rules: {
    plain: "No model at all. Stop when the tyre reaches the age that compound usually lasts at this track, judged from past races.",
    tech: "Median stint life per compound and circuit · Kaplan-Meier, training races only",
  },
  ridge_clean: {
    plain: "A straight-line formula for lap time, using only what a plan can know in advance: tyres, fuel, track, car and weather.",
    tech: "Ridge regression · uncertainty from resampling whole races",
  },
  ridge_all: {
    plain: "The same formula, also told the running order, the gaps to other cars and who is driving, none of which a plan can change.",
    tech: "Ridge regression · the network’s full input set",
  },
  lgbm_bag: {
    plain: "Hundreds of small decision trees added together, so effects can bend and combine instead of following straight lines.",
    tech: "LightGBM · bagged over races",
  },
  bnn: {
    plain: "A neural network that keeps a range of plausible settings instead of one, so every prediction comes with error bars.",
    tech: "Pyro on PyTorch · variational inference · one 64-unit hidden layer",
  },
  hier: {
    plain: "Straight lines again, but told that laps share a set of tyres, a race and a track. It expects every new race to be a little different, and its error bars say so.",
    tech: "Gibbs sampler written for this project · each race gets its own tyre-wear rate",
  },
};

/** A model's name as a toggle: the "+" opens its note, as on the forecasting page. */
function RungToggle({ r, open, onToggle }: { r: Rung; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={`model-note-${r.key}`}
      className="flex w-full items-baseline gap-3 text-left text-[0.875rem] leading-tight transition-colors text-[var(--color-muted)] group-hover:text-[var(--color-text)]"
      style={open ? { color: INK } : undefined}
    >
      <span className="tabular-nums text-[0.75rem]" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }}>{r.step}</span>
      <span className="flex-1">{MODEL_LABEL[r.key] ?? r.key}</span>
      <span
        className="text-[1rem] leading-none transition-transform duration-300"
        style={{ color: "var(--accent-tertiary)", transform: open ? "rotate(45deg)" : "none" }}
        aria-hidden="true"
      >
        +
      </span>
    </button>
  );
}

function ModelNote({ r, rm, className = "" }: { r: Rung; rm: boolean; className?: string }) {
  const note = MODEL_NOTE[r.key];
  if (!note) return null;
  return (
    <motion.div
      id={`model-note-${r.key}`}
      initial={rm ? false : { height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={rm ? undefined : { height: 0, opacity: 0 }}
      transition={{ duration: 0.45, ease: EASE }}
      className="overflow-hidden"
    >
      <div className={`pb-5 pt-1 ${className}`}>
        <p className="text-[0.9375rem] leading-[1.6] max-w-[62ch]" style={{ color: INK }}>{note.plain}</p>
        <p className="mt-1.5 text-[0.75rem] leading-[1.6]" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }}>{note.tech}</p>
      </div>
    </motion.div>
  );
}

function RungLabel({ r }: { r: Rung }) {
  return (
    <span className="flex items-baseline gap-3 text-[0.875rem] leading-tight transition-colors text-[var(--color-muted)] group-hover:text-[var(--color-text)]">
      <span className="tabular-nums text-[0.75rem]" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }}>{r.step}</span>
      {MODEL_LABEL[r.key] ?? r.key}
    </span>
  );
}

function Axis({ p }: { p: Panel }) {
  return (
    <div className="relative h-6">
      {p.ticks.map((t) => (
        <span
          key={t}
          className="absolute top-1 -translate-x-1/2 text-[0.6875rem] tabular-nums"
          style={{ left: `${at(p, t)}%`, fontFamily: "var(--font-mono)", color: "var(--color-muted)" }}
        >
          {p.tick(t)}
        </span>
      ))}
    </div>
  );
}

/** The 90% target: each honesty cell draws its own segment, and the first row names it. */
function Target({ p, label }: { p: Panel; label: boolean }) {
  const x = at(p, 0.9);
  return (
    <>
      <span className="absolute top-0 bottom-0 w-px pointer-events-none" style={{ left: `${x}%`, background: "rgba(216,207,196,0.35)" }} />
      {label && (
        <span className="absolute top-3 text-[0.6875rem] whitespace-nowrap pointer-events-none" style={{ right: `calc(${100 - x}% + 0.5rem)`, color: "var(--accent-tertiary)" }}>
          90% target
        </span>
      )}
    </>
  );
}

/**
 * Six rungs, three questions, plus cost. Rows read as what each step of
 * complexity buys; columns as who wins each question. Ink marks the winner and
 * its statistical ties; everything else recedes. Desktop reads across a row;
 * a phone stacks the panels and keeps each one's own labels.
 */
function Scorecard({ facts }: { facts: F1Facts }) {
  const rm = !!useReducedMotion();
  const panels = buildPanels(facts.rungs);
  const isBest = (k: PanelKey, key: string) => facts.best[k].includes(key);
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (key: string) => setOpen((o) => (o === key ? null : key));
  const COLS = "grid grid-cols-[minmax(13rem,1.25fr)_1fr_1fr_1.2fr_4.5rem] gap-x-8";

  return (
    <figure aria-labelledby="scorecard-caption">
      {/* Desktop: one row per model. */}
      <div className="hidden md:block">
        <div className={`${COLS} pb-4 border-b`} style={{ borderColor: HAIR_STRONG }}>
          <span />
          {panels.map((p) => (
            <span key={p.key}>
              <span className="block text-[0.6875rem] uppercase tracking-[0.2em]" style={caps}>{p.title}</span>
              <span className="block mt-1.5 text-[0.75rem] leading-[1.45]" style={{ color: "var(--color-muted)" }}>{p.note}</span>
            </span>
          ))}
          <span>
            <span className="block text-[0.6875rem] uppercase tracking-[0.2em]" style={caps}>Cost</span>
            <span className="block mt-1.5 text-[0.75rem] leading-[1.45]" style={{ color: "var(--color-muted)" }}>Per plan</span>
          </span>
        </div>
        <div>
          {facts.rungs.map((r, i) => (
            <div key={r.key}>
              <div className={`${COLS} group h-[2.875rem] items-center transition-colors hover:bg-[rgba(255,255,255,0.02)]`}>
                <RungToggle r={r} open={open === r.key} onToggle={() => toggle(r.key)} />
                {panels.map((p) => (
                  <Cell key={p.key} p={p} r={r} on={isBest(p.key, r.key)} i={i} rm={rm} />
                ))}
                <span className="text-[0.8125rem] tabular-nums text-right" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }} aria-hidden="true">{cost(r)}</span>
              </div>
              <AnimatePresence initial={false}>
                {open === r.key && <ModelNote key="note" r={r} rm={rm} className="pl-7" />}
              </AnimatePresence>
            </div>
          ))}
        </div>
        <div className={`${COLS} pt-2 border-t`} style={{ borderColor: HAIR }} aria-hidden="true">
          <span />
          {panels.map((p) => (
            <Axis key={p.key} p={p} />
          ))}
          <span />
        </div>
      </div>

      {/* Phone: the six models first, then one panel per question. */}
      <div className="md:hidden space-y-12">
        <div>
          <div className="flex justify-between pb-3 border-b" style={{ borderColor: HAIR_STRONG }}>
            <span className="text-[0.6875rem] uppercase tracking-[0.2em]" style={caps}>The six models</span>
            <span className="text-[0.6875rem] uppercase tracking-[0.2em]" style={caps}>Cost per plan</span>
          </div>
          {facts.rungs.map((r) => (
            <div key={r.key} className="border-b" style={{ borderColor: HAIR }}>
              <div className="group flex items-baseline gap-4 py-3">
                <div className="flex-1"><RungToggle r={r} open={open === r.key} onToggle={() => toggle(r.key)} /></div>
                <span className="w-[4.5rem] text-right text-[0.8125rem] tabular-nums" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }} aria-hidden="true">{cost(r)}</span>
              </div>
              <AnimatePresence initial={false}>
                {open === r.key && <ModelNote key="note" r={r} rm={rm} className="pl-6" />}
              </AnimatePresence>
            </div>
          ))}
        </div>
        {panels.map((p) => (
          <div key={p.key}>
            <span className="block text-[0.6875rem] uppercase tracking-[0.2em]" style={caps}>{p.title}</span>
            <span className="block mt-1.5 mb-3 text-[0.75rem] leading-[1.45]" style={{ color: "var(--color-muted)" }}>{p.note}</span>
            <div className="border-t" style={{ borderColor: HAIR_STRONG }}>
              {facts.rungs.map((r, i) => (
                <div key={r.key} className="group grid grid-cols-[8.5rem_1fr] gap-x-4 h-[2.75rem] items-center">
                  <RungLabel r={r} />
                  <Cell p={p} r={r} on={isBest(p.key, r.key)} i={i} rm={rm} />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-[8.5rem_1fr] gap-x-4 border-t pt-1" style={{ borderColor: HAIR }} aria-hidden="true">
              <span />
              <Axis p={p} />
            </div>
          </div>
        ))}
      </div>

      {/* The same numbers as a table, for screen readers. */}
      <table className="sr-only">
        <caption>Six models scored on forecasting, deciding, honesty and cost</caption>
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col">Forecast interval score (s)</th>
            <th scope="col">Laps from the team’s stop</th>
            <th scope="col">Held-out laps inside 90% range</th>
            <th scope="col">Real races inside 90% range</th>
            <th scope="col">Seconds per plan</th>
          </tr>
        </thead>
        <tbody>
          {facts.rungs.map((r) => (
            <tr key={r.key}>
              <th scope="row">{MODEL_LABEL[r.key] ?? r.key}</th>
              <td>{r.forecast?.toFixed(3) ?? "n/a"}</td>
              <td>{r.decision?.toFixed(1) ?? "n/a"}</td>
              <td>{r.lapCoverage != null ? `${Math.round(r.lapCoverage * 100)}%` : "n/a"}</td>
              <td>{r.raceCoverage != null ? `${Math.round(r.raceCoverage * 100)}%` : "n/a"}</td>
              <td>{cost(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/* ─── Regret, as one bar ─────────────────────────────────────────────────── */

const BAND_LABEL = (band: string) =>
  band.replace(/^</, "under ").replace(/^>/, "over ").replace("-", " to ").replace(/s$/, "\u00a0s");

/**
 * Every backtested stop, split by what the team's call cost against the
 * model's best plan. Brightness runs with agreement: the cheap bands are in
 * ink, the costly tail recedes, and every segment is labeled, so the order
 * never rests on shade alone.
 */
function RegretBar({ facts }: { facts: F1Facts }) {
  const rm = !!useReducedMotion();
  const shades = ["rgba(230,226,218,0.92)", "rgba(230,226,218,0.6)", "rgba(156,153,143,0.42)", "rgba(156,153,143,0.24)"];
  let cum = 0;
  const segs = facts.regret.map((b, i) => {
    const s = { ...b, start: cum, shade: shades[i] ?? shades[shades.length - 1] };
    cum += b.share;
    return s;
  });
  const total = cum || 1;
  return (
    <figure>
      <figcaption className="mb-5 text-[0.6875rem] uppercase tracking-[0.2em]" style={caps}>
        {facts.stops.toLocaleString()} stops, by what the team&rsquo;s call cost against the model&rsquo;s best plan
      </figcaption>
      <div className="flex gap-[2px] h-5" role="img"
        aria-label={segs.map((s) => `${BAND_LABEL(s.band)}: ${Math.round(s.share * 100)}% of stops, a median ${s.laps} laps apart`).join("; ")}>
        {segs.map((s, i) => (
          <motion.span
            key={s.band}
            className={`h-full ${i === 0 ? "rounded-l-[4px]" : ""} ${i === segs.length - 1 ? "rounded-r-[4px]" : ""}`}
            style={{ flex: `${s.share} 1 0%`, background: s.shade, transformOrigin: "left" }}
            initial={rm ? false : { scaleX: 0 }}
            whileInView={{ scaleX: 1 }}
            viewport={{ once: true, margin: "0px 0px -60px 0px" }}
            transition={{ duration: 0.8, delay: 0.1 + i * 0.12, ease: EASE }}
          />
        ))}
      </div>
      {/* Desktop: each label under the start of its segment. */}
      <div className="relative h-[4.25rem] mt-3 hidden md:block" aria-hidden="true">
        {segs.map((s, i) => {
          // A sliver too narrow for its label anchors it to the bar's end.
          const last = i === segs.length - 1 && s.share / total < 0.12;
          return (
            <div key={s.band} className="absolute top-0 whitespace-nowrap"
              style={last ? { right: 0, textAlign: "right" } : { left: `${(s.start / total) * 100}%` }}>
              <span className="block text-[1.125rem] leading-none" style={{ fontFamily: "var(--font-display)", color: INK, fontWeight: 500 }}>
                {Math.round(s.share * 100)}%
              </span>
              <span className="block mt-1.5 text-[0.75rem]" style={{ color: "var(--color-muted)" }}>{BAND_LABEL(s.band)}</span>
              <span className="block text-[0.6875rem] tabular-nums" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }}>{s.laps} laps apart</span>
            </div>
          );
        })}
      </div>
      {/* Phone: the segments are too narrow to carry labels, so a keyed grid. */}
      <div className="md:hidden grid grid-cols-2 gap-x-6 gap-y-5 mt-5" aria-hidden="true">
        {segs.map((s) => (
          <div key={s.band} className="flex gap-3">
            <span className="mt-1 w-2.5 h-2.5 rounded-[2px] shrink-0" style={{ background: s.shade }} />
            <div>
              <span className="block text-[1.125rem] leading-none" style={{ fontFamily: "var(--font-display)", color: INK, fontWeight: 500 }}>
                {Math.round(s.share * 100)}%
              </span>
              <span className="block mt-1.5 text-[0.75rem]" style={{ color: "var(--color-muted)" }}>{BAND_LABEL(s.band)}</span>
              <span className="block text-[0.6875rem] tabular-nums" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }}>{s.laps} laps apart</span>
            </div>
          </div>
        ))}
      </div>
    </figure>
  );
}

/* ─── Copy that is not a number ──────────────────────────────────────────── */

const ERRATA: { found: string; fixed: string }[] = [
  {
    found: "A predicted finish of 1.04: a saturated sigmoid, on a target copied from the model’s own inputs.",
    fixed: "Rebuilt. All 19 defects are now guarded by tests.",
  },
  {
    found: "A backtest that chose each question using its answer.",
    fixed: "Every car is asked at the same lap. Median regret rose from 1.45\u00a0s to 1.87\u00a0s.",
  },
  {
    found: "A decision window sized by the model’s own confidence, so a vaguer model scored better.",
    fixed: "Now set by the spread of 1,766 real pit stops.",
  },
  {
    found: "A “27% better” headline that came from five wet and red-flagged races.",
    fixed: "On the other 64 the network was 12% worse. Disrupted races are now scored apart.",
  },
];

/* ─── Page ───────────────────────────────────────────────────────────────── */

export function RaceStrategyCaseStudy({ facts }: { facts: F1Facts }) {
  const rm = !!useReducedMotion();
  const credits = [
    { k: "Stack", v: "Python · PyTorch · Pyro · LightGBM · FastF1 · React" },
    { k: "Methods", v: "Hierarchical Bayes · Variational inference · Monte Carlo simulation · Proper scoring rules" },
    { k: "Data", v: `${facts.races} races · ${facts.seasons[0]}–${facts.seasons[1]} · ${facts.decisionPoints.toLocaleString()} decision points` },
  ];
  const pipeline = [
    { cmd: "make data", what: `${facts.races} races of public FastF1 timing, ${facts.seasons[0]} to ${facts.seasons[1]}` },
    { cmd: "make features", what: `${facts.decisionPoints.toLocaleString()} decision points, every input knowable before the lap it predicts` },
    { cmd: "make cv", what: "Grouped five-fold cross-validation, races held out whole" },
    { cmd: "make backtest", what: `${facts.stops.toLocaleString()} stops planned by every model in the simulator` },
    { cmd: "make ladder", what: "The scorecard above" },
    { cmd: "make site", what: "The race file the replay plays" },
  ];
  const built = [
    { t: `${facts.tests} tests`, b: "Grouped by failure mode. One fails the build if any target can be rebuilt from the inputs." },
    { t: "Gibbs sampler", b: "Written for the hierarchical model, and tested by recovering known parameters." },
    { t: "Typed contract", b: "CI checks the replay’s data against a schema and against this page’s TypeScript." },
    { t: "Isolated runtimes", b: "LightGBM runs in its own process, because it and PyTorch ship clashing OpenMP builds." },
  ];
  const costlyShare = facts.regret.slice(2).reduce((a, b) => a + b.share, 0);

  return (
    <article className="grain-panel bg-[var(--color-bg)]">
      <div className="max-grid px-6 sm:px-10 md:px-12 lg:px-16 pt-28 md:pt-32 pb-28">
        {/* ═══ Masthead ════════════════════════════════════════════ */}
        <header className="grid lg:grid-cols-12 gap-x-10 gap-y-14">
          <div className="lg:col-span-8">
            <motion.p
              className="text-[0.75rem] uppercase tracking-[0.28em] mb-9"
              style={caps}
              initial={rm ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, ease: EASE }}
            >
              Probabilistic ML · Decision science
            </motion.p>

            {/* Each line rises out of its own mask. The padding gives the
                descenders room inside the mask; the negative margin returns it. */}
            {/* A plain question anyone can read; the kicker above carries the
                discipline for recruiters. Each line is bound so it never breaks. */}
            <h1
              className="dissolve-target"
              style={{ ...display("clamp(2.7rem, 7vw, 5.6rem)", 600), lineHeight: 0.98, letterSpacing: "-0.035em" }}
            >
              {[<>Which&nbsp;lap&nbsp;should</>, <Accent>an&nbsp;F1&nbsp;car&nbsp;pit&nbsp;on?</Accent>].map((line, i) => (
                <span key={i} className="block overflow-hidden pb-[0.12em] -mb-[0.12em]">
                  <motion.span
                    className="block"
                    initial={rm ? false : { y: "110%" }}
                    animate={{ y: 0 }}
                    transition={{ duration: 1.1, delay: 0.1 + i * 0.12, ease: EASE }}
                  >
                    {line}
                  </motion.span>
                </span>
              ))}
            </h1>

            <motion.p
              className="mt-10 text-[1.1875rem] md:text-[1.3125rem] leading-[1.55] max-w-[40ch]"
              style={{ color: INK }}
              initial={rm ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.9, delay: 0.4, ease: EASE }}
            >
              A race simulator prices every possible stop in seconds, then tests
              whether the best forecaster also makes the best call.
            </motion.p>
          </div>

          <motion.div
            className="lg:col-span-4 lg:pl-10 lg:border-l flex flex-col"
            style={{ borderColor: "rgba(216,207,196,0.14)" }}
            initial={rm ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.9, delay: 0.55, ease: EASE }}
          >
            <dl>
              {credits.map((row) => (
                <div key={row.k} className="py-4 border-b" style={{ borderColor: "rgba(216,207,196,0.1)" }}>
                  <dt className="text-[0.625rem] uppercase tracking-[0.24em] mb-1.5" style={caps}>{row.k}</dt>
                  <dd className="text-[0.8125rem] leading-[1.5]" style={{ fontFamily: "var(--font-mono)", color: "var(--color-muted)" }}>{row.v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-8 flex flex-col gap-5 items-start">
              <a
                href="#replay"
                className="inline-flex items-center gap-2.5 px-6 py-3.5 text-[0.75rem] uppercase tracking-[0.18em] border whitespace-nowrap transition-colors duration-200 hover:bg-[rgba(14,59,46,0.18)]"
                style={{ fontFamily: "var(--font-display)", color: INK, fontWeight: 500, borderColor: "var(--accent-primary)" }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: "var(--accent-primary)" }} />
                Race the replay ↓
              </a>
              <div className="flex gap-7">
                <TextLink href={SOURCE_URL} external>Source ↗</TextLink>
                <TextLink href={WRITEUP_URL} external>Full write-up ↗</TextLink>
              </div>
            </div>
          </motion.div>
        </header>

        <Rule />

        {/* ═══ 01 The replay (the lead plate) ═════════════════════════ */}
        <section id="replay" className="scroll-mt-20">
          <Marker index="01">The race, replayed</Marker>
          <div className="grid lg:grid-cols-12 gap-x-10 gap-y-4 mb-12">
            <Reveal className="lg:col-span-7">
              <Lede>
                Race the call that was <Accent>not taken</Accent>.
              </Lede>
            </Reveal>
            <Reveal delay={0.08} className="lg:col-span-5 lg:pt-1.5">
              <p className="text-[1rem] leading-[1.7]" style={{ color: "var(--color-muted)" }}>
                The 2025 Saudi Arabian Grand Prix, held out of training. Every car
                runs on its real lap times. Pick a driver, a model or a pit lap.
              </p>
            </Reveal>
          </div>
          <Reveal>
            <RaceSimulator startLap={12} />
          </Reveal>
        </section>

        <Rule />

        {/* ═══ 02 The scorecard ═══════════════════════════════════════ */}
        <section>
          <Marker index="02">Six ways to plan a stop</Marker>
          <div className="grid lg:grid-cols-12 gap-x-10 gap-y-8 mb-16">
            <Reveal className="lg:col-span-8">
              <Statement>
                The best forecaster is not the best <Accent>planner</Accent>.
              </Statement>
            </Reveal>
            <Reveal delay={0.08} className="lg:col-span-4 lg:pt-2">
              <p className="text-[1rem] leading-[1.7]" style={{ color: "var(--color-muted)" }}>
                Six models plan the same {facts.stops.toLocaleString()} stops across{" "}
                {facts.races} races, and none has seen the race it is planning.
              </p>
            </Reveal>
          </div>
          <Reveal>
            <Scorecard facts={facts} />
          </Reveal>
          <div className="grid lg:grid-cols-12 gap-x-10 gap-y-6 mt-12">
            <Reveal className="lg:col-span-7">
              <p className="text-[1.0625rem] leading-[1.7] max-w-[56ch]" style={{ color: INK }}>
                Laps in one race are wrong together: the track and the tyres run
                fast or slow for everyone. Only the hierarchical model is told
                that laps share a stint, a race and a circuit, and only its range
                holds for whole races.
              </p>
            </Reveal>
            <Reveal delay={0.08} className="lg:col-span-5">
              <p id="scorecard-caption" className="text-[0.8125rem] leading-[1.6]" style={{ color: "var(--accent-tertiary)" }}>
                Ink marks the best and every model the races cannot separate from
                it (paired 95% intervals, resampled by race). The rule of thumb ties
                at matching the teams because teams know tyre life too, so
                agreement is a proxy, not proof.
              </p>
            </Reveal>
          </div>
        </section>

        <Rule />

        {/* ═══ 03 The unit ════════════════════════════════════════════ */}
        <section>
          <Marker index="03">Seconds, not laps</Marker>
          <div className="grid lg:grid-cols-12 gap-x-10 gap-y-10 mb-16">
            <Reveal className="lg:col-span-7">
              <div className="grid grid-cols-2 gap-x-8">
                {[
                  { v: `${facts.medianLapGap.toFixed(0)} laps`, c: "Median distance from the team’s stop.", ink: false },
                  { v: `${facts.medianRegret.toFixed(1)} s`, c: "What that distance costs over the rest of the race.", ink: true },
                ].map((f) => (
                  <div key={f.v} className="pt-5 border-t" style={{ borderColor: f.ink ? "rgba(216,207,196,0.4)" : HAIR_STRONG }}>
                    <span
                      className="dissolve-target block leading-none"
                      style={{ ...display("clamp(2.75rem, 6vw, 4.75rem)"), letterSpacing: "-0.04em", color: f.ink ? INK : "var(--color-muted)" }}
                    >
                      {f.v}
                    </span>
                    <span className="block mt-4 text-[0.875rem] leading-[1.55] max-w-[24ch]" style={{ color: "var(--color-muted)" }}>{f.c}</span>
                  </div>
                ))}
              </div>
            </Reveal>
            <Reveal delay={0.08} className="lg:col-span-5 lg:pt-5">
              <p className="text-[1rem] leading-[1.7]" style={{ color: "var(--color-muted)" }}>
                One pit stop varies by {facts.windowTolerance.toFixed(0)}&nbsp;s on its
                own, so most of these disagreements are noise. The honest output is
                a window, every lap within that spread of the best: the shaded band
                in the replay.
              </p>
            </Reveal>
          </div>
          <Reveal>
            <RegretBar facts={facts} />
          </Reveal>
          <Reveal>
            <p className="mt-8 text-[1rem] leading-[1.7]" style={{ color: "var(--color-muted)" }}>
              The costly {Math.round(costlyShare * 100)}% is where the model and the pit wall really differ.
            </p>
          </Reveal>
        </section>

        <Rule />

        {/* ═══ 04 How it is built ═════════════════════════════════════ */}
        <section>
          <Marker index="04">How it is built</Marker>
          <div className="grid lg:grid-cols-12 gap-x-10 gap-y-10">
            <Reveal className="lg:col-span-5">
              <Lede className="max-w-[18ch]">One command rebuilds every number on this page.</Lede>
              <p className="mt-6 text-[0.8125rem]" style={{ fontFamily: "var(--font-mono)", color: "var(--accent-tertiary)" }}>
                $ make reproduce
              </p>
            </Reveal>
            <Reveal delay={0.08} className="lg:col-span-7">
              <ol className="border-t" style={{ borderColor: HAIR_STRONG }}>
                {pipeline.map((s) => (
                  <li key={s.cmd} className="grid sm:grid-cols-[9.5rem_1fr] gap-x-8 gap-y-1 py-3.5 border-b items-baseline" style={{ borderColor: HAIR }}>
                    <span className="text-[0.8125rem]" style={{ fontFamily: "var(--font-mono)", color: INK }}>{s.cmd}</span>
                    <span className="text-[0.9375rem] leading-[1.55]" style={{ color: "var(--color-muted)" }}>{s.what}</span>
                  </li>
                ))}
              </ol>
            </Reveal>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-10 mt-16">
            {built.map((f, i) => (
              <Reveal key={f.t} delay={i * 0.06}>
                <div className="pt-5 border-t" style={{ borderColor: HAIR_STRONG }}>
                  <h3 className="mb-3 text-[1rem] uppercase tracking-[0.08em]" style={{ fontFamily: "var(--font-display)", color: INK, fontWeight: 600 }}>
                    {f.t}
                  </h3>
                  <p className="text-[0.875rem] leading-[1.65]" style={{ color: "var(--color-muted)" }}>{f.b}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        <Rule />

        {/* ═══ 05 Audits ══════════════════════════════════════════════ */}
        <section>
          <Marker index="05">Audits</Marker>
          <Reveal>
            <Statement className="max-w-[24ch] mb-16">
              The first version printed a clean results table. Every number in it
              was an <Accent>artifact</Accent>.
            </Statement>
          </Reveal>
          <Reveal>
            <div className="hidden md:grid grid-cols-2 gap-x-10 pb-3 border-b" style={{ borderColor: HAIR_STRONG }}>
              <span className="text-[0.6875rem] uppercase tracking-[0.2em]" style={caps}>Found</span>
              <span className="text-[0.6875rem] uppercase tracking-[0.2em]" style={caps}>Fixed</span>
            </div>
            <dl>
              {ERRATA.map((e, i) => (
                <div key={i} className="grid md:grid-cols-2 gap-x-10 gap-y-2 py-5 border-b" style={{ borderColor: HAIR }}>
                  <dt className="text-[1rem] leading-[1.6]" style={{ color: INK }}>{e.found}</dt>
                  <dd className="text-[0.9375rem] leading-[1.6]" style={{ color: "var(--color-muted)" }}>{e.fixed}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-10">
              <TextLink href={AUDITS_URL} external>Read the audits ↗</TextLink>
            </div>
          </Reveal>
        </section>
      </div>
    </article>
  );
}
