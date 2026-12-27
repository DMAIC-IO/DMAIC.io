/**
 * Analyses on a linked table with a total row: new ones leave it out, stored
 * ones keep every number of 2.15.0.
 */
import { suite, test, assert, assertEqual, assertDeepEqual, assertDeepClose, assertThrows } from '../test-utils.js';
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
import { State as Capability } from '../../js/modules/process-capability/domain/model.js';
import * as capability from '../../js/modules/process-capability/domain/analyze.js';
import { State as AttributeCapability } from '../../js/modules/attribute-capability/domain/model.js';
import { State as MultiVari } from '../../js/modules/multi-vari/domain/model.js';
import * as multiVariAnalysis from '../../js/modules/multi-vari/domain/analysis.js';
import * as multiVariInputs from '../../js/modules/multi-vari/domain/inputs.js';
import { State as Contour } from '../../js/modules/contour-plot/domain/model.js';
import { State as DistributionFit } from '../../js/modules/distribution-fit/domain/model.js';
import { State as Boxplot } from '../../js/modules/boxplot/domain/model.js';
import { State as Histogram } from '../../js/modules/histogram/domain/model.js';
import { State as DotPlot } from '../../js/modules/dot-plot/domain/model.js';
import { State as IndividualValues } from '../../js/modules/individual-value-plot/domain/model.js';
import { State as ProbabilityPlot } from '../../js/modules/probability-plot/domain/model.js';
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
import capabilityModule from '../../js/modules/process-capability/viewmodel/viewmodel.js';
import attributeCapabilityModule from '../../js/modules/attribute-capability/viewmodel/viewmodel.js';
import multiVariModule from '../../js/modules/multi-vari/viewmodel/viewmodel.js';
import contourModule from '../../js/modules/contour-plot/viewmodel/viewmodel.js';
import distributionFitModule from '../../js/modules/distribution-fit/viewmodel/viewmodel.js';
import boxplotModule from '../../js/modules/boxplot/viewmodel/viewmodel.js';
import histogramModule from '../../js/modules/histogram/viewmodel/viewmodel.js';
import dotPlotModule from '../../js/modules/dot-plot/viewmodel/viewmodel.js';
import individualValuesModule from '../../js/modules/individual-value-plot/viewmodel/viewmodel.js';
import probabilityPlotModule from '../../js/modules/probability-plot/viewmodel/viewmodel.js';
import * as boxplotGroups from '../../js/modules/boxplot/domain/groups.js';
import * as valueGroups from '../../js/core/value-groups.js';
import * as histogramSeries from '../../js/modules/histogram/domain/analyze.js';
import * as probabilitySeries from '../../js/modules/probability-plot/domain/series.js';
import * as histogramMath from '../../js/core/chart/histogram-series.js';
import * as histogramDraw from '../../js/core/chart/histogram-series-draw.js';
import * as dotStacks from '../../js/core/chart/dot-stacks.js';
import { referenceLineOf } from '../../js/core/chart/types/probability-plot.js';
import { resultsOf } from '../fixtures/total-rows/results-of.js';
import { setup } from '../helpers/instances-setup.js';
import { buildPrefill } from '../../js/modules/chart-suggestion/domain/prefill.js';

/** Written by the code of 2.15.0, see write.mjs. The columns of the first part are also in the others. */
const PARTS = await Promise.all(['c1', 'c2', 'c3', 'b'].map(async (part) => (
  await fetch(new URL(`../fixtures/total-rows/v2.15.0-${part}.json`, import.meta.url))).json()));
const OLD = { totalRow: PARTS[0].totalRow, columns: PARTS[1].columns, cases: PARTS.flatMap((p) => p.cases) };
const MODELS = { correlation: Correlation, regression: Regression, 'glm-regression': Glm, 'hypothesis-test': Hypothesis, 'outlier-test': Outlier, 'attribute-test': Attribute, resampling: Resampling, 'process-capability': Capability, 'attribute-capability': AttributeCapability, 'multi-vari': MultiVari, 'contour-plot': Contour, 'distribution-fit': DistributionFit, boxplot: Boxplot, histogram: Histogram, 'dot-plot': DotPlot, 'individual-value-plot': IndividualValues, 'probability-plot': ProbabilityPlot };
const MODULES = { correlation: correlationModule, regression: regressionModule, 'glm-regression': glmModule, 'hypothesis-test': hypothesisModule, 'outlier-test': outlierModule, 'attribute-test': attributeModule, resampling: resamplingModule, 'process-capability': capabilityModule, 'attribute-capability': attributeCapabilityModule, 'multi-vari': multiVariModule, 'contour-plot': contourModule, 'distribution-fit': distributionFitModule, boxplot: boxplotModule, histogram: histogramModule, 'dot-plot': dotPlotModule, 'individual-value-plot': individualValuesModule, 'probability-plot': probabilityPlotModule };
/** The version that brought `includeTotals`. */
const VERSIONS = { correlation: '1.1', regression: '1.1', 'glm-regression': '1.1', 'hypothesis-test': '1.2', 'outlier-test': '1.1', 'attribute-test': '1.1', resampling: '1.2', 'process-capability': '1.2', 'attribute-capability': '1.1', 'multi-vari': '1.1', 'contour-plot': '1.3', 'distribution-fit': '1.1', boxplot: '1.2', histogram: '2.2', 'dot-plot': '1.1', 'individual-value-plot': '1.2', 'probability-plot': '1.2' };
/** A setting a user can change and take back, with another value. */
const SETTING = {
  correlation: ['confidenceLevel', 0.9], regression: ['confLevel', 0.9], 'glm-regression': ['confLevel', 0.9],
  'hypothesis-test': ['alpha', 0.1], 'outlier-test': ['alpha', 0.1], 'attribute-test': ['alpha', 0.1], resampling: ['confidence', 0.9],
  'process-capability': ['embeddedLabel', 'other'], 'attribute-capability': ['confidence', 90], 'multi-vari': ['logY', true],
  'contour-plot': ['goal', 'min'], 'distribution-fit': ['dataType', 'auto'],
  boxplot: ['datasets', [{ value: null, group: null }]], histogram: ['confLevel', 80], 'dot-plot': ['confLevel', 80], 'individual-value-plot': ['confLevel', 80], 'probability-plot': ['datasets', [{ valueRef: null, groupRef: null }]],
};
/** The fields with column references. */
const REF_FIELDS = ['colRefs', 'yRef', 'colRef', 'colRef1', 'colRef2', 'colRefsK', 'columnRef', 'subgroupColumnRef', 'countRef', 'sizeRef', 'measurement', 'factors', 'datasets'];
const MODULE_IDS = Object.keys(MODELS);
const CODE = {
  evaluateDerived,
  regression: { ...regressionAnalyze, ...regressionRecord, ...regressionPreset },
  glm: { ...glmAnalyze, ...glmRecord },
  resampling,
  capability,
  multiVari: { ...multiVariAnalysis, ...multiVariInputs },
  charts: {
    ...histogramMath, ...histogramDraw, ...dotStacks, referenceLineOf,
    boxplot: boxplotGroups, values: valueGroups, histogram: histogramSeries, probability: probabilitySeries,
  },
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

const isFraction = (v) => typeof v === 'number' && Number.isFinite(v) && !Number.isInteger(v);
/** `v` with a marker for every number that is a fraction in both `v` and `expected`. */
const withoutFractions = (v, expected) => {
  if (isFraction(v) && isFraction(expected)) return 'fraction';
  if (Array.isArray(v)) return v.map((item, i) => withoutFractions(item, expected?.[i]));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, withoutFractions(item, expected?.[k])]));
  return v;
};
/** The files were written with Node 22; another engine rounds the last bits of Math.exp and Math.log differently. */
const WRITING_ENGINE = globalThis.process?.versions?.node?.startsWith('22.') === true;
/**
 * Compares with the results 2.15.0 wrote: bit by bit on the engine that wrote
 * them. On others the code of 2.15.0 itself misses its own file, in browsers
 * by up to 7e-13 (relative), on Node 24 by 1.2e-16. So there fractions may
 * differ by 1e-12, everything else stays exact. On the same engine 2.15.0 and
 * today's code agree bit by bit (measured 2026-12-27 on Node 22 and 24 and in
 * Chromium 151 and 160, all cases of the four files; the first three files
 * also in Chromium 149).
 * The normal curve on a log axis is compared on the writing engine only: at the
 * mean the argument of the error function is 0 but for rounding, and its
 * approximation jumps by 1e-9 there. Which side another engine lands on is no
 * property of the module.
 */
const assertAsWritten = (nowAll, writtenAll) => {
  if (WRITING_ENGINE) {
    assertDeepEqual(nowAll, writtenAll);
    return;
  }
  const [actual, expected] = [nowAll, writtenAll].map((r) => (r.drawn?.logCurves ? { ...r, drawn: { ...r.drawn, logCurves: null } } : r));
  assertDeepEqual(withoutFractions(actual, expected), withoutFractions(expected, expected));
  assertDeepClose(actual, expected, { rel: 1e-12, abs: 0 });
};

for (const { name, moduleId, state, results: expected } of OLD.cases) {
  const Model = MODELS[moduleId];
  const old = () => Model.fromJSON(copy(state));

  suite(`total rows: ${moduleId}, ${name}`, () => {
    test('a state of 2.15.0 keeps every result; edited, stored and copied too', () => {
      const m = old();
      const opened = results(moduleId, m);
      assertAsWritten(opened, expected);
      assertEqual(m.includeTotals, true);
      assertEqual(evaluateDerived(m, src, ['totalRows']).totalRows, 1);
      const [field, other] = SETTING[moduleId];
      const before = m[field];
      setFields(m, { [field]: other });
      setFields(m, { [field]: before });
      const stored = copy(m.toJSON());
      // Every write of the data sources gives their rows an id, a random one: here only those stored with the state stay.
      for (const [i, row] of (stored.datasets ?? []).entries()) if (!state.datasets[i].id) delete row.id;
      const again = Model.fromJSON(stored);
      assertDeepEqual(results(moduleId, again), opened);
    });

    test('without the total: as if the row were empty, or not there where empty rows are reported', () => {
      const m = old();
      setFields(m, { includeTotals: false });
      assertDeepEqual(results(moduleId, m), results(moduleId, m, ['attribute-test', 'multi-vari'].includes(moduleId) ? removed : emptied));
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
      assertEqual(m.hasContent(), moduleId === 'contour-plot', 'a contour plot always has its surface');
      assertEqual(Model.fromJSON({ ...copy(state), includeTotals: false }).includeTotals, false);
      // The oldest form goes through '0→1.0' first; it must not lose the choice there.
      const { _schema, ...oldest } = copy(state);
      if (moduleId === 'contour-plot') [oldest.colRefX, oldest.colRefY, oldest.colRefZ] = [state.datasets[0].x, state.datasets[0].y, state.datasets[0].z];
      if (['boxplot', 'individual-value-plot'].includes(moduleId)) oldest.seriesRefs = state.datasets.map((d) => d.value);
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

suite('total rows: charts opened from the chart suggestion', () => {
  const i18n = { t: (k) => k, tf: (k) => k, getLanguage: () => 'de' };
  for (const moduleId of ['boxplot', 'histogram', 'dot-plot', 'individual-value-plot', 'probability-plot']) {
    test(`${moduleId}: the new chart leaves the total out, stored and loaded again too`, async () => {
      const { target, values } = buildPrefill(moduleId, [{ id: 'x', role: 'continuous' }], 'ws-1', 'sheet-1');
      assertEqual(target, moduleId);
      // What the stack of `fillInstance` does: `module.add` leaves an instance without a state, `instance.set` writes the values.
      const open = (states) => setup({ states, modules: { sipoc: MODULES[moduleId] }, i18n });
      const { svc, sm } = open({});
      await svc.write('d1', (m) => setFields(m, values));
      const stored = copy(sm.getModuleState('d1'));
      assertEqual(stored.includeTotals, false);
      assertDeepEqual(stored.datasets, copy(values.datasets));

      const again = open({ d1: stored });
      assertEqual((await again.svc.read('d1')).includeTotals, false);
      assertDeepEqual(copy(again.sm.getModuleState('d1')), stored);
      assertEqual(evaluateDerived(MODELS[moduleId].fromJSON(stored), src, ['totalRows']).totalRows, 1, 'there is a total to leave out');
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
    A: [column('own', [1, 2, 4, 7, 5, 9, 3], true), column('typed', [2, 4, 3, 6, 9, 8, 5], false), column('third', [5, 3, 4, 8, 6, 2, 7], true),
      column('level', ['a', 'b', 'a', 'a', 'b', 'b', 'a'], true), column('level2', ['u', 'u', 'v', 'u', 'v', 'v', 'u'], false),
      column('short', [4, null, null, 9, null, null, null], true), column('only', [null, null, null, 9, null, null, null], true)],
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

  test('process-capability: the subgroup column counts in column mode only', () => {
    const m = new Capability();
    setFields(m, { columnRef: typed, subgroupColumnRef: own });
    const count = () => [capability.inputValues(m, capability.readerOf(m, twoSheets)).length, evaluateDerived(m, twoSheets, ['totalRows']).totalRows];
    assertDeepEqual(count(), [7, 0]);
    setFields(m, { params: { ...copy(m.params), subgroupMode: 'column' } });
    assertDeepEqual(count(), [6, 1]);
    setFields(m, { includeTotals: true });
    assertDeepEqual(count(), [7, 1]);
  });

  test('attribute-capability: the total row is neither a sample nor a skipped row, the others keep their worksheet rows', () => {
    const m = new AttributeCapability();
    setFields(m, { kind: 'defects', countRef: own, sizeRef: other });
    const read = () => { const d = evaluateDerived(m, twoSheets, ['analysis', 'points', 'totalRows']); return [d.points.map((p) => p.row), d.analysis.skipped, d.totalRows]; };
    assertDeepEqual(read(), [[1, 2, 3, 5, 6, 7], 0, 1]);
    setFields(m, { sizeMode: 'constant', constantSize: { defectives: null, defects: 2 } });
    assertDeepEqual(read(), [[1, 2, 3, 5, 6, 7], 0, 1]);
    setFields(m, { includeTotals: true });
    assertDeepEqual(read(), [[1, 2, 3, 4, 5, 6, 7], 0, 1]);
    setFields(m, { source: 'totals' });
    assertEqual(evaluateDerived(m, twoSheets, ['totalRows']).totalRows, 0);
  });

  test('attribute-capability: empty rows above a total at the end stay uncounted', () => {
    const from = { ...twoSheets, read: () => ({ sheetId: 'A', sheets: [{ id: 'A' }], rowCount: 4, columns: [column('own', [2, 3, null, 5], true)] }) };
    const m = new AttributeCapability();
    setFields(m, { kind: 'defects', countRef: own, sizeMode: 'constant', constantSize: { defectives: null, defects: 2 } });
    const { analysis } = evaluateDerived(m, from, ['analysis']);
    assertDeepEqual([analysis.result.samples, analysis.skipped], [2, 0]);
  });

  test('multi-vari: the total row is missing in all columns and not reported as dropped', () => {
    const m = new MultiVari();
    setFields(m, { measurement: other, factors: [{ id: 'f1', ref: own }, { id: 'f2', ref: typed }] });
    const run = () => { const { result } = multiVariAnalysis.analyze(multiVariInputs.readInputs(m, multiVariInputs.inputColumns(m, twoSheets))); return [result.n, result.droppedRows]; };
    assertDeepEqual(run(), [6, 0]);
    setFields(m, { includeTotals: true });
    assertDeepEqual(run(), [7, 0]);
  });

  test('contour-plot: a total in one column takes the point out', () => {
    const m = new Contour();
    setFields(m, { datasets: [{ x: typed, y: other, z: own }] });
    const points = () => evaluateDerived(m, twoSheets, ['dataPoints']).dataPoints.length;
    assertEqual(points(), 6);
    setFields(m, { includeTotals: true });
    assertEqual(points(), 7);
  });

  const [level, level2] = [at('A', 'level'), at('A', 'level2')];
  /** Slots of a row of `datasets`, and the groups the chart draws. */
  const CHARTS = {
    boxplot: ['value', 'group', boxplotGroups],
    histogram: ['valueRef', 'groupRef', histogramSeries],
    'dot-plot': ['value', 'group', valueGroups],
    'individual-value-plot': ['value', 'group', valueGroups],
    'probability-plot': ['valueRef', 'groupRef', probabilitySeries],
  };
  for (const [moduleId, [value, group, code]] of Object.entries(CHARTS)) {
    const chart = (...list) => {
      const m = new MODELS[moduleId]();
      setFields(m, { datasets: list.map(([v, g = null, g2 = null]) => ({ [value]: v, [group]: g, ...(value === 'value' && moduleId !== 'boxplot' && { group2: g2, group3: null }) })) });
      return m;
    };
    const counts = (m) => {
      const drawn = code.buildGroups(m.datasets, valueGroups.rowReader(m, twoSheets)).groups.map((g) => g.values.length);
      assertDeepEqual(evaluateDerived(m, twoSheets, ['stats'], (k) => k).stats.map((s) => s.stats.n), drawn, 'the figures count what is drawn');
      return drawn;
    };
    /** Sizes without the totals and with them. */
    const both = (m) => { const out = [counts(m)]; setFields(m, { includeTotals: true }); return [...out, counts(m)]; };

    test(`${moduleId}: a total in the group column only or in the value column only takes the row out of both`, () => {
      assertDeepEqual(both(chart([typed, level])), [[3, 3], [4, 3]]);
      assertDeepEqual(both(chart([own, level2])), [[3, 3], [4, 3]]);
    });

    test(`${moduleId}: each row of the data sources leaves out its own totals only`, () => {
      assertDeepEqual(both(chart([own], [typed], [other])), [[6, 7, 7], [7, 7, 7]]);
      assertDeepEqual(both(chart([typed], [typed, level])), [[7, 3, 3], [7, 4, 3]]);
    });

    test(`${moduleId}: a series with too few values without its total is named, one with gaps is not`, () => {
      const column = value === 'value' && moduleId !== 'boxplot' ? 'only' : 'short';
      const m = chart([at('A', column)], [own]);
      const omitted = () => evaluateDerived(m, twoSheets, ['omitted']).omitted;
      assertDeepEqual(omitted(), [column]);
      setFields(m, { includeTotals: true });
      assertDeepEqual(omitted(), []);
    });

    test(`${moduleId}: the total rows of all data sources are counted, each once`, () => {
      const total = (m) => evaluateDerived(m, twoSheets, ['totalRows']).totalRows;
      assertEqual(total(chart([own, level], [at('A', 'third')], [other])), 1);
      assertEqual(total(chart([typed, level2], [other])), 0);
      assertEqual(total(new MODELS[moduleId]()), 0);
    });
  }

  for (const moduleId of ['dot-plot', 'individual-value-plot']) {
    test(`${moduleId}: a total in the second group column counts too`, () => {
      const m = new MODELS[moduleId]();
      setFields(m, { datasets: [{ value: typed, group: level2, group2: level, group3: null }] });
      const n = () => valueGroups.buildGroups(m.datasets, valueGroups.rowReader(m, twoSheets)).groups.reduce((sum, g) => sum + g.values.length, 0);
      assertEqual(n(), 6);
      setFields(m, { includeTotals: true });
      assertEqual(n(), 7);
    });
  }
});
