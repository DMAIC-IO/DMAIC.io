/**
 * D.Mike — Geometry of filled areas between two edges (fill-geometry.js).
 * Coordinates are pixels: y grows downwards, "above" has the smaller y.
 */
import { suite, test, assertEqual, assertTrue, assertClose, assertDeepEqual } from '../../test-utils.js';
import { fillPolygons, fillProblem, findSeries } from '../../../js/core/chart/fill-geometry.js';

/** Shoelace area of one polygon. */
const area = (p) => Math.abs(p.reduce((sum, [x, y], i) => {
  const [x2, y2] = p[(i + 1) % p.length];
  return sum + x * y2 - x2 * y;
}, 0)) / 2;
const total = (list) => list.reduce((sum, p) => sum + area(p), 0);
const has = (p, x, y) => p.some(([a, b]) => Math.abs(a - x) < 1e-9 && Math.abs(b - y) < 1e-9);

suite('fill-geometry — fillPolygons', () => {
  test('one run over several points is one polygon', () => {
    const r = fillPolygons([[[0, 10], [10, 10], [20, 10]]], 30, null);
    assertEqual(r.above.length, 1);
    assertEqual(r.below.length, 0);
    assertClose(area(r.above[0]), 400);
  });

  test('crossing edges split exactly at the crossing', () => {
    const r = fillPolygons([[[0, 0], [10, 20]]], 10, null);
    assertEqual(r.above.length, 1);
    assertEqual(r.below.length, 1);
    assertTrue(has(r.above[0], 5, 10) && has(r.below[0], 5, 10));
    assertClose(area(r.above[0]), 25);
    assertClose(area(r.below[0]), 25);
  });

  test('edges that only touch stay one polygon', () => {
    const r = fillPolygons([[[0, 0], [5, 10], [10, 0]]], 10, null);
    assertEqual(r.below.length, 0);
    assertClose(total(r.above), 50);
  });

  test('two series fill their common x range', () => {
    const r = fillPolygons([[[0, 0], [10, 0]]], [[[5, 10], [20, 10]]], null);
    assertClose(total(r.above), 50);
  });

  test('two series with different x values interpolate in between', () => {
    const r = fillPolygons([[[0, 0], [10, 10]]], [[[0, 20], [4, 20], [10, 20]]], null);
    assertClose(total(r.above), 150);
  });

  test('an x range clips the area, also when reversed', () => {
    for (const range of [[2, 4], [4, 2]]) {
      assertClose(total(fillPolygons([[[0, 0], [10, 0]]], 10, range).above), 20);
    }
  });

  test('a vertical step is followed', () => {
    const r = fillPolygons([[[0, 0], [5, 0], [5, 5], [10, 5]]], 10, null);
    assertClose(total(r.above), 75);
    assertTrue(r.above.flat(2).every(Number.isFinite));
  });

  test('a vertical step across the other edge separates above and below', () => {
    const r = fillPolygons([[[0, 0], [5, 0], [5, 20], [10, 20]]], 10, null);
    assertClose(total(r.above), 50);
    assertClose(total(r.below), 50);
  });

  test('a descending series fills like the ascending one', () => {
    const up = fillPolygons([[[0, 0], [5, 4], [10, 0]]], 10, null);
    const down = fillPolygons([[[10, 0], [5, 4], [0, 0]]], 10, null);
    assertDeepEqual(down, up);
  });

  test('a gap separates two polygons', () => {
    const r = fillPolygons([[[0, 0], [2, 0]], [[6, 0], [8, 0]]], 10, null);
    assertEqual(r.above.length, 2);
    assertClose(total(r.above), 40);
  });

  test('identical edges enclose nothing', () => {
    assertDeepEqual(fillPolygons([[[0, 5], [10, 5]]], 5, null), { above: [], below: [] });
  });
});

suite('fill-geometry — fillProblem', () => {
  const series = (extra = {}) => [
    { name: 'A', x: [0, 1], y: [1, 2] },
    { name: 'B', x: [2, 3], y: [1, 2], ...extra },
  ];
  const fill = (extra = {}) => ({ series: 'A', to: 'value', value: 0, zone: 'all', ...extra });
  const withX = (x) => fillProblem(fill(), [{ name: 'A', x, y: x }]);

  test('a drawable area has no problem', () => assertEqual(fillProblem(fill(), series()), null));

  test('an unknown series is missing', () => {
    assertEqual(fillProblem(fill({ series: 'X' }), series()), 'missing');
    assertEqual(fillProblem(fill({ to: 'series', toSeries: 'X' }), series()), 'missing');
  });

  test('a hidden series hides the area', () => {
    assertEqual(fillProblem(fill({ to: 'series', toSeries: 'B' }), series({ visible: false })), 'hidden');
  });

  test('x running back and forth is ambiguous, steps and descending are not', () => {
    assertEqual(withX([1, 3, 2]), 'order');
    assertEqual(withX([1, 1, 2]), null);
    assertEqual(withX([3, 2, 1]), null);
  });

  test('no common x range', () => {
    assertEqual(fillProblem(fill({ to: 'series', toSeries: 'B' }), series()), 'noOverlap');
    assertEqual(fillProblem(fill({ xMin: 50 }), series()), 'noOverlap');
    assertEqual(fillProblem(fill({ xMin: 0.8, xMax: 0.2 }), series()), null, 'reversed range');
  });

  test('a stale second series does not count for a value edge', () => {
    assertEqual(fillProblem(fill({ toSeries: 'X' }), series()), null);
  });

  test('a renamed series is found by its key', () => {
    const list = [{ name: 'New', key: 'Old', x: [0], y: [0] }, { name: 'Old', key: 'Other', x: [0], y: [0] }];
    assertEqual(findSeries(list, 'Old'), list[0]);
    assertEqual(findSeries([{ name: 'A' }], 'A').name, 'A');
  });

  test('a name reference from before keys still resolves', () => {
    const list = [{ key: 'r1', name: 'Temp', x: [0], y: [0] }];
    assertEqual(findSeries(list, 'Temp'), list[0]);
  });

  test('a key reference survives the rename of the series', () => {
    const list = [{ key: 'r1', name: 'Temperature', x: [0], y: [0] }];
    assertEqual(findSeries(list, 'r1'), list[0]);
    assertEqual(findSeries(list, 'gone'), undefined);
  });

  test('a name reference to a series renamed through the editor label resolves by its source name', () => {
    const list = [{ key: 'r1', name: 'Shown', sourceName: 'Y', x: [0], y: [0] }];
    assertEqual(findSeries(list, 'Y'), list[0]);
  });

  test('a shown name match wins over the source name of another series', () => {
    const list = [{ name: 'B', sourceName: 'A', x: [0], y: [0] }, { name: 'A', x: [0], y: [0] }];
    assertEqual(findSeries(list, 'A'), list[1]);
  });

  test('a key match wins over a name match of another series', () => {
    const list = [{ key: 'r2', name: 'r1', x: [0], y: [0] }, { key: 'r1', name: 'Other', x: [0], y: [0] }];
    assertEqual(findSeries(list, 'r1'), list[1]);
  });
});
