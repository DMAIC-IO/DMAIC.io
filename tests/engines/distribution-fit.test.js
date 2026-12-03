/**
 * D.Mike — Distribution fit engine: large integers.
 * Reference values: mpmath (60 digits) and SciPy, see `generated_with` and
 * `generator_script` in the fixture.
 */
import { suite, test, assertAlmostEqual, assertEqual, assertTrue } from '../test-utils.js';
import { runDistributionFit, poissonPMF, binomialPMF, gammaCDF } from '../../js/engines/distribution-fit-engine.js';

const resp = await fetch(new URL('../fixtures/distributions/distribution-fit.fixtures.json', import.meta.url));
const fixture = await resp.json();
const tolerance = fixture.tolerances.default;

const FUNCTIONS = {
  poissonPMF: ({ k, lambda }) => poissonPMF(k, lambda),
  binomialPMF: ({ k, n, p }) => binomialPMF(k, n, p),
  gammaCDF: ({ x, a, b }) => gammaCDF(x, a, b),
};

suite('distribution-fit engine: probabilities against mpmath/SciPy', () => {
  for (const { id, inputs, expected } of fixture.test_cases) {
    test(id, () => {
      assertAlmostEqual(FUNCTIONS[inputs.function](inputs), expected.result, tolerance);
    });
  }
});

suite('distribution-fit engine: discrete fit of large integers', () => {
  for (const { id, inputs, expected } of fixture.fit_cases) {
    test(id, () => {
      const { results } = runDistributionFit(inputs.data, 'discrete');
      for (const [name, ref] of Object.entries(expected)) {
        const { chi2 } = results.find((r) => r.name === name);
        assertEqual(chi2.df, ref.df, `${name} df: ${chi2.df}`);
        assertAlmostEqual(chi2.chi2, ref.chi2, tolerance, `${name} chi2: ${chi2.chi2}`);
        assertAlmostEqual(chi2.p, ref.p, 1e-6, `${name} p: ${chi2.p}`);
      }
    });
  }

  // Only cells that can count are visited. A loop up to the largest value
  // would not end here (1e15) or could not even advance (beyond 2^53).
  for (const top of [1e9, 1e15, 1e20]) {
    test(`ends for a single value of ${top}`, () => {
      const { results } = runDistributionFit([1, 2, 3, 4, 5, 6, 7, 8, 9, top], 'discrete');
      assertEqual(results.length, 2);
      assertTrue(results.every((r) => Number.isFinite(r.chi2.p)));
    });
    test(`ends for values close to ${top}`, () => {
      const step = Math.max(1, top * 2 ** -50);
      const data = [0, 1, 1, 2, 2, 2, 3, 3, 4].map((i) => top - i * step).map(Math.round);
      assertEqual(runDistributionFit(data, 'discrete').results.length, 2);
    });
  }
});
