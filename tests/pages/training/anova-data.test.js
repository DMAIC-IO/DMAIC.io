/**
 * ANOVA table, coefficients table and permutation statistic of the regression
 * ANOVA lesson. Reference values: NumPy least squares and SciPy
 * (`scipy.stats.f.sf`, `scipy.stats.t.sf`, PRESS via the hat matrix), and the
 * exact permutation count by full enumeration of the window's 720 orders —
 * all computed on 2026-12-09 while writing the spec.
 */
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import { PEOPLE, PRESETS, PRESET_IDS } from '../../../js/pages/training/correlation-data.js';
import { anovaTable, coefficientsTable, permutationStat, windowed } from '../../../js/pages/training/regression-data.js';
import { mulberry32 } from '../../../js/engines/random-variates-engine.js';

/** Relative closeness (absolute for values near 0). */
function near(actual, expected, tol, label) {
  const scale = Math.max(1, Math.abs(expected));
  assertTrue(Math.abs(actual - expected) <= tol * scale, `${label}: ${actual} vs ${expected}`);
}

const WINDOW = windowed(PEOPLE.x, PEOPLE.y, [170, 180]);

/** All orders of an array (720 for 6 values). */
function permutations(a) {
  if (a.length <= 1) return [a.slice()];
  const out = [];
  a.forEach((v, i) => {
    for (const rest of permutations([...a.slice(0, i), ...a.slice(i + 1)])) out.push([v, ...rest]);
  });
  return out;
}

suite('regression ANOVA table', () => {
  test('original matches reference table', () => {
    const t = anovaTable(PEOPLE.x, PEOPLE.y);
    assertEqual(t.n, 17);
    assertEqual([t.df.reg, t.df.err, t.df.total].join('/'), '1/15/16');
    near(t.ss.reg, 110.72040240433145, 1e-6, 'ss.reg');
    near(t.ss.err, 22.809009360374432, 1e-6, 'ss.err');
    near(t.ss.total, 133.52941176470588, 1e-6, 'ss.total');
    near(t.ms.reg, 110.72040240433145, 1e-6, 'ms.reg');
    near(t.ms.err, 1.520600624024962, 1e-6, 'ms.err');
    near(t.f, 72.81359790005838, 1e-6, 'f');
    near(t.p / 3.8563607642879837e-07, 1, 1e-4, 'p');
    near(t.fCrit, 4.5430771652669755, 1e-6, 'fCrit');
    near(t.s, 1.2331263617427706, 1e-6, 's');
    near(t.r2, 0.8291836303408082, 1e-6, 'r2');
    near(t.r2adj, 0.8177958723635288, 1e-6, 'r2adj');
    near(t.r2pred, 0.7916623982363369, 1e-6, 'r2pred');
  });

  test('window matches reference table', () => {
    const t = anovaTable(WINDOW.x, WINDOW.y);
    assertEqual([t.df.reg, t.df.err, t.df.total].join('/'), '1/4/5');
    near(t.ss.reg, 3.214285714285708, 1e-6, 'ss.reg');
    near(t.ss.err, 2.285714285714292, 1e-6, 'ss.err');
    near(t.ss.total, 5.5, 1e-6, 'ss.total');
    near(t.f, 5.625, 1e-6, 'f');
    near(t.p, 0.07667814018767882, 1e-6, 'p');
    near(t.fCrit, 7.708647422176786, 1e-5, 'fCrit');
    near(t.r2, 0.5844155844155845, 1e-6, 'r2');
    near(t.r2adj, 0.4805194805194791, 1e-6, 'r2adj');
    near(t.r2pred, 0.037934044965105995, 1e-6, 'r2pred');
  });

  test('coefficients match reference', () => {
    const [a, b] = coefficientsTable(PEOPLE.x, PEOPLE.y);
    assertEqual(a.term, 'intercept');
    assertEqual(b.term, 'slope');
    near(a.coef, -5.85273011, 1e-6, 'a.coef');
    near(a.se, 5.58145351, 1e-6, 'a.se');
    near(a.t, -1.04860322, 1e-6, 'a.t');
    near(a.p, 0.310963437, 1e-6, 'a.p');
    near(b.coef, 0.2709438377535101, 1e-6, 'b.coef');
    near(b.se, 0.031752142316231455, 1e-6, 'b.se');
    near(b.t, 8.53308842, 1e-6, 'b.t');
    near(b.p / 3.8563607642879837e-07, 1, 1e-4, 'b.p');
    const [wa, wb] = coefficientsTable(WINDOW.x, WINDOW.y);
    near(wa.coef, 4, 1e-9, 'wa.coef');
    near(wa.se, 15.81439971, 1e-6, 'wa.se');
    near(wa.t, 0.25293404, 1e-6, 'wa.t');
    near(wa.p, 0.8127861, 1e-6, 'wa.p');
    near(wb.coef, 0.21428571428571427, 1e-9, 'wb.coef');
    near(wb.se, 0.0903507902905252, 1e-6, 'wb.se');
    near(wb.t, 2.37170825, 1e-6, 'wb.t');
    near(wb.p, 0.07667814018767882, 1e-6, 'wb.p');
  });

  test('identities hold for every preset', () => {
    for (const id of PRESET_IDS) {
      const { x, y } = PRESETS[id];
      const t = anovaTable(x, y);
      if (!Number.isFinite(t.f)) continue;
      const slope = coefficientsTable(x, y)[1];
      near(slope.t * slope.t, t.f, 1e-9, `${id} t²=F`);
      near(slope.p, t.p, 1e-9, `${id} p`);
      near(t.ms.err, t.s * t.s, 1e-9, `${id} MS=S²`);
      near(t.r2adj, 1 - t.ms.err / (t.ss.total / (t.n - 1)), 1e-9, `${id} r2adj`);
    }
  });

  test('degenerate data gives NaN or Infinity, never throws', () => {
    const steep = anovaTable(PRESETS['line-steep'].x, PRESETS['line-steep'].y);
    assertEqual(steep.f, Infinity, 'exact line: F');
    assertTrue(!(steep.p > 0), 'exact line: p not positive');
    const steepCoef = coefficientsTable(PRESETS['line-steep'].x, PRESETS['line-steep'].y)[1];
    assertTrue(!Number.isFinite(steepCoef.t), 'exact line: t');
    const flatX = anovaTable([170, 170, 170, 170], [38, 40, 42, 41]);
    assertTrue(Number.isNaN(flatX.f) && Number.isNaN(flatX.r2), 'zero x spread');
    assertTrue(Number.isNaN(coefficientsTable([170, 170, 170], [38, 40, 42])[1].se), 'zero x spread: se');
    const two = anovaTable([160, 180], [38, 44]);
    assertEqual(two.df.err, 0);
    assertTrue(Number.isNaN(two.ms.err), 'n = 2: MS error');
  });
});

suite('permutation statistic', () => {
  test('exact permutation p of the window is 88/720', () => {
    const orders = permutations(WINDOW.y);
    assertEqual(orders.length, 720);
    const tables = orders.map((y) => anovaTable(WINDOW.x, y));
    assertEqual(tables.filter((t) => t.f >= 5.625 - 1e-9).length, 88);
    assertEqual(tables.filter((t) => t.r2 >= 0.5844155844155845 - 1e-9).length, 88);
  });

  test('seeded permutation shares', () => {
    const rng = mulberry32(12345);
    let far = 0;
    for (let i = 0; i < 20000; i++) if (permutationStat(WINDOW.x, WINDOW.y, rng, 'f') >= 5.625 - 1e-9) far++;
    assertTrue(Math.abs(far / 20000 - 0.122) <= 0.01, `window share ${far / 20000}`);
    let reached = 0;
    for (let i = 0; i < 20000; i++) if (permutationStat(PEOPLE.x, PEOPLE.y, rng, 'f') >= 72.8) reached++;
    assertEqual(reached, 0);
  });

  test('permutationStat returns R² in [0, 1] and does not mutate y', () => {
    const y = PEOPLE.y.slice();
    const r2 = permutationStat(PEOPLE.x, y, mulberry32(1), 'r2');
    assertTrue(r2 >= 0 && r2 <= 1, `r2 ${r2}`);
    assertEqual(y.join(','), PEOPLE.y.join(','));
  });
});
