/**
 * Helpers shared by the regression course widgets: on-screen pixel ratio,
 * square residual shapes, point stepper index and the pivot slope clamp.
 */
import { suite, test, assertEqual, assertClose, assertTrue } from '../../test-utils.js';
import { PEOPLE } from '../../../js/pages/training/correlation-data.js';
import { regressionStats } from '../../../js/pages/training/regression-data.js';
import {
  measurePixelRatio,
  squareShape,
  cycleIndex,
  clampPivotSlope,
} from '../../../js/pages/training/widgets/regression-shared.js';

suite('regression shared helpers', () => {
  test('cycleIndex steps through the points and wraps', () => {
    assertEqual(cycleIndex(-1, 17, 1), 0);
    assertEqual(cycleIndex(-1, 17, -1), 16);
    assertEqual(cycleIndex(16, 17, 1), 0);
    assertEqual(cycleIndex(0, 17, -1), 16);
    assertEqual(cycleIndex(5, 17, 1), 6);
  });

  test('squareShape spans the residual times the ratio to the right', () => {
    const s = squareShape(170, 40, 42, 0.5, 'k');
    assertEqual(s.kind, 'rect');
    assertEqual(s.key, 'k');
    assertClose(s.x1 - s.x0, 1, 1e-12);
    assertEqual(s.x0, 170);
    assertEqual(s.y0, 40);
    assertEqual(s.y1, 42);
    assertClose(squareShape(170, 42, 40, 0.5, 'k').x1, 171, 1e-12);
  });

  test('clampPivotSlope keeps the handle reachable and honours a span', () => {
    const st = regressionStats(PEOPLE.x, PEOPLE.y);
    assertEqual(clampPivotSlope(st, -0.1, [35, 49], [0, 0.44]), 0);
    assertEqual(clampPivotSlope(st, 0.5, [35, 49], [0, 0.44]), 0.44);
    assertEqual(clampPivotSlope(st, 0.27, [35, 49], [0, 0.44]), 0.27);
    const hi = (49 - st.meanY) / (192 - st.meanX);
    assertClose(clampPivotSlope(st, 2, [35, 49]), Math.round(hi * 1e6) / 1e6, 1e-6);
  });

  test('measurePixelRatio without a chart is NaN', () => {
    assertTrue(Number.isNaN(measurePixelRatio(null, '.x', { xMin: 0, xMax: 1, yMin: 0, yMax: 1 })));
  });
});
