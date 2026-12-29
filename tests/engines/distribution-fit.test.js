/**
 * D.Mike — Distribution fit engine: probabilities, goodness-of-fit tests, fits, ranking.
 * Reference values: mpmath (60 digits) and SciPy, see `generated_with` and
 * `generator_script` in the fixture.
 */
import { suite, test, assertAlmostEqual, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { runDistributionFit, ksPValue, poissonPMF, binomialPMF, gammaCDF,
  CONTINUOUS_DISTRIBUTIONS, fitContinuous, distributionFunctions } from '../../js/engines/distribution-fit-engine.js';

const resp = await fetch(new URL('../fixtures/distributions/distribution-fit.fixtures.json', import.meta.url));
const fixture = await resp.json();
const tolerance = fixture.tolerances.default;

/** Mulberry32: the same draws in every run. */
const seededRandom = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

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
        const { chi2, params } = results.find((r) => r.name === name);
        if ('n' in ref) assertEqual(params.n ?? null, ref.n, `${name} n: ${params.n}`);
        assertEqual(chi2.df, ref.df, `${name} df: ${chi2.df}`);
        if (ref.df === null) {
          assertDeepEqual(chi2, { chi2: null, df: null, p: null }, name);
          continue;
        }
        assertAlmostEqual(chi2.chi2, ref.chi2, tolerance, `${name} chi2: ${chi2.chi2}`);
        assertAlmostEqual(chi2.p, ref.p, 1e-6, `${name} p: ${chi2.p}`);
      }
    });
  }

  for (const { id, inputs, expected } of fixture.known_n_cases) {
    test(`${id}: only p is estimated`, () => {
      const { chi2, params } = runDistributionFit(inputs.data, 'discrete', inputs.n).results.find((r) => r.name === 'Binomial');
      assertEqual(params.n, inputs.n);
      assertAlmostEqual(params.p, expected.pHat, tolerance);
      assertEqual(chi2.df, expected.df);
      assertAlmostEqual(chi2.chi2, expected.chi2, tolerance);
      assertAlmostEqual(chi2.p, expected.p, 1e-6);
    });
  }

  test('a known n below the largest value: not testable', () => {
    const binomial = runDistributionFit([1, 2, 3, 4, 9], 'discrete', 8).results.find((r) => r.name === 'Binomial');
    assertDeepEqual([binomial.params, binomial.score], [{ n: 8 }, null]);
  });

  test('with a known n whole numbers are counts: equal values are not spread', () => {
    const data = Array.from({ length: 100 }, (_, i) => 490 + (i * 37) % 21);
    const normal = (trials) => runDistributionFit(data, 'auto', trials).results.find((r) => r.name === 'Normal').ks.D;
    assertTrue(normal(4000) > normal(null), `${normal(4000)} ${normal(null)}`);
    assertEqual(normal(1), normal(null));
  });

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

suite('distribution-fit engine: K-S test with estimated parameters against SciPy', () => {
  for (const { id, inputs, expected } of fixture.ks_cases) {
    test(id, () => {
      const { results } = runDistributionFit(inputs.data, 'continuous');
      for (const [name, ref] of Object.entries(expected)) {
        const { ks, params } = results.find((r) => r.name === name);
        if (ref.shape) assertAlmostEqual(params['α'], ref.shape, tolerance, `${name} shape: ${params['α']}`);
        assertAlmostEqual(ks.D, ref.D, 1e-5, `${name} D: ${ks.D}`);
        // The reference is simulated, the engine uses fitted curves.
        assertTrue(Math.abs(ks.p - ref.p) < 0.003 + 0.08 * ref.p, `${name} p: ${ks.p}, SciPy ${ref.p}`);
      }
    });
  }

  // Percentage points as usually cited from Stephens (1974) for estimated
  // parameters; entered from memory, not checked against the paper.
  test('p-values at the percentage points cited from Stephens', () => {
    const r = Math.sqrt(50);
    const points = [[0.15, 0.775, 0.926], [0.1, 0.819, 0.99], [0.05, 0.895, 1.094], [0.025, 0.955, 1.19], [0.01, 1.035, 1.308]];
    for (const [p, normal, exponential] of points) {
      const pNormal = ksPValue(normal / (r - 0.01 + 0.85 / r), 50, 'Normal');
      const pExponential = ksPValue(exponential / (r + 0.26 + 0.5 / r) + 0.2 / 50, 50, 'Exponential');
      assertTrue(Math.abs(pNormal - p) < 0.1 * p, `Normal ${p}: ${pNormal}`);
      assertTrue(Math.abs(pExponential - p) < 0.15 * p, `Exponential ${p}: ${pExponential}`);
    }
  });
});

suite('distribution-fit engine: rejection rate of true distributions', () => {
  /** Share of samples from `draw` for which the fit `name` is rejected at 5 %. */
  const rejected = (name, type, size, draw) => {
    const random = seededRandom(20261204);
    let tested = 0, rejections = 0;
    for (let i = 0; i < 400; i++) {
      const { score } = runDistributionFit(Array.from({ length: size }, () => draw(random)), type).results
        .find((r) => r.name === name);
      if (score === null) continue;
      tested++;
      if (score < 0.05) rejections++;
    }
    return rejections / tested;
  };
  const binomial = (n, p) => (random) => {
    let k = 0;
    for (let i = 0; i < n; i++) k += random() < p;
    return k;
  };
  const exponential = (random) => -Math.log(1 - random());
  const normal = (random) => Math.sqrt(2 * exponential(random)) * Math.cos(2 * Math.PI * random());
  const CASES = [
    ['Binomial', 'discrete', 'n = 50, p = 0.3', 50, binomial(50, 0.3)],
    ['Binomial', 'discrete', 'n = 5, p = 0.5', 50, binomial(5, 0.5)],
    ['Exponential', 'continuous', 'n = 30', 30, exponential],
    ['Weibull', 'continuous', 'n = 30', 30, (random) => exponential(random) ** 0.4],
    ['Gamma', 'continuous', 'n = 30', 30, (random) => exponential(random) + exponential(random)],
  ];

  // Equal values must not count as a deviation: 34 % were rejected with them on one spot.
  for (const type of ['continuous', 'auto']) {
    test(`Normal, rounded to a fifth of the standard deviation, ${type}: at most 5 %`, () => {
      const rate = rejected('Normal', type, 100, (random) => 500 + Math.round(5 * normal(random)));
      assertTrue(rate < 0.05, `${rate}`);
    });
  }

  for (const [name, type, label, size, draw] of CASES) {
    test(`${name}, ${label}: close to 5 %`, () => {
      const rate = rejected(name, type, size, draw);
      assertTrue(rate > 0.015 && rate < 0.09, `${rate}`);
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
    assertEqual(results[0].name, 'Exponential');
  });

  test('counts are not taken for rounded measurements: Poisson wins', () => {
    const { inputs } = fixture.fit_cases.find((c) => c.id === 'errors_per_day');
    const [first, second] = ranking(inputs.data);
    assertEqual(first.name, 'Poisson');
    assertTrue(second.score < 0.5, `${second.name} ${second.score}`);
  });

  test('a binomial distribution needs less scatter than a Poisson distribution', () => {
    const { inputs } = fixture.fit_cases.find((c) => c.id === 'errors_per_day');
    const binomial = ranking(inputs.data, 'discrete')[1];
    assertDeepEqual([binomial.name, binomial.score, Object.keys(binomial.params)], ['Binomial', null, []]);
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

  /** 50 values of a normal distribution 500 ± 5, rounded to whole numbers. */
  const ROUNDED = [
    497, 507, 496, 500, 504, 501, 508, 498, 501, 507, 497, 497, 499, 504, 500, 491, 496, 503, 499, 506, 502, 506, 499, 505, 500,
    504, 498, 505, 495, 506, 502, 505, 507, 498, 503, 499, 499, 495, 494, 502, 499, 504, 493, 498, 495, 503, 492, 498, 505, 492,
  ];
  const names = (results) => results.map((r) => r.name);

  test('auto: a binomial distribution with an estimated n does not rank before a fitting continuous one', () => {
    const results = ranking(ROUNDED);
    const fitting = results.filter((r) => r.type === 'cont' && r.score >= 0.05).length;
    assertTrue(fitting > 1, 'several continuous distributions fit');
    assertEqual(names(results).indexOf('Binomial'), fitting, names(results).join());
    assertTrue(results[fitting].score > results[0].score, 'its p-value stays the largest');
  });

  test('auto: only the order changes, no value', () => {
    const [auto, discrete] = [ranking(ROUNDED), ranking(ROUNDED, 'discrete')]
      .map((results) => results.find((r) => r.name === 'Binomial'));
    assertDeepEqual([auto.params, auto.chi2, auto.score], [discrete.params, discrete.chi2, discrete.score]);
    const others = ranking(ROUNDED).filter((r) => r.name !== 'Binomial').map((r) => r.score);
    assertDeepEqual(others, [...others].sort((a, b) => b - a));
  });

  test('a known n or the data type discrete leaves the binomial distribution first', () => {
    assertEqual(ranking(ROUNDED, 'discrete')[0].name, 'Binomial');
    const { inputs } = fixture.known_n_cases[0];
    const known = runDistributionFit(inputs.data, 'auto', inputs.n).results;
    assertTestedFirst(known);
  });

  test('auto: without a fitting continuous distribution the binomial one keeps its place', () => {
    const counts = [0, 1, 1, 1, 2, 2, 2, 2, 1, 1, 2, 1, 3, 1, 2, 2, 1, 1, 2, 2, 1, 2, 1, 2, 3, 1, 2, 1, 1, 2];
    const results = ranking(counts);
    assertTrue(results.every((r) => r.type === 'disc' || !(r.score >= 0.05)), JSON.stringify(results));
    assertEqual(results[0].name, 'Binomial');
  });

  test('integers beyond 2^53 are not told apart: not testable', () => {
    const top = 1e20;
    const results = ranking([0, 1, 1, 2, 2, 2, 3, 3, 4].map((i) => top - i * 1e6), 'discrete');
    assertTrue(results.every((r) => r.score === null), JSON.stringify(results));
  });
});

suite('distribution-fit engine: single distributions', () => {
  const PARAMS = {
    normal: { 'μ': 10, 'σ': 2 }, lognormal: { 'μ_log': 1, 'σ_log': 0.5 }, weibull: { k: 1.5, 'λ': 5 },
    exponential: { 'λ': 0.2 }, gamma: { 'α': 2, 'β': 0.4 },
  };

  test('exponential: closed form', () => {
    const f = distributionFunctions('exponential', { 'λ': 1 });
    assertAlmostEqual(f.quantile(0.0013498980316300946), 0.0013508099647481938, 1e-15);
    assertAlmostEqual(f.quantile(0.5), Math.LN2, 1e-15);
    assertAlmostEqual(f.upper(5), 0.006737946999085467, 1e-17);
  });
  test('quantile inverts lower for every distribution', () => {
    for (const id of CONTINUOUS_DISTRIBUTIONS) {
      const f = distributionFunctions(id, PARAMS[id]);
      for (const p of [0.00135, 0.5, 0.99865]) assertAlmostEqual(f.lower(f.quantile(p)), p, 1e-10, `${id} ${p}`);
    }
  });
  test('lower and upper add up to 1, the far tail is never negative', () => {
    for (const id of CONTINUOUS_DISTRIBUTIONS) {
      const f = distributionFunctions(id, PARAMS[id]);
      const m = f.quantile(0.5);
      assertAlmostEqual(f.lower(m * 1.2) + f.upper(m * 1.2), 1, 1e-12, id);
      const far = f.upper(f.quantile(0.99865) * 5);
      assertTrue(far >= 0 && far < 1e-3, `${id}: ${far}`);
    }
  });
  test('nothing lies below 0 except for the normal distribution', () => {
    for (const id of CONTINUOUS_DISTRIBUTIONS.filter((d) => d !== 'normal')) {
      const f = distributionFunctions(id, PARAMS[id]);
      assertEqual(f.lower(0), 0, id);
      assertEqual(f.lower(-1), 0, id);
      assertEqual(f.upper(-1), 1, id);
      assertEqual(f.pdf(-1), 0, id);
    }
  });
  test('fitContinuous gives the fit of runDistributionFit', () => {
    const rnd = seededRandom(7);
    const data = Array.from({ length: 80 }, () => Math.round(50 * (-Math.log(1 - rnd())) ** (1 / 1.5)) / 10 + 0.1);
    const all = runDistributionFit(data, 'continuous').results;
    const names = { normal: 'Normal', lognormal: 'Log-Normal', weibull: 'Weibull', exponential: 'Exponential', gamma: 'Gamma' };
    for (const id of CONTINUOUS_DISTRIBUTIONS) {
      const one = fitContinuous(id, data), other = all.find((r) => r.name === names[id]);
      assertDeepEqual(one.params, other.params, id);
      assertDeepEqual(one.ks, other.ks, id);
    }
  });
});
