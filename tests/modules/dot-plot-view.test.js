/**
 * Dot plot: the viewmodel in the browser (viewmodel/viewmodel.js) with the real
 * module and template, a fake stateManager with a worksheet and a fake
 * chartManager.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import mod from '../../js/modules/dot-plot/viewmodel/viewmodel.js';
import { State } from '../../js/modules/dot-plot/domain/model.js';
import { installWorksheetRevisions } from '../../js/core/worksheet-data.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { registerWidgetDirective } from '../../js/core/widget-directive.js';
import { WIDGETS } from '../../js/widgets/registry.js';
import { WIDGET_I18N } from '../widget-i18n.js';
import { withStoredWorksheetReader } from '../helpers/worksheet-reader.js';
import { CHART_COLORS } from '../../js/core/chart/chart-colors.js';

const ID = 'dot-plot';
const INST = 'dp-1';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const mounted = [];
let prepared = false;
let UI = null;

/** Text of the module with `{name}` filled in, else the key. */
function tr(key, params) {
  const v = UI?.[key];
  if (typeof v !== 'string') return key;
  return v.replace(/\{(\w+)\}/g, (_, k) => (params && k in params ? String(params[k]) : `{${k}}`));
}

async function prepare() {
  if (!prepared) {
    registerFieldDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerWidgetDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    if (!Alpine.version) Alpine.start();
    UI = await (await fetch(new URL(`../../js/modules/${ID}/resources/i18n/ui.de.json`, import.meta.url), { cache: 'no-cache' })).json();
    prepared = true;
  }
  // Other tests may leave a slim stand-in under the same key: always use the real template here.
  const html = await (await fetch(new URL(`../../${TPL_KEY}`, import.meta.url), { cache: 'no-cache' })).text();
  let tpl = document.querySelector(`template[data-tpl="${TPL_KEY}"]`);
  if (!tpl) {
    tpl = document.createElement('template');
    tpl.setAttribute('data-tpl', TPL_KEY);
    document.body.append(tpl);
  }
  tpl.innerHTML = html;
}

/** Worksheet with numeric columns `c0`, `c1`, … named "Spalte 0", … */
const sheetWith = (...cols) => ({
  sheets: [{
    id: 's1',
    state: {
      rowCount: Math.max(0, ...cols.map((v) => v.length)),
      columns: cols.map((values, i) => ({ id: `c${i}`, name: `Spalte ${i}`, type: 'numeric', values })),
    },
  }],
});
const ref = (i) => ({ instanceId: 'ws1', sheetId: 's1', columnId: `c${i}` });
const SHEET = () => {
  const s = sheetWith([10, 12, 8, 15, 25], [20, 22, 18, 25, 35]);
  s.sheets[0].state.columns.push({ id: 'g', name: 'Gruppe', type: 'text', values: ['G1', 'G1', 'G1', 'G2', 'G2'] });
  return s;
};
const gref = { instanceId: 'ws1', sheetId: 's1', columnId: 'g' };
/** Stored state. */
const stored = (over = {}) => ({
  ...new State().toJSON(),
  datasets: [{ value: ref(0), group: null, group2: null, group3: null }],
  ...over,
});

/**
 * Mounts the module with fake services; the worksheet is `ws1`.
 * @param {object|null} model stored state of the instance
 * @param {{ sheet?: any, chartEdits?: Record<string, any> }} [opts]
 */
async function mount(model, { sheet = SHEET(), chartEdits = {} } = {}) {
  await prepare();
  while (mounted.length) {
    const old = mounted.pop();
    Alpine.destroyTree(old);
    old.remove();
  }
  const states = { [INST]: model, ws1: sheet };
  const handlers = [];
  const bus = {
    on: (n, fn) => handlers.push([n, fn]),
    off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
    emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
  };
  installWorksheetRevisions(bus);
  /** @type {any[]} */
  const charts = [];
  const chartManager = {
    // Like the real manager: the chart carries its configuration.
    create: async (el, type, config) => { const c = { el, type, config: { ...config } }; charts.push(c); return c; },
    update: (chart, config) => { Object.assign(chart.config, config); },
    destroy: () => {},
  };
  const context = {
    instanceId: INST,
    instances: { list: () => [], read: async () => ({}), interact: async () => ({ ok: false, results: [] }) },
    stateManager: withStoredWorksheetReader({
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, s) => { states[id] = s; },
      getProjectCycle: () => 'dmaic',
      get: (path) => (path === 'phases' ? { data: [{ instanceId: 'ws1', moduleId: 'worksheet' }] } : undefined),
      getChartEdits: (inst, key) => chartEdits[inst]?.[key] ?? null,
      setChartEdit: (inst, key, k, v) => {
        const e = chartEdits[inst]?.[key];
        if (!e) return;
        if (v === null) delete e[k]; else e[k] = v;
      },
    }),
    i18n: { t: (k) => k, tf: () => tr, getLanguage: () => 'de' },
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
  await settle();
  return {
    states, charts, container, chartEdits,
    vm: () => Alpine.$data(container.querySelector('[x-data]')),
    /** The configuration the chart shows last. */
    shown: () => charts.at(-1)?.config ?? null,
  };
}

/** Dataset row. */
const row = (v, group = null) => ({ value: v === null ? null : ref(v), group, group2: null, group3: null });

suite('dot-plot: viewmodel in the browser', () => {
  test('one row: chart configuration, no message, placeholder hidden', async () => {
    const h = await mount(stored());
    const vm = h.vm();
    assertDeepEqual(JSON.parse(JSON.stringify(vm.dotPlot)), {
      title: tr('chartTitle'), xLabel: tr('xLabel'), yLabel: '', showLegend: false,
      groups: [{ name: 'Spalte 0', values: [10, 12, 8, 15, 25] }],
    });
    assertEqual(vm.errorText, '');
    assertDeepEqual(h.charts.map((c) => c.type), ['dot-plot']);
    assertEqual(h.container.querySelector('[data-ref="placeholder"]').style.display, 'none');
  });

  test('group column and second row: three groups in order', async () => {
    const h = await mount(stored({ datasets: [row(0, gref), row(1)] }));
    assertDeepEqual(h.vm().dotPlot.groups.map((g) => g.name), ['Spalte 0 — G1', 'Spalte 0 — G2', 'Spalte 1']);
  });

  test('nothing chosen: placeholder with text, no message, no chart', async () => {
    const h = await mount(stored({ datasets: [row(null)] }));
    const ph = h.container.querySelector('[data-ref="placeholder"]');
    assertTrue(ph.style.display !== 'none', 'placeholder');
    assertEqual(ph.textContent.trim(), tr('placeholderText'));
    assertEqual(h.vm().errorText, '');
    assertEqual(h.container.querySelector('[data-ref="plot"]'), null);
  });

  test('a row without numbers is named, the others stay with their colours', async () => {
    const h = await mount(stored({ datasets: [row(0), row(1)] }), { sheet: sheetWith(['x', null], [1, 2, 3]) });
    const vm = h.vm();
    assertEqual(vm.errorText, tr('errTooFew', { names: 'Spalte 0' }));
    assertEqual(h.container.querySelector('[data-ref="error-box"]').textContent, vm.errorText);
    assertEqual(h.shown().groups[0].visible, false);
    assertDeepEqual(vm.statsRows.map((r) => [r.name, r.color]), [['Spalte 1', CHART_COLORS[1]]]);
  });

  test('deleted source column: message, no chart, the reference stays', async () => {
    const sheet = SHEET();
    sheet.sheets[0].state.columns.splice(0, 1);
    const h = await mount(stored(), { sheet });
    const vm = h.vm();
    assertDeepEqual(JSON.parse(JSON.stringify(vm.model.datasets[0].value)), ref(0));
    assertEqual(vm.hasSeries, false);
    assertDeepEqual([...vm.statsRows], []);
    assertEqual(vm.errorText, tr('errTooFew', { names: '?' }));
  });

  test('bin width and row colour from the chart settings reach chart and table', async () => {
    const h = await mount(stored({ datasets: [{ id: 'r1', ...row(0) }, { id: 'r2', ...row(1) }] }));
    const vm = h.vm();
    vm.model.chart = { binWidth: 5, series: [{ key: 'r2', name: 'x', color: '#123456' }] };
    await settle();
    assertEqual(h.shown().binWidth, 5);
    assertDeepEqual(vm.statsRows.map((r) => r.color), [CHART_COLORS[0], '#123456']);
  });

  test('the statistics switch hides the table', async () => {
    const h = await mount(stored({ showStats: false }));
    assertEqual(h.container.querySelector('[data-ref="stats-panel"]').style.display, 'none');
  });
});
