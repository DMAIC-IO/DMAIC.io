/**
 * Brainwriting: the mounted module (real viewmodel, real template).
 * Rounds with writers and earlier ideas, the input line, the locked circle and
 * the selection.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, fakeChartManager } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { setFields } from '../../js/core/model.js';
import mod from '../../js/modules/brainwriting/viewmodel/viewmodel.js';
import { FULL } from './brainwriting/fixtures.js';

const ID = 'brainwriting';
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
  return mountNext(model, 'bw-1', over);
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

const sheet = (/** @type {string} */ id, /** @type {string} */ inner) => `[data-sheet="${id}"] ${inner}`;
const all = (/** @type {any} */ h, /** @type {string} */ sel) => [...h.container.querySelectorAll(sel)];
const texts = (/** @type {any} */ h, /** @type {string} */ sel) => all(h, sel).map((e) => e.textContent.trim());
/** Cells of the visible rows. @param {any} h @param {string} cell @returns {string[]} */
const shown = (h, cell) => all(h, 'tr[data-choice]').filter((r) => r.style.display !== 'none').map((r) => r.querySelector(`[data-cell="${cell}"]`).textContent.trim());
const typed = (/** @type {any} */ h, /** @type {string} */ sel) => all(h, sel).map((e) => e.value);
/** Type into an input and leave the caret there. @param {any} el @param {string} value */
const type = (el, value) => { el.focus(); el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };
const submit = (/** @type {any} */ el) => el.closest('form').requestSubmit();
/** @param {any} h @param {number} round */
async function showRound(h, round) {
  h.$(`[data-round="${round}"]`).click();
  await until(() => h.vm().model.activeRound === round, `round ${round}`);
  await settle();
}

suite('brainwriting view — rounds and sheets', () => {
  test('a fresh board has six sheets, each with its own person, and an input line each', async () => {
    const h = await mount(null);
    assertEqual(all(h, '[data-sheet]').length, 6);
    assertEqual(all(h, '[data-round]').length, 6);
    assertEqual(h.text(sheet('p2', '[data-sheet-title]')), tr('sheetOf', { name: 'Person 2' }));
    assertEqual(h.text(sheet('p2', '[data-writer]')), tr('writes', { name: 'Person 2' }));
    assertEqual(h.text('[data-kpi="ideas"]'), tr('ofCapacity', { n: 0, max: 108 }));
    unmountAll();
  });

  test('the next round moves the writers and shows the earlier ideas, without emptied ones', async () => {
    const h = await mount(FULL);
    assertDeepEqual(typed(h, sheet('anna', '[data-field="text"]')), ['Second oven', 'Prepare dough at noon']);
    assertEqual(all(h, '[data-earlier]').length, 0);
    await showRound(h, 2);
    assertEqual(h.text(sheet('anna', '[data-writer]')), tr('writes', { name: 'Ben' }));
    assertEqual(h.text(sheet('ben', '[data-writer]')), tr('writes', { name: 'Person 3' }));
    assertDeepEqual(texts(h, sheet('anna', '[data-earlier]')), ['Second oven', 'Prepare dough at noon']);
    assertDeepEqual(texts(h, sheet('ben', '[data-earlier]')), []);
    assertDeepEqual(typed(h, sheet('anna', '[data-field="text"]')), ['Oven with two belts']);
    unmountAll();
  });

  test('the input line adds to its sheet and the shown round, empties and goes at three ideas', async () => {
    const h = await mount(FULL);
    await showRound(h, 3);
    const line = h.$(sheet('ben', '[data-action="new-idea"]'));
    for (const [i, text] of ['a', 'ü', 'c'].entries()) {
      type(line, text);
      submit(line);
      await until(() => h.vm().model.ideas.length === FULL.ideas.length + i + 1, text);
      await until(() => line.value === '', 'emptied');
    }
    assertDeepEqual(h.vm().model.ideas.slice(-3).map((/** @type {any} */ i) => [i.sheetId, i.round, i.text]), [['ben', 3, 'a'], ['ben', 3, 'ü'], ['ben', 3, 'c']]);
    await until(() => line.closest('form').style.display === 'none', 'no room');
    assertEqual(h.notes.length, 0);
    unmountAll();
  });

  test('a stored round beyond the last shows the last one', async () => {
    const h = await mount({ ...FULL, activeRound: 8 });
    assertEqual(h.vm().shownRound.round, 3);
    unmountAll();
  });
});

suite('brainwriting view — people', () => {
  test('ideas lock the circle and the buttons say why; without ideas it is open again', async () => {
    const h = await mount({ ...FULL, ideas: [FULL.ideas[0]] });
    const add = h.$('[data-action="add-participant"]');
    const remove = h.$('[data-participant="ben"] [data-action="remove-participant"]');
    assertDeepEqual([add.disabled, add.title, remove.disabled, remove.title], [true, tr('circleLocked'), true, tr('circleLocked')]);
    h.vm().model.removeIdea({ ideaId: 'i1' });
    await until(() => !add.disabled && !remove.disabled, 'open');
    assertEqual(remove.title, tr('removeParticipant'));
    unmountAll();
  });

  test('a new person gets a sheet and a round, and the focus is on the name', async () => {
    const h = await mount({ ...FULL, ideas: [] });
    h.$('[data-action="add-participant"]').click();
    await until(() => document.activeElement?.getAttribute('data-field') === 'name', 'focus');
    await until(() => all(h, '[data-sheet]').length === 4 && all(h, '[data-round]').length === 4, 'sheet and round');
    unmountAll();
  });

  test('a new name appears on the sheets', async () => {
    const h = await mount(FULL);
    type(h.$('[data-participant="kim"] [data-field="name"]'), 'Zoë');
    await until(() => h.text(sheet('kim', '[data-sheet-title]')) === tr('sheetOf', { name: 'Zoë' }), 'title');
    unmountAll();
  });

  test('at the limits the buttons name the limit', async () => {
    const people = (/** @type {number} */ n) => ({ question: '', ideas: [], participants: Array.from({ length: n }, (_, i) => ({ id: `x${i}`, name: '' })) });
    const full = await mount(people(8));
    assertEqual(full.$('[data-action="add-participant"]').title, tr('maxParticipants'));
    const few = await mount(people(2));
    assertEqual(few.$('[data-action="remove-participant"]').title, tr('minParticipants'));
    unmountAll();
  });
});

suite('brainwriting view — selection', () => {
  test('lists the written ideas with their writer; a mark counts and keeps the order', async () => {
    const h = await mount({ ...FULL, tab: 'select' });
    assertEqual(h.$('[data-view="collect"]'), null);
    assertDeepEqual(shown(h, 'idea'), ['Second oven', 'Prepare dough at noon', 'Oven with two belts']);
    assertDeepEqual(shown(h, 'writer'), ['Anna', 'Anna', 'Ben']);
    assertEqual(h.text('[data-kpi="selected"]'), '2');
    h.$('[data-choice="i2"] [data-field="selected"]').click();
    await until(() => h.text('[data-kpi="selected"]') === '3', 'counted');
    assertDeepEqual(shown(h, 'idea'), ['Second oven', 'Prepare dough at noon', 'Oven with two belts']);
    unmountAll();
  });

  test('after a change of the people the names stay; one who left is named as such', async () => {
    const h = await mount({ ...FULL, tab: 'select' });
    const [anna, ben, kim] = FULL.participants;
    setFields(h.vm().model, { ideas: [FULL.ideas[3]] });
    setFields(h.vm().model, { participants: [kim, ben, anna] });
    await settle();
    assertDeepEqual(shown(h, 'writer'), ['Ben']);
    setFields(h.vm().model, { participants: [anna, kim] });
    await until(() => shown(h, 'writer')[0] === tr('formerParticipant'), 'former');
    unmountAll();
  });

  test('without an idea a sentence says what to do', async () => {
    const h = await mount({ ...FULL, ideas: [], tab: 'select' });
    assertEqual(h.text('[data-empty]'), tr('emptySelection'));
    assertTrue(h.$('table') === null, 'no table');
    unmountAll();
  });
});

suite('brainwriting view — points and groups', () => {
  /** @param {any} el @param {string} value */
  const choose = (el, value) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); };
  const options = (/** @type {any} */ el) => [...el.querySelectorAll('option')].map((o) => o.value);

  test('points go to the shown person; the lists offer only what is left', async () => {
    const h = await mount({ ...FULL, tab: 'select', pointsPerPerson: 3 });
    const own = (/** @type {string} */ id) => h.$(`[data-choice="${id}"] [data-field="points"]`);
    assertDeepEqual([h.$('[data-field="voter"]').value, h.text('[data-points-left]')], ['anna', tr('pointsLeft', { n: 3, max: 3 })]);
    choose(own('i4'), '2');
    await until(() => h.text('[data-points-left]') === tr('pointsLeft', { n: 1, max: 3 }), 'left');
    await settle();
    assertDeepEqual([options(own('i4')), options(own('i1')), own('i4').value], [['0', '1', '2', '3'], ['0', '1'], '2']);
    choose(h.$('[data-field="voter"]'), 'ben');
    await until(() => own('i4').value === '0', 'own points of Ben');
    choose(own('i4'), '3');
    await until(() => shown(h, 'points')[2] === '5', 'total');
    assertDeepEqual(shown(h, 'points'), ['0', '0', '5']);
    h.$('[data-sort="points"]').click();
    await until(() => shown(h, 'idea')[0] === 'Oven with two belts', 'sorted');
    assertEqual(own('i4').value, '3');
    assertEqual(h.notes.length, 0);
    unmountAll();
  });

  test('an emptied idea stays as long as it has points', async () => {
    const h = await mount({ ...FULL, tab: 'select', ideas: FULL.ideas.map((i) => (i.id === 'i3' ? { ...i, points: { anna: 1 } } : i)) });
    assertEqual(shown(h, 'idea').length, 4);
    choose(h.$('[data-choice="i3"] [data-field="points"]'), '0');
    await until(() => shown(h, 'idea').length === 3, 'gone');
    unmountAll();
  });

  test('a new group is named, takes ideas and shows its sums', async () => {
    const h = await mount({ ...FULL, tab: 'select' });
    h.$('[data-action="add-group"]').click();
    await until(() => document.activeElement?.getAttribute('data-field') === 'group-name', 'focus');
    type(document.activeElement, 'Ofen');
    const { id } = h.vm().model.groups[0];
    await until(() => options(h.$('[data-choice="i1"] [data-field="group"]')).length === 2, 'offered');
    for (const i of ['i1', 'i4']) choose(h.$(`[data-choice="${i}"] [data-field="group"]`), id);
    await until(() => h.text('[data-group-sums]') === tr('groupSums', { ideas: 2, points: 0 }), 'sums');
    choose(h.$('[data-choice="i4"] [data-field="group"]'), '');
    await until(() => h.text('[data-group-sums]') === tr('groupSums', { ideas: 1, points: 0 }), 'taken out');
    unmountAll();
  });
});

suite('brainwriting view — timer', () => {
  test('starts, holds, goes on after a remount, reports the end once and starts over', async () => {
    const real = Date.now;
    let ahead = 0;
    Date.now = () => real() + ahead;
    try {
      let h = await mount(FULL);
      const button = () => h.$('[data-action="toggle-timer"]');
      assertDeepEqual([h.text('[data-timer]'), button().textContent], ['5:00', tr('timerStart')]);
      button().click();
      await until(() => button().textContent === tr('timerPause'), 'running');
      ahead = 60_000;
      await until(() => h.text('[data-timer]') === '4:00', 'one minute');
      button().click();
      ahead = 90_000;
      await until(() => button().textContent === tr('timerStart'), 'held');
      await settle();
      assertEqual(h.text('[data-timer]'), '4:00');
      button().click();
      h = await mount(FULL);
      ahead = 150_000;
      await until(() => h.text('[data-timer]') === '3:00', 'goes on');
      ahead = 400_000;
      await until(() => h.notes.length === 1, 'end');
      await new Promise((r) => setTimeout(r, 300));
      assertDeepEqual([h.text('[data-timer]'), h.notes], ['0:00', [[tr('timeUp'), 'info']]]);
      const other = await mountNext(FULL, 'bw-2');
      assertEqual(other.text('[data-timer]'), '5:00');
      h.$('[data-action="reset-timer"]').click();
      await until(() => h.text('[data-timer]') === '5:00', 'reset');
      assertEqual(button().textContent, tr('timerStart'));
    } finally { Date.now = real; unmountAll(); }
  });
});

suite('brainwriting view — blank sheets', () => {
  test('prints a page per person without ideas, named by the rotation, and clears up', async () => {
    const h = await mount({ ...FULL, question: '<b>Pizza?</b>' });
    const real = window.print;
    let printed = 0;
    window.print = () => { printed++; };
    try {
      h.$('[data-action="print-sheets"]').click();
      h.$('[data-action="print-sheets"]').click();
      const pages = [...document.querySelectorAll('.brainwriting-print__sheet')];
      assertDeepEqual([printed, pages.length], [2, 3]);
      const cells = [...pages[1].querySelectorAll('tbody tr')].map((r) => [...r.cells].map((c) => c.textContent));
      assertDeepEqual(cells, [['1', 'Ben', '', '', ''], ['2', 'Person 3', '', '', ''], ['3', 'Anna', '', '', '']]);
      assertDeepEqual([pages[1].querySelector('h1').textContent, pages[1].querySelector('p').textContent], ['<b>Pizza?</b>', tr('sheetOf', { name: 'Ben' })]);
      window.dispatchEvent(new Event('afterprint'));
      assertEqual(document.querySelector('.brainwriting-print'), null);
      h.$('[data-action="print-sheets"]').click();
      unmountAll();
      assertEqual(document.querySelector('.brainwriting-print'), null);
    } finally { window.print = real; unmountAll(); }
  });
});

suite('brainwriting view — hand-over', () => {
  /** A project with other instances: `list`, `read` and the stacks sent. @param {Record<string, any>} others @param {any} answer */
  const project = (others, answer) => {
    /** @type {any[][]} */
    const calls = [];
    return {
      calls,
      instances: {
        list: (/** @type {any} */ { modules }) => Object.entries(others).filter(([, o]) => modules.includes(o.module)).map(([instanceId]) => ({ instanceId })),
        read: async (/** @type {string} */ id) => structuredClone(others[id].read),
        interact: async (/** @type {any} */ stack) => { calls.push(JSON.parse(JSON.stringify(stack))); return answer; },
      },
    };
  };
  const SELECT = { ...FULL, tab: 'select' };
  /** @param {any} h @returns {any[]} the opened instances */
  const watchOpened = (h) => { /** @type {any[]} */ const opened = []; h.eventBus.on('module:activated', (/** @type {any} */ x) => opened.push(x.instanceId)); return opened; };

  test('without a selected idea both buttons say what to do', async () => {
    const h = await mount({ ...SELECT, ideas: FULL.ideas.map((i) => ({ ...i, selected: i.id === 'i3' })) });
    for (const name of ['to-solution-selection', 'to-morphological-box']) {
      const b = h.$(`[data-action="${name}"]`);
      assertDeepEqual([b.disabled, b.title], [true, tr('handoverNeedsSelection')]);
    }
    unmountAll();
  });

  test('a new target is created, filled and opened, with the number of ideas', async () => {
    for (const [name, module] of [['to-solution-selection', 'solution-selection'], ['to-morphological-box', 'morphological-box']]) {
      const p = project({}, { ok: true, results: [{ result: { instanceId: 'new' } }, {}] });
      const h = await mount(SELECT, { instances: p.instances });
      const opened = watchOpened(h);
      h.$(`[data-action="${name}"]`).click();
      await until(() => opened.length === 1, 'opened');
      assertDeepEqual([opened[0], ...p.calls[0].map((a) => a.module)], ['new', module, module]);
      assertDeepEqual(h.notes, [[tr('handoverDone', { n: 2 }), 'success']]);
    }
    unmountAll();
  });

  test('with nothing new the target opens without a write', async () => {
    const alternatives = ['i1', 'i4'].map((conceptId) => ({ origin: { instanceId: 'bw-1', conceptId } }));
    const p = project({ s: { module: 'solution-selection', read: { alternatives } } }, { ok: true, results: [] });
    const h = await mount(SELECT, { instances: p.instances });
    const opened = watchOpened(h);
    h.$('[data-action="to-solution-selection"]').click();
    await until(() => opened.length === 1, 'opened');
    assertDeepEqual([opened, p.calls, h.notes], [['s'], [], [[tr('handoverNothingNew'), 'info']]]);
    unmountAll();
  });

  test('too many ideas and a failed stack are reported and open nothing', async () => {
    const full = { s: { module: 'solution-selection', read: { alternatives: Array.from({ length: 11 }, () => ({ origin: null })) } } };
    const { warn, error } = console;
    console.warn = () => {};
    console.error = () => {};
    try {
      for (const [others, text, calls] of /** @type {[any, string, number][]} */ ([[full, tr('handoverTooMany', { n: 2, free: 1 }), 0], [{}, tr('handoverFailed'), 1]])) {
        const p = project(others, { ok: false, results: [] });
        const h = await mount(SELECT, { instances: p.instances });
        const opened = watchOpened(h);
        h.$('[data-action="to-solution-selection"]').click();
        await until(() => h.notes.length === 1, 'message');
        assertTrue(h.notes[0][0].includes(text), h.notes[0][0]);
        assertDeepEqual([h.notes[0][1], opened.length, p.calls.length], ['error', 0, calls]);
      }
    } finally { Object.assign(console, { warn, error }); }
    unmountAll();
  });
});
