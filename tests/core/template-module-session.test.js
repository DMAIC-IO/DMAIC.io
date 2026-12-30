/**
 * What a view finds on its return after it left the DOM: kept UI state, task
 * results, scroll positions (core/template-module.js with ctx.session).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { createModule } from '../../js/core/template-module.js';
import { asyncTask } from '../../js/core/async-task.js';
import { createSessionStore } from '../../js/core/session-state.js';
import { defineModel, defineState, command, text, number, list } from '../../js/core/model.js';

const Doc = () => class extends defineModel({
  fields: { name: text({ default: '' }), n: number({ default: 0 }) },
  commands: { inc: command({ params: {}, run() { this.n += 1; } }) },
}) {};

const Ui = defineState({
  filter: text(), open: list(text()), menu: text(),
}, { keep: ['filter', 'open'], drop: ['menu'] });

let seq = 0;
const flush = async () => { await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); };
const frames = async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };

/**
 * @param {{ base?: object, view?: Function, html?: string, session?: object, saved?: object, language?: string }} [o]
 */
async function mount({ base = {}, view = () => ({}), html = '<span x-text="model.n"></span>', session, saved } = {}) {
  if (!Alpine.version) Alpine.start();
  const id = `session-test-${++seq}`;
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', `js/modules/${id}/resources/view.html`);
  tpl.innerHTML = `<div x-data="sessionTest${seq}">${html}</div>`;
  document.body.append(tpl);
  const store = { state: Object.freeze(saved ?? { name: 'start', n: 0 }), writes: [] };
  const mod = createModule({ descriptor: { id, phase: 'define' }, Model: Doc(), State: Ui, view, ...base });
  const container = document.createElement('div');
  document.body.append(container);
  const context = {
    instanceId: `s${seq}`,
    session,
    stateManager: {
      getModuleState: () => store.state,
      setModuleState: (_id, s) => {
        const json = JSON.stringify(s);
        if (json !== JSON.stringify(store.state)) store.writes.push(json);
        store.state = Object.freeze(JSON.parse(json));
      },
      getProjectCycle: () => 'dmaic',
      get: () => undefined,
    },
    i18n: { t: (k) => k, tf: () => (k) => k, getLanguage: () => 'de' },
    eventBus: { on() {}, off() {}, emit() {} },
    notify() {},
    dialog: { confirm: async () => true },
    theme: 'light',
    language: 'de',
  };
  await mod.init(container, context);
  await flush();
  const data = () => Alpine.$data(container.querySelector('[x-data]'));
  return { mod, container, context, data, store, remove() { Alpine.destroyTree(container); container.remove(); tpl.remove(); } };
}

/** What the workspace does with a view that is no longer active. */
async function detach({ mod, container }) {
  mod.captureScroll();
  Alpine.destroyTree(container);
  container.remove();
  await flush();
}
async function attach({ container }) { document.body.append(container); Alpine.initTree(container); await flush(); }

suite('session state — UI state', () => {
  test('kept fields come back, dropped ones have their default', async () => {
    const m = await mount();
    Object.assign(m.data().state, { filter: 'abc', open: ['a', 'b'], menu: 'x' });
    await detach(m);
    await attach(m);
    assertDeepEqual({ ...m.data().state }, { filter: 'abc', open: ['a', 'b'], menu: '' });
    m.remove();
  });

  test('init of the view sees the kept value', async () => {
    const seen = [];
    const m = await mount({ view: () => ({ init() { seen.push(this.state.filter); } }) });
    m.data().state.filter = 'abc';
    await detach(m);
    await attach(m);
    assertDeepEqual(seen, ['', 'abc']);
    m.remove();
  });

  test('a new instance with the same session finds it, also when the saved state is set once more', async () => {
    const session = createSessionStore().of('p', 'i');
    const first = await mount({ session });
    first.data().state.filter = 'abc';
    await first.mod.destroy();
    first.remove();
    const second = await mount({ session });
    second.mod.setState(second.store.state);
    await flush();
    assertEqual(second.data().state.filter, 'abc');
    second.remove();
  });

  test('a replaced state discards the session state', async () => {
    const m = await mount();
    m.data().state.filter = 'abc';
    m.mod.setState({ name: 'example', n: 5 });
    await flush();
    assertEqual(m.data().state.filter, '');
    await detach(m);
    await attach(m);
    assertEqual(m.data().state.filter, '');
    m.remove();
  });

  test('a state replaced while the view is away discards it too', async () => {
    const m = await mount();
    m.data().state.filter = 'abc';
    await detach(m);
    m.mod.setState({ name: 'example', n: 5 });
    await attach(m);
    assertEqual(m.data().state.filter, '');
    m.remove();
  });

  test('a language change keeps the UI state', async () => {
    const m = await mount();
    m.data().state.filter = 'abc';
    m.mod.onLanguageChange();
    await flush();
    assertEqual(m.data().state.filter, 'abc');
    m.remove();
  });

  test('ctx.restored tells init whether kept values were set', async () => {
    const seen = [];
    const m = await mount({ view: (ctx) => ({ init() { seen.push(ctx.restored); } }) });
    await detach(m);
    await attach(m);
    m.mod.setState({ name: 'example', n: 5 });
    await flush();
    assertDeepEqual(seen, [false, true, false]);
    m.remove();
  });

  test('ctx.session is handed to the view and outlives it', async () => {
    let ctxSession;
    const m = await mount({ view: (ctx) => ({ init() { ctxSession = ctx.session; } }) });
    const file = { buffer: new Uint8Array(2) };
    ctxSession.set('file', file);
    await detach(m);
    await attach(m);
    assertTrue(ctxSession.get('file') === file);
    m.remove();
  });
});

suite('session state — dropStaleState', () => {
  const view = (calls) => () => ({ init() { calls.push('init'); }, dropStaleState() { calls.push(`stale:${this.state.filter}`); } });

  test('is not called when the saved state is the one the view left', async () => {
    const calls = [];
    const m = await mount({ view: view(calls) });
    await detach(m);
    await attach(m);
    assertDeepEqual(calls, ['init', 'init']);
    m.remove();
  });

  test('is called once after init when it changed meanwhile', async () => {
    const calls = [];
    const m = await mount({ view: view(calls) });
    m.data().state.filter = 'gone';
    await detach(m);
    m.context.stateManager.setModuleState('', { name: 'other', n: 3 });
    await attach(m);
    assertDeepEqual(calls, ['init', 'init', 'stale:gone']);
    await detach(m);
    await attach(m);
    assertDeepEqual(calls, ['init', 'init', 'stale:gone', 'init']);
    m.remove();
  });
});

suite('session state — task results', () => {
  const tasks = (gate) => ({
    asyncTasks: {
      sim: asyncTask({ async run() { return { mean: 4 }; } }),
      sum: asyncTask({ auto: true, async run() { const n = this.model.n; await gate(); return n; } }),
    },
  });

  test('the result of a manual task is back if nothing changed', async () => {
    const m = await mount({ base: tasks(async () => {}) });
    await m.data()._asyncTaskHost.start('sim', {});
    await detach(m);
    await attach(m);
    assertDeepEqual(m.data().sim, { mean: 4 });
    m.remove();
  });

  test('it is gone if the saved state changed meanwhile', async () => {
    const m = await mount({ base: tasks(async () => {}) });
    await m.data()._asyncTaskHost.start('sim', {});
    await detach(m);
    m.context.stateManager.setModuleState('', { name: 'other', n: 3 });
    await attach(m);
    assertEqual(m.data().sim, null);
    m.remove();
  });

  test('it is gone after a language change, its texts may be of the old language', async () => {
    const m = await mount({ base: tasks(async () => {}) });
    await m.data()._asyncTaskHost.start('sim', {});
    m.mod.onLanguageChange();
    await flush();
    assertEqual(m.data().sim, null);
    m.remove();
  });

  test('the result of an auto task is shown until the new run is done', async () => {
    let open = () => {};
    let held = false;
    const m = await mount({ base: tasks(() => (held ? new Promise((r) => { open = r; }) : Promise.resolve())) });
    assertEqual(m.data().sum, 0);
    await detach(m);
    m.context.stateManager.setModuleState('', { name: 'start', n: 7 });
    held = true;
    await attach(m);
    assertEqual(m.data().sum, 0);
    open();
    await flush();
    assertEqual(m.data().sum, 7);
    m.remove();
  });
});

suite('session state — scroll position', () => {
  const html = `<div class="box" style="height:50px;overflow:auto"><template x-for="i in rows" :key="i"><p style="height:40px;margin:0">row</p></template></div>`;
  const view = () => ({ rows: Array.from({ length: 20 }, (_, i) => i) });

  test('is back after the first render', async () => {
    const m = await mount({ html, view });
    m.container.querySelector('.box').scrollTop = 300;
    await detach(m);
    await attach(m);
    await frames(2);
    assertEqual(m.container.querySelector('.box').scrollTop, 300);
    m.remove();
  });

  test('waits for content that arrives later', async () => {
    const m = await mount({
      html,
      view: () => ({ rows: Array.from({ length: 20 }, (_, i) => i), late: false }),
    });
    m.container.querySelector('.box').scrollTop = 300;
    await detach(m);
    document.body.append(m.container);
    Alpine.initTree(m.container);
    m.data().rows = [];
    await flush();
    await frames(3);
    assertEqual(m.container.querySelector('.box').scrollTop, 0);
    m.data().rows = Array.from({ length: 20 }, (_, i) => i);
    await flush();
    await frames(3);
    assertEqual(m.container.querySelector('.box').scrollTop, 300);
    m.remove();
  });

  test('a wheel turn ends the wait', async () => {
    const m = await mount({ html, view });
    m.container.querySelector('.box').scrollTop = 300;
    await detach(m);
    document.body.append(m.container);
    Alpine.initTree(m.container);
    m.data().rows = [];
    await flush();
    m.container.querySelector('.box').dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    m.data().rows = Array.from({ length: 20 }, (_, i) => i);
    await flush();
    await frames(3);
    assertEqual(m.container.querySelector('.box').scrollTop, 0);
    m.remove();
  });
});

suite('session state — neither a change nor a step', () => {
  for (const history of [true, false]) {
    test(`detach and attach write nothing new and add no step (history: ${history})`, async () => {
      const m = await mount({ base: history ? { history } : {} });
      m.data().model.inc();
      await flush();
      m.data().state.filter = 'abc';
      const before = m.store.writes.length;
      const undo = m.mod.historyCan('undo');
      await detach(m);
      await attach(m);
      assertEqual(m.store.writes.length, before);
      assertEqual(m.mod.historyCan('undo'), undo);
      if (history) {
        m.mod.historyStep('undo');
        assertEqual(m.data().model.n, 0);
        assertEqual(m.mod.historyCan('undo'), false);
      }
      m.remove();
    });
  }
});
