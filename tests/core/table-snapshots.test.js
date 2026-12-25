/**
 * Remembered states of a table at the instance record
 * (core/table-snapshot/snapshots.js) and what carries them along.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { createSnapshot, findSnapshot, removeSnapshot, storeSnapshot, MAX_CHARS } from '../../js/core/table-snapshot/snapshots.js';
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

suite('table-snapshots', () => {
  test('stores, finds, replaces and removes one state; the record keeps its other keys', () => {
    const sm = setup();
    assertEqual(findSnapshot(sm, 'a', link()), null);
    assertEqual(storeSnapshot(sm, 'a', make()), 'stored');
    assertDeepEqual(findSnapshot(sm, 'a', link()).rows, DESCRIPTOR.rows);
    assertDeepEqual(findSnapshot(sm, 'a', link()).rowId, ['index'], 'naming columns are resolved');
    assertEqual(findSnapshot(sm, 'b', link()), null, 'other instance');
    storeSnapshot(sm, 'a', make({ date: '2026-12-26T00:00:00.000Z' }));
    assertEqual(findSnapshot(sm, 'a', link()).date, '2026-12-26T00:00:00.000Z');
    removeSnapshot(sm, 'a', link());
    assertDeepEqual(sm.get('phases.measure')[0], { instanceId: 'a', moduleId: 'process-capability', order: 0 });
  });

  test('one state per selection; the order of the parameters does not matter', () => {
    const sm = setup();
    storeSnapshot(sm, 'a', make({ link: link({ q: 1, f: 'x' }) }));
    assertEqual(findSnapshot(sm, 'a', link({ q: 2, f: 'x' })), null);
    assertTrue(findSnapshot(sm, 'a', link({ f: 'x', q: 1 })) !== null);
  });

  test('beyond the size limit nothing changes; a replaced state does not count', () => {
    const sm = setup();
    const big = { ...DESCRIPTOR, rows: [['x'.repeat(MAX_CHARS * 0.6), 1]] };
    assertEqual(storeSnapshot(sm, 'a', make({ descriptor: big })), 'stored');
    assertEqual(storeSnapshot(sm, 'b', make({ descriptor: big })), 'tooLarge');
    assertEqual(findSnapshot(sm, 'b', link()), null);
    assertEqual(storeSnapshot(sm, 'a', make({ descriptor: big })), 'stored');
    const huge = { ...DESCRIPTOR, rows: [['x'.repeat(MAX_CHARS), 1]] };
    assertEqual(storeSnapshot(sm, 'a', make({ descriptor: huge })), 'tooLarge');
    assertEqual(findSnapshot(sm, 'a', link()).rows[0][0].length, MAX_CHARS * 0.6, 'the earlier state is kept');
  });

  test('a missing instance or a completed project stores nothing', () => {
    const sm = setup();
    assertEqual(storeSnapshot(sm, 'zz', make()), 'refused');
    sm.isCompleted = () => true;
    assertEqual(storeSnapshot(sm, 'a', make()), 'refused');
    assertEqual(findSnapshot(sm, 'a', link()), null);
  });

  test('a malformed state counts as none', () => {
    const sm = setup();
    for (const broken of [null, 5, {}, { ...make(), rows: [['only one']] }, { ...make(), date: 'soon' }, { ...make(), rowId: ['nope'] }, { ...make(), lang: 3 }, { ...make(), lang: 'fr' }]) {
      sm.set('phases.measure', [{ instanceId: 'a', moduleId: 'bar', order: 0, tableSnapshots: { indices: broken } }]);
      assertEqual(findSnapshot(sm, 'a', link()), null, JSON.stringify(broken));
    }
  });

  test('a duplicate gets its own copy, an instance without states no key', () => {
    const sm = setup();
    storeSnapshot(sm, 'a', make());
    const bus = new EventBus();
    const registry = { get: () => ({}) };
    const id = duplicateInstance(sm, registry, bus, 'a', { copyName: () => 'copy' });
    removeSnapshot(sm, 'a', link());
    assertTrue(findSnapshot(sm, id, link()) !== null);
    const plain = duplicateInstance(sm, registry, bus, 'b', { copyName: () => 'copy' });
    assertTrue(!('tableSnapshots' in sm.get('phases.measure').find((r) => r.instanceId === plain)));
  });

  test('a state is no change of the project structure for agents', () => {
    const sm = setup();
    const before = sm.getStructureRevision();
    storeSnapshot(sm, 'a', make());
    assertEqual(sm.getStructureRevision(), before);
  });

  test('import into another project and a restart keep it', async () => {
    const sm = setup();
    storeSnapshot(sm, 'a', make());
    const { target, restart } = await otherProject();
    await target.importJSON(sm.exportJSON());
    assertDeepEqual(findSnapshot(target, 'a', link()), findSnapshot(sm, 'a', link()));
    assertDeepEqual(findSnapshot(await restart(), 'a', link()), findSnapshot(sm, 'a', link()));
  });

  test('a damaged or unknown entry keeps no project from being imported and loaded', async () => {
    for (const broken of [5, 'x', [], { indices: { rows: 'x' } }, { unknown: { a: 1 } }]) {
      const sm = setup();
      sm.set('phases.measure', [{ instanceId: 'a', moduleId: 'bar', order: 0, tableSnapshots: broken }]);
      const { target, restart } = await otherProject();
      await target.importJSON(sm.exportJSON());
      const loaded = await restart();
      for (const one of [target, loaded]) {
        assertEqual(one.get('phases.measure')[0].moduleId, 'bar', JSON.stringify(broken));
        assertEqual(findSnapshot(one, 'a', link()), null);
      }
      assertEqual(storeSnapshot(loaded, 'a', make()), 'stored', 'a new state can still be remembered');
      assertDeepEqual(findSnapshot(loaded, 'a', link()).rows, DESCRIPTOR.rows);
    }
  });
});
