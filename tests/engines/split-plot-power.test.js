/**
 * D.Mike — Split-Plot Power Engine Tests
 *
 * Degrees of freedom, variance and power of designs in whole plots, blocks and
 * with runs in the middle against R (aov, lm, skpr, simulation).
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../test-utils.js';
import { errorDegreesOfFreedom, coefficientVariances } from '../../js/engines/split-plot-power-engine.js';
import { isBalancedSplitPlot } from '../../js/engines/split-plot-engine.js';
import { termValue } from '../../js/engines/doe-terms.js';
import { evaluateDesign } from '../../js/modules/doe-planner/domain/analysis.js';

const { test_cases: CASES } = await (await fetch(new URL('../fixtures/doe/split-plot-power.fixtures.json', import.meta.url))).json();
const listOf = (v) => (Array.isArray(v) ? v : [v]);

suite('Split-plot power — against R', () => {
  for (const { id, inputs, expected } of CASES) {
    const { coded, ratio, effects, wholePlots = null, blocks = null } = inputs;
    const terms = listOf(inputs.terms);
    const X = coded.map((row) => [1, ...terms.map((t) => termValue(t, row))]);
    test(`${id}: degrees of freedom and variance of every term`, () => {
      const df = errorDegreesOfFreedom(X, { wholePlots, blocks });
      assertEqual(df.within, expected.dfWithin);
      assertEqual(df.wholePlot, expected.dfWholePlot ?? null);
      const variances = coefficientVariances(X, wholePlots, ratio, blocks);
      terms.forEach((t, j) => assertClose(variances[j + 1], expected.variances[t], 1e-9, t));
    });
    test(`${id}: power of every kind of terms as the planner evaluates it`, () => {
      const ev = evaluateDesign(coded, coded[0].length, 0, 'full', 0.05, { terms, wholePlotIds: wholePlots, blockIds: blocks, varianceRatio: ratio });
      const groups = ev.powerGroups ?? [{ error: 'run', kinds: Object.keys(expected.run), terms, rows: ev.power }];
      for (const error of ['run', 'wholePlot']) {
        const own = groups.filter((g) => g.error === error);
        assertDeepEqual(own.flatMap((g) => g.kinds).sort(), Object.keys(expected[error] ?? {}).sort());
        for (const { kinds, rows } of own) {
          for (const kind of kinds) {
            rows.forEach((row, i) => {
              const value = expected[error][kind][i];
              assertEqual(row.effectSize, effects[i]);
              if (value === null) assertEqual(row.power, null);
              else assertClose(row.power, value, 1e-6, `${kind} ${effects[i]}`);
            });
          }
        }
      }
      assertDeepEqual(ev.power, groups.find((g) => g.error === 'run' && g.kinds.includes('main')).rows);
      // The simulated experiments have an effect of 2 in every term; the least precise term is the lowest hit rate.
      // 1500 experiments have a standard error below 1.3 points, 20000 one of 0.4.
      if (!expected.simulated) return;
      for (const g of groups) {
        const hits = g.terms.map((t) => expected.simulated[t]);
        assertTrue(Math.abs(g.rows[3].power - Math.min(...hits)) < 0.04, `simulated ${g.error} ${g.kinds}: ${g.rows[3].power} against ${hits}`);
      }
    });
  }
});

suite('Split-plot power — variance', () => {
  const X = [[1, -1, -1], [1, -1, 1], [1, 1, -1], [1, 1, 1]];
  test('whole plots of equal size: (1 + m · ratio) / n between, 1 / n within', () => {
    const [, hard, easy] = coefficientVariances(X, [1, 1, 2, 2], 3);
    assertClose(hard, (1 + 2 * 3) / 4, 1e-12);
    assertClose(easy, 1 / 4, 1e-12);
  });
  test('without whole plots it is the inverse of X\'X: 1 / n for two orthogonal levels', () => {
    for (const v of coefficientVariances(X, null, 1)) assertClose(v, 1 / 4, 1e-12);
  });
  test('a singular model has none', () => assertEqual(coefficientVariances(X.map(([i, a]) => [i, a, a]), [1, 1, 2, 2], 1), null));
});

suite('Split-plot power — how far to trust it', () => {
  const plots = (/** @type {number[]} */ ...sizes) => sizes.flatMap((n, i) => new Array(n).fill(i + 1));
  const rows = (/** @type {number[]} */ hard, /** @type {number[]} */ ids) => {
    const seen = new Map();
    return ids.map((w) => { const i = seen.get(w) ?? 0; seen.set(w, i + 1); return [hard[w - 1], i % 2 ? 1 : -1]; });
  };
  const wholePlotGroup = (/** @type {number[]} */ hard, /** @type {number[]} */ ids) => evaluateDesign(rows(hard, ids), 2, 0, 'dopt', 0.05, { terms: ['M0', 'M1'], wholePlotIds: ids })
    .powerGroups.find((g) => g.error === 'wholePlot');

  test('balanced: equal whole plots whose means stay in the model', () => {
    const X = (/** @type {number[]} */ ids) => rows([-1, 1, -1, 1], ids).map((r) => [1, ...r]);
    assertEqual(isBalancedSplitPlot(X(plots(2, 2, 2, 2)), plots(2, 2, 2, 2)), true);
    assertEqual(isBalancedSplitPlot(X(plots(2, 2, 2, 4)), plots(2, 2, 2, 4)), false, 'different sizes');
    assertEqual(isBalancedSplitPlot(rows([-1, 1, -1, 1], plots(3, 3, 3, 3)).map(([a, b], i) => [1, a, i < 6 ? b : -b]), plots(3, 3, 3, 3)), false, 'the easy factor does not even out within a plot');
  });
  test('unbalanced with few degrees of freedom between whole plots: the power is approximate', () => {
    assertEqual(wholePlotGroup([-1, 1, -1, 1], plots(2, 4, 2, 4)).approximate, true);
  });
  test('balanced: exact, however few degrees of freedom', () => {
    assertEqual(wholePlotGroup([-1, 1, -1, 1], plots(2, 2, 2, 2)).approximate, undefined);
  });
  test('from 7 degrees of freedom on the difference is small', () => {
    assertEqual(wholePlotGroup([-1, 1, -1, 1, -1, 1, -1, 1, -1], plots(2, 4, 2, 4, 2, 4, 2, 4, 2)).approximate, undefined);
    assertEqual(wholePlotGroup([-1, 1, -1, 1, -1, 1, -1, 1], plots(2, 4, 2, 4, 2, 4, 2, 4)).approximate, true);
  });
});
