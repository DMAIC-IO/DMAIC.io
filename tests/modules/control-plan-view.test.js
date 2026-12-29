/**
 * Control plan: the viewmodel in the browser with the real module and the
 * real template. Checks the empty state, a row with its fields, the help
 * anchors of the header, reaction steps (add, move, delete with exactly one
 * question), a number field rejecting a limit that breaks the order, undo,
 * and the table export.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { registerWidgetDirective } from '../../js/core/widget-directive.js';
import { WIDGETS } from '../../js/widgets/registry.js';
import { WIDGET_I18N } from '../widget-i18n.js';
import mod from '../../js/modules/control-plan/viewmodel/viewmodel.js';
import { State } from '../../js/modules/control-plan/domain/model.js';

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
let UI = null;
const plain = (v) => JSON.parse(JSON.stringify(v));

/** Module text under a dot path; otherwise the path. @param {string} path */
function tr(path) {
  const v = path.split('.').reduce((o, k) => (o == null ? o : o[k]), UI);
  return typeof v === 'string' ? v : path;
}

async function prepare() {
  if (!prepared) {
    registerCommandDirectives(Alpine);
    registerFieldDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerWidgetDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    if (!Alpine.version) Alpine.start();
    UI = await (await fetch(new URL(`../../js/modules/${ID}/resources/i18n/ui.de.json`, import.meta.url), { cache: 'no-cache' })).json();
    prepared = true;
  }
  if (document.querySelector(`template[data-tpl="${TPL_KEY}"]`)?.content.childElementCount) return;
  const html = await (await fetch(new URL(`../../${TPL_KEY}`, import.meta.url), { cache: 'no-cache' })).text();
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

const ROW = {
  id: 'r1', characteristic: 'Durchmesser', kind: 'kpov', specialChar: 'SC', lsl: 9.7, target: 10, usl: 10.3,
  method: 'Bügelmessschraube', sampleSize: '1', frequency: 'jede Welle', measuredBy: 'Werker', chartedBy: 'Schichtleitung',
  decisionRule: 'Nelson 1–8',
  steps: [
    { id: 's1', text: 'Anhalten', responsible: 'Werker', kind: 'action', noTo: null },
    { id: 's2', text: 'Ursache suchen', responsible: 'Schichtleitung', kind: 'action', noTo: null },
  ],
  chartInstanceId: null, fmea: null,
};
const PLAN = { _schema: { name: ID, version: '1.1' }, rows: [ROW] };

/**
 * Mount one instance.
 * @param {string} instanceId @param {object|null} model stored state
 */
async function mount(instanceId, model) {
  await prepare();
  unmountAll();
  const states = { [instanceId]: model };
  /** @type {any[]} */
  const confirms = [];
  const handlers = [];
  /** The charts mounted now; the stand-in draws nothing, so tests read their config. @type {any[]} */
  const charts = [];
  const fake = fakeChartManager();
  const chartManager = {
    create: async (...args) => { const chart = await fake.create(...args); charts.push(chart); return chart; },
    update: fake.update,
    destroy: (chart) => { const i = charts.indexOf(chart); if (i >= 0) charts.splice(i, 1); },
  };
  const context = {
    instanceId,
    instances: { list: () => [], read: async () => ({}), readSync: () => ({}), interact: async () => ({ ok: false, results: [] }) },
    stateManager: {
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, s) => { states[id] = s; },
      getProjectCycle: () => 'dmaic',
      get: () => undefined,
      getChartEdits: () => null,
      setChartEdit: () => {},
    },
    i18n: { t: (k) => k, tf: () => tr, getLanguage: () => 'de' },
    eventBus: {
      on: (n, fn) => handlers.push([n, fn]),
      off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
      emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
    },
    chartManager,
    notify: () => {},
    dialog: { confirm: async (o) => { confirms.push(o); return true; }, show: () => ({ close() {}, setTitle() {} }) },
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
  const q = (sel) => container.querySelector(sel);
  const qa = (sel) => [...container.querySelectorAll(sel)];
  const vm = () => Alpine.$data(container.querySelector('[x-data]'));
  return {
    inst, states, confirms, charts, q, qa, vm,
    saved: () => plain(states[instanceId]),
    stepIds: () => qa('.control-plan__step').map((el) => el.getAttribute('data-step-id')),
    click: async (el) => { el.click(); await settle(); },
  };
}

suite('control-plan: viewmodel in the browser', () => {
  test('empty state: text shown, table hidden, nothing stored', async () => {
    const h = await mount('cp-1', null);
    await until(() => h.q('[data-ref="empty"]')?.style.display !== 'none');
    assertEqual(h.q('[data-ref="empty"]').textContent, tr('emptyState'));
    assertEqual(h.qa('.control-plan__row').length, 0);
    assertEqual(h.states['cp-1'], null);
    unmountAll();
  });

  test('a row shows its fields; every header label carries its help anchor', async () => {
    const h = await mount('cp-1', plain(PLAN));
    await until(() => h.qa('.control-plan__row').length === 1);
    const val = (f) => /** @type {HTMLInputElement} */ (h.q(`[data-field="${f}"]`)).value;
    assertEqual(val('characteristic'), 'Durchmesser');
    assertEqual(val('kind'), 'kpov');
    assertEqual(val('specialChar'), 'SC');
    assertEqual(val('lsl'), '9,7');
    assertEqual(val('usl'), '10,3');
    assertEqual(val('decisionRule'), 'Nelson 1–8');
    const keys = h.qa('[data-ref="rows"] > thead th span[data-help-key]').map((el) => el.getAttribute('data-help-key'));
    assertDeepEqual(keys, ['rows', 'characteristic', 'kind', 'specialChar', 'lsl', 'target', 'usl', 'method', 'sampleSize',
      'frequency', 'measuredBy', 'chartedBy', 'decisionRule'].map((k) => (k === 'rows' ? `modules.${ID}.fields.rows.help` : `modules.${ID}.fields.rows.${k}.help`)));
    assertDeepEqual(h.stepIds(), ['s1', 's2']);
    unmountAll();
  });

  test('reaction steps: add, move down, delete with one question; undo restores', async () => {
    const h = await mount('cp-1', plain(PLAN));
    await until(() => h.stepIds().length === 2);
    await h.click(h.q('[data-action="add-step"]'));
    await until(() => h.stepIds().length === 3);
    assertEqual(h.saved().rows[0].steps.length, 3);
    await h.click(h.q('[data-step-id="s1"] [data-action="step-down"]'));
    await until(() => h.stepIds()[0] === 's2');
    assertDeepEqual(h.stepIds().slice(0, 2), ['s2', 's1']);
    assertTrue(/** @type {HTMLButtonElement} */ (h.q('[data-step-id="s2"] [data-action="step-up"]')).disabled, 'first step cannot move up');
    await h.click(h.q('[data-step-id="s1"] [data-action="delete-step"]'));
    await until(() => h.stepIds().length === 2);
    assertEqual(h.confirms.length, 1);
    assertTrue(!h.stepIds().includes('s1'));
    assertTrue(h.inst.historyStep('undo'), 'undo the delete');
    await until(() => h.stepIds().length === 3);
    assertTrue(h.stepIds().includes('s1'));
    unmountAll();
  });

  test('a step becomes a check with a target, the flowchart follows, undo restores', async () => {
    const h = await mount('cp-1', plain(PLAN));
    await until(() => h.stepIds().length === 2);
    const labels = () => h.charts[0].config.links.map((l) => l.label).filter(Boolean).sort();
    /** @param {string} sel @param {string} value */
    const choose = async (sel, value) => {
      const el = /** @type {HTMLSelectElement} */ (h.q(sel));
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    };
    const noTo = () => /** @type {HTMLSelectElement} */ (h.q('[data-step-id="s2"] [data-field="stepNoTo"]'));
    const shown = (el) => el.getClientRects().length > 0;
    await until(() => h.charts.length === 1);
    assertEqual(h.charts[0].type, 'node-diagram');
    assertDeepEqual(h.charts[0].config.nodes.map((n) => n.id), ['start', 'step-s1', 'step-s2', 'end']);
    assertDeepEqual(labels(), []);
    assertDeepEqual(h.qa('.control-plan__step-num').map((el) => el.textContent), ['1.', '2.']);
    assertTrue(!shown(noTo()), 'an action has no "no" target');

    await choose('[data-step-id="s2"] [data-field="stepKind"]', 'check');
    await until(() => shown(noTo()));
    assertEqual(h.saved().rows[0].steps[1].kind, 'check');
    assertDeepEqual([...noTo().options].map((o) => [o.value, o.textContent]), [['', tr('flowEnd')], ['s1', '1. Anhalten']]);
    await until(() => labels().length === 2);
    assertDeepEqual(labels(), [tr('flowYes'), tr('flowNo')].sort());

    await choose('[data-step-id="s2"] [data-field="stepNoTo"]', 's1');
    assertEqual(h.saved().rows[0].steps[1].noTo, 's1');
    await choose('[data-step-id="s2"] [data-field="stepNoTo"]', '');
    assertEqual(h.saved().rows[0].steps[1].noTo, null);
    assertTrue(h.inst.historyStep('undo'), 'undo the target');
    await until(() => noTo().value === 's1');
    assertEqual(noTo().value, 's1', 'the select follows the undo');
    unmountAll();
  });

  test('a stored check shows its target; a row without steps has no flowchart', async () => {
    const steps = [...ROW.steps, { id: 's3', text: 'Teile gut?', responsible: '', kind: 'check', noTo: 's2' }];
    const h = await mount('cp-1', plain({ ...PLAN, rows: [{ ...ROW, steps }, { ...ROW, id: 'r2', steps: [] }] }));
    await until(() => h.charts.length === 1);
    assertEqual(h.charts[0].config.nodes.length, 5);
    assertEqual(/** @type {HTMLSelectElement} */ (h.q('[data-step-id="s3"] [data-field="stepNoTo"]')).value, 's2');
    assertEqual(h.qa('[data-ref="flowchart"]').length, 1);
    unmountAll();
  });

  test('steps written in the form of 2.12.0 show as actions and take the new fields', async () => {
    const h = await mount('cp-1', plain(PLAN));
    await until(() => h.stepIds().length === 2);
    const bare = ROW.steps.map(({ kind: _kind, noTo: _noTo, ...s }) => s);
    h.vm().model.rows = [{ ...plain(ROW), id: 'r9', steps: bare }];
    await settle();
    const kind = () => /** @type {HTMLSelectElement} */ (h.q('[data-step-id="s2"] [data-field="stepKind"]'));
    const noTo = () => /** @type {HTMLSelectElement} */ (h.q('[data-step-id="s2"] [data-field="stepNoTo"]'));
    assertEqual(kind().selectedOptions[0]?.textContent, tr('kindAction'));
    assertEqual(h.vm().rowsTableExport().rows[0][12], '1. Anhalten (Werker)\n2. Ursache suchen (Schichtleitung)');
    kind().value = 'check';
    kind().dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => noTo().getClientRects().length > 0);
    assertEqual(noTo().selectedOptions[0]?.textContent, tr('flowEnd'));
    assertEqual(h.saved().rows[0].steps[1].kind, 'check');
    unmountAll();
  });

  test('a limit breaking LSL <= target <= USL is rejected at the field, the model keeps its value', async () => {
    const h = await mount('cp-1', plain(PLAN));
    await until(() => h.qa('.control-plan__row').length === 1);
    const usl = /** @type {HTMLInputElement} */ (h.q('[data-field="usl"]'));
    usl.focus();
    usl.value = '9';
    usl.dispatchEvent(new Event('input', { bubbles: true }));
    usl.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    assertEqual(h.vm().model.rows[0].usl, 10.3);
    assertEqual(h.saved().rows[0].usl, 10.3);
    usl.value = '11';
    usl.dispatchEvent(new Event('input', { bubbles: true }));
    usl.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    assertEqual(h.vm().model.rows[0].usl, 11);
    State.fromJSON(h.saved());
    unmountAll();
  });

  test('delete row asks once and removes the row', async () => {
    const h = await mount('cp-1', plain(PLAN));
    await until(() => h.qa('.control-plan__row').length === 1);
    await h.click(h.q('[data-action="delete-row"]'));
    await until(() => h.qa('.control-plan__row').length === 0);
    assertEqual(h.confirms.length, 1);
    assertDeepEqual(h.saved().rows, []);
    unmountAll();
  });

  test('table export: one line per row, limits as numbers, reaction plan numbered', async () => {
    const h = await mount('cp-1', plain(PLAN));
    await until(() => h.qa('.control-plan__row').length === 1);
    const d = h.vm().rowsTableExport();
    assertEqual(d.columns.length, 15);
    assertDeepEqual(d.columns.slice(3, 6).map((c) => c.type), ['numeric', 'numeric', 'numeric']);
    assertDeepEqual(d.rows[0].slice(0, 6), ['Durchmesser', tr('kindKpov'), 'SC', 9.7, 10, 10.3]);
    assertEqual(d.rows[0][12], '1. Anhalten (Werker)\n2. Ursache suchen (Schichtleitung)');
    assertEqual(d.rows[0][13], '', 'no FMEA risk linked');
    assertEqual(d.rows[0][14], null, 'no readable chart, no count');
    assertEqual(h.vm().logTableExport(), null, 'no signal, no log table');
    const e = await mount('cp-2', null);
    assertEqual(e.vm().rowsTableExport(), null);
    unmountAll();
  });
});
