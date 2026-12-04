/**
 * Tests for js/core/idb-store.js on real IndexedDB. Browser runner only.
 */
import { suite, test, assertEqual, assertTrue } from '../test-utils.js';
import { openDB, idbPut, idbGet, idbGetAllForProject, idbDeleteAllForProject } from '../../js/core/idb-store.js';

suite('idb-store', () => {
  test('a read without an answer fails instead of waiting forever', async () => {
    const real = IDBObjectStore.prototype.openCursor;
    IDBObjectStore.prototype.openCursor = () => /** @type {any} */ ({});
    let error = null;
    try {
      await Promise.race([
        idbGetAllForProject('idb-test', 30),
        new Promise((resolve) => { setTimeout(resolve, 1000); }),
      ]);
    } catch (err) { error = err; } finally { IDBObjectStore.prototype.openCursor = real; }
    assertTrue(error instanceof Error, 'read hangs');
  });

  test('a newer app version can upgrade the database while this tab is open', async () => {
    await idbPut('idb-test', 'i1', { text: 'kept' });
    const db = await openDB();
    const { name, version } = db;
    db.dispatchEvent(new IDBVersionChangeEvent('versionchange', { oldVersion: version, newVersion: version + 1 }));
    let closed = false;
    try { db.transaction('moduleStates'); } catch { closed = true; }
    assertTrue(closed, 'the old connection blocks the upgrade');
    // The next access opens a new connection; nothing stored is lost.
    const next = await openDB();
    assertTrue(next !== db);
    assertEqual(next.name, name);
    assertEqual(/** @type {any} */ (await idbGet('idb-test', 'i1')).text, 'kept');
    await idbDeleteAllForProject('idb-test');
  });
});
