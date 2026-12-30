/**
 * Tests for js/core/cross-version-import.js — buildSnapshotFromVersion().
 *
 * The takeover reads another version's localStorage namespace and must carry
 * every per-project key that LocalAdapter.saveProjectMeta() writes; anything
 * left out is silently lost when the user upgrades to a new MINOR version.
 *
 * We seed a fictitious "v0.8" namespace. No `dmike_v0.8` IndexedDB exists in
 * the test environment, so module states come back empty — the localStorage
 * half is what is under test here.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertRejects, afterEach } from '../test-utils.js';
import {
  buildSnapshotFromVersion, importFromVersion, pickTakeoverSource, deleteVersionData, findOtherVersions,
  measureVersionBytes, createRevisionedMigration,
} from '../../js/core/cross-version-import.js';
import { VERSION } from '../../js/core/version.js';
import { stripPatch } from '../../js/core/version-utils.js';
import { LocalAdapter, RevisionedLocalAdapter } from '../../js/core/storage/local-adapter.js';
import { EventBus } from '../../js/core/event-bus.js';
import { StateManager } from '../../js/core/state-manager.js';
import { REVISIONED_STORES } from '../../js/core/idb-store.js';
import { createRevisionedStore } from '../../js/core/storage/revisioned-idb.js';


const MM = '0.8';
const PREFIX = `dmike_v${MM}_`;
const PROJECT = `${PREFIX}p_p1_`;

function seed(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function seedProjectList(entry = { id: 'p1', name: 'X' }) {
  seed(`${PREFIX}projects`, [entry]);
}

suite('core/cross-version-import', () => {
  afterEach(() => {
    Object.keys(localStorage)
      .filter(k => k.startsWith(PREFIX))
      .forEach(k => localStorage.removeItem(k));
  });

  test('carries chart editor settings (chartEdits) of each project', async () => {
    seedProjectList();
    seed(`${PROJECT}projectMeta`, { name: 'X', cycle: 'dmaic' });
    const chartEdits = {
      inst1: { bar: { refLines: [{ axis: 'y', value: 5, label: 'USL' }], titleSize: 20, xLabel: 'Defect' } },
    };
    seed(`${PROJECT}chartEdits`, chartEdits);

    const snapshot = await buildSnapshotFromVersion(MM);

    assertDeepEqual(snapshot.projects[0].chartEdits, chartEdits);
  });

  test('a damaged project does not hold up the others', async () => {
    seed(`${PREFIX}projects`, [{ id: 'p1', name: 'Fine' }, { id: 'p2', name: 'Damaged' }]);
    seed(`${PREFIX}p_p2_phases`, { define: [null] });
    let stored;
    const adapter = { replaceProjects: async (items) => { stored = items; } };
    const skipped = await importFromVersion(MM, new StateManager(new EventBus(), /** @type {any} */ (adapter)));
    assertDeepEqual(stored.map((i) => i.entry.name), ['Fine']);
    assertDeepEqual(skipped, ['Damaged']);
  });

  test('carries saved models and optimizations of each project', async () => {
    seedProjectList();
    seed(`${PROJECT}projectMeta`, { name: 'X', cycle: 'dmaic' });
    const models = { m1: { kind: 'regression', response: 'Y', terms: ['A'] } };
    const optimizations = { o1: { modelId: 'm1', goal: 'max' } };
    seed(`${PROJECT}models`, models);
    seed(`${PROJECT}optimizations`, optimizations);

    const snapshot = await buildSnapshotFromVersion(MM);

    assertDeepEqual(snapshot.projects[0].models, models);
    assertDeepEqual(snapshot.projects[0].optimizations, optimizations);
  });

  test('defaults the three maps to {} when the old version never wrote them', async () => {
    seedProjectList();
    seed(`${PROJECT}projectMeta`, { name: 'X', cycle: 'dmaic' });

    const snapshot = await buildSnapshotFromVersion(MM);

    assertDeepEqual(snapshot.projects[0].chartEdits, {});
    assertDeepEqual(snapshot.projects[0].models, {});
    assertDeepEqual(snapshot.projects[0].optimizations, {});
  });

  test('a project without saved projectMeta keeps cycle and timestamps from the project list', async () => {
    seedProjectList({
      id: 'p1', name: 'X', cycle: 'dmadv',
      created: '2026-01-02T03:04:05.000Z', modified: '2026-02-03T04:05:06.000Z',
    });

    const snapshot = await buildSnapshotFromVersion(MM);
    const meta = snapshot.projects[0].projectMeta;

    assertEqual(meta.name, 'X');
    assertEqual(meta.cycle, 'dmadv');
    assertEqual(meta.created, '2026-01-02T03:04:05.000Z');
    assertEqual(meta.modified, '2026-02-03T04:05:06.000Z');
  });

  test('carries every per-project field LocalAdapter persists (guard against future fields)', async () => {
    seedProjectList();
    seed(`${PROJECT}projectMeta`, { name: 'X', cycle: 'dmaic' });

    const persisted = Object.keys(await new LocalAdapter(PREFIX).loadProjectDoc('p1')).sort();
    const carried = new Set(Object.keys((await buildSnapshotFromVersion(MM)).projects[0]));
    const missing = persisted.filter(k => !carried.has(k));

    assertDeepEqual(missing, [], `takeover drops: ${missing.join(', ')}`);
  });
});

/** Versions as findOtherVersions() lists them (newest first). */
const listed = (...pairs) => pairs.map(([versionMM, projectCount]) => ({
  versionMM, label: `v${versionMM}`, projectCount, legacy: false,
}));

suite('core/cross-version-import — source and deletion', () => {
  const OWN = ['dmike_v99.0_', 'dmike_v0.7_', 'dmike_v0.8_', 'dmike_v0.9_', 'dmike_projects', 'dmike_p_x_', 'dmike_nightly_acknowledged', 'dmike_revisioned_v0.8_projects'];
  afterEach(() => {
    Object.keys(localStorage)
      .filter(k => OWN.some(p => k.startsWith(p)))
      .forEach(k => localStorage.removeItem(k));
  });

  test('pickTakeoverSource returns the newest version with content', async () => {
    seed('dmike_v0.9_projects', [{ id: 'a' }, { id: 'b' }]);
    seed('dmike_v0.8_projects', [{ id: 'c' }]);
    seed('dmike_v0.8_p_c_phases', { define: [{}] });
    assertEqual((await pickTakeoverSource(listed(['0.9', 2], ['0.8', 1]))).versionMM, '0.9');
  });

  test('skips a placeholder-only version', async () => {
    seed('dmike_v0.9_projects', [{ id: 'a' }]);
    seed('dmike_v0.8_projects', [{ id: 'c' }]);
    seed('dmike_v0.8_p_c_phases', { define: [{}] });
    assertEqual((await pickTakeoverSource(listed(['0.9', 1], ['0.8', 1]))).versionMM, '0.8');
  });

  test('returns null when only placeholders exist', async () => {
    seed('dmike_v0.9_projects', [{ id: 'a' }]);
    seed('dmike_v0.9_p_a_phases', { define: [] });
    assertEqual((await pickTakeoverSource(listed(['0.9', 1]))), null);
  });

  test('deleteVersionData removes every key of that version only', async () => {
    seed('dmike_v0.8_projects', [{ id: 'p1' }]);
    seed('dmike_v0.8_p_p1_phases', {});
    seed('dmike_v0.7_projects', [{ id: 'p2' }]);
    await deleteVersionData('0.8');
    assertDeepEqual(Object.keys(localStorage).filter(k => k.startsWith('dmike_v0.8_')), []);
    assertTrue(localStorage.getItem('dmike_v0.7_projects') !== null);
  });

  test('measureVersionBytes counts the keys and values of that version only (UTF-16)', async () => {
    localStorage.setItem('dmike_v0.8_projects', '[1]');
    localStorage.setItem('dmike_v0.8_p_p1_x', 'abcd');
    localStorage.setItem('dmike_v0.7_projects', 'not counted');
    const expected = ('dmike_v0.8_projects'.length + 3 + 'dmike_v0.8_p_p1_x'.length + 4) * 2;
    assertEqual(await measureVersionBytes('0.8'), expected);
    localStorage.removeItem('dmike_v0.7_projects');
  });

  test('legacy delete keeps both versioned namespaces and the nightly flag', async () => {
    seed('dmike_projects', [{ id: 'x' }]);
    seed('dmike_p_x_phases', {});
    seed('dmike_v0.8_projects', [{ id: 'p1' }]);
    seed('dmike_revisioned_v0.8_projects', [{ id: 'p1' }]);
    localStorage.setItem('dmike_nightly_acknowledged', '1');
    await deleteVersionData('0.1');
    assertEqual(localStorage.getItem('dmike_projects'), null);
    assertEqual(localStorage.getItem('dmike_p_x_phases'), null);
    assertTrue(localStorage.getItem('dmike_v0.8_projects') !== null);
    assertEqual(localStorage.getItem('dmike_nightly_acknowledged'), '1');
    assertTrue(localStorage.getItem('dmike_revisioned_v0.8_projects') !== null);
  });

  test('refuses the current version', async () => {
    let failed = false;
    try { await deleteVersionData(stripPatch(VERSION)); } catch { failed = true; }
    assertTrue(failed, 'deleting the current version must reject');
  });

  test('findOtherVersions leaves out newer versions', async () => {
    seed('dmike_v99.0_projects', [{ id: 'n' }]);
    seed('dmike_v0.8_projects', [{ id: 'o' }]);
    const listedMM = (await findOtherVersions()).map(v => v.versionMM);
    assertTrue(!listedMM.includes('99.0'), 'a newer version is not an older one');
    assertTrue(listedMM.includes('0.8'));
  });

  test('a failing database delete rejects and keeps the keys', async () => {
    seed('dmike_v0.8_projects', [{ id: 'p1' }]);
    const original = indexedDB.deleteDatabase;
    indexedDB.deleteDatabase = () => {
      const req = {};
      setTimeout(() => req.onerror?.());
      return req;
    };
    let failed = false;
    try { await deleteVersionData('0.8'); } catch { failed = true; } finally { indexedDB.deleteDatabase = original; }
    assertTrue(failed, 'must reject');
    assertTrue(localStorage.getItem('dmike_v0.8_projects') !== null, 'keys stay so the entry stays listed');
  });

  test('resolves when the db does not exist', async () => {
    await deleteVersionData('0.9');
    assertTrue(true);
  });
});

suite('core/cross-version-import — revisioned startup', () => {
  const dbName = 'dmike_migration_test_legacy';
  const lsPrefix = `${dbName}_`;
  const targetDB = 'dmike_migration_test_revisioned';
  const targetPrefix = `${targetDB}_`;
  const source = { versionMM: stripPatch(VERSION), dbName, lsPrefix };
  const existing = { id: 'existing', name: 'Authoritative', cycle: 'dmaic', created: '2026-01-01', modified: '2026-01-02', status: 'active' };
  const model = { id: 'm1', name: 'Legacy Fit' };
  const optimization = { optId: 'o1' };
  const result = { predictions: [42] };
  /** @type {IDBDatabase[]} */
  const connections = [];

  /** @param {string} name @param {string[]} stores @returns {Promise<IDBDatabase>} */
  function open(name, stores) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(name);
      req.onupgradeneeded = () => stores.forEach(store => req.result.createObjectStore(store));
      req.onsuccess = () => { connections.push(req.result); resolve(req.result); };
      req.onerror = () => reject(req.error);
    });
  }

  afterEach(async () => {
    connections.splice(0).forEach(db => db.close());
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(lsPrefix) || key.startsWith(targetPrefix)) localStorage.removeItem(key);
    }
    for (const name of [dbName, targetDB]) {
      await new Promise((resolve, reject) => {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = resolve;
        req.onerror = () => reject(req.error);
      });
    }
  });

  test('concurrent startup migrates projects and browser metadata once, retaining the source', async () => {
    const sourceDB = await open(dbName, ['moduleStates']);
    await new Promise((resolve, reject) => {
      const tx = sourceDB.transaction('moduleStates', 'readwrite');
      tx.objectStore('moduleStates').put(optimization, 'migrated::opt');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    seed(`${lsPrefix}projects`, [existing, { ...existing, id: 'migrated', name: 'Legacy', status: 'completed' }]);
    seed(`${lsPrefix}p_existing_projectMeta`, { name: 'Outdated' });
    seed(`${lsPrefix}p_existing_lastRoute`, { kind: 'phase', phaseId: 'define' });
    seed(`${lsPrefix}p_migrated_phases`, { improve: [{ instanceId: 'opt', moduleId: 'response-optimization' }] });
    seed(`${lsPrefix}p_migrated_models`, { m1: model });
    seed(`${lsPrefix}p_migrated_optimizations`, { o1: { modelRefs: ['m1'], result } });
    seed(`${lsPrefix}p_migrated_lastRoute`, { kind: 'module', phaseId: 'improve', instanceId: 'opt' });
    seed(`${lsPrefix}settings`, { language: 'en' });
    localStorage.setItem(`${lsPrefix}activeProject`, 'migrated');

    const db = await open(targetDB, REVISIONED_STORES);
    const store = createRevisionedStore(async () => db, targetPrefix);
    await store.create(existing, { projectMeta: { name: existing.name } });
    const first = createRevisionedMigration({
      source, targetPrefix,
      moduleRegistry: { get: () => ({ cycles: { dmaic: { phase: 'analyze' } } }) },
    });
    const secondDB = await open(targetDB, REVISIONED_STORES);
    const firstAdapter = new RevisionedLocalAdapter(targetPrefix, { open: async () => db, initialize: first });
    const secondAdapter = new RevisionedLocalAdapter(targetPrefix, { open: async () => secondDB, initialize: first });
    await Promise.all([firstAdapter.ready(), secondAdapter.ready()]);

    assertDeepEqual(secondAdapter.listProjects().map(p => [p.id, p.name, p.status]),
      [['existing', existing.name, 'active'], ['migrated', 'Legacy', 'completed']]);
    const snapshot = await firstAdapter.readRevisionedProject('migrated');
    assertEqual(snapshot.status, 'current');
    if (snapshot.status !== 'current') return;
    assertEqual(snapshot.writable, false);
    assertDeepEqual(snapshot.instances.get('opt')?.value?.['optimization'], { modelRefs: ['m1'], result });
    assertDeepEqual(snapshot.instances.get('reg-m1')?.value?.['savedModel'], model);
    assertEqual(snapshot.structure.value.phases.analyze[0].instanceId, 'reg-m1');
    assertEqual(firstAdapter.getActiveProjectId(), 'migrated');
    assertDeepEqual(firstAdapter.readLastRoute('migrated'), { kind: 'module', phaseId: 'improve', instanceId: 'opt' });
    assertEqual(firstAdapter.readLastRoute('existing'), null);
    assertEqual(localStorage.getItem(`${targetPrefix}settings`), '{"language":"en"}');
    assertEqual(localStorage.getItem(`${targetPrefix}p_migrated_phases`), null);
    assertEqual(localStorage.getItem(`${lsPrefix}p_migrated_models`), JSON.stringify({ m1: model }));
    const legacyTx = sourceDB.transaction('moduleStates', 'readonly');
    const original = await new Promise((resolve, reject) => {
      const req = legacyTx.objectStore('moduleStates').get('migrated::opt');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    assertDeepEqual(original, optimization);

    seed(`${lsPrefix}projects`, [{ ...existing, id: 'later' }]);
    localStorage.removeItem(`${targetPrefix}p_migrated_lastRoute`);
    const reopened = new RevisionedLocalAdapter(targetPrefix, { open: async () => db, initialize: first });
    await reopened.ready();
    assertEqual(reopened.listProjects().length, 2);
    const reopenedSnapshot = await reopened.readRevisionedProject('migrated');
    assertTrue(reopenedSnapshot.status === 'current');
    if (reopenedSnapshot.status === 'current') assertEqual(reopenedSnapshot.incarnation, snapshot.incarnation);
    assertEqual(reopened.readLastRoute('migrated'), null);
  });

  test('failed source read leaves the target open to retry', async () => {
    const db = await open(targetDB, REVISIONED_STORES);
    const store = createRevisionedStore(async () => db, targetPrefix);
    seed(`${lsPrefix}projects`, [existing]);
    localStorage.setItem(`${lsPrefix}p_existing_phases`, '{');
    const initialize = createRevisionedMigration({ source, targetPrefix, moduleRegistry: { get: () => undefined } });
    await assertRejects(() => initialize(store), /JSON|property name/);
    assertEqual(await store.migration(), null);
    assertDeepEqual(await store.list(), []);
    assertEqual(localStorage.getItem(`${targetPrefix}migrationProjected`), null);

    seed(`${lsPrefix}p_existing_phases`, {});
    await initialize(store);
    assertDeepEqual((await store.list()).map(project => project.id), ['existing']);
    assertDeepEqual(await store.migration(), []);
  });

  test('takeover discovers actual revisioned projects and reads and deletes the selected namespace', async () => {
    const mm = '0.6';
    const name = `dmike_revisioned_v${mm}`;
    const prefix = `${name}_`;
    const oldPrefix = `dmike_v${mm}_`;
    const db = await open(name, REVISIONED_STORES);
    const store = createRevisionedStore(async () => db, prefix);
    try {
      seed(`${oldPrefix}projects`, [existing]);
      seed(`${oldPrefix}p_existing_phases`, { define: [{ instanceId: 'old', moduleId: 'sipoc' }] });
      await store.create(existing, { projectMeta: { name: existing.name } });
      assertEqual((await pickTakeoverSource()).revisioned, undefined, 'legacy content beats a revisioned placeholder');

      const before = { language: 'en', theme: 'dark' };
      seed(`${prefix}settings`, before);
      await store.replace([{ id: existing.id, entry: existing, doc: {
        projectMeta: { name: 'Updated' },
        phases: { define: [{ instanceId: 'new', moduleId: 'sipoc' }] },
        moduleStates: { new: { value: 42 } },
      } }], undefined, { settings: { value: { language: 'en', theme: 'light' }, readBrowser: () => ({ value: before }) } });
      seed(`${prefix}settings`, { language: 'de', theme: 'dark' });
      const source = (await findOtherVersions()).find(v => v.versionMM === mm);
      assertTrue(source?.revisioned, 'authoritative DB can be discovered without a browser registry cache');
      assertEqual(source.projectCount, 1);
      const snapshot = await buildSnapshotFromVersion(source);
      assertEqual(snapshot.projects[0].projectMeta.name, 'Updated');
      assertDeepEqual(snapshot.projects[0].moduleStates.new, { value: 42 });
      assertDeepEqual(snapshot.settings, { language: 'de', theme: 'light' });
      let imported;
      const adapter = { replaceProjects: async items => { imported = items; } };
      await importFromVersion(source, new StateManager(new EventBus(), /** @type {any} */ (adapter)));
      assertEqual(imported[0].entry.name, 'Updated');
      assertTrue(await measureVersionBytes(source) > 0);
      db.close();
      await deleteVersionData(source);
      assertEqual((await findOtherVersions()).find(v => v.versionMM === mm)?.revisioned, undefined);
      assertTrue(localStorage.getItem(`${oldPrefix}projects`) !== null);
    } finally {
      db.close();
      await new Promise(resolve => {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = req.onerror = resolve;
      });
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(prefix) || key.startsWith(oldPrefix)) localStorage.removeItem(key);
      }
    }
  });

});
