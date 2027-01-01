/**
 * D.Mike — Split-Plot Engine (split-plot-engine.js)
 *
 * Balanced split-plot designs: the two-step run order and the exact analysis
 * with two error terms.
 *
 * In a balanced design the fit does not depend on the variance components:
 * ordinary least squares gives the coefficients, and its residuals split into
 * the part between whole plots (their means) and the part within. Each term is
 * tested against the part its own contrast lives in. No iteration is needed.
 * Unbalanced data has no exact test of this kind and is refused.
 *
 * No DOM, no state — all functions are stateless and testable.
 */

import { olsRegression, blockTypeIIISS } from './regression-engine.js';
import { appendBlock } from './variance-components-engine.js';
import { fPValue, tPValue } from './math-utils.js';

/** Fewest runs in a whole plot; with one run both errors are the same. */
export const MIN_PLOT_SIZE = 2;

/** Share of a contrast below which it counts as absent from a stratum. */
const PURE_TOL = 1e-8;

// ─── Run order ─────────────────────────────────────────────────────

/**
 * Shuffle in place (Fisher-Yates).
 * @param {any[]} list
 * @param {() => number} rng
 * @returns {void}
 */
export function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [list[i], list[j]] = [list[j], list[i]];
  }
}

/**
 * The run order of a split-plot design. Runs of one replicate with equal
 * settings of the hard-to-change factors form a whole plot. With `rng` the
 * whole plots are shuffled, then the runs within each; without it both keep
 * the given order.
 *
 * @param {number[][]} coded - coded design matrix, one row per run
 * @param {number[]} hard - indices of the hard-to-change factors
 * @param {number[]} replicateIds - replicate of each run
 * @param {(() => number)|null} [rng] - random numbers in [0, 1]
 * @param {'equal'|'atLeastTwo'|'any'} [sizes] - allowed sizes of the whole plots: all
 *   equal with at least two runs, different ones with at least two, or any as long
 *   as one of them has two
 * @returns {{ order: number[], wholePlotIds: number[] }} row indices in run
 *   order, and the whole plot (1, 2, …) of each run in that order
 * @throws {Error} without an easy factor, or with whole plots of a size that is not allowed
 */
export function wholePlotOrder(coded, hard, replicateIds, rng = null, sizes = 'equal') {
  if (hard.length === 0 || hard.length >= coded[0].length) {
    throw new Error('A split-plot design needs a hard-to-change factor and one that is easy to change');
  }
  /** @type {Map<string, number[]>} */
  const plots = new Map();
  coded.forEach((row, i) => {
    const key = [replicateIds[i], ...hard.map((f) => row[f])].join('|');
    const rows = plots.get(key);
    if (rows) rows.push(i); else plots.set(key, [i]);
  });
  const list = [...plots.values()];
  const single = (/** @type {number[]} */ rows) => rows.length < MIN_PLOT_SIZE;
  if (sizes === 'any' ? list.every(single) : list.some(single)) throw new Error('A whole plot needs at least two runs');
  if (sizes === 'equal' && list.some((rows) => rows.length !== list[0].length)) throw new Error('Whole plots must have the same number of runs');
  if (rng) {
    shuffle(list, rng);
    for (const rows of list) shuffle(rows, rng);
  }
  return { order: list.flat(), wholePlotIds: list.flatMap((rows, w) => rows.map(() => w + 1)) };
}

/**
 * The run order of a design whose replicates are blocks. The blocks stay in
 * order; with `rng` the runs are shuffled within each block, in a split-plot
 * design first its whole plots and then the runs within them.
 *
 * @param {number[][]} coded - coded design matrix, one row per run
 * @param {number[]} hard - indices of the hard-to-change factors, [] without whole plots
 * @param {number[]} replicateIds - replicate of each run
 * @param {(() => number)|null} [rng] - random numbers in [0, 1]
 * @param {'equal'|'atLeastTwo'|'any'} [sizes] - allowed sizes of the whole plots, see `wholePlotOrder`
 * @returns {{ order: number[], wholePlotIds: number[]|null }} row indices in run order and the whole
 *   plot of each run, numbered through all blocks; null without hard factors
 */
export function blockOrder(coded, hard, replicateIds, rng = null, sizes = 'equal') {
  /** @type {number[]} */
  const order = [];
  /** @type {number[]} */
  const wholePlotIds = [];
  for (const id of new Set(replicateIds)) {
    const rows = replicateIds.flatMap((r, i) => (r === id ? [i] : []));
    if (hard.length === 0) {
      if (rng) shuffle(rows, rng);
      order.push(...rows);
      continue;
    }
    const before = wholePlotIds.length === 0 ? 0 : wholePlotIds[wholePlotIds.length - 1];
    const plan = wholePlotOrder(rows.map((i) => coded[i]), hard, rows.map(() => id), rng, sizes);
    order.push(...plan.order.map((i) => rows[i]));
    wholePlotIds.push(...plan.wholePlotIds.map((w) => before + w));
  }
  return { order, wholePlotIds: hard.length === 0 ? null : wholePlotIds };
}

// ─── Analysis ──────────────────────────────────────────────────────

/**
 * One error term.
 * @typedef {object} ErrorStratum
 * @property {number} ss - sum of squares
 * @property {number} df - degrees of freedom
 * @property {number|null} ms - mean square; null without degrees of freedom
 */

/**
 * @typedef {object} SplitPlotTerm
 * @property {string} id - block id
 * @property {'wp'|'sp'|'mixed'} stratum - error the term is tested against;
 *   `mixed` when its contrast lies partly between, partly within whole plots
 * @property {number} df - numerator degrees of freedom
 * @property {number} ss - sum of squares, adjusted for all other terms
 * @property {number} ms - mean square
 * @property {number|null} f - F; null when the error has no degrees of freedom,
 *   and for a mixed term of several columns
 * @property {number|null} p - p-value, null like `f`
 */

/**
 * @typedef {object} SplitPlotCoefficient
 * @property {number} coeff - estimate
 * @property {number|null} se - standard error, null when an error it needs has no degrees of freedom
 * @property {number|null} df - degrees of freedom (Satterthwaite when it mixes both errors)
 * @property {number|null} t - t value
 * @property {number|null} p - p-value
 */

/**
 * @typedef {object} SplitPlotResult
 * @property {true} ok
 * @property {ErrorStratum} wholePlotError - error between whole plots
 * @property {ErrorStratum} subplotError - error within whole plots
 * @property {SplitPlotTerm[]} terms - one per block, without the intercept
 * @property {SplitPlotCoefficient[]} coefficients - one per column of X
 */

/**
 * @typedef {object} SplitPlotFailure
 * @property {false} ok
 * @property {'singleRunPlots'|'unbalanced'|'singular'} reason - whole plots of
 *   one run, unbalanced data, or columns that depend on each other
 */

/**
 * Means of a vector per whole plot, spread back over the runs.
 * @param {number[]} v
 * @param {number[][]} plots - row indices per whole plot
 * @returns {number[]}
 */
function plotMeans(v, plots) {
  const out = new Array(v.length);
  for (const rows of plots) {
    let sum = 0;
    for (const i of rows) sum += v[i];
    for (const i of rows) out[i] = sum / rows.length;
  }
  return out;
}

/**
 * Row indices per whole plot, in order of appearance.
 * @param {Array<string|number>} wholePlots - whole plot of each run
 * @returns {number[][]}
 */
function groupPlots(wholePlots) {
  /** @type {Map<string|number, number[]>} */
  const byPlot = new Map();
  wholePlots.forEach((w, i) => {
    const rows = byPlot.get(w);
    if (rows) rows.push(i); else byPlot.set(w, [i]);
  });
  return [...byPlot.values()];
}

/**
 * Rank of whole plot means.
 * @param {number[][]} means
 * @param {number[][]} columns - the columns the means come from
 * @returns {number}
 */
const rankOf = (means, columns) => appendBlock([], /** @type {any} */ (significant(means, columns)), PURE_TOL);

/**
 * Degrees of freedom a model leaves for the whole plot error, with whole plots
 * of any size: what their indicators add to the space of the model. Needs no
 * response, so a plan can be judged before its runs.
 * @param {number[][]} X - model matrix with the intercept; dependent columns do not matter
 * @param {Array<string|number>} wholePlots - whole plot of each run
 * @returns {number}
 */
export function wholePlotErrorDf(X, wholePlots) {
  /** @type {Float64Array[]} */
  const basis = [];
  appendBlock(basis, X[0].map((_, j) => Float64Array.from(X, (row) => row[j])), PURE_TOL);
  return appendBlock(basis, groupPlots(wholePlots).map((rows) => {
    const column = new Float64Array(X.length);
    for (const i of rows) column[i] = 1;
    return column;
  }), PURE_TOL);
}

/**
 * Whether a split-plot design is balanced, so that its tests are exact: whole plots of equal size with at least two
 * runs, and whole plot means that stay in the space of the model. Needs no response, so a plan can be judged before
 * its runs.
 * @param {number[][]} X - model matrix with the intercept; dependent columns do not matter
 * @param {Array<string|number>} wholePlots - whole plot of each run
 * @returns {boolean}
 */
export function isBalancedSplitPlot(X, wholePlots) {
  const plots = groupPlots(wholePlots);
  if (plots[0].length < MIN_PLOT_SIZE || plots.some((rows) => rows.length !== plots[0].length)) return false;
  const columns = X[0].map((_, j) => X.map((row) => row[j]));
  /** @type {Float64Array[]} */
  const basis = [];
  appendBlock(basis, /** @type {any} */ (columns), PURE_TOL);
  return columns.every((c) => inSpan(basis, plotMeans(c, plots), c));
}

/** @param {number[]} v @returns {number} sum of squares */
const squares = (v) => v.reduce((s, x) => s + x * x, 0);

/** @param {number} ss @param {number} df @returns {ErrorStratum} */
const stratumOf = (ss, df) => ({ ss, df, ms: df > 0 ? ss / df : null });

/**
 * Exact analysis of a balanced split-plot design.
 *
 * Balanced means whole plots of equal size and a model space that the whole
 * plot means do not leave. Main effects are only pure when the columns are
 * centered: in original units the main effect of a factor with an interaction
 * is its slope at 0 of the other factor, and its stratum is `mixed`.
 *
 * @param {object} input
 * @param {number[][]} input.X - model matrix, intercept in column 0
 * @param {number[]} input.y - response
 * @param {Array<{ id: string, columnIndices: number[] }>} input.blocks - terms
 *   as columns of X; the block of column 0 is the intercept
 * @param {Array<string|number>} input.wholePlots - whole plot of each run
 * @returns {SplitPlotResult|SplitPlotFailure}
 */
export function analyzeSplitPlot({ X, y, blocks, wholePlots }) {
  const n = y.length;
  const plots = groupPlots(wholePlots);
  if (plots.every((rows) => rows.length < MIN_PLOT_SIZE)) return { ok: false, reason: 'singleRunPlots' };
  if (plots.some((rows) => rows.length !== plots[0].length)) return { ok: false, reason: 'unbalanced' };

  const p = X[0].length;
  const columns = X[0].map((_, j) => X.map((row) => row[j]));
  /** @type {Float64Array[]} */
  const basis = [];
  if (appendBlock(basis, /** @type {any} */ (columns), PURE_TOL) < p) return { ok: false, reason: 'singular' };
  const means = columns.map((c) => plotMeans(c, plots));
  if (means.some((mean, j) => !inSpan(basis, mean, columns[j]))) return { ok: false, reason: 'unbalanced' };

  const ols = olsRegression(X, y);
  if (!ols) return { ok: false, reason: 'singular' };

  const between = plotMeans(ols.residuals, plots);
  const dfWp = plots.length - rankOf(means, columns);
  const wholePlotError = stratumOf(squares(between), dfWp);
  const subplotError = stratumOf(squares(ols.residuals.map((r, i) => r - between[i])), n - p - dfWp);

  // Per coefficient: the weights of the runs, split into the two strata.
  const parts = columns.map((_, j) => {
    const weights = X.map((row) => row.reduce((s, v, k) => s + v * ols.XtXinv[k][j], 0));
    const total = squares(weights);
    const wp = squares(plotMeans(weights, plots));
    if (wp <= PURE_TOL * total) return { wp: 0, sp: total };
    if (total - wp <= PURE_TOL * total) return { wp: total, sp: 0 };
    return { wp, sp: total - wp };
  });

  /** @type {SplitPlotCoefficient[]} */
  const coefficients = parts.map((part, j) => {
    const coeff = ols.beta[j];
    const missing = (part.wp > 0 && wholePlotError.ms === null) || (part.sp > 0 && subplotError.ms === null);
    if (missing) return { coeff, se: null, df: null, t: null, p: null };
    const vWp = part.wp * (wholePlotError.ms ?? 0);
    const vSp = part.sp * (subplotError.ms ?? 0);
    const se = Math.sqrt(vWp + vSp);
    if (!(se > 0)) return { coeff, se, df: null, t: null, p: null };
    const df = (vWp + vSp) ** 2
      / ((vWp > 0 ? vWp ** 2 / wholePlotError.df : 0) + (vSp > 0 ? vSp ** 2 / subplotError.df : 0));
    const t = coeff / se;
    return { coeff, se, df, t, p: tPValue(t, df) };
  });

  /** @type {SplitPlotTerm[]} */
  const terms = blocks.filter((b) => !b.columnIndices.includes(0)).map((b) => {
    const { ss, df, ms } = blockTypeIIISS(ols, b.columnIndices);
    const own = b.columnIndices.map((j) => parts[j]);
    const stratum = own.every((part) => part.sp === 0) ? 'wp' : own.every((part) => part.wp === 0) ? 'sp' : 'mixed';
    if (stratum === 'mixed') {
      const c = b.columnIndices.length === 1 ? coefficients[b.columnIndices[0]] : null;
      return { id: b.id, stratum, df, ss, ms, f: c && c.t !== null ? c.t ** 2 : null, p: c ? c.p : null };
    }
    const error = stratum === 'wp' ? wholePlotError : subplotError;
    const f = error.ms !== null && error.ms > 0 ? ms / error.ms : null;
    return { id: b.id, stratum, df, ss, ms, f, p: f === null ? null : fPValue(f, df, error.df) };
  });

  return { ok: true, wholePlotError, subplotError, terms, coefficients };
}

/**
 * The whole plot means that are not zero up to rounding: a contrast within
 * whole plots has zero means and must not count towards the rank.
 * @param {number[][]} means
 * @param {number[][]} columns - the columns the means come from
 * @returns {number[][]}
 */
function significant(means, columns) {
  return means.filter((mean, j) => squares(mean) > PURE_TOL ** 2 * squares(columns[j]));
}

/**
 * Whether a vector lies in the span of an orthonormal basis, relative to the
 * size of the column it comes from.
 * @param {Float64Array[]} basis
 * @param {number[]} vector
 * @param {number[]} column
 * @returns {boolean}
 */
function inSpan(basis, vector, column) {
  const rest = [...vector];
  for (const q of basis) {
    let d = 0;
    for (let i = 0; i < rest.length; i++) d += q[i] * rest[i];
    for (let i = 0; i < rest.length; i++) rest[i] -= d * q[i];
  }
  return squares(rest) <= PURE_TOL ** 2 * squares(column);
}
