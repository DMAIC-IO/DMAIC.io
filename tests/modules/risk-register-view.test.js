/**
 * Risk register: the mounted module (real viewmodel, real template).
 * Matrix, levels and hints, missing ratings, adding risks and the barriers of
 * the project charter.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import mod from '../../js/modules/risk-register/viewmodel/viewmodel.js';
import { FULL, withRisk } from './risk-register/fixtures.js';

const ID = 'risk-register';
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
  return mountNext(model, 'rr-1', over);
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

const cell = (/** @type {string} */ id, /** @type {string} */ name) => `[data-risk="${id}"] [data-cell="${name}"]`;
const field = (/** @type {string} */ id, /** @type {string} */ name) => `[data-risk="${id}"] [data-field="${name}"]`;
const count = (/** @type {string} */ key) => `[data-matrix-cell="${key}"] [data-count]`;
const choose = (/** @type {any} */ el, /** @type {string} */ value) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); };
const kpis = (/** @type {any} */ h) => ['open', 'high', 'showStopper', 'unrated'].map((k) => h.text(`[data-kpi="${k}"]`));

suite('risk-register view — matrix and levels', () => {
  test('key figures, cells and levels of the open risks', async () => {
    const h = await mount(FULL);
    assertDeepEqual(kpis(h), ['3', '1', '1', '1']);
    assertEqual(h.container.querySelectorAll('[data-matrix-cell]').length, 9);
    assertDeepEqual(['high-high', 'medium-high', 'high-medium', 'low-low'].map((k) => h.text(count(k))), ['1', '1', '0', '0']);
    assertEqual(h.$('[data-matrix-cell="high-high"]').getAttribute('aria-label'),
      tr('cellLabel', { probability: tr('rating_high'), impact: tr('rating_high'), level: tr('level_showStopper'), n: 1 }));
    assertEqual(h.text(cell('oven', 'level')), tr('level_showStopper'));
    assertEqual(h.text(cell('season', 'level')), '–');
    assertEqual(h.text('[data-message="unrated"]'), tr('unrated', { n: 1 }));
    unmountAll();
  });

  test('completing the rating moves the risk into the matrix', async () => {
    const h = await mount(FULL);
    choose(h.$(field('season', 'impact')), 'low');
    await until(() => h.text(cell('season', 'level')) === tr('level_low'), 'level');
    assertDeepEqual(kpis(h), ['3', '1', '1', '0']);
    assertEqual(h.text(count('low-low')), '1');
    assertEqual(h.text('[data-message="unrated"]'), '');
    unmountAll();
  });

  test('a closed risk leaves matrix, key figures and hint, but keeps its level', async () => {
    const h = await mount(FULL);
    choose(h.$(field('oven', 'status')), 'closed');
    await until(() => h.text(count('high-high')) === '0', 'cell');
    assertDeepEqual(kpis(h), ['2', '1', '0', '1']);
    assertEqual(h.text(cell('oven', 'level')), tr('level_showStopper'));
    assertEqual(h.text(cell('oven', 'deepen')), '');
    unmountAll();
  });

  test('the hint follows the category', async () => {
    const h = await mount(withRisk('season', { impact: 'low' }));
    assertEqual(h.text(cell('oven', 'deepen')), tr('deepen_fmea'));
    assertEqual(h.text(cell('drivers', 'deepen')), tr('deepen_stakeholder-analysis'));
    assertEqual(h.text(cell('season', 'deepen')), '');
    choose(h.$(field('drivers', 'category')), 'solution');
    await until(() => h.text(cell('drivers', 'deepen')) === tr('deepen_fmea'), 'hint');
    unmountAll();
  });
});

suite('risk-register view — residual risk', () => {
  test('both selects give the residual level; the level before the measure stays', async () => {
    const h = await mount(FULL);
    assertEqual(h.$(field('oven', 'residualProbability')).value, '');
    assertEqual(h.text(cell('oven', 'residual')), '–');
    choose(h.$(field('oven', 'residualProbability')), 'low');
    choose(h.$(field('oven', 'residualImpact')), 'high');
    await until(() => h.text(cell('oven', 'residual')) === tr('level_medium'), 'residual level');
    assertEqual(h.$(cell('oven', 'residual')).dataset.level, 'medium');
    assertEqual(h.text(cell('oven', 'level')), tr('level_showStopper'));
    assertDeepEqual(kpis(h), ['3', '1', '1', '1']);
    unmountAll();
  });
});

suite('risk-register view — risks', () => {
  test('without risks a sentence says what to do; adding one focuses its name', async () => {
    const h = await mount(null);
    assertEqual(h.text('[data-empty]'), tr('emptyState'));
    h.$('[data-action="add-risk"]').click();
    await until(() => document.activeElement?.getAttribute('data-field') === 'name', 'focus');
    assertEqual(h.vm().model.risks.length, 1);
    await until(() => h.$('[data-empty]') === null, 'sentence gone');
    assertDeepEqual(kpis(h), ['1', '0', '0', '1']);
    unmountAll();
  });

  test('at the limit the button is locked and says why', async () => {
    const h = await mount({ risks: Array.from({ length: 50 }, (_, i) => ({ ...FULL.risks[0], id: `r${i}` })) });
    const add = h.$('[data-action="add-risk"]');
    assertEqual(add.disabled, true);
    assertEqual(add.title, tr('maxRisks'));
    unmountAll();
  });
});

/** Instances with a stub of the stack: reads give `lists`, writes `answer`. @param {Record<string, any[]>} lists @param {any} [answer] */
function targets(module, field, lists, answer = { ok: true, results: [] }) {
  /** @type {any[][]} */
  const writes = [];
  return {
    writes,
    instances: {
      list: ({ modules }) => (modules.includes(module) ? Object.keys(lists).map((instanceId) => ({ instanceId, title: '' })) : []),
      read: async () => ({}),
      interact: async (stack) => {
        if (stack[0].method === 'read') return { ok: true, results: stack.map((op) => ({ result: { value: { [field]: lists[op.instance] } } })) };
        writes.push(stack);
        return answer;
      },
    },
  };
}
/** Collects the instances the module opens. @param {any} h @returns {string[]} */
function openedOf(h) {
  /** @type {string[]} */
  const opened = [];
  h.eventBus.on('module:activated', (x) => opened.push(x.instanceId));
  return opened;
}

suite('risk-register view — measures to the task list', () => {
  const button = (h) => h.$('[data-action="hand-over"]');
  const CLOSED = { getModuleState: () => ({ _schema: { name: ID, version: '1.0' }, ...structuredClone(FULL) }), setModuleState: () => {}, getProjectCycle: () => 'dmaic', get: () => undefined, getChartEdits: () => null, setChartEdit: () => {}, isCompleted: () => true };

  test('locked with the reason without a measure and in a closed project', async () => {
    let h = await mount({ risks: [FULL.risks[3]] });
    assertEqual(button(h).disabled, true);
    assertEqual(button(h).title, tr('handoverNeedsMeasure'));
    h = await mount(null, { stateManager: CLOSED });
    assertEqual(button(h).disabled, true);
    assertEqual(button(h).title, 'app.projectReadOnly');
    unmountAll();
  });

  test('adds a task list, says how many tasks are new and opens it', async () => {
    const p = targets('todo', 'items', {}, { ok: true, results: [{ id: 'list', result: { instanceId: 'new' } }] });
    const h = await mount(FULL, { instances: p.instances });
    const opened = openedOf(h);
    button(h).click();
    await until(() => opened.length === 1, 'opened');
    assertEqual(opened[0], 'new');
    assertEqual(p.writes[0].filter((op) => op.method === 'recordHandover').length, 2);
    assertDeepEqual(h.notes, [[tr('handoverDone', { added: 2, updated: 0, unchanged: 0 }), 'success']]);
    unmountAll();
  });

  test('with every task there nothing is written; an edited one is named', async () => {
    const mark = (/** @type {string} */ riskId, /** @type {string} */ entryId, /** @type {string} */ text) => ({ riskId, target: 'todo', instanceId: 'L', entryId, text });
    const p = targets('todo', 'items', { L: [{ id: 'a', text: 'Order now', status: 'open' }, { id: 'b', text: 'edited', status: 'open' }] });
    const h = await mount({ ...FULL, handovers: [mark('oven', 'a', 'Order now'), mark('drivers', 'b', 'before')] }, { instances: p.instances });
    const opened = openedOf(h);
    button(h).click();
    await until(() => opened.length === 1, 'opened');
    assertDeepEqual([opened[0], p.writes.length], ['L', 0]);
    assertDeepEqual(h.notes, [[`${tr('handoverDone', { added: 0, updated: 0, unchanged: 1 })} ${tr('handoverKept', { n: 1 })}`, 'warning']]);
    unmountAll();
  });

  test('a failed stack is reported in the app language and opens nothing', async () => {
    const h = await mount(FULL, { instances: targets('todo', 'items', {}, { ok: false, results: [] }).instances });
    const opened = openedOf(h);
    const { warn, error } = console;
    console.warn = () => {};
    console.error = () => {};
    try {
      button(h).click();
      await until(() => h.notes.length === 1, 'message');
    } finally { Object.assign(console, { warn, error }); }
    assertTrue(h.notes[0][0].includes(tr('handoverFailed')), h.notes[0][0]);
    assertEqual(h.notes[0][1], 'error');
    assertEqual(opened.length, 0);
    unmountAll();
  });
});

/** Click with a stack that ran but was not saved; gives the messages. @param {any} h @param {any} el */
async function clickUnsaved(h, el) {
  const { warn, error } = console;
  console.warn = () => {};
  console.error = () => {};
  try {
    el.click();
    await until(() => h.notes.length === 1, 'message');
  } finally { Object.assign(console, { warn, error }); }
  return h.notes;
}

suite('risk-register view — handed over, but not saved', () => {
  const UNSAVED = { ok: false, error: 'flush_failed', results: [] };

  test('measures: the message does not claim that nothing was changed', async () => {
    const h = await mount(FULL, { instances: targets('todo', 'items', {}, UNSAVED).instances });
    assertDeepEqual(await clickUnsaved(h, h.$('[data-action="hand-over"]')), [[UI.handoverNotSaved, 'error']]);
    unmountAll();
  });

  test('closer look: the same', async () => {
    const h = await mount(FULL, { instances: targets('fmea', 'risks', { F: [] }, UNSAVED).instances });
    assertDeepEqual(await clickUnsaved(h, h.$(cell('oven', 'deepen'))), [[UI.deepenNotSaved, 'error']]);
    unmountAll();
  });
});

suite('risk-register view — closer look in another module', () => {
  test('adds the entry in the first FMEA and opens it', async () => {
    const p = targets('fmea', 'risks', { F: [] }, { ok: true, results: [{ id: 'entry', result: { value: 'f1' } }] });
    const h = await mount(FULL, { instances: p.instances });
    const opened = openedOf(h);
    h.$(cell('oven', 'deepen')).click();
    await until(() => opened.length === 1, 'opened');
    assertEqual(opened[0], 'F');
    assertDeepEqual(p.writes[0].map((op) => op.module), ['fmea', 'fmea', 'fmea', 'fmea', 'fmea', 'risk-register']);
    assertDeepEqual(h.notes, [[tr('deepenCreated'), 'success']]);
    unmountAll();
  });

  test('an entry that is there is only opened', async () => {
    const p = targets('stakeholder-analysis', 'stakeholders', { S: [], S2: [{ id: 's1', name: 'Drivers' }] });
    const h = await mount({ ...FULL, handovers: [{ riskId: 'drivers', target: 'stakeholder-analysis', instanceId: 'S2', entryId: 's1', text: 'x' }] }, { instances: p.instances });
    const opened = openedOf(h);
    h.$(cell('drivers', 'deepen')).click();
    await until(() => opened.length === 1, 'opened');
    assertDeepEqual([opened[0], p.writes.length], ['S2', 0]);
    assertDeepEqual(h.notes, [[tr('deepenFound'), 'info']]);
    unmountAll();
  });

  test('a risk without a name is locked with the reason', async () => {
    const h = await mount(withRisk('oven', { name: ' ' }));
    assertEqual(h.$(cell('oven', 'deepen')).disabled, true);
    assertEqual(h.$(cell('oven', 'deepen')).title, tr('deepenNeedsName'));
    assertEqual(h.$(cell('drivers', 'deepen')).disabled, false);
    unmountAll();
  });
});

suite('risk-register view — barriers of the charter', () => {
  /** @param {Record<string, any>} reads barriers per charter id; an error rejects */
  const project = (reads) => ({
    instances: {
      list: ({ modules }) => (modules.includes('project-charter') ? Object.keys(reads).map((instanceId) => ({ instanceId, title: `Charter ${instanceId}` })) : []),
      read: async (id) => { if (reads[id] instanceof Error) throw reads[id]; return { barriers: reads[id] }; },
    },
  });

  test('are shown, follow a change of the charter and go with it; nothing is stored', async () => {
    /** @type {Record<string, any>} */
    const reads = { c1: 'No budget' };
    const h = await mount(FULL, project(reads));
    await until(() => h.text('[data-barrier-text]') === 'No budget', 'shown');
    assertTrue(!JSON.stringify(h.vm().model.toJSON()).includes('No budget'), 'not in the model');
    reads.c1 = 'No oven';
    h.eventBus.emit('data:changed', 'module:c1');
    await until(() => h.text('[data-barrier-text]') === 'No oven', 'changed');
    delete reads.c1;
    h.eventBus.emit('module:removed', { moduleId: 'project-charter' });
    await until(() => h.$('[data-barriers]') === null, 'gone');
    unmountAll();
  });

  test('nothing is shown without a text; an unreadable charter does not hide the others', async () => {
    const empty = await mount(FULL, project({ c1: ' ' }));
    assertEqual(empty.$('[data-barriers]'), null);
    const h = await mount(FULL, project({ c1: new Error('unreadable'), c2: 'x' }));
    await until(() => h.container.querySelectorAll('[data-charter]').length === 1, 'the readable one');
    unmountAll();
  });
});

suite('risk-register view — table menu', () => {
  test('the list can be linked; its linked form always has the residual columns', async () => {
    const h = await mount(FULL);
    const table = h.vm().riskTableExport();
    assertDeepEqual(table.link, { table: 'risks', params: {} });
    assertDeepEqual([table.columns.length, table.linked.columns.length], [8, 11]);
    unmountAll();
  });
});
