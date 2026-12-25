/**
 * D.Mike — Split-Plot Power Engine (split-plot-power-engine.js)
 *
 * What a design leaves to test its effects with, before its runs: the degrees
 * of freedom of the error, and the variance of every coefficient. With whole
 * plots there are two errors, and the variance needs the ratio of the variance
 * between whole plots to the one between runs, which is an assumption.
 *
 * No DOM, no state — all functions are stateless and testable.
 */
import { appendBlock } from './variance-components-engine.js';
import { wholePlotErrorDf } from './split-plot-engine.js';
import { matInverse } from './regression-engine.js';

/** Relative length below which a column counts as dependent. */
const RANK_TOL = 1e-8;

/** @param {number[][]} X @returns {Float64Array[]} */
const columnsOf = (X) => X[0].map((_, j) => Float64Array.from(X, (row) => row[j]));

/** @param {Array<string|number>} ids @returns {Float64Array[]} one indicator column per id */
const indicators = (ids) => [...new Set(ids)].map((id) => Float64Array.from(ids, (x) => (x === id ? 1 : 0)));

/**
 * Degrees of freedom the model leaves for each error.
 * @param {number[][]} X - model matrix with the intercept; dependent columns do not matter
 * @param {{ wholePlots?: number[]|null, blocks?: number[]|null }} groups - whole plot and block of each run
 * @returns {{ within: number, wholePlot: number|null }} `wholePlot` null without whole plots
 */
export function errorDegreesOfFreedom(X, { wholePlots = null, blocks = null }) {
  const blockColumns = blocks ? indicators(blocks) : [];
  const rank = appendBlock([], [...columnsOf(X), ...blockColumns, ...(wholePlots ? indicators(wholePlots) : [])], RANK_TOL);
  const withBlocks = X.map((row, i) => [...row, ...blockColumns.map((c) => c[i])]);
  return { within: X.length - rank, wholePlot: wholePlots ? wholePlotErrorDf(withBlocks, wholePlots) : null };
}

/**
 * Variances of the coefficients, in units of the variance between runs: by
 * least squares, with whole plots by generalized least squares. Whole plots may
 * differ in size.
 * @param {number[][]} X - model matrix with the intercept, independent columns
 * @param {number[]|null} wholePlots - whole plot of each run
 * @param {number} ratio - variance between whole plots over the one between runs, ≥ 0; no effect without whole plots
 * @param {number[]|null} [blocks] - block of each run
 * @returns {number[]|null} one per column of X; null for a singular model
 */
export function coefficientVariances(X, wholePlots, ratio, blocks = null) {
  // The first block is the reference; blocks that depend on the model or each other are left out.
  /** @type {Float64Array[]} */
  const basis = [];
  appendBlock(basis, columnsOf(X), RANK_TOL);
  const free = (blocks ? indicators(blocks) : []).filter((c) => appendBlock(basis, [c], RANK_TOL) === 1);
  const full = X.map((row, i) => [...row, ...free.map((c) => c[i])]);
  /** @type {Map<number, number[]>} */
  const plots = new Map();
  wholePlots?.forEach((w, i) => { const rows = plots.get(w); if (rows) rows.push(i); else plots.set(w, [i]); });
  const p = full[0].length;
  const info = Array.from({ length: p }, (_, a) => Array.from({ length: p }, (_v, b) => full.reduce((s, row) => s + row[a] * row[b], 0)));
  // The inverse of I + ratio·J over a whole plot of m runs is I − ratio/(1 + m·ratio)·J.
  for (const rows of plots.values()) {
    const sums = full[0].map((_, a) => rows.reduce((s, i) => s + full[i][a], 0));
    const w = ratio / (1 + rows.length * ratio);
    for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) info[a][b] -= w * sums[a] * sums[b];
  }
  const inverse = matInverse(info);
  return inverse ? X[0].map((_, j) => inverse[j][j]) : null;
}
