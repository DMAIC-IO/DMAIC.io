/**
 * Fit statistics of the R² lesson: sums of squares, R², S, R² of any line,
 * the x window and the presets `curve` and `funnel`. Reference values: exact
 * rational arithmetic in Python (fractions.Fraction, closed-form sums); R was
 * not available when they were computed.
 */
import { suite, test, assertEqual, assertClose, assertTrue } from '../../test-utils.js';
import { PEOPLE, PRESETS, PRESET_IDS } from '../../../js/pages/training/correlation-data.js';
import { regressionStats, lineThroughMean, fitStats, r2For, windowed } from '../../../js/pages/training/regression-data.js';

const sum = (a) => a.reduce((s, v) => s + v, 0);
const mean = (a) => sum(a) / a.length;

suite('fit statistics', () => {
  test('original matches reference fit', () => {
    const f = fitStats(PEOPLE.x, PEOPLE.y);
    assertClose(f.ssTotal, 133.52941176470588, 1e-9);
    assertClose(f.ssError, 22.809009360374414, 1e-9);
    assertClose(f.ssReg, 110.72040240433147, 1e-9);
    assertClose(f.r2, 0.8291836303408083, 1e-9);
    assertClose(f.s, 1.2331263617427701, 1e-9);
    assertClose(f.sy, 2.8888731774333944, 1e-9);
    assertEqual(f.fitted.length, 17);
    assertEqual(f.residuals.filter((e) => Math.abs(e) <= 2 * f.s).length, 16);
  });

  test('decomposition holds for every preset', () => {
    for (const id of PRESET_IDS) {
      const f = fitStats(PRESETS[id].x, PRESETS[id].y);
      assertTrue(Math.abs(f.ssTotal - f.ssReg - f.ssError) < 1e-9, id);
    }
  });

  test('R² equals r² for every preset', () => {
    for (const id of PRESET_IDS) {
      const f = fitStats(PRESETS[id].x, PRESETS[id].y);
      assertClose(f.r2, f.r * f.r, 1e-12);
    }
  });

  test('R² is symmetric in x and y', () => {
    assertClose(fitStats(PEOPLE.y, PEOPLE.x).r2, 0.8291836303408083, 1e-12);
  });

  test('r2For pivot ends', () => {
    const s = regressionStats(PEOPLE.x, PEOPLE.y);
    assertClose(r2For(PEOPLE.x, PEOPLE.y, lineThroughMean(s, 0)), 0, 1e-12);
    assertClose(r2For(PEOPLE.x, PEOPLE.y, lineThroughMean(s, 0.44)), 0.506368281938326, 1e-9);
  });

  test('window 170–180', () => {
    const w = windowed(PEOPLE.x, PEOPLE.y, [170, 180]);
    assertEqual(w.x.length, 6);
    assertEqual(w.inside.length, 17);
    assertEqual(w.inside.filter(Boolean).length, 6);
    assertClose(fitStats(w.x, w.y).r2, 0.5844155844155845, 1e-9);
  });

  test('window with two points', () => {
    const w = windowed(PEOPLE.x, PEOPLE.y, [158, 162]);
    const f = fitStats(w.x, w.y);
    assertEqual(f.n, 2);
    assertClose(f.r2, 1, 1e-12);
    assertTrue(Number.isNaN(f.s));
  });

  test('zero spread gives NaN fit', () => {
    const flatX = fitStats([170, 170, 170], [40, 41, 42]);
    assertTrue(Number.isNaN(flatX.r2) && Number.isNaN(flatX.s) && Number.isNaN(flatX.ssReg));
    const flatY = fitStats([160, 170, 180], [40, 40, 40]);
    assertTrue(Number.isNaN(flatY.r2));
    assertTrue(Number.isNaN(r2For([160, 170, 180], [40, 40, 40], { b: 0, a: 40 })));
  });

  test('curve preset: high R² and a bow', () => {
    const f = fitStats(PRESETS.curve.x, PRESETS.curve.y);
    assertTrue(f.r2 >= 0.85, `r2=${f.r2}`);
    const outer = mean([...f.residuals.slice(0, 6), ...f.residuals.slice(11)]);
    const middle = mean(f.residuals.slice(6, 11));
    assertTrue(outer !== 0 && Math.sign(outer) === -Math.sign(middle), `outer ${outer}, middle ${middle}`);
  });

  test('funnel preset: moderate R², growing spread', () => {
    const f = fitStats(PRESETS.funnel.x, PRESETS.funnel.y);
    assertTrue(f.r2 >= 0.5 && f.r2 <= 0.85, `r2=${f.r2}`);
    const abs = f.residuals.map(Math.abs);
    assertTrue(mean(abs.slice(11)) >= 2 * mean(abs.slice(0, 6)));
  });

  test('curve and funnel use the heights of the people within 35–49', () => {
    for (const id of ['curve', 'funnel']) {
      assertEqual(PRESETS[id].x.join(), PEOPLE.x.join(), id);
      assertTrue(PRESETS[id].y.every((v) => v >= 35 && v <= 49), id);
    }
  });
});
