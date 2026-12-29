/**
 * D.Mike — Survey inference (domain/inference.js)
 *
 * How certain a figure is and whether groups differ by more than chance:
 * 95 % intervals of shares and means, and one test per compared question,
 * option or row. The procedures come from the engines; this file only builds
 * their input from the counts of `stats.js` and decides what can be tested:
 *
 * - Only groups with at least `MIN_TESTED` usable answers enter a test; the
 *   others are named in `leftOut`.
 * - Counts: Fisher's exact test when two groups meet two categories, else
 *   Pearson's chi-square test, `approximate` when expected counts are too
 *   small for it (one below 1 or more than a fifth below 5) — no engine has
 *   an exact test for larger tables.
 * - Ratings: Kruskal-Wallis with its tie correction, for two groups too.
 * - Several tests of one question are adjusted after Holm.
 */
import { chiSquareAssociation, clopperPearsonCI } from '../../../engines/attribute-test-engine.js';
import { kruskalWallis, oneSampleTTest } from '../../../engines/hypothesis-test-engine.js';
import { holm } from '../../../engines/resampling-engine.js';

/** Confidence level of the intervals. */
export const CONFIDENCE = 0.95;
/** Level below which a test counts as significant. */
export const ALPHA = 0.05;
/** Usable answers a group needs to enter a test. */
export const MIN_TESTED = 5;

/**
 * The test of one question, option or row over the groups.
 *
 * @typedef {object} GroupTest
 * @property {'fisher'|'chi-square'|'kruskal-wallis'|null} method  null without a test
 * @property {'groups'|'constant'|null} reason  why there is no test: fewer than two groups large enough, or all answers alike
 * @property {number|null} pValue  adjusted after Holm within the question
 * @property {number|null} pRaw  before the adjustment
 * @property {boolean} significant  pValue below 0.05
 * @property {boolean} approximate  expected counts too small for the chi-square test
 * @property {number} n  answers in the test
 * @property {string[]} leftOut  ids of the groups below five usable answers
 */

/**
 * @param {number} count @param {number} n base of the share
 * @returns {[number, number]|null} exact interval (Clopper-Pearson), null without a base
 */
export function shareInterval(count, n) {
  if (!(n > 0)) return null;
  const { lower, upper } = clopperPearsonCI(count, n, CONFIDENCE);
  return [lower, upper];
}

/** @param {ReadonlyArray<number>} dist counts of the ratings 1 to 5 @returns {number[]} the ratings */
const ratingsOf = (dist) => dist.flatMap((count, i) => Array(count).fill(i + 1));

/**
 * @param {ReadonlyArray<number>} dist counts of the ratings 1 to 5
 * @returns {[number, number]|null} t interval of the mean, cut to the scale; null below two answers or without spread
 */
export function meanInterval(dist) {
  if (dist.filter((count) => count > 0).length < 2) return null;
  const [lower, upper] = oneSampleTTest(ratingsOf(dist), 3, 'two-sided', 1 - CONFIDENCE).ci;
  return [Math.max(1, lower), Math.min(5, upper)];
}

/**
 * The figures of a question with the interval of every share or mean.
 * @template {any} S
 * @param {S} stats `questionStats()` result @returns {S}
 */
export function withIntervals(stats) {
  const s = /** @type {any} */ (stats);
  if (s?.type === 'single' || s?.type === 'multi') {
    return { ...s, options: s.options.map((/** @type {any} */ o) => ({ ...o, ci: shareInterval(o.count, s.answered) })), otherCi: shareInterval(s.otherCount, s.answered) };
  }
  if (s?.type === 'rating') return { ...s, rows: s.rows.map((/** @type {any} */ r) => ({ ...r, ci: meanInterval(r.dist) })) };
  return stats;
}

/**
 * @param {ReadonlyArray<string>} groupIds
 * @param {ReadonlyArray<ReadonlyArray<number>>} counts per group the count of every category
 * @param {(tested: ReadonlyArray<ReadonlyArray<number>>) => { method: GroupTest['method'], pRaw: number, approximate: boolean }} run
 * @returns {GroupTest}
 */
function testGroups(groupIds, counts, run) {
  const sizes = counts.map((row) => row.reduce((sum, c) => sum + c, 0));
  const tested = counts.filter((_, i) => sizes[i] >= MIN_TESTED);
  const none = {
    method: null, pValue: null, pRaw: null, significant: false, approximate: false,
    n: sizes.filter((size) => size >= MIN_TESTED).reduce((sum, size) => sum + size, 0),
    leftOut: groupIds.filter((_, i) => sizes[i] < MIN_TESTED),
  };
  if (tested.length < 2) return { ...none, reason: 'groups' };
  const used = tested[0].filter((_, j) => tested.some((row) => row[j] > 0)).length;
  if (used < 2) return { ...none, reason: 'constant' };
  return { ...none, reason: null, ...run(tested) };
}

/**
 * Do the groups choose the categories alike?
 * @param {ReadonlyArray<string>} groupIds
 * @param {ReadonlyArray<ReadonlyArray<number>>} counts per group the count of every category
 * @returns {GroupTest} not adjusted yet
 */
export function countsTest(groupIds, counts) {
  return testGroups(groupIds, counts, (tested) => {
    const r = chiSquareAssociation(tested.map((row) => [...row]), ALPHA);
    if (r.fisherTwoSided !== null) return { method: 'fisher', pRaw: r.fisherTwoSided, approximate: false };
    return { method: 'chi-square', pRaw: r.pPearson, approximate: r.warnExpectedBelow1 || r.warnShareBelow5 };
  });
}

/**
 * Do the groups rate alike?
 * @param {ReadonlyArray<string>} groupIds
 * @param {ReadonlyArray<ReadonlyArray<number>>} dists per group the counts of the ratings 1 to 5
 * @returns {GroupTest} not adjusted yet
 */
export function ratingsTest(groupIds, dists) {
  return testGroups(groupIds, dists, (tested) => ({
    method: 'kruskal-wallis', pRaw: kruskalWallis(tested.map(ratingsOf), ALPHA).pValue, approximate: false,
  }));
}

/**
 * The tests of one question, adjusted after Holm among those that ran.
 * @param {ReadonlyArray<GroupTest>} tests @returns {GroupTest[]}
 */
export function adjusted(tests) {
  const ran = tests.filter((test) => test.pRaw !== null);
  const p = new Map(holm(ran.map((test) => /** @type {number} */ (test.pRaw))).map((value, i) => [ran[i], value]));
  return tests.map((test) => {
    const pValue = p.get(test) ?? null;
    return { ...test, pValue, significant: pValue !== null && pValue < ALPHA };
  });
}
