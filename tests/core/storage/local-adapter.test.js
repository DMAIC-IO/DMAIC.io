/**
 * Tests for js/core/storage/local-adapter.js. DOM-free — runs in the node lane
 * (with its localStorage stand-in). Tests that read or write module states
 * through IndexedDB are in local-adapter-idb.test.js.
 */
import { suite, test, assertEqual } from '../../test-utils.js';
import { LocalAdapter } from '../../../js/core/storage/local-adapter.js';
import { uid } from '../../../js/core/uid.js';
import { VERSION } from '../../../js/core/version.js';
import { stripPatch } from '../../../js/core/version-utils.js';

const PREFIX = `dmike_v${stripPatch(VERSION)}_`;

suite('LocalAdapter', () => {
  test('supportsMultiProject is true', () => {
    assertEqual(new LocalAdapter().supportsMultiProject, true);
  });

  test('createProject then listProjects returns the entry and sets active', () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('P1', 'dmaic');
    const list = a.listProjects();
    assertEqual(list.length, 1);
    assertEqual(list[0].id, id);
    assertEqual(list[0].name, 'P1');
    assertEqual(a.getActiveProjectId(), id);
  });

  test('loadProjectDoc returns null for an unknown project', async () => {
    const a = new LocalAdapter();
    assertEqual(await a.loadProjectDoc('nope'), null);
  });

  test('setProjectStatus updates the entry status', () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('P1', 'dmaic');
    a.setProjectStatus(id, 'completed');
    const list = a.listProjects();
    const found = list.find(p => p.id === id);
    assertEqual(found.status, 'completed');
  });

  test('reorderProjects swaps entries and is bounds-guarded', () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id1 = a.createProject('P1', 'dmaic');
    const id2 = a.createProject('P2', 'dmaic');
    a.reorderProjects(0, 1);
    let list = a.listProjects();
    assertEqual(list[0].id, id2, 'P2 should be at index 0 after swap');
    assertEqual(list[1].id, id1, 'P1 should be at index 1 after swap');

    // Out-of-bounds call should not throw and should leave list unchanged
    a.reorderProjects(5, 0);
    list = a.listProjects();
    assertEqual(list[0].id, id2, 'List should be unchanged after out-of-bounds reorder');
    assertEqual(list[1].id, id1, 'List should be unchanged after out-of-bounds reorder');
  });

  test('dashboard null round-trips', async () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('DashNull', 'dmaic');
    a.saveProjectMeta(id, {
      projectMeta: { name: 'DashNull', cycle: 'dmaic' },
      phases: {},
      phaseAchievement: {},
      phaseAchievementHistory: {},
      dashboard: null,
      version: VERSION,
    });
    const doc = await a.loadProjectDoc(id);
    assertEqual(doc.dashboard, null);
  });

  test('Altschlüssel models/optimizations: gelesen, solange sie stehen; saveProjectMeta löscht sie', async () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter(undefined, { idbGetAllForProject: async () => new Map() });
    const id = a.createProject('Alt', 'dmaic');
    const p = `${PREFIX}p_${id}_`;
    localStorage.setItem(`${p}models`, JSON.stringify({ m1: { id: 'm1' } }));
    localStorage.setItem(`${p}optimizations`, JSON.stringify({}));
    const before = await a.loadProjectDoc(id);
    assertEqual(before.models.m1.id, 'm1');
    assertEqual(JSON.stringify(before.optimizations), '{}');
    a.saveProjectMeta(id, { projectMeta: { name: 'Alt' }, phases: {}, phaseAchievement: {}, phaseAchievementHistory: {}, dashboard: null, version: VERSION });
    assertEqual(localStorage.getItem(`${p}models`), null);
    assertEqual(localStorage.getItem(`${p}optimizations`), null);
    const after = await a.loadProjectDoc(id);
    assertEqual('models' in after, false);
    assertEqual('optimizations' in after, false);
  });

  test('old model keys stay while the module states cannot be read', async () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter(undefined, { idbGetAllForProject: async () => { throw new Error('unavailable'); } });
    const id = a.createProject('Alt', 'dmaic');
    const key = `${PREFIX}p_${id}_models`;
    localStorage.setItem(key, JSON.stringify({ m1: { id: 'm1' } }));
    await a.loadProjectDoc(id);
    a.saveProjectMeta(id, { projectMeta: { name: 'Alt' } });
    assertEqual(localStorage.getItem(key) !== null, true);
  });

  test('deleteProject drains pending writes', async () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('DrainTest', 'dmaic');
    a.putModule(id, 'm1', { x: 1 });
    // do NOT flush — pending write stays in memory
    await a.deleteProject(id);
    assertEqual(a._pending.get(id), undefined);
    assertEqual(a._pendingDel.get(id), undefined);
  });

  test('addProjectEntry appends a raw entry without activating it', () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const active = a.createProject('Active', 'dmaic');
    a.addProjectEntry({ id: 'imp1', name: 'Imported', cycle: 'dmaic', created: 'c', modified: 'm', status: 'completed' });
    const list = a.listProjects();
    assertEqual(list.length, 2);
    const entry = list.find(p => p.id === 'imp1');
    assertEqual(entry.name, 'Imported');
    assertEqual(entry.status, 'completed');
    // active project is unchanged (addProjectEntry does not activate)
    assertEqual(a.getActiveProjectId(), active);
  });

  test('updateProjectEntry patches name and modified, preserves existing cycle', () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('Original', 'dmaic');
    a.updateProjectEntry(id, { name: 'Renamed', modified: 'M1' });
    const entry = a.listProjects().find(p => p.id === id);
    assertEqual(entry.name, 'Renamed');
    assertEqual(entry.modified, 'M1');
    assertEqual(entry.cycle, 'dmaic');
  });

  test('updateProjectEntry legacy default-fill: entry without cycle gets DEFAULT_CYCLE', () => {
    localStorage.removeItem(`${PREFIX}projects`);
    localStorage.setItem(`${PREFIX}projects`, JSON.stringify([{ id: 'x', name: 'N', status: 'active' }]));
    const a = new LocalAdapter();
    a.updateProjectEntry('x', { name: 'N2' });
    const entry = a.listProjects().find(p => p.id === 'x');
    assertEqual(entry.name, 'N2');
    assertEqual(entry.cycle, 'dmaic');
  });

  test('updateProjectEntry unknown id is a no-op (no throw, no new entry)', () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    a.createProject('Existing', 'dmaic');
    const before = a.listProjects().length;
    a.updateProjectEntry('nope', { name: 'z' });
    assertEqual(a.listProjects().length, before);
  });

  test('migrateLegacyIfNeeded moves un-namespaced keys + module_* into project namespace', () => {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
    localStorage.setItem(`${PREFIX}projectMeta`, JSON.stringify({ name: 'Old', cycle: 'dmaic' }));
    localStorage.setItem(`${PREFIX}phases`, JSON.stringify({ data: [] }));
    localStorage.setItem(`${PREFIX}module_inst1`, JSON.stringify({ v: 1 }));
    const a = new LocalAdapter();
    const list = a.listProjects();
    assertEqual(list.length, 1);
    assertEqual(localStorage.getItem(`${PREFIX}projectMeta`), null); // legacy key removed
    const id = list[0].id;
    const projectPrefix = `${PREFIX}p_${id}_`;
    assertEqual(localStorage.getItem(`${projectPrefix}projectMeta`) !== null, true); // migrated to namespace
    assertEqual(localStorage.getItem(`${projectPrefix}phases`) !== null, true); // migrated to namespace
    assertEqual(localStorage.getItem(`${projectPrefix}module_inst1`), JSON.stringify({ v: 1 })); // module_* swept
  });
});

suite('LocalAdapter local project binding', () => {
  test('reload keeps local identity and normal document replacement does not rotate it', async () => {
    const prefix = 'test_local_binding_reload_';
    const idb = {
      openDB: async () => {},
      idbGetAllForProject: async () => new Map(),
      idbReplaceProjects: async (_docs, writeMetadata) => writeMetadata(),
    };
    const first = new LocalAdapter(prefix, idb);
    const id = first.createProject('Original', 'dmaic');
    await first.loadProjectDoc(id);
    assertEqual(typeof first.readLocalProjectBinding, 'function');
    const original = first.readLocalProjectBinding(id);
    assertEqual(typeof original, 'string');
    const second = new LocalAdapter(prefix, idb);
    await second.loadProjectDoc(id);
    assertEqual(second.readLocalProjectBinding(id), original);
    await second.replaceProjects([{ id, doc: { projectMeta: { name: 'Replacement' }, moduleStates: {} } }]);
    assertEqual(second.readLocalProjectBinding(id), original);
    assertEqual(first.readLocalProjectBinding(id), null, 'conflicted tab');
  });

  test('a revision from a compatible old writer invalidates the remembered binding', async () => {
    const prefix = 'test_local_binding_old_writer_';
    const idb = { openDB: async () => {}, idbGetAllForProject: async () => new Map() };
    const first = new LocalAdapter(prefix, idb);
    const id = first.createProject('Original', 'dmaic');
    await first.loadProjectDoc(id);
    const original = first.readLocalProjectBinding(id);

    // Prior LocalAdapters wrote a fresh uid here on both edits and replacements,
    // with no corresponding write of local authority metadata.
    localStorage.setItem(`${prefix}p_${id}_rev`, uid());
    assertEqual(first.readLocalProjectBinding(id), null, 'open tab sees a conflict');
    const reopened = new LocalAdapter(prefix, idb);
    await reopened.loadProjectDoc(id);
    const next = reopened.readLocalProjectBinding(id);
    assertEqual(typeof next, 'string');
    assertEqual(next === original, false, 'a new tab must not revive the old binding');
  });

  test('file replacement changes local identity only after an atomic save', async () => {
    const prefix = 'test_local_binding_file_';
    let abort = true;
    const idb = {
      openDB: async () => {},
      idbGetAllForProject: async () => new Map(),
      idbReplaceProjects: async (_docs, writeMetadata) => {
        writeMetadata();
        if (abort) throw new Error('abort after metadata');
      },
    };
    const a = new LocalAdapter(prefix, idb);
    const id = a.createProject('Original', 'dmaic');
    await a.loadProjectDoc(id);
    assertEqual(typeof a.readLocalProjectBinding, 'function');
    const original = a.readLocalProjectBinding(id);
    const item = { id, doc: { projectMeta: { name: 'Replacement' }, moduleStates: {} }, renewLocalBinding: true };
    let failed = false;
    try { await a.replaceProjects([item]); } catch { failed = true; }
    assertEqual(failed, true);
    assertEqual(a.readLocalProjectBinding(id), original);
    abort = false;
    await a.replaceProjects([item]);
    assertEqual(a.readLocalProjectBinding(id) === original, false);
    assertEqual(JSON.stringify(await a.loadProjectDoc(id)).includes(original), false);
  });
});
