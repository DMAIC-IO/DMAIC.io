/**
 * Tests for js/core/idb-store.js on real IndexedDB. Browser runner only.
 */
import { suite, test, assertEqual, assertTrue } from '../test-utils.js';
import { uid } from '../../js/core/uid.js';
import { currentRevisionedDB, openLegacyDB, openRevisionedDB, REVISIONED_DB_NAME, openDB, idbPut, idbGet, idbGetAllForProject, idbDeleteAllForProject, idbReplaceProjects, idbBatch, idbBatchSync } from '../../js/core/idb-store.js';

suite('idb-store', () => {
  test('the revisioned connector is isolated from the legacy reader', async () => {
    const revisioned = await openRevisionedDB();
    const legacy = await openDB();
    assertEqual(revisioned.name, REVISIONED_DB_NAME);
    assertEqual(currentRevisionedDB(), revisioned);
    assertTrue(revisioned.name !== legacy.name);
    assertTrue(!revisioned.objectStoreNames.contains('moduleStates'));
    const reader = await openLegacyDB(legacy.name);
    try { assertTrue(reader.objectStoreNames.contains('moduleStates')); }
    finally { reader?.close(); }
    const missing = `dmike_missing_${uid()}`;
    assertEqual(await openLegacyDB(missing), null);
    assertTrue(!(await indexedDB.databases()).some(db => db.name === missing));
  });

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

  test('replacing projects without an answer fails and changes nothing, also later', async () => {
    await idbPut('idb-test', 'i1', { text: 'kept' });
    // Another tab's transaction that does not end keeps the store locked.
    const store = (await openDB()).transaction('moduleStates', 'readwrite').objectStore('moduleStates');
    let locked = true;
    const keepAlive = () => { store.count().onsuccess = () => { if (locked) keepAlive(); }; };
    keepAlive();
    let error = null;
    let committed = false;
    try {
      await Promise.race([
        idbReplaceProjects(new Map([['idb-test', { i1: { text: 'new' } }]]), () => { committed = true; }, 30),
        new Promise((resolve) => { setTimeout(resolve, 1000); }),
      ]);
    } catch (err) { error = err; } finally { locked = false; }
    assertTrue(error instanceof Error, 'import hangs');
    assertEqual(/** @type {any} */ (await idbGet('idb-test', 'i1')).text, 'kept');
    assertEqual(committed, false);
    await idbDeleteAllForProject('idb-test');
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

  // Without commit() the page has to live until the browser answered the puts;
  // a reload before that aborts the transaction and the data is lost.
  test('batch writes are committed explicitly, so leaving the page cannot abort them', async () => {
    await openDB();
    const real = IDBTransaction.prototype.commit;
    let commits = 0;
    IDBTransaction.prototype.commit = function () { commits += 1; return real.call(this); };
    try {
      assertTrue(idbBatchSync('idb-test', { puts: [['i1', { v: 1 }]] }));
      assertEqual(commits, 1);
      await idbBatch('idb-test', { puts: [['i2', { v: 2 }]] });
      assertEqual(commits, 2);
    } finally { IDBTransaction.prototype.commit = real; }
    assertEqual(/** @type {any} */ (await idbGet('idb-test', 'i1')).v, 1);
    assertEqual(/** @type {any} */ (await idbGet('idb-test', 'i2')).v, 2);
    await idbDeleteAllForProject('idb-test');
  });
});
