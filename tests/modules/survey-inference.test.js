/**
 * Survey builder: intervals and group tests (domain/inference.js) against
 * values computed by SciPy and statsmodels (fixtures/survey/), and what
 * cannot be tested.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../test-utils.js';
import {
  shareInterval, meanInterval, countsTest, ratingsTest, adjusted, withIntervals,
} from '../../js/modules/survey-builder/domain/inference.js';
import { groupComparison, questionStats } from '../../js/modules/survey-builder/domain/stats.js';
import { SURVEY, RESPONSES, q, resp } from './fixtures/survey-fixture.js';

const FIXTURES = await (await fetch(new URL('../fixtures/survey/comparison.fixtures.json', import.meta.url), { cache: 'no-cache' })).json();
const TOLERANCE = 1e-7;
const ids = (list) => list.map((_, i) => `g${i + 1}`);

/** @type {Record<string, (inputs: any) => any>} */
const RUN = {
  tables: ({ tables }) => adjusted(tables.map((t) => countsTest(ids(t), t))),
  ratings: ({ rows }) => adjusted(rows.map((r) => ratingsTest(ids(r), r))),
  share: ({ count, n }) => shareInterval(count, n),
  mean: ({ dist }) => meanInterval(dist),
};

suite('survey-inference — against SciPy and statsmodels', () => {
  for (const c of FIXTURES.test_cases) {
    test(c.id, () => {
      const got = RUN[c.kind](c.inputs);
      assertEqual(got.length, c.expected.length);
      c.expected.forEach((want, i) => {
        if (typeof want === 'number') { assertClose(got[i], want, TOLERANCE); return; }
        assertEqual(got[i].method, want.method);
        assertClose(got[i].pRaw, want.pRaw, TOLERANCE);
        assertClose(got[i].pValue, want.pValue, TOLERANCE);
        assertEqual(got[i].significant, want.pValue < 0.05);
      });
    });
  }
});

suite('survey-inference — intervals', () => {
  test('no base, one answer or no spread: no interval', () => {
    assertEqual(shareInterval(0, 0), null);
    assertEqual(meanInterval([0, 0, 0, 0, 0]), null);
    assertEqual(meanInterval([0, 0, 1, 0, 0]), null);
    assertEqual(meanInterval([0, 0, 0, 7, 0]), null);
  });

  test('the interval of a mean stays on the scale', () => {
    const [lower, upper] = meanInterval([0, 0, 0, 1, 2]);
    assertTrue(lower > 1 && lower < 4.6, String(lower));
    assertEqual(upper, 5);
  });

  test('a share is certain over the same base as the share itself', () => {
    const question = SURVEY.sections[0].questions.find((x) => x.id === 'm');
    const s = withIntervals(questionStats(SURVEY, question, RESPONSES));
    assertDeepEqual(s.options[0].ci, shareInterval(s.options[0].count, s.n));
    assertDeepEqual(s.otherCi, shareInterval(2, 5));
  });
});

suite('survey-inference — what can be tested', () => {
  test('groups below five usable answers are left out and named', () => {
    const t = countsTest(['a', 'b', 'c'], [[4, 3], [1, 6], [2, 2]]);
    assertDeepEqual([t.method, t.n, t.leftOut], ['fisher', 14, ['c']]);
  });

  test('fewer than two groups left: no test, with the reason', () => {
    const t = adjusted([countsTest(['a', 'b'], [[4, 3], [2, 2]])])[0];
    assertDeepEqual([t.method, t.reason, t.pValue, t.significant, t.leftOut], [null, 'groups', null, false, ['b']]);
    assertEqual(countsTest([], []).reason, 'groups');
  });

  test('all answers alike: no test, with the reason', () => {
    assertEqual(countsTest(['a', 'b'], [[6, 0], [7, 0]]).reason, 'constant');
    assertEqual(ratingsTest(['a', 'b'], [[0, 0, 0, 6, 0], [0, 0, 0, 5, 0]]).reason, 'constant');
  });

  test('small expected counts in a larger table: p-value marked as approximate', () => {
    assertEqual(countsTest(['a', 'b'], [[3, 1, 1], [1, 2, 3]]).approximate, true);
    assertEqual(countsTest(['a', 'b'], [[20, 15, 15], [15, 20, 15]]).approximate, false);
    assertEqual(countsTest(['a', 'b'], [[4, 1], [1, 4]]).approximate, false, 'Fisher is exact');
  });

  test('Holm counts only the tests that ran', () => {
    const one = countsTest(['a', 'b'], [[9, 3], [2, 10]]);
    const none = countsTest(['a', 'b'], [[6, 0], [7, 0]]);
    assertEqual(adjusted([none, one])[1].pValue, one.pRaw);
  });
});

suite('survey-inference — in the group comparison', () => {
  /** Six answers per group: A chooses m1 and rates high, B neither; two of B skip m. */
  const survey = {
    ...SURVEY,
    sections: [{ ...SURVEY.sections[0], questions: [
      ...SURVEY.sections[0].questions,
      q('s', 'single', { options: [{ id: 's1', text: 'S1' }, { id: 's2', text: 'S2' }], other: true }),
    ] }],
  };
  const many = [
    ...[1, 2, 3, 4, 5, 6].map((i) => resp(`a${i}`, { g: 'ga', m: { ids: ['m1'], other: null }, r: { r1: 5, r2: 3 }, k: { k1: { f: 1, d: 5, w: null } }, s: 's1' })),
    ...[1, 2, 3, 4, 5, 6].map((i) => resp(`b${i}`, {
      g: 'gb', ...(i > 2 ? { m: { ids: ['m2'], other: null } } : {}), r: { r1: i > 3 ? 1 : 2, r2: 'na' }, k: { k1: { f: 3, d: 3, w: null } },
      ...(i === 1 ? {} : { s: i === 2 ? { other: 'x' } : 's2' }),
    })),
  ];
  const part = (id, list = many) => groupComparison(survey, list, 'g').questions.find((x) => x.questionId === id);

  test('single: one test, over those who answered, „Sonstiges“ as a category', () => {
    const s = part('s');
    assertDeepEqual([s.test.method, s.test.n, s.test.leftOut], ['chi-square', 11, []]);
    assertEqual(s.options[0].test, undefined);
  });

  test('multi: one test per option, over the base of the shares', () => {
    const m = part('m');
    assertEqual(m.test, undefined);
    assertDeepEqual(m.options.map((o) => [o.test.method, o.test.n]), [['fisher', 12], ['fisher', 12]]);
    assertDeepEqual(m.options[0].intervals[1], shareInterval(0, 6));
    assertDeepEqual(m.options[0].shares, [1, 0]);
  });

  test('rating: one test per row; „k. A.“ takes a group out', () => {
    const [r1, r2] = part('r').rows;
    assertDeepEqual([r1.test.method, r1.test.significant, r1.test.n], ['kruskal-wallis', true, 12]);
    assertDeepEqual([r2.test.reason, r2.test.leftOut], ['groups', ['gb']]);
    assertDeepEqual(r1.cells[1].ci, meanInterval([3, 3, 0, 0, 0]));
  });

  test('kano: one test per row over the categories', () => {
    const [k1] = part('k').rows;
    assertDeepEqual([k1.test.method, k1.test.n, k1.test.significant], ['fisher', 12, true]);
  });

  test('five answers are too few for two groups', () => {
    assertDeepEqual(part('r', RESPONSES).rows.map((r) => r.test.reason), ['groups', 'groups']);
  });
});
