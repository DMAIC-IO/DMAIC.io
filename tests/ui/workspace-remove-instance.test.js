/**
 * Tests für Workspace.getInstance / removeInstance — der bestätigungsfreie
 * Entfernungspfad, den der API-Client benutzt. _removeModule fragt nach und
 * delegiert dann hierher: ein Pfad, zwei Aufrufer.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import { Workspace } from '../../js/ui/workspace.js';
import { createApiHost } from '../../js/ui/api-host.js';
import { Router } from '../../js/core/router/router.js';
import { EventBus } from '../../js/core/event-bus.js';
import { createApiRuntime } from '../../js/core/api/api-runtime.js';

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
    set: (path, value) => {
      if (path === 'phases') Object.assign(state, value);
      else state[path.slice(7)] = value;
    },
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

  test('refuses structural mutations while this project is conflicted even without a dialog', async () => {
    const { ws, events, removedStates, state, shown } = makeWorkspace({
      define: [{ instanceId: 'fw-1', moduleId: 'five-why', order: 0 },
        { instanceId: 'fw-2', moduleId: 'five-why', order: 1 }],
      measure: [],
    });
    let project = 'conflicted';
    ws._stateManager.hasProjectConflict = () => project === 'conflicted';
    let destroyed = false;
    ws._instances.set('fw-1', { destroy: () => { destroyed = true; } });
    ws._moduleRegistry = { get: () => ({}) };
    const before = structuredClone(state);
    ws._setCustomName('fw-1', 'define', 'too late');
    ws._reorderTab({ instanceId: 'fw-1', moduleId: 'five-why', phase: 'define' }, 'fw-2', false);
    ws.moveTabToPhaseAndShow({ instanceId: 'fw-1', moduleId: 'five-why', phase: 'define' }, 'measure');
    assertEqual(await ws.removeInstance('fw-1'), false);
    assertEqual(destroyed, false);
    assertDeepEqual(state, before);
    assertDeepEqual(events, []);
    assertDeepEqual(removedStates, []);
    assertDeepEqual(shown, []);
    project = 'other';
    ws._setCustomName('fw-1', 'define', 'allowed');
    assertEqual(state.define[0].customName, 'allowed');
    ws._reorderTab({ instanceId: 'fw-1', moduleId: 'five-why', phase: 'define' }, 'fw-2', false);
    assertDeepEqual(state.define.map(record => record.instanceId), ['fw-2', 'fw-1']);
    ws.moveTabToPhaseAndShow({ instanceId: 'fw-1', moduleId: 'five-why', phase: 'define' }, 'measure');
    assertDeepEqual([state.define[0].instanceId, state.measure[0].instanceId], ['fw-2', 'fw-1']);
  });

  test('checks for a conflict raised during an ordinary removal mount wait before teardown', async () => {
    const { ws, state, events } = makeWorkspace();
    const { promise: preparing, resolve: finish } = Promise.withResolvers();
    ws._pending.set('fw-1', preparing);
    ws.whenInstanceReady = () => preparing;
    let blocked = false;
    let destroyed = false;
    ws._stateManager.hasProjectConflict = () => blocked;
    ws._instances.set('fw-1', { destroy: () => { destroyed = true; } });
    const removing = ws.removeInstance('fw-1');
    blocked = true;
    ws._pending.delete('fw-1');
    finish();
    assertEqual(await removing, false);
    assertEqual(destroyed, false);
    assertEqual(state.define.length, 1);
    assertDeepEqual(events, []);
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


suite('api-directed exact workspace activation', () => {
  function fixture({ start = 'define', failRead = false } = {}) {
    const { ws, state } = makeWorkspace({
      define: [{ instanceId: 'original', moduleId: 'five-why' }],
      measure: [
        { instanceId: 'unrequested', moduleId: 'fixture' },
        { instanceId: 'requested', moduleId: 'five-why' },
      ],
    });
    const mounted = [];
    ws._activePhase = start;
    ws._activeInstanceId = start === 'define' ? 'original' : 'requested';
    ws._eventBus = new EventBus();
    ws._stateManager.getActiveProjectId = () => 'p-1';
    ws._stateManager.getModuleState = () => null;
    ws._stateManager.getProjectCycle = () => 'dmaic';
    ws._stateManager.getStructureRevision = () => JSON.stringify(state);
    ws._stateManager.getModuleRevision = () => undefined;
    ws._stateManager.saveNow = () => {};
    ws._stateManager.flushNow = async () => {};
    ws._tabsEl = { replaceChildren() {} };
    ws._moduleArea = { replaceChildren() {}, querySelectorAll: () => [] };
    ws._actionsEl = { replaceChildren() {} };
    ws._actionEffectDisposers = [];
    ws._lastActiveByPhase = new Map();
    ws._showPhase = Workspace.prototype._showPhase;
    ws._persistAllModuleStates = () => {};
    ws._renderTab = () => {};
    ws._renderEmptyState = () => {};
    ws._activateTab = (id) => {
      mounted.push(id); // Beginning activation can start asynchronous module init.
      ws._activeInstanceId = id;
      ws._instances.set(id, { getActionData: () => ({ ping: () => id }) });
    };
    ws.getActiveModuleInfo = () => ({ instanceId: ws._activeInstanceId });
    ws._subscribeEvents();
    let tilePhase = start;
    const dmaicTiles = {
      getActivePhase: () => tilePhase,
      selectPhase: (phase) => {
        tilePhase = phase;
        ws._eventBus.emit('phase:selected', { phase });
      },
    };
    ws._eventBus.on('phase:selected', ({ phase }) => { tilePhase = phase; });
    const defs = [
      { id: 'five-why', phase: 'define', cycles: { dmaic: { phase: 'define' } } },
      { id: 'fixture', phase: 'measure', cycles: { dmaic: { phase: 'measure' } } },
    ];
    const moduleRegistry = { getAll: () => defs, getActiveCycle: () => 'dmaic' };
    const router = new Router({
      stateManager: ws._stateManager, moduleRegistry, eventBus: ws._eventBus, dmaicTiles, workspace: ws,
      pages: new Map(), Alpine: { store: () => null }, win: { history: { pushState() {} } },
    });
    const host = createApiHost({
      stateManager: ws._stateManager, moduleRegistry, eventBus: ws._eventBus, router, workspace: ws,
      nextTick: (fn) => fn(), notify() {}, i18n: { t: (key) => key },
    });
    const runtime = createApiRuntime({
      stateManager: ws._stateManager, moduleRegistry, host, appVersion: '1.0',
      consent: { ensure: async () => ({ ok: true }) },
      i18n: { exists: () => false, t: (key) => key, getLanguage: () => 'en' },
      registry: { 'five-why': { available: true, actions: { read: { params: [] }, ping: { params: [], target: 'viewmodel' } }, fields: {} } },
      instances: { read: async () => { if (failRead) throw new Error('test read failure'); return {}; } },
    });
    const local = runtime.createLocalApiClient({ projectId: 'p-1', authorized: () => true });
    return { ws, host, mounted, state, dmaicTiles, local };
  }

  test('a scoped explicit or delayed Viewmodel open switches phase without activating the fallback', async () => {
    for (const open of [
      ({ local }) => local.interact({ op: 'instance.open', instance: 'requested' }),
      // Reading does not mount; only the viewmodel action opens the view.
      ({ local }) => local.interact(['read', 'ping'].map((method) => ({ op: 'instance.call', instance: 'requested', method }))),
    ]) {
      const made = fixture();
      const { ws, mounted, dmaicTiles } = made;
      const out = await open(made);
      assertEqual(out.ok, true, JSON.stringify(out));
      assertDeepEqual(mounted, ['requested']);
      assertEqual(ws._activeInstanceId, 'requested');
      assertEqual(dmaicTiles.getActivePhase(), 'measure');
    }
  });

  test('unscoped navigation retains its phase fallback', async () => {
    const { host, mounted } = fixture();
    await host.openInstance('requested');
    assertDeepEqual(mounted, ['unrequested', 'requested']);
  });

  test('a scoped removal neither opens a different phase nor activates a replacement tab', async () => {
    for (const start of ['define', 'measure']) {
      const { local, ws, mounted, state } = fixture({ start });
      await local.interact({ op: 'project.read' });
      assertEqual((await local.interact({ op: 'module.remove', instance: 'requested' })).ok, true);
      assertDeepEqual(mounted, []);
      assertEqual(ws._activePhase, start);
      assertEqual(ws._activeInstanceId, start === 'define' ? 'original' : null);
      assertDeepEqual(state.measure.map((entry) => entry.instanceId), ['unrequested']);
    }
  });

  test('unscoped removal retains its replacement tab', async () => {
    const { host, mounted } = fixture({ start: 'measure' });
    assertEqual(await host.removeInstance('requested'), true);
    assertDeepEqual(mounted, ['unrequested']);
  });

  test('a scoped rollback restores the removed tab without activating a fallback', async () => {
    const { local, mounted, ws, state } = fixture({ start: 'measure', failRead: true });
    await local.interact({ op: 'project.read' });
    const result = await local.interact([
      { op: 'module.remove', instance: 'requested' },
      { op: 'instance.call', instance: 'original', method: 'read' },
    ]);
    assertEqual(result.rolledBack, true);
    assertDeepEqual(state.measure.map((entry) => entry.instanceId), ['unrequested', 'requested']);
    assertDeepEqual(mounted, []);
    assertEqual(ws._activeInstanceId, null);
  });
});
