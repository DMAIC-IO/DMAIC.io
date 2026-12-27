/**
 * Analyses on a linked table with a total row: new ones leave it out, stored
 * ones keep every number of 2.15.0.
 */
import { suite, test, assert, assertEqual, assertDeepEqual, assertThrows } from '../test-utils.js';
import { evaluateDerived } from '../../js/core/derived.js';
import { rowsReader, totalRowCount } from '../../js/core/include-totals.js';
import { setFields } from '../../js/core/model.js';
import { State as Correlation } from '../../js/modules/correlation/domain/model.js';
import { State as Regression } from '../../js/modules/regression/domain/model.js';
import { State as Glm } from '../../js/modules/glm-regression/domain/model.js';
import { State as Hypothesis, permutationInput } from '../../js/modules/hypothesis-test/domain/model.js';
import { State as Outlier } from '../../js/modules/outlier-test/domain/model.js';
import { State as Attribute } from '../../js/modules/attribute-test/domain/model.js';
import { analyze as attributeAnalyze } from '../../js/modules/attribute-test/domain/analyze.js';
import { State as Resampling } from '../../js/modules/resampling/domain/model.js';
import * as resampling from '../../js/modules/resampling/domain/analyze.js';
import * as regressionAnalyze from '../../js/modules/regression/domain/analyze.js';
import * as regressionRecord from '../../js/modules/regression/domain/record.js';
import * as regressionPreset from '../../js/modules/regression/domain/design-preset.js';
import * as glmAnalyze from '../../js/modules/glm-regression/domain/analyze.js';
import * as glmRecord from '../../js/modules/glm-regression/domain/record.js';
import correlationModule from '../../js/modules/correlation/viewmodel/viewmodel.js';
import regressionModule from '../../js/modules/regression/viewmodel/viewmodel.js';
import glmModule from '../../js/modules/glm-regression/viewmodel/viewmodel.js';
import hypothesisModule from '../../js/modules/hypothesis-test/viewmodel/viewmodel.js';
import outlierModule from '../../js/modules/outlier-test/viewmodel/viewmodel.js';
import attributeModule from '../../js/modules/attribute-test/viewmodel/viewmodel.js';
import resamplingModule from '../../js/modules/resampling/viewmodel/viewmodel.js';
import { resultsOf } from '../fixtures/total-rows/results-of.js';
import { setup } from '../helpers/instances-setup.js';

/** Written by the code of 2.15.0, see write.mjs. The columns of the first part are also in the second. */
const PARTS = await Promise.all(['c1', 'c2'].map(async (part) => (
  await fetch(new URL(`../fixtures/total-rows/v2.15.0-${part}.json`, import.meta.url))).json()));
const OLD = { totalRow: PARTS[0].totalRow, columns: PARTS[1].columns, cases: PARTS.flatMap((p) => p.cases) };
const MODELS = { correlation: Correlation, regression: Regression, 'glm-regression': Glm, 'hypothesis-test': Hypothesis, 'outlier-test': Outlier, 'attribute-test': Attribute, resampling: Resampling };
const MODULES = { correlation: correlationModule, regression: regressionModule, 'glm-regression': glmModule, 'hypothesis-test': hypothesisModule, 'outlier-test': outlierModule, 'attribute-test': attributeModule, resampling: resamplingModule };
/** The version that brought `includeTotals`. */
const VERSIONS = { correlation: '1.1', regression: '1.1', 'glm-regression': '1.1', 'hypothesis-test': '1.2', 'outlier-test': '1.1', 'attribute-test': '1.1', resampling: '1.2' };
/** A setting a user can change and take back. */
const LEVEL = { correlation: 'confidenceLevel', regression: 'confLevel', 'glm-regression': 'confLevel', 'hypothesis-test': 'alpha', 'outlier-test': 'alpha', 'attribute-test': 'alpha', resampling: 'confidence' };
/** The fields with column references. */
const REF_FIELDS = ['colRefs', 'yRef', 'colRef', 'colRef1', 'colRef2', 'colRefsK'];
const MODULE_IDS = Object.keys(MODELS);
const CODE = {
  evaluateDerived,
  regression: { ...regressionAnalyze, ...regressionRecord, ...regressionPreset },
  glm: { ...glmAnalyze, ...glmRecord },
  resampling,
};
const copy = (v) => JSON.parse(JSON.stringify(v));

/** The sheet as 2.15.0 left it, with the total row named as today's links do. */
const PREFIX = 'table-link:';
const withTotal = (meta, row) => ({ ...meta, managedRef: PREFIX + JSON.stringify({ ...JSON.parse(meta.managedRef.slice(PREFIX.length)), totals: [row] }) });
const marked = OLD.columns.map((c) => ({ ...c, meta: withTotal(c.meta, OLD.totalRow) }));
const sourceOf = (columns) => ({
  read: (_id, o = {}) => ({
    sheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Linked' }], rowCount: columns[0].values.length,
    columns: columns.filter((c) => !o.columns || o.columns.includes(c.id)),
  }),
  list: () => [{ instanceId: 'ws-1', moduleId: 'worksheet', phase: 'data' }],
});
const src = sourceOf(marked);
/** The same sheet with the total row emptied, and without it: what leaving it out must equal. */
const emptied = sourceOf(marked.map((c) => ({ ...c, values: c.values.map((v, i) => (i === OLD.totalRow ? null : v)) })));
const removed = sourceOf(marked.map((c) => ({ ...c, meta: null, values: c.values.filter((_, i) => i !== OLD.totalRow) })));
const results = (id, m, from = src) => resultsOf(id, CODE, m, from);

for (const { name, moduleId, state, results: expected } of OLD.cases) {
  const Model = MODELS[moduleId];
  const old = () => Model.fromJSON(copy(state));

  suite(`total rows: ${moduleId}, ${name}`, () => {
    test('a state of 2.15.0 keeps every result; edited, stored and copied too', () => {
      const m = old();
      assertDeepEqual(results(moduleId, m), expected);
      assertEqual(m.includeTotals, true);
      assertEqual(evaluateDerived(m, src, ['totalRows']).totalRows, 1);
      const conf = LEVEL[moduleId];
      const before = m[conf];
      setFields(m, { [conf]: conf === 'alpha' ? 0.1 : 0.9 });
      setFields(m, { [conf]: before });
      const again = Model.fromJSON(copy(m.toJSON()));
      assertDeepEqual(results(moduleId, again), expected);
    });

    test('without the total: as if the row were empty (attribute test: not there, an empty row counts as missing)', () => {
      const m = old();
      setFields(m, { includeTotals: false });
      assertDeepEqual(results(moduleId, m), results(moduleId, m, moduleId === 'attribute-test' ? removed : emptied));
      assert(JSON.stringify(results(moduleId, m)) !== JSON.stringify(expected), 'the total made a difference');
      assertEqual(Model.fromJSON(copy(m.toJSON())).includeTotals, false, 'the choice is stored');
    });

    test('a new analysis leaves the total out, also with a call of 2.15.0', () => {
      const m = new Model();
      assertEqual(m.includeTotals, false);
      const refs = Object.fromEntries(REF_FIELDS.filter((f) => f in state).map((f) => [f, copy(state[f])]));
      setFields(m, refs);
      assertEqual(m.includeTotals, false);
      assertThrows(() => setFields(m, { totalRows: 0 }));
    });
  });
}

suite('total rows: new or existing', () => {
  for (const moduleId of MODULE_IDS) {
    const Model = MODELS[moduleId];
    const { state } = OLD.cases.find((c) => c.moduleId === moduleId);
    test(`${moduleId}: an old state without a column counts as new, a stored choice is kept`, () => {
      const none = new Model().toJSON();
      const empty = { ...none, _schema: state._schema };
      delete empty.includeTotals;
      const m = Model.fromJSON(empty);
      assertEqual(m.includeTotals, false);
      assertEqual(m.hasContent(), false);
      assertEqual(Model.fromJSON({ ...copy(state), includeTotals: false }).includeTotals, false);
      // The oldest form goes through '0→1.0' first; it must not lose the choice there.
      const { _schema, ...oldest } = copy(state);
      assertEqual(Model.fromJSON({ ...oldest, includeTotals: false }).includeTotals, false);
      assertEqual(Model.fromJSON(oldest).includeTotals, true);
    });
  }
});

suite('total rows: stored projects', () => {
  for (const [moduleId, mod] of Object.entries(MODULES)) {
    const { state } = OLD.cases.find((c) => c.moduleId === moduleId);
    // The instance `d1` of the setup, with the module under test behind it.
    const stored = (completed) => setup({ states: { d1: copy(state) }, completed, modules: { sipoc: mod }, i18n: { t: (k) => k, tf: (k) => k, getLanguage: () => 'de' } });

    test(`${moduleId}: reading an open project writes the lifted state once, otherwise unchanged`, async () => {
      const { svc, sm } = stored(false);
      assertEqual((await svc.read('d1')).includeTotals, true);
      const written = copy(sm.getModuleState('d1'));
      assertEqual(written.includeTotals, true);
      assertEqual(written._schema.version, VERSIONS[moduleId]);
      const { _schema: _v, includeTotals: _t, ...rest } = written;
      const { _schema: _o, ...before } = copy(state);
      assertDeepEqual(rest, before);
      const writes = sm.writes.length;
      await svc.read('d1');
      assertEqual(sm.writes.length, writes, 'lifted once');
    });

    test(`${moduleId}: a completed project is lifted in memory only`, async () => {
      const { svc, sm } = stored(true);
      assertEqual((await svc.read('d1')).includeTotals, true);
      assertEqual(sm.writes.length, 0);
      assertDeepEqual(copy(sm.getModuleState('d1')), copy(state));
    });
  }
});

suite('total rows: reader', () => {
  const ref = (columnId, sheetId = 'sheet-1') => ({ instanceId: 'ws-1', sheetId, columnId });
  // A second sheet with the same columns, read by its id.
  const twoSheets = { ...src, read: (id, o) => ({ ...src.read(id, o), sheetId: o?.sheetId ?? 'sheet-1' }) };

  test('a total row counts once per sheet', () => {
    assertEqual(totalRowCount(src, [ref('x'), ref('y'), null]), 1);
    assertEqual(totalRowCount(twoSheets, [ref('x'), ref('y', 'sheet-2')]), 2);
    assertEqual(totalRowCount(src, []), 0);
  });

  test('without a decision about the totals the reader refuses', () => {
    assertThrows(() => rowsReader(src, [ref('x')], undefined));
    assertEqual(rowsReader(src, [ref('x')], true), src);
  });
});

suite('total rows: which rows a test leaves out', () => {
  const at = (sheetId, columnId) => ({ instanceId: 'ws-1', sheetId, columnId });
  /** Sheet A is linked, row 3 is its total; sheet B is typed. `own` is marked, `typed` of the same sheet is not. */
  const column = (id, values, linked) => ({
    id, name: id, shortName: id, type: 'numeric', values,
    meta: linked ? withTotal(OLD.columns[0].meta, 3) : null,
  });
  const SHEETS = {
    A: [column('own', [1, 2, 4, 7, 5, 9, 3], true), column('typed', [2, 4, 3, 6, 9, 8, 5], false), column('third', [5, 3, 4, 8, 6, 2, 7], true)],
    B: [column('other', [3, 1, 5, 9, 4, 6, 8], false)],
  };
  const read = (_id, { sheetId = 'A', columns } = {}) => ({
    sheetId, sheets: Object.keys(SHEETS).map((id) => ({ id, name: id })), rowCount: 7,
    columns: SHEETS[sheetId].filter((c) => !columns || columns.includes(c.id)),
  });
  const twoSheets = { read, list: () => [{ instanceId: 'ws-1', moduleId: 'worksheet', phase: 'data' }] };
  const [own, typed, third, other] = [at('A', 'own'), at('A', 'typed'), at('A', 'third'), at('B', 'other')];

  /** The sizes of the samples a test calculates with. */
  const sizes = {
    'hypothesis-test': (m) => permutationInput(m, twoSheets).samples.map((s) => s.values.filter((v) => v !== null).length),
    resampling: (m) => { const i = resampling.inputsOf(m, twoSheets); return (i.groups ?? [i.x, i.y].filter(Boolean)).map((v) => v.length); },
  };
  const KIND = { 'hypothesis-test': 'testType', resampling: 'mode' };

  for (const moduleId of ['hypothesis-test', 'resampling']) {
    for (const [kind, refs, expected] of [
      ['one', { colRef1: own }, [6]],
      ['two', { colRef1: own, colRef2: typed }, [6, 7]],
      ['two', { colRef1: own, colRef2: other }, [6, 7]],
      ['k', { colRefsK: [own, typed, third] }, [6, 7, 6]],
      ['k', { colRefsK: [own, other, typed] }, [6, 7, 7]],
      ['paired', { colRef1: own, colRef2: typed }, [6, 6]],
      ['paired', { colRef1: own, colRef2: other }, [6, 6]],
    ]) {
      test(`${moduleId}, ${kind}, ${Object.values(refs).flat().map((x) => `${x.sheetId}.${x.columnId}`).join(' and ')}: ${expected.join(', ')} values`, () => {
        const m = new MODELS[moduleId]();
        setFields(m, { ...(moduleId === 'hypothesis-test' ? { category: 'mean' } : {}), ...refs, [KIND[moduleId]]: kind });
        assertDeepEqual(sizes[moduleId](m), expected);
        setFields(m, { includeTotals: true });
        assertDeepEqual(sizes[moduleId](m), expected.map(() => 7));
      });
    }

    test(`${moduleId}: another kind changes the rule at once`, () => {
      const m = new MODELS[moduleId]();
      setFields(m, { ...(moduleId === 'hypothesis-test' ? { category: 'mean' } : {}), colRef1: own, colRef2: other, [KIND[moduleId]]: 'paired' });
      assertDeepEqual(sizes[moduleId](m), [6, 6]);
      setFields(m, { [KIND[moduleId]]: 'two' });
      assertDeepEqual(sizes[moduleId](m), [6, 7]);
    });
  }

  test('attribute-test: McNemar takes the pair out, also with columns of two sheets, and reports nothing missing', () => {
    const pass = (id, values, linked) => ({ ...column(id, values, linked) });
    const sheets = { A: [pass('before', [0, 1, 1, 1, 0, 1], true)], B: [pass('after', [0, 1, 0, 1, 1, 1], false)] };
    const from = { ...twoSheets, read: (_id, { sheetId = 'A' } = {}) => ({ sheetId, sheets: [{ id: 'A' }, { id: 'B' }], rowCount: 6, columns: sheets[sheetId] }) };
    const m = new Attribute();
    setFields(m, { testKind: 'mcnemar', inputMode: 'columns', colRefs: { ...copy(m.toJSON().colRefs), before: at('A', 'before'), after: at('B', 'after') } });
    const norm = () => { const a = attributeAnalyze(m, from); return [a.norm.table.flat().reduce((x, y) => x + y, 0), a.norm.missing]; };
    assertDeepEqual(norm(), [5, 0]);
    setFields(m, { includeTotals: true });
    assertDeepEqual(norm(), [6, 0]);
  });

  test('attribute-test: only the columns of the chosen test count', () => {
    const m = new Attribute();
    const refs = { ...copy(m.toJSON().colRefs), counts: other, before: own };
    setFields(m, { testKind: 'rate1', inputMode: 'columns', colRefs: refs });
    assertEqual(evaluateDerived(m, twoSheets, ['totalRows']).totalRows, 0);
    setFields(m, { testKind: 'mcnemar' });
    assertEqual(evaluateDerived(m, twoSheets, ['totalRows']).totalRows, 1);
    setFields(m, { inputMode: 'summary' });
    assertEqual(evaluateDerived(m, twoSheets, ['totalRows']).totalRows, 0);
  });
});
