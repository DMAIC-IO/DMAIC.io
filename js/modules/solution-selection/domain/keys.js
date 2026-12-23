/**
 * D.Mike — Solution selection: keys of the rating maps.
 *
 * Ids never contain a colon (invariant `uniqueIds` of the model).
 */

/**
 * Key of a score or must check.
 * @param {string} alternativeId @param {string} criterionId @returns {string}
 */
export function cellKey(alternativeId, criterionId) {
  return `${alternativeId}:${criterionId}`;
}

/**
 * Key of a Pugh rating. The reference is part of it: a rating only says how a
 * solution compares with that one reference.
 * @param {string} datumId @param {string} alternativeId @param {string} criterionId @returns {string}
 */
export function pughKey(datumId, alternativeId, criterionId) {
  return `${datumId}:${alternativeId}:${criterionId}`;
}

/**
 * Key of the concept a solution was taken from.
 * @param {{ instanceId: string, conceptId: string }} origin @returns {string}
 */
export function originKey(origin) {
  return `${origin.instanceId}:${origin.conceptId}`;
}
