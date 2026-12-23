/**
 * Attribute capability: the viewmodel in the browser with the real module, a
 * fake state manager with a worksheet and a fake chart manager.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import mod from '../../js/modules/attribute-capability/viewmodel/viewmodel.js';
import { installWorksheetRevisions } from '../../js/core/worksheet-data.js';
import { registerWidgetDirective } from '../../js/core/widget-directive.js';
import { WIDGETS } from '../../js/widgets/registry.js';
import { WIDGET_I18N } from '../widget-i18n.js';
import { withStoredWorksheetReader } from '../helpers/worksheet-reader.js';

const ID = 'attribute-capability';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;

const ref = (columnId) => ({ instanceId: 'ws1', sheetId: 's1', columnId });
const STATE = { _schema: { version: '1.0' }, countRef: ref('c0'), sizeRef: ref('c1') };

/** A worksheet with the numeric columns `c0`, `c1`, … */
const sheetWith = (...cols) => ({
  sheets: [{
    id: 's1',
    name: 'Sheet',
    state: { rowCount: Math.max(0, ...cols.map((v) => v.length)), columns: cols.map((values, i) => ({ id: `c${i}`, name: `Column ${i}`, type: 'numeric', values })) },
  }],
});

/** Phases of the fake project: one worksheet in measure. */
const PHASES = { measure: [{ instanceId: 'ws1', moduleId: 'worksheet' }] };

let widgetsRegistered = false;
const flush = () => new Promise((r) => setTimeout(r, 0));
const mounted = [];

function ensureTemplate() {
  if (!Alpine.version) Alpine.start();
  if (!widgetsRegistered) { registerWidgetDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS }); widgetsRegistered = true; }
  if (document.querySelector(`template[data-tpl="${TPL_KEY}"]`)) return;
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', TPL_KEY);
  tpl.innerHTML = '<div x-data="attributeCapability">'
    + '<p class="hint" x-text="hint"></p>'
    + '<template x-if="showCharts"><div class="plot" x-widget="control-chart" x-widget-config="controlConfig" x-widget-value="model.controlChart"></div></template>'
    + '</div>';
  document.body.append(tpl);
}

/**
 * Mounts the module with fake services.
 * @param {object} model stored state of the instance
 * @param {Record<string, any>} [sheets] module states of the worksheets
 */
async function mount(model, sheets = {}, { userName } = {}) {
  ensureTemplate();
  while (mounted.length) mounted.pop().remove();
  const states = { 'cap-1': model, ...sheets };
  const handlers = [];
  const bus = {
    on: (name, fn) => handlers.push([name, fn]),
    off: (name, fn) => { const i = handlers.findIndex(([n, f]) => n === name && f === fn); if (i >= 0) handlers.splice(i, 1); },
    emit: (name, payload) => { for (const [n, f] of [...handlers]) if (n === name) f(payload); },
  };
  installWorksheetRevisions(bus);
  const chartCalls = [];
  const chartManager = {
    // Like the real manager: the chart carries its configuration (the widget reads `chart.config`).
    create: async (el, type, config) => { chartCalls.push(['create', type, config]); return { el, type, config: { ...config } }; },
    update: (chart, config) => { chartCalls.push(['update', chart.type, config]); Object.assign(chart.config, config); },
    destroy: () => {},
  };
  const context = {
    instanceId: 'cap-1',
    stateManager: withStoredWorksheetReader({
      getModuleState: (id) => states[id] ?? null,
      setModuleState: () => {},
      getProjectCycle: () => 'dmaic',
      get: (path) => {
        if (path === 'settings.userName') return userName;
        if (path === 'phases') return PHASES;
        const m = /^phases\.(.+)$/.exec(path);
        return m ? PHASES[m[1]] ?? [] : undefined;
      },
    }),
    i18n: {
      t: (k) => k,
      tf: () => (k) => k,
      getLanguage: () => 'de',
    },
    eventBus: bus,
    chartManager,
    notify: () => {},
    dialog: { confirm: async () => true },
    theme: 'light',
    language: 'de',
  };
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container);
  await mod.init(container, context);
  await flush();
  return {
    states, bus, chartCalls, container,
    vm: () => Alpine.$data(container.querySelector('[x-data]')),
  };
}

suite('attribute-capability: viewmodel in the browser', () => {
  test('columns give the figures and the charts', async () => {
    const { vm, chartCalls } = await mount(STATE, { ws1: sheetWith([5, 6, 4], [100, 110, 90]) });
    assertDeepEqual(vm().cards.map((c) => c.key), ['rate', 'ppm', 'yield', 'z']);
    assertEqual(vm().cards[0].value, '5 %');
    assertTrue(vm().showCharts);
    assertEqual(chartCalls[0][1], 'control-chart');
  });

  test('a deleted column gives a message and no chart', async () => {
    const { vm, states, bus, container } = await mount(STATE, { ws1: sheetWith([5, 6, 4], [100, 110, 90]) });
    states.ws1 = sheetWith([5, 6, 4]);
    bus.emit('worksheet:dataChanged', { instanceId: 'ws1' });
    await flush();
    assertEqual(vm().result, null);
    assertTrue(vm().hint.endsWith('columnMissing'), vm().hint);
    assertEqual(container.querySelector('.plot'), null);
  });

  test('switching the kind and back restores the figures', async () => {
    const { vm } = await mount(STATE, { ws1: sheetWith([5, 6, 4], [100, 110, 90]) });
    const before = JSON.stringify(vm().cards);
    vm().model.kind = 'defects';
    await flush();
    assertTrue(JSON.stringify(vm().cards) !== before);
    vm().model.kind = 'defectives';
    await flush();
    assertEqual(JSON.stringify(vm().cards), before);
  });

  test('nothing chosen is an invitation, not a warning', async () => {
    const { vm } = await mount({ _schema: { version: '1.0' } }, {});
    assertEqual(vm().hintClass, 'attr-cap__message--hint');
    assertDeepEqual(vm().cards, []);
  });
});
