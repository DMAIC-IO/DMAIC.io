/**
 * D.Mike — DoE Planner: Box-Behnken (designs/bb.js)
 */
import { BOX_BEHNKEN } from '../tables.js';
import { OK, fail } from './check.js';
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
  /** @param {object} model @returns {number|'?'} pairs × 4 + BB center points, those of every block when the replicate is split */
  runs(model) {
    const pairs = BOX_BEHNKEN[model.factors.length];
    return pairs ? pairs.length * 4 + model.options.bbCenterPoints * blocksPerReplicate(model) : '?';
  },
  /** @returns {string} */
  resolution() { return 'BB'; },
  /** @param {object} model @returns {boolean} a Box-Behnken table exists for this factor count */
  available(model) { return Boolean(BOX_BEHNKEN[model.factors.length]); },
};

export default bb;
