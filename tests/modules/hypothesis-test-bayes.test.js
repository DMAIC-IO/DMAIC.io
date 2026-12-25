/**
 * D.Mike — Hypothesis test: Bayes view (domain/bayes.js, the derived `bayes`,
 * its display and its table). Pure, runs in node.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, assertAlmostEqual } from '../test-utils.js';
import { State } from '../../js/modules/hypothesis-test/domain/model.js';
import { analyzeBayes } from '../../js/modules/hypothesis-test/domain/bayes.js';
import tables from '../../js/modules/hypothesis-test/domain/tables.js';
import { presentBayes, bayesChart } from '../../js/modules/hypothesis-test/viewmodel/present-bayes.js';
import { twoSampleTTest, welchTTest, oneSampleTTest } from '../../js/engines/hypothesis-test-engine.js';
import { derivedReader } from '../../js/core/derived.js';
import { sheetSource } from '../helpers/sheet-source.js';
import { checkLinkable } from '../helpers/row-names.js';

const A = [10.1, 10.4, 9.8, 10.2, 10.0, 10.3];
const B = [10.9, 11.2, 9.7, 11.0, 10.8, 11.4, 11.1];
const input = (patch = {}) => ({
  on: true, category: 'mean', testType: 'two', equalVariances: false, alpha: 0.05, target: null, prior: 'wide', sigma: null,
  samples: [{ values: A }, { values: B }], ...patch,
});
const mid = (r) => (r.lower + r.upper) / 2;

suite('hypothesis-test Bayes — model', () => {
  test('status: off, unavailable for k and variances, insufficient without a test', () => {
    assertEqual(analyzeBayes(input({ on: false })).status, 'off');
    assertEqual(analyzeBayes(input({ testType: 'k' })).status, 'unavailable');
    assertEqual(analyzeBayes(input({ category: 'variance' })).status, 'unavailable');
    assertEqual(analyzeBayes(input({ samples: null })).status, 'insufficient');
  });

  test('the widening turns the plug-in interval into the t interval (wide prior)', () => {
    for (const [equalVariances, t] of [[false, welchTTest(A, B)], [true, twoSampleTTest(A, B)]]) {
      const r = analyzeBayes(input({ equalVariances }));
      // A prior 10 times as wide as the spread shrinks by se²/(100 s²) only.
      const half = ((r.upper - r.lower) / 2) * (1 + r.tWidening);
      assertAlmostEqual(half, (t.ci[1] - t.ci[0]) / 2, 0.005);
      assertAlmostEqual(r.estimate, (t.ci[0] + t.ci[1]) / 2, 1e-12);
    }
  });

  test('one sample: the posterior is on the scale of μ, between target and mean', () => {
    const r = analyzeBayes(input({ testType: 'one', target: 9.5, prior: 'sceptical', samples: [{ values: A }] }));
    assertEqual(r.reference, 9.5);
    assertTrue(r.mean > 9.5 && r.mean < r.estimate);
    assertAlmostEqual(mid(r), r.mean, 1e-12);
    const t = oneSampleTTest(A, 9.5);
    assertAlmostEqual(r.estimate, (t.ci[0] + t.ci[1]) / 2, 1e-12);
  });

  test('paired: differences of complete pairs, against the target difference', () => {
    const r = analyzeBayes(input({ testType: 'paired', target: 0.5, samples: [{ values: [1, 2, null, 4, 7] }, { values: [0, 0, 3, null, 4] }] }));
    assertEqual(r.estimate, 2);
    assertEqual(r.reference, 0.5);
    assertAlmostEqual(r.standardError, 1 / Math.sqrt(3), 1e-12);
  });

  test('a known σ replaces the spread everywhere and drops the widening', () => {
    const r = analyzeBayes(input({ sigma: 2, prior: 'weak' }));
    assertAlmostEqual(r.standardError, 2 * Math.sqrt(1 / 6 + 1 / 7), 1e-12);
    assertEqual(r.priorSd, 2);
    assertEqual(r.tWidening, null);
  });

  test('every prior is listed; the narrower one pulls harder towards the reference', () => {
    const r = analyzeBayes(input({ prior: 'weak' }));
    assertDeepEqual(r.sensitivity.map((x) => x.prior), ['sceptical', 'weak', 'wide']);
    const [s, w, wide] = r.sensitivity.map((x) => Math.abs(x.mean));
    assertTrue(s < w && w < wide);
    assertEqual(r.mean, r.sensitivity[1].mean);
  });

  test('priors disagree on thin data and agree on a clear effect', () => {
    assertEqual(analyzeBayes(input({ samples: [{ values: [1, 2, 3] }, { values: [2, 3, 4.5] }] })).priorsAgree, false);
    assertEqual(analyzeBayes(input({ samples: [{ values: A }, { values: A.map((v) => v + 5) }] })).priorsAgree, true);
  });
});

const ref = (columnId) => ({ instanceId: 'ws1', sheetId: 's1', columnId });
const SRC = sheetSource({ a: A, b: B });
const t = (key, p) => (p ? `${key}|${Object.values(p).join('|')}` : key);
const state = (patch = {}) => State.fromJSON({
  _schema: { version: '1.1' }, category: 'mean', testType: 'two', alpha: 0.05, colRef1: ref('a'), colRef2: ref('b'), bayesView: true, ...patch,
});
const read = (m) => derivedReader(m, SRC, t);

suite('hypothesis-test Bayes — state, display and table', () => {
  test('off by default, and the test itself does not change', () => {
    assertEqual(new State().bayesView, false);
    assertEqual(read(state({ bayesView: false }))('bayes').status, 'off');
    assertDeepEqual(read(state())('result'), read(state({ bayesView: false }))('result'));
  });

  test('no column yet: insufficient', () => {
    assertEqual(read(state({ colRef2: null }))('bayes').status, 'insufficient');
  });

  test('σ takes positive numbers only', () => {
    let thrown = false;
    try { new State().bayesSigma = 0; } catch { thrown = true; }
    assertTrue(thrown);
  });

  test('display: figures, warning about the spread, one row per prior', () => {
    const m = state();
    const d = presentBayes(read(m)('bayes'), m, t, 'de');
    assertDeepEqual(d.metrics.map((x) => x.key), ['mean', 'lower', 'pGreater', 'pLess']);
    assertEqual(d.greaterLabel, 'P(μ₁ > μ₂)');
    assertEqual(d.spreadClass, 'hyptest__decision--warn');
    assertEqual(d.rows.length, 3);
    assertEqual(d.rows.filter((r) => r.chosen).length, 1);
    const known = state({ bayesSigma: 0.5 });
    assertEqual(presentBayes(read(known)('bayes'), known, t, 'de').spreadNote, 'bayesSpreadGiven|0,5');
    assertEqual(presentBayes(read(state({ bayesView: false }))('bayes'), m, t, 'de'), null);
  });

  test('chart: prior and posterior, interval as area, the posterior integrates to 1', () => {
    const m = state();
    const b = read(m)('bayes');
    const c = bayesChart(b, m, t);
    assertDeepEqual(c.series.map((s) => s.key), ['prior', 'posterior']);
    assertDeepEqual([c.moduleRefAreas[0].min, c.moduleRefAreas[0].max], [b.lower, b.upper]);
    const { x, y } = c.series[1];
    assertAlmostEqual(y.reduce((s, v) => s + v, 0) * (x[1] - x[0]), 1, 1e-4);
  });

  test('table: one row per prior with raw values; null while off', () => {
    const build = (m) => tables.bayes({ model: m, d: read(m), src: SRC, t, params: {} });
    const d = checkLinkable('hypothesis-test', 'bayes', build(state()));
    assertEqual(d.rows.length, 3);
    assertEqual(typeof d.rows[0][5], 'number');
    assertEqual(build(state({ bayesView: false })), null);
  });
});
