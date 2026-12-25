/**
 * Project closure: the mounted module (real viewmodel, real template).
 * Checklist, acceptance with its reasons, and the hand-over to the task list.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { todayISO } from '../../js/core/local-date.js';
import mod from '../../js/modules/project-closure/viewmodel/viewmodel.js';
import { READY } from './project-closure/fixtures.js';

const ID = 'project-closure';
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
  return mountNext(model, 'closure-1', over);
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

const press = (/** @type {any} */ h, /** @type {string} */ action) => h.$(`[data-action="${action}"]`).click();
const shown = (/** @type {any} */ h, /** @type {string} */ sel) => h.$(sel).style.display !== 'none';
/** Choose a status of the point in a row. @param {any} h @param {string} pointId @param {string} status */
function choose(h, pointId, status) {
  const select = h.$(`[data-point="${pointId}"] [data-field="status"]`);
  select.value = status;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

suite('project-closure view — checklist', () => {
  test('a new closure shows the provided points with their texts; own points can be edited', async () => {
    const h = await mount(null);
    assertDeepEqual([...h.container.querySelectorAll('[data-provided]')].map((el) => el.textContent), Object.values(UI.points));
    const field = h.$('[data-action="new-point"]');
    field.value = 'Own';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    press(h, 'add-point');
    await until(() => h.$('[data-field="point"]')?.value === 'Own', 'own point');
    await until(() => field.value === '', 'field emptied');
    unmountAll();
  });

  test('a point that does not apply asks for the reason', async () => {
    const h = await mount(READY);
    const placeholder = () => h.$('[data-point="goal"] [data-field="note"]').placeholder;
    assertEqual(placeholder(), tr('notePlaceholder'));
    choose(h, 'goal', 'notApplicable');
    await until(() => placeholder() === tr('reasonPlaceholder'), 'asks for the reason');
    unmountAll();
  });

  test('without points a sentence says what is missing', async () => {
    const h = await mount({ ...READY, points: [] });
    assertTrue(shown(h, '[data-empty]'), 'sentence');
    assertEqual(h.text('[data-message="obstacle"]'), tr('acceptNeedsPoint'));
    unmountAll();
  });
});

/** @param {object} state @returns {object} context of a closed project */
const closed = (state) => ({ stateManager: { getModuleState: () => ({ _schema: { name: ID, version: '1.0' }, ...structuredClone(state) }), setModuleState: () => {}, getProjectCycle: () => 'dmaic', get: () => undefined, getChartEdits: () => null, setChartEdit: () => {}, isCompleted: () => true } });

suite('project-closure view — acceptance', () => {
  test('locked with the reason next to it, free as soon as nothing is missing', async () => {
    const h = await mount({ ...READY, points: [{ ...READY.points[0], status: 'open' }] });
    const accept = h.$('[data-action="accept"]');
    assertDeepEqual([accept.disabled, accept.title, h.text('[data-message="obstacle"]')], [true, tr('acceptOpen', { n: 1 }), tr('acceptOpen', { n: 1 })]);
    choose(h, 'goal', 'done');
    await until(() => !accept.disabled, 'free');
    assertEqual(h.text('[data-message="obstacle"]'), '');
    const c = await mount(READY, closed(READY));
    assertDeepEqual([c.$('[data-action="accept"]').disabled, c.$('[data-action="accept"]').title], [true, 'app.projectReadOnly']);
    unmountAll();
  });

  test('another date is recorded as chosen', async () => {
    const h = await mount(READY);
    const field = h.$('[data-field="acceptDate"]');
    field.value = '2026-12-01';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    press(h, 'accept');
    await until(() => h.vm().model.acceptance !== null, 'accepted');
    assertEqual(h.vm().model.acceptance.date, '2026-12-01');
    unmountAll();
  });

  test('the date starts with today; afterwards a reopened point is named, revoking goes back', async () => {
    const h = await mount(READY);
    assertEqual(h.$('[data-field="acceptDate"]').value, todayISO());
    press(h, 'accept');
    await until(() => shown(h, '[data-message="accepted"]'), 'accepted');
    assertTrue(h.text('[data-message="accepted"]').includes('Branch manager'), 'owner');
    assertEqual(shown(h, '[data-action="accept"]'), false);
    choose(h, 'goal', 'open');
    await until(() => shown(h, '[data-message="outdated"]'), 'message');
    assertEqual(h.text('[data-message="outdated"]'), tr('outdated', { reason: tr('acceptOpen', { n: 1 }) }));
    press(h, 'revoke');
    await until(() => shown(h, '[data-action="accept"]'), 'accept is back');
    await until(() => !shown(h, '[data-message="outdated"]'), 'message gone');
    unmountAll();
  });
});

/** A project with these task lists; writes get `answer`. @param {Record<string, any[]>} lists @param {any} [answer] */
function project(lists, answer = { ok: true, results: [] }) {
  /** @type {any[][]} */
  const writes = [];
  return {
    writes,
    instances: {
      list: ({ modules }) => (modules.includes('todo') ? Object.keys(lists).map((instanceId) => ({ instanceId, title: '' })) : []),
      read: async () => ({}),
      interact: async (/** @type {any[]} */ stack) => {
        if (stack[0].method === 'read') return { ok: true, results: stack.map((op) => ({ result: { value: { items: lists[op.instance] } } })) };
        writes.push(stack);
        return answer;
      },
    },
  };
}
/** @param {any} h @returns {string[]} the instances the module opens */
function openedOf(h) {
  /** @type {string[]} */
  const opened = [];
  h.eventBus.on('module:activated', (/** @type {any} */ x) => opened.push(x.instanceId));
  return opened;
}
const button = (/** @type {any} */ h) => h.$('[data-action="to-todo"]');

suite('project-closure view — hand-over to the task list', () => {
  test('locked with the reason: closed project, no topic with a text', async () => {
    for (const [state, over, title] of /** @type {any[]} */ ([
      [READY, closed(READY), 'app.projectReadOnly'],
      [{ ...READY, topics: [READY.topics[2]] }, {}, tr('handoverNeedsTopic')],
    ])) {
      const h = await mount(state, over);
      assertDeepEqual([button(h).disabled, button(h).title], [true, title]);
    }
    unmountAll();
  });

  test('adds a task list, says what is new and opens it', async () => {
    const p = project({}, { ok: true, results: [{ id: 'list', result: { instanceId: 'new' } }] });
    const h = await mount(READY, { instances: p.instances });
    const opened = openedOf(h);
    button(h).click();
    await until(() => opened.length === 1, 'opened');
    assertEqual(opened[0], 'new');
    assertEqual(p.writes[0].filter((op) => op.method === 'addTodo').length, 2);
    assertDeepEqual(h.notes, [[tr('handoverDone', { added: 2, updated: 0, unchanged: 0 }), 'success']]);
    unmountAll();
  });

  test('a task that is done is named and nothing is written', async () => {
    const p = project({ T: [{ id: 'i', text: 'Old', owner: '', due: '', status: 'done' }] });
    const h = await mount({ ...READY, topics: [READY.topics[0]], handovers: [{ topicId: 'route', instanceId: 'T', itemId: 'i', text: 'Old', person: '', due: '' }] }, { instances: p.instances });
    const opened = openedOf(h);
    button(h).click();
    await until(() => opened.length === 1, 'opened');
    assertDeepEqual([opened[0], p.writes.length], ['T', 0]);
    assertDeepEqual(h.notes, [[`${tr('handoverDone', { added: 0, updated: 0, unchanged: 0 })} ${tr('handoverKept', { n: 1 })}`, 'warning']]);
    unmountAll();
  });

  test('a failed stack and a failed save are reported apart; nothing opens', async () => {
    for (const [answer, key] of /** @type {any[]} */ ([[{ ok: false, results: [] }, 'handoverFailed'], [{ ok: false, error: 'flush_failed', results: [] }, 'handoverNotSaved']])) {
      const h = await mount(READY, { instances: project({}, answer).instances });
      const opened = openedOf(h);
      const { warn, error } = console;
      console.warn = () => {};
      console.error = () => {};
      try {
        button(h).click();
        await until(() => h.notes.length === 1, 'message');
      } finally { Object.assign(console, { warn, error }); }
      assertTrue(h.notes[0][0].includes(tr(key)), h.notes[0][0]);
      assertDeepEqual([h.notes[0][1], opened.length], ['error', 0]);
    }
    unmountAll();
  });
});
