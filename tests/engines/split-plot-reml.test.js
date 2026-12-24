/**
 * D.Mike — Split-Plot REML Engine Tests
 *
 * Unbalanced data against lme4, pbkrtest and mmrm
 * (tools/fixture-generator/split_plot_reml_reference.R), balanced data against
 * the exact tests of statsmodels, and the cases without a result.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../test-utils.js';
import { analyzeSplitPlotReml } from '../../js/engines/split-plot-reml-engine.js';
import { analyzeSplitPlot } from '../../js/engines/split-plot-engine.js';

const load = async (/** @type {string} */ name) => (await fetch(new URL(`../fixtures/doe/${name}.fixtures.json`, import.meta.url))).json();
const unbalanced = await load('split-plot-reml');
const balanced = await load('split-plot');

const near = (actual, expected, rel, message) =>
  assertClose(actual, expected, Math.max(1e-7, Math.abs(expected) * rel), message);
const INTERCEPT = { id: 'Intercept', columnIndices: [0] };
const run = ({ X, y, wholePlots, terms }, change = {}) => analyzeSplitPlotReml({
  X, y, wholePlots, blocks: [INTERCEPT, ...terms.map((t, i) => (typeof t === 'string' ? { id: t, columnIndices: [i + 1] } : t))], ...change,
});
const base = balanced.test_cases.find((c) => c.id === 'full-2x2x2-one-hard').inputs;
/** The base design with some of its rows. */
const rows = (keep, y = base.y) => ({
  X: base.X.filter((_, i) => keep(i)), y: y.filter((_, i) => keep(i)), wholePlots: base.wholePlots.filter((_, i) => keep(i)), terms: base.terms,
});

suite('Split-plot REML — unbalanced data against R', () => {
  for (const c of unbalanced.test_cases) {
    test(c.id, () => {
      const r = run(c.inputs);
      assertTrue(r.ok, r.reason);
      near(r.variances.wholePlot, c.expected.variances.wholePlot, 1e-5, 'whole plot variance');
      near(r.variances.subplot, c.expected.variances.subplot, 1e-5, 'subplot variance');
      c.expected.coefficients.forEach((e, j) => {
        for (const key of Object.keys(e)) near(r.coefficients[j][key], e[key], 1e-5, `coefficient ${j} ${key}`);
      });
      for (const e of c.expected.terms ?? []) {
        const t = r.terms.find((x) => x.id === e.id);
        for (const key of ['df', 'dfError', 'f', 'p']) near(t[key], e[key], 1e-5, `${e.id} ${key}`);
      }
    });
  }
});

suite('Split-plot REML — balanced data gives the exact tests', () => {
  for (const c of balanced.test_cases) {
    test(c.id, () => {
      const r = run(c.inputs);
      assertTrue(r.ok, r.reason);
      near(r.variances.subplot, c.expected.subplotError.ms, 1e-6, 'subplot variance');
      for (const e of c.expected.terms) {
        const t = r.terms.find((x) => x.id === e.id);
        near(t.f, e.f, 1e-6, `${e.id} F`);
        near(t.p, e.p, 1e-6, `${e.id} p`);
        near(t.dfError, e.stratum === 'wp' ? c.expected.wholePlotError.df : c.expected.subplotError.df, 1e-6, `${e.id} df`);
      }
    });
  }

  test('also with a negative whole plot variance and a categorical factor', () => {
    const X = []; const y = []; const wholePlots = [];
    const codes = [[-1, -1], [1, 0], [0, 1]];
    const noise = [0.9, -0.8, 0.1, -1.4, 0.7, 0.5, -0.6, 1.1, -0.3, 0.2, -0.9, 0.8];
    [[-1, 1], [1, 2], [-1, 3], [1, 4]].forEach(([a, wp]) => codes.forEach((code, i) => {
      X.push([1, a, ...code]); wholePlots.push(wp); y.push(10 + 2 * a + i + noise[y.length]);
    }));
    const blocks = [INTERCEPT, { id: 'A', columnIndices: [1] }, { id: 'T', columnIndices: [2, 3] }];
    const exact = analyzeSplitPlot({ X, y, wholePlots, blocks });
    const r = analyzeSplitPlotReml({ X, y, wholePlots, blocks });
    assertTrue(r.ok && r.variances.wholePlot < 0, 'negative');
    exact.terms.forEach((e, i) => {
      near(r.terms[i].f, e.f, 1e-6, `${e.id} F`);
      near(r.terms[i].p, e.p, 1e-6, `${e.id} p`);
    });
  });
});

suite('Split-plot REML — limits', () => {
  const reason = (r) => (r.ok ? 'ok' : r.reason);

  test('the size of the response and the units of a factor do not matter', () => {
    const c = unbalanced.test_cases[0].inputs;
    const r = run(c);
    const scaled = run({ ...c, y: c.y.map((v) => v * 1e-7 + 1e-3), X: c.X.map((x) => x.map((v, j) => (j === 1 ? v * 1e6 : v))) });
    r.terms.forEach((t, i) => {
      near(scaled.terms[i].f, t.f, 1e-6, `${t.id} F`);
      near(scaled.terms[i].dfError, t.dfError, 1e-6, `${t.id} df`);
    });
  });

  test('one replicate with a missing run: only terms within whole plots are tested', () => {
    const r = run(rows((i) => i < 8 && i !== 3));
    assertEqual(reason(r), 'noSubplotError', '7 runs, 7 coefficients');
    const terms = ['A', 'B', 'C', 'AB'];
    const d = rows((i) => i < 8 && i !== 3);
    const small = run({ ...d, X: d.X.map((x) => x.slice(0, 5)), terms });
    assertTrue(small.ok, small.reason);
    assertDeepEqual([small.wholePlotErrorDf, small.variances.wholePlot], [0, null]);
    const [a, b] = small.terms;
    assertDeepEqual([a.f, a.p, small.coefficients[1].se], [null, null, null]);
    assertTrue(b.p > 0 && b.p < 1 && b.dfError === 2);
  });

  test('reasons without a result', () => {
    const c = rows((i) => i !== 3);
    assertEqual(reason(run({ ...c, wholePlots: c.y.map((_, i) => i) })), 'singleRunPlots');
    assertEqual(reason(run({ ...c, X: c.X.map((x) => [...x, x[1]]), terms: [...c.terms, 'copy'] })), 'singular');
    assertEqual(reason(run({ ...c, y: c.X.map((x) => 5 + 2 * x[1] - x[2]) })), 'notEstimable', 'no noise');
    assertEqual(reason(run({ ...c, y: c.y.map(() => 7) })), 'notEstimable', 'constant response');
    assertEqual(reason(run({ ...c, y: c.X.map((x, i) => 5 + 2 * x[1] + [0.3, -0.7, 0.2, 0.9, -0.4, 0.1][c.wholePlots[i] - 1]) })), 'notEstimable', 'no noise within');
  });

  test('whole plot means without any scatter: a reason instead of a tiny p', () => {
    // Errors that sum to zero in every whole plot push the whole plot variance to its lower limit.
    const error = [0.4, -0.9, 0.5, 0, 0.8, -0.3, -0.6, 0.1];
    const y = base.X.map((x, i) => 5 + x[1] + (i % 16 < 8 ? 1 : -1) * error[i % 8]);
    const c = rows((i) => i !== 3, y);
    assertEqual(reason(run(c)), 'notEstimable');
  });
});
