/**
 * D.Mike — DoE Planner: D-/A-/G-optimal designs (designs/optimal.js)
 * One module for all three criteria; the criterion is model.designType.
 */
import { OK, fail } from './check.js';
import { leastRuns } from '../optimal-groups.js';

const LABELS = { dopt: 'D-Opt', aopt: 'A-Opt', gopt: 'G-Opt' };

/**
 * @typedef {import('./registry.js').DesignType & {
 *   minRuns: function(object): number,
 *   minNewRuns: function(object, {sourceRowCount: number}): number,
 *   minOptimalRuns: function(object, {sourceRowCount: number}): number,
 * }} OptimalDesign
 */

/** @type {OptimalDesign} */
const optimal = {
  id: 'optimal',
  centerPoints: false,
  twoLevelOnly: false,
  dispersion: true,
  /** @param {object} model @param {{sourceRowCount: number}} env @returns {{ok: boolean, reason: ?string}} */
  check(model, env) {
    const nNew = model.options.optimalRuns || 0;
    return nNew < optimal.minNewRuns(model, env) ? fail('tooFewOptimalRuns') : OK;
  },
  /** @param {object} model @param {{sourceRowCount: number}} env @returns {boolean} */
  isValid(model, env) { return optimal.check(model, env).ok; },
  /** @param {object} model @returns {number} the requested runs, else the minimum */
  runs(model) { return model.options.optimalRuns || optimal.minRuns(model); },
  /** @param {object} model @returns {string} 'D-Opt', 'A-Opt' or 'G-Opt' */
  resolution(model) { return LABELS[model.designType] || ''; },

  /** @param {object} model @returns {number} runs the active model terms, whole plots and blocks need */
  minRuns(model) { return leastRuns(model); },
  /**
   * New runs needed on top of a source worksheet (at least 1 when there is one).
   * @param {object} model
   * @param {{sourceRowCount: number}} env
   * @returns {number}
   */
  minNewRuns(model, env) {
    return leastRuns(model, env.sourceRowCount);
  },
  /**
   * The minimum number of runs the active terms and the source need.
   * @param {object} model
   * @param {{sourceRowCount: number}} env
   * @returns {number}
   */
  minOptimalRuns(model, env) {
    return optimal.minNewRuns(model, env);
  },
};

/**
 * A G-optimal design of an older version: without whole plots and blocks its search looked at the prediction variance
 * of its own runs only, which can leave the rest of the design space with many times that variance.
 * @param {any} design stored design, or null
 * @returns {boolean} false for designs with whole plots, always searched over the design space
 */
export function judgedAtRunsOnly(design) {
  return design?.designType === 'gopt' && design.designSpaceSearch !== true && !design.wholePlotIds && !hasSplitReplicates(design);
}

/** @param {{ blockIds?: number[], replicateIds: number[] }} design @returns {boolean} several blocks within one replicate */
const hasSplitReplicates = ({ blockIds, replicateIds }) => Boolean(blockIds) && new Set(blockIds).size > new Set(replicateIds).size;

export default optimal;
