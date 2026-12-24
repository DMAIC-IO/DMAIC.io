/**
 * Power of one-way ANOVA and two-level factorial designs
 * (engines/design-power-engine.js) against SciPy's noncentral F.
 */
import { suite, test, assertEqual, assertDeepEqual, assertAlmostEqual, assertTrue } from '../test-utils.js';
import { assertRelativeTime } from '../helpers/time-budget.js';
import { powerOneWayAnova, powerFactorial, factorialDesign } from '../../js/engines/design-power-engine.js';
import { powerTwoSampleT } from '../../js/engines/hypothesis-test-engine.js';

const fixture = await (await fetch(new URL('../fixtures/hypothesis/sample-size-designs.fixtures.json', import.meta.url))).json();

suite('design-power-engine', () => {
  for (const { id, inputs: { variant, effect: e, alpha }, expected } of fixture.test_cases) {
    if (variant === 'paired') continue;
    test(`power against SciPy: ${id}`, () => {
      const got = variant === 'anova'
        ? powerOneWayAnova(expected.nRequired, e.groups, e.delta, e.sigma, alpha)
        : powerFactorial(expected.nRequired, e, e.delta, e.sigma, alpha);
      assertAlmostEqual(got, expected.powerAtN, 1e-7);
    });
  }

  test('ANOVA of two groups equals the two-sided two-sample t-test', () => {
    assertAlmostEqual(powerOneWayAnova(12, 2, 1, 1.2, 0.05), powerTwoSampleT(12, 12, 1, 1.2, 0.05, 'two-sided'), 1e-7);
  });

  test('factorialDesign: runs and model terms; too few runs for the factors is no design', () => {
    assertDeepEqual(factorialDesign({ factors: 3, fraction: 0, terms: 'full' }), { runs: 8, modelTerms: 7 });
    assertDeepEqual(factorialDesign({ factors: 7, fraction: 4, terms: 'main' }), { runs: 8, modelTerms: 7 });
    assertDeepEqual(factorialDesign({ factors: 5, fraction: 1, terms: 'main' }), { runs: 16, modelTerms: 5 });
    assertEqual(factorialDesign({ factors: 4, fraction: 2, terms: 'main' }), null);
    assertEqual(factorialDesign({ factors: 2, fraction: 5, terms: 'main' }), null);
  });

  test('no degrees of freedom for the error: power 0', () => {
    assertEqual(powerFactorial(1, { factors: 3, fraction: 0, terms: 'full' }, 5, 1, 0.05), 0);
    assertEqual(powerFactorial(1, { factors: 4, fraction: 2, terms: 'main' }, 5, 1, 0.05), 0);
    assertEqual(powerOneWayAnova(1, 3, 5, 1, 0.05), 0);
  });

  test('a huge effect stays finite and quick', () => {
    // Measured: 0.2 × the reference work; a series that does not end early takes far longer.
    assertRelativeTime('power of a huge effect', 1, () => {
      assertTrue(powerOneWayAnova(5000, 3, 1e6, 1, 0.05) > 0.999999);
      assertTrue(powerFactorial(5000, { factors: 15, fraction: 0, terms: 'full' }, 1e6, 1, 0.05) > 0.999999);
    });
  });
});
