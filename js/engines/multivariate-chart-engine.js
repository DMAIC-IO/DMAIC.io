/**
 * D.Mike — Multivariate Control Chart Engine (multivariate-chart-engine.js)
 *
 * Hotelling T² control chart for individual observations on p correlated
 * variables. Detects shifts in any one variable OR in their relationships
 * (covariance structure) — Shewhart-on-each-variable misses the latter.
 *
 *   T²_i = (x_i - x̄)' S⁻¹ (x_i - x̄)
 *
 * Two limits for individuals (m baseline observations, p variables), as in
 * R qcc `limits.T2.single` (Tracy, Young, Mason 1992):
 *   Phase I, the baseline rows themselves:
 *     UCL = (m − 1)² / m · B_{α, p/2, (m − p − 1)/2}
 *   Phase II, rows after the baseline:
 *     UCL = (p (m + 1) (m − 1)) / (m² − m·p) · F_{α, p, m − p}
 *
 * With `covarianceMethod: 'successive'` S comes from the differences between
 * successive rows (Sullivan, Woodall 1996), as in Minitab: S = V'V / (2(m − 1))
 * with v_i = x_{i+1} − x_i, so the rows must be in time order. It behaves like
 * a covariance with q = 2(m − 1)² / (3m − 4) degrees of freedom:
 *   Phase I:  UCL = (m − 1)² / m · B_{α, p/2, (q − p − 1)/2}
 *   Phase II: UCL = p q (1 + 1/m) / (q − p + 1) · F_{α, p, q − p + 1}
 * Phase I limit, median and T² reproduce Minitab 22.5.1 (2026-12-23). The
 * Phase II limit is derived from the same q and checked by simulation
 * (false-alarm rate 0.0013–0.0026 at α = 0.0027), not against Minitab.
 *
 * For typical SPC the α = 0.0027 (3-sigma equivalent) tail is used.
 *
 * No DOM, no state — pure stateless functions.
 */

import { fQuantile } from './math-utils.js';

const ALPHA_DEFAULT = 0.0027;

// ── Linear-algebra helpers (small matrices only — p typically ≤ 10) ──

/** Mean column-wise. */
function colMeans(rows) {
  const p = rows[0].length;
  const m = rows.length;
  const out = new Array(p).fill(0);
  for (const r of rows) for (let j = 0; j < p; j++) out[j] += r[j];
  for (let j = 0; j < p; j++) out[j] /= m;
  return out;
}

/** Sample covariance matrix (n-1 denominator). */
function covariance(rows) {
  const p = rows[0].length;
  const m = rows.length;
  const xbar = colMeans(rows);
  const cov = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const r of rows) {
    for (let i = 0; i < p; i++) {
      for (let j = 0; j < p; j++) {
        cov[i][j] += (r[i] - xbar[i]) * (r[j] - xbar[j]);
      }
    }
  }
  for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) cov[i][j] /= (m - 1);
  return { mean: xbar, cov };
}

/** Column means and the covariance from successive differences, V'V / (2(m − 1)). */
function successiveCovariance(rows) {
  const p = rows[0].length;
  const m = rows.length;
  const cov = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let k = 1; k < m; k++) {
    for (let i = 0; i < p; i++) {
      for (let j = 0; j < p; j++) {
        cov[i][j] += (rows[k][i] - rows[k - 1][i]) * (rows[k][j] - rows[k - 1][j]);
      }
    }
  }
  for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) cov[i][j] /= 2 * (m - 1);
  return { mean: colMeans(rows), cov };
}

/** Effective degrees of freedom of the successive-difference covariance. */
const effectiveDf = (m) => (2 * (m - 1) ** 2) / (3 * m - 4);

/**
 * How S is estimated: from all baseline rows, or from the differences between
 * successive rows as in Minitab.
 * @typedef {'sample'|'successive'} CovarianceMethod
 */

/**
 * The fewest baseline rows for p variables. With m = p + 1 every baseline row
 * has the same T², whatever the data; with successive differences the Phase I
 * limit also needs more than p + 1 effective degrees of freedom.
 * @param {number} p
 * @param {CovarianceMethod} [method]
 * @returns {number}
 */
export function minBaselineRows(p, method = 'sample') {
  let m = p + 2;
  if (method === 'successive') while (effectiveDf(m) <= p + 1) m++;
  return m;
}

/**
 * Invert a small matrix via Gauss-Jordan. Throws on singularity.
 * @param {number[][]} A
 * @returns {number[][]}
 */
function invertMatrix(A) {
  const n = A.length;
  // Build [A | I]
  const M = A.map((row, i) => {
    const r = row.slice();
    for (let j = 0; j < n; j++) r.push(i === j ? 1 : 0);
    return r;
  });
  for (let i = 0; i < n; i++) {
    // Partial pivot
    let pivot = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(M[r][i]) > Math.abs(M[pivot][i])) pivot = r;
    }
    if (Math.abs(M[pivot][i]) < 1e-12) throw Object.assign(new Error('invertMatrix: singular matrix'), { code: 'singular' });
    if (pivot !== i) [M[i], M[pivot]] = [M[pivot], M[i]];
    const piv = M[i][i];
    for (let j = 0; j < 2 * n; j++) M[i][j] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = M[r][i];
      if (factor === 0) continue;
      for (let j = 0; j < 2 * n; j++) M[r][j] -= factor * M[i][j];
    }
  }
  return M.map(row => row.slice(n));
}

/** Quadratic form x' A x for column vector x and matrix A. */
function quadForm(x, A) {
  const n = x.length;
  let s = 0;
  for (let i = 0; i < n; i++) {
    let row = 0;
    for (let j = 0; j < n; j++) row += A[i][j] * x[j];
    s += x[i] * row;
  }
  return s;
}

// ── Hotelling T² ─────────────────────────────────────────────────────

/**
 * @typedef {Object} HotellingT2Result
 * @property {number[]} t2          — T² statistic per observation
 * @property {number} ucl           — Phase II control limit, for rows after the baseline
 * @property {number} uclBaseline   — Phase I control limit, for the baseline rows
 * @property {number} cl            — center line: p·(m-1)/(m-p), with successive differences the median of T² in the baseline
 * @property {number[]} mean        — column means
 * @property {number[][]} cov       — covariance matrix S
 * @property {number[][]} covInv    — inverse covariance
 * @property {number} m             — baseline sample size used to estimate S
 * @property {number} p             — number of variables
 * @property {number[]} signals     — indices where T²_i exceeds the limit of its phase
 */

/**
 * The beta quantile B_{prob, p/2, df/2}, taken from the F quantile.
 * @param {number} prob @param {number} p @param {number} df
 * @returns {number} 1 when the F quantile is not finite
 */
function betaFromF(prob, p, df) {
  const f = fQuantile(prob, p, df);
  return Number.isFinite(f) ? (p * f) / (p * f + df) : 1;
}

/** Limits and center line for the sample covariance. */
function sampleLimits(m, p, alpha) {
  return {
    ucl: ((p * (m + 1) * (m - 1)) / (m * m - m * p)) * fQuantile(1 - alpha, p, m - p),
    uclBaseline: ((m - 1) ** 2 / m) * betaFromF(1 - alpha, p, m - p - 1),
    cl: (p * (m - 1)) / (m - p),  // expected mean of T² under H0
  };
}

/** Limits and center line (median) for successive differences. */
function successiveLimits(m, p, alpha) {
  const q = effectiveDf(m);
  const scale = (m - 1) ** 2 / m;
  return {
    ucl: ((p * q * (1 + 1 / m)) / (q - p + 1)) * fQuantile(1 - alpha, p, q - p + 1),
    uclBaseline: scale * betaFromF(1 - alpha, p, q - p - 1),
    cl: scale * betaFromF(0.5, p, q - p - 1),
  };
}

/**
 * Compute Hotelling T² for individual observations.
 * @param {number[][]} data — m × p (rows = observations, cols = variables)
 * @param {Object} [options]
 * @param {number} [options.alpha=0.0027] — type-I error for the UCL
 * @param {number} [options.baselineEnd]  — number of preliminary rows used to
 *   estimate mean+cov, at least `minBaselineRows`; defaults to all rows
 * @param {CovarianceMethod} [options.covarianceMethod='sample']
 * @returns {HotellingT2Result}
 */
export function computeHotellingT2(data, options = {}) {
  if (!Array.isArray(data) || data.length < 2) {
    throw Object.assign(new Error('computeHotellingT2: need at least 2 observations'), { code: 'tooFewObservations' });
  }
  const p = data[0].length;
  if (!Number.isInteger(p) || p < 2) {
    throw Object.assign(new Error('computeHotellingT2: need at least 2 variables'), { code: 'tooFewVariables' });
  }
  for (const row of data) {
    if (!Array.isArray(row) || row.length !== p) {
      throw Object.assign(new Error('computeHotellingT2: rows must all have the same length'), { code: 'rowLengthMismatch' });
    }
  }
  const alpha = options.alpha ?? ALPHA_DEFAULT;
  const baseline = data.slice(0, options.baselineEnd ?? data.length);
  const m = baseline.length;
  const method = options.covarianceMethod ?? 'sample';
  const need = minBaselineRows(p, method);
  if (m < need) {
    throw Object.assign(new Error(`computeHotellingT2: baseline size m must be at least ${need}`), { code: 'baselineTooSmall' });
  }

  const { mean, cov } = method === 'successive' ? successiveCovariance(baseline) : covariance(baseline);
  const covInv = invertMatrix(cov);

  const t2 = data.map(row => {
    const dx = row.map((v, j) => v - mean[j]);
    return quadForm(dx, covInv);
  });

  const { ucl, uclBaseline, cl } = method === 'successive' ? successiveLimits(m, p, alpha) : sampleLimits(m, p, alpha);

  const signals = [];
  for (let i = 0; i < t2.length; i++) if (t2[i] > (i < m ? uclBaseline : ucl)) signals.push(i);

  return { t2, ucl, uclBaseline, cl, mean, cov, covInv, m, p, signals };
}

// ── Unified Dispatcher ───────────────────────────────────────────────

/**
 * Unified dispatcher.
 *   "hotelling-t2" → flat {t2.ucl, t2.ucl_baseline, t2.cl, t2.signal_count, t2.first, t2.last, t2.max}
 *
 * @param {Object} inputs
 * @param {"hotelling-t2"} inputs.mode
 * @param {number[][]} inputs.data
 * @param {number} [inputs.alpha]
 * @param {number} [inputs.baselineEnd]
 * @param {CovarianceMethod} [inputs.covarianceMethod]
 * @returns {Object}
 */
export function analyze(inputs) {
  if (!inputs || typeof inputs.mode !== 'string') {
    throw new Error('analyze: inputs.mode (string) is required');
  }
  if (inputs.mode !== 'hotelling-t2') {
    throw new Error(`analyze: unknown mode '${inputs.mode}'`);
  }
  const r = computeHotellingT2(inputs.data || [], {
    alpha: inputs.alpha,
    baselineEnd: inputs.baselineEnd,
    covarianceMethod: inputs.covarianceMethod,
  });
  const max = r.t2.reduce((a, b) => Math.max(a, b), -Infinity);
  return {
    't2.ucl':          r.ucl,
    't2.ucl_baseline': r.uclBaseline,
    't2.cl':           r.cl,
    't2.signal_count': r.signals.length,
    't2.first':        r.t2[0],
    't2.last':         r.t2[r.t2.length - 1],
    't2.max':          max,
    't2.m':            r.m,
    't2.p':            r.p,
  };
}
