import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { evaluate } from '../../../js/modules/solution-selection/domain/results.js';
import { sensitivity } from '../../../js/modules/solution-selection/domain/sensitivity.js';
import { W, P } from './fixtures.js';

/** Small deterministic generator (LCG). @param {number} seed @returns {(n: number) => number} integer 1..n */
function generator(seed) {
  let s = seed;
  return (n) => { s = (s * 1103515245 + 12345) % 2147483648; return 1 + Math.floor((s / 2147483648) * n); };
}

/** Leaders with one weight replaced. @param {any} m @param {number} i @param {number} weight @returns {string[]} */
const leadersWith = (m, i, weight) => evaluate({
  ...m, criteria: m.criteria.map((/** @type {any} */ c, /** @type {number} */ k) => (k === i ? { ...c, weight } : c)),
}).leaderIds;

suite('Solution selection — weight sensitivity', () => {
  test('names the nearest weight that changes the leaders', () => {
    assertDeepEqual(sensitivity(W), [
      { criterionId: 'cost', weight: 8, lower: null, higher: null },
      { criterionId: 'time', weight: 10, lower: { weight: 5, leaderIds: ['C'] }, higher: null },
      { criterionId: 'effort', weight: 5, lower: null, higher: { weight: 8, leaderIds: ['A'] } },
    ]);
  });

  test('equals brute force through evaluate', () => {
    const pick = generator(1351);
    for (let run = 0; run < 50; run++) {
      const criteria = W.criteria.map((c) => ({ ...c, weight: pick(10) }));
      const scores = Object.fromEntries(Object.keys(W.scores).map((k) => [k, pick(10)]));
      const m = { ...W, criteria, scores };
      const now = JSON.stringify(evaluate(m).leaderIds);
      const expected = criteria.map((c, i) => {
        const flip = (/** @type {number} */ step) => {
          for (let w = c.weight + step; w >= 1 && w <= 10; w += step) {
            const leaderIds = leadersWith(m, i, w);
            if (JSON.stringify(leaderIds) !== now) return { weight: w, leaderIds };
          }
          return null;
        };
        return { criterionId: c.id, weight: c.weight, lower: flip(-1), higher: flip(1) };
      });
      assertDeepEqual(sensitivity(m), expected);
    }
  });

  test('must criteria are left out and excluded solutions never lead', () => {
    const m = {
      ...W,
      criteria: [{ id: 'must', name: 'Must', kind: 'must', weight: 5 }, ...W.criteria],
      mustChecks: { 'A:must': 'met', 'B:must': 'met', 'C:must': 'failed' },
    };
    const rows = sensitivity(m);
    assertDeepEqual(rows.map((r) => r.criterionId), ['cost', 'time', 'effort']);
    // A 6t + 80 passes B 9t + 66 at t = 4
    assertDeepEqual(rows[1].lower, { weight: 4, leaderIds: ['A'] });
  });

  test('needs the weighted sum and two ranked solutions', () => {
    assertEqual(sensitivity(P), null);
    assertEqual(sensitivity({ ...W, alternatives: W.alternatives.slice(0, 1) }), null);
    assertEqual(sensitivity({ ...W, scores: {} }), null);
  });
});
