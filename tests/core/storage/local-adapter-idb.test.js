/**
 * Tests for js/core/storage/local-adapter.js that read or write module states
 * through IndexedDB. Browser runner only — without IndexedDB the adapter just
 * logs and reads empty module states, which would let the "is gone" checks
 * below pass for the wrong reason.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { LocalAdapter, RevisionedLocalAdapter } from '../../../js/core/storage/local-adapter.js';
import { uid } from '../../../js/core/uid.js';
import { VERSION } from '../../../js/core/version.js';
import { stripPatch } from '../../../js/core/version-utils.js';

const PREFIX = `dmike_v${stripPatch(VERSION)}_`;

suite('LocalAdapter — IndexedDB', () => {
  test('putModule + flush persists to IDB; loadProjectDoc reads it back', async () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('P', 'dmaic');
    a.saveProjectMeta(id, {
      projectMeta: { name: 'P', cycle: 'dmaic' }, phases: {}, phaseAchievement: {},
      phaseAchievementHistory: {}, dashboard: null, version: VERSION,
    });
    a.putModule(id, 'inst-1', { value: 42 });
    await a.flush();
    const doc = await a.loadProjectDoc(id);
    assertDeepEqual(doc.moduleStates['inst-1'], { value: 42 });
    assertEqual(doc.projectMeta.name, 'P');
  });

  test('removeModule + flush deletes the instance', async () => {
    const a = new LocalAdapter();
    const id = a.createProject('Q', 'dmaic');
    a.putModule(id, 'x', { a: 1 });
    await a.flush();
    a.removeModule(id, 'x');
    await a.flush();
    const doc = await a.loadProjectDoc(id);
    assertEqual(doc.moduleStates['x'], undefined);
  });

  test('dropPending discards queued writes without flushing', async () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('DropTest', 'dmaic');
    a.putModule(id, 'm1', { x: 1 });
    a.removeModule(id, 'm2');
    a.dropPending(id);
    assertEqual(a._pending.get(id), undefined);
    assertEqual(a._pendingDel.get(id), undefined);
    await a.flush(); // no-op — nothing queued
    const doc = await a.loadProjectDoc(id);
    assertEqual(doc.moduleStates['m1'], undefined);
  });

  test('flush resolves only after a write already in flight committed', async () => {
    // Der Leading-Edge-Flush des StateManagers startet flush() ohne await; ein
    // späteres flushNow() findet die Warteschlange leer und muss trotzdem bis
    // zum Commit dieser Schreibung warten (sonst lädt ein Test oder der
    // API-Client-Settle die Seite neu, bevor IndexedDB den Stand hat).
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('Inflight', 'dmaic');
    await a.ready();
    a.putModule(id, 'm1', { x: 1 });
    let firstDone = false;
    a.flush().then(() => { firstDone = true; });
    await a.flush();
    assertEqual(firstDone, true, 'zweites flush() kam vor dem Commit der ersten Schreibung zurück');
  });

  test('flushSync persists pending module writes without the async flush (Bug 012)', async () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('SyncFlush', 'dmaic');
    // Ensure the IDB connection is open, as it always is at runtime after load().
    await a.loadProjectDoc(id);
    a.putModule(id, 'inst-sync', { value: 99 });
    // Simulate the page-unload path: SYNCHRONOUS flush only — no async flush().
    a.flushSync();
    // The queue must have been drained (the write was issued synchronously).
    assertEqual(a._pending.get(id), undefined, 'flushSync should drain the pending queue');
    const doc = await a.loadProjectDoc(id);
    assertDeepEqual(doc.moduleStates['inst-sync'], { value: 99 });
  });

  test('flushSync also commits deletes (Bug 012)', async () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('SyncDel', 'dmaic');
    a.putModule(id, 'gone', { keep: false });
    await a.flush();
    a.removeModule(id, 'gone');
    a.flushSync();
    const doc = await a.loadProjectDoc(id);
    assertEqual(doc.moduleStates['gone'], undefined);
  });

  test('replaceProjects: if localStorage refuses, IndexedDB keeps the old states', async () => {
    localStorage.removeItem(`${PREFIX}projects`);
    const a = new LocalAdapter();
    const id = a.createProject('Replace', 'dmaic');
    a.putModule(id, 'old', { v: 1 });
    await a.flush();
    const proto = Object.getPrototypeOf(localStorage);
    const { setItem } = proto;
    proto.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
    let failed = false;
    try { await a.replaceProjects([{ id, doc: { projectMeta: { name: 'X' }, moduleStates: { new: { v: 2 } } } }]); }
    catch { failed = true; } finally { proto.setItem = setItem; }
    assertEqual(failed, true);
    assertDeepEqual((await a.loadProjectDoc(id)).moduleStates, { old: { v: 1 } });
  });

  test('replaceProjects replaces all module states of the project only', async () => {
    const a = new LocalAdapter();
    const id = a.createProject('Replace', 'dmaic');
    const other = a.createProject('Other', 'dmaic');
    a.putModule(id, 'old', { v: 1 });
    a.putModule(other, 'x', { v: 3 });
    await a.flush();
    await a.replaceProjects([{ id, doc: { projectMeta: { name: 'X' }, moduleStates: { new: { v: 2 } } } }]);
    const doc = await a.loadProjectDoc(id);
    assertDeepEqual(doc.moduleStates, { new: { v: 2 } });
    assertEqual(doc.projectMeta.name, 'X');
    assertDeepEqual((await a.loadProjectDoc(other)).moduleStates, { x: { v: 3 } });
  });
});

async function revisionedProject() {
  const prefix = `dmike_revisioned_v${stripPatch(VERSION)}_test_${uid()}_`;
  const first = new RevisionedLocalAdapter(prefix);
  const second = new RevisionedLocalAdapter(prefix);
  const id = first.createProject('Two tabs');
  const target = uid();
  const neighbor = uid();
  const phases = { define: [target, neighbor].map(instanceId => ({ instanceId, moduleId: 'sipoc' })) };
  const doc = {
    projectMeta: { name: 'Two tabs', cycle: 'dmaic' }, phases,
    phaseAchievement: {}, phaseAchievementHistory: {}, chartEdits: {}, dashboard: null, version: VERSION,
    moduleStates: { [target]: { n: 1 } },
  };
  first.saveProjectMeta(id, doc);
  first.putModule(id, target, doc.moduleStates[target]);
  await first.flush();
  await second.loadProjectDoc(id);
  return { first, second, id, target, neighbor, doc };
}

/** @param {RevisionedLocalAdapter} adapter @param {string} id */
async function readCurrent(adapter, id) {
  const project = await adapter.readRevisionedProject(id);
  if (project.status !== 'current') throw new Error('Expected the project to exist');
  return project;
}

function change(project, instanceId, n) {
  return { projectId: project.projectId, incarnation: project.incarnation, operationId: uid(),
    instances: [{ instanceId, expectedRevision: project.instances.get(instanceId).revision, value: { n } }] };
}

suite('LocalAdapter — revisioned lifecycle', () => {
  test('ordinary structure saves may race with an independent instance edit', async () => {
    const { first, second, id, target, neighbor, doc } = await revisionedProject();
    const before = await readCurrent(first, id);
    second.saveProjectMeta(id, { ...doc, phases: { define: [doc.phases.define[0]] } });
    second.removeModule(id, neighbor);
    const [, edit] = await Promise.all([second.flush(), first.commitProject(change(before, target, 2))]);
    assertEqual(edit.status, 'committed');
    const after = await readCurrent(first, id);
    assertEqual(after.instances.has(neighbor), false);
    assertDeepEqual(after.instances.get(target).value, { n: 2 });

    second.saveProjectMeta(id, { ...doc, phases: {} });
    second.removeModule(id, target);
    await second.flush();
    assertEqual((await first.commitProject(change(after, target, 3))).status, 'conflict');
    assertEqual((await readCurrent(first, id)).instances.has(target), false);
  });

  test('replacement rotates incarnation and deletion prevents resurrection', async () => {
    const { first, second, id, target, doc } = await revisionedProject();
    const before = await readCurrent(first, id);
    const stale = change(before, target, 9);
    await second.replaceProjects([{ id, doc: { ...doc, moduleStates: { [target]: { n: 2 } } } }]);
    assertEqual((await first.commitProject(stale)).status, 'conflict');
    const after = await readCurrent(first, id);
    assertEqual(after.incarnation === before.incarnation, false);
    assertDeepEqual(after.instances.get(target).value, { n: 2 });
    const late = change(after, target, 3);
    await second.deleteProject(id);
    assertEqual((await first.commitProject(late)).status, 'missing');
    assertEqual((await second.readRevisionedProject(id)).status, 'missing');
  });

  test('flushSync checks the earlier revision even after another tab writes', async () => {
    const { first, second, id, target } = await revisionedProject();
    const base = await readCurrent(first, id);
    first.putModule(id, target, { n: 2 });
    assertEqual((await second.commitProject(change(base, target, 4))).status, 'committed');
    first.flushSync();
    const latest = await readCurrent(second, id);
    assertDeepEqual(latest.instances.get(target).value, { n: 4 });
    assertEqual(first.getStatus(id).conflict, 'changed');
  });

  test('confirmation and registry status change together at project completion', async () => {
    const { first, second, id, target } = await revisionedProject();
    const active = await readCurrent(first, id);
    await second.setProjectStatus(id, 'completed');
    assertEqual(second.listProjects().find(project => project.id === id).status, 'completed');
    assertEqual((await readCurrent(first, id)).writable, false);
    assertEqual((await first.commitProject(change(active, target, 8))).status, 'read_only');
    assertDeepEqual((await readCurrent(second, id)).instances.get(target).value, { n: 1 });
  });

  test('flushSync starts and confirms a write from the loaded revision', async () => {
    const { first, second, id, target } = await revisionedProject();
    first.putModule(id, target, { n: 8 });
    first.flushSync();
    assertDeepEqual((await readCurrent(second, id)).instances.get(target).value, { n: 8 });
  });

  test('conditional replacement keeps all projects when an expected instance changes', async () => {
    const { first, second, id, target, doc } = await revisionedProject();
    const base = await readCurrent(first, id);
    const expectedProjects = new Map([[id, { incarnation: base.incarnation,
      structureRevision: base.structure.revision,
      instanceRevisions: new Map([...base.instances].map(([instanceId, state]) => [instanceId, state.revision])),
    }]]);
    await second.commitProject(change(base, target, 2));
    let rejected = false;
    try { await first.replaceProjects([{ id, doc }], [], { expectedProjects }); }
    catch { rejected = true; }
    assertEqual(rejected, true);
    assertDeepEqual((await readCurrent(second, id)).instances.get(target).value, { n: 2 });
  });
});
