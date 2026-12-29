/**
 * D.Mike — Attribute capability: the Bayes view (domain/bayes.js)
 *
 * Beta-binomial for the share defective, gamma-Poisson for defects per unit,
 * each with fixed priors. Pure, no i18n.
 */
import {
  betaPosterior, betaUpperLimit, gammaPosterior, gammaUpperLimit, priorsAgree,
} from '../../../engines/bayes-conjugate-engine.js';
import { targetRate } from './analyze.js';

/** @typedef {'uniform'|'jeffreys'|'evenOdds'} PriorName */
/** @typedef {'defectives'|'defects'} Kind */

/** The priors in the order of the view. @type {readonly PriorName[]} */
export const PRIORS = Object.freeze(['uniform', 'jeffreys', 'evenOdds']);

/**
 * The posterior under one prior.
 * @typedef {object} BayesRow
 * @property {'uniform'|'jeffreys'|'evenOdds'} prior
 * @property {number} priorA
 * @property {number} priorB
 * @property {number} mean
 * @property {number} lower
 * @property {number} upper
 * @property {number} limit
 * @property {number|null} pMet
 */

/**
 * The Bayes view as numbers; rates as shares (0 to 1) or defects per unit.
 * @typedef {object} BayesResult
 * @property {'off'|'insufficient'|'targetMissing'|'ok'} status
 * @property {'uniform'|'jeffreys'|'evenOdds'|null} prior
 * @property {number|null} reference
 * @property {number|null} level
 * @property {number|null} mean
 * @property {number|null} lower
 * @property {number|null} upper
 * @property {number|null} limit
 * @property {number|null} yieldAtLeast
 * @property {number|null} pMet
 * @property {number|null} pMissed
 * @property {number|null} priorA
 * @property {number|null} priorB
 * @property {number|null} a
 * @property {number|null} b
 * @property {boolean|null} priorsAgree
 * @property {BayesRow[]} sensitivity
 */

/** @type {Readonly<Omit<BayesResult, 'status'|'sensitivity'>>} */
const EMPTY = Object.freeze({
  prior: null, reference: null, level: null, mean: null, lower: null, upper: null, limit: null, yieldAtLeast: null,
  pMet: null, pMissed: null, priorA: null, priorB: null, a: null, b: null, priorsAgree: null,
});

/** @param {BayesResult['status']} status @returns {BayesResult} */
const without = (status) => ({ status, ...EMPTY, sensitivity: [] });

/**
 * Shapes of a prior; `null` for even odds without a target inside the range of
 * the rate. Even odds put the median of the prior on the target.
 * @param {PriorName} prior @param {Kind} kind @param {number|null} target
 * @returns {{ a: number, b: number }|null}
 */
function priorShapes(prior, kind, target) {
  const share = kind === 'defectives';
  if (prior === 'uniform') return { a: 1, b: share ? 1 : 0 };
  if (prior === 'jeffreys') return { a: 0.5, b: share ? 0.5 : 0 };
  if (target === null || target <= 0 || (share && target >= 1)) return null;
  return { a: 1, b: Math.LN2 / (share ? -Math.log1p(-target) : target) };
}

/**
 * The posterior under one prior.
 * @param {PriorName} prior @param {Kind} kind @param {{ count: number, units: number }} data
 * @param {number|null} target @param {number} level
 */
function under(prior, kind, { count, units }, target, level) {
  const shapes = priorShapes(prior, kind, target);
  if (!shapes) return null;
  const [posterior, upperLimit] = kind === 'defectives' ? [betaPosterior, betaUpperLimit] : [gammaPosterior, gammaUpperLimit];
  const p = posterior({ x: count, n: units, ...shapes, level, reference: target ?? 0 });
  return { prior, shapes, p, limit: upperLimit(p, level) };
}

/**
 * The Bayes view of a state.
 * @param {any} m the model
 * @param {import('./model.js').Analysis|null} analysis the figures of the same state; null while switched off
 * @returns {BayesResult}
 */
export function analyzeBayes(m, analysis) {
  if (!m.bayesView) return without('off');
  const data = analysis?.result;
  if (!data) return without('insufficient');
  const level = m.confidence / 100;
  const target = targetRate(m);
  const all = PRIORS.flatMap((prior) => under(prior, m.kind, data, target, level) ?? []);
  const chosen = all.find((r) => r.prior === m.bayesPrior);
  if (!chosen) return without('targetMissing');
  const { p, limit, shapes } = chosen;
  return {
    status: 'ok', prior: chosen.prior, reference: target, level,
    mean: p.mean, lower: p.lower, upper: p.upper, limit,
    yieldAtLeast: m.kind === 'defectives' ? 1 - limit : Math.exp(-limit),
    pMet: target === null ? null : p.pLess, pMissed: target === null ? null : p.pGreater,
    priorA: shapes.a, priorB: shapes.b, a: p.a, b: p.b,
    priorsAgree: target === null ? null : priorsAgree(all.map((r) => r.p), target),
    sensitivity: all.map((r) => ({
      prior: r.prior, priorA: r.shapes.a, priorB: r.shapes.b, mean: r.p.mean, lower: r.p.lower, upper: r.p.upper,
      limit: r.limit, pMet: target === null ? null : r.p.pLess,
    })),
  };
}
