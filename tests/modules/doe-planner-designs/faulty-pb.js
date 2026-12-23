/**
 * D.Mike — test helper: the Plackett-Burman designs of v0.4.0 to v2.11.0 for
 * 4 to 7 factors, as projects still hold them. Not a test file itself.
 */

/**
 * Eight runs from an alternating row, whose columns are correlated.
 * @param {number} k factors, 4 to 7
 * @returns {number[][]}
 */
export function faultyPB(k) {
  const runs = Array.from({ length: 7 }, (_, i) => Array.from({ length: k }, (_c, j) => (((i + j) % 7) % 2 === 0 ? 1 : -1)));
  runs.push(Array(k).fill(-1));
  return runs;
}
