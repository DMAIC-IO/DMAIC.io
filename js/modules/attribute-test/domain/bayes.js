/**
 * D.Mike — Attribute test: the Bayes view of one and two proportions
 * (domain/bayes.js)
 *
 * Beta-binomial model with three fixed priors. Two proportions get the same
 * prior and independent posteriors. Pure, no i18n.
 */
import { betaPosterior, betaDifference, priorsAgree } from '../../../engines/bayes-conjugate-engine.js';

/** @typedef {'uniform'|'jeffreys'|'sceptical'} PriorName */

/** The priors in the order of the view. @type {readonly PriorName[]} */
export const PRIORS = Object.freeze(['uniform', 'jeffreys', 'sceptical']);

/** Trials the sceptical prior is worth. */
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
 * The posterior beta distribution of one proportion.
 * @typedef {object} BayesGroup
 * @property {string} name
 * @property {number} a
 * @property {number} b
 * @property {number} mean
 * @property {number} lower
 * @property {number} upper
 */

/**
 * The Bayes view as numbers; proportions as fractions.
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

/**
 * Shapes of a prior; the sceptical one is centred on the hypothesized
 * proportion or on the common share of both samples.
 * @param {PriorName} prior @param {any} norm normalized counts
 * @returns {{ a: number, b: number }}
 */
function priorShapes(prior, norm) {
  if (prior === 'uniform') return { a: 1, b: 1 };
  if (prior === 'jeffreys') return { a: 0.5, b: 0.5 };
  const centre = norm.kind === 'one' ? norm.p0 : (norm.x1 + norm.x2 + 1) / (norm.n1 + norm.n2 + 2);
  return { a: SCEPTICAL_WEIGHT * centre, b: SCEPTICAL_WEIGHT * (1 - centre) };
}

/**
 * The posterior under one prior, with the distribution of each proportion.
 * @param {PriorName} prior @param {any} norm @param {number} level
 * @returns {{ row: BayesRow, groups: BayesGroup[] }}
 */
function under(prior, norm, level) {
  const { a, b } = priorShapes(prior, norm);
  const group = (/** @type {string} */ name, /** @type {import('../../../engines/bayes-conjugate-engine.js').BetaPosterior} */ p) => (
    { name, a: p.a, b: p.b, mean: p.mean, lower: p.lower, upper: p.upper });
  const post = (/** @type {number} */ x, /** @type {number} */ n) => betaPosterior({ x, n, a, b, level, reference: norm.p0 });
  const row = (/** @type {import('../../../engines/bayes-conjugate-engine.js').Posterior} */ r) => (
    { prior, priorA: a, priorB: b, mean: r.mean, lower: r.lower, upper: r.upper, pGreater: r.pGreater, pLess: r.pLess });
  if (norm.kind === 'one') {
    const p = post(norm.x, norm.n);
    return { row: row(p), groups: [group('', p)] };
  }
  const [p1, p2] = [post(norm.x1, norm.n1), post(norm.x2, norm.n2)];
  const names = norm.groups ?? ['1', '2'];
  return { row: row(betaDifference(p1, p2, level)), groups: [group(String(names[0]), p1), group(String(names[1]), p2)] };
}

/**
 * Results of all priors per analysis: every reader of one state computes once.
 * The analysis itself is rebuilt when the counts or α change.
 * @type {WeakMap<object, ReturnType<typeof under>[]>}
 */
const computed = new WeakMap();

/**
 * The Bayes view of a state. Offered for one and two proportions.
 * @param {{ bayesView: boolean, bayesPrior: PriorName, testKind: string, alpha: number }} m
 * @param {import('./analyze.js').Analysis|null} analysis the test on the same state; null while switched off
 * @returns {BayesResult}
 */
export function analyzeBayes(m, analysis) {
  if (!m.bayesView || !analysis) return without('off');
  if (m.testKind !== 'one' && m.testKind !== 'two') return without('unavailable');
  if (analysis.status !== 'ok') return without('insufficient');
  const level = 1 - m.alpha;
  let all = computed.get(analysis);
  if (!all) {
    all = PRIORS.map((prior) => under(prior, analysis.norm, level));
    computed.set(analysis, all);
  }
  const chosen = all[PRIORS.indexOf(m.bayesPrior)];
  const reference = m.testKind === 'one' ? analysis.norm.p0 : 0;
  const rows = all.map((r) => r.row);
  return {
    status: 'ok', ...chosen.row, reference, level, priorsAgree: priorsAgree(rows, reference),
    groups: chosen.groups.map((g) => ({ ...g })), sensitivity: rows.map((r) => ({ ...r })),
  };
}
