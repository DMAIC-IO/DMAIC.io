/**
 * D.Mike — DoE Planner: Box-Behnken (designs/bb.js)
 */
import { BOX_BEHNKEN } from '../tables.js';
import { OK, fail } from './check.js';
import { splitByKind } from './crossed.js';
import { blocksPerReplicate } from '../blocks.js';

/** @typedef {import('./registry.js').DesignType & {available: function(object): boolean}} BbDesign */

/** @type {BbDesign} */
const bb = {
  id: 'bb',
  centerPoints: false,
  twoLevelOnly: false,
  dispersion: true,
  /** @param {object} model @returns {{ok: boolean, reason: ?string}} */
  check(model) { return bb.available(model) ? OK : fail('bbUnavailable'); },
  /** @param {object} model @param {{sourceRowCount: number}} env @returns {boolean} */
  isValid(model, env) { return bb.check(model, env).ok; },
  /**
   * Pairs × 4 + BB center points over the continuous factors, those of every block when the replicate is
   * split; once per combination of the categorical levels.
   * @param {object} model
   * @returns {number|'?'} '?' without a table for the continuous factors
   */
  runs(model) {
    const { continuous, copies } = splitByKind(model.factors);
    const pairs = BOX_BEHNKEN[continuous];
    return pairs ? (pairs.length * 4 + model.options.bbCenterPoints * blocksPerReplicate(model)) * copies : '?';
  },
  /** @returns {string} */
  resolution() { return 'BB'; },
  /** @param {object} model @returns {boolean} a Box-Behnken table exists for the continuous factors */
  available(model) { return Boolean(BOX_BEHNKEN[splitByKind(model.factors).continuous]); },
};

export default bb;
