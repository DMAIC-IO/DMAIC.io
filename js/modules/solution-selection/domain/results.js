/**
 * D.Mike — Solution selection: evaluation of the solutions.
 *
 * Pure. A failed must criterion excludes a solution, a missing rating makes it
 * incomplete; only the others get a rank. A missing rating never counts as 0.
 */
import { cellKey, pughKey } from './keys.js';

/** Highest score of the weighted sum. */
export const MAX_SCORE = 10;

/**
 * @typedef {{ id: string, kind: string, weight: number }} Criterion
 * @typedef {object} Matrix
 * @property {string} method
 * @property {ReadonlyArray<Criterion>} criteria
 * @property {ReadonlyArray<{ id: string }>} alternatives
 * @property {string|null} datumId
 * @property {Readonly<Record<string, string>>} mustChecks
 * @property {Readonly<Record<string, number>>} pughRatings
 * @property {Readonly<Record<string, number>>} scores
 */

/**
 * Counts of a solution in the Pugh matrix.
 *
 * @typedef {object} PughResult
 * @property {number} plus  criteria rated better than the reference
 * @property {number} same  criteria rated equal to the reference
 * @property {number} minus  criteria rated worse than the reference
 * @property {number} net  plus minus minus; the rank follows it
 * @property {number} weightedNet  the signs multiplied by the weights, summed
 */

/**
 * @typedef {object} WeightedResult
 * @property {number} sum  weight × score, summed; the rank follows it
 * @property {number} share  the sum as a share of the highest possible sum, 0 to 1
 */

/**
 * @typedef {object} Entry
 * @property {string} id  id of the solution
 * @property {'excluded'|'incomplete'|'ranked'} state
 * @property {string[]} failedIds  ids of the must criteria the solution fails
 * @property {number} missing  ratings still open for the active method
 * @property {number|null} rank  rank from 1, equal values share it; null without a rank
 * @property {PughResult|null} pugh  only with the Pugh matrix and only when ranked
 * @property {WeightedResult|null} weighted  only with the weighted sum and only when ranked
 */

/**
 * @typedef {object} Evaluation
 * @property {Entry[]} entries  one entry per solution, in display order
 * @property {string[]} leaderIds  ids of the leading solutions, several on a tie
 * @property {'noWeighted'|'tooFew'|'allExcluded'|'notEnoughRated'|null} reason  why there is no ranking
 * @property {number} incompleteCount  solutions with open ratings
 */

/**
 * The rating of a solution for a weighted criterion under the active method.
 * The reference compares with itself as equal.
 * @param {Matrix} m @param {string} alternativeId @param {string} criterionId
 * @returns {number|undefined} undefined when not rated yet
 */
function ratingOf(m, alternativeId, criterionId) {
  if (m.method === 'weighted') return m.scores[cellKey(alternativeId, criterionId)];
  if (alternativeId === m.datumId) return 0;
  return m.pughRatings[pughKey(m.datumId ?? '', alternativeId, criterionId)];
}

/**
 * @param {ReadonlyArray<Criterion>} weighted @param {number[]} signs @returns {PughResult}
 */
function pughOf(weighted, signs) {
  const count = (/** @type {number} */ v) => signs.filter((s) => s === v).length;
  const plus = count(1);
  const minus = count(-1);
  return { plus, same: count(0), minus, net: plus - minus, weightedNet: weighted.reduce((n, c, i) => n + c.weight * signs[i], 0) };
}

/**
 * @param {ReadonlyArray<Criterion>} weighted @param {number[]} scores @returns {WeightedResult}
 */
function weightedOf(weighted, scores) {
  const sum = weighted.reduce((n, c, i) => n + c.weight * scores[i], 0);
  return { sum, share: sum / (MAX_SCORE * weighted.reduce((n, c) => n + c.weight, 0)) };
}

/**
 * Why there is no ranking, else `null`.
 * @param {Matrix} m @param {ReadonlyArray<Entry>} entries @param {number} weightedCount
 * @returns {Evaluation['reason']}
 */
function reasonOf(m, entries, weightedCount) {
  if (weightedCount === 0) return 'noWeighted';
  if (m.alternatives.length < 2) return 'tooFew';
  const excluded = entries.filter((e) => e.state === 'excluded').length;
  if (excluded === entries.length) return 'allExcluded';
  const ranked = entries.filter((e) => e.state === 'ranked').length;
  const soleSurvivor = ranked === 1 && excluded === entries.length - 1;
  return ranked >= 2 || soleSurvivor ? null : 'notEnoughRated';
}

/**
 * Evaluate all solutions under the active method.
 * @param {Matrix} m @returns {Evaluation}
 */
export function evaluate(m) {
  const must = m.criteria.filter((c) => c.kind === 'must');
  const weighted = m.criteria.filter((c) => c.kind !== 'must');
  /** @type {Entry[]} */
  const entries = m.alternatives.map(({ id }) => {
    const checks = must.map((c) => m.mustChecks[cellKey(id, c.id)]);
    const ratings = weighted.map((c) => ratingOf(m, id, c.id));
    const failedIds = must.filter((c, i) => checks[i] === 'failed').map((c) => c.id);
    const missing = [...checks, ...ratings].filter((v) => v === undefined).length;
    const state = failedIds.length > 0 ? 'excluded' : missing > 0 ? 'incomplete' : 'ranked';
    const known = state === 'ranked' && weighted.length > 0 ? /** @type {number[]} */ (ratings) : null;
    return {
      id,
      state,
      failedIds,
      missing,
      rank: null,
      pugh: known && m.method === 'pugh' ? pughOf(weighted, known) : null,
      weighted: known && m.method === 'weighted' ? weightedOf(weighted, known) : null,
    };
  });
  const reason = reasonOf(m, entries, weighted.length);
  if (reason === null) {
    const value = (/** @type {Entry} */ e) => e.pugh?.net ?? e.weighted?.sum ?? 0;
    const values = entries.filter((e) => e.state === 'ranked').map(value);
    for (const e of entries) if (e.state === 'ranked') e.rank = 1 + values.filter((v) => v > value(e)).length;
  }
  return {
    entries,
    leaderIds: entries.filter((e) => e.rank === 1).map((e) => e.id),
    reason,
    incompleteCount: entries.filter((e) => e.state === 'incomplete').length,
  };
}
