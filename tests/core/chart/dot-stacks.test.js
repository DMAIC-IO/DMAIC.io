/**
 * Dot plot math: stack columns and dot size (core/chart/dot-stacks.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { stackColumns, logStackColumns, dotLayout, MAX_COLUMNS } from '../../../js/core/chart/dot-stacks.js';

const g = (...values) => ({ values });
const at = (s) => s.columns.map((c) => c.at);
const counts = (s, gi = 0) => s.columns.map((c) => c.counts[gi]);
const total = (s, gi = 0) => counts(s, gi).reduce((a, b) => a + b, 0);

suite('dot-stacks: columns', () => {
  test('integers stand on their exact values', () => {
    const s = stackColumns([g(3, 1, 2, 3, 2, 3)]);
    assertEqual(s.exact, true);
    assertDeepEqual(at(s), [1, 2, 3]);
    assertDeepEqual(counts(s), [1, 2, 3]);
    assertDeepEqual([s.columns[0].lo, s.columns[0].hi], [1, 1]);
  });

  test('values off a 1/2/5 grid keep their position while they are far enough apart', () => {
    assertDeepEqual(at(stackColumns([g(0.25, 0.75, 1.5, 0.25)])), [0.25, 0.75, 1.5]);
  });

  test('dense values fall into classes centred on multiples of a nice width', () => {
    const s = stackColumns([g(...Array.from({ length: 401 }, (_, i) => i / 100))]);
    assertEqual(s.exact, false);
    assertEqual(s.width, 0.1);
    assertEqual(s.columns.length, 41);
    assertDeepEqual(at(s).slice(0, 4), [0, 0.1, 0.2, 0.3]);
    assertDeepEqual([s.columns[3].lo, s.columns[3].hi], [0.25, 0.35]);
    assertEqual(total(s), 401);
  });

  test('groups share the columns', () => {
    const s = stackColumns([g(1, 2, 2), g(2, 4)]);
    assertDeepEqual(at(s), [1, 2, 4]);
    assertDeepEqual([counts(s, 0), counts(s, 1)], [[1, 2, 0], [0, 1, 1]]);
  });

  test('all values equal: one column; no values: none', () => {
    const s = stackColumns([g(7, 7, 7)]);
    assertDeepEqual([at(s), counts(s), s.exact], [[7], [3], true]);
    assertDeepEqual(stackColumns([g()]).columns, []);
    assertDeepEqual(stackColumns([]).columns, []);
  });

  test('float noise does not split a stack', () => {
    const s = stackColumns([g(0.1 + 0.2, 0.3, 0.4, 0.5)]);
    assertEqual(s.exact, true);
    assertDeepEqual(counts(s), [2, 1, 1]);
  });

  test('a given width applies, also to negative values', () => {
    const s = stackColumns([g(-2.4, -1.6, 0.4, 1)], 2);
    assertDeepEqual([s.width, s.exact, s.applied], [2, false, true]);
    assertDeepEqual(at(s), [-2, 0, 2]);
    assertDeepEqual(counts(s), [2, 1, 1]);
    assertTrue(Object.is(s.columns[1].at, 0), 'no negative zero');
  });

  test('a width with too many columns is not applied, the automatic one is', () => {
    const s = stackColumns([g(0, 1000)], 1000 / (MAX_COLUMNS + 1));
    assertEqual(s.applied, false);
    assertDeepEqual(at(s), [0, 1000]);
    assertEqual(stackColumns([g(0, 1000)], 1000 / MAX_COLUMNS).applied, true);
  });

  test('tiny and huge magnitudes keep every value', () => {
    for (const f of [1e-9, 1e9]) {
      const s = stackColumns([g(...Array.from({ length: 500 }, (_, i) => (5 + Math.sin(i)) * f))]);
      assertEqual(total(s), 500);
      assertTrue(s.columns.length > 20 && s.columns.length < 110, `${s.columns.length} columns`);
    }
  });
});

suite('dot-stacks: dot size', () => {
  test('the diameter follows the tightest of column, row and largest size', () => {
    assertDeepEqual(dotLayout({ columnPx: 40, rowPx: 300, maxCount: 3, maxSize: 10 }), { size: 10, perDot: 1 });
    assertDeepEqual(dotLayout({ columnPx: 7, rowPx: 300, maxCount: 3, maxSize: 10 }), { size: 7, perDot: 1 });
    assertDeepEqual(dotLayout({ columnPx: 40, rowPx: 60, maxCount: 10, maxSize: 10 }), { size: 6, perDot: 1 });
  });

  test('below 4 px one dot stands for the fewest values that fit', () => {
    const { size, perDot } = dotLayout({ columnPx: 40, rowPx: 100, maxCount: 60, maxSize: 10 });
    assertEqual(perDot, 5);
    assertTrue(size * Math.ceil(60 / perDot) <= 100 && size >= 4, `size ${size}`);
    assertEqual(dotLayout({ columnPx: 40, rowPx: 100, maxCount: 5000, maxSize: 10 }).perDot, 200);
  });

  test('a row lower than one dot still ends with one dot per stack', () => {
    const { size, perDot } = dotLayout({ columnPx: 40, rowPx: 2, maxCount: 7, maxSize: 10 });
    assertEqual(perDot, 10);
    assertEqual(size, 4);
  });

  test('a smaller chosen size lowers the limit', () => {
    assertDeepEqual(dotLayout({ columnPx: 40, rowPx: 90, maxCount: 30, maxSize: 3 }), { size: 3, perDot: 1 });
  });
});

suite('dot-stacks: columns on a log axis', () => {
  test('values far enough apart keep their exact position', () => {
    const s = logStackColumns([{ values: [1, 10, 10, 100, 1000] }]);
    assertEqual(s.exact, true);
    assertDeepEqual(s.columns.map((c) => [c.at, c.counts[0]]), [[1, 1], [10, 2], [100, 1], [1000, 1]]);
  });

  test('dense values stand in classes of equal width in decades', () => {
    const values = Array.from({ length: 400 }, (_, i) => 10 ** (i / 100));
    const s = logStackColumns([{ values }]);
    assertEqual(s.exact, false);
    assertEqual(s.columns.reduce((n, c) => n + c.counts[0], 0), 400);
    for (const c of s.columns) assertEqual(Math.abs(Math.log10(c.hi / c.lo) - s.width) < 1e-9, true);
  });

  test('values ≤ 0 are left out', () => {
    assertDeepEqual(logStackColumns([{ values: [-1, 0, 5] }]).columns.map((c) => c.at), [5]);
  });
});

suite('dot-stacks: values on a class edge', () => {
  const inner = (values, width) => stackColumns([{ values }], width).columns.slice(1, -1).map((c) => c.counts[0]);

  test('float noise does not decide the class: every edge value goes up', () => {
    const twentieths = Array.from({ length: 21 }, (_, i) => i / 20);
    assertDeepEqual([...new Set(inner(twentieths, 0.1))], [2]);
    const hundredths = Array.from({ length: 401 }, (_, i) => i / 100);
    assertDeepEqual([...new Set(inner(hundredths))], [10]);
  });

  test('columns of large values keep their own position', () => {
    const values = Array.from({ length: 12 }, (_, i) => 1.7e12 + i);
    assertEqual(new Set(stackColumns([{ values }], 1).columns.map((c) => c.at)).size, 12);
  });
});
