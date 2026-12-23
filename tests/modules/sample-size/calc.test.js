/**
 * Stichprobenumfang: Rechnung (domain/calc.js) — erforderliches n wie die
 * Altform (`_calculate`), Kurve wie `_buildPowerCurve`, Deckel 5000.
 */
import { suite, test, assertEqual, assertTrue, assertAlmostEqual } from '../../test-utils.js';
import { analyze, powerCurve } from '../../../js/modules/sample-size/domain/calc.js';
import { N_CAP, N_CAP_COUNTS } from '../../../js/modules/sample-size/domain/variants.js';

const fixture = await (await fetch(new URL('../../fixtures/hypothesis/sample-size.fixtures.json', import.meta.url))).json();
const varianceFixture = await (await fetch(new URL('../../fixtures/hypothesis/sample-size-variance.fixtures.json', import.meta.url))).json();

const countFixture = await (await fetch(new URL('../../fixtures/attribute/sample-size-attribute.fixtures.json', import.meta.url))).json();

const EFFECT = {
  varianceOne: { sigma0: null, sigmaAlt: null },
  varianceTwo: { ratio: null },
  mean: { delta: null, sigma: null },
  proportionOne: { p0: null, p1: null },
  proportionTwo: { p1: null, p2: null },
  rateOne: { rate0: null, rate1: null },
  rateTwo: { rate1: null, rate2: null },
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

  // Reference: normal, binomial and Poisson distribution of SciPy.
  const VARIANT = {
    proportionOne: ['proportion', 'one'], proportionTwo: ['proportion', 'two'], rateOne: ['rate', 'one'], rateTwo: ['rate', 'two'],
  };
  /** @param {string} variant @param {object} effect @param {object} [o] */
  const counts = (variant, effect, o = {}) => analyze(inputs({
    category: VARIANT[variant][0], testType: VARIANT[variant][1], ...o, effect: { [variant]: effect },
  }));
  for (const { id, inputs: { variant, effect, n, ...rest }, expected } of countFixture.test_cases) {
    if (n !== undefined) continue;
    test(`required n for counts against SciPy: ${id}`, () => {
      const a = counts(variant, effect, rest);
      assertEqual(a.nRequired, expected.nRequired);
      assertEqual(a.totalN, expected.nRequired * (variant.endsWith('Two') ? 2 : 1));
      assertEqual(a.blocked, null);
      if (expected.exactPower === null) assertEqual(a.exactPower, null);
      else assertAlmostEqual(a.exactPower, expected.exactPower, 1e-6);
    });
  }

  test('counts: equal values and an effect against the direction give no n, each with its reason', () => {
    for (const [variant, same, up] of [
      ['proportionOne', { p0: 0.1, p1: 0.1 }, { p0: 0.1, p1: 0.2 }], ['proportionTwo', { p1: 0.1, p2: 0.1 }, { p1: 0.2, p2: 0.1 }],
      ['rateOne', { rate0: 2, rate1: 2 }, { rate0: 2, rate1: 3 }], ['rateTwo', { rate1: 2, rate2: 2 }, { rate1: 3, rate2: 2 }],
    ]) {
      for (const direction of ['two-sided', 'greater', 'less']) {
        const a = counts(variant, same, { direction });
        assertEqual(a.blocked, 'equal', `${variant} ${direction}`);
        assertEqual(a.nRequired, null);
        assertEqual(a.totalN, null);
        assertEqual(a.exactPower, null);
        assertEqual(a.fewEvents, false);
        assertEqual(a.capExceeded, false);
      }
      assertEqual(counts(variant, up, { direction: 'less' }).blocked, 'direction', variant);
      assertEqual(counts(variant, up, { direction: 'less' }).nRequired, null);
      assertEqual(counts(variant, up, { direction: 'greater' }).blocked, null, variant);
    }
  });

  test('counts: the search ends at 1,000,000', () => {
    const a = counts('proportionTwo', { p1: 0.5, p2: 0.5001 });
    assertEqual(a.nRequired, N_CAP_COUNTS);
    assertEqual(a.cap, 1e6);
    assertEqual(a.capExceeded, true);
    assertEqual(a.curve.at(-1).n, 1e6);
    assertEqual(counts('proportionOne', { p0: 0.5, p1: 0.5001 }).exactPower, null);
    assertEqual(analyze(inputs({ effect: { varianceOne: { sigma0: 1, sigmaAlt: 2 } } })).cap, N_CAP);
  });

  test('counts: few expected events only flag two samples', () => {
    assertEqual(counts('proportionTwo', { p1: 0.1, p2: 0.0001 }).fewEvents, true);
    assertEqual(counts('proportionTwo', { p1: 0.9, p2: 0.9999 }).fewEvents, true);
    assertEqual(counts('proportionTwo', { p1: 0.1, p2: 0.05 }).fewEvents, false);
    assertEqual(counts('rateTwo', { rate1: 0.1, rate2: 0.0001 }).fewEvents, true);
    assertEqual(counts('rateTwo', { rate1: 2, rate2: 1.5 }).fewEvents, false);
    assertEqual(counts('proportionOne', { p0: 0.0001, p1: 0.1 }).fewEvents, false);
    assertEqual(analyze(inputs({ testType: 'two', effect: { varianceTwo: { ratio: 9 } } })).fewEvents, false);
  });

  test('counts: a few units can be enough, the curve starts at 1', () => {
    const a = counts('rateOne', { rate0: 100, rate1: 200 });
    assertEqual(a.nRequired, 1);
    assertEqual(a.curve[0].n, 1);
    assertEqual(a.curve.at(-1).n, 30);
  });

  test('counts: the effect is the signed difference without rounding noise', () => {
    assertEqual(counts('proportionOne', { p0: 0.01, p1: 0.03 }).effectValue, 0.02);
    assertEqual(counts('proportionTwo', { p1: 0.3, p2: 0.1 }).effectValue, 0.2);
    assertEqual(counts('rateOne', { rate0: 0.3, rate1: 0.1 }).effectValue, -0.2);
  });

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
