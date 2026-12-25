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
const rate1 = (patch) => state({ x: 0, t: 1200, lambda0: 0.001 }, { testKind: 'rate1', ...patch });
const rate2 = (patch, summary = {}) => state({ x1: 18, t1: 120, x2: 9, t2: 100, ...summary }, { testKind: 'rate2', ...patch });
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

  test('one Poisson rate: 0 events in 1200 hours, the numbers of attribute-capability', () => {
    const r = read(rate1())('bayes');
    assertEqual(r.status, 'ok');
    assertEqual(r.reference, 0.001);
    assertAlmostEqual(r.pLess, 1 - Math.exp(-1.2), 1e-12);
    assertAlmostEqual(r.pGreater, Math.exp(-1.2), 1e-12);
    assertDeepEqual(r.sensitivity.map((x) => [x.priorA, x.priorB]), [[1, 0], [0.5, 0], [1, Math.LN2 / 0.001]]);
    assertDeepEqual(r.groups.map((g) => [g.a, g.b]), [[1, 1200]]);
  });

  test('two Poisson rates: the values of RBesT, also against a difference', () => {
    const r = read(rate2())('bayes');
    assertAlmostEqual(r.pGreater, 0.890577141844702, 1e-10);
    assertAlmostEqual(r.lower, -0.03632970850502, 1e-10);
    assertAlmostEqual(r.upper, 0.153900502614664, 1e-10);
    const s = r.sensitivity.find((x) => x.prior === 'sceptical');
    assertAlmostEqual(s.priorB, Math.LN2 / (28 / 220), 1e-12);
    assertAlmostEqual(s.pGreater, 0.894774814200725, 1e-10);
    const d = read(rate2({}, { diff0: 0.05 }))('bayes');
    assertEqual(d.reference, 0.05);
    assertAlmostEqual(d.pGreater, 0.569041412134183, 1e-10);
    assertAlmostEqual(d.lower, r.lower, 0);
  });

  test('rates: no events at all, and another unit changes no probability', () => {
    for (const row of read(rate2({}, { x1: 0, t1: 50, x2: 0, t2: 50 }))('bayes').sensitivity) {
      assertAlmostEqual(row.pGreater, 0.5, 1e-9, row.prior);
    }
    const one = read(rate2())('bayes'), other = read(rate2({}, { t1: 12000, t2: 10000 }))('bayes');
    one.sensitivity.forEach((row, i) => assertAlmostEqual(other.sensitivity[i].pGreater, row.pGreater, 1e-11, row.prior));
  });

  test('rates: the test does not change, the settings are active', () => {
    for (const make of [rate1, rate2]) {
      assertDeepEqual(read(make())('result'), read(make({ bayesView: false }))('result'));
      assertDeepEqual(read(make())('activeParams').filter((p) => p.startsWith('bayes')), ['bayesView', 'bayesPrior']);
    }
    assertEqual(read(state({}, { testKind: 'rate1' }))('bayes').status, 'insufficient');
  });

  test('display and chart of rates', () => {
    const m1 = rate1();
    const d1 = presentBayes(read(m1)('bayes'), m1, t, 'de');
    assertEqual(d1.greaterLabel, 'P(λ > λ₀)');
    assertEqual(d1.assumption, 'bayesAssumptionRate');
    assertDeepEqual(d1.rows.map((r) => r.shapes), ['Gamma(1; 0)', 'Gamma(0,5; 0)', 'Gamma(1; 693,1)']);
    const m2 = rate2({}, { diff0: 0.05 });
    assertEqual(presentBayes(read(m2)('bayes'), m2, t, 'en').greaterLabel, 'P(λ₁ − λ₂ > Δ₀)');
    assertEqual(presentBayes(read(rate2())('bayes'), rate2(), t, 'en').greaterLabel, 'P(λ₁ > λ₂)');
    // A flat prior on a rate is no density: no curve for it.
    assertDeepEqual(bayesChart(read(m1)('bayes'), m1, t).series.map((s) => s.key), ['posterior1']);
    const sceptical = bayesChart(read(rate1({ bayesPrior: 'sceptical' }))('bayes'), m1, t);
    assertDeepEqual(sceptical.series.map((s) => s.key), ['prior', 'posterior1']);
    assertEqual(sceptical.moduleRefLines[0].label, 'λ₀');
    const c2 = bayesChart(read(m2)('bayes'), m2, t);
    assertDeepEqual(c2.series.map((s) => s.key), ['posterior1', 'posterior2']);
    // Rates have no upper end at 1.
    const many = bayesChart(read(rate2({}, { x1: 500, t1: 100, x2: 700, t2: 100 }))('bayes'), m2, t);
    assertTrue(Math.max(...many.series[1].x) > 7);
    for (const s of [...sceptical.series, ...c2.series, ...many.series]) assertTrue(s.y.every((v) => Number.isFinite(v)), s.key);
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
    const c1 = bayesChart(read(one({ bayesPrior: 'jeffreys' }))('bayes'), one(), t);
    assertDeepEqual(c1.series.map((s) => s.key), ['prior', 'posterior1']);
    const c2 = bayesChart(read(two())('bayes'), two(), t);
    assertDeepEqual(c2.series.map((s) => s.key), ['posterior1', 'posterior2']);
    for (const s of [...c1.series, ...c2.series]) assertTrue(s.y.every((v) => Number.isFinite(v)), s.key);
  });

  test('table: one row per prior with raw values; null while off', () => {
    const build = (m) => tables.bayes({ model: m, d: read(m), src: SRC, t, params: {} });
    assertEqual(checkLinkable('attribute-test', 'bayes', build(two())).rows.length, 3);
    assertEqual(build(two({ bayesView: false })), null);
  });
});
