/**
 * D.Mike — DoE Planner: Taguchi orthogonal arrays (designs/taguchi.js)
 */
import { TAGUCHI } from '../tables.js';
import { taguchiCandidates } from '../../../../engines/doe-planner-engine.js';
import { OK, fail } from './check.js';

/**
 * @typedef {import('./registry.js').DesignType & {
 *   levelCounts: function(object): number[],
 *   candidates: function(object): Array<{name: string, runs: number, maxFactors: number}>,
 *   selected: function(object): string,
 *   levelsKey: function(object): ('taguchiLevels2'|'taguchiLevels3'|'taguchiLevelsMixed'),
 * }} TaguchiDesign
 */

/** @type {TaguchiDesign} */
const taguchi = {
  id: 'taguchi',
  centerPoints: false,
  twoLevelOnly: false,
  dispersion: false,
  /** @param {object} model @returns {{ok: boolean, reason: ?string}} */
  check(model) { return taguchi.selected(model) ? OK : fail('noTaguchiArray'); },
  /** @param {object} model @param {{sourceRowCount: number}} env @returns {boolean} */
  isValid(model, env) { return taguchi.check(model, env).ok; },
  /** @param {object} model @returns {number|'?'} runs of the array in use */
  runs(model) {
    const sel = taguchi.selected(model);
    const oa = sel ? Object.values(TAGUCHI).find((x) => x.name === sel) : null;
    return oa ? oa.runs : '?';
  },
  /** @param {object} model @returns {string} the array name, 'OA' without */
  resolution(model) { return taguchi.selected(model) || 'OA'; },

  /** @param {object} model @returns {number[]} level count per factor */
  levelCounts(model) { return model.factors.map((f) => f.levels.length); },
  /** @param {object} model @returns {Array<{name: string, runs: number, maxFactors: number}>} arrays that fit */
  candidates(model) { return taguchiCandidates(taguchi.levelCounts(model)); },
  /**
   * The array in use: the chosen one while it fits the factors, else the first that does.
   * @param {object} model
   * @returns {string} '' when no array fits
   */
  selected(model) {
    const names = taguchi.candidates(model).map((c) => c.name);
    const chosen = model.options.taguchiArray;
    return names.includes(chosen) ? chosen : (names[0] ?? '');
  },
  /** @param {object} model @returns {'taguchiLevels2'|'taguchiLevels3'|'taguchiLevelsMixed'} i18n key */
  levelsKey(model) {
    const lc = taguchi.levelCounts(model);
    const sameLevels = lc.length > 0 && lc.every((n) => n === lc[0]);
    if (!sameLevels) return 'taguchiLevelsMixed';
    return lc[0] === 3 ? 'taguchiLevels3' : 'taguchiLevels2';
  },
};

export default taguchi;
