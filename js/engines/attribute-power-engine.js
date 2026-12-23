/**
 * D.Mike — Power of tests on proportions and Poisson rates (attribute-power-engine.js)
 *
 * Pure functions, no DOM, no i18n. Inputs are assumed valid: n ≥ 1,
 * proportions strictly between 0 and 1, rates greater than 0.
 *
 * Conventions:
 *  - Normal approximation as in Minitab's power and sample size: the critical
 *    value uses the standard error under H0 (two samples: pooled), the power
 *    the one under the alternative. Two samples have n units each.
 *  - Exact power: central tails (α/2 per side when two-sided) and rejection
 *    for p < α, like `oneProportionTest` and `onePoissonRateTest`.
 *  - Exact tails are summed term by term. The continued fraction of
 *    `betaIncomplete` stops after 200 steps, too few for n of this size.
 */

import { lnGamma, normalQuantile, normalUpperTail } from './math-utils.js';

/** @typedef {'two-sided'|'greater'|'less'} Direction */

/** A tail sum ends once a term is below this share of the sum. */
const TERM_TOL = 1e-17;

/** Expected counts above this use the normal approximation; the two agree to about four digits there. */
const MAX_EXACT_MEAN = 1e8;

/** @param {number} alpha @param {Direction} direction */
const tailOf = (alpha, direction) => (direction === 'two-sided' ? alpha / 2 : alpha);

/**
 * Power of a z test.
 * @param {number} n
 * @param {number} effect signed difference under the alternative
 * @param {number} s0 standard deviation per unit under H0
 * @param {number} s1 standard deviation per unit under the alternative
 * @param {number} alpha
 * @param {Direction} direction
 * @returns {number}
 */
function normalPower(n, effect, s0, s1, alpha, direction) {
  const limit = -normalQuantile(tailOf(alpha, direction)) * s0;
  const shift = effect * Math.sqrt(n);
  const upper = direction === 'less' ? 0 : normalUpperTail((limit - shift) / s1);
  const lower = direction === 'greater' ? 0 : normalUpperTail((limit + shift) / s1);
  return Math.min(1, upper + lower);
}

/**
 * Power of the 1-proportion test, normal approximation.
 * @param {number} n sample size
 * @param {number} p0 proportion under H0
 * @param {number} p1 true proportion
 * @param {number} alpha
 * @param {Direction} direction
 * @returns {number} power (0–1)
 */
export function powerOneProportion(n, p0, p1, alpha, direction) {
  return normalPower(n, p1 - p0, Math.sqrt(p0 * (1 - p0)), Math.sqrt(p1 * (1 - p1)), alpha, direction);
}

/**
 * Power of the 2-proportion test (pooled under H0), normal approximation.
 * @param {number} n sample size per group
 * @param {number} p1 true proportion of group 1
 * @param {number} p2 true proportion of group 2
 * @param {number} alpha
 * @param {Direction} direction of p1 against p2
 * @returns {number} power (0–1)
 */
export function powerTwoProportions(n, p1, p2, alpha, direction) {
  const mean = (p1 + p2) / 2;
  return normalPower(n, p1 - p2, Math.sqrt(2 * mean * (1 - mean)), Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2)), alpha, direction);
}

/**
 * Power of the 1-sample Poisson rate test, normal approximation.
 * @param {number} n number of units
 * @param {number} rate0 rate per unit under H0
 * @param {number} rate1 true rate per unit
 * @param {number} alpha
 * @param {Direction} direction
 * @returns {number} power (0–1)
 */
export function powerOneRate(n, rate0, rate1, alpha, direction) {
  return normalPower(n, rate1 - rate0, Math.sqrt(rate0), Math.sqrt(rate1), alpha, direction);
}

/**
 * Power of the 2-sample Poisson rate test, normal approximation.
 * @param {number} n number of units per group
 * @param {number} rate1 true rate per unit of group 1
 * @param {number} rate2 true rate per unit of group 2
 * @param {number} alpha
 * @param {Direction} direction of rate1 against rate2
 * @returns {number} power (0–1)
 */
export function powerTwoRates(n, rate1, rate2, alpha, direction) {
  const s = Math.sqrt(rate1 + rate2);
  return normalPower(n, rate1 - rate2, s, s, alpha, direction);
}

/**
 * A distribution of counts.
 * @typedef {object} Counts
 * @property {number} mean
 * @property {number} max largest possible count
 * @property {(k: number) => number} pmf
 * @property {(k: number) => number} up pmf(k + 1) / pmf(k)
 */

/** @param {number} n @param {number} p @returns {Counts} */
const binomial = (n, p) => ({
  mean: n * p,
  max: n,
  pmf: (k) => Math.exp(lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1) + k * Math.log(p) + (n - k) * Math.log1p(-p)),
  up: (k) => ((n - k) * p) / ((k + 1) * (1 - p)),
});

/** @param {number} mu @returns {Counts} */
const poisson = (mu) => ({
  mean: mu,
  max: Infinity,
  pmf: (k) => Math.exp(k * Math.log(mu) - mu - lnGamma(k + 1)),
  up: (k) => mu / (k + 1),
});

/** P(X ≥ k) for k above the mean, summed upward. @param {Counts} d @param {number} k */
function sumUp(d, k) {
  let term = d.pmf(k);
  let sum = 0;
  for (let i = k; i <= d.max && term > sum * TERM_TOL; i++) {
    sum += term;
    term *= d.up(i);
  }
  return sum;
}

/** P(X ≤ k) for k below the mean, summed downward. @param {Counts} d @param {number} k */
function sumDown(d, k) {
  let term = d.pmf(k);
  let sum = 0;
  for (let i = k; i >= 0 && term > sum * TERM_TOL; i--) {
    sum += term;
    if (i > 0) term /= d.up(i - 1);
  }
  return sum;
}

/** P(X ≥ k). @param {Counts} d @param {number} k */
function atLeast(d, k) {
  if (k <= 0) return 1;
  if (k > d.max) return 0;
  return Math.min(1, Math.max(0, k > d.mean ? sumUp(d, k) : 1 - sumDown(d, k - 1)));
}

/** P(X ≤ k). @param {Counts} d @param {number} k */
function atMost(d, k) {
  if (k < 0) return 0;
  if (k >= d.max) return 1;
  return Math.min(1, Math.max(0, k <= d.mean ? sumDown(d, k) : 1 - sumUp(d, k + 1)));
}

/**
 * Power of the exact test: probability of its rejection region under the alternative.
 * @param {Counts} h0 @param {Counts} h1 @param {number} sd0 standard deviation under H0
 * @param {number} alpha @param {Direction} direction
 * @returns {number}
 */
function exactPower(h0, h1, sd0, alpha, direction) {
  const tail = tailOf(alpha, direction);
  const reach = -normalQuantile(tail) * sd0;
  let power = 0;
  if (direction !== 'less') {
    // Smallest count that rejects upward; the normal quantile is the first guess.
    let k = Math.max(0, Math.round(h0.mean + reach));
    while (atLeast(h0, k) >= tail) k++;
    while (atLeast(h0, k - 1) < tail) k--;
    power += atLeast(h1, k);
  }
  if (direction !== 'greater') {
    // Largest count that rejects downward; −1 when none does.
    let k = Math.max(-1, Math.round(h0.mean - reach));
    while (k >= 0 && atMost(h0, k) >= tail) k--;
    while (atMost(h0, k + 1) < tail) k++;
    power += atMost(h1, k);
  }
  return Math.min(1, power);
}

/**
 * Power of the exact binomial test of one proportion.
 * @param {number} n sample size
 * @param {number} p0 proportion under H0
 * @param {number} p1 true proportion
 * @param {number} alpha
 * @param {Direction} direction
 * @returns {number} power (0–1)
 */
export function exactPowerOneProportion(n, p0, p1, alpha, direction) {
  return exactPower(binomial(n, p0), binomial(n, p1), Math.sqrt(n * p0 * (1 - p0)), alpha, direction);
}

/**
 * Power of the exact Poisson test of one rate. Above 10⁸ expected events the
 * normal approximation takes over: summing counts of that size does not end.
 * @param {number} n number of units
 * @param {number} rate0 rate per unit under H0
 * @param {number} rate1 true rate per unit
 * @param {number} alpha
 * @param {Direction} direction
 * @returns {number} power (0–1)
 */
export function exactPowerOneRate(n, rate0, rate1, alpha, direction) {
  if (n * Math.max(rate0, rate1) > MAX_EXACT_MEAN) return powerOneRate(n, rate0, rate1, alpha, direction);
  return exactPower(poisson(n * rate0), poisson(n * rate1), Math.sqrt(n * rate0), alpha, direction);
}

/**
 * Smallest n whose power reaches the target, by bisection. Only for a power
 * that rises with n.
 * @param {number} targetPower
 * @param {(n: number) => number} powerFn
 * @param {number} min smallest n
 * @param {number} max largest n
 * @returns {number} the n found, or `max` when the target is out of reach
 */
export function findRequiredNMonotone(targetPower, powerFn, min, max) {
  if (powerFn(min) >= targetPower) return min;
  let lo = min;
  let hi = max;
  // lo never reaches the target; hi does, or is max.
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (powerFn(mid) >= targetPower) hi = mid; else lo = mid;
  }
  return hi;
}
