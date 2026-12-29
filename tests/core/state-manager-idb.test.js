/**
 * Tests for js/core/state-manager.js that need real IndexedDB (module states
 * are persisted there by LocalAdapter). Browser runner only.
 */
import { suite, test, assertDeepEqual, assertEqual, assertRejects } from '../test-utils.js';
import { EventBus } from '../../js/core/event-bus.js';
import { StateManager } from '../../js/core/state-manager.js';
import { LocalAdapter, RevisionedLocalAdapter } from '../../js/core/storage/local-adapter.js';
import { VERSION } from '../../js/core/version.js';
import { stripPatch } from '../../js/core/version-utils.js';

import { currentRevisionedDB, openRevisionedDB, REVISIONED_DB_NAME } from '../../js/core/idb-store.js';
import { ModuleRegistry } from '../../js/core/module-registry.js';
import { uid } from '../../js/core/uid.js';
import storageNotice from '../../js/startup/storage-notice.js';

async function revisionedFixture({ independent = false } = {}) {
  const prefix = `test-revisioned-sm-${uid()}_`;
  const projectId = uid();
  const instanceId = uid();
  const neighborId = uid();
  let disconnected = false;
  if (independent) await openRevisionedDB();
  const peer = independent ? await new Promise((resolve, reject) => {
    const open = indexedDB.open(REVISIONED_DB_NAME);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  }) : null;
  const second = new RevisionedLocalAdapter(prefix, peer ? { open: async () => peer } : undefined);
  await second.replaceProjects([{ id: projectId, entry: {
    id: projectId, name: 'Revisioned fixture', status: 'active', created: '', modified: '',
  }, doc: {
    projectMeta: { name: 'Revisioned fixture', cycle: 'dmaic' },
    phases: { define: [{ instanceId, moduleId: 'fixture' }, { instanceId: neighborId, moduleId: 'fixture' }] },
    moduleStates: { [instanceId]: { n: 1, tab: 'first', filter: 'mine' }, [neighborId]: { n: 10 } },
  } }]);
  const adapter = new RevisionedLocalAdapter(prefix, {
    open: () => disconnected ? Promise.reject(new Error('Store offline')) : openRevisionedDB(),
    current: () => disconnected ? null : currentRevisionedDB(),
  });
  const reg = new ModuleRegistry();
  reg.register({ id: 'fixture', phase: 'define', load: async () => ({ default: {
    Model: { schema: { fields: { n: {} }, view: { tab: {}, filter: {} } } },
  } }) });
  await reg.loadModule('fixture');
  const eventBus = new EventBus();
  const sm = new StateManager(eventBus, adapter);
  sm.setModuleRegistry(reg);
  await adapter.ready();
  await sm.load();
  assertEqual(sm.getActiveProjectId(), projectId);
  return { sm, second, adapter, eventBus, projectId, instanceId, neighborId,
    disconnect: (value) => { disconnected = value; }, closePeer: () => peer?.close() };
}

async function commitRemote(second, projectId, instanceId, value) {
  const latest = await second.readRevisionedProject(projectId);
  if (latest.status !== 'current') throw new Error('Missing fixture project');
  return second.commitProject({ projectId, incarnation: latest.incarnation, operationId: uid(),
    instances: [{ instanceId, expectedRevision: latest.instances.get(instanceId).revision, value }] });
}

async function readCurrent(adapter, id) {
  const snapshot = await adapter.readRevisionedProject(id);
  if (snapshot.status !== 'current') throw new Error('Missing fixture project');
  return snapshot;
}

async function installUnloadPrompt(sm, eventBus) {
  await storageNotice.init({ stateManager: sm, eventBus, i18n: { t: key => key },
    notify: () => document.createElement('div') });
}

function probeUnload() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function waitForDraftToReachStore(adapter, projectId, instanceId, expected) {
  for (let i = 0; i < 30; i++) {
    const snapshot = await readCurrent(adapter, projectId);
    if (snapshot.instances.get(instanceId)?.value?.n === expected) return snapshot;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The remaining draft did not reach IndexedDB');
}

const LS_PREFIX = `dmike_v${stripPatch(VERSION)}_`;

suite('StateManager — IndexedDB persistence', () => {
  test('module state survives an unload flush before the async debounce (Bug 012)', async () => {
    localStorage.removeItem(`${LS_PREFIX}projects`);
    const adapter = new LocalAdapter();
    const sm = new StateManager(new EventBus(), adapter);
    await sm.load();                              // opens IDB, activates a project
    sm.setModuleState('inst-x', { hello: 'world' }); // queued; 500ms debounce NOT fired
    // Model the page unload: the synchronous flush the unload handlers now use.
    adapter.flushSync();
    // Model the reload/restart: a fresh manager reading the same storage.
    const sm2 = new StateManager(new EventBus(), new LocalAdapter());
    await sm2.load();
    assertDeepEqual(sm2.getModuleState('inst-x'), { hello: 'world' });
  });

  test('reset clears local project metadata and IndexedDB state only for the open project', async () => {
    const sm = new StateManager(new EventBus(), new LocalAdapter());
    const first = sm.createProject('First local metadata test');
    await sm.load();
    assertEqual(sm.getActiveProjectId(), first);
    assertEqual(typeof sm.getLocalProjectMetadataKey, 'function');
    const firstKey = sm.getLocalProjectMetadataKey('rev');
    assertEqual(typeof firstKey, 'string');
    assertEqual(firstKey === `${LS_PREFIX}p_${first}_rev`, false);
    assertEqual(sm.getLocalProjectMetadataKey(''), null);
    localStorage.setItem(firstKey, 'first');
    const second = sm.createProject('Second local metadata test');
    await sm.switchProject(second);
    const secondKey = sm.getLocalProjectMetadataKey('rev');
    localStorage.setItem(secondKey, 'second');
    sm.setModuleState('reset-test-instance', { value: 1 });
    await sm.flushNow();
    await sm.reset();

    assertEqual(localStorage.getItem(firstKey), 'first');
    assertEqual(localStorage.getItem(secondKey), null);
    const reloaded = new StateManager(new EventBus(), new LocalAdapter());
    await reloaded.load();
    assertEqual(reloaded.getModuleState('reset-test-instance'), null);
  });
});

suite('StateManager — revisioned persistence', () => {
  test('keeps an offline draft and reports a conflict when the store recovers with newer content', async () => {
    const { sm, second, projectId, instanceId, disconnect } = await revisionedFixture();
    disconnect(true);
    sm.setModuleState(instanceId, { n: 2, tab: 'first', filter: 'mine' });
    await sm.flushNow();
    assertEqual(sm.getStorageStatus().unsaved, true);

    assertEqual((await commitRemote(second, projectId, instanceId, { n: 3, tab: 'second' })).status, 'committed');
    disconnect(false);
    await sm.retrySaving();
    const stored = await second.readRevisionedProject(projectId);
    if (stored.status !== 'current') throw new Error('Missing fixture project');
    assertDeepEqual(stored.instances.get(instanceId).value, { n: 3, tab: 'second' });
    assertDeepEqual(sm.getModuleState(instanceId), { n: 2, tab: 'first', filter: 'mine' });
    assertEqual(sm.getStorageStatus().unsaved, false);
    assertEqual(sm.getStorageStatus().conflict, 'changed');
    const exported = JSON.parse(await sm.exportAllJSON());
    assertDeepEqual(exported.projects.map(p => p.moduleStates[instanceId].n), [3, 2]);
  });

  test('rebases only explicit view changes and deletions onto a contested instance', async () => {
    const { sm, second, projectId, instanceId } = await revisionedFixture();
    assertEqual((await commitRemote(second, projectId, instanceId, { n: 8, tab: 'second', filter: 'theirs' })).status, 'committed');
    sm.setModuleState(instanceId, { n: 1, tab: 'first' });
    await sm.flushNow();
    const stored = await second.readRevisionedProject(projectId);
    if (stored.status !== 'current') throw new Error('Missing fixture project');
    assertDeepEqual(stored.instances.get(instanceId).value, { n: 8, tab: 'second' });
    assertDeepEqual(sm.getModuleState(instanceId), { n: 8, tab: 'second' });
    assertEqual(sm.getStorageStatus().conflict, null);
  });

  test('loads foreign state when a confirmed session becomes visible', async () => {
    const { sm, second, projectId, instanceId, eventBus } = await revisionedFixture();
    assertEqual((await commitRemote(second, projectId, instanceId, { n: 4 })).status, 'committed');
    let published = false;
    eventBus.on('state:remote-changed', () => { published = true; });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    for (let i = 0; i < 10 && !published; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assertEqual(published, true);
    assertDeepEqual(sm.getModuleState(instanceId), { n: 4 });
  });
  test('a model created while its structure write is in flight uses the assigned member revision', async () => {
    const { sm, second, adapter, projectId } = await revisionedFixture();
    const id = uid();
    let release;
    const allowed = new Promise(resolve => { release = resolve; });
    let announced;
    const preparing = new Promise(resolve => { announced = resolve; });
    const commit = adapter.commitProject.bind(adapter);
    adapter.commitProject = async request => {
      if (request.structure) { announced(); await allowed; }
      return commit(request);
    };

    sm.set('phases.measure', [{ instanceId: id, moduleId: 'fixture' }]);
    const flushed = sm.flushNow();
    await preparing;
    sm.setModuleState(id, { n: 9 });
    release();
    await flushed;

    const stored = await second.readRevisionedProject(projectId);
    if (stored.status !== 'current') throw new Error('Missing fixture project');
    assertDeepEqual(stored.instances.get(id).value, { n: 9 });
    assertEqual(sm.getInteractiveIntent(projectId, id), null);
  });

  test('a lost confirmation does not publish an older receipt over a newer stored instance', async () => {
    const { sm, second, adapter, projectId, instanceId } = await revisionedFixture();
    const commit = adapter.commitProject.bind(adapter);
    adapter.commitProject = async request => {
      const result = await commit(request);
      adapter.commitProject = commit;
      assertEqual(result.status, 'committed');
      return { status: 'unconfirmed' };
    };

    sm.setModuleState(instanceId, { n: 4, tab: 'first', filter: 'mine' });
    await sm.flushNow();
    assertEqual(sm.getStorageStatus().unsaved, true);
    assertEqual((await commitRemote(second, projectId, instanceId, { n: 6, tab: 'second' })).status, 'committed');
    await sm.retrySaving();

    assertEqual(sm.getInteractiveIntent(projectId, instanceId), null);
    assertDeepEqual(sm.getModuleState(instanceId), { n: 6, tab: 'second' });
    assertEqual(sm.getStorageStatus().unsaved, false);
  });

  test('a save confirms only the submitted draft generation', async () => {
    const { sm, second, adapter, projectId, instanceId } = await revisionedFixture();
    let release;
    const allowed = new Promise(resolve => { release = resolve; });
    let announced;
    const confirming = new Promise(resolve => { announced = resolve; });
    const commit = adapter.commitProject.bind(adapter);
    adapter.commitProject = async request => {
      adapter.commitProject = commit;
      const result = await commit(request);
      announced();
      await allowed;
      return result;
    };

    sm.setModuleState(instanceId, { n: 4, tab: 'first', filter: 'mine' });
    const flushed = sm.flushNow();
    await confirming;
    sm.setModuleState(instanceId, { n: 5, tab: 'first', filter: 'mine' });
    assertEqual((await commitRemote(second, projectId, instanceId, { n: 6, tab: 'second' })).status, 'committed');
    release();
    await flushed;

    const intent = sm.getInteractiveIntent(projectId, instanceId);
    assertDeepEqual(intent?.base.value, { n: 4, tab: 'first', filter: 'mine' });
    assertEqual(sm.getModuleState(instanceId).n, 5);
    assertEqual(sm.getStorageStatus().conflict, 'changed');
  });

  test('a foreign view observed during a content commit does not hide the confirmed content', async () => {
    const { sm, second, adapter, projectId, instanceId } = await revisionedFixture();
    let release;
    const allowed = new Promise(resolve => { release = resolve; });
    let announced;
    const preparing = new Promise(resolve => { announced = resolve; });
    const commit = adapter.commitProject.bind(adapter);
    adapter.commitProject = async request => {
      announced();
      await allowed;
      return commit(request);
    };

    sm.setModuleState(instanceId, { n: 4, tab: 'first', filter: 'mine' });
    const flushed = sm.flushNow();
    await preparing;

    const before = await second.readRevisionedProject(projectId);
    if (before.status !== 'current') throw new Error('Missing fixture project');
    const base = before.instances.get(instanceId);
    const changed = await second.commitProject({ projectId, incarnation: before.incarnation, operationId: uid(),
      instances: [{ instanceId, expectedRevision: base.revision, value: base.value,
        view: { keys: ['tab', 'filter'], changed: { tab: 'second' }, removed: [] } }] });
    await sm.load();
    release();
    await flushed;

    assertEqual(changed.status, 'committed');
    assertDeepEqual(sm.getModuleState(instanceId), { n: 4, tab: 'second', filter: 'mine' });
  });

  test('beforeunload protects a second model draft and staying lets both writes finish', async () => {
    const { sm, second, eventBus, projectId, instanceId, neighborId } = await revisionedFixture();
    await installUnloadPrompt(sm, eventBus);
    sm.setModuleState(instanceId, { n: 2 });
    sm.setModuleState(neighborId, { n: 11 });
    const warned = probeUnload();

    const saved = await waitForDraftToReachStore(second, projectId, neighborId, 11);
    assertEqual(saved.instances.get(instanceId).value.n, 2);
    assertEqual(warned, true);
  });

  test('beforeunload protects an existing model draft behind a structure commit', async () => {
    const { sm, second, eventBus, projectId, instanceId } = await revisionedFixture();
    await installUnloadPrompt(sm, eventBus);
    const newId = uid();
    sm.set('phases.measure', [{ instanceId: newId, moduleId: 'fixture' }]);
    sm.setModuleState(newId, { n: 3 });
    sm.setModuleState(instanceId, { n: 2 });
    const warned = probeUnload();

    const saved = await waitForDraftToReachStore(second, projectId, instanceId, 2);
    assertEqual(saved.instances.get(newId).value.n, 3);
    assertEqual(warned, true);
  });

  test('a single import cannot replace a project completed through another DB connection', async () => {
    const { sm, second, adapter, projectId, instanceId, closePeer } = await revisionedFixture({ independent: true });
    try {
      const current = await readCurrent(second, projectId);
      const replace = adapter.replaceProjects.bind(adapter);
      adapter.replaceProjects = async (...args) => {
        await second.setProjectStatus(projectId, 'completed');
        return replace(...args);
      };
      const incoming = JSON.stringify({ appVersion: VERSION, projectMeta: { name: 'Incoming project' },
        phases: current.structure.value.phases, moduleStates: { [instanceId]: { n: 99 } } });

      await assertRejects(() => sm.importJSON(incoming), /projectCompleted/);
      const completed = await readCurrent(second, projectId);
      assertEqual(completed.writable, false);
      assertEqual(completed.incarnation, current.incarnation);
      assertEqual(completed.structure.value.projectMeta.name, 'Revisioned fixture');
      assertEqual(completed.instances.get(instanceId).value.n, 1);
    } finally {
      closePeer();
    }
  });

  test('explicit recovery can reset a completed project with matching revisions', async () => {
    const { sm, second, projectId, instanceId } = await revisionedFixture();
    await sm.setProjectStatus(projectId, 'completed');
    await sm.reset();

    const reset = await readCurrent(second, projectId);
    assertEqual(reset.writable, false);
    assertEqual(reset.instances.has(instanceId), false);
  });

  test('a synchronous commit publishes its content after a foreign view was observed', async () => {
    const { sm, second, adapter, projectId, instanceId } = await revisionedFixture();
    const before = await readCurrent(second, projectId);
    const base = before.instances.get(instanceId);
    assertEqual((await second.commitProject({ projectId, incarnation: before.incarnation, operationId: uid(),
      instances: [{ instanceId, expectedRevision: base.revision, value: base.value,
        view: { keys: ['tab', 'filter'], changed: { tab: 'second' }, removed: [] } }] })).status, 'committed');
    const foreignView = await readCurrent(second, projectId);

    // Keep the existing debounce window open after an empty drain, so
    // pagehide is the first submitter of the next draft's transaction.
    sm.setModuleState(instanceId, sm.getModuleState(instanceId));
    await sm._revisioned.writing;

    let deliver;
    const terminal = new Promise(resolve => { deliver = resolve; });
    const sync = adapter.commitProjectSync.bind(adapter);
    adapter.commitProjectSync = (request, settled) => sync(request, outcome => deliver(() => settled(outcome)));
    sm.setModuleState(instanceId, { n: 4, tab: 'first', filter: 'mine' });
    window.dispatchEvent(new Event('pagehide'));
    const confirmCommit = await terminal;

    // Deliver the read ordered before the write, just before its
    // confirmation is handled on the page which stayed open.
    const read = sm.readRevisionedProject.bind(sm);
    sm.readRevisionedProject = async () => {
      sm.readRevisionedProject = read;
      return foreignView;
    };
    await sm.load();
    confirmCommit();
    await sm.flushNow();
    assertDeepEqual((await readCurrent(second, projectId)).instances.get(instanceId).value,
      { n: 4, tab: 'second', filter: 'mine' });
    assertDeepEqual(sm.getModuleState(instanceId), { n: 4, tab: 'second', filter: 'mine' });
  });

});
