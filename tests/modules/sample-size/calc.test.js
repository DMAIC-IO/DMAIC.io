/**
 * Stichprobenumfang: Rechnung (domain/calc.js) — erforderliches n wie die
 * Altform (`_calculate`), Kurve wie `_buildPowerCurve`, Deckel 5000.
 */
import { suite, test, assertEqual, assertTrue, assertAlmostEqual } from '../../test-utils.js';
import { analyze, powerCurve, N_CAP } from '../../../js/modules/sample-size/domain/calc.js';

const fixture = await (await fetch(new URL('../../fixtures/hypothesis/sample-size.fixtures.json', import.meta.url))).json();
const varianceFixture = await (await fetch(new URL('../../fixtures/hypothesis/sample-size-variance.fixtures.json', import.meta.url))).json();

const EFFECT = {
  varianceOne: { sigma0: null, sigmaAlt: null },
  varianceTwo: { ratio: null },
  mean: { delta: null, sigma: null },
};
/** @param {object} o */
const inputs = (o) => ({
  category: 'variance', testType: 'one', direction: 'two-sided', alpha: 0.05, power: 0.8,
  ...o, effect: { ...EFFECT, ...o.effect },
});

suite('sample-size: Rechnung', () => {
  test('Werte der Beispiele (festgehalten an der Altform)', () => {
    const m1 = analyze(inputs({ category: 'mean', effect: { mean: { delta: 0.3, sigma: 0.5 } } }));
    assertEqual(m1.nRequired, 24);
    assertEqual(m1.totalN, 24);
    assertEqual(m1.algoId, 'one-sample-t-test');
    assertAlmostEqual(m1.effectValue, 0.6, 1e-12);
    const m2 = analyze(inputs({ category: 'mean', testType: 'two', effect: { mean: { delta: 0.5, sigma: 0.8 } } }));
    assertEqual(m2.nRequired, 42);
    assertEqual(m2.totalN, 84);
    assertEqual(m2.effectKey, 'cohensD');
    const v1 = analyze(inputs({ direction: 'less', effect: { varianceOne: { sigma0: 1.5, sigmaAlt: 1 } } }));
    assertEqual(v1.nRequired, 23);
    assertEqual(v1.algoId, 'chi-square-variance');
    const v2 = analyze(inputs({ testType: 'two', effect: { varianceTwo: { ratio: 2 } } }));
    assertEqual(v2.nRequired, 68);
    assertEqual(v2.algoId, 'f-test');
    assertEqual(v2.effectValue, 2);
  });

  // Reference: t-test power of statsmodels, see `generator_script` in the fixture.
  for (const { id, inputs: { delta, sigma, ...rest }, expected } of fixture.test_cases) {
    test(`required n for means against statsmodels: ${id}`, () => {
      const a = analyze(inputs({ category: 'mean', ...rest, effect: { mean: { delta, sigma } } }));
      assertEqual(a.nRequired, expected.nRequired);
      assertEqual(a.capExceeded, false);
      assertAlmostEqual(a.effectValue, delta / sigma, 1e-12);
    });
  }

  // Reference: chi-squared and F distribution of SciPy.
  for (const { id, inputs: i, expected } of varianceFixture.test_cases) {
    test(`required n for variances against SciPy: ${id}`, () => {
      const a = analyze(inputs(i));
      assertEqual(a.nRequired, expected.nRequired);
      // No n when the effect contradicts the direction; the curve is still drawn.
      if (expected.nRequired === null) {
        assertEqual(a.totalN, null);
        assertEqual(a.curve.at(-1).n, N_CAP);
      }
    });
  }

  test('equal variances: no n for a one-sided test, the cap for a two-sided one', () => {
    const at = (direction) => analyze(inputs({ testType: 'two', direction, effect: { varianceTwo: { ratio: 1 } } })).nRequired;
    assertEqual(at('greater'), null);
    assertEqual(at('less'), null);
    assertEqual(at('two-sided'), N_CAP);
  });

  test('an effect too small for 5000 observations ends at the cap', () => {
    const a = analyze(inputs({ category: 'mean', testType: 'two', direction: 'less', effect: { mean: { delta: 0.01, sigma: 1 } } }));
    assertEqual(a.nRequired, N_CAP);
    assertEqual(a.totalN, 2 * N_CAP);
    assertEqual(a.capExceeded, true);
  });

  test('a solution of exactly 5000 is a result, not an overflow', () => {
    // Power at Δ/σ = 0.03963, two-sided α = 0.05: 0.79996 at n = 4999, 0.80004 at n = 5000.
    const at = (delta) => analyze(inputs({ category: 'mean', effect: { mean: { delta, sigma: 1 } } }));
    assertEqual(at(0.03963).nRequired, N_CAP);
    assertEqual(at(0.03963).capExceeded, false);
    assertEqual(at(0.03962).nRequired, N_CAP);
    assertEqual(at(0.03962).capExceeded, true);
  });

  test('fehlende oder nicht positive Angabe der gewählten Variante → null', () => {
    assertEqual(analyze(inputs({})), null);
    assertEqual(analyze(inputs({ effect: { varianceOne: { sigma0: 1, sigmaAlt: null } } })), null);
    assertEqual(analyze(inputs({ effect: { varianceOne: { sigma0: 1, sigmaAlt: 0 } } })), null);
    assertEqual(analyze(inputs({ effect: { varianceOne: { sigma0: -1, sigmaAlt: 2 } } })), null);
    // Angaben anderer Varianten zählen nicht.
    assertEqual(analyze(inputs({ effect: { mean: { delta: 1, sigma: 1 } } })), null);
  });

  test('gleiche Eingaben liefern dasselbe Ergebnis (gemerkt)', () => {
    const i = inputs({ testType: 'two', effect: { varianceTwo: { ratio: 3 } } });
    assertTrue(analyze(i) === analyze({ ...i }));
  });

  test('Kurve: dichte Punkte, Lösung, Stützstellen, sortiert, Ende bei max(2n, 30)', () => {
    const c = powerCurve((n) => n / 100, 42);
    const ns = c.map((p) => p.n);
    assertEqual(ns[0], 4);
    assertEqual(ns[ns.length - 1], 84);
    for (const n of [42, 21, 32, 5, 10, 50, 75]) assertTrue(ns.includes(n), String(n));
    assertTrue(ns.every((n, i) => i === 0 || n > ns[i - 1]));
    assertEqual(c[1].power, ns[1] / 100);
  });

  test('Kurve am Deckel: Ende 5000, ohne Lösungspunkt', () => {
    const ns = powerCurve(() => 0, N_CAP).map((p) => p.n);
    assertEqual(ns[ns.length - 1], N_CAP);
    assertTrue(!ns.includes(2500));
    assertEqual(powerCurve(() => 0, 3).map((p) => p.n).at(-1), 30);
  });
});
