/**
 * D.Mike — Process capability: does the evaluation fit the data?
 *
 * The check of the assumption behind the figures, a suggestion when normal
 * data are assumed but not found, and the reasons that rule an evaluation out.
 * Everything here depends on the values alone (and λ), never on the limits:
 * fits are remembered per series, so a new limit does not fit again. Pure.
 */
import { fitContinuous } from '../../../engines/distribution-fit-engine.js';
import { boxCox, estimateBoxCoxLambda, numericProblem } from '../../../engines/box-cox-engine.js';
import { andersonDarling } from '../../../engines/normality-test-engine.js';

/** @typedef {'normal'|'lognormal'|'weibull'|'exponential'|'gamma'|'boxcox'} Evaluation */
/** @typedef {'lognormal'|'weibull'|'exponential'|'gamma'|'boxcox'|'tryBoxcox'|'notPositive'|'limits'|'none'} Suggestion */
/**
 * @typedef {object} Check
 * @property {'anderson-darling'|'kolmogorov-smirnov'} test
 * @property {number|null} statistic
 * @property {number|null} p
 * @property {'ok'|'violated'|'notTestable'} status
 */

/** The distributions besides the normal one. */
export const DISTRIBUTIONS = Object.freeze(/** @type {const} */ (['lognormal', 'weibull', 'exponential', 'gamma']));
/** The values of `params.evaluation`, in the order of the select. */
export const EVALUATIONS = Object.freeze(/** @type {const} */ (['normal', ...DISTRIBUTIONS, 'boxcox']));

/** Significance limit of the check. */
export const ALPHA = 0.05;
/** Fewer values say nothing about normality. */
export const MIN_CHECK = 8;
/** Fewer values cannot be fitted. */
export const MIN_FIT = 5;
/** Above this, the suggestion does not search a λ: 121 sorts and tests per search. */
const MAX_TRIAL = 10000;
/** Series remembered: several instances and tiles take turns. */
const MAX_SERIES = 8;

/** @type {{ values: number[], memo: Map<string, any> }[]} most recent first */
const remembered = [];
let runs = 0;

/**
 * How many fits and λ searches have run. For tests and measurements only.
 * @returns {number}
 */
export function fitRuns() { return runs; }

/**
 * @template R
 * @param {number[]} values
 * @param {string} key
 * @param {() => R} compute
 * @returns {R}
 */
function remember(values, key, compute) {
  const at = remembered.findIndex((e) => e.values.length === values.length && e.values.every((v, i) => v === values[i]));
  const entry = at < 0 ? { values: [...values], memo: new Map() } : remembered.splice(at, 1)[0];
  remembered.unshift(entry);
  remembered.length = Math.min(remembered.length, MAX_SERIES);
  if (!entry.memo.has(key)) entry.memo.set(key, compute());
  return entry.memo.get(key);
}

/**
 * Whether the evaluation is a distribution other than the normal one.
 * @param {string|undefined} evaluation
 * @returns {boolean}
 */
export function isDistribution(evaluation) {
  return DISTRIBUTIONS.includes(/** @type {any} */ (evaluation));
}

/**
 * The fitted distribution, `null` if it cannot be fitted.
 * @param {number[]} values greater than 0
 * @param {string} id one of {@link DISTRIBUTIONS}
 * @returns {{ params: Record<string, number>, ks: { D: number, p: number } }|null}
 */
export function fitOf(values, id) {
  return remember(values, id, () => {
    runs += 1;
    const fit = fitContinuous(id, values);
    return fit && Object.values(fit.params).every(Number.isFinite) ? { params: fit.params, ks: fit.ks } : null;
  });
}

/**
 * The λ that is used: the entered one, else the estimate.
 * @param {number[]} values greater than 0
 * @param {number|null|undefined} entered
 * @returns {number}
 */
export function lambdaOf(values, entered) {
  if (typeof entered === 'number' && Number.isFinite(entered)) return entered;
  return remember(values, 'lambda', () => { runs += 1; return estimateBoxCoxLambda(values); });
}

/** @param {Check['test']} test @param {number} statistic @param {number} p @returns {Check} */
function judged(test, statistic, p) {
  if (!Number.isFinite(p) || !Number.isFinite(statistic)) return { test, statistic: null, p: null, status: 'notTestable' };
  return { test, statistic, p, status: p < ALPHA ? 'violated' : 'ok' };
}

/** @param {number[]} values @returns {Check} */
function normality(values) {
  const test = 'anderson-darling';
  if (values.length < MIN_CHECK) return { test, statistic: null, p: null, status: 'notTestable' };
  try {
    const r = andersonDarling(values);
    return judged(test, r.statistic, r.pValue);
  } catch {
    return { test, statistic: null, p: null, status: 'notTestable' };
  }
}

/**
 * Tests the assumption of an evaluation: normality of the values (after the
 * transformation for `boxcox`) or the fit of the chosen distribution.
 * @param {number[]} values
 * @param {string} evaluation
 * @param {number|null} lambda the λ in use, only for `boxcox`
 * @returns {Check}
 */
export function checkFit(values, evaluation, lambda) {
  if (isDistribution(evaluation)) {
    const fit = fitOf(values, evaluation);
    return judged('kolmogorov-smirnov', fit?.ks.D ?? NaN, fit?.ks.p ?? NaN);
  }
  if (evaluation !== 'boxcox') return remember(values, 'normality', () => normality(values));
  return remember(values, `boxcox ${lambda}`, () => normality(values.map((v) => boxCox(v, /** @type {number} */ (lambda)))));
}

/**
 * What to try for values that are not normally distributed.
 * @param {number[]} values
 * @param {{ lsl: number|null, usl: number|null }} limits
 * @returns {Suggestion}
 */
export function suggest(values, limits) {
  if (values.some((v) => v <= 0)) return 'notPositive';
  if (!limitsUsable(limits)) return 'limits';
  const fits = DISTRIBUTIONS.map((id) => ({ id, p: checkFit(values, id, null).p ?? 0 })).sort((a, b) => b.p - a.p);
  if (fits[0].p >= ALPHA) return fits[0].id;
  if (values.length > MAX_TRIAL) return 'tryBoxcox';
  return checkFit(values, 'boxcox', lambdaOf(values, null)).status === 'ok' ? 'boxcox' : 'none';
}

/**
 * Whether a limit is left to judge: those at or below 0 cannot be violated by positive values.
 * @param {{ lsl: number|null, usl: number|null }} limits
 * @returns {boolean}
 */
const limitsUsable = ({ lsl, usl }) => (usl === null ? lsl !== null && lsl > 0 : usl > 0);

/**
 * Why an evaluation other than `normal` cannot be applied, `null` if it can.
 * @param {number[]} values not all equal
 * @param {{ evaluation: string, lsl: number|null, usl: number|null, boxcoxLambda: number|null }} params
 * @returns {{ key: string, params: Record<string, any> }|null}
 */
export function applicability(values, { evaluation, lsl, usl, boxcoxLambda }) {
  const count = values.filter((v) => v <= 0).length;
  if (count) return { key: 'errNotPositive', params: { count } };
  if (values.length < MIN_FIT) return { key: 'errTooFewForEvaluation', params: { n: values.length } };
  if (!limitsUsable({ lsl, usl })) return { key: 'errLimitNotPositive', params: {} };
  if (evaluation !== 'boxcox') return fitOf(values, evaluation) ? null : { key: 'errFitFailed', params: {} };

  const lambda = lambdaOf(values, boxcoxLambda);
  const problem = numericProblem(values, values.map((v) => boxCox(v, lambda)));
  if (problem) return { key: problem, params: {} };
  const low = lsl !== null && lsl > 0 ? boxCox(lsl, lambda) : null;
  const high = usl === null ? null : boxCox(usl, lambda);
  if ([low, high].some((v) => v !== null && !Number.isFinite(v))) return { key: 'errOverflow', params: {} };
  return low !== null && high !== null && high <= low ? { key: 'errPrecision', params: {} } : null;
}
