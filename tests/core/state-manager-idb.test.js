/**
 * Tests for js/core/state-manager.js that need real IndexedDB (module states
 * are persisted there by LocalAdapter). Browser runner only.
 */
import { suite, test, assertDeepEqual, assertEqual, assertRejects } from '../test-utils.js';
import { EventBus } from '../../js/core/event-bus.js';
import { StateManager } from '../../js/core/state-manager.js';
import { LocalAdapter, RevisionedLocalAdapter } from '../../js/core/storage/local-adapter.js';
import { prepareProjectImport } from '../../js/core/import-file.js';
import { migrateToLatest } from '../../js/core/migrations.js';
import { parseCsvText } from '../../js/core/parser/csv.js';
import { createImportBudget } from '../../js/core/import-limits.js';
import { VERSION } from '../../js/core/version.js';
import { stripPatch } from '../../js/core/version-utils.js';

import { currentRevisionedDB, openRevisionedDB, REVISIONED_DB_NAME } from '../../js/core/idb-store.js';
import { ModuleRegistry } from '../../js/core/module-registry.js';
import { uid } from '../../js/core/uid.js';
import storageNotice from '../../js/startup/storage-notice.js';
import { createInstances } from '../../js/core/instances.js';
import { createProjectMerge } from '../../js/core/project-merge/coordinator.js';
import { createModule } from '../../js/core/template-module.js';
import { collectInverses, defineModel, number, text } from '../../js/core/model.js';
import { WorksheetModel } from '../../js/modules/worksheet/domain/model.js';
import { makeWorkspace } from '../helpers/instances-setup.js';

async function revisionedFixture({ independent = false, module, initial } = {}) {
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
    moduleStates: { [instanceId]: initial ?? { n: 1, tab: 'first', filter: 'mine' }, [neighborId]: { n: 10 } },
  } }]);
  const adapter = new RevisionedLocalAdapter(prefix, {
    open: () => disconnected ? Promise.reject(new Error('Store offline')) : openRevisionedDB(),
    current: () => disconnected ? null : currentRevisionedDB(),
  });
  const reg = new ModuleRegistry();
  reg.register({ id: 'fixture', phase: 'define', load: async () => ({ default: module ?? {
    Model: { schema: { fields: { n: {} }, view: { tab: {}, filter: {} } } },
  } }) });
  await reg.loadModule('fixture');
  const eventBus = new EventBus();
  const sm = new StateManager(eventBus, adapter);
  sm.setModuleRegistry(reg);
  await adapter.ready();
  await sm.load();
  assertEqual(sm.getActiveProjectId(), projectId);
  return { sm, second, adapter, eventBus, projectId, instanceId, neighborId, moduleRegistry: reg,
    disconnect: (value) => { disconnected = value; }, closePeer: () => peer?.close() };
}

async function historyFixture({ worksheet = false } = {}) {
  const Model = worksheet ? class extends WorksheetModel {} : defineModel({
    fields: { n: number({ default: 1 }), note: text({ default: '' }) }, view: { tab: text({ default: 'first' }) },
  });
  const module = createModule({ Model, descriptor: { id: 'fixture', phase: 'define' }, view() { return {}; },
    history: worksheet ? { mode: 'inverse' } : true });
  const initial = new Model();
  const sheet = worksheet ? initial.sheets[0] : null;
  const column = sheet ? { sheetId: sheet.id, columnId: sheet.columns[0].id } : null;
  const cell = (model, row, value) => model.setCells({ ...column, startRow: row, values: [value] });
  if (worksheet) cell(initial, 0, 'original');
  const fx = await revisionedFixture({ module, initial: initial.toJSON() });
  const svc = createInstances({ stateManager: fx.sm, moduleRegistry: fx.moduleRegistry, eventBus: fx.eventBus,
    workspace: makeWorkspace(), createSource: () => null });
  const record = await svc.ensureModel(fx.instanceId);
  const edit = fn => svc.write(fx.instanceId, fn);
  const step = direction => svc.applyHistoryStep(fx.instanceId, direction);
  const stored = async () => (await readCurrent(fx.second, fx.projectId)).instances.get(fx.instanceId);
  return { ...fx, svc, record, edit, step, stored, Model, cell, column };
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

  test('a project import can replace the same local draft generations confirmed during preparation', async () => {
    const { sm, second, projectId, instanceId } = await revisionedFixture();
    const added = uid();
    sm.set('phases.measure', [{ instanceId: added, moduleId: 'fixture' }]);
    sm.setModuleState(added, { n: 3 });
    sm.setModuleState(instanceId, { n: 2 });
    const expectedProject = sm.captureProjectImport();
    const incoming = JSON.stringify({ appVersion: VERSION, projectMeta: { name: 'Incoming project' },
      phases: sm.get('phases'), moduleStates: { [instanceId]: { n: 99 }, [added]: { n: 42 } } });
    await sm.flushNow();
    const current = await readCurrent(second, projectId);
    assertEqual(current.instances.get(instanceId).value.n, 2);
    assertEqual(current.instances.get(added).value.n, 3);

    const prepared = await prepareProjectImport({ size: incoming.length, text: async () => incoming },
      { budget: createImportBudget({}), dependencies: { migrate: migrateToLatest } });
    await sm.importPrepared(prepared, { expectedProject });
    const installed = await readCurrent(second, projectId);
    assertEqual(installed.structure.value.projectMeta.name, 'Incoming project');
    assertEqual(installed.instances.get(instanceId).value.n, 99);
    assertEqual(installed.instances.get(added).value.n, 42);
  });

  test('a captured local receipt does not authorize replacing a later local edit', async () => {
    const { sm, second, projectId, instanceId } = await revisionedFixture();
    sm.setModuleState(instanceId, { n: 2 });
    const expectedProject = sm.captureProjectImport();
    await sm.flushNow();
    sm.setModuleState(instanceId, { n: 3 });
    await sm.flushNow();
    const incoming = JSON.stringify({ appVersion: VERSION, phases: sm.get('phases'), moduleStates: { [instanceId]: { n: 99 } } });
    const prepared = await prepareProjectImport({ size: incoming.length, text: async () => incoming },
      { budget: createImportBudget({}), dependencies: { migrate: migrateToLatest } });

    await assertRejects(() => sm.importPrepared(prepared, { expectedProject }), /otherTab/);
    assertEqual((await readCurrent(second, projectId)).instances.get(instanceId).value.n, 3);
  });

  test('a captured local receipt does not authorize replacing a later foreign edit', async () => {
    const { sm, second, projectId, instanceId, neighborId, closePeer } = await revisionedFixture({ independent: true });
    try {
      sm.setModuleState(instanceId, { n: 2 });
      const expectedProject = sm.captureProjectImport();
      await sm.flushNow();
      assertEqual((await commitRemote(second, projectId, neighborId, { n: 25 })).status, 'committed');
      const incoming = JSON.stringify({ appVersion: VERSION, phases: sm.get('phases'), moduleStates: { [instanceId]: { n: 99 } } });
      const prepared = await prepareProjectImport({ size: incoming.length, text: async () => incoming },
        { budget: createImportBudget({}), dependencies: { migrate: migrateToLatest } });

      await assertRejects(() => sm.importPrepared(prepared, { expectedProject }), /otherTab/);
      assertEqual((await readCurrent(second, projectId)).instances.get(neighborId).value.n, 25);
    } finally { closePeer(); }
  });

  test('a prepared import cannot overwrite a confirmed write from another DB connection', async () => {
    const { sm, second, adapter, projectId, instanceId, closePeer } = await revisionedFixture({ independent: true });
    try {
      const expectedProject = sm.captureProjectImport();
      const current = await readCurrent(second, projectId);
      const incoming = JSON.stringify({ appVersion: VERSION, projectMeta: { name: 'Incoming project' },
        phases: current.structure.value.phases, moduleStates: { [instanceId]: { n: 99 } } });
      const prepared = await prepareProjectImport({ size: incoming.length, text: async () => incoming },
        { budget: createImportBudget({ fileBytes: incoming.length }), dependencies: { migrate: migrateToLatest } });
      const foreign = { n: 25, tab: 'foreign' };
      const receipt = await commitRemote(second, projectId, instanceId, foreign);
      assertEqual(receipt.status, 'committed');
      await sm.load();
      assertEqual(sm.getModuleState(instanceId).n, 25, 'this tab observed the foreign commit during preparation');

      await assertRejects(() => sm.importPrepared(prepared, { expectedProject }), /otherTab/);
      const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(adapter.getBrowserPrefix()));
      await reloaded.load();
      assertDeepEqual(reloaded.getModuleState(instanceId), foreign);
      assertEqual(reloaded.get('projectMeta.name'), 'Revisioned fixture');
    } finally {
      closePeer();
    }
  });

  test('rechecks instance revisions inside the replacement transaction without a refresh in this tab', async () => {
    const { sm, second, adapter, projectId, instanceId, closePeer } = await revisionedFixture({ independent: true });
    try {
      const expectedProject = sm.captureProjectImport();
      const incoming = JSON.stringify({ appVersion: VERSION, projectMeta: { name: 'Incoming project' },
        phases: sm.get('phases'), moduleStates: { [instanceId]: { n: 99 } } });
      const prepared = await prepareProjectImport({ size: incoming.length, text: async () => incoming },
        { budget: createImportBudget({}), dependencies: { migrate: migrateToLatest } });
      const foreign = { n: 25 };
      assertEqual((await commitRemote(second, projectId, instanceId, foreign)).status, 'committed');
      let entered = false;
      const replace = adapter.replaceProjects.bind(adapter);
      adapter.replaceProjects = (...args) => {
        entered = true;
        assertEqual(sm.getModuleState(instanceId).n, 1, 'this tab still has the original base');
        return replace(...args);
      };
      await assertRejects(() => sm.importPrepared(prepared, { expectedProject }), /otherTab/);
      assertEqual(entered, true);
      const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(adapter.getBrowserPrefix()));
      await reloaded.load();
      assertDeepEqual(reloaded.getModuleState(instanceId), foreign);
      assertEqual(reloaded.get('projectMeta.name'), 'Revisioned fixture');
    } finally {
      closePeer();
    }
  });

  test('checks the same profile again after import redaction prepares the stored document', async () => {
    const { sm, adapter, moduleRegistry, instanceId } = await revisionedFixture();
    moduleRegistry.loadImportRedactor = async () => value => ({ ...value, note: 'x'.repeat(41) });
    const expectedProject = sm.captureProjectImport();
    const incoming = JSON.stringify({ appVersion: VERSION, projectMeta: { name: 'Incoming project' },
      phases: sm.get('phases'), moduleStates: { [instanceId]: { n: 99 } } });
    const prepared = await prepareProjectImport({ size: incoming.length, text: async () => incoming },
      { budget: createImportBudget({ fieldChars: 40 }), dependencies: { migrate: migrateToLatest } });
    await assertRejects(() => sm.importPrepared(prepared, { expectedProject }), /limitExceeded/);
    const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(adapter.getBrowserPrefix()));
    await reloaded.load();
    assertEqual(reloaded.getModuleState(instanceId).n, 1);
    assertEqual(reloaded.get('projectMeta.name'), 'Revisioned fixture');
  });

  test('a bulk settings write failure rolls back the project registry and settings after reopening', async () => {
    const { sm, adapter, projectId } = await revisionedFixture();
    const prefix = adapter.getBrowserPrefix();
    const key = `${prefix}settings`;
    const before = JSON.stringify({ language: 'en', theme: 'dark' });
    localStorage.setItem(key, before);
    const put = IDBObjectStore.prototype.put;
    let projectWrite = false;
    let failed = false;
    IDBObjectStore.prototype.put = function (value, key) {
      if (value?.entry?.name === 'Incoming project') projectWrite = true;
      if (value?.settingsImport?.value.theme === 'light') {
        failed = true;
        throw new DOMException('Settings write failed', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
    try {
      const incoming = JSON.stringify({ appVersion: VERSION, settings: { language: 'de', theme: 'light' },
        projects: [{ projectMeta: { name: 'Incoming project' }, phases: {} }] });
      await assertRejects(() => sm.importAllJSON(incoming), /notStored/);
      assertEqual(failed, true);
      assertEqual(projectWrite, true, 'the project write started before settings failed');
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(prefix));
    await reloaded.load();
    assertDeepEqual(reloaded.getProjects().map(({ id }) => id), [projectId]);
    assertEqual(reloaded.get('settings.language'), 'en');
    assertEqual(reloaded.get('settings.theme'), 'dark');
    assertEqual(localStorage.getItem(key), before);
  });

  test('an IndexedDB rollback never exposes imported settings to a concurrent settings save', async () => {
    const { sm, adapter, second, projectId, instanceId } = await revisionedFixture();
    const prefix = adapter.getBrowserPrefix();
    const settingsKey = `${prefix}settings`;
    const before = { language: 'en', theme: 'dark' };
    localStorage.setItem(settingsKey, JSON.stringify(before));
    const peer = new StateManager(new EventBus(), second);
    await peer.load();
    const put = IDBObjectStore.prototype.put;
    let failed = false;
    let browserDuringCommit;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (value?.settingsImport?.value.theme === 'light') {
        request.addEventListener('success', () => {
          browserDuringCommit = JSON.parse(localStorage.getItem(settingsKey));
          peer.set('settings.language', 'de');
          peer.save();
          failed = true;
          this.transaction.abort();
        });
      }
      return request;
    };
    const incoming = JSON.stringify({ appVersion: VERSION, projectMeta: { name: 'Incoming project' },
      phases: sm.get('phases'), moduleStates: { [instanceId]: { n: 99 } }, settings: { language: 'en', theme: 'light' } });
    try {
      await assertRejects(() => sm.importJSON(incoming), /notStored/);
      assertEqual(failed, true);
      assertDeepEqual(browserDuringCommit, before);
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(prefix));
    await reloaded.load();
    assertEqual(reloaded.getActiveProjectId(), projectId);
    assertEqual(reloaded.getModuleState(instanceId).n, 1);
    assertEqual(reloaded.get('projectMeta.name'), 'Revisioned fixture');
    assertEqual(reloaded.get('settings.language'), 'de');
    assertEqual(reloaded.get('settings.theme'), 'dark');
  });

  test('a settings edit by a tab without the import receipt combines with the committed import', async () => {
    const { sm, adapter, second, projectId } = await revisionedFixture();
    const prefix = adapter.getBrowserPrefix();
    const key = `${prefix}settings`;
    localStorage.setItem(key, JSON.stringify({ language: 'en', theme: 'dark' }));
    const peer = new StateManager(new EventBus(), second);
    await peer.load();
    await sm.importAllJSON(JSON.stringify({ appVersion: VERSION, settings: { language: 'en', theme: 'light' },
      projects: [{ projectMeta: { name: 'Incoming project' }, phases: {} }] }));
    assertEqual(peer.get('settings.theme'), 'dark', 'the other tab has not refreshed since the import');
    peer.set('settings.language', 'de');
    peer.save();
    const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(prefix));
    await reloaded.load();
    assertEqual(reloaded.getActiveProjectId(), projectId);
    assertEqual(reloaded.getProjects().some(({ name }) => name === 'Incoming project'), true);
    assertEqual(reloaded.get('settings.language'), 'de');
    assertEqual(reloaded.get('settings.theme'), 'light');
    reloaded.set('settings.theme', 'dark');
    reloaded.save();
    const reopened = new StateManager(new EventBus(), new RevisionedLocalAdapter(prefix));
    await reopened.load();
    assertEqual(reopened.get('settings.language'), 'de');
    assertEqual(reopened.get('settings.theme'), 'dark');
  });

  test('a stale FMEA edit preserves removals after the imported settings reach browser storage', async () => {
    const { sm, adapter, second } = await revisionedFixture();
    const prefix = adapter.getBrowserPrefix();
    const key = `${prefix}settings`;
    localStorage.setItem(key, JSON.stringify({ language: 'de', fmea: { defaultMethod: 'rpn', defaultType: 'design' } }));
    const peer = new StateManager(new EventBus(), second);
    await peer.load();

    await sm.importAllJSON(JSON.stringify({ appVersion: VERSION, projects: [], settings: { language: 'en' } }));
    sm.save();
    const materialized = JSON.parse(localStorage.getItem(key));
    assertEqual(materialized.language, 'en');
    assertEqual(materialized.fmea, undefined);
    assertEqual(peer.get('settings.fmea.defaultType'), 'design');

    peer.set('settings.fmea.defaultMethod', 'ap');
    peer.save();
    const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(prefix));
    await reloaded.load();
    assertEqual(reloaded.get('settings.language'), 'en');
    assertDeepEqual(reloaded.get('settings.fmea'), { defaultMethod: 'ap' });
  });

  test('ordinary settings saves preserve object, array, and removal semantics', async () => {
    const { sm, adapter } = await revisionedFixture();
    const prefix = adapter.getBrowserPrefix();
    const key = `${prefix}settings`;
    localStorage.setItem(key, JSON.stringify({ language: 'de', theme: 'dark', fmea: null, chartColors: ['#ffffff'] }));
    await sm.load();
    sm.set('settings.fmea', { defaultMethod: 'ap' });
    sm.set('settings.shortcuts', {});
    sm.set('settings.chartColors', []);
    sm.set('settings.theme', undefined);
    sm.save();

    const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(prefix));
    await reloaded.load();
    assertDeepEqual(reloaded.get('settings.fmea'), { defaultMethod: 'ap' });
    assertDeepEqual(reloaded.get('settings.shortcuts'), {});
    assertDeepEqual(reloaded.get('settings.chartColors'), []);
    assertEqual(reloaded.get('settings.theme'), undefined);
  });

  for (const clear of [false, true]) {
    test(`a peer’s first settings save preserves imported values (${clear ? 'cleared local settings' : 'absent local settings'})`, async () => {
      const { sm, adapter, second } = await revisionedFixture();
      const prefix = adapter.getBrowserPrefix();
      const key = `${prefix}settings`;
      if (clear) localStorage.setItem(key, JSON.stringify({ language: 'de', theme: 'light', confidenceLevel: 95 }));
      else assertEqual(localStorage.getItem(key), null);
      const peer = new StateManager(new EventBus(), second);
      await peer.load();
      assertEqual(peer.get('settings.confidenceLevel'), 95);

      await sm.importAllJSON(JSON.stringify({ appVersion: VERSION, projects: [],
        settings: { language: 'de', theme: 'dark', confidenceLevel: 99,
          glossary: { inlineLinksEnabled: true, showExamples: true } } }));
      if (clear) localStorage.removeItem(key);
      peer.set('settings.language', 'en');
      peer.set('settings.glossary.inlineLinksEnabled', false);
      peer.save();

      const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(prefix));
      await reloaded.load();
      assertEqual(reloaded.get('settings.language'), 'en');
      assertEqual(reloaded.get('settings.theme'), 'dark');
      assertEqual(reloaded.get('settings.confidenceLevel'), 99);
      assertDeepEqual(reloaded.get('settings.glossary'), { inlineLinksEnabled: false, showExamples: true });
    });
  }

  test('a new IndexedDB settings receipt takes effect when a higher old browser stamp survives', async () => {
    const { sm, adapter } = await revisionedFixture();
    const prefix = adapter.getBrowserPrefix();
    const key = `${prefix}settings`;
    const importSettings = (state, settings) => state.importAllJSON(JSON.stringify({ appVersion: VERSION,
      settings, projects: [] }));
    await importSettings(sm, { theme: 'light', confidenceLevel: 98 });
    await importSettings(sm, { theme: 'dark', confidenceLevel: 99 });
    sm.save();
    const oldBrowserSettings = JSON.parse(localStorage.getItem(key));
    assertEqual(oldBrowserSettings.theme, 'dark');

    // Reset only this fixture’s authoritative IndexedDB namespace metadata.
    // The same localStorage key and the fixture project remain available.
    const db = await openRevisionedDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('revisionedProjects', 'readwrite');
      tx.objectStore('revisionedProjects').delete([prefix]);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    const newStore = new StateManager(new EventBus(), new RevisionedLocalAdapter(prefix));
    await newStore.load();
    await importSettings(newStore, { theme: 'light', confidenceLevel: 97 });
    const reopened = new StateManager(new EventBus(), new RevisionedLocalAdapter(prefix));
    await reopened.load();
    assertEqual(reopened.get('settings.theme'), 'light');
    assertEqual(reopened.get('settings.confidenceLevel'), 97);
  });

  test('accepts and stores one migrated file after the final quota check', async () => {
    const { sm, adapter, instanceId } = await revisionedFixture();
    const expectedProject = sm.captureProjectImport();
    const incoming = JSON.stringify({ appVersion: VERSION, projectMeta: { name: 'Incoming project' },
      phases: sm.get('phases'), moduleStates: { [instanceId]: { n: 99 } } });
    let reads = 0;
    let migrations = 0;
    const prepared = await prepareProjectImport({ size: incoming.length, text: async () => { reads++; return incoming; } },
      { budget: createImportBudget({ fileBytes: incoming.length }),
        dependencies: { migrate(raw, target) { migrations++; return migrateToLatest(raw, target); } } });
    await assertRejects(() => sm.importPrepared(prepared, { expectedProject, estimate: async () => ({ quota: 1, usage: 1 }) }),
      /insufficientQuota/);
    assertEqual(sm.getModuleState(instanceId).n, 1);
    const controller = new AbortController();
    await sm.importPrepared(prepared, { expectedProject, signal: controller.signal, onCommitting: () => controller.abort() });
    assertEqual(reads, 1);
    assertEqual(migrations, 1);

    const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(adapter.getBrowserPrefix()));
    await reloaded.load();
    assertEqual(reloaded.get('projectMeta.name'), 'Incoming project');
    assertEqual(reloaded.getModuleState(instanceId).n, 99);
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

suite('StateManager — conditional History', () => {
  test('a project switch keeps unchanged History and a replacement drops it', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const other = await fx.sm.createProject('Other project');
    await fx.sm.switchProject(other);
    assertEqual(fx.sm.getActiveProjectId(), other);
    await fx.sm.switchProject(fx.projectId);
    const rebound = await fx.svc.ensureModel(fx.instanceId);
    assertEqual(rebound === fx.record, false);
    assertEqual(await fx.step('undo'), true);
    assertEqual((await fx.stored()).value.n, 1);
    assertEqual(await fx.step('redo'), true);

    await fx.sm.switchProject(other);
    const saved = await readCurrent(fx.second, fx.projectId);
    await fx.second.replaceProjects([{ id: fx.projectId, doc: { ...saved.structure.value,
      moduleStates: { [fx.instanceId]: saved.instances.get(fx.instanceId).value } } }]);
    await fx.sm.switchProject(fx.projectId);
    assertEqual(await fx.step('undo'), false);
    assertEqual((await fx.stored()).value.n, 2);
  });

  test('an intervening revision invalidates inactive History even when content returns to its old value', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const other = await fx.sm.createProject('Other project');
    await fx.sm.switchProject(other);
    assertEqual(fx.sm.getActiveProjectId(), other);
    const before = await fx.stored();
    assertEqual((await commitRemote(fx.second, fx.projectId, fx.instanceId, { ...before.value, n: 9 })).status, 'committed');
    assertEqual((await commitRemote(fx.second, fx.projectId, fx.instanceId, before.value)).status, 'committed');
    await fx.sm.switchProject(fx.projectId);
    assertEqual(await fx.step('undo'), false);
    assertEqual((await fx.stored()).value.n, 2);
  });

  test('confirms snapshot Undo and Redo and keeps a view committed in the meantime', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const commit = fx.adapter.commitProject.bind(fx.adapter);
    fx.adapter.commitProject = async (request, guard) => {
      fx.adapter.commitProject = commit;
      const base = await fx.stored();
      const result = await fx.second.commitProject({ ...request, operationId: uid(), instances: [{
        instanceId: fx.instanceId, expectedRevision: base.revision, value: { ...base.value, tab: 'foreign' },
        view: { keys: ['tab'], changed: { tab: 'foreign' }, removed: [] },
      }] });
      assertEqual(result.instanceRevisions.get(fx.instanceId), base.revision);
      assertEqual(fx.record.history.canRedo, false);
      assertEqual(fx.record.model.n, 2);
      return commit(request, guard);
    };
    assertEqual(await fx.step('undo'), true);
    assertEqual(fx.record.history.canRedo, true);
    assertDeepEqual([fx.record.model.n, fx.record.model.tab], [1, 'foreign']);
    assertEqual(await fx.step('redo'), true);
    const { value } = await fx.stored();
    assertDeepEqual([value.n, value.tab], [2, 'foreign']);
    assertEqual(fx.record.history.canRedo, false);
  });

  test('commits both directions of an ordinary worksheet step as inverse commands', async () => {
    const fx = await historyFixture({ worksheet: true });
    await fx.edit(model => fx.cell(model, 0, 'local'));
    await fx.sm.flushNow();
    assertEqual(fx.record.history.previewStep('undo').kind, 'inverse');
    assertEqual(await fx.step('undo'), true);
    assertEqual((await fx.stored()).value.sheets[0].data.columns[0][0], 'original');
    assertEqual(fx.record.history.previewStep('redo').kind, 'inverse');
    assertEqual(await fx.step('redo'), true);
    assertEqual((await fx.stored()).value.sheets[0].data.columns[0][0], 'local');
  });

  test('publishes the worksheet import on its receipt, with one Undo and the confirmed foreign view', async () => {
    const fx = await historyFixture({ worksheet: true });
    const target = await fx.record.prepareImport();
    const parsedSheet = parseCsvText('Price\n3\n5\n', { hasHeader: 'auto', detectTypes: false }).sheets[0];
    const sheetId = target.value.sheets[0].id;
    const before = await fx.stored();
    const gridView = { [sheetId]: { colWidths: { [target.value.sheets[0].columns[0].id]: 177 }, selection: null } };
    const commit = fx.adapter.commitProject.bind(fx.adapter);
    fx.adapter.commitProject = async (request, guard) => {
      fx.adapter.commitProject = commit;
      const foreign = await fx.second.commitProject({ ...request, operationId: uid(), instances: [{
        instanceId: fx.instanceId, expectedRevision: before.revision, value: { ...before.value, gridView },
        view: { keys: ['activeSheetId', 'gridView'], changed: { gridView }, removed: [] },
      }] });
      assertEqual(foreign.instanceRevisions.get(fx.instanceId), before.revision);
      assertEqual(fx.record.history.canUndo, false);
      assertEqual(fx.record.model.sheets[0].data.columns[0][0], 'original');
      return commit(request, guard);
    };
    await target.commit(model => model.importParsedCsv({ sheetId, parsedSheet }));
    assertDeepEqual(fx.record.model.sheets[0].data.columns[0], [3, 5]);
    assertDeepEqual(fx.sm.getModuleState(fx.instanceId).gridView, gridView);
    assertDeepEqual((await fx.stored()).value.gridView, gridView);
    assertEqual(await fx.step('undo'), true);
    assertEqual(await fx.step('undo'), false);
    assertEqual((await fx.stored()).value.sheets[0].data.columns[0][0], 'original');
    assertEqual(await fx.step('redo'), true);
    assertDeepEqual((await fx.stored()).value.sheets[0].data.columns[0], [3, 5]);
  });

  test('publishes the worksheet import and one Undo when a local view edit is pending at the receipt', async () => {
    const fx = await historyFixture({ worksheet: true });
    fx.record.captureHistoryInput = () => fx.sm.setModuleState(fx.instanceId, fx.record.model.toJSON());
    const target = await fx.record.prepareImport();
    const parsedSheet = parseCsvText('Price\n3\n5\n', { hasHeader: 'auto', detectTypes: false }).sheets[0];
    const sheetId = target.value.sheets[0].id;
    const gridView = { [sheetId]: { colWidths: { [target.value.sheets[0].columns[0].id]: 177 }, selection: null } };
    const commit = fx.adapter.commitProject.bind(fx.adapter);
    fx.adapter.commitProject = async (request, guard) => {
      const receipt = await commit(request, guard);
      fx.adapter.commitProject = commit;
      assertEqual(receipt.status, 'committed');
      assertEqual(fx.record.model.sheets[0].data.columns[0][0], 'original');
      assertEqual(fx.record.history.canUndo, false);
      fx.record.model.gridView = gridView;
      return receipt;
    };
    await target.commit(model => model.importParsedCsv({ sheetId, parsedSheet }));
    assertDeepEqual(fx.record.model.sheets[0].data.columns[0], [3, 5]);
    assertDeepEqual(fx.record.model.gridView, gridView);
    assertEqual(fx.record.history.canUndo, true);
    assertEqual(await fx.step('undo'), true);
    assertEqual(await fx.step('undo'), false);
    assertEqual((await fx.stored()).value.sheets[0].data.columns[0][0], 'original');
    assertDeepEqual((await fx.stored()).value.gridView, gridView);
  });

  test('a prepared worksheet import keeps its original revision after another connection changes the sheet', async () => {
    const fx = await historyFixture({ worksheet: true });
    const target = await fx.record.prepareImport();
    const parsedSheet = parseCsvText('Price\n3\n5\n', { hasHeader: 'auto', detectTypes: false }).sheets[0];
    const sheetId = target.value.sheets[0].id;
    const foreign = fx.Model.fromJSON(target.value);
    fx.cell(foreign, 0, 'foreign');
    assertEqual((await commitRemote(fx.second, fx.projectId, fx.instanceId, foreign.toJSON())).status, 'committed');

    await assertRejects(() => target.commit(model => model.importParsedCsv({ sheetId, parsedSheet })), /otherTab/);
    assertEqual(fx.record.history.canUndo, false);
    assertEqual(fx.record.model.sheets[0].data.columns[0][0], 'original');
    const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(fx.adapter.getBrowserPrefix()));
    await reloaded.load();
    assertEqual(reloaded.getModuleState(fx.instanceId).sheets[0].data.columns[0][0], 'foreign');
  });

  test('a foreign worksheet commit during the initial Store read invalidates the captured content', async () => {
    const fx = await historyFixture({ worksheet: true });
    const read = fx.sm.readRevisionedProject.bind(fx.sm);
    fx.sm.readRevisionedProject = async (id, opts) => {
      if (opts?.instanceIds) {
        const foreign = fx.Model.fromJSON((await fx.stored()).value);
        fx.cell(foreign, 0, 'foreign');
        assertEqual((await commitRemote(fx.second, fx.projectId, fx.instanceId, foreign.toJSON())).status, 'committed');
        await fx.sm.load();
      }
      return read(id, opts);
    };
    await assertRejects(() => fx.record.prepareImport(), /otherTab/);
    assertEqual(fx.record.model.sheets[0].data.columns[0][0], 'foreign');
    assertEqual(fx.record.history.canUndo, false);
  });

  test('a worksheet transaction failure leaves the existing Undo and stored data untouched', async () => {
    const fx = await historyFixture({ worksheet: true });
    await fx.edit(model => fx.cell(model, 0, 'local'));
    await fx.sm.flushNow();
    const target = await fx.record.prepareImport();
    const parsedSheet = parseCsvText('Price\n3\n5\n', { hasHeader: 'auto', detectTypes: false }).sheets[0];
    const sheetId = target.value.sheets[0].id;
    const put = IDBObjectStore.prototype.put;
    let failed = false;
    IDBObjectStore.prototype.put = function (value, key) {
      const result = put.call(this, value, key);
      if (value?.value?.sheets?.[0].data.columns[0][0] === 3) {
        result.addEventListener('success', () => { failed = true; this.transaction.abort(); });
      }
      return result;
    };
    try {
      await assertRejects(() => target.commit(model => model.importParsedCsv({ sheetId, parsedSheet })), /notStored/);
      assertEqual(failed, true);
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    const reloaded = new StateManager(new EventBus(), new RevisionedLocalAdapter(fx.adapter.getBrowserPrefix()));
    await reloaded.load();
    assertEqual(reloaded.getModuleState(fx.instanceId).sheets[0].data.columns[0][0], 'local');
    assertEqual(fx.record.model.sheets[0].data.columns[0][0], 'local');
    assertEqual(await fx.step('undo'), true);
    assertEqual(await fx.step('undo'), false);
    assertEqual((await fx.stored()).value.sheets[0].data.columns[0][0], 'original');
  });

  for (const direction of ['undo', 'redo']) {
    test(`a conflicting snapshot ${direction} passes its original base and records only the resolved local contribution`, async () => {
      const fx = await historyFixture();
      await fx.edit(model => { model.n = 2; });
      await fx.sm.flushNow();
      if (direction === 'redo') assertEqual(await fx.step('undo'), true);
      const base = await fx.stored();
      const next = direction === 'undo' ? 1 : 2;
      const remote = { ...base.value, note: 'foreign' };
      await commitRemote(fx.second, fx.projectId, fx.instanceId, remote);
      const observed = [];
      fx.sm.setProjectMerge({ onStoreChange: async () => {}, resolveInteractive: async intent => {
        observed.push(intent);
        const fresh = await fx.stored();
        assertDeepEqual(fresh.value, remote);
        const merged = { ...fresh.value, n: intent.local.n };
        const receipt = await commitRemote(fx.second, fx.projectId, fx.instanceId, merged);
        assertEqual(fx.svc.publishCommitted({ ...intent, record: fx.record, epoch: fx.record.epoch,
          before: fresh.value, after: merged, beforeRevision: fresh.revision,
          revision: receipt.instanceRevisions.get(fx.instanceId), history: { kind: 'snapshot' } }), true);
      } });
      assertEqual(await fx.step(direction), false);
      assertEqual(observed.length, 1);
      assertEqual(observed[0].kind, direction);
      assertDeepEqual(observed[0].base, base);
      assertDeepEqual([observed[0].local.n, observed[0].local.note], [next, '']);
      assertDeepEqual([(await fx.stored()).value.n, fx.record.model.note], [next, 'foreign']);
      assertEqual(await fx.step('undo'), true);
      assertDeepEqual((await fx.stored()).value, remote);
      assertEqual(await fx.step('redo'), true);
      assertDeepEqual((await fx.stored()).value, { ...remote, n: next });
    });

    test(`a positional worksheet ${direction} never runs against rows added by a foreign writer`, async () => {
      const fx = await historyFixture({ worksheet: true });
      await fx.edit(model => fx.cell(model, 0, 'local'));
      await fx.sm.flushNow();
      if (direction === 'redo') assertEqual(await fx.step('undo'), true);
      const base = await fx.stored();
      const foreign = fx.Model.fromJSON(base.value);
      foreign.addRows({ sheetId: fx.column.sheetId, count: 1, position: 0 });
      fx.cell(foreign, 0, 'foreign');
      await commitRemote(fx.second, fx.projectId, fx.instanceId, foreign.toJSON());
      const next = direction === 'undo' ? 'original' : 'local';
      const observed = [];
      fx.sm.setProjectMerge({ onStoreChange: async () => {}, resolveInteractive: async intent => {
        observed.push(intent);
        const fresh = await fx.stored();
        assertDeepEqual(fresh.value.sheets[0].data.columns[0].slice(0, 2), ['foreign', base.value.sheets[0].data.columns[0][0]]);
        // Model the Merge port's accepted contribution on the identified row.
        const accepted = fx.Model.fromJSON(fresh.value);
        const inverses = [];
        collectInverses(accepted, () => fx.cell(accepted, 1, intent.local.sheets[0].data.columns[0][0]), inverses);
        const merged = accepted.toJSON();
        const receipt = await commitRemote(fx.second, fx.projectId, fx.instanceId, merged);
        assertEqual(fx.svc.publishCommitted({ ...intent, record: fx.record, epoch: fx.record.epoch,
          before: fresh.value, after: merged, beforeRevision: fresh.revision,
          revision: receipt.instanceRevisions.get(fx.instanceId), history: { kind: 'inverse', commands: inverses } }), true);
      } });
      assertEqual(await fx.step(direction), false);
      assertEqual(observed.length, 1);
      assertEqual(observed[0].kind, direction);
      assertDeepEqual(observed[0].base, base);
      assertEqual(observed[0].local.sheets[0].data.columns[0][0], next);
      const rows = async () => (await fx.stored()).value.sheets[0].data.columns[0].slice(0, 2);
      assertDeepEqual(await rows(), ['foreign', next]);
      assertEqual(await fx.step('undo'), true);
      assertDeepEqual(await rows(), ['foreign', base.value.sheets[0].data.columns[0][0]]);
      assertEqual(await fx.step('redo'), true);
      assertDeepEqual(await rows(), ['foreign', next]);
    });
  }

  test('a rejected write leaves the confirmed cursor in place', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const move = fx.record.history.previewStep('undo');
    fx.adapter.commitProject = async () => ({ status: 'read_only' });
    assertEqual(await fx.step('undo'), false);
    assertEqual(fx.record.history.previewStep('undo').token, move.token);
    assertEqual(fx.record.history.canRedo, false);
    assertEqual(fx.record.model.n, 2);
  });

  test('Undo of an unconfirmed edit keeps its conflict intent through a no-op resolution', async () => {
    const fx = await historyFixture();
    fx.sm._scheduleFlush = () => {}; // the History request triggers the pending edit's save
    const base = await fx.stored();
    await fx.edit(model => { model.n = 2; });
    assertEqual((await commitRemote(fx.second, fx.projectId, fx.instanceId, { ...base.value, n: 9 })).status, 'committed');
    const observed = [];
    fx.sm.setProjectMerge({ onStoreChange: async () => {}, resolveInteractive: async intent => {
      observed.push(intent);
      assertDeepEqual(fx.sm.getInteractiveIntent(fx.projectId, fx.instanceId), intent);
      assertEqual(fx.record.model.n, 2);
      const remote = await fx.stored();
      assertEqual(fx.svc.publishCommitted({ ...intent, intent, record: fx.record, epoch: fx.record.epoch,
        before: remote.value, after: remote.value, beforeRevision: remote.revision,
        revision: remote.revision, history: { kind: 'remote' } }), true);
    } });
    assertEqual(await fx.step('undo'), false, 'the conflicting Undo routes through the port');
    assertEqual(observed.length, 1);
    assertDeepEqual(observed[0].base, base);
    assertEqual(observed[0].local.n, 1);
    assertEqual(observed[0].kind, 'undo');
    assertEqual(fx.record.model.n, 9);
    assertEqual(fx.sm.getInteractiveIntent(fx.projectId, fx.instanceId), null);
    assertEqual(fx.record.history.canRedo, false, 'the no-op resolution adds no redo step');
  });

  test('a delayed receipt does not advance the History cursor of a replacement view', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    fx.record.captureHistoryInput = () => {};
    const commit = fx.adapter.commitProject.bind(fx.adapter);
    fx.adapter.commitProject = async (request, guard) => {
      const outcome = await commit(request, guard);
      fx.record.captureHistoryInput = () => {};
      return outcome;
    };
    assertEqual(await fx.step('undo'), false);
    assertEqual((await fx.stored()).value.n, 1);
    assertEqual(fx.record.model.n, 1);
    assertEqual(fx.record.history.canRedo, false);
  });

  test('an Undo guarded by the old incarnation cannot write into a same-ID project replacement', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const saved = await readCurrent(fx.second, fx.projectId);
    const replacement = { ...saved.instances.get(fx.instanceId).value, n: 9 };
    const commit = fx.adapter.commitProject.bind(fx.adapter);
    fx.adapter.commitProject = async (request, guard) => {
      fx.adapter.commitProject = commit;
      await fx.second.replaceProjects([{ id: fx.projectId, doc: { ...saved.structure.value,
        moduleStates: { [fx.instanceId]: replacement } } }]);
      return commit(request, guard);
    };
    assertEqual(await fx.step('undo'), false);
    assertDeepEqual((await fx.stored()).value, replacement);
    assertEqual(fx.record.history.canRedo, false);
  });

  test('preserves a newer edit when a History confirmation is already in flight', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    let release;
    const allow = new Promise(resolve => { release = resolve; });
    let ready;
    const submitted = new Promise(resolve => { ready = resolve; });
    const commit = fx.adapter.commitProject.bind(fx.adapter);
    fx.adapter.commitProject = async (request, guard) => {
      fx.adapter.commitProject = commit;
      const outcome = await commit(request, guard);
      ready();
      await allow;
      return outcome;
    };
    const undo = fx.step('undo');
    await submitted;
    try { await fx.edit(model => { model.note = 'new input'; }); } finally { release(); }
    const latest = [];
    fx.sm.setProjectMerge({ onStoreChange: async () => {}, resolveInteractive: async intent => { latest.push(intent); } });
    assertEqual(await undo, false);
    assertEqual(fx.record.model.note, 'new input');
    assertEqual(fx.record.history.canRedo, false);
    assertEqual((await fx.stored()).value.n, 1);
    assertEqual(latest.length, 1);
    assertEqual(latest[0].local.note, 'new input');
    assertEqual(latest[0].kind, 'edit');
  });

  test('keeps an offline cursor and original revision while local edits and export continue', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const base = await fx.stored();
    fx.disconnect(true);
    assertEqual(await fx.step('undo'), true);
    assertDeepEqual([fx.record.model.n, fx.record.history.canRedo, fx.record.draftHistory.canRedo], [1, false, true]);
    await fx.edit(model => { model.n = 3; });
    assertEqual(await fx.step('undo'), true);
    assertEqual(await fx.step('redo'), true);
    const intent = fx.sm.getInteractiveIntent(fx.projectId, fx.instanceId);
    assertDeepEqual(intent.base, base);
    assertDeepEqual([intent.local.n, intent.kind], [3, 'redo']);
    const exported = JSON.parse(await fx.sm.exportAllJSON());
    assertEqual(exported.projects.at(-1).moduleStates[fx.instanceId].n, 3);
    fx.disconnect(false);
    await fx.sm.retrySaving();
    assertEqual((await fx.stored()).value.n, 3);
    assertEqual(fx.record.draftHistory, undefined);
    assertEqual(await fx.step('undo'), true);
    assertEqual((await fx.stored()).value.n, 1);
  });

  test('Undo also works in a new local module whose membership has yet to reach the Store', async () => {
    const fx = await historyFixture();
    const added = uid();
    fx.disconnect(true);
    fx.sm.set('phases.define', [...fx.sm.get('phases.define'), { instanceId: added, moduleId: 'fixture' }]);
    const record = await fx.svc.ensureModel(added);
    await fx.svc.write(added, model => { model.n = 5; });
    assertEqual(fx.sm.getConfirmedInstance(added), null);
    assertEqual(await fx.svc.applyHistoryStep(added, 'undo'), true);
    assertEqual(record.model.n, 1);
    assertEqual(record.draftHistory.canRedo, true);
    fx.disconnect(false);
    await fx.sm.retrySaving();
    assertEqual(record.draftHistory, undefined);
    assertEqual(record.history.canRedo, true);
    assertEqual(await fx.svc.applyHistoryStep(added, 'redo'), true);
    const current = await readCurrent(fx.second, fx.projectId);
    assertEqual(current.instances.get(added).value.n, 5);
  });

  test('recovery sends the latest visible offline history state against its original base', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const base = await fx.stored();
    fx.disconnect(true);
    assertEqual(await fx.step('undo'), true);
    await fx.edit(model => { model.n = 4; });
    const remote = { ...base.value, n: 9 };
    await commitRemote(fx.second, fx.projectId, fx.instanceId, remote);
    const observed = [];
    fx.sm.setProjectMerge({ onStoreChange: async () => {}, resolveInteractive: async intent => { observed.push(intent); } });
    fx.disconnect(false);
    await fx.sm.retrySaving();
    assertEqual(observed.length, 1);
    assertEqual(observed[0].kind, 'undo');
    assertDeepEqual(observed[0].base, base);
    assertEqual(observed[0].local.n, 4);
    assertEqual(fx.record.model.n, 4);
    assertEqual((await fx.stored()).value.n, 9);
    const fresh = await fx.stored();
    const accepted = { ...fresh.value, n: 4, note: 'resolved' };
    const receipt = await commitRemote(fx.second, fx.projectId, fx.instanceId, accepted);
    assertEqual(fx.svc.publishCommitted({ ...observed[0], intent: observed[0], record: fx.record, epoch: fx.record.epoch,
      before: fresh.value, after: accepted, beforeRevision: fresh.revision,
      revision: receipt.instanceRevisions.get(fx.instanceId), history: { kind: 'snapshot' } }), true);
    assertEqual(fx.record.draftHistory, undefined);
    assertEqual(fx.sm.getInteractiveIntent(fx.projectId, fx.instanceId), null);
    assertEqual(await fx.step('undo'), true);
    assertDeepEqual((await fx.stored()).value, fresh.value);
  });

  test('a lost Undo response consumes the same receipt once and keeps redo available', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const commit = fx.adapter.commitProject.bind(fx.adapter);
    fx.adapter.commitProject = async (request, guard) => {
      fx.adapter.commitProject = commit;
      assertEqual((await commit(request, guard)).status, 'committed');
      return { status: 'unconfirmed' };
    };
    assertEqual(await fx.step('undo'), true);
    assertEqual(fx.record.history.canRedo, false);
    assertEqual(fx.record.draftHistory.canRedo, true);
    await fx.sm.retrySaving();
    const redo = fx.record.history.previewStep('redo');
    assertEqual(fx.record.draftHistory, undefined);
    assertEqual(fx.record.history.canUndo, false);
    await fx.sm.retrySaving();
    assertEqual(fx.record.history.previewStep('redo').token, redo.token);
    assertEqual(await fx.step('redo'), true);
    assertEqual((await fx.stored()).value.n, 2);
  });

  test('an unreadable conflict refresh exposes a provisional Undo and keeps the original request', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const base = await fx.stored();
    await commitRemote(fx.second, fx.projectId, fx.instanceId, { ...base.value, n: 9 });
    const originalRead = fx.adapter.readRevisionedProject.bind(fx.adapter);
    fx.adapter.readRevisionedProject = async () => {
      fx.adapter.readRevisionedProject = originalRead;
      throw new Error('conflict refresh unavailable');
    };
    const requests = [];
    const commit = fx.adapter.commitProject.bind(fx.adapter);
    fx.adapter.commitProject = async (request, guard) => {
      requests.push(request.operationId);
      return commit(request, guard);
    };
    const lookups = [];
    const receipt = fx.adapter.readCommitOutcome.bind(fx.adapter);
    fx.adapter.readCommitOutcome = async (...args) => {
      lookups.push(args[2]);
      if (lookups.length === 1) return undefined;
      if (lookups.length === 2) throw new Error('receipt lookup unavailable');
      return receipt(...args);
    };
    const observed = [];
    fx.sm.setProjectMerge({ onStoreChange: async () => {}, resolveInteractive: async intent => { observed.push(intent); } });
    assertEqual(await fx.step('undo'), true);
    assertEqual(fx.record.model.n, 1);
    assertEqual(fx.record.history.canRedo, false);
    assertEqual(fx.record.draftHistory.canRedo, true);
    await fx.sm.flushNow();
    assertEqual(requests.length, 1, 'an unavailable receipt leaves the original request pending');
    assertEqual(fx.record.model.n, 1);
    await fx.sm.flushNow();
    assertEqual(requests.length, 1, 'a receipt read failure also keeps the request pending');
    await fx.sm.flushNow();
    assertDeepEqual(requests, [requests[0], requests[0]]);
    assertDeepEqual(lookups, [requests[0], requests[0], requests[0]]);
    assertEqual(observed.length, 1);
    assertDeepEqual(observed[0].base, base);
    assertEqual(observed[0].local.n, 1);
    assertEqual((await fx.stored()).value.n, 9);
  });

  test('an unreadable refresh after a Store notice waits for the exact committed receipt', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const originalRead = fx.adapter.readRevisionedProject.bind(fx.adapter);
    const requests = [];
    const commit = fx.adapter.commitProject.bind(fx.adapter);
    fx.adapter.commitProject = async (request, guard) => {
      requests.push(request.operationId);
      const outcome = await commit(request, guard);
      await fx.sm.synchronizeAgentProject(fx.projectId, [fx.instanceId], () => {});
      fx.adapter.readRevisionedProject = async () => {
        fx.adapter.readRevisionedProject = originalRead;
        throw new Error('post-notice refresh unavailable');
      };
      return outcome;
    };
    assertEqual(await fx.step('undo'), true);
    assertEqual(fx.record.history.canRedo, false);
    assertEqual(fx.record.draftHistory.canRedo, true);
    await fx.sm.flushNow();
    assertEqual(requests.length, 1, 'the Store receipt already confirmed the original operation');
    assertEqual(fx.record.draftHistory, undefined);
    assertEqual(fx.record.history.canRedo, true);
  });

  test('an explicit Redo on a contested offline cursor offers its latest local state to Merge', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const base = await fx.stored();
    fx.disconnect(true);
    assertEqual(await fx.step('undo'), true);
    await commitRemote(fx.second, fx.projectId, fx.instanceId, { ...base.value, n: 9 });
    const observed = [];
    fx.sm.setProjectMerge({ onStoreChange: async () => {}, resolveInteractive: async intent => { observed.push(intent); } });
    fx.disconnect(false);
    await fx.sm.retrySaving();
    assertEqual(observed.length, 1);
    assertEqual(observed[0].kind, 'undo');
    await fx.sm.flushAgentDraft(fx.instanceId);
    assertEqual(observed.length, 1, 'an agent flush does not re-open Merge');
    assertEqual(await fx.step('redo'), true);
    assertEqual(observed.length, 2);
    assertDeepEqual(observed[1].base, base);
    assertEqual(observed[1].kind, 'redo');
    assertEqual(observed[1].local.n, 2);
    assertEqual(fx.record.model.n, 2);
    assertEqual(fx.record.draftHistory.canRedo, false);
    assertEqual(fx.record.history.canRedo, false);
    assertEqual((await fx.stored()).value.n, 9);
  });

  test('an Undo contested in a noninteractive drain remains available for an interactive handoff', async () => {
    const fx = await historyFixture();
    await fx.edit(model => { model.n = 2; });
    await fx.sm.flushNow();
    const base = await fx.stored();
    await commitRemote(fx.second, fx.projectId, fx.instanceId, { ...base.value, n: 9 });
    const observed = [];
    fx.sm.setProjectMerge({ onStoreChange: async () => {}, resolveInteractive: async intent => { observed.push(intent); } });
    const stage = fx.sm.stageHistoryStep.bind(fx.sm);
    fx.sm.stageHistoryStep = (...args) => {
      // Join the existing noninteractive drain while it is awaiting schemas.
      void fx.sm._revisioned.flush(false);
      return stage(...args);
    };
    assertEqual(await fx.step('undo'), false);
    assertEqual(observed.length, 0, 'the noninteractive drain stays silent');
    assertEqual(fx.record.model.n, 9);
    assertEqual(fx.record.history.canRedo, false);
    const pending = fx.sm.getInteractiveIntent(fx.projectId, fx.instanceId);
    assertEqual(pending.kind, 'undo');
    assertDeepEqual(pending.base, base);
    assertEqual(pending.local.n, 1);
    await fx.sm.flushAgentDraft(fx.instanceId);
    assertEqual(observed.length, 0);
    await fx.sm.flushNow();
    assertDeepEqual(observed, [pending]);
    await fx.sm.flushNow();
    assertEqual(observed.length, 1, 'the deferred intent is handed off once');
  });
});

suite('StateManager — project merge coordination', () => {
  function installMerge(fx) {
    const merge = createProjectMerge({ stateManager: fx.sm, instances: fx.svc,
      moduleRegistry: fx.moduleRegistry, eventBus: fx.eventBus });
    fx.sm.setProjectMerge(merge);
    return merge;
  }

  test('publishes the accepted local contribution once, then undoes it against the remote base', async () => {
    const fx = await historyFixture();
    const merge = installMerge(fx);
    const { sm, record, second, projectId, instanceId } = fx;
    const remote = { ...sm.getModuleState(instanceId), n: 3, note: 'saved independently' };
    const local = { ...sm.getModuleState(instanceId), n: 2, tab: 'local-view' };
    sm.captureAgentDraft(() => sm.setModuleState(instanceId, local));
    assertEqual((await commitRemote(second, projectId, instanceId, remote)).status, 'committed');
    await merge.onStoreChange({ projectId, instanceIds: [instanceId], structureChanged: false });
    const conflict = merge.getConflict(projectId).entries.get(instanceId).result.conflicts[0];
    assertEqual(conflict.paths[0][0], 'n');
    merge.choose(projectId, instanceId, conflict.id, 'local');
    let commands = 0;
    fx.eventBus.on('command:executed', () => { commands++; });
    await merge.confirm(projectId);
    await sm.flushNow();
    assertEqual(merge.hasConflict(projectId), false);
    assertEqual(commands, 0);
    assertEqual(record.model.n, 2);
    assertEqual(record.model.note, 'saved independently');
    assertEqual((await fx.stored()).value.tab, 'local-view');
    assertEqual(await fx.step('undo'), true);
    assertEqual((await fx.stored()).value.n, 3);
    assertEqual((await fx.stored()).value.note, 'saved independently');
  });

  for (const newer of [false, true]) {
    test(`a superseded merge receipt retires the submitted generation with newer input ${newer}`, async () => {
      const fx = await historyFixture();
      const merge = installMerge(fx);
      const { sm, record, second, projectId, instanceId, adapter } = fx;
      const base = (await fx.stored()).value;
      sm.captureAgentDraft(() => sm.setModuleState(instanceId, { ...base, n: 2 }));
      assertEqual((await commitRemote(second, projectId, instanceId, { ...base, note: 'saved elsewhere' })).status, 'committed');

      const hold = Promise.withResolvers();
      const entered = Promise.withResolvers();
      const requests = [];
      const commit = adapter.commitProject.bind(adapter);
      adapter.commitProject = async (request, guard) => {
        requests.push(request);
        const receipt = await commit(request, guard);
        if (requests.length === 1) {
          entered.resolve(receipt);
          await hold.promise;
        }
        return receipt;
      };

      const merging = merge.onStoreChange({ projectId, instanceIds: [instanceId], structureChanged: false });
      try {
        assertEqual((await entered.promise).status, 'committed');
        const merged = (await fx.stored()).value;
        assertDeepEqual([merged.n, merged.note], [2, 'saved elsewhere']);
        if (newer) sm.captureAgentDraft(() => sm.setModuleState(instanceId,
          { ...sm.getModuleState(instanceId), note: 'newer local edit' }));
        assertEqual((await commitRemote(second, projectId, instanceId, { ...merged, n: 1 })).status, 'committed');
      } finally {
        hold.resolve();
      }
      await merging;
      assertEqual(merge.hasConflict(projectId), false);
      assertEqual(sm.getInteractiveIntent(projectId, instanceId), null);
      assertEqual(requests.length, newer ? 2 : 1);
      const fresh = (await fx.stored()).value;
      assertDeepEqual([fresh.n, fresh.note], [1, newer ? 'newer local edit' : 'saved elsewhere']);
      assertDeepEqual([record.model.n, record.model.note], [fresh.n, fresh.note]);
      assertEqual(record.history.canUndo, newer);
      if (newer) {
        assertEqual(await fx.step('undo'), true);
        const undone = (await fx.stored()).value;
        assertDeepEqual([undone.n, undone.note], [1, 'saved elsewhere']);
      }
    });
  }

  test('choosing the stored structure retires drafts attached to the rejected local addition', async () => {
    const fx = await historyFixture();
    const merge = installMerge(fx);
    const { sm, second, projectId, instanceId } = fx;
    const base = await readCurrent(second, projectId);
    const added = uid();
    sm.set('phases.define', [...sm.get('phases.define'), { instanceId: added, moduleId: 'fixture' }]);
    sm.captureAgentDraft(() => sm.setModuleState(added, { ...sm.getModuleState(instanceId), n: 9 }));
    const value = { ...base.structure.value, projectMeta: { ...base.structure.value.projectMeta, name: 'Fremd' } };
    assertEqual((await second.commitProject({ projectId, incarnation: base.incarnation, operationId: uid(),
      structure: { expectedRevision: base.structure.revision, value }, instances: [] })).status, 'committed');
    await merge.onStoreChange({ projectId, structureChanged: true });
    const conflict = merge.getConflict(projectId).entries.get('structure').result.conflicts[0];
    merge.choose(projectId, 'structure', conflict.id, 'remote');
    await merge.confirm(projectId);
    assertEqual(merge.hasConflict(projectId), false);
    assertEqual(sm.getModuleState(added), null);
    assertEqual(sm.hasUnsavedEdits(), false);
  });

  test('exports an importable redacted draft after the entire project disappears', async () => {
    const fx = await historyFixture();
    const merge = installMerge(fx);
    const { sm, second, projectId, instanceId } = fx;
    fx.moduleRegistry.redactorOf = id => id === 'fixture' ? value => ({ ...value, note: '' }) : null;
    sm.captureAgentDraft(() => sm.setModuleState(instanceId, { ...sm.getModuleState(instanceId), n: 9, note: 'private' }));
    await second.deleteProject(projectId);
    await fx.adapter.readyRevisionedRegistry();
    await merge.onStoreChange({ projectId, structureChanged: true });
    assertEqual(merge.getConflict(projectId).deleted, true);
    assertEqual(sm.getProjects().some(project => project.id === projectId), false, 'saved project is absent from the registry');
    assertEqual(sm.hasUnsavedEdits(), true);
    const json = await sm.exportAllJSON();
    sm.checkAllJSON(json);
    const draft = JSON.parse(json).projects.find(project => project.moduleStates[instanceId]?.n === 9);
    assertEqual(draft.id === projectId, false, 'draft has a fresh project identity');
    assertEqual(draft.phases.define.some(item => item.instanceId === instanceId), true);
    assertEqual(draft.moduleStates[instanceId].note, '');
    assertEqual(merge.getConflict(projectId).deleted, true);
  });

  test('exports a locally edited member deleted in another tab until explicit discard', async () => {
    const fx = await historyFixture();
    const merge = installMerge(fx);
    const { sm, second, projectId, instanceId } = fx;
    const current = await readCurrent(second, projectId);
    sm.captureAgentDraft(() => sm.setModuleState(instanceId, { ...sm.getModuleState(instanceId), n: 9 }));
    const value = { ...current.structure.value,
      phases: { define: current.structure.value.phases.define.filter(item => item.instanceId !== instanceId) } };
    const receipt = await second.commitProject({ projectId, incarnation: current.incarnation, operationId: uid(),
      structure: { expectedRevision: current.structure.revision, value }, instances: [] });
    assertEqual(receipt.status, 'committed');
    await merge.onStoreChange({ projectId, structureChanged: true });
    assertEqual(merge.getConflict(projectId).entries.get(instanceId).deleted, true);
    assertEqual(sm.hasUnsavedEdits(), true);
    const exported = JSON.parse(await sm.exportAllJSON());
    const local = exported.projects.find(project => project.moduleStates[instanceId]?.n === 9);
    assertEqual(local.phases.define.some(item => item.instanceId === instanceId), true);
    await merge.discard(projectId);
    assertEqual(merge.hasConflict(projectId), false);
    assertEqual(sm.getModuleState(instanceId), null);
  });
});
