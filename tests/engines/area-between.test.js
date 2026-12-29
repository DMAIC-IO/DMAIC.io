/**
 * Area between two edges: against SciPy (trapezoid, quad), sign, x range,
 * steps and large offsets.
 */
import { suite, test, assertAlmostEqual, assertClose, assertDeepEqual, assertEqual } from '../test-utils.js';
import { areaBetween } from '../../js/engines/area-between.js';

const data = await (await fetch(new URL('../fixtures/regression/area-between.fixtures.json', import.meta.url))).json();
const zip = ({ x, y }) => x.map((v, i) => [v, y[i]]);

suite('area-between', () => {
  for (const tc of data.test_cases) {
    test(`${tc.id}: ${tc.description}`, () => {
      const { a, b, range } = tc.inputs;
      const r = areaBetween(zip(a), typeof b === 'number' ? b : zip(b), range ?? undefined);
      const got = { ...r, area: r.above + r.below };
      for (const [key, value] of Object.entries(tc.expected)) assertAlmostEqual(got[key], value, data.tolerances.default, key);
    });
  }

  test('parts above and below do not cancel, the net value does', () => {
    assertDeepEqual(areaBetween([[0, -1], [2, 1]], 0), { above: 0.5, below: 0.5, net: 0, xFrom: 0, xTo: 2 });
  });

  test('swapped edges swap the sides', () => {
    const p = [[0, 1], [3, 5], [4, 0]];
    const q = [[0, 2], [4, 2]];
    const r = areaBetween(p, q);
    const s = areaBetween(q, p);
    assertClose(r.above, s.below, 1e-12);
    assertClose(r.net, -s.net, 1e-12);
  });

  test('a vertical step adds nothing', () => {
    assertDeepEqual(areaBetween([[0, 1], [5, 1], [5, 3], [10, 3]], 0), { above: 20, below: 0, net: 20, xFrom: 0, xTo: 10 });
  });

  test('large offsets of x and y keep their digits', () => {
    const t = 1.7e12;
    const r = areaBetween([[t, 1e9 + 0.5], [t + 1000, 1e9 + 0.5], [t + 2000, 1e9 - 0.5]], 1e9);
    assertClose(r.above, 625, 1e-9);
    assertClose(r.below, 125, 1e-9);
  });

  test('without a common x range there is no size', () => {
    assertEqual(areaBetween([[0, 1], [1, 1]], [[1, 0], [2, 0]]), null);
    assertEqual(areaBetween([[0, 1], [1, 1]], 0, [5, Infinity]), null);
  });

  test('identical edges have the size 0', () => {
    assertDeepEqual(areaBetween([[0, 2], [4, 2]], 2), { above: 0, below: 0, net: 0, xFrom: 0, xTo: 4 });
  });
});
