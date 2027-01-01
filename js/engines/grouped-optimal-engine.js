/**
 * D.Mike — Grouped Optimal Engine (grouped-optimal-engine.js)
 *
 * D-, A- and G-optimal designs whose runs are grouped: in whole plots, in which
 * the hard-to-change factors stay set, and in blocks, whose differences are taken
 * out as fixed effects. The search is a coordinate exchange that moves a hard
 * factor for its whole plot at once (Jones and Goos 2007).
 *
 * Runs of one whole plot share an error. With the variance ratio r between whole
 * plots and runs the information of a plot with s runs is
 * Σ x xᵀ − r / (1 + r s) · (Σ x)(Σ x)ᵀ, and that of the design is their sum.
 * An exchange therefore recomputes one plot only.
 *
 * No DOM, no state — all functions are stateless and testable.
 */
import { parseTermId } from './doe-terms.js';
import { isForbiddenRow } from './doe-planner-engine.js';
import { shuffle } from './split-plot-engine.js';

/** Added to the diagonal while searching, so that a start that estimates too little can improve. */
const RIDGE = 1e-6;
/** Smallest pivot, relative to the diagonal, of a design that estimates its model. */
const SINGULAR = 1e-9;
/** Least gain that counts as an improvement; smaller ones are rounding. */
const GAIN = 1e-9;
/** Fewest and most random starts of a search. */
const STARTS = Object.freeze({ min: 2, max: 40 });
/** Work of a search in elementary steps, about a second; the G criterion takes longer per step. */
const WORK = Object.freeze({ dopt: 2e8, aopt: 1e8, gopt: 5e7 });
/** Most points at which the G criterion looks for the largest variance. */
const MAX_POINTS = 8000;
/** Random draws for a run or whole plot outside the forbidden combinations. */
const DRAWS = 200;

/**
 * What the model and the groups of a design are.
 * @typedef {object} GroupedModel
 * @property {string[]} terms - canonical term ids
 * @property {number[]} plotOf - whole plot of each run; every run its own without whole plots
 * @property {number[]} blockOf - block of each run; all 1 without blocks
 * @property {number} [varianceRatio] - variance between whole plots over the one between runs, default 1
 */

// ─── Layout and run order ──────────────────────────────────────────

/**
 * Sizes that differ by at most one, the larger ones first.
 * @param {number} total @param {number} parts
 * @returns {number[]}
 */
const spread = (total, parts) => Array.from({ length: parts }, (_, i) => Math.floor(total / parts) + (i < total % parts ? 1 : 0));

/** @param {number[]} sizes @returns {number[]} group number, from 1, per member */
const numbered = (sizes) => sizes.flatMap((size, i) => new Array(size).fill(i + 1));

/**
 * Spreads runs over whole plots and blocks as evenly as possible.
 * @param {number} runs
 * @param {{ wholePlots?: number|null, blocks?: number }} groups - without `wholePlots` every run is its own
 * @returns {{ plotOf: number[], blockOf: number[] }} whole plot and block of each run, from 1
 * @throws {Error} with more blocks than whole plots or more whole plots than runs
 */
export function groupLayout(runs, { wholePlots = null, blocks = 1 }) {
  const plots = wholePlots ?? runs;
  if (plots > runs || blocks > plots) throw new Error('More groups than runs');
  const plotsIn = spread(plots, blocks);
  const size = Math.floor(runs / plots);
  // Whole plots with one run more, per block: each goes to the block with the fewest runs that has room for it.
  const larger = plotsIn.map(() => 0);
  const runsIn = (/** @type {number} */ b) => plotsIn[b] * size + larger[b];
  for (let left = runs % plots; left > 0; left--) {
    const open = plotsIn.flatMap((n, b) => (larger[b] < n ? [b] : []));
    larger[open.reduce((best, b) => (runsIn(b) < runsIn(best) ? b : best))] += 1;
  }
  const plotOf = numbered(plotsIn.flatMap((n, b) => Array.from({ length: n }, (_v, i) => size + (i < larger[b] ? 1 : 0))));
  const blockOfPlot = numbered(plotsIn);
  return { plotOf, blockOf: plotOf.map((p) => blockOfPlot[p - 1]) };
}

/** @param {number[]} ids @returns {number[][]} positions per group, in order of appearance */
function positions(ids) {
  /** @type {Map<number, number[]>} */
  const out = new Map();
  ids.forEach((id, i) => { const list = out.get(id); if (list) list.push(i); else out.set(id, [i]); });
  return [...out.values()];
}

/**
 * The run order: with `rng` blocks, the whole plots within a block and the runs
 * within a whole plot are shuffled; groups never mix.
 * @param {number[]} plotOf - whole plot of each run
 * @param {number[]} blockOf - block of each run
 * @param {(() => number)|null} [rng] - random numbers in [0, 1]
 * @returns {{ order: number[], plotIds: number[], blockIds: number[] }} row indices in run order; whole plots and
 *   blocks numbered in run order
 */
export function groupedOrder(plotOf, blockOf, rng = null) {
  const blocks = positions(blockOf).map((rows) => positions(rows.map((i) => plotOf[i])).map((plot) => plot.map((j) => rows[j])));
  if (rng) {
    shuffle(blocks, rng);
    for (const plots of blocks) {
      shuffle(plots, rng);
      for (const rows of plots) shuffle(rows, rng);
    }
  }
  return {
    order: blocks.flat(2),
    plotIds: numbered(blocks.flat().map((rows) => rows.length)),
    blockIds: numbered(blocks.map((plots) => plots.flat().length)),
  };
}

// ─── Criteria ──────────────────────────────────────────────────────

/**
 * The model row of a run: intercept, terms, and the blocks as columns that sum to zero.
 * @param {string[]} terms @param {number} blocks
 * @returns {{ size: number, row: (levels: number[], block: number) => Float64Array }}
 */
function rowBuilder(terms, blocks) {
  const parts = terms.map((id) => {
    const term = parseTermId(id);
    if (!term) throw new Error(`Unknown term ${id}`);
    return term.kind === 'quad' ? [term.factors[0], term.factors[0]] : term.factors;
  });
  const first = 1 + parts.length;
  const size = first + blocks - 1;
  return {
    size,
    row(levels, block) {
      const x = new Float64Array(size);
      x[0] = 1;
      parts.forEach((factors, j) => { let v = 1; for (const f of factors) v *= levels[f]; x[j + 1] = v; });
      if (block === blocks) x.fill(-1, first);
      else x[first + block - 1] = 1;
      return x;
    },
  };
}

/**
 * Adds the information of one whole plot to a matrix (lower triangle).
 * @param {Float64Array} m - size × size, by rows
 * @param {Float64Array[]} rows - model rows of the plot
 * @param {number} ratio - variance ratio
 * @param {number} sign - 1 adds, -1 takes away
 * @returns {void}
 */
function addPlot(m, rows, ratio, sign) {
  const size = rows[0].length;
  const sum = new Float64Array(size);
  for (const x of rows) for (let a = 0; a < size; a++) sum[a] += x[a];
  const shared = ratio / (1 + ratio * rows.length);
  for (let a = 0; a < size; a++) {
    for (let b = 0; b <= a; b++) {
      let v = -shared * sum[a] * sum[b];
      for (const x of rows) v += x[a] * x[b];
      m[a * size + b] += sign * v;
    }
  }
}

/**
 * Cholesky factor of a symmetric matrix given by its lower triangle.
 * @param {Float64Array} m @param {number} size @param {number} ridge
 * @returns {{ factor: Float64Array, logDet: number }|null} null when the matrix is singular
 */
function cholesky(m, size, ridge) {
  const l = new Float64Array(size * size);
  let logDet = 0;
  for (let a = 0; a < size; a++) {
    for (let b = 0; b <= a; b++) {
      let v = m[a * size + b] + (a === b ? ridge : 0);
      const whole = v;
      for (let c = 0; c < b; c++) v -= l[a * size + c] * l[b * size + c];
      if (a !== b) { l[a * size + b] = v / l[b * size + b]; continue; }
      if (!(v > (ridge > 0 ? 0 : SINGULAR * Math.max(whole, 1)))) return null;
      l[a * size + a] = Math.sqrt(v);
      logDet += Math.log(v);
    }
  }
  return { factor: l, logDet };
}

/**
 * Inverse of the lower triangular factor: M⁻¹ = Kᵀ K.
 * @param {Float64Array} l @param {number} size
 * @returns {Float64Array}
 */
function inverseFactor(l, size) {
  const k = new Float64Array(size * size);
  for (let b = 0; b < size; b++) {
    k[b * size + b] = 1 / l[b * size + b];
    for (let a = b + 1; a < size; a++) {
      let v = 0;
      for (let c = b; c < a; c++) v -= l[a * size + c] * k[c * size + b];
      k[a * size + b] = v / l[a * size + a];
    }
  }
  return k;
}

/** Sum of the variances of the model terms, without intercept and blocks. @param {Float64Array} k @param {number} size @param {number} terms */
function traceOf(k, size, terms) {
  let sum = 0;
  for (let b = 1; b <= terms; b++) for (let a = b; a < size; a++) sum += k[a * size + b] ** 2;
  return sum;
}

/**
 * Points spread over the design space: every combination of the levels outside the forbidden ones. With too many
 * of them each factor keeps its ends and its middle, and beyond that a fixed random sample stands for the rest.
 * @param {number[][]} levels - coded levels per factor
 * @param {Array<Array<number|null>>|null} forbiddenVertices
 * @returns {number[][]}
 */
function designSpace(levels, forbiddenVertices) {
  const count = (/** @type {number[][]} */ sets) => sets.reduce((n, l) => n * l.length, 1);
  const sets = count(levels) <= MAX_POINTS ? levels
    : levels.map((l) => (l.length > 3 ? [l[0], l[Math.floor(l.length / 2)], l[l.length - 1]] : l));
  /** @type {number[][]} */
  let points = [[]];
  if (count(sets) <= MAX_POINTS) for (const l of sets) points = points.flatMap((p) => l.map((v) => [...p, v]));
  else {
    const rng = randomFrom(1);
    points = Array.from({ length: MAX_POINTS }, () => sets.map((l) => l[Math.floor(rng() * l.length)]));
  }
  return points.filter((p) => !isForbiddenRow(p, forbiddenVertices));
}

/**
 * Largest variance of a predicted mean over the points, in an average block.
 * @param {Float64Array} k @param {number} size @param {number} terms
 * @param {Float64Array[]} points - model rows; the worst one moves to the front, where the next call finds it first
 * @param {number} [limit] - stop above it
 * @returns {number} ∞ above the limit
 */
function maxVarianceOf(k, size, terms, points, limit = Infinity) {
  let max = 0;
  let worst = 0;
  for (let i = 0; i < points.length; i++) {
    const x = points[i];
    let variance = 0;
    for (let a = 0; a < size; a++) {
      let v = 0;
      for (let b = 0; b <= Math.min(a, terms); b++) v += k[a * size + b] * x[b];
      variance += v * v;
    }
    if (variance > max) { max = variance; worst = i; }
    if (max > limit) break;
  }
  if (worst > 0) [points[0], points[worst]] = [points[worst], points[0]];
  return max > limit ? Infinity : max;
}

/**
 * How good a grouped design is.
 * @param {number[][]} coded
 * @param {GroupedModel & { levels: number[][], forbiddenVertices?: Array<Array<number|null>>|null }} model - `levels`:
 *   coded levels per factor, they span the design space
 * @returns {{ logDet: number, trace: number, maxVariance: number }} logarithm of the determinant of the information
 *   (D), sum of the variances of the terms (A) and largest variance of a prediction in the design space (G), in units of the error between
 *   runs; −∞, ∞ and ∞ when the design cannot estimate the model
 */
export function groupedCriteria(coded, { terms, plotOf, blockOf, levels, varianceRatio = 1, forbiddenVertices = null }) {
  const { size, row } = rowBuilder(terms, new Set(blockOf).size);
  const rows = coded.map((levels, i) => row(levels, blockOf[i]));
  const m = new Float64Array(size * size);
  for (const plot of positions(plotOf)) addPlot(m, plot.map((i) => rows[i]), varianceRatio, 1);
  const c = cholesky(m, size, 0);
  if (!c) return { logDet: -Infinity, trace: Infinity, maxVariance: Infinity };
  const k = inverseFactor(c.factor, size);
  const points = designSpace(levels, forbiddenVertices).map((p) => row(p, 1));
  return { logDet: c.logDet, trace: traceOf(k, size, terms.length), maxVariance: maxVarianceOf(k, size, terms.length, points) };
}

// ─── Search ────────────────────────────────────────────────────────

/**
 * Random numbers in [0, 1) from a seed (Park and Miller).
 * @param {number} seed
 * @returns {() => number}
 */
function randomFrom(seed) {
  let s = (Math.abs(Math.trunc(seed)) % 2147483646) + 1;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

/**
 * Searches an optimal design whose runs are grouped.
 * @param {GroupedModel & {
 *   criterion: 'dopt'|'aopt'|'gopt', levels: number[][], hard: number[], seed: number,
 *   forbiddenVertices?: Array<Array<number|null>>|null, fixedRows?: number[][], nStarts?: number, maxIter?: number,
 * }} spec - `levels`: coded levels per factor; `hard`: factors that stay set within a whole plot; `fixedRows`: the
 *   first runs as already made, whole plots that contain one of them do not change; `nStarts`: by default by the size of the model
 * @returns {number[][]} coded design in the order of `plotOf`
 * @throws {Error} when the groups cannot estimate the model, or every combination is forbidden
 */
export function groupedOptimalDesign(spec) {
  const { terms, criterion, levels, hard, plotOf, blockOf, varianceRatio = 1, seed, forbiddenVertices = null, fixedRows = [], maxIter = 30 } = spec;
  const { size, row } = rowBuilder(terms, new Set(blockOf).size);
  const plots = positions(plotOf);
  const open = plots.map((plot) => plot.every((i) => i >= fixedRows.length));
  const easy = levels.flatMap((_l, f) => (hard.includes(f) ? [] : [f]));
  const allowed = (/** @type {number[]} */ levelsOfRun) => !isForbiddenRow(levelsOfRun, forbiddenVertices);

  // Fewer starts for a large model. Counted, not timed: the same input gives the same design everywhere.
  const pass = plotOf.length * levels.reduce((sum, l) => sum + l.length - 1, 0) * size ** 3;
  const nStarts = spec.nStarts ?? Math.min(STARTS.max, Math.max(STARTS.min, Math.floor(WORK[criterion] / pass)));

  const points = criterion === 'gopt' ? designSpace(levels, forbiddenVertices).map((p) => row(p, 1)) : [];

  /** @type {number[][]|null} */
  let best = null;
  let bestValue = -Infinity;
  for (let start = 0; start < nStarts; start++) {
    const rng = randomFrom(seed + start * 7919);
    const pick = (/** @type {number} */ f) => levels[f][Math.min(levels[f].length - 1, Math.floor(rng() * levels[f].length))];
    /** @type {number[][]} */
    const design = fixedRows.map((r) => [...r]);
    plots.forEach((plot, p) => { if (open[p]) drawPlot(design, plot, { hard, easy, pick, allowed, factors: levels.length }); });
    const rows = design.map((levelsOfRun, i) => row(levelsOfRun, blockOf[i]));
    const info = new Float64Array(size * size);
    for (const plot of plots) addPlot(info, plot.map((i) => rows[i]), varianceRatio, 1);

    // The largest variance says nothing about a design that does not estimate the model. The G search
    // therefore improves a D-optimal design and keeps to those that do.
    let goal = criterion === 'gopt' ? 'dopt' : criterion;
    /** @param {Float64Array} m @param {number} [least] value to beat; a G value below it is not worked out */
    const valueOf = (m, least = -Infinity) => {
      const c = cholesky(m, size, goal === 'gopt' ? 0 : RIDGE);
      if (!c) return -Infinity;
      if (goal === 'dopt') return c.logDet;
      const k = inverseFactor(c.factor, size);
      return goal === 'aopt' ? -traceOf(k, size, terms.length) : -maxVarianceOf(k, size, terms.length, points, -least);
    };
    let value = valueOf(info);

    /** Tries every level of a factor for the given runs of a plot and keeps the best. */
    const exchange = (/** @type {number[]} */ plot, /** @type {number[]} */ runs, /** @type {number} */ f) => {
      const rest = info.slice();
      addPlot(rest, plot.map((i) => rows[i]), varianceRatio, -1);
      let level = design[runs[0]][f];
      let improved = false;
      const set = (/** @type {number} */ v) => { for (const i of runs) { design[i][f] = v; rows[i] = row(design[i], blockOf[i]); } };
      for (const v of levels[f]) {
        if (v === level) continue;
        set(v);
        if (runs.every((i) => allowed(design[i]))) {
          const m = rest.slice();
          addPlot(m, plot.map((i) => rows[i]), varianceRatio, 1);
          const next = valueOf(m, value);
          if (next > value + GAIN * Math.max(1, Math.abs(value))) {
            value = next;
            level = v;
            improved = true;
            info.set(m);
            continue;
          }
        }
        set(level);
      }
      return improved;
    };

    const improve = () => {
      for (let iter = 0, improved = true; improved && iter < maxIter; iter++) {
        improved = false;
        plots.forEach((plot, p) => {
          if (!open[p]) return;
          for (const f of hard) improved = exchange(plot, plot, f) || improved;
          for (const i of plot) for (const f of easy) improved = exchange(plot, [i], f) || improved;
        });
      }
    };
    improve();
    if (criterion === 'gopt') { goal = 'gopt'; value = valueOf(info); improve(); }
    if (best === null || value > bestValue) { best = design; bestValue = value; }
  }
  if (!best || groupedCriteria(best, { terms, plotOf, blockOf, levels, varianceRatio, forbiddenVertices }).logDet === -Infinity) {
    throw new Error('The groups cannot estimate the model');
  }
  return best;
}

/**
 * Draws the runs of a whole plot at random outside the forbidden combinations.
 * @param {number[][]} design - filled at the positions of the plot
 * @param {number[]} plot
 * @param {{ hard: number[], easy: number[], pick: (f: number) => number, allowed: (row: number[]) => boolean, factors: number }} how
 * @returns {void}
 * @throws {Error} when no allowed run is found
 */
function drawPlot(design, plot, { hard, easy, pick, allowed, factors }) {
  for (let attempt = 0; attempt < DRAWS; attempt++) {
    const base = new Array(factors).fill(0);
    for (const f of hard) base[f] = pick(f);
    const found = plot.every((i) => {
      for (let draw = 0; draw < DRAWS; draw++) {
        const run = [...base];
        for (const f of easy) run[f] = pick(f);
        if (allowed(run)) { design[i] = run; return true; }
      }
      return false;
    });
    if (found) return;
  }
  throw new Error('Every combination is forbidden');
}
