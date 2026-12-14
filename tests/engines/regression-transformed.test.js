/**
 * D.Mike — Exponential, logarithmic and power regression on the transformed
 * scale, checked against Minitab 22 (2026-12-11): fitted regression on ln y /
 * ln x, predictions with 95 % CI and PI at x0 = 2.5, 5 and 12.
 */

import { suite, test, assert, assertAlmostEqual, assertDeepEqual } from '../test-utils.js';
import {
  runRegression, runMultiRegression, fitFromSpec, generatePolynomialTerms,
  predictValue, confidenceBand, predictionBand,
} from '../../js/engines/regression-engine.js';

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

/** Minitab predictions: [x0, fit, CI low, CI high, PI low, PI high] on the transformed scale. */
const PRED = {
  exponential: [
    [2.5, 1.29250, 1.27167, 1.31334, 1.24241, 1.34260],
    [5, 2.21955, 2.20493, 2.23418, 2.17170, 2.26741],
    [12, 4.81530, 4.77965, 4.85094, 4.75745, 4.87314],
  ],
  logarithmic: [
    [2.5, 6.81440, -5.29425, 18.9230, -24.7155, 38.3443],
    [5, 20.4354, 11.1365, 29.7343, -10.1258, 50.9966],
    [12, 37.6392, 21.7908, 53.4876, 4.49271, 70.7857],
  ],
  power: [
    [2.5, 1.53900, 1.18745, 1.89055, 0.623589, 2.45441],
    [5, 2.54925, 2.27928, 2.81923, 1.66197, 3.43654],
    [12, 3.82524, 3.36511, 4.28537, 2.86290, 4.78758],
  ],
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

  test('n = 3 gives finite intervals', () => {
    const r = runRegression([1, 2, 3], [2, 5, 9], 'exponential', 0.95);
    const p = predictValue(r, 2.5);
    const ci = confidenceBand(r, 2.5);
    for (const v of [p.yHat, p.piLow, p.piHigh, ci.lower, ci.upper]) assert(Number.isFinite(v), `finite ${v}`);
    assert(p.piLow < ci.lower && ci.upper < p.piHigh, 'PI wider than CI');
  });

  test('band null for x ≤ 0 with ln x', () => {
    const r = runRegression(X, Y, 'logarithmic', 0.95);
    for (const x of [0, -1]) {
      assert(confidenceBand(r, x) === null, `CI at ${x}`);
      assert(predictionBand(r, x) === null, `PI at ${x}`);
      const p = predictValue(r, x);
      assert(p.piLow === null && p.piHigh === null, `prediction PI at ${x}`);
    }
  });

  test('exponential CI is asymmetric', () => {
    const r = runRegression(X, Y, 'exponential', 0.95);
    const yHat = predictValue(r, 12).yHat;
    const b = confidenceBand(r, 12);
    assert(b.upper - yHat > yHat - b.lower, 'wider above');
  });

  for (const [type, rows] of Object.entries(PRED)) {
    test(`${type}: CI and PI at x0 like Minitab (transformed scale)`, () => {
      const r = runRegression(X, Y, type, 0.95);
      const h = type === 'logarithmic' ? (v) => v : Math.log;
      // Minitab got ln x0 rounded to 5 decimals: compare relative for ln-x models.
      const tol = (v) => (type === 'exponential' ? 1e-4 : 1e-3 * Math.max(1, Math.abs(v)));
      for (const [x0, fit, ciL, ciU, piL, piU] of rows) {
        const p = predictValue(r, x0);
        const ci = confidenceBand(r, x0);
        const pi = predictionBand(r, x0);
        assertAlmostEqual(h(p.yHat), fit, tol(fit), `${type} fit ${x0}`);
        assertAlmostEqual(h(ci.lower), ciL, tol(ciL), `${type} CI low ${x0}`);
        assertAlmostEqual(h(ci.upper), ciU, tol(ciU), `${type} CI high ${x0}`);
        assertAlmostEqual(h(pi.lower), piL, tol(piL), `${type} PI low ${x0}`);
        assertAlmostEqual(h(pi.upper), piU, tol(piU), `${type} PI high ${x0}`);
        assertAlmostEqual(p.piLow, pi.lower, 1e-12, `${type} predictValue = band ${x0}`);
        assertAlmostEqual(p.piHigh, pi.upper, 1e-12, `${type} predictValue = band ${x0}`);
      }
    });
  }

  test('years as X: exponential and power stay finite when a = e^b0 underflows', () => {
    const xs = [2018, 2019, 2020, 2021, 2022, 2023];
    const ys = xs.map((x, i) => 100 * 1.45 ** i * (1 + 0.02 * ((i % 2) ? 1 : -1)));
    for (const type of ['exponential', 'power']) {
      const r = runRegression(xs, ys, type, 0.95);
      for (const k of ['R2', 'adjR2', 'Se', 'Fstat']) assert(Number.isFinite(r[k]), `${type} ${k} = ${r[k]}`);
      for (const c of r.coefDetails) assert(Number.isFinite(c.coeff) && Number.isFinite(c.se), `${type} ${c.term}`);
      assert(r.residuals.every(Number.isFinite) && r.yHat.every(Number.isFinite), `${type} residuals`);
      const p = predictValue(r, 2024);
      assert([p.yHat, p.piLow, p.piHigh].every(Number.isFinite), `${type} prediction ${JSON.stringify(p)}`);
      assert(p.piLow < p.yHat && p.yHat < p.piHigh, `${type} PI around ŷ`);
    }
    const r = runRegression(xs, ys, 'exponential', 0.95);
    assertAlmostEqual(r.R2, 0.99, 0.01, 'exponential growth fits');
  });

  test('band null when the back-transformed limit overflows', () => {
    const r = runRegression(X, Y, 'exponential', 0.95);
    assert(confidenceBand(r, 5000) === null, 'CI at x = 5000');
    assert(predictionBand(r, 5000) === null, 'PI at x = 5000');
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

suite('Regression — R²(pred) at leverage 1', () => {
  // x = 2 occurs once: its leverage is 1, it has no leave-one-out fit.
  const xs = [1, 1, 2];
  const ys = [1, 1.2, 3];

  for (const type of ['exponential', 'logarithmic', 'power']) {
    test(`${type}: PRESS and R²(pred) are null`, () => {
      const r = runRegression(xs, ys, type, 0.95);
      assert(r.PRESS === null, `PRESS = ${r.PRESS}`);
      assert(r.R2pred === null, `R2pred = ${r.R2pred}`);
      assert(Number.isFinite(r.R2), 'R² still computed');
    });
  }

  test('polynomial (runMultiRegression): PRESS and R²(pred) are null', () => {
    const r = runMultiRegression([xs], ys, 1, 0.95, ['X']);
    assert(r.PRESS === null, `PRESS = ${r.PRESS}`);
    assert(r.R2pred === null, `R2pred = ${r.R2pred}`);
  });

  test('fitFromSpec: PRESS and R²(pred) are null', () => {
    const predictors = [{ id: 'X', kind: 'continuous' }];
    const spec = { predictors, terms: generatePolynomialTerms(predictors, 1) };
    const fit = fitFromSpec(spec, { columns: { X: xs }, y: ys }, { confLevel: 0.95 });
    assert(fit.diagnostics.PRESS === null, `PRESS = ${fit.diagnostics.PRESS}`);
    assert(fit.diagnostics.R2pred === null, `R2pred = ${fit.diagnostics.R2pred}`);
  });

  test('without leverage 1 R²(pred) stays a number', () => {
    const r = runRegression([1, 1, 2, 2], [1, 1.2, 3, 2.8], 'exponential', 0.95);
    assert(Number.isFinite(r.R2pred), `R2pred = ${r.R2pred}`);
  });
});

suite('Regression — equation when a is not representable', () => {
  const years = [2018, 2019, 2020, 2021, 2022, 2023];
  /** Numbers in the printed equation. */
  const nums = (eq) => (eq.match(/[−-]?\d+\.\d{4}/g) || []).map((v) => Number(v.replace('−', '-')));

  test('exponential with years prints ŷ = e^(ln a + b·x)', () => {
    const ys = years.map((x, i) => Math.exp(-200 + 0.1 * x + 0.01 * (i % 2)));
    const r = runRegression(years, ys, 'exponential', 0.95);
    assert(/^ŷ = e\^\(-?\d+\.\d{4} [+−] \d+\.\d{4}·x\)$/.test(r.equation), r.equation);
    const [lnA, b] = nums(r.equation);
    assertAlmostEqual(lnA, r.coefDetails[0].coeff, 1e-4, 'ln a');
    assertAlmostEqual(b, r.coefDetails[1].coeff, 1e-4, 'b');
  });

  test('power with years prints ŷ = e^(ln a + b·ln(x))', () => {
    const ys = years.map((x, i) => Math.exp(-1500 + 200 * Math.log(x) + 0.01 * (i % 2)));
    const r = runRegression(years, ys, 'power', 0.95);
    assert(/^ŷ = e\^\(-?\d+\.\d{4} [+−] \d+\.\d{4}·ln\(x\)\)$/.test(r.equation), r.equation);
    const [lnA, b] = nums(r.equation);
    assertAlmostEqual(lnA, r.coefDetails[0].coeff, 1e-4, 'ln a');
    assertAlmostEqual(b, r.coefDetails[1].coeff, 1e-4, 'b');
  });

  test('representable a keeps ŷ = a · e^(b·x) and ŷ = a · x^b', () => {
    assert(/^ŷ = \d+\.\d{4} · e\^\(\d+\.\d{4}·x\)$/.test(runRegression(X, Y, 'exponential', 0.95).equation), 'exponential');
    assert(/^ŷ = \d+\.\d{4} · x\^\d+\.\d{4}$/.test(runRegression(X, Y, 'power', 0.95).equation), 'power');
  });
});
