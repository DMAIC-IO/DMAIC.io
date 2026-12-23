/**
 * Control plan: the shipped example. The plan part loads strictly without
 * repair once its row is linked to the chart; the chart part loads in the
 * control-chart model with the column on the provisioned worksheet; the
 * example reuses the worksheet and chart state of `control-chart-imr-shift`.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { setModelName } from '../../../js/core/model.js';
import { State } from '../../../js/modules/control-plan/domain/model.js';
import { State as ChartState } from '../../../js/modules/control-chart/domain/model.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { exampleChartState, examplePlanState, CHART_PLACEHOLDER } from '../../../js/modules/control-plan/domain/example.js';

setModelName(State, 'control-plan');

const BASE = '../../../js/modules/control-plan/resources/examples/';
const plain = (v) => JSON.parse(JSON.stringify(v));

/** @param {string} relPath */
async function fetchJson(relPath) {
  const res = await fetch(new URL(relPath, import.meta.url), { cache: 'no-cache' });
  assertTrue(res.ok, `could not fetch ${relPath}: HTTP ${res.status}`);
  return res.json();
}

suite('control-plan: example', () => {
  test('catalog lists the two project examples', async () => {
    const cat = await fetchJson(`${BASE}examples.json`);
    assertDeepEqual(cat.examples.map((e) => [e.id, e.file]), [
      ['control-plan-imr-shift', 'projects/control-plan-imr-shift.json'],
      ['control-plan-pizza-lieferzeit', 'projects/control-plan-pizza-lieferzeit.json'],
    ]);
  });

  test('plan loads strictly without repair, its row linked to the chart', async () => {
    const raw = await fetchJson(`${BASE}projects/control-plan-imr-shift.json`);
    assertEqual(raw.plan.rows.length, 2);
    assertEqual(raw.plan.rows[0].chartInstanceId, CHART_PLACEHOLDER);
    assertEqual(raw.plan.rows[1].chartInstanceId, null, 'second row stays without a chart');
    const data = examplePlanState(raw, 'chart-1');
    State.fromJSON(plain(data));
    const repairs = [];
    const m = State.fromJSON(plain(data), { repair: true, onRepair: (f) => repairs.push(f) });
    assertEqual(repairs.length, 0, repairs.join());
    assertTrue(m.hasContent());
    assertEqual(m.rows[0].chartInstanceId, 'chart-1');
    assertEqual(m.rows[1].chartInstanceId, null);
    assertTrue(m.rows[0].steps.length >= 3, 'reaction steps');
    const check = m.rows[0].steps.find((s) => s.kind === 'check');
    assertTrue(check && m.rows[0].steps.some((s) => s.id === check.noTo), 'a check that branches to a step');
    assertEqual(raw.plan.rows[0].chartInstanceId, CHART_PLACEHOLDER, 'payload unchanged');
  });

  test('both examples store the plan in the current schema version', async () => {
    for (const id of ['control-plan-imr-shift', 'control-plan-pizza-lieferzeit']) {
      const raw = await fetchJson(`${BASE}projects/${id}.json`);
      assertEqual(raw.plan._schema?.version, State.schema.version, id);
      State.fromJSON(plain(examplePlanState(raw, 'chart-1')));
    }
  });

  test('chart part: control-chart-imr-shift on the provisioned worksheet', async () => {
    const raw = await fetchJson(`${BASE}projects/control-plan-imr-shift.json`);
    const original = await fetchJson('../../../js/modules/control-chart/resources/examples/projects/control-chart-imr-shift.json');
    const { sourceWorksheetFile, ...originalChart } = original;
    assertEqual(raw.sourceWorksheetFile, sourceWorksheetFile);
    const { annotations, annotationColumn, _schema, ...chartRest } = raw.chart;
    const { annotations: _a, _schema: _s, ...originalRest } = originalChart;
    assertEqual(_schema.version, ChartState.version ?? '1.3', 'current control-chart version');
    assertEqual(JSON.stringify(chartRest), JSON.stringify(originalRest));
    assertEqual(annotationColumn.instanceId, '__source__');
    assertTrue(Object.keys(annotations).length >= 2, 'annotated points');
    const chart = exampleChartState(raw, 'ws-1');
    assertEqual(chart.columnRef.instanceId, 'ws-1');
    assertEqual(chart.exampleWorksheetId, 'ws-1');
    assertEqual(chart.annotationColumn.instanceId, 'ws-1', 'annotations stay with the charted column');
    assertEqual(raw.chart.annotationColumn.instanceId, '__source__', 'payload unchanged');
    assertEqual(raw.chart.columnRef.instanceId, '__source__', 'payload unchanged');
    const repairs = [];
    ChartState.fromJSON(plain(chart), { repair: true, onRepair: (f) => repairs.push(f) });
    assertEqual(repairs.length, 0, repairs.join());
  });

  test('signal log shows acknowledged, excluded and open signals', async () => {
    const raw = await fetchJson(`${BASE}projects/control-plan-imr-shift.json`);
    const ws = await fetchJson('../../../examples/shared/worksheets/spc-imr-shift.json');
    const values = ws.sheets[0].state.columns[0].values;
    const state = exampleChartState(raw, 'ws-1');
    const chart = ChartState.fromJSON(plain(state));
    const src = sheetSource({ [state.columnRef.columnId]: values }, { instanceId: 'ws-1', sheetId: state.columnRef.sheetId });
    const log = evaluateDerived(chart, src, ['signalLog'], (k) => k).signalLog;
    assertTrue(log.some((e) => e.acknowledged && e.date && e.user && e.comment), 'acknowledged with date and user');
    assertTrue(log.some((e) => e.excluded), 'one excluded point');
    assertTrue(log.some((e) => !e.acknowledged), 'open signals remain');
  });
});
