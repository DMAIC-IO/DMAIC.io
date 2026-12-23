/**
 * Least-squares line of one x: against NumPy (`polyfit`), with a large offset,
 * and the cases without a line.
 */
import { suite, test, assertEqual, assertClose, assertDeepEqual } from '../test-utils.js';
import { linearFit, fitValue } from '../../js/engines/linear-fit.js';

suite('linear-fit', () => {
  test('intercept, slope and R² as NumPy gives them', () => {
    const f = linearFit([1, 2, 3, 4, 5], [2.1, 3.9, 6.2, 7.8, 10.1]);
    assertEqual(f.problem, null);
    assertEqual(f.n, 5);
    assertClose(f.intercept, 0.05, 1e-12);
    assertClose(f.slope, 1.99, 1e-12);
    assertClose(f.r2, 0.997305328900977, 1e-12);
    assertDeepEqual([f.xMin, f.xMax], [1, 5]);
  });

  test('a large x offset keeps its digits', () => {
    const f = linearFit([1e9 + 1, 1e9 + 2, 1e9 + 3, 1e9 + 4], [3, 5, 4, 8]);
    assertClose(f.slope, 1.4, 1e-12);
    assertClose(f.r2, 0.7, 1e-12);
    assertClose(fitValue(f, 1e9 + 1), 2.9, 1e-12);
  });

  test('all y equal: a flat line without R²', () => {
    const f = linearFit([1, 2, 3], [0.1, 0.1, 0.1]);
    assertEqual(f.problem, null);
    assertEqual(f.slope, 0);
    assertClose(f.intercept, 0.1, 1e-15);
    assertEqual(f.r2, null);
  });

  test('fewer than three points or one x value: the reason, no figures', () => {
    const few = linearFit([1, 2], [3, 4]);
    assertDeepEqual([few.problem, few.n, few.slope, few.intercept, few.r2], ['tooFew', 2, null, null, null]);
    assertEqual(linearFit([], []).problem, 'tooFew');
    assertEqual(linearFit([0.1, 0.1, 0.1], [1, 2, 3]).problem, 'constantX');
  });
});
