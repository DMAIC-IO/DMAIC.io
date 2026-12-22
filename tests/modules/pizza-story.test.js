/**
 * The pizza scenario tells one story: every number its texts state is computed
 * here from the shipped data, through the models of the modules that show it.
 */
import { suite, test, assertEqual, assertClose, assertTrue, assertDeepEqual } from '../test-utils.js';
import { setModelName } from '../../js/core/model.js';
import { evaluateDerived } from '../../js/core/derived.js';
import { storedSource } from '../helpers/stored-source.js';
import { State as Capability } from '../../js/modules/process-capability/domain/model.js';
import { fromExample as capabilityExample } from '../../js/modules/process-capability/io/example.js';
import { analyze as analyzeTest } from '../../js/modules/hypothesis-test/domain/analyze.js';
import { State as HypothesisTest } from '../../js/modules/hypothesis-test/domain/model.js';
import { State as Chart } from '../../js/modules/control-chart/domain/model.js';
import { State as Plan } from '../../js/modules/control-plan/domain/model.js';
import { exampleChartState, examplePlanState } from '../../js/modules/control-plan/domain/example.js';

setModelName(Plan, 'control-plan');

const T = (/** @type {string} */ k) => k;

/** @param {string} rel path below `app/dev/` */
async function json(rel) {
  const res = await fetch(new URL(`../../${rel}`, import.meta.url), { cache: 'no-cache' });
  assertTrue(res.ok, `could not fetch ${rel}: HTTP ${res.status}`);
  return res.json();
}

const project = (/** @type {string} */ mod, /** @type {string} */ id) => json(`js/modules/${mod}/resources/examples/projects/${id}.json`);
const deliveries = await json('examples/shared/worksheets/pizza-delivery.json');
const pilot = await json('examples/shared/worksheets/pizza-pilot.json');
const src = storedSource({ base: deliveries, pilot });

/** Values of a column. @param {any} ws @param {string} sheetId @param {string} columnId @returns {any[]} */
const values = (ws, sheetId, columnId) => ws.sheets.find((s) => s.id === sheetId).state.columns.find((c) => c.id === columnId).values;
const mean = (/** @type {number[]} */ v) => v.reduce((a, b) => a + b, 0) / v.length;
/** Put the real worksheet into the references. @param {any} data @param {string} id */
const linked = (data, id) => JSON.parse(JSON.stringify(data).replaceAll('__source__', id));
/** Strict load that must not repair anything. @param {any} Model @param {any} data */
function strict(Model, data) {
  const repairs = [];
  const m = Model.fromJSON(JSON.parse(JSON.stringify(data)), { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
  assertDeepEqual(repairs, []);
  return m;
}

const before = values(deliveries, 'sheet-pizza', 'c-lieferzeit');
const distance = values(deliveries, 'sheet-pizza', 'c-entfernung');
const after = values(pilot, 'sheet-pizza-pilot', 'c-nachher');

suite('pizza story: data', () => {
  test('baseline: mean 24.6 min, 7 of 30 late — exactly the tours beyond 8.1 km', () => {
    assertClose(mean(before), 24.6, 0.05);
    assertEqual(before.filter((t) => t > 30).length, 7);
    assertTrue(before.every((t, i) => (t > 30) === (distance[i] > 8.1)));
    assertTrue(Math.max(...before) > 40);
    assertClose(mean(before.filter((t) => t <= 30)), 21, 0.2);
  });
  test('pilot sheet repeats the baseline unchanged', () => {
    assertDeepEqual(values(pilot, 'sheet-pizza-pilot', 'c-vorher'), before);
  });
  test('pilot: mean 19.7 min, nothing late, nothing beyond 8 km', () => {
    assertClose(mean(after), 19.7, 0.05);
    assertTrue(Math.max(...after) <= 30);
    assertTrue(Math.max(...values(pilot, 'sheet-pizza-pilot', 'c-entfernung')) <= 8);
  });
  test('operation sheet starts with the pilot values', () => {
    const all = values(pilot, 'sheet-pizza-betrieb', 'c-lieferzeit');
    assertEqual(all.length, 50);
    assertDeepEqual(all.slice(0, 30), after);
  });
});

suite('pizza story: analyses', () => {
  for (const [id, ws, ppk] of /** @type {[string, string, number][]} */ ([['capability-pizza-ausgangslage', 'base', 0.21], ['capability-pizza-pilot', 'pilot', 0.77]])) {
    test(`${id}: Ppk ≈ ${ppk}`, async () => {
      const { sourceWorksheetFile: _file, ...data } = capabilityExample(await project('process-capability', id), {});
      const m = strict(Capability, linked(data, ws));
      const { analysis } = evaluateDerived(m, src, ['analysis'], T);
      assertClose(analysis.result.PPK, ppk, 0.005);
    });
  }
  test('hypothesis-pizza-pilot: the difference is significant', async () => {
    const { sourceWorksheetFile: _file, ...data } = await project('hypothesis-test', 'hypothesis-pizza-pilot');
    const m = strict(HypothesisTest, linked(data, 'pilot'));
    assertEqual(m.colRef1.columnId, 'c-vorher');
    assertEqual(m.colRef2.columnId, 'c-nachher');
    const r = analyzeTest({ category: 'mean', testType: 'two', direction: 'two-sided', alpha: 0.05, powerGoal: 0.8, target: null, targetType: 'variance', equalVariances: false,
      samples: [{ name: 'before', values: before }, { name: 'after', values: after }] });
    assertEqual(r.route.name, 'Welch t-Test');
    assertEqual(r.main.decision, 'reject');
    assertClose(r.main.p, 0.0086, 5e-5);
  });
  test('control-plan-pizza-lieferzeit: limits from the pilot, delivery 41 is the only signal, acknowledged', async () => {
    const raw = await project('control-plan', 'control-plan-pizza-lieferzeit');
    const plan = strict(Plan, examplePlanState(raw, 'chart-1'));
    assertDeepEqual(plan.rows.map((r) => r.chartInstanceId), ['chart-1', null]);
    const chart = strict(Chart, exampleChartState(raw, 'pilot'));
    assertEqual(chart.baselineCount, 30);
    const { signalLog } = evaluateDerived(chart, src, ['signalLog'], T);
    assertDeepEqual(signalLog.map((e) => e.index + 1), [41]);
    const [signal] = signalLog;
    assertTrue(signal.acknowledged && signal.comment && signal.user && signal.date, 'acknowledged with cause, user and date');
  });
});
