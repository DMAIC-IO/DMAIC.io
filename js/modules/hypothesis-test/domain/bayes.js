/**
 * D.Mike — Hypothesis test: the Bayes view of the mean tests (domain/bayes.js)
 *
 * Normal-normal model on the effect: the estimate has a known standard error,
 * the prior is centred on the reference. The spread of the sample stands in for
 * σ unless the user enters σ. Pure, no i18n.
 */
import { normalPosterior, priorsAgree } from '../../../engines/bayes-conjugate-engine.js';
import { pairDifferences } from '../../../engines/hypothesis-test-engine.js';
import { descriptiveStats } from '../../../engines/normality-test-engine.js';
import { normalQuantilePrecise } from '../../../engines/normal-precise.js';
import { tInv } from '../../../engines/math-utils.js';

/**
 * Standard deviation of the prior as a multiple of the spread of the values.
 * @type {Readonly<Record<'sceptical'|'weak'|'wide', number>>}
 */
export const PRIOR_SCALES = Object.freeze({ sceptical: 0.5, weak: 1, wide: 10 });

/**
 * The posterior under one prior.
 * @typedef {object} BayesRow
 * @property {'sceptical'|'weak'|'wide'} prior
 * @property {number} priorSd
 * @property {number} mean
 * @property {number} lower
 * @property {number} upper
 * @property {number} pGreater
 * @property {number} pLess
 */

/**
 * The Bayes view as numbers.
 * @typedef {object} BayesResult
 * @property {'off'|'unavailable'|'insufficient'|'ok'} status
 * @property {'sceptical'|'weak'|'wide'|null} prior
 * @property {number|null} reference
 * @property {number|null} estimate
 * @property {number|null} standardError
 * @property {number|null} level
 * @property {number|null} mean
 * @property {number|null} sd
 * @property {number|null} lower
 * @property {number|null} upper
 * @property {number|null} pGreater
 * @property {number|null} pLess
 * @property {number|null} priorSd
 * @property {number|null} tWidening
 * @property {boolean|null} priorsAgree
 * @property {BayesRow[]} sensitivity
 */

/**
 * @typedef {object} BayesInput
 * @property {boolean} on
 * @property {string} category
 * @property {string} testType
 * @property {boolean} equalVariances
 * @property {number} alpha
 * @property {number|null} target  resolved target value (one sample, paired)
 * @property {'sceptical'|'weak'|'wide'} prior
 * @property {number|null} sigma  known spread; null: the sample's
 * @property {{ values: Array<number|null>|null }[]|null} samples  null while the test has no result
 */

/** @type {Readonly<Omit<BayesResult, 'status'|'sensitivity'>>} */
const EMPTY = Object.freeze({
  prior: null, reference: null, estimate: null, standardError: null, level: null, mean: null, sd: null,
  lower: null, upper: null, pGreater: null, pLess: null, priorSd: null, tWidening: null, priorsAgree: null,
});

/** @param {BayesResult['status']} status @returns {BayesResult} */
const without = (status) => ({ status, ...EMPTY, sensitivity: [] });

/**
 * Estimate, standard error, the spread the prior scales with, and the degrees
 * of freedom of the t-test on the same data.
 * @param {BayesInput} input
 * @returns {{ estimate: number, se: number, spread: number, df: number }}
 */
function likelihood({ testType, equalVariances, sigma, samples }) {
  const values = (samples ?? []).map((s) => /** @type {number[]} */ (s.values ?? []));
  if (testType !== 'two') {
    const { n, mean, stdDev } = descriptiveStats(testType === 'paired' ? pairDifferences(values[0], values[1]).d : values[0]);
    const spread = sigma ?? stdDev;
    return { estimate: mean, se: spread / Math.sqrt(n), spread, df: n - 1 };
  }
  const [a, b] = values.map((v) => descriptiveStats(v));
  const pooledDf = a.n + b.n - 2;
  const spread = sigma ?? Math.sqrt(((a.n - 1) * a.variance + (b.n - 1) * b.variance) / pooledDf);
  const estimate = a.mean - b.mean;
  if (sigma !== null || equalVariances) return { estimate, se: spread * Math.sqrt(1 / a.n + 1 / b.n), spread, df: pooledDf };
  const [va, vb] = [a.variance / a.n, b.variance / b.n];
  return { estimate, se: Math.sqrt(va + vb), spread, df: (va + vb) ** 2 / (va ** 2 / (a.n - 1) + vb ** 2 / (b.n - 1)) };
}

/**
 * The Bayes view for the settings. Offered for one, two and paired means.
 * @param {BayesInput} input
 * @returns {BayesResult}
 */
export function analyzeBayes(input) {
  if (!input.on) return without('off');
  if (input.category !== 'mean' || input.testType === 'k') return without('unavailable');
  if (!input.samples) return without('insufficient');
  const { estimate, se, spread, df } = likelihood(input);
  if (!(se > 0)) return without('insufficient');
  const reference = input.testType === 'two' ? 0 : input.target ?? 0;
  const level = 1 - input.alpha;
  /** Posterior of the parameter itself: the effect moved back by the reference. @param {'sceptical'|'weak'|'wide'} prior */
  const under = (prior) => {
    const priorSd = PRIOR_SCALES[prior] * spread;
    const { mean, sd, lower, upper, pGreater, pLess } = normalPosterior({ estimate: estimate - reference, se, tau: priorSd, level });
    return { prior, priorSd, mean: mean + reference, sd, lower: lower + reference, upper: upper + reference, pGreater, pLess };
  };
  const rows = /** @type {('sceptical'|'weak'|'wide')[]} */ (Object.keys(PRIOR_SCALES)).map(under);
  const chosen = /** @type {ReturnType<typeof under>} */ (rows.find((r) => r.prior === input.prior));
  const upperTail = 1 - input.alpha / 2;
  return {
    status: 'ok', ...chosen, reference, estimate, standardError: se, level,
    tWidening: input.sigma === null ? tInv(upperTail, df) / normalQuantilePrecise(upperTail) - 1 : null,
    priorsAgree: priorsAgree(rows, reference),
    sensitivity: rows.map(({ sd: _sd, ...row }) => row),
  };
}
