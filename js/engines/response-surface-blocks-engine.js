/**
 * D.Mike — Response Surface Blocks Engine (response-surface-blocks-engine.js)
 *
 * Splits a central composite or a Box-Behnken design into orthogonal blocks:
 * differences between the blocks then do not change any coefficient of the
 * quadratic model. After Box and Hunter (1957) that takes two conditions.
 * Every block is a first-order orthogonal design, and the sum of squares of
 * every factor in a block is proportional to the runs of the block.
 *
 * Center points belong to the second condition, so every block has the same
 * number of them. In a central composite design the condition also fixes the
 * axial distance.
 *
 * No DOM, no state — all functions are stateless and testable.
 */
import { splitReplicate } from './block-confounding-engine.js';

/**
 * A replicate in orthogonal blocks, without its center points.
 * @typedef {object} SurfaceSplit
 * @property {number[]} blockOf - block (0, 1, …) of each run; the star points are the last block
 * @property {number[][]} confounded - interactions of three and more factors lost to the blocks, as factor indices
 */

/**
 * The axial distance at which cube and star blocks are orthogonal.
 * @param {number} k - number of factors
 * @param {number} blocks - blocks of the replicate: those of the cube and one with the star points
 * @param {number} centerPoints - center points in every block
 * @returns {number}
 */
export function orthogonalAlpha(k, blocks, centerPoints) {
  const cube = 2 ** k;
  return Math.sqrt((cube * (2 * k + centerPoints)) / (2 * (cube + (blocks - 1) * centerPoints)));
}

/**
 * The blocks of a central composite design: the cube whole or in 2, 4, …
 * blocks, and the star points. A split of the cube that gives up a two-factor
 * interaction is none, because the quadratic model holds them all.
 * @param {number[][]} cube - full factorial, levels ±1
 * @param {number} blocks - blocks of the replicate
 * @returns {SurfaceSplit|null} null when the design has no such blocks
 */
export function centralCompositeBlocks(cube, blocks) {
  if (!Number.isInteger(blocks) || blocks < 2) return null;
  const split = blocks === 2 ? { blockOf: cube.map(() => 0), confounded: [] } : splitReplicate(cube, blocks - 1);
  if (!split || split.confounded.some((word) => word.length < 3)) return null;
  return { blockOf: [...split.blockOf, ...new Array(2 * cube[0].length).fill(blocks - 1)], confounded: split.confounded };
}

/**
 * The blocks of a Box-Behnken design in which every pair of factors is varied
 * once: in each block every factor occurs equally often. With an even number of
 * factors every block pairs them all off (a round robin), with 5 and 7 the pairs
 * of a block form a ring through all factors.
 * @param {number[][]} pairs - pairs of factors varied together, four runs each
 * @param {number} k - number of factors
 * @param {number} blocks - blocks of the replicate
 * @returns {SurfaceSplit|null} null when the design has no such blocks
 */
export function boxBehnkenBlocks(pairs, k, blocks) {
  if (k < 4 || k > 7 || blocks !== boxBehnkenBlockCount(k)) return null;
  const blockOfPair = (/** @type {number} */ i, /** @type {number} */ j) => {
    if (k % 2 === 1) return Math.min(j - i, k - (j - i)) - 1;
    return (j === k - 1 ? 2 * i : i + j) % (k - 1);
  };
  return { blockOf: pairs.flatMap(([i, j]) => new Array(4).fill(blockOfPair(Math.min(i, j), Math.max(i, j)))), confounded: [] };
}

/**
 * @param {number} k - number of factors
 * @returns {number|null} the only number of orthogonal blocks of a Box-Behnken design; null without any
 */
export function boxBehnkenBlockCount(k) {
  if (k < 4 || k > 7) return null;
  return k % 2 === 1 ? (k - 1) / 2 : k - 1;
}
