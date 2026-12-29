/**
 * D.Mike — Nested REML Engine (nested-reml-engine.js)
 *
 * Split-plot data in random blocks: y = Xβ + block + whole plot + error, with
 * whole plots nested in blocks. The three variances are estimated by restricted
 * maximum likelihood (REML); tests, standard errors and degrees of freedom
 * follow Kenward and Roger (1997), Biometrics 53, 983-997. Data with one random
 * factor belongs to `split-plot-engine.js` and `split-plot-reml-engine.js`.
 *
 * The likelihood is a function of two ratios, γw = σ²w/σ²e and γb = σ²b/σ²e, and
 * reduces to sums per whole plot and per block. The variances between blocks and
 * between whole plots may be negative as long as the covariance stays positive
 * definite. Then balanced data gives exactly the F tests of its three strata.
 *
 * No DOM, no state — all functions are stateless and testable.
 */
import { matMul, matTrace, matInverseSPD, matCholesky } from './matrix-utils.js';
import { appendBlock } from './variance-components-engine.js';
import { orthonormalize, testContrasts, NO_NOISE, RANK_TOL } from './split-plot-reml-engine.js';
import { fPValue, tPValue } from './math-utils.js';

/** Search range and step of both coordinates (see `ratiosAt`); a maximum at its edge is no estimate. */
const EDGE = 16;
const STEP = 1;
const MAX_NEWTON = 100;
/** Step of the difference quotient and length of a step at which the search ends. */
const DIFF = 1e-5;
const CONVERGED = 1e-11;

/** @typedef {number[][]} Matrix */
/** @typedef {import('./split-plot-reml-engine.js').RemlTerm} RemlTerm */
/** @typedef {import('./split-plot-reml-engine.js').RemlCoefficient} RemlCoefficient */

/**
 * @typedef {object} NestedRemlResult
 * @property {true} ok
 * @property {{ block: number, wholePlot: number, subplot: number }} variances - between blocks, between
 *   whole plots of a block (both may be negative) and within whole plots
 * @property {RemlTerm[]} terms - one per term, without the intercept
 * @property {RemlCoefficient[]} coefficients - one per column of X
 * @property {number[]} fitted - Xβ per run
 */

/**
 * @typedef {object} NestedRemlFailure
 * @property {false} ok
 * @property {'tooFewBlocks'|'singleRunPlots'|'blocksAreWholePlots'|'singular'|'noErrorDf'|'notEstimable'} reason
 *   fewer than two blocks, whole plots of one run, one whole plot per block, columns that depend on each
 *   other, an error without degrees of freedom, or variances without an estimate
 */

/**
 * The data reduced to sums. `v` holds the column sums of the orthonormal basis and, last, of the residuals.
 * @typedef {object} Sums
 * @property {number} dfError - runs minus columns
 * @property {number} largest - runs of the largest whole plot
 * @property {Array<Array<{ m: number, v: number[] }>>} blocks - the whole plots of each block
 * @property {Matrix} within - cross products within whole plots, the residuals last
 */

/** @param {ArrayLike<number>} a @param {ArrayLike<number>} b @returns {number} */
function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** @param {Matrix} M @param {number[]} s @param {number} f @returns {void} adds `f`·s·sᵀ in place */
function addOuter(M, s, f) {
  for (let i = 0; i < s.length; i++) for (let j = 0; j < s.length; j++) M[i][j] += f * s[i] * s[j];
}

/**
 * @param {ArrayLike<number>[]} columns - basis and residuals
 * @param {number[][][]} plotRows - row indices per block and whole plot
 * @returns {Sums}
 */
function sumsOf(columns, plotRows) {
  const plots = plotRows.flat();
  const own = columns.map((c) => {
    const out = new Float64Array(c.length);
    for (const rows of plots) {
      const mean = rows.reduce((s, i) => s + c[i], 0) / rows.length;
      for (const i of rows) out[i] = c[i] - mean;
    }
    return out;
  });
  return {
    dfError: columns[0].length - (columns.length - 1),
    largest: Math.max(...plots.map((rows) => rows.length)),
    blocks: plotRows.map((block) => block.map((rows) => ({ m: rows.length, v: columns.map((c) => rows.reduce((s, i) => s + c[i], 0)) }))),
    within: own.map((a) => own.map((b) => dot(a, b))),
  };
}

/** Sum of m/(1 + m·γw) over the whole plots of a block. @param {Array<{ m: number }>} block @param {number} gw */
const weightOf = (block, gw) => block.reduce((s, { m }) => s + m / (1 + m * gw), 0);

/**
 * The ratios at a point of the search. Both coordinates run over all numbers and
 * cover exactly the ratios with a positive definite covariance.
 * @param {Sums} d @param {number[]} at
 * @returns {{ gw: number, gb: number }}
 */
function ratiosAt(d, [u, v]) {
  const gw = Math.expm1(u) / d.largest;
  return { gw, gb: Math.expm1(v) / Math.max(...d.blocks.map((block) => weightOf(block, gw))) };
}

/**
 * The restricted likelihood at two ratios, with σ²e at its best value.
 * @param {Sums} d @param {{ gw: number, gb: number }} ratios
 * @returns {{ logLik: number, scoreW: number, scoreB: number, delta: number[], varianceE: number }|null}
 *   derivatives by both ratios and the change of the coefficients against the ordinary fit; null where
 *   the covariance is not positive definite in numbers
 */
function profileAt(d, { gw, gb }) {
  const p = d.within.length - 1;
  const M = d.within.map((row) => [...row]);
  let logDetV = 0;
  const parts = d.blocks.map((block) => {
    const w = block.map(({ m }) => m / (1 + m * gw));
    const W = w.reduce((s, x) => s + x, 0);
    const D = 1 + gb * W;
    // Weighted means of the block, then every whole plot around them: no difference of large numbers.
    const mean = d.within.map((_, j) => block.reduce((s, plot, i) => s + w[i] * plot.v[j] / plot.m, 0) / W);
    block.forEach((plot, i) => {
      addOuter(M, plot.v.map((x, j) => x / plot.m - mean[j]), w[i]);
      logDetV += Math.log(1 + plot.m * gw);
    });
    addOuter(M, mean, W / D);
    logDetV += Math.log(D);
    return { w, W, D, mean };
  });
  const H = M.slice(0, p).map((row) => row.slice(0, p));
  const L = matCholesky(H);
  const HInv = matInverseSPD(H);
  if (!L || !HInv || !Number.isFinite(logDetV)) return null;
  const c = M[p].slice(0, p);
  const delta = HInv.map((row) => dot(row, c));
  const rss = M[p][p] - dot(c, delta);
  if (!(rss > 0)) return null;

  // Z'V⁻¹v for the indicators Z of whole plots and blocks: with it all derivatives are squares.
  let rssW = 0; let rssB = 0; let logW = 0; let logB = 0;
  const add = (/** @type {number[]} */ z, /** @type {number} */ trace) => {
    const x = z.slice(0, p);
    return [(z[p] - dot(x, delta)) ** 2, trace - dot(x, HInv.map((row) => dot(row, x)))];
  };
  d.blocks.forEach((block, b) => {
    const { w, W, D, mean } = parts[b];
    block.forEach((plot, i) => {
      const [r, l] = add(plot.v.map((x, j) => w[i] * (x / plot.m - mean[j] + mean[j] / D)), w[i] - w[i] ** 2 * gb / D);
      rssW += r; logW += l;
    });
    const [r, l] = add(mean.map((x) => W * x / D), W / D);
    rssB += r; logB += l;
  });
  const logDet = 2 * L.reduce((s, row, i) => s + Math.log(row[i]), 0) + logDetV;
  return {
    logLik: -(d.dfError * Math.log(rss) + logDet) / 2,
    scoreW: (d.dfError * rssW / rss - logW) / 2,
    scoreB: (d.dfError * rssB / rss - logB) / 2,
    delta, varianceE: rss / d.dfError,
  };
}

/**
 * Likelihood and its gradient at a point of the search.
 * @param {Sums} d @param {number[]} at
 * @returns {{ logLik: number, g: number[] }|null}
 */
function pointAt(d, at) {
  const { gw, gb } = ratiosAt(d, at);
  const fit = profileAt(d, { gw, gb });
  if (!fit) return null;
  const weights = d.blocks.map((block) => weightOf(block, gw));
  const k = weights.indexOf(Math.max(...weights));
  const dWeight = -d.blocks[k].reduce((s, { m }) => s + (m / (1 + m * gw)) ** 2, 0);
  const dw = Math.exp(at[0]) / d.largest;
  return {
    logLik: fit.logLik,
    g: [dw * (fit.scoreW - fit.scoreB * gb * dWeight / weights[k]), fit.scoreB * Math.exp(at[1]) / weights[k]],
  };
}

/**
 * The maximum of the likelihood near a point: Newton steps on the gradient, a
 * step uphill where the likelihood is not concave.
 * @param {Sums} d @param {number[]} start
 * @returns {{ at: number[], logLik: number }|null} null when the search leaves its range or does not end
 */
function climb(d, start) {
  let at = start;
  let now = pointAt(d, at);
  for (let k = 0; now && k < MAX_NEWTON; k++) {
    const [gu, gv] = now.g;
    const right = pointAt(d, [at[0] + DIFF, at[1]]);
    const left = pointAt(d, [at[0] - DIFF, at[1]]);
    const up = pointAt(d, [at[0], at[1] + DIFF]);
    const down = pointAt(d, [at[0], at[1] - DIFF]);
    if (!right || !left || !up || !down) return null;
    const uu = (right.g[0] - left.g[0]) / (2 * DIFF);
    const vv = (up.g[1] - down.g[1]) / (2 * DIFF);
    const uv = (right.g[1] - left.g[1] + up.g[0] - down.g[0]) / (4 * DIFF);
    const det = uu * vv - uv ** 2;
    const concave = uu < 0 && det > 0;
    let step = concave ? [(uv * gv - vv * gu) / det, (uv * gu - uu * gv) / det] : [gu, gv];
    const length = Math.hypot(...step);
    if (concave && length < CONVERGED) return { at, logLik: now.logLik };
    if (length > STEP) step = step.map((s) => s * STEP / length);
    let next = null;
    // Close to the maximum the likelihood no longer changes in its last digits, only the gradient does.
    for (let half = 0; half < 40; half++) {
      const to = at.map((x, i) => x + step[i]);
      const there = pointAt(d, to);
      if (there && (there.logLik > now.logLik || (concave && Math.hypot(...there.g) < Math.hypot(...now.g)))) { next = { to, there }; break; }
      step = step.map((s) => s / 2);
    }
    if (!next) return concave && length < 1e-6 ? { at, logLik: now.logLik } : null;
    at = next.to;
    now = next.there;
    if (at.some((x) => Math.abs(x) > EDGE)) return null;
  }
  return null;
}

/**
 * The ratios with the highest restricted likelihood among its maxima inside the
 * range. All local maxima of a grid are followed, so a second one is not missed.
 * With two or three blocks and missing runs the likelihood often grows up to the
 * edge, where the covariance is singular; that is no estimate.
 * @param {Sums} d
 * @returns {{ gw: number, gb: number }|null} null without a maximum
 */
function bestRatios(d) {
  const size = 2 * EDGE / STEP + 1;
  const value = (/** @type {number} */ i) => -EDGE + i * STEP;
  const grid = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_x, j) => (
    profileAt(d, ratiosAt(d, [value(i), value(j)]))?.logLik ?? -Infinity)));
  /** @type {{ at: number[], logLik: number }|null} */
  let best = null;
  for (let i = 1; i < size - 1; i++) {
    for (let j = 1; j < size - 1; j++) {
      const own = grid[i][j];
      if (own === -Infinity || [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => grid[i + a][j + b] > own))) continue;
      const top = climb(d, [value(i), value(j)]);
      if (top && (!best || top.logLik > best.logLik)) best = top;
    }
  }
  return best ? ratiosAt(d, best.at) : null;
}

/**
 * What the tests of Kenward and Roger need at the estimated variances.
 * @param {ArrayLike<number>[]} basis
 * @param {number[][][]} plotRows - row indices per block and whole plot
 * @param {{ block: number, wholePlot: number, subplot: number }} variances
 * @returns {import('./split-plot-reml-engine.js').KenwardRoger|null} null when the information about the
 *   variances is singular
 */
function kenwardRoger(basis, plotRows, variances) {
  const p = basis.length;
  const zeros = () => Array.from({ length: p }, () => new Array(p).fill(0));
  const H = zeros();
  const P = [zeros(), zeros(), zeros()];
  const Q = P.map(() => [zeros(), zeros(), zeros()]);
  const traces = P.map(() => [0, 0, 0]);
  /** @param {Matrix} M @param {Matrix} S @param {number} f */
  const add = (M, S, f) => S.forEach((row, i) => row.forEach((v, j) => { M[i][j] += f * v; }));
  /** @param {Matrix} A @param {Matrix} B @returns {Matrix} AᵀB */
  const cross = (A, B) => A[0].map((_, i) => B[0].map((_x, j) => A.reduce((s, row, k) => s + row[i] * B[k][j], 0)));

  for (const block of plotRows) {
    const plotOf = block.flatMap((rows, i) => rows.map(() => i));
    const a = 1 / variances.subplot;
    const tau = block.map((rows) => 1 / (variances.subplot + rows.length * variances.wholePlot));
    const c = variances.block / (1 + variances.block * block.reduce((s, rows, i) => s + rows.length * tau[i], 0));
    // V⁻¹ of the block: whole plots first, then the block on top (Sherman-Morrison).
    const inverse = plotOf.map((g, i) => plotOf.map((h, j) => (i === j ? a : 0)
      - (g === h ? a * variances.wholePlot * tau[g] : 0) - c * tau[g] * tau[h]));
    const X = block.flat().map((i) => basis.map((q) => q[i]));
    const VX = matMul(inverse, X);
    add(H, cross(X, VX), 1);
    /** Rows summed per block, per whole plot, or left as they are. @type {Array<(M: Matrix) => Matrix>} */
    const sums = [
      (M) => [M[0].map((_, j) => M.reduce((s, row) => s + row[j], 0))],
      (M) => block.map((_, g) => M[0].map((_x, j) => M.reduce((s, row, i) => s + (plotOf[i] === g ? row[j] : 0), 0))),
      (M) => M,
    ];
    const transposed = (/** @type {Matrix} */ M) => M[0].map((_, j) => M.map((row) => row[j]));
    const ZVX = sums.map((sum) => sum(VX));
    ZVX.forEach((A, i) => {
      add(P[i], cross(A, A), -1);
      ZVX.forEach((B, j) => {
        const ZVZ = transposed(sums[j](transposed(sums[i](inverse))));
        add(Q[i][j], cross(A, matMul(ZVZ, B)), 1);
        traces[i][j] += ZVZ.reduce((s, row) => s + dot(row, row), 0);
      });
    });
  }

  const cov = matInverseSPD(H);
  if (!cov) return null;
  const PC = P.map((M) => matMul(M, cov));
  const info = P.map((_, i) => P.map((_x, j) => (traces[i][j] - 2 * matTrace(matMul(cov, Q[i][j])) + matTrace(matMul(PC[i], PC[j]))) / 2));
  // Scaled to a diagonal of 1, so that the size of the variances does not matter.
  const scale = info.map((row, i) => Math.sqrt(row[i]));
  if (scale.some((s) => !(s > 0))) return null;
  const unit = matInverseSPD(info.map((row, i) => row.map((v, j) => v / (scale[i] * scale[j]))));
  if (!unit || unit.some((row) => row.some((v) => !(Math.abs(v) < 1 / RANK_TOL)))) return null;
  const W = unit.map((row, i) => row.map((v, j) => v / (scale[i] * scale[j])));
  const middle = zeros();
  P.forEach((_, i) => P.forEach((B, j) => {
    add(middle, Q[i][j], W[i][j]);
    add(middle, matMul(PC[i], B), -W[i][j]);
  }));
  const correction = matMul(matMul(cov, middle), cov);
  return { cov, covAdjusted: cov.map((row, r) => row.map((v, k) => v + 2 * correction[r][k])), P, W };
}

/**
 * Row indices per block and whole plot. The same whole plot id in two blocks means two whole plots.
 * @param {Array<string|number>} blocks @param {Array<string|number>} wholePlots
 * @returns {number[][][]}
 */
function nestedRows(blocks, wholePlots) {
  /** @type {Map<string|number, Map<string|number, number[]>>} */
  const out = new Map();
  blocks.forEach((b, i) => {
    const plots = out.get(b) ?? new Map();
    out.set(b, plots);
    plots.set(wholePlots[i], [...(plots.get(wholePlots[i]) ?? []), i]);
  });
  return [...out.values()].map((plots) => [...plots.values()]);
}

/**
 * Analysis of split-plot data in random blocks, balanced or not.
 *
 * @param {object} input
 * @param {number[][]} input.X - model matrix, intercept in column 0
 * @param {number[]} input.y - response
 * @param {Array<{ id: string, columnIndices: number[] }>} input.terms - terms as columns of X; the one of
 *   column 0 is the intercept
 * @param {Array<string|number>} input.blocks - block of each run
 * @param {Array<string|number>} input.wholePlots - whole plot of each run within its block
 * @returns {NestedRemlResult|NestedRemlFailure}
 */
export function analyzeNestedReml({ X, y, terms, blocks, wholePlots }) {
  const plotRows = nestedRows(blocks, wholePlots);
  const plots = plotRows.flat();
  if (plotRows.length < 2) return { ok: false, reason: 'tooFewBlocks' };
  if (plots.length === plotRows.length) return { ok: false, reason: 'blocksAreWholePlots' };
  if (plots.every((rows) => rows.length < 2)) return { ok: false, reason: 'singleRunPlots' };
  const q = orthonormalize(X);
  if (!q) return { ok: false, reason: 'singular' };

  const { basis, RInv } = q;
  const indicators = (/** @type {number[][]} */ groups) => groups.map((rows) => {
    const column = new Float64Array(y.length);
    for (const i of rows) column[i] = 1;
    return column;
  });
  const space = [...basis];
  const dfBlock = appendBlock(space, indicators(plotRows.map((block) => block.flat())), RANK_TOL);
  const dfPlot = appendBlock(space, indicators(plots), RANK_TOL);
  if (dfBlock < 1 || dfPlot < 1 || y.length - basis.length - dfBlock - dfPlot < 1) return { ok: false, reason: 'noErrorDf' };

  // The ordinary fit first: the mixed model then only corrects it.
  const ols = basis.map((c) => dot(c, y));
  const e = y.map((v, i) => v - basis.reduce((s, c, j) => s + c[i] * ols[j], 0));
  const d = sumsOf([...basis, e], plotRows);
  if (!(d.within[basis.length][basis.length] > NO_NOISE * dot(y, y))) return { ok: false, reason: 'notEstimable' };
  const ratios = bestRatios(d);
  const fit = ratios && profileAt(d, ratios);
  if (!ratios || !fit) return { ok: false, reason: 'notEstimable' };
  const variances = { block: ratios.gb * fit.varianceE, wholePlot: ratios.gw * fit.varianceE, subplot: fit.varianceE };
  const kr = kenwardRoger(basis, plotRows, variances);
  if (!kr) return { ok: false, reason: 'notEstimable' };
  const beta = ols.map((v, j) => v + fit.delta[j]);

  return {
    ok: true,
    variances,
    terms: terms.filter((b) => !b.columnIndices.includes(0)).map((b) => {
      const df = b.columnIndices.length;
      const test = testContrasts(kr, beta, b.columnIndices.map((j) => RInv[j]));
      return { id: b.id, df, dfError: test.df, f: test.f, p: test.f === null || test.df === null ? null : fPValue(test.f, df, test.df) };
    }),
    coefficients: RInv.map((row) => {
      const coeff = dot(row, beta);
      const { f, df } = testContrasts(kr, beta, [row]);
      if (f === null || df === null || !(f > 0)) return { coeff, se: null, df: null, t: null, p: null };
      const t = Math.sign(coeff) * Math.sqrt(f);
      return { coeff, se: coeff / t, df, t, p: tPValue(t, df) };
    }),
    fitted: y.map((_, i) => basis.reduce((s, c, j) => s + c[i] * beta[j], 0)),
  };
}
