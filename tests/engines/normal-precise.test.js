/**
 * D.Mike — High-precision normal distribution (normal-precise.js)
 * Reference values: SciPy (fixture file), R 4.x pnorm / qnorm, mpmath.
 */

import { suite, test, assertAlmostEqual, assertEqual, assertTrue } from '../test-utils.js';
import {
  lnNormalUpperTail, normalCdfPrecise, normalQuantilePrecise, normalUpperQuantileFromLn, normalUpperTailPrecise,
} from '../../js/engines/normal-precise.js';

const data = await (await fetch(new URL('../fixtures/distributions/normal-precise.fixtures.json', import.meta.url))).json();
const FUNCTIONS = { cdf: normalCdfPrecise, upperTail: normalUpperTailPrecise, quantile: normalQuantilePrecise, lnUpperTail: lnNormalUpperTail };

suite('normal-precise — as scipy.stats.norm', () => {
  for (const tc of data.test_cases) {
    const tolerance = data.tolerances.overrides[tc.tolerance_override] ?? data.tolerances.default;
    test(`${tc.id}: ${tc.description}`, () => {
      tc.inputs.x.forEach((x, k) => {
        assertAlmostEqual(FUNCTIONS[tc.inputs.function](x), tc.expected.values[k], tolerance, `x = ${x}`);
      });
    });
  }
});

suite('normal-precise — normalQuantilePrecise (AS241, as R qnorm)', () => {
  const cases = [
    [0.975, 1.959963984540054],
    [0.3, -0.5244005127080407],
    [1e-10, -6.361340902404056],
    [0.5, 0],
  ];
  for (const [p, expected] of cases) {
    test(`qnorm(${p})`, () => {
      assertAlmostEqual(normalQuantilePrecise(p), expected, { absolute: 1e-15, relative: 1e-15 });
    });
  }
  test('boundaries and invalid input', () => {
    assertEqual(normalQuantilePrecise(0), -Infinity);
    assertEqual(normalQuantilePrecise(1), Infinity);
    assertTrue(Number.isNaN(normalQuantilePrecise(-0.1)));
    assertTrue(Number.isNaN(normalQuantilePrecise(1.1)));
    assertTrue(Number.isNaN(normalQuantilePrecise(NaN)));
  });
});

suite('normal-precise — normalCdfPrecise (Marsaglia 2004, as R pnorm)', () => {
  const cases = [
    [1.96, 0.9750021048517795],
    [-1, 0.15865525393145707],
    [-3, 0.0013498980316301],
    [0, 0.5],
  ];
  for (const [x, expected] of cases) {
    test(`pnorm(${x})`, () => {
      assertAlmostEqual(normalCdfPrecise(x), expected, 1e-15);
    });
  }
  test('tails, infinities and NaN', () => {
    assertEqual(normalCdfPrecise(-40), 0);
    assertEqual(normalCdfPrecise(40), 1);
    assertEqual(normalCdfPrecise(-Infinity), 0);
    assertEqual(normalCdfPrecise(Infinity), 1);
    assertTrue(Number.isNaN(normalCdfPrecise(NaN)));
  });
  test('round trip qnorm(pnorm(x)) on [-5, 5]', () => {
    for (let x = -5; x <= 5; x += 0.25) {
      assertAlmostEqual(normalQuantilePrecise(normalCdfPrecise(x)), x, 1e-9, `x = ${x}`);
    }
  });
});

suite('normal-precise — normalUpperTailPrecise at the ends', () => {
  test('sf(-Infinity) = 1', () => {
    assertEqual(normalUpperTailPrecise(-Infinity), 1);
  });
  test('sf(NaN) = NaN', () => {
    assertTrue(Number.isNaN(normalUpperTailPrecise(NaN)));
  });
});

suite('normal-precise — tails below the number range (mpmath, 60 digits)', () => {
  for (const [lnP, z] of [[-800, 39.88469483825668], [-1000, 44.6157477319694], [-1e6, 1414.2077829910172]]) {
    test(`ln Q(z) = ${lnP}`, () => {
      assertAlmostEqual(normalUpperQuantileFromLn(lnP), z, { absolute: 1e-12, relative: 1e-12 });
      assertAlmostEqual(lnNormalUpperTail(z), lnP, { absolute: 1e-12, relative: 1e-12 });
    });
  }
  test('agrees with the probability where that exists, and ends at Infinity', () => {
    for (const z of [-2, 0, 2.5, 5, 20]) assertAlmostEqual(lnNormalUpperTail(z), Math.log(normalUpperTailPrecise(z)), 1e-12);
    assertEqual(normalUpperQuantileFromLn(-Infinity), Infinity);
  });
});
