/**
 * D.Mike — Power of designed comparisons of means: one-way ANOVA and
 * two-level factorial designs, both from the exact noncentral F distribution
 * (as in Minitab). Pure functions, no DOM.
 */
import { fQuantile, noncentralFCDF } from './math-utils.js';

/**
 * Largest noncentrality evaluated. Power only grows with λ and is 1 long
 * before this for any usable design; the series behind the noncentral F
 * would take ever longer.
 */
const LAMBDA_MAX = 1e5;

/**
 * @typedef {object} FactorialDesign
 * @property {number} factors number of factors k
 * @property {number} fraction p of the fraction 1/2^p; 0 for the full design
 * @property {'full'|'main'} terms model with all terms of the base design, or main effects only
 */

/**
 * Upper tail beyond the critical F value.
 * @param {number} df1 @param {number} df2 @param {number} lambda @param {number} alpha
 * @returns {number}
 */
function powerF(df1, df2, lambda, alpha) {
  if (!(df2 > 0)) return 0;
  return 1 - noncentralFCDF(fQuantile(1 - alpha, df1, df2), df1, df2, Math.min(lambda, LAMBDA_MAX));
}

/**
 * Power of a one-way ANOVA with equal groups. `delta` is the largest
 * difference between two group means; the other means lie halfway between, the
 * arrangement that is hardest to detect: λ = n·delta² / (2·sigma²).
 * @param {number} n observations per group
 * @param {number} groups number of groups
 * @param {number} delta @param {number} sigma @param {number} alpha
 * @returns {number}
 */
export function powerOneWayAnova(n, groups, delta, sigma, alpha) {
  return powerF(groups - 1, groups * (n - 1), n * (delta / sigma) ** 2 / 2, alpha);
}

/**
 * Runs of one replicate and number of model terms without the intercept;
 * `null` when the fraction leaves too few runs to estimate every main effect.
 * @param {FactorialDesign} design
 * @returns {{ runs: number, modelTerms: number }|null}
 */
export function factorialDesign({ factors, fraction, terms }) {
  const runs = 2 ** (factors - fraction);
  if (runs < factors + 1) return null;
  return { runs, modelTerms: terms === 'main' ? factors : runs - 1 };
}

/**
 * Power to detect one effect of size `delta` (difference between the mean at
 * the high and at the low level) in a two-level factorial design:
 * λ = N·(delta/sigma)² / 4 with N runs in total. Without degrees of freedom
 * for the error the power is 0.
 * @param {number} replicates
 * @param {FactorialDesign} design
 * @param {number} delta @param {number} sigma @param {number} alpha
 * @returns {number}
 */
export function powerFactorial(replicates, design, delta, sigma, alpha) {
  const d = factorialDesign(design);
  if (!d) return 0;
  const total = replicates * d.runs;
  return powerF(1, total - 1 - d.modelTerms, total * (delta / sigma) ** 2 / 4, alpha);
}
