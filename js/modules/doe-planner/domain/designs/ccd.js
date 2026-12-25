/**
 * D.Mike — DoE Planner: central composite design (designs/ccd.js)
 */
import { OK } from './check.js';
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
  /** @param {object} model @returns {number} 2^k + 2k + CCD center points, those of every block when the replicate is split */
  runs(model) {
    const k = model.factors.length;
    return Math.pow(2, k) + 2 * k + model.options.ccdCenterPoints * blocksPerReplicate(model);
  },
  /** @returns {string} */
  resolution() { return 'CCD'; },
};

export default ccd;
