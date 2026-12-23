/**
 * D.Mike — Solution selection: criteria from a pairwise comparison.
 *
 * Pure. The comparison yields an order, not a ratio scale; the weights are a
 * starting point for the team, not a measurement.
 */
import { MIN_WEIGHT, MAX_WEIGHT } from './sensitivity.js';

/**
 * @typedef {object} CriteriaRow
 * @property {string} name
 * @property {string} path  origin in the VoC tree, tells equal names apart
 * @property {number} weight  suggested weight
 * @property {string|null} criterionId  the criterion that gets the weight, null for a new row
 * @property {number|null} oldWeight  its current weight, null for a new row
 * @property {'must'|null} blocked  `must` when the name belongs to a must criterion here
 */

/**
 * Map a score linearly onto the weight range.
 * @param {number} score @param {number} maxScore @returns {number} integer weight
 */
export function suggestWeight(score, maxScore) {
  if (maxScore <= 0) return MIN_WEIGHT;
  return Math.round(MIN_WEIGHT + ((MAX_WEIGHT - MIN_WEIGHT) * score) / maxScore);
}

/** @param {string} name @returns {string} name for comparing: trimmed, case ignored */
const norm = (name) => name.trim().toLocaleLowerCase();

/**
 * The rows on offer from one comparison. A name matches a criterion here only
 * if it is unique on both sides; otherwise it is a new row.
 * @param {{ criteria: ReadonlyArray<{ text: string, path: string }>, result: { scores: ReadonlyArray<number|null>, maxScore: number|null }|null }} comparison
 *   the `read()` form of a pairwise comparison
 * @param {ReadonlyArray<{ id: string, name: string, kind: string, weight: number }>} criteria the criteria here
 * @returns {CriteriaRow[]} empty while the comparison is unfinished
 */
export function criteriaRows(comparison, criteria) {
  const { result } = comparison;
  if (!result) return [];
  const names = comparison.criteria.map((c) => norm(c.text));
  return comparison.criteria.map(({ text, path }, i) => {
    const unique = names.filter((n) => n === names[i]).length === 1;
    const same = unique ? criteria.filter((c) => norm(c.name) === names[i]) : [];
    const weighted = same.filter((c) => c.kind !== 'must');
    const match = weighted.length === 1 ? weighted[0] : null;
    return {
      name: text.trim(),
      path,
      weight: suggestWeight(result.scores[i] ?? 0, result.maxScore ?? 0),
      criterionId: match?.id ?? null,
      oldWeight: match?.weight ?? null,
      blocked: weighted.length === 0 && same.length > 0 ? 'must' : null,
    };
  });
}
