/**
 * D.Mike — Attribute test: Bayes view (domain/bayes.js, the derived `bayes`,
 * its display and its table). Pure, runs in node.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, assertAlmostEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/attribute-test/domain/model.js';
import tables from '../../../js/modules/attribute-test/domain/tables.js';
import { presentBayes, bayesChart } from '../../../js/modules/attribute-test/viewmodel/present-bayes.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { checkLinkable } from '../../helpers/row-names.js';

const SRC = sheetSource({});
const t = (key, p) => (p ? `${key}|${Object.values(p).join('|')}` : key);
/** @param {object} summary @param {object} [patch] */
const state = (summary, patch = {}) => {
  const m = new State();
  Object.assign(m, { bayesView: true, alpha: 0.05, ...patch });
  Object.assign(m.summary, summary);
  return m;
};
const two = (patch) => state({ x1: 8, n1: 50, x2: 3, n2: 50 }, { testKind: 'two', ...patch });
const one = (patch) => state({ x: 0, n: 30 }, { testKind: 'one', p0: 0.02, ...patch });
const read = (m) => derivedReader(m, SRC, t);

suite('attribute-test Bayes', () => {
  test('status: off by default, unavailable for other tests, insufficient without counts', () => {
    assertEqual(new State().bayesView, false);
    assertEqual(read(two({ bayesView: false }))('bayes').status, 'off');
    assertEqual(read(two({ testKind: 'mcnemar' }))('bayes').status, 'unavailable');
    assertEqual(read(state({}, { testKind: 'two' }))('bayes').status, 'insufficient');
  });

  test('the test itself does not change', () => {
    assertDeepEqual(read(two())('result'), read(two({ bayesView: false }))('result'));
    assertDeepEqual(read(two({ bayesView: false }))('activeParams').filter((p) => p.startsWith('bayes')), []);
    assertDeepEqual(read(two())('activeParams').filter((p) => p.startsWith('bayes')), ['bayesView', 'bayesPrior']);
  });

  test('two proportions, uniform prior: the values of RBesT', () => {
    const r = read(two())('bayes');
    assertAlmostEqual(r.pGreater, 0.939129557921856, 1e-9);
    assertAlmostEqual(r.lower, -0.0264201929015, 1e-9);
    assertAlmostEqual(r.upper, 0.2246530181667, 1e-9);
    assertDeepEqual(r.groups.map((g) => [g.a, g.b]), [[9, 43], [4, 48]]);
    assertEqual(r.reference, 0);
  });

  test('one proportion: 0 of 30 against p₀, the sceptical prior sits on p₀', () => {
    const r = read(one({ bayesPrior: 'jeffreys' }))('bayes');
    assertAlmostEqual(r.pGreater, 0.268905335470388, 1e-9);
    assertEqual(r.reference, 0.02);
    const s = r.sensitivity.find((x) => x.prior === 'sceptical');
    assertAlmostEqual(s.priorA, 0.2, 1e-12);
    assertAlmostEqual(s.priorB, 9.8, 1e-12);
  });

  test('0 of n against 0 of n and all of n work', () => {
    const r = read(state({ x1: 0, n1: 20, x2: 0, n2: 20 }, { testKind: 'two' }))('bayes');
    for (const row of r.sensitivity) assertAlmostEqual(row.pGreater, 0.5, 1e-9);
    const full = read(state({ x1: 20, n1: 20, x2: 0, n2: 20 }, { testKind: 'two' }))('bayes');
    assertTrue(full.lower > 0 && full.upper <= 1 && full.pGreater > 0.999);
  });

  test('α moves the interval, a new count the whole result', () => {
    const m = two();
    const wide = read(m)('bayes');
    m.alpha = 0.2;
    const narrow = read(m)('bayes');
    assertTrue(narrow.lower > wide.lower && narrow.upper < wide.upper);
    m.summary.x2 = 8;
    assertAlmostEqual(read(m)('bayes').pGreater, 0.5, 1e-9);
  });

  test('display: figures, shapes in the language of the app, chosen row', () => {
    const m = one({ bayesPrior: 'jeffreys' });
    const d = presentBayes(read(m)('bayes'), m, t, 'de');
    assertEqual(d.greaterLabel, 'P(p > p₀)');
    assertEqual(d.stats.find((s) => s.key === 'pGreater').value, '0,2689');
    assertDeepEqual(d.rows.map((r) => r.shapes), ['Beta(1; 1)', 'Beta(0,5; 0,5)', 'Beta(0,2; 9,8)']);
    assertDeepEqual(d.rows.map((r) => r.chosen !== ''), [false, true, false]);
  });

  test('chart: finite densities; prior and posterior for one, two posteriors for two', () => {
    const c1 = bayesChart(read(one({ bayesPrior: 'jeffreys' }))('bayes'), t);
    assertDeepEqual(c1.series.map((s) => s.key), ['prior', 'posterior1']);
    const c2 = bayesChart(read(two())('bayes'), t);
    assertDeepEqual(c2.series.map((s) => s.key), ['posterior1', 'posterior2']);
    for (const s of [...c1.series, ...c2.series]) assertTrue(s.y.every((v) => Number.isFinite(v)), s.key);
  });

  test('table: one row per prior with raw values; null while off', () => {
    const build = (m) => tables.bayes({ model: m, d: read(m), src: SRC, t, params: {} });
    assertEqual(checkLinkable('attribute-test', 'bayes', build(two())).rows.length, 3);
    assertEqual(build(two({ bayesView: false })), null);
  });
});
