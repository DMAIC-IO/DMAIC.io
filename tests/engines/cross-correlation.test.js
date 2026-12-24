/**
 * Cross-correlation: values against statsmodels, the sign of the lag, gaps
 * and the default for the largest lag.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose } from '../test-utils.js';
import { crossCorrelation, defaultMaxLag } from '../../js/engines/cross-correlation-engine.js';

const { test_cases: cases } = await (await fetch(new URL('../fixtures/regression/cross-correlation.fixtures.json', import.meta.url))).json();

/** @param {any} res @param {number} lag @returns {number|null} */
const at = (res, lag) => res.r[res.lags.indexOf(lag)];

suite('Cross-correlation', () => {
  for (const c of cases) {
    test(`${c.id}: values and limit as statsmodels`, () => {
      const { x, y, maxLag, confidenceLevel } = c.inputs;
      const res = crossCorrelation(x, y, { maxLag, confidenceLevel });
      assertEqual(res.n, c.expected.n);
      assertEqual(res.lags[0], -maxLag);
      assertEqual(res.r.length, 2 * maxLag + 1);
      c.expected.r.forEach((v, i) => assertClose(res.r[i], v, 1e-10));
      assertClose(res.limit, c.expected.limit, 1e-8);
    });
  }

  test('a positive lag means that X runs ahead', () => {
    const x = [1, 5, 2, 8, 3, 9, 4, 1, 7, 2];
    const y = [4, ...x.slice(0, -1)];
    const res = crossCorrelation(x, y, { maxLag: 3 });
    assertEqual(res.strongest.lag, 1);
    assertEqual(crossCorrelation(y, x, { maxLag: 3 }).strongest.lag, -1);
    assertEqual(crossCorrelation(x, x, { maxLag: 3 }).strongest.lag, 0);
    assertClose(at(crossCorrelation(x, x, { maxLag: 3 }), 0), 1, 1e-12);
  });

  test('a gap removes its products only, scaled as in R with na.pass', () => {
    // x − 3 = [−2, −1, 0, –, 3], y − 3 = [−1, −2, 1, 0, 2]; Σx² / 4 = 14/4, Σy² / 5 = 2.
    const res = crossCorrelation([1, 2, 3, null, 6], [2, 1, 4, 3, 5], { maxLag: 1 });
    const scale = Math.sqrt((14 / 4) * 2);
    assertEqual(res.n, 4);
    assertClose(at(res, 0), ((2 + 2 + 0 + 6) / 4) / scale, 1e-12);
    // lag 1: x_t with y_{t+1}: −2·−2, −1·1, 0·0.
    assertClose(at(res, 1), ((4 - 1 + 0) / 4) / scale, 1e-12);
    // lag −1: x_{t+1} with y_t: −1·−1, 0·−2, 3·0 (row 4 is empty).
    assertClose(at(res, -1), ((1 + 0 + 0) / 4) / scale, 1e-12);
  });

  test('columns of different length: only the common rows', () => {
    const x = [1, 5, 2, 8, 3, 9];
    const y = [2, 4, 1, 9, 2, 7];
    assertDeepEqual(crossCorrelation([...x, 400, 500], y, { maxLag: 2 }), crossCorrelation(x, y, { maxLag: 2 }));
    assertDeepEqual(crossCorrelation([...x, null], [...y, null], { maxLag: 2 }), crossCorrelation(x, y, { maxLag: 2 }));
  });

  test('largest lag: rule of R, never beyond the data', () => {
    assertEqual(defaultMaxLag(40), 13);
    assertEqual(defaultMaxLag(100), 16);
    assertEqual(defaultMaxLag(5), 3);
    const x = [1, 5, 2, 8, 3, 9];
    assertEqual(crossCorrelation(x, x, {}).maxLag, 4);
    assertEqual(crossCorrelation(x, x, { maxLag: 99 }).maxLag, 5);
  });

  test('without spread or pairs no result', () => {
    assertEqual(crossCorrelation([2, 2, 2, 2], [1, 2, 3, 4], {}), null);
    assertEqual(crossCorrelation([], [], {}), null);
    assertEqual(crossCorrelation([1, null, 2, null], [null, 1, null, 2], {}), null);
  });
});
