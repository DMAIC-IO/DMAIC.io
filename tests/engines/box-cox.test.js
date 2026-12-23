/**
 * D.Mike — Box-Cox engine: transformation, slope and estimated lambda.
 */
import { suite, test, assertAlmostEqual, assertEqual, assertTrue } from '../test-utils.js';
import { boxCox, boxCoxDerivative, boxCoxInverse, estimateBoxCoxLambda, numericProblem } from '../../js/engines/box-cox-engine.js';
import { andersonDarling, andersonDarlingOrdered } from '../../js/engines/normality-test-engine.js';
import { optimizeBoxCox } from '../../js/modules/data-transformation/domain/transforms.js';

/** 40 Weibull values (k = 1.5, scale 5) in mixed order. */
const SKEWED = [0.27, 3.459, 7.895, 2.431, 5.791, 1.398, 4.404, 13.389, 3.282, 7.445, 2.263, 5.53, 1.212, 4.204, 11.046,
  3.109, 7.049, 2.095, 5.283, 1.016, 4.011, 9.868, 2.937, 6.693, 1.925, 5.049, 0.804, 3.823, 9.053, 2.767, 6.369, 1.753,
  4.825, 0.567, 3.639, 8.419, 2.599, 6.07, 1.578, 4.611];

suite('box-cox engine', () => {
  test('boxCox: natural logarithm at 0, power elsewhere', () => {
    assertEqual(boxCox(Math.E, 0), 1);
    assertEqual(boxCox(4, 0.5), 2);
  });
  test('boxCox increases for a negative lambda too', () => {
    assertTrue(boxCox(3, -2) > boxCox(2, -2));
  });
  test('boxCoxDerivative is the slope of boxCox', () => {
    for (const lam of [-1, 0, 0.5, 2]) {
      const slope = (boxCox(3 + 1e-5, lam) - boxCox(3 - 1e-5, lam)) / 2e-5;
      assertAlmostEqual(boxCoxDerivative(3, lam), slope, 1e-8);
    }
  });
  test('the estimate is the one of data-transformation, whatever the order', () => {
    assertEqual(estimateBoxCoxLambda(SKEWED), 0.4);
    assertEqual(estimateBoxCoxLambda([...SKEWED].reverse()), 0.4);
    assertEqual(optimizeBoxCox(SKEWED), 0.4);
  });
  test('without positive values the estimate is 1', () => {
    assertEqual(estimateBoxCoxLambda([0, 1, 2, 3]), 1);
  });
  test('andersonDarlingOrdered equals andersonDarling to the last digit', () => {
    const order = SKEWED.map((_, i) => i).sort((a, b) => SKEWED[a] - SKEWED[b]);
    for (const l of [-1, 0, 0.45, 2]) {
      const t = SKEWED.map((x) => boxCox(x, l));
      assertEqual(andersonDarlingOrdered(t, order), andersonDarling(t).statisticAdj);
    }
    assertTrue(Number.isNaN(andersonDarlingOrdered([2, 2, 2], [0, 1, 2])), 'equal values');
    assertEqual(estimateBoxCoxLambda([1, 5]), 1, 'fewer than three values');
  });
  test('boxCoxInverse undoes the transformation; outside its range the end of the range', () => {
    for (const l of [-1, -0.3, 0, 0.5, 2]) for (const x of [0.2, 1, 7]) assertAlmostEqual(boxCoxInverse(boxCox(x, l), l), x, 1e-12);
    assertEqual(boxCoxInverse(-10, 0.5), 0);
    assertEqual(boxCoxInverse(10, -0.5), Infinity);
  });
  test('numericProblem names overflow and lost precision', () => {
    const big = [100000, 100001, 100002];
    assertEqual(numericProblem(big, big.map((x) => boxCox(x, -3))), 'errPrecision');
    assertEqual(numericProblem([1, 2], [1, Infinity]), 'errOverflow');
    assertEqual(numericProblem(SKEWED, SKEWED.map(Math.log)), null);
  });
  test('10,000 values take less than 500 ms', () => {
    const data = Array.from({ length: 10000 }, (_, i) => 5 * (-Math.log(1 - (((i * 7919) % 10000) + 0.5) / 10000)) ** (1 / 1.5));
    // The best of up to five runs: a busy machine must not fail the test.
    let best = Infinity;
    for (let i = 0; i < 5 && best >= 500; i++) {
      const start = performance.now();
      assertEqual(estimateBoxCoxLambda(data), 0.4);
      best = Math.min(best, performance.now() - start);
    }
    assertTrue(best < 500, `lambda search too slow: ${best} ms`);
  });
});
