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
  lnGamma, gammaFn, gammainc,
} from './math-utils.js';
import { normalUpperTailPrecise } from './normal-precise.js';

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

/**
 * Regularized lower incomplete gamma P(a, x) for large a: Temme's uniform
 * expansion (DLMF 8.12.3), first coefficient c0 as a series in eta. The next
 * term is below 1e-10 for a >= 1e5.
 * @param {number} a
 * @param {number} x
 * @returns {number}
 */
function gammaincLargeShape(a, x) {
  const mu = (x - a) / a;
  const eta = Math.sign(mu) * Math.sqrt(2 * Math.max(0, mu - Math.log1p(mu)));
  const z = eta * Math.sqrt(a);
  const c0 = -1 / 3 + eta * (1 / 12 + eta * (-2 / 135 + eta / 864));
  const tail = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI * a);
  const phi = normalUpperTailPrecise(-z);
  // eta is -Infinity for x much smaller than a, and c0 is NaN then.
  return tail === 0 ? phi : Math.min(1, Math.max(0, phi - tail * c0));
}

function gammaPDF(x, a, b) { if (x <= 0) return 0; return (Math.pow(b, a) / gammaFn(a)) * Math.pow(x, a - 1) * Math.exp(-b * x); }

function weibullCDF(x, k, l) { if (x < 0) return 0; return 1 - Math.exp(-Math.pow(x / l, k)); }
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

function fitGamma(d) {
  const p = d.filter(v => v > 0);
  if (p.length < 3) return null;
  const m = mean(p), v = variance(p), a = m * m / v, b = m / v;
  return { name: 'Gamma', type: 'cont', params: { '\u03b1': a, '\u03b2': b }, cdf: x => gammaCDF(x, a, b), pdf: x => gammaPDF(x, a, b) };
}

function fitWeibull(d) {
  const p = d.filter(v => v > 0);
  if (p.length < 5) return null;
  const n = p.length, lnX = p.map(v => Math.log(v));
  let k = 1.2;
  for (let iter = 0; iter < 100; iter++) {
    const xk = p.map(v => Math.pow(v, k));
    const xkLnx = p.map((v, i) => Math.pow(v, k) * lnX[i]);
    const sumXk = xk.reduce((s, v) => s + v, 0);
    const sumXkLnx = xkLnx.reduce((s, v) => s + v, 0);
    const sumLnx = lnX.reduce((s, v) => s + v, 0);
    const xkLnx2 = p.map((v, i) => Math.pow(v, k) * lnX[i] * lnX[i]);
    const sumXkLnx2 = xkLnx2.reduce((s, v) => s + v, 0);
    const fk = sumLnx / n - sumXkLnx / sumXk + 1 / k;
    const fpk = -sumXkLnx2 / sumXk + (sumXkLnx / sumXk) ** 2 - 1 / (k * k);
    const kN = k - fk / fpk;
    if (Math.abs(kN - k) < 1e-8) { k = kN; break; }
    k = Math.max(kN, 0.01);
  }
  const l = Math.pow(p.reduce((s, v) => s + Math.pow(v, k), 0) / n, 1 / k);
  return { name: 'Weibull', type: 'cont', params: { k, '\u03bb': l }, cdf: x => weibullCDF(x, k, l), pdf: x => weibullPDF(x, k, l) };
}

function fitPoisson(d) {
  const i = d.filter(v => v >= 0 && Number.isInteger(v));
  if (i.length < 3) return null;
  const l = mean(i);
  return { name: 'Poisson', type: 'disc', params: { '\u03bb': l }, pmf: k => poissonPMF(k, l) };
}

function fitBinomial(d) {
  const i = d.filter(v => v >= 0 && Number.isInteger(v));
  if (i.length < 3) return null;
  const n = Math.max(...i);
  if (n === 0) return null;
  const p = mean(i) / n;
  return { name: 'Binomial', type: 'disc', params: { n, p }, pmf: k => binomialPMF(k, n, p) };
}

// ─── Goodness-of-Fit Tests ───────────────────────────────────

/** Kolmogorov-Smirnov test for continuous distributions. */
function ksTest(data, cdfFn) {
  const sorted = [...data].sort((a, b) => a - b), n = sorted.length;
  let dP = 0, dM = 0;
  for (let i = 0; i < n; i++) {
    const Fn = (i + 1) / n, FnP = i / n, Fx = cdfFn(sorted[i]);
    dP = Math.max(dP, Fn - Fx);
    dM = Math.max(dM, Fx - FnP);
  }
  const D = Math.max(dP, dM), sqN = Math.sqrt(n);
  const z = (sqN + 0.12 + 0.11 / sqN) * D;
  let p = 0;
  for (let k = 1; k <= 100; k++) p += 2 * Math.pow(-1, k + 1) * Math.exp(-2 * k * k * z * z);
  return { D, p: Math.max(0, Math.min(1, p)) };
}

/**
 * Chi-Squared test for discrete distributions. Only cells with an expected
 * count of at least 1 enter the test. They lie around the mode and number at
 * most n, so the cost depends on the amount of data, not on its size.
 * @param {number[]} data
 * @param {(k: number) => number} pmfFn unimodal probability mass function
 * @param {number} mode most probable count
 * @param {number} maxK largest count considered
 * @returns {{ chi2: number, df: number, p: number }}
 */
function chiSquaredTest(data, pmfFn, mode, maxK) {
  const n = data.length, obs = {};
  data.forEach(v => { obs[v] = (obs[v] || 0) + 1; });
  // Half the threshold as margin: rounding must not end the walk too early.
  const near = k => n * pmfFn(k) >= 0.5;
  let lo = mode, hi = mode;
  // Beyond 2^53 neighbouring integers are the same number: one cell only.
  if (mode + 2 * n < Number.MAX_SAFE_INTEGER) {
    while (lo > 0 && near(lo - 1)) lo--;
    while (hi + 1 <= maxK && near(hi + 1)) hi++;
  }
  let chi2 = 0, df = 0;
  for (let i = 0; i <= hi - lo; i++) {
    const k = lo + i, O = obs[k] || 0, E = n * pmfFn(k);
    if (E >= 1) { chi2 += (O - E) ** 2 / E; df++; }
  }
  df = Math.max(df - 2, 1);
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

// ─── Main Analysis Function ──────────────────────────────────

/**
 * Fit multiple distributions to data and rank by GOF test p-value.
 * @param {number[]} data - Array of numeric values (at least 5)
 * @param {'auto'|'continuous'|'discrete'} dataType
 * @returns {{ stats: object, results: object[], normalityTests: object[] }}
 */
export function runDistributionFit(data, dataType = 'auto') {
  if (data.length < 5) throw new Error('minData');
  if (std(data) === 0) throw new Error('zeroVariance');

  const stats = descriptiveStats(data);

  const isDiscrete = dataType === 'discrete' || (dataType === 'auto' && data.every(v => Number.isInteger(v)));
  const isContinuous = dataType === 'continuous' || (dataType === 'auto' && !data.every(v => Number.isInteger(v)));
  const both = dataType === 'auto' && data.every(v => Number.isInteger(v));

  const results = [];

  if (isContinuous || both) {
    const fitters = [fitNormal, fitLogNormal, fitWeibull, fitExponential, fitGamma];
    for (const fitter of fitters) {
      const fit = fitter(data);
      if (!fit) continue;
      const ks = ksTest(data, fit.cdf);
      results.push({ ...fit, ks, score: ks.p });
    }
  }

  if (isDiscrete || both) {
    const maxK = Math.max(...data) + 5;
    const pois = fitPoisson(data);
    if (pois) {
      const cs = chiSquaredTest(data, pois.pmf, Math.floor(pois.params['\u03bb']), maxK);
      results.push({ ...pois, chi2: cs, score: cs.p });
    }
    const binom = fitBinomial(data);
    if (binom) {
      const { n, p } = binom.params;
      const cs = chiSquaredTest(data, binom.pmf, Math.min(n, Math.floor((n + 1) * p)), maxK);
      results.push({ ...binom, chi2: cs, score: cs.p });
    }
  }

  results.sort((a, b) => b.score - a.score);

  const normalityTests = [shapiroWilk(data), andersonDarling(data), jarqueBera(data), dagostinoPearson(data)].filter(Boolean);

  return { stats, results, normalityTests };
}
