/**
 * Tests für Workspace.getInstance / removeInstance — der bestätigungsfreie
 * Entfernungspfad, den der Agent benutzt. _removeModule fragt nach und
 * delegiert dann hierher: ein Pfad, zwei Aufrufer.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import { Workspace } from '../../js/ui/workspace.js';

/** Minimaler Workspace ohne DOM. */
function makeWorkspace(phases = { define: [{ instanceId: 'fw-1', moduleId: 'five-why', order: 0 }] }) {
  const ws = Object.create(Workspace.prototype);
  const events = [];
  const removedStates = [];
  const savedStates = [];
  const shown = [];
  const state = structuredClone(phases);
  ws._instances = new Map();
  ws._containers = new Map();
  ws._pending = new Map();
  ws._activePhase = 'define';
  ws._eventBus = { emit: (name, payload) => events.push([name, payload]) };
  ws._stateManager = {
    isCompleted: () => false,
    get: (path) => (path === 'phases' ? state : path.startsWith('phases.') ? state[path.slice(7)] : undefined),
    set: (path, value) => { state[path.slice(7)] = value; },
    removeModuleState: (id) => removedStates.push(id),
    setModuleState: (id, value) => savedStates.push([id, value]),
  };
  ws._showPhase = (phase) => { shown.push(phase); };
  return { ws, events, removedStates, savedStates, shown, state };
}

suite('workspace getInstance', () => {
  test('liefert die lebende Instanz', () => {
    const { ws } = makeWorkspace();
    const inst = { id: 'five-why' };
    ws._instances.set('fw-1', inst);
    assertEqual(ws.getInstance('fw-1'), inst);
  });

  test('liefert null für eine nicht gemountete Instanz', () => {
    const { ws } = makeWorkspace();
    assertEqual(ws.getInstance('nope'), null);
  });
});

suite('workspace removeInstance', () => {
  test('entfernt Zustand, Eintrag und Instanz und emittiert module:removed', async () => {
    const { ws, events, removedStates, shown, state } = makeWorkspace();
    let destroyed = false;
    ws._instances.set('fw-1', { destroy: async () => { destroyed = true; } });
    const ok = await ws.removeInstance('fw-1');
    assertEqual(ok, true);
    assertTrue(destroyed, 'destroy() wurde aufgerufen');
    assertEqual(ws._instances.has('fw-1'), false);
    assertDeepEqual(state.define, []);
    assertDeepEqual(removedStates, ['fw-1']);
    assertDeepEqual(events, [['module:removed', { moduleId: 'five-why', phase: 'define', instanceId: 'fw-1' }]]);
    assertDeepEqual(shown, ['define']);
  });

  test('funktioniert auch ohne gemountete Instanz', async () => {
    const { ws, state } = makeWorkspace();
    assertEqual(await ws.removeInstance('fw-1'), true);
    assertDeepEqual(state.define, []);
  });

  test('a scoped removal cannot write to a different project after mount preparation awaits', async () => {
    const newRecord = { instanceId: 'other-1', moduleId: 'five-why', order: 0 };
    const { ws, events, removedStates, state } = makeWorkspace({
      define: [{ instanceId: 'fw-1', moduleId: 'five-why', order: 0 },
        { instanceId: 'old-2', moduleId: 'five-why', order: 1 }],
    });
    const { promise: preparing, resolve: releasePreparation } = Promise.withResolvers();
    ws._pending.set('fw-1', preparing);
    let active = 'p-1';
    const pending = ws.removeInstance('fw-1', () => active === 'p-1');
    active = 'p-2';
    state.define = [newRecord];
    ws._pending.delete('fw-1');
    releasePreparation();
    assertEqual(await pending, false);
    assertDeepEqual(state.define, [newRecord]);
    assertDeepEqual(events, []);
    assertDeepEqual(removedStates, []);
  });

  test('revocation during preparation prevents even beginning teardown', async () => {
    const { ws, events, removedStates, shown, state } = makeWorkspace();
    const before = structuredClone(state.define);
    const { promise: preparing, resolve: releasePreparation } = Promise.withResolvers();
    ws._pending.set('fw-1', preparing);
    let destroyed = false;
    const inst = { destroy: () => { destroyed = true; } };
    ws._instances.set('fw-1', inst);
    const controller = new AbortController();
    const pending = ws.removeInstance('fw-1', () => true, () => !controller.signal.aborted);
    controller.abort();
    ws._pending.delete('fw-1');
    releasePreparation();
    assertEqual(await pending, false);
    assertEqual(ws.getInstance('fw-1'), inst);
    assertEqual(destroyed, false);
    assertDeepEqual(state.define, before);
    assertDeepEqual(events, []);
    assertDeepEqual(removedStates, []);
    assertDeepEqual(shown, []);
  });

  test('scoped removal commits and marks the journal before starting asynchronous cleanup', async () => {
    const { ws, events, removedStates, state } = makeWorkspace();
    const { promise: cleanup, resolve: finishCleanup } = Promise.withResolvers();
    const { promise: started, resolve: startCleanup } = Promise.withResolvers();
    const timeline = [];
    ws._instances.set('fw-1', {
      disarmPersistence: () => { timeline.push('disarmed'); },
      destroy: async () => {
        timeline.push('destroy');
        startCleanup();
        await cleanup;
        timeline.push('clean');
      },
    });
    const ctrl = new AbortController();
    const removing = ws.removeInstance('fw-1', () => true, () => !ctrl.signal.aborted, () => { timeline.push('marked'); });
    await Promise.race([started, removing]);
    const removed = await Promise.race([removing, Promise.resolve('blocked by cleanup')]);
    ctrl.abort();
    finishCleanup();
    await cleanup;
    assertEqual(removed, true);
    assertDeepEqual(timeline, ['disarmed', 'marked', 'destroy', 'clean']);
    assertDeepEqual(state.define, []);
    assertDeepEqual(removedStates, ['fw-1']);
    assertDeepEqual(events, [['module:removed', { moduleId: 'five-why', phase: 'define', instanceId: 'fw-1' }]]);
  });

  test('liefert false für eine unbekannte Instanz und verändert nichts', async () => {
    const { ws, events, state } = makeWorkspace();
    assertEqual(await ws.removeInstance('nope'), false);
    assertDeepEqual(events, []);
    assertEqual(state.define.length, 1);
  });

  test('verweigert im abgeschlossenen Projekt', async () => {
    const { ws, state } = makeWorkspace();
    ws._stateManager.isCompleted = () => true;
    assertEqual(await ws.removeInstance('fw-1'), false);
    assertEqual(state.define.length, 1);
  });

  test('ein werfendes destroy() hält die Entfernung nicht auf', async () => {
    const { ws, state } = makeWorkspace();
    ws._instances.set('fw-1', { destroy: async () => { throw new Error('boom'); } });
    assertEqual(await ws.removeInstance('fw-1'), true);
    assertDeepEqual(state.define, []);
  });
});

suite('workspace restoreInstance', () => {
  const two = {
    define: [
      { instanceId: 'fw-1', moduleId: 'five-why', order: 0 },
      { instanceId: 'fw-2', moduleId: 'five-why', order: 1, customName: 'Zwei' },
    ],
  };

  test('bringt eine entfernte Instanz mit derselben Id an ihre Stelle zurück', async () => {
    const { ws, events, savedStates, state } = makeWorkspace(two);
    const before = structuredClone(state.define);
    const record = structuredClone(state.define[0]);
    await ws.removeInstance('fw-1');
    events.length = 0;
    const ok = await ws.restoreInstance({
      instanceId: 'fw-1', module: 'five-why', phase: 'define', state: { why: ['a'] }, record, index: 0,
    });
    assertEqual(ok, true);
    assertDeepEqual(state.define, before);
    assertDeepEqual(savedStates, [['fw-1', { why: ['a'] }]]);
    // Ohne Sprung: die Ansicht bleibt, wo sie ist.
    assertDeepEqual(events, [['module:added', { moduleId: 'five-why', phase: 'define', instanceId: 'fw-1', silent: true }]]);
  });

  test('ohne Eintrag hängt sie einen neuen ans Ende', async () => {
    const { ws, state, savedStates } = makeWorkspace();
    await ws.restoreInstance({ instanceId: 'fw-9', module: 'five-why', phase: 'define', state: null });
    assertDeepEqual(state.define.at(-1), { instanceId: 'fw-9', moduleId: 'five-why', order: 1 });
    assertDeepEqual(savedStates, []);
  });

  test('eine vorhandene Id wird nicht verdoppelt', async () => {
    const { ws, events, state } = makeWorkspace();
    assertEqual(await ws.restoreInstance({ instanceId: 'fw-1', module: 'five-why', phase: 'define', state: {} }), false);
    assertEqual(state.define.length, 1);
    assertDeepEqual(events, []);
  });

  test('verweigert im abgeschlossenen Projekt', async () => {
    const { ws, state } = makeWorkspace({ define: [] });
    ws._stateManager.isCompleted = () => true;
    assertEqual(await ws.restoreInstance({ instanceId: 'fw-1', module: 'five-why', phase: 'define', state: {} }), false);
    assertDeepEqual(state.define, []);
  });
});
