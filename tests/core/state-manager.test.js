/**
 * Tests for js/core/state-manager.js. DOM-free — runs in the node lane (with
 * its localStorage stand-in). Tests that need real IndexedDB are in
 * state-manager-idb.test.js.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertThrows } from '../test-utils.js';
import { EventBus } from '../../js/core/event-bus.js';
import { StateManager, withChartEdit } from '../../js/core/state-manager.js';
import { StorageAdapter } from '../../js/core/storage/storage-adapter.js';
import { ModuleRegistry } from '../../js/core/module-registry.js';
import { VERSION } from '../../js/core/version.js';
import { stripPatch } from '../../js/core/version-utils.js';

// Match the StateManager's own per-version LS namespace so tests survive
// MAJOR.MINOR bumps without edits.
const LS_PREFIX = `dmike_v${stripPatch(VERSION)}_`;

suite('StateManager — project:deleted', () => {
  test('is reported for a deleted project, not for a refused deletion', async () => {
    const bus = new EventBus();
    const sm = new StateManager(bus);
    const seen = [];
    bus.on('project:deleted', ({ projectId }) => seen.push(projectId));
    await sm.load();
    const keep = sm.createProject('__kept__', 'dmaic');
    const id = sm.createProject('__deleted__', 'dmaic');
    await sm.switchProject(keep);
    await sm.deleteProject('no-such-project');
    await sm.deleteProject(id);
    assertDeepEqual(seen, [id]);
    await sm.deleteProject(keep);
  });
});

suite('StateManager', () => {
  test('get/set: dot-path write and read', () => {
    const sm = new StateManager(new EventBus());
    sm.set('settings.language', 'en');
    assertEqual(sm.get('settings.language'), 'en');
  });

  test('get: returns undefined for unknown path', () => {
    const sm = new StateManager(new EventBus());
    assertEqual(sm.get('nonexistent.path'), undefined);
  });

  test('set: creates nested keys if missing', () => {
    const sm = new StateManager(new EventBus());
    sm.set('foo.bar.baz', 42);
    assertEqual(sm.get('foo.bar.baz'), 42);
  });

  // ─── Cycle awareness (v0.3) ───────────────────────────────────

  test('default state: no theme chosen, so the system theme applies', () => {
    const sm = new StateManager(new EventBus());
    assertEqual(sm.get('settings.theme'), null);
    assertTrue('theme' in sm.get('settings'), 'key stays in the settings (export shape)');
  });

  test('default state: projectMeta.cycle is dmaic', () => {
    const sm = new StateManager(new EventBus());
    assertEqual(sm.get('projectMeta.cycle'), 'dmaic');
  });

  test('default state: phases include data + extras frame tiles', () => {
    const sm = new StateManager(new EventBus());
    const keys = Object.keys(sm.get('phases')).join(',');
    assertEqual(keys, 'data,define,measure,analyze,improve,control,extras');
  });

  test('default state: phaseAchievement excludes data + extras', () => {
    const sm = new StateManager(new EventBus());
    const keys = Object.keys(sm.get('phaseAchievement')).join(',');
    assertEqual(keys, 'define,measure,analyze,improve,control');
  });

  test('_defaultState(dmadv): phases include design + verify', () => {
    const sm = new StateManager(new EventBus());
    const s = sm._defaultState('dmadv');
    assertEqual(s.projectMeta.cycle, 'dmadv');
    assertEqual(Object.keys(s.phases).join(','),
      'data,define,measure,analyze,design,verify,extras');
    assertEqual(Object.keys(s.phaseAchievement).join(','),
      'define,measure,analyze,design,verify');
  });

  test('_defaultState(unknown): falls back to dmaic', () => {
    const sm = new StateManager(new EventBus());
    const s = sm._defaultState('does-not-exist');
    assertEqual(s.projectMeta.cycle, 'dmaic');
  });

  test('createProject + getProjectCycle: cycle stored in project list', () => {
    const sm = new StateManager(new EventBus());
    // Snapshot existing projects so we can restore after the test.
    const before = sm.getProjects();
    const beforeActive = localStorage.getItem(`${LS_PREFIX}activeProject`);
    try {
      const id = sm.createProject('__cycles_test__', 'dmadv');
      assertEqual(sm.getProjectCycle(id), 'dmadv');
      const entry = sm.getProjects().find(p => p.id === id);
      assertEqual(entry.cycle, 'dmadv');
      assertEqual(entry.name, '__cycles_test__');
    } finally {
      // Restore project list and active marker so we leave LS untouched.
      localStorage.setItem(`${LS_PREFIX}projects`, JSON.stringify(before));
      if (beforeActive === null) localStorage.removeItem(`${LS_PREFIX}activeProject`);
      else localStorage.setItem(`${LS_PREFIX}activeProject`, beforeActive);
    }
  });

  test('createProject defaults to dmaic when cycleId omitted', () => {
    const sm = new StateManager(new EventBus());
    const before = sm.getProjects();
    const beforeActive = localStorage.getItem(`${LS_PREFIX}activeProject`);
    try {
      const id = sm.createProject('__cycles_test_default__');
      assertEqual(sm.getProjectCycle(id), 'dmaic');
    } finally {
      localStorage.setItem(`${LS_PREFIX}projects`, JSON.stringify(before));
      if (beforeActive === null) localStorage.removeItem(`${LS_PREFIX}activeProject`);
      else localStorage.setItem(`${LS_PREFIX}activeProject`, beforeActive);
    }
  });

  test('getProjectCycle: unknown projectId falls back to dmaic', () => {
    const sm = new StateManager(new EventBus());
    assertEqual(sm.getProjectCycle('non-existent-id'), 'dmaic');
  });

  test('switchProject: a brand-new project shows its own name, not the default, before any save', async () => {
    const sm = new StateManager(new EventBus());
    // Establish an initial active project first (as app boot does via
    // load()) — otherwise switchProject()'s internal save() of the OUTGOING
    // project has no _projectId yet, latches onto whatever the adapter just
    // made active (our new project, since createProject() below activates
    // it too), and self-corrupts the very doc we are about to assert on.
    await sm.load();
    const before = sm.getProjects();
    const beforeActive = localStorage.getItem(`${LS_PREFIX}activeProject`);
    try {
      const id = sm.createProject('__switch_name_test__', 'dmaic');
      // No save() has happened yet for this project — there is no per-project
      // doc — so switchProject() must not fall back to the generic default
      // name; it has to seed it from the projects list createProject() wrote.
      await sm.switchProject(id);
      assertEqual(sm.get('projectMeta.name'), '__switch_name_test__');
      await sm.deleteProject(id);
    } finally {
      localStorage.setItem(`${LS_PREFIX}projects`, JSON.stringify(before));
      if (beforeActive === null) localStorage.removeItem(`${LS_PREFIX}activeProject`);
      else localStorage.setItem(`${LS_PREFIX}activeProject`, beforeActive);
    }
  });

  test('switchProject: ausstehende Modulspeicherungen werden geschrieben, solange das alte Projekt aktiv ist', async () => {
    const sm = new StateManager(new EventBus());
    await sm.load();
    const before = sm.getProjects();
    const beforeActive = localStorage.getItem(`${LS_PREFIX}activeProject`);
    try {
      const oldId = sm.getActiveProjectId();
      const id = sm.createProject('__pending_hook_test__', 'dmaic');
      sm._adapter.setActiveProjectId(oldId);
      const seen = [];
      const off = sm.registerPendingWork(() => seen.push(sm.getActiveProjectId()));
      await sm.switchProject(id);
      off();
      assertDeepEqual(seen, [oldId], 'Haken lief genau einmal, vor dem Wechsel');
      await sm.deleteProject(id);
    } finally {
      localStorage.setItem(`${LS_PREFIX}projects`, JSON.stringify(before));
      if (beforeActive === null) localStorage.removeItem(`${LS_PREFIX}activeProject`);
      else localStorage.setItem(`${LS_PREFIX}activeProject`, beforeActive);
    }
  });

  test('a visit to another project invalidates the epoch even after returning to the same id', async () => {
    const sm = new StateManager(new EventBus());
    await sm.load();
    const original = sm.getActiveProjectId();
    const epoch = sm.getProjectEpoch();
    const other = sm.createProject('__project_epoch__', 'dmaic');
    try {
      await sm.switchProject(other);
      await sm.switchProject(original);
      assertEqual(sm.getActiveProjectId(), original);
      assertTrue(sm.getProjectEpoch() !== epoch);
      const current = sm.getProjectEpoch();
      sm.set('projectMeta.name', sm.get('projectMeta.name'));
      assertEqual(sm.getProjectEpoch(), current);
    } finally {
      await sm.deleteProject(other);
    }
  });

  test('beforeunload: die Haken laufen vor dem Unload-Flush des Speichers', () => {
    if (typeof window === 'undefined') return;
    const sm = new StateManager(new EventBus());
    const order = [];
    sm._adapter.flushSync = () => order.push('flushSync');
    const off = sm.registerPendingWork(() => order.push('hook'));
    window.dispatchEvent(new Event('beforeunload'));
    off();
    assertTrue(order.length >= 2);
    assertDeepEqual(order.slice(0, 2), ['hook', 'flushSync']);
  });

  // ─── phaseAchievementHistory persistence (v0.3) ────────────────

  test('default state: phaseAchievementHistory is empty object', () => {
    const sm = new StateManager(new EventBus());
    const h = sm.get('phaseAchievementHistory');
    assertEqual(typeof h, 'object');
    assertEqual(Object.keys(h).length, 0);
  });

  test('save/load: phaseAchievementHistory round-trips through localStorage', async () => {
    const sm1 = new StateManager(new EventBus());
    const before = sm1.getProjects();
    const beforeActive = localStorage.getItem(`${LS_PREFIX}activeProject`);
    try {
      const id = sm1.createProject('__history_persist_test__', 'dmaic');
      await sm1.switchProject(id);
      sm1.set('phaseAchievementHistory.define', [{ t: 100, v: 25 }, { t: 200, v: 50 }]);
      sm1.set('phaseAchievementHistory.measure', [{ t: 150, v: 10 }]);
      sm1.save(); // synchronous write to LS

      // Page-reload simulation: a fresh StateManager that picks up the active
      // project via load(). Using switchProject here would call save() against
      // its (default) in-memory state and clobber what sm1 just persisted.
      const sm2 = new StateManager(new EventBus());
      await sm2.load();
      const define = sm2.get('phaseAchievementHistory.define');
      const measure = sm2.get('phaseAchievementHistory.measure');
      assertEqual(define.length, 2);
      assertEqual(define[1].v, 50);
      assertEqual(measure[0].t, 150);

      await sm1.deleteProject(id);
    } finally {
      localStorage.setItem(`${LS_PREFIX}projects`, JSON.stringify(before));
      if (beforeActive === null) localStorage.removeItem(`${LS_PREFIX}activeProject`);
      else localStorage.setItem(`${LS_PREFIX}activeProject`, beforeActive);
    }
  });

  // ─── switchCycle (Plan §3.3a) ─────────────────────────────────

  /** Build a registry with DOE/glm/control-chart-style mappings. */
  function buildRegistry() {
    const reg = new ModuleRegistry();
    const noopLoad = () => Promise.resolve({ default: {} });
    reg.register({
      id: 'doe-planner', load: noopLoad,
      cycles: { dmaic: { phase: 'improve' }, dmadv: { phase: 'design' } },
    });
    reg.register({
      id: 'control-chart', load: noopLoad,
      cycles: { dmaic: { phase: 'control' }, dmadv: { phase: 'verify' } },
    });
    reg.register({
      id: 'unmapped', load: noopLoad,
      cycles: { dmaic: { phase: 'analyze' } }, // no dmadv mapping
    });
    return reg;
  }

  test('switchCycle: re-homes modules by cycle mapping', () => {
    const sm = new StateManager(new EventBus());
    sm.setModuleRegistry(buildRegistry());
    sm.set('phases.improve', [{ instanceId: 'i1', moduleId: 'doe-planner', state: {} }]);
    sm.set('phases.control', [{ instanceId: 'i2', moduleId: 'control-chart', state: {} }]);
    sm.switchCycle('dmadv');
    assertEqual(sm.get('phases.design').map(i => i.moduleId).join(','), 'doe-planner');
    assertEqual(sm.get('phases.verify').map(i => i.moduleId).join(','), 'control-chart');
  });

  test('switchCycle: unmapped modules land in first methodology phase', () => {
    const sm = new StateManager(new EventBus());
    sm.setModuleRegistry(buildRegistry());
    sm.set('phases.analyze', [{ instanceId: 'u1', moduleId: 'unmapped', state: {} }]);
    sm.switchCycle('dmadv');
    // 'unmapped' has no dmadv mapping → first DMADV methodology phase = 'define'
    assertEqual(sm.get('phases.define').map(i => i.moduleId).join(','), 'unmapped');
  });

  test('switchCycle: data tile preserved across cycle switch', () => {
    const sm = new StateManager(new EventBus());
    sm.setModuleRegistry(buildRegistry());
    sm.set('phases.data', [{ instanceId: 'd1', moduleId: 'worksheet', state: {} }]);
    sm.switchCycle('dmadv');
    assertEqual(sm.get('phases.data').map(i => i.moduleId).join(','), 'worksheet');
  });

  test('switchCycle: extras items move to first methodology phase', () => {
    const sm = new StateManager(new EventBus());
    sm.setModuleRegistry(buildRegistry());
    sm.set('phases.extras', [{ instanceId: 'e1', moduleId: 'unmapped', state: {} }]);
    sm.switchCycle('dmadv');
    assertEqual(sm.get('phases.define').map(i => i.moduleId).join(','), 'unmapped');
    assertEqual(sm.get('phases.extras').length, 0);
  });

  test('switchCycle: preserves achievement for shared phases, drops gone, zeroes new', () => {
    const sm = new StateManager(new EventBus());
    sm.setModuleRegistry(buildRegistry());
    sm.set('phaseAchievement.analyze', 80); // shared between dmaic and dmadv
    sm.set('phaseAchievement.improve', 60); // dmaic-only → dropped
    sm.switchCycle('dmadv');
    assertEqual(sm.get('phaseAchievement.analyze'), 80);
    assertEqual(sm.get('phaseAchievement.design'), 0);   // new in dmadv
    assertEqual(sm.get('phaseAchievement.verify'), 0);   // new in dmadv
    assertEqual(sm.get('phaseAchievement.improve'), undefined);
  });

  test('switchCycle: drops phaseAchievementHistory for removed phases', () => {
    const sm = new StateManager(new EventBus());
    sm.setModuleRegistry(buildRegistry());
    sm.set('phaseAchievementHistory.improve', [{ t: 1, v: 50 }]);
    sm.set('phaseAchievementHistory.analyze', [{ t: 1, v: 80 }]);
    sm.switchCycle('dmadv');
    assertEqual(sm.get('phaseAchievementHistory.improve'), undefined);
    // analyze exists in both, history preserved
    assertEqual(sm.get('phaseAchievementHistory.analyze').length, 1);
  });

  test('switchCycle: emits cycle:changed event with from/to', () => {
    const eb = new EventBus();
    const sm = new StateManager(eb);
    sm.setModuleRegistry(buildRegistry());
    let evt = null;
    eb.on('cycle:changed', e => { evt = e; });
    sm.switchCycle('dmadv');
    assertEqual(evt.from, 'dmaic');
    assertEqual(evt.to, 'dmadv');
  });

  test('switchCycle: no-op when target equals current cycle', () => {
    const sm = new StateManager(new EventBus());
    sm.setModuleRegistry(buildRegistry());
    let fired = false;
    sm._eventBus.on('cycle:changed', () => { fired = true; });
    const result = sm.switchCycle('dmaic'); // already dmaic
    assertEqual(result, false);
    assertEqual(fired, false);
  });

  test('switchCycle: round-trip DMAIC → DMADV → DMAIC restores phase placement', () => {
    const sm = new StateManager(new EventBus());
    sm.setModuleRegistry(buildRegistry());
    sm.set('phases.improve', [{ instanceId: 'i1', moduleId: 'doe-planner', state: {} }]);
    sm.set('phases.control', [{ instanceId: 'i2', moduleId: 'control-chart', state: {} }]);
    sm.switchCycle('dmadv');
    sm.switchCycle('dmaic');
    assertEqual(sm.get('phases.improve').map(i => i.moduleId).join(','), 'doe-planner');
    assertEqual(sm.get('phases.control').map(i => i.moduleId).join(','), 'control-chart');
  });

  test.todo('save/load: round-trips state through localStorage');
  test.todo('exportJSON: includes appVersion and moduleStates');
  test.todo('importJSON: restores state correctly');
  test.todo('getStorageUsage: returns numeric used/total');
  test.todo('setModuleState/getModuleState: synchronous cache round-trip');
  test.todo('flushNow: drains pending writes to IndexedDB');
  test.todo('load: populates module cache from IndexedDB');
  test.todo('switchProject: flushes pending writes before switching');

  // ─── Adapter injection (Task 4) ──────────────────────────────

  test('constructor accepts an injected adapter', () => {
    let created = false;
    class Probe extends StorageAdapter {
      supportsMultiProject = true;
      listProjects() { created = true; return []; }
      getActiveProjectId() { return null; }
    }
    const sm = new StateManager(new EventBus(), new Probe());
    sm.getProjects();
    assertEqual(created, true);
  });

  test('getProjects/createProject delegate to the injected adapter', () => {
    const calls = [];
    class Probe extends StorageAdapter {
      supportsMultiProject = true;
      listProjects() { calls.push('list'); return [{ id: 'p1', name: 'A', cycle: 'dmaic', created: '', modified: '', status: 'active' }]; }
      getActiveProjectId() { return 'p1'; }
      createProject(name, cycle) { calls.push(`create:${name}:${cycle}`); return 'new-id'; }
    }
    const sm = new StateManager(new EventBus(), new Probe());
    const list = sm.getProjects();
    assertEqual(list[0].id, 'p1');
    const id = sm.createProject('X', 'dmadv');
    assertEqual(id, 'new-id');
    assertEqual(calls.includes('create:X:dmadv'), true);
  });

  // ─── listInstances ─────────────────────────────────────────────

  suite('StateManager.listInstances', () => {
    test('returns [] when no phases match', () => {
      const sm = new StateManager(new EventBus());
      assertEqual(sm.listInstances('sipoc').length, 0);
    });

    test('returns [] when no instances match the moduleId', () => {
      const sm = new StateManager(new EventBus());
      sm.set('phases.define', [{ instanceId: 'i1', moduleId: 'ce-matrix' }]);
      assertEqual(sm.listInstances('sipoc').length, 0);
    });

    test('returns all matching instances across multiple phases', () => {
      const sm = new StateManager(new EventBus());
      sm.set('phases.define', [
        { instanceId: 's1', moduleId: 'sipoc', title: 'SIPOC A' },
        { instanceId: 'c1', moduleId: 'ce-matrix', title: 'C&E' },
      ]);
      sm.set('phases.measure', [
        { instanceId: 's2', moduleId: 'sipoc', title: 'SIPOC B' },
      ]);
      const result = sm.listInstances('sipoc');
      assertEqual(result.length, 2);
      assertDeepEqual(result[0], { instanceId: 's1', moduleId: 'sipoc', title: 'SIPOC A' });
      assertDeepEqual(result[1], { instanceId: 's2', moduleId: 'sipoc', title: 'SIPOC B' });
    });

    test('reads the tab label from customName — the field the workspace writes', () => {
      const sm = new StateManager(new EventBus());
      sm.set('phases.measure', [
        { instanceId: 'p1', moduleId: 'process-map', customName: 'Wareneingang' },
      ]);
      assertEqual(sm.listInstances('process-map')[0].title, 'Wareneingang');
    });

    test('leaves the title empty when an instance was never renamed', () => {
      // The workspace persists NO title/customName for an unrenamed instance —
      // the tab shows the i18n module name. Falling back to the instanceId here
      // would surface a raw UUID in every consumer (e.g. the import picker).
      const sm = new StateManager(new EventBus());
      sm.set('phases.define', [{ instanceId: 'p1', moduleId: 'process-map' }]);
      const result = sm.listInstances('process-map');
      assertEqual(result.length, 1);
      assertEqual(result[0].title, '');
    });
  });
});

// ─── Remote Sync (Task 4) ───────────────────────────────────────────────────

// Minimal fake adapter: single project, manual subscribe trigger, mutable doc.
function makeFakeAdapter(initialDoc) {
  let doc = initialDoc;
  let cb = null;
  const writes = [];
  return {
    supportsMultiProject: false,
    _writes: writes,
    _setDoc(d) { doc = d; },
    _fireRemote() { if (cb) cb(); },
    subscribe(onRemoteChange) { cb = onRemoteChange; return () => { cb = null; }; },
    async loadProjectDoc() { return doc; },
    listProjects() { return [{ id: 'wb', name: 'WB', cycle: 'dmaic', status: 'active' }]; },
    getActiveProjectId() { return 'wb'; },
    setActiveProjectId() {},
    createProject() { return 'wb'; },
    saveProjectMeta(id, _d) { writes.push(['meta', id]); },
    putModule(id, iid, s) { writes.push(['put', iid, s]); },
    removeModule(id, iid) { writes.push(['rm', iid]); },
    dropPending() {}, addProjectEntry() {}, updateProjectEntry() {},
    setProjectStatus() {}, reorderProjects() {},
    async deleteProject() {}, async flush() {},
    async exportProjectDocs() { return []; }, async importProjectDoc() {},
    replaceProjects: StorageAdapter.prototype.replaceProjects,
  };
}

function baseDoc() {
  return {
    projectMeta: { name: 'WB', cycle: 'dmaic' },
    phases: { define: [{ instanceId: 'i1', moduleId: 'sipoc' }] },
    phaseAchievement: {}, phaseAchievementHistory: [], dashboard: {}, version: '1.0.0',
    moduleStates: { i1: { columns: [['a']] } },
  };
}

suite('StateManager: Import in das offene Projekt', () => {
  test('importJSON meldet project:before-import, bevor es den Cache ersetzt', async () => {
    const bus = new EventBus();
    const adapter = makeFakeAdapter(baseDoc());
    const sm = new StateManager(bus, adapter);
    await sm.load();
    const seen = [];
    bus.on('project:before-import', () => seen.push(sm.getModuleState('i1')));
    const file = { ...baseDoc(), appVersion: VERSION, moduleStates: { i1: { columns: [['importiert']] } } };
    await sm.importJSON(JSON.stringify(file));
    assertEqual(seen.length, 1, 'genau einmal gemeldet');
    assertDeepEqual(seen[0], { columns: [['a']] }, 'zum Zeitpunkt der Meldung steht noch der alte Stand');
    assertDeepEqual(sm.getModuleState('i1'), { columns: [['importiert']] });
  });

  test('ein ungültiger Import meldet project:before-import nicht', async () => {
    const bus = new EventBus();
    const sm = new StateManager(bus, makeFakeAdapter(baseDoc()));
    await sm.load();
    let fired = 0;
    bus.on('project:before-import', () => { fired += 1; });
    let threw = false;
    try { await sm.importJSON('{ kein json'); } catch { threw = true; }
    assertTrue(threw);
    assertEqual(fired, 0);
  });
});

suite('StateManager: Projektstatus', () => {
  // Module, die ihren Nur-Lese-Zustand reaktiv führen (Arbeitsblatt-Raster),
  // brauchen ein Ereignis: isCompleted() allein meldet keine Änderung.
  test('setProjectStatus meldet project:status-changed', async () => {
    const bus = new EventBus();
    const adapter = makeFakeAdapter(baseDoc());
    const sm = new StateManager(bus, adapter);
    await sm.load();
    const seen = [];
    bus.on('project:status-changed', (e) => seen.push(e));
    sm.setProjectStatus('wb', 'completed');
    assertDeepEqual(seen, [{ projectId: 'wb', status: 'completed' }]);
  });
});

suite('StateManager remote sync', () => {
  test('remote change updates cache and emits state:remote-changed', async () => {
    const bus = new EventBus();
    const adapter = makeFakeAdapter(baseDoc());
    const sm = new StateManager(bus, adapter);
    await sm.load();

    let event = null;
    bus.on('state:remote-changed', (e) => { event = e; });

    const next = baseDoc();
    next.moduleStates.i1 = { columns: [['REMOTE']] };
    adapter._setDoc(next);
    adapter._fireRemote();
    await Promise.resolve(); await Promise.resolve();

    assertDeepEqual(sm.getModuleState('i1'), { columns: [['REMOTE']] });
    assertTrue(event !== null, 'event emitted');
    assertTrue(event.instanceIds.includes('i1'), 'i1 reported changed');
  });

  test('remote-apply guard suppresses write-back', async () => {
    const bus = new EventBus();
    const adapter = makeFakeAdapter(baseDoc());
    const sm = new StateManager(bus, adapter);
    await sm.load();
    adapter._writes.length = 0;

    const next = baseDoc();
    next.moduleStates.i1 = { columns: [['REMOTE']] };
    adapter._setDoc(next);
    adapter._fireRemote();
    await Promise.resolve(); await Promise.resolve();

    // No adapter writes may result from applying a remote change.
    assertEqual(adapter._writes.length, 0, 'no write-back during remote apply');
  });

  test('metaChanged flag set when a meta field changes remotely', async () => {
    const bus = new EventBus();
    const adapter = makeFakeAdapter(baseDoc());
    const sm = new StateManager(bus, adapter);
    await sm.load();
    let event = null;
    bus.on('state:remote-changed', (e) => { event = e; });

    const next = baseDoc();
    next.version = '2.0.0';
    adapter._setDoc(next);
    adapter._fireRemote();
    await Promise.resolve(); await Promise.resolve();

    assertEqual(event.metaChanged, true);
  });
});

suite('StateManager chartEdits', () => {
  test('copyChartEdits copies the edits of one instance to another', () => {
    const sm = new StateManager(new EventBus());
    sm.setChartEdit('i1', 'scatter', 'xLabel', 'Temp');
    sm.copyChartEdits('i1', 'i2');
    assertDeepEqual(sm.getChartEdits('i2', 'scatter'), { xLabel: 'Temp' });
    sm.setChartEdit('i2', 'scatter', 'xLabel', 'Druck');
    assertDeepEqual(sm.getChartEdits('i1', 'scatter'), { xLabel: 'Temp' });
  });

  test('copyChartEdits without edits leaves no entry', () => {
    const sm = new StateManager(new EventBus());
    sm.copyChartEdits('i1', 'i2');
    assertDeepEqual(sm.get('chartEdits'), {});
  });

  test('default state has empty chartEdits', () => {
    const sm = new StateManager(new EventBus());
    assertDeepEqual(sm.get('chartEdits'), {});
  });

  test('setChartEdit stores and getChartEdits reads per instance and key', () => {
    const sm = new StateManager(new EventBus());
    sm.setChartEdit('i1', 'scatter', 'xLabel', 'Temp');
    sm.setChartEdit('i1', 'scatter', 'showTitle', false);
    assertDeepEqual(sm.getChartEdits('i1', 'scatter'), { xLabel: 'Temp', showTitle: false });
    assertEqual(sm.getChartEdits('i1', 'bar'), null);
    assertEqual(sm.getChartEdits('i2', 'scatter'), null);
  });

  test('empty value removes the key and prunes empty entries', () => {
    const sm = new StateManager(new EventBus());
    sm.setChartEdit('i1', 'scatter', 'xLabel', 'Temp');
    sm.setChartEdit('i1', 'scatter', 'xLabel', '');
    assertEqual(sm.getChartEdits('i1', 'scatter'), null);
    assertDeepEqual(sm.get('chartEdits'), {});
  });

  test('false is stored, not treated as empty', () => {
    const sm = new StateManager(new EventBus());
    sm.setChartEdit('i1', 'scatter', 'showXLabel', false);
    assertDeepEqual(sm.getChartEdits('i1', 'scatter'), { showXLabel: false });
  });

  test('a chart edit saves quietly; any other change in the same window saves loudly', () => {
    const sm = new StateManager(new EventBus());
    const calls = [];
    sm.save = (opts) => calls.push(!!opts?.quiet);
    sm.setChartEdit('i1', 'scatter', 'title', 'A');
    clearTimeout(sm._saveTimer);
    sm._runScheduledSave();
    sm.setChartEdit('i1', 'scatter', 'title', 'B');
    sm.set('projectMeta.name', 'X');
    clearTimeout(sm._saveTimer);
    sm._runScheduledSave();
    assertDeepEqual(calls, [true, false]);
    assertEqual(sm.getChartEdits('i1', 'scatter').title, 'B');
  });

  test('setChartEdit does not mutate a previously read object', () => {
    const sm = new StateManager(new EventBus());
    sm.setChartEdit('i1', 'scatter', 'title', 'A');
    const before = sm.getChartEdits('i1', 'scatter');
    sm.setChartEdit('i1', 'scatter', 'title', 'B');
    assertEqual(before.title, 'A');
  });

  test('removeModuleState deletes the instance edits only', () => {
    const sm = new StateManager(new EventBus(), makeFakeAdapter(baseDoc()));
    sm.setChartEdit('i1', 'scatter', 'title', 'A');
    sm.setChartEdit('i2', 'scatter', 'title', 'B');
    sm.removeModuleState('i1');
    assertEqual(sm.getChartEdits('i1', 'scatter'), null);
    assertDeepEqual(sm.getChartEdits('i2', 'scatter'), { title: 'B' });
  });

  test('completed project ignores edits', () => {
    const sm = new StateManager(new EventBus());
    sm.isCompleted = () => true;
    sm.setChartEdit('i1', 'scatter', 'title', 'A');
    assertEqual(sm.getChartEdits('i1', 'scatter'), null);
  });

  test('save passes chartEdits to the adapter and load restores them', async () => {
    let saved = null;
    const adapter = makeFakeAdapter({ ...baseDoc(), chartEdits: { i1: { scatter: { title: 'Loaded' } } } });
    adapter.saveProjectMeta = (_id, d) => { saved = d; };
    const sm = new StateManager(new EventBus(), adapter);
    await sm.load();
    assertDeepEqual(sm.getChartEdits('i1', 'scatter'), { title: 'Loaded' });
    sm.setChartEdit('i1', 'scatter', 'xLabel', 'X');
    sm.save();
    assertDeepEqual(saved.chartEdits, { i1: { scatter: { title: 'Loaded', xLabel: 'X' } } });
  });

  test('importJSON restores chartEdits and defaults to {} for old exports', async () => {
    const sm = new StateManager(new EventBus(), makeFakeAdapter(baseDoc()));
    await sm.load();
    const exp = JSON.parse(sm.exportJSON());
    exp.chartEdits = { i1: { scatter: { yLabel: 'Y' } } };
    await sm.importJSON(JSON.stringify(exp));
    assertDeepEqual(sm.getChartEdits('i1', 'scatter'), { yLabel: 'Y' });
    delete exp.chartEdits;
    await sm.importJSON(JSON.stringify(exp));
    assertDeepEqual(sm.get('chartEdits'), {});
  });

  test('remote apply takes over chartEdits', async () => {
    const adapter = makeFakeAdapter(baseDoc());
    const sm = new StateManager(new EventBus(), adapter);
    await sm.load();
    adapter._setDoc({ ...baseDoc(), chartEdits: { i1: { scatter: { title: 'Remote' } } } });
    adapter._fireRemote();
    await Promise.resolve(); await Promise.resolve();
    assertDeepEqual(sm.getChartEdits('i1', 'scatter'), { title: 'Remote' });
  });
});

suite('StateManager tile chart edits', () => {
  test('withChartEdit is pure and prunes empty levels', () => {
    const before = { t1: { histogram: { title: 'A' } } };
    const after = withChartEdit(before, 't1', 'histogram', 'title', '');
    assertDeepEqual(after, {});
    assertDeepEqual(before, { t1: { histogram: { title: 'A' } } });
    assertDeepEqual(withChartEdit(undefined, 't1', 'h', 'showYTicks', false), { t1: { h: { showYTicks: false } } });
  });

  test('setTileChartEdit stores under dashboard.chartEdits[tileId][chartKey]', () => {
    const sm = new StateManager(new EventBus());
    sm.setTileChartEdit('cap:i1', 'histogram', 'showYTicks', true);
    assertDeepEqual(sm.get('dashboard.chartEdits'), { 'cap:i1': { histogram: { showYTicks: true } } });
    assertDeepEqual(sm.getTileChartEdits('cap:i1', 'histogram'), { showYTicks: true });
    assertEqual(sm.getTileChartEdits('cap:i1', 'other'), null);
    assertEqual(sm.getChartEdits('cap:i1', 'histogram'), null);
  });

  test('a tile chart edit saves quietly and emits data:changed', () => {
    const bus = new EventBus();
    const sm = new StateManager(bus);
    const calls = []; const changed = [];
    sm.save = (opts) => calls.push(!!opts?.quiet);
    bus.on('data:changed', (p) => changed.push(p));
    sm.setTileChartEdit('t', 'histogram', 'title', 'A');
    clearTimeout(sm._saveTimer);
    sm._runScheduledSave();
    assertDeepEqual(calls, [true]);
    assertDeepEqual(changed, ['dashboard.chartEdits']);
  });

  test('works when the loaded dashboard is null', () => {
    const sm = new StateManager(new EventBus());
    sm._state.dashboard = null;
    sm.setTileChartEdit('t', 'histogram', 'showLegend', true);
    assertDeepEqual(sm.getTileChartEdits('t', 'histogram'), { showLegend: true });
  });

  test('writing dashboard.layout keeps the sibling dashboard.chartEdits', () => {
    const sm = new StateManager(new EventBus());
    sm.setTileChartEdit('t', 'histogram', 'title', 'A');
    sm.set('dashboard.layout', [{ id: 't', x: 0, y: 0, w: 2, h: 2 }]);
    assertDeepEqual(sm.getTileChartEdits('t', 'histogram'), { title: 'A' });
  });

  test('completed project ignores tile chart edits', () => {
    const sm = new StateManager(new EventBus());
    sm.isCompleted = () => true;
    sm.setTileChartEdit('t', 'histogram', 'title', 'A');
    assertEqual(sm.getTileChartEdits('t', 'histogram'), null);
  });
});

// ─── Module states reach storage while the user keeps working ────────────────

suite('StateManager — write-behind of module states', () => {
  test('changes without a pause are written at a steady rate, not only after the last one', async () => {
    const adapter = makeFakeAdapter(baseDoc());
    let flushes = 0;
    adapter.flush = async () => { flushes += 1; };
    const sm = new StateManager(new EventBus(), adapter);
    await sm.load();
    flushes = 0;
    for (let i = 0; i < 20; i += 1) {
      sm.setModuleState('i1', { i });
      await new Promise((resolve) => { setTimeout(resolve, 20); });
    }
    const whileWorking = flushes;
    await sm.flushNow();
    assertTrue(whileWorking >= 3, `written ${whileWorking} times during 400 ms of changes`);
    assertTrue(whileWorking <= 12, `written ${whileWorking} times: the changes are not batched`);
  });
});

// ─── Export reads what the debounce has not written yet ─────────────────────

suite('StateManager exportAllJSON', () => {
  test('a top-level change inside the save debounce is in the export', async () => {
    // Adapter, das wie LocalAdapter exportiert: aus dem, was saveProjectMeta
    // tatsächlich geschrieben hat — nicht aus dem Speicher des Managers.
    const adapter = makeFakeAdapter(baseDoc());
    let stored = baseDoc();
    adapter.saveProjectMeta = (_id, d) => { stored = { ...stored, ...d }; };
    adapter.exportProjectDocs = async () => [{ id: 'wb', ...stored }];
    const sm = new StateManager(new EventBus(), adapter);
    await sm.load();

    sm.set('phases.measure', [{ instanceId: 'i2', moduleId: 'worksheet' }]); // 2-s-Debounce läuft
    const exported = JSON.parse(await sm.exportAllJSON());

    assertDeepEqual(exported.projects[0].phases.measure, [{ instanceId: 'i2', moduleId: 'worksheet' }]);
  });
});

// ─── Revisionen (API contract 2, Lesen vor Schreiben) ─────────────

suite('StateManager revisions', () => {
  test('Modul-Revision hängt am Inhalt: gleich bleibt gleich, anders wird anders, zurück wird wieder gleich', async () => {
    const sm = new StateManager(new EventBus(), makeFakeAdapter(baseDoc()));
    await sm.load();
    const loaded = sm.getModuleRevision('i1');
    assertEqual(typeof loaded, 'number', 'nach load() hat die Instanz eine Revision');
    sm.setModuleState('i1', { columns: [['a']] });          // derselbe Inhalt wie baseDoc
    assertEqual(sm.getModuleRevision('i1'), loaded);
    sm.setModuleState('i1', { columns: [['b']] });
    assertTrue(sm.getModuleRevision('i1') !== loaded, 'anderer Inhalt, andere Revision');
    sm.setModuleState('i1', { columns: [['a']] });
    assertEqual(sm.getModuleRevision('i1'), loaded, 'zurückgenommen ergibt die alte Revision');
  });

  test('ohne gespeicherten Zustand keine Revision; removeModuleState nimmt sie weg', async () => {
    const sm = new StateManager(new EventBus(), makeFakeAdapter(baseDoc()));
    await sm.load();
    assertEqual(sm.getModuleRevision('nie-da'), undefined);
    sm.removeModuleState('i1');
    assertEqual(sm.getModuleRevision('i1'), undefined);
  });

  test('Pfade aus der Revision: Ansichtsfeld gleich, Inhalt nicht', async () => {
    const sm = new StateManager(new EventBus(), makeFakeAdapter(baseDoc()));
    await sm.load();
    const paths = ['activeTab', 'risks[].collapsed'];
    sm.setModuleState('i1', { activeTab: 'a', title: 't', risks: [{ id: 1, collapsed: false }] });
    const seen = sm.getModuleRevision('i1', paths);
    sm.setModuleState('i1', { activeTab: 'b', title: 't', risks: [{ id: 1, collapsed: true }] });
    assertEqual(sm.getModuleRevision('i1', paths), seen, 'nur Ansichtsfelder geändert');
    assertTrue(sm.getModuleRevision('i1') !== sm.getModuleRevision('i1', paths), 'ohne Pfade zählt alles');
    sm.setModuleState('i1', { activeTab: 'b', title: 'neu', risks: [{ id: 1, collapsed: true }] });
    assertTrue(sm.getModuleRevision('i1', paths) !== seen, 'Inhalt geändert');
    assertEqual(sm.getModuleRevision('nie-da', paths), undefined);
  });

  test('setModuleState saves state that still holds reactive proxies', async () => {
    // Alpine hands nested model values out as proxies; structuredClone throws
    // on them. A module whose toJSON copies only shallowly must not lose its
    // whole save (chart-editor reference lines vanished this way in 1.9.5).
    const sm = new StateManager(new EventBus(), makeFakeAdapter(baseDoc()));
    await sm.load();
    const deepProxy = (v) => (v && typeof v === 'object')
      ? new Proxy(Array.isArray(v) ? v.map(deepProxy)
        : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepProxy(x)])), {})
      : v;
    const state = {
      refLines: [deepProxy({ dir: 'h', value: 2 })],
      chartConfig: { ...deepProxy({ axis: { x: { label: 'X' } }, nan: NaN }) },
      when: new Date(0),
    };
    sm.setModuleState('i1', state);
    const saved = sm.getModuleState('i1');
    assertEqual(saved.refLines[0].value, 2);
    assertEqual(saved.chartConfig.axis.x.label, 'X');
    assertTrue(Number.isNaN(saved.chartConfig.nan), 'NaN survives (no JSON round trip)');
    assertTrue(saved.when instanceof Date, 'Date survives');
    assertTrue(saved.refLines !== state.refLines, 'snapshot is decoupled');
  });

  test('eine Fremdänderung (remote) ändert die Revision', async () => {
    const adapter = makeFakeAdapter(baseDoc());
    const sm = new StateManager(new EventBus(), adapter);
    await sm.load();
    const before = sm.getModuleRevision('i1');
    const next = baseDoc();
    next.moduleStates.i1 = { columns: [['REMOTE']] };
    adapter._setDoc(next);
    adapter._fireRemote();
    await Promise.resolve(); await Promise.resolve();
    assertTrue(sm.getModuleRevision('i1') !== before);
  });

  test('Struktur-Revision folgt phases — gleicher Inhalt, gleiche Revision', () => {
    const sm = new StateManager(new EventBus());
    const empty = sm.getStructureRevision();
    assertEqual(typeof empty, 'number');
    sm.set('phases.define', [{ instanceId: 'a', moduleId: 'sipoc', order: 0 }]);
    const one = sm.getStructureRevision();
    assertTrue(one !== empty);
    sm.set('phases.define', [{ instanceId: 'a', moduleId: 'sipoc', order: 0 }]);
    assertEqual(sm.getStructureRevision(), one);
  });

  test('Struktur-Revision folgt switchCycle', () => {
    const sm = new StateManager(new EventBus());
    const before = sm.getStructureRevision();
    assertEqual(sm.switchCycle('dmadv'), true);
    assertTrue(sm.getStructureRevision() !== before);
  });

  test('saveNow schreibt einen laufenden save()-Debounce sofort, sonst nichts', () => {
    const sm = new StateManager(new EventBus());
    const calls = [];
    sm.save = (opts) => calls.push(!!opts?.quiet);
    sm.saveNow();
    assertDeepEqual(calls, [], 'ohne anstehenden Debounce kein Speichern');
    sm.set('projectMeta.name', 'X');
    sm.saveNow();
    assertDeepEqual(calls, [false], 'laut — eine Nicht-Diagramm-Änderung stand an');
    assertEqual(sm._saveTimer, null);
    sm.saveNow();
    assertDeepEqual(calls, [false], 'zweimal hintereinander speichert nicht zweimal');
  });
});

// ─── Lese-/Export-Umformung je Modul (redact, B6) ───────────────────────────

suite('StateManager redact', () => {
  const hide = { default: (s) => ({ ...s, token: s.token ? '••••' : s.token }) };
  function redactRegistry() {
    const reg = new ModuleRegistry();
    reg.register({ id: 'geheim', phase: 'data', load: () => Promise.resolve({ default: {} }), redact: () => Promise.resolve(hide) });
    reg.register({ id: 'sipoc', phase: 'define', load: () => Promise.resolve({ default: {} }) });
    return reg;
  }
  function redactDoc() {
    return {
      ...baseDoc(),
      phases: { data: [{ instanceId: 'g1', moduleId: 'geheim' }], define: [{ instanceId: 'i1', moduleId: 'sipoc' }] },
      moduleStates: { g1: { token: 'abc' }, i1: { columns: [['a']] } },
    };
  }

  test('exportJSON maskiert, Speicher und Cache behalten den Klartext', async () => {
    const adapter = makeFakeAdapter(redactDoc());
    const sm = new StateManager(new EventBus(), adapter);
    const reg = redactRegistry();
    sm.setModuleRegistry(reg);
    await sm.load();
    await reg.loadRedactors();
    sm.setModuleState('g1', { token: 'neu' });
    const out = JSON.parse(sm.exportJSON());
    assertEqual(out.moduleStates.g1.token, '••••');
    assertDeepEqual(out.moduleStates.i1, { columns: [['a']] }, 'ohne Haken unverändert');
    assertEqual(sm.getModuleState('g1').token, 'neu', 'Cache ungekürzt');
    assertEqual(adapter._writes.filter(([k]) => k === 'put').at(-1)[2].token, 'neu', 'Speichern ungekürzt');
  });

  test('exportJSON: Haken erklärt, aber nicht geladen → Fehler statt Klartext', async () => {
    const sm = new StateManager(new EventBus(), makeFakeAdapter(redactDoc()));
    sm.setModuleRegistry(redactRegistry());
    await sm.load();
    let err = null;
    try { sm.exportJSON(); } catch (e) { err = e; }
    assertTrue(/geheim/.test(err?.message ?? ''), `Fehler erwartet, war ${err?.message}`);
  });

  test('exportAllJSON lädt die Haken selbst und maskiert je Projekt', async () => {
    const adapter = makeFakeAdapter(redactDoc());
    adapter.exportProjectDocs = async () => [{ id: 'wb', ...redactDoc() }];
    const sm = new StateManager(new EventBus(), adapter);
    sm.setModuleRegistry(redactRegistry());
    await sm.load();
    const out = JSON.parse(await sm.exportAllJSON());
    assertEqual(out.projects[0].moduleStates.g1.token, '••••');
    assertDeepEqual(out.projects[0].moduleStates.i1, { columns: [['a']] });
  });

  test('ohne Registry und ohne Haken: Export wie bisher', async () => {
    const sm = new StateManager(new EventBus(), makeFakeAdapter(redactDoc()));
    await sm.load();
    assertEqual(JSON.parse(sm.exportJSON()).moduleStates.g1.token, 'abc');
  });
});

suite('StateManager: guard against in-place writes into the cached state', () => {
  // getModuleState hands out the cache object itself (no copy per read); the
  // pending IndexedDB write shares it. Tests turn the guard on so that a reader
  // writing into it fails at the offending line instead of corrupting the save.
  test('with the guard, the state from getModuleState is deep-frozen: an in-place write throws', () => {
    const sm = new StateManager(new EventBus());
    sm.guardModuleCache();
    sm.setModuleState('i1', { grid: { rowCount: 2, columns: [[1, 2]] }, items: [{ id: 'a' }] });
    const saved = sm.getModuleState('i1');
    assertThrows(() => { saved.grid.columns[0][0] = 9; }, /read only|read-only|Cannot assign/);
    assertThrows(() => { saved.items.push({ id: 'b' }); });
    assertThrows(() => { saved.items[0].id = 'x'; });
    assertDeepEqual(sm.getModuleState('i1'), { grid: { rowCount: 2, columns: [[1, 2]] }, items: [{ id: 'a' }] });
  });

  test('with the guard, a state the caller keeps writing to after setModuleState is unaffected', () => {
    const sm = new StateManager(new EventBus());
    sm.guardModuleCache();
    const mine = { items: [1] };
    sm.setModuleState('i1', mine);
    sm.getModuleState('i1');
    mine.items.push(2);
    assertDeepEqual(sm.getModuleState('i1'), { items: [1] });
    assertTrue(!Object.isFrozen(mine), 'the caller keeps its own object');
  });

  test('without the guard (production), the state is handed out as it is, not frozen', () => {
    const sm = new StateManager(new EventBus());
    sm.setModuleState('i1', { items: [1] });
    assertTrue(!Object.isFrozen(sm.getModuleState('i1')));
  });
});

suite('StateManager protected import', () => {
  function registry() {
    const reg = new ModuleRegistry();
    const load = () => Promise.resolve({ default: {} });
    const redact = () => Promise.resolve({ default: (state) => ({ ...state, token: null, grant: null }) });
    reg.register({ id: 'protected-fixture', load, redact, redactOnImport: true });
    reg.register({ id: 'export-only-fixture', load, redact });
    return reg;
  }

  function fixture() {
    const raw = { token: 'untrusted-token', grant: { project: 'wb' }, notes: ['keep this'] };
    return {
      appVersion: VERSION,
      phases: {
        define: [{ instanceId: 'duplicate', moduleId: 'protected-fixture' }, { instanceId: 'regular', moduleId: 'export-only-fixture' }],
        extras: [{ instanceId: 'duplicate', moduleId: 'export-only-fixture' }],
      },
      moduleStates: {
        duplicate: raw,
        regular: raw,
        orphan: { ...raw, _schema: { name: 'protected-fixture', version: '1.0' } },
      },
    };
  }

  function storage() {
    const records = new Map([['wb', fixture()]]);
    const adapter = makeFakeAdapter(fixture());
    adapter.loadProjectDoc = async (id) => records.get(id);
    adapter.replaceProjects = async (items) => {
      for (const { id, doc } of items) records.set(id, doc);
    };
    return { records, adapter };
  }

  test('local reload keeps protected state, single-file import cannot replace it with a forged grant', async () => {
    const { records, adapter } = storage();
    const bus = new EventBus();
    const sm = new StateManager(bus, adapter);
    sm.setModuleRegistry(registry());
    await sm.load();
    assertEqual(sm.getModuleState('duplicate').token, 'untrusted-token', 'loading local storage is not import');
    let event;
    bus.on('project:imported', ({ data }) => { event = data; });
    const raw = fixture();
    await sm.importJSON(JSON.stringify(raw));
    assertEqual(records.get('wb').moduleStates.duplicate.token, null, 'every matching phase reference protects the shared state');
    assertEqual(records.get('wb').moduleStates.orphan.grant, null, 'schema fallback protects detached state');
    assertDeepEqual(records.get('wb').moduleStates.regular, raw.moduleStates.regular, 'export-only redaction is not applied on import');
    assertDeepEqual(sm.getModuleState('duplicate'), { token: null, grant: null, notes: ['keep this'] });
    assertEqual(event.moduleStates.duplicate.grant, null, 'import event only carries the sanitized data');
  });

  test('multi-file import sanitizes project states before storing without replacing the open project', async () => {
    const { records, adapter } = storage();
    const sm = new StateManager(new EventBus(), adapter);
    sm.setModuleRegistry(registry());
    await sm.load();
    await sm.importAllJSON(JSON.stringify({ appVersion: VERSION, projects: [fixture(), fixture()] }));
    assertEqual(records.size, 3);
    for (const [id, data] of records) {
      if (id === 'wb') continue;
      assertEqual(data.moduleStates.duplicate.token, null);
      assertEqual(data.moduleStates.orphan.grant, null);
      assertEqual(data.moduleStates.regular.token, 'untrusted-token');
    }
    assertEqual(sm.getModuleState('duplicate').grant.project, 'wb', 'the open project was not imported');
  });

  test('a broken protected redactor rejects the import without persisting any project', async () => {
    const { records, adapter } = storage();
    const sm = new StateManager(new EventBus(), adapter);
    const broken = new ModuleRegistry();
    broken.register({
      id: 'protected-fixture', redactOnImport: true,
      load: () => Promise.resolve({ default: {} }), redact: () => Promise.resolve({ default: {} }),
    });
    sm.setModuleRegistry(broken);
    await sm.load();
    let error;
    try {
      await sm.importAllJSON(JSON.stringify({ appVersion: VERSION, projects: [fixture()] }));
    } catch (e) { error = e; }
    assertEqual(error?.code, 'notExport');
    assertEqual(records.size, 1);
  });
});
