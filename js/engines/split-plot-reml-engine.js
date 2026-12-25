/**
 * D.Mike — Split-Plot REML Engine (split-plot-reml-engine.js)
 *
 * Split-plot data that is not balanced: a missing response, center points,
 * whole plots of different size. The model is y = Xβ + whole plot + error with
 * the variances σ²w and σ²e, estimated by restricted maximum likelihood (REML);
 * tests, standard errors and degrees of freedom follow Kenward and Roger (1997),
 * Biometrics 53, 983-997.
 *
 * With one random factor the covariance has two eigenvalues per whole plot: one
 * for its mean, one for the differences within. All matrices reduce to sums per
 * whole plot, and the likelihood to a function of the ratio γ = σ²w/σ²e, whose
 * derivative has a closed form.
 *
 * σ²w may be negative, as long as the covariance stays positive definite. Then
 * balanced data gives exactly the F tests of `split-plot-engine.js`. Bounding it
 * at 0 would pool both errors and test the whole plot factors too liberally.
 *
 * No DOM, no state — all functions are stateless and testable.
 */
import { matMul, matTranspose, matTrace, matInverseSPD, matCholesky } from './matrix-utils.js';
import { appendBlock } from './variance-components-engine.js';
import { fPValue, tPValue } from './math-utils.js';

/** Share of a column below which it depends on the others, or of a contrast below which it counts as absent. */
export const RANK_TOL = 1e-8;
/** Share of the total sum of squares below which there is no error to estimate. */
export const NO_NOISE = 1e-16;
/** Search range and step for u = ln(1 + m·γ) with the largest whole plot size m; u falls to −∞ at the lower limit of γ. */
const U_MIN = -14;
const U_MAX = 23;
const U_STEP = 0.125;
const BISECTIONS = 80;

/** @typedef {number[][]} Matrix */

/**
 * @typedef {object} RemlCoefficient
 * @property {number} coeff - generalized least squares estimate
 * @property {number|null} se - standard error after Kenward and Roger; null without an error it could be tested against
 * @property {number|null} df - degrees of freedom
 * @property {number|null} t - t value
 * @property {number|null} p - p-value
 */

/**
 * @typedef {object} RemlTerm
 * @property {string} id - block id
 * @property {number} df - numerator degrees of freedom
 * @property {number|null} dfError - denominator degrees of freedom
 * @property {number|null} f - F, scaled after Kenward and Roger
 * @property {number|null} p - p-value
 */

/**
 * @typedef {object} SplitPlotRemlResult
 * @property {true} ok
 * @property {{ wholePlot: number|null, subplot: number }} variances - variance between whole plots (may be
 *   negative; null when nothing is left to estimate it) and within
 * @property {number} wholePlotErrorDf - degrees of freedom between whole plots the model leaves
 * @property {RemlTerm[]} terms - one per block, without the intercept
 * @property {RemlCoefficient[]} coefficients - one per column of X
 * @property {number[]} fitted - Xβ per run
 */

/**
 * @typedef {object} SplitPlotRemlFailure
 * @property {false} ok
 * @property {'singleRunPlots'|'singular'|'noSubplotError'|'notEstimable'} reason - whole plots of one run,
 *   columns that depend on each other, no degree of freedom within whole plots, or variances without an
 *   estimate (no scatter, or a likelihood without a maximum)
 */

/**
 * The data reduced to sums per whole plot. `basis` holds orthonormal columns, `e` the residuals of the
 * ordinary fit.
 * @typedef {object} Sums
 * @property {number} dfError - runs minus columns
 * @property {Array<{ m: number, s: number[], e: number }>} plots - size, column sums and residual sum
 * @property {Matrix} within - cross products of the columns within whole plots
 * @property {number[]} withinE - columns with residuals within whole plots
 * @property {number} withinEE - residual sum of squares within whole plots
 */

/** @param {ArrayLike<number>} a @param {ArrayLike<number>} b @returns {number} */
function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/**
 * Add `f`·s·sᵀ to a matrix in place.
 * @param {Matrix} M @param {number[]} s @param {number} f
 * @returns {void}
 */
function addOuter(M, s, f) {
  for (let i = 0; i < s.length; i++) for (let j = 0; j < s.length; j++) M[i][j] += f * s[i] * s[j];
}

/**
 * Σ `f(plot)`·s·sᵀ over the whole plots, plus `w` times the part within.
 * @param {Sums} d @param {(plot: { m: number, s: number[], e: number }, i: number) => number} f @param {number} w
 * @returns {Matrix}
 */
function combine(d, f, w) {
  const M = d.within.map((row) => row.map((v) => w * v));
  d.plots.forEach((plot, i) => addOuter(M, plot.s, f(plot, i)));
  return M;
}

/**
 * @param {Float64Array[]} basis @param {number[]} e
 * @param {number[][]} plotRows - row indices per whole plot
 * @returns {Sums}
 */
function sumsOf(basis, e, plotRows) {
  const plots = plotRows.map((rows) => {
    const sum = (/** @type {ArrayLike<number>} */ v) => rows.reduce((s, i) => s + v[i], 0);
    return { m: rows.length, s: basis.map(sum), e: sum(e) };
  });
  const deviations = (/** @type {ArrayLike<number>} */ v) => {
    const out = new Float64Array(v.length);
    for (const rows of plotRows) {
      const mean = rows.reduce((s, i) => s + v[i], 0) / rows.length;
      for (const i of rows) out[i] = v[i] - mean;
    }
    return out;
  };
  const q = basis.map(deviations);
  const own = deviations(e);
  return {
    dfError: e.length - basis.length, plots,
    within: q.map((a) => q.map((b) => dot(a, b))), withinE: q.map((a) => dot(a, own)), withinEE: dot(own, own),
  };
}

/**
 * The restricted likelihood at a ratio γ, with σ²e at its best value.
 * @param {Sums} d @param {number} gamma
 * @returns {{ logLik: number, score: number, delta: number[], varianceE: number, HInv: Matrix }|null}
 *   `score` is the derivative by γ, `delta` the change of the coefficients against the ordinary fit;
 *   null where the covariance is not positive definite in numbers
 */
function profileAt(d, gamma) {
  const t = d.plots.map(({ m }) => 1 / (1 + m * gamma));
  const H = combine(d, ({ m }, i) => t[i] / m, 1);
  const L = matCholesky(H);
  const HInv = matInverseSPD(H);
  if (!L || !HInv) return null;
  const c = d.withinE.map((v, j) => d.plots.reduce((s, plot, i) => s + t[i] / plot.m * plot.s[j] * plot.e, v));
  const delta = HInv.map((row) => dot(row, c));
  const rss = d.plots.reduce((s, plot, i) => s + t[i] / plot.m * plot.e ** 2, d.withinEE) - dot(c, delta);
  if (!(rss > 0)) return null;
  const logDet = 2 * L.reduce((s, row, i) => s + Math.log(row[i]), 0) - t.reduce((s, v) => s + Math.log(v), 0);
  // Derivatives by γ of the residual sum of squares, of ln|V| and of ln|XᵀV⁻¹X|.
  let dRss = 0;
  let dLog = 0;
  d.plots.forEach(({ m, s, e }, i) => {
    dRss -= (t[i] * (e - dot(s, delta))) ** 2;
    dLog += m * t[i] - t[i] ** 2 * dot(s, HInv.map((row) => dot(row, s)));
  });
  return {
    logLik: -(d.dfError * Math.log(rss) + logDet) / 2,
    score: -(d.dfError * dRss / rss + dLog) / 2,
    delta, varianceE: rss / d.dfError, HInv,
  };
}

/**
 * The ratio γ with the highest restricted likelihood among its maxima inside
 * the allowed range. All sign changes of the derivative are found on a grid,
 * so a second maximum is not missed; at the edges of the range the likelihood
 * can grow without limit, which is no estimate.
 * @param {Sums} d
 * @returns {number|null} null without a maximum
 */
function bestRatio(d) {
  const largest = Math.max(...d.plots.map((plot) => plot.m));
  const ratio = (/** @type {number} */ u) => Math.expm1(u) / largest;
  const at = (/** @type {number} */ u) => profileAt(d, ratio(u));
  /** @type {{ gamma: number, logLik: number }|null} */
  let best = null;
  let before = at(U_MIN);
  for (let k = 1; U_MIN + k * U_STEP <= U_MAX; k++) {
    const u = U_MIN + k * U_STEP;
    const now = at(u);
    if (before && now && before.score > 0 && now.score <= 0) {
      let lo = u - U_STEP;
      let hi = u;
      for (let i = 0; i < BISECTIONS; i++) {
        const mid = (lo + hi) / 2;
        const score = at(mid)?.score;
        if (score === undefined) return null;
        if (score > 0) lo = mid; else hi = mid;
      }
      const gamma = ratio((lo + hi) / 2);
      const logLik = profileAt(d, gamma)?.logLik ?? -Infinity;
      if (!best || logLik > best.logLik) best = { gamma, logLik };
    }
    before = now;
  }
  return best ? best.gamma : null;
}

/**
 * What the tests of Kenward and Roger need at the estimated variances.
 * @typedef {object} KenwardRoger
 * @property {Matrix} cov - covariance of the coefficients, variances taken as known
 * @property {Matrix} covAdjusted - corrected for their estimation
 * @property {Matrix[]} P - per variance −XᵀV⁻¹GV⁻¹X
 * @property {Matrix} W - covariance of the variances
 */

/**
 * @param {Sums} d @param {number} varW @param {number} varE @param {Matrix} HInv
 * @returns {KenwardRoger|null} null when the information about the variances is singular
 */
function kenwardRoger(d, varW, varE, HInv) {
  const a = 1 / varE;
  const tau = d.plots.map(({ m }) => 1 / (varE + m * varW));
  const cov = HInv.map((row) => row.map((v) => v * varE));
  // The covariance is V = σ²w·J + σ²e·I; J has the eigenvalue m on the mean of a whole plot.
  const P = [combine(d, (_, i) => -(tau[i] ** 2), 0), combine(d, ({ m }, i) => -(tau[i] ** 2) / m, -(a ** 2))];
  const mixed = combine(d, (_, i) => tau[i] ** 3, 0);
  const Q = [
    [combine(d, ({ m }, i) => m * tau[i] ** 3, 0), mixed],
    [mixed, combine(d, ({ m }, i) => tau[i] ** 3 / m, a ** 3)],
  ];
  const traces = [0, 0, 0];
  d.plots.forEach(({ m }, i) => {
    traces[0] += (m * tau[i]) ** 2;
    traces[1] += m * tau[i] ** 2;
    traces[2] += tau[i] ** 2 + (m - 1) * a ** 2;
  });
  const PC = P.map((M) => matMul(M, cov));
  const info = [0, 1].map((i) => [0, 1].map((j) =>
    (traces[i + j] - 2 * matTrace(matMul(cov, Q[i][j])) + matTrace(matMul(PC[i], PC[j]))) / 2));
  const det = info[0][0] * info[1][1] - info[0][1] * info[1][0];
  if (!(det > RANK_TOL ** 2 * info[0][0] * info[1][1])) return null;
  const W = [[info[1][1] / det, -info[0][1] / det], [-info[1][0] / det, info[0][0] / det]];

  const middle = cov.map((row) => row.map(() => 0));
  for (const i of [0, 1]) {
    for (const j of [0, 1]) {
      const PCP = matMul(PC[i], P[j]);
      middle.forEach((row, r) => row.forEach((_, c) => { row[c] += W[i][j] * (Q[i][j][r][c] - PCP[r][c]); }));
    }
  }
  const correction = matMul(matMul(cov, middle), cov);
  return { cov, covAdjusted: cov.map((row, r) => row.map((v, c) => v + 2 * correction[r][c])), P, W };
}

/**
 * The test of L·β = 0.
 * @param {KenwardRoger} kr @param {number[]} beta @param {Matrix} L - one row per contrast
 * @returns {{ f: number|null, df: number|null }} F and its denominator degrees of freedom; null without a test
 */
export function testContrasts(kr, beta, L) {
  const none = { f: null, df: null };
  const l = L.length;
  const Lt = matTranspose(L);
  const inner = matInverseSPD(matMul(matMul(L, kr.cov), Lt));
  const outer = matInverseSPD(matMul(matMul(L, kr.covAdjusted), Lt));
  if (!inner || !outer) return none;
  const est = L.map((row) => dot(row, beta));
  const wald = dot(est, outer.map((row) => dot(row, est))) / l;

  const theta = matMul(matMul(Lt, inner), L);
  const M = kr.P.map((P) => matMul(matMul(theta, kr.cov), matMul(P, kr.cov)));
  let a1 = 0;
  let a2 = 0;
  for (let i = 0; i < M.length; i++) {
    for (let j = 0; j < M.length; j++) {
      a1 += kr.W[i][j] * matTrace(M[i]) * matTrace(M[j]);
      a2 += kr.W[i][j] * matTrace(matMul(M[i], M[j]));
    }
  }
  if (!(a2 > 0)) return none;
  // One contrast: the formulas below reduce to this, without their cancellation.
  if (l === 1) return { f: wald, df: 2 / a2 };
  const b = (a1 + 6 * a2) / (2 * l);
  const g = ((l + 1) * a1 - (l + 4) * a2) / ((l + 2) * a2);
  const scale = 3 * l + 2 * (1 - g);
  const mean = 1 / (1 - a2 / l);
  const variance = 2 / l * (1 + g / scale * b) / ((1 - (l - g) / scale * b) ** 2 * (1 - (l + 2 - g) / scale * b));
  const rho = variance / (2 * mean ** 2);
  const df = 4 + (l + 2) / (l * rho - 1);
  const f = df / (mean * (df - 2)) * wald;
  return df > 2 && Number.isFinite(df) && f >= 0 ? { f, df } : none;
}

/**
 * Tests without an error between whole plots: its columns fill the space of the
 * whole plots, so ordinary least squares is best and everything that sums to
 * zero in each whole plot is tested against the error within.
 * @param {Sums} d @param {number[]} beta @param {number} varE @param {Matrix} L
 * @returns {{ f: number|null, df: number|null }}
 */
function testWithin(d, beta, varE, L) {
  const pure = L.every((row) => d.plots.every(({ s }) => dot(row, s) ** 2 <= RANK_TOL ** 2 * dot(row, row)));
  const inner = pure ? matInverseSPD(matMul(L, matTranspose(L))) : null;
  if (!inner) return { f: null, df: null };
  const est = L.map((row) => dot(row, beta));
  return { f: dot(est, inner.map((row) => dot(row, est))) / (L.length * varE), df: d.dfError };
}

/**
 * Orthonormal columns Q with X = Q·R, and the inverse of R.
 * @param {number[][]} X
 * @returns {{ basis: Float64Array[], RInv: Matrix }|null} null for dependent columns
 */
export function orthonormalize(X) {
  const p = X[0].length;
  /** @type {Float64Array[]} */
  const basis = [];
  const columns = X[0].map((_, j) => Float64Array.from(X, (row) => row[j]));
  if (appendBlock(basis, columns, RANK_TOL) < p) return null;
  const R = basis.map((q, i) => columns.map((c, j) => (j < i ? 0 : dot(q, c))));
  const RInv = R.map((row) => row.map(() => 0));
  for (let j = 0; j < p; j++) {
    for (let i = j; i >= 0; i--) {
      let v = i === j ? 1 : 0;
      for (let k = i + 1; k <= j; k++) v -= R[i][k] * RInv[k][j];
      RInv[i][j] = v / R[i][i];
    }
  }
  return { basis, RInv };
}

/**
 * Analysis of split-plot data with whole plots of any size.
 *
 * @param {object} input
 * @param {number[][]} input.X - model matrix, intercept in column 0
 * @param {number[]} input.y - response
 * @param {Array<{ id: string, columnIndices: number[] }>} input.blocks - terms as columns of X; the block of
 *   column 0 is the intercept
 * @param {Array<string|number>} input.wholePlots - whole plot of each run
 * @returns {SplitPlotRemlResult|SplitPlotRemlFailure}
 */
export function analyzeSplitPlotReml({ X, y, blocks, wholePlots }) {
  /** @type {Map<string|number, number[]>} */
  const byPlot = new Map();
  wholePlots.forEach((w, i) => { byPlot.set(w, [...(byPlot.get(w) ?? []), i]); });
  const plotRows = [...byPlot.values()];
  if (plotRows.every((rows) => rows.length < 2)) return { ok: false, reason: 'singleRunPlots' };
  const q = orthonormalize(X);
  if (!q) return { ok: false, reason: 'singular' };

  const { basis, RInv } = q;
  const between = appendBlock([...basis], plotRows.map((rows) => {
    const column = new Float64Array(y.length);
    for (const i of rows) column[i] = 1;
    return column;
  }), RANK_TOL);
  if (y.length - basis.length - between < 1) return { ok: false, reason: 'noSubplotError' };

  // The ordinary fit first: the mixed model then only corrects it.
  const ols = basis.map((c) => dot(c, y));
  const e = y.map((v, i) => v - basis.reduce((s, c, j) => s + c[i] * ols[j], 0));
  const d = sumsOf(basis, e, plotRows);
  if (!(d.withinEE > NO_NOISE * dot(y, y))) return { ok: false, reason: 'notEstimable' };

  let beta = ols;
  /** @type {number|null} */
  let varW = null;
  let varE = dot(e, e) / d.dfError;
  /** @type {(L: Matrix) => { f: number|null, df: number|null }} */
  let testOf = (L) => testWithin(d, beta, varE, L);
  if (between > 0) {
    const gamma = bestRatio(d);
    const fit = gamma === null ? null : profileAt(d, gamma);
    const kr = gamma === null || !fit ? null : kenwardRoger(d, gamma * fit.varianceE, fit.varianceE, fit.HInv);
    if (gamma === null || !fit || !kr) return { ok: false, reason: 'notEstimable' };
    varE = fit.varianceE;
    varW = gamma * varE;
    beta = ols.map((v, j) => v + fit.delta[j]);
    testOf = (L) => testContrasts(kr, beta, L);
  }

  return {
    ok: true,
    variances: { wholePlot: varW, subplot: varE },
    wholePlotErrorDf: between,
    terms: blocks.filter((b) => !b.columnIndices.includes(0)).map((b) => {
      const { f, df } = testOf(b.columnIndices.map((j) => RInv[j]));
      return { id: b.id, df: b.columnIndices.length, dfError: df, f, p: f === null || df === null ? null : fPValue(f, b.columnIndices.length, df) };
    }),
    coefficients: RInv.map((row) => {
      const coeff = dot(row, beta);
      const { f, df } = testOf([row]);
      if (f === null || df === null || !(f > 0)) return { coeff, se: null, df: null, t: null, p: null };
      const t = Math.sign(coeff) * Math.sqrt(f);
      return { coeff, se: coeff / t, df, t, p: tPValue(t, df) };
    }),
    fitted: y.map((_, i) => basis.reduce((s, c, j) => s + c[i] * beta[j], 0)),
  };
}
