/**
 * Tests for js/pages/settings/settings-storage.js — the "Storage" settings
 * section that lists and deletes the data of older versions. `find` and
 * `remove` are injected, so no real storage is touched.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { storageSettingsData } from '../../js/pages/settings/settings-storage.js';

const V = (versionMM, projectCount) => ({ versionMM, label: `v${versionMM}`, projectCount, legacy: false });

/** Fake storage: `find` lists what `remove` has not removed yet. */
function setup({ fail = false, sizes = { '2.8': 1536, '2.7': 2 * 1024 * 1024 } } = {}) {
  let stored = [V('2.8', 4), V('2.7', 1)];
  const removed = [];
  const notes = [];
  const data = storageSettingsData({
    i18n: { t: (key, p) => (p ? `${key}:${JSON.stringify(p)}` : key), getLanguage: () => 'de' },
    measure: async (source) => sizes[source.versionMM],
    notify: (msg, kind) => notes.push([msg, kind]),
    find: async () => stored,
    remove: async (source) => {
      if (fail) throw new Error('blocked');
      const mm = source.versionMM;
      removed.push(mm);
      stored = stored.filter((v) => v.versionMM !== mm);
    },
  });
  return { data, removed, notes };
}

suite('pages/settings-storage', () => {
  test('lists what find returns', async () => {
    const { data } = setup();
    await data.storageRefresh();
    assertDeepEqual(data.oldVersions.map((v) => v.versionMM), ['2.8', '2.7']);
  });

  test('deleteOldVersion removes, refreshes and notifies success', async () => {
    const { data, removed, notes } = setup();
    await data.storageRefresh();
    await data.deleteOldVersion(data.oldVersions[0]);
    assertDeepEqual(removed, ['2.8']);
    assertDeepEqual(data.oldVersions.map((v) => v.versionMM), ['2.7']);
    assertDeepEqual(notes, [['settings.storageDeleted', 'success']]);
  });

  test('deleteAllOldVersions removes every listed version', async () => {
    const { data, removed } = setup();
    await data.storageRefresh();
    await data.deleteAllOldVersions();
    assertDeepEqual(removed, ['2.8', '2.7']);
    assertEqual(data.oldVersions.length, 0);
  });

  test('a failing remove notifies an error and keeps the entry', async () => {
    const { data, notes } = setup({ fail: true });
    await data.storageRefresh();
    await data.deleteOldVersion(data.oldVersions[0]);
    assertDeepEqual(notes, [['settings.storageDeleteFailed', 'error']]);
    assertEqual(data.oldVersions.length, 2);
  });

  test('oldVersionCountText uses the project count', () => {
    const { data } = setup();
    assertEqual(data.oldVersionCountText(V('2.8', 4)), 'crossVersion.projectsCount:{"count":4}');
  });

  test('storageRefresh adds the size of each version, formatted per row', async () => {
    const { data } = setup();
    await data.storageRefresh();
    assertEqual(data.oldVersionCountText(data.oldVersions[0]), 'crossVersion.projectsCount:{"count":4} (1,5 KB)');
    assertEqual(data.oldVersionCountText(data.oldVersions[1]), 'crossVersion.projectsCount:{"count":1} (2,0 MB)');
  });

  test('oldVersionsTotalText sums the sizes of all listed versions', async () => {
    const { data } = setup();
    assertEqual(data.oldVersionsTotalText(), '');
    await data.storageRefresh();
    assertEqual(data.oldVersionsTotalText(), 'settings.storageTotal:{"size":"2,0 MB"}');
  });

  test('formatBytes picks B, KB or MB', () => {
    const { data } = setup();
    assertEqual(data.formatBytes(500), '500 B');
    assertEqual(data.formatBytes(10 * 1024), '10 KB');
    assertEqual(data.formatBytes(12.34 * 1024 * 1024), '12,3 MB');
  });
});
