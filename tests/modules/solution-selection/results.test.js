import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { evaluate } from '../../../js/modules/solution-selection/domain/results.js';
import { W, P } from './fixtures.js';

/** @param {any} r @returns {any[]} */
const ranks = (r) => r.entries.map((/** @type {any} */ e) => e.rank);
/** @param {Record<string, any>} map @param {string[]} keys @returns {Record<string, any>} */
const without = (map, keys) => Object.fromEntries(Object.entries(map).filter(([k]) => !keys.includes(k)));

suite('Solution selection — weighted sum', () => {
  test('sum, share and rank', () => {
    const r = evaluate(W);
    assertDeepEqual(r.entries.map((e) => e.weighted.sum), [140, 156, 134]);
    assertEqual(r.entries[1].weighted.share, 156 / 230);
    assertDeepEqual(ranks(r), [2, 1, 3]);
    assertDeepEqual(r.leaderIds, ['B']);
    assertEqual(r.reason, null);
    assertEqual(r.entries[0].pugh, null);
  });

  test('equal values share a rank', () => {
    // A 8·7 + 10·8 + 5·4 = 156, equal to B
    const r = evaluate({ ...W, scores: { ...W.scores, 'A:cost': 7, 'A:time': 8, 'A:effort': 4 } });
    assertDeepEqual(ranks(r), [1, 1, 3]);
    assertDeepEqual(r.leaderIds, ['A', 'B']);
  });

  test('a missing score makes a solution incomplete, not zero', () => {
    const r = evaluate({ ...W, scores: without(W.scores, ['C:time']) });
    assertDeepEqual(r.entries[2], { id: 'C', state: 'incomplete', failedIds: [], missing: 1, rank: null, pugh: null, weighted: null });
    assertEqual(r.incompleteCount, 1);
    assertDeepEqual(r.leaderIds, ['B']);
  });
});

suite('Solution selection — Pugh matrix', () => {
  test('counts, net and exclusion', () => {
    const r = evaluate(P);
    const [a, b, c] = r.entries;
    assertDeepEqual(b.pugh, { plus: 2, same: 0, minus: 0, net: 2, weightedNet: 18 });
    assertDeepEqual(a.pugh, { plus: 0, same: 2, minus: 0, net: 0, weightedNet: 0 });
    assertDeepEqual(ranks(r), [2, 1, null]);
    assertDeepEqual([c.state, c.failedIds], ['excluded', ['safety']]);
    assertEqual(b.weighted, null);
  });

  test('the reference leads when all others are negative', () => {
    const r = evaluate({
      ...P,
      mustChecks: { ...P.mustChecks, 'C:safety': 'met' },
      pughRatings: { 'A:B:cost': -1, 'A:B:time': -1, 'A:C:cost': -1, 'A:C:time': -1 },
    });
    assertDeepEqual(r.leaderIds, ['A']);
    assertDeepEqual(ranks(r), [1, 2, 2]);
  });

  test('ratings against another reference do not count', () => {
    const r = evaluate({ ...P, datumId: 'B' });
    assertDeepEqual(r.entries.map((e) => e.state), ['incomplete', 'ranked', 'excluded']);
    assertEqual(r.entries[0].missing, 2);
  });

  test('a failed must check wins over missing ratings', () => {
    const r = evaluate({ ...P, pughRatings: {} });
    assertEqual(r.entries[2].state, 'excluded');
  });

  test('an open must check makes even the reference incomplete', () => {
    const r = evaluate({ ...P, mustChecks: without(P.mustChecks, ['A:safety']) });
    assertDeepEqual([r.entries[0].state, r.entries[0].missing], ['incomplete', 1]);
  });
});

suite('Solution selection — no ranking', () => {
  test('an unrated Pugh matrix has no leader', () => {
    const r = evaluate({ ...P, criteria: P.criteria.slice(1), mustChecks: {}, pughRatings: {} });
    assertEqual(r.reason, 'notEnoughRated');
    assertDeepEqual(r.leaderIds, []);
    assertDeepEqual(ranks(r), [null, null, null]);
  });

  test('a sole survivor leads', () => {
    const r = evaluate({ ...P, mustChecks: { 'A:safety': 'failed', 'B:safety': 'met', 'C:safety': 'failed' } });
    assertDeepEqual(r.leaderIds, ['B']);
    assertEqual(r.reason, null);
    assertDeepEqual(ranks(r), [null, 1, null]);
  });

  test('all excluded', () => {
    const r = evaluate({ ...P, mustChecks: { 'A:safety': 'failed', 'B:safety': 'failed', 'C:safety': 'failed' } });
    assertEqual(r.reason, 'allExcluded');
  });

  test('no weighted criterion', () => {
    assertEqual(evaluate({ ...P, criteria: P.criteria.slice(0, 1) }).reason, 'noWeighted');
    assertEqual(evaluate({ ...W, criteria: [], alternatives: [] }).reason, 'noWeighted');
  });

  test('one solution', () => {
    assertEqual(evaluate({ ...W, alternatives: W.alternatives.slice(0, 1) }).reason, 'tooFew');
  });
});
