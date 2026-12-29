/**
 * Remembered states of a table at the instance record
 * (core/table-snapshot/snapshots.js) and what carries them along.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { createSnapshot, findSnapshot, listSnapshots, removeSnapshot, renameSnapshot, storeSnapshot, LEGACY_ID, MAX_CHARS } from '../../js/core/table-snapshot/snapshots.js';
import { StateManager } from '../../js/core/state-manager.js';
import { EventBus } from '../../js/core/event-bus.js';
import { duplicateInstance } from '../../js/core/router/instance-ops.js';

const DESCRIPTOR = {
  title: 'Indices',
  columns: [{ key: 'index', label: 'Index', type: 'text' }, { key: 'value', label: 'Value', type: 'numeric' }],
  rows: [['Cp', 1.5], ['Cpk', 1.3]],
};
const link = (params = {}, table = 'indices') => ({ table, params });
const make = (over = {}) => createSnapshot({ link: link(), lang: 'en', date: '2026-12-25T13:30:00.000Z', descriptor: DESCRIPTOR, ...over });

function setup() {
  const sm = new StateManager(new EventBus());
  sm.set('phases.measure', [{ instanceId: 'a', moduleId: 'process-capability', order: 0 }, { instanceId: 'b', moduleId: 'bar', order: 1 }]);
  return sm;
}

/** An open project with its own storage; `restart` loads what was stored. */
async function otherProject() {
  let stored = JSON.stringify({ projectMeta: { name: 'Other', cycle: 'dmaic' }, phases: {}, phaseAchievement: {}, phaseAchievementHistory: {}, dashboard: null, version: '1.0.0', moduleStates: {} });
  const adapter = {
    supportsMultiProject: false,
    subscribe: () => () => {},
    async loadProjectDoc() { return JSON.parse(stored); },
    listProjects: () => [{ id: 'p', name: 'Other', cycle: 'dmaic', status: 'active' }],
    getActiveProjectId: () => 'p',
    setActiveProjectId() {}, createProject: () => 'p', saveProjectMeta() {}, putModule() {}, removeModule() {},
    dropPending() {}, addProjectEntry() {}, updateProjectEntry() {}, setProjectStatus() {}, reorderProjects() {},
    async flush() {},
    async replaceProjects(/** @type {any[]} */ items) { stored = JSON.stringify(items[0].doc); },
  };
  const restart = async () => {
    const sm = new StateManager(new EventBus(), /** @type {any} */ (adapter));
    await sm.load();
    return sm;
  };
  return { target: await restart(), restart };
}

/** A state as 2.14.0 stored it: one object instead of a list, without id and name. */
const released = () => { const { id: _id, ...rest } = make(); return rest; };
const newest = (sm, id, l = link()) => listSnapshots(sm, id, l)[0] ?? null;

suite('table-snapshots', () => {
  test('keeps several states, newest first; the record keeps its other keys', () => {
    const sm = setup();
    assertDeepEqual(listSnapshots(sm, 'a', link()), []);
    const first = make({ name: 'before' });
    const second = make({ date: '2026-12-26T00:00:00.000Z' });
    assertEqual(storeSnapshot(sm, 'a', first), 'stored');
    assertEqual(storeSnapshot(sm, 'a', second), 'stored');
    assertDeepEqual(listSnapshots(sm, 'a', link()).map((s) => [s.id, s.name]), [[second.id, undefined], [first.id, 'before']]);
    assertTrue(first.id !== second.id);
    assertDeepEqual(findSnapshot(sm, 'a', link(), first.id).rows, DESCRIPTOR.rows);
    assertDeepEqual(findSnapshot(sm, 'a', link(), first.id).rowId, ['index'], 'naming columns are resolved');
    assertEqual(findSnapshot(sm, 'a', link(), 'nope'), null);
    assertEqual(newest(sm, 'b'), null, 'other instance');
    removeSnapshot(sm, 'a', link(), second.id);
    assertDeepEqual(listSnapshots(sm, 'a', link()).map((s) => s.id), [first.id]);
    removeSnapshot(sm, 'a', link(), first.id);
    assertDeepEqual(sm.get('phases.measure')[0], { instanceId: 'a', moduleId: 'process-capability', order: 0 });
  });

  test('a state can be named, renamed and lose its name', () => {
    const sm = setup();
    const one = make();
    storeSnapshot(sm, 'a', one);
    storeSnapshot(sm, 'a', make({ name: 'other' }));
    assertEqual(renameSnapshot(sm, 'a', link(), one.id, 'before'), true);
    assertEqual(findSnapshot(sm, 'a', link(), one.id).name, 'before');
    assertEqual(renameSnapshot(sm, 'a', link(), one.id, ''), true);
    assertTrue(!('name' in findSnapshot(sm, 'a', link(), one.id)));
    assertEqual(renameSnapshot(sm, 'a', link(), 'nope', 'x'), false);
    assertDeepEqual(listSnapshots(sm, 'a', link()).map((s) => s.name).sort(), ['other', undefined]);
  });

  test('a state of 2.14.0 is read as it is and joins the list on the first change', () => {
    const old = () => {
      const sm = setup();
      sm.set('phases.measure', [{ instanceId: 'a', moduleId: 'bar', order: 0, tableSnapshots: { indices: released() } }]);
      return sm;
    };
    const stored = (sm) => sm.get('phases.measure')[0].tableSnapshots?.indices;
    const sm = old();
    const read = newest(sm, 'a');
    assertEqual(read.id, LEGACY_ID);
    assertDeepEqual([read.rows, read.date, read.lang], [released().rows, released().date, 'en']);
    assertDeepEqual(stored(sm), released(), 'reading changes nothing');
    storeSnapshot(sm, 'a', make({ date: '2026-12-26T00:00:00.000Z' }));
    assertDeepEqual(listSnapshots(sm, 'a', link()).map((s) => s.id)[1], LEGACY_ID);
    assertDeepEqual(findSnapshot(sm, 'a', link(), LEGACY_ID), read);
    const renamed = old();
    renameSnapshot(renamed, 'a', link(), LEGACY_ID, 'before');
    assertDeepEqual(newest(renamed, 'a'), { ...read, name: 'before' });
    const removed = old();
    removeSnapshot(removed, 'a', link(), LEGACY_ID);
    assertEqual(stored(removed), undefined);
  });

  test('own states per selection; the order of the parameters does not matter', () => {
    const sm = setup();
    storeSnapshot(sm, 'a', make({ link: link({ q: 1, f: 'x' }) }));
    assertEqual(newest(sm, 'a', link({ q: 2, f: 'x' })), null);
    assertTrue(newest(sm, 'a', link({ f: 'x', q: 1 })) !== null);
  });

  test('beyond the size limit nothing changes, all states of the project count', () => {
    const sm = setup();
    const big = (part) => ({ ...DESCRIPTOR, rows: [['x'.repeat(MAX_CHARS * part), 1]] });
    const first = make({ descriptor: big(0.6) });
    assertEqual(storeSnapshot(sm, 'a', first), 'stored');
    assertEqual(storeSnapshot(sm, 'b', make({ descriptor: big(0.6) })), 'tooLarge');
    assertEqual(storeSnapshot(sm, 'a', make({ descriptor: big(0.6) })), 'tooLarge');
    assertEqual(newest(sm, 'b'), null);
    assertDeepEqual(listSnapshots(sm, 'a', link()).map((s) => s.id), [first.id]);
    assertEqual(storeSnapshot(sm, 'b', make({ descriptor: big(0.3) })), 'stored');
    removeSnapshot(sm, 'a', link(), first.id);
    assertEqual(storeSnapshot(sm, 'b', make({ descriptor: big(0.6) })), 'stored', 'deleting makes room');
  });

  test('a missing instance or a completed project stores nothing', () => {
    const sm = setup();
    assertEqual(storeSnapshot(sm, 'zz', make()), 'refused');
    const one = make();
    storeSnapshot(sm, 'a', one);
    sm.isCompleted = () => true;
    assertEqual(storeSnapshot(sm, 'a', make()), 'refused');
    assertEqual(renameSnapshot(sm, 'a', link(), one.id, 'x'), false);
    assertEqual(listSnapshots(sm, 'a', link()).length, 1);
  });

  test('a malformed state counts as none and does not hide the sound ones', () => {
    const sm = setup();
    const sound = make();
    const put = (indices) => sm.set('phases.measure', [{ instanceId: 'a', moduleId: 'bar', order: 0, tableSnapshots: { indices } }]);
    const { id: _id, ...noId } = make();
    for (const broken of [null, 5, {}, { ...make(), rows: [['only one']] }, { ...make(), date: 'soon' }, { ...make(), rowId: ['nope'] }, { ...make(), lang: 3 }, { ...make(), lang: 'fr' }]) {
      put(broken);
      assertEqual(newest(sm, 'a'), null, JSON.stringify(broken));
      put([broken, sound]);
      assertDeepEqual(listSnapshots(sm, 'a', link()).map((s) => s.id), [sound.id], JSON.stringify(broken));
    }
    put([noId, sound, { ...make(), id: sound.id }]);
    assertDeepEqual(listSnapshots(sm, 'a', link()), [sound], 'an entry without id or with a used one is left out');
    put([{ ...sound, name: 7 }]);
    assertTrue(!('name' in newest(sm, 'a')), 'a name that is no text is no name');
  });

  test('a duplicate gets its own copy, an instance without states no key', () => {
    const sm = setup();
    const one = make();
    storeSnapshot(sm, 'a', one);
    const bus = new EventBus();
    const registry = { get: () => ({}) };
    const id = duplicateInstance(sm, registry, bus, 'a', { copyName: () => 'copy' });
    removeSnapshot(sm, 'a', link(), one.id);
    assertTrue(newest(sm, id) !== null);
    const plain = duplicateInstance(sm, registry, bus, 'b', { copyName: () => 'copy' });
    assertTrue(!('tableSnapshots' in sm.get('phases.measure').find((r) => r.instanceId === plain)));
  });

  test('a state is no change of the project structure for agents', () => {
    const sm = setup();
    const before = sm.getStructureRevision();
    storeSnapshot(sm, 'a', make());
    assertEqual(sm.getStructureRevision(), before);
  });

  test('import into another project and a restart keep all states', async () => {
    const sm = setup();
    storeSnapshot(sm, 'a', make({ name: 'before' }));
    storeSnapshot(sm, 'a', make());
    const { target, restart } = await otherProject();
    await target.importJSON(sm.exportJSON());
    const all = listSnapshots(sm, 'a', link());
    assertEqual(all.length, 2);
    assertDeepEqual(listSnapshots(target, 'a', link()), all);
    assertDeepEqual(listSnapshots(await restart(), 'a', link()), all);
  });

  test('a damaged or unknown entry keeps no project from being imported and loaded', async () => {
    for (const broken of [5, 'x', [], { indices: { rows: 'x' } }, { indices: [5, null] }, { unknown: { a: 1 } }]) {
      const sm = setup();
      sm.set('phases.measure', [{ instanceId: 'a', moduleId: 'bar', order: 0, tableSnapshots: broken }]);
      const { target, restart } = await otherProject();
      await target.importJSON(sm.exportJSON());
      const loaded = await restart();
      for (const one of [target, loaded]) {
        assertEqual(one.get('phases.measure')[0].moduleId, 'bar', JSON.stringify(broken));
        assertEqual(newest(one, 'a'), null);
      }
      assertEqual(storeSnapshot(loaded, 'a', make()), 'stored', 'a new state can still be remembered');
      assertDeepEqual(newest(loaded, 'a').rows, DESCRIPTOR.rows);
    }
  });
});
