/**
 * Control plan: acknowledging a signal from the plan (viewmodel command
 * `acknowledge`). The plan sends one `instance.call` `annotate` stack to the
 * chart without waiting, reads again afterwards and reports a refusal
 * translated. Real module and template, `ctx.instances` as a fake.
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
  /** @type {any[]} */ const stacks = [];
  /** @type {any} */ let stackResult = { ok: true, results: [] };
  /** @type {any[]} */ const notes = [];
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
      interact: (stack, opts) => {
        stacks.push([stack, opts]);
        return Promise.resolve(stackResult);
      },
    },
    stateManager: {
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, s) => { states[id] = s; },
      getProjectCycle: () => 'dmaic',
      get: (k) => (k === 'settings.userName' ? 'Anna' : undefined),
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
    notify: (...a) => { notes.push(a); },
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
    stacks, notes, setResult: (r) => { stackResult = r; },
    setInfos: (v) => { infos = v; },
    saved: () => plain(states.cp),
    click: async (el) => { el.click(); await settle(); },
  };
}

const ack = (rowId, extra = {}) => ({ rowId, index: 2, comment: 'Nozzle cleaned', date: '2026-12-14', user: 'Anna', ...extra });

suite('control-plan: acknowledge a signal', () => {
  test('sends one annotate stack to the chart, quiet, exactly this shape', async () => {
    const h = await mount();
    h.vm().acknowledge(ack('r1'));
    await until(() => h.stacks.length > 0);
    assertEqual(h.stacks.length, 1);
    assertDeepEqual(h.stacks[0][0], [{
      op: 'instance.call', module: 'control-chart', instance: 'c1', method: 'annotate',
      args: [{ index: 2, comment: 'Nozzle cleaned', date: '2026-12-14', user: 'Anna' }],
    }]);
    assertDeepEqual(h.stacks[0][1], { quiet: true });
    unmountAll();
  });

  test('passes the worksheet row of the point the chart reports, so the annotation follows its row', async () => {
    const h = await mount();
    h.reads.c1 = { result: {}, signalLog: [entry(2, { row: 'row-7' })] };
    h.vm().acknowledge(ack('r1'));
    await until(() => h.stacks.length > 0);
    assertDeepEqual(h.stacks[0][0][0].args, [{ index: 2, comment: 'Nozzle cleaned', date: '2026-12-14', user: 'Anna', row: 'row-7' }]);
    unmountAll();
  });

  test('the comment is sent trimmed', async () => {
    const h = await mount();
    h.vm().acknowledge(ack('r1', { comment: '  Nozzle cleaned \n' }));
    await until(() => h.stacks.length > 0);
    assertEqual(h.stacks[0][0][0].args[0].comment, 'Nozzle cleaned');
    unmountAll();
  });

  test('uses the chart module of the row (attribute chart)', async () => {
    const h = await mount({ rows: [row('r1', 'c2')] });
    h.reads.c2 = { result: {}, signalLog: [entry(2)] };
    h.context.eventBus.emit('data:changed', 'module:c2');
    await until(() => h.vm().rowView(h.vm().model.rows[0]).openCount === 1);
    h.vm().acknowledge(ack('r1'));
    await until(() => h.stacks.length > 0);
    assertEqual(h.stacks[0][0][0].module, 'attribute-control-chart');
    assertEqual(h.stacks[0][0][0].instance, 'c2');
    unmountAll();
  });

  test('empty user and date are sent as empty strings; excluded is never sent', async () => {
    const h = await mount();
    h.vm().acknowledge(ack('r1', { date: '', user: '' }));
    await until(() => h.stacks.length > 0);
    const args = h.stacks[0][0][0].args[0];
    assertEqual(args.date, '');
    assertEqual(args.user, '');
    assertTrue(!Object.hasOwn(args, 'excluded'), 'no excluded');
    unmountAll();
  });

  test('a blank comment is rejected with param comment, nothing sent', async () => {
    const h = await mount();
    let err = null;
    try { h.vm().acknowledge(ack('r1', { comment: '   ' })); } catch (e) { err = e; }
    assertEqual(err?.param, 'comment');
    assertEqual(h.stacks.length, 0);
    unmountAll();
  });

  test('an index that is not an open signal of the row is rejected with param index', async () => {
    const h = await mount();
    for (const index of [3, 5]) { // 3: no signal; 5: already acknowledged
      let err = null;
      try { h.vm().acknowledge(ack('r1', { index })); } catch (e) { err = e; }
      assertEqual(err?.param, 'index');
    }
    assertEqual(h.stacks.length, 0);
    unmountAll();
  });

  test('a row without a readable chart rejects the index', async () => {
    const h = await mount();
    let err = null;
    try { h.vm().acknowledge(ack('r3')); } catch (e) { err = e; }
    assertEqual(err?.param, 'index');
    assertEqual(h.stacks.length, 0);
    unmountAll();
  });

  test('reads again after the write; a refusal is reported translated', async () => {
    const h = await mount();
    const warn = console.warn;
    console.warn = () => {};
    try {
      h.setResult({ ok: false, results: [] });
      const n = h.readIds.length;
      h.vm().acknowledge(ack('r1'));
      await until(() => h.notes.length > 0 && h.readIds.length >= n + 2);
      assertDeepEqual(h.notes[0], ['acknowledgeFailed', 'error']);
      assertTrue(h.readIds.length >= n + 2, 'read again');
    } finally {
      console.warn = warn;
    }
    unmountAll();
  });

  test('re-reads the chart first: a point that is no longer open sends nothing and reports it', async () => {
    const h = await mount();
    h.reads.c1.signalLog = [entry(7)]; // index 2 vanished since the plan last read
    h.vm().acknowledge(ack('r1')); // the plan's list is stale and still accepts it
    await until(() => h.notes.length > 0);
    assertDeepEqual(h.notes[0], ['signalNotOpenAnymore', 'error']);
    assertEqual(h.stacks.length, 0);
    await until(() => h.badge('r1').textContent === 'openSignals:1');
    unmountAll();
  });

  test('current() prefills the date with today and the user name from the settings', async () => {
    const h = await mount();
    const def = h.vm()._ui.vmCommands.acknowledge;
    const cur = def.current.call(h.vm(), { rowId: 'r1', index: 2 });
    assertEqual(cur.user, 'Anna');
    assertTrue(/^\d{4}-\d{2}-\d{2}$/.test(cur.date), 'ISO date');
    assertEqual(cur.comment, '');
    unmountAll();
  });

  test('open lines have an acknowledge button, acknowledged lines do not', async () => {
    const h = await mount();
    await until(() => h.group('r1').querySelectorAll('.control-plan__log-line').length === 3);
    const lines = [...h.group('r1').querySelectorAll('.control-plan__log-line')];
    assertDeepEqual(lines.map((l) => l.querySelector('[data-action="acknowledge"]') !== null), [true, true, false]);
    unmountAll();
  });
});
