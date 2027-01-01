/**
 * D.Mike — DoE Planner: designs in blocks (domain/blocks.js)
 *
 * Pure. Either every replicate is a block (`options.blockReplicates`), or every
 * replicate is split into several (`options.blocksPerReplicate`, which wins).
 * A split gives up some interactions: they are the differences between the
 * blocks. Here are the rules for both, the splits a plan can have and what the
 * chosen one gives up; the split itself comes from the engine. With
 * `options.partialConfounding` every replicate gives up other interactions, with
 * hard-to-change factors the whole plots lie within the blocks.
 *
 * A central composite or Box-Behnken design is split into orthogonal blocks. They
 * give up no term of the quadratic model, but need center points in every block
 * and, in a central composite design, a certain axial distance. The plan is
 * refused until it has that distance; nothing is changed silently.
 */
import {
  fractionalFactorial, fullFactorial2k, isOrthogonalAlpha, CENTER_POINTS, SPLIT_REPLICATE_TYPES, SPLIT_SURFACE_TYPES,
} from '../../../engines/doe-planner-engine.js';
import { boxBehnkenBlockCount, centralCompositeBlocks, orthogonalAlpha } from '../../../engines/response-surface-blocks-engine.js';
import { MIN_BLOCK_SIZE, splitReplicate, splitReplicates } from '../../../engines/block-confounding-engine.js';
import { OK, fail, hasMultiLevel } from './designs/check.js';
import { isOptimal, letter } from './design.js';
import { optimalSplits } from './optimal-groups.js';
import { hardFactors } from './split-plot.js';
import { BOX_BEHNKEN } from './tables.js';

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

/** Most factors of a cube that is split into blocks: the engine looks at up to 128 runs. */
const MAX_SPLIT_CUBE = 7;

/** @param {any} m planner model @returns {boolean} the type has orthogonal blocks */
export const isSurface = (m) => SPLIT_SURFACE_TYPES.includes(m.designType);

/** @param {any} m planner model @returns {boolean} a central composite design in several blocks per replicate */
export const isSplitCcd = (m) => m.designType === 'ccd' && blocksPerReplicate(m) > 1;

/** @param {any} m planner model @returns {boolean} a factor is hard to change */
const hasHardFactor = (m) => hardFactors(m).length > 0;

/**
 * Whether the replicates of a plan can give up different interactions: a factorial in several blocks, replicated.
 * @param {any} m planner model
 * @returns {boolean}
 */
export const canVary = (m) => SPLIT_REPLICATE_TYPES.includes(m.designType) && blocksPerReplicate(m) > 1 && m.options.replicates > 1;

/**
 * Whether the factors allow orthogonal blocks. Star points lie outside the
 * levels, so a central composite design needs exactly two of them.
 * @param {any} m planner model
 * @returns {boolean}
 */
const surfaceFactorsFit = (m) => m.factors.every((/** @type {any} */ f) => f.kind !== 'categorical') && !(m.designType === 'ccd' && hasMultiLevel(m));

/**
 * The axial distance a central composite design needs for orthogonal blocks.
 * @param {any} m planner model
 * @param {number} [blocks] blocks per replicate, by default the chosen ones
 * @returns {number}
 */
export const requiredAlpha = (m, blocks = blocksPerReplicate(m)) => orthogonalAlpha(m.factors.length, blocks, m.options.ccdCenterPoints);

/**
 * One way to split a replicate.
 * @typedef {object} Split
 * @property {number} blocks blocks per replicate
 * @property {number} runs runs per block with center points, in a central composite design those of the cube blocks
 * @property {number} [minRuns] runs of the smallest block, optimal designs only
 * @property {number} [starRuns] runs of the block with the star points, central composite design only
 * @property {number} [alpha] axial distance the blocks need, central composite design only
 */

/**
 * The orthogonal blocks a replicate can have.
 * @param {any} m planner model of type ccd or bb
 * @returns {Split[]}
 */
function surfaceSplits(m) {
  const k = m.factors.length;
  if (!surfaceFactorsFit(m)) return [];
  if (m.designType === 'bb') {
    const blocks = boxBehnkenBlockCount(k);
    return blocks ? [{ blocks, runs: (BOX_BEHNKEN[k].length * 4) / blocks + m.options.bbCenterPoints }] : [];
  }
  // A larger cube is only ever one block, so it need not be made.
  const cube = k <= MAX_SPLIT_CUBE ? fullFactorial2k(k) : null;
  /** @type {Split[]} */
  const out = [];
  for (let parts = 1; parts === 1 || (cube && centralCompositeBlocks(cube, parts + 1)); parts *= 2) {
    const blocks = parts + 1;
    const center = m.options.ccdCenterPoints;
    out.push({ blocks, runs: 2 ** k / parts + center, starRuns: 2 * k + center, alpha: requiredAlpha(m, blocks) });
  }
  return out;
}

/**
 * The splits of a replicate the plan can have.
 * @param {any} m planner model
 * @returns {Split[]}
 */
export function possibleSplits(m) {
  if (isOptimal(m)) return optimalSplits(m);
  if (isSurface(m)) return hasHardFactor(m) ? [] : surfaceSplits(m);
  const coded = replicateOf(m);
  /** @type {Split[]} */
  const out = [];
  for (let blocks = 2; coded && blocks * MIN_BLOCK_SIZE <= coded.length; blocks *= 2) {
    if (splitReplicate(coded, blocks, hardFactors(m))) out.push({ blocks, runs: coded.length / blocks + (m.options.centerPoints ? CENTER_POINTS : 0) });
  }
  return out;
}

/**
 * Whether a central composite or Box-Behnken design can have its orthogonal blocks.
 * @param {any} m planner model
 * @returns {{ ok: boolean, reason: string|null }}
 */
function surfaceCheck(m) {
  if (hasHardFactor(m)) return fail('blocksHardFactors');
  if (!surfaceFactorsFit(m)) return fail('blocksContinuousOnly');
  const blocks = blocksPerReplicate(m);
  if (!surfaceSplits(m).some((s) => s.blocks === blocks)) return fail('blocksNoOrthogonal');
  const { alphaType, ccdCenterPoints } = m.options;
  return m.designType === 'ccd' && !isOrthogonalAlpha(m.factors.length, alphaType, blocks, ccdCenterPoints) ? fail('blocksNeedAlpha') : OK;
}

/**
 * Whether the plan can have its blocks; without blocks it passes.
 * @param {any} m planner model
 * @returns {{ ok: boolean, reason: string|null }}
 */
export function blockCheck(m) {
  const split = blocksPerReplicate(m) > 1;
  if (!split && m.designType === 'ccd' && m.options.alphaType === 'orthogonal') return fail('alphaNeedsBlocks');
  if (!split && m.options.blockReplicates !== true) return OK;
  // The run count of an optimal design already covers its blocks.
  if (isOptimal(m) && split) return OK;
  if (isOptimal(m) && m.sourceWorksheet) return fail('blocksSource');
  if (!split) return m.options.replicates < 2 ? fail('blocksNeedReplicates') : OK;
  if (isSurface(m)) return surfaceCheck(m);
  if (!SPLIT_REPLICATE_TYPES.includes(m.designType) || hasMultiLevel(m)) return fail('blocksTwoLevelOnly');
  const hard = hardFactors(m);
  // Why no factor may be left is told by the check of the whole plots.
  if (hard.length === m.factors.length) return OK;
  const coded = replicateOf(m);
  return coded && !splitReplicate(coded, blocksPerReplicate(m), hard) ? fail('blocksNotPossible') : OK;
}

/**
 * What the chosen splits give up, as factor indices per interaction.
 * @typedef {object} Loss
 * @property {number[][]} never no replicate can estimate them
 * @property {Array<{ word: number[], replicates: number }>} partial only so many replicates can estimate them
 * @property {number[][]} coarse in some replicate the blocks move them to the error between whole plots
 */

/**
 * What the chosen splits give up.
 * @param {any} m planner model
 * @param {boolean} [vary] every replicate gives up other interactions, by default as chosen
 * @returns {Loss}
 */
function lossOf(m, vary = m.options.partialConfounding === true) {
  /** @type {Loss} */
  const loss = { never: [], partial: [], coarse: [] };
  const blocks = blocksPerReplicate(m);
  if (blocks < 2) return loss;
  if (isSplitCcd(m)) return { ...loss, never: (blocks > 2 && centralCompositeBlocks(fullFactorial2k(m.factors.length), blocks)?.confounded) || [] };
  const coded = replicateOf(m);
  const replicates = canVary(m) && vary ? m.options.replicates : 1;
  const splits = coded && splitReplicates(coded, blocks, { replicates, hard: hardFactors(m), vary: true });
  if (!splits) return loss;
  /** @param {number[][][]} lists @returns {Array<{ word: number[], uses: number }>} by order, then by factors */
  const tally = (lists) => {
    /** @type {Map<string, { word: number[], uses: number }>} */
    const seen = new Map();
    for (const word of lists.flat()) {
      const known = seen.get(word.join());
      if (known) known.uses += 1; else seen.set(word.join(), { word, uses: 1 });
    }
    return [...seen.values()].sort((x, y) => x.word.length - y.word.length || (x.word.map(letter).join('') < y.word.map(letter).join('') ? -1 : 1));
  };
  const lost = tally(splits.map((s) => s.confounded));
  loss.never = lost.filter((l) => l.uses === replicates).map((l) => l.word);
  loss.partial = lost.filter((l) => l.uses < replicates).map((l) => ({ word: l.word, replicates: replicates - l.uses }));
  loss.coarse = tally(splits.map((s) => s.coarse)).map((l) => l.word);
  return loss;
}

/**
 * Giving up different interactions per replicate would keep two-factor interactions that are lost now.
 * @param {any} m planner model
 * @returns {boolean} false when it is chosen already or has no effect
 */
export function varyingHelps(m) {
  if (!canVary(m) || m.options.partialConfounding === true) return false;
  const lost = (/** @type {Loss} */ loss) => loss.never.filter((w) => w.length === 2).length;
  return lost(lossOf(m, true)) < lost(lossOf(m, false));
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
  /** @type {Map<number, number>} */
  const sizes = new Map();
  for (const id of ids) sizes.set(id, (sizes.get(id) ?? 0) + 1);
  const [minRuns, maxRuns] = [Math.min(...sizes.values()), Math.max(...sizes.values())];
  const blocks = sizes.size;
  const { never, partial, coarse } = lossOf(m);
  const name = (/** @type {number[]} */ word) => word.map(letter).join('');
  return {
    blocks,
    runsPerBlock: ids.length / blocks,
    ...(minRuns < maxRuns ? { minRuns, maxRuns } : {}),
    twoFactor: never.filter((w) => w.length === 2).map(name),
    higher: never.filter((w) => w.length > 2).map(name),
    ...(partial.length ? { partial: partial.map((p) => ({ term: name(p.word), replicates: p.replicates })) } : {}),
    ...(coarse.length ? { coarse: coarse.map(name) } : {}),
  };
}
