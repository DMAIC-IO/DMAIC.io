/**
 * D.Mike — Hypothesis test: display of the permutation check
 * (viewmodel/present-permutation.js). Pure: translator and language come in.
 */
import { formatNumber } from '../../../core/number-format.js';

/** @typedef {import('../domain/permutation.js').PermutationCheck} PermutationCheck */

/**
 * @typedef {object} PermutationDisplay
 * @property {string} pValue
 * @property {string} method  exact or Monte Carlo with the number of permutations
 * @property {string} statistic  the statistic that is permuted
 * @property {string} verdict  the comparison with the main test, or the note on an outdated result
 * @property {string} verdictClass
 * @property {string} floorNote  the smallest reachable p-value, when it is not below α
 */

/**
 * @param {number} p @param {string} lang @returns {string}
 */
const pText = (p, lang) => (p < 0.0001 ? `< ${formatNumber(0.0001, lang, { decimals: 4 })}` : formatNumber(p, lang, { decimals: 4 }));

/**
 * The statistic a check permutes, as a text key.
 * @param {string} testType @param {boolean} studentized @param {number} groups
 * @returns {string}
 */
function statisticKey(testType, studentized, groups) {
  if (testType === 'one' || testType === 'paired') return 'permutationStatOne';
  if (testType === 'k' && groups > 2) return studentized ? 'permutationStatWelchF' : 'permutationStatF';
  return studentized ? 'permutationStatWelch' : 'permutationStatDiff';
}

/**
 * The permutation check as texts; null while there is nothing to show.
 * @param {PermutationCheck|undefined} c
 * @param {{ testType: string, alpha: number, colRefsK: unknown[] }} model
 * @param {string} mainName name of the main test
 * @param {(key: string, params?: Record<string, unknown>) => string} t
 * @param {string} lang
 * @returns {PermutationDisplay|null}
 */
export function presentPermutation(c, model, mainName, t, lang) {
  if (!c || (c.status !== 'ok' && c.status !== 'stale') || c.pValue === null) return null;
  const alpha = formatNumber(model.alpha, lang);
  const ok = c.status === 'ok';
  let verdict = t('permutationStale');
  if (ok) {
    const params = { test: mainName, decision: t(c.decision === 'reject' ? 'reject' : 'notReject'), alpha };
    verdict = t(c.agrees ? 'permutationAgrees' : 'permutationDiffers', params);
  }
  const floor = ok && c.smallestP !== null && c.smallestP >= model.alpha;
  return {
    pValue: pText(c.pValue, lang),
    method: t(c.exact ? 'permutationExact' : 'permutationMonteCarlo', { count: formatNumber(c.permutations ?? 0, lang) }),
    statistic: t(statisticKey(model.testType, c.studentized === true, model.colRefsK.length)),
    verdict,
    verdictClass: ok && c.agrees ? 'hyptest__decision--accept' : 'hyptest__decision--warn',
    floorNote: floor ? t('permutationFloor', { p: pText(/** @type {number} */ (c.smallestP), lang), alpha }) : '',
  };
}
