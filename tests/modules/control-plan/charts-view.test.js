/**
 * Control plan: viewmodel/charts.js in the browser with the real module and
 * the real template, `ctx.instances` as a fake. Checks: reading on mount, two
 * rows on one chart show the same open count, `data:changed` of a chart reads
 * again (other paths do not), a removed chart gives the status "missing", a
 * chart without a result gives "no data", an older read finishing last is
 * ignored, the log lines and the pick list that links and clears a chart.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, fakeChartManager } from '../../test-utils.js';
import Alpine from '../../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../../js/core/command-directives.js';
import { registerFieldDirective } from '../../../js/core/field-directive.js';
import { registerWidgetDirective } from '../../../js/core/widget-directive.js';
import { WIDGETS } from '../../../js/widgets/registry.js';
import { WIDGET_I18N } from '../../widget-i18n.js';
import mod from '../../../js/modules/control-plan/viewmodel/viewmodel.js';

const ID = 'control-plan';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
/** Waits until `ok()` holds; at most two seconds. @param {() => boolean} ok */
async function until(ok) {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
}
/** @type {HTMLElement[]} */
const mounted = [];
let prepared = false;
const plain = (v) => JSON.parse(JSON.stringify(v));

async function prepare() {
  if (!prepared) {
    registerCommandDirectives(Alpine);
    registerFieldDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerWidgetDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    if (!Alpine.version) Alpine.start();
    prepared = true;
  }
  if (document.querySelector(`template[data-tpl="${TPL_KEY}"]`)?.content.childElementCount) return;
  const html = await (await fetch(new URL(`../../../${TPL_KEY}`, import.meta.url), { cache: 'no-cache' })).text();
  let tpl = document.querySelector(`template[data-tpl="${TPL_KEY}"]`);
  if (!tpl) {
    tpl = document.createElement('template');
    tpl.setAttribute('data-tpl', TPL_KEY);
    document.body.append(tpl);
  }
  tpl.innerHTML = html;
}

function unmountAll() {
  while (mounted.length) {
    const old = mounted.pop();
    Alpine.destroyTree(old);
    old.remove();
  }
}

const row = (id, chartInstanceId) => ({
  id, characteristic: id, kind: '', specialChar: '', lsl: null, target: null, usl: null,
  method: '', sampleSize: '', frequency: '', measuredBy: '', chartedBy: '', decisionRule: '',
  steps: [], chartInstanceId, fmea: null,
});
const entry = (index, o = {}) => ({ index, rules: [1], comment: '', date: '', user: '', excluded: false, acknowledged: false, ...o });

/**
 * Mount a plan with rows `r1`, `r2` on chart `c1` and `r3` on `gone`.
 * @param {{ rows?: object[] }} [opts]
 */
async function mount({ rows = [row('r1', 'c1'), row('r2', 'c1'), row('r3', 'gone')] } = {}) {
  await prepare();
  unmountAll();
  /** @type {Record<string, any>} */
  const reads = {
    c1: { result: {}, signalLog: [entry(2), entry(5, { acknowledged: true, comment: 'Tool changed', date: '2026-12-01', user: 'Max' }), entry(7)] },
    c2: { result: null, signalLog: [] },
  };
  let infos = [
    { instanceId: 'c1', moduleId: 'control-chart', phase: 'control', title: 'Diameter' },
    { instanceId: 'c2', moduleId: 'attribute-control-chart', phase: 'control', title: '' },
  ];
  /** @type {string[]} */ const readIds = [];
  const gate = { held: /** @type {Array<() => void>|null} */ (null) };
  const states = { cp: { _schema: { name: ID, version: '1.0' }, rows } };
  const handlers = [];
  const context = {
    instanceId: 'cp',
    instances: {
      list: ({ modules } = {}) => infos.filter((i) => !modules || modules.includes(i.moduleId)),
      read: (id) => {
        readIds.push(id);
        const value = plain(reads[id]);
        if (gate.held) return new Promise((resolve) => gate.held.push(() => resolve(value)));
        return Promise.resolve(value);
      },
      readSync: () => ({}),
      interact: async () => ({ ok: false, results: [] }),
    },
    stateManager: {
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, s) => { states[id] = s; },
      getProjectCycle: () => 'dmaic',
      get: () => undefined,
      getChartEdits: () => null,
      setChartEdit: () => {},
    },
    i18n: { t: (k) => k, tf: () => (k, p) => (p ? `${k}:${p.count}` : k), getLanguage: () => 'de' },
    eventBus: {
      on: (n, fn) => handlers.push([n, fn]),
      off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
      emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
    },
    chartManager: fakeChartManager(),
    notify: () => {},
    dialog: { confirm: async () => true, show: () => ({ close() {}, setTitle() {} }) },
    theme: 'light',
    language: 'de',
  };
  const container = document.createElement('div');
  container.style.width = '1280px';
  document.body.append(container);
  mounted.push(container);
  const inst = { ...mod };
  await inst.init(container, context);
  await settle();
  const vm = () => Alpine.$data(container.querySelector('[x-data]'));
  await until(() => vm().state.loaded === true);
  const q = (sel) => container.querySelector(sel);
  const qa = (sel) => [...container.querySelectorAll(sel)];
  const group = (id) => q(`[data-row-id="${id}"]`);
  const badge = (id) => group(id).querySelector('[data-ref="open-badge"]');
  const shown = (el) => el !== null && el.style.display !== 'none';
  return {
    inst, vm, q, qa, group, badge, shown, reads, readIds, gate, handlers, context, states,
    setInfos: (v) => { infos = v; },
    saved: () => plain(states.cp),
    click: async (el) => { el.click(); await settle(); },
  };
}

suite('control-plan: live link to the charts', () => {
  test('reads every chart on mount; two rows on one chart show the same open count', async () => {
    const h = await mount();
    assertDeepEqual(h.readIds, ['c1', 'c2']);
    await until(() => h.shown(h.badge('r1')));
    assertEqual(h.badge('r1').textContent, 'openSignals:2');
    assertEqual(h.badge('r2').textContent, 'openSignals:2');
    assertTrue(h.badge('r1').classList.contains('badge--error'), 'open signals are red');
    assertEqual(h.group('r1').querySelector('[data-ref="chart-name"]').textContent, 'Diameter');
    unmountAll();
  });

  test('log: open signals first, then acknowledged with date, user and comment', async () => {
    const h = await mount();
    await until(() => h.group('r1').querySelectorAll('.control-plan__log-line').length === 3);
    const lines = [...h.group('r1').querySelectorAll('.control-plan__log-line')]
      .map((tr) => [...tr.children].slice(0, 6).map((td) => td.textContent));
    assertDeepEqual(lines, [
      ['3', 'signalOpen', '1', '', '', ''],
      ['8', 'signalOpen', '1', '', '', ''],
      ['6', 'signalAcknowledged', '1', '01.12.2026', 'Max', 'Tool changed'],
    ]);
    unmountAll();
  });

  test('data:changed of a chart reads again, other paths and unrelated modules do not', async () => {
    const h = await mount();
    const n = h.readIds.length;
    h.context.eventBus.emit('data:changed', 'module:cp');
    h.context.eventBus.emit('data:changed', 'chartEdits');
    h.context.eventBus.emit('module:added', { moduleId: 'sipoc' });
    await settle();
    assertEqual(h.readIds.length, n, 'no re-read');
    h.reads.c1.signalLog = [entry(2)];
    h.context.eventBus.emit('data:changed', 'module:c1');
    await until(() => h.badge('r1').textContent === 'openSignals:1');
    assertEqual(h.badge('r2').textContent, 'openSignals:1');
    h.context.eventBus.emit('module:added', { moduleId: 'control-chart' });
    await settle();
    assertTrue(h.readIds.length > n + 2, 'module:added reads again');
    unmountAll();
  });

  test('a link to a chart that is gone shows "missing" and stays; a removed chart turns "missing"', async () => {
    const h = await mount();
    assertTrue(h.shown(h.group('r3').querySelector('[data-ref="chart-missing"]')));
    assertTrue(!h.shown(h.badge('r3')), 'no count');
    assertEqual(h.saved().rows[2].chartInstanceId, 'gone');
    assertTrue(!h.shown(h.group('r1').querySelector('[data-ref="chart-missing"]')));
    h.setInfos([{ instanceId: 'c2', moduleId: 'attribute-control-chart', phase: 'control', title: '' }]);
    h.context.eventBus.emit('module:removed', { moduleId: 'control-chart' });
    await until(() => h.shown(h.group('r1').querySelector('[data-ref="chart-missing"]')));
    assertTrue(!h.shown(h.badge('r1')));
    assertEqual(h.saved().rows[0].chartInstanceId, 'c1', 'the link stays until cleared');
    unmountAll();
  });

  test('a chart without a result shows a note and no count; an unlinked row shows nothing', async () => {
    const h = await mount({ rows: [row('r1', 'c2'), row('r2', null)] });
    await until(() => h.shown(h.group('r1').querySelector('[data-ref="chart-nodata"]')));
    assertTrue(h.shown(h.group('r1').querySelector('[data-ref="chart-nodata"]')));
    assertTrue(!h.shown(h.badge('r1')));
    assertTrue(!h.shown(h.group('r2').querySelector('[data-ref="chart-nodata"]')));
    assertTrue(!h.shown(h.group('r2').querySelector('[data-ref="chart-missing"]')));
    assertEqual(h.group('r1').querySelector('[data-ref="chart-name"]').textContent, 'chartAttribute');
    unmountAll();
  });

  test('an older read finishing last does not overwrite a newer one', async () => {
    const h = await mount();
    h.gate.held = [];
    h.reads.c1.signalLog = [entry(1), entry(2), entry(3)];
    h.context.eventBus.emit('data:changed', 'module:c1');
    const older = [...h.gate.held];
    h.gate.held = [];
    h.reads.c1.signalLog = [entry(9)];
    h.context.eventBus.emit('data:changed', 'module:c1');
    const newer = [...h.gate.held];
    h.gate.held = null;
    newer.forEach((f) => f());
    await until(() => h.badge('r1').textContent === 'openSignals:1');
    older.forEach((f) => f());
    await settle();
    assertEqual(h.badge('r1').textContent, 'openSignals:1');
    unmountAll();
  });

  test('worksheet:dataChanged reads the charts again; destroy unsubscribes', async () => {
    const h = await mount();
    h.reads.c1.signalLog = [entry(1), entry(2), entry(3), entry(4)];
    h.context.eventBus.emit('worksheet:dataChanged', { instanceId: 'w1' });
    await until(() => h.badge('r1').textContent === 'openSignals:4');
    assertEqual(h.badge('r1').textContent, 'openSignals:4');
    unmountAll();
  });

  test('pick list: links a chart, clears the link, lists all charts', async () => {
    const h = await mount({ rows: [row('r1', null)] });
    const picks = () => h.group('r1').querySelectorAll('[data-action="link-chart"]');
    assertDeepEqual([...picks()].map((b) => b.textContent), ['Diameter', 'chartAttribute']);
    await h.click(picks()[0]);
    await until(() => h.saved().rows[0].chartInstanceId === 'c1');
    await until(() => h.shown(h.badge('r1')));
    assertEqual(h.badge('r1').textContent, 'openSignals:2');
    await h.click(h.group('r1').querySelector('[data-action="unlink-chart"]'));
    await until(() => h.saved().rows[0].chartInstanceId === null);
    assertEqual(h.saved().rows[0].chartInstanceId, null);
    unmountAll();
  });

  test('log table export: one line per signal of all rows, raw point numbers and ISO dates', async () => {
    const h = await mount();
    await until(() => h.vm().hasAnyLog);
    const d = h.vm().logTableExport();
    assertEqual(d.columns.length, 7);
    assertEqual(d.rows.length, 6, 'three signals on each of the two rows with a chart');
    assertDeepEqual(d.rows[0], ['r1', 3, 'signalOpen', '1', '', '', '']);
    assertDeepEqual(d.rows[2], ['r1', 6, 'signalAcknowledged', '1', '2026-12-01', 'Max', 'Tool changed']);
    await until(() => h.qa('.control-plan__log-all-line').length === 6);
    unmountAll();
  });

  test('charts without numbered rules: the check stands in the rules column and the export; untitled charts by type', async () => {
    const h = await mount({ rows: [row('r1', 'c1'), row('r2', 'c2')] });
    h.setInfos([
      { instanceId: 'c1', moduleId: 'time-weighted-chart', phase: 'control', title: '' },
      { instanceId: 'c2', moduleId: 'transformed-imr-chart', phase: 'control', title: '' },
    ]);
    h.reads.c1 = { result: {}, signalLog: [entry(4, { rules: [], signal: 'EWMA: outside', row: 'row-5' })] };
    h.reads.c2 = { signalLog: null };
    h.vm().reloadCharts();
    await until(() => h.group('r1').querySelectorAll('.control-plan__log-line').length === 1);
    assertEqual(h.group('r1').querySelector('.control-plan__log-line').children[2].textContent, 'EWMA: outside');
    assertEqual(h.vm().logTableExport().rows[0][3], 'EWMA: outside');
    assertDeepEqual(h.vm().chartOptions.map((o) => o.label), ['chartTimeWeighted', 'chartTransformed']);
    assertTrue(h.vm().chartNoData(h.vm().model.rows[1]), 'no result yet');
    h.reads.c2 = { signalLog: [] };
    h.vm().reloadCharts();
    await until(() => h.vm().chartOk(h.vm().model.rows[1]));
    assertEqual(h.badge('r2').textContent, 'openSignals:0');
    unmountAll();
  });

  test('unmounting detaches the listeners', async () => {
    const h = await mount();
    unmountAll();
    await settle();
    assertEqual(h.handlers.length, 0);
  });
});
