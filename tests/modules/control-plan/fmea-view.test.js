/**
 * Control plan: FMEA import and the live risk link (viewmodel/fmea.js) in the
 * browser with the real module and template, `ctx.instances` as a fake.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, fakeChartManager } from '../../test-utils.js';
import Alpine from '../../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../../js/core/command-directives.js';
import { registerFieldDirective } from '../../../js/core/field-directive.js';
import { registerAsyncTaskDirectives } from '../../../js/core/async-task-directives.js';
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
    registerAsyncTaskDirectives(Alpine, { i18n: WIDGET_I18N });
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

const row = (id, fmea, chartInstanceId = null) => ({
  id, characteristic: id, kind: '', specialChar: '', lsl: null, target: null, usl: null,
  method: '', sampleSize: '', frequency: '', measuredBy: '', chartedBy: '', decisionRule: '',
  steps: [], chartInstanceId, fmea,
});
const risk = (id, specialChar, o = {}) => ({ id, step: `step ${id}`, failureMode: `mode ${id}`, cause: `cause ${id}`, control: `control ${id}`, specialChar, ...o });

/**
 * Mount a plan with FMEA `f1` (risks a: SC, b: no flag, c: CC) and the given rows.
 * @param {{ rows?: object[] }} [opts]
 */
async function mount({ rows = [] } = {}) {
  await prepare();
  unmountAll();
  /** @type {Record<string, any>} */
  const reads = { f1: { risks: [risk('a', 'SC'), risk('b', ''), risk('c', 'CC')] } };
  let infos = [{ instanceId: 'f1', moduleId: 'fmea', phase: 'measure', title: 'Pizza FMEA' }];
  const states = { cp: { _schema: { name: ID, version: '1.0' }, rows } };
  const handlers = [];
  const notes = [];
  const context = {
    instanceId: 'cp',
    instances: {
      list: ({ modules } = {}) => infos.filter((i) => !modules || modules.includes(i.moduleId)),
      read: (id) => Promise.resolve(plain(reads[id] ?? { risks: [] })),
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
    i18n: { t: (k) => k, tf: () => (k, p) => (p ? `${k}:${p.count ?? ''}` : k), getLanguage: () => 'de' },
    eventBus: {
      on: (n, fn) => handlers.push([n, fn]),
      off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
      emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
    },
    chartManager: fakeChartManager(),
    notify: (m, type) => notes.push([m, type]),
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
  await until(() => vm().state.fmeaLoaded === true);
  const q = (sel) => container.querySelector(sel);
  const group = (id) => q(`[data-row-id="${id}"]`);
  const shown = (el) => el !== null && el.style.display !== 'none';
  return {
    vm, q, group, shown, reads, handlers, context, states, notes,
    setInfos: (v) => { infos = v; },
    saved: () => plain(states.cp),
    click: async (el) => { el.click(); await settle(); },
  };
}

suite('control-plan: FMEA import and risk link', () => {
  test('the pick list names the FMEA instances; the import adds the CC/SC risks as linked rows, a second run adds none', async () => {
    const h = await mount();
    const pick = () => [...h.q('[data-ref="fmea-pick"]').querySelectorAll('[data-action="import-fmea"]')];
    assertDeepEqual(pick().map((b) => b.textContent), ['Pizza FMEA']);
    await h.click(pick()[0]);
    await until(() => h.saved().rows.length === 2);
    const rows = h.saved().rows;
    assertDeepEqual(rows.map((r) => [r.characteristic, r.specialChar, r.method, r.fmea]), [
      ['mode a', 'SC', 'control a', { instanceId: 'f1', riskId: 'a' }],
      ['mode c', 'CC', 'control c', { instanceId: 'f1', riskId: 'c' }],
    ]);
    assertEqual(h.notes.at(-1)[1], 'success');
    await until(() => h.group(rows[0].id).querySelector('[data-ref="risk-text"]').textContent !== '');
    assertEqual(h.group(rows[0].id).querySelector('[data-ref="risk-text"]').textContent, 'step a / mode a / cause a');
    await h.click(pick()[0]);
    await settle();
    assertEqual(h.saved().rows.length, 2, 'linked risks are skipped');
    assertEqual(h.notes.at(-1)[1], 'info');
    unmountAll();
  });

  test('the risk pick list links a row to a risk; a later import skips that risk', async () => {
    const h = await mount({ rows: [row('r1', null)] });
    const picks = () => [...h.group('r1').querySelectorAll('[data-action="link-risk"]')];
    assertDeepEqual(picks().map((b) => b.textContent), [
      'Pizza FMEA: step a / mode a / cause a', 'Pizza FMEA: step b / mode b / cause b', 'Pizza FMEA: step c / mode c / cause c',
    ]);
    await h.click(picks()[0]);
    await until(() => h.saved().rows[0].fmea !== null);
    assertDeepEqual(h.saved().rows[0].fmea, { instanceId: 'f1', riskId: 'a' });
    await until(() => h.group('r1').querySelector('[data-ref="risk-text"]').textContent === 'step a / mode a / cause a');
    await h.click(h.q('[data-ref="fmea-pick"] [data-action="import-fmea"]'));
    await until(() => h.saved().rows.length === 2);
    assertDeepEqual(h.saved().rows.map((r) => r.fmea.riskId), ['a', 'c'], 'risk a was linked by hand, only c is new');
    unmountAll();
  });

  test('without an FMEA the pick list says so', async () => {
    const h = await mount();
    h.setInfos([]);
    h.context.eventBus.emit('module:removed', { moduleId: 'fmea' });
    await until(() => h.vm().state.fmeas.length === 0);
    await settle();
    assertTrue(h.shown(h.q('[data-ref="no-fmeas"]')));
    unmountAll();
  });

  test('a deleted risk or FMEA shows "missing" next to the link; the link stays until cleared', async () => {
    const h = await mount({ rows: [row('r1', { instanceId: 'f1', riskId: 'a' }), row('r2', { instanceId: 'f1', riskId: 'zzz' }), row('r3', { instanceId: 'gone', riskId: 'a' }), row('r4', null)] });
    const missing = (id) => h.shown(h.group(id).querySelector('[data-ref="risk-missing"]'));
    const text = (id) => h.group(id).querySelector('[data-ref="risk-text"]').textContent;
    assertTrue(!missing('r1'));
    assertEqual(text('r1'), 'step a / mode a / cause a');
    assertTrue(missing('r2'), 'risk gone');
    assertTrue(missing('r3'), 'FMEA gone');
    assertEqual(text('r4'), '', 'no link, no risk text');
    assertTrue(!h.shown(h.group('r4').querySelector('[data-action="unlink-risk"]')), 'nothing to clear');
    assertEqual(h.saved().rows[2].fmea.instanceId, 'gone');
    // deleting the risk in the FMEA turns the live row to "missing"
    h.reads.f1.risks = h.reads.f1.risks.filter((r) => r.id !== 'a');
    h.context.eventBus.emit('data:changed', 'module:f1');
    await until(() => missing('r1'));
    // clearing the link removes the line and keeps the row
    await h.click(h.group('r2').querySelector('[data-action="unlink-risk"]'));
    await until(() => h.saved().rows[1].fmea === null);
    assertEqual(h.saved().rows.length, 4);
    unmountAll();
  });

  test('the FMEA part detaches its listeners on unmount', async () => {
    const h = await mount();
    unmountAll();
    await settle();
    assertEqual(h.handlers.length, 0);
  });
});
