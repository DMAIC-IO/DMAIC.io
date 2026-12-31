/**
 * D.Mike — DoE Planner: groups of runs in optimal designs (domain/optimal-groups.js)
 *
 * Pure. An optimal design can have hard-to-change factors, which are set a
 * number of times (whole plots), and blocks. How often the hard factors are
 * set is the user's choice, because it is their effort; here are the least
 * that estimates the model, the most, and a suggestion between them.
 */
import { minRunsForTerms } from '../../../engines/doe-planner-engine.js';
import { groupLayout } from '../../../engines/grouped-optimal-engine.js';
import { parseTermId } from '../../../engines/doe-terms.js';
import { activeTerms } from './design.js';

/** Fewest runs of a whole plot and of a block. */
const MIN_GROUP = 2;
/** Settings suggested beyond the least: degrees of freedom for the error between whole plots. */
const SPARE_SETTINGS = 2;

/** @param {any} m planner model @returns {number[]} positions of the hard-to-change factors, [] when all are hard: no such plan */
function hardOf(m) {
  const hard = m.factors.flatMap((/** @type {any} */ f, /** @type {number} */ i) => (f.hardToChange === true ? [i] : []));
  return hard.length === m.factors.length ? [] : hard;
}

/** @param {any} m planner model @returns {number} blocks of one replicate, with a source worksheet its rows as the first */
const blocksOf = (m) => m.options.blocksPerReplicate ?? 1;

/**
 * The fewest settings: one per term of the hard factors alone, one for the mean, one per further block.
 * @param {any} m planner model of an optimal type with a hard factor
 * @returns {number}
 */
function leastSettings(m) {
  const hard = hardOf(m);
  const own = activeTerms(m).filter((id) => parseTermId(id)?.factors.every((f) => hard.includes(f)));
  return Math.max(MIN_GROUP, own.length + blocksOf(m));
}

/**
 * The fewest runs of an optimal design with its blocks and whole plots, in all or on top of a source worksheet.
 * @param {any} m planner model of an optimal type
 * @param {number} [sourceRows] rows of the source worksheet
 * @returns {number}
 */
export function leastRuns(m, sourceRows = 0) {
  const blocks = blocksOf(m);
  const model = minRunsForTerms(activeTerms(m)) + blocks - 1;
  if (sourceRows > 0) return Math.max(1, model - sourceRows, MIN_GROUP * (blocks - 1));
  return Math.max(model, blocks > 1 ? MIN_GROUP * blocks : 0, hardOf(m).length ? MIN_GROUP * leastSettings(m) : 0);
}

/**
 * How often the hard factors can be set in one replicate.
 * @param {any} m planner model of an optimal type
 * @returns {{ min: number, max: number, suggested: number }|null} null without a hard factor
 */
export function settingsRange(m) {
  if (hardOf(m).length === 0) return null;
  const min = leastSettings(m);
  const max = Math.floor((m.options.optimalRuns || leastRuns(m)) / MIN_GROUP);
  return { min, max, suggested: Math.max(min, Math.min(max, min + SPARE_SETTINGS)) };
}

/** @param {any} m planner model of an optimal type @returns {number|null} settings of the hard factors in one replicate; null without */
export function settingsOf(m) {
  const range = settingsRange(m);
  return range && (m.options.optimalWholePlots ?? range.suggested);
}

/**
 * Whole plot and block of the runs of one replicate.
 * @param {any} m planner model of an optimal type
 * @param {number} runs
 * @param {number} [blocks]
 * @returns {{ plotOf: number[], blockOf: number[] }}
 */
export const layoutOf = (m, runs, blocks = blocksOf(m)) => groupLayout(runs, { wholePlots: settingsOf(m), blocks });

/**
 * The blocks the runs of an optimal design can be spread over.
 * @param {any} m planner model of an optimal type
 * @returns {Array<{ blocks: number, runs: number, minRuns: number }>} runs of the largest and the smallest block; with a
 *   source worksheet those of the new blocks
 */
export function optimalSplits(m) {
  const source = m.sourceWorksheet ? 1 : 0;
  const runs = m.options.optimalRuns || leastRuns(m);
  const out = [];
  for (let blocks = 2; blocks <= MAX_OFFERED; blocks++) {
    const plan = { ...m, factors: m.factors, designType: m.designType, options: { ...m.options, blocksPerReplicate: blocks } };
    if (source ? runs < MIN_GROUP * (blocks - 1) : runs < leastRuns(plan)) break;
    const own = settingsOf(plan);
    if (own !== null && own < (settingsRange(plan)?.min ?? 0)) break;
    const { blockOf } = groupLayout(runs, { wholePlots: source ? null : own, blocks: blocks - source });
    const sizes = [...new Set(blockOf)].map((b) => blockOf.filter((x) => x === b).length);
    out.push({ blocks, runs: Math.max(...sizes), minRuns: Math.min(...sizes) });
  }
  return out;
}

/** Most blocks offered in the view; more can be set through the API. */
const MAX_OFFERED = 16;

/**
 * Whole plots and block of runs added to the current design. They are made at another time, so in a design in
 * blocks they form a block of their own.
 * @param {{ design: { wholePlotIds?: number[], blockIds?: number[] } }} m planner model with a design
 * @param {number} count new runs
 * @returns {{ wholePlotIds?: number[], blockIds?: number[] }} only the groups the design has
 */
export function addedGroups(m, count) {
  const { wholePlotIds: plots, blockIds: blocks } = m.design;
  /** @type {{ wholePlotIds?: number[], blockIds?: number[] }} */
  const out = {};
  if (plots) {
    const before = new Set(plots).size;
    const added = Math.max(1, Math.round(count / (plots.length / before)));
    out.wholePlotIds = groupLayout(count, { wholePlots: added }).plotOf.map((p) => Math.max(...plots) + p);
  }
  if (blocks) out.blockIds = new Array(count).fill(Math.max(...blocks) + 1);
  return out;
}
