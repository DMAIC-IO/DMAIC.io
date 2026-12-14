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
  test('catalog lists the one project example', async () => {
    const cat = await fetchJson(`${BASE}examples.json`);
    assertDeepEqual(cat.examples.map((e) => [e.id, e.file]), [['control-plan-imr-shift', 'projects/control-plan-imr-shift.json']]);
  });

  test('plan loads strictly without repair, its row linked to the chart', async () => {
    const raw = await fetchJson(`${BASE}projects/control-plan-imr-shift.json`);
    assertEqual(raw.plan.rows.length, 1);
    assertEqual(raw.plan.rows[0].chartInstanceId, CHART_PLACEHOLDER);
    const data = examplePlanState(raw, 'chart-1');
    State.fromJSON(plain(data));
    const repairs = [];
    const m = State.fromJSON(plain(data), { repair: true, onRepair: (f) => repairs.push(f) });
    assertEqual(repairs.length, 0, repairs.join());
    assertTrue(m.hasContent());
    assertEqual(m.rows[0].chartInstanceId, 'chart-1');
    assertTrue(m.rows[0].steps.length >= 3, 'reaction steps');
    assertEqual(raw.plan.rows[0].chartInstanceId, CHART_PLACEHOLDER, 'payload unchanged');
  });

  test('chart part: control-chart-imr-shift on the provisioned worksheet', async () => {
    const raw = await fetchJson(`${BASE}projects/control-plan-imr-shift.json`);
    const original = await fetchJson('../../../js/modules/control-chart/resources/examples/projects/control-chart-imr-shift.json');
    const { sourceWorksheetFile, ...originalChart } = original;
    assertEqual(raw.sourceWorksheetFile, sourceWorksheetFile);
    assertEqual(JSON.stringify(raw.chart), JSON.stringify(originalChart));
    const chart = exampleChartState(raw, 'ws-1');
    assertEqual(chart.columnRef.instanceId, 'ws-1');
    assertEqual(chart.exampleWorksheetId, 'ws-1');
    assertEqual(raw.chart.columnRef.instanceId, '__source__', 'payload unchanged');
    const repairs = [];
    ChartState.fromJSON(plain(chart), { repair: true, onRepair: (f) => repairs.push(f) });
    assertEqual(repairs.length, 0, repairs.join());
  });
});
