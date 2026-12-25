/**
 * Affinity diagram: the mounted module (real viewmodel, real template).
 * Cards in their boxes, adding, and the hand-over to the VoC tree.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import mod from '../../js/modules/affinity-diagram/viewmodel/viewmodel.js';
import { FULL } from './affinity-diagram/fixtures.js';

const ID = 'affinity-diagram';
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
  return mountNext(model, 'aff-1', over);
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

/** Texts of the cards in a box, `ungrouped` or the id of a group. @param {any} h @param {string} box @returns {string[]} */
const cardsIn = (h, box) => [...h.container.querySelectorAll(`[data-box="${box}"] [data-field="card"]`)].map((/** @type {any} */ el) => el.value);
const kpis = (/** @type {any} */ h) => ['cards', 'grouped', 'ungrouped', 'groups'].map((k) => h.text(`[data-kpi="${k}"]`));
const enter = (/** @type {any} */ el, /** @type {object} */ keys = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...keys }));

suite('affinity-diagram view — cards and groups', () => {
  test('cards stand in their boxes, the numbers above', async () => {
    const h = await mount(FULL);
    assertDeepEqual(kpis(h), ['6', '4', '2', '4']);
    assertDeepEqual(cardsIn(h, 'warm'), ['Pizza was cold', 'Only lukewarm']);
    assertDeepEqual(cardsIn(h, 'ungrouped'), ['Box was crushed', 'App crashed']);
    assertEqual(h.text('[data-group="warm"] [data-count]'), '2');
    assertEqual(h.text('[data-message="left-behind"]'), tr('leftBehind', { n: 2 }));
    unmountAll();
  });

  test('Enter adds one card per line and empties the field; Shift+Enter does not', async () => {
    const h = await mount(null);
    assertTrue(h.$('[data-empty]').style.display !== 'none', 'sentence shown');
    const field = h.$('[data-action="new-cards"]');
    field.value = 'one\ntwo';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    enter(field, { shiftKey: true });
    await settle();
    assertDeepEqual(cardsIn(h, 'ungrouped'), []);
    enter(field);
    await until(() => cardsIn(h, 'ungrouped').length === 2, 'cards');
    assertDeepEqual(cardsIn(h, 'ungrouped'), ['one', 'two']);
    await until(() => field.value === '', 'field emptied');
    await until(() => h.$('[data-empty]').style.display === 'none', 'sentence gone');
    unmountAll();
  });

  test('a new group gets the focus; at the limit the button is locked and says why', async () => {
    let h = await mount(null);
    h.$('[data-action="add-group"]').click();
    await until(() => document.activeElement?.getAttribute('data-field') === 'group-name', 'focus');
    h = await mount({ topic: '', cards: [], groups: Array.from({ length: 30 }, (_, i) => ({ id: `g${i}`, name: '' })) });
    assertEqual(h.$('[data-action="add-group"]').disabled, true);
    assertEqual(h.$('[data-action="add-group"]').title, tr('maxGroups'));
    unmountAll();
  });
});

/** A project with these trees; writes get `answer`. @param {Record<string, any[]>} trees @param {any} [answer] */
function project(trees, answer = { ok: true, results: [] }) {
  /** @type {any[][]} */
  const writes = [];
  return {
    writes,
    instances: {
      list: ({ modules }) => (modules.includes('voc-ctx-tree') ? Object.keys(trees).map((instanceId) => ({ instanceId, title: '' })) : []),
      read: async () => ({}),
      interact: async (/** @type {any[]} */ stack) => {
        if (stack[0].method === 'read') return { ok: true, results: stack.map((op) => ({ result: { value: { vocs: trees[op.instance] } } })) };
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
const button = (/** @type {any} */ h) => h.$('[data-action="to-voc-tree"]');

suite('affinity-diagram view — hand-over to the VoC tree', () => {
  test('locked with the reason: closed project, no topic, no group with name and card', async () => {
    const closed = { getModuleState: () => ({ _schema: { name: ID, version: '1.0' }, ...structuredClone(FULL) }), setModuleState: () => {}, getProjectCycle: () => 'dmaic', get: () => undefined, getChartEdits: () => null, setChartEdit: () => {}, isCompleted: () => true };
    for (const [state, over, title] of /** @type {any[]} */ ([
      [null, { stateManager: closed }, 'app.projectReadOnly'],
      [{ ...FULL, topic: ' ' }, {}, tr('handoverNeedsTopic')],
      [{ ...FULL, cards: [] }, {}, tr('handoverNeedsGroup')],
    ])) {
      const h = await mount(state, over);
      assertEqual(button(h).disabled, true, title);
      assertEqual(button(h).title, title);
    }
    unmountAll();
  });

  test('adds a tree, says what is new and opens it', async () => {
    const p = project({}, { ok: true, results: [{ id: 'tree', result: { instanceId: 'new' } }] });
    const h = await mount(FULL, { instances: p.instances });
    const opened = openedOf(h);
    button(h).click();
    await until(() => opened.length === 1, 'opened');
    assertEqual(opened[0], 'new');
    assertDeepEqual(p.writes[0].map((op) => op.method ?? op.op), ['module.add', 'addVoc', 'addNeed', 'recordHandover', 'addNeed', 'recordHandover']);
    assertDeepEqual(h.notes, [[tr('handoverDone', { voice: FULL.topic, added: 2, updated: 0, unchanged: 0 }), 'success']]);
    unmountAll();
  });

  test('an edited need is named and nothing is written', async () => {
    const mark = (/** @type {string} */ groupId, /** @type {string} */ needId, /** @type {string} */ text) => ({ groupId, instanceId: 'T', vocId: 'v', needId, text });
    const p = project({ T: [{ id: 'v', text: 'Voice', source: '', needs: [{ id: 'a', text: 'edited', drivers: [] }, { id: 'b', text: 'Delivery is on time', drivers: [] }] }] });
    const h = await mount({ ...FULL, handovers: [mark('warm', 'a', 'before'), mark('time', 'b', 'Delivery is on time')] }, { instances: p.instances });
    const opened = openedOf(h);
    button(h).click();
    await until(() => opened.length === 1, 'opened');
    assertDeepEqual([opened[0], p.writes.length], ['T', 0]);
    assertDeepEqual(h.notes, [[`${tr('handoverDone', { voice: 'Voice', added: 0, updated: 0, unchanged: 1 })} ${tr('handoverKept', { n: 1 })}`, 'warning']]);
    unmountAll();
  });

  test('a failed stack and a failed save are reported apart; nothing opens', async () => {
    for (const [answer, key] of /** @type {any[]} */ ([[{ ok: false, results: [] }, 'handoverFailed'], [{ ok: false, error: 'flush_failed', results: [] }, 'handoverNotSaved']])) {
      const h = await mount(FULL, { instances: project({}, answer).instances });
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
