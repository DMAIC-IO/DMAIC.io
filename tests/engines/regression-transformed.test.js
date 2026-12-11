/**
 * D.Mike — Exponential, logarithmic and power regression on the transformed
 * scale, checked against Minitab 22 (2026-12-11).
 * Spec: docs/superpowers/specs/2026-12-11-regression-transformed-scale-design.md §8.
 */

import { suite, test, assert, assertAlmostEqual, assertDeepEqual } from '../test-utils.js';
import { runRegression } from '../../js/engines/regression-engine.js';

const X = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const Y = [2.1, 3.0, 4.4, 6.2, 9.5, 13.1, 19.8, 27.5, 41.0, 58.3];

/** Minitab reference: coefficients (coeff, se, t) and model summary. */
const REF = {
  exponential: {
    terms: ['ln(a)', 'b'],
    coef: [[0.3655, 0.0135, 27.08], [0.37082, 0.00218, 170.47]],
    S: 0.0197577, R2: 0.9997, adjR2: 0.9997, R2pred: 0.9996,
    SSR: 11.3444, SSE: 0.0031, F: 29060.79,
  },
  logarithmic: {
    terms: ['Intercept', 'ln(x)'],
    coef: [[-11.19, 9.55, -1.17], [19.65, 5.74, 3.42]],
    S: 12.6245, R2: 0.5943, adjR2: 0.5435, R2pred: 0.1637,
    SSR: 1867.4, SSE: 1275, F: 11.72,
  },
  power: {
    terms: ['ln(a)', 'b'],
    coef: [[0.204, 0.277, 0.73], [1.457, 0.167, 8.74]],
    S: 0.366528, R2: 0.9053, adjR2: 0.8934, R2pred: 0.7604,
    SSR: 10.2728, SSE: 1.075, F: 76.47,
  },
};

/** Tolerance of a value Minitab shows with `digits` significant figures. */
const shown = (v, digits) => 0.5 * 10 ** (Math.floor(Math.log10(Math.abs(v))) - digits + 1) + 1e-12;
const sig = (v) => String(Math.abs(v)).replace('.', '').replace(/^0+/, '').length;

suite('Regression — exp/log/power on the transformed scale (Minitab)', () => {
  for (const [type, ref] of Object.entries(REF)) {
    test(`${type}: coefficients with SE and t`, () => {
      const r = runRegression(X, Y, type, 0.95);
      assertDeepEqual(r.coefDetails.map((c) => c.term), ref.terms);
      ref.coef.forEach(([coeff, se, t], j) => {
        const c = r.coefDetails[j];
        assertAlmostEqual(c.coeff, coeff, shown(coeff, sig(coeff)), `${type} coeff ${j}`);
        assertAlmostEqual(c.se, se, shown(se, sig(se)), `${type} se ${j}`);
        assertAlmostEqual(c.t, t, shown(t, sig(t)), `${type} t ${j}`);
        assert(c.ciLow < c.coeff && c.coeff < c.ciHigh, `${type} CI ${j}`);
        assert(c.pval >= 0 && c.pval <= 1, `${type} p ${j}`);
      });
    });

    test(`${type}: model summary and ANOVA`, () => {
      const r = runRegression(X, Y, type, 0.95);
      assertAlmostEqual(r.Se, ref.S, shown(ref.S, 6), `${type} S`);
      assertAlmostEqual(r.R2, ref.R2, 5e-5, `${type} R2`);
      assertAlmostEqual(r.adjR2, ref.adjR2, 5e-5, `${type} adjR2`);
      assertAlmostEqual(r.R2pred, ref.R2pred, 5e-5, `${type} R2pred`);
      assertAlmostEqual(r.SSR, ref.SSR, shown(ref.SSR, sig(ref.SSR)), `${type} SSR`);
      assertAlmostEqual(r.SSE, ref.SSE, shown(ref.SSE, sig(ref.SSE)), `${type} SSE`);
      assertAlmostEqual(r.Fstat, ref.F, shown(ref.F, sig(ref.F)), `${type} F`);
      assertAlmostEqual(r.dfRes, 8, 0, `${type} dfRes`);
    });
  }

  test('scales are reported per type', () => {
    const scales = ['exponential', 'logarithmic', 'power'].map((type) => {
      const r = runRegression(X, Y, type, 0.95);
      return [r.yScale, r.xScale];
    });
    assertDeepEqual(scales, [['ln', 'identity'], ['identity', 'ln'], ['ln', 'ln']]);
  });

  test('xs and ys stay original', () => {
    const r = runRegression(X, Y, 'power', 0.95);
    assertDeepEqual(r.xs, X);
    assertDeepEqual(r.ys, Y);
  });

  test('filters y ≤ 0 and reports n of the filtered rows', () => {
    const r = runRegression([...X, 11], [...Y, 0], 'exponential', 0.95);
    assertAlmostEqual(r.n, 10, 0, 'n');
    assertAlmostEqual(r.residuals.length, 10, 0, 'residuals');
    assertAlmostEqual(r.Se, REF.exponential.S, 1e-6, 'same fit as without the row');
  });

  test('perfect fit keeps t and p null', () => {
    const ys = X.map((x) => 2 * Math.exp(0.5 * x));
    const r = runRegression(X, ys, 'exponential', 0.95);
    assert(r.Se < 1e-9, 'S ≈ 0');
    for (const c of r.coefDetails) {
      assert(c.t === null && c.pval === null, `t/p null for ${c.term}`);
    }
    for (const k of ['R2', 'adjR2', 'Se', 'Fstat', 'dw']) {
      assert(r[k] === null || Number.isFinite(r[k]) || r[k] === Infinity, `${k} not NaN`);
      assert(!Number.isNaN(r[k]), `${k} not NaN`);
    }
  });
});
