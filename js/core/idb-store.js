/**
 * D.Mike — IndexedDB Key-Value Store (idb-store.js)
 *
 * Minimal async wrapper around IndexedDB for module states. Used as the
 * backing store behind StateManager's in-memory cache (write-behind).
 *
 * Layout:
 *   DB:    `dmike_v${MAJOR.MINOR}`  (one DB per app MINOR — isolates versions)
 *   Store: 'moduleStates'
 *   Key:   `${projectId}::${instanceId}`  (string)
 *   Value: arbitrary JSON-serialisable module state object
 *
 * The StateManager public API stays synchronous for callers; all IDB
 * operations here return Promises and are used internally for bulk
 * load/flush/migration.
 */

import { VERSION } from './version.js';
import { stripPatch } from './version-utils.js';

const DB_NAME = `dmike_v${stripPatch(VERSION)}`;

/** Database for revisions and the authoritative project registry. */
export const REVISIONED_DB_NAME = `dmike_revisioned_v${stripPatch(VERSION)}`;

/** Browser metadata belonging to the revisioned store. */
export const REVISIONED_PREFIX = `${REVISIONED_DB_NAME}_`;
const DB_VERSION = 2;
const STORE = 'moduleStates';
/** Stores sharing one transaction for revisioned project writes. */
export const REVISIONED_STORES = ['revisionedProjects', 'revisionedInstances', 'revisionedReceipts'];
const KEY_SEP = '::';
/** An operation that gets no answer for this long has failed. */
export const ANSWER_LIMIT = 15000;

let _dbPromise = null;
/**
 * Synchronously-accessible handle to the opened database, or null until the
 * open completes. Kept so that unload handlers can start a write transaction
 * *synchronously* (see {@link idbBatchSync}); awaiting openDB() there would
 * defer the transaction to a microtask that the browser may discard while the
 * page is being torn down, silently dropping the write.
 * @type {IDBDatabase | null}
 */
let _db = null;

/**
 * Open (and lazily create) the D.Mike IndexedDB database.
 * @returns {Promise<IDBDatabase>}
 */
export function openDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const store of [STORE, ...REVISIONED_STORES]) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
      }
    };
    req.onsuccess = () => {
      _db = req.result;
      // The browser may drop the connection (disk error, cleared site data);
      // the next access then opens a new one.
      _db.onclose = () => { _db = null; _dbPromise = null; };
      // A newer app version upgrades the database in another tab: an open
      // connection would block it. Writes already issued are still committed.
      _db.onversionchange = () => { req.result.close(); _db = null; _dbPromise = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
  // A failed open is not final: the next access tries again.
  _dbPromise.catch(() => { _dbPromise = null; });
  return _dbPromise;
}

/** @type {IDBDatabase|null} */
let revisionedDB = null;
/** @type {Promise<IDBDatabase>|null} */
let revisionedOpen = null;

/**
 * Open only the revisioned namespace. Old tabs address the legacy connector.
 * @returns {Promise<IDBDatabase>}
 */
export function openRevisionedDB() {
  if (revisionedOpen) return revisionedOpen;
  const connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(REVISIONED_DB_NAME, 1);
    request.onupgradeneeded = () => {
      for (const name of REVISIONED_STORES) request.result.createObjectStore(name);
    };
    request.onblocked = () => reject(new Error('Revisioned IndexedDB open blocked'));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (revisionedOpen !== connection) { db.close(); return; }
      revisionedDB = db;
      const forget = () => {
        if (revisionedDB !== db) return;
        revisionedDB = null;
        revisionedOpen = null;
      };
      db.onclose = forget;
      db.onversionchange = () => { db.close(); forget(); };
      resolve(db);
    };
  });
  revisionedOpen = connection;
  connection.catch(() => { if (revisionedOpen === connection) revisionedOpen = null; });
  return connection;
}

/**
 * Return the connection already available to an unload handler.
 * @returns {IDBDatabase|null}
 */
export function currentRevisionedDB() { return revisionedDB; }

/**
 * Open an existing legacy database for a readonly transaction. Callers close
 * the connection after reading. Aborting an upgrade avoids creating a source.
 * @param {string} dbName legacy storage namespace without the trailing underscore
 * @returns {Promise<IDBDatabase|null>}
 */
export function openLegacyDB(dbName) { return _openExistingDB(dbName, [STORE]); }

/**
 * Open the database of an earlier revisioned app for a readonly transaction.
 * The caller closes the connection.
 * @param {string} dbName
 * @returns {Promise<IDBDatabase|null>}
 */
export function openRevisionedSourceDB(dbName) { return _openExistingDB(dbName, REVISIONED_STORES); }

/** @param {string} dbName @param {string[]} stores @returns {Promise<IDBDatabase|null>} */
function _openExistingDB(dbName, stores) {
  return new Promise((resolve, reject) => {
    let missing = false;
    let blocked = false;
    const request = indexedDB.open(dbName);
    request.onupgradeneeded = () => {
      missing = true;
      request.transaction.abort();
    };
    request.onerror = () => { if (missing) resolve(null); else reject(request.error); };
    request.onblocked = () => {
      blocked = true;
      reject(new Error(`IndexedDB source open blocked: ${dbName}`));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked || !stores.every(name => db.objectStoreNames.contains(name))) { db.close(); resolve(null); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

/**
 * Build the compound key used in the object store.
 * @param {string} projectId
 * @param {string} instanceId
 * @returns {string}
 */
function _key(projectId, instanceId) {
  return `${projectId}${KEY_SEP}${instanceId}`;
}

/**
 * Split a compound key back into [projectId, instanceId].
 * @param {string} key
 * @returns {[string, string] | null}
 */
function _splitKey(key) {
  const idx = key.indexOf(KEY_SEP);
  if (idx < 0) return null;
  return [key.slice(0, idx), key.slice(idx + KEY_SEP.length)];
}

/**
 * Wrap an IDBRequest in a Promise.
 * @param {IDBRequest} req
 * @returns {Promise<any>}
 */
function _wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Commit without waiting for the answers to the requests. The automatic commit
 * needs the page to live until they arrived: a reload before that aborts the
 * transaction and loses the write.
 * @param {IDBTransaction} tx
 */
function _commit(tx) {
  tx.commit?.();
}

/**
 * Read a single module state.
 * @param {string} projectId
 * @param {string} instanceId
 * @param {number} [limit] optional timeout in ms when no answer is received
 * @returns {Promise<object | undefined>}
 */
export function idbGet(projectId, instanceId, limit) {
  async function read() {
    const db = await openDB();
    const tx = db.transaction(STORE, 'readonly');
    return _wrap(tx.objectStore(STORE).get(_key(projectId, instanceId)));
  }
  return limit === undefined ? read() : _whileAnswering(limit, read);
}

/**
 * Write a single module state.
 * @param {string} projectId
 * @param {string} instanceId
 * @param {object} state
 * @returns {Promise<void>}
 */
export async function idbPut(projectId, instanceId, state) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(state, _key(projectId, instanceId));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Delete a single module state.
 * @param {string} projectId
 * @param {string} instanceId
 * @returns {Promise<void>}
 */
export async function idbDelete(projectId, instanceId) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(_key(projectId, instanceId));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Apply a batch of writes and deletes in a single transaction.
 * @param {{ puts?: Map<string, object> | Array<[string, object]>, deletes?: Iterable<string> }} batch
 *   puts: instanceId → state
 *   deletes: iterable of instanceId
 * @param {string} projectId
 * @returns {Promise<void>}
 */
export async function idbBatch(projectId, batch) {
  const puts = batch.puts instanceof Map
    ? Array.from(batch.puts.entries())
    : (Array.isArray(batch.puts) ? batch.puts : []);
  const deletes = batch.deletes ? Array.from(batch.deletes) : [];

  if (puts.length === 0 && deletes.length === 0) return;

  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  for (const [instanceId, state] of puts) {
    store.put(state, _key(projectId, instanceId));
  }
  for (const instanceId of deletes) {
    store.delete(_key(projectId, instanceId));
  }
  _commit(tx);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Best-effort SYNCHRONOUS variant of {@link idbBatch} for use inside page
 * unload handlers (beforeunload / pagehide / visibilitychange→hidden).
 *
 * When the database is already open, the write transaction is created and its
 * puts/deletes are issued *synchronously* within the caller's stack frame, so
 * the browser schedules the commit as part of the unload rather than dropping
 * a not-yet-created transaction. This is what makes freshly-entered data
 * survive an immediate reload/restart that happens before the debounced async
 * flush fires (Bug 012). If the connection is not open yet, this returns
 * `false` so the caller can fall back to the async {@link idbBatch}.
 *
 * @param {string} projectId
 * @param {{ puts?: Map<string, object> | Array<[string, object]>, deletes?: Iterable<string> }} batch
 * @param {(err: unknown) => void} [onSettled] called once the issued write is
 *   committed (null) or was aborted (the error, e.g. storage full), if the page
 *   is still alive
 * @returns {boolean} true if the write was issued synchronously, false if the
 *   DB was not open (nothing was written — fall back to idbBatch).
 */
export function idbBatchSync(projectId, batch, onSettled) {
  const puts = batch.puts instanceof Map
    ? Array.from(batch.puts.entries())
    : (Array.isArray(batch.puts) ? batch.puts : []);
  const deletes = batch.deletes ? Array.from(batch.deletes) : [];

  if (puts.length === 0 && deletes.length === 0) return true;
  if (!_db) return false; // connection not ready — caller falls back to async

  try {
    const tx = _db.transaction(STORE, 'readwrite');
    if (onSettled) {
      tx.oncomplete = () => onSettled(null);
      tx.onabort = () => onSettled(tx.error ?? new Error('IndexedDB transaction aborted'));
    }
    const store = tx.objectStore(STORE);
    for (const [instanceId, state] of puts) {
      store.put(state, _key(projectId, instanceId));
    }
    for (const instanceId of deletes) {
      store.delete(_key(projectId, instanceId));
    }
    _commit(tx);
    return true;
  } catch {
    return false;
  }
}

/**
 * Load every module state belonging to a project. Rejects when IndexedDB stops
 * answering; a large project may take as long as it needs.
 * @param {string} projectId
 * @param {number} [limit] longest wait for the next answer, in ms
 * @returns {Promise<Map<string, object>>} instanceId → state
 */
export function idbGetAllForProject(projectId, limit = ANSWER_LIMIT) {
  return _whileAnswering(limit, (answered) => _readAll(projectId, answered));
}

/**
 * Run an operation; reject once IndexedDB gives no answer for `limit` ms.
 * @template T
 * @param {number} limit
 * @param {(answered: () => void) => Promise<T>} run calls `answered` for every answer
 * @param {() => boolean} [giveUp] called before rejecting; false: go on waiting
 * @returns {Promise<T>}
 */
async function _whileAnswering(limit, run, giveUp = () => true) {
  let timer;
  let fail;
  const stalled = new Promise((_, reject) => { fail = reject; });
  const answered = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (giveUp()) fail(new Error('IndexedDB does not answer')); }, limit);
  };
  answered();
  try {
    return await Promise.race([run(answered), stalled]);
  } finally { clearTimeout(timer); }
}

/**
 * @param {string} projectId
 * @param {() => void} answered called for every state read
 * @returns {Promise<Map<string, object>>}
 */
async function _readAll(projectId, answered) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readonly');
  const store = tx.objectStore(STORE);
  const prefix = `${projectId}${KEY_SEP}`;
  const upper = `${prefix  }\uffff`;
  const range = IDBKeyRange.bound(prefix, upper, false, false);

  const out = new Map();
  return new Promise((resolve, reject) => {
    const req = store.openCursor(range);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) { resolve(out); return; }
      answered();
      const split = _splitKey(String(cursor.key));
      if (split) out.set(split[1], cursor.value);
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

/**
 * Delete all module states belonging to a project.
 * @param {string} projectId
 * @returns {Promise<void>}
 */
export async function idbDeleteAllForProject(projectId) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const prefix = `${projectId}${KEY_SEP}`;
  const upper = `${prefix  }\uffff`;
  const range = IDBKeyRange.bound(prefix, upper, false, false);
  store.delete(range);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Replace every module state of one or more projects in a single transaction.
 * @param {Map<string, Record<string, object>>} projects projectId → instanceId → state
 * @param {() => void} beforeCommit runs synchronously once every write was
 *   accepted; if it throws, the transaction is rolled back
 * @param {number} [limit] longest wait for the next answer, in ms
 * @returns {Promise<void>} rejects when nothing was changed, also when IndexedDB
 *   stops answering: the transaction is taken back then
 */
export function idbReplaceProjects(projects, beforeCommit, limit = ANSWER_LIMIT) {
  /** @type {IDBTransaction|null} */
  let tx = null;
  let givenUp = false;
  const begin = (db) => {
    if (givenUp) throw new Error('IndexedDB opened too late');
    tx = db.transaction(STORE, 'readwrite');
    return tx;
  };
  return _whileAnswering(limit, (answered) => _replaceAll(projects, beforeCommit, begin, answered), () => {
    // A transaction that is already committing cannot be taken back: only its
    // own end tells whether the data is stored.
    try { tx?.abort(); } catch { return false; }
    givenUp = true;
    return true;
  });
}

/**
 * @param {Map<string, Record<string, object>>} projects
 * @param {() => void} beforeCommit
 * @param {(db: IDBDatabase) => IDBTransaction} begin
 * @param {() => void} answered called for every accepted write
 * @returns {Promise<void>}
 */
async function _replaceAll(projects, beforeCommit, begin, answered) {
  const tx = begin(await openDB());
  const store = tx.objectStore(STORE);
  return new Promise((resolve, reject) => {
    let failure = null;
    const abort = (err) => { failure = err; tx.abort(); };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('IndexedDB transaction aborted'));
    try {
      /** @type {IDBRequest} */
      let last = store.count();
      for (const [projectId, states] of projects) {
        const prefix = `${projectId}${KEY_SEP}`;
        last = store.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`, false, false));
        for (const [instanceId, state] of Object.entries(states)) {
          last = store.put(state, _key(projectId, instanceId));
          last.onsuccess = answered;
        }
      }
      // Requests finish in order: after the last one, all were accepted.
      last.onsuccess = () => { try { beforeCommit(); } catch (err) { abort(err); } };
    } catch (err) { abort(err); }
  });
}
