/**
 * D.Mike — ChartManager.editorKeys(type): the editor key list per chart type.
 * DOM-free half of chart-manager-errors.test.js (the error placeholders need a
 * document and stay in the browser bridge).
 */
import { suite, test, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { LABEL_EDIT_KEYS } from '../../../js/core/chart/instance-chart-manager.js';
import ChartManager from '../../../js/core/chart/chart-manager.js';

const eventBus = { on() {} };
const i18n = { language: 'de', t: (key) => key };

function makeManager(loadType) {
  const manager = new ChartManager(eventBus, i18n);
  manager._loadType = loadType;
  return manager;
}

suite('ChartManager — editorKeys(type)', () => {
  test('returns the chart class list for a known type', async () => {
    const manager = new ChartManager(eventBus, i18n);
    const keys = await manager.editorKeys('pie');
    assertTrue(keys.includes('labelMode'), 'pie key');
    assertTrue(keys.includes('innerRadius'), 'pie key');
  });
  test('pareto lists its cumulative-marker settings', async () => {
    const manager = new ChartManager(eventBus, i18n);
    const keys = await manager.editorKeys('pareto');
    for (const k of ['cumDotSymbol', 'cumDotSize', 'cumDotFill', 'cumDotStroke', 'cumDotStrokeWidth']) {
      assertTrue(keys.includes(k), k);
    }
  });
  test('falls back to LABEL_EDIT_KEYS for an unknown type', async () => {
    const manager = new ChartManager(eventBus, i18n);
    const keys = await manager.editorKeys('no-such-type');
    assertDeepEqual(keys, LABEL_EDIT_KEYS);
  });
  test('falls back to LABEL_EDIT_KEYS when the class has no list', async () => {
    const manager = makeManager(async () => class {});
    assertDeepEqual(await manager.editorKeys('x'), LABEL_EDIT_KEYS);
  });
});
