/**
 * Data collection plan: the mounted module (real viewmodel, real template).
 * Plan rows, marks by click, minus and typing, rejections at the field,
 * totals, removal with its marks, and both hand-overs.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import mod from '../../js/modules/data-collection-plan/viewmodel/viewmodel.js';
import { S } from './data-collection-plan/fixtures.js';

const ID = 'data-collection-plan';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
/** Waits until `ok()` holds, at most two seconds, and fails otherwise. @param {() => boolean} ok @param {string} what */
async function until(ok, what) {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assertTrue(ok(), what);
}
/** @type {HTMLElement[]} */
const mounted = [];
let prepared = false;
/** @type {any} */
let UI = null;

/** Module text under a dotted path, `{name}` filled in; else the path. */
function tr(path, params) {
  const v = path.split('.').reduce((o, k) => (o == null ? o : o[k]), UI);
  if (typeof v !== 'string') return path;
  return v.replace(/\{(\w+)\}/g, (m, k) => (params && k in params ? String(params[k]) : m));
}

async function prepare() {
  if (!prepared) {
    registerCommandDirectives(Alpine);
    registerFieldDirective(Alpine, { i18n: { t: (k) => k, getLanguage: () => 'de' } });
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

/** @param {object|null} model stored state @param {object} [over] context parts */
async function mount(model, over = {}) {
  await prepare();
  unmountAll();
  return mountNext(model, 'dcp-1', over);
}

/** Mount without removing the instances already there. @param {object|null} model @param {string} instanceId @param {object} [over] */
async function mountNext(model, instanceId, over = {}) {
  const states = { [instanceId]: model ? { _schema: { name: ID, version: '1.0' }, ...structuredClone(model) } : null };
  const handlers = [];
  const notes = [];
  /** @type {any[]} open dialogs */
  const forms = [];
  const eventBus = {
    on: (n, fn) => handlers.push([n, fn]),
    off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
    emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
  };
  const context = {
    instanceId,
    instances: { list: () => [], read: async () => ({}), interact: async () => ({ ok: false, results: [] }) },
    stateManager: {
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, s) => { states[id] = s; },
      getProjectCycle: () => 'dmaic',
      get: () => undefined,
      getChartEdits: () => null,
      setChartEdit: () => {},
    },
    i18n: { t: (k) => k, tf: () => tr, getLanguage: () => 'de' },
    eventBus,
    chartManager: fakeChartManager(),
    notify: (text, kind) => notes.push([text, kind]),
    dialog: {
      confirm: async () => true,
      show: () => ({ close() {}, setTitle() {} }),
      // The content stays in its holder; confirm and cancel work as in the service.
      form: (o) => new Promise((resolve) => {
        const end = (v) => { const i = forms.indexOf(f); if (i >= 0) { forms.splice(i, 1); resolve(v); } };
        const f = { o, confirm: () => { if (o.onConfirm(o.content) !== false) end(true); }, cancel: () => end(false) };
        forms.push(f);
        o.onMount?.(o.content, f);
      }),
    },
    theme: 'light',
    language: 'de',
    ...over,
  };
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container);
  const inst = { ...mod };
  await inst.init(container, context);
  await settle();
  const $ = (sel) => container.querySelector(sel);
  return { inst, container, $, notes, forms, eventBus, vm: () => Alpine.$data($('[x-data]')), text: (sel) => $(sel)?.textContent.trim() };
}

const cell = (r, c) => `[data-cell="${r}:${c}"]`;
const type = (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };
const bundleSizes = (h, r, c) => [...h.container.querySelectorAll(`${cell(r, c)} [data-size]`)].map((el) => Number(el.dataset.size));
/** @param {object} over */
const sheet = (over = {}) => ({ ...structuredClone(S), ...over });

suite('data-collection-plan view — plan', () => {
  test('starts with the plan; a new row is appended and its metric focused', async () => {
    const h = await mount(null);
    assertTrue(!!h.$('[data-panel="plan"]') && !h.$('[data-panel="checksheet"]'));
    assertTrue(h.$('[data-empty]').style.display !== 'none', 'hint without rows');
    h.$('[data-action="add-item"]').click();
    await until(() => document.activeElement?.matches('[data-item-metric]') === true, 'metric focused');
    assertEqual(h.vm().model.items.length, 1);
  });

  test('texts and choices write to the model; the open data type is empty', async () => {
    const h = await mount(sheet({ tab: 'plan' }));
    type(h.$('[data-item-metric="i1"]'), 'Weight');
    const [dataType, msa] = h.container.querySelectorAll('[data-item="i1"] select');
    assertEqual(dataType.value, 'continuous');
    dataType.value = '';
    dataType.dispatchEvent(new Event('change', { bubbles: true }));
    msa.value = 'checked';
    msa.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    const x = h.vm().model.items[0];
    assertDeepEqual([x.metric, x.dataType, x.msaStatus], ['Weight', '', 'checked']);
  });

  test('a row is removed after the question', async () => {
    let asked = 0;
    const h = await mount(sheet({ tab: 'plan' }), { dialog: { confirm: async () => { asked += 1; return true; } } });
    h.$('[data-action="remove-item"]').click();
    await until(() => h.vm().model.items.length === 0, 'row removed');
    assertEqual(asked, 1);
  });
});

suite('data-collection-plan view — marks', () => {
  test('a click adds a mark, the minus takes one back; the totals follow', async () => {
    const h = await mount(sheet());
    assertDeepEqual(bundleSizes(h, 'late', 'early'), [3]);
    h.$(`${cell('late', 'early')} [data-mark]`).click();
    await until(() => h.text('[data-row-total="late"]') === '8', 'row total 8');
    assertDeepEqual([h.text('[data-column-total="early"]'), h.text('[data-grand-total]')], ['4', '10']);
    assertDeepEqual(bundleSizes(h, 'late', 'early'), [4]);
    h.$(`${cell('late', 'early')} [data-unmark]`).click();
    await until(() => h.text('[data-grand-total]') === '9', 'back to 9');
  });

  test('ten quick clicks are ten marks, drawn as two bundles, and the focus stays', async () => {
    const h = await mount(sheet());
    const button = h.$(`${cell('cold', 'early')} [data-mark]`);
    button.focus();
    for (let i = 0; i < 10; i++) button.click();
    await until(() => h.vm().model.counts['cold:early'] === 10, 'ten marks');
    await until(() => bundleSizes(h, 'cold', 'early').join() === '5,5', 'two bundles');
    assertTrue(document.activeElement === button, 'focus');
    assertEqual(h.$(`${cell('cold', 'early')} [data-count]`).value, '10');
  });

  test('without marks the minus is locked; the names say category, column and count', async () => {
    const h = await mount(sheet());
    assertTrue(h.$(`${cell('cold', 'early')} [data-unmark]`).disabled);
    assertEqual(h.$(`${cell('late', 'night')} [data-mark]`).getAttribute('aria-label'), 'Strich setzen: Late, Night shift, bisher 4');
  });

  test('typing writes the count, empty is none', async () => {
    const h = await mount(sheet());
    const input = h.$(`${cell('late', 'early')} [data-count]`);
    type(input, '12');
    assertEqual(h.vm().model.counts['late:early'], 12);
    type(input, '');
    assertTrue(!('late:early' in h.vm().model.counts));
  });

  test('a refused count is marked and gives the count from before typing back', async () => {
    const h = await mount(sheet());
    const input = h.$(`${cell('late', 'early')} [data-count]`);
    type(input, '1');
    type(input, '1x');
    assertEqual(input.getAttribute('aria-invalid'), 'true');
    assertEqual(h.notes.length, 1);
    input.dispatchEvent(new Event('blur'));
    await settle();
    assertEqual(h.vm().model.counts['late:early'], 3);
    assertEqual(input.value, '3');
    assertTrue(input.getAttribute('aria-invalid') !== 'true');
  });

  test('a decimal typed key by key is refused and never becomes another whole number', async () => {
    const h = await mount(sheet());
    const input = h.$(`${cell('late', 'early')} [data-count]`);
    input.value = '';
    for (const key of ['1', ',', '5']) {
      type(input, input.value + key);
      await settle();
    }
    assertEqual(input.value, '1,5');
    assertEqual(input.getAttribute('aria-invalid'), 'true');
    input.dispatchEvent(new Event('blur'));
    await settle();
    assertEqual(h.vm().model.counts['late:early'], 3);
  });

  test('above 50 marks nothing is drawn', async () => {
    const h = await mount(sheet({ counts: { 'late:early': 51 } }));
    assertDeepEqual(bundleSizes(h, 'late', 'early'), []);
  });

  test('clearing asks first and keeps categories and columns', async () => {
    let answer = false;
    const h = await mount(sheet(), { dialog: { confirm: async () => answer } });
    h.$('[data-action="clear-marks"]').click();
    await settle();
    assertEqual(h.vm().totals.grand, 9);
    answer = true;
    h.$('[data-action="clear-marks"]').click();
    await until(() => h.vm().totals.grand === 0, 'cleared');
    assertEqual(h.vm().model.categories.length, 2);
  });
});

suite('data-collection-plan view — categories and columns', () => {
  test('new ones get the focus on their name', async () => {
    const h = await mount(sheet());
    h.$('[data-action="add-category"]').click();
    await until(() => document.activeElement?.matches('[data-category-name]') === true, 'category name focused');
    h.$('[data-action="add-column"]').click();
    await until(() => document.activeElement?.matches('[data-column-name]') === true, 'column name focused');
    assertDeepEqual([h.vm().model.categories.length, h.vm().model.columns.length], [3, 3]);
  });

  test('removing a category takes its marks along; undo brings both back', async () => {
    const h = await mount(sheet());
    h.$('[data-category="late"] [data-action="remove-category"]').click();
    await until(() => h.text('[data-grand-total]') === '2', 'marks gone');
    assertTrue(h.inst.historyStep('undo'));
    await until(() => h.text('[data-grand-total]') === '9', 'marks back');
    assertEqual(h.vm().model.categories.length, 2);
  });

  test('the last column has no delete button', async () => {
    const h = await mount(sheet({ columns: [S.columns[0]], counts: {} }));
    assertEqual(h.$('[data-action="remove-column"]').style.display, 'none');
  });
});

suite('data-collection-plan view — hand-over', () => {
  /** @param {any} reply @param {any[]} stacks */
  const instancesWith = (reply, stacks) => ({
    instances: { list: () => [], read: async () => ({}), interact: async (/** @type {any} */ s) => { stacks.push(s); return reply; } },
  });
  const OK = { ok: true, results: [
    { id: 'ws', result: { instanceId: 'w1' } }, { id: 'write', result: { instanceId: 'w1', value: ['a', 'b', 'c'] } },
    { id: 'pareto', result: { instanceId: 'p1' } }] };

  test('to the worksheet: long form, a message with the name, opens nothing itself', async () => {
    const stacks = [];
    const h = await mount(sheet(), instancesWith(OK, stacks));
    let opened = 0;
    h.eventBus.on('module:activated', () => { opened += 1; });
    h.$('[data-action="to-worksheet"]').click();
    await until(() => h.notes.length === 1, 'message');
    assertDeepEqual(h.notes[0], ['Arbeitsblatt „Complaints“ angelegt', 'success']);
    assertEqual(opened, 0);
    assertEqual(stacks.length, 1);
    assertTrue(!stacks[0].some((/** @type {any} */ a) => a.module === 'pareto'));
    const columns = stacks[0].find((/** @type {any} */ a) => a.id === 'write').args[0].columns;
    assertDeepEqual(columns.map((/** @type {any} */ c) => c.name), ['Kategorie', 'Spalte', 'Anzahl']);
    assertDeepEqual(columns[2].values, [3, 4, 0, 2]);
  });

  test('as a Pareto: one stack with worksheet and chart, then the chart opens', async () => {
    const stacks = [];
    const h = await mount(sheet(), instancesWith(OK, stacks));
    const opened = [];
    h.eventBus.on('module:activated', (/** @type {any} */ p) => opened.push(p));
    h.$('[data-action="open-pareto"]').click();
    await until(() => opened.length === 1, 'opened');
    assertDeepEqual(opened, [{ instanceId: 'p1' }]);
    assertEqual(stacks.length, 1);
    assertEqual(stacks[0].filter((/** @type {any} */ a) => a.op === 'module.add').length, 2);
  });

  test('a failed stack says so and opens nothing', async () => {
    const h = await mount(sheet(), instancesWith({ ok: false, results: [] }, []));
    const warn = console.warn;
    console.warn = () => {};
    try {
      h.$('[data-action="open-pareto"]').click();
      await until(() => h.notes.length > 0, 'message');
    } finally { console.warn = warn; }
    assertTrue(!h.notes.some(([, kind]) => kind === 'success'));
  });

  test('created but not saved: the message does not claim that nothing was created', async () => {
    const h = await mount(sheet(), instancesWith({ ok: false, error: 'flush_failed', results: [] }, []));
    const warn = console.warn;
    console.warn = () => {};
    try {
      h.$('[data-action="to-worksheet"]').click();
      await until(() => h.notes.length > 0, 'message');
    } finally { console.warn = warn; }
    assertDeepEqual(h.notes, [['Die Übergabe wurde angelegt, aber das Projekt konnte nicht gespeichert werden. Exportieren Sie es, damit nichts verloren geht.', 'error']]);
  });

  test('an unnamed category locks both and the reason stays visible', async () => {
    const h = await mount(sheet({ categories: [S.categories[0], { id: 'cold', name: ' ' }] }));
    assertTrue(h.$('[data-action="to-worksheet"]').disabled && h.$('[data-action="open-pareto"]').disabled);
    assertEqual(h.text('[data-handover-problem]'), 'Für die Übergabe braucht jede Kategorie einen Namen.');
    assertTrue(h.$('[data-handover-problem]').style.display !== 'none');
    type(h.$('[data-category-name="cold"]'), 'Cold');
    await until(() => !h.$('[data-action="open-pareto"]').disabled, 'unlocked');
  });
});

suite('data-collection-plan view — table menus', () => {
  test('the check sheet can be linked, the plan is typed text and cannot', async () => {
    const h = await mount(S);
    assertDeepEqual(h.vm().checkSheetTableExport().link, { table: 'checksheet', params: {} });
    assertEqual(h.vm().planTableExport().link, undefined);
  });
});
