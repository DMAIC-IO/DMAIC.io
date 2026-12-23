/**
 * Power and sample size for proportions and Poisson rates against SciPy
 * (see `generator_script` in the fixture).
 */
import { suite, test, assertEqual, assertTrue, assertAlmostEqual } from '../test-utils.js';
import {
  powerOneProportion, powerTwoProportions, powerOneRate, powerTwoRates,
  exactPowerOneProportion, exactPowerOneRate, findRequiredNMonotone,
} from '../../js/engines/attribute-power-engine.js';

const fixture = await (await fetch(new URL('../fixtures/attribute/sample-size-attribute.fixtures.json', import.meta.url))).json();

const NORMAL = { proportionOne: powerOneProportion, proportionTwo: powerTwoProportions, rateOne: powerOneRate, rateTwo: powerTwoRates };
const EXACT = { proportionOne: exactPowerOneProportion, rateOne: exactPowerOneRate };
const { relative, absolute } = fixture.tolerances.default;
const near = (got, exp, msg) => assertAlmostEqual(got, exp, Math.max(absolute, relative * Math.abs(exp)), msg);

suite('attribute-power-engine', () => {
  for (const { id, inputs: { variant, effect, alpha, direction, power, n: fixedN }, expected } of fixture.test_cases) {
    test(`against SciPy: ${id}`, () => {
      const [a, b] = Object.values(effect);
      const at = (n) => NORMAL[variant](n, a, b, alpha, direction);
      const n = fixedN ?? findRequiredNMonotone(power, at, 1, 1e6);
      if (fixedN === undefined) assertEqual(n, expected.nRequired);
      near(at(n), expected.powerAtN, 'normal');
      if (expected.exactPower !== null) near(EXACT[variant](n, a, b, alpha, direction), expected.exactPower, 'exact');
    });
  }

  test('book example (Melzer 2019, 9.15): 3.2 % against 0.66 %, n = 500', () => {
    assertAlmostEqual(powerTwoProportions(500, 0.032, 0.0066, 0.05, 'two-sided'), 0.8323, 5e-5);
    assertAlmostEqual(powerTwoProportions(500, 0.032, 0.0066, 0.05, 'greater'), 0.8997, 5e-5);
  });

  test('the approximation plans too few parts for rare defects', () => {
    const n = findRequiredNMonotone(0.8, (k) => powerOneProportion(k, 0.01, 0.02, 0.05, 'greater'), 1, 1e6);
    assertEqual(n, 793);
    assertAlmostEqual(exactPowerOneProportion(n, 0.01, 0.02, 0.05, 'greater'), 0.716, 5e-4);
  });

  test('every power is a finite number from 0 to 1 at the edges', () => {
    for (const dir of ['two-sided', 'greater', 'less']) {
      for (const n of [1, 2, 5]) {
        for (const [a, b] of [[0.001, 0.999], [0.999, 0.001], [1e-9, 0.5]]) {
          for (const f of [powerOneProportion, powerTwoProportions, exactPowerOneProportion, powerOneRate, powerTwoRates, exactPowerOneRate]) {
            const p = f(n, a, b, 0.05, dir);
            assertTrue(Number.isFinite(p) && p >= 0 && p <= 1, `${f.name} ${dir} ${n} ${a} ${b}: ${p}`);
          }
        }
      }
    }
  });

  test('huge rates end and stay between 0 and 1', () => {
    for (const [a, b] of [[1e300, 2e300], [1e9, 1.0001e9], [1e-9, 1e12]]) {
      const p = exactPowerOneRate(3, a, b, 0.05, 'two-sided');
      assertTrue(p > 0.99 && p <= 1, `${a} ${b}: ${p}`);
    }
  });

  test('search: first n that reaches the goal, min at once, max when out of reach', () => {
    const calls = [];
    const f = (n) => { calls.push(n); return n / 1e6; };
    assertEqual(findRequiredNMonotone(0.123457, f, 1, 1e6), 123457);
    assertTrue(calls.length < 50, `${calls.length} evaluations`);
    assertEqual(findRequiredNMonotone(0.5, () => 0.9, 1, 1e6), 1);
    assertEqual(findRequiredNMonotone(0.5, () => 0.1, 1, 1e6), 1e6);
    assertEqual(findRequiredNMonotone(1, f, 1, 1e6), 1e6);
  });
});
