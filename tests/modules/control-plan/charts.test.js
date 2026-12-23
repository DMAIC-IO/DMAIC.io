/**
 * Tests for modules/control-plan/domain/charts.js: the linkable chart modules,
 * checked against the real models (what the plan reads and calls exists), and
 * when a read counts as "no result".
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { CHART_MODULES, isChartModule, chartTypeKey, signalFields, signalsOfRead } from '../../../js/modules/control-plan/domain/charts.js';
import descriptor from '../../../js/modules/control-plan/module.js';

const entry = { index: 2, rules: [], signal: 'EWMA', comment: '', date: '', user: '', excluded: false, acknowledged: false };

suite('control-plan: linkable charts', () => {
  test('every chart is declared in uses, keeps a signal log and takes annotations', async () => {
    assertEqual(CHART_MODULES.length, 7);
    for (const id of CHART_MODULES) {
      assertTrue(descriptor.uses.includes(id), `${id} in uses`);
      const { State } = await import(`../../../js/modules/${id}/domain/model.js`);
      assertTrue('annotate' in State.schema.commands, `${id}: annotate`);
      for (const f of signalFields(id)) assertTrue(f in State.schema.derived, `${id}: ${f}`);
    }
  });

  test('every chart type has a name in both languages', async () => {
    for (const lang of ['de', 'en']) {
      const ui = await (await fetch(new URL(`../../../js/modules/control-plan/resources/i18n/ui.${lang}.json`, import.meta.url))).json();
      const names = CHART_MODULES.map((id) => ui[chartTypeKey(id)]);
      assertTrue(names.every(Boolean), lang);
      assertEqual(new Set(names).size, names.length, `${lang}: distinct`);
    }
  });

  test('isChartModule', () => {
    assertEqual(isChartModule('time-weighted-chart'), true);
    for (const id of ['worksheet', '', 'toString']) assertEqual(isChartModule(id), false, id);
  });

  test('a read without a result is null, a result without signals is an empty log', () => {
    for (const read of [null, undefined, {}, { signalLog: [] }, { result: null, signalLog: [] }, { result: {} }]) {
      assertEqual(signalsOfRead('rare-event-chart', read), null, JSON.stringify(read));
    }
    assertDeepEqual(signalsOfRead('rare-event-chart', { result: {}, signalLog: [] }), []);
    assertDeepEqual(signalsOfRead('rare-event-chart', { result: {}, signalLog: [entry] }), [entry]);
  });

  test('the transformed I-MR chart says it with its log alone', () => {
    assertDeepEqual(signalFields('transformed-imr-chart'), ['signalLog']);
    assertEqual(signalsOfRead('transformed-imr-chart', { signalLog: null }), null);
    assertDeepEqual(signalsOfRead('transformed-imr-chart', { signalLog: [entry] }), [entry]);
  });
});
