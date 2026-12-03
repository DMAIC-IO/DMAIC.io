import { suite, test, assertEqual, assertClose, assertDeepEqual } from '../../test-utils.js';
import { scanSurface, evalModel, usedCoefficients } from '../../../js/modules/contour-plot/domain/surface.js';

const RANGE = { xMin: 0, xMax: 2, yMin: 0, yMax: 2 };

suite('contour-plot scanSurface', () => {
  test('findet das Maximum einer nach unten offenen Parabel', () => {
    const r = scanSurface((x, y) => 10 - x * x - y * y, { xMin: -1, xMax: 1, yMin: -1, yMax: 1 }, 21);
    assertClose(r.zMax, 10, 1e-12);
    assertClose(r.optimum.x, 0, 1e-12);
    assertClose(r.optimum.y, 0, 1e-12);
    assertClose(r.zMin, 8, 1e-12);
    assertEqual(r.grid.length, 21);
  });

  // z = x + 10y on {0, 1, 2}²: smallest value 0 at (0, 0), largest 22 at (2, 2).
  test('goal min: the optimum is the smallest value, zMin and zMax stay', () => {
    const f = (x, y) => x + 10 * y;
    assertDeepEqual(scanSurface(f, RANGE, 3, 'max').optimum, { x: 2, y: 2, z: 22 });
    const r = scanSurface(f, RANGE, 3, 'min');
    assertDeepEqual(r.optimum, { x: 0, y: 0, z: 0 });
    assertEqual(r.zMin, 0);
    assertEqual(r.zMax, 22);
  });

  test('equal optima: the first in grid order (top left) counts for both goals', () => {
    for (const goal of ['max', 'min']) {
      assertDeepEqual(scanSurface(() => 5, RANGE, 3, goal).optimum, { x: 0, y: 2, z: 5 });
    }
  });

  // The column x = 0 is invalid; what remains is z = x, so 1 to 2.
  test('NaN, ±Infinity and null are gaps and do not count', () => {
    for (const bad of [NaN, Infinity, -Infinity, null]) {
      const r = scanSurface((x) => (x === 0 ? bad : x), RANGE, 3, 'min');
      assertDeepEqual(r.grid, [[null, 1, 2], [null, 1, 2], [null, 1, 2]]);
      assertEqual(r.zMin, 1);
      assertEqual(r.zMax, 2);
      assertDeepEqual(r.optimum, { x: 1, y: 2, z: 1 });
    }
  });

  test('no valid value: no bounds and no optimum', () => {
    const r = scanSurface(() => NaN, RANGE, 2);
    assertDeepEqual(r, { grid: [[null, null], [null, null]], zMin: null, zMax: null, optimum: null });
  });
});

suite('contour-plot evalModel', () => {
  const b = [1, 2, 3, 4, 5, 6];

  // x = 2, y = 3: 1 + 4 + 9 + 16 + 45 + 36 = 111; without the squares 1 + 4 + 9 + 36 = 50.
  test('quadratic uses all six coefficients, interaction leaves out the squares', () => {
    assertEqual(evalModel({ modelType: 'quadratic', b, customFormula: '' }, 2, 3), 111);
    assertEqual(evalModel({ modelType: 'interaction', b, customFormula: '' }, 2, 3), 50);
  });

  test('custom uses the formula; an invalid value is null', () => {
    assertEqual(evalModel({ modelType: 'custom', b, customFormula: 'x*y' }, 2, 3), 6);
    assertEqual(evalModel({ modelType: 'custom', b, customFormula: 'foo(x)' }, 2, 3), null);
    assertEqual(evalModel({ modelType: 'custom', b, customFormula: 'log(x)' }, -1, 3), null);
  });

  test('usedCoefficients: six for quadratic, b0 b1 b2 b5 for interaction, none for custom', () => {
    assertDeepEqual([...usedCoefficients('quadratic')], [0, 1, 2, 3, 4, 5]);
    assertDeepEqual([...usedCoefficients('interaction')], [0, 1, 2, 5]);
    assertDeepEqual([...usedCoefficients('custom')], []);
  });
});
