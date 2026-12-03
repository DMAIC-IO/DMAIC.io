/**
 * D.Mike — Distribution fit engine: probabilities, chi-squared test, Weibull fit, ranking.
 * Reference values: mpmath (60 digits) and SciPy, see `generated_with` and
 * `generator_script` in the fixture.
 */
import { suite, test, assertAlmostEqual, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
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

suite('distribution-fit engine: chi-squared test against SciPy', () => {
  for (const { id, inputs, expected } of fixture.fit_cases) {
    test(id, () => {
      const { results } = runDistributionFit(inputs.data, 'discrete');
      for (const [name, ref] of Object.entries(expected)) {
        const { chi2 } = results.find((r) => r.name === name);
        assertEqual(chi2.df, ref.df, `${name} df: ${chi2.df}`);
        if (ref.df === null) {
          assertDeepEqual(chi2, ref, name);
          continue;
        }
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
      assertTrue(results.every((r) => r.score === null || r.score < 1e-6), 'not a good fit');
    });
    test(`ends for values close to ${top}`, () => {
      const step = Math.max(1, top * 2 ** -50);
      const data = [0, 1, 1, 2, 2, 2, 3, 3, 4].map((i) => top - i * step).map(Math.round);
      assertEqual(runDistributionFit(data, 'discrete').results.length, 2);
    });
  }
});

suite('distribution-fit engine: Weibull fit against mpmath/SciPy', () => {
  for (const { id, inputs, expected } of fixture.weibull_cases) {
    test(id, () => {
      const { params, ks } = runDistributionFit(inputs.data, 'continuous').results.find((r) => r.name === 'Weibull');
      assertAlmostEqual(params.k, expected.k, tolerance, `k: ${params.k}`);
      assertAlmostEqual(params['λ'], expected.lambda, tolerance, `λ: ${params['λ']}`);
      assertAlmostEqual(ks.D, expected.D, 1e-6, `D: ${ks.D}`);
    });
  }
});

suite('distribution-fit engine: ranking', () => {
  const ranking = (data, type = 'auto') => runDistributionFit(data, type).results;
  const assertTestedFirst = (results) => {
    const scores = results.map((r) => r.score);
    const tested = scores.filter((s) => s !== null);
    assertTrue(tested.every(Number.isFinite), scores.join());
    assertDeepEqual(scores, [...tested.sort((a, b) => b - a), ...scores.filter((s) => s === null)]);
  };

  test('a discrete distribution does not win untested', () => {
    const results = ranking(fixture.fit_cases.find((c) => c.id === 'sparse_small_sample').inputs.data);
    assertTestedFirst(results);
    assertEqual(results[0].name, 'Normal');
  });

  test('too few classes: no p-value, behind every tested distribution', () => {
    const results = ranking([0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    assertTestedFirst(results);
    const untested = results.filter((r) => r.score === null).map((r) => r.name);
    assertTrue(untested.includes('Poisson') && untested.includes('Binomial'), untested.join());
  });

  test('a fit without finite values does not disturb the order', () => {
    const results = ranking([-1.5, 5.5, 5.5, 5.5, 5.5, 5.5]);
    assertTestedFirst(results);
    assertDeepEqual(results.slice(0, 2).map((r) => r.name), ['Exponential', 'Normal']);
    assertTrue(results.slice(2).every((r) => r.score === null), 'fits without spread');
  });

  test('integers beyond 2^53 are not told apart: not testable', () => {
    const top = 1e20;
    const results = ranking([0, 1, 1, 2, 2, 2, 3, 3, 4].map((i) => top - i * 1e6), 'discrete');
    assertTrue(results.every((r) => r.score === null), JSON.stringify(results));
  });
});
