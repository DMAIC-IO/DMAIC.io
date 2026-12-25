/**
 * D.Mike — Attribute capability: Bayes view (domain/bayes.js, the derived
 * `bayes`, its display and its table). Pure, runs in node.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, assertAlmostEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/attribute-capability/domain/model.js';
import tables from '../../../js/modules/attribute-capability/domain/tables.js';
import { presentBayes, bayesChart } from '../../../js/modules/attribute-capability/viewmodel/present-bayes.js';
import { derivedReader } from '../../../js/core/derived.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { model, sheet } from './fixture.js';

const SRC = sheet([]);
const t = (key, p) => (p ? `${key}|${Object.values(p).join('|')}` : key);

/** A state with typed totals. */
const totals = (kind, count, units, target, over = {}) => State.fromJSON({
  _schema: { version: '1.0' }, kind, source: 'totals', confidence: 95, bayesView: true,
  totals: { defectives: { count: null, units: null }, defects: { count: null, units: null }, [kind]: { count, units } },
  target: { defectives: null, defects: null, [kind]: target }, ...over,
});
const read = (m, src = SRC) => derivedReader(m, src, t);
const bayes = (m, src) => read(m, src)('bayes');

suite('attribute-capability Bayes', () => {
  test('status: off by default, insufficient without data, target missing for even odds', () => {
    assertEqual(new State().bayesView, false);
    assertEqual(bayes(totals('defectives', 0, 30, 1, { bayesView: false })).status, 'off');
    assertEqual(bayes(totals('defectives', null, 30, 1)).status, 'insufficient');
    for (const target of [null, 0, 100]) {
      assertEqual(bayes(totals('defectives', 0, 30, target, { bayesPrior: 'evenOdds' })).status, 'targetMissing', String(target));
    }
    assertEqual(bayes(totals('defects', 0, 30, 0, { bayesPrior: 'evenOdds' })).status, 'targetMissing');
  });

  test('figures and active settings of the module stay as they are', () => {
    const [on, off] = [true, false].map((bayesView) => read(totals('defectives', 3, 50, 5, { bayesView })));
    assertDeepEqual(on('analysis'), off('analysis'));
    assertDeepEqual(off('activeParams').filter((p) => p.startsWith('bayes')), []);
    assertDeepEqual(on('activeParams').slice(-2), ['bayesView', 'bayesPrior']);
  });

  test('0 of 30 against 0.1 %: the values of RBesT, and the priors disagree', () => {
    const r = bayes(totals('defectives', 0, 30, 0.1));
    assertDeepEqual(r.sensitivity.map((s) => s.prior), ['uniform', 'jeffreys', 'evenOdds']);
    [0.03053946, 0.1943435, 0.5147845].forEach((p, i) => assertAlmostEqual(r.sensitivity[i].pMet, p, 1e-7));
    assertAlmostEqual(r.limit, 1 - 0.05 ** (1 / 31), 1e-12);
    assertAlmostEqual(r.yieldAtLeast, 0.05 ** (1 / 31), 1e-12);
    assertAlmostEqual(r.pMet + r.pMissed, 1, 1e-12);
    assertEqual(r.priorsAgree, false);
  });

  test('enough units: the priors agree', () => {
    const r = bayes(totals('defectives', 2, 10000, 0.1));
    assertEqual(r.priorsAgree, true);
    assertTrue(r.pMet > 0.99);
  });

  test('event rate: 0 events in 1200 hours', () => {
    const r = bayes(totals('defects', 0, 1200, 0.001));
    assertDeepEqual([r.priorA, r.priorB, r.a, r.b], [1, 0, 1, 1200]);
    assertAlmostEqual(r.pMet, 0.698805788087798, 1e-10);
    assertAlmostEqual(r.limit, 0.00249644356129499, 1e-12);
    assertAlmostEqual(r.yieldAtLeast, Math.exp(-r.limit), 1e-14);
    const even = r.sensitivity[2];
    assertAlmostEqual(even.priorB, Math.LN2 / 0.001, 1e-9);
  });

  test('even odds: before the data the target is as probable as not', () => {
    // One unit at a target of 50 %: the prior is uniform there.
    const r = bayes(totals('defectives', 0, 1, 50));
    assertAlmostEqual(r.sensitivity[2].priorB, 1, 1e-12);
    assertAlmostEqual(r.sensitivity[2].pMet, r.sensitivity[0].pMet, 1e-12);
  });

  test('without a target: two priors, no probability, no statement on agreement', () => {
    const r = bayes(totals('defects', 4, 20, null));
    assertDeepEqual([r.status, r.reference, r.pMet, r.pMissed, r.priorsAgree], ['ok', null, null, null, null]);
    assertDeepEqual(r.sensitivity.map((s) => [s.prior, s.pMet]), [['uniform', null], ['jeffreys', null]]);
  });

  test('all of n, a target of 0 and a target of 100 % stay finite', () => {
    for (const [count, target] of [[5, 0], [5, 100], [0, 0], [0, 100]]) {
      const r = bayes(totals('defectives', count, 5, target));
      for (const v of [r.mean, r.lower, r.upper, r.limit, r.pMet]) assertTrue(Number.isFinite(v), `${count}/${target}`);
      assertEqual(r.pMet, target === 0 ? 0 : 1);
    }
  });

  test('columns: the totals of the usable rows count, a deleted column gives no view', () => {
    const over = { bayesView: true, target: { defectives: 5, defects: null } };
    const r = bayes(model(over), sheet([1, 2], [100, 150]));
    assertDeepEqual([r.a, r.b], [4, 248]);
    assertEqual(bayes(model({ ...over, countRef: null }), sheet([1], [10])).status, 'insufficient');
  });

  test('display: cards in the unit of the module, chosen row, agreement', () => {
    const m = totals('defectives', 0, 30, 0.1, { bayesPrior: 'jeffreys' });
    const d = presentBayes(bayes(m), 'stable', m, t, 'de');
    assertDeepEqual(d.cards.map((c) => c.key), ['pMet', 'limit', 'mean']);
    assertEqual(d.cards[0].value, '0,1943');
    assertEqual(d.cards[1].value, '6,152 %');
    assertDeepEqual(d.rows.map((r) => r.shapes), ['Beta(1; 1)', 'Beta(0,5; 0,5)', 'Beta(1; 692,8)']);
    assertDeepEqual(d.rows.map((r) => r.chosen !== ''), [false, true, false]);
    assertEqual(d.verdict, 'bayesPriorsDiffer');
    assertEqual(d.assumption, 'bayesAssumption_defectives');
  });

  test('display: an unstable process contradicts the constant rate', () => {
    const m = totals('defects', 4, 20, 0.5);
    assertEqual(presentBayes(bayes(m), 'unstable', m, t, 'de').assumption, 'bayesAssumption_defects bayesUnstable');
  });

  test('display: no target drops the card and names what is missing', () => {
    const m = totals('defects', 4, 20, null);
    const d = presentBayes(bayes(m), 'unknown', m, t, 'en');
    assertDeepEqual(d.cards.map((c) => c.key), ['limit', 'mean']);
    assertDeepEqual(d.rows.map((r) => [r.shapes, r.pMet]), [['Gamma(1; 0)', '—'], ['Gamma(0.5; 0)', '—']]);
    assertEqual(d.verdict, 'bayesNoTarget');
    assertEqual(presentBayes(bayes(totals('defects', 4, 20, 1, { bayesView: false })), 'stable', m, t, 'en'), null);
  });

  test('chart: finite densities; the flat prior on a rate has no curve', () => {
    const chart = (m) => bayesChart(bayes(m), m, t);
    const keys = (c) => c.series.map((s) => s.key);
    const beta = chart(totals('defectives', 0, 30, 5));
    assertDeepEqual(keys(beta), ['prior', 'posterior']);
    assertDeepEqual(keys(chart(totals('defects', 4, 20, 0.3))), ['posterior']);
    const even = chart(totals('defects', 4, 20, 0.3, { bayesPrior: 'evenOdds' }));
    assertDeepEqual(keys(even), ['prior', 'posterior']);
    assertDeepEqual(even.moduleRefLines.map((l) => l.value), [0.3]);
    assertDeepEqual(beta.moduleRefLines.map((l) => l.value), [5]);
    assertDeepEqual(chart(totals('defects', 4, 20, null)).moduleRefLines, []);
    for (const s of [...beta.series, ...even.series]) assertTrue(s.y.every(Number.isFinite), s.key);
    // A rate cannot be negative: the axis starts at 0 when the curve does.
    assertEqual(beta.xMin, 0);
    assertEqual('xMin' in chart(totals('defectives', 500, 1000, 50)), false);
    // The area under the posterior is 1 on the shown axis (percent).
    const p = beta.series[1];
    assertAlmostEqual(p.y.reduce((a, b) => a + b, 0) * (p.x[1] - p.x[0]), 1, 0.02);
  });

  test('table: one row per prior with raw values; null while off', () => {
    const build = (m) => tables.bayes({ model: m, d: read(m), src: SRC, t, params: {} });
    const d = checkLinkable('attribute-capability', 'bayes', build(totals('defectives', 0, 30, 0.1)));
    assertEqual(d.rows.length, 3);
    assertAlmostEqual(d.rows[0][6], 1 - 0.05 ** (1 / 31), 1e-12);
    assertEqual(build(totals('defectives', 0, 30, 0.1, { bayesView: false })), null);
  });
});
