/**
 * D.Mike — Hypothesis Test Engine (hypothesis-test-engine.js)
 *
 * Variance tests:
 *   - Chi-Square Variance Test   — one-sample σ² test
 *   - F-Test                     — two-sample variance equality
 *   - Levene Test (Brown-Forsythe) — robust two-sample variance equality
 *   - Bonett Variance Test (bonett-engine.js) — robust one-sample σ²
 *   - Bonett Ratio Test (bonett-engine.js) — robust two-sample σ₁²/σ₂²
 *   - Bonett Multiple Comparisons (bonett-engine.js) — robust, k variances
 *
 * Mean tests:
 *   - One-Sample t-Test          — μ against target value
 *   - Paired t-Test              — μ_d of row-wise differences (pairDifferences)
 *   - Two-Sample t-Test (pooled) — μ₁ vs μ₂ with equal variances
 *   - Welch t-Test               — μ₁ vs μ₂ with unequal variances
 *   - Mean equivalence (TOST)    — meanEquivalenceTest, one/two/paired
 *   - Wilcoxon Signed-Rank Test  — nonparametric one-sample location
 *   - Mann-Whitney U Test        — nonparametric two-sample location
 *   - Hodges-Lehmann estimate     — shift η₁−η₂ with CI (order statistics)
 *
 * Power analysis:
 *   - powerChiSquare, powerFTest, powerOneSampleT, powerTwoSampleT
 *   - findRequiredN — iterative sample size determination
 *
 * Based on: prototypes/hypothesentest.html
 */

import {
  normalCDF, normalQuantile,
  chi2CDF, chi2Inv, tCDF, tInv, fCDF, fQuantile as fInv,
  noncentralTCDF,
} from './math-utils.js';

import { mean, variance, stddev } from './stats-utils.js';
import { centerGroups, oneWayModelSummary } from './anova-engine.js';

export { bonettVarianceTest, bonettRatioTest, bonettMultipleComparisons, bonettPooledKurtosis, powerBonett } from './bonett-engine.js';
export { welchANOVA, tukeyHSD, gamesHowell } from './anova-engine.js';

// ─── Descriptive Helpers ────────────────────────────────────

function median(a) { const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

// ─── Variance Tests ─────────────────────────────────────────

/**
 * Chi-Square variance test (one-sample).
 * Tests whether the population variance equals a hypothesized value.
 *
 * @param {number[]} data - Sample data
 * @param {number} sigma0Sq - Hypothesized variance σ₀²
 * @param {string} [direction='two-sided'] - 'two-sided' | 'greater' | 'less'
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results; ci is for σ², one-sided CIs have null on the open side
 */
export function chiSquareVarianceTest(data, sigma0Sq, direction = 'two-sided', alpha = 0.05) {
  const n = data.length;
  if (n < 2) throw new Error('At least 2 data points required');
  if (sigma0Sq <= 0) throw new Error('Hypothesized variance must be > 0');

  const df = n - 1;
  const s2 = variance(data);
  const chi2 = df * s2 / sigma0Sq;

  let pValue, cL = null, cU = null;
  if (direction === 'two-sided') {
    pValue = 2 * Math.min(chi2CDF(chi2, df), 1 - chi2CDF(chi2, df));
    cL = chi2Inv(alpha / 2, df);
    cU = chi2Inv(1 - alpha / 2, df);
  } else if (direction === 'greater') {
    pValue = 1 - chi2CDF(chi2, df);
    cU = chi2Inv(1 - alpha, df);
  } else {
    pValue = chi2CDF(chi2, df);
    cL = chi2Inv(alpha, df);
  }

  const tail = direction === 'two-sided' ? alpha / 2 : alpha;
  const ciLower = direction === 'less' ? null : df * s2 / chi2Inv(1 - tail, df);
  const ciUpper = direction === 'greater' ? null : df * s2 / chi2Inv(tail, df);

  return {
    testName: 'Chi-Square Variance Test',
    statistic: chi2,
    df,
    pValue: Math.min(1, pValue),
    sampleVariance: s2,
    criticalLower: cL,
    criticalUpper: cU,
    ci: [ciLower, ciUpper],
    reject: Math.min(1, pValue) < alpha,
    n,
    alpha,
    direction,
  };
}

/**
 * F-Test for two-sample variance equality.
 *
 * @param {number[]} data1 - First sample
 * @param {number[]} data2 - Second sample
 * @param {string} [direction='two-sided'] - 'two-sided' | 'greater' | 'less'
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results; ci is for σ₁²/σ₂², one-sided CIs have null on the open side
 */
export function fTest(data1, data2, direction = 'two-sided', alpha = 0.05) {
  const n1 = data1.length, n2 = data2.length;
  if (n1 < 2 || n2 < 2) throw new Error('At least 2 data points per sample required');

  const s1 = variance(data1), s2 = variance(data2);
  const F = s1 / s2;
  const df1 = n1 - 1, df2 = n2 - 1;

  let pValue, cL = null, cU = null;
  if (direction === 'two-sided') {
    pValue = 2 * Math.min(fCDF(F, df1, df2), 1 - fCDF(F, df1, df2));
    cL = fInv(alpha / 2, df1, df2);
    cU = fInv(1 - alpha / 2, df1, df2);
  } else if (direction === 'greater') {
    pValue = 1 - fCDF(F, df1, df2);
    cU = fInv(1 - alpha, df1, df2);
  } else {
    pValue = fCDF(F, df1, df2);
    cL = fInv(alpha, df1, df2);
  }

  const tail = direction === 'two-sided' ? alpha / 2 : alpha;
  const ciLower = direction === 'less' ? null : F / fInv(1 - tail, df1, df2);
  const ciUpper = direction === 'greater' ? null : F / fInv(tail, df1, df2);

  return {
    testName: 'F-Test',
    statistic: F,
    df1,
    df2,
    pValue: Math.min(1, pValue),
    variance1: s1,
    variance2: s2,
    ratio: F,
    criticalLower: cL,
    criticalUpper: cU,
    ci: [ciLower, ciUpper],
    reject: Math.min(1, pValue) < alpha,
    n1,
    n2,
    alpha,
    direction,
  };
}

/**
 * Levene Test (Brown-Forsythe variant using median).
 * Robust test for equality of variances.
 *
 * @param {number[]} data1 - First sample
 * @param {number[]} data2 - Second sample
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results
 */
export function leveneTest(data1, data2, alpha = 0.05) {
  const n1 = data1.length, n2 = data2.length;
  if (n1 < 2 || n2 < 2) throw new Error('At least 2 data points per sample required');

  const med1 = median(data1), med2 = median(data2);
  const z1 = data1.map(v => Math.abs(v - med1));
  const z2 = data2.map(v => Math.abs(v - med2));
  const N = n1 + n2;
  const m1 = mean(z1), m2 = mean(z2);
  const mA = (n1 * m1 + n2 * m2) / N;

  const num = (N - 2) * (n1 * (m1 - mA) ** 2 + n2 * (m2 - mA) ** 2);
  const den = z1.reduce((s, v) => s + (v - m1) ** 2, 0) + z2.reduce((s, v) => s + (v - m2) ** 2, 0);
  const W = num / den;
  const pValue = 1 - fCDF(W, 1, N - 2);

  return {
    testName: 'Levene Test (Brown-Forsythe)',
    statistic: W,
    df1: 1,
    df2: N - 2,
    pValue,
    variance1: variance(data1),
    variance2: variance(data2),
    reject: pValue < alpha,
    n1,
    n2,
    alpha,
  };
}

// ─── Mean Tests ─────────────────────────────────────────────

/**
 * One-sample t-test.
 * Tests whether the population mean equals a hypothesized value.
 *
 * @param {number[]} data - Sample data
 * @param {number} mu0 - Hypothesized mean
 * @param {string} [direction='two-sided'] - 'two-sided' | 'greater' | 'less'
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results
 */
export function oneSampleTTest(data, mu0, direction = 'two-sided', alpha = 0.05) {
  const n = data.length;
  if (n < 2) throw new Error('At least 2 data points required');

  const m = mean(data), s = stddev(data);
  const se = s / Math.sqrt(n);
  const t0 = (m - mu0) / se;
  const df = n - 1;

  let pValue, cL = null, cU = null;
  if (direction === 'two-sided') {
    pValue = 2 * (1 - tCDF(Math.abs(t0), df));
    cL = tInv(alpha / 2, df);
    cU = tInv(1 - alpha / 2, df);
  } else if (direction === 'greater') {
    pValue = 1 - tCDF(t0, df);
    cU = tInv(1 - alpha, df);
  } else {
    pValue = tCDF(t0, df);
    cL = tInv(alpha, df);
  }

  const ciLower = m - tInv(1 - alpha / 2, df) * se;
  const ciUpper = m + tInv(1 - alpha / 2, df) * se;

  return {
    testName: 'One-Sample t-Test',
    statistic: t0,
    df,
    pValue: Math.min(1, Math.max(0, pValue)),
    mean: m,
    stddev: s,
    se,
    criticalLower: cL,
    criticalUpper: cU,
    ci: [ciLower, ciUpper],
    reject: Math.min(1, Math.max(0, pValue)) < alpha,
    n,
    alpha,
    direction,
  };
}

/** @param {*} v @returns {boolean} */
function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/** @param {*} v @returns {boolean} true for an empty cell (null, undefined, blank string) */
function isBlank(v) {
  return v == null || (typeof v === 'string' && v.trim() === '');
}

/**
 * Pair two raw columns row by row for a paired test.
 * A row is dropped when either value is missing or not a finite number;
 * rows beyond the shorter column count as dropped. Rows blank in both
 * columns (e.g. the empty tail of a worksheet) are not rows and do not count.
 *
 * @param {Array<*>} raw1 - Raw values of column 1 (may contain gaps)
 * @param {Array<*>} raw2 - Raw values of column 2 (may contain gaps)
 * @returns {{x1: number[], x2: number[], d: number[], dropped: number}} d = x1 − x2
 */
export function pairDifferences(raw1, raw2) {
  const a = Array.isArray(raw1) ? raw1 : [];
  const b = Array.isArray(raw2) ? raw2 : [];
  const x1 = [], x2 = [], d = [];
  let dropped = 0;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (isFiniteNumber(a[i]) && isFiniteNumber(b[i])) {
      x1.push(a[i]); x2.push(b[i]); d.push(a[i] - b[i]);
    } else if (!(isBlank(a[i]) && isBlank(b[i]))) {
      dropped++;
    }
  }
  return { x1, x2, d, dropped };
}

/**
 * Paired t-test: one-sample t-test on the differences d = data1 − data2.
 *
 * @param {number[]} data1 - First measurement of each pair
 * @param {number[]} data2 - Second measurement of each pair (same length)
 * @param {number} [mu0=0] - Hypothesized mean difference μ_d₀
 * @param {string} [direction='two-sided'] - 'two-sided' | 'greater' | 'less'
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} One-sample t result on d (mean, stddev, ci refer to d)
 *   plus testName 'Paired t-Test', mean1, mean2, meanDiff, stddevDiff
 */
export function pairedTTest(data1, data2, mu0 = 0, direction = 'two-sided', alpha = 0.05) {
  if (data1.length !== data2.length) throw new Error('Paired samples must have equal length');
  const d = data1.map((v, i) => v - data2[i]);
  const r = oneSampleTTest(d, mu0, direction, alpha);
  return {
    ...r,
    testName: 'Paired t-Test',
    mean1: mean(data1),
    mean2: mean(data2),
    meanDiff: r.mean,
    stddevDiff: r.stddev,
  };
}

/**
 * Two-sample t-test (pooled, equal variances assumed).
 *
 * @param {number[]} data1 - First sample
 * @param {number[]} data2 - Second sample
 * @param {string} [direction='two-sided'] - 'two-sided' | 'greater' | 'less'
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results
 */
export function twoSampleTTest(data1, data2, direction = 'two-sided', alpha = 0.05) {
  const n1 = data1.length, n2 = data2.length;
  if (n1 < 2 || n2 < 2) throw new Error('At least 2 data points per sample required');

  const m1 = mean(data1), m2 = mean(data2);
  const s1 = variance(data1), s2 = variance(data2);
  const sp2 = ((n1 - 1) * s1 + (n2 - 1) * s2) / (n1 + n2 - 2);
  const se = Math.sqrt(sp2 * (1 / n1 + 1 / n2));
  const t0 = (m1 - m2) / se;
  const df = n1 + n2 - 2;

  let pValue, cL = null, cU = null;
  if (direction === 'two-sided') {
    pValue = 2 * (1 - tCDF(Math.abs(t0), df));
    cL = tInv(alpha / 2, df);
    cU = tInv(1 - alpha / 2, df);
  } else if (direction === 'greater') {
    pValue = 1 - tCDF(t0, df);
    cU = tInv(1 - alpha, df);
  } else {
    pValue = tCDF(t0, df);
    cL = tInv(alpha, df);
  }

  const ciLower = (m1 - m2) - tInv(1 - alpha / 2, df) * se;
  const ciUpper = (m1 - m2) + tInv(1 - alpha / 2, df) * se;

  return {
    testName: 'Two-Sample t-Test (pooled)',
    statistic: t0,
    df,
    pValue: Math.min(1, Math.max(0, pValue)),
    mean1: m1,
    mean2: m2,
    pooledVariance: sp2,
    se,
    criticalLower: cL,
    criticalUpper: cU,
    ci: [ciLower, ciUpper],
    reject: Math.min(1, Math.max(0, pValue)) < alpha,
    n1,
    n2,
    alpha,
    direction,
  };
}

/**
 * Welch t-test (unequal variances).
 *
 * @param {number[]} data1 - First sample
 * @param {number[]} data2 - Second sample
 * @param {string} [direction='two-sided'] - 'two-sided' | 'greater' | 'less'
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results
 */
export function welchTTest(data1, data2, direction = 'two-sided', alpha = 0.05) {
  const n1 = data1.length, n2 = data2.length;
  if (n1 < 2 || n2 < 2) throw new Error('At least 2 data points per sample required');

  const m1 = mean(data1), m2 = mean(data2);
  const s1 = variance(data1), s2 = variance(data2);
  const se = Math.sqrt(s1 / n1 + s2 / n2);
  const t0 = (m1 - m2) / se;

  // Welch-Satterthwaite degrees of freedom
  const num = (s1 / n1 + s2 / n2) ** 2;
  const den = (s1 / n1) ** 2 / (n1 - 1) + (s2 / n2) ** 2 / (n2 - 1);
  const df = num / den;

  let pValue, cL = null, cU = null;
  if (direction === 'two-sided') {
    pValue = 2 * (1 - tCDF(Math.abs(t0), df));
    cL = tInv(alpha / 2, df);
    cU = tInv(1 - alpha / 2, df);
  } else if (direction === 'greater') {
    pValue = 1 - tCDF(t0, df);
    cU = tInv(1 - alpha, df);
  } else {
    pValue = tCDF(t0, df);
    cL = tInv(alpha, df);
  }

  const ciLower = (m1 - m2) - tInv(1 - alpha / 2, df) * se;
  const ciUpper = (m1 - m2) + tInv(1 - alpha / 2, df) * se;

  return {
    testName: 'Welch t-Test',
    statistic: t0,
    df,
    pValue: Math.min(1, Math.max(0, pValue)),
    mean1: m1,
    mean2: m2,
    variance1: s1,
    variance2: s2,
    se,
    criticalLower: cL,
    criticalUpper: cU,
    ci: [ciLower, ciUpper],
    reject: Math.min(1, Math.max(0, pValue)) < alpha,
    n1,
    n2,
    alpha,
    direction,
  };
}

/**
 * Equivalence test for means (TOST, two one-sided t-tests).
 *
 * Tests whether the difference `diff` lies within the equivalence limits
 * (`lower`, `upper`) relative to the target. `diff` is mean − target for
 * one sample, mean₁ − mean₂ for two samples and mean(d) − target for paired
 * data (`data1`/`data2` are already paired arrays, see pairDifferences).
 * Welch is the default for two samples; `equalVariances` selects pooled.
 *
 * Reference: statsmodels ttost_ind / ttost_paired / DescrStatsW.ttost_mean.
 * `ci` is the 1−2α interval used by TOST; `ciMinitab` is Minitab's 1−α "CI for
 * equivalence" [min(C, Dl), max(C, Du)] with C = (lower + upper) / 2, the
 * midpoint of the limits. One-sided hypotheses have the plain bound in both.
 *
 * Minitab check (22.5.1, 2026-12-23): two samples, limits 0.5 and 2, gave
 * (0.853015; 1.25), as computed here. The one-sided case follows Methods and
 * Formulas (2-sample equivalence test, test mean − reference mean); not run.
 *
 * @param {{ kind: 'one'|'two'|'paired', data1: number[], data2?: number[],
 *   target?: number, lower: number|null, upper: number|null,
 *   hypothesis: 'interval'|'greater'|'less', alpha: number, equalVariances?: boolean }} input
 * @returns {{ testName: string, kind: string, method: 'one'|'welch'|'pooled'|'paired',
 *   n: number[], mean1: number, mean2: number|null, diff: number, se: number, df: number,
 *   tLower: number|null, pLower: number|null, tUpper: number|null, pUpper: number|null,
 *   pValue: number, ci: [number|null, number|null], ciMinitab: [number|null, number|null],
 *   equivalent: boolean }}
 * @throws {Error} For alpha ≥ 0.5, missing/invalid limits or a standard error that is not > 0
 */
export function meanEquivalenceTest(input) {
  const { kind, data1, data2, lower, upper, hypothesis, alpha, equalVariances = false } = input;
  const target = input.target ?? 0;

  if (!(alpha > 0 && alpha < 0.5)) throw new Error('alpha must be between 0 and 0.5 for an equivalence test');
  if (!['one', 'two', 'paired'].includes(kind)) throw new Error(`Unknown kind: ${kind}`);
  if (!['interval', 'greater', 'less'].includes(hypothesis)) throw new Error(`Unknown hypothesis: ${hypothesis}`);
  const needLower = hypothesis === 'interval' || hypothesis === 'greater';
  const needUpper = hypothesis === 'interval' || hypothesis === 'less';
  if ((needLower && lower == null) || (needUpper && upper == null)) {
    throw new Error('Equivalence limits missing for the chosen hypothesis');
  }
  if (hypothesis === 'interval' && !(lower < upper)) {
    throw new Error('Lower equivalence limit must be below the upper limit');
  }

  let method, n, mean1, mean2 = null, diff, se, df, testName;
  if (kind === 'two') {
    const n1 = data1.length, n2 = data2.length;
    if (n1 < 2 || n2 < 2) throw new Error('At least 2 data points per sample required');
    mean1 = mean(data1); mean2 = mean(data2);
    diff = mean1 - mean2;
    const v1 = variance(data1), v2 = variance(data2);
    n = [n1, n2];
    testName = 'Equivalence Test (2 samples)';
    if (equalVariances) {
      method = 'pooled';
      df = n1 + n2 - 2;
      const sp2 = ((n1 - 1) * v1 + (n2 - 1) * v2) / df;
      se = Math.sqrt(sp2 * (1 / n1 + 1 / n2));
    } else {
      method = 'welch';
      se = Math.sqrt(v1 / n1 + v2 / n2);
      df = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1));
    }
  } else {
    if (data1.length < 2) throw new Error('At least 2 data points required');
    if (kind === 'paired') {
      if (!data2 || data2.length !== data1.length) throw new Error('Paired samples must have equal length');
      const d = data1.map((v, i) => v - data2[i]);
      mean1 = mean(data1); mean2 = mean(data2);
      diff = mean(d) - target;
      se = Math.sqrt(variance(d) / d.length);
      method = 'paired';
      testName = 'Equivalence Test (paired)';
    } else {
      mean1 = mean(data1);
      diff = mean1 - target;
      se = Math.sqrt(variance(data1) / data1.length);
      method = 'one';
      testName = 'Equivalence Test (1 sample)';
    }
    n = [data1.length];
    df = data1.length - 1;
  }
  if (!(se > 0)) throw new Error('The standard error must be greater than 0 (constant data)');

  let tLower = null, pLower = null, tUpper = null, pUpper = null;
  if (needLower) { tLower = (diff - lower) / se; pLower = 1 - tCDF(tLower, df); }
  if (needUpper) { tUpper = (diff - upper) / se; pUpper = tCDF(tUpper, df); }
  const pValue = Math.max(pLower ?? 0, pUpper ?? 0);

  const tCrit = tInv(1 - alpha, df);
  const ci = [needLower ? diff - tCrit * se : null, needUpper ? diff + tCrit * se : null];
  const mid = hypothesis === 'interval' ? (lower + upper) / 2 : null;
  const ciMinitab = mid === null ? [...ci] : [Math.min(mid, ci[0]), Math.max(mid, ci[1])];

  return {
    testName, kind, method, n, mean1, mean2, diff, se, df,
    tLower, pLower, tUpper, pUpper, pValue, ci, ciMinitab,
    equivalent: pValue < alpha,
  };
}

/**
 * Wilcoxon Signed-Rank Test (nonparametric one-sample location test).
 *
 * @param {number[]} data - Sample data
 * @param {number} mu0 - Hypothesized median
 * @param {string} [direction='two-sided'] - 'two-sided' | 'greater' | 'less'
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results
 */
export function wilcoxonSignedRank(data, mu0, direction = 'two-sided', alpha = 0.05) {
  const diffs = data.map(v => v - mu0).filter(v => v !== 0);
  const n = diffs.length;
  if (n < 1) throw new Error('At least 1 non-zero difference required');

  const absDiffs = diffs
    .map((v, i) => ({ abs: Math.abs(v), sign: v > 0 ? 1 : -1, idx: i }))
    .sort((a, b) => a.abs - b.abs);

  // Assign average ranks for ties
  for (let i = 0; i < n;) {
    let j = i;
    while (j < n && absDiffs[j].abs === absDiffs[i].abs) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) absDiffs[k].rank = avgRank;
    i = j;
  }

  let Wp = 0, Wn = 0;
  absDiffs.forEach(d => { if (d.sign > 0) Wp += d.rank; else Wn += d.rank; });

  const T = Math.min(Wp, Wn);
  const W = Wp;
  const muW = n * (n + 1) / 4;
  const sigW = Math.sqrt(n * (n + 1) * (2 * n + 1) / 24);

  let z, pValue;
  if (direction === 'two-sided') {
    z = (T - muW) / sigW;
    pValue = 2 * normalCDF(z);
  } else if (direction === 'greater') {
    z = (W - muW) / sigW;
    pValue = 1 - normalCDF(z);
  } else {
    z = (W - muW) / sigW;
    pValue = normalCDF(z);
  }

  return {
    testName: 'Wilcoxon Signed-Rank Test',
    statistic: W,
    z,
    pValue: Math.min(1, Math.max(0, pValue)),
    Wplus: Wp,
    Wminus: Wn,
    n,
    reject: Math.min(1, Math.max(0, pValue)) < alpha,
    alpha,
    direction,
  };
}

// ─── Rank-sum helpers (Mann-Whitney U, Hodges-Lehmann) ─────

/** Exact computation is used up to this sample size (exclusive), as in R. */
const MW_EXACT_MAX_N = 50;

/**
 * Exact null distribution of the Mann-Whitney U statistic (no ties).
 * Recursion on probabilities (no overflow):
 * P_{m,n}(u) = m/(m+n)·P_{m-1,n}(u-n) + n/(m+n)·P_{m,n-1}(u).
 *
 * @param {number} n1
 * @param {number} n2
 * @returns {Float64Array} cdf with cdf[u] = P(U ≤ u), u = 0 … n1·n2
 */
function _uDistribution(n1, n2) {
  // prev[n] = pmf of U for (m-1, n); built up m = 0 … n1
  let prev = [];
  for (let n = 0; n <= n2; n++) prev.push(Float64Array.of(1)); // m = 0: U ≡ 0
  for (let m = 1; m <= n1; m++) {
    const cur = [Float64Array.of(1)]; // n = 0: U ≡ 0
    for (let n = 1; n <= n2; n++) {
      const pmf = new Float64Array(m * n + 1);
      const a = prev[n], b = cur[n - 1];
      const wa = m / (m + n), wb = n / (m + n);
      for (let u = 0; u < a.length; u++) pmf[u + n] += wa * a[u];
      for (let u = 0; u < b.length; u++) pmf[u] += wb * b[u];
      cur.push(pmf);
    }
    prev = cur;
  }
  const pmf = prev[n2];
  const cdf = new Float64Array(pmf.length);
  let acc = 0;
  for (let u = 0; u < pmf.length; u++) { acc += pmf[u]; cdf[u] = Math.min(1, acc); }
  return cdf;
}

/**
 * Tie information of the combined sample.
 * @param {number[]} values
 * @returns {{hasTies: boolean, tieSum: number}} tieSum = Σ(t³ − t) over tie groups
 */
function _tieInfo(values) {
  const s = [...values].sort((a, b) => a - b);
  let tieSum = 0;
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j < s.length && s[j] === s[i]) j++;
    const t = j - i;
    tieSum += t * t * t - t;
    i = j;
  }
  return { hasTies: tieSum > 0, tieSum };
}

/** Tie-corrected standard deviation of U. */
function _mwSigma(n1, n2, tieSum) {
  const N = n1 + n2;
  const tieTerm = N > 1 ? tieSum / (N * (N - 1)) : 0;
  return Math.sqrt(n1 * n2 / 12 * ((N + 1) - tieTerm));
}

/** Exact rule shared by test and CI (as R wilcox.test). */
function _isExact(n1, n2, hasTies) {
  return !hasTies && n1 < MW_EXACT_MAX_N && n2 < MW_EXACT_MAX_N;
}

/** Throws unless both samples are non-empty arrays. */
function _assertTwoSamples(data1, data2) {
  if (!Array.isArray(data1) || !Array.isArray(data2)) throw new TypeError('Both samples must be arrays');
  if (data1.length < 1 || data2.length < 1) throw new Error('At least 1 data point per sample required');
}

/**
 * Mann-Whitney U Test (nonparametric two-sample location test).
 *
 * Computes the exact permutation distribution of U when the combined
 * sample has no ties and both n1 and n2 are below `MW_EXACT_MAX_N` (as
 * R's `wilcox.test`); otherwise falls back to a tie- and continuity-
 * corrected normal approximation (matches `scipy.stats.mannwhitneyu`).
 *
 * @param {number[]} data1 - First sample
 * @param {number[]} data2 - Second sample
 * @param {string} [direction='two-sided'] - 'two-sided' | 'greater' | 'less'
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results; `method` is `'exact'` or `'normal'`
 */
export function mannWhitneyU(data1, data2, direction = 'two-sided', alpha = 0.05) {
  _assertTwoSamples(data1, data2);
  const n1 = data1.length, n2 = data2.length;

  const all = data1.map(v => ({ v, g: 1 })).concat(data2.map(v => ({ v, g: 2 })))
    .sort((a, b) => a.v - b.v);

  // Assign average ranks for ties
  for (let i = 0; i < all.length;) {
    let j = i;
    while (j < all.length && all[j].v === all[i].v) j++;
    const avg = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) all[k].rank = avg;
    i = j;
  }

  const R1 = all.filter(d => d.g === 1).reduce((s, d) => s + d.rank, 0);
  const R2 = all.filter(d => d.g === 2).reduce((s, d) => s + d.rank, 0);
  const U1 = R1 - n1 * (n1 + 1) / 2;
  const U2 = R2 - n2 * (n2 + 1) / 2;
  const U = Math.min(U1, U2);
  const muU = n1 * n2 / 2;
  const { hasTies, tieSum } = _tieInfo(data1.concat(data2));
  const sigU = _mwSigma(n1, n2, tieSum);
  const exact = _isExact(n1, n2, hasTies);

  let z, pValue;
  if (sigU === 0) {
    z = 0; pValue = 1;
  } else {
    if (direction === 'two-sided') z = (U1 - muU - 0.5 * Math.sign(U1 - muU)) / sigU;
    else if (direction === 'greater') z = (U1 - muU - 0.5) / sigU;
    else z = (U1 - muU + 0.5) / sigU;

    if (exact) {
      const cdf = _uDistribution(n1, n2);
      // U1 is an integer without ties; tails of U1 under H0
      const lower = cdf[U1];                         // P(U ≤ U1)
      const upper = U1 > 0 ? 1 - cdf[U1 - 1] : 1;    // P(U ≥ U1)
      if (direction === 'two-sided') pValue = 2 * Math.min(lower, upper);
      else if (direction === 'greater') pValue = upper;
      else pValue = lower;
      // Snap float noise so rational boundaries (p = α exactly) stay at α, as in R
      pValue = Number(pValue.toPrecision(12));
    } else if (direction === 'two-sided') {
      pValue = 2 * (1 - normalCDF(Math.abs(z)));
    } else if (direction === 'greater') {
      pValue = 1 - normalCDF(z);
    } else {
      pValue = normalCDF(z);
    }
  }

  return {
    testName: 'Mann-Whitney U Test',
    statistic: U,
    U1,
    U2,
    z,
    pValue: Math.min(1, Math.max(0, pValue)),
    R1,
    R2,
    n1,
    n2,
    reject: Math.min(1, Math.max(0, pValue)) < alpha,
    alpha,
    direction,
    method: exact ? 'exact' : 'normal',
  };
}

/**
 * Hodges-Lehmann estimate of the location shift η₁ − η₂ with a two-sided CI
 * (Hodges & Lehmann 1963; Lehmann 1975). The estimate is the median of all
 * n₁·n₂ differences xᵢ − yⱼ; the CI bounds are order statistics of those
 * differences: (d₍K₎, d₍n₁n₂+1−K₎).
 *
 * K: exact U distribution when there are no ties and n₁, n₂ < 50 — K =
 * smallest u with P(U ≤ u) ≥ α/2 (R qwilcox), so P(U ≤ K−1) < α/2 — else the
 * tie-corrected normal approximation K = ⌊n₁n₂/2 − z₁₋α/₂·σ + ½⌋. K < 1 is
 * clamped to 1, so the achieved confidence can fall below 1 − α; it is
 * always reported.
 *
 * 0 ∈ CI ⇔ p ≥ α (exact, tie-free). Residual edge: when K is clamped to 1
 * and P(U ≤ 0) = α/2 exactly, p = α while the CI [min d, max d] can exclude
 * 0 (same as R). With ties the relation holds only approximately.
 *
 * @param {number[]} data1 - First sample (x)
 * @param {number[]} data2 - Second sample (y)
 * @param {number} [alpha=0.05] - 1 − target confidence
 * @returns {{estimate: number, lower: number, upper: number, K: number,
 *   achievedConfidence: number, method: 'exact'|'normal', n1: number, n2: number}}
 */
export function hodgesLehmann(data1, data2, alpha = 0.05) {
  _assertTwoSamples(data1, data2);
  const n1 = data1.length, n2 = data2.length;
  const M = n1 * n2;
  const d = new Float64Array(M);
  let idx = 0;
  for (const x of data1) for (const y of data2) d[idx++] = x - y;
  d.sort();
  const estimate = M % 2 ? d[(M - 1) / 2] : (d[M / 2 - 1] + d[M / 2]) / 2;

  const { hasTies, tieSum } = _tieInfo(data1.concat(data2));
  const exact = _isExact(n1, n2, hasTies);
  let K, achievedConfidence;
  if (exact) {
    const cdf = _uDistribution(n1, n2);
    const eps = 1e-12;
    // K = smallest u with P(U ≤ u) ≥ α/2 (R qwilcox), so P(U ≤ K−1) < α/2.
    // Equality F(u) = α/2 is not counted.
    K = 0;
    while (K < cdf.length && cdf[K] < alpha / 2 - eps) K++;
    K = Math.max(1, K);
    achievedConfidence = 1 - 2 * cdf[K - 1];
  } else {
    const sigma = _mwSigma(n1, n2, tieSum);
    if (sigma === 0) {
      K = 1; achievedConfidence = 0;
    } else {
      K = Math.max(1, Math.floor(M / 2 - normalQuantile(1 - alpha / 2) * sigma + 0.5));
      achievedConfidence = 1 - 2 * normalCDF((K - 0.5 - M / 2) / sigma);
    }
  }

  return {
    estimate,
    lower: d[K - 1],
    upper: d[M - K],
    K,
    achievedConfidence,
    method: exact ? 'exact' : 'normal',
    n1,
    n2,
  };
}

// ─── k-Sample Tests ─────────────────────────────────────────

/**
 * One-Way ANOVA (Fisher) for k ≥ 2 independent samples.
 * Tests whether all group means are equal.
 *
 * @param {number[][]} groups - Array of k samples
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results
 */
export function oneWayANOVA(groups, alpha = 0.05) {
  const k = groups.length;
  if (k < 2) throw new Error('At least 2 groups required');
  for (const g of groups) if (g.length < 2) throw new Error('Each group needs at least 2 observations');

  const { center, centered } = centerGroups(groups);
  const offsets = centered.map(g => mean(g));
  const groupSizes = groups.map(g => g.length);
  const groupVariances = centered.map(g => variance(g));
  const N = groupSizes.reduce((s, n) => s + n, 0);
  const grandOffset = offsets.reduce((s, m, i) => s + groupSizes[i] * m, 0) / N;

  let SSB = 0;
  for (let i = 0; i < k; i++) SSB += groupSizes[i] * (offsets[i] - grandOffset) ** 2;

  let SSW = 0;
  for (let i = 0; i < k; i++) SSW += (groupSizes[i] - 1) * groupVariances[i];

  const SST = SSB + SSW;
  const df1 = k - 1;
  const df2 = N - k;
  const MSB = SSB / df1;
  const MSW = SSW / df2;
  const F = MSB / MSW;
  const pValue = 1 - fCDF(F, df1, df2);

  return {
    testName: 'One-Way ANOVA',
    statistic: F,
    df1,
    df2,
    pValue: Math.min(1, Math.max(0, pValue)),
    SSB, SSW, SST,
    MSB, MSW,
    groupMeans: offsets.map(m => center + m),
    groupSizes,
    groupVariances,
    grandMean: center + grandOffset,
    k,
    N,
    ...oneWayModelSummary(groups, alpha, true),
    reject: pValue < alpha,
    alpha,
  };
}

/**
 * Bartlett's Test for equality of variances across k ≥ 2 samples.
 * Parametric, assumes normality. Sensitive to non-normal data —
 * prefer Levene-k when normality is in doubt.
 *
 * @param {number[][]} groups - Array of k samples
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results
 */
export function bartlettTest(groups, alpha = 0.05) {
  const k = groups.length;
  if (k < 2) throw new Error('At least 2 groups required');
  for (const g of groups) if (g.length < 2) throw new Error('Each group needs at least 2 observations');

  const sizes = groups.map(g => g.length);
  const variances = groups.map(g => variance(g));
  const N = sizes.reduce((s, n) => s + n, 0);
  const dfTotal = N - k;

  const pooledVar = groups.reduce((s, _, i) => s + (sizes[i] - 1) * variances[i], 0) / dfTotal;
  const num = dfTotal * Math.log(pooledVar)
    - groups.reduce((s, _, i) => s + (sizes[i] - 1) * Math.log(variances[i]), 0);

  const sumInv = sizes.reduce((s, n) => s + 1 / (n - 1), 0);
  const C = 1 + (1 / (3 * (k - 1))) * (sumInv - 1 / dfTotal);

  const T = num / C;
  const df = k - 1;
  const pValue = 1 - chi2CDF(T, df);

  return {
    testName: "Bartlett's Test",
    statistic: T,
    df,
    pValue: Math.min(1, Math.max(0, pValue)),
    variances,
    pooledVariance: pooledVar,
    correction: C,
    reject: pValue < alpha,
    k,
    N,
    alpha,
  };
}

/**
 * Levene Test (Brown-Forsythe variant) for k ≥ 2 samples.
 * Robust test for equality of variances across multiple groups.
 *
 * @param {number[][]} groups - Array of k samples
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results
 */
export function leveneTestK(groups, alpha = 0.05) {
  const k = groups.length;
  if (k < 2) throw new Error('At least 2 groups required');
  for (const g of groups) if (g.length < 2) throw new Error('Each group needs at least 2 observations');

  const meds = groups.map(g => median(g));
  const z = groups.map((g, i) => g.map(v => Math.abs(v - meds[i])));
  const sizes = groups.map(g => g.length);
  const N = sizes.reduce((s, n) => s + n, 0);
  const zMeans = z.map(zi => mean(zi));
  const zGrand = z.reduce((s, zi, i) => s + sizes[i] * zMeans[i], 0) / N;

  let num = 0;
  for (let i = 0; i < k; i++) num += sizes[i] * (zMeans[i] - zGrand) ** 2;
  num *= (N - k);

  let den = 0;
  for (let i = 0; i < k; i++) {
    for (const v of z[i]) den += (v - zMeans[i]) ** 2;
  }
  den *= (k - 1);

  const W = num / den;
  const df1 = k - 1, df2 = N - k;
  const pValue = 1 - fCDF(W, df1, df2);

  return {
    testName: 'Levene Test (Brown-Forsythe)',
    statistic: W,
    df1,
    df2,
    pValue: Math.min(1, Math.max(0, pValue)),
    variances: groups.map(g => variance(g)),
    reject: pValue < alpha,
    k,
    alpha,
  };
}

/**
 * Kruskal-Wallis Test (nonparametric one-way ANOVA) for k ≥ 2 samples.
 *
 * @param {number[][]} groups - Array of k samples
 * @param {number} [alpha=0.05] - Significance level
 * @returns {object} Test results
 */
export function kruskalWallis(groups, alpha = 0.05) {
  const k = groups.length;
  if (k < 2) throw new Error('At least 2 groups required');
  for (const g of groups) if (g.length < 1) throw new Error('Each group needs at least 1 observation');

  const sizes = groups.map(g => g.length);
  const N = sizes.reduce((s, n) => s + n, 0);

  const all = [];
  for (let i = 0; i < k; i++) for (const v of groups[i]) all.push({ v, g: i });
  all.sort((a, b) => a.v - b.v);

  let tieSum = 0;
  for (let i = 0; i < all.length;) {
    let j = i;
    while (j < all.length && all[j].v === all[i].v) j++;
    const avg = (i + 1 + j) / 2;
    const ts = j - i;
    for (let m = i; m < j; m++) all[m].rank = avg;
    if (ts > 1) tieSum += ts ** 3 - ts;
    i = j;
  }

  const R = new Array(k).fill(0);
  for (const item of all) R[item.g] += item.rank;

  let H = 0;
  for (let i = 0; i < k; i++) H += R[i] ** 2 / sizes[i];
  H = (12 / (N * (N + 1))) * H - 3 * (N + 1);

  const C = 1 - tieSum / (N ** 3 - N);
  if (C > 0 && C < 1) H = H / C;

  const df = k - 1;
  const pValue = 1 - chi2CDF(H, df);

  return {
    testName: 'Kruskal-Wallis Test',
    statistic: H,
    df,
    pValue: Math.min(1, Math.max(0, pValue)),
    rankSums: R,
    groupSizes: sizes,
    reject: pValue < alpha,
    k,
    N,
    alpha,
  };
}

// ─── Power Analysis ─────────────────────────────────────────

/**
 * Power of a one-sample chi-squared variance test.
 * @param {number} n - Sample size
 * @param {number} sigma0Sq - Hypothesized variance
 * @param {number} sigmaAltSq - True (alternative) variance
 * @param {number} alpha - Significance level
 * @param {string} direction - 'two-sided' | 'greater' | 'less'
 * @returns {number} Power (0–1)
 */
export function powerChiSquare(n, sigma0Sq, sigmaAltSq, alpha, direction) {
  const df = n - 1;
  const r = sigmaAltSq / sigma0Sq;
  if (direction === 'two-sided') {
    return chi2CDF(chi2Inv(alpha / 2, df) / r, df) + (1 - chi2CDF(chi2Inv(1 - alpha / 2, df) / r, df));
  } if (direction === 'greater') {
    return 1 - chi2CDF(chi2Inv(1 - alpha, df) / r, df);
  } 
    return chi2CDF(chi2Inv(alpha, df) / r, df);
  
}

/**
 * Power of a two-sample F-test.
 * @param {number} n1 - Sample size group 1
 * @param {number} n2 - Sample size group 2
 * @param {number} ratioAlt - True variance ratio σ₁²/σ₂²
 * @param {number} alpha - Significance level
 * @param {string} direction - 'two-sided' | 'greater' | 'less'
 * @returns {number} Power (0–1)
 */
export function powerFTest(n1, n2, ratioAlt, alpha, direction) {
  const df1 = n1 - 1, df2 = n2 - 1;
  if (direction === 'two-sided') {
    return fCDF(fInv(alpha / 2, df1, df2) / ratioAlt, df1, df2) +
           (1 - fCDF(fInv(1 - alpha / 2, df1, df2) / ratioAlt, df1, df2));
  } if (direction === 'greater') {
    return 1 - fCDF(fInv(1 - alpha, df1, df2) / ratioAlt, df1, df2);
  } 
    return fCDF(fInv(alpha, df1, df2) / ratioAlt, df1, df2);
  
}

/**
 * Exact power of a t-test from the noncentral t distribution.
 * @param {number} df - Degrees of freedom
 * @param {number} ncp - Noncentrality parameter δ = delta / se
 * @param {number} alpha - Significance level
 * @param {string} direction - 'two-sided' | 'greater' | 'less'
 * @returns {number} Power (0–1)
 */
function powerNoncentralT(df, ncp, alpha, direction) {
  if (direction === 'two-sided') {
    const c = tInv(1 - alpha / 2, df);
    return 1 - noncentralTCDF(c, df, ncp) + noncentralTCDF(-c, df, ncp);
  }
  if (direction === 'greater') {
    return 1 - noncentralTCDF(tInv(1 - alpha, df), df, ncp);
  }
  return noncentralTCDF(tInv(alpha, df), df, ncp);
}

/**
 * Power of a one-sample t-test.
 * @param {number} n - Sample size
 * @param {number} delta - True difference μ − μ₀, with its sign
 * @param {number} sigma - Population standard deviation
 * @param {number} alpha - Significance level
 * @param {string} direction - 'two-sided' | 'greater' | 'less'
 * @returns {number} Power (0–1)
 */
export function powerOneSampleT(n, delta, sigma, alpha, direction) {
  const se = sigma / Math.sqrt(n);
  const df = n - 1;
  const ncp = delta / se;
  return powerNoncentralT(df, ncp, alpha, direction);
}

/**
 * Power of a two-sample t-test (pooled).
 * @param {number} n1 - Sample size group 1
 * @param {number} n2 - Sample size group 2
 * @param {number} delta - True difference μ₁ − μ₂, with its sign
 * @param {number} sigma - Pooled standard deviation
 * @param {number} alpha - Significance level
 * @param {string} direction - 'two-sided' | 'greater' | 'less'
 * @returns {number} Power (0–1)
 */
export function powerTwoSampleT(n1, n2, delta, sigma, alpha, direction) {
  const se = sigma * Math.sqrt(1 / n1 + 1 / n2);
  const df = n1 + n2 - 2;
  const ncp = delta / se;
  return powerNoncentralT(df, ncp, alpha, direction);
}

/**
 * True if no sample size reaches the target power because the effect does not
 * lie in the direction of a one-sided test: its power never exceeds α then.
 * @param {number} effect - Signed effect, 0 for none (difference, or variance ratio − 1)
 * @param {string} direction - 'two-sided' | 'greater' | 'less'
 * @param {number} alpha - Significance level
 * @param {number} targetPower - Target power
 * @returns {boolean}
 */
export function isAgainstDirection(effect, direction, alpha, targetPower) {
  if (direction === 'two-sided' || alpha >= targetPower) return false;
  return direction === 'less' ? effect >= 0 : effect <= 0;
}

/**
 * Find minimum sample size to achieve target power.
 * @param {number} targetPower - Target power (e.g. 0.80)
 * @param {function} powerFn - Function(n) → power
 * @param {number} [min=4] - Minimum n to search
 * @param {number} [max=5000] - Maximum n to search
 * @returns {number} Required sample size
 */
export function findRequiredN(targetPower, powerFn, min = 4, max = 5000) {
  for (let n = min; n <= max; n++) {
    if (powerFn(n) >= targetPower) return n;
  }
  return max;
}
