/**
 * Hypothesis test: the linkable tables (domain/tables.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import tables from '../../js/modules/hypothesis-test/domain/tables.js';
import { State } from '../../js/modules/hypothesis-test/domain/model.js';
import { checkTableDescriptor } from '../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../js/core/derived.js';
import { sheetSource } from '../helpers/sheet-source.js';

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const SRC = sheetSource({
  a: [5.1, 4.9, 5.3, 5.0, 5.2, 4.8, 5.1, 5.0], b: [5.6, 5.4, 5.8, 5.5, 5.7, 5.3, 5.6, 5.5], c: [6.3, 6.1, 6.5, 6.2, 6.4, 6.0, 6.3, 6.2],
  d: [4.1, 3.9, 4.3, 4.0, 4.2, 3.8, 4.1, 4.0],
});
const t = (key) => key;

const kSamples = (...cols) => State.fromJSON({
  _schema: { version: '1.0' }, category: 'mean', testType: 'k', equalVariances: true, colRefsK: cols.map(ref),
});
const build = (m, name) => {
  const d = tables[name]({ model: m, d: derivedReader(m, SRC, t), src: SRC, t, params: {} });
  return d && checkTableDescriptor(d);
};

suite('hypothesis-test linkable tables', () => {
  test('k samples: every table has rows and a key per column', () => {
    const m = kSamples('a', 'b', 'c');
    for (const name of ['normality', 'anova', 'groups', 'pairwise']) {
      const d = build(m, name);
      assertTrue(d.rows.length > 0, `${name} has rows`);
      assertTrue(d.columns.every((c) => c.key), `${name} has keys`);
    }
  });

  test('pairwise: a sample keeps its column when another one is removed', () => {
    const keyOfC = (d) => d.columns.find((c) => c.label === 'c').key;
    assertEqual(keyOfC(build(kSamples('a', 'b', 'c', 'd'), 'pairwise')), keyOfC(build(kSamples('b', 'c', 'd'), 'pairwise')));
  });

  test('pairwise: the same column chosen twice still has unique keys', () => {
    assertEqual(build(kSamples('a', 'b', 'a'), 'pairwise').rows.length, 3);
  });

  test('two samples have only the normality table, no data none', () => {
    const two = State.fromJSON({ _schema: { version: '1.0' }, category: 'mean', testType: 'two', colRef1: ref('a'), colRef2: ref('b') });
    assertDeepEqual(build(two, 'normality').rows.map((r) => r[0]), ['S1', 'S1', 'S2', 'S2']);
    for (const name of ['anova', 'groups', 'pairwise']) assertEqual(build(two, name), null, name);
    for (const name of ['normality', 'anova', 'groups', 'pairwise']) assertEqual(build(new State(), name), null, name);
  });

  test('equivalence: one row with the raw diff, p and CI; the μ tables are null', () => {
    const m = State.fromJSON({
      _schema: { version: '1.1' }, category: 'equivalence', testType: 'two', colRef1: ref('a'), colRef2: ref('b'),
      equivHypothesis: 'interval', equivSymmetric: true, equivDelta: 1,
    });
    const a = derivedReader(m, SRC, t)('result');
    assertEqual(a.kind, 'equivalence');
    const d = build(m, 'equivalence');
    assertEqual(d.rows.length, 1);
    const cell = (key) => d.rows[0][d.columns.findIndex((c) => c.key === key)];
    assertEqual(cell('diff'), a.diff);
    assertEqual(cell('p'), a.p);
    assertEqual(cell('ciLow'), a.ci[0]);
    assertEqual(cell('ciHigh'), a.ci[1]);
    assertEqual(cell('lower'), -1);
    assertEqual(cell('upper'), 1);
    assertEqual(typeof cell('se'), 'number');
    for (const name of ['anova', 'groups', 'pairwise']) assertEqual(build(m, name), null, name);
    assertEqual(build(m, 'normality').rows.length, 4);
    // a μ result has no equivalence table
    assertEqual(build(State.fromJSON({ _schema: { version: '1.0' }, category: 'mean', testType: 'two', colRef1: ref('a'), colRef2: ref('b') }), 'equivalence'), null);
  });

  test('equivalence: decision text and method follow the hypothesis and the test', () => {
    const mk = (extra) => State.fromJSON({
      _schema: { version: '1.1' }, category: 'equivalence', testType: 'two', colRef1: ref('a'), colRef2: ref('b'),
      equivSymmetric: false, equivLower: -3, equivUpper: 3, ...extra,
    });
    const cellOf = (m, key) => { const d = build(m, 'equivalence'); return d.rows[0][d.columns.findIndex((c) => c.key === key)]; };
    assertEqual(cellOf(mk({ equivHypothesis: 'interval' }), 'decision'), 'equivDecisionShown');
    assertEqual(cellOf(mk({ equivHypothesis: 'greater' }), 'decision'), 'equivDecisionGreater');
    assertEqual(cellOf(mk({ equivHypothesis: 'less' }), 'decision'), 'equivDecisionLess');
    assertEqual(cellOf(mk({ equivHypothesis: 'interval', equivLower: -0.01, equivUpper: 0.01 }), 'decision'), 'equivDecisionNotShown');
    assertEqual(cellOf(mk({ equivHypothesis: 'greater', equivLower: 3 }), 'decision'), 'equivDecisionGreaterNotShown');
    assertEqual(cellOf(mk({ equivHypothesis: 'less', equivUpper: -3 }), 'decision'), 'equivDecisionLessNotShown');
    assertEqual(cellOf(mk({}), 'method'), 'equivMethodWelch');
    assertEqual(cellOf(mk({ equalVariances: true }), 'method'), 'equivMethodPooled');
  });
});
