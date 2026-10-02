/**
 * The race-strategy page's numbers, derived at build time.
 *
 * f1-metrics.json is exported by the model repo (F1_BNN,
 * scripts/export_site_figures.py) and is never edited by hand. Only the .astro
 * route imports this module, so the full export stays on the server and the
 * client island receives just the handful of values below as props. A retrain
 * that changes a result changes the page, never leaves it stale.
 */
import metrics from "./f1-metrics.json";

export type Rung = {
  key: string;
  step: number;
  /** Weighted interval score on lap pace, seconds; lower is better. */
  forecast: number | null;
  /** Mean laps between the model's stop and the team's; lower is better. */
  decision: number | null;
  decisionLo: number | null;
  decisionHi: number | null;
  /** Share of held-out laps inside the 90% range. */
  lapCoverage: number | null;
  /** Share of real remaining race times inside the 90% range. */
  raceCoverage: number | null;
  /** Seconds to answer one planning question. */
  planSeconds: number | null;
};

export type F1Facts = {
  races: number;
  seasons: [string, string];
  decisionPoints: number;
  stops: number;
  tests: number;
  rungs: Rung[];
  /** Winner of each scorecard plus every rung the races cannot separate from it. */
  best: { forecast: string[]; decision: string[]; honesty: string[] };
  medianLapGap: number;
  medianRegret: number;
  windowTolerance: number;
  /** Backtested stops by regret band; shares come from counts so they sum to 1. */
  regret: { band: string; share: number; laps: number }[];
};

type RawRung = {
  key: string;
  step: number;
  forecast: { wis_s: number | null };
  decision: {
    mean_abs_error_laps: number | null;
    mean_abs_error_laps_lo?: number | null;
    mean_abs_error_laps_hi?: number | null;
  };
  honesty: { cov90: number | null; real_race_cov90: number | null };
  cost: { plan_seconds: number | null };
};

const ladder = metrics.ladder as unknown as {
  rungs: RawRung[];
  winners: { forecast: string | null; decision: string | null; honesty: string | null };
  ties: { forecast?: string[]; decision?: string[] };
};

const tied = (card: "forecast" | "decision" | "honesty") => {
  const t = (ladder.ties as Record<string, string[] | undefined>)[card];
  if (t?.length) return t;
  const w = ladder.winners[card];
  return w ? [w] : [];
};

export const f1Facts: F1Facts = {
  races: metrics.races,
  seasons: [metrics.seasons[0], metrics.seasons[metrics.seasons.length - 1]],
  decisionPoints: metrics.decision_points,
  stops: metrics.backtest.n_driver_races,
  tests: metrics.engineering.tests,
  rungs: ladder.rungs.map((r) => ({
    key: r.key,
    step: r.step,
    forecast: r.forecast.wis_s,
    decision: r.decision.mean_abs_error_laps,
    decisionLo: r.decision.mean_abs_error_laps_lo ?? null,
    decisionHi: r.decision.mean_abs_error_laps_hi ?? null,
    lapCoverage: r.honesty.cov90,
    raceCoverage: r.honesty.real_race_cov90,
    planSeconds: r.key === "rules" ? 0 : r.cost.plan_seconds,
  })),
  best: { forecast: tied("forecast"), decision: tied("decision"), honesty: tied("honesty") },
  medianLapGap: metrics.backtest.median_abs_error_laps,
  medianRegret: metrics.backtest.median_regret_s,
  windowTolerance: metrics.backtest.window_tolerance_s,
  regret: metrics.regret_buckets.map((b) => ({
    band: b.band,
    share: b.n / metrics.regret_buckets.reduce((a, c) => a + c.n, 0),
    laps: b.median_lap_error,
  })),
};
