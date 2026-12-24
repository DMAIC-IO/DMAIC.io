/**
 * D.Mike — core/stats-panel.js: computeStats and computeCI. DOM-free half of
 * core/stats-panel.test.js (the rendered table stays in the browser bridge).
 */
import { suite, test, assertAlmostEqual, assertEqual } from '../test-utils.js';
import { computeCI, computeStats } from '../../js/core/stats-panel.js';

suite('Stats panel — ein Wert', () => {
  test('computeStats with equal values: skewness and kurtosis are undefined (0/0), the spread is 0', () => {
    // 0.1 three times: the mean is not exactly 0.1, so the moments are not exactly 0.
    for (const values of [[5], [4, 4, 4], [0.1, 0.1, 0.1]]) {
      const st = computeStats(values);
      assertEqual(st.skewness, null, `skewness of ${values}`);
      assertEqual(st.kurtosis, null, `kurtosis of ${values}`);
      assertEqual(st.range, 0);
    }
    assertEqual(computeStats([1, 2, 3]).skewness, 0);
  });

  test('computeStats mit einem Wert: nicht endliche Kennzahlen sind null', () => {
    const st = computeStats([5]);
    assertEqual(st.n, 1);
    assertEqual(st.mean, 5);
    for (const k of ['variance', 'stddev', 'seMean']) assertEqual(st[k], null, k);
    for (const v of Object.values(st)) assertEqual(v === null || Number.isFinite(v), true);
  });
});

suite('Stats panel — quartiles and standard error', () => {
  // R 4: quantile(x, c(.25, .75)) — type 7, linear interpolation with n − 1.
  // Minitab (type 6, n + 1) gives 1.25 / 3.75 and 2 / 6 for the first two.
  for (const [x, q1, q3] of [
    [[1, 2, 3, 4], 1.75, 3.25], [[7, 1, 4, 2, 5, 3, 6], 2.5, 5.5], [[10, 20], 12.5, 17.5], [[5], 5, 5],
  ]) {
    test(`quartiles of ${x} as in R type 7`, () => {
      const st = computeStats(x);
      assertAlmostEqual(st.q1, q1, 1e-12);
      assertAlmostEqual(st.q3, q3, 1e-12);
    });
  }

  test('standard error of the mean: s / √n', () => {
    assertAlmostEqual(computeStats([1, 2, 3, 4, 5]).seMean, Math.sqrt(2.5) / Math.sqrt(5), 1e-12);
  });
});

suite('Stats panel — variance/SD CI', () => {
  test('df = 9 matches qchisq(0.025/0.975, 9)', () => {
    const ci = computeCI({ n: 10, mean: 0, stddev: 2, variance: 4 }, 0.95);
    assertAlmostEqual(ci.variance[0], 36 / 19.022768, { relative: 1e-5 }, 'var lower');
    assertAlmostEqual(ci.variance[1], 36 / 2.7003895, { relative: 1e-5 }, 'var upper');
    assertAlmostEqual(ci.stddev[0], Math.sqrt(36 / 19.022768), { relative: 1e-5 }, 'sd lower');
  });

  test('df = 1 still yields a variance CI (χ²(0.025; 1) = 0.000982 > 0)', () => {
    const ci = computeCI({ n: 2, mean: 1, stddev: Math.SQRT1_2, variance: 0.5 }, 0.95);
    assertEqual(Array.isArray(ci.variance), true, 'variance CI present');
    assertAlmostEqual(ci.variance[1], 0.5 / 0.000982069, { relative: 1e-5 }, 'var upper');
  });
});
