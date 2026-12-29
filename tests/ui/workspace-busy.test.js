/**
 * A view with a manual run, or one that asks to stay (`keepMounted`), is hidden
 * instead of detached when the user leaves its phase, and released afterwards.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { defineModel, defineState, text, number, boolean } from '../../js/core/model.js';
import { asyncTask } from '../../js/core/async-task.js';
import { mountWorkspace, flush } from './workspace-harness.js';

const Ui = defineState({ filter: text() }, { keep: ['filter'] });

/** A module whose manual run waits for `runs[i].finish(value)`. */
async function open({ phases = { define: ['doc:a', 'doc:b'], measure: ['doc:c'] } } = {}) {
  const runs = [];
  const hold = (/** @type {AbortSignal} */ signal) => new Promise((resolve, reject) => {
    runs.push({ signal, finish: resolve });
    signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
  const doc = {
    Model: class extends defineModel({ fields: { n: number({ default: 0 }), stay: boolean({ default: false }) } }) {},
    State: Ui,
    history: true,
    asyncTasks: {
      calc: asyncTask({ async run(_a, { signal }) { const v = await hold(signal); this.model.n = v; return v; } }),
      live: asyncTask({ auto: true, async run(_a, { signal }) { void this.model.n; await new Promise((r) => { signal.addEventListener('abort', r); }); } }),
    },
    view: () => ({ keepMounted() { return this.model.stay; } }),
    html: '<input class="field" x-model.lazy="state.filter"><div class="box" style="height:50px;overflow:auto"><div style="height:900px"></div></div>',
  };
  const w = await mountWorkspace({ modules: { doc }, phases });
  return { w, runs, start: (id) => w.vm(id)._asyncTaskHost.start('calc') };
}

suite('workspace — busy instances', () => {
  test('a phase switch hides the view of a manual run and detaches it once the run is done', async () => {
    const { w, runs, start } = await open();
    w.vm('a').state.filter = 'abc';
    w.area.querySelector('[data-instance-id="a"] .box').scrollTop = 300;
    const out = start('a');
    await w.phase('measure');
    assertDeepEqual(w.attached(), ['a', 'c']);
    assertDeepEqual(w.shown(), ['c']);
    assertEqual(w.ws.getLiveViewmodel('a')?.asyncTasks.calc.running, true);
    assertEqual(runs[0].signal.aborted, false);
    runs[0].finish(7);
    assertDeepEqual(await out, { status: 'done', value: 7 });
    await flush();
    assertDeepEqual(w.attached(), ['c']);
    assertEqual(w.ws.getLiveViewmodel('a'), null);
    assertEqual(w.sm.getModuleState('a').n, 7);
    await w.phase('define');
    await flush();
    const vm = w.vm('a');
    assertDeepEqual([vm.calc, vm.model.n, vm.state.filter], [7, 7, 'abc']);
    assertEqual(w.area.querySelector('[data-instance-id="a"] .box').scrollTop, 300);
    assertDeepEqual(w.shown(), ['a']);
    await w.remove();
  });

  test('an auto run does not keep the view', async () => {
    const { w } = await open();
    assertEqual(w.vm('a').asyncTasks.live.running, true);
    await w.phase('measure');
    assertDeepEqual(w.attached(), ['c']);
    await w.remove();
  });

  test('back before the end: the same component goes on and is not detached afterwards', async () => {
    const { w, runs, start } = await open();
    const before = w.area.querySelector('[data-instance-id="a"] .field');
    void start('a');
    await w.phase('measure');
    await w.phase('define');
    assertDeepEqual(w.shown(), ['a']);
    runs[0].finish(3);
    await flush();
    assertTrue(w.attached().includes('a'));
    assertTrue(w.area.querySelector('[data-instance-id="a"] .field') === before);
    assertEqual(w.vm('a').calc, 3);
    await w.remove();
  });

  test('a second run started right after the first keeps the view', async () => {
    const { w, runs, start } = await open();
    const first = start('a').then(() => start('a'));
    await w.phase('measure');
    runs[0].finish(1);
    await flush();
    assertDeepEqual(w.attached(), ['a', 'c']);
    runs[1].finish(2);
    await first; await flush();
    assertDeepEqual(w.attached(), ['c']);
    assertEqual(w.sm.getModuleState('a').n, 2);
    await w.remove();
  });

  test('a view that asks to stay is kept until it no longer does', async () => {
    const { w } = await open();
    w.vm('a').model.stay = true;
    await w.phase('measure');
    assertDeepEqual(w.attached(), ['a', 'c']);
    w.vm('a').model.stay = false;
    await flush();
    assertDeepEqual(w.attached(), ['c']);
    await w.remove();
  });

  test('the focused field gives up focus when the phase changes', async () => {
    const { w } = await open();
    const field = /** @type {HTMLInputElement} */ (w.area.querySelector('[data-instance-id="a"] .field'));
    field.focus();
    assertTrue(document.activeElement === field);
    await w.phase('measure');
    assertTrue(document.activeElement !== field);
    await w.remove();
  });

  test('removal cancels the hidden run, and nothing of the instance comes back', async () => {
    const { w, runs, start } = await open();
    const out = start('a');
    await w.phase('measure');
    assertTrue(await w.ws.removeInstance('a'));
    assertDeepEqual(await out, { status: 'cancelled' });
    runs[0].finish(9);
    await flush();
    assertEqual(w.sm.getModuleState('a'), null);
    assertTrue(!w.attached().includes('a'));
    await w.remove();
  });

  test('a project switch cancels the hidden run and writes into neither project', async () => {
    const { w, runs, start } = await open();
    const out = start('a');
    await w.phase('measure');
    await w.project('p2');
    assertDeepEqual(await out, { status: 'cancelled' });
    w.writes.length = 0;
    runs[0].finish(9);
    await flush();
    assertDeepEqual(w.writes, []);
    assertDeepEqual(w.attached(), ['a']);
    await w.remove();
  });

  test('an import during the run is not overwritten when the run ends', async () => {
    const { w, runs, start } = await open();
    void start('a');
    await w.phase('measure');
    w.bus.emit('project:before-import');
    w.sm.epoch += 1;
    w.projects.p1.states.set('a', { n: 50, stay: false });
    runs[0].finish(9);
    await flush();
    assertEqual(w.sm.getModuleState('a').n, 50);
    await w.project('p1');
    assertEqual(w.vm('a').model.n, 50);
    assertEqual(w.vm('a').calc, null);
    await w.remove();
  });

  test('a render of the same phase leaves the shown view in place', async () => {
    const { w } = await open();
    const box = w.area.querySelector('[data-instance-id="a"] .box');
    box.scrollTop = 300;
    w.ws._showPhase('define');
    assertEqual(box.scrollTop, 300);
    await flush();
    assertTrue(w.area.querySelector('[data-instance-id="a"] .box') === box);
    await w.remove();
  });
});
