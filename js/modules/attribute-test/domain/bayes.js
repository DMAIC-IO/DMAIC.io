/**
 * D.Mike — Attribute test: the Bayes view of one and two proportions or
 * Poisson rates (domain/bayes.js)
 *
 * Beta-binomial for proportions, gamma-Poisson for rates, each with three fixed
 * priors. Two samples get the same prior and independent posteriors. Pure, no i18n.
 */
import {
  betaPosterior, betaDifference, gammaPosterior, gammaDifference, priorsAgree,
} from '../../../engines/bayes-conjugate-engine.js';

/** @typedef {'uniform'|'jeffreys'|'sceptical'} PriorName */

/** The priors in the order of the view. @type {readonly PriorName[]} */
export const PRIORS = Object.freeze(['uniform', 'jeffreys', 'sceptical']);

/** The test types with a Bayes view. @type {readonly string[]} */
export const BAYES_KINDS = Object.freeze(['one', 'two', 'rate1', 'rate2']);

/** Trials the sceptical prior of a proportion is worth. */
const SCEPTICAL_WEIGHT = 10;

/**
 * The posterior under one prior.
 * @typedef {object} BayesRow
 * @property {'uniform'|'jeffreys'|'sceptical'} prior
 * @property {number} priorA
 * @property {number} priorB
 * @property {number} mean
 * @property {number} lower
 * @property {number} upper
 * @property {number} pGreater
 * @property {number} pLess
 */

/**
 * The posterior distribution of one proportion (beta) or one rate (gamma, b as rate).
 * @typedef {object} BayesGroup
 * @property {string} name
 * @property {number} a
 * @property {number} b
 * @property {number} mean
 * @property {number} lower
 * @property {number} upper
 */

/**
 * The Bayes view as numbers; proportions as fractions, rates per unit of exposure.
 * @typedef {object} BayesResult
 * @property {'off'|'unavailable'|'insufficient'|'ok'} status
 * @property {'uniform'|'jeffreys'|'sceptical'|null} prior
 * @property {number|null} reference
 * @property {number|null} level
 * @property {number|null} mean
 * @property {number|null} lower
 * @property {number|null} upper
 * @property {number|null} pGreater
 * @property {number|null} pLess
 * @property {number|null} priorA
 * @property {number|null} priorB
 * @property {boolean|null} priorsAgree
 * @property {BayesGroup[]} groups
 * @property {BayesRow[]} sensitivity
 */

/** @type {Readonly<Omit<BayesResult, 'status'|'groups'|'sensitivity'>>} */
const EMPTY = Object.freeze({
  prior: null, reference: null, level: null, mean: null, lower: null, upper: null,
  pGreater: null, pLess: null, priorA: null, priorB: null, priorsAgree: null,
});

/** @param {BayesResult['status']} status @returns {BayesResult} */
const without = (status) => ({ status, ...EMPTY, groups: [], sensitivity: [] });

/** @param {string} kind @returns {boolean} the parameter is a Poisson rate */
export const isRate = (kind) => kind === 'rate1' || kind === 'rate2';

/** The value the result is read against. @param {any} norm @returns {number} */
function referenceOf(norm) {
  if (norm.kind === 'one') return norm.p0;
  if (norm.kind === 'rate1') return norm.lambda0;
  return norm.kind === 'rate2' ? norm.diff0 : 0;
}

/**
 * Shapes of a prior; the sceptical one is centred on the hypothesized
 * value or on the common share or rate of both samples. For a rate it is worth
 * one event and has its median there. b = 0 is the flat or Jeffreys prior
 * on a rate: any other b would make the result depend on the unit.
 * @param {PriorName} prior @param {any} norm normalized counts
 * @returns {{ a: number, b: number }}
 */
function priorShapes(prior, norm) {
  const rate = isRate(norm.kind);
  if (prior === 'uniform') return { a: 1, b: rate ? 0 : 1 };
  if (prior === 'jeffreys') return { a: 0.5, b: rate ? 0 : 0.5 };
  if (rate) return { a: 1, b: Math.LN2 / (norm.kind === 'rate1' ? norm.lambda0 : (norm.x1 + norm.x2 + 1) / (norm.t1 + norm.t2)) };
  const centre = norm.kind === 'one' ? norm.p0 : (norm.x1 + norm.x2 + 1) / (norm.n1 + norm.n2 + 2);
  return { a: SCEPTICAL_WEIGHT * centre, b: SCEPTICAL_WEIGHT * (1 - centre) };
}

/**
 * The posterior under one prior, with the distribution of each parameter.
 * @param {PriorName} prior @param {any} norm @param {number} level
 * @returns {{ row: BayesRow, groups: BayesGroup[] }}
 */
function under(prior, norm, level) {
  const { a, b } = priorShapes(prior, norm);
  const reference = referenceOf(norm);
  const posterior = isRate(norm.kind) ? gammaPosterior : betaPosterior;
  const post = (/** @type {number} */ x, /** @type {number} */ n) => posterior({ x, n, a, b, level, reference });
  const group = (/** @type {string} */ name, /** @type {ReturnType<typeof post>} */ p) => (
    { name, a: p.a, b: p.b, mean: p.mean, lower: p.lower, upper: p.upper });
  const row = (/** @type {import('../../../engines/bayes-conjugate-engine.js').Posterior} */ r) => (
    { prior, priorA: a, priorB: b, mean: r.mean, lower: r.lower, upper: r.upper, pGreater: r.pGreater, pLess: r.pLess });
  if (norm.kind === 'one' || norm.kind === 'rate1') {
    const p = post(norm.x, norm.kind === 'one' ? norm.n : norm.t);
    return { row: row(p), groups: [group('', p)] };
  }
  const names = norm.groups ?? ['1', '2'];
  const rate = norm.kind === 'rate2';
  const [p1, p2] = rate ? [post(norm.x1, norm.t1), post(norm.x2, norm.t2)] : [post(norm.x1, norm.n1), post(norm.x2, norm.n2)];
  const difference = rate ? gammaDifference(p1, p2, level, reference) : betaDifference(p1, p2, level);
  return { row: row(difference), groups: [group(String(names[0]), p1), group(String(names[1]), p2)] };
}

/**
 * Results of all priors per analysis: every reader of one state computes once.
 * The analysis itself is rebuilt when the counts or α change.
 * @type {WeakMap<object, ReturnType<typeof under>[]>}
 */
const computed = new WeakMap();

/**
 * The Bayes view of a state. Offered for one and two proportions or Poisson rates.
 * @param {{ bayesView: boolean, bayesPrior: PriorName, testKind: string, alpha: number }} m
 * @param {import('./analyze.js').Analysis|null} analysis the test on the same state; null while switched off
 * @returns {BayesResult}
 */
export function analyzeBayes(m, analysis) {
  if (!m.bayesView || !analysis) return without('off');
  if (!BAYES_KINDS.includes(m.testKind)) return without('unavailable');
  if (analysis.status !== 'ok') return without('insufficient');
  const level = 1 - m.alpha;
  let all = computed.get(analysis);
  if (!all) {
    all = PRIORS.map((prior) => under(prior, analysis.norm, level));
    computed.set(analysis, all);
  }
  const chosen = all[PRIORS.indexOf(m.bayesPrior)];
  const reference = referenceOf(analysis.norm);
  const rows = all.map((r) => r.row);
  return {
    status: 'ok', ...chosen.row, reference, level, priorsAgree: priorsAgree(rows, reference),
    groups: chosen.groups.map((g) => ({ ...g })), sensitivity: rows.map((r) => ({ ...r })),
  };
}
