/**
 * D.Mike — Split-Plot Engine Tests
 *
 * The analysis against statsmodels (tools/fixture-generator/split_plot_reference.py),
 * the limits it refuses, and the two-step run order.
 */

import { suite, test, assertEqual, assertDeepEqual, assertClose, assertThrows, assertTrue } from '../test-utils.js';
import { analyzeSplitPlot, wholePlotErrorDf, wholePlotOrder } from '../../js/engines/split-plot-engine.js';
import { analyzeSplitPlotReml } from '../../js/engines/split-plot-reml-engine.js';
import { generateDesign } from '../../js/engines/doe-planner-engine.js';

const fixtures = await (await fetch(new URL('../fixtures/doe/split-plot.fixtures.json', import.meta.url))).json();

/** Relative comparison with an absolute floor. */
const near = (actual, expected, rel, message) =>
  assertClose(actual, expected, Math.max(1e-8, Math.abs(expected) * rel), message);

/** Intercept plus one single-column block per term. */
const blocksOf = (terms) => ['Intercept', ...terms].map((id, i) => ({ id, columnIndices: [i] }));

const caseOf = (id) => fixtures.test_cases.find((c) => c.id === id);
const run = (c, change = {}) => analyzeSplitPlot({
  X: c.inputs.X, y: c.inputs.y, wholePlots: c.inputs.wholePlots, blocks: blocksOf(c.inputs.terms), ...change,
});

suite('Split-plot — analysis against statsmodels', () => {
  for (const c of fixtures.test_cases) {
    test(c.id, () => {
      const r = run(c);
      assertTrue(r.ok, r.reason);
      for (const key of ['wholePlotError', 'subplotError']) {
        near(r[key].ss, c.expected[key].ss, 1e-6, `${key} ss`);
        assertEqual(r[key].df, c.expected[key].df, `${key} df`);
        near(r[key].ms, c.expected[key].ms, 1e-6, `${key} ms`);
      }
      for (const e of c.expected.terms) {
        const t = r.terms.find((x) => x.id === e.id);
        assertEqual(t.stratum, e.stratum, `${e.id} stratum`);
        assertEqual(t.df, e.df, `${e.id} df`);
        near(t.ss, e.ss, 1e-6, `${e.id} ss`);
        near(t.f, e.f, 1e-6, `${e.id} F`);
        near(t.p, e.p, 1e-6, `${e.id} p`);
      }
      c.expected.beta.forEach((b, j) => near(r.coefficients[j].coeff, b, 1e-5, `beta ${j}`));
      c.expected.se.forEach((s, j) => near(r.coefficients[j].se, s, 1e-3, `se ${j}`));
    });
  }

  test('a pure coefficient has the degrees of freedom of its stratum', () => {
    const r = run(caseOf('full-2x2x2-one-hard'));
    assertClose(r.coefficients[1].df, 4, 1e-9);
    assertClose(r.coefficients[2].df, 13, 1e-9);
  });

  test('a main effect in original units mixes both errors', () => {
    const r = run(caseOf('original-units'));
    const temp = r.terms.find((t) => t.id === 'Temp');
    assertEqual(temp.stratum, 'mixed');
    assertTrue(r.coefficients[1].df > 4 && r.coefficients[1].df < 20, 'Satterthwaite between the strata');
  });

  test('a block of two columns is tested as one term', () => {
    // Three-level categorical easy factor, effect-coded; A hard; two replicates.
    const X = []; const y = []; const wholePlots = [];
    const codes = [[-1, -1], [1, 0], [0, 1]];
    const noise = [0.3, -0.2, 0.1, -0.4, 0.2, 0.5, -0.1, 0.4, -0.3, 0.2, -0.5, 0.1];
    [[-1, 1], [1, 2], [-1, 3], [1, 4]].forEach(([a, wp]) => codes.forEach((code, i) => {
      X.push([1, a, ...code]); wholePlots.push(wp);
      y.push(10 + 2 * a + i + (wp === 3 ? 1 : 0) + noise[y.length]);
    }));
    const r = analyzeSplitPlot({ X, y, wholePlots,
      blocks: [{ id: 'Intercept', columnIndices: [0] }, { id: 'A', columnIndices: [1] }, { id: 'T', columnIndices: [2, 3] }] });
    assertTrue(r.ok);
    assertDeepEqual(r.terms.map((t) => [t.id, t.df, t.stratum]), [['A', 1, 'wp'], ['T', 2, 'sp']]);
    assertEqual(r.wholePlotError.df, 2);
    assertEqual(r.subplotError.df, 6);
  });
});

suite('Split-plot — limits of the analysis', () => {
  const c = caseOf('full-2x2x2-one-hard');

  test('a missing run makes the data unbalanced', () => {
    assertDeepEqual(run(c, {
      X: c.inputs.X.slice(1), y: c.inputs.y.slice(1), wholePlots: c.inputs.wholePlots.slice(1),
    }), { ok: false, reason: 'unbalanced' });
  });

  test('equal sizes are not enough: an easy factor uneven across whole plots', () => {
    const X = [[1, -1], [1, -1], [1, 1], [1, -1], [1, -1], [1, 1], [1, 1], [1, 1]];
    assertDeepEqual(analyzeSplitPlot({ X, y: [1, 2, 3, 4, 5, 7, 6, 9], wholePlots: [1, 1, 2, 2, 3, 3, 4, 4],
      blocks: blocksOf(['B']) }), { ok: false, reason: 'unbalanced' });
  });

  test('one run per whole plot is no split-plot', () => {
    assertDeepEqual(run(c, { wholePlots: c.inputs.y.map((_, i) => i) }), { ok: false, reason: 'singleRunPlots' });
  });

  test('aliased columns are refused', () => {
    const X = c.inputs.X.map((row) => [...row, row[1]]);
    assertDeepEqual(run(c, { X, blocks: blocksOf([...c.inputs.terms, 'copy']) }), { ok: false, reason: 'singular' });
  });

  test('one replicate leaves no whole plot error: no F and p for the hard factor', () => {
    const r = run(c, { X: c.inputs.X.slice(0, 8), y: c.inputs.y.slice(0, 8), wholePlots: c.inputs.wholePlots.slice(0, 8) });
    assertTrue(r.ok);
    assertEqual(r.wholePlotError.df, 0);
    assertEqual(r.wholePlotError.ms, null);
    const [a, b] = r.terms;
    assertDeepEqual([a.f, a.p, r.coefficients[1].se], [null, null, null]);
    assertTrue(b.p > 0 && b.p < 1);
  });
});

suite('Split-plot — run order', () => {
  const F = ['Temp', 'Time', 'Press'].map((name, id) => ({ id, name, unit: '', kind: 'continuous', levels: ['0', '10'] }));
  const gen = (opts = {}, factors = F) => generateDesign(factors,
    { designType: 'full', randomize: true, replicates: 2, hardToChange: [0], ...opts });

  test('hard factors stay constant within a whole plot, all runs are kept', () => {
    const d = gen();
    assertEqual(d.wholePlotIds.length, 16);
    assertDeepEqual([...new Set(d.wholePlotIds)], [1, 2, 3, 4]);
    for (const wp of [1, 2, 3, 4]) {
      const rows = d.codedMatrix.filter((_, i) => d.wholePlotIds[i] === wp);
      assertEqual(rows.length, 4);
      assertEqual(new Set(rows.map((r) => r[0])).size, 1);
      assertEqual(new Set(d.replicateIds.filter((_, i) => d.wholePlotIds[i] === wp)).size, 1);
    }
    const key = (m) => m.map((r) => r.join()).sort();
    assertDeepEqual(key(d.codedMatrix), key(gen({ hardToChange: [] }).codedMatrix));
  });

  test('std order still names the row of the base design', () => {
    const d = gen();
    const base = gen({ randomize: false, replicates: 1, hardToChange: [] }).codedMatrix;
    d.codedMatrix.forEach((row, i) => assertDeepEqual(row, base[d.stdOrder[i] - 1]));
  });

  test('both steps are randomized, the same seed gives the same order', () => {
    assertDeepEqual(gen({ seed: 7 }), gen({ seed: 7 }));
    const orders = [1, 2, 3, 4, 5, 6].map((seed) => gen({ seed }));
    assertTrue(new Set(orders.map((d) => d.codedMatrix.map((r) => r[0]).join())).size > 1, 'whole plots');
    assertTrue(new Set(orders.map((d) => d.codedMatrix.slice(0, 4).map((r) => r.slice(1).join()).join('|'))).size > 1, 'runs');
  });

  test('without randomization whole plots follow the standard order', () => {
    const order = wholePlotOrder([[-1, -1], [1, -1], [-1, 1], [1, 1]], [0], [1, 1, 1, 1]);
    assertDeepEqual(order, { order: [0, 2, 1, 3], wholePlotIds: [1, 1, 2, 2] });
  });

  test('without hard factors the design has no whole plots', () => {
    assertEqual('wholePlotIds' in gen({ hardToChange: [] }), false);
    assertEqual('wholePlotIds' in gen({ hardToChange: undefined }), false);
  });

  /** Whole plots of a design, checked for constant hard factors, as sorted sizes. */
  const sizesOf = (d, hard) => {
    const plots = new Map();
    d.wholePlotIds.forEach((w, i) => plots.set(w, [...(plots.get(w) ?? []), d.codedMatrix[i]]));
    for (const rows of plots.values()) assertEqual(new Set(rows.map((r) => hard.map((f) => r[f]).join())).size, 1);
    return [...plots.values()].map((rows) => rows.length).sort((a, b) => a - b);
  };

  test('center points, central composite and Box-Behnken: whole plots of different size, all runs kept', () => {
    const sorted = (d) => d.codedMatrix.map((r) => r.join()).sort();
    for (const [opts, hard, sizes] of [
      [{ centerPoints: true }, [0], [3, 3, 4, 4, 4, 4]],
      [{ designType: 'ccd', ccdCenterPoints: 3 }, [0], [1, 1, 1, 1, 4, 4, 4, 4, 7, 7]],
      [{ designType: 'ccd', ccdCenterPoints: 3, replicates: 1 }, [0, 1], [1, 1, 1, 1, 2, 2, 2, 2, 5]],
      [{ designType: 'bb', bbCenterPoints: 3, replicates: 1 }, [0], [4, 4, 7]],
    ]) {
      const d = gen({ ...opts, hardToChange: hard });
      assertDeepEqual(sizesOf(d, hard), sizes, JSON.stringify(opts));
      assertDeepEqual(sorted(d), sorted(gen({ ...opts, hardToChange: [] })));
    }
  });

  test('a central composite split-plot can be analysed', () => {
    const d = gen({ designType: 'ccd', ccdCenterPoints: 3 });
    const X = d.codedMatrix.map(([a, b, c]) => [1, a, b, c, a * a, b * b, c * c, a * b, a * c, b * c]);
    const r = analyzeSplitPlotReml({ X, y: X.map((_, i) => Math.sin(i * 7) + 2 * Math.cos(d.wholePlotIds[i] * 5)),
      wholePlots: d.wholePlotIds, blocks: blocksOf(['A', 'B', 'C', 'AA', 'BB', 'CC', 'AB', 'AC', 'BC']) });
    assertTrue(r.ok, r.reason);
    assertTrue(r.terms.every((t) => t.p >= 0 && t.p <= 1));
    assertEqual(wholePlotErrorDf(X, d.wholePlotIds), r.wholePlotErrorDf);
  });

  test('a generated design can be analysed', () => {
    const d = gen({ replicates: 3 });
    const X = d.codedMatrix.map((r) => [1, ...r, r[0] * r[1]]);
    const r = analyzeSplitPlot({ X, y: X.map((_, i) => Math.sin(i * 7) + d.wholePlotIds[i]),
      wholePlots: d.wholePlotIds, blocks: blocksOf(['A', 'B', 'C', 'AB']) });
    assertDeepEqual(r.terms.map((t) => t.stratum), ['wp', 'sp', 'sp', 'sp']);
  });

  test('refuses what cannot be a split-plot design', () => {
    assertThrows(() => gen({ hardToChange: [0, 1, 2] }), /easy to change/i);
    assertThrows(() => gen({ designType: 'pb' }), /full or fractional/i);
    // 2^(3-1) with two hard factors: C = AB, one run per whole plot.
    assertThrows(() => gen({ designType: 'frac', selectedRes: { k: 3, runs: 4, res: 'III', p: 1 }, hardToChange: [0, 1] }),
      /two runs/i);
    assertThrows(() => gen({ designType: 'frac', selectedRes: { k: 3, runs: 4, res: 'III', p: 1 }, hardToChange: [0, 1], centerPoints: true }),
      /two runs/i);
    assertThrows(() => wholePlotOrder([[-1, -1], [1, -1]], [0], [1, 1], null, 'any'), /two runs/i);
  });
});
