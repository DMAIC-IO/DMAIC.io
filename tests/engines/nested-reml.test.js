/**
 * D.Mike — Nested REML Engine Tests
 *
 * Random blocks, with and without whole plots, against lme4, pbkrtest and aov
 * (tools/fixture-generator/nested_reml_reference.R), and the cases without a result.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../test-utils.js';
import { analyzeNestedReml } from '../../js/engines/nested-reml-engine.js';
import { analyzeSplitPlot } from '../../js/engines/split-plot-engine.js';
import { analyzeSplitPlotReml } from '../../js/engines/split-plot-reml-engine.js';

const { test_cases: CASES } = await (await fetch(new URL('../fixtures/doe/nested-reml.fixtures.json', import.meta.url))).json();

const near = (actual, expected, rel, message) =>
  assertClose(actual, expected, Math.max(1e-7, Math.abs(expected) * rel), message);
const INTERCEPT = { id: 'Intercept', columnIndices: [0] };
const inputOf = ({ terms, ...rest }) => ({ ...rest, terms: [INTERCEPT, ...terms] });
const nested = CASES.filter((c) => c.inputs.wholePlots);
const base = inputOf(CASES.find((c) => c.id === 'cube-hard-factor').inputs);
const run = (change = {}) => analyzeNestedReml({ ...base, ...change });

/** Coefficients and terms as far as the reference states them. */
function matches(r, expected) {
  expected.coefficients.forEach((e, j) => {
    for (const key of Object.keys(e)) near(r.coefficients[j][key], e[key], 1e-5, `coefficient ${j} ${key}`);
  });
  for (const e of expected.terms) {
    const t = r.terms.find((x) => x.id === e.id);
    for (const key of ['df', 'dfError', 'f', 'p']) near(t[key], e[key], 1e-5, `${e.id} ${key}`);
  }
}

suite('Nested REML — blocks and whole plots against R', () => {
  for (const c of nested) {
    test(c.id, () => {
      const r = analyzeNestedReml(inputOf(c.inputs));
      assertTrue(r.ok, r.reason);
      near(r.variances.block, c.expected.variances.block, 1e-5, 'block variance');
      near(r.variances.wholePlot, c.expected.variances.wholePlot, 1e-5, 'whole plot variance');
      near(r.variances.subplot, c.expected.variances.error, 1e-5, 'subplot variance');
      matches(r, c.expected);
    });
  }
});

suite('Blocks only — the engines of one random factor against R', () => {
  for (const c of CASES.filter((x) => !x.inputs.wholePlots)) {
    test(c.id, () => {
      const { X, y, blocks: wholePlots, terms } = inputOf(c.inputs);
      const r = analyzeSplitPlotReml({ X, y, wholePlots, blocks: terms });
      assertTrue(r.ok, r.reason);
      near(r.variances.wholePlot, c.expected.variances.block, 1e-5, 'block variance');
      near(r.variances.subplot, c.expected.variances.error, 1e-5, 'error variance');
      matches(r, c.expected);
      const exact = analyzeSplitPlot({ X, y, wholePlots, blocks: terms });
      assertEqual(exact.ok, c.id === 'blocks-only');
      if (exact.ok) for (const e of c.expected.terms) near(exact.terms.find((t) => t.id === e.id).p, e.p, 1e-5, `${e.id} exact p`);
    });
  }
});

suite('Nested REML — properties and cases without a result', () => {
  test('whole plot ids may start again in every block', () => {
    const through = base.wholePlots.map((w, i) => 10 * base.blocks[i] + w);
    assertDeepEqual(run({ wholePlots: through }), run());
  });

  test('the order of the runs does not matter', () => {
    const order = base.y.map((_, i) => i).sort((a, b) => ((a * 7) % 32) - ((b * 7) % 32));
    const pick = (list) => order.map((i) => list[i]);
    const [a, b] = [run(), run({ X: pick(base.X), y: pick(base.y), blocks: pick(base.blocks), wholePlots: pick(base.wholePlots) })];
    a.terms.forEach((t, i) => near(b.terms[i].p, t.p, 1e-7, t.id));
  });

  test('shifting and scaling the response scales the coefficients and keeps the tests', () => {
    const [a, b] = [run(), run({ y: base.y.map((v) => 1e6 + 1000 * v) })];
    a.terms.forEach((t, i) => near(b.terms[i].p, t.p, 1e-5, t.id));
    near(b.coefficients[1].coeff, 1000 * a.coefficients[1].coeff, 1e-6, 'A');
  });

  test('a reason instead of numbers', () => {
    const reason = (change) => run(change).reason;
    assertEqual(reason({ blocks: base.blocks.map(() => 1) }), 'tooFewBlocks');
    assertEqual(reason({ wholePlots: base.blocks }), 'blocksAreWholePlots');
    assertEqual(reason({ wholePlots: base.y.map((_, i) => i) }), 'singleRunPlots');
    assertEqual(reason({ X: base.X.map((row) => [...row.slice(0, 6), row[1]]) }), 'singular');
    // Blocks tell the two levels of A apart: nothing is left between them.
    assertEqual(reason({ blocks: base.X.map((row) => row[1]), wholePlots: base.blocks }), 'noErrorDf');
    assertEqual(reason({ y: base.X.map((row) => 5 + 2 * row[1] - row[2]) }), 'notEstimable');
  });
});
