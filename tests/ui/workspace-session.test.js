/**
 * The workspace hands every view its session entry and throws it away when the
 * instance or its project goes (core/session-state.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { defineModel, defineState, text, number } from '../../js/core/model.js';
import { mountWorkspace, flush } from './workspace-harness.js';

const Ui = defineState({ filter: text() }, { keep: ['filter'] });
const doc = () => ({
  Model: class extends defineModel({ fields: { n: number({ default: 0 }) } }) {},
  State: Ui,
  view: () => ({}),
  html: '<div class="box" style="height:50px;overflow:auto"><div style="height:900px"></div></div>',
});
const open = () => mountWorkspace({ modules: { doc: doc() }, phases: { define: ['doc:a', 'doc:b'], measure: ['doc:c'] } });

suite('workspace — session state', () => {
  test('a view comes back from a phase switch as it was left', async () => {
    const w = await open();
    w.vm('a').state.filter = 'abc';
    w.area.querySelector('.box').scrollTop = 300;
    await w.phase('measure');
    await w.phase('define');
    await flush();
    assertEqual(w.vm('a').state.filter, 'abc');
    assertEqual(w.area.querySelector('[data-instance-id="a"] .box').scrollTop, 300);
    await w.remove();
  });

  test('each project has its own, also with the same instance ids', async () => {
    const w = await open();
    w.vm('a').state.filter = 'one';
    w.area.querySelector('.box').scrollTop = 300;
    await w.project('p2');
    assertEqual(w.vm('a').state.filter, '');
    w.vm('a').state.filter = 'two';
    await w.project('p1');
    await flush();
    assertEqual(w.vm('a').state.filter, 'one');
    assertEqual(w.area.querySelector('.box').scrollTop, 300);
    await w.remove();
  });

  test('a removed instance that is restored starts with the defaults', async () => {
    for (const scoped of [false, true]) {
      const w = await open();
      w.vm('a').state.filter = 'abc';
      assertTrue(await w.ws.removeInstance('a', scoped ? () => true : undefined));
      await w.ws.restoreInstance({ instanceId: 'a', module: 'doc', phase: 'define', state: { n: 1 }, index: 0 });
      await w.tab('a');
      assertEqual(w.vm('a').state.filter, '');
      await w.remove();
    }
  });

  test('a deleted project leaves nothing behind', async () => {
    const w = await open();
    w.vm('a').state.filter = 'abc';
    await w.project('p2');
    w.bus.emit('project:deleted', { projectId: 'p1' });
    await w.project('p1');
    assertEqual(w.vm('a').state.filter, '');
    await w.remove();
  });

  test('an import that replaces the states discards what the views left', async () => {
    const w = await open();
    w.vm('a').state.filter = 'abc';
    await w.phase('measure');
    w.bus.emit('project:before-import');
    w.sm.epoch += 1;
    await w.project('p1');
    assertEqual(w.vm('a').state.filter, '');
    await w.remove();
  });

  test('a headless mount neither sees nor leaves session state of the instance', async () => {
    const w = await open();
    w.vm('a').state.filter = 'abc';
    await w.phase('measure');
    const contexts = [];
    const { instantiate } = w.ws._moduleRegistry;
    w.ws._moduleRegistry.instantiate = (id, el, ctx, ...rest) => { contexts.push(ctx); return instantiate(id, el, ctx, ...rest); };
    const inst = await w.ws.instantiateDetached('a', 'doc');
    contexts[0].session.set('x', 1);
    await w.ws.disposeDetached('a', inst);
    assertEqual(w.ws._sessions.of('p1', 'a').get('x'), undefined);
    await w.phase('define');
    assertEqual(w.vm('a').state.filter, '');
    await w.remove();
  });

  test('two instances of one module keep their own', async () => {
    const w = await open();
    w.vm('a').state.filter = 'A';
    await w.tab('b');
    w.vm('b').state.filter = 'B';
    await w.phase('measure');
    await w.phase('define');
    await w.tab('a');
    const a = w.vm('a').state.filter;
    await w.tab('b');
    assertDeepEqual([a, w.vm('b').state.filter], ['A', 'B']);
    await w.remove();
  });

  test('a completed project keeps the view fields of the model, which it does not save', async () => {
    const paged = {
      Model: class extends defineModel({ fields: { n: number({ default: 0 }) }, view: { page: text({ default: 'one' }) } }) {},
      view: () => ({}),
    };
    const w = await mountWorkspace({ modules: { doc: paged }, phases: { define: ['doc:a', 'doc:b'] }, states: { a: { n: 1, page: 'one' } } });
    w.sm.completed = true;
    w.vm('a').model.page = 'two';
    await w.tab('b');
    await w.tab('a');
    assertEqual(w.vm('a').model.page, 'two');
    assertEqual(w.sm.getModuleState('a').page, 'one');
    // Reopened and changed by someone else meanwhile: the saved state wins.
    await w.tab('b');
    w.sm.completed = false;
    w.sm.setModuleState('a', { n: 2, page: 'three' });
    await w.tab('a');
    assertDeepEqual([w.vm('a').model.n, w.vm('a').model.page], [2, 'three']);
    await w.remove();
  });
});
