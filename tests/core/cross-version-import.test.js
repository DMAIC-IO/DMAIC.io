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
import { suite, test, assertEqual, assertDeepEqual, assertTrue, afterEach } from '../test-utils.js';
import {
  buildSnapshotFromVersion, importFromVersion, pickTakeoverSource, deleteVersionData, findOtherVersions,
  measureVersionBytes,
} from '../../js/core/cross-version-import.js';
import { VERSION } from '../../js/core/version.js';
import { stripPatch } from '../../js/core/version-utils.js';
import { LocalAdapter } from '../../js/core/storage/local-adapter.js';
import { EventBus } from '../../js/core/event-bus.js';
import { StateManager } from '../../js/core/state-manager.js';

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
  const OWN = ['dmike_v99.0_', 'dmike_v0.7_', 'dmike_v0.8_', 'dmike_v0.9_', 'dmike_projects', 'dmike_p_x_', 'dmike_nightly_acknowledged'];
  afterEach(() => {
    Object.keys(localStorage)
      .filter(k => OWN.some(p => k.startsWith(p)))
      .forEach(k => localStorage.removeItem(k));
  });

  test('pickTakeoverSource returns the newest version with content', () => {
    seed('dmike_v0.9_projects', [{ id: 'a' }, { id: 'b' }]);
    seed('dmike_v0.8_projects', [{ id: 'c' }]);
    seed('dmike_v0.8_p_c_phases', { define: [{}] });
    assertEqual(pickTakeoverSource(listed(['0.9', 2], ['0.8', 1])).versionMM, '0.9');
  });

  test('skips a placeholder-only version', () => {
    seed('dmike_v0.9_projects', [{ id: 'a' }]);
    seed('dmike_v0.8_projects', [{ id: 'c' }]);
    seed('dmike_v0.8_p_c_phases', { define: [{}] });
    assertEqual(pickTakeoverSource(listed(['0.9', 1], ['0.8', 1])).versionMM, '0.8');
  });

  test('returns null when only placeholders exist', () => {
    seed('dmike_v0.9_projects', [{ id: 'a' }]);
    seed('dmike_v0.9_p_a_phases', { define: [] });
    assertEqual(pickTakeoverSource(listed(['0.9', 1])), null);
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

  test('legacy delete keeps versioned keys and the nightly flag', async () => {
    seed('dmike_projects', [{ id: 'x' }]);
    seed('dmike_p_x_phases', {});
    seed('dmike_v0.8_projects', [{ id: 'p1' }]);
    localStorage.setItem('dmike_nightly_acknowledged', '1');
    await deleteVersionData('0.1');
    assertEqual(localStorage.getItem('dmike_projects'), null);
    assertEqual(localStorage.getItem('dmike_p_x_phases'), null);
    assertTrue(localStorage.getItem('dmike_v0.8_projects') !== null);
    assertEqual(localStorage.getItem('dmike_nightly_acknowledged'), '1');
  });

  test('refuses the current version', async () => {
    let failed = false;
    try { await deleteVersionData(stripPatch(VERSION)); } catch { failed = true; }
    assertTrue(failed, 'deleting the current version must reject');
  });

  test('findOtherVersions leaves out newer versions', () => {
    seed('dmike_v99.0_projects', [{ id: 'n' }]);
    seed('dmike_v0.8_projects', [{ id: 'o' }]);
    const listedMM = findOtherVersions().map(v => v.versionMM);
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
