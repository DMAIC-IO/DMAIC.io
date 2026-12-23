/**
 * D.Mike — Solution selection: does the leader depend on a single weight?
 *
 * Pure and exact: every integer weight is tried for one criterion at a time
 * while all other weights stay.
 */
import { evaluate } from './results.js';

/** Range of a weight. */
export const MIN_WEIGHT = 1;
export const MAX_WEIGHT = 10;

/**
 * @typedef {object} Flip
 * @property {number} weight  nearest weight at which other solutions lead
 * @property {string[]} leaderIds  ids of the solutions leading there
 */

/**
 * @typedef {object} SensitivityRow
 * @property {string} criterionId
 * @property {number} weight  the current weight
 * @property {Flip|null} lower  nearest change below the current weight
 * @property {Flip|null} higher  nearest change above the current weight
 */

/**
 * For each weighted criterion the nearest lower and higher weight that changes
 * the set of leading solutions.
 * @param {import('./results.js').Matrix} m
 * @returns {SensitivityRow[]|null} null without the weighted sum or with fewer than two ranked solutions
 */
export function sensitivity(m) {
  if (m.method !== 'weighted') return null;
  const now = evaluate(m);
  if (now.reason !== null || now.entries.filter((e) => e.state === 'ranked').length < 2) return null;
  const current = now.leaderIds.join(':');
  // Named one by one: the fields of a model are getters, which a spread leaves out.
  const { method, alternatives, datumId, mustChecks, pughRatings, scores } = m;
  return m.criteria.filter((c) => c.kind !== 'must').map((criterion) => {
    /** @param {1|-1} step @returns {Flip|null} */
    const flip = (step) => {
      for (let weight = criterion.weight + step; weight >= MIN_WEIGHT && weight <= MAX_WEIGHT; weight += step) {
        const criteria = m.criteria.map((c) => ({ id: c.id, kind: c.kind, weight: c.id === criterion.id ? weight : c.weight }));
        const { leaderIds } = evaluate({ method, criteria, alternatives, datumId, mustChecks, pughRatings, scores });
        if (leaderIds.join(':') !== current) return { weight, leaderIds };
      }
      return null;
    };
    return { criterionId: criterion.id, weight: criterion.weight, lower: flip(-1), higher: flip(1) };
  });
}
