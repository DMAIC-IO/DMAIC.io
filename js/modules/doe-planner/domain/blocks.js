/**
 * D.Mike — DoE Planner: designs in blocks (domain/blocks.js)
 *
 * Pure. Either every replicate is a block (`options.blockReplicates`), or every
 * replicate is split into several (`options.blocksPerReplicate`, which wins).
 * A split gives up some interactions: they are the differences between the
 * blocks. Here are the rules for both, the splits a plan can have and what the
 * chosen one gives up; the split itself comes from the engine.
 */
import { fractionalFactorial, fullFactorial2k, CENTER_POINTS, SPLIT_REPLICATE_TYPES } from '../../../engines/doe-planner-engine.js';
import { MIN_BLOCK_SIZE, splitReplicate } from '../../../engines/block-confounding-engine.js';
import { OK, fail, hasMultiLevel } from './designs/check.js';
import { isOptimal, letter } from './design.js';

/**
 * @param {{ options: { blocksPerReplicate?: number } }} m planner model
 * @returns {number} blocks each replicate is split into, 1 without a split
 */
export const blocksPerReplicate = (m) => m.options.blocksPerReplicate ?? 1;

/**
 * Center points of one replicate by the general option.
 * @param {{ options: { centerPoints: boolean, blocksPerReplicate?: number } }} m planner model
 * @returns {number} 3 per block, 0 without the option
 */
export const centerPointsOf = (m) => (m.options.centerPoints ? CENTER_POINTS * blocksPerReplicate(m) : 0);

/**
 * One replicate of the plan without center points, in coded levels.
 * @param {any} m planner model
 * @returns {number[][]|null} null when the type cannot be split or has no resolution yet
 */
function replicateOf(m) {
  if (!SPLIT_REPLICATE_TYPES.includes(m.designType) || hasMultiLevel(m)) return null;
  if (m.designType === 'full') return fullFactorial2k(m.factors.length);
  if (!m.selectedRes || m.selectedRes.k !== m.factors.length) return null;
  try {
    return fractionalFactorial(m.selectedRes.k, m.selectedRes.p);
  } catch {
    // No generators for this fraction: the plan itself fails with its own message.
    return null;
  }
}

/**
 * The splits of a replicate the plan can have.
 * @param {any} m planner model
 * @returns {Array<{ blocks: number, runs: number }>} blocks per replicate and runs per block with center points
 */
export function possibleSplits(m) {
  if (m.projectMode || m.factors.some((/** @type {any} */ f) => f.hardToChange === true)) return [];
  const coded = replicateOf(m);
  /** @type {Array<{ blocks: number, runs: number }>} */
  const out = [];
  for (let blocks = 2; coded && blocks * MIN_BLOCK_SIZE <= coded.length; blocks *= 2) {
    if (splitReplicate(coded, blocks)) out.push({ blocks, runs: coded.length / blocks + (m.options.centerPoints ? CENTER_POINTS : 0) });
  }
  return out;
}

/**
 * Whether the plan can have its blocks; without blocks it passes. An optimal
 * design can grow by runs that belong to no block, and the effects over the
 * phases of a project have no block term.
 * @param {any} m planner model
 * @returns {{ ok: boolean, reason: string|null }}
 */
export function blockCheck(m) {
  const split = blocksPerReplicate(m) > 1;
  if (!split && m.options.blockReplicates !== true) return OK;
  if (m.projectMode) return fail('blocksProject');
  if (isOptimal(m)) return fail('blocksDesignType');
  if (!split) return m.options.replicates < 2 ? fail('blocksNeedReplicates') : OK;
  if (!SPLIT_REPLICATE_TYPES.includes(m.designType) || hasMultiLevel(m)) return fail('blocksTwoLevelOnly');
  if (m.factors.some((/** @type {any} */ f) => f.hardToChange === true)) return fail('blocksHardFactors');
  const coded = replicateOf(m);
  return coded && !splitReplicate(coded, blocksPerReplicate(m)) ? fail('blocksNotPossible') : OK;
}

/**
 * The blocks of the current design.
 * @param {any} m planner model
 * @param {boolean} pending the design does not belong to the configuration
 * @returns {import('./model.js').Blocking|null} null without a current design in blocks
 */
export function blockingOf(m, pending) {
  const ids = m.design?.blockIds;
  if (pending || !ids) return null;
  const blocks = new Set(ids).size;
  const coded = blocksPerReplicate(m) > 1 ? replicateOf(m) : null;
  const lost = (coded && splitReplicate(coded, blocksPerReplicate(m))?.confounded) ?? [];
  const names = (/** @type {number[][]} */ words) => words.map((w) => w.map(letter).join(''));
  return {
    blocks,
    runsPerBlock: ids.length / blocks,
    twoFactor: names(lost.filter((w) => w.length === 2)),
    higher: names(lost.filter((w) => w.length > 2)),
  };
}
