/**
 * D.Mike — DoE Planner: central composite design (designs/ccd.js)
 */
import { OK, fail } from './check.js';
import { splitByKind } from './crossed.js';
import { blocksPerReplicate } from '../blocks.js';

/** Fewest continuous factors: with one the star points would be the whole design. */
const MIN_CONTINUOUS = 2;

/** @type {import('./registry.js').DesignType} */
const ccd = {
  id: 'ccd',
  centerPoints: false,
  twoLevelOnly: false,
  dispersion: true,
  /** @param {object} model @returns {{ok: boolean, reason: ?string}} categorical factors have no star points */
  check(model) { return splitByKind(model.factors).continuous < MIN_CONTINUOUS ? fail('ccdTooFewContinuous') : OK; },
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
    if (k < MIN_CONTINUOUS) return '?';
    return (Math.pow(2, k) + 2 * k + model.options.ccdCenterPoints * blocksPerReplicate(model)) * copies;
  },
  /** @returns {string} */
  resolution() { return 'CCD'; },
};

export default ccd;
