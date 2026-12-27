/**
 * correlation, regression and glm-regression on a linked table with a total
 * row: new analyses leave it out, stored ones keep every number of 2.15.0.
 */
import { suite, test, assert, assertEqual, assertDeepEqual, assertThrows } from '../test-utils.js';
import { evaluateDerived } from '../../js/core/derived.js';
import { rowsReader, totalRowCount } from '../../js/core/include-totals.js';
import { setFields } from '../../js/core/model.js';
import { State as Correlation } from '../../js/modules/correlation/domain/model.js';
import { State as Regression } from '../../js/modules/regression/domain/model.js';
import { State as Glm } from '../../js/modules/glm-regression/domain/model.js';
import * as regressionAnalyze from '../../js/modules/regression/domain/analyze.js';
import * as regressionRecord from '../../js/modules/regression/domain/record.js';
import * as regressionPreset from '../../js/modules/regression/domain/design-preset.js';
import * as glmAnalyze from '../../js/modules/glm-regression/domain/analyze.js';
import * as glmRecord from '../../js/modules/glm-regression/domain/record.js';
import correlationModule from '../../js/modules/correlation/viewmodel/viewmodel.js';
import regressionModule from '../../js/modules/regression/viewmodel/viewmodel.js';
import glmModule from '../../js/modules/glm-regression/viewmodel/viewmodel.js';
import { resultsOf } from '../fixtures/total-rows/results-of.js';
import { setup } from '../helpers/instances-setup.js';

/** Written by the code of 2.15.0, see write-c1.mjs. */
const OLD = await (await fetch(new URL('../fixtures/total-rows/v2.15.0-c1.json', import.meta.url))).json();
const MODELS = { correlation: Correlation, regression: Regression, 'glm-regression': Glm };
const MODULES = { correlation: correlationModule, regression: regressionModule, 'glm-regression': glmModule };
const CODE = {
  evaluateDerived,
  regression: { ...regressionAnalyze, ...regressionRecord, ...regressionPreset },
  glm: { ...glmAnalyze, ...glmRecord },
};
const copy = (v) => JSON.parse(JSON.stringify(v));

/** The sheet as 2.15.0 left it, with the total row named as today's links do. */
const PREFIX = 'table-link:';
const marked = OLD.columns.map((c) => {
  const link = JSON.parse(c.meta.managedRef.slice(PREFIX.length));
  return { ...c, meta: { ...c.meta, managedRef: PREFIX + JSON.stringify({ ...link, totals: [OLD.totalRow] }) } };
});
const sourceOf = (columns) => ({
  read: (_id, o = {}) => ({
    sheetId: 'sheet-1', sheets: [{ id: 'sheet-1', name: 'Linked' }], rowCount: columns[0].values.length,
    columns: columns.filter((c) => !o.columns || o.columns.includes(c.id)),
  }),
  list: () => [{ instanceId: 'ws-1', moduleId: 'worksheet', phase: 'data' }],
});
const src = sourceOf(marked);
/** The same sheet with the total row emptied: what leaving it out must equal. */
const emptied = sourceOf(marked.map((c) => ({ ...c, values: c.values.map((v, i) => (i === OLD.totalRow ? null : v)) })));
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
      const conf = moduleId === 'correlation' ? 'confidenceLevel' : 'confLevel';
      const before = m[conf];
      setFields(m, { [conf]: 0.9 });
      setFields(m, { [conf]: before });
      const again = Model.fromJSON(copy(m.toJSON()));
      assertDeepEqual(results(moduleId, again), expected);
    });

    test('without the total: as if the row were empty', () => {
      const m = old();
      setFields(m, { includeTotals: false });
      assertDeepEqual(results(moduleId, m), results(moduleId, m, emptied));
      assert(JSON.stringify(results(moduleId, m)) !== JSON.stringify(expected), 'the total made a difference');
      assertEqual(Model.fromJSON(copy(m.toJSON())).includeTotals, false, 'the choice is stored');
    });

    test('a new analysis leaves the total out, also with a call of 2.15.0', () => {
      const m = new Model();
      assertEqual(m.includeTotals, false);
      const refs = Object.fromEntries(['colRefs', 'yRef'].filter((f) => f in state).map((f) => [f, copy(state[f])]));
      setFields(m, refs);
      assertEqual(m.includeTotals, false);
      assertThrows(() => setFields(m, { totalRows: 0 }));
    });
  });
}

suite('total rows: new or existing', () => {
  for (const [moduleId, Model] of Object.entries(MODELS)) {
    const { state } = OLD.cases.find((c) => c.moduleId === moduleId);
    test(`${moduleId}: an old state without a column counts as new, a stored choice is kept`, () => {
      const empty = { ...copy(state), colRefs: [], ...('yRef' in state ? { yRef: null } : {}) };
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
      assertEqual(written._schema.version, '1.1');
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
