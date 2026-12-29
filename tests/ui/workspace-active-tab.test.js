/**
 * Only the view of the active tab is in the DOM: a tab switch releases the one
 * before, and it comes back as it was left.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { defineModel, defineState, text, command } from '../../js/core/model.js';
import { mountWorkspace, flush } from './workspace-harness.js';

const Ui = defineState({ filter: text() }, { keep: ['filter'] });

const doc = (extra = {}) => ({
  Model: class extends defineModel({
    fields: { title: text() },
    commands: { rename: command({ params: { value: text() }, run({ value }) { this.title = value; } }) },
  }) {},
  State: Ui,
  history: true,
  view: () => ({}),
  html: '<input class="title" x-model.lazy="model.title"><div class="box" style="height:50px;overflow:auto"><div style="height:900px"></div></div>',
  ...extra,
});
const open = (o = {}) => mountWorkspace({
  modules: { doc: doc(), late: doc(), ...o.modules },
  phases: { define: ['doc:a', 'doc:b', 'late:x', 'doc:d'], measure: ['doc:c'], ...o.phases },
});
const el = (w, id, sel = '') => w.ws._containers.get(id).querySelector(sel || '*');
const undoButton = (w) => w.ws._actionsEl.querySelector('[data-history="undo"]');

suite('workspace — only the active tab in the DOM', () => {
  test('after a switch only the new view is attached, and each comes back as it was left', async () => {
    const w = await open();
    w.vm('a').state.filter = 'A';
    el(w, 'a', '.box').scrollTop = 300;
    await w.tab('b');
    assertDeepEqual(w.attached(), ['b']);
    w.vm('b').state.filter = 'B';
    await w.tab('a');
    await flush();
    assertDeepEqual(w.attached(), ['a']);
    assertDeepEqual(w.shown(), ['a']);
    assertEqual(w.vm('a').state.filter, 'A');
    assertEqual(el(w, 'a', '.box').scrollTop, 300);
    await w.tab('b');
    assertEqual(w.vm('b').state.filter, 'B');
    await w.remove();
  });

  test('a switch there and back writes nothing and leaves the history alone', async () => {
    const w = await open();
    await w.tab('b');
    await w.tab('a');
    w.writes.length = 0;
    await w.tab('b');
    await w.tab('a');
    assertDeepEqual(w.writes, []);
    assertEqual(w.ws.getInstance('a').historyCan('undo'), false);
    await w.remove();
  });

  test('an open edit is committed before the state is saved and the view goes', async () => {
    const w = await open();
    const input = /** @type {HTMLInputElement} */ (el(w, 'a', '.title'));
    const order = [];
    input.addEventListener('blur', () => {
      order.push('blur');
      input.value = 'open';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const { setModuleState } = w.sm;
    w.sm.setModuleState = (id, state) => {
      if (id === 'a') order.push(`${input.isConnected ? 'save' : 'late'}:${state.title}`);
      setModuleState(id, state);
    };
    input.focus();
    await w.tab('b');
    w.sm.setModuleState = setModuleState;
    assertDeepEqual(order.slice(0, 2), ['blur', 'save:open']);
    assertEqual(w.sm.getModuleState('a').title, 'open');
    await w.tab('a');
    assertEqual(w.vm('a').model.title, 'open');
    assertTrue(w.ws.getInstance('a').historyStep('undo'));
    assertEqual(w.vm('a').model.title, '');
    await w.remove();
  });

  test('A → B → C while B still mounts: only C stays, B is released when its mount ends', async () => {
    const w = await open();
    let load;
    w.gates.set('late', new Promise((r) => { load = r; }));
    await w.tab('x');
    await w.tab('d');
    assertDeepEqual(w.shown(), ['d']);
    load();
    await flush();
    assertDeepEqual(w.attached(), ['d']);
    assertEqual(w.ws.getLiveViewmodel('x'), null);
    assertEqual(w.area.querySelectorAll('.module-error').length, 0);
    await w.tab('x');
    assertDeepEqual(w.attached(), ['x']);
    w.vm('x').model.rename({ value: 'ok' });
    await flush();
    assertEqual(w.sm.getModuleState('x').title, 'ok');
    await w.remove();
  });

  test('a phase switch while a view still mounts releases it as well', async () => {
    const w = await open();
    let load;
    w.gates.set('late', new Promise((r) => { load = r; }));
    await w.tab('x');
    await w.phase('measure');
    load();
    await flush();
    assertDeepEqual(w.attached(), ['c']);
    assertEqual(w.vm('x')?.model, undefined);
    await w.remove();
  });

  test('a failed mount keeps its error card and is not tried again', async () => {
    const w = await open();
    let tries = 0;
    const { instantiate } = w.ws._moduleRegistry;
    w.ws._moduleRegistry.instantiate = async (id, container, ...rest) => {
      if (id !== 'late') return instantiate(id, container, ...rest);
      tries += 1;
      container.innerHTML = '<p class="card">failed</p>';
      throw new Error('failed');
    };
    await w.tab('x');
    await w.tab('a');
    assertDeepEqual(w.attached(), ['a']);
    await w.tab('x');
    assertDeepEqual(w.attached(), ['x']);
    assertTrue(w.area.querySelector('.card') !== null);
    assertEqual(tries, 1);
    await w.remove();
  });

  test('the undo button follows the history of the view that came back', async () => {
    const w = await open();
    await w.tab('b');
    await w.tab('a');
    assertEqual(undoButton(w).disabled, true);
    w.vm('a').model.rename({ value: 'new' });
    await flush();
    assertEqual(undoButton(w).disabled, false);
    undoButton(w).click();
    await flush();
    assertEqual(w.vm('a').model.title, '');
    assertEqual(undoButton(w).disabled, true);
    await w.remove();
  });
});
