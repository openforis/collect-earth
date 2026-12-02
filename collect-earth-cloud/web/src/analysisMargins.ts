import { whereSql, type Filter } from "./analysisQuestion";
import { quoteIdent, type Cube } from "./analysisView";

// The margin of error of the analysis's figures: how far the share (and the area) of each answer could be from what
// the plots say, because they are a sample. The calculation is the Uncertainty page's (src/uncertainty.ts on the
// server), for any question and under the view's filters:
//   A_i = Σ_h A_h·p_hi,   Var(A_i) = Σ_h A_h²·p_hi(1−p_hi)/(n_h−1),   CI = 1.96·√Var (95%)
// where a stratum h is the plots that stand for the same area each (the areas' strata; one stratum without areas, where
// the figures are shares of the plots). Pure, and tested.

const Z95 = 1.96;

/**
 * The SQL of the margins of a field: for each of its values, its plots, its area and the variance of that area, with
 * the totals on every row. Without areas each plot stands for 1, so the "area" is a number of plots.
 */
export function marginsSql(cube: Cube, field: string, filters: readonly Filter[]): string {
  const area = cube.columns.find((c) => c.id === "expansion_factor")?.name;
  const ef = area ? quoteIdent(area) : "1.0";
  return (
    `WITH base AS (SELECT CAST(${quoteIdent(field)} AS VARCHAR) AS v, CAST(${ef} AS DOUBLE) AS ef FROM (${cube.sql}) AS cube WHERE ${whereSql(cube, filters).sql}), ` +
    `strata AS (SELECT ef, count(*) AS n FROM base WHERE ef IS NOT NULL GROUP BY ef), ` +
    `cells AS (SELECT v, ef, count(*) AS k FROM base WHERE ef IS NOT NULL GROUP BY v, ef) ` +
    `SELECT c.v AS value, sum(c.k) AS plots, sum(c.k * c.ef) AS area, ` +
    `sum(CASE WHEN s.n > 1 THEN (s.n * s.ef) * (s.n * s.ef) * (CAST(c.k AS DOUBLE) / s.n) * (1 - CAST(c.k AS DOUBLE) / s.n) / (s.n - 1) ELSE 0 END) AS variance, ` +
    `(SELECT sum(n * ef) FROM strata) AS total, (SELECT sum(n) FROM strata) AS n, (SELECT count(*) FROM strata) AS strata, (SELECT count(*) FROM base WHERE ef IS NULL) AS no_area ` +
    `FROM cells c JOIN strata s ON s.ef = c.ef GROUP BY c.v ORDER BY area DESC, value`
  );
}

export interface Margin {
  value: string | null;
  plots: number;
  /** Its share of the whole (0 to 1), and the half-width of its 95% interval */
  share: number;
  shareCi: number;
  /** Its area and the half-width of its 95% interval; with no areas, in plots */
  area: number;
  areaCi: number;
  /** The margin as a share of the estimate (0.25: ±25%); null for an estimate of zero */
  relative: number | null;
}

export interface Margins {
  rows: Margin[];
  /** The plots the figures are worked out from, and the strata they stand in */
  plots: number;
  strata: number;
  /** Plots left out: they stand for no area */
  noArea: number;
}

/** The margins from the rows of marginsSql. */
export function marginsOf(rows: readonly Record<string, unknown>[]): Margins {
  const first = rows[0];
  const total = Number(first?.total ?? 0);
  const out: Margin[] = rows.map((r) => {
    const area = Number(r.area ?? 0);
    const ci = Z95 * Math.sqrt(Math.max(0, Number(r.variance ?? 0)));
    return {
      value: r.value === null || r.value === undefined ? null : String(r.value),
      plots: Number(r.plots ?? 0),
      share: total ? area / total : 0,
      shareCi: total ? ci / total : 0,
      area,
      areaCi: ci,
      relative: area > 0 ? ci / area : null,
    };
  });
  return { rows: out, plots: Number(first?.n ?? 0), strata: Number(first?.strata ?? 0), noArea: Number(first?.no_area ?? 0) };
}
