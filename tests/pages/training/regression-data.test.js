/**
 * Regression lesson data: least-squares line of the 17 people, residuals,
 * handles, pivot slopes, reverse line, sum-of-squares curve and degenerate
 * input. Reference values: exact rational arithmetic in Python
 * (fractions.Fraction, closed-form sums b = Sxy/Sxx, a = ȳ − b·x̄); R was not
 * available when they were computed.
 */
import { suite, test, assertEqual, assertClose, assertTrue } from '../../test-utils.js';
import { PEOPLE, PRESETS, correlationStats } from '../../../js/pages/training/correlation-data.js';
import {
  HANDLE_X,
  SUGGESTION_SLOPES,
  regressionStats,
  residualsFor,
  sseFor,
  lineThroughHandles,
  handlesOf,
  lineThroughMean,
  pivotSlopeRange,
  reverseLine,
  sseCurve,
} from '../../../js/pages/training/regression-data.js';

const sum = (a) => a.reduce((s, v) => s + v, 0);

suite('regression data', () => {
  test('original matches reference regression', () => {
    const s = regressionStats(PEOPLE.x, PEOPLE.y);
    assertClose(s.b, 0.27094383775351016, 1e-9);
    assertClose(s.a, -5.852730109204368, 1e-9);
    assertClose(s.sse, 22.809009360374414, 1e-9);
    assertClose(s.a + s.b * 185, 44.271879875195005, 1e-9);
    assertClose(s.a + s.b * 100, 21.241653666146647, 1e-9);
    assertClose(s.numerator, correlationStats(PEOPLE.x, PEOPLE.y).numerator, 1e-12);
  });

  test('b equals r·sy/sx', () => {
    const s = regressionStats(PEOPLE.x, PEOPLE.y);
    assertClose(s.b, (s.r * s.sy) / s.sx, 1e-12);
  });

  test('residuals of any line through the mean sum to zero', () => {
    const s = regressionStats(PEOPLE.x, PEOPLE.y);
    for (const b of SUGGESTION_SLOPES) {
      const res = residualsFor(PEOPLE.x, PEOPLE.y, lineThroughMean(s, b));
      assertTrue(Math.abs(sum(res)) < 1e-9, `slope ${b}: Σe = ${sum(res)}`);
    }
  });

  test('least squares minimises sse', () => {
    const s = regressionStats(PEOPLE.x, PEOPLE.y);
    for (const [db, da] of [[0.01, 0], [-0.01, 0], [0, 0.1], [0, -0.1]]) {
      assertTrue(s.sse < sseFor(PEOPLE.x, PEOPLE.y, { b: s.b + db, a: s.a + da }), `db ${db}, da ${da}`);
    }
  });

  test('handles round-trip', () => {
    assertEqual(HANDLE_X.length, 2);
    const [l, r] = handlesOf(lineThroughHandles(40, 45));
    assertClose(l, 40, 1e-12);
    assertClose(r, 45, 1e-12);
  });

  test('pivotSlopeRange keeps the right handle inside yRange', () => {
    const s = regressionStats(PEOPLE.x, PEOPLE.y);
    const [lo, hi] = pivotSlopeRange(s, [35, 49]);
    assertClose(lo, (35 - s.meanY) / (192 - s.meanX), 1e-12);
    assertClose(hi, (49 - s.meanY) / (192 - s.meanX), 1e-12);
    assertTrue(lo < s.b && s.b < hi);
  });

  test('reverse line', () => {
    const s = regressionStats(PEOPLE.x, PEOPLE.y);
    const rev = reverseLine(s);
    assertClose(rev.b, 0.3267597524111127, 1e-9);
    assertClose(rev.a + rev.b * s.meanX, s.meanY, 1e-9);
    const steep = PRESETS['line-steep'];
    const st = regressionStats(steep.x, steep.y);
    const stRev = reverseLine(st);
    assertClose(stRev.b, st.b, 1e-9);
    assertClose(stRev.a, st.a, 1e-9);
  });

  test('sseCurve minimum lies at b', () => {
    const s = regressionStats(PEOPLE.x, PEOPLE.y);
    const curve = sseCurve(PEOPLE.x, PEOPLE.y, s, 0, 0.5, 100);
    assertEqual(curve.b.length, 101);
    let k = 0;
    curve.sse.forEach((v, i) => { if (v < curve.sse[k]) k = i; });
    assertTrue(Math.abs(curve.b[k] - s.b) <= 0.5 / 100, `argmin ${curve.b[k]}`);
  });

  test('outlier matches reference', () => {
    const o = PRESETS.outlier;
    const s = regressionStats(o.x, o.y);
    assertClose(s.b, 0.20183665494333725, 1e-9);
    assertClose(s.a, 5.853914289435978, 1e-9);
    assertClose(s.sse, 84.94535625895531, 1e-9);
  });

  test('zero x-spread gives NaN line', () => {
    const s = regressionStats([170, 170, 170], [40, 41, 42]);
    assertTrue(Number.isNaN(s.b) && Number.isNaN(s.a) && Number.isNaN(s.sse));
    const one = regressionStats([170], [40]);
    assertTrue(Number.isNaN(one.b) && Number.isNaN(one.sse));
  });
});
