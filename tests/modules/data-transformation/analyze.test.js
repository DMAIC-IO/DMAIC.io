/**
 * Tests for modules/data-transformation/domain/analyze.js — wirksame
 * Transformation (Rückfall Box-Cox → Yeo-Johnson ohne Schreiben), wirksame
 * Parameter (leeres λ geschätzt, gesetztes bleibt), die Rechnung gleich der
 * Altform an den Spalten des Altprojekts und die Fehler.
 */
import { suite, test, assertEqual, assertAlmostEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import {
  analyze, effectiveTransform, effectiveParams, effectiveLambda, describe,
} from '../../../js/modules/data-transformation/domain/analyze.js';
import { State } from '../../../js/modules/data-transformation/domain/model.js';

const johnson = await (await fetch(new URL('../../fixtures/distributions/johnson-fit.fixtures.json', import.meta.url))).json();
const fixture = await (await fetch(new URL('../../fixtures/distributions/data-transformation.fixtures.json', import.meta.url))).json();

const C1 = [2.3, 3.1, 1.8, 4.6, 2.9, 5.4, 3.7, 2.2, 6.8, 3.3, 4.1, 2.6, 8.9, 3.9, 2.0, 5.1, 3.5, 7.2, 2.8, 4.4];
const C2 = [-2.5, -1.0, 0, 0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, -0.5, 1.2, 2.2, 3.0, -1.5, 4.0, 0.8, 6.0];

/** Zahlen wie die Kennwert-Tabelle der Altform (`toFixed(4)`). */
const f4 = (v) => (v === null ? '—' : v.toFixed(4));
/** @param {import('../../../js/modules/data-transformation/domain/analyze.js').Descriptives} d */
const row = (d) => [d.mean, d.std, d.median, d.skewness, d.kurtosis, d.min, d.max].map(f4);
/** @param {Partial<{ currentTF: string, params: any }>} o */
function model(o = {}) {
  const m = new State();
  return { currentTF: o.currentTF ?? m.currentTF, params: o.params ?? JSON.parse(JSON.stringify(m.params)) };
}

suite('data-transformation wirksame Transformation', () => {
  test('Box-Cox mit einem Wert ≤ 0 rechnet Yeo-Johnson; unter drei Werten bleibt Box-Cox', () => {
    assertEqual(effectiveTransform('boxcox', C1), 'boxcox');
    assertEqual(effectiveTransform('boxcox', C2), 'yeojohnson');
    assertEqual(effectiveTransform('boxcox', [0, 1]), 'boxcox');
    assertEqual(effectiveTransform('log', C2), 'log');
    assertEqual(effectiveTransform('yeojohnson', C1), 'yeojohnson');
  });

  test('leeres λ wird geschätzt, gesetztes bleibt; unter drei Werten die Vorgabe des Registers', () => {
    assertEqual(effectiveLambda('boxcox', null, C1), -0.35);
    assertEqual(effectiveLambda('boxcox', 0.5, C1), 0.5);
    assertEqual(effectiveLambda('boxcox', null, [1, 2]), 0);
    assertEqual(effectiveLambda('yeojohnson', null, [1, 2]), 1);
    const p = model().params;
    assertDeepEqual(effectiveParams(p, 'yeojohnson', C2), { lambda: 0.8 });
    p.johnson_su = { gamma: 0, delta: 1, xi: 0, lambdaJ: 1 };
    assertDeepEqual(effectiveParams(p, 'johnson_su', C1), { gamma: 0, delta: 1, xi: 0, lambdaJ: 1 });
    assertDeepEqual(effectiveParams(p, 'johnson_sb', [1, 2]), { gamma: 0, delta: 1, xi: 0, lambdaJ: 1 });
    assertDeepEqual(effectiveParams(p, 'log', C1), {});
  });
});

suite('data-transformation analyze — gleich der Altform (Altprojekt, Task 0)', () => {
  test('(a) Box-Cox auf C1: λ −0,35, Kennwerte und Anderson-Darling wie die Altform', () => {
    const out = analyze(C1, model());
    assertTrue(out !== null);
    const { result, transformed } = /** @type {any} */ (out);
    assertEqual(result.n, 20);
    assertEqual(result.transform, 'boxcox');
    assertDeepEqual(result.params, { lambda: -0.35 });
    assertDeepEqual(row(result.original), ['4.0300', '1.8779', '3.6000', '1.1857', '1.0988', '1.8000', '8.9000']);
    assertDeepEqual(row(result.transformed), ['1.0249', '0.2743', '1.0320', '0.0110', '-0.6379', '0.5313', '1.5278']);
    assertDeepEqual([f4(result.original.adStatAdj), f4(result.original.adPValue)], ['0.6846', '0.0738']);
    assertDeepEqual([f4(result.transformed.adStatAdj), f4(result.transformed.adPValue)], ['0.0894', '0.9979']);
    assertEqual(result.original.normal, true);
    assertEqual(transformed.length, 20);
  });

  test('(b) Yeo-Johnson auf C2: λ 0,8, Kennwerte wie die Altform', () => {
    const { result } = /** @type {any} */ (analyze(C2, model({ currentTF: 'yeojohnson' })));
    assertDeepEqual(result.params, { lambda: 0.8 });
    assertDeepEqual(row(result.original), ['2.6100', '3.1092', '2.3500', '0.2648', '-0.8057', '-2.5000', '8.5000']);
    assertDeepEqual(row(result.transformed), ['1.9984', '2.5335', '2.0376', '-0.1083', '-0.6904', '-2.9138', '6.3199']);
    assertDeepEqual([f4(result.transformed.adStatAdj), f4(result.transformed.adPValue)], ['0.0933', '0.9974']);
  });

  test('Rückfall: Box-Cox auf C2 rechnet wie Yeo-Johnson, mit dessen gespeichertem λ', () => {
    const fallback = /** @type {any} */ (analyze(C2, model()));
    const yj = /** @type {any} */ (analyze(C2, model({ currentTF: 'yeojohnson' })));
    assertEqual(fallback.result.transform, 'yeojohnson');
    assertDeepEqual(fallback.result, yj.result);
    const p = model().params;
    p.yeojohnson.lambda = 1.5;
    assertDeepEqual(/** @type {any} */ (analyze(C2, model({ params: p }))).result.params, { lambda: 1.5 });
  });

  test('gesetztes λ bleibt für jede Spalte', () => {
    const p = model().params;
    p.boxcox.lambda = 0.25;
    assertDeepEqual(/** @type {any} */ (analyze(C1, model({ params: p }))).result.params, { lambda: 0.25 });
    assertDeepEqual(/** @type {any} */ (analyze([5, 6, 9, 12], model({ params: p }))).result.params, { lambda: 0.25 });
  });
});

// Reference values: SciPy, see `generator_script` in the fixture.
suite('data-transformation analyze — against SciPy', () => {
  const tol = fixture.tolerances.default;
  for (const { id, inputs, expected } of fixture.test_cases) {
    test(id, () => {
      const p = model().params;
      if (p[inputs.transform]) Object.assign(p[inputs.transform], inputs.params);
      const { result, transformed } = /** @type {any} */ (analyze(inputs.data, model({ currentTF: inputs.transform, params: p })));
      const a2 = result.transformed.adStatAdj;
      expected.transformed?.forEach((v, i) => assertAlmostEqual(transformed[i], v, tol));
      if ('lambda' in expected) assertEqual(result.params.lambda, expected.lambda);
      // Large values with little spread: rounding must not decide the test statistic.
      if (expected.adStatAdjByLambda) assertAlmostEqual(a2, expected.adStatAdjByLambda[String(result.params.lambda)], 0.02);
      else assertAlmostEqual(a2, expected.adStatAdj, 1e-6);
    });
  }
});

// Reference values: the R package Johnson, see `generator_script` in the fixture.
suite('data-transformation analyze — estimated Johnson parameters', () => {
  const tol = johnson.tolerances.default;
  for (const { id, inputs, expected } of johnson.test_cases) {
    test(`${id}: empty parameters are estimated`, () => {
      const { result } = /** @type {any} */ (analyze(inputs.data, model({ currentTF: inputs.transform })));
      for (const k of ['gamma', 'delta', 'xi', 'lambdaJ']) assertAlmostEqual(result.params[k], expected[k], tol);
      assertAlmostEqual(result.transformed.adPValue, expected.adPValue, { relative: 1e-5 });
    });
  }

  const calcium = johnson.test_cases.find((c) => c.id === 'minitab_calcium').inputs.data;

  // support.minitab.com, "Interpret all statistics and graphs for Johnson Transformation": p = 0.985835 and
  // the function below. Minitab does not publish its percentile rule, so the parameters differ a little.
  test('Minitab example: same family and p-value, transformed values within 0.06', () => {
    const { result, transformed } = /** @type {any} */ (analyze(calcium, model({ currentTF: 'johnson_sb' })));
    assertAlmostEqual(result.transformed.adPValue, 0.985835, 1e-6);
    calcium.forEach((x, i) => assertAlmostEqual(transformed[i], 0.762475 + 0.870902 * Math.log((x - 46.3174) / (59.6770 - x)), 0.06));
  });

  test('an entered parameter stays, the others are estimated', () => {
    const p = model().params;
    p.johnson_sb.gamma = 2;
    const { result } = /** @type {any} */ (analyze(calcium, model({ currentTF: 'johnson_sb', params: p })));
    assertEqual(result.params.gamma, 2);
    assertAlmostEqual(result.params.xi, johnson.test_cases.find((c) => c.id === 'minitab_calcium').expected.xi, tol);
  });

  test('values that fit no function of the family are an error', () => {
    // A symmetric column with two values only has no percentile distances.
    assertEqual((() => { try { analyze([1, 1, 2, 2], model({ currentTF: 'johnson_su' })); } catch (e) { return e.message; } return null; })(), 'errJohnsonNoFit');
  });
});

suite('data-transformation analyze — Grenzen und Fehler', () => {
  /** @param {number[]} values @param {string} tf @param {number} [lambda] @returns {any} */
  const failure = (values, tf, lambda) => {
    const p = model().params;
    if (lambda !== undefined) p[tf].lambda = lambda;
    try { analyze(values, model({ currentTF: tf, params: p })); } catch (e) { return e; }
    return null;
  };

  test('an overflow is an error, not a result', () => {
    // Values beyond the number range, and values whose standard deviation is.
    for (const values of [[1e200, 2e200, 3e200], [1e100, 2e100, 3e100]]) {
      assertEqual(failure(values, 'square')?.message, 'errOverflow');
    }
    assertEqual(failure([1e70, 2e70, 4e70], 'boxcox', 5)?.message, 'errOverflow');
    assertEqual(failure([-1e70, 2e70, 4e70], 'yeojohnson', 5)?.message, 'errOverflow');
  });

  test('values that rounding has made equal are an error', () => {
    assertEqual(failure([9950.12, 10003.4, 10020.5, 10070.9], 'boxcox', -5)?.message, 'errPrecision');
    assertEqual(failure([1e-200, 2e-200, 3e-200], 'square')?.message, 'errPrecision');
    // Equal input values and squares of ±2 are equal by definition.
    assertEqual(failure([5, 5, 5], 'boxcox', -5), null);
    assertEqual(failure([2, -2, 2], 'square'), null);
  });

  test('original values without a finite standard deviation get no normality verdict', () => {
    const d = describe([1e200, 2e200, 4e200]);
    assertEqual(d.std, null);
    assertEqual(d.adPValue, null);
    assertEqual(d.normal, null);
  });

  test('Johnson SB names the range of the data', () => {
    const p = model().params;
    p.johnson_sb = { gamma: 0, delta: 1, xi: 0, lambdaJ: 1 };
    let e = /** @type {any} */ (null);
    try { analyze([1.5, 19, 4], model({ currentTF: 'johnson_sb', params: p })); } catch (err) { e = err; }
    assertEqual(e.message, 'errJohnsonSBRange');
    assertDeepEqual(e.params, { min: 1.5, max: 19 });
  });

  test('unter drei Werten null', () => {
    assertEqual(analyze([], model()), null);
    assertEqual(analyze([1, 2], model()), null);
  });

  test('Daten außerhalb des Bereichs werfen den Fehlerschlüssel', () => {
    for (const [tf, key] of [['log', 'errLogPositive'], ['log10', 'errLog10Positive'], ['sqrt', 'errSqrtNonNeg'], ['inverse', 'errInverseZero']]) {
      let msg = null;
      try { analyze(C2, model({ currentTF: tf })); } catch (e) { msg = /** @type {Error} */ (e).message; }
      assertEqual(msg, key, tf);
    }
  });

  test('Kennwerte gleicher Werte: Streuung leer, kein Urteil', () => {
    const d = describe([2, 2, 2]);
    assertEqual(d.mean, 2);
    assertEqual(d.normal, null);
    assertEqual(d.adStatAdj, null);
  });
});

suite('data-transformation analyze — rows of the column', () => {
  const GAPS = [null, 2, null, 4, 9, null, 16];
  const NUMBERS = [2, 4, 9, 16];

  test('every transformation leaves a cell without a number in its row and calculates with the numbers only', () => {
    const p = model().params;
    p.johnson_su = { gamma: 0, delta: 1, xi: 0, lambdaJ: 1 };
    p.johnson_sb = { gamma: 0, delta: 1, xi: 0, lambdaJ: 20 };
    for (const currentTF of ['boxcox', 'yeojohnson', 'johnson_su', 'johnson_sb', 'log', 'log10', 'sqrt', 'inverse', 'square']) {
      const m = model({ currentTF, params: p });
      const gaps = /** @type {any} */ (analyze(GAPS, m));
      const dense = /** @type {any} */ (analyze(NUMBERS, m));
      const [a, b, c, d] = dense.transformed;
      assertDeepEqual(gaps.transformed, [null, a, null, b, c, null, d], currentTF);
      assertDeepEqual(gaps.result, dense.result, currentTF);
    }
  });

  test('the fallback and the minimum count look at the numbers, not at empty cells', () => {
    assertEqual(/** @type {any} */ (analyze([1, null, 2, 3], model())).result.transform, 'boxcox');
    assertEqual(analyze([1, null, null, 2], model()), null);
  });
});
