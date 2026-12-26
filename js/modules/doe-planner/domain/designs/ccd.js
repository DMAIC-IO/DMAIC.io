/**
 * D.Mike — DoE Planner: central composite design (designs/ccd.js)
 */
import { OK } from './check.js';
import { splitByKind } from './crossed.js';
import { blocksPerReplicate } from '../blocks.js';

/** @type {import('./registry.js').DesignType} */
const ccd = {
  id: 'ccd',
  centerPoints: false,
  twoLevelOnly: false,
  dispersion: true,
  /** @returns {{ok: boolean, reason: ?string}} always OK */
  check() { return OK; },
  /** @param {object} model @param {{sourceRowCount: number}} env @returns {boolean} */
  isValid(model, env) { return ccd.check(model, env).ok; },
  /**
   * 2^k + 2k + CCD center points over the k continuous factors, those of every block when the replicate is
   * split; once per combination of the categorical levels.
   * @param {object} model
   * @returns {number|'?'} '?' with fewer than 2 continuous factors, which give no plan
   */
  runs(model) {
    const { continuous: k, copies } = splitByKind(model.factors);
    if (k < 2) return '?';
    return (Math.pow(2, k) + 2 * k + model.options.ccdCenterPoints * blocksPerReplicate(model)) * copies;
  },
  /** @returns {string} */
  resolution() { return 'CCD'; },
};

export default ccd;
