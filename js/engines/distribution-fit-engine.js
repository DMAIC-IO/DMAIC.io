/**
 * D.Mike — Distribution Fit Engine (distribution-fit-engine.js)
 *
 * Fits data to 7 distributions:
 *   Continuous: Normal, Log-Normal, Weibull, Exponential, Gamma
 *   Discrete:   Poisson, Binomial
 *
 * Goodness-of-Fit tests:
 *   - Kolmogorov-Smirnov (continuous distributions)
 *   - Chi-Squared (discrete distributions)
 *
 * Normality deep-dive:
 *   - Shapiro-Wilk, Anderson-Darling, Jarque-Bera, D'Agostino-Pearson
 *
 * Based on: prototypes/distribution-fit.html
 */

import { mean, variance, stddev } from './stats-utils.js';
export { mean, variance };
export { stddev as std };
const std = stddev;

/** @param {number[]} a */
export function skewness(a) {
  const m = mean(a), s = std(a), n = a.length;
  return (n / ((n - 1) * (n - 2))) * a.reduce((r, v) => r + ((v - m) / s) ** 3, 0);
}

/** @param {number[]} a */
export function kurtosis(a) {
  const m = mean(a), s = std(a), n = a.length;
  return ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * a.reduce((r, v) => r + ((v - m) / s) ** 4, 0) - (3 * (n - 1) ** 2) / ((n - 2) * (n - 3));
}

/** @param {number[]} a */
export function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Compute descriptive statistics for a dataset.
 * @param {number[]} data
 * @returns {object}
 */
export function descriptiveStats(data) {
  return {
    n: data.length,
    mean: mean(data),
    stdDev: std(data),
    median: median(data),
    skewness: skewness(data),
    kurtosis: kurtosis(data),
    min: Math.min(...data),
    max: Math.max(...data),
  };
}

// ─── Special Functions (from math-utils.js) ─────────────────

import {
  erf, normalCDF, normalPDF,
  lnGamma, gammaFn, gammainc, lnGammaincTails, digamma,
} from './math-utils.js';
import { lnNormalUpperTail, normalQuantilePrecise, normalUpperTailPrecise } from './normal-precise.js';

import {
  shapiroWilk as _swTest,
  andersonDarling as _adTest,
  jarqueBera as _jbTest,
  dagostinoPearson as _dpTest,
} from './normality-test-engine.js';

// ─── Distribution CDFs & PDFs ────────────────────────────────

function lognormalCDF(x, mu, s) { if (x <= 0) return 0; return 0.5 * (1 + erf((Math.log(x) - mu) / (s * Math.sqrt(2)))); }
function lognormalPDF(x, mu, s) { if (x <= 0) return 0; return (1 / (x * s * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * ((Math.log(x) - mu) / s) ** 2); }

function expCDF(x, l) { return x < 0 ? 0 : 1 - Math.exp(-l * x); }
function expPDF(x, l) { return x < 0 ? 0 : l * Math.exp(-l * x); }

/** From this shape on, gammainc needs thousands of terms per value (about 8·√a). */
const GAMMA_LARGE_SHAPE = 1e5;

/**
 * Gamma CDF at x for shape a and rate b.
 * @param {number} x
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
export function gammaCDF(x, a, b) {
  if (x <= 0) return 0;
  return a < GAMMA_LARGE_SHAPE ? gammainc(a, b * x) : gammaincLargeShape(a, b * x);
}

/** The normal deviate and the first coefficient of Temme's expansion. @param {number} a @param {number} x @returns {{ z: number, c0: number }} */
function temme(a, x) {
  const mu = (x - a) / a;
  const eta = Math.sign(mu) * Math.sqrt(2 * Math.max(0, mu - Math.log1p(mu)));
  return { z: eta * Math.sqrt(a), c0: -1 / 3 + eta * (1 / 12 + eta * (-2 / 135 + eta / 864)) };
}

/**
 * ln of the lower and the upper tail of a gamma distribution; the smaller one
 * keeps its digits, also below the number range.
 * @param {number} x greater than 0
 * @param {number} a shape
 * @param {number} b rate
 * @returns {{ lower: number, upper: number }}
 */
function lnGammaTails(x, a, b) {
  if (a < GAMMA_LARGE_SHAPE) return lnGammaincTails(a, b * x);
  const { z, c0 } = temme(a, b * x);
  // P = Q(−z) − d and 1 − P = Q(z) + d with d = φ(z) c0 / √a, each relative to its first term.
  const lnTail = (/** @type {number} */ to, /** @type {number} */ sign) => {
    const lnQ = lnNormalUpperTail(to);
    const relative = Math.exp(-0.5 * z * z - 0.5 * Math.log(2 * Math.PI * a) - lnQ) * c0;
    return lnQ + (Number.isFinite(relative) ? Math.log1p(Math.max(-1, sign * relative)) : 0);
  };
  return { lower: lnTail(-z, -1), upper: lnTail(z, 1) };
}

/**
 * Regularized lower incomplete gamma P(a, x) for large a: Temme's uniform
 * expansion (DLMF 8.12.3), first coefficient c0 as a series in eta. The next
 * term is below 1e-10 for a >= 1e5.
 * @param {number} a
 * @param {number} x
 * @returns {number}
 */
function gammaincLargeShape(a, x) {
  const { z, c0 } = temme(a, x);
  const tail = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI * a);
  const phi = normalUpperTailPrecise(-z);
  // eta is -Infinity for x much smaller than a, and c0 is NaN then.
  return tail === 0 ? phi : Math.min(1, Math.max(0, phi - tail * c0));
}

function gammaPDF(x, a, b) { if (x <= 0) return 0; return (Math.pow(b, a) / gammaFn(a)) * Math.pow(x, a - 1) * Math.exp(-b * x); }

/** ln(x / ref), without losing digits for x close to ref. */
function lnRatio(x, ref) {
  return Math.abs(x - ref) < ref / 2 ? Math.log1p((x - ref) / ref) : Math.log(x / ref);
}

function weibullPDF(x, k, l) { if (x < 0) return 0; return (k / l) * Math.pow(x / l, k - 1) * Math.exp(-Math.pow(x / l, k)); }

/**
 * Above this count the factorials of the textbook formulas overflow (binomial)
 * or cancel (Poisson); the saddle-point form (Loader 2000, as in R) takes over.
 */
const PMF_LARGE_COUNT = 1000;

/** ln(k!) minus Stirling's formula for k >= 1. */
function stirlingError(k) {
  if (k < 16) return lnGamma(k + 1) - (k + 0.5) * Math.log(k) + k - 0.5 * Math.log(2 * Math.PI);
  const k2 = k * k;
  return (1 / 12 - (1 / 360 - 1 / (1260 * k2)) / k2) / k;
}

/** Deviance part k·ln(k/m) + m − k, without cancellation for k close to m. */
function devianceTerm(k, m) {
  return k * Math.log1p((k - m) / m) - (k - m);
}

/**
 * Poisson probability of k events at mean l.
 * @param {number} k
 * @param {number} l
 * @returns {number}
 */
export function poissonPMF(k, l) {
  if (k < 0 || !Number.isInteger(k)) return 0;
  if (k <= PMF_LARGE_COUNT) return Math.exp(k * Math.log(l) - l - lnGamma(k + 1));
  return Math.exp(-stirlingError(k) - devianceTerm(k, l)) / Math.sqrt(2 * Math.PI * k);
}

function binomCoeff(n, k) { if (k > n) return 0; return Math.exp(lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1)); }

/**
 * Binomial probability of k successes in n trials.
 * @param {number} k
 * @param {number} n
 * @param {number} p
 * @returns {number}
 */
export function binomialPMF(k, n, p) {
  if (k < 0 || k > n) return 0;
  if (n <= PMF_LARGE_COUNT) return binomCoeff(n, k) * Math.pow(p, k) * Math.pow(1 - p, n - k);
  if (k === 0) return Math.exp(n * Math.log1p(-p));
  if (k === n) return Math.pow(p, n);
  const r = n - k;
  const ln = stirlingError(n) - stirlingError(k) - stirlingError(r)
    - devianceTerm(k, n * p) - devianceTerm(r, n * (1 - p));
  return Math.exp(ln) * Math.sqrt(n / (2 * Math.PI * k) / r);
}

// ─── Fitting Functions ───────────────────────────────────────

/** @param {number[]} d @returns {{ name: string, type: string, params: object, cdf?: function, pdf?: function, pmf?: function }|null} */
function fitNormal(d) {
  const mu = mean(d), sigma = std(d);
  return { name: 'Normal', type: 'cont', params: { '\u03bc': mu, '\u03c3': sigma }, cdf: x => normalCDF(x, mu, sigma), pdf: x => normalPDF(x, mu, sigma) };
}

function fitLogNormal(d) {
  const p = d.filter(v => v > 0);
  if (p.length < 3) return null;
  const ld = p.map(v => Math.log(v)), mu = mean(ld), sigma = std(ld);
  return { name: 'Log-Normal', type: 'cont', params: { '\u03bc_log': mu, '\u03c3_log': sigma }, cdf: x => lognormalCDF(x, mu, sigma), pdf: x => lognormalPDF(x, mu, sigma) };
}

function fitExponential(d) {
  const p = d.filter(v => v > 0);
  if (p.length < 3) return null;
  const l = 1 / mean(p);
  return { name: 'Exponential', type: 'cont', params: { '\u03bb': l }, cdf: x => expCDF(x, l), pdf: x => expPDF(x, l) };
}

/** Maximum likelihood: the shape a solves ln a − ψ(a) = ln(mean) − mean(ln x). */
function fitGamma(d) {
  const p = d.filter(v => v > 0);
  if (p.length < 3) return null;
  const m = mean(p);
  const s = mean(p.map(v => (v - m) / m - lnRatio(v, m)));
  // The start value is off by at most 1.5 %, and exact for s → 0 (Minka 2002).
  let a = (3 - s + Math.sqrt((s - 3) ** 2 + 24 * s)) / (12 * s);
  if (s > 1e-5) for (let i = 0; i < 30; i++) a *= (Math.log(a) - digamma(a)) / s;
  const b = a / m;
  return { name: 'Gamma', type: 'cont', params: { '\u03b1': a, '\u03b2': b }, cdf: x => gammaCDF(x, a, b), pdf: x => gammaPDF(x, a, b) };
}

/**
 * Maximum likelihood by Newton's method. All values count relative to the
 * largest one: their own powers overflow for a large shape.
 */
function fitWeibull(d) {
  const p = d.filter(v => v > 0);
  if (p.length < 5) return null;
  const n = p.length, ref = p.reduce((a, b) => Math.max(a, b));
  const u = p.map(v => lnRatio(v, ref)), meanU = mean(u);
  let k = Math.PI / (Math.sqrt(6) * std(u)), lnMean = 0;
  for (let iter = 0; iter < 100; iter++) {
    let s0 = 0, s1 = 0, s2 = 0;
    for (const ui of u) {
      const w = Math.exp(k * ui);
      s0 += w; s1 += w * ui; s2 += w * ui * ui;
    }
    lnMean = Math.log(s0 / n);
    const fk = meanU - s1 / s0 + 1 / k;
    const fpk = (s1 / s0) ** 2 - s2 / s0 - 1 / (k * k);
    const step = fk / fpk;
    if (Math.abs(step) <= 1e-12 * k) break;
    k = Math.max(k - step, k / 10);
  }
  const lnL = lnMean / k, l = ref * Math.exp(lnL);
  const cdf = x => (x <= 0 ? 0 : -Math.expm1(-Math.exp(k * (lnRatio(x, ref) - lnL))));
  return { name: 'Weibull', type: 'cont', params: { k, '\u03bb': l }, cdf, pdf: x => weibullPDF(x, k, l) };
}

function fitPoisson(d) {
  const i = d.filter(v => v >= 0 && Number.isInteger(v));
  if (i.length < 3) return null;
  const l = mean(i);
  return { name: 'Poisson', type: 'disc', params: { '\u03bb': l }, pmf: k => poissonPMF(k, l) };
}

/**
 * Maximum-likelihood n of a binomial distribution with p = mean/n. The
 * likelihood has a single peak. If the values scatter at least as widely as a
 * Poisson distribution, it rises for ever (Olkin, Petkau and Zidek 1981): null.
 * @param {number[]} counts
 * @returns {number|null}
 */
function binomialTrials(counts) {
  const m = mean(counts), top = counts.reduce((a, b) => Math.max(a, b));
  if (mean(counts.map(v => (v - m) ** 2)) >= m) return null;
  const h = y => (y - 1) * Math.log1p(-1 / y);
  // Mean log-likelihood of n minus that of n − 1, without cancellation.
  const rises = n => h(n) - h(n - m) - mean(counts.map(v => Math.log1p((m - v) / (n - m)))) > 0;
  let below = top, above = top + 1;
  while (rises(above)) {
    if (above >= Number.MAX_SAFE_INTEGER) return null;
    below = above;
    above *= 2;
  }
  while (above - below > 1) {
    const mid = Math.floor((below + above) / 2);
    if (rises(mid)) below = mid; else above = mid;
  }
  return below;
}

/** @param {number[]} d @param {number|null} trials known n, or null: estimated */
function fitBinomial(d, trials) {
  const i = d.filter(v => v >= 0 && Number.isInteger(v));
  if (i.length < 3 || i.every(v => v === 0)) return null;
  if (trials !== null && i.some(v => v > trials)) return { name: 'Binomial', type: 'disc', params: { n: trials } };
  const n = trials ?? binomialTrials(i);
  if (n === null) return { name: 'Binomial', type: 'disc', params: {} };
  const p = mean(i) / n;
  return { name: 'Binomial', type: 'disc', params: { n, p }, pmf: k => binomialPMF(k, n, p) };
}

// ─── Goodness-of-Fit Tests ───────────────────────────────────

/**
 * Null distribution of the modified K-S statistic z with estimated parameters:
 * z-score of p as a cubic in ln z, fitted to simulated samples (n = 5 to 1000).
 * For Gamma the curve lies between two limits, depending on the shape.
 */
const KS_NULL = {
  'Normal': [2.144, 4.679, 1.177, 0.872],
  'Weibull': [2.195, 4.873, 1.365, 0.992],
  'Exponential': [1.329, 3.739, 0.597, 0.381],
  'Gamma': [2.099, 4.689, 1.23, 0.967],
  'Gamma, shape 0': [1.261, 3.605, 0.422, 0.692],
};

/**
 * p-value of the Kolmogorov-Smirnov statistic D for a distribution whose
 * parameters were estimated from the same n values (Lilliefors 1967; modified
 * statistics of Stephens 1974).
 * @param {number} D
 * @param {number} n
 * @param {string} name distribution
 * @param {number} [shape] estimated shape, Gamma only
 * @returns {number}
 */
export function ksPValue(D, n, name, shape = Infinity) {
  const r = Math.sqrt(n);
  const x = Math.log(name === 'Exponential' ? (D - 0.2 / n) * (r + 0.26 + 0.5 / r) : D * (r - 0.01 + 0.85 / r));
  let c = KS_NULL[name === 'Log-Normal' ? 'Normal' : name];
  if (name === 'Gamma') c = c.map((v, i) => v + (KS_NULL['Gamma, shape 0'][i] - v) / (1 + 4 * shape));
  return normalUpperTailPrecise(c[0] + x * (c[1] + x * (c[2] + x * c[3])));
}

/**
 * Spreads equal values evenly over the rounding unit (the smallest gap). Left
 * on one spot, they make the K-S test reject rounded measurements of a true
 * distribution. With a unit above half a standard deviation they stay: those
 * are counts or categories, not rounded measurements.
 * @param {number[]} sorted ascending
 * @returns {number[]}
 */
function spreadTies(sorted) {
  let unit = Infinity;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] > sorted[i - 1]) unit = Math.min(unit, sorted[i] - sorted[i - 1]);
  }
  if (unit > std(sorted) / 2) return sorted;
  const out = [];
  for (let first = 0, end = 0; first < sorted.length; first = end) {
    while (sorted[end] === sorted[first]) end++;
    for (let i = first; i < end; i++) out.push(sorted[first] + unit * ((i - first + 0.5) / (end - first) - 0.5));
  }
  return out;
}

/** Kolmogorov-Smirnov test of ascending values against a fitted continuous distribution. */
function ksTest(sorted, { name, params, cdf }) {
  const n = sorted.length;
  let dP = 0, dM = 0;
  for (let i = 0; i < n; i++) {
    const Fn = (i + 1) / n, FnP = i / n, Fx = cdf(sorted[i]);
    dP = Math.max(dP, Fn - Fx);
    dM = Math.max(dM, Fx - FnP);
  }
  const D = Math.max(dP, dM);
  return { D, p: ksPValue(D, n, name, params['\u03b1']) };
}

const UNTESTABLE = Object.freeze({ chi2: null, df: null, p: null });

/**
 * Chi-Squared test for discrete distributions. Neighbouring counts are pooled
 * into classes with an expected count of at least 1 (Cochran 1954); the outer
 * classes take in the tails. One degree of freedom goes to the total, one to
 * each estimated parameter. Without any left there is no test.
 * Wide distributions are pooled in blocks of at most sd/300 counts, so the cost
 * does not depend on the size of the values.
 * @param {number[]} data
 * @param {(k: number) => number} pmfFn unimodal probability mass function
 * @param {number} mode most probable count
 * @param {number} sd standard deviation of the distribution
 * @param {number} estimated number of estimated parameters
 * @returns {{ chi2: number|null, df: number|null, p: number|null }}
 */
function chiSquaredTest(data, pmfFn, mode, sd, estimated) {
  const n = data.length;
  const half = Math.floor(sd / 1000), width = 2 * half + 1;
  const reach = width * Math.ceil((10 * sd + 20) / width);
  // Beyond 2^53 neighbouring integers are the same number.
  if (!(mode + reach < Number.MAX_SAFE_INTEGER)) return UNTESTABLE;
  const counts = data.filter(v => v >= 0 && Number.isInteger(v)).sort((a, b) => a - b);
  const classes = [];
  let E = 0, seen = 0;
  for (let k = Math.max(0, mode - reach); k <= mode + reach; k += width) {
    E += n * width * pmfFn(k);
    if (E < 1) continue;
    const first = seen;
    while (counts[seen] <= k + half) seen++;
    classes.push({ E, O: seen - first });
    E = 0;
  }
  const df = classes.length - 1 - estimated;
  if (df < 1) return UNTESTABLE;
  const last = classes[classes.length - 1];
  last.E += E;
  last.O += counts.length - seen;
  const chi2 = classes.reduce((s, c) => s + (c.O - c.E) ** 2 / c.E, 0);
  return { chi2, df, p: Math.max(0, Math.min(1, 1 - gammainc(df / 2, chi2 / 2))) };
}

// ─── Normality Deep-Dive Tests (delegated to normality-test-engine) ──

/** Shapiro-Wilk test — wrapper around validated AS R94 implementation. */
function shapiroWilk(data) {
  try {
    const r = _swTest(data);
    return { W: r.statistic, p: r.pValue, name: 'Shapiro-Wilk' };
  } catch { return null; }
}

/** Anderson-Darling test — wrapper around validated implementation. */
function andersonDarling(data) {
  try {
    const r = _adTest(data);
    return { A2: r.statistic, p: r.pValue, name: 'Anderson-Darling' };
  } catch { return null; }
}

/** Jarque-Bera test — wrapper around validated implementation. */
function jarqueBera(data) {
  const n = data.length;
  if (n < 8) return { JB: NaN, p: NaN, name: 'Jarque-Bera', tooSmall: true };
  try {
    const r = _jbTest(data);
    return { JB: r.statistic, p: r.pValue, skewness: r.skewness, exKurtosis: r.kurtosis, name: 'Jarque-Bera' };
  } catch { return null; }
}

/** D'Agostino-Pearson omnibus test — wrapper around validated implementation. */
function dagostinoPearson(data) {
  const n = data.length;
  if (n < 20) return { K2: NaN, p: NaN, skewZ: NaN, kurtZ: NaN, name: "D'Agostino-Pearson", tooSmall: true };
  try {
    const r = _dpTest(data);
    return { K2: r.statistic, p: r.pValue, skewZ: r.skewnessZ, kurtZ: r.kurtosisZ, skewness: r.skewness, exKurtosis: r.kurtosis, name: "D'Agostino-Pearson" };
  } catch { return null; }
}

// ─── Distribution Colors (for chart rendering) ──────────────

export const DIST_COLORS = {
  'Normal': 'var(--color-chart-1)',
  'Log-Normal': 'var(--color-chart-3)',
  'Weibull': 'var(--color-chart-4)',
  'Exponential': 'var(--color-chart-5)',
  'Gamma': 'var(--color-chart-2)',
  'Poisson': 'var(--color-chart-6)',
  'Binomial': 'var(--color-chart-7)',
};

// ─── Single Continuous Distributions ─────────────────────────

const CONTINUOUS_FITTERS = {
  normal: fitNormal, lognormal: fitLogNormal, weibull: fitWeibull, exponential: fitExponential, gamma: fitGamma,
};

/** Ids of the continuous distributions. */
export const CONTINUOUS_DISTRIBUTIONS = Object.freeze(Object.keys(CONTINUOUS_FITTERS));

/**
 * One fitted continuous distribution with its Kolmogorov-Smirnov test, the same
 * as in `runDistributionFit(data, 'continuous')`.
 * @param {string} id one of {@link CONTINUOUS_DISTRIBUTIONS}
 * @param {number[]} data
 * @returns {{ name: string, type: string, params: Record<string, number>, cdf: (x: number) => number,
 *   pdf: (x: number) => number, ks: { D: number, p: number } }|null} null with too few values above 0
 */
export function fitContinuous(id, data) {
  const fit = CONTINUOUS_FITTERS[id](data);
  if (!fit) return null;
  return { ...fit, ks: ksTest(spreadTies([...data].sort((a, b) => a - b)), fit) };
}

/** Gamma quantile by bisection: the CDF has no closed inverse. */
function gammaQuantile(p, a, b) {
  let lo = 0, hi = a / b;
  while (gammaCDF(hi, a, b) < p) { lo = hi; hi *= 2; }
  for (let i = 0; i < 200 && hi - lo > 1e-15 * hi; i++) {
    const mid = (lo + hi) / 2;
    if (gammaCDF(mid, a, b) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** ln(1 − e^−h), which is ln h where h is tiny. @param {number} h @param {number} lnH @returns {number} */
const lnOneMinusExp = (h, lnH) => (h < 1e-17 ? lnH : Math.log(-Math.expm1(-h)));

/**
 * Probabilities, quantiles and density of a continuous distribution with given
 * parameters (keys as in the fits). `upper` keeps small tails, which 1 − lower
 * loses; `lnLower` and `lnUpper` keep them below the number range too.
 * @param {string} id one of {@link CONTINUOUS_DISTRIBUTIONS}
 * @param {Record<string, number>} params
 * @returns {{ lower: (x: number) => number, upper: (x: number) => number,
 *   lnLower: (x: number) => number, lnUpper: (x: number) => number,
 *   quantile: (p: number) => number, pdf: (x: number) => number }}
 */
export function distributionFunctions(id, params) {
  switch (id) {
    case 'normal': {
      const m = params['\u03bc'], s = params['\u03c3'];
      return {
        lower: x => normalUpperTailPrecise((m - x) / s),
        upper: x => normalUpperTailPrecise((x - m) / s),
        lnLower: x => lnNormalUpperTail((m - x) / s),
        lnUpper: x => lnNormalUpperTail((x - m) / s),
        quantile: p => m + s * normalQuantilePrecise(p),
        pdf: x => normalPDF(x, m, s),
      };
    }
    case 'lognormal': {
      const m = params['\u03bc_log'], s = params['\u03c3_log'];
      return {
        lower: x => (x <= 0 ? 0 : normalUpperTailPrecise((m - Math.log(x)) / s)),
        upper: x => (x <= 0 ? 1 : normalUpperTailPrecise((Math.log(x) - m) / s)),
        lnLower: x => (x <= 0 ? -Infinity : lnNormalUpperTail((m - Math.log(x)) / s)),
        lnUpper: x => (x <= 0 ? 0 : lnNormalUpperTail((Math.log(x) - m) / s)),
        quantile: p => Math.exp(m + s * normalQuantilePrecise(p)),
        pdf: x => lognormalPDF(x, m, s),
      };
    }
    case 'weibull': {
      const { k } = params, l = params['\u03bb'];
      const h = x => Math.pow(x / l, k);
      return {
        lower: x => (x <= 0 ? 0 : -Math.expm1(-h(x))),
        upper: x => (x <= 0 ? 1 : Math.exp(-h(x))),
        lnLower: x => (x <= 0 ? -Infinity : lnOneMinusExp(h(x), k * Math.log(x / l))),
        lnUpper: x => (x <= 0 ? 0 : -h(x)),
        quantile: p => l * Math.pow(-Math.log1p(-p), 1 / k),
        pdf: x => (x <= 0 ? 0 : weibullPDF(x, k, l)),
      };
    }
    case 'exponential': {
      const l = params['\u03bb'];
      return {
        lower: x => (x <= 0 ? 0 : -Math.expm1(-l * x)),
        upper: x => (x <= 0 ? 1 : Math.exp(-l * x)),
        lnLower: x => (x <= 0 ? -Infinity : lnOneMinusExp(l * x, Math.log(l * x))),
        lnUpper: x => (x <= 0 ? 0 : -l * x),
        quantile: p => -Math.log1p(-p) / l,
        pdf: x => expPDF(x, l),
      };
    }
    case 'gamma': {
      const a = params['\u03b1'], b = params['\u03b2'];
      return {
        lower: x => Math.min(1, gammaCDF(x, a, b)),
        // 1 − F has no digits left from about 8 σ on.
        upper: x => (b * x > a + 1 ? Math.exp(lnGammaTails(x, a, b).upper) : Math.max(0, 1 - gammaCDF(x, a, b))),
        lnLower: x => (x <= 0 ? -Infinity : lnGammaTails(x, a, b).lower),
        lnUpper: x => (x <= 0 ? 0 : lnGammaTails(x, a, b).upper),
        quantile: p => gammaQuantile(p, a, b),
        // Logarithms: the gamma function overflows from shape 171 on.
        pdf: x => (x <= 0 ? 0 : Math.exp(a * Math.log(b * x) - b * x - lnGamma(a)) / x),
      };
    }
    default:
      throw new Error(`unknown distribution: ${id}`);
  }
}

// ─── Main Analysis Function ──────────────────────────────────

/**
 * Puts a binomial distribution with an estimated n directly behind the last
 * continuous distribution that fits (p >= 0.05). With its free n it fits any
 * integers with little scatter, so its p-value does not tell counts from
 * rounded measurements. Only the order changes.
 * @param {{ name: string, type: string, score: number|null }[]} results sorted, changed in place
 */
function binomialBehindContinuous(results) {
  const from = results.findIndex(r => r.name === 'Binomial');
  const last = results.map(r => r.type === 'cont' && r.score !== null && r.score >= 0.05).lastIndexOf(true);
  if (from >= 0 && from < last) results.splice(last, 0, ...results.splice(from, 1));
}

/**
 * Fit multiple distributions to data and rank by GOF test p-value. `score` is
 * that p-value, or null when the fit cannot be tested.
 * @param {number[]} data - Array of numeric values (at least 5)
 * @param {'auto'|'continuous'|'discrete'} dataType
 * @param {number|null} [trials] known n of the binomial distribution; null: estimated
 * @returns {{ stats: object, results: object[], normalityTests: object[] }}
 */
export function runDistributionFit(data, dataType = 'auto', trials = null) {
  if (data.length < 5) throw new Error('minData');
  if (std(data) === 0) throw new Error('zeroVariance');

  const stats = descriptiveStats(data);

  const isDiscrete = dataType === 'discrete' || (dataType === 'auto' && data.every(v => Number.isInteger(v)));
  const isContinuous = dataType === 'continuous' || (dataType === 'auto' && !data.every(v => Number.isInteger(v)));
  const both = dataType === 'auto' && data.every(v => Number.isInteger(v));

  const results = [];

  if (isDiscrete || both) {
    const pois = fitPoisson(data);
    if (pois) {
      const l = pois.params['\u03bb'];
      const cs = chiSquaredTest(data, pois.pmf, Math.floor(l), Math.sqrt(l), 1);
      results.push({ ...pois, chi2: cs, score: cs.p });
    }
    const binom = fitBinomial(data, trials);
    if (binom) {
      const { n, p } = binom.params;
      // A known n, or one that cannot go below the largest value, is not a free parameter.
      const cs = p === undefined ? UNTESTABLE : chiSquaredTest(data, binom.pmf,
        Math.min(n, Math.floor((n + 1) * p)), Math.sqrt(n * p * (1 - p)), trials === null && n > stats.max ? 2 : 1);
      results.push({ ...binom, chi2: cs, score: cs.p });
    }
  }

  if (isContinuous || both) {
    // Integers that follow a Poisson distribution are counts, others are rounded
    // measurements. The binomial does not tell: it fits any integers with less scatter,
    // unless its n is known.
    const sorted = [...data].sort((a, b) => a - b);
    const counts = results.some(r => r.name === 'Poisson' && r.score >= 0.05) || (both && trials !== null && trials >= stats.max);
    const values = counts ? sorted : spreadTies(sorted);
    for (const fitter of Object.values(CONTINUOUS_FITTERS)) {
      const fit = fitter(data);
      if (!fit) continue;
      const ks = ksTest(values, fit);
      results.push({ ...fit, ks, score: ks.p });
    }
  }

  // Without a p-value a fit is not testable and ranks behind all tested ones.
  for (const r of results) if (!Number.isFinite(r.score)) r.score = null;
  results.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  if (both && trials === null) binomialBehindContinuous(results);

  const normalityTests = [shapiroWilk(data), andersonDarling(data), jarqueBera(data), dagostinoPearson(data)].filter(Boolean);

  return { stats, results, normalityTests };
}
